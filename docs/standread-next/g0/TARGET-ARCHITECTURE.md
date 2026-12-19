# STANDREAD NEXT — G0 Target Architecture

**Status:** `[PROPOSED]` — Architectural baseline pending G0 approval.  
**Core Invariant:** One canonical domain model and **one authoritative gameplay simulation**. Unreal Engine 5.8.3, Next.js Web, Native iOS, and Native Android are presentation/client surfaces consuming versioned contracts — never independent rule or physics authorities.

---

## 1. Platform Ecosystem Diagram

```mermaid
flowchart TB
  subgraph Clients["Client & Presentation Surfaces"]
    UE["apps/unreal (UE 5.8.3 C++ Presentation)\nSingle Playable Stadium Vertical Slice -> 11v11"]
    Web["apps/web (Existing Next.js 16.3.0 / React 19)\nGod View · Reality · Intel · Scout · Studio · Play · Live"]
    iOS["apps/ios (Native Swift / SwiftUI)\nAVPlayer · Metal · APNs · StoreKit"]
    Android["apps/android (Native Kotlin / Jetpack Compose)\nMedia3 · Vulkan · FCM"]
  end

  subgraph Contracts["packages/contracts (Versioned Single Source of Truth)"]
    OpenAPI["OpenAPI 3.1 Specs (REST)"]
    Events["AsyncAPI / WebSocket Event Schemas"]
    SimProto["Simulation Bridge Schema v1 (Snapshot / Input / Tick / V1-V3 RulesID)"]
    Tokens["packages/design-tokens (Colors · Type · Spacing · Broadcast Overlays)"]
  end

  subgraph Core["Authoritative Domain, Gameplay & Services"]
    SimEngine["engine/simulation (Canonical 60 Hz Deterministic Authority)\nV1/V2/V3 Legacy Preserved · Single Source of Physics & Rules"]
    API["services/api (Existing FastAPI 'nqfin' + Next.js BFF Consolidation)\nAuth · Entitlements · Entities · Claims · Evidence"]
    DataSvc["services/football-data (Provider-Independent Adapters)\nTheSportsDB · Sportmonks · StatsBomb · Opta · SkillCorner"]
    Intel["services/intelligence + forecasting (Python / PyTorch)\nElo/Poisson/Dixon-Coles -> GBDT -> Calibration · Tactical Hypothesis Desk"]
    Media["services/media + watch-party (AWS IVS / LL-HLS / WebRTC)\nFail-Closed Rights & Territory · Synced Clock · Moderated Chat"]
  end

  subgraph Pipelines["Production Pipelines (Offline / Workstation)"]
    Blender["assets/blender (Blender 5.3.1)\nCharacters · Stadium #1 · Kits · LODs · Provenance Manifests"]
    Motion["motionfield/ (PyTorch CUDA on RTX 4080 SUPER)\nLicensed Capture -> Pose/3D -> Retarget -> Pose Search DB"]
  end

  subgraph Data["Persistence & Infrastructure"]
    PG[("PostgreSQL (Neon / Managed)\nCanonical Entities · Lineage · Audit")]
    Redis[("Redis\nCache · PubSub · Watch-Party Sync")]
    S3[("S3-Compatible Object Storage\nReplays · Assets · Licensed Clips")]
    Obs["OpenTelemetry · Prometheus · Grafana"]
  end

  UE <-->|SimProto IPC/WS/UDP| SimEngine
  Web <--> OpenAPI
  iOS <--> OpenAPI
  Android <--> OpenAPI
  Web & iOS & Android <--> Events
  OpenAPI --> API
  Events --> Media
  API --> PG & Redis & S3
  DataSvc --> PG
  Intel --> PG & S3
  Media --> Redis & S3
  Blender -->|"glTF / FBX + Manifest"| UE
  Motion -->|"Retargeted Anims + Pose DB"| UE
  API & Media & DataSvc & Intel --> Obs
```

---

## 2. Canonical Technology Stack (Reconciled With Verified Host & Repo)

| Layer | Target Technology | Grounding / Rationale |
| --- | --- | --- |
| Game Engine | **Unreal Engine 5.8.3** (`CL 58210709`) | Pinned to installed workstation binary `[VERIFIED]`. |
| Gameplay Bridge | **C++** + Versioned JSON/Binary IPC (`SimProto v1`) | Preserves existing TypeScript simulation authority until M2.2 native parity is solved and separately approved. |
| 3D Asset Production | **Blender 5.3.1** (headless `bpy` CI + artist GUI) | Pinned to installed workstation binary `[VERIFIED]`. |
| Rigging & Animation | UE5 **Control Rig**, **IK Retargeter**, **Pose Search**, **Motion Matching**, **MotionWarping**, **AnimationWarping** | All plugins verified installed in UE `5.8.3` `[VERIFIED]`. |
| Cloth & Cinematics | **Chaos Cloth**, **Unreal Sequencer** | Scalable garment sim; broadcast cameras/replays. |
| Rendering | **Lumen** & **Nanite** where GPU budget permits (desktop fallback profiles) | RTX 4080 SUPER dev baseline; 1080p/60 FPS target. |
| Web Frontend | **Existing Next.js 16.3.0 / React 19 / TypeScript** | Evolutionary modernization — zero destructive rewrite. |
| Native iOS | **Swift / SwiftUI**, AVPlayer, Metal, APNs, StoreKit | Supersedes `manifest.json`'s stale Expo/React Native label per explicit Blueprint mandate. Built on MacBook. |
| Native Android | **Kotlin / Jetpack Compose**, Media3, Vulkan, FCM | Fully native per Blueprint mandate. Requires JDK 17+ & Android SDK setup. |
| Backend Core | **Existing Python FastAPI (`nqfin`)** + thin Next.js BFF | Avoid unnecessary microservices; keep modular monolith until load justifies extraction. |
| ML / Forecasting / MotionField | **Python / PyTorch CUDA** (`torch 2.11.0+cu128` verified in `.venv-train`) | Isolated ML workloads on RTX 4080 SUPER; never run cloud LLMs in the 60 Hz loop. |
| Persistence & Messaging | **PostgreSQL**, **Redis**, **S3-compatible object storage** | Reuse existing Neon/Postgres & Drizzle/SQLAlchemy schemas; add S3/R2 for large assets/replays. |
| Live Media | **AWS IVS / LL-HLS** (broadcast) + **WebRTC** (co-hosting / interactive) | Original creator feeds & licensed streams only; fail-closed rights gate. |
| Contracts | **OpenAPI 3.1** + **AsyncAPI** + **JSON Schema (`SimProto v1`)** | Shared across Web, iOS, Android, UE5, and Backend. |
| Observability | **OpenTelemetry**, **Prometheus**, **Grafana** | Structured traces, sim tick histograms, stream sync offset metrics. |
| CI/CD & Hosting | **GitHub Actions** + existing **Vercel** (web) + **Git LFS** (binary assets) | Preserve Preview/Production isolation and branch protections. |

---

## 3. Single-Authority Invariant & Anti-Microservices Rule

1. **Gameplay authority:** `engine/simulation` (evolved directly from `lib/league/simulation.ts`) owns tick counter, player kinematics, ball flight/spin/bounce, contact/possession, rules (`V1`/`V2`/`V3`), fouls, and replay hashes. Unreal Engine 5 reads state snapshots and sends quantized input commands; animation **never** adjudicates goals, collisions, or possession.
2. **Numerical preservation:** Legacy rules `standread-football-m1.1-v1`, `standread-football-m1.3-v2`, and `standread-football-m2.1-v3` remain immutable. Any C++/fixed-point simulation port is a **new versioned rules identity** gated behind independently verified M2.2 cross-runtime determinism proofs.
3. **Evidence & epistemic separation:** Every intelligence record distinguishes `OBSERVED` (licensed source fact), `DERIVED` (statistical computation), `MODELLED` (forecast/valuation with uncertainty), `HYPOTHESIS` (context-bounded AI reasoning), and `SYNTHETIC` (simulation/demo fixtures). Preserves the constitutional invariants already implemented in `backend/src/nqfin`.
4. **No premature microservices:** Do not split `backend/src/nqfin` into 10 separate network services during G1–G5. Keep clean internal package boundaries (`identity`, `football_data`, `intelligence`, `forecasting`, `media`, `watch_party`, `competitions`) inside the existing deployable backend, extracting only when independent scaling or blast-radius isolation requires it.
5. **No cloud LLM in the 60 Hz loop:** TacticalMind AI uses interpretable utility/role-based policies inside the deterministic step. LLMs operate asynchronously only in the Tactical Hypothesis Desk over bounded, source-cited context packets.

---

## 4. Product Pillars Mapping

| Pillar | Primary Runtime Surface | Backend Module | Status |
| --- | --- | --- | --- |
| **Standread Play** | UE 5.8.3 (desktop/future mobile), Web `/play` | `engine/simulation` + authoritative dedicated servers (G9) | Playable prototype on PRs #2–#4; UE5 planned |
| **Standread Live** | Web, iOS, Android | `media` + `watch_party` (IVS/WebRTC, fail-closed rights) | Planned (G8) |
| **Standread Intelligence** | Web, iOS, Android | `football_data` + `intelligence` + `forecasting` | Partial on `main` (TheSportsDB/FPL/evidence core) |
| **Standread Reality** | Web (3D R3F/UE replay), iOS, Android | `tactical` + `engine/simulation` replay | Partial on `main` (missing real-match tracking feeds) |
| **Standread Mobile** | Native SwiftUI (`apps/ios`) & Compose (`apps/android`) | Shared OpenAPI + `packages/design-tokens` | Planned (G7) |
| **Standread Arena** | UE 5.8.3 + Web/Mobile companion | `competitions` + dedicated match servers | Planned (G9) |

