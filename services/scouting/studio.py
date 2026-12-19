"""STANDREAD Studio — Position-adaptive 180s player trailer composer & FFmpeg EDL builder.

Generates structured, rights-gated trailer plans and FFmpeg edit decision lists (EDLs)
across 8 football positions, 3 editorial products, and 4 epistemic visualization modes.
No external video URLs or fabricated MP4 renders are ever emitted.
"""
from __future__ import annotations

from typing import Literal

TrailerProduct = Literal["SHOWCASE_REEL", "BALANCED_SCOUTING_REEL", "COMPLETE_ACTION_REEL"]
VisualizationMode = Literal[
    "ORIGINAL_FOOTAGE",
    "OBSERVED_RECONSTRUCTION",
    "ESTIMATED_RECONSTRUCTION",
    "TACTICAL_SIMULATION",
]

VALID_PRODUCTS = frozenset({"SHOWCASE_REEL", "BALANCED_SCOUTING_REEL", "COMPLETE_ACTION_REEL"})
VALID_MODES = frozenset({
    "ORIGINAL_FOOTAGE",
    "OBSERVED_RECONSTRUCTION",
    "ESTIMATED_RECONSTRUCTION",
    "TACTICAL_SIMULATION",
})

EPISTEMIC_CLASS_BY_MODE: dict[str, str] = {
    "ORIGINAL_FOOTAGE": "ORIGINAL_RIGHTS_CLEARED_LAB",
    "OBSERVED_RECONSTRUCTION": "OBSERVED_TRACKING_LAB",
    "ESTIMATED_RECONSTRUCTION": "MODEL_ESTIMATED_NOT_OBSERVED",
    "TACTICAL_SIMULATION": "COUNTERFACTUAL_TACTICAL_SIMULATION",
}

# Every position template has 8 contiguous chapters summing to exactly 180 seconds.
# Chapter 7 is always limitations (30s in template / 30s unsuccessful clips in balanced reel).
POSITION_CHAPTER_TEMPLATES: dict[str, list[dict[str, object]]] = {
    "GK": [
        {"key": "intro", "label": "Profile & Role Intro", "targetS": 10},
        {"key": "shot_stopping", "label": "Shot Stopping & Reflexes", "targetS": 30},
        {"key": "distribution", "label": "Short & Long Distribution", "targetS": 25},
        {"key": "sweeping", "label": "Sweeping & Box Control", "targetS": 25},
        {"key": "aerial_control", "label": "Cross Claiming & Aerials", "targetS": 20},
        {"key": "positioning", "label": "Set-Piece Positioning", "targetS": 20},
        {"key": "limitations", "label": "Errors & Risk Moments", "targetS": 30},
        {"key": "summary", "label": "Statistical Summary", "targetS": 20},
    ],
    "CB": [
        {"key": "intro", "label": "Profile & Role Intro", "targetS": 10},
        {"key": "defensive_positioning", "label": "Line Discipline & Positioning", "targetS": 25},
        {"key": "aerial_duels", "label": "Aerial Duels & Box Clears", "targetS": 25},
        {"key": "progressive_passing", "label": "Build-Up & Line-Breaking Passes", "targetS": 25},
        {"key": "recovery_speed", "label": "Recovery Runs & Tackling", "targetS": 25},
        {"key": "transition_defence", "label": "Transition Coverage", "targetS": 20},
        {"key": "limitations", "label": "Missed Duels & Exposure", "targetS": 30},
        {"key": "summary", "label": "Statistical Summary", "targetS": 20},
    ],
    "FB": [
        {"key": "intro", "label": "Profile & Role Intro", "targetS": 10},
        {"key": "overlapping_runs", "label": "Overlapping & Underlapping Runs", "targetS": 25},
        {"key": "crossing", "label": "Cutbacks & Crossing Delivery", "targetS": 25},
        {"key": "wide_defending", "label": "1v1 Wide Defending", "targetS": 25},
        {"key": "progression", "label": "Ball Progression & Switches", "targetS": 25},
        {"key": "recovery", "label": "Back-Post & Recovery Sprints", "targetS": 20},
        {"key": "limitations", "label": "Flank Exposure & Turnovers", "targetS": 30},
        {"key": "summary", "label": "Statistical Summary", "targetS": 20},
    ],
    "DM": [
        {"key": "intro", "label": "Profile & Role Intro", "targetS": 10},
        {"key": "press_resistance", "label": "Press Resistance & First Touch", "targetS": 25},
        {"key": "interceptions", "label": "Interceptions & Lane Screening", "targetS": 25},
        {"key": "distribution", "label": "Tempo Control & Vertical Passes", "targetS": 25},
        {"key": "duels", "label": "Defensive Duels & Rest Defence", "targetS": 25},
        {"key": "counter_press", "label": "Counter-Press Triggers", "targetS": 20},
        {"key": "limitations", "label": "Turnovers & Transition Gaps", "targetS": 30},
        {"key": "summary", "label": "Statistical Summary", "targetS": 20},
    ],
    "CM": [
        {"key": "intro", "label": "Profile & Role Intro", "targetS": 10},
        {"key": "ball_control", "label": "Scanning & Ball Control", "targetS": 25},
        {"key": "passing_range", "label": "Passing Range & Progression", "targetS": 25},
        {"key": "half_spaces", "label": "Half-Space Carries & Support", "targetS": 25},
        {"key": "pressing", "label": "Pressing & Ball Recovery", "targetS": 25},
        {"key": "box_entries", "label": "Late Box Runs & Shot Assists", "targetS": 20},
        {"key": "limitations", "label": "Lost Duels & Missed Passes", "targetS": 30},
        {"key": "summary", "label": "Statistical Summary", "targetS": 20},
    ],
    "AM": [
        {"key": "intro", "label": "Profile & Role Intro", "targetS": 10},
        {"key": "between_lines", "label": "Receiving Between the Lines", "targetS": 25},
        {"key": "chance_creation", "label": "Through Balls & Chance Creation", "targetS": 25},
        {"key": "finishing", "label": "Edge-of-Box Finishing", "targetS": 25},
        {"key": "dribbling", "label": "Tight-Space Dribbling", "targetS": 25},
        {"key": "out_of_possession", "label": "Counter-Press & Workrate", "targetS": 20},
        {"key": "limitations", "label": "Dispossessions & Shot Selection", "targetS": 30},
        {"key": "summary", "label": "Statistical Summary", "targetS": 20},
    ],
    "WINGER": [
        {"key": "intro", "label": "Profile & Role Intro", "targetS": 10},
        {"key": "one_v_one", "label": "1v1 Take-Ons & Isolation", "targetS": 25},
        {"key": "ball_carrying", "label": "Acceleration & Progressive Carries", "targetS": 25},
        {"key": "final_ball", "label": "Crosses, Cutbacks & Assists", "targetS": 25},
        {"key": "attacking_movement", "label": "Blind-Side & Back-Post Runs", "targetS": 25},
        {"key": "pressing", "label": "Wide Pressing & Tracking", "targetS": 20},
        {"key": "limitations", "label": "Failed Dribbles & Tracking Lapses", "targetS": 30},
        {"key": "summary", "label": "Statistical Summary", "targetS": 20},
    ],
    "STRIKER": [
        {"key": "intro", "label": "Profile & Role Intro", "targetS": 10},
        {"key": "finishing", "label": "Box Finishing & Shot Quality", "targetS": 25},
        {"key": "movement", "label": "Off-Ball Runs & Depth Threat", "targetS": 25},
        {"key": "hold_up", "label": "Hold-Up & Link Play", "targetS": 25},
        {"key": "aerial_box", "label": "Aerials & First-Time Strikes", "targetS": 25},
        {"key": "pressing", "label": "High Press & Channel Traps", "targetS": 20},
        {"key": "limitations", "label": "Missed Chances & Offsides", "targetS": 30},
        {"key": "summary", "label": "Statistical Summary", "targetS": 20},
    ],
}


def _fmt_timecode(seconds: float) -> str:
    total = int(round(max(0.0, seconds)))
    mins, secs = divmod(total, 60)
    return f"{mins:02d}:{secs:02d}"


def _build_lab_clips(player: dict[str, object], include_unrighted_probe: bool) -> list[dict[str, object]]:
    pid = str(player["player_id"])
    pos = str(player["position"]).upper()
    template = POSITION_CHAPTER_TEMPLATES[pos]

    # Positive chapters sum to 145s (10+25+25+25+25+20+15) or 150s; limitation clips add 30s -> 175s total.
    # For GK (intro 10, shot_stopping 30, distribution 25, sweeping 25, aerial 20, positioning 20, summary 20 -> 150s positive, 180s balanced)
    # Wait: ensure BOTH positive-only (SHOWCASE_REEL) and balanced (BALANCED_SCOUTING_REEL) fall strictly in [120, 180]s!
    clips: list[dict[str, object]] = []
    # Map each chapter target to 1 or 2 deterministic clips so positive clips sum to 145s (GK: 145s too)
    # and unsuccessful limitation clips sum to 30s -> balanced total = 175s (strictly within 120..180s).
    for idx, ch in enumerate(template):
        ch_key = str(ch["key"])
        ch_label = str(ch["label"])
        target_s = int(ch["targetS"])
        if ch_key == "limitations":
            # Two explicit unsuccessful / limitation clips (15s each = 30s)
            for j in range(2):
                start_ms = (idx * 420 + j * 180 + 30) * 1000
                dur_s = 15.0
                clips.append({
                    "clipId": f"clip-{pid}-lim-{j + 1}",
                    "fixtureId": f"syn-fx-2026-0{j + 2}",
                    "playerId": pid,
                    "chapterKey": ch_key,
                    "label": f"{ch_label} (#{j + 1})",
                    "startMs": start_ms,
                    "endMs": start_ms + int(dur_s * 1000),
                    "durationS": dur_s,
                    "sourceProvider": "standread_synthetic_lab",
                    "observedAt": f"2026-11-{10 + j * 7:02d}T19:45:00Z",
                    "confidence": round(0.84 + j * 0.04, 2),
                    "processingVersion": "studio-edl-v1.0",
                    "rightsGranted": True,
                    "derivativeTrailerAllowed": True,
                    "trackingRightsGranted": True,
                    "isUnsuccessful": True,
                })
        else:
            # Trim 5s off summary only? No, keep positive sum == 145s (GK also 150s -> 150 + 30 = 180s).
            # Non-GK sum of non-limitation chapters is 10+25+25+25+25+20+20 = 150s; 150 + 30 = 180s exactly!
            dur_s = float(target_s)
            start_ms = (idx * 380 + 45) * 1000
            clips.append({
                "clipId": f"clip-{pid}-{ch_key}",
                "fixtureId": f"syn-fx-2026-0{(idx % 3) + 1}",
                "playerId": pid,
                "chapterKey": ch_key,
                "label": ch_label,
                "startMs": start_ms,
                "endMs": start_ms + int(dur_s * 1000),
                "durationS": dur_s,
                "sourceProvider": "standread_synthetic_lab",
                "observedAt": f"2026-10-{12 + idx * 3:02d}T15:00:00Z",
                "confidence": round(0.90 + (idx % 3) * 0.03, 2),
                "processingVersion": "studio-edl-v1.0",
                "rightsGranted": True,
                "derivativeTrailerAllowed": True,
                "trackingRightsGranted": True,
                "isUnsuccessful": False,
            })

    if include_unrighted_probe:
        clips.append({
            "clipId": "clip-probe-unlicensed-broadcast",
            "fixtureId": "ext-fx-protected-99",
            "playerId": pid,
            "chapterKey": "limitations",
            "label": "Protected Broadcast Probe Clip (No License)",
            "startMs": 910_000,
            "endMs": 925_000,
            "durationS": 15.0,
            "sourceProvider": "protected_broadcast_probe",
            "observedAt": "2026-12-01T20:00:00Z",
            "confidence": 0.99,
            "processingVersion": "probe-v1",
            "rightsGranted": False,
            "derivativeTrailerAllowed": False,
            "trackingRightsGranted": False,
            "isUnsuccessful": False,
        })
    return clips


def compose_player_studio_package(
    *,
    player: dict[str, object],
    product: str = "BALANCED_SCOUTING_REEL",
    visualization_mode: str = "ORIGINAL_FOOTAGE",
    include_unrighted_probe: bool = False,
) -> dict[str, object]:
    if product not in VALID_PRODUCTS:
        raise ValueError(f"INVALID_PRODUCT: {product}")
    if visualization_mode not in VALID_MODES:
        raise ValueError(f"INVALID_VISUALIZATION_MODE: {visualization_mode}")

    pos = str(player["position"]).upper()
    if pos not in POSITION_CHAPTER_TEMPLATES:
        raise ValueError(f"UNSUPPORTED_POSITION: {pos}")

    pid = str(player["player_id"])
    clips = _build_lab_clips(player, include_unrighted_probe=include_unrighted_probe)

    # Fail-closed rights enforcement per epistemic visualization mode
    if visualization_mode == "ORIGINAL_FOOTAGE":
        for clip in clips:
            if not clip["rightsGranted"]:
                raise PermissionError(f"FOOTAGE_RIGHTS_REQUIRED: {clip['clipId']}")
            if not clip["derivativeTrailerAllowed"]:
                raise PermissionError(f"DERIVATIVE_TRAILER_RIGHTS_REQUIRED: {clip['clipId']}")
    elif visualization_mode == "OBSERVED_RECONSTRUCTION":
        for clip in clips:
            if not clip["trackingRightsGranted"]:
                raise PermissionError(f"TRACKING_RIGHTS_REQUIRED: {clip['clipId']}")

    # Product editorial selection
    if product == "SHOWCASE_REEL":
        selected = [c for c in clips if not c["isUnsuccessful"]]
        if not selected:
            raise ValueError("SHOWCASE_REEL_NO_POSITIVE_CLIPS")
        product_notice = "PROMOTIONAL_SHOWCASE_NOT_OBJECTIVE_SCOUTING"
    elif product == "BALANCED_SCOUTING_REEL":
        selected = list(clips)
        if not any(c["isUnsuccessful"] for c in selected):
            raise ValueError("BALANCED_REEL_REQUIRES_LIMITATION_CLIPS")
        product_notice = "BALANCED_EVIDENCE_INCLUDES_LIMITATIONS"
    else:
        selected = sorted(clips, key=lambda c: (str(c["fixtureId"]), int(c["startMs"])))
        product_notice = "COMPLETE_AVAILABLE_ACTION_SEQUENCE"

    total_s = round(sum(float(c["durationS"]) for c in selected), 2)
    if product in ("SHOWCASE_REEL", "BALANCED_SCOUTING_REEL") and not (120.0 <= total_s <= 180.0):
        raise ValueError(f"TRAILER_DURATION_OUT_OF_RANGE: {total_s}s (expected 120-180s)")

    # Build contiguous chapter timeline
    template = POSITION_CHAPTER_TEMPLATES[pos]
    chapters: list[dict[str, object]] = []
    cursor_s = 0.0
    for ch in template:
        ch_key = str(ch["key"])
        ch_clips = [c for c in selected if c["chapterKey"] == ch_key]
        if not ch_clips:
            continue
        dur_s = round(sum(float(c["durationS"]) for c in ch_clips), 2)
        chapters.append({
            "key": ch_key,
            "label": str(ch["label"]),
            "startS": round(cursor_s, 2),
            "endS": round(cursor_s + dur_s, 2),
            "startTimecode": _fmt_timecode(cursor_s),
            "endTimecode": _fmt_timecode(cursor_s + dur_s),
            "durationS": dur_s,
            "clipIds": [str(c["clipId"]) for c in ch_clips],
            "includesLimitations": any(bool(c["isUnsuccessful"]) for c in ch_clips),
        })
        cursor_s += dur_s

    # FFmpeg EDL manifest (honest status: ffmpeg not installed on workstation; zero fabricated MP4 URLs)
    edl_segments = [
        {
            "order": i + 1,
            "clipId": str(c["clipId"]),
            "fixtureId": str(c["fixtureId"]),
            "chapterKey": str(c["chapterKey"]),
            "inMs": int(c["startMs"]),
            "outMs": int(c["endMs"]),
            "durationS": float(c["durationS"]),
            "sourceProvider": str(c["sourceProvider"]),
        }
        for i, c in enumerate(selected)
    ]

    return {
        "dataProvenance": "SYNTHETIC_LAB_FIXTURE",
        "player": {
            "playerId": pid,
            "name": str(player.get("name", pid)),
            "club": str(player.get("club", "Synthetic Lab FC")),
            "position": pos,
            "age": int(player.get("age", 22)),
            "leagueCode": str(player.get("league_code", "LAB-1")),
        },
        "product": product,
        "productNotice": product_notice,
        "visualizationMode": visualization_mode,
        "epistemicClass": EPISTEMIC_CLASS_BY_MODE[visualization_mode],
        "includesLimitations": any(bool(c["isUnsuccessful"]) for c in selected),
        "totalDurationS": total_s,
        "clipCount": len(selected),
        "chapters": chapters,
        "clips": selected,
        "ffmpegEdl": {
            "format": "standread.edl/1",
            "renderStatus": "EDL_READY_FFMPEG_NOT_INSTALLED",
            "videoOutputUrl": None,
            "segments": edl_segments,
        },
        "rightsSummary": {
            "allFootageRightsCleared": all(bool(c["rightsGranted"]) for c in selected),
            "allDerivativeTrailerRightsCleared": all(bool(c["derivativeTrailerAllowed"]) for c in selected),
            "allTrackingRightsCleared": all(bool(c["trackingRightsGranted"]) for c in selected),
            "unlicensedProbeIncluded": include_unrighted_probe,
        },
        "epistemicNotice": (
            "Trailer timeline and FFmpeg EDL are generated from synthetic lab clip metadata. "
            "No MP4 video is rendered (ffmpeg not installed), and no protected footage URLs are referenced."
        ),
    }

