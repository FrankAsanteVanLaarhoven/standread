from services.forecasting.metrics import brier_score, log_loss, ranked_probability_score
from services.forecasting.models import EloModel, MatchRecord, predict_poisson_1x2
from services.forecasting.temporal import assert_no_temporal_leakage, temporal_split
import pytest


def _sample_matches() -> list[MatchRecord]:
    return [
        MatchRecord("m1", 100.0, "A", "B", 3, 0),
        MatchRecord("m2", 200.0, "C", "D", 1, 1),
        MatchRecord("m3", 300.0, "A", "C", 2, 1),
        MatchRecord("m4", 400.0, "B", "D", 0, 2),
        MatchRecord("m5", 500.0, "A", "D", 1, 0),
    ]


def test_elo_poisson_dixon_coles_and_proper_scoring():
    matches = _sample_matches()
    train, test = temporal_split(matches, cutoff_ts=400.0)
    assert len(train) == 3 and len(test) == 2

    elo = EloModel()
    elo.fit(train)
    p = elo.predict_probs("A", "D")
    assert abs(sum(p) - 1.0) < 1e-9
    assert p[0] > p[2]  # A stronger than D after training

    dc = predict_poisson_1x2(1.6, 1.1, rho=-0.05)
    assert abs(sum(dc) - 1.0) < 1e-9
    assert 0.0 <= brier_score(dc, 0) <= 2.0
    assert 0.0 <= ranked_probability_score(dc, 1) <= 1.0
    assert log_loss(dc, 0) > 0.0


def test_temporal_leakage_negative_control():
    m = _sample_matches()
    with pytest.raises(ValueError, match="TEMPORAL_LEAKAGE"):
        assert_no_temporal_leakage(m[2:], m[:2])
    with pytest.raises(ValueError, match="MATCH_ID_LEAKAGE"):
        assert_no_temporal_leakage(
            [MatchRecord("dup", 10.0, "A", "B", 1, 0)],
            [MatchRecord("dup", 20.0, "A", "B", 1, 0)],
        )


def test_cli_forecast_elo_venue_isolation_and_scoreline_tail():
    import json
    import subprocess
    import sys

    def run(venue: str) -> dict:
        proc = subprocess.run(
            [sys.executable, "services/forecasting/cli_forecast.py"],
            input=json.dumps({
                "homeTeam": "Northbridge Lab",
                "awayTeam": "Harbour City Lab",
                "venue": venue,
                "homeAttack": 1.6,
                "homeDefense": 0.9,
                "awayAttack": 1.3,
                "awayDefense": 1.1,
                "rho": -0.04,
            }),
            text=True,
            capture_output=True,
            check=True,
        )
        return json.loads(proc.stdout)

    home_res = run("home")
    away_res = run("away")
    assert home_res["eloPrediction"]["homeRating"] == away_res["eloPrediction"]["homeRating"]
    assert home_res["eloPrediction"]["awayRating"] == away_res["eloPrediction"]["awayRating"]
    assert home_res["eloPrediction"]["winProb"] > away_res["eloPrediction"]["winProb"]

    mat = home_res["dixonColesPrediction"]["scorelineMatrix"]
    tail = home_res["dixonColesPrediction"]["tailMass5Plus"]
    grid_sum = sum(sum(row) for row in mat)
    assert abs((grid_sum + tail) - 1.0) < 0.01

