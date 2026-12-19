# STANDREAD TacticalMind — Real-Time Recalculation Design (M5)

**Implemented Reference:** `DynamicScenarioStore.apply_prediction_if_current()` (`services/tacticalmind/dynamic_lineup.py`), `POST /api/v1/tacticalmind/scenario` (`409 STALE_SCENARIO_REVISION`)

| Stage | Target Latency | Purpose | Label |
| --- | ---: | --- | --- |
| UI update | `< 100 ms` | Immediate drag-drop position & scenario mutation | local state |
| Cached feature retrieval | `< 150 ms` | Precomputed player/opponent embeddings & features | cached |
| Fast predictive evaluation | `p95 <= 500 ms` | Analytical Poisson/Dixon-Coles 1X2, xG/xGA, diff | `stage="provisional"` |
| Refined prediction | `p95 <= 3,000 ms` | Monte Carlo (`N=2,000`), CI95, contextual PvP probs | `stage="refined"` |
| Detailed simulation | Async worker | Large-scale robustness sweeps | async |
| Unreal Engine `5.8.3` viz | On demand only | Render chosen tactical scenarios (`SimProto v1`) | never per-drag! |

**Zero Stale Overwrites:** Every request carries its monotonic `revision`. Any async response where `prediction.revision < store.current_revision` (or server `revision < latestAppliedRevision`) is rejected (`accepted=False` / HTTP `409`). Zero random values ever simulate predictions.

