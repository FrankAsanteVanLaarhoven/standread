"""Calibrated football forecasting baselines: Elo, Poisson, and Dixon-Coles."""
from __future__ import annotations

import math
from dataclasses import dataclass, field


@dataclass
class MatchRecord:
    match_id: str
    kickoff_ts: float
    home_team: str
    away_team: str
    home_goals: int
    away_goals: int


@dataclass
class EloModel:
    k_factor: float = 20.0
    home_advantage: float = 65.0
    base_rating: float = 1500.0
    ratings: dict[str, float] = field(default_factory=dict)

    def _get(self, team: str) -> float:
        return self.ratings.get(team, self.base_rating)

    def predict_probs(self, home: str, away: str) -> tuple[float, float, float]:
        diff = (self._get(home) + self.home_advantage) - self._get(away)
        exp_home = 1.0 / (1.0 + 10.0 ** (-diff / 400.0))
        # Draw probability peaked when teams are evenly matched
        p_draw = 0.28 * math.exp(-((diff / 300.0) ** 2))
        p_home = max(1e-6, exp_home * (1.0 - p_draw))
        p_away = max(1e-6, (1.0 - exp_home) * (1.0 - p_draw))
        total = p_home + p_draw + p_away
        return (p_home / total, p_draw / total, p_away / total)

    def fit(self, matches: list[MatchRecord]) -> None:
        for m in sorted(matches, key=lambda x: x.kickoff_ts):
            p_h, p_d, _ = self.predict_probs(m.home_team, m.away_team)
            score_h = 1.0 if m.home_goals > m.away_goals else (0.5 if m.home_goals == m.away_goals else 0.0)
            exp_h = p_h + 0.5 * p_d
            delta = self.k_factor * (score_h - exp_h)
            self.ratings[m.home_team] = self._get(m.home_team) + delta
            self.ratings[m.away_team] = self._get(m.away_team) - delta


def _poisson_pmf(k: int, lam: float) -> float:
    return math.exp(-lam) * (lam ** k) / math.factorial(k)


def _dixon_coles_tau(x: int, y: int, lam_h: float, lam_a: float, rho: float) -> float:
    if x == 0 and y == 0:
        return 1.0 - lam_h * lam_a * rho
    if x == 0 and y == 1:
        return 1.0 + lam_h * rho
    if x == 1 and y == 0:
        return 1.0 + lam_a * rho
    if x == 1 and y == 1:
        return 1.0 - rho
    return 1.0


def predict_poisson_1x2(lam_h: float, lam_a: float, rho: float = 0.0, max_goals: int = 10) -> tuple[float, float, float]:
    """Predict (P_home, P_draw, P_away). When rho != 0, applies Dixon-Coles low-score correlation."""
    p_home = 0.0
    p_draw = 0.0
    p_away = 0.0
    for h in range(max_goals + 1):
        ph = _poisson_pmf(h, lam_h)
        for a in range(max_goals + 1):
            pa = _poisson_pmf(a, lam_a)
            w = max(0.0, ph * pa * (_dixon_coles_tau(h, a, lam_h, lam_a, rho) if rho != 0.0 else 1.0))
            if h > a:
                p_home += w
            elif h == a:
                p_draw += w
            else:
                p_away += w
    total = p_home + p_draw + p_away
    if total <= 0.0:
        raise ValueError("Invalid Poisson/Dixon-Coles probability mass")
    return (p_home / total, p_draw / total, p_away / total)

