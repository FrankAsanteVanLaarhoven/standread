"""Global Player Intelligence Passport (14 Pydantic-validated categories) & dual-player comparison radar."""
from __future__ import annotations

from datetime import datetime, timezone

from .director import _estimate_valuation_band
from .evaluator import evaluate_player_position
from .passport import AvailabilityStatus, EvidenceStamp, PlayerPassport


def _canonical_passport_id(raw_id: str) -> str:
    if raw_id.startswith("sr-plr-"):
        return raw_id
    if raw_id.startswith("sr-"):
        return f"sr-plr-{raw_id[3:]}"
    return f"sr-plr-{raw_id}"


def _build_single_dossier(candidate: dict[str, object]) -> dict[str, object]:
    raw_id = str(candidate["player_id"])
    pid = _canonical_passport_id(raw_id)
    pos = str(candidate["position"])
    age = int(candidate["age"])
    minutes = int(candidate["minutes_played"])
    coverage = float(candidate["data_coverage"])
    league_code = str(candidate["league_code"])
    lsf = float(candidate.get("league_strength_factor", 1.0))
    raw_pct = {str(k): float(v) for k, v in candidate["raw_percentiles"].items()}  # type: ignore[union-attr]
    clips = tuple(str(x) for x in candidate.get("supporting_clip_ids", []))  # type: ignore[union-attr]

    ev = evaluate_player_position(
        player_id=raw_id,
        position=pos,
        raw_percentiles=raw_pct,
        minutes_played=minutes,
        data_coverage=coverage,
        league_strength_factor=lsf,
        possession_adjustment=float(candidate.get("possession_adjustment", 1.0)),
        opponent_adjustment=float(candidate.get("opponent_adjustment", 1.0)),
        supporting_clip_ids=clips,
    )
    band = _estimate_valuation_band(
        rating=ev.rating,
        uncertainty_half_width=ev.uncertainty_half_width,
        age=age,
        league_strength_factor=lsf,
    )
    mean_pct = sum(raw_pct.values()) / max(1, len(raw_pct))
    # Derive 6 clean normalized radar axes (0..100) directly from candidate attributes + sample reliability
    def _pick(keys: tuple[str, ...], fallback: float) -> float:
        vals = [raw_pct[k] for k in keys if k in raw_pct]
        return round(min(100.0, max(0.0, sum(vals) / len(vals) if vals else fallback)), 1)

    technical_score = _pick(("progressive_passing", "distribution", "passing", "passing_range", "press_resistance", "one_v_one", "finishing"), mean_pct)
    physical_score = _pick(("recovery", "recovery_speed", "acceleration", "work_rate", "aerial_ability", "aerial_control", "aerial", "hold_up_play"), mean_pct)
    defensive_score = _pick(("defensive_positioning", "tackling", "interceptions", "defensive_transitions", "defensive_tracking", "shot_stopping", "pressing"), mean_pct * 0.92)
    tactical_score = _pick(("positioning", "positional_discipline", "tempo_control", "spatial_awareness", "between_lines_movement", "movement", "sweeping"), mean_pct)
    attacking_score = _pick(("chance_creation", "creativity", "crossing", "overlapping_runs", "attacking_movement", "chance_conversion", "progression"), mean_pct * 0.90)
    consistency_score = round(min(100.0, max(20.0, coverage * 65.0 + min(35.0, (minutes / 2700.0) * 35.0))), 1)

    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    stamp = EvidenceStamp(
        source="standread-synthetic-lab-pool",
        observed_at=now_iso,
        confidence=round(min(1.0, max(0.2, coverage)), 2),
        processing_version=ev.formula_version,
        rights_scope="internal-synthetic-lab-only",
        data_class="SYNTHETIC",
    )
    passport = PlayerPassport(
        player_id=pid,
        identity={
            "name": str(candidate.get("name", raw_id)),
            "age": age,
            "preferredFoot": str(candidate["preferred_foot"]),
            "currentClub": str(candidate.get("club", "Synthetic Lab Club")),
            "leagueCode": league_code,
        },
        career=[
            {
                "season": "2026/27 (Synthetic Lab)",
                "club": str(candidate.get("club", "Synthetic Lab Club")),
                "leagueCode": league_code,
                "minutesPlayed": minutes,
                "leagueStrengthFactor": lsf,
            }
        ],
        primary_position=pos,  # type: ignore[arg-type]
        secondary_positions=[],
        technical={"score": technical_score, "formulaRating": ev.rating},
        physical={"score": physical_score, "minutesPlayed": float(minutes)},
        defensive={"score": defensive_score},
        tactical={"score": tactical_score, "tacticalFit": round(float(candidate.get("tactical_fit", 0.75)) * 100.0, 1)},
        attacking={"score": attacking_score},
        consistency={"score": consistency_score, "dataCoveragePct": round(coverage * 100.0, 1), "uncertaintyHalfWidth": ev.uncertainty_half_width},
        financial={
            "valuationType": "MODEL_DERIVED_ESTIMATE_NOT_OBSERVED_MARKET_FACT",
            "lowGbp": band["lowGbp"],
            "midGbp": band["midGbp"],
            "highGbp": band["highGbp"],
            "uncertaintySpreadPct": band["uncertaintySpreadPct"],
        },
        availability=AvailabilityStatus(
            status="available",
            expected_return_date=None,
            stamp=stamp,
        ),
        video_clip_ids=list(clips),
        recruitment={
            "compositeFit": round(float(candidate.get("tactical_fit", 0.75)), 2),
            "insufficientEvidence": ev.insufficient_evidence,
            "formulaContributions": ev.contributions,
        },
        evidence=stamp,
    )

    radar = {
        "Technical": technical_score,
        "Physical": physical_score,
        "Defensive": defensive_score,
        "Tactical": tactical_score,
        "Attacking": attacking_score,
        "Consistency": consistency_score,
    }
    return {
        "sourceId": raw_id,
        "passport": passport.model_dump(),
        "rating": ev.rating,
        "uncertaintyHalfWidth": ev.uncertainty_half_width,
        "insufficientEvidence": ev.insufficient_evidence,
        "radarAxes": radar,
        "valuationBand": band,
        "clinicalMedicalAccess": "QUARANTINED_HTTP_403",
    }


def build_player_dossier(
    *,
    candidates: list[dict[str, object]],
    player_id: str,
    compare_with: str | None = None,
) -> dict[str, object]:
    by_id = {str(c["player_id"]): c for c in candidates}
    if player_id not in by_id:
        raise KeyError(f"PLAYER_NOT_FOUND: {player_id}")
    primary = _build_single_dossier(by_id[player_id])

    comparison = None
    if compare_with:
        if compare_with not in by_id:
            raise KeyError(f"UNKNOWN_COMPARE_PLAYER: {compare_with}")
        other = _build_single_dossier(by_id[compare_with])
        axis_deltas = {
            axis: round(float(primary["radarAxes"][axis]) - float(other["radarAxes"][axis]), 1)  # type: ignore[index]
            for axis in primary["radarAxes"]  # type: ignore[union-attr]
        }
        comparison = {
            "other": other,
            "axisDeltas": axis_deltas,
            "ratingDelta": round(float(primary["rating"]) - float(other["rating"]), 2),
            "ageDelta": int(by_id[player_id]["age"]) - int(by_id[compare_with]["age"]),
            "valuationMidDeltaGbp": round(
                float(primary["valuationBand"]["midGbp"]) - float(other["valuationBand"]["midGbp"]), 0  # type: ignore[index]
            ),
        }

    catalog = [
        {
            "playerId": str(c["player_id"]),
            "name": str(c.get("name", c["player_id"])),
            "position": str(c["position"]),
            "leagueCode": str(c["league_code"]),
            "age": int(c["age"]),
        }
        for c in candidates
    ]

    return {
        "dataProvenance": "SYNTHETIC_LAB_FIXTURE",
        "passportCategoriesCount": 14,
        "clinicalMedicalAccess": "QUARANTINED_HTTP_403",
        "primary": primary,
        "comparison": comparison,
        "catalog": catalog,
        "notice": "14-category Pydantic-validated PlayerPassport over synthetic lab data. Clinical medical records remain strictly quarantined (HTTP 403).",
    }

