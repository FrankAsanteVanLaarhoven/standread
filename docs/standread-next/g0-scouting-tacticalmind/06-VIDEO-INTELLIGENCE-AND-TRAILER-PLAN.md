# STANDREAD NEXT — Video Intelligence & Automated Trailer Engine Plan

**Implemented Reference:** `services/scouting/trailer_engine.py`, `services/media/rights-gate.ts`  
**Workstation Gap:** `ffmpeg` is not yet installed locally; DeepStream/TensorRT/RT-DETR/ByteTrack/RTMPose workers require licensed footage + dedicated GPU budget.

---

## 1. Asynchronous, Reproducible Processing Pipeline

```text
Authorized Footage Ingest (FFmpeg / GStreamer)
  → Rights & Derivative-Work Gate (Fail-Closed)
  → Camera Calibration & Pitch Homography
  → Player/Ball Detection (RT-DETR or licensed YOLO)
  → Multi-Object Tracking (ByteTrack / BoT-SORT)
  → Player ID (Jersey OCR + Roster Match + Re-ID)
  → Pose Estimation (RTMPose)
  → Temporal Action Recognition (SoccerNet-compatible)
  → Multimodal Indexing (pgvector + Event Timestamp Sync)
  → Automated Trailer Assembly (FFmpeg Template Engine)
```

Every output clip stores `fixture_id`, `player_id`, `start_ms`, `end_ms`, `event_type`, `source_provider`, `processing_version`, `confidence`, `rights_granted`, and `derivative_trailer_allowed`.

**SoccerNet note:** Original action-spotting benchmark published by Giancola et al. (2018), DOI `10.1109/CVPRW.2018.00223`. SoccerNet datasets support **research & benchmarking**; protected broadcast video must NEVER be assumed cleared for commercial redistribution.

---

## 2. Three Distinct Video Products (Objective Recruitment Integrity)

| Product Enum | Duration Target | Mandatory Contents | Guardrail |
| --- | --- | --- | --- |
| `SHOWCASE_REEL` | `120–180 s` | Position-adaptive strongest actions & highlights | Clearly labelled promotional showcase |
| `BALANCED_SCOUTING_REEL` | `120–180 s` | Strengths **PLUS** unsuccessful actions, turnovers, & tactical limitations | **Fails closed** if zero limitation clips (`is_unsuccessful=True`) are included! |
| `COMPLETE_ACTION_REEL` | Uncapped | Every available player action inside selected fixture/period | Zero editorial omission |

## 3. Position-Adaptive 180 s Template

- **Outfield default (`trailer_engine.py` sections):** `intro`, `technical`, `passing_vision`, `attacking`, `defensive_pressing`, `physical_transitions`, `limitations`, `summary` (target 120–180 s).
- **Goalkeeper template:** Intro `0–10s`, Shot Stopping `10–50s`, Distribution `50–85s`, Positioning & Sweeping `85–120s`, Aerial Control `120–145s`, Limitations/Errors (`BALANCED`), Summary `160–180s`.
- **Target latency:** `<= 60 s` assembly from pre-indexed clips on qualified hardware (not yet measured; awaits `ffmpeg` + licensed corpus).

