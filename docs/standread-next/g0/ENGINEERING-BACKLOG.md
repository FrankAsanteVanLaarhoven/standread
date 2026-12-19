# STANDREAD NEXT — G0 Engineering Backlog & Agent Allocation

**Status:** `[PROPOSED]` — Dependency-ordered backlog. Do **NOT** execute implementation tasks until G0 is reviewed and explicitly approved by the project owner.

---

## 1. Specialist Role Ownership Boundaries (Non-Overlapping)

| Role | Scope / Owned Paths | Engineering Tier (See Blueprint §1) |
| --- | --- | --- |
| **A01 — Principal Architect** | Architecture decisions, `packages/contracts/`, integration gates, PR stack | Lead Architect / Planner (High Reasoning) |
| **A02 — Unreal Engineer** | `apps/unreal/StandreadGame/Source/`, `services/sim-host/` | Specialist C++ Implementation |
| **A03 — Technical Artist** | `assets/blender/`, `assets/materials/`, `assets/manifests/` | Technical Art + Blender GUI Artist |
| **A04 — Animation Engineer** | `apps/unreal/.../StandreadAnimation/`, retargeting, Pose Search DB | Implementation Executor (High Reasoning) |
| **A05 — Simulation Engineer** | `lib/league/` → `engine/simulation/`, `fixtures/m22-determinism/` | Specialist Numerical / Simulation Lead |
| **A06 — Tactical AI Engineer** | `lib/league/team-policy.ts`, tactical policies, match rules | Implementation Executor (High Reasoning) |
| **A07 — Data Engineer** | `lib/server/providers/`, `backend/src/nqfin/ingestion/` | Implementation Executor (High Reasoning) |
| **A08 — ML Engineer** | `motionfield/`, `services/forecasting/` | Implementation Executor (High Reasoning) |
| **A09 — Backend Engineer** | `backend/src/nqfin/`, API routers, DB migrations | Implementation Executor (High Reasoning) |
| **A10 — iOS Engineer** | `apps/ios/` (MacBook) | Specialist Native Mobile (iOS) |
| **A11 — Android Engineer** | `apps/android/` (JDK 17+ & Android SDK) | Specialist Native Mobile (Android) |
| **A12 — Frontend Engineer** | Root Next.js app (`app/`, `components/`), `packages/design-tokens/` | Implementation Executor (High Reasoning) |
| **A13 — Media Engineer** | `services/media/`, `services/watch-party/` | Implementation Executor (High Reasoning) |
| **A14 — Security Engineer** | `.github/workflows/`, `lib/auth*`, rights enforcement, `vercel.json` | Lead Architect / Security Review |
| **A15 — Independent Reviewer** | Separate review conversation, mutations, verification evidence | Independent Verifier (High Reasoning) |

---

## 2. Prioritized Backlog (`GOV` → `G2` Detailed, `G3`–`G11` Epics)

### Phase GOV — Governance, Recovery & Workstation Prep
| ID | Task | Owner | Deps | Exit Verification |
| --- | --- | --- | --- | --- |
| **GOV-01** | Locate & push unpublished local feed/crawler branch from MacBook to review branch | Owner + A07 | G0 | Branch visible on GitHub, inventoried read-only |
| **GOV-02** | Free >=100 GiB disk (or mount external NVMe) on RTX 4080 SUPER workstation | Owner | G0 | `df -h /` reports >=250 GiB available |
| **GOV-03** | Enable GitHub branch protection on `main`, `Production` reviewer gate, Dependabot alerts | Owner + A14 | G0 | API confirms `protected=true`, `rulesets` non-empty |
| **GOV-04** | Refresh Vercel CLI token & verify live Neon Preview/Production isolation (Gate C) | Owner + A14 | G0 | `vercel whoami` succeeds; Gate C evidence recorded |
| **GOV-05** | Install `ffmpeg`, Python 3.11+ env (for `backend/`), and JDK 17+ / Android SDK (for G7) | Owner / A08 / A11 | GOV-02 | `ffmpeg -version`, `python3.11 --version`, `sdkmanager --list` exit `0` |

### Phase PR — Consolidate Stacked PRs (#1 → #5 + M2.2)
| ID | Task | Owner | Deps | Exit Verification |
| --- | --- | --- | --- | --- |
| **PR-01** | Reconcile & merge PR #1 (`m1-core` → `main`) with `main` asset commits | A01 + A14 | GOV-03, GOV-04 | CI green, V1 replay verified |
| **PR-02** | Retarget & merge PR #2 (`m1-renderer` → `main`) | A12 + A05 | PR-01 | CI green, `/play` verified |
| **PR-03** | Resolve `deepmerge@4.3.1` (`shadcn` → `devDependencies` or risk record), lift draft & merge PR #3 | A14 | PR-02 | `pnpm audit` clean or documented low disposition |
| **PR-04** | Clean diff & merge PR #4 (`m13-movement` → `main`) | A05 | PR-03 | CI green, V1+V2 replay verified |
| **PR-05** | Port `fallback-keyboard-check.mjs` fix into PR #5 (`m21-benchmark`), verify CI green & merge | A05 + A15 | PR-04 | `test-training-browser.mjs` passes; M2.1 stays opt-in local-only |
| **PR-06** | Add non-blocking M2.2 native diagnostic workflow & fixtures to `main` (do not alter math) | A05 | PR-05 | Nightly/manual workflow runs & retains artifacts |
| **PR-07** | Evaluate `auth1-migration-readiness` — port cleanly or archive | A09 + A14 | PR-01 | Explicit disposition PR or archive tag |

### Phase G1 — Architecture, Contracts & Design-System Foundation
| ID | Task | Owner | Deps | Exit Verification |
| --- | --- | --- | --- | --- |
| **G1-01** | Commit `.gitattributes` (Git LFS policy) & `.gitignore` entries for UE5/Blender/datasets | A01 + A14 | PR-05 | `git lfs track` lists exact extensions |
| **G1-02** | Update `public/images/standread/manifest.json` (`mobile` → native SwiftUI & Kotlin/Compose) | A12 | PR-05 | JSON valid & reviewed |
| **G1-03** | Author `packages/contracts/{openapi,asyncapi,simproto-v1}/` schemas + codegen scripts | A01 + A09 | PR-05 | Schema validation + TS/Py codegen exit `0` |
| **G1-04** | Remove `typescript: { ignoreBuildErrors: true }` from `next.config.mjs` & fix any TS errors | A12 | PR-05 | `next build` succeeds cleanly with strict TS |
| **G1-05** | Diff & archive/remove duplicate `backend/apps/intelligence-os/` after checking unique files and migrating useful scripts (`typecheck`, `lint:fix`) | A09 | PR-05 | Unique files & scripts preserved; repo clutter reduced |
| **G1-06** | Extract `packages/design-tokens/` (DTCG JSON → CSS, Swift, Kotlin, Slate) | A12 | PR-05 | Token build outputs all 4 targets cleanly |
| **G1-07** | Package `services/sim-host/` thin Node WebSocket host wrapping unmodified `lib/league/simulation.ts` | A05 + A02 | G1-03 | 600-tick `V2` replay streams over WS w/ exact hash parity |

### Phase G2 — First Playable Implementation Increment (UE 5.8.3 Vertical Slice)
| ID | Task | Owner | Deps | Exit Verification |
| --- | --- | --- | --- | --- |
| **G2-01** | Create pinned UE `5.8.3` C++ project `apps/unreal/StandreadGame/` (Vulkan SM6 Linux config) | A02 | G1-01, GOV-02 | Headless `Build.sh` compiles cleanly exit `0` |
| **G2-02** | Implement `StandreadSimBridge` C++ module (WS client, `SimProto v1` codec, coord converter, jitter buffer) | A02 | G1-07, G2-01 | Automated coord conversion + 600-tick hash parity test PASS |
| **G2-03** | Build Blender `5.3.1` headless validation/export script + original hero footballer v0 & FIFA-size ball | A03 | G1-01 | `validate_and_export.py` exit `0` + manifest SHA-256 |
| **G2-04** | Assemble `L_VerticalSlice_Training.umap` (5 players matching M1.3 `V2`, pitch, goals, broadcast/tactical/player cameras) | A02 + A03 | G2-02, G2-03 | Live playable session driven by `sim-host` w/ zero UE physics |
| **G2-05** | Run disconnect negative control, 600-tick parity vs Web `/play`, & RTX 4080 SUPER 1080p perf baseline | A15 + A02 | G2-04 | Independent review report + recorded video + CSV metrics |

### Phase G3–G11 — High-Level Epics (Detailed Specs Spawned at Prior Gate Exit)
- **G3 (Epic):** Original modular Stadium #1 ("Standread Arena One"), PBR pitch/grass/weather/floodlights, Chaos Cloth kit, LOD0–3 profiles, 1080p/60 FPS desktop qualification. *(A03, A02, A15)*
- **G4 (Epic):** MotionField registry/consent gate, mocap/licensed video ingestion, 3D pose pipeline, Blender retargeting, UE5 Pose Search + MotionWarping + foot-plant IK (`p95 <= 5 cm` contact). *(A08, A04, A03, A15)*
- **G5 (Epic):** Complete 11v11 football match rules, GK AI/physics, fatigue/subs, interpretable tactical policies, 100% V1/V2/V3 replay preservation, 1080p/60 FPS & `p95 <= 80 ms` input latency. *(A05, A06, A02, A15)*
- **G6 (Epic):** Sportmonks Phase 1 adapter (+ Opta/SkillCorner RFP), 5-layer player dossiers, Elo/Poisson/Dixon-Coles → GBDT calibrated forecasting, context-bounded hypothesis desk. *(A07, A08, A09, A15)*
- **G7 (Epic):** Native SwiftUI iOS (MacBook) + Kotlin/Compose Android (13 operational screens), Play packaged-vs-cloud-stream benchmark spike, `>= 99.9%` crash-free beta. *(A10, A11, A09, A15)*
- **G8 (Epic):** Standread Live (AWS IVS / LiveKit dev+prod, fail-closed rights/territory, watch-party `p95 <= 500 ms` sync, moderated WS chat, kill-switch). *(A13, A14, A12, A10, A11)*
- **G9 (Epic):** Authoritative dedicated multiplayer servers, matchmaking, tournaments, M2.2 deterministic `v4` contract if lockstep selected. *(A05, A02, A09, A14)*
- **G10 (Epic):** Pen-test, zero crit/high CVEs, live Gate C, payment/subscription separate security approval, GDPR/Privacy manifests, DR/rollback rehearsal. *(A14, A15, A01)*
- **G11 (Epic):** Separately authorized staged release (5% → 25% → 100%). *(Owner + A01 + A14)*

