"""Global Player Intelligence Passport (14 categories) + quarantined medical domain."""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

DataClass = Literal["OBSERVED", "DERIVED", "MODELLED", "HYPOTHESIS", "SYNTHETIC"]
LawfulBasis = Literal["explicit-consent", "club-medical-duty"]


class EvidenceStamp(BaseModel):
    source: str = Field(min_length=1)
    observed_at: str = Field(min_length=1)
    confidence: float = Field(ge=0.0, le=1.0)
    processing_version: str = Field(min_length=1)
    rights_scope: str = Field(min_length=1)
    data_class: DataClass


class AvailabilityStatus(BaseModel):
    """Public/non-clinical availability ONLY. Never carries clinical diagnoses."""
    status: Literal["available", "injured_public", "suspended", "ineligible", "unknown"]
    expected_return_date: str | None = None
    stamp: EvidenceStamp


class PlayerPassport(BaseModel):
    player_id: str = Field(pattern=r"^sr-plr-[a-zA-Z0-9_-]+$")
    # 1. Identity
    identity: dict[str, object]
    # 2. Career
    career: list[dict[str, object]] = Field(default_factory=list)
    # 3. Position
    primary_position: Literal["GK", "CB", "FB", "DM", "CM", "AM", "WINGER", "STRIKER"]
    secondary_positions: list[Literal["GK", "CB", "FB", "DM", "CM", "AM", "WINGER", "STRIKER"]] = Field(default_factory=list)
    # 4-10. Domain profiles (each traceable to evidence)
    technical: dict[str, float] = Field(default_factory=dict)
    physical: dict[str, float] = Field(default_factory=dict)
    defensive: dict[str, float] = Field(default_factory=dict)
    tactical: dict[str, float] = Field(default_factory=dict)
    attacking: dict[str, float] = Field(default_factory=dict)
    consistency: dict[str, float] = Field(default_factory=dict)
    financial: dict[str, object] = Field(default_factory=dict)
    # 11. Availability (non-clinical)
    availability: AvailabilityStatus
    # 12. Video refs (licensed clip IDs only)
    video_clip_ids: list[str] = Field(default_factory=list)
    # 13. Recruitment summary
    recruitment: dict[str, object] = Field(default_factory=dict)
    # 14. Evidence envelope
    evidence: EvidenceStamp


class RestrictedMedicalRecord(BaseModel):
    """Quarantined clinical medical domain — separate storage, access, and audit trail."""
    player_id: str = Field(pattern=r"^sr-plr-[a-zA-Z0-9_-]+$")
    clinical_summary: str
    restricted_notes: str
    recorded_at: str


def authorize_medical_access(
    record: RestrictedMedicalRecord,
    *,
    lawful_basis: str | None,
    actor_role: str | None,
    audit_actor_id: str | None,
) -> dict[str, object]:
    """Fail-closed gate for confidential clinical medical records."""
    if lawful_basis not in ("explicit-consent", "club-medical-duty"):
        raise PermissionError("MEDICAL_LAWFUL_BASIS_REQUIRED")
    if actor_role != "club-medical-officer":
        raise PermissionError("MEDICAL_ROLE_RESTRICTED")
    if not audit_actor_id or not audit_actor_id.strip():
        raise PermissionError("MEDICAL_AUDIT_ACTOR_REQUIRED")
    return {
        "record": record,
        "audit": {
            "actor_id": audit_actor_id.strip(),
            "role": actor_role,
            "lawful_basis": lawful_basis,
            "player_id": record.player_id,
        },
    }

