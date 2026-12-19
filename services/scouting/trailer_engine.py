"""Automated 120-180s position-adaptive player trailer planner with fail-closed rights."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

TrailerProduct = Literal["SHOWCASE_REEL", "BALANCED_SCOUTING_REEL", "COMPLETE_ACTION_REEL"]

POSITION_SECTIONS: dict[str, tuple[str, ...]] = {
    "GK": ("intro", "shot_stopping", "distribution", "positioning_sweeping", "aerial_control", "limitations", "summary"),
    "DEFAULT": ("intro", "technical", "passing_vision", "attacking", "defensive_pressing", "physical_transitions", "limitations", "summary"),
}


@dataclass(frozen=True)
class VideoClip:
    clip_id: str
    fixture_id: str
    player_id: str
    category: str
    start_ms: int
    end_ms: int
    source_provider: str
    rights_granted: bool
    derivative_trailer_allowed: bool
    is_unsuccessful: bool = False

    @property
    def duration_s(self) -> float:
        return max(0.0, (self.end_ms - self.start_ms) / 1000.0)


def build_trailer_plan(
    *,
    player_id: str,
    position: str,
    product: TrailerProduct,
    clips: list[VideoClip],
) -> dict[str, object]:
    if not clips:
        raise ValueError("NO_CLIPS_AVAILABLE")

    # Fail closed on ANY clip lacking footage OR derivative-trailer rights.
    for clip in clips:
        if not clip.rights_granted:
            raise PermissionError(f"FOOTAGE_RIGHTS_REQUIRED: {clip.clip_id}")
        if not clip.derivative_trailer_allowed:
            raise PermissionError(f"DERIVATIVE_TRAILER_RIGHTS_REQUIRED: {clip.clip_id}")
        if clip.end_ms <= clip.start_ms:
            raise ValueError(f"INVALID_CLIP_RANGE: {clip.clip_id}")

    selected = list(clips)
    if product == "SHOWCASE_REEL":
        selected = [c for c in clips if not c.is_unsuccessful]
        if not selected:
            raise ValueError("SHOWCASE_REEL_NO_POSITIVE_CLIPS")
    elif product == "BALANCED_SCOUTING_REEL":
        has_limitation = any(c.is_unsuccessful for c in selected)
        if not has_limitation:
            raise ValueError("BALANCED_REEL_REQUIRES_LIMITATION_CLIPS")

    total_s = round(sum(c.duration_s for c in selected), 2)
    if product in ("SHOWCASE_REEL", "BALANCED_SCOUTING_REEL") and not (120.0 <= total_s <= 180.0):
        raise ValueError(f"TRAILER_DURATION_OUT_OF_RANGE: {total_s}s (expected 120-180s)")

    sections = POSITION_SECTIONS["GK"] if position == "GK" else POSITION_SECTIONS["DEFAULT"]
    return {
        "player_id": player_id,
        "position": position,
        "product": product,
        "visualization_mode": "ORIGINAL_FOOTAGE",
        "template_sections": list(sections),
        "clip_count": len(selected),
        "includes_limitations": any(c.is_unsuccessful for c in selected),
        "total_duration_s": total_s,
        "clip_ids": [c.clip_id for c in selected],
        "render_status": "PLAN_READY_FFMPEG_REQUIRED",
    }

