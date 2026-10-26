# NQ-FIN — Football Reality Engine

An intelligence platform for football. NQ-FIN fuses live match state, tactical
simulation (2D + 3D), entity dossiers, an investigation graph, a session
recorder, and a role-aware Hypothesis Intelligence desk into a single
"operating system" for anyone who thinks seriously about the game — journalists,
pundits, analysts, clubs, governance bodies, players, coaches, gamers, and fans.

> **Provenance-first.** Every derived or hypothetical surface is explicitly
> labelled. The platform never presents a simulation, projection, or analyst
> hypothesis as observed fact. This is a product principle, not a disclaimer.

---

## Table of contents

1. [What it is / who it's for](#1-what-it-is--who-its-for)
2. [Architecture at a glance](#2-architecture-at-a-glance)
3. [Tech stack](#3-tech-stack)
4. [Repository layout](#4-repository-layout)
5. [The intelligent backend layer](#5-the-intelligent-backend-layer)
6. [Frontend ⇄ backend sync model](#6-frontend--backend-sync-model)
7. [Authentication & tiers](#7-authentication--tiers)
8. [Environment variables](#8-environment-variables)
9. [Recommended wiring process (zero → production)](#9-recommended-wiring-process-zero--production)
10. [Local development](#10-local-development)
11. [Production deployment](#11-production-deployment)
12. [Security model](#12-security-model)
13. [Troubleshooting](#13-troubleshooting)

---

## 1. What it is / who it's for

NQ-FIN presents itself as a desktop-style **OS shell** with four primary
workspaces ("services") and a set of global overlays.

| Surface | Purpose |
| --- | --- |
| **God View** | Command center: live fixtures, entities, watchlist, jump-off points. |
| **Night League** | The playable league inside the same shell: the public Fantasy list, a 15-player squad, the pitch, tactics marks, the kick, and the season gap. Prices and scores stay labelled as that public list. Open without an account via `?context=league`. |
| **Reality Engine** | Per-fixture deep dive: live state, the Tactical Board (2D/3D), recorder, intelligence. |
| **Investigation** | A relationship/lineage graph for connecting entities and claims. |
| **Match Theatre** (overlay) | A focused "watch" window for a single fixture, deep-linkable via `?watch=`. |
| **Entity Dossier** (overlay) | A profile card for any player/club/official, deep-linkable via `?entity=kind:id`. |
| **Registry** (overlay) | Command-palette search (Cmd/Ctrl+K) across all entities. |

Audiences and how they use it are enumerated in [`MANUAL.md`](./MANUAL.md).

## 2. Architecture at a glance

```
┌────────────────────────────────────────────────────────────────┐
│  Browser (Next.js App Router, React 19, client components)       │
│                                                                  │
│  app/            → landing (/) + app shell (/app) + auth pages   │
│  components/os/  → OS shell, workspaces, tactical board, 3D       │
│  components/auth → tier context, portals, gating                 │
│  lib/client/api  → SWR hooks (read model for the UI)             │
└───────────────┬──────────────────────────────────────────────┬─┘
                │ fetch (SWR)                     server actions │
                ▼                                                ▼
┌────────────────────────────┐            ┌────────────────────────┐
│  Route handlers (app/api/*) │            │  Server actions         │
│  fixtures, scene, status,   │            │  app/actions/profile.ts │
│  entities, graph, …         │            │  (getUserId + Drizzle)  │
└──────────────┬─────────────┘            └───────────┬────────────┘
               │                                       │
               ▼                                       ▼
       ┌───────────────┐                   ┌────────────────────────┐
       │  Domain/data  │                   │  Better Auth  +  Neon   │
       │  layer (lib)  │                   │  (pg Pool, Drizzle ORM) │
       └───────────────┘                   └────────────────────────┘
                                                     │
                                              ┌──────┴───────┐
                                              │  Neon        │
                                              │  Postgres    │
                                              └──────────────┘
```

Two data planes:

- **Read plane (public, cached):** the UI reads match/entity data through SWR
  hooks in `lib/client/api` that hit `app/api/*` route handlers. This is what
  makes the OS feel live.
- **Identity plane (per-user, authenticated):** accounts, sessions, and the
  tier/profile record flow through **Better Auth** and **Drizzle** over a single
  shared **Neon** `pg` Pool. Every user-scoped query filters by `userId`.

## 3. Tech stack

- **Framework:** Next.js 16 (App Router), React 19, TypeScript.
- **Styling:** Tailwind CSS v4 (`@theme` tokens in `app/globals.css`), Geist font.
- **Data fetching:** SWR (client read model).
- **Database:** Neon Postgres.
- **ORM:** Drizzle (`drizzle-orm/node-postgres`).
- **Auth:** Better Auth (email + password), sharing the same `pg` Pool as Drizzle.
- **3D:** react-three-fiber + drei (Tactical 3D stadium).
- **Animation:** Framer Motion.
- **AI (optional):** Vercel AI Gateway for generative intelligence briefs.

## 4. Repository layout

```
app/
  page.tsx                     # Landing page (public marketing + capability trailer)
  app/page.tsx                 # The product: TierProvider + OsShell
  sign-in/page.tsx             # Sign in (redirects authed users)
  sign-up/page.tsx             # Sign up (pre-signup questionnaire + tier pick)
  account/page.tsx             # Account & tier portal (session-gated)
  actions/profile.ts           # Server actions: profile + tier (getUserId pattern)
  api/
    auth/[...all]/route.ts     # Better Auth HTTP handler
    <domain>/route.ts          # fixtures, scene, status, entities, graph, …
components/
  os/                          # OS shell + workspaces + tactical board + 3D
  auth/                        # tier-context, tier-cards, portals, gating, chip
lib/
  auth.ts                      # Better Auth server config (load-bearing)
  auth-client.ts               # Better Auth React client
  session.ts                   # getSessionContext(): session + tier for RSC
  tiers.ts                     # Tier capability matrix + recommendation engine
  db/
    index.ts                   # Drizzle client + shared pg Pool
    schema.ts                  # Better Auth tables + profile table
  client/api.ts                # SWR read-model hooks
  tactical/                    # recorder, report, intel engines
README.md                      # This file
MANUAL.md                      # Per-section user manual
```

## 5. The intelligent backend layer

The "intelligent backend layer" is the identity + intelligence plane that
personalizes and gates the experience. It has four parts:

### 5.1 Persistence (Neon + Drizzle)

- One `pg` Pool (`lib/db/index.ts`) is shared by Better Auth and Drizzle — one
  connection, one source of truth.
- Schema (`lib/db/schema.ts`): the four Better Auth tables (`user`, `session`,
  `account`, `verification`) plus the app `profile` table (`tier`, `role`,
  `orgName`, `purpose`, `useCases`, `onboardingComplete`).
- DDL is applied through the Neon MCP (one statement per call). Drizzle Kit
  migrations are **not** used in this project.

### 5.2 Identity (Better Auth)

- Email + password only. Sessions are cookie-based.
- `lib/auth.ts` is load-bearing: it wires the `pg` Pool, a `baseURL` cascade
  (`BETTER_AUTH_URL → VERCEL_PROJECT_PRODUCTION_URL → VERCEL_URL → V0_RUNTIME_URL`),
  a `trustedOrigins` accumulation, and a dev-mode cookie override
  (`sameSite:"none", secure:true`) so the session survives the preview iframe.
- **Graceful degradation:** `lib/auth.ts` exports `isAuthConfigured`. When
  `BETTER_AUTH_SECRET` is absent, auth-dependent UI shows a "setup required"
  notice instead of crashing, and the app runs in Free/view-only mode. Add the
  secret and everything activates with **no code changes**.

### 5.3 Authorization (tiers)

- `lib/tiers.ts` is the single capability matrix. Each capability (e.g.
  `tactical.edit`, `recorder.record`, `intel.generate`, `export.report`) maps to
  the set of tiers that hold it.
- Server truth: `lib/session.ts` `getSessionContext()` returns
  `{ user, tier, role, can(capability) }` for React Server Components.
- Client truth: `components/auth/tier-context.tsx` mirrors the same `can()` into
  client components via `useViewer()`.

### 5.4 Intelligence (optional generative layer)

- The Hypothesis Intelligence desk (`lib/tactical/intel.ts`) ships as a
  deterministic reasoning scaffold today (claim / assumptions / evidence /
  counter-view / falsifiability / confidence), tagged `HYPOTHESIS`.
- To make briefs generative, wire the Vercel AI Gateway (`AI_GATEWAY_API_KEY`
  is zero-config for supported providers) behind a server action and stream the
  result into the desk. The UI contract already matches.

## 6. Frontend ⇄ backend sync model

**What syncs, why, where, when, and how.**

| Data | Direction | Where | When | How |
| --- | --- | --- | --- | --- |
| Match/entity read model | backend → frontend | `lib/client/api` → `app/api/*` | on view + revalidation | SWR fetch + cache |
| Session + tier (initial) | backend → frontend | `getSessionContext()` in RSC → `TierProvider` | on page load (SSR) | props into provider |
| Capability checks | in-frontend | `useViewer().can()` | on every gated action | reads provider state |
| Profile / tier change | frontend → backend | `app/actions/profile.ts` | on user action | server action + Drizzle |
| Auth (sign-in/up/out) | frontend → backend | `authClient` → `/api/auth/*` | on submit | Better Auth handler |
| Post-mutation refresh | backend → frontend | `router.refresh()` / `revalidatePath` | after a write | re-runs RSC + re-reads session |

The **round trip** for a tier change: user picks a tier in the Account portal →
`updateTier()` server action scopes by `getUserId()` and writes the `profile`
row → `revalidatePath("/app")` + `router.refresh()` → `getSessionContext()`
re-reads the new tier → `TierProvider` re-hydrates → every `useViewer().can()`
re-evaluates → gated tools unlock/lock instantly. No full page reload.

## 7. Authentication & tiers

Three tiers, gated by the capability matrix in `lib/tiers.ts`:

| Tier | For | Access |
| --- | --- | --- |
| **Free** | Fans, casual viewers | View-only. Browse God View, watch fixtures, open dossiers, explore the tactical board. No editing, recording, or exports. |
| **Pro** | Pundits, journalists, analysts, coaches, gamers | Everything in Free + edit the tactical board (2D/3D), record & replay sessions, generate intelligence briefs, export/share reports. |
| **Enterprise** | Clubs, companies, registered organizations, governance | Everything in Pro + org portal, seats, priority data, and governance/audit surfaces. |

Sign-up runs a short **pre-signup questionnaire** (role, purpose, use-cases)
and recommends the best-fit tier — but anyone may choose **any** tier they can
afford. Billing is scaffolded now (tier is stored on the account); real payment
is a clean follow-up via the Stripe integration.

## 8. Environment variables

| Variable | Required | Source | Notes |
| --- | --- | --- | --- |
| `DATABASE_URL` | ✅ | Neon integration (auto) | Used by both Drizzle and Better Auth. |
| `BETTER_AUTH_SECRET` | ✅ for auth | **You add it** | ≥32 chars. `openssl rand -base64 32`. Without it, auth is disabled and the app runs view-only. |
| `BETTER_AUTH_URL` | optional | You | Only for a fully custom domain; otherwise auto-detected. |
| `AI_GATEWAY_API_KEY` | optional | AI Gateway | Only needed for non-zero-config providers / generative briefs. |

## 9. Recommended wiring process (zero → production)

1. **Connect Neon** (done) — provides `DATABASE_URL`. Verify in Project
   Settings → Vars.
2. **Add `BETTER_AUTH_SECRET`** — Project Settings → Vars. Generate with
   `openssl rand -base64 32`. This flips `isAuthConfigured` to true and turns on
   sign-in/sign-up everywhere.
3. **Confirm the schema** — the Better Auth tables and `profile` table already
   exist in Neon. If you reset the database, re-run the DDL in
   [§5.1](#51-persistence-neon--drizzle) via the Neon MCP.
4. **First account** — sign up, complete the questionnaire, choose a tier. The
   `profile` row is created and the tier syncs into the shell immediately.
5. **(Optional) generative intelligence** — connect the AI Gateway and wire
   `lib/tactical/intel.ts` briefs to a server action.
6. **(Optional) billing** — connect Stripe and require payment before Pro/
   Enterprise tiers activate.
7. **Deploy** — publish to Vercel; set the same env vars on the deployment.

## 10. Local development

```bash
pnpm install
# Set DATABASE_URL and BETTER_AUTH_SECRET in your environment / .env.local
pnpm dev
```

## 11. Production deployment

- Deploy to Vercel. Ensure `DATABASE_URL` and `BETTER_AUTH_SECRET` are set on the
  Production environment.
- Better Auth auto-detects the production URL via the `baseURL` cascade; only set
  `BETTER_AUTH_URL` for a fully custom domain.
- Baseline security response headers live in `next.config` (see
  [§12](#12-security-model)).

## 12. Security model

- **No RLS on Neon** — every user-scoped query MUST filter by `userId`. The
  `getUserId()` helper in `app/actions/*` enforces this on every read and write.
- **Sessions** are managed and signed by Better Auth; the secret never reaches
  the client.
- **Tier gating is defense-in-depth on both sides:** the client hides/locks
  tools via `useViewer().can()`, and any server action that performs a
  privileged write must re-check the tier server-side before mutating.
- **Baseline headers** (`X-Content-Type-Options`, `Referrer-Policy`,
  `Strict-Transport-Security`, etc.) are set in `next.config`.

## 13. Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| Auth pages show "setup required" | `BETTER_AUTH_SECRET` missing | Add it in Project Settings → Vars. |
| Logged out immediately in preview | Cookie dropped in iframe | Ensure the dev cookie override in `lib/auth.ts` is intact. |
| `cannot insert multiple commands into a prepared statement` | Multi-statement DDL via MCP | Send one SQL statement per Neon MCP call. |
| Tier didn't unlock tools | Stale session | The Account portal calls `router.refresh()`; hard-reload if needed. |
| A user sees another user's data | Missing `userId` scope | Add `eq(table.userId, userId)` to the query's `where`. |
