"""JSON stdin/stdout CLI wrapper for Standread video-event sync alignment & semantic action search."""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from services.vision.action_index import IndexedActionClip, build_clip_embedding, search_actions  # noqa: E402
from services.vision.sync_align import SyncAnchor, calibrate_video_event_sync  # noqa: E402


def _synthetic_catalog() -> list[IndexedActionClip]:
    raw = [
        ("clip-vis-01", "syn-fx-01", "sr-sc-cb-1", "K. Mensah-Addo", "CB", "progressive_pass", 412.0, True, True, False, ("progressive", "pass", "line-breaking", "build-up")),
        ("clip-vis-02", "syn-fx-01", "sr-sc-cb-1", "K. Mensah-Addo", "CB", "aerial_duel", 785.0, True, True, False, ("aerial", "duel", "defensive", "corner")),
        ("clip-vis-03", "syn-fx-01", "sr-sc-cb-1", "K. Mensah-Addo", "CB", "recovery_tackle", 1120.0, True, True, False, ("recovery", "tackle", "sprint")),
        ("clip-vis-04", "syn-fx-01", "sr-sc-cb-2", "M. Delgado", "CB", "progressive_pass", 1540.0, True, True, True, ("pass", "progressive", "turnover", "press")),
        ("clip-vis-05", "syn-fx-02", "sr-sc-dm-1", "A. Kone", "DM", "interception", 1890.0, True, True, False, ("interception", "press", "midfield")),
        ("clip-vis-06", "syn-fx-02", "sr-sc-w-1", "V. Santos", "WINGER", "dribble_carry", 2240.0, True, True, False, ("dribble", "carry", "cross")),
        ("clip-vis-07", "syn-fx-02", "sr-sc-st-1", "D. Eze", "STRIKER", "shot_finish", 2680.0, True, True, False, ("shot", "finish", "goal")),
        ("clip-vis-08", "syn-fx-03", "sr-sc-gk-1", "R. Oliveira", "GK", "save", 3010.0, True, True, False, ("save", "aerial", "shot")),
        # Deliberate unrighted clips to prove fail-closed rights filtering
        ("clip-unrighted-01", "syn-fx-99", "sr-sc-cb-1", "K. Mensah-Addo", "CB", "progressive_pass", 3310.0, False, False, False, ("progressive", "pass", "restricted")),
        ("clip-unrighted-02", "syn-fx-99", "sr-sc-st-1", "D. Eze", "STRIKER", "shot_finish", 3610.0, False, False, False, ("shot", "goal", "unlicensed")),
    ]
    return [
        IndexedActionClip(
            clip_id=cid,
            fixture_id=fx,
            player_id=pid,
            player_name=name,
            position=pos,
            action_type=atype,
            event_ts_s=ev_ts,
            video_ts_s=round(ev_ts * 1.00015 + 12.4, 3),
            duration_s=18.0,
            rights_granted=rg,
            derivative_trailer_allowed=dt,
            is_unsuccessful=uns,
            tags=tags,
            embedding=build_clip_embedding(atype, tags),
        )
        for cid, fx, pid, name, pos, atype, ev_ts, rg, dt, uns, tags in raw
    ]


def main() -> int:
    try:
        payload = json.load(sys.stdin)
    except Exception as exc:
        print(json.dumps({"error": "INVALID_JSON", "detail": str(exc)}))
        return 2

    query = str(payload.get("query", ""))
    action_type = str(payload["actionType"]) if payload.get("actionType") else None
    position = str(payload["position"]) if payload.get("position") else None
    include_limitations = bool(payload.get("includeLimitations", True))
    jitter_ms = float(payload.get("simulatedDriftMs", 180.0))

    clips = _synthetic_catalog()
    # Deterministic clock-drift + configurable jitter simulation
    anchors = [
        SyncAnchor(0.0, 12.4, "kickoff_1h"),
        SyncAnchor(2700.0, 2700.0 * 1.00015 + 12.4, "half_time"),
        SyncAnchor(5400.0, 5400.0 * 1.00015 + 12.4, "full_time"),
    ]
    ev_ts = [c.event_ts_s for c in clips]
    obs_vid_ts = [
        c.video_ts_s + math.sin(idx * 1.7) * (jitter_ms / 1000.0)
        for idx, c in enumerate(clips)
    ]

    sync = calibrate_video_event_sync(
        anchors=anchors,
        event_timestamps_s=ev_ts,
        observed_video_timestamps_s=obs_vid_ts,
    )
    search = search_actions(
        clips=clips,
        query_text=query,
        action_type=action_type,
        position=position,
        include_limitations=include_limitations,
        aligned_timestamps_s=sync["alignedVideoTimestampsS"],  # type: ignore[arg-type]
        sync_errors_ms=sync["syncErrorsMs"],  # type: ignore[arg-type]
    )

    print(json.dumps({
        "dataProvenance": "SYNTHETIC_LAB_FIXTURE",
        "syncTelemetry": {
            "driftPpm": sync["driftPpm"],
            "p50S": sync["p50S"],
            "p95S": sync["p95S"],
            "maxS": sync["maxS"],
            "passes1sP95Gate": sync["passes1sP95Gate"],
            "anchorCount": sync["anchorCount"],
            "eventCount": sync["eventCount"],
        },
        "rightsBlockedCount": search["rightsBlockedCount"],
        "results": search["results"],
        "notice": "Synthetic action index & simulated clock-drift calibration — unrighted clips are excluded fail-closed.",
    }))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

