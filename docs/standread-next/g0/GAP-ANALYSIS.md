# STANDREAD NEXT — G0 Gap Analysis

**Audit Date:** 2026-12-19  
**Method:** Diff of verified repository state (`CAPABILITY-INVENTORY.md`, `CURRENT-ARCHITECTURE.md`) against `TARGET-ARCHITECTURE.md` across Workstreams A–K.

---

## 1. Critical Blockers Summary (Must Resolve Before / At G1)

| ID | Blocker | Severity | Evidence | Impact |
| --- | --- | --- | --- | --- |
| **B1** | **Diverged PR stack (PRs #1–#5 unmerged + orphan `auth1`)** | CRITICAL | `main` (`4c1dd8ed47`) is 2 asset commits ahead of `c147cff`, lacks all M1.1–M2.2 code, and PR #3 (`draft`) & PR #4 both target PR #2 while #3 is in #4 ancestry. | High merge-conflict risk; current Production lacks M1.1 auth isolation and CI workflows. |
| **B2** | **M2.2 exact numerical parity gate FAIL** | CRITICAL | CI Run `41001553080`: Node `v24.22.1` vs Chromium `156.0.8078.4` diverge 1 ULP in `facingYaw` (`Math.atan2`) at **tick 1**, causing `firstCanonicalDifference: 336`. | Blocks any native C++ simulation migration or cross-runtime lockstep multiplayer claim. |
| **B3** | **M2.1 browser regression CI FAIL** | HIGH | CI Run `40978676406`: `scripts/test-training-browser.mjs:238` failed fixed 300 ms fallback movement wait (fix exists unmerged on `m22-native-gates`). | PR #5 cannot pass CI or merge cleanly. |
| **B4** | **Unpublished feed/crawler branch missing** | HIGH | PR #2 references an unpublished local branch; absent from all 8 GitHub branches and this Linux host. | Risk of duplicating or losing existing provider/crawler engineering. |
| **B5** | **Zero GitHub branch protection & security controls** | CRITICAL | All 8 branches `protected=false`, `rulesets=[]`, `Preview`/`Production` `protection_rules=[]`, `can_admins_bypass=true`, Dependabot `403` disabled. | Any push to `main` triggers Production deployment with zero required checks or reviews. |
| **B6** | **Workstation disk space constrained (145 GiB free)** | HIGH | `df -h /`: 724G used / 916G total (84% used). | UE 5.8.3 project builds + DDC + Blender textures + Android SDK + MotionField datasets will rapidly exhaust disk. |
| **B7** | **Mobile toolchains missing on Linux workstation** | HIGH | No Android SDK/Gradle/Kotlin; only OpenJDK `11.0.33.1` (AGP 8+ needs JDK 17+). No Xcode/Swift (requires macOS/MacBook). | Blocks G7 Android builds locally; iOS requires MacBook coordination. |
| **B8** | **Invalid local Vercel CLI token + unverified hosted Gate C** | HIGH | `vercel whoami` fails; PR #3 reports live hosted Neon connectivity and temp-grant revocation remain unverified. | Cannot verify live Preview/Production DB isolation from this workstation. |
| **B9** | **No commercial data or broadcast rights** | HIGH | Only TheSportsDB free key `"123"` (intel-only, no video), FPL, and RSS exist. | Blocks live commercial analytics/forecasting redistribution and all copyrighted match video streaming. |
| **B10** | **`next.config.mjs` suppresses TS build errors** | MEDIUM | `typescript: { ignoreBuildErrors: true }` on `main`. | Production web builds can succeed despite type errors if CI `typecheck` is bypassed. |
| **B11** | **Duplicate Next.js tree inside `backend/apps/intelligence-os/`** | MEDIUM | Separate `package-lock.json` copy of root app (`pnpm-lock.yaml`). | Drift, duplicate dependency audit surface, and ambiguous build root. |
| **B12** | **Manifest architecture mismatch** | MEDIUM | `public/images/standread/manifest.json` lists `"Expo · React Native · iOS & Android"`. | Contradicts Blueprint mandate for fully native SwiftUI & Kotlin/Compose. |
| **B13** | **Python version mismatch locally** | MEDIUM | System Python `3.10.12` vs `backend/pyproject.toml` `requires-python = ">=3.11"`. | Requires dedicated Python 3.11+ env for `backend/` verification. |
| **B14** | **Unresolved low advisory `deepmerge@4.3.1`** | LOW | `GHSA-gcqx-w48m-w2h4` via `shadcn` production dependency (`m21` publication report). | Requires moving `shadcn` to `devDependencies` / replacing or explicit risk disposition before release. |

---

## 2. Workstream-by-Workstream Gap Matrix (A–K)

| Workstream | Current Verified State | Target State | Gap Size | Primary Dependencies |
| --- | --- | --- | --- | --- |
| **A — Unreal Engine** | Zero UE files in repo; UE `5.8.3` installed locally `[VERIFIED]`. | Pinned UE `5.8.3` C++ project, versioned `SimProto v1` bridge, 1 playable vertical slice. | **LARGE** (greenfield) | B1, B6, G1 contracts |
| **B — Blender & Assets** | Zero `.blend` files; Blender `5.3.1` installed & headless-verified `[VERIFIED]`. | Headless export/validation pipeline, original player rig, 1 realistic stadium, LOD0–3, provenance manifests, Git LFS. | **LARGE** (greenfield) | B6, Git LFS enablement |
| **C — MotionField** | Zero motion datasets/code; RTX 4080 SUPER + `torch 2.11.0+cu128` verified `[VERIFIED]`; `ffmpeg` missing. | Licensed capture/footage → 3D pose → Blender retarget → UE5 Pose Search DB; `p95 <= 5 cm` contact error. | **LARGE** (greenfield) | Licensed footage/mocap, `ffmpeg`, B6 |
| **D — Football Gameplay** | 5-player M1.3 (`V2`) & opt-in 22-player M2.1 (`V3`) on unmerged PRs; M2.2 parity fails. | Complete 11v11 match rules (offside, fouls, GK, fatigue, subs), tactical AI, authoritative multiplayer. | **MEDIUM→LARGE** | B1, B2, B3 |
| **E — Player Intelligence** | Entity dossiers, evidence graph, `nqfin` provenance core exist on `main`. | 5 separated versioned representations (observed/physical/tactical/modelled/gameplay), scouting, radar/beeswarm, valuation with uncertainty. | **MEDIUM** | Commercial data license (B9) |
| **F — Forecasting & Hypothesis Desk** | OpenRouter hypothesis desk on `main` (context-bounded packets); no calibrated forecasting pipeline. | Elo / Poisson / Dixon-Coles baselines → GBDT/learned models, temporal CV, Brier/log-loss/RPS/calibration, model registry. | **MEDIUM→LARGE** | Licensed historical dataset |
| **G — Football Data Infra** | `nqfin` ingestion framework + TheSportsDB/FPL/RSS on `main`; unpublished crawler branch missing (B4). | Provider-independent `FootballProvider` SDK + adapters + verified procurement contracts + correction lineage. | **MEDIUM** | B4, Vendor agreements (B9) |
| **H — Native iOS & Android** | Zero Swift/Kotlin projects; `manifest.json` still references Expo. | Complete native SwiftUI (`apps/ios`) and Kotlin/Compose (`apps/android`), 13 operational screens, game packaging vs cloud-stream eval. | **LARGE** (greenfield) | B7, OpenAPI v1, MacBook |
| **I — Standread Live** | Unused Twitch env vars + intel-only `/api/multiview` stub. | AWS IVS/LL-HLS + WebRTC co-hosting, synchronized watch parties (`p95 <= 500 ms`), moderated WS chat, fail-closed rights. | **LARGE** (greenfield) | Media/broadcast legal clearance, cloud budget |
| **J — Design System** | Tailwind 4 + shadcn tokens in root Next.js app; 19 reference images added Dec 19. | Shared `packages/design-tokens` consumed by Web, iOS, Android, and UE5 broadcast UI overlays. | **MEDIUM** | G1 foundation |
| **K — Security & Infra** | Auth tier-grant guard on `main`; Preview isolation on PR #1 (hosted Gate C blocked); zero branch protection. | Protected `main`, rulesets, environment gates, Dependabot, secrets vault, OTel/Prometheus/Grafana, CI on root, payment freeze gate. | **HIGH** | B5, B8, B10, B14 |

---

## 3. Non-Code Operational Gaps

- **Missing external hardware/access in this session:** MacBook (macOS/Xcode/Apple Developer signing + unpublished crawler branch), live Neon DB credentials, Vercel valid CLI token, GitHub `admin:repo_hook` / repo ruleset admin review, and AWS/cloud account for IVS/S3/dedicated servers.
- **No CI cost/budget approval yet:** Cloud GPU streaming, AWS IVS egress, commercial data APIs, and mocap licensing require explicit owner budget approval before provisioning.

