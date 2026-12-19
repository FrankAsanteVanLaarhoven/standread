"""Proper scoring rules and calibration metrics for football forecasting."""
from __future__ import annotations

import math


def _check_probs(probs: tuple[float, float, float]) -> None:
    if abs(sum(probs) - 1.0) > 1e-6 or any(p < 0.0 or p > 1.0 for p in probs):
        raise ValueError(f"Probabilities must be valid simplex: {probs}")


def brier_score(probs: tuple[float, float, float], outcome: int) -> float:
    _check_probs(probs)
    y = [1.0 if i == outcome else 0.0 for i in range(3)]
    return sum((p - yi) ** 2 for p, yi in zip(probs, y, strict=True))


def log_loss(probs: tuple[float, float, float], outcome: int, eps: float = 1e-12) -> float:
    _check_probs(probs)
    return -math.log(max(eps, min(1.0, probs[outcome])))


def ranked_probability_score(probs: tuple[float, float, float], outcome: int) -> float:
    """Standard 3-outcome (Home=0, Draw=1, Away=2) Ranked Probability Score."""
    _check_probs(probs)
    y = [1.0 if i == outcome else 0.0 for i in range(3)]
    cdf_p = [probs[0], probs[0] + probs[1]]
    cdf_y = [y[0], y[0] + y[1]]
    return 0.5 * sum((cp - cy) ** 2 for cp, cy in zip(cdf_p, cdf_y, strict=True))

