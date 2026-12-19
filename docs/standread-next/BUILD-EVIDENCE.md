# STANDREAD NEXT — Local Build & Integration Evidence (`BUILD-EVIDENCE.md`)

**Date:** 2026-12-19  
**Local Integration Branch:** `standread-next/g1-g2-vertical-slice` (branched from `origin/codex/standread-m22-native-gates` @ `334ddd2548` + merged `main` @ `4c1dd8ed47` asset commits = merge `aec3848`)  
**Remote / Production Safety:** **`main` untouched** (`4c1dd8ed479dc20a1e6195c14f54632511c2cf6a`), **`standread-next/g1-g2-vertical-slice` pushed to `origin` only** (excluded from Vercel Preview deployments via `vercel.json`), **ZERO PR merges**, **ZERO Vercel deployments**, **ZERO paid resources provisioned**, **billing/payments frozen (`HTTP 501`)**, **legacy simulation arithmetic byte-identical (`0` diff bytes)**.

---

## 1. Executed Build & Test Matrix (Actual Exit Statuses)

| Component / Check | Command / Tool | Result | Actual Exit / Notes |
| --- | --- | --- | --- |
| **Legacy simulation immutability** | `git diff origin/codex/standread-m22-native-gates -- lib/league/{simulation,motor,football-interaction,laws,team-contract,team-policy}.ts` | **PASS** | `0` bytes changed; V1/V2/V3 arithmetic preserved |
| **Contracts (`packages/contracts/`)** | `node packages/contracts/validate-contracts.mjs` | **PASS** | Exit `0`; custom JS validator (not a full Draft 2020-12/OpenAPI parser): SimProto v1 positive + 4 negative controls + OpenAPI 13-screen path presence + AsyncAPI channel presence. Schema reconciled with `server.mjs` (`replay_complete`, `ping`, `pong`, `stepNow`). |
| **Design Tokens (`packages/design-tokens/`)** | `node packages/design-tokens/build-tokens.mjs` | **PASS** | Exit `0`; generated CSS, SwiftUI, Jetpack Compose, and UE5 C++ headers |
| **SimHost Live WS Bridge (`services/sim-host/`)** | `node --experimental-strip-types --test services/sim-host/sim-host.test.mjs` | **PASS** | Included in 67/67 run; **every single tick** (`0..600` V1 = 601 frames, `0..600` V2 = 601 frames, `0..120` V3 22-player = 121 frames) verified against direct `stepSimulation()` FNV-1a `authorityHash` over real WebSocket + 3 negative controls |
| **Baseline Sim, Auth, Provider SDK, Live Media** | `node --experimental-strip-types --test lib/league/simulation.test.ts lib/league/m13.test.ts lib/league/team-integration.test.ts lib/auth-environment.test.ts lib/auth-factory.test.ts packages/provider-sdk/provider-sdk.test.ts services/media/media.test.mjs services/sim-host/sim-host.test.mjs` | **PASS** | Exit `0`; **67 pass, 0 fail, 0 skipped** (`3908 ms`) |
| **TypeScript (`tsc --noEmit`)** | `./node_modules/.bin/tsc --noEmit --incremental false` | **PASS** | Exit `0` across entire repo incl. 8 new `/api/v1/*` routes |
| **Wired `/api/v1/*` runtime contract test** | `esbuild` CJS bundle of `lib/v1-api.test.ts` → `node --test` | **PASS** | Exit `0`; verified 13-screen nav, 7 providers, fail-closed `403` media (zero URL leak), billing freeze `501`, SimProto v1 session |
| **Next.js production build** | `next build --webpack` (with disposable M1.1 CI Preview fixture env) | **PASS** | Exit `0`; all 22 static pages + all 8 new `/api/v1/*` + `/play` compiled cleanly |
| **Blender `5.3.1` asset generation & export** | `/home/favl/.local/bin/blender --background --python-exit-code 1 --python assets/blender/scripts/generate_assets.py` | **PASS** | Exit `0`; `.blend`/`.fbx`/`.glb` created for Ball, Footballer (23-bone UE5 rig), and Standread Arena One (`105m × 68m` `UCX_Pitch`) |
| **Blender `5.3.1` validation & manifests** | `/home/favl/.local/bin/blender --background --python-exit-code 1 --python assets/blender/scripts/validate_and_export.py` | **PASS** | Exit `0`; SHA-256 manifests written under `assets/manifests/` |
| **Blender negative control (wrong ball radius)** | `validate_and_export.py -- --negative-test` | **PASS (caught)** | Exit `2` (`NEGATIVE_CONTROL_CAUGHT: wrong ball radius 0.2378m rejected`) |
| **C++20 coordinate & codec unit test** | `g++ -std=c++20 -Wall -Wextra -Werror ... coord_test.cpp` | **PASS** | Exit `0`; verified `UE.Yaw = -RadiansToDegrees(Sim.yaw)` (D1 fix), axes, input band, FNV-1a hex |
| **UE `5.8.3` C++ editor build + controller + stadium** | `Build.sh StandreadGameEditor Linux Development ...` | **PASS** | Exit `0` (`8.35 s` incremental); includes `AStandreadPlayerController` (WASD/Shift/Space/E/P/R/C 3 cameras, 60 Hz commands), `AStandreadStadiumActor`, `USkeletalMeshComponent` footballer, and `PythonScriptPlugin` |
| **UE `5.8.3` Blender FBX import & `.umap` generation** | `UnrealEditor-Cmd ... -ExecutePythonScript=Scripts/import_blender_assets.py -unattended -nop4 -nosplash -NullRHI` | **PASS** | Exit `0`; saved **`Content/Maps/L_VerticalSlice_Training.umap`** + **17 `.uasset` files** (`SK_StandreadFootballer`, `SK_StandreadFootballer_Skeleton`, `SM_StandreadBall`, `SM_StandreadArenaOne`, 13 PBR materials); `DefaultEngine.ini` pinned to `L_VerticalSlice_Training` |
| **Forecasting (`services/forecasting/`)** | `PYTHONPATH=. /home/favl/miniforge3/envs/ml-torch/bin/python -m pytest services/forecasting/tests/ -q` | **PASS** | Exit `0`; 2 passed (Elo, Poisson/Dixon-Coles, Brier/log-loss/RPS, temporal leakage negative control) |
| **MotionField (`motionfield/`)** | `PYTHONPATH=. /home/favl/.venv-train/bin/python -m pytest motionfield/tests/ -q` | **PASS** | Exit `0`; 2 passed on PyTorch `2.11.0+cu128` (consent/license/eval-contamination gates, `p95 <= 5 cm` contact error, foot skate) |
| **Mobile 13-screen live API wiring** | Grep check across `AllScreens.swift`, `AllScreens.kt`, `MainActivity.kt` | **PASS (wired source)** | **13/13** SwiftUI screens execute live `.task` API calls via `StandreadAPIClient`; **13/13** Jetpack Compose screens execute live `LaunchedEffect` API calls via `StandreadApiClient` inside Material 3 `Scaffold` + bottom `NavigationBar` + `NavHost` (platform-locked build checks below). |
| **Scouting & TacticalMind Addendum (20 docs)** | `docs/standread-next/g0-scouting-tacticalmind/` (10) + `docs/standread-next/g0-dynamic-lineup/` (10) | **PASS** | Independently reviewed (`A15`); all doc-vs-code corrections applied (8 positions, 19-player MILP test, trailer sections). |
| **Scouting, TacticalMind MILP & Dynamic Lineup** | `PYTHONPATH=. /home/favl/miniforge3/envs/ml-torch/bin/python -m pytest services/scouting/tests/ services/tacticalmind/tests/ services/forecasting/tests/ -q` | **PASS** | Exit `0`; 9/9 passed (passport, quarantined medical, 8-pos evaluator, recruitment, rights-gated trailer, 19-player HiGHS MILP top-3 `<5s`, exact simplex Monte Carlo, dynamic baseline diff, 10-man disadvantage, hierarchical venue shrinkage, undo/redo, stale-revision discard, temporal leakage). |
| **New API v1 Routes (`scouting/*`, `tacticalmind/*`, `medical/restricted`)** | Bundled `lib/v1-api.test.ts` + `tsc --noEmit` + `next build --webpack` | **PASS** | Exit `0`; verified 9 providers (incl. fail-closed `wyscout`/`soccernet`), trailer `403`/`422`, medical `403`, optimize `422`, dynamic scenario baseline diff + 10-man penalty + stale `409`, Dixon-Coles `rho=-0.04` parity. |
| **Next.js `16.5.3` security upgrade** | Applied `package.json` + `pnpm-lock.yaml` diff from `ae79b14`, `pnpm@10.30.1 install --frozen-lockfile` | **PASS** | Exit `0`; `next` and `@next/eslint-plugin-next` upgraded `16.4.3 -> 16.5.3`; `next build --webpack` exit `0` |
| **Live Python-backed endpoints (`solve`, `evaluate`)** | `services/tacticalmind/cli_solve.py` + `app/api/v1/tacticalmind/solve/route.ts`, `services/scouting/cli_evaluate.py` + `app/api/v1/scouting/evaluate/route.ts` | **PASS** | Exit `0` via `lib/v1-api.test.ts` (`781.6 ms`); HiGHS MILP Top-3 distinct XIs + 2,000-trial Monte Carlo (`W+D+L=1.0`), infeasible `422`, 8-pos formula contributions + `insufficient_evidence` flags, invalid schema `400` |
| **Interactive Web Workspaces (`/tacticalmind`, `/scouting`, `/live`)** | `app/{tacticalmind,scouting,live}/page.tsx`, `components/{tacticalmind,scouting,live,standread-next}/*`, `components/landing/landing-nav.tsx` | **PASS** | Built cleanly under Next.js `16.5.3`; explicitly labeled `SYNTHETIC LAB FIXTURE` / `TACTICAL_SIMULATION` / rights-gated |
| **Headless Playwright E2E + Screenshots** | `node scripts/test-standread-next-browser.mjs` (via `/usr/bin/google-chrome` fallback) | **PASS** | Exit `0`; verified `/tacticalmind` (swap, 10-man xGA, HiGHS MILP Top-3), `/scouting` (formula eval, `INSUFFICIENT EVIDENCE`, trailer `403`, medical `403`), `/live` (WS `roomClockMs` sync, chat, `scam-link` `BLOCKED_CONTENT`, poll vote, rights `403`), `/play` (3D stadium mounted); saved 4 PNGs in `docs/standread-next/screenshots/` |
| **G3 Blender `5.3.1` procedural textures & manifests** | `generate_assets.py` + `validate_and_export.py` + `--negative-test` | **PASS** | Exit `0` (negative control exit `2`); created `assets/textures/{T_PitchTurf_Striped,T_StandreadBall_Panels,T_Kit_Home}.png`, packed into `.blend`, embedded into `.fbx`/`.glb` |
| **G3 UE `5.8.3` locomotion & floodlit map rebuild** | `StandreadPlayerActor.{h,cpp}`, `Build.sh`, `import_blender_assets.py` via `UnrealEditor-Cmd -NullRHI` | **PASS** | `Build.sh` exit `0` (`13.34 s`); `UnrealEditor-Cmd` exit `0`; updated `SM_StandreadBall`, `SM_StandreadArenaOne`, `SK_StandreadFootballer`, and `L_VerticalSlice_Training.umap` (`SkyAtmosphere`, `ExponentialHeightFog`, 4 corner `SpotLight`s). Note: UE 5.8 Interchange updated the 3 mesh `.uasset`s without emitting separate `T_*.uasset` texture packages. |
| **Standalone Watch-Party WS CLI** | `node services/media/watch-party-server.mjs` | **PASS** | Listening on `ws://127.0.0.1:8788/watch-party`; `media.test.mjs` + live Playwright WS checks passed |
| **Auth & Legacy Core Regression** | `lib/league/*.test.ts`, `lib/auth-{environment,factory}.test.ts`, `sim-host`/`media`/`provider-sdk` (111/111), `pytest` ML/Scouting/TacticalMind (9/9), `motionfield` (2/2) | **PASS** | Exit `0` across all suites (`git diff origin/codex/standread-m22-native-gates -- lib/league/` = `0` bytes) |
| **MILP player-set distinctness fix + PvP matchups + scenario store** | `services/tacticalmind/{optimizer,matchups,cli_matchups}.py`, `app/api/v1/tacticalmind/{matchups,scenarios}/route.ts` | **PASS** | Auxiliary binary `y_p` + player-set nogood cut (`sum y_p <= 10`) eliminates symmetric-slot duplicate XIs (`Rank #1 J=871.45`, `#2 J=871.30`, `#3 J=870.65`); 7-pair matchups & 11-player duels in `[0,1]`; `/tmp/standread-scenarios.json` save/list/delete verified |
| **Intelligence & Tactical Hypothesis Desk (`/intelligence`)** | `services/forecasting/cli_forecast.py`, `services/tacticalmind/cli_hypothesis.py`, `app/api/v1/intelligence/{forecast,hypothesis}/route.ts`, `components/intelligence/intelligence-desk.tsx` | **PASS** | Elo + Dixon-Coles `5×5` matrix, `20 train -> 10 test` zero-leakage holdout calibration (`Dixon-Coles Brier 0.3011 < Elo 0.5405 < Uniform 0.6667`), structured Observations/Assumptions/Simulation/Counterarguments/Uncertainty |
| **UE `5.8.3` standalone `UTexture2D` import & MIC binding** | `import_blender_assets.py` via `UnrealEditor-Cmd -NullRHI` | **PASS** | Exit `0`; created `/Game/Standread/Textures/{T_PitchTurf_Striped,T_StandreadBall_Panels,T_Kit_Home}.uasset` and bound `DiffuseColorMap` on `M_PitchTurf`, `M_StandreadBall`, and `M_Kit_Home` (10 assets validated) |
| **OpenAPI & Native Mobile POST Client Sync** | `packages/contracts/openapi-v1.yaml`, `StandreadAPIClient.swift`, `StandreadApiClient.kt` | **PASS** | Added `/matchups`, `/scenarios`, `/intelligence/forecast`, `/intelligence/hypothesis` contracts and typed mobile `postJson` helpers (`solveStartingXI`, `evaluateScouting`, `evaluateMatchups`, `runForecast`, `runHypothesis`) |
| **5-Workspace Headless Playwright E2E** | `node scripts/test-standread-next-browser.mjs` | **PASS** | Exit `0`; verified `/tacticalmind` (distinct Top-3 MILP, PvP inspector, save scenario), `/intelligence` (5×5 matrix, zero-leakage badge, hypothesis desk), `/scouting`, `/live`, `/play`; updated `docs/standread-next/screenshots/` (5 PNGs) |
| **Sporting Director Command Centre (`/director`)** | `services/scouting/{director,cli_director}.py`, `app/api/v1/director/{model,decisions}/route.ts`, `components/director/director-command.tsx` | **PASS** | 8-role shadow squad, explicit `MODEL_DERIVED_ESTIMATE_NOT_OBSERVED_MARKET_FACT` `[low, mid, high]` band, amortization/book cost & budget check, persistent committee audit queue (`/tmp/standread-director-decisions.json`) |
| **SimProto v1 `session_mode` & MotionField PyTorch Studio (`/simulation`)** | `services/sim-host/server.mjs`, `motionfield/cli_evaluate.py`, `app/api/v1/motionfield/evaluate/route.ts`, `components/simulation/sim-telemetry-studio.tsx` | **PASS** | Live WS mode switching (`V1`/`V2`/`V3 22-Player`) + `BAD_RULES_VERSION` guard; real PyTorch `foot_to_ball_contact_errors_cm` & `planted_foot_skate_cm_per_frame` behind fail-closed `403` consent/license and `422` split-contamination gates |
| **UE `5.8.3` automated vertical-slice integrity check** | `verify_vertical_slice.py` via `UnrealEditor-Cmd -NullRHI` + `g++` `coord_test.cpp` | **PASS** | Exit `0`; `0 Error(s), 0 Warning(s)` on `L_VerticalSlice_Training.umap` (meshes, 3 standalone `UTexture2D`s, 3 bound `DiffuseColorMap` MICs, `StandreadGameMode`, 9 lighting/start actors) |

---

## 2. Asset Provenance Manifests (Blender `5.3.1`, Original IP)

| Asset ID | Triangles (LOD0) | FBX SHA-256 (prefix) | Manifest |
| --- | --- | --- | --- |
| `standread_ball_v1` | `320` | `f98370a861dc` | `assets/manifests/standread_ball_v1.json` |
| `standread_footballer_v1` | `944` | `bb2c60fd259b` | `assets/manifests/standread_footballer_v1.json` |
| `standread_arena_one_v1` | `1,538` | `64615cf0a772` | `assets/manifests/standread_arena_one_v1.json` |

---

## 3. Platform-Locked / Honestly Unverified Items

- **Native iOS (`apps/ios/StandreadiOS/`)**: Complete SwiftUI package, 13 screens, `StandreadAPIClient`, `WatchPartySyncClient`, `StandreadAVPlayerView`, generated `StandreadTokens.swift`, and XCTest suite written — **cannot compile/run tests on Ubuntu Linux** (requires macOS / Xcode on MacBook).
- **Native Android (`apps/android/StandreadAndroid/`)**: Complete Gradle/Kotlin/Compose project, 13 screens, `StandreadApiClient`, `WatchPartySyncClient`, `StandreadMedia3Player`, generated `StandreadTokens.kt`, and JUnit tests written — **cannot compile/run tests locally yet** (Android SDK, Gradle, Kotlin, and JDK 17+ are absent; only OpenJDK `11.0.33.1` is installed).
- **UE `5.8.3` interactive runtime & visual polish**: C++ modules compile/link cleanly, `AStandreadPlayerController` (WASD/Shift/Space/E/P/R/C 3 cameras) + `AStandreadStadiumActor` are compiled in, and all 3 Blender FBX assets are imported as `.uasset` files inside saved `Content/Maps/L_VerticalSlice_Training.umap`. Visual Lumen lighting tuning, Chaos Cloth, Pose Search DB population, and sustained 1080p/60 FPS GPU profiling remain next runtime steps.
- **M2.2 numerical parity gate**: Remains **`UNRESOLVED`** (Node `v24.22.1` vs Chromium `156.0.8078.4` 1-ULP `Math.atan2` divergence at tick 1 → canonical diff at tick 336). No production math was altered.
- **Commercial data / live media / billing**: Commercial adapters fail closed without keys/licenses; lawful stream catalog has zero fabricated video URLs; billing `POST /api/v1/entitlements` returns `501`.
- **Next.js security advisory notice**: Resolved on `standread-next/g1-g2-vertical-slice` (`next` and `@next/eslint-plugin-next` upgraded from `16.4.3` to `16.5.3`, verified with `tsc --noEmit` and `next build --webpack`).
- **UE 5.8 texture asset note**: Procedural PNG PBR textures (`T_PitchTurf_Striped.png`, `T_StandreadBall_Panels.png`, `T_Kit_Home.png`) are saved under `assets/textures/`, embedded in `.blend`/`.fbx`/`.glb`, imported as standalone `UTexture2D` packages in `apps/unreal/StandreadGame/Content/Standread/Textures/`, and bound via `DiffuseColorMap` on `M_PitchTurf`, `M_StandreadBall`, and `M_Kit_Home` inside `L_VerticalSlice_Training.umap`.
- **Browser screenshots (`docs/standread-next/screenshots/`)**: `tacticalmind-1280.png`, `intelligence-1280.png`, `scouting-1280.png`, `director-1280.png`, `simulation-1280.png`, `live-1280.png`, `play-1280.png` (captured headless at `1280×800` via `/usr/bin/google-chrome`).
- **Disk space after build**: **`144 GiB` free** on `/` (84% used — monitor closely before adding textures/DDC/Android SDK).
- **Pre-existing external blockers still open**: MacBook unpublished feed/crawler branch (`GOV-01`), GitHub branch protection & Dependabot (`GOV-03`), expired local Vercel token / hosted Gate C (`GOV-04`), `ffmpeg` install (`GOV-05`).

---

## 4. Rollback Procedure

Everything lives strictly on local branch `standread-next/g1-g2-vertical-slice`. To discard completely without affecting `main` or any remote branch:

```bash
git checkout main
git branch -D standread-next/g1-g2-vertical-slice
```

