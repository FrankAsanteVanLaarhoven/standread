/**
 * The assembled NQ-FIN client.
 * ----------------------------
 * One object, bound to one set of transport dependencies, exposing only routes
 * that were audited against `NQ-FIN@4fd17ec`. Nothing here is speculative: a
 * method exists because a route exists.
 *
 * Nothing in this file is imported by a component. Route handlers and server
 * components call it; the browser talks to `/api/*` on this app, and this app
 * talks to NQ-FIN. That indirection is not ceremony — it is what keeps the
 * backend's `SameSite=Lax` session cookie viable and the backend origin out of
 * the client bundle.
 *
 * INT-1 stops here deliberately. No existing component, hook or route handler
 * has been changed to use any of this.
 */
import { loadConfig } from "./config.ts"
import type { NqFinConfig } from "./config.ts"
import type { TransportDeps } from "./server.ts"
import { attempt } from "./server.ts"

import * as customers from "./customers.ts"
import * as memberships from "./memberships.ts"
import * as rights from "./rights.ts"
import * as reservations from "./reservations.ts"
import * as fixtures from "./fixtures.ts"
import * as entities from "./entities.ts"
import * as graph from "./graph.ts"
import * as claims from "./claims.ts"
import { readViewer } from "./auth.ts"

/**
 * Bind the transport to a cookie source and a fetch.
 *
 * Both are injected so this layer can be exercised without a Next server. The
 * Next binding lives in `nextDeps()` below and imports `next/headers` lazily —
 * a static import would make every test that touches this file require a
 * request scope.
 */
export function createClient(deps: TransportDeps) {
  return {
    deps,

    /* identity */
    signup: (body: Parameters<typeof customers.signup>[0]) => customers.signup(body, deps),
    verifyEmail: (token: string) => customers.verifyEmail(token, deps),
    login: (body: Parameters<typeof customers.login>[0], collectCookies: string[]) =>
      customers.login(body, collectCookies, deps),
    logout: (csrf: string, collectCookies: string[]) => customers.logout(csrf, collectCookies, deps),
    requestPasswordReset: (email: string) => customers.requestPasswordReset(email, deps),
    confirmPasswordReset: (token: string, password: string) =>
      customers.confirmPasswordReset(token, password, deps),
    me: () => customers.me(deps),
    sessions: () => customers.sessions(deps),
    revokeSession: (sessionId: string, csrf: string) => customers.revokeSession(sessionId, csrf, deps),
    viewer: () => readViewer(deps),

    /* membership */
    plans: () => memberships.plans(deps),
    currentMembership: () => memberships.current(deps),
    accessRequests: () => memberships.requests(deps),
    submitUpgradeRequest: (body: Parameters<typeof memberships.submitUpgradeRequest>[0], csrf: string) =>
      memberships.submitUpgradeRequest(body, csrf, deps),
    entitlements: () => memberships.entitlements(deps),

    /* rights + reservations */
    decideRights: (body: rights.RightsRequest) => rights.decide(body, deps),
    reserveStream: (body: rights.RightsRequest, csrf: string) => reservations.reserve(body, csrf, deps),
    reservations: () => reservations.list(deps),
    releaseStream: (slotId: string, csrf: string) => reservations.release(slotId, csrf, deps),

    /* football + intelligence */
    wallFixtures: () => fixtures.wallFixtures(deps),
    searchEntities: (query: string) => entities.search(query, deps),
    entity: (entityId: string) => entities.entity(entityId, deps),
    entityClaims: (entityId: string) => entities.entityClaims(entityId, deps),
    entityAliases: (entityId: string) => entities.entityAliases(entityId, deps),
    relationships: (entityId: string) => graph.relationships(entityId, deps),
    currentRelationships: (entityId: string) => graph.currentRelationships(entityId, deps),
    relationshipHistory: (entityId: string) => graph.relationshipHistory(entityId, deps),
    corroboration: (claimId: string) => claims.corroboration(claimId, deps),
    contradictions: (claimId: string) => claims.contradictions(claimId, deps),
    supersession: (claimId: string) => claims.supersession(claimId, deps),
    source: (sourceId: string) => claims.source(sourceId, deps),
  }
}

export type NqFinClient = ReturnType<typeof createClient>

/**
 * Transport dependencies for a Next request scope.
 *
 * `next/headers` is imported at call time rather than module load, so importing
 * this module outside a request (a test, a script) is not itself an error.
 */
export async function nextDeps(config: NqFinConfig = loadConfig()): Promise<TransportDeps> {
  return {
    config,
    fetchImpl: fetch,
    cookieHeader: async () => {
      const { cookies } = await import("next/headers")
      const jar = await cookies()
      return jar
        .getAll()
        .map((c) => `${c.name}=${c.value}`)
        .join("; ")
    },
  }
}

/** The client for the current Next request. */
export async function nqfin(): Promise<NqFinClient> {
  return createClient(await nextDeps())
}

export { attempt }
