# STANDREAD TacticalMind — Projected Match xG & xGA Modelling (M3)

**Implemented Baseline:** `services/tacticalmind/dynamic_lineup.py`

- **Never sum players' historical xG totals** to predict a future match.
- Compute **projected match xG** as: `expected_shot_generation × expected_shot_quality`, adjusted by:
  - Opponent defensive strength & tactical instructions (line height, pressing, block).
  - Collective team chemistry & midfield progression.
  - Hierarchical venue adjustment (`home` / `away` / `neutral`).
  - Numerical advantage/disadvantage (`active_players < 11`).
  - Remaining match time ratio when `mode == "in_play"`.
- **Probability consistency invariant:** `win_prob + draw_prob + loss_prob == 1.0` (verified to `1e-6`), plus scoreline distribution & clean-sheet probability (`exp(-lam_away)` in Poisson baseline).
- **Model progression:** Elo + Dixon-Coles baseline first → hierarchical Bayesian / LightGBM / CatBoost / GNN / pitch-control / xT / VAEP **only** when held-out chronological evaluation proves improvement.

