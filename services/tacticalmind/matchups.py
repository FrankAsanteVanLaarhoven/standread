"""Opposition intelligence dossier & 7-pair matchup evaluation schema."""
from __future__ import annotations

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

