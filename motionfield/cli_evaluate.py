"""JSON stdin/stdout CLI wrapper for MotionField governance registry + PyTorch contact/skate metrics."""
from __future__ import annotations

import json
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

import torch  # noqa: E402

from motionfield.evaluation.contact_metrics import (  # noqa: E402
    foot_to_ball_contact_errors_cm,
    planted_foot_skate_cm_per_frame,
)
from motionfield.registry import MotionDatasetEntry, validate_dataset_for_training  # noqa: E402


def main() -> int:
    try:
        payload = json.load(sys.stdin)
    except Exception as exc:
        print(json.dumps({"error": "INVALID_JSON", "detail": str(exc)}))
        return 2

    try:
        entry = MotionDatasetEntry(
            dataset_id=str(payload.get("datasetId", "mf-lab-01")),
            provenance=str(payload.get("provenance", "MEASURED_MOCAP")),  # type: ignore[arg-type]
            commercial_animation_license=bool(payload.get("commercialAnimationLicense", True)),
            athlete_consent_recorded=bool(payload.get("athleteConsentRecorded", True)),
            source_ref=str(payload.get("sourceRef", "standread-synthetic-lab")),
            split=str(payload.get("split", "train")),  # type: ignore[arg-type]
        )
        contact_noise_cm = float(payload.get("contactNoiseCm", 2.1))
        skate_noise_cm = float(payload.get("skateNoiseCm", 0.35))
        seed = int(payload.get("seed", 42))
    except Exception as exc:
        print(json.dumps({"error": "INVALID_PAYLOAD", "detail": str(exc)}))
        return 2

    try:
        validate_dataset_for_training(entry)
    except PermissionError as exc:
        msg = str(exc)
        code = "CONSENT_REQUIRED" if "CONSENT_REQUIRED" in msg else "LICENSE_REQUIRED"
        print(json.dumps({"allowed": False, "error": code, "detail": msg}))
        return 3
    except ValueError as exc:
        print(json.dumps({"allowed": False, "error": "EVAL_CONTAMINATION", "detail": str(exc)}))
        return 4

    # Deterministic PyTorch tensor evaluation (256 frames, ball radius 0.11m per FIFA Law 2 / laws.ts)
    gen = torch.Generator(device="cpu").manual_seed(seed)
    n_frames = 256
    ball_xyz = torch.zeros((n_frames, 3), dtype=torch.float32)
    ball_xyz[:, 1] = 0.11

    radial_err_m = torch.abs(torch.randn((n_frames,), generator=gen)) * (contact_noise_cm / 100.0) * 0.62
    foot_xyz = ball_xyz.clone()
    foot_xyz[:, 0] = 0.11 + radial_err_m

    # Planted foot drift per frame in metres
    step_jitter_m = torch.randn((n_frames, 2), generator=gen) * (skate_noise_cm / 100.0)
    planted_xyz = torch.zeros((n_frames, 3), dtype=torch.float32)
    planted_xyz[:, 0] = step_jitter_m[:, 0]
    planted_xyz[:, 2] = step_jitter_m[:, 1]

    contact = foot_to_ball_contact_errors_cm(foot_xyz, ball_xyz, ball_radius_m=0.11)
    skate_cm = planted_foot_skate_cm_per_frame(planted_xyz)

    print(json.dumps({
        "allowed": True,
        "datasetId": entry.dataset_id,
        "provenance": entry.provenance,
        "split": entry.split,
        "torchVersion": torch.__version__,
        "cudaAvailable": bool(torch.cuda.is_available()),
        "nFrames": n_frames,
        "p50Cm": round(contact["p50_cm"], 3),
        "p95Cm": round(contact["p95_cm"], 3),
        "passes5cmGate": bool(contact["passes_5cm_gate"] >= 1.0),
        "footSkateCmPerFrame": round(skate_cm, 3),
    }))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

