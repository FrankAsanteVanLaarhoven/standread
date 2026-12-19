import pytest

from services.scouting.evaluator import evaluate_player_position
from services.scouting.passport import RestrictedMedicalRecord, authorize_medical_access
from services.scouting.recruitment import CandidateRecord, RecruitmentQuery, shortlist_candidates
from services.scouting.trailer_engine import VideoClip, build_trailer_plan


def test_restricted_medical_access_fails_closed():
    rec = RestrictedMedicalRecord(
        player_id="sr-plr-001",
        clinical_summary="Restricted clinical data",
        restricted_notes="Internal only",
        recorded_at="2026-12-19T00:00:00Z",
    )
    with pytest.raises(PermissionError, match="MEDICAL_LAWFUL_BASIS_REQUIRED"):
        authorize_medical_access(rec, lawful_basis=None, actor_role="club-medical-officer", audit_actor_id="dr-1")
    with pytest.raises(PermissionError, match="MEDICAL_ROLE_RESTRICTED"):
        authorize_medical_access(rec, lawful_basis="explicit-consent", actor_role="scout", audit_actor_id="sc-1")
    ok = authorize_medical_access(rec, lawful_basis="club-medical-duty", actor_role="club-medical-officer", audit_actor_id="dr-1")
    assert ok["audit"]["player_id"] == "sr-plr-001"


def test_evaluator_cross_league_and_shortlist_evidence_guard():
    strong_cb = evaluate_player_position(
        player_id="sr-plr-cb1",
        position="CB",
        raw_percentiles={"defensive_positioning": 85, "aerial_ability": 80, "progressive_passing": 88, "recovery": 82, "tackling": 78},
        minutes_played=2400,
        data_coverage=0.95,
        league_strength_factor=0.92,
        supporting_clip_ids=("clip-1",),
    )
    low_sample_cb = evaluate_player_position(
        player_id="sr-plr-cb2",
        position="CB",
        raw_percentiles={"defensive_positioning": 95, "aerial_ability": 95, "progressive_passing": 95, "recovery": 95, "tackling": 95},
        minutes_played=180,
        data_coverage=0.9,
    )
    assert not strong_cb.insufficient_evidence
    assert low_sample_cb.insufficient_evidence
    assert low_sample_cb.uncertainty_half_width > strong_cb.uncertainty_half_width

    res = shortlist_candidates(
        [
            CandidateRecord("sr-plr-cb1", "CB", "left", 22, 4_000_000, "ENG-2", strong_cb, 0.9),
            CandidateRecord("sr-plr-cb2", "CB", "left", 21, 3_000_000, "ENG-2", low_sample_cb, 0.95),
        ],
        RecruitmentQuery(position="CB", preferred_foot="left", age_min=19, age_max=24, max_value_gbp=5_000_000),
    )
    assert [r["player_id"] for r in res] == ["sr-plr-cb1"]


def test_trailer_engine_enforces_rights_duration_and_balanced_limitations():
    good_clips = [
        VideoClip(f"c{i}", "fx-1", "sr-plr-gk1", "shot_stopping", 0, 30_000, "wyscout", True, True, is_unsuccessful=(i == 4))
        for i in range(5)
    ]
    balanced = build_trailer_plan(player_id="sr-plr-gk1", position="GK", product="BALANCED_SCOUTING_REEL", clips=good_clips)
    assert balanced["total_duration_s"] == 150.0
    assert balanced["includes_limitations"] is True
    assert "shot_stopping" in balanced["template_sections"]

    # Negative control: balanced reel with zero unsuccessful clips rejected
    no_lim = [VideoClip(f"p{i}", "fx-1", "sr-plr-gk1", "shot_stopping", 0, 30_000, "wyscout", True, True, is_unsuccessful=False) for i in range(5)]
    with pytest.raises(ValueError, match="BALANCED_REEL_REQUIRES_LIMITATION_CLIPS"):
        build_trailer_plan(player_id="sr-plr-gk1", position="GK", product="BALANCED_SCOUTING_REEL", clips=no_lim)

    # Negative control: missing derivative-trailer rights fails closed
    no_deriv = [VideoClip("x1", "fx-1", "sr-plr-gk1", "shot_stopping", 0, 130_000, "wyscout", True, False)]
    with pytest.raises(PermissionError, match="DERIVATIVE_TRAILER_RIGHTS_REQUIRED"):
        build_trailer_plan(player_id="sr-plr-gk1", position="GK", product="SHOWCASE_REEL", clips=no_deriv)

    # Negative control: wrong duration rejected
    too_short = [VideoClip("s1", "fx-1", "sr-plr-gk1", "shot_stopping", 0, 45_000, "wyscout", True, True)]
    with pytest.raises(ValueError, match="TRAILER_DURATION_OUT_OF_RANGE"):
        build_trailer_plan(player_id="sr-plr-gk1", position="GK", product="SHOWCASE_REEL", clips=too_short)


def test_director_valuation_uncertainty_amortization_and_shadow_squad():
    from services.scouting.director import model_acquisition_and_shadow_squad

    squad = [
        {"player_id": f"s-{pos}", "name": f"Player {pos}", "age": 28 if pos == "GK" else 23, "positions": [pos]}
        for pos in ("GK", "CB", "FB", "DM", "CM", "AM", "WINGER", "STRIKER")
    ]
    candidates = [
        {
            "player_id": "c-cb-1", "name": "Lab CB", "club": "Lab FC", "position": "CB", "age": 21,
            "league_code": "BEL-1", "league_strength_factor": 0.94, "minutes_played": 2400, "data_coverage": 0.92,
            "estimated_value_gbp": 3_800_000,
            "raw_percentiles": {"defensive_positioning": 86, "aerial_ability": 84, "progressive_passing": 88, "recovery": 82, "tackling": 79},
            "supporting_clip_ids": ["clip-1"],
        }
    ]
    res = model_acquisition_and_shadow_squad(
        squad=squad, candidates=candidates, target_player_id="c-cb-1",
        proposed_fee_gbp=4_000_000, weekly_wage_gbp=25_000, contract_years=4,
        agent_fee_pct=10.0, transfer_budget_gbp=5_000_000, annual_wage_cap_gbp=1_500_000,
    )
    assert len(res["shadowSquad"]) == 8
    acq = res["acquisitionModel"]
    band = acq["target"]["valuationBand"]
    assert band["lowGbp"] < band["midGbp"] < band["highGbp"]
    assert acq["valuationType"] == "MODEL_DERIVED_ESTIMATE_NOT_OBSERVED_MARKET_FACT"
    assert acq["annualAmortizationGbp"] == 1_000_000.0
    assert acq["annualWagesGbp"] == 1_300_000.0
    assert acq["annualBookCostGbp"] == 2_300_000.0
    assert acq["withinBudget"] is True

    # Negative control: over budget flags False
    over = model_acquisition_and_shadow_squad(
        squad=squad, candidates=candidates, target_player_id="c-cb-1",
        proposed_fee_gbp=12_000_000, weekly_wage_gbp=60_000, contract_years=4,
        transfer_budget_gbp=5_000_000, annual_wage_cap_gbp=2_000_000,
    )
    assert over["acquisitionModel"]["withinBudget"] is False

    # A15 regression guards: empty pool, unknown target, monotonic age curve
    from services.scouting.director import _age_multiplier
    assert _age_multiplier(20) >= _age_multiplier(21) >= _age_multiplier(22) >= _age_multiplier(28) >= _age_multiplier(31)
    with pytest.raises(ValueError, match="EMPTY_CANDIDATES"):
        model_acquisition_and_shadow_squad(squad=squad, candidates=[])
    with pytest.raises(KeyError, match="UNKNOWN_TARGET_PLAYER"):
        model_acquisition_and_shadow_squad(squad=squad, candidates=candidates, target_player_id="missing-id")


def test_player_passport_14_categories_and_dual_comparison():
    from services.scouting.passport_engine import build_player_dossier

    candidates = [
        {
            "player_id": "sr-sc-cb-1", "name": "Lab CB A", "club": "Club A", "position": "CB", "preferred_foot": "Left", "age": 21,
            "league_code": "BEL-1", "league_strength_factor": 0.94, "minutes_played": 2400, "data_coverage": 0.92,
            "estimated_value_gbp": 3_800_000, "tactical_fit": 0.89,
            "raw_percentiles": {"defensive_positioning": 86, "aerial_ability": 84, "progressive_passing": 88, "recovery": 82, "tackling": 79},
            "supporting_clip_ids": ["clip-a1"],
        },
        {
            "player_id": "sr-sc-cb-2", "name": "Lab CB B", "club": "Club B", "position": "CB", "preferred_foot": "Right", "age": 24,
            "league_code": "ESP-1", "league_strength_factor": 1.0, "minutes_played": 1800, "data_coverage": 0.85,
            "estimated_value_gbp": 4_500_000, "tactical_fit": 0.80,
            "raw_percentiles": {"defensive_positioning": 80, "aerial_ability": 74, "progressive_passing": 82, "recovery": 76, "tackling": 75},
            "supporting_clip_ids": ["clip-b1"],
        },
    ]
    res = build_player_dossier(candidates=candidates, player_id="sr-sc-cb-1", compare_with="sr-sc-cb-2")
    assert res["passportCategoriesCount"] == 14
    assert res["clinicalMedicalAccess"] == "QUARANTINED_HTTP_403"
    pp = res["primary"]["passport"]
    assert pp["player_id"] == "sr-plr-sc-cb-1"
    assert pp["availability"]["status"] == "available"
    assert pp["financial"]["valuationType"] == "MODEL_DERIVED_ESTIMATE_NOT_OBSERVED_MARKET_FACT"
    assert set(res["primary"]["radarAxes"].keys()) == {"Technical", "Physical", "Defensive", "Tactical", "Attacking", "Consistency"}
    assert res["comparison"] is not None
    assert res["comparison"]["ageDelta"] == -3


def test_academy_longitudinal_trajectories_and_evidence_gating():
    import json
    import subprocess
    import sys

    from services.scouting.academy import analyze_academy_cohort

    squad = [
        {"player_id": "ft-cb-1", "age": 28, "positions": ["CB"]},
        {"player_id": "ft-cb-2", "age": 24, "positions": ["CB"]},
    ]
    candidates = [
        {
            "player_id": "ac-cb-hi", "name": "Ready CB", "club": "Lab U21", "position": "CB", "preferred_foot": "Left",
            "age": 21, "league_code": "BEL-1", "league_strength_factor": 0.96, "minutes_played": 2400, "data_coverage": 0.92,
            "raw_percentiles": {"defensive_positioning": 86, "aerial_ability": 84, "progressive_passing": 88, "recovery": 82, "tackling": 80},
        },
        {
            "player_id": "ac-cb-low", "name": "Raw CB", "club": "Lab U19", "position": "CB", "preferred_foot": "Left",
            "age": 19, "league_code": "NGA-1", "league_strength_factor": 0.78, "minutes_played": 220, "data_coverage": 0.50,
            "raw_percentiles": {"defensive_positioning": 84, "aerial_ability": 85, "progressive_passing": 79, "recovery": 88, "tackling": 80},
        },
        {
            "player_id": "ac-cb-old", "name": "Senior CB", "club": "Lab Senior", "position": "CB", "preferred_foot": "Right",
            "age": 27, "league_code": "ESP-1", "league_strength_factor": 1.0, "minutes_played": 2600, "data_coverage": 0.95,
            "raw_percentiles": {"defensive_positioning": 85, "aerial_ability": 82, "progressive_passing": 80, "recovery": 78, "tackling": 84},
        },
    ]

    res = analyze_academy_cohort(candidates=candidates, squad=squad, max_age=23, horizon_seasons=3)
    assert res["summary"]["totalProspects"] == 2
    assert res["clinicalMedicalAccess"] == "QUARANTINED_HTTP_403"
    by_id = {p["playerId"]: p for p in res["prospects"]}
    assert "ac-cb-old" not in by_id
    hi, low = by_id["ac-cb-hi"], by_id["ac-cb-low"]
    assert hi["pathway"] == "FIRST_TEAM_PROMOTION"
    assert low["pathway"] == "INSUFFICIENT_EVIDENCE_MONITOR"

    for p in (hi, low):
        assert len(p["history"]) == 3 and len(p["projections"]) == 3
        for pt in p["projections"]:
            assert pt["p10"] < pt["p50"] < pt["p90"]

    hi_spread = hi["projections"][-1]["p90"] - hi["projections"][-1]["p10"]
    low_spread = low["projections"][-1]["p90"] - low["projections"][-1]["p10"]
    assert low_spread > hi_spread, "Low-evidence prospect must have wider uncertainty fan"

    # CLI smoke test + malformed input exit 2
    cli_ok = subprocess.run(
        [sys.executable, "services/scouting/cli_academy.py"],
        input=json.dumps({"candidates": candidates, "squad": squad, "maxAge": 23, "horizonSeasons": 3}),
        text=True, capture_output=True, check=True,
    )
    assert json.loads(cli_ok.stdout)["summary"]["totalProspects"] == 2
    cli_bad = subprocess.run(
        [sys.executable, "services/scouting/cli_academy.py"],
        input=json.dumps({"maxAge": 23}),
        text=True, capture_output=True,
    )
    assert cli_bad.returncode == 2


def test_studio_composer_templates_products_rights_and_edl():
    import json
    import subprocess
    import sys

    from services.scouting.studio import POSITION_CHAPTER_TEMPLATES, compose_player_studio_package

    assert set(POSITION_CHAPTER_TEMPLATES.keys()) == {"GK", "CB", "FB", "DM", "CM", "AM", "WINGER", "STRIKER"}
    for pos, chs in POSITION_CHAPTER_TEMPLATES.items():
        assert len(chs) == 8, f"{pos} must have 8 chapters"
        assert sum(int(c["targetS"]) for c in chs) == 180, f"{pos} template must sum to 180s"
    assert POSITION_CHAPTER_TEMPLATES["GK"][1]["key"] == "shot_stopping"
    assert POSITION_CHAPTER_TEMPLATES["STRIKER"][1]["key"] == "finishing"

    cb = {"player_id": "sr-sc-cb-1", "name": "Lab CB", "club": "Lab FC", "position": "CB", "age": 21, "league_code": "BEL-1"}
    balanced = compose_player_studio_package(player=cb, product="BALANCED_SCOUTING_REEL", visualization_mode="ORIGINAL_FOOTAGE")
    assert balanced["includesLimitations"] is True
    assert 120.0 <= balanced["totalDurationS"] <= 180.0
    assert balanced["ffmpegEdl"]["renderStatus"] == "EDL_READY_FFMPEG_NOT_INSTALLED"
    assert balanced["ffmpegEdl"]["videoOutputUrl"] is None

    showcase = compose_player_studio_package(player=cb, product="SHOWCASE_REEL", visualization_mode="ORIGINAL_FOOTAGE")
    assert showcase["includesLimitations"] is False
    assert showcase["productNotice"] == "PROMOTIONAL_SHOWCASE_NOT_OBJECTIVE_SCOUTING"
    assert 120.0 <= showcase["totalDurationS"] <= 180.0

    complete = compose_player_studio_package(player=cb, product="COMPLETE_ACTION_REEL", visualization_mode="TACTICAL_SIMULATION")
    assert complete["clipCount"] == balanced["clipCount"]
    assert complete["epistemicClass"] == "COUNTERFACTUAL_TACTICAL_SIMULATION"

    # Zero .mp4 or http video URLs emitted anywhere in serialized output
    serialized = json.dumps(balanced)
    assert ".mp4" not in serialized and "http://" not in serialized and "https://" not in serialized

    # Fail-closed rights checks for ORIGINAL_FOOTAGE and OBSERVED_RECONSTRUCTION
    with pytest.raises(PermissionError, match="FOOTAGE_RIGHTS_REQUIRED"):
        compose_player_studio_package(player=cb, product="BALANCED_SCOUTING_REEL", visualization_mode="ORIGINAL_FOOTAGE", include_unrighted_probe=True)
    with pytest.raises(PermissionError, match="TRACKING_RIGHTS_REQUIRED"):
        compose_player_studio_package(player=cb, product="BALANCED_SCOUTING_REEL", visualization_mode="OBSERVED_RECONSTRUCTION", include_unrighted_probe=True)

    # CLI exit code mapping: 0 ok, 3 rights denied, 2 invalid
    cli_ok = subprocess.run(
        [sys.executable, "services/scouting/cli_studio.py"],
        input=json.dumps({"player": cb, "product": "BALANCED_SCOUTING_REEL", "visualizationMode": "ORIGINAL_FOOTAGE"}),
        text=True, capture_output=True, check=True,
    )
    assert json.loads(cli_ok.stdout)["ffmpegEdl"]["renderStatus"] == "EDL_READY_FFMPEG_NOT_INSTALLED"
    cli_denied = subprocess.run(
        [sys.executable, "services/scouting/cli_studio.py"],
        input=json.dumps({"player": cb, "product": "BALANCED_SCOUTING_REEL", "visualizationMode": "ORIGINAL_FOOTAGE", "includeUnrightedProbe": True}),
        text=True, capture_output=True,
    )
    assert cli_denied.returncode == 3
    assert json.loads(cli_denied.stdout)["error"] == "RIGHTS_DENIED"


