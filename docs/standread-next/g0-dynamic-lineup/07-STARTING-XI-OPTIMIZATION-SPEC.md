# STANDREAD TacticalMind — Dynamic Starting XI Optimization Spec (M6)

Extends `services/tacticalmind/optimizer.py` (SciPy HiGHS MILP, OR-Tools compatible):

1. **Supported Dynamic Objectives (10):** highest win probability, highest projected xG, lowest projected xGA, best individual matchups, best away XI, best home XI, best counterattacking XI, best pressing XI, best second-half (conditional substitution) XI, and most robust XI across plausible opposition lineups.
2. **Outputs:** Top `3–5` distinct feasible Starting XIs (integer nogood cuts), per-XI `(T, M, C, F, R)` breakdown, delta vs baseline XI, constraint compliance proof (`100%`), and supporting evidence links.
3. **Hard invariants:** Zero injured, suspended, or ineligible players selected; exact formation slot counts; solver latency `p95 < 5,000 ms`.

