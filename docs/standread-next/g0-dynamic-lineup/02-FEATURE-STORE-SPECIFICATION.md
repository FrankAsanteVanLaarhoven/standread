# STANDREAD TacticalMind — Player & Team Feature-Store Specification (M2/M4)

**Status:** `[PROPOSED]` schema — requires licensed historical multi-season corpus (`[REQUIRES COMMERCIAL DATA]`).

## Multi-Window Temporal Features

| Window | Purpose | Weighting Policy |
| --- | --- | --- |
| Last match | Most recent observed performance | Learned & validated chronologically (NO arbitrary hardcoded percentages) |
| Last 5 matches | Short-term form | Learned exponential decay |
| Last 10 matches | Recent consistency | Learned decay + variance |
| Current season | Established baseline | Hierarchical prior anchor |
| Previous seasons | Long-term ability & age curve | Shrinkage anchor for low-minute players |
| Specific opponent | Direct historical matchup | Heavily shrunk when sample size is small |
| Comparable opponents | Generalized tactical profile | Nearest-neighbour / embedding similarity |
| Home / away / neutral splits | Venue-dependent effectiveness | Empirical-Bayes hierarchical shrinkage |
| Live match state | Current score, fatigue, dismissals, momentum | Conditional in-play update only |

**Leakage invariant:** Feature snapshot timestamp MUST strictly precede fixture `kickoff_ts` for pre-match evaluation.

