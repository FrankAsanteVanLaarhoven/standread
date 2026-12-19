"""Linear offset + clock-drift video-event synchronization calibration and KPI gate."""
from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np


@dataclass(frozen=True)
class SyncAnchor:
    event_ts_s: float
    video_ts_s: float
    label: str


def calibrate_video_event_sync(
    *,
    anchors: list[SyncAnchor],
    event_timestamps_s: list[float],
    observed_video_timestamps_s: list[float],
) -> dict[str, object]:
    if len(anchors) < 2:
        raise ValueError("INSUFFICIENT_SYNC_ANCHORS: at least 2 monotonic anchors are required")
    if len(event_timestamps_s) != len(observed_video_timestamps_s) or len(event_timestamps_s) == 0:
        raise ValueError("INVALID_SYNC_SERIES: event and video timestamp lengths must match and be non-empty")

    # Validate finite values before monotonicity check (NaN/Inf bypass <= comparisons)
    for a in anchors:
        if not (math.isfinite(a.event_ts_s) and math.isfinite(a.video_ts_s)):
            raise ValueError("NON_FINITE_SYNC_ANCHOR")
    for val in event_timestamps_s:
        if not math.isfinite(val):
            raise ValueError("NON_FINITE_EVENT_TIMESTAMP")
    for val in observed_video_timestamps_s:
        if not math.isfinite(val):
            raise ValueError("NON_FINITE_VIDEO_TIMESTAMP")

    # Enforce strict monotonic anchor ordering
    for i in range(1, len(anchors)):
        if anchors[i].event_ts_s <= anchors[i - 1].event_ts_s or anchors[i].video_ts_s <= anchors[i - 1].video_ts_s:
            raise ValueError("NON_MONOTONIC_SYNC_ANCHORS")

    ax = np.array([a.event_ts_s for a in anchors], dtype=float)
    ay = np.array([a.video_ts_s for a in anchors], dtype=float)
    alpha, beta = np.polyfit(ax, ay, 1)

    ev_arr = np.array(event_timestamps_s, dtype=float)
    vid_arr = np.array(observed_video_timestamps_s, dtype=float)
    predicted_vid = alpha * ev_arr + beta
    abs_err = np.abs(predicted_vid - vid_arr)

    p50_s = float(np.percentile(abs_err, 50))
    p95_s = float(np.percentile(abs_err, 95))
    max_s = float(np.max(abs_err))
    drift_ppm = (float(alpha) - 1.0) * 1_000_000.0

    return {
        "alpha": round(float(alpha), 8),
        "betaS": round(float(beta), 4),
        "driftPpm": round(drift_ppm, 2),
        "anchorCount": len(anchors),
        "eventCount": len(event_timestamps_s),
        "p50S": round(p50_s, 4),
        "p95S": round(p95_s, 4),
        "maxS": round(max_s, 4),
        "passes1sP95Gate": bool(p95_s <= 1.0),
        "alignedVideoTimestampsS": [round(float(x), 3) for x in predicted_vid],
        "syncErrorsMs": [round(float(e * 1000.0), 1) for e in abs_err],
    }

