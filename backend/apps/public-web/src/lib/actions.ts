"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { ApiError, api, currentCustomer } from "@/lib/client";
import { SANDBOX_PROVIDER } from "@/lib/providers";
import { clearFlow, readFlow, setFlowError, writeFlow } from "@/lib/provider-flow";

/**
 * Every write the browser can cause, running on the server.
 *
 * The session cookie is issued by the backend and relayed here onto this
 * origin, so the browser holds an HttpOnly cookie for `public-web` and never a
 * bearer token. That is what lets the backend keep `SameSite=Lax`: a direct
 * cross-origin call would have needed `SameSite=None`, which is the protection
 * being relied on.
 *
 * Failures come back as a stable code for the page to render. Nothing here
 * repairs a distinction the backend deliberately removed — a wrong password and
 * an unknown address answer the same way, and reinstating the difference at
 * this layer would undo the enumeration defence one level up.
 */

export interface ActionResult {
  readonly ok: boolean;
  readonly code?: string;
  readonly message?: string;
}

function failure(error: unknown): ActionResult {
  if (error instanceof ApiError) return { ok: false, code: error.code, message: error.userFacing };
  throw error;
}

/** Copy the backend's Set-Cookie onto this origin. */
async function relay(setCookies: string[]): Promise<void> {
  const jar = await cookies();
  for (const raw of setCookies) {
    const [pair] = raw.split(";");
    const [name, ...rest] = (pair ?? "").split("=");
    if (!name) continue;
    const value = rest.join("=");
    const lower = raw.toLowerCase();
    if (!value || lower.includes("max-age=0")) {
      jar.delete(name.trim());
      continue;
    }
    jar.set(name.trim(), value, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      secure: process.env.NQFIN_SECURE_COOKIES !== "false",
    });
  }
}

export async function signupAction(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  let outcome;
  try {
    outcome = await api.signup({
      email: String(form.get("email") ?? ""),
      password: String(form.get("password") ?? ""),
      display_name: String(form.get("display_name") ?? ""),
    });
  } catch (error) {
    return failure(error);
  }

  // The same message whether or not the address was already registered — the
  // difference would be the disclosure.
  //
  // But it must not be the same message whether or not anything was sent. This
  // deployment may have no email transport configured, in which case the
  // account exists, no message was written to any inbox, and telling somebody
  // to go and check one leaves them waiting for something that will never
  // arrive. That state shipped once; saying so is the fix.
  if (outcome.delivery === "not_configured") {
    return {
      ok: true,
      message:
        "Your account was created. This deployment has no email transport configured, " +
        "so no verification message was sent — an administrator must verify the address " +
        "before you can sign in.",
    };
  }
  return { ok: true, message: "Check your inbox for a verification link." };
}

export async function verifyEmailAction(
  _prev: ActionResult,
  form: FormData,
): Promise<ActionResult> {
  try {
    await api.verifyEmail(String(form.get("token") ?? ""));
  } catch (error) {
    return failure(error);
  }
  return { ok: true, message: "Your email address is verified. You can sign in." };
}

export async function loginAction(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const setCookies: string[] = [];
  try {
    await api.login(
      {
        email: String(form.get("email") ?? ""),
        password: String(form.get("password") ?? ""),
      },
      setCookies,
    );
  } catch (error) {
    return failure(error);
  }
  await relay(setCookies);
  redirect("/portal");
}

export async function logoutAction(csrf: string): Promise<void> {
  const setCookies: string[] = [];
  try {
    await api.logout(csrf, setCookies);
  } catch {
    // Signing out twice is not an error, and a failed sign-out must still clear
    // the cookie here rather than leaving somebody apparently signed in.
  }
  await relay(setCookies);
  (await cookies()).delete("nqfin_session");
  redirect("/login");
}

export async function requestResetAction(
  _prev: ActionResult,
  form: FormData,
): Promise<ActionResult> {
  let outcome;
  try {
    outcome = await api.requestPasswordReset(String(form.get("email") ?? ""));
  } catch (error) {
    return failure(error);
  }
  return {
    ok: true,
    message:
      outcome.delivery === "not_configured"
        ? "This deployment has no email transport configured, so no reset message was sent. " +
          "An administrator must reset the password directly."
        : "If that address has an account, a reset link has been sent.",
  };
}

export async function confirmResetAction(
  _prev: ActionResult,
  form: FormData,
): Promise<ActionResult> {
  try {
    await api.confirmPasswordReset(
      String(form.get("token") ?? ""),
      String(form.get("password") ?? ""),
    );
  } catch (error) {
    return failure(error);
  }
  // Deliberately not signed in. The link may have been read by whoever caused
  // the reset, so completing it proves possession of the link and nothing more.
  return { ok: true, message: "Password changed. Sign in with your new passphrase." };
}

export async function revokeSessionAction(sessionId: string, csrf: string): Promise<ActionResult> {
  try {
    await api.revokeSession(sessionId, csrf);
  } catch (error) {
    return failure(error);
  }
  return { ok: true, message: "Session revoked." };
}

export async function linkProviderAction(providerId: string, csrf: string): Promise<ActionResult> {
  try {
    // Start the delegated flow. NQ-FIN collects nothing — the member
    // authenticates at the provider and returns with a grant it issued.
    const started = await api.authorizeProvider(providerId, csrf);
    // The sandbox stands in for a provider-hosted page. A real integration
    // redirects the browser to `started.authorization_url`; nothing else in the
    // flow changes, which is the point of building against a sandbox first.
    return {
      ok: true,
      message: `Authorisation started at ${new URL(started.authorization_url).host}.`,
    };
  } catch (error) {
    return failure(error);
  }
}

export async function refreshProviderAction(
  providerId: string,
  csrf: string,
): Promise<ActionResult> {
  try {
    await api.refreshProvider(providerId, csrf);
  } catch (error) {
    return failure(error);
  }
  return { ok: true, message: "Entitlement refreshed." };
}

export async function disconnectProviderAction(
  providerId: string,
  csrf: string,
): Promise<ActionResult> {
  try {
    await api.disconnectProvider(providerId, csrf);
  } catch (error) {
    return failure(error);
  }
  return { ok: true, message: "Provider disconnected. Rights decisions now fail closed." };
}

/**
 * Give a playback slot back.
 *
 * The capacity is free immediately rather than when the lease lapses, which is
 * the difference between a member closing four tiles to open a fifth and a
 * member waiting out a timer for capacity they stopped using.
 *
 * `released: false` is reported, not raised. A member releasing a slot that had
 * already lapsed has done nothing wrong, and an error there would train the
 * interface to ignore errors.
 */
export async function releaseStreamAction(slotId: string, csrf: string): Promise<ActionResult> {
  let outcome;
  try {
    outcome = await api.releaseStream(slotId, csrf);
  } catch (error) {
    return failure(error);
  }
  return {
    ok: true,
    message: outcome.released
      ? "Stream released. That slot is free now."
      : "That slot had already been released or its lease had lapsed.",
  };
}

/**
 * Ask for a stream on one fixture, and take the slot if the answer is yes.
 *
 * The fixture and competition identifiers come from the wall's own API response
 * — never assembled here. The competition is the *match-domain* identifier, and
 * the rights engine matches entitlements against a rights holder's licence
 * term, so a fixture whose competition has not been mapped to a licence refuses
 * with `COMPETITION_NOT_COVERED` and metadata-only. That is fail-closed and
 * correct: the alternative is this layer inventing a licence key.
 */
export async function reserveFixtureAction(
  input: { fixtureId: string; competitionId: string; jurisdiction: string; deviceId?: string },
  csrf: string,
): Promise<ActionResult & { reserved?: boolean }> {
  let outcome;
  try {
    outcome = await api.reserveStream(
      {
        fixture_id: input.fixtureId,
        competition_id: input.competitionId,
        jurisdiction: input.jurisdiction,
        requested_action: "LIVE_VIEW",
        device_id: input.deviceId,
      },
      csrf,
    );
  } catch (error) {
    return failure(error);
  }
  // The decision's own reasons, never a sentence invented here. A tile refused
  // for capacity is a first-class product state and stays on the wall.
  const reasons = outcome.decision.reason_codes.join(", ");
  return {
    ok: true,
    reserved: outcome.reserved,
    message: outcome.reserved
      ? outcome.renewed
        ? "Already playing on this device; the lease was extended."
        : "Stream opened."
      : `No stream: ${reasons || "the rights service returned no reason"}.`,
  };
}

// --- sandbox provider linking -------------------------------------------
//
// The delegated flow, completed honestly.
//
// A real integration redirects the member to the provider's own consent page.
// The sandbox has no such page — `authorization_url` points at
// `sandbox.provider.invalid`, a reserved domain that never resolves — so
// redirecting a browser there is a dead end. And the callback binds on headers,
// which a browser navigation cannot set.
//
// So NQ-FIN hosts the consent step itself and says so on the page. That keeps
// the property the whole design rests on — no broadcaster credential is ever
// requested, received or stored — while making the flow something a member can
// actually complete.
//
// The state and nonce travel in a short-lived HttpOnly cookie rather than in
// the URL. A query parameter would sit in browser history, in the referrer of
// anything the consent page loads, and in any access log between here and the
// browser; the flow secret is what binds the callback to this member, so none
// of those are acceptable places for it to rest.

/** Begin the flow, then send the member to NQ-FIN's own consent page. */
export async function startSandboxLinkAction(csrf: string): Promise<ActionResult> {
  const customer = await currentCustomer();
  if (!customer) return { ok: false, message: "Sign in again to link a provider." };

  let started;
  try {
    started = await api.authorizeProvider(SANDBOX_PROVIDER, csrf);
  } catch (error) {
    return failure(error);
  }

  await writeFlow({
    provider: SANDBOX_PROVIDER,
    state: started.state,
    nonce: started.nonce,
    customer: customer.customer_id,
  });
  redirect("/portal/providers/sandbox/consent");
}

/** Approve. The callback is completed here, on the server, inside one request. */
export async function approveSandboxLinkAction(): Promise<ActionResult> {
  const flow = await readFlow();
  if (!flow) {
    return {
      ok: false,
      message: "That authorisation is no longer in progress. Start the link again.",
    };
  }

  const customer = await currentCustomer();
  if (!customer) return { ok: false, message: "Sign in again to finish linking." };
  if (customer.customer_id !== flow.customer) {
    // The signed-in member is not the one who started this flow. Refuse and
    // discard it rather than linking a provider to whoever happens to be here.
    await clearFlow();
    return { ok: false, message: "That authorisation belongs to a different account." };
  }

  try {
    await api.completeProviderCallback(flow.state, flow.nonce);
  } catch (error) {
    // Consumed-or-not is the backend's decision. Whatever it says, the flow is
    // over: a state that failed is a state that must not be retried, because a
    // retry is exactly the replay the single-use insert exists to lose.
    await clearFlow();
    return failure(error);
  }

  await clearFlow();
  redirect("/portal/providers");
}

/** Decline. Nothing is created, and the flow is discarded rather than left open. */
export async function cancelSandboxLinkAction(): Promise<ActionResult> {
  await clearFlow();
  redirect("/portal/providers");
}

export async function disconnectSandboxAction(csrf: string): Promise<ActionResult> {
  return disconnectProviderAction(SANDBOX_PROVIDER, csrf);
}

export async function refreshSandboxAction(csrf: string): Promise<ActionResult> {
  return refreshProviderAction(SANDBOX_PROVIDER, csrf);
}

/**
 * Form-shaped wrappers for the consent page.
 *
 * A `<form action=...>` must return nothing, which leaves nowhere to put a
 * refusal. The reason travels in a one-shot HttpOnly cookie rather than a query
 * parameter: the consent page is reached by redirect, and an error in the URL
 * would persist in history and be re-shown on every later visit to a page whose
 * whole job is to describe the *current* flow.
 *
 * Progressive enhancement is the reason these exist at all. The consent step is
 * the one place in this product where a member authorises something, and it
 * should not require JavaScript to work.
 */
export async function approveSandboxLinkForm(): Promise<void> {
  const result = await approveSandboxLinkAction();
  // Only reached when the action refused; success redirects and never returns.
  if (result && !result.ok) {
    await setFlowError(result.message ?? "That authorisation failed.");
  }
  redirect("/portal/providers/sandbox/consent");
}

export async function cancelSandboxLinkForm(): Promise<void> {
  await cancelSandboxLinkAction();
}


/**
 * Submit an access request.
 *
 * Returns the backend's stable error code alongside the message, because
 * IDEMPOTENCY_CONFLICT needs to be shown as itself. Flattening it into a
 * generic failure would tell a member to retry into the same wall.
 */
export async function submitAccessRequestAction(input: {
  kind: "upgrade-requests" | "professional-access" | "enterprise-contact";
  csrf: string;
  idempotency_key: string;
  requested_tier?: string;
  reason?: string;
  organisation_name?: string;
  contact_context?: string;
}): Promise<ActionResult & { code?: string }> {
  const { kind, csrf, ...body } = input;
  try {
    await api.submitAccessRequest(kind, body, csrf);
  } catch (error) {
    if (error instanceof ApiError) {
      return { ok: false, message: error.userFacing, code: error.code };
    }
    return failure(error);
  }
  return { ok: true, message: "Request submitted." };
}
