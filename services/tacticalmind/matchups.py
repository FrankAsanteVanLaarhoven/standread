"""Opposition intelligence dossier & 7-pair matchup evaluation schema."""
from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Literal

VisualizationMode = Literal[
    "ORIGINAL_FOOTAGE",
    "OBSERVED_RECONSTRUCTION",
    "ESTIMATED_RECONSTRUCTION",
    "TACTICAL_SIMULATION",
]

MatchupKind = Literal[
    "striker_vs_cb",
    "winger_vs_fb",
    "am_vs_dm",
    "cm_vs_cm",
    "cb_vs_striker",
    "gk_vs_attackers",
    "set_piece_vs_org",
]


@dataclass(frozen=True)
class OppositionDossier:
    opponent_id: str
    fixture_id: str
    formation: str
    defensive_weaknesses: tuple[str, ...]
    attacking_strengths: tuple[str, ...]
    pressing_intensity: float  # 0..1
    high_line_height: float    # 0..1
    set_piece_threat: float    # 0..1
    probable_lineup_confidence: float  # 0..1
    source_refs: tuple[str, ...]


@dataclass(frozen=True)
class MatchupEvaluation:
    kind: MatchupKind
    home_player_id: str
    opponent_player_id: str
    individual_edge: float          # -1..+1
    collective_support_adj: float   # -0.5..+0.5
    uncertainty_ci95: float
    supporting_clip_ids: tuple[str, ...]
    visualization_mode: VisualizationMode = "ESTIMATED_RECONSTRUCTION"

    @property
    def total_advantage(self) -> float:
        return round(self.individual_edge + self.collective_support_adj, 4)


def _sigmoid(x: float) -> float:
    return 1.0 / (1.0 + math.exp(-max(-12.0, min(12.0, x))))


def _clamp01(x: float) -> float:
    return round(max(0.0, min(1.0, x)), 4)


def evaluate_lineup_matchups(
    *,
    formation: str,
    xi_players: list[dict[str, object]],
    opponent_strength: float = 70.0,
    venue: str = "home",
) -> dict[str, object]:
    """Compute contextual PvP matchup probabilities across all 7 pair kinds and per-player duels.

    Every probability is strictly in [0, 1] with an explicit event definition and context.
    """
    venue_adj = 0.04 if venue == "home" else (-0.04 if venue == "away" else 0.0)
    team_chem = (
        sum(float(p.get("collective_chemistry", 75.0)) for p in xi_players) / max(1, len(xi_players))
    )
    support_adj = round(max(-0.25, min(0.25, (team_chem - 75.0) / 80.0 + venue_adj)), 4)

    def _find(target_pos: str, fallback_idx: int) -> dict[str, object]:
        for p in xi_players:
            positions = [str(x) for x in p.get("positions", [])]  # type: ignore[union-attr]
            if target_pos in positions:
                return p
        return xi_players[min(fallback_idx, len(xi_players) - 1)]

    gk = _find("GK", 0)
    cb = _find("CB", 2)
    fb = _find("FB", 1)
    dm = _find("DM", 5)
    cm = _find("CM", 6)
    am = _find("AM", 7)
    wg = _find("WINGER", 8)
    st = _find("STRIKER", 9)

    pair_specs: list[tuple[MatchupKind, dict[str, object], str, str]] = [
        ("striker_vs_cb", st, "opp-cb-1", "attack"),
        ("winger_vs_fb", wg, "opp-fb-1", "attack"),
        ("am_vs_dm", am, "opp-dm-1", "midfield"),
        ("cm_vs_cm", cm, "opp-cm-1", "midfield"),
        ("cb_vs_striker", cb, "opp-st-1", "defense"),
        ("gk_vs_attackers", gk, "opp-att-unit", "goalkeeping"),
        ("set_piece_vs_org", fb, "opp-set-piece-org", "defense"),
    ]

    matchups: list[dict[str, object]] = []
    for kind, p, opp_id, attr_key in pair_specs:
        attr_val = float(p.get(attr_key, 72.0))
        mu_val = float(p.get("matchup_advantage", 72.0))
        raw_diff = ((0.6 * attr_val + 0.4 * mu_val) - opponent_strength) / 28.0
        edge = round(max(-1.0, min(1.0, math.tanh(raw_diff))), 4)
        ev = MatchupEvaluation(
            kind=kind,
            home_player_id=str(p.get("player_id", "unknown")),
            opponent_player_id=opp_id,
            individual_edge=edge,
            collective_support_adj=support_adj,
            uncertainty_ci95=0.11 if kind != "gk_vs_attackers" else 0.14,
            supporting_clip_ids=(),
            visualization_mode="ESTIMATED_RECONSTRUCTION",
        )
        matchups.append({
            "kind": ev.kind,
            "homePlayerId": ev.home_player_id,
            "homePlayerName": str(p.get("name", ev.home_player_id)),
            "opponentUnitId": ev.opponent_player_id,
            "individualEdge": ev.individual_edge,
            "collectiveSupportAdj": ev.collective_support_adj,
            "totalAdvantage": ev.total_advantage,
            "uncertaintyCi95": ev.uncertainty_ci95,
            "visualizationMode": ev.visualization_mode,
        })

    player_duels: list[dict[str, object]] = []
    for idx, p in enumerate(xi_players):
        att = float(p.get("attack", 65.0))
        dfn = float(p.get("defense", 65.0))
        mid = float(p.get("midfield", 65.0))
        prs = float(p.get("pressing", 65.0))
        gkp = float(p.get("goalkeeping", 25.0))
        mu = float(p.get("matchup_advantage", 70.0))
        positions = [str(x) for x in p.get("positions", [])]  # type: ignore[union-attr]
        is_gk = "GK" in positions
        player_duels.append({
            "slotIndex": idx,
            "playerId": str(p.get("player_id", f"p{idx}")),
            "name": str(p.get("name", p.get("player_id", f"p{idx}"))),
            "positions": positions,
            "isGoalkeeper": is_gk,
            "attacking": {
                "oneVOneDribble": _clamp01(_sigmoid(((0.55 * att + 0.45 * mu) - opponent_strength) / 18.0 + venue_adj)),
                "aerialDuel": _clamp01(_sigmoid(((0.5 * dfn + 0.5 * att) - opponent_strength) / 22.0)),
                "shotGenerationPer90": round(max(0.0, min(6.5, (att - 35.0) / 14.0 * (1.0 + venue_adj * 1.5))), 2),
            },
            "defensive": {
                "tackleSuccess": _clamp01(_sigmoid(((0.6 * dfn + 0.4 * prs) - opponent_strength) / 19.0 + venue_adj * 0.5)),
                "recoverySuccess": _clamp01(_sigmoid(((0.55 * dfn + 0.45 * mid) - opponent_strength) / 20.0)),
                "exposureRisk": _clamp01(_sigmoid((opponent_strength - (0.65 * dfn + 0.35 * mid)) / 18.0 - venue_adj * 0.6)),
            },
            "goalkeeper": {
                "postShotSaveProb": _clamp01(_sigmoid(((gkp - opponent_strength) / 22.0) + 0.65)) if is_gk else None,
            },
            "eventContext": f"vs opp_strength={opponent_strength:.0f} ({venue}, {formation})",
        })

    return {
        "formation": formation,
        "venue": venue,
        "opponentStrength": opponent_strength,
        "collectiveSupportAdj": support_adj,
        "visualizationMode": "ESTIMATED_RECONSTRUCTION",
        "matchups": matchups,
        "playerDuels": player_duels,
    }

