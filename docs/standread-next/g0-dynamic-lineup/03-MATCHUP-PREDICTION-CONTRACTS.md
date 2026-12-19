# STANDREAD TacticalMind — Contextual Matchup Prediction Contracts (M2)

**Core Honesty Rule:** Every probability MUST declare its exact event definition and evaluation context. A composite index of `85/100` must **never** be presented as an `85%` probability of success.

## Prediction Categories

- **Attacking matchups (7):** `one_v_one_success_prob`, `aerial_duel_success_prob`, `expected_shots`, `projected_player_xg`, `projected_player_xa`, `defensive_line_penetration_prob`, `ball_retention_under_pressure_prob`.
- **Defensive matchups (6):** `tackle_success_prob`, `expected_interceptions`, `recovery_success_prob`, `aerial_defence_prob`, `defensive_exposure_risk`, `opponent_suppression_delta`.
- **Goalkeeper matchups:** Opposition shot location/quality profile, shot-placement tendencies, post-shot xG (where licensed data exists), crosses/aerial claims, distribution under press, set-piece threat.
- **Collective context:** Football is **not** eleven independent duels — every matchup includes team support, defensive cover, passing links, overloads, venue adjustment, and uncertainty CI95.

