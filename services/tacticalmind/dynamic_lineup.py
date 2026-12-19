"""STANDREAD TacticalMind — Dynamic Predictive Lineup Intelligence Engine (M1-M9).

Provides:
- Versioned DynamicScenarioStore with monotonic revision, undo/redo, baseline diff,
  and fail-closed stale-result rejection (zero stale async overwrites).
- Hierarchical empirical-Bayes Home / Away / Neutral venue adjustment (no universal multiplier).
- Two-stage evaluation: provisional (analytical <=500ms) and refined (Monte Carlo <=3s).
- Projected match xG / xGA via expected shot generation x shot quality (never summing historical xG).
- Contextual PvP duel probabilities with explicit event & context definitions.
"""
from __future__ import annotations

import math
import time
from dataclasses import dataclass, field, replace
from typing import Literal

import numpy as np

from services.forecasting.models import predict_poisson_1x2

Venue = Literal["home", "away", "neutral"]
ForecastMode = Literal["pre_match", "in_play"]
PredictionStage = Literal["provisional", "refined"]

MODEL_VERSION = "standread-tacticalmind-dynamic-v1"


@dataclass(frozen=True)
class LineupIndices:
    attack: float          # 0..100
    defense: float         # 0..100
    midfield: float        # 0..100
    pressing: float        # 0..100
    goalkeeping: float = 70.0
    chemistry: float = 75.0
    matchup_edge: float = 50.0  # 50 = neutral

    def expected_shot_generation(self) -> float:
        return max(3.0, 9.0 + (self.attack - 70.0) * 0.14 + (self.midfield - 70.0) * 0.08 + (self.pressing - 70.0) * 0.06)

    def expected_shot_quality(self) -> float:
        return max(0.04, min(0.28, 0.105 + (self.matchup_edge - 50.0) * 0.0012 + (self.chemistry - 70.0) * 0.0006))


@dataclass(frozen=True)
class VenueSample:
    venue: Venue
    observed_xg_mult: float
    sample_matches: int
    prior_xg_mult: float
    prior_strength: float = 10.0


@dataclass(frozen=True)
class ScenarioState:
    scenario_id: str
    revision: int
    fixture_id: str
    opponent_id: str
    formation: str
    venue: Venue
    mode: ForecastMode
    active_players_count: int  # 7..11
    minute_remaining: float    # 90.0 pre-match, 1..90 in-play
    score_diff: int            # current home - away goals
    player_ids: tuple[str, ...]
    indices: LineupIndices
    opponent_strength: float = 70.0
    venue_sample: VenueSample | None = None
    model_version: str = MODEL_VERSION


@dataclass(frozen=True)
class DuelProbability:
    event_definition: str
    context: str
    probability: float
    uncertainty_half_width: float


@dataclass(frozen=True)
class ScenarioEvaluation:
    scenario_id: str
    revision: int
    stage: PredictionStage
    mode: ForecastMode
    venue: Venue
    visualization_mode: str
    model_version: str
    win_prob: float
    draw_prob: float
    loss_prob: float
    clean_sheet_prob: float
    projected_xg: float
    projected_xga: float
    venue_multiplier: float
    venue_uncertainty_half_width: float
    win_ci95_half_width: float | None
    duel_probabilities: tuple[DuelProbability, ...]
    latency_ms: float
    baseline_diff: dict[str, float] | None
    counterfactual_notice: str


def hierarchical_venue_adjustment(
    observed_rate: float,
    sample_matches: int,
    prior_rate: float,
    prior_strength: float = 10.0,
) -> tuple[float, float]:
    """Empirical-Bayes shrinkage so small venue samples never overfit."""
    if sample_matches < 0 or prior_strength <= 0.0:
        raise ValueError("Invalid venue shrinkage parameters")
    shrunk = (sample_matches * observed_rate + prior_strength * prior_rate) / (sample_matches + prior_strength)
    uncertainty = round(0.28 / math.sqrt(sample_matches + 1.0), 4)
    return round(shrunk, 4), uncertainty


def evaluate_scenario(
    state: ScenarioState,
    *,
    stage: PredictionStage = "provisional",
    baseline_eval: ScenarioEvaluation | None = None,
    n_trials: int = 2000,
    seed: int = 42,
) -> ScenarioEvaluation:
    if not (7 <= state.active_players_count <= 11):
        raise ValueError("active_players_count must be between 7 and 11")
    if not (0.0 <= state.minute_remaining <= 90.0):
        raise ValueError("minute_remaining must be between 0 and 90")

    t0 = time.perf_counter()

    # Hierarchical venue adjustment (rejects one universal home multiplier)
    if state.venue_sample is not None:
        v_mult, v_unc = hierarchical_venue_adjustment(
            state.venue_sample.observed_xg_mult,
            state.venue_sample.sample_matches,
            state.venue_sample.prior_xg_mult,
            state.venue_sample.prior_strength,
        )
    else:
        prior_map: dict[Venue, float] = {"home": 1.12, "neutral": 1.00, "away": 0.90}
        v_mult, v_unc = prior_map[state.venue], 0.12

    # Numerical disadvantage penalty when players < 11
    missing_players = 11 - state.active_players_count
    att_num_factor = 1.0 - 0.11 * missing_players
    def_num_factor = 1.0 + 0.18 * missing_players

    # Projected match xG = expected shot generation * expected shot quality (never summing player xG!)
    time_scale = 1.0 if state.mode == "pre_match" else max(0.01, state.minute_remaining / 90.0)
    raw_xg = state.indices.expected_shot_generation() * state.indices.expected_shot_quality()
    opp_factor = math.exp((70.0 - state.opponent_strength) / 85.0)
    proj_xg = max(0.05, raw_xg * v_mult * att_num_factor * opp_factor * time_scale)

    def_resilience = (state.indices.defense - 70.0) * 0.012 + (state.indices.goalkeeping - 70.0) * 0.008 + (state.indices.midfield - 70.0) * 0.005
    base_xga = 1.25 * math.exp((state.opponent_strength - 70.0) / 55.0 - def_resilience)
    proj_xga = max(0.05, (base_xga / max(0.75, v_mult)) * def_num_factor * time_scale)

    clean_sheet = math.exp(-proj_xga)

    win_ci: float | None = None
    duels: tuple[DuelProbability, ...] = ()

    if stage == "provisional":
        p_h, p_d, p_a = predict_poisson_1x2(proj_xg, proj_xga, rho=-0.04)
        if state.mode == "in_play" and state.score_diff != 0:
            # Condition on current score difference using exact Poisson goal-diff sum
            p_h = p_d = p_a = 0.0
            for hg in range(9):
                ph = math.exp(-proj_xg) * (proj_xg ** hg) / math.factorial(hg)
                for ag in range(9):
                    pa = math.exp(-proj_xga) * (proj_xga ** ag) / math.factorial(ag)
                    diff = state.score_diff + hg - ag
                    if diff > 0:
                        p_h += ph * pa
                    elif diff == 0:
                        p_d += ph * pa
                    else:
                        p_a += ph * pa
            tot = p_h + p_d + p_a
            p_h, p_d, p_a = p_h / tot, p_d / tot, p_a / tot
    else:
        rng = np.random.default_rng(seed)
        hg = rng.poisson(proj_xg, size=n_trials)
        ag = rng.poisson(proj_xga, size=n_trials)
        diff = hg - ag + (state.score_diff if state.mode == "in_play" else 0)
        p_h = float(np.mean(diff > 0))
        p_d = float(np.mean(diff == 0))
        p_a = float(np.mean(diff < 0))
        win_ci = round(1.96 * math.sqrt(max(1e-9, p_h * (1.0 - p_h) / n_trials)), 4)

        # Explicit event/context-defined duel probabilities (NOT raw 0..100 ratings)
        sig = lambda z: 1.0 / (1.0 + math.exp(-z))
        duels = (
            DuelProbability(
                event_definition="take_on_success_given_1v1_attempt",
                context=f"{state.venue}_vs_{state.opponent_id}_formation_{state.formation}",
                probability=round(sig((state.indices.matchup_edge - 50.0) / 14.0), 4),
                uncertainty_half_width=v_unc,
            ),
            DuelProbability(
                event_definition="ball_retention_under_high_pressure",
                context=f"midfield_index_{state.indices.midfield:.1f}_active_{state.active_players_count}",
                probability=round(sig((state.indices.midfield - 60.0) / 16.0) * att_num_factor, 4),
                uncertainty_half_width=v_unc,
            ),
        )

    # Guarantee exact unit simplex (rounding residual folded into draw_prob)
    win_p = round(p_h, 6)
    loss_p = round(p_a, 6)
    draw_p = round(max(0.0, 1.0 - win_p - loss_p), 6)

    diff_dict: dict[str, float] | None = None
    if baseline_eval is not None:
        diff_dict = {
            "delta_win_pp": round((win_p - baseline_eval.win_prob) * 100.0, 2),
            "delta_draw_pp": round((draw_p - baseline_eval.draw_prob) * 100.0, 2),
            "delta_loss_pp": round((loss_p - baseline_eval.loss_prob) * 100.0, 2),
            "delta_xg": round(proj_xg - baseline_eval.projected_xg, 3),
            "delta_xga": round(proj_xga - baseline_eval.projected_xga, 3),
        }

    latency_ms = round((time.perf_counter() - t0) * 1000.0, 3)
    return ScenarioEvaluation(
        scenario_id=state.scenario_id,
        revision=state.revision,
        stage=stage,
        mode=state.mode,
        venue=state.venue,
        visualization_mode="TACTICAL_SIMULATION",
        model_version=state.model_version,
        win_prob=win_p,
        draw_prob=draw_p,
        loss_prob=loss_p,
        clean_sheet_prob=round(clean_sheet, 4),
        projected_xg=round(proj_xg, 3),
        projected_xga=round(proj_xga, 3),
        venue_multiplier=v_mult,
        venue_uncertainty_half_width=v_unc,
        win_ci95_half_width=win_ci,
        duel_probabilities=duels,
        latency_ms=latency_ms,
        baseline_diff=diff_dict,
        counterfactual_notice="Model-based counterfactual estimate — NOT a guarantee or causal historical proof.",
    )


@dataclass
class DynamicScenarioStore:
    baseline_state: ScenarioState
    current_state: ScenarioState = field(init=False)
    undo_stack: list[ScenarioState] = field(default_factory=list)
    redo_stack: list[ScenarioState] = field(default_factory=list)
    latest_applied_revision: int = 0
    latest_evaluation: ScenarioEvaluation | None = None

    def __post_init__(self) -> None:
        self.current_state = self.baseline_state

    def mutate(self, **changes: object) -> ScenarioState:
        self.undo_stack.append(self.current_state)
        self.redo_stack.clear()
        self.current_state = replace(self.current_state, revision=self.current_state.revision + 1, **changes)
        return self.current_state

    def undo(self) -> ScenarioState | None:
        if not self.undo_stack:
            return None
        self.redo_stack.append(self.current_state)
        prev = self.undo_stack.pop()
        self.current_state = replace(prev, revision=self.current_state.revision + 1)
        return self.current_state

    def redo(self) -> ScenarioState | None:
        if not self.redo_stack:
            return None
        self.undo_stack.append(self.current_state)
        nxt = self.redo_stack.pop()
        self.current_state = replace(nxt, revision=self.current_state.revision + 1)
        return self.current_state

    def apply_prediction_if_current(self, evaluation: ScenarioEvaluation) -> dict[str, object]:
        """Rejects any stale asynchronous prediction whose revision lags current_state."""
        if evaluation.revision < self.current_state.revision or evaluation.revision < self.latest_applied_revision:
            return {
                "accepted": False,
                "reason": "STALE_REVISION_DISCARDED",
                "evaluation_revision": evaluation.revision,
                "current_revision": self.current_state.revision,
            }
        self.latest_applied_revision = evaluation.revision
        self.latest_evaluation = evaluation
        return {"accepted": True, "revision": evaluation.revision, "stage": evaluation.stage}

