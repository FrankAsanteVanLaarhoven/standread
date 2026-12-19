"""JSON stdin/stdout CLI wrapper for Standread formula-traced scouting evaluator and shortlist ranker."""
from __future__ import annotations

import json
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from services.scouting.evaluator import FORMULA_VERSION, evaluate_player_position  # noqa: E402
from services.scouting.recruitment import CandidateRecord, RecruitmentQuery, shortlist_candidates  # noqa: E402


def main() -> int:
    try:
        payload = json.load(sys.stdin)
    except Exception as exc:
        print(json.dumps({"error": "INVALID_JSON", "detail": str(exc)}))
        return 2

    try:
        q = payload["query"]
        query = RecruitmentQuery(
            position=str(q["position"]),
            preferred_foot=(str(q["preferred_foot"]) if q.get("preferred_foot") else None),
            age_min=int(q.get("age_min", 16)),
            age_max=int(q.get("age_max", 40)),
            max_value_gbp=(float(q["max_value_gbp"]) if q.get("max_value_gbp") is not None else None),
            require_sufficient_evidence=bool(q.get("require_sufficient_evidence", False)),
        )
        candidates_raw = payload["candidates"]
    except Exception as exc:
        print(json.dumps({"error": "INVALID_PAYLOAD", "detail": str(exc)}))
        return 2

    records: list[CandidateRecord] = []
    eval_by_id: dict[str, dict[str, object]] = {}
    meta_by_id: dict[str, dict[str, object]] = {}
    excluded: list[dict[str, object]] = []

    for c in candidates_raw:
        pid = str(c["player_id"])
        pos = str(c["position"])
        if pos != query.position:
            continue
        try:
            ev = evaluate_player_position(
                player_id=pid,
                position=pos,
                raw_percentiles={str(k): float(v) for k, v in c["raw_percentiles"].items()},
                minutes_played=int(c["minutes_played"]),
                data_coverage=float(c["data_coverage"]),
                league_strength_factor=float(c.get("league_strength_factor", 1.0)),
                possession_adjustment=float(c.get("possession_adjustment", 1.0)),
                opponent_adjustment=float(c.get("opponent_adjustment", 1.0)),
                supporting_clip_ids=tuple(str(cid) for cid in c.get("supporting_clip_ids", [])),
            )
        except ValueError as exc:
            print(json.dumps({"error": "INVALID_CANDIDATE", "playerId": pid, "detail": str(exc)}))
            return 2

        records.append(CandidateRecord(
            player_id=pid,
            position=pos,
            preferred_foot=str(c["preferred_foot"]),
            age=int(c["age"]),
            estimated_value_gbp=float(c["estimated_value_gbp"]),
            league_code=str(c["league_code"]),
            evaluation=ev,
            tactical_fit=float(c.get("tactical_fit", 0.7)),
        ))
        eval_by_id[pid] = {
            "contributions": ev.contributions,
            "league_strength_factor": ev.league_strength_factor,
            "minutes_played": int(c["minutes_played"]),
            "data_coverage": float(c["data_coverage"]),
        }
        meta_by_id[pid] = {
            "name": str(c.get("name", pid)),
            "preferred_foot": str(c["preferred_foot"]),
            "club": str(c.get("club", "Synthetic Lab Club")),
            "possession_adjustment": float(c.get("possession_adjustment", 1.0)),
            "opponent_adjustment": float(c.get("opponent_adjustment", 1.0)),
        }

        reasons: list[str] = []
        if query.preferred_foot and str(c["preferred_foot"]).lower() != query.preferred_foot.lower():
            reasons.append("PREFERRED_FOOT_MISMATCH")
        if not (query.age_min <= int(c["age"]) <= query.age_max):
            reasons.append("AGE_OUT_OF_RANGE")
        if query.max_value_gbp is not None and float(c["estimated_value_gbp"]) > query.max_value_gbp:
            reasons.append("VALUE_ABOVE_BUDGET")
        if query.require_sufficient_evidence and ev.insufficient_evidence:
            reasons.append("INSUFFICIENT_EVIDENCE")
        if reasons:
            excluded.append({
                "playerId": pid,
                "name": meta_by_id[pid]["name"],
                "leagueCode": str(c["league_code"]),
                "insufficientEvidence": ev.insufficient_evidence,
                "reasons": reasons,
            })

    ranked_raw = shortlist_candidates(records, query)
    ranked = []
    for r in ranked_raw:
        pid = str(r["player_id"])
        ev_info = eval_by_id[pid]
        meta = meta_by_id[pid]
        ranked.append({
            "playerId": pid,
            "name": meta["name"],
            "club": meta["club"],
            "position": query.position,
            "preferredFoot": meta["preferred_foot"],
            "leagueCode": r["league_code"],
            "age": r["age"],
            "estimatedValueGbp": r["estimated_value_gbp"],
            "rating": r["rating"],
            "uncertaintyHalfWidth": r["uncertainty_half_width"],
            "insufficientEvidence": r["insufficient_evidence"],
            "tacticalFit": r["tactical_fit"],
            "compositeScore": r["composite_score"],
            "formulaVersion": r["formula_version"],
            "leagueStrengthFactor": ev_info["league_strength_factor"],
            "minutesPlayed": ev_info["minutes_played"],
            "dataCoverage": ev_info["data_coverage"],
            "contributions": ev_info["contributions"],
            "supportingClipIds": r["supporting_clip_ids"],
        })

    print(json.dumps({
        "formulaVersion": FORMULA_VERSION,
        "position": query.position,
        "totalEvaluated": len(records),
        "ranked": ranked,
        "excluded": excluded,
    }))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

