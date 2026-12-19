# STANDREAD NEXT — Scouting, Video & TacticalMind Backlog + Agent Boundaries

**Date:** 2026-12-19  
**Local Foundation Completed on `standread-next/g1-g2-vertical-slice`:** Passport + quarantined medical domain, 8-position evaluator, recruitment ranker, rights-gated trailer planner, opposition matchup engine, HiGHS MILP Starting XI optimizer (10 strategies + top-K), deterministic Monte Carlo simulator, temporal validation harness, 9-provider SDK, and `/api/v1/{scouting,tacticalmind,medical}/*` contracts.

---

## 1. Dependency-Ordered Roadmap (Scouting + TacticalMind L1–L8)

| ID | Milestone | Deliverable | Hard Dependency |
| --- | --- | --- | --- |
| **ST-01** | **L1–L3 Foundation** | Schemas, passport, quarantined medical, 8-pos evaluator, MILP XI optimizer, Monte Carlo sim, fail-closed APIs | **Done locally** (unit-tested) |
| **ST-02** | **Commercial Pilot Licensing** | Negotiate **Hudl Wyscout** derivative/API terms + **Sportmonks** Phase 1 commercial data feed + direct club partner footage | Owner commercial authorization |
| **ST-03** | **Video Ingest Worker (`ffmpeg` + S3)** | Install `ffmpeg`, build durable async worker queue (Temporal or equivalent) + FFmpeg template trailer renderer | ST-02 + disk headroom |
| **ST-04** | **CV Tracking & Action Pipeline** | RT-DETR + ByteTrack + Jersey OCR + RTMPose + SoccerNet-compatible action spotting + `pgvector` clip search | ST-03 + licensed corpus |
| **ST-05** | **Command Centre Web UI (L7)** | Drag-drop Starting XI pitch, man-for-man matchup board, side-by-side Monte Carlo comparison, trailer player inside `/app` | ST-01 |
| **ST-06** | **Native Mobile Scouting & Coach Tabs** | Add Scout shortlist, Trailer viewer & TacticalMind XI optimizer views to SwiftUI iOS & Kotlin/Compose Android | ST-05 + Xcode / Android SDK |
| **ST-07** | **UE 5.8.3 Tactical Scenario Viz (L4)** | Visualize selected Starting XI / pressing / set-piece scenarios via `SimProto v1` + MotionField animations | G3/G4 + M2.2 policy |
| **ST-08** | **Live Coaching Intelligence (L6)** | Real-time matchup monitoring, formation-change alerts, substitution evaluation (competition-regulation gated) | Authorized live feed + ST-04 |
| **ST-09** | **Held-Out Club Pilot Validation (L8)** | Evaluate ID precision (`>=99%`), event F1 (`>=0.90`), sync (`<=1s`), trailer gen (`<=60s`), coach usefulness (`>=80%`) | ST-02..ST-08 |

---

## 2. Specialist Assistant Agent Boundaries (11 Read-Only / Service-Bound Roles)

All domain assistants consume **authoritative backend services only**. None may invent statistics, mutate canonical player records directly, or override media/medical permissions:

1. **Scout Agent** — Structured discovery queries via `services/scouting/recruitment.py`.
2. **Video Analyst Agent** — Action detection/retrieval via indexed clip store.
3. **Trailer Director Agent** — Assembles 120–180 s reel plans via `services/scouting/trailer_engine.py` (rights-gated).
4. **Tactical Analyst Agent** — Formation/compatibility evaluation via `services/tacticalmind/matchups.py`.
5. **Performance Agent** — Historical/current ratings via `services/scouting/evaluator.py`.
6. **Transfer Intelligence Agent** — Valuation w/ uncertainty (never asserts inferred value as observed market fee).
7. **Opposition Analyst Agent** — 10-category opposition dossiers (strictly source-cited).
8. **Live Match Agent** — Real-time event monitoring & alerts on authorized feeds only.
9. **Forecasting Agent** — Calibrated Elo/Poisson/Dixon-Coles/GBDT predictions via `services/forecasting/`.
10. **Evidence Auditor Agent** — Verifies `EvidenceStamp`, source IDs, confidence & clip links before publication.
11. **Rights Guardian** — Final fail-closed check on footage, derivative trailers, territory, medical & export permissions.

