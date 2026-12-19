"""MotionField quantitative evaluation metrics (contact error & foot skate)."""
from __future__ import annotations

import torch


def foot_to_ball_contact_errors_cm(foot_xyz_m: torch.Tensor, ball_xyz_m: torch.Tensor, ball_radius_m: float = 0.11) -> dict[str, float]:
    """Compute surface distance error between animated foot socket and authoritative ball surface."""
    dist_m = torch.linalg.vector_norm(foot_xyz_m - ball_xyz_m, dim=-1)
    err_cm = torch.abs(dist_m - ball_radius_m) * 100.0
    p50 = float(torch.quantile(err_cm, 0.50).item())
    p95 = float(torch.quantile(err_cm, 0.95).item())
    return {"p50_cm": p50, "p95_cm": p95, "passes_5cm_gate": float(p95 <= 5.0)}


def planted_foot_skate_cm_per_frame(planted_foot_xyz_m: torch.Tensor) -> float:
    deltas_cm = torch.linalg.vector_norm(planted_foot_xyz_m[1:] - planted_foot_xyz_m[:-1], dim=-1) * 100.0
    return float(torch.median(deltas_cm).item())

