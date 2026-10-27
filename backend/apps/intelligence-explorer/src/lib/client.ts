import "server-only";

import { ConfigurationError, loadConfig } from "@/lib/config";
import type {
  BlockedProjection,
  Contradiction,
  Corroboration,
  EntityClaim,
  EntityMatch,
  Envelope,
  FirstAssertion,
  GlobalSearch,
  PendingMention,
  RelationshipEdge,
  RelationshipExplanation,
  RevisionChain,
  SearchEnvelope,
  SourceClaim,
  SourceDetail,
} from "@/lib/types";

/**
 * The only path from this application to NQ-FIN.
 *
 * Server-only, so the credential never reaches a browser. Every page renders on
 * the server and the browser talks to this app, never to the API.
 */

const TIMEOUT_MS = 10_000;

/** Backend failures, surfaced by code rather than by message. */
export class ApiError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    message: string,
  ) {
    super(message);
  }

  /**
   * What a reader should be told. Deliberately never the raw backend text:
   * an exception message can carry storage detail, and this string is rendered.
   */
  get userFacing(): string {
    switch (this.code) {
      case "PROJECTION_SNAPSHOT_UNAVAILABLE":
        return "No relationship projection has been built for this deployment yet. Relationship views are unavailable until one is.";
      case "CLAIM_NOT_FOUND":
        return "No claim with that identifier.";
      case "ENTITY_NOT_FOUND":
        return "No entity with that identifier.";
      case "RELATIONSHIP_NOT_FOUND":
        return "No projected relationship with that identifier.";
      case "SOURCE_NOT_FOUND":
        return "No source with that identifier.";
      case "INVALID_CURSOR":
        return "That page cursor is not one this API issued.";
      case "INVALID_INTERVAL":
        return "The end of the window must be after its start.";
      case "UNAUTHENTICATED":
        return "The explorer's credential was rejected. Check NQFIN_API_KEY.";
      case "FORBIDDEN":
        return "The explorer's credential lacks read access.";
      default:
        return "The intelligence API could not answer that request.";
    }
  }
}

interface RequestOptions {
  readonly params?: Record<string, string | number | boolean | undefined>;
}

async function get<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { baseUrl, apiKey } = loadConfig();
  const url = new URL(`${baseUrl}${path}`);
  for (const [key, value] of Object.entries(options.params ?? {})) {
    if (value !== undefined) url.searchParams.set(key, String(value));
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(url, {
      // No retry. A 401, 403 or 422 will fail identically however many times it
      // is repeated, and retrying an authorization failure only multiplies the
      // audit entries.
      headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
      signal: controller.signal,
      cache: "no-store",
    });
  } catch (error) {
    throw new ApiError(
      "UPSTREAM_UNREACHABLE",
      503,
      error instanceof Error && error.name === "AbortError"
        ? "the intelligence API did not respond in time"
        : "the intelligence API is unreachable",
    );
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    if (response.status === 401) throw new ApiError("UNAUTHENTICATED", 401, "credential rejected");
    if (response.status === 403) throw new ApiError("FORBIDDEN", 403, "read access denied");
    let code = "UPSTREAM_ERROR";
    try {
      const body = (await response.json()) as { detail?: { code?: string } };
      if (body?.detail?.code) code = body.detail.code;
    } catch {
      // A non-JSON error body is itself uninformative; the status carries it.
    }
    throw new ApiError(code, response.status, `intelligence API returned ${response.status}`);
  }
  return (await response.json()) as T;
}

const PREFIX = "/v1/intelligence";

export const api = {
  firstAssertions: (params: { as_of?: string; cursor?: string; limit?: number } = {}) =>
    get<Envelope<FirstAssertion>>(`${PREFIX}/provenance/first-assertions`, { params }),

  corroboration: (claimId: string) =>
    get<Envelope<Corroboration>>(`${PREFIX}/claims/${encodeURIComponent(claimId)}/corroboration`),

  contradictions: (claimId: string, params: { as_of?: string } = {}) =>
    get<Envelope<Contradiction>>(
      `${PREFIX}/claims/${encodeURIComponent(claimId)}/contradictions`,
      { params },
    ),

  supersession: (claimId: string) =>
    get<Envelope<RevisionChain>>(`${PREFIX}/claims/${encodeURIComponent(claimId)}/supersession`),

  currentRelationships: (entityId: string, asOf: string, params: { cursor?: string } = {}) =>
    get<Envelope<RelationshipEdge>>(
      `${PREFIX}/entities/${encodeURIComponent(entityId)}/relationships/current`,
      { params: { as_of: asOf, ...params } },
    ),

  relationshipHistory: (entityId: string, start: string, end: string) =>
    get<Envelope<RelationshipEdge>>(
      `${PREFIX}/entities/${encodeURIComponent(entityId)}/relationships/history`,
      { params: { start, end } },
    ),

  relationship: (edgeId: string, params: { as_of?: string } = {}) =>
    get<Envelope<RelationshipExplanation>>(
      `${PREFIX}/relationships/${encodeURIComponent(edgeId)}`,
      { params },
    ),

  propositionClaims: (entityId: string, params: { include_superseded?: boolean } = {}) =>
    get<Envelope<EntityClaim>>(
      `${PREFIX}/entities/${encodeURIComponent(entityId)}/proposition-claims`,
      { params },
    ),

  pendingMentions: (params: { cursor?: string; limit?: number } = {}) =>
    get<Envelope<PendingMention>>(`${PREFIX}/mentions/pending`, { params }),

  blockedProjections: (params: { cursor?: string; limit?: number } = {}) =>
    get<Envelope<BlockedProjection>>(`${PREFIX}/projections/blocked`, { params }),

  entitySearch: (
    query: string,
    params: { kind?: string; context?: string; cursor?: string; limit?: number } = {},
  ) => get<SearchEnvelope<EntityMatch>>(`${PREFIX}/entities/search`, { params: { query, ...params } }),

  globalSearch: (query: string, params: { limit?: number } = {}) =>
    get<GlobalSearch>(`${PREFIX}/search`, { params: { query, ...params } }),

  source: (sourceId: string) =>
    get<SourceDetail>(`${PREFIX}/sources/${encodeURIComponent(sourceId)}`),

  sourceClaims: (sourceId: string, params: { cursor?: string; limit?: number } = {}) =>
    get<Envelope<SourceClaim>>(`${PREFIX}/sources/${encodeURIComponent(sourceId)}/claims`, {
      params,
    }),
};

/** Run a call and return either its value or a rendered failure. */
export async function attempt<T>(
  call: () => Promise<T>,
): Promise<{ ok: true; value: T } | { ok: false; error: ApiError }> {
  try {
    return { ok: true, value: await call() };
  } catch (error) {
    if (error instanceof ApiError) return { ok: false, error };
    if (error instanceof ConfigurationError) {
      return { ok: false, error: new ApiError("UNCONFIGURED", 500, error.message) };
    }
    throw error;
  }
}
