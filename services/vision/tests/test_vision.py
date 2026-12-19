import pytest

from services.vision.action_index import IndexedActionClip, build_clip_embedding, search_actions
from services.vision.sync_align import SyncAnchor, calibrate_video_event_sync


def test_sync_calibration_passes_under_1s_p95_and_rejects_high_jitter():
    anchors = [
        SyncAnchor(0.0, 10.0, "kickoff"),
        SyncAnchor(2700.0, 2710.405, "halftime"),
        SyncAnchor(5400.0, 5410.810, "fulltime"),
    ]
    ev_ts = [300.0, 900.0, 1500.0, 2100.0, 3200.0, 4100.0]
    good_vid = [t * 1.00015 + 10.0 + ((-1) ** i) * 0.18 for i, t in enumerate(ev_ts)]
    ok = calibrate_video_event_sync(anchors=anchors, event_timestamps_s=ev_ts, observed_video_timestamps_s=good_vid)
    assert ok["passes1sP95Gate"] is True
    assert ok["p95S"] <= 1.0

    # Negative control: jitter > 1.0s p95 fails gate
    bad_vid = [t * 1.00015 + 10.0 + ((-1) ** i) * 1.85 for i, t in enumerate(ev_ts)]
    bad = calibrate_video_event_sync(anchors=anchors, event_timestamps_s=ev_ts, observed_video_timestamps_s=bad_vid)
    assert bad["passes1sP95Gate"] is False
    assert bad["p95S"] > 1.0

    with pytest.raises(ValueError, match="INSUFFICIENT_SYNC_ANCHORS"):
        calibrate_video_event_sync(anchors=[anchors[0]], event_timestamps_s=ev_ts, observed_video_timestamps_s=good_vid)


def test_semantic_action_search_ranks_matches_and_blocks_unrighted_clips():
    clips = [
        IndexedActionClip("c1", "fx1", "p1", "CB One", "CB", "progressive_pass", 100.0, 110.0, 12.0, True, True, False, ("progressive", "pass"), build_clip_embedding("progressive_pass", ("progressive", "pass"))),
        IndexedActionClip("c2", "fx1", "p2", "GK One", "GK", "save", 200.0, 210.0, 10.0, True, True, False, ("save", "shot"), build_clip_embedding("save", ("save", "shot"))),
        IndexedActionClip("c3", "fx2", "p1", "CB One", "CB", "progressive_pass", 300.0, 310.0, 12.0, False, False, False, ("progressive", "pass"), build_clip_embedding("progressive_pass", ("progressive", "pass"))),
    ]
    res = search_actions(clips=clips, query_text="progressive pass")
    assert res["rightsBlockedCount"] == 1
    ids = [r["clipId"] for r in res["results"]]
    assert "c3" not in ids, "Unrighted clip MUST NEVER be returned"
    assert ids[0] == "c1"


def test_tokenizer_rejects_short_prefix_collisions_and_bad_lengths_and_nan():
    import math
    from services.vision.action_index import encode_tactical_query

    v_stop = encode_tactical_query("a in")
    # Uniform fallback means all entries equal 1/sqrt(16) = 0.25 (no spurious aerial/interception hits)
    assert all(abs(float(x) - 0.25) < 1e-6 for x in v_stop)

    clips = [
        IndexedActionClip("c1", "fx1", "p1", "CB One", "CB", "pass", 100.0, 110.0, 12.0, True, True, False, ("pass",), build_clip_embedding("pass", ("pass",))),
        IndexedActionClip("c2", "fx1", "p2", "GK One", "GK", "save", 200.0, 210.0, 10.0, True, True, False, ("save",), build_clip_embedding("save", ("save",))),
    ]
    with pytest.raises(ValueError, match="LENGTH_MISMATCH"):
        search_actions(clips=clips, query_text="pass", aligned_timestamps_s=[110.0])

    with pytest.raises(ValueError, match="NON_FINITE"):
        calibrate_video_event_sync(
            anchors=[SyncAnchor(math.nan, 10.0, "bad"), SyncAnchor(100.0, 110.0, "ok")],
            event_timestamps_s=[10.0],
            observed_video_timestamps_s=[20.0],
        )

