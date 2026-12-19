# STANDREAD TacticalMind — Home, Away & Neutral Venue Modelling (M4)

**Implemented Reference:** `hierarchical_venue_adjustment()` in `services/tacticalmind/dynamic_lineup.py`

- Rejects a single generic universal home-advantage multiplier.
- Estimates player- and team-level venue effects separately across `home`, `away`, and `neutral` grounds using **hierarchical empirical-Bayes shrinkage**:
  $$\hat{\theta}_{\text{venue}} = \frac{n \cdot \bar{x}_{\text{obs}} + k \cdot \mu_{\text{prior}}}{n + k}$$
  Small venue sample sizes (`n` low) automatically shrink toward the league/team prior with **wider uncertainty half-width** so small samples cannot overfit predictions.
- Extensible covariates (where verified data is licensed): stadium/pitch dimensions, verified travel & recovery burden, rest days / fixture congestion, opposition quality, and weather.

