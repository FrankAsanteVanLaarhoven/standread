# STANDREAD NEXT — G0 Acceptance Gates & Quality Assurance Contract

**Status:** `[PROPOSED]` — Preregistered pass/fail gates. No milestone may be declared complete solely because documentation exists. Every exit gate requires actual command exit statuses, artifacts, independent review, and rollback steps.

---

## 1. Universal QA Requirements (Every Increment G1–G11)

Per Directive Section 16, every engineering increment PR must attach:
1. Explicit hypothesis or engineering objective.
2. Baseline measurements (before change).
3. Quantitative acceptance criteria (preregistered).
4. Unit tests, integration tests, and end-to-end tests.
5. Negative controls (proving the check fails when the bug/exploit is present).
6. Discriminating mutation tests (proving tests catch real semantic faults).
7. Performance measurements (actual hardware, resolution, DPR, duration — never synthetic guesses).
8. Independent review sign-off (separate agent/reviewer conversation).
9. Source & evidence manifests (commit SHA, SHA-256 hashes of artifacts).
10. Exact reproduction instructions.
11. Honest limitations list.
12. Tested rollback procedure.

**Zero-cheating rules:** A failed command, skipped test, muted assertion, or missing artifact NEVER counts as a pass. Failed experiments must be preserved.

---

## 2. Milestone Exit Gates (`G0` → `G11`)

| Gate | Objective | Quantitative Exit Criteria | Required Evidence / Verdict |
| --- | --- | --- | --- |
| **G0** | Read-only repo, infra & toolchain audit | 15 audit docs + `INDEPENDENT-REVIEW.md` (16 total) with verified source refs; zero tracked files mutated; honest blockers listed | `CAPABILITY-INVENTORY.md` through `INDEPENDENT-REVIEW.md` + `git status` clean except `docs/standread-next/g0/` |
| **G1** | Consolidated `main`, contracts, LFS, governance | PRs #1–#5 consolidated with green CI; `main` protected; `SimProto v1`, `OpenAPI 3.1`, `AsyncAPI`, `design-tokens`, `.gitattributes` merged; `manifest.json` updated to native SwiftUI/Compose; `ignoreBuildErrors` removed; crawler branch disposition recorded | Green GitHub Actions on `main`, ruleset JSON snapshot, schema validation exit `0` |
| **G2** | UE 5.8.3 simulation bridge & playable vertical slice | Unmodified `V2` sim drives UE `5.8.3` original Blender footballer + 4 training players via `SimProto v1`; **100% hash parity** over 600-tick replay vs Web `/play`; coordinate unit test passes; graceful disconnect handling; initial desktop FPS & latency measured | UE5 build log, recorded gameplay video, 600-tick parity report, RTX 4080 SUPER profile |
| **G3** | Blender 5.3.1 asset pipeline & Stadium #1 | Reproducible headless export passes all checks (transforms, UVs, normals, skeleton, collision, LOD0–3, license manifest); "Standread Arena One" loads cleanly in UE `5.8.3` at desktop target **1080p / sustained >= 60 FPS** (frame time <= `16.67 ms`) | Blender validation exit `0`, UE5 import log, 60s+ GPU frame-time CSV, manifest SHA-256 |
| **G4** | MotionField animation vertical slice | Licensed/consented dataset registry approved before training; P0 motion categories retargeted to UE5 Pose Search; **foot-to-ball contact `p95 <= 5 cm`**; median foot skate `< 2.0 cm/frame`; measured vs inferred vs synthetic tagged cleanly | Registry audit, UE5 telemetry JSON (`contact` events), side-by-side capture video |
| **G5** | Qualified 22-player gameplay | Full 11v11 rules (offside, fouls, cards, advantage, penalties, corners, throw-ins, GK dives/saves, fatigue, subs); interpretable tactical AI; **100% replay compatibility for legacy V1/V2/V3**; sustained **1080p / 60 FPS** desktop; **input latency `p95 <= 80 ms`** | Automated match-rules suite + mutation tests + 10-min 11v11 soak test + latency report |
| **G6** | Intelligence & calibrated forecasting | Phase 1 commercial provider adapter (e.g., Sportmonks) passes idempotence, correction lineage, identity, freshness & synthetic-isolation tests; 5-layer player dossier live; Elo/Poisson/Dixon-Coles baselines beat naive baselines on temporally split held-out data; Brier, log loss, RPS & calibration curves published; hypothesis desk tags observation/assumption/hypothesis/uncertainty | Temporal CV report, leakage negative control, provider contract tests |
| **G7** | Native iOS & Android apps | SwiftUI (`apps/ios`) and Kotlin/Compose (`apps/android`) compile & pass CI; **100% of 13 release screens connected to live backend contracts** (zero dead nav/fake stats); **`>= 99.9%` crash-free** in qualified beta; WCAG/VoiceOver/TalkBack checked; Play packaging vs cloud-stream spike decision report signed | XCTest + Espresso/Compose UI tests, beta telemetry report, Play spike benchmark |
| **G8** | Standread Live & watch parties | Lawful creator streams + authorized content only; **fail-closed rights/territory/entitlement tests** pass (negative control returns `403`, zero URL leak); **watch-party sync `p95 <= 500 ms`**; co-hosting WebRTC + moderated WS chat + kill-switch tested | Load test, sync offset histogram, rights negative-control suite |
| **G9** | Authoritative multiplayer & competitions | Dedicated server authority with prediction/reconciliation; M2.2 cross-runtime contract resolved if deterministic lockstep used; cheating/tamper negative controls rejected; tournaments/leaderboards operational | Multi-client soak test, packet-loss/jitter tests, server CPU/RAM profile |
| **G10** | Security, performance & prod qualification | Zero critical/high CVEs; pen-test findings closed; Preview/Prod isolation (Gate C) verified live; payment/billing security & tax gate separately approved; GDPR/Privacy manifests verified; DR/rollback rehearsed | Security report, Gate C live evidence, rollback timing log |
| **G11** | Controlled release | Explicit written authorization from project owner; staged rollout (e.g., 5% → 25% → 100%); alerting live; on-call runbook tested | Signed release checklist, live telemetry dashboard |

---

## 3. Preregistered Production KPIs (Blueprint Section 15 — Targets, Not Achieved)

| KPI | Target | Frame / Scope | Current Measured Baseline |
| --- | --- | --- | --- |
| Desktop gameplay frame rate | Sustained **1080p / 60 FPS** (`<= 16.67 ms` avg frame) | UE 5.8.3, RTX 4080 SUPER | **UNMEASURED** (Web R3F PR #2 was `120.05 FPS` at `1280×900`, `frameP95Ms: 9.20`; PR #4 was `119.60 FPS` at `1920×1080` viewport / `1230×558` canvas DPR 1, `frameP95Ms: 9.40` on M1 Max — not 1080p UE5) |
| Physical input latency | **`p95 <= 80 ms`** | End-to-end device-to-visible photon | **UNMEASURED** |
| Foot-to-ball contact error | **`p95 <= 5 cm`** | Authoritative `contact` events in UE5 | **UNMEASURED** (6 sampled geometric checks on Web PR #4 only) |
| Legacy replay compatibility | **100%** for `V1` / `V2` / `V3` | Seeded & regression replays | **PASS on unmerged PRs #1–#4** (`m11-v1-replay.json`); **NOT on `main`** |
| Native mobile stability | **`>= 99.9%`** crash-free sessions | Qualified beta (iOS + Android) | **UNMEASURED** (apps do not exist yet) |
| Live watch-party sync | **`p95 <= 500 ms`** offset | Room participants on LL-HLS + WS | **UNMEASURED** (Live does not exist yet) |
| Operational release screens | **100%** bound to real contracts | Web + iOS + Android | **Partial** (Web desks exist; iOS/Android do not exist) |
| M2.1 simulation step time | Existing frozen bound `0.135917 ms` p95 | Single-thread JS sim step | `0.105750 ms` reported on PR #5 (local Apple M1 Max; not GPU FPS) |

