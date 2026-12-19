# STANDREAD NEXT — Opposition Intelligence & Scouting Capability Inventory

**Date:** 2026-12-19  
**Branch:** `standread-next/g1-g2-vertical-slice`  
**Status Legend:** `[IMPLEMENTED]`, `[PARTIAL]`, `[MISSING]`, `[BLOCKED]`, `[COMMERCIAL_LICENSE_REQUIRED]`

---

## 1. Mandatory 20 Scouting & Intelligence Capabilities

| # | Capability | Status | Exact Repository Basis / Evidence |
| --- | --- | --- | --- |
| 1 | Global player identity & career registry | `[PARTIAL]` | `backend/src/nqfin/entities/registry.py` (reversible merges/splits, append-only `entity_mentions`/`entity_resolutions`); football passport layer added in `services/scouting/passport.py` |
| 2 | Historical, current & live football data ingestion | `[PARTIAL]` / `[COMMERCIAL_LICENSE_REQUIRED]` | `lib/server/providers/thesportsdb.ts` (free key `"123"`, intel-only), FPL routes, `packages/provider-sdk/index.ts` (9 adapters; commercial adapters fail closed) |
| 3 | Position-specific player performance evaluations | `[PARTIAL]` | `services/scouting/evaluator.py` (8-position deterministic formula + uncertainty); needs licensed event feed data |
| 4 | Cross-league player comparison & talent discovery | `[PARTIAL]` | `services/scouting/recruitment.py` (context/league-strength adjustment + insufficient-evidence guard) |
| 5 | Automated historical & current video processing | `[MISSING]` / `[COMMERCIAL_LICENSE_REQUIRED]` | No FFmpeg/DeepStream/TensorRT worker deployed; `ffmpeg` absent on workstation |
| 6 | Player tracking, identification & action recognition | `[MISSING]` / `[COMMERCIAL_LICENSE_REQUIRED]` | No RT-DETR/ByteTrack/RTMPose/SoccerNet models loaded; requires licensed footage |
| 7 | Automated 120–180s player showcase trailers | `[PARTIAL]` | Planning/rights engine implemented in `services/scouting/trailer_engine.py`; media rendering awaits `ffmpeg` + licensed footage |
| 8 | Balanced recruitment reels & complete action reels | `[PARTIAL]` | Enforced 3-product separation in `services/scouting/trailer_engine.py` (`BALANCED_SCOUTING_REEL` requires limitation clips!) |
| 9 | Evidence-linked statistical & tactical player dossiers | `[PARTIAL]` | `lib/server/providers/entities/*`, `app/api/entity/[kind]/[id]/route.ts`, `services/scouting/passport.py` |
| 10 | Sporting director recruitment & squad planning | `[PARTIAL]` | `services/scouting/recruitment.py` + `app/api/v1/scouting/shortlist/route.ts` |
| 11 | Coach & opposition analysis tools | `[PARTIAL]` | `app/api/tactical/[fixtureId]/route.ts`, `services/tacticalmind/matchups.py` |
| 12 | Calibrated forecasting & tactical hypothesis desk | `[PARTIAL]` | `services/forecasting/{models,temporal,metrics}.py` (Elo/Poisson/Dixon-Coles) + existing OpenRouter hypothesis desk |
| 13 | Player valuation & transfer intelligence w/ uncertainty | `[PARTIAL]` | `lib/server/providers/entities/valuation.ts` + passport financial schema (`MODELLED` vs `OBSERVED`) |
| 14 | Private live scouting rooms, multiview & annotations | `[PARTIAL]` | `services/media/watch-party-server.mjs` + `rights-gate.ts` (fail-closed) |
| 15 | Blender original player & stadium asset production | `[IMPLEMENTED]` (v1 slice) | `assets/blender/scripts/{generate_assets,validate_and_export}.py`, 3 validated `.blend`/`.fbx`/`.glb` + SHA-256 manifests |
| 16 | Unreal Engine animation, tactical viz & simulation | `[PARTIAL]` (G2 compiled) | `apps/unreal/StandreadGame/` (UE `5.8.3`, 3 C++ modules, FBX imported, `L_VerticalSlice_Training.umap`); MotionField DB pending |
| 17 | Fully native SwiftUI iOS & Kotlin Android apps | `[PARTIAL]` (scaffold + 13/13 wired) | `apps/ios/StandreadiOS/` (MacBook Xcode required), `apps/android/StandreadAndroid/` (JDK 17+/SDK required) |
| 18 | Enterprise tenant isolation, RBAC & audit logging | `[PARTIAL]` | `lib/auth-environment.ts`, `lib/tier-authority.ts`, `backend/src/nqfin/auth/`; hosted Gate C still `[BLOCKED]` |
| 19 | Separate restricted medical information domain | `[PARTIAL]` | Quarantined `RestrictedMedicalRecord` + fail-closed `authorize_medical_access` (`services/scouting/passport.py`) + `app/api/v1/medical/restricted/route.ts` (`403`) |
| 20 | Provider-independent ingestion & enforceable media rights | `[IMPLEMENTED]` (SDK/gates) | `packages/provider-sdk/index.ts` (9 adapters, fail-closed), `services/media/rights-gate.ts` (`403` no URL leak) |

---

## 2. TacticalMind Workstreams L1–L8 Status

| Workstream | Status | Evidence / Blocker |
| --- | --- | --- |
| **L1 — Opposition Intelligence** | `[PARTIAL]` | Schema in `services/tacticalmind/matchups.py`; live opposition feeds require commercial license |
| **L2 — Player Matchup Engine** | `[PARTIAL]` | 7 position-pair matchup scorer + collective synergy in `services/tacticalmind/matchups.py` |
| **L3 — Starting XI Optimizer** | `[IMPLEMENTED]` (core MILP) | SciPy HiGHS MILP in `services/tacticalmind/optimizer.py` (10 strategies, top-K nogood cuts, `<5s` verified) |
| **L4 — Tactical Simulation** | `[PARTIAL]` | Seed-deterministic Monte Carlo (`services/tacticalmind/simulator.py`) + UE `5.8.3` `SimProto v1`; **M2.2 remains `UNRESOLVED`** |
| **L5 — Tactical Video Intelligence** | `[PARTIAL]` / `[COMMERCIAL_LICENSE_REQUIRED]` | `services/scouting/trailer_engine.py` rights/duration planner; `ffmpeg` & Wyscout/footage license pending |
| **L6 — Live Coaching Intelligence** | `[MISSING]` / `[COMMERCIAL_LICENSE_REQUIRED]` | Awaits authorized live tracking/event feeds & competition-regulation compliance review |
| **L7 — Manager Command Centre** | `[PARTIAL]` | API contract (`app/api/v1/tacticalmind/optimize/route.ts`) + existing `/app` desks; drag-drop UI pending next UI increment |
| **L8 — Independent Validation** | `[PARTIAL]` | Baseline comparator & temporal-leakage guard (`services/tacticalmind/validation.py`); real held-out season corpus pending license |

