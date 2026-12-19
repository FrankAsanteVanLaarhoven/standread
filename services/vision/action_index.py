"""Deterministic semantic football action index & fail-closed rights-aware retrieval."""
from __future__ import annotations

import re
from dataclasses import dataclass

import numpy as np

ACTION_VOCAB: tuple[str, ...] = (
    "pass",
    "progressive",
    "through",
    "cross",
    "shot",
    "finish",
    "goal",
    "dribble",
    "carry",
    "tackle",
    "interception",
    "press",
    "aerial",
    "duel",
    "save",
    "recovery",
)

DIM = len(ACTION_VOCAB)


@dataclass(frozen=True)
class IndexedActionClip:
    clip_id: str
    fixture_id: str
    player_id: str
    player_name: str
    position: str
    action_type: str
    event_ts_s: float
    video_ts_s: float
    duration_s: float
    rights_granted: bool
    derivative_trailer_allowed: bool
    is_unsuccessful: bool
    tags: tuple[str, ...]
    embedding: tuple[float, ...]


def encode_tactical_query(query_text: str, action_type: str | None = None) -> np.ndarray:
    tokens = re.findall(r"[a-z0-9]+", query_text.lower())
    if action_type:
        tokens.extend(re.findall(r"[a-z0-9]+", action_type.lower()))
    vec = np.zeros(DIM, dtype=float)
    for i, term in enumerate(ACTION_VOCAB):
        for tok in tokens:
            if tok == term:
                vec[i] += 2.0
            elif len(tok) >= 3 and len(term) >= 3 and (term.startswith(tok) or tok.startswith(term)):
                vec[i] += 1.0
    norm = float(np.linalg.norm(vec))
    if norm <= 1e-9:
        # Uniform fallback so empty queries still rank consistently
        return np.ones(DIM, dtype=float) / np.sqrt(DIM)
    return vec / norm


def build_clip_embedding(action_type: str, tags: tuple[str, ...]) -> tuple[float, ...]:
    text = f"{action_type} {' '.join(tags)}"
    vec = encode_tactical_query(text)
    return tuple(round(float(x), 6) for x in vec)


def search_actions(
    *,
    clips: list[IndexedActionClip],
    query_text: str,
    action_type: str | None = None,
    position: str | None = None,
    include_limitations: bool = True,
    aligned_timestamps_s: list[float] | None = None,
    sync_errors_ms: list[float] | None = None,
) -> dict[str, object]:
    if aligned_timestamps_s is not None and len(aligned_timestamps_s) != len(clips):
        raise ValueError("LENGTH_MISMATCH: aligned_timestamps_s must match len(clips)")
    if sync_errors_ms is not None and len(sync_errors_ms) != len(clips):
        raise ValueError("LENGTH_MISMATCH: sync_errors_ms must match len(clips)")

    q_vec = encode_tactical_query(query_text, action_type)
    results: list[dict[str, object]] = []
    rights_blocked_count = 0

    for idx, clip in enumerate(clips):
        if position and clip.position.upper() != position.upper():
            continue
        if action_type and clip.action_type.lower() != action_type.lower():
            continue
        if not include_limitations and clip.is_unsuccessful:
            continue
        # Fail closed on any clip lacking broadcast/footage rights.
        if not clip.rights_granted:
            rights_blocked_count += 1
            continue

        c_vec = np.array(clip.embedding, dtype=float)
        denom = max(1e-9, float(np.linalg.norm(c_vec)) * float(np.linalg.norm(q_vec)))
        sim = float(np.dot(q_vec, c_vec) / denom)
        aligned_ts = aligned_timestamps_s[idx] if aligned_timestamps_s and idx < len(aligned_timestamps_s) else clip.video_ts_s
        err_ms = sync_errors_ms[idx] if sync_errors_ms and idx < len(sync_errors_ms) else 0.0

        results.append({
            "clipId": clip.clip_id,
            "fixtureId": clip.fixture_id,
            "playerId": clip.player_id,
            "playerName": clip.player_name,
            "position": clip.position,
            "actionType": clip.action_type,
            "eventTsS": clip.event_ts_s,
            "videoTsS": aligned_ts,
            "syncErrorMs": err_ms,
            "durationS": clip.duration_s,
            "rightsGranted": True,
            "derivativeTrailerAllowed": clip.derivative_trailer_allowed,
            "isUnsuccessful": clip.is_unsuccessful,
            "tags": list(clip.tags),
            "similarityScore": round(sim, 4),
            "visualizationMode": "ORIGINAL_FOOTAGE",
        })

    results.sort(key=lambda r: float(r["similarityScore"]), reverse=True)
    return {
        "query": query_text,
        "rightsBlockedCount": rights_blocked_count,
        "results": results,
    }

