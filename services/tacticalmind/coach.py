"""STANDREAD Coach & Opposition Preparation Engine.

Consumes an opposition tactical profile (OppositionDossier), selects a counter-strategy,
solves a feasible counter-XI with SciPy HiGHS MILP, evaluates contextual PvP matchups
and venue-adjusted Monte Carlo outcomes, produces a 6-assignment set-piece marking plan,
3 conditional substitution triggers, and a 180-second pre-match briefing script.
"""
from __future__ import annotations

import math

from .matchups import OppositionDossier, evaluate_lineup_matchups
from .optimizer import SquadPlayer, Strategy, optimize_starting_xi
from .simulator import simulate_match_monte_carlo


def _sigmoid(x: float) -> float:
    return 1.0 / (1.0 + math.exp(-max(-12.0, min(12.0, x))))


def _clamp01(x: float) -> float:
    return round(max(0.0, min(1.0, x)), 4)


def select_counter_strategy(dossier: OppositionDossier) -> Strategy:
    if dossier.high_line_height >= 0.65:
        return "counterattacking"
    if dossier.pressing_intensity >= 0.70:
        return "possession"
    if dossier.set_piece_threat >= 0.70:
        return "physical"
    return "opposition_specific"


def build_opposition_briefing(
    *,
    opponent_id: str,
    opponent_name: str,
    opponent_formation: str,
    pressing_intensity: float,
    high_line_height: float,
    set_piece_threat: float,
    defensive_weaknesses: tuple[str, ...] = (),
    attacking_strengths: tuple[str, ...] = (),
    venue: str = "home",
    formation: str = "4-3-3",
    opponent_strength: float = 72.0,
    squad_dicts: list[dict[str, object]],
    seed: int = 42,
) -> dict[str, object]:
    if not squad_dicts:
        raise ValueError("EMPTY_SQUAD")
    for label, val in (
        ("pressing_intensity", pressing_intensity),
        ("high_line_height", high_line_height),
        ("set_piece_threat", set_piece_threat),
    ):
        if not (0.0 <= val <= 1.0):
            raise ValueError(f"INVALID_RANGE: {label} must be in [0, 1]")

    dossier = OppositionDossier(
        opponent_id=opponent_id,
        fixture_id=f"syn-prep-{opponent_id}",
        formation=opponent_formation,
        defensive_weaknesses=defensive_weaknesses or ("space-behind-fullbacks", "second-phase-transitions"),
        attacking_strengths=attacking_strengths or ("central-pressing-traps", "far-post-deliveries"),
        pressing_intensity=pressing_intensity,
        high_line_height=high_line_height,
        set_piece_threat=set_piece_threat,
        probable_lineup_confidence=0.78,
        source_refs=("standread-synthetic-lab-scout",),
    )
    selected_strategy = select_counter_strategy(dossier)

    squad_players = [
        SquadPlayer(
            player_id=str(p["player_id"]),
            age=int(p["age"]),
            positions=tuple(str(pos) for pos in p["positions"]),  # type: ignore[union-attr]
            available=bool(p.get("available", True)),
            eligible=bool(p.get("eligible", True)),
            tactical_suitability=float(p["tactical_suitability"]),
            matchup_advantage=float(p["matchup_advantage"]),
            collective_chemistry=float(p["collective_chemistry"]),
            form_readiness=float(p["form_readiness"]),
            workload_risk=float(p["workload_risk"]),
        )
        for p in squad_dicts
    ]
    by_id = {str(p["player_id"]): p for p in squad_dicts}

    solutions, solver_ms = optimize_starting_xi(
        squad=squad_players,
        formation=formation,
        strategy=selected_strategy,
        top_k=2,
    )
    primary = solutions[0]
    xi_ids = [pid for _, _, pid in primary.assignments]
    xi_dicts = [by_id[pid] for pid in xi_ids]

    venue_adj = {"home": -4.0, "neutral": 0.0, "away": 4.0}.get(venue, 0.0)
    eff_opp_strength = max(20.0, min(100.0, opponent_strength + venue_adj))
    sim = simulate_match_monte_carlo(
        lineup=primary,
        opponent_strength=eff_opp_strength,
        n_trials=2000,
        seed=seed,
    )
    matchup_report = evaluate_lineup_matchups(
        formation=formation,
        xi_players=xi_dicts,
        opponent_strength=opponent_strength,
        venue=venue,
    )

    # Set-piece marking plan: 6 explicit defensive corner/free-kick assignments
    def _pick_xi_role(roles: tuple[str, ...], exclude: set[str]) -> dict[str, object]:
        for role in roles:
            for p in xi_dicts:
                pid = str(p["player_id"])
                pos_list = [str(x) for x in p.get("positions", [])]  # type: ignore[union-attr]
                if pid not in exclude and role in pos_list:
                    exclude.add(pid)
                    return p
        for p in xi_dicts:
            pid = str(p["player_id"])
            if pid not in exclude:
                exclude.add(pid)
                return p
        return xi_dicts[0]

    used_sp: set[str] = set()
    roles_spec = [
        ("Near-Post Zonal", ("DM", "CB", "CM"), "Clear driven front-post deliveries and block flick-ons."),
        ("Six-Yard Anchor", ("GK",), "Command six-yard box claims and punch zone under crowd pressure."),
        ("Far-Post Aerial", ("CB", "FB", "STRIKER"), "Protect blindside runners attacking back post."),
        ("Edge-of-Box Recovery", ("FB", "WINGER", "CM"), "Contest second balls and launch immediate counterattack."),
        ("Man-Mark Aerial Threat #1", ("CB", "STRIKER", "DM"), "Body-contact screen on opposition primary header target."),
        ("Man-Mark Aerial Threat #2", ("CB", "DM", "FB"), "Deny free run from penalty spot into central corridor."),
    ]
    set_piece_plan: list[dict[str, object]] = []
    sp_venue_adj = 0.20 if venue == "home" else (-0.20 if venue == "away" else 0.0)
    for zone_label, pref_roles, instruction in roles_spec:
        p = _pick_xi_role(pref_roles, used_sp)
        pos_list = [str(x) for x in p.get("positions", [])]  # type: ignore[union-attr]
        is_gk = "GK" in pos_list
        sp_attr = float(p.get("goalkeeping", 78.0)) if is_gk else float(p.get("defense", 72.0))
        edge = (sp_attr - (62.0 + set_piece_threat * 22.0)) / 18.0
        aerial_win = _clamp01(_sigmoid(edge + sp_venue_adj))
        concede_risk = _clamp01(0.06 + set_piece_threat * 0.14 * (1.0 - aerial_win))
        set_piece_plan.append({
            "assignment": zone_label,
            "playerId": str(p["player_id"]),
            "playerName": str(p.get("name", p["player_id"])),
            "position": str(p["positions"][0]),  # type: ignore[index]
            "aerialWinProb": aerial_win,
            "concedeRiskProb": concede_risk,
            "instruction": instruction,
        })

    # 3 Conditional in-play substitution triggers mapped ONLY to available, eligible outfield bench players
    xi_id_set = set(xi_ids)
    bench = [
        p for p in squad_dicts
        if str(p["player_id"]) not in xi_id_set
        and bool(p.get("available", True))
        and bool(p.get("eligible", True))
        and "GK" not in [str(x) for x in p.get("positions", [])]  # type: ignore[union-attr]
    ]

    def _find_sub(pref_roles: tuple[str, ...], used_sub: set[str]) -> dict[str, object] | None:
        for role in pref_roles:
            for p in bench:
                pid = str(p["player_id"])
                pos_list = [str(x) for x in p.get("positions", [])]  # type: ignore[union-attr]
                if pid not in used_sub and role in pos_list:
                    used_sub.add(pid)
                    return p
        for p in bench:
            pid = str(p["player_id"])
            if pid not in used_sub:
                used_sub.add(pid)
                return p
        return None

    def _find_out(sort_key: str, used_out: set[str]) -> dict[str, object]:
        outfield = [
            p for p in xi_dicts
            if "GK" not in [str(x) for x in p.get("positions", [])]  # type: ignore[union-attr]
        ]
        pool = [p for p in outfield if str(p["player_id"]) not in used_out] or outfield
        chosen = max(pool, key=lambda x: float(x.get(sort_key, 0.0)))
        used_out.add(str(chosen["player_id"]))
        return chosen

    used_sub: set[str] = set()
    used_out: set[str] = set()
    sub_specs = [
        (
            "60' Trailing (-1 goal or more)",
            ("STRIKER", "WINGER", "AM"),
            "workload_risk",
            "Inject vertical pace behind defensive line to raise late shot generation.",
        ),
        (
            "70' Defending Lead (+1 goal)",
            ("DM", "CB", "FB"),
            "workload_risk",
            "Reinforce rest-defence compactness and reduce transition exposure.",
        ),
        (
            "Fatigue Gate (workload risk > 60)",
            ("CM", "WINGER", "FB"),
            "workload_risk",
            "Preserve pressing intensity without late-match sprint drop-off.",
        ),
    ]
    sub_triggers: list[dict[str, object]] = []
    for cond_label, pref_roles, out_key, impact_note in sub_specs:
        sub_in = _find_sub(pref_roles, used_sub)
        sub_out = _find_out(out_key, used_out)
        if sub_in is not None:
            sub_triggers.append({
                "trigger": cond_label,
                "playerInId": str(sub_in["player_id"]),
                "playerInName": str(sub_in.get("name", sub_in["player_id"])),
                "playerOutId": str(sub_out["player_id"]),
                "playerOutName": str(sub_out.get("name", sub_out["player_id"])),
                "projectedImpactNote": impact_note,
            })

    # Ranked top 2 PvP matchup edges for briefing script
    top_matchups = sorted(
        list(matchup_report["matchups"]),  # type: ignore[arg-type]
        key=lambda m: float(m["totalAdvantage"]),
        reverse=True,
    )
    edge_summary = (
        f"{top_matchups[0]['kind']} ({top_matchups[0]['totalAdvantage']:+.2f})"
        if top_matchups else "balanced central battles"
    )
    weak_zone = dossier.defensive_weaknesses[0] if dossier.defensive_weaknesses else "wide channels"
    strong_zone = dossier.attacking_strengths[0] if dossier.attacking_strengths else "central build-up"

    # Contiguous 180-second (00:00-03:00) pre-match tactical briefing script (6 chapters)
    briefing_script = [
        {
            "chapter": 1,
            "title": "Opposition Shape & Profile",
            "startSec": 0,
            "endSec": 30,
            "talkingPoint": (
                f"{opponent_name} projects in a {opponent_formation} "
                f"(press {pressing_intensity:.2f}, high line {high_line_height:.2f}, set-piece {set_piece_threat:.2f}). "
                f"Primary attacking danger: {strong_zone}."
            ),
        },
        {
            "chapter": 2,
            "title": "Counter-XI & Tactical Rationale",
            "startSec": 30,
            "endSec": 60,
            "talkingPoint": (
                f"Auto-selected '{selected_strategy}' objective in {formation} ({venue}). "
                f"HiGHS MILP score J={primary.objective_score:.2f} with projected xG {sim['expected_xg']:.2f} "
                f"vs xGA {sim['expected_xga']:.2f} (Win {float(sim['win_prob']) * 100:.1f}%)."
            ),
        },
        {
            "chapter": 3,
            "title": "Pressing Traps & Key PvP Edges",
            "startSec": 60,
            "endSec": 90,
            "talkingPoint": (
                f"Target {weak_zone} on quick vertical switches. "
                f"Strongest modelled duel edge: {edge_summary}. "
                "Avoid forced central bounce passes when opposition trap triggers."
            ),
        },
        {
            "chapter": 4,
            "title": "Defensive Set-Piece Assignments",
            "startSec": 90,
            "endSec": 120,
            "talkingPoint": (
                f"Hold 6-role hybrid marking structure ({set_piece_plan[0]['playerName']} near post, "
                f"{set_piece_plan[1]['playerName']} six-yard anchor, {set_piece_plan[4]['playerName']} "
                "on primary aerial target). Transition sprint exits via edge-of-box player."
            ),
        },
        {
            "chapter": 5,
            "title": "Conditional Substitution Triggers",
            "startSec": 120,
            "endSec": 150,
            "talkingPoint": (
                f"Pre-authorize {len(sub_triggers)} conditional switches: "
                + (
                    f"trailing 60' brings on {sub_triggers[0]['playerInName']} for {sub_triggers[0]['playerOutName']}; "
                    if sub_triggers else ""
                )
                + "all changes remain manager-approved decisions."
            ),
        },
        {
            "chapter": 6,
            "title": "Uncertainty & Counterarguments",
            "startSec": 150,
            "endSec": 180,
            "talkingPoint": (
                f"Modelled win CI95 is ±{float(sim['win_ci95_half_width']) * 100:.1f} pp across 2,000 draws. "
                f"Lineup confidence is {dossier.probable_lineup_confidence:.0%}; if {opponent_name} drops "
                "into a low block instead of pressing, pivot away from direct transition runs."
            ),
        },
    ]

    return {
        "dataProvenance": "SYNTHETIC_LAB_FIXTURE",
        "epistemicClass": "MODEL_DERIVED_COUNTERFACTUAL",
        "opponent": {
            "opponentId": opponent_id,
            "opponentName": opponent_name,
            "formation": opponent_formation,
            "pressingIntensity": pressing_intensity,
            "highLineHeight": high_line_height,
            "setPieceThreat": set_piece_threat,
            "defensiveWeaknesses": list(dossier.defensive_weaknesses),
            "attackingStrengths": list(dossier.attacking_strengths),
            "probableLineupConfidence": dossier.probable_lineup_confidence,
        },
        "selectedStrategy": selected_strategy,
        "formation": formation,
        "venue": venue,
        "solverLatencyMs": round(solver_ms, 2),
        "counterXI": {
            "objectiveScore": primary.objective_score,
            "breakdown": primary.breakdown,
            "assignments": [
                {
                    "slotIndex": s_idx,
                    "slotPos": slot_pos,
                    "playerId": pid,
                    "playerName": str(by_id[pid].get("name", pid)),
                    "shirt": int(by_id[pid].get("shirt", 0)),
                    "age": int(by_id[pid]["age"]),
                    "workloadRisk": float(by_id[pid]["workload_risk"]),
                }
                for s_idx, slot_pos, pid in primary.assignments
            ],
            "alternativeScore": solutions[1].objective_score if len(solutions) > 1 else None,
        },
        "outcomeForecast": {
            "winProb": sim["win_prob"],
            "drawProb": sim["draw_prob"],
            "lossProb": sim["loss_prob"],
            "winCi95HalfWidth": sim["win_ci95_half_width"],
            "expectedXg": sim["expected_xg"],
            "expectedXga": sim["expected_xga"],
        },
        "keyMatchups": matchup_report["matchups"],
        "setPiecePlan": set_piece_plan,
        "subTriggers": sub_triggers,
        "briefingScript": briefing_script,
        "totalScriptDurationSec": 180,
        "notice": (
            "Model-derived counterfactual opposition preparation over synthetic lab data — "
            "NOT guaranteed match outcomes or real club scouting intelligence."
        ),
    }

