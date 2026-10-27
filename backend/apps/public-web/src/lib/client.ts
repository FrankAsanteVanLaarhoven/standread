import "server-only";
import { cookies } from "next/headers";

import { ConfigurationError, loadConfig } from "@/lib/config";
import type {
  CustomerContradictionsResponse,
  CustomerCorroborationResponse,
  CustomerEntityClaimsResponse,
  CustomerEntityRelationshipsResponse,
  CustomerFirstAssertionResponse,
  CustomerRevisionChain,
  CustomerSearchResponse,
  CustomerSourceResponse,
} from "@/lib/intelligence";
import type {
  ApiFailure,
  Customer,
  Entitlement,
  Provider,
  RightsDecision,
  AccessRequest,
  CurrentMembership,
  DeliveryOutcome,
  Plan,
  ReleaseOutcome,
  ReservationOutcome,
  Reservation,
  SessionRow,
  WallFixtures,
} from "@/lib/types";

/**
 * The only path from this application to NQ-FIN.
 *
 * Server-only. Every page renders on the server and forwards the member's
 * session cookie; the browser never holds a bearer token and never talks to the
 * backend directly. That is what lets the backend keep `SameSite=Lax` — a
 * cross-origin call from the browser would have needed `SameSite=None`, which
 * is the protection being relied on.
 */

const TIMEOUT_MS = 10_000;

export class ApiError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    message: string,
    /**
     * Whatever else the backend put in the failure body.
     *
     * Kept because some refusals carry fields a member can act on — a tier
     * refusal names the capability and the membership that decides it — and
     * discarding them left the portal rendering a generic apology in place of
     * an explanation the backend had already written.
     *
     * Deliberately not spread onto this object: a failure body is untrusted
     * input, and merging it into the error would let a backend field shadow
     * `code` or `status`.
     */
    readonly detail: Readonly<Record<string, unknown>> = {},
  ) {
    super(message);
  }

  /** A string field from the failure body, when the backend sent one. */
  field(name: string): string | null {
    const value = this.detail[name];
    return typeof value === "string" && value.length > 0 ? value : null;
  }

  /**
   * What a reader is told. Never the raw backend text.
   *
   * The account-related messages are deliberately identical to one another
   * where the backend made them identical: repairing the distinction here would
   * undo the enumeration defence one layer up.
   */
  get userFacing(): string {
    switch (this.code) {
      case "INVALID_CREDENTIALS":
        return "Those details do not match an account.";
      case "EMAIL_NOT_VERIFIED":
        return "Verify your email address to continue.";
      case "VERIFICATION_TOKEN_INVALID":
      case "VERIFICATION_TOKEN_EXPIRED":
        return "That verification link is no longer valid. Request a new one.";
      case "RESET_TOKEN_INVALID":
      case "RESET_TOKEN_EXPIRED":
        return "That reset link is no longer valid. Request a new one.";
      case "WEAK_PASSWORD":
        return "Choose a longer passphrase — at least 12 characters.";
      case "RATE_LIMITED":
        return "Too many attempts. Wait a few minutes and try again.";
      case "CSRF_INVALID":
        return "That request could not be verified. Reload the page and try again.";
      case "INTELLIGENCE_CAPABILITY_NOT_IN_TIER":
        // The backend's own words. It already names the capability and the tier
        // and says the record is unchanged, and a rewrite here would be a
        // second, vaguer explanation of a decision made elsewhere.
        return (
          this.field("detail") ??
          "That detail is not included in your membership. The record is unchanged."
        );
      case "SESSION_REVOKED":
      case "NOT_AUTHENTICATED":
        return "Your session has ended. Sign in again.";
      case "PROVIDER_NOT_SUPPORTED":
        return "That provider has no integration. Only the sandbox provider is available.";
      case "PROVIDER_CALLBACK_REPLAYED":
        return "That authorisation has already been completed.";
      case "RETURN_PATH_NOT_PERMITTED":
        return "That return destination is not one this application uses.";
      case "PROVIDER_NOT_CONNECTED":
        return "No live connection to that provider.";
      case "PERSISTENCE_UNAVAILABLE":
        return "This deployment has no store configured and cannot accept changes.";
      default:
        return "That request could not be completed.";
    }
  }
}

interface CallOptions {
  readonly method?: "GET" | "POST" | "DELETE";
  readonly body?: unknown;
  readonly csrf?: string;
  /** Extra request headers. Used only by the provider callback, which binds to
   *  a flow through `X-NQFIN-Auth-State` / `X-NQFIN-Auth-Nonce` rather than
   *  through the session — the caller there is a provider redirect, not a
   *  member. */
  readonly headers?: Record<string, string>;
  /** Set-Cookie headers the backend returned, for a caller that must relay them. */
  readonly collectCookies?: string[];
}

async function call<T>(path: string, options: CallOptions = {}): Promise<T> {
  const { apiBaseUrl } = loadConfig();
  const jar = await cookies();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  const headers: Record<string, string> = { Accept: "application/json" };
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  if (options.csrf) headers["X-NQFIN-CSRF"] = options.csrf;
  Object.assign(headers, options.headers ?? {});
  const cookieHeader = jar
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join("; ");
  if (cookieHeader) headers.Cookie = cookieHeader;

  let response: Response;
  try {
    response = await fetch(`${apiBaseUrl}${path}`, {
      method: options.method ?? "GET",
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: controller.signal,
      // No retry, anywhere. Retrying a login multiplies the rate-limit
      // consumption; retrying a callback or a reset would replay a one-time
      // token and turn a success into a confusing failure.
      cache: "no-store",
    });
  } catch (error) {
    throw new ApiError(
      "UPSTREAM_UNREACHABLE",
      503,
      error instanceof Error && error.name === "AbortError"
        ? "the membership API did not respond in time"
        : "the membership API is unreachable",
    );
  } finally {
    clearTimeout(timer);
  }

  if (options.collectCookies) {
    for (const value of response.headers.getSetCookie?.() ?? []) {
      options.collectCookies.push(value);
    }
  }

  if (!response.ok) {
    let failure: ApiFailure = { code: "UPSTREAM_ERROR", detail: "" };
    try {
      const parsed = (await response.json()) as { detail?: ApiFailure | string };
      if (parsed?.detail && typeof parsed.detail === "object") failure = parsed.detail;
    } catch {
      // A non-JSON error body carries nothing the status does not.
    }
    throw new ApiError(
      failure.code,
      response.status,
      `membership API returned ${response.status}`,
      failure as unknown as Record<string, unknown>,
    );
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

const PREFIX = "/v1";

export const api = {
  signup: (body: { email: string; password: string; display_name?: string }) =>
    call<DeliveryOutcome>(`${PREFIX}/customers/signup`, { method: "POST", body }),

  verifyEmail: (token: string) =>
    call<{ status: string }>(`${PREFIX}/customers/verify-email`, {
      method: "POST",
      body: { token },
    }),

  login: (body: { email: string; password: string }, collectCookies: string[]) =>
    call<Customer>(`${PREFIX}/customers/login`, { method: "POST", body, collectCookies }),

  logout: (csrf: string, collectCookies: string[]) =>
    call<{ status: string }>(`${PREFIX}/customers/logout`, {
      method: "POST",
      csrf,
      collectCookies,
    }),

  requestPasswordReset: (email: string) =>
    call<DeliveryOutcome>(`${PREFIX}/customers/password-reset/request`, {
      method: "POST",
      body: { email },
    }),

  confirmPasswordReset: (token: string, password: string) =>
    call<{ status: string }>(`${PREFIX}/customers/password-reset/confirm`, {
      method: "POST",
      body: { token, password },
    }),

  me: () => call<Customer>(`${PREFIX}/customers/me`),

  sessions: () => call<SessionRow[]>(`${PREFIX}/customers/sessions`),

  revokeSession: (sessionId: string, csrf: string) =>
    call<{ status: string }>(`${PREFIX}/customers/sessions/${encodeURIComponent(sessionId)}`, {
      method: "DELETE",
      csrf,
    }),

  providers: () => call<Provider[]>(`${PREFIX}/providers`),

  authorizeProvider: (providerId: string, csrf: string, returnPath = "/portal/providers") =>
    call<{ authorization_url: string; state: string; nonce: string }>(
      `${PREFIX}/providers/${encodeURIComponent(providerId)}/authorize`,
      { method: "POST", body: { return_path: returnPath }, csrf },
    ),

  refreshProvider: (providerId: string, csrf: string) =>
    call<Entitlement>(`${PREFIX}/providers/${encodeURIComponent(providerId)}/refresh`, {
      method: "POST",
      csrf,
    }),

  disconnectProvider: (providerId: string, csrf: string) =>
    call<{ status: string }>(`${PREFIX}/providers/${encodeURIComponent(providerId)}/connection`, {
      method: "DELETE",
      csrf,
    }),

  /**
   * Complete a delegated authorisation.
   *
   * Called from the server and never from a browser. The state and nonce travel
   * as headers because that is what the endpoint binds on, and a browser
   * navigation cannot set headers — which is precisely why this step is
   * completed server-side rather than by redirecting the member at it.
   */
  completeProviderCallback: (state: string, nonce: string) =>
    call<{ status: string; return_path: string }>(`${PREFIX}/providers/callback`, {
      headers: { "X-NQFIN-Auth-State": state, "X-NQFIN-Auth-Nonce": nonce },
    }),

  plans: () => call<Plan[]>(`${PREFIX}/memberships/plans`),

  currentMembership: () => call<CurrentMembership>(`${PREFIX}/memberships/current`),

  accessRequests: () => call<AccessRequest[]>(`${PREFIX}/memberships/requests`),

  submitAccessRequest: (
    kind: "upgrade-requests" | "professional-access" | "enterprise-contact",
    body: {
      requested_tier?: string;
      reason?: string;
      organisation_name?: string;
      contact_context?: string;
      idempotency_key: string;
    },
    csrf: string,
  ) =>
    call<AccessRequest>(`${PREFIX}/memberships/${kind}`, { method: "POST", body, csrf }),

  // --- customer-safe intelligence ---------------------------------------
  //
  // The portal calls these and never `/v1/intelligence/*`. The internal family
  // requires a Principal, which a customer session cannot produce; routing the
  // portal through the facade keeps that boundary a fact about the code rather
  // than a convention.
  intelligenceSearch: (query: string, options: { kind?: string; context?: string } = {}) => {
    const search = new URLSearchParams({ query });
    if (options.kind) search.set("kind", options.kind);
    if (options.context) search.set("context", options.context);
    return call<CustomerSearchResponse>(`${PREFIX}/customer-intelligence/search?${search}`);
  },

  entityOverview: (entityId: string) =>
    call<CustomerEntityRelationshipsResponse>(`${PREFIX}/customer-intelligence/entities/${encodeURIComponent(entityId)}`),

  entityRelationships: (entityId: string, history = false) =>
    call<CustomerEntityRelationshipsResponse>(
      `${PREFIX}/customer-intelligence/entities/${encodeURIComponent(entityId)}/relationships` +
        (history ? "?history=true" : ""),
    ),

  entityClaims: (entityId: string) =>
    call<CustomerEntityClaimsResponse>(
      `${PREFIX}/customer-intelligence/entities/${encodeURIComponent(entityId)}/claims`,
    ),

  claimProvenance: (claimId: string) =>
    call<CustomerFirstAssertionResponse>(`${PREFIX}/customer-intelligence/claims/${encodeURIComponent(claimId)}`),

  claimCorroboration: (claimId: string) =>
    call<CustomerCorroborationResponse>(
      `${PREFIX}/customer-intelligence/claims/${encodeURIComponent(claimId)}/corroboration`,
    ),

  claimContradictions: (claimId: string) =>
    call<CustomerContradictionsResponse>(
      `${PREFIX}/customer-intelligence/claims/${encodeURIComponent(claimId)}/contradictions`,
    ),

  claimRevisions: (claimId: string) =>
    call<CustomerRevisionChain>(
      `${PREFIX}/customer-intelligence/claims/${encodeURIComponent(claimId)}/supersession`,
    ),

  sourceProfile: (sourceId: string) =>
    call<CustomerSourceResponse>(
      `${PREFIX}/customer-intelligence/sources/${encodeURIComponent(sourceId)}`,
    ),

  entitlements: () => call<Entitlement[]>(`${PREFIX}/entitlements`),

  decideRights: (body: {
    fixture_id: string;
    competition_id: string;
    jurisdiction: string;
    requested_action: string;
    device_id?: string;
  }) => call<RightsDecision>(`${PREFIX}/rights/decide`, { method: "POST", body }),

  /** Every fixture in force, as the match domain holds it. Says nothing about
   *  whether any of them may be streamed — that is the rights engine's answer
   *  and is asked separately. */
  wallFixtures: () => call<WallFixtures>(`${PREFIX}/wall/fixtures`),

  /** The playback slots this member holds right now. */
  reservations: () => call<Reservation[]>(`${PREFIX}/rights/reservations`),

  /** Give a slot back, so its capacity is free immediately rather than when the
   *  lease lapses. Scoped to the owner on the server — a slot identifier
   *  travels through a client and is not a secret. */
  releaseStream: (slotId: string, csrf: string) =>
    call<ReleaseOutcome>(`${PREFIX}/rights/reservations/${encodeURIComponent(slotId)}`, {
      method: "DELETE",
      csrf,
    }),

  /** Take a playback slot for one fixture.
   *
   * Arrives with the tile that needs it. Until M6.5 there was no authorised
   * read path to a fixture, so this method would have had nothing to name — a
   * client method nothing can call is the unreachable-code pattern this
   * repository keeps finding. */
  reserveStream: (
    body: {
      fixture_id: string;
      competition_id: string;
      jurisdiction: string;
      requested_action: string;
      device_id?: string;
      content_id?: string;
    },
    csrf: string,
  ) => call<ReservationOutcome>(`${PREFIX}/rights/reserve`, { method: "POST", body, csrf }),
};

/** Run a call and return either its value or a rendered failure. */
export async function attempt<T>(
  run: () => Promise<T>,
): Promise<{ ok: true; value: T } | { ok: false; error: ApiError }> {
  try {
    return { ok: true, value: await run() };
  } catch (error: unknown) {
    if (error instanceof ApiError) return { ok: false, error };
    if (error instanceof ConfigurationError) {
      return { ok: false, error: new ApiError("UNCONFIGURED", 500, error.message) };
    }
    throw error;
  }
}

/** The signed-in member, or null. Never throws for an absent session. */
export async function currentCustomer(): Promise<Customer | null> {
  const result = await attempt(() => api.me());
  return result.ok ? result.value : null;
}
