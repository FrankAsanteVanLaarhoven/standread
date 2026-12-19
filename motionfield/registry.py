"""MotionField fail-closed dataset consent, provenance & licensing registry."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

ProvenanceTag = Literal["MEASURED_MOCAP", "INFERRED_VIDEO", "SYNTHETIC"]


@dataclass(frozen=True)
class MotionDatasetEntry:
    dataset_id: str
    provenance: ProvenanceTag
    commercial_animation_license: bool
    athlete_consent_recorded: bool
    source_ref: str
    split: Literal["train", "val", "test"]


def validate_dataset_for_training(entry: MotionDatasetEntry) -> None:
    if entry.provenance != "SYNTHETIC" and not entry.commercial_animation_license:
        raise PermissionError(f"LICENSE_REQUIRED: {entry.dataset_id} lacks commercial game-animation license")
    if entry.provenance == "MEASURED_MOCAP" and not entry.athlete_consent_recorded:
        raise PermissionError(f"CONSENT_REQUIRED: {entry.dataset_id} lacks signed athlete consent")
    if entry.provenance == "SYNTHETIC" and entry.split == "test":
        raise ValueError(f"EVAL_CONTAMINATION: synthetic dataset {entry.dataset_id} prohibited in ground-truth test split")

