import "server-only";

import { cookies } from "next/headers";

/**
 * Where an in-flight provider authorisation is kept.
 *
 * **Deliberately not in `actions.ts`.** That file carries `"use server"`, which
 * makes every export a remotely-callable endpoint — so exporting `readFlow`
 * from it would publish an endpoint that returns the state and nonce to anybody
 * who asks. Those two values are the entire binding between a callback and a
 * member; handing them to a browser would defeat the reason the flow is carried
 * in an HttpOnly cookie rather than a query parameter.
 *
 * `server-only` makes the mistake a build failure rather than a review note: a
 * client component that imports this will not compile.
 */

const FLOW_COOKIE = "nqfin_provider_flow";
const FLOW_ERROR_COOKIE = "nqfin_provider_flow_error";

/** Scoped to the one path that uses it, so it is not attached to every request. */
const COOKIE_PATH = "/portal/providers";

export interface ProviderFlow {
  provider: string;
  state: string;
  nonce: string;
  /** Whose flow this is. Checked again on approval, so a cookie replayed into
   *  another member's browser cannot complete a link against their account. */
  customer: string;
}

function options(maxAge: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    path: COOKIE_PATH,
    secure: process.env.NQFIN_SECURE_COOKIES !== "false",
    maxAge,
  };
}

export async function writeFlow(flow: ProviderFlow): Promise<void> {
  // Ten minutes. The window is one consent decision; a flow left open for hours
  // is one somebody can return to on a shared machine.
  (await cookies()).set(FLOW_COOKIE, JSON.stringify(flow), options(600));
}

export async function readFlow(): Promise<ProviderFlow | null> {
  const raw = (await cookies()).get(FLOW_COOKIE)?.value;
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ProviderFlow>;
    if (!parsed.provider || !parsed.state || !parsed.nonce || !parsed.customer) return null;
    return parsed as ProviderFlow;
  } catch {
    // A cookie this cannot parse is one somebody edited. Treat it as no flow
    // rather than as a malformed one.
    return null;
  }
}

export async function clearFlow(): Promise<void> {
  (await cookies()).delete({ name: FLOW_COOKIE, path: COOKIE_PATH });
}

/** A refusal, carried across one redirect and then gone.
 *
 * Not a query parameter: the consent page is reached by redirect, and an error
 * in the URL would sit in history and be re-shown on every later visit to a
 * page whose whole job is to describe the *current* flow. */
export async function setFlowError(message: string): Promise<void> {
  (await cookies()).set(FLOW_ERROR_COOKIE, message, options(60));
}

export async function takeFlowError(): Promise<string | null> {
  const jar = await cookies();
  const value = jar.get(FLOW_ERROR_COOKIE)?.value ?? null;
  if (value) jar.delete({ name: FLOW_ERROR_COOKIE, path: COOKIE_PATH });
  return value;
}
