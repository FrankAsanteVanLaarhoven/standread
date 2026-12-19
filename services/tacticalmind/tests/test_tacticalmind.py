import pytest

from services.tacticalmind.dynamic_lineup import (
    DynamicScenarioStore,
    LineupIndices,
    ScenarioState,
    VenueSample,
    evaluate_scenario,
    hierarchical_venue_adjustment,
)
from services.tacticalmind.matchups import MatchupEvaluation, OppositionDossier
from services.tacticalmind.optimizer import SquadPlayer, optimize_starting_xi
from services.tacticalmind.simulator import simulate_match_monte_carlo
from services.tacticalmind.validation import EvaluationSample, assert_no_future_leakage


def _sample_squad() -> list[SquadPlayer]:
    return [
        SquadPlayer("gk1", 28, ("GK",), True, True, 78, 72, 80, 75, 20),
        SquadPlayer("gk2", 24, ("GK",), True, True, 70, 68, 72, 74, 15),
        SquadPlayer("cb1", 27, ("CB",), True, True, 80, 78, 82, 76, 30),
        SquadPlayer("cb2", 25, ("CB",), True, True, 76, 82, 75, 80, 22),
        SquadPlayer("cb3", 20, ("CB",), True, True, 72, 74, 70, 82, 18),
        SquadPlayer("cb_inj", 30, ("CB",), False, True, 95, 95, 95, 95, 5),   # MUST NEVER BE PICKED
        SquadPlayer("fb1", 24, ("FB",), True, True, 79, 80, 78, 82, 28),
        SquadPlayer("fb2", 23, ("FB",), True, True, 77, 79, 75, 81, 24),
        SquadPlayer("fb3", 21, ("FB",), True, True, 73, 74, 72, 84, 18),
        SquadPlayer("dm1", 26, ("DM", "CM"), True, True, 84, 80, 85, 79, 32),
        SquadPlayer("dm_susp", 28, ("DM",), True, False, 96, 96, 96, 96, 5), # MUST NEVER BE PICKED
        SquadPlayer("cm1", 25, ("CM", "DM"), True, True, 82, 78, 84, 81, 26),
        SquadPlayer("cm2", 21, ("CM", "AM"), True, True, 79, 83, 77, 85, 20),
        SquadPlayer("cm3", 29, ("CM",), True, True, 75, 72, 80, 70, 48),
        SquadPlayer("w1", 22, ("WINGER", "STRIKER"), True, True, 81, 86, 76, 84, 24),
        SquadPlayer("w2", 24, ("WINGER",), True, True, 79, 82, 77, 80, 28),
        SquadPlayer("w3", 19, ("WINGER", "AM"), True, True, 74, 78, 72, 86, 14),
        SquadPlayer("st1", 26, ("STRIKER",), True, True, 83, 84, 80, 82, 30),
        SquadPlayer("st2", 20, ("STRIKER", "WINGER"), True, True, 75, 79, 73, 85, 16),
    ]


def test_optimizer_enforces_100pct_constraints_generates_topk_and_runs_under_5s():
    squad = _sample_squad()
    sols, latency_ms = optimize_starting_xi(squad=squad, formation="4-3-3", strategy="opposition_specific", top_k=3)
    assert len(sols) == 3
    assert latency_ms < 5000.0

    seen_player_sets = set()
    for sol in sols:
        ids = [pid for _, _, pid in sol.assignments]
        assert len(ids) == 11 and len(set(ids)) == 11
        assert "cb_inj" not in ids, "Injured player MUST NEVER be selected"
        assert "dm_susp" not in ids, "Ineligible/suspended player MUST NEVER be selected"
        pset = frozenset(ids)
        assert pset not in seen_player_sets, "Top-K solutions must differ by >=1 distinct player (no slot permutations)"
        seen_player_sets.add(pset)
    assert len(seen_player_sets) == 3


def test_monte_carlo_determinism_simplex_and_matchup_schema():
    squad = _sample_squad()
    sols, _ = optimize_starting_xi(squad=squad, formation="4-3-3", strategy="best_overall", top_k=1)
    r1 = simulate_match_monte_carlo(lineup=sols[0], opponent_strength=70.0, n_trials=2000, seed=99)
    r2 = simulate_match_monte_carlo(lineup=sols[0], opponent_strength=70.0, n_trials=2000, seed=99)
    assert r1 == r2
    assert r1["visualization_mode"] == "TACTICAL_SIMULATION"
    assert abs((r1["win_prob"] + r1["draw_prob"] + r1["loss_prob"]) - 1.0) < 1e-6

    m = MatchupEvaluation("winger_vs_fb", "w1", "opp-fb1", 0.42, 0.10, 0.18, ("clip-9",))
    assert m.total_advantage == 0.52
    d = OppositionDossier("opp-1", "fx-9", "4-2-3-1", ("high-line-space",), ("cutbacks",), 0.78, 0.82, 0.61, 0.74, ("src-1",))
    assert d.formation == "4-2-3-1"

    from services.tacticalmind.matchups import evaluate_lineup_matchups
    xi_dicts = [
        {"player_id": f"p{i}", "name": f"Player {i}", "positions": [pos], "attack": 75, "defense": 74, "midfield": 73, "pressing": 72, "goalkeeping": 82 if pos == "GK" else 20, "matchup_advantage": 76, "collective_chemistry": 78}
        for i, pos in enumerate(("GK", "FB", "CB", "CB", "FB", "DM", "CM", "CM", "WINGER", "STRIKER", "WINGER"))
    ]
    mu_res = evaluate_lineup_matchups(formation="4-3-3", xi_players=xi_dicts, opponent_strength=70.0, venue="home")
    assert len(mu_res["matchups"]) == 7
    assert len(mu_res["playerDuels"]) == 11
    for pd in mu_res["playerDuels"]:
        assert 0.0 <= pd["attacking"]["oneVOneDribble"] <= 1.0
        assert 0.0 <= pd["attacking"]["aerialDuel"] <= 1.0
        assert 0.0 <= pd["defensive"]["tackleSuccess"] <= 1.0
        assert 0.0 <= pd["defensive"]["recoverySuccess"] <= 1.0
        assert 0.0 <= pd["defensive"]["exposureRisk"] <= 1.0
        if pd["isGoalkeeper"]:
            assert 0.0 <= pd["goalkeeper"]["postShotSaveProb"] <= 1.0


def test_temporal_leakage_negative_control():
    with pytest.raises(ValueError, match="FUTURE_INFORMATION_LEAKAGE"):
        assert_no_future_leakage([EvaluationSample("f2", 200.0, 3)], [EvaluationSample("f1", 100.0, 0)])
    with pytest.raises(ValueError, match="FIXTURE_OVERLAP_LEAKAGE"):
        assert_no_future_leakage([EvaluationSample("dup", 100.0, 3)], [EvaluationSample("dup", 200.0, 1)])


def test_dynamic_lineup_baseline_diff_red_card_venue_undo_redo_and_stale_guard():
    base = ScenarioState(
        scenario_id="scn-1",
        revision=1,
        fixture_id="fx-1",
        opponent_id="opp-1",
        formation="4-3-3",
        venue="home",
        mode="pre_match",
        active_players_count=11,
        minute_remaining=90.0,
        score_diff=0,
        player_ids=tuple(f"p{i}" for i in range(11)),
        indices=LineupIndices(attack=76, defense=79, midfield=74, pressing=71, matchup_edge=55),
        opponent_strength=72.0,
    )
    store = DynamicScenarioStore(base)
    base_eval = evaluate_scenario(store.current_state, stage="provisional")
    assert abs(base_eval.win_prob + base_eval.draw_prob + base_eval.loss_prob - 1.0) < 1e-6
    assert base_eval.stage == "provisional"
    assert base_eval.latency_ms < 500.0

    # Replace striker -> higher attacking & matchup edge
    mod_state = store.mutate(indices=LineupIndices(attack=85, defense=80, midfield=77, pressing=78, matchup_edge=70))
    assert mod_state.revision == 2
    ref_eval = evaluate_scenario(mod_state, stage="refined", baseline_eval=base_eval, seed=123)
    assert ref_eval.stage == "refined"
    assert ref_eval.latency_ms < 3000.0
    assert ref_eval.baseline_diff is not None and ref_eval.baseline_diff["delta_xg"] > 0.0
    assert ref_eval.baseline_diff["delta_win_pp"] > 0.0
    assert len(ref_eval.duel_probabilities) == 2

    # Stale async overwrite negative control: rev 1 arriving after rev 2 MUST be discarded
    stale_res = store.apply_prediction_if_current(base_eval)
    assert stale_res["accepted"] is False
    assert stale_res["reason"] == "STALE_REVISION_DISCARDED"
    ok_res = store.apply_prediction_if_current(ref_eval)
    assert ok_res["accepted"] is True

    # 10-man numerical disadvantage reduces win probability and raises xGA
    ten_man = store.mutate(active_players_count=10)
    ten_eval = evaluate_scenario(ten_man, stage="provisional", baseline_eval=ref_eval)
    assert ten_eval.projected_xga > ref_eval.projected_xga
    assert ten_eval.win_prob < ref_eval.win_prob

    # Undo/redo preserve monotonic revision
    undone = store.undo()
    assert undone is not None and undone.active_players_count == 11 and undone.revision == 4
    redone = store.redo()
    assert redone is not None and redone.active_players_count == 10 and redone.revision == 5

    # Hierarchical venue shrinkage: small sample shrinks harder with wider uncertainty
    small_mult, small_unc = hierarchical_venue_adjustment(1.60, sample_matches=2, prior_rate=1.10)
    large_mult, large_unc = hierarchical_venue_adjustment(1.60, sample_matches=40, prior_rate=1.10)
    assert abs(small_mult - 1.10) < abs(large_mult - 1.10)
    assert small_unc > large_unc

    # In-play conditional forecast scales remaining time
    in_play = evaluate_scenario(
        ScenarioState(
            scenario_id="scn-live", revision=1, fixture_id="fx-1", opponent_id="opp-1",
            formation="4-3-3", venue="away", mode="in_play", active_players_count=11,
            minute_remaining=15.0, score_diff=1, player_ids=base.player_ids,
            indices=base.indices, venue_sample=VenueSample("away", 0.88, 12, 0.90),
        ),
        stage="provisional",
    )
    assert in_play.mode == "in_play"
    assert in_play.projected_xg < base_eval.projected_xg
    assert in_play.win_prob > in_play.loss_prob
