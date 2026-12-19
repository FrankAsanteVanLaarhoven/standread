# STANDREAD NEXT — Manager & Sporting Director Command Centre

**Priority End-to-End Professional Scouting Workflow:**

```text
Licensed match ingestion
  → Verified canonical player identity (backend/src/nqfin/entities/registry.py)
  → Event & video synchronization (<= 1 s p95 target)
  → Position-specific player evaluation (services/scouting/evaluator.py)
  → Automated 120-180 s trailer plan (services/scouting/trailer_engine.py)
  → Recruitment shortlist & club-fit ranking (services/scouting/recruitment.py)
  → Sporting director review & committee approval (/api/v1/scouting/shortlist)
```

---

## 1. Professional Product Modules (Single Shared Authority)

`STANDREAD Scout`, `Director`, `Coach`, `Player Intelligence`, `Vision`, `Live`, `Replay`, `Market`, `Studio`, `Simulation`, `Academy`, and `Connect` all consume the **same** backend identity registry, permissions, evidence ledger, and fail-closed rights gate.

## 2. Manager Command Centre Functional Requirements (Workstream L7)

- Interactive 2D & 3D football pitches (reusing existing `/app` Reality + `/play` + UE `5.8.3` viewer).
- Drag-and-drop Starting XI selection & formation editing (`4-3-3`, `4-2-3-1`, `3-5-2`, `4-4-2`).
- Man-for-man opposition comparison matrix (`services/tacticalmind/matchups.py`).
- Automatic constrained Starting XI optimization across 10 strategies (`services/tacticalmind/optimizer.py`).
- Side-by-side Monte Carlo simulation comparisons w/ 95% CIs (`services/tacticalmind/simulator.py`).
- Rights-gated video evidence playback & 120–180 s tactical briefing generator.
- Public squad availability status (quarantined from restricted clinical medical records).
- Private coaching collaboration rooms (`services/media/watch-party-server.mjs`), decision history & audit trail.
- Multi-surface delivery: **Next.js Web** + **Native SwiftUI iOS** + **Native Kotlin/Compose Android**.

**Operational Honesty Rule:** Zero fabricated player stats, simulated live feeds, or dead controls represented as live features. Every unconfigured commercial feed fails closed.

