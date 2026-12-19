# STANDREAD NEXT — G0 MotionField Specification

**Status:** `[PROPOSED]` — Pipeline architecture and governance spec. Zero datasets, captures, or trained weights exist in the repository today `[VERIFIED]`.  
**Compute Baseline:** NVIDIA RTX 4080 SUPER (16 GiB VRAM, compute cap `8.9`, driver `580.178.04`), `/home/favl/.venv-train/bin/python` (`torch 2.11.0+cu128`, `cuda=True`) `[VERIFIED]`.  
**Missing Prerequisite:** **`ffmpeg`** is NOT installed on the workstation `[VERIFIED]`, and disk has only **145 GiB free** `[VERIFIED]`.

---

## 1. Objective & Strict Separation of Authority

MotionField is Standread's original football motion-intelligence pipeline powering **UE 5.8.3 Pose Search / Motion Matching** — replacing static state-machine loops with fluid, physically grounded football movement.

- **Presentation only:** MotionField controls **how** the footballer moves visually to match the authoritative simulation (`SimProto v1` position, velocity, yaw, ball contact events). It **never** independently determines possession, collisions, passes, fouls, or goals.
- **Measured vs Inferred vs Synthetic separation:** Every motion clip in the MotionField registry carries an explicit provenance tag:
  - `MEASURED_MOCAP` — Controlled optical/IMU motion capture with consent & license.
  - `INFERRED_VIDEO` — Multi-camera/broadcast CV 3D reconstruction (uncertainty bounds stored).
  - `SYNTHETIC` — Procedural or neural-generated infill/variation (clearly flagged; never mixed silently into ground-truth evaluation splits).

---

## 2. End-to-End Pipeline Architecture

```mermaid
flowchart LR
  Src["Controlled Mocap /\nLicensed Multi-Cam Footage"] --> Reg["Dataset & Consent\nRegistry (Gate)"]
  Reg --> Cal["Camera Calibration\n(Intrinsic/Extrinsic + Pitch Homography)"]
  Cal --> Det["Player & Ball\nDetection / Multi-Object Tracking"]
  Det --> Pose2D["2D Keypoint\nEstimation"]
  Pose2D --> Lift3D["3D Skeletal Reconstruction\n+ Temporal Smoothing"]
  Lift3D --> Seg["Football Action Segmentation\n(10 Motion Categories)"]
  Seg --> Retarg["Blender 5.3.1\nRetargeting (UE5 Skeleton) + Root Motion"]
  Retarg --> DB["UE 5.8.3 Pose Search\nMotion Matching Database + Cost Weights"]
  DB --> RT["Runtime: Foot-Plant IK +\nMotionWarping + Contact Alignment"]
```

---

## 3. Required Motion Categories & Vertical Slice Priority

| Priority | Category | Required Sub-Behaviours | G4 Target |
| --- | --- | --- | --- |
| **P0 (G4 Vertical Slice)** | Locomotion | Idle, walk, jog, stride, sprint, accel/decel | Essential |
| **P0 (G4 Vertical Slice)** | Direction changes | Hard brake, 45°/90°/180° pivots, cuts, lateral shuffle | Essential |
| **P0 (G4 Vertical Slice)** | Ball control | First touch, cushioning trap, dribble touches (L/R foot) | Essential |
| **P0 (G4 Vertical Slice)** | Passing | Short ground pass, driven pass, lofted pass (L/R foot) | Essential |
| **P0 (G4 Vertical Slice)** | Shooting | Instep strike, finesse curl, volley, header | Instep + finesse first |
| **P1 (G5 11v11)** | Defence | Jockey stance, lunge/standing tackle, slide tackle, block, intercept | Required for G5 |
| **P1 (G5 11v11)** | Goalkeeping | Ready stance, shuffle, low/mid/high dive, catch, parry, distribution | Required for G5 |
| **P2 (G5–G6 Polish)** | Physical interaction | Shoulder-to-shoulder challenge, stumble, balance recovery | Required for polish |
| **P2 (G5–G6 Polish)** | Presentation | Celebrations, frustration, fatigue breathing/slump, referee signals | Non-blocking |

---

## 4. Dataset Governance & Licensing Gate (Mandatory Before Training)

No model training or footage ingestion may begin until each dataset entry passes a recorded registry check (`motionfield/registry.json`):
- Written commercial game-animation license or signed athlete release/consent.
- Source URL/studio invoice reference (non-secret), allowed territory, derivative-model rights, and expiry date.
- Zero unauthorized scraping of Sky/TNT/Premier League/FIFA broadcast footage for commercial release.
- Candidate lawful starting options to evaluate:
  - Controlled local optical/IMU capture session (original IP, cleanest legal posture).
  - Licensed research/commercial football tracking/3D pose datasets (e.g., SkillCorner 3D pose commercial inquiry — **verify derivative game-animation rights explicitly**).
  - Permitted open academic mocap corpora (e.g., CMU/AMASS subsets where license explicitly permits commercial use — audit each sub-license individually before ingestion!).

---

## 5. Runtime Contact Alignment & IK (`UE 5.8.3`)

- **MotionWarping:** Warps kick/pass/trap animation root & strike timing to the authoritative `SimProto v1` contact position and tick timestamp.
- **Foot-Plant IK & Stride Warping:** Uses `AnimationWarping` + `ControlRig` to eliminate foot sliding across grass at arbitrary simulation velocities.
- **Look-At / Ball Tracking:** Subtle head/neck/eye aim toward the ball or pass target.

---

## 6. Evaluation Criteria & Hardware Constraints

| Metric | Target (`[PROPOSED]`) | Measurement Method |
| --- | --- | --- |
| **Foot-to-ball contact error** | `p95 <= 5 cm` | Logged automatically in UE5 telemetry at every authoritative `contact` event (`dist(footSocket, ballCenter) - ballRadius`) |
| **Foot skate (planted foot)** | `< 2.0 cm/frame` median | Automated evaluation script on 600-tick test sequences |
| **Pose Search query latency** | `< 0.5 ms` CPU / player @ 22 players | Unreal Insights profiling on i7-14700K |
| **Motion-matching transition jerk** | No visible pop > threshold (joint angular velocity p99) | Held-out test clips separated temporally/by athlete |
| **VRAM budget (offline training)** | `<= 14 GiB` peak (fits RTX 4080 SUPER 16 GiB w/ bf16/amp) | PyTorch CUDA profiling |

**Storage rule:** Store raw video frames, calibration dumps, and checkpoints in external NVMe / S3-compatible storage — **never** in Git history. Store only code, configs, evaluation reports, and SHA-256 dataset manifests under `motionfield/`.

