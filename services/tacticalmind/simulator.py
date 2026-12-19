"""Seed-deterministic lightweight Monte Carlo pre-match tactical simulator."""
from __future__ import annotations

import math

import numpy as np

from .optimizer import StartingXISolution


def simulate_match_monte_carlo(
    *,
    lineup: StartingXISolution,
    opponent_strength: float = 65.0,
    n_trials: int = 2000,
    seed: int = 42,
) -> dict[str, object]:
    if n_trials < 100:
        raise ValueError("n_trials must be >= 100")

    b = lineup.breakdown
    att_rating = 0.35 * b["T"] + 0.30 * b["M"] + 0.20 * b["F"] + 0.15 * b["C"]
    def_drag = 0.20 * b["R"]
    lam_home = max(0.35, min(3.8, 1.45 * math.exp((att_rating - opponent_strength) / 38.0)))
    lam_away = max(0.35, min(3.8, 1.25 * math.exp((opponent_strength - att_rating + def_drag * 0.4) / 42.0)))

    rng = np.random.default_rng(seed)
    hg = rng.poisson(lam_home, size=n_trials)
    ag = rng.poisson(lam_away, size=n_trials)

    p_win = float(np.mean(hg > ag))
    p_loss = float(np.mean(hg < ag))
    win_prob = round(p_win, 6)
    loss_prob = round(p_loss, 6)
    draw_prob = round(max(0.0, 1.0 - win_prob - loss_prob), 6)
    ci_win = round(1.96 * math.sqrt(max(1e-9, win_prob * (1.0 - win_prob) / n_trials)), 4)

    return {
        "visualization_mode": "TACTICAL_SIMULATION",
        "counterfactual_notice": "Counterfactual statistical simulation — NOT a guaranteed match outcome.",
        "strategy": lineup.strategy,
        "formation": lineup.formation,
        "seed": seed,
        "n_trials": n_trials,
        "win_prob": win_prob,
        "draw_prob": draw_prob,
        "loss_prob": loss_prob,
        "win_ci95_half_width": ci_win,
        "expected_xg": round(float(np.mean(hg)), 3),
        "expected_xga": round(float(np.mean(ag)), 3),
    }

