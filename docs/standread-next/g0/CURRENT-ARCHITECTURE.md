# STANDREAD NEXT — G0 Current Architecture

**Audit Date:** 2026-12-19  
**Verified Base:** `main` (`4c1dd8ed479dc20a1e6195c14f54632511c2cf6a`, 889 files) + stacked review branches through `codex/standread-m22-native-gates` (`334ddd2548`, 1,215 files)

---

## 1. Ground-Truth Split Between `main` and Stacked PRs (`[VERIFIED]`)

The repository currently operates in **two diverged states**:

1. **`main` (`4c1dd8ed47`)** — Deployed to Vercel Production (`8685923271`, `2026-12-19T10:59:57Z`). Contains the Next.js 16.3.0 / React 19 shell, the `backend/` Python `nqfin` service, TheSportsDB/FPL/RSS data routes, Night League legacy UI, and 19 reference blueprint images added on `2026-12-19`. **Does NOT contain** `.github/workflows/football-core.yml`, `vercel.json` exclusions, M1.1 `simulation.ts`, M1.2 `/play`, M1.3 `motor.ts`, M2.1 `team-policy.ts`, or M2.2 diagnostics.
2. **Stacked review branches (`c147cff` → `m22-native-gates`)** — Diverged 2 commits behind `main` (missing `ccbd7c02f6` and `4c1dd8ed47`).
   - `m1-core` (`16e1bb8`) — PR #1 → `main`
   - `m1-renderer` (`dc92f27`) — PR #2 → `m1-core`
   - `release-hardening-1` (`7dab0f5`) — PR #3 → `m1-renderer` (**Draft**)
   - `m13-movement` (`5a520b2`) — PR #4 → `m1-renderer` (note: contains `7dab0f5` in ancestry)
   - `m21-benchmark` (`716ce3e`) — PR #5 → `m13-movement` (CI **FAIL**)
   - `m22-native-gates` (`334ddd2`) — No PR (CI **FAIL**)
3. **Orphaned branch (`auth1-migration-readiness`, `1681cf6`)** — Diverged from `Initial commit` (`14f17f0`), 1 ahead / 20 behind `main`.

---

## 2. Logical Architecture Diagram (Current State)

```mermaid
flowchart TB
  subgraph Web["Root Next.js 16.3.0 App (main + PRs #1-#5)"]
    UI["/ (landing), /app (desks), /account, /sign-in, /sign-up"]
    Play["/play (PR #2+: 3D R3F + 2D SVG, shared sim)"]
    API["25 Route Handlers (/api/auth, /fixtures, /fpl, /tactical, /evidence, /wire, /multiview, ...)"]
    Sim["lib/league/simulation.ts (PR #1-#5: V1/V2/V3 @ 60Hz, 1e9 quantize)"]
    Auth["lib/auth.ts + lib/auth-environment.ts (Better Auth + Drizzle/pg)"]
    WebProv["lib/server/providers/ (thesportsdb, rss, fpl routes)"]
  end

  subgraph Backend["backend/ (Python >=3.11 FastAPI 'nqfin')"]
    BEAPI["src/nqfin/api/ (FastAPI)"]
    BEDom["src/nqfin/{domain,entities,relationships,ingestion,match,customers,auth,persistence}"]
    BEApps["backend/apps/{intelligence-explorer, intelligence-os (dup!), public-web}"]
    BEMig["backend/migrations/ (Alembic)"]
  end

  subgraph External["External / Data Stores"]
    PG["PostgreSQL (DATABASE_URL / Neon)"]
    Redis["Redis (REDIS_URL, optional wire bus)"]
    OR["OpenRouter API (OPENROUTER_API_KEY, hypothesis desk)"]
    TSDB["TheSportsDB (free key '123' / THESPORTSDB_API_KEY)"]
  end

  UI --> API
  Play --> Sim
  API --> Auth --> PG
  API --> WebProv --> TSDB
  API --> Redis
  API --> OR
  BEAPI --> BEDom --> PG
  BEDom -. "alembic" .-> BEMig
```

---

## 3. Root Frontend & Platform Services (`main` @ `4c1dd8ed47`) `[VERIFIED]`

- **Framework & key deps (`package.json`):** `next@16.3.0`, `react@^19`, `react-dom@^19`, `better-auth@^1.6.26`, `drizzle-orm@^0.45.2`, `pg@^8.22.0`, `three@^0.185.1`, `@react-three/fiber@^9.7.0`, `@react-three/drei@^10.7.8`, `framer-motion@^13.0.0`, `swr@^2.5.0`, `zod@^4.4.3`, `shadcn@^4.8.0`, `@vercel/analytics@1.6.1`.
- **Build config (`next.config.mjs`):** `turbopack: { root }`, `typescript: { ignoreBuildErrors: true }`, `images: { unoptimized: true }`.
- **Routes (`app/`):**
  - Pages: `/`, `/app`, `/account`, `/sign-in`, `/sign-up` (plus `/play` and `/not-found` added in PR #2).
  - API routes (25): `/api/auth/[...all]`, `/api/decisions`, `/api/entity/[kind]/[id]`, `/api/entity-graph/[kind]/[id]`, `/api/evidence/[fixtureId]`, `/api/fixtures`, `/api/fixtures/[id]`, `/api/fixtures/[id]/brief`, `/api/fixtures/[id]/reading`, `/api/fpl/bootstrap-static`, `/api/fpl/fixtures`, `/api/graph`, `/api/intelligence/link`, `/api/intelligence/read`, `/api/investigation`, `/api/match/[id]`, `/api/multiview`, `/api/news`, `/api/registry`, `/api/status`, `/api/tactical/[fixtureId]`, `/api/tactical/[fixtureId]/scene`, `/api/tactical/portrait`, `/api/wire`, `/api/workspace/[fixtureId]`.
- **Domain & Contracts (`lib/`):**
  - `lib/contracts/`: `export-policy.ts`, `invariants.ts`, `match-lineage.ts`, `time-machine.ts` (with unit tests).
  - `lib/reality/`: `layout.ts`, `reading.ts`, `record.ts`.
  - `lib/tactical/`: `fantasy.ts`, `geometry.ts`, `intel.ts`, `lineup-board.ts`, `playback.ts`, `portrait.ts`, `recorder.ts`, `report.ts`, `squad-fetch.ts`.
  - `lib/server/providers/entities/`: commercial, context, contract, graph, identity, immigration, performance, representation, rights, roster, valuation.
  - `lib/server/providers/`: `thesportsdb.ts`, `rss.ts`, `lineup-read.ts`, `timeline-read.ts`, `news-identity.ts`.
  - `lib/server/wire/`: `fact-wire.ts`, `redis-bus.ts`.
  - `lib/tier-authority.ts` + `lib/profile-tier-writers.test.ts` (blocks self-service paid tier grants).
- **Environment keys (`.env.example`):** `DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `OPENROUTER_API_KEY`, `OPENROUTER_MODEL`, `OPENROUTER_SITE_URL`, `THESPORTSDB_API_KEY`, `X_BEARER_TOKEN`, `REDIS_URL`, `TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET`, `NEWS_RSS_EXTRA`. (On `m1-core`+, preview-isolated auth keys are added via `lib/auth-environment.ts`.)

---

## 4. Python Backend (`backend/`) `[VERIFIED]`

- **Package:** `nqfin` (`backend/pyproject.toml`, `requires-python = ">=3.11"`, `license = UNLICENSED`, FastAPI `>=0.115`, Pydantic `>=2.9`, SQLAlchemy `>=2.0`, Alembic `>=1.13`, Uvicorn `>=0.30`, PyJWT `>=2.9`).
- **Evidence & provenance core (`backend/ARCHITECTURE_STATUS.md`):**
  - Entity resolution (`src/nqfin/entities/registry.py`) with reversible merges/splits and append-only `entity_mentions` / `entity_resolutions`.
  - Semantic binding: `RelationshipClaim` declaration retired; relationship projection strictly derives from `Claim.proposition` and in-force resolutions.
  - Ingestion adapters (`src/nqfin/ingestion/adapter.py`, `adapters.py`, `mapper.py`, `observations.py`) with ADR-0009 contract.
  - Legacy `ActorId` narrowed; **legacy subject migration is explicitly Blocked on real deployment dry-run inventory**.
  - `mypy --strict`, `ruff` (strict ruleset), `pytest` (warnings-as-errors), `hypothesis`.
- **Nested sub-apps (`backend/apps/`):**
  - `intelligence-explorer/` — Next.js app (own `package-lock.json`, Vitest tests).
  - `public-web/` — Next.js app with provider-linking Playwright specs.
  - `intelligence-os/` — **Duplicate/older snapshot** of the root Next.js app (uses `package-lock.json`).
- **Note on local Python version:** Host system Python is `3.10.12`, which is below `backend/pyproject.toml`'s `requires-python = ">=3.11"` (requires a Python 3.11+ conda/venv environment to run `backend/` locally).

---

## 5. Authoritative Deterministic Football Simulation (`m1-core` → `m22-native-gates`) `[VERIFIED]`

Located under `lib/league/`:
- **Rules identities (`lib/league/simulation.ts`, `lib/league/team-contract.ts`):**
  - `SIMULATION_RULES = 'standread-football-m1.1-v1'`
  - `M13_RULES = 'standread-football-m1.3-v2'`
  - `M21_RULES = 'standread-football-m2.1-v3'`
- **Simulation contract:** `TICK_HZ = 60` (`TICK_SECONDS = 1/60`), `STATE_PRECISION = 1e9` (nm/ns/nrad rounding at tick boundary), coordinate frame in metres/seconds/radians (`+x` right, `+y` up, home attacks `-z`), zero ambient RNG, strict Zod schemas (`setupSchema`, `teamSetupSchema`, `inputSchema`).
- **View projection (`lib/league/simulation-view.ts`):**
  - `leagueSnapshot(state)` and `stadiumSnapshot(state)` are pure read-only projections; renderers hold no clock or rules authority.
  - `stadiumSnapshot` transforms coordinates via `toStadiumWorld` and converts heading `yaw - Math.PI / 2`.
- **M2.1 local gate (`lib/league/team-local-access.ts`):** `localTeamPractice(host, enabled, hosted)` allows 22-player practice **only** when `enabled === '1'`, `hosted !== '1'`, and hostname is `127.0.0.1`, `localhost`, or `[::1]`. Team formation is enforced strictly: `1 GK / 4 D / 4 M / 2 F` per side (22 explicit actor IDs).
- **Root-cause of M2.2 CI failure (Run `41001553080`, `codex/standread-m22-native-gates`) `[VERIFIED]`:**
  - `nodeFrozenMatch: true`, `nodeInstrumentationFirstDifference: -1`, `chromiumInstrumentationFirstDifference: -1`.
  - **First raw trace difference at tick 1 (`stage: "facingYaw"`):** Identical IEEE-754 inputs (`vx=0.004799742615185676` [`3f73a8e518fba880`], `vz=-0.9999884811690722` [`bfefffe7d7dfee9c`]) produce a 1-ULP difference in `Math.atan2`:
    - Node `v24.22.1`: `-0.0047997610444118167` (`bf73a8ea0b6e087b`)
    - Chromium `156.0.8078.4`: `-0.0047997610444118158` (`bf73a8ea0b6e087a`)
  - **First canonical divergence:** tick **`336`** (`firstCanonicalDifference: 336`).
  - Continuation through tick `3600` (264 frozen inputs + 3,000 neutral inputs) retained in CI artifact `m22-native-x64-334ddd2548545e293559fc9dc8fd2888db3e360a-1` (`4,322,008` bytes, SHA-256 `f81de5e9989528651e4049956779f53e6cea4781779912a7db41db9b57c1a17f`).

---

## 6. Deployment & CI Architecture `[VERIFIED]`

- **Hosting:** Vercel project `nq-fin-ui` / `prj_cClhHMoNAYgzVvjQN9dbzUaLZD0x` (per `docs/quality/m2-1/publication-readiness/REPORT.md`), linked to GitHub `main`, `rootDirectory=null`, `deployHooks=[]`.
- **Recent Production Deployments (GitHub API):** `8685801210` (`ccbd7c02f6`, `2026-12-19T10:48:44Z`), `8685923271` (`4c1dd8ed47`, `2026-12-19T10:59:57Z`).
- **CI Workflows on `m22-native-gates`:**
  - `.github/workflows/football-core.yml` (lint, typecheck, unit tests, auth isolation, mutations, browser regression, production build)
  - `.github/workflows/m22-native-verification.yml` (native x64 browser regression, negative controls, numerical trace, continuation, exact parity verdict, SHA-256 manifest artifact)
- **CI Workflows on `main`:** Only `backend/.github/workflows/{ci.yml, sole-authorship.yml}` (no root workflow!).
- **Missing local Vercel access:** Local CLI `vercel whoami` returns `Error: The specified token is not valid` `[VERIFIED]`.

---

## 7. Workstation Hardware & Toolchain Baseline `[VERIFIED]`

| Component | Detected Value | Status for Standread Next |
| --- | --- | --- |
| OS / Kernel | Ubuntu 22.04 (`Linux 6.8.0-149-generic x86_64`) | Ready |
| CPU / RAM | Intel Core i7-14700K (28 threads), 31 GiB RAM (+ 31 GiB swap) | Ready (31 GiB RAM tight for simultaneous UE5 compile + Blender + Docker) |
| GPU | NVIDIA GeForce RTX 4080 SUPER, 16,376 MiB VRAM, driver `580.178.04`, compute cap `8.9` | Ready for UE5, Blender, MotionField CUDA |
| Disk (`/`) | 916 GiB NVMe, 724 GiB used, **145 GiB free (84%)** | **CONSTRAINED** — high risk for UE5 Derived Data Cache, builds, Android SDK, datasets |
| Unreal Engine | `/home/favl/Unreal/UE_5.8.3-58210709` (`5.8.3`, CL `58210709`, `++UE5+Release-5.8`), bundled `v26_clang-20.1.8-rockylinux8` & `DotNet 10.0` | Ready (plugins verified: `PoseSearch`, `MotionWarping`, `ControlRig`, `IKRig`, `AnimationWarping`, `BlendStack`, `ChaosClothEditor`, `MetaHuman`, `MLDeformer`, `LiveLink`, `PhysicsControl`) |
| Blender | `/home/favl/.local/bin/blender` (`5.3.1`, headless `bpy` verified) | Ready |
| C/C++ / Build | `gcc 11.4.0`, `clang 14.0.0`, `cmake 3.22.1`, `ninja` absent | Ready (UE5 uses bundled clang + UBT) |
| Node / JS | `node v22.23.2`, `npm 10.9.8`, `yarn`, `bun`, `playwright`, `pnpm` (corepack wrapper triggered download prompt) | Ready (pin pnpm locally or disable corepack auto-download) |
| Python / ML | System `3.10.12` (`torch 2.12.0+cpu`); `/home/favl/.venv-train/bin/python` (`torch 2.11.0+cu128`, `cuda=True`) | ML ready; `backend/` requires Python `>=3.11` |
| Mobile SDKs | `OpenJDK 11.0.33.1`; **Android SDK, Gradle, Kotlin, Xcode, Swift ALL ABSENT** | **Missing** (iOS requires MacBook; Android requires JDK 17+ & SDK) |
| Media / VCS | `git 2.34.1`, `git-lfs 3.8.0`, `Docker 29.1.3` (daemon running), **`ffmpeg` ABSENT** | Install `ffmpeg` before MotionField/Live |

