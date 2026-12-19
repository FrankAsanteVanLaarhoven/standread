# STANDREAD NEXT — Tactical Compatibility & Position-Specific Evaluation Model

**Implemented Reference:** `services/scouting/evaluator.py`, `services/scouting/recruitment.py`

---

## 1. Transparent, Formula-Documented Position Ratings

Every published `0–100` score is computed deterministically from normalized sub-metrics with an explicit `formula_version` and `contributions` audit dictionary — **never an arbitrary LLM-generated number**.

| Position | Weighted Attribute Set (Sum = 1.00) |
| --- | --- |
| **GK** | shot_stopping `0.32`, distribution `0.20`, positioning `0.20`, sweeping `0.14`, aerial_control `0.14` |
| **CB** | defensive_positioning `0.26`, aerial_ability `0.22`, progressive_passing `0.20`, recovery `0.18`, tackling `0.14` |
| **FB** | overlapping_runs `0.20`, crossing `0.20`, defensive_transitions `0.24`, recovery_speed `0.20`, passing `0.16` |
| **DM** | press_resistance `0.24`, interceptions `0.22`, distribution `0.22`, positional_discipline `0.20`, aerial `0.12` |
| **CM** | tempo_control `0.24`, progression `0.24`, passing_range `0.20`, spatial_awareness `0.18`, work_rate `0.14` |
| **AM** | creativity `0.28`, chance_creation `0.26`, between_lines_movement `0.22`, finishing `0.14`, pressing `0.10` |
| **WINGER** | one_v_one `0.26`, acceleration `0.22`, crossing `0.18`, attacking_movement `0.20`, defensive_tracking `0.14` |
| **STRIKER** | finishing `0.28`, movement `0.22`, hold_up_play `0.16`, pressing `0.14`, chance_conversion `0.20` |

---

## 2. Cross-League Normalization & Uncertainty

Raw league statistics are **never** compared directly across unequal competitions:

$$\text{adj\_metric} = \text{raw\_percentile} \times f_{\text{league}} \times f_{\text{possession}} \times f_{\text{opponent}}$$

- `league_strength_factor`: validated coefficient calibrated on historical cross-league transfers (`[REQUIRES HISTORICAL CORPUS]` before production calibration; defaults flagged explicitly as uncalibrated baseline).
- **Sample-size uncertainty:** Half-width $u = \frac{100}{\sqrt{\max(1, \text{minutes}/90)}}$ (capped at `35.0`). Whenever `minutes_played < 450` or `data_coverage < 0.60`, `insufficient_evidence = True` is forced on the record and surfaced prominently in rankings.
- **Club-fit score:** Weighted cosine/alignment similarity between candidate tactical role vector and manager system requirements (`4-3-3`, `4-2-3-1`, `3-5-2`, high press vs mid-block, high line vs low block).

