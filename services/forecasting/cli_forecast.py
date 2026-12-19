"""JSON stdin/stdout CLI wrapper for Standread Elo & Dixon-Coles forecasting + temporal holdout calibration."""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from services.forecasting.metrics import brier_score, log_loss, ranked_probability_score  # noqa: E402
from services.forecasting.models import (  # noqa: E402
    EloModel,
    MatchRecord,
    _dixon_coles_tau,
    _poisson_pmf,
    predict_poisson_1x2,
)
from services.forecasting.temporal import assert_no_temporal_leakage, temporal_split  # noqa: E402

SYNTHETIC_TEAMS = (
    "Northbridge Lab",
    "Harbour City Lab",
    "Midlands Athletic Lab",
    "Southcoast Rovers Lab",
    "Highland United Lab",
    "Eastgate FC Lab",
)

# Deterministic 30-match chronological SYNTHETIC LAB LEAGUE (timestamps 1..30)
def _synthetic_matches() -> list[MatchRecord]:
    # Deterministic strength table so Elo & Dixon-Coles show realistic calibration vs Uniform
    fixtures = [
        (1, 0, 1, 2, 1), (2, 2, 3, 1, 1), (3, 4, 5, 2, 0),
        (4, 1, 2, 2, 0), (5, 3, 4, 0, 1), (6, 5, 0, 1, 3),
        (7, 0, 2, 3, 1), (8, 1, 4, 1, 1), (9, 3, 5, 2, 1),
        (10, 2, 4, 1, 2), (11, 5, 1, 0, 2), (12, 0, 3, 2, 0),
        (13, 4, 0, 1, 2), (14, 1, 3, 3, 0), (15, 2, 5, 2, 1),
        (16, 1, 0, 1, 1), (17, 3, 2, 1, 2), (18, 5, 4, 0, 1),
        (19, 2, 1, 1, 2), (20, 4, 3, 2, 1),
        # Held-out test partition (matches 21..30)
        (21, 0, 5, 3, 0), (22, 2, 0, 1, 2), (23, 4, 1, 1, 1),
        (24, 5, 3, 1, 2), (25, 4, 2, 2, 0), (26, 1, 5, 3, 1),
        (27, 3, 0, 0, 2), (28, 0, 4, 2, 1), (29, 3, 1, 0, 2),
        (30, 5, 2, 1, 2),
    ]
    return [
        MatchRecord(
            match_id=f"syn-fx-{idx:02d}",
            kickoff_ts=float(idx * 86400),
            home_team=SYNTHETIC_TEAMS[h],
            away_team=SYNTHETIC_TEAMS[a],
            home_goals=hg,
            away_goals=ag,
        )
        for idx, h, a, hg, ag in fixtures
    ]


def _outcome_index(hg: int, ag: int) -> int:
    return 0 if hg > ag else (1 if hg == ag else 2)


def _scoreline_matrix(lam_h: float, lam_a: float, rho: float) -> tuple[list[list[float]], dict[str, object], float]:
    matrix: list[list[float]] = []
    grid_sum = 0.0
    best = (0, 0, -1.0)
    for h in range(5):
        ph = _poisson_pmf(h, lam_h)
        row: list[float] = []
        for a in range(5):
            pa = _poisson_pmf(a, lam_a)
            w = max(0.0, ph * pa * (_dixon_coles_tau(h, a, lam_h, lam_a, rho) if rho != 0.0 else 1.0))
            row.append(round(w, 4))
            grid_sum += w
            if w > best[2]:
                best = (h, a, w)
        matrix.append(row)
    tail_mass = round(max(0.0, 1.0 - grid_sum), 4)
    return matrix, {"homeGoals": best[0], "awayGoals": best[1], "probability": round(best[2], 4)}, tail_mass


def main() -> int:
    try:
        payload = json.load(sys.stdin)
    except Exception as exc:
        print(json.dumps({"error": "INVALID_JSON", "detail": str(exc)}))
        return 2

    home_team = str(payload.get("homeTeam", SYNTHETIC_TEAMS[0]))
    away_team = str(payload.get("awayTeam", SYNTHETIC_TEAMS[1]))
    venue = str(payload.get("venue", "home"))
    home_attack = float(payload.get("homeAttack", 1.55))
    home_defense = float(payload.get("homeDefense", 0.95))
    away_attack = float(payload.get("awayAttack", 1.25))
    away_defense = float(payload.get("awayDefense", 1.15))
    rho = float(payload.get("rho", -0.04))

    matches = _synthetic_matches()
    # Strict chronological split: matches 1..20 train, matches 21..30 held-out test
    train, test = temporal_split(matches, cutoff_ts=21 * 86400.0)
    assert_no_temporal_leakage(train, test)
    max_train_ts = max(m.kickoff_ts for m in train)
    min_test_ts = min(m.kickoff_ts for m in test)
    leakage_verified = max_train_ts < min_test_ts

    elo = EloModel()
    elo.fit(train)

    # Holdout calibration evaluation
    elo_brier, elo_ll, elo_rps = [], [], []
    dc_brier, dc_ll, dc_rps = [], [], []
    uni_brier, uni_ll, uni_rps = [], [], []

    # Estimate simple attack/defense means strictly from train partition
    avg_hg = sum(m.home_goals for m in train) / max(1, len(train))
    avg_ag = sum(m.away_goals for m in train) / max(1, len(train))
    avg_goals = max(0.25, 0.5 * (avg_hg + avg_ag))
    att: dict[str, list[float]] = {t: [] for t in SYNTHETIC_TEAMS}
    dfn: dict[str, list[float]] = {t: [] for t in SYNTHETIC_TEAMS}
    for m in train:
        att[m.home_team].append(m.home_goals)
        dfn[m.home_team].append(m.away_goals)
        att[m.away_team].append(m.away_goals)
        dfn[m.away_team].append(m.home_goals)

    def team_rate(d: dict[str, list[float]], team: str, fallback: float) -> float:
        vals = d.get(team, [])
        if not vals:
            return fallback
        # Light shrinkage toward overall league goal mean
        return (sum(vals) + 2.0 * fallback) / (len(vals) + 2.0)

    for m in test:
        y = _outcome_index(m.home_goals, m.away_goals)
        pe = elo.predict_probs(m.home_team, m.away_team)
        elo_brier.append(brier_score(pe, y))
        elo_ll.append(log_loss(pe, y))
        elo_rps.append(ranked_probability_score(pe, y))

        lh = max(0.25, min(3.5, (team_rate(att, m.home_team, avg_goals) * team_rate(dfn, m.away_team, avg_goals) / avg_goals) * 1.08))
        la = max(0.25, min(3.5, (team_rate(att, m.away_team, avg_goals) * team_rate(dfn, m.home_team, avg_goals) / avg_goals) * 0.92))
        pd = predict_poisson_1x2(lh, la, rho=rho)
        dc_brier.append(brier_score(pd, y))
        dc_ll.append(log_loss(pd, y))
        dc_rps.append(ranked_probability_score(pd, y))

        pu = (1.0 / 3.0, 1.0 / 3.0, 1.0 / 3.0)
        uni_brier.append(brier_score(pu, y))
        uni_ll.append(log_loss(pu, y))
        uni_rps.append(ranked_probability_score(pu, y))

    # Refit Elo on full 30-match history BEFORE applying upcoming fixture venue adjustment
    elo_full = EloModel(k_factor=24.0, home_advantage=65.0)
    elo_full.fit(matches)
    if venue == "neutral":
        elo_full.home_advantage = 0.0
    elif venue == "away":
        elo_full.home_advantage = -65.0
    eh, ed, ea = elo_full.predict_probs(home_team, away_team)

    venue_mult = 1.12 if venue == "home" else (0.90 if venue == "away" else 1.00)
    lam_h = max(0.25, min(4.0, home_attack * (away_defense / 1.10) * venue_mult))
    lam_a = max(0.25, min(4.0, away_attack * (home_defense / 1.10) / max(0.80, venue_mult)))
    dh, dd, da = predict_poisson_1x2(lam_h, lam_a, rho=rho)
    matrix, most_likely, tail_mass_5plus = _scoreline_matrix(lam_h, lam_a, rho)

    def mean(xs: list[float]) -> float:
        return round(sum(xs) / max(1, len(xs)), 4)

    print(json.dumps({
        "dataProvenance": "SYNTHETIC_LAB_FIXTURE",
        "epistemicLabel": "MODELLED",
        "teams": list(SYNTHETIC_TEAMS),
        "fixture": {"homeTeam": home_team, "awayTeam": away_team, "venue": venue},
        "eloPrediction": {
            "winProb": round(eh, 6),
            "drawProb": round(ed, 6),
            "lossProb": round(ea, 6),
            "homeRating": round(elo_full._get(home_team), 1),
            "awayRating": round(elo_full._get(away_team), 1),
        },
        "dixonColesPrediction": {
            "winProb": round(dh, 6),
            "drawProb": round(dd, 6),
            "lossProb": round(da, 6),
            "lamHome": round(lam_h, 3),
            "lamAway": round(lam_a, 3),
            "rho": round(rho, 3),
            "scorelineMatrix": matrix,
            "tailMass5Plus": tail_mass_5plus,
            "mostLikelyScoreline": most_likely,
        },
        "calibrationHoldout": {
            "trainMatches": len(train),
            "testMatches": len(test),
            "maxTrainTs": max_train_ts,
            "minTestTs": min_test_ts,
            "temporalLeakageVerified": leakage_verified,
            "models": [
                {"model": "Elo Baseline", "brierScore": mean(elo_brier), "logLoss": mean(elo_ll), "rps": mean(elo_rps)},
                {"model": f"Dixon-Coles (rho={rho:.2f})", "brierScore": mean(dc_brier), "logLoss": mean(dc_ll), "rps": mean(dc_rps)},
                {"model": "Uniform (1/3,1/3,1/3)", "brierScore": mean(uni_brier), "logLoss": mean(uni_ll), "rps": mean(uni_rps)},
            ],
        },
        "disclaimer": "Synthetic 30-match calibration league — NOT real club ratings, odds, or guaranteed outcomes.",
    }))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
