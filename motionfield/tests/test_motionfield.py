import pytest
import torch

from motionfield.evaluation.contact_metrics import (
    foot_to_ball_contact_errors_cm,
    planted_foot_skate_cm_per_frame,
)
from motionfield.registry import MotionDatasetEntry, validate_dataset_for_training


def test_registry_fails_closed_on_missing_license_consent_and_synthetic_test():
    with pytest.raises(PermissionError, match="LICENSE_REQUIRED"):
        validate_dataset_for_training(MotionDatasetEntry("broadcast-clip", "INFERRED_VIDEO", False, False, "src", "train"))
    with pytest.raises(PermissionError, match="CONSENT_REQUIRED"):
        validate_dataset_for_training(MotionDatasetEntry("mocap-1", "MEASURED_MOCAP", True, False, "src", "train"))
    with pytest.raises(ValueError, match="EVAL_CONTAMINATION"):
        validate_dataset_for_training(MotionDatasetEntry("syn-1", "SYNTHETIC", False, False, "src", "test"))
    validate_dataset_for_training(MotionDatasetEntry("mocap-ok", "MEASURED_MOCAP", True, True, "signed-2026", "train"))


def test_contact_metrics_pass_and_fail_detection():
    foot = torch.tensor([[0.0, 0.11, 0.0], [0.0, 0.12, 0.0], [0.0, 0.10, 0.0]])
    ball = torch.tensor([[0.0, 0.0, 0.0], [0.0, 0.0, 0.0], [0.0, 0.0, 0.0]])
    ok = foot_to_ball_contact_errors_cm(foot, ball)
    assert ok["p95_cm"] <= 5.0 and ok["passes_5cm_gate"] == 1.0

    bad_foot = foot + torch.tensor([0.15, 0.0, 0.0])
    bad = foot_to_ball_contact_errors_cm(bad_foot, ball)
    assert bad["p95_cm"] > 5.0 and bad["passes_5cm_gate"] == 0.0

    planted = torch.tensor([[0.0, 0.0, 0.0], [0.005, 0.0, 0.0], [0.010, 0.0, 0.0]])
    assert planted_foot_skate_cm_per_frame(planted) < 2.0

