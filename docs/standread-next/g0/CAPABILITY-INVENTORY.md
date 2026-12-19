# STANDREAD NEXT — G0 Capability Inventory

**Audit Date:** 2026-12-19  
**Repository:** `https://github.com/FrankAsanteVanLaarhoven/standread` (private)  
**Local Audit Clone:** `/home/favl/.gemini/antigravity/scratch/standread` (read-only on `main` @ `4c1dd8ed479dc20a1e6195c14f54632511c2cf6a`)  
**Scope:** Milestone G0 read-only audit only. No runtime code, remote branches, PRs, or deployments were modified.

---

## Status Legend

- **`[VERIFIED]`** — Directly observed in cloned Git objects, GitHub API metadata, CI logs, or local command execution.
- **`[PARTIALLY VERIFIED]`** — Present in unmerged branch(es), documentation, or partial evidence; not active on `main` or missing runtime proof.
- **`[UNVERIFIED / MISSING ACCESS]`** — Cannot be verified from this workstation/account (e.g., unpublished local branch on another machine, expired CLI token, live hosted DB, commercial contracts).
- **`[PROPOSED]`** — Target blueprint capability not yet implemented in source.

---

## 1. Branch & PR Inventory (`[VERIFIED]`)

| Branch | Head SHA | Files | Base / PR | Mergeable / CI | Notes |
| --- | --- | --- | --- | --- | --- |
| `main` | `4c1dd8ed47` | 889 | Default branch (`protected=false`) | Production deployed `2026-12-19T10:59:57Z` (`8685923271`) | Has 2 new asset commits (`ccbd7c02f6`, `4c1dd8ed47`) not present in PRs #1–#5. **Does NOT contain M1.1–M2.2 code.** |
| `auth1-migration-readiness` | `1681cf61c4` | 151 | Branched off `14f17f0` (no PR) | Ahead 1 / Behind 20 vs `main` | Adds read-only operator route `app/api/admin/migration-readiness/route.ts` + `lib/migration-readiness/*` (1,033 insertions). |
| `codex/standread-m1-core` | `16e1bb8e6f` | 904 | PR #1 → `main` (`OPEN`) | `UNKNOWN` / CI Run `40742301475` **SUCCESS** | 4 ahead, 2 behind `main` (diverged from `c147cff`). |
| `codex/standread-m1-renderer` | `dc92f27441` | 939 | PR #2 → `m1-core` (`OPEN`) | `MERGEABLE` / CI Run `40754469874` **SUCCESS** | Adds `/play`, 3D stadium + 2D shared sim, virtual gamepad/touch. |
| `codex/standread-release-hardening-1` | `7dab0f524c` | 963 | PR #3 → `m1-renderer` (`OPEN`, **DRAFT**) | `MERGEABLE` / CI Run `40754662762` **SUCCESS** | Console-error attribution, held-Pass fix, dependency upgrades (67 GHSAs → 1 low `deepmerge`). |
| `codex/standread-m13-movement` | `5a520b25a3` | 991 | PR #4 → `m1-renderer` (`OPEN`) | `MERGEABLE` / CI Run `40799920243` **SUCCESS** | Note: PR #3 head `7dab0f5` is in PR #4 ancestry even though both target `m1-renderer`. |
| `codex/standread-m21-benchmark` | `716ce3edfe` | 1,205 | PR #5 → `m13-movement` (`OPEN`) | `MERGEABLE` / CI Run `40978676406` **FAILURE** | Failed step: `Responsive training and Pass browser regressions` (`scripts/test-training-browser.mjs:238`). |
| `codex/standread-m22-native-gates` | `334ddd2548` | 1,215 | Based on `m21-benchmark` (no PR) | CI Run `41001553080` **FAILURE** | Failed step: `Exact numerical parity verdict` (`firstCanonicalDifference: 336`, tick 1 `facingYaw` 1-ULP diff). |

All 8 branches report `protected=false`, repository `rulesets=[]`, and zero Git tags (`git tag -l` empty). No `.gitattributes` (Git LFS) or `.gitmodules` exist on any branch `[VERIFIED]`.

---

## 2. Capability Matrix Across Directive Section 3 & Ecosystem Pillars

| Capability | Classification | Branch / Exact Evidence | Current State & Key Caveats |
| --- | --- | --- | --- |
| **Next.js web shell & desks** (`/`, `/app`, `/account`, `/sign-in`, `/sign-up`) | `Implemented (on main)` `[VERIFIED]` | `main`: `app/`, `components/`, `lib/`, `package.json` (`next@16.3.0`, `react@19`, `three@0.185.1`, `@react-three/fiber@9.7.0`) | Operational shell with God View, Reality, Investigation, Scout, Studio, Play/Night League, Match Theatre, Entity Dossiers. `next.config.mjs` sets `typescript: { ignoreBuildErrors: true }` and `images: { unoptimized: true }`. `package.json` name is still `"my-project"`. |
| **Reference visual assets (Dec 19)** | `Implemented (on main)` `[VERIFIED]` | `main`: `public/images/standread/*` (`ccbd7c02f6`, `4c1dd8ed47`), `public/images/standread/manifest.json` | 19 reference images + manifest. **Contradiction:** `manifest.json` lists `"mobile": "Expo · React Native · iOS & Android"`, whereas the revised Blueprint mandates **fully native SwiftUI and Kotlin/Compose**. |
| **Enterprise Python backend (`nqfin`)** | `Implemented (on main)` `[VERIFIED]` | `main`: `backend/src/nqfin/`, `backend/migrations/`, `backend/ARCHITECTURE_STATUS.md`, `backend/pyproject.toml` | FastAPI + SQLAlchemy + Alembic + PyJWT; modules: `admin`, `api`, `auth`, `benchmarks`, `customers`, `domain`, `entities`, `ingestion`, `match`, `persistence`, `queries`, `relationships`. Legacy subject migration is **Blocked on real deployment data** per `backend/ARCHITECTURE_STATUS.md`. |
| **Nested backend sub-apps** | `Implemented (on main)` `[VERIFIED]` | `main`: `backend/apps/intelligence-explorer`, `backend/apps/intelligence-os`, `backend/apps/public-web` | `backend/apps/intelligence-os` duplicates the root Next.js app structure using `package-lock.json` (root uses `pnpm-lock.yaml`). Needs deduplication decision in `REPOSITORY-MIGRATION-PLAN.md`. |
| **Existing data providers (free/open)** | `Implemented (on main)` `[VERIFIED]` | `main`: `lib/server/providers/thesportsdb.ts`, `lib/server/providers/rss.ts`, `app/api/fpl/bootstrap-static/route.ts`, `app/api/fpl/fixtures/route.ts` | TheSportsDB uses test key `"123"` (override via `THESPORTSDB_API_KEY`); explicitly data-only, **no broadcast rights**. FPL routes present. |
| **Auth & membership hardening (self-service paid tier refusal)** | `Implemented (on main)` `[VERIFIED]` | `main`: commits `043cc57`, `56d4354`; `lib/auth.ts`, `lib/tier-authority.ts`, `lib/profile-tier-writers.test.ts` | Refuses self-service paid tier grants during onboarding. |
| **AUTH-1 migration readiness route** | `Implemented (unmerged branch)` `[PARTIALLY VERIFIED]` | `origin/auth1-migration-readiness`: `app/api/admin/migration-readiness/route.ts`, `lib/migration-readiness/*` | Bearer-token operator endpoint returning pseudonymized counts; returns identical 404 when unauthorized/unconfigured. No PR open; 20 commits behind `main`. |
| **M1.1 Preview auth & environment isolation** | `Implemented (unmerged branch)` `[PARTIALLY VERIFIED]` | `codex/standread-m1-core` (PR #1): `lib/auth-environment.ts`, `lib/auth-factory.ts`, `scripts/test-auth-isolation.mjs`, `scripts/test-auth-mutations.mjs`, `docs/quality/PREVIEW-AUTH-ISOLATION.md` | CI green on synthetic fixtures. **Live hosted Gate C remains BLOCKED** (PR #3 states temporary-grant revocation unverified and hosted Neon DB connectivity untested). |
| **M1.1 Deterministic simulation core & replay (`V1`)** | `Implemented (unmerged branch)` `[PARTIALLY VERIFIED]` | `codex/standread-m1-core` (PR #1): `lib/league/simulation.ts` (`standread-football-m1.1-v1`), `lib/league/simulation-space.ts`, `lib/league/simulation-view.ts`, `lib/league/possession.ts`, `lib/league/fixtures/m11-v1-replay.json` | 60 Hz fixed step, `STATE_PRECISION = 1e9`, Zod-validated inputs, no ambient RNG. Not merged to `main`. |
| **M1.2 Shared 2D/3D gameplay (`/play`)** | `Implemented (unmerged branch)` `[PARTIALLY VERIFIED]` | `codex/standread-m1-renderer` (PR #2): `app/play/page.tsx`, `components/os/league/play-stadium.tsx`, `components/os/league/play-training.tsx`, `scripts/test-training-browser.mjs` | 5-player synthetic training (3 home, 2 stationary away), keyboard/touch/virtual gamepad, 3 cameras, pause/reset, JSON replay, 2D WebGL fallback. |
| **Release hardening (console attribution, Pass latch timing, deps)** | `Implemented (unmerged draft PR)` `[PARTIALLY VERIFIED]` | `codex/standread-release-hardening-1` (PR #3, Draft): `docs/quality/RELEASE-CONTINUATION.md`, `scripts/browser-runtime-guard.test.mjs`, `scripts/test-browser-console-mutations.mjs` | 67 GHSAs remediated to 1 unresolved low advisory (`deepmerge@4.3.1`, `GHSA-gcqx-w48m-w2h4`, via `shadcn` production dep). |
| **M1.3 Deterministic movement, animated kicks & ball physics (`V2`)** | `Implemented (unmerged branch)` `[PARTIALLY VERIFIED]` | `codex/standread-m13-movement` (PR #4): `lib/league/simulation.ts` (`standread-football-m1.3-v2`), `lib/league/motor.ts`, `lib/league/football-interaction.ts`, `lib/league/player-pose.ts`, `lib/league/m13.test.ts`, `scripts/test-m13-mutations.mjs` | CI green (`40799920243`). Preserves V1 replay identity. Still 5-player, stationary opponents, procedural Three.js rigs. |
| **M2.1 Opt-in 22-player practice (`V3`)** | `Experimental / Failing CI` `[PARTIALLY VERIFIED]` | `codex/standread-m21-benchmark` (PR #5): `lib/league/team-contract.ts` (`standread-football-m2.1-v3`), `lib/league/team-policy.ts`, `lib/league/team-collision.ts`, `lib/league/team-local-access.ts`, `experiments/m21/` | Disabled by default and blocked on Vercel (`localTeamPractice` checks `127.0.0.1`/`localhost`/`[::1]`, `enabled === '1'`, `hosted !== '1'`). **PR #5 CI Run `40978676406` FAILED** at `scripts/test-training-browser.mjs:238` (fixed 300 ms fallback keyboard wait). |
| **M2.2 Native x64 numerical & angular-contract gate** | `Blocked / Failing Gate` `[VERIFIED]` | `codex/standread-m22-native-gates`: `.github/workflows/m22-native-verification.yml`, `experiments/m22-determinism-v3/`, `fixtures/m22-determinism/` | **CI Run `41001553080` FAILED** `Exact numerical parity verdict`: Node `v24.22.1` vs Chromium `156.0.8078.4` diverge by 1 ULP in `facingYaw` (`Math.atan2`) at **tick 1**, yielding `firstCanonicalDifference: 336`. Unresolved; do not replace production arithmetic. |
| **Separately requested feed/crawler branch** | `Missing / Unverified` `[UNVERIFIED / MISSING ACCESS]` | Cited in PR #2 body: *"The separately requested feed/crawler implementation remains on an unpublished local branch."* | Not present on GitHub (all 8 branches searched) and not present on this Linux workstation. Likely on the owner's MacBook. |
| **Mutation tests, browser tests & CI workflows** | `Implemented (unmerged branches)` `[VERIFIED]` | `m22-native-gates`: `.github/workflows/football-core.yml`, `.github/workflows/m22-native-verification.yml`, `scripts/test-*-mutations.mjs`, `docs/quality/` | Not present on `main`! Root `main` has **zero** `.github/workflows/` files (only `backend/.github/workflows/` exists). |
| **Vercel deployment exclusions** | `Implemented (unmerged branches)` `[VERIFIED]` | `m22-native-gates`: `vercel.json` | Excludes all 6 `codex/standread-*` review branches. Not on `main`. Local Vercel CLI token is invalid/expired `[VERIFIED]`. |
| **Unreal Engine 5 integration & C++ bridge** | `Planned` `[PROPOSED]` | None in repo | Host has UE `5.8.3` (`CL 58210709`) installed at `/home/favl/Unreal/UE_5.8.3-58210709` `[VERIFIED]`. Zero UE files in repo. |
| **Blender asset production pipeline** | `Planned` `[PROPOSED]` | None in repo | Host has Blender `5.3.1` verified headless (`bpy`) at `/home/favl/.local/bin/blender` `[VERIFIED]`. Zero `.blend` files or scripts in repo. |
| **MotionField motion intelligence pipeline** | `Planned` `[PROPOSED]` | None in repo | Host has RTX 4080 SUPER 16 GiB + `/home/favl/.venv-train/bin/python` (`torch 2.11.0+cu128`, `cuda=True`) `[VERIFIED]`. Zero datasets/pipelines in repo. |
| **Native iOS (Swift / SwiftUI)** | `Planned` `[PROPOSED]` | None in repo | Cannot build on Linux host (no Xcode/Swift); requires MacBook `[VERIFIED]`. |
| **Native Android (Kotlin / Jetpack Compose)** | `Planned` `[PROPOSED]` | None in repo | Blocked on Linux host until Android SDK, Gradle, Kotlin, and JDK 17+ are installed (currently only OpenJDK `11.0.33.1`) `[VERIFIED]`. |
| **Standread Live (AWS IVS / WebRTC / Watch Parties)** | `Planned` `[PROPOSED]` | `.env.example` lists unused `TWITCH_CLIENT_ID`/`TWITCH_CLIENT_SECRET`; `app/api/multiview/route.ts` exists as intel/UI stub | Zero live ingest, IVS, HLS, WebRTC, or rights-enforced video replay infrastructure exists. |
| **Commercial football data adapters (Opta/Sportmonks/StatsBomb/SkillCorner)** | `Planned` `[PROPOSED]` | None in repo | Only TheSportsDB (free/open), RSS, and FPL endpoints exist on `main`. |
| **Calibrated forecasting engine (Elo/Poisson/Dixon-Coles/GBDT)** | `Planned` `[PROPOSED]` | None verified in repo | Existing `lib/tactical/intel.ts` & OpenRouter hypothesis desk are LLM/heuristics over match context packets — not calibrated temporal forecasting models. |
| **Observability (OTel/Prometheus/Grafana) & K8s/Terraform** | `Planned` `[PROPOSED]` | None in root repo | Not provisioned. |

---

## 3. Summary Verdict Input

- **Existing foundations worth preserving:** Substantial and genuine (`main` web/backend shell + M1.1–M1.3 green stacked PRs + M2.1 prototype + M2.2 diagnostic harness + `nqfin` evidence/provenance Python core).
- **Primary risk:** Assuming `main` contains M1.1–M2.2, ignoring the M2.2 1-ULP divergence, or starting runtime implementation before resolving PR stack divergence, branch protection, and disk/toolchain gaps.

