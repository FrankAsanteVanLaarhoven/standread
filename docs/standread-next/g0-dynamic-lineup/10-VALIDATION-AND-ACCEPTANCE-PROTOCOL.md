# STANDREAD TacticalMind — Validation & Acceptance Protocol (M9)

**Status:** `[PROPOSED]` preregistered targets (NOT achieved production claims unless verified below).

| KPI | Target | Current Local Verification |
| --- | --- | --- |
| Provisional prediction latency | `p95 <= 500 ms` | **Verified locally** (analytical path `< 5 ms` in unit test) |
| Refined prediction latency | `p95 <= 3,000 ms` | **Verified locally** (`N=2,000` Monte Carlo `< 200 ms` in unit test) |
| Outcome probability consistency | **`100%`** (`W + D + L = 1.0`) | **Verified** in Python + API route tests |
| Lineup constraint compliance | **`100%`** | **Verified** in HiGHS MILP tests (zero injured/ineligible picked) |
| Scenario concurrency safety | **Zero** stale-result overwrites | **Verified** in `DynamicScenarioStore` + `409 STALE_SCENARIO_REVISION` API test |
| Evidence & model traceability | **`100%`** | Enforced by `model_version`, `stage`, `mode`, `visualization_mode` |
| Predictive improvement over baselines | Beat Elo / Dixon-Coles held-out | `[UNMEASURED]` — requires licensed chronological multi-season corpus |

**Epistemic Disclaimer:** Historical data cannot observe unplayed lineups. Every scenario output is explicitly labelled a **model-based counterfactual estimate (`TACTICAL_SIMULATION`)** — never a claim that a hypothetical XI would have won a historical match. Legacy `V1`/`V2`/`V3` replay contracts and the unresolved `M2.2` numerical gate remain strictly preserved.

