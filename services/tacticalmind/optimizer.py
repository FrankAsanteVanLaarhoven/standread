"""Constrained Starting XI MILP Optimizer using SciPy HiGHS (OR-Tools compatible)."""
from __future__ import annotations

import time
from dataclasses import dataclass
from typing import Literal

import numpy as np
from scipy.optimize import Bounds, LinearConstraint, milp

Strategy = Literal[
    "best_overall",
    "opposition_specific",
    "high_pressing",
    "counterattacking",
    "possession",
    "defensive",
    "physical",
    "rotation",
    "youth_development",
    "second_leg",
]

# J = w1*T + w2*M + w3*C + w4*F - w5*R
STRATEGY_WEIGHTS: dict[Strategy, tuple[float, float, float, float, float]] = {
    "best_overall": (0.30, 0.25, 0.20, 0.25, 0.15),
    "opposition_specific": (0.20, 0.45, 0.15, 0.20, 0.15),
    "high_pressing": (0.25, 0.25, 0.20, 0.30, 0.10),
    "counterattacking": (0.25, 0.35, 0.15, 0.25, 0.10),
    "possession": (0.35, 0.20, 0.30, 0.15, 0.12),
    "defensive": (0.30, 0.30, 0.25, 0.15, 0.25),
    "physical": (0.20, 0.35, 0.15, 0.30, 0.12),
    "rotation": (0.25, 0.20, 0.15, 0.20, 0.45),
    "youth_development": (0.25, 0.20, 0.20, 0.25, 0.15),
    "second_leg": (0.25, 0.35, 0.20, 0.25, 0.20),
}

FORMATION_SLOTS: dict[str, tuple[str, ...]] = {
    "4-3-3": ("GK", "FB", "CB", "CB", "FB", "DM", "CM", "CM", "WINGER", "STRIKER", "WINGER"),
    "4-2-3-1": ("GK", "FB", "CB", "CB", "FB", "DM", "DM", "WINGER", "AM", "WINGER", "STRIKER"),
    "3-5-2": ("GK", "CB", "CB", "CB", "FB", "DM", "CM", "AM", "FB", "STRIKER", "STRIKER"),
    "4-4-2": ("GK", "FB", "CB", "CB", "FB", "WINGER", "CM", "CM", "WINGER", "STRIKER", "STRIKER"),
}


@dataclass(frozen=True)
class SquadPlayer:
    player_id: str
    age: int
    positions: tuple[str, ...]
    available: bool
    eligible: bool
    tactical_suitability: float   # T (0..100)
    matchup_advantage: float      # M (0..100)
    collective_chemistry: float   # C (0..100)
    form_readiness: float         # F (0..100)
    workload_risk: float          # R (0..100)


@dataclass(frozen=True)
class StartingXISolution:
    rank: int
    strategy: Strategy
    formation: str
    assignments: tuple[tuple[int, str, str], ...]  # (slot_idx, slot_pos, player_id)
    objective_score: float
    breakdown: dict[str, float]


def optimize_starting_xi(
    *,
    squad: list[SquadPlayer],
    formation: str,
    strategy: Strategy,
    top_k: int = 3,
    weights_override: tuple[float, float, float, float, float] | None = None,
) -> tuple[list[StartingXISolution], float]:
    if formation not in FORMATION_SLOTS:
        raise ValueError(f"Unsupported formation: {formation}")
    if strategy not in STRATEGY_WEIGHTS:
        raise ValueError(f"Unsupported strategy: {strategy}")
    if top_k < 1:
        raise ValueError("top_k must be >= 1")

    t0 = time.perf_counter()
    slots = FORMATION_SLOTS[formation]
    if len({p.player_id for p in squad}) != len(squad):
        raise ValueError("DUPLICATE_PLAYER_ID")
    if len(squad) < len(slots):
        raise ValueError("INFEASIBLE_SQUAD_CONSTRAINTS")
    n_p = len(squad)
    n_s = len(slots)
    n_x = n_p * n_s
    # Auxiliary binary variables y_p indicate whether player p is in the starting XI
    # (prevents symmetric-slot permutations such as LCB<->RCB from masquerading as distinct XIs).
    n_vars = n_x + n_p
    w1, w2, w3, w4, w5 = weights_override if weights_override is not None else STRATEGY_WEIGHTS[strategy]

    def vid(p_idx: int, s_idx: int) -> int:
        return p_idx * n_s + s_idx

    def yid(p_idx: int) -> int:
        return n_x + p_idx

    # Objective: minimize -J (on x_{p,s} only; y_p has 0 objective coefficient)
    c = np.zeros(n_vars, dtype=float)
    lb = np.zeros(n_vars, dtype=float)
    ub = np.ones(n_vars, dtype=float)
    for p_idx, p in enumerate(squad):
        youth_bonus = 8.0 if (strategy == "youth_development" and p.age <= 21) else 0.0
        j_p = (w1 * p.tactical_suitability + w2 * p.matchup_advantage + w3 * p.collective_chemistry
               + w4 * p.form_readiness - w5 * p.workload_risk + youth_bonus)
        for s_idx, slot_pos in enumerate(slots):
            idx = vid(p_idx, s_idx)
            c[idx] = -j_p
            if not p.available or not p.eligible or slot_pos not in p.positions:
                ub[idx] = 0.0

    # Constraint 1: each slot has exactly 1 player
    rows_a = []
    rows_lb = []
    rows_ub = []
    for s_idx in range(n_s):
        row = np.zeros(n_vars, dtype=float)
        for p_idx in range(n_p):
            row[vid(p_idx, s_idx)] = 1.0
        rows_a.append(row); rows_lb.append(1.0); rows_ub.append(1.0)

    # Constraint 2: link y_p = sum_s x_{p,s} (also enforces each player fills at most 1 slot since y_p in {0,1})
    for p_idx in range(n_p):
        row = np.zeros(n_vars, dtype=float)
        for s_idx in range(n_s):
            row[vid(p_idx, s_idx)] = 1.0
        row[yid(p_idx)] = -1.0
        rows_a.append(row); rows_lb.append(0.0); rows_ub.append(0.0)

    integrality = np.ones(n_vars, dtype=int)
    bounds = Bounds(lb, ub)
    solutions: list[StartingXISolution] = []

    for rank in range(1, top_k + 1):
        constraints = LinearConstraint(np.vstack(rows_a), np.array(rows_lb), np.array(rows_ub))
        res = milp(c=c, integrality=integrality, bounds=bounds, constraints=constraints)
        if not res.success or res.x is None:
            break
        chosen_x = [i for i in range(n_x) if res.x[i] > 0.5]
        chosen_p: list[int] = []
        assignments = []
        tot = {"T": 0.0, "M": 0.0, "C": 0.0, "F": 0.0, "R": 0.0}
        for i in chosen_x:
            p_idx, s_idx = divmod(i, n_s)
            chosen_p.append(p_idx)
            p = squad[p_idx]
            assignments.append((s_idx, slots[s_idx], p.player_id))
            tot["T"] += p.tactical_suitability
            tot["M"] += p.matchup_advantage
            tot["C"] += p.collective_chemistry
            tot["F"] += p.form_readiness
            tot["R"] += p.workload_risk
        assignments.sort(key=lambda t: t[0])
        solutions.append(StartingXISolution(
            rank=rank,
            strategy=strategy,
            formation=formation,
            assignments=tuple(assignments),
            objective_score=round(float(-res.fun), 4),
            breakdown={k: round(v / 11.0, 2) for k, v in tot.items()},
        ))
        # Player-set integer nogood cut: next lineup must differ by >=1 distinct player in the XI
        cut = np.zeros(n_vars, dtype=float)
        for p_idx in chosen_p:
            cut[yid(p_idx)] = 1.0
        rows_a.append(cut); rows_lb.append(0.0); rows_ub.append(10.0)

    if not solutions:
        raise ValueError("INFEASIBLE_SQUAD_CONSTRAINTS")
    latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    return solutions, latency_ms
