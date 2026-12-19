# STANDREAD NEXT — G0 Unreal Engine Integration Contract

**Pinned Engine Version:** Unreal Engine `5.8.3`, Changelist `58210709`, Branch `++UE5+Release-5.8` `[VERIFIED]`  
**Installed Path (Workstation):** `/home/favl/Unreal/UE_5.8.3-58210709` `[VERIFIED]`  
**Bundled Linux Toolchain:** `v26_clang-20.1.8-rockylinux8` + `DotNet 10.0` `[VERIFIED]`  
**Verified Installed Plugins:** `PoseSearch`, `MotionWarping`, `AnimationWarping`, `BlendStack`, `ControlRig`, `IKRig`, `PhysicsControl`, `ChaosClothEditor`, `MetaHuman`, `MLDeformer`, `LiveLink` `[VERIFIED]`

---

## 1. Fundamental Authority Invariant

> **Unreal Engine 5.8.3 is a pure presentation, animation, camera, audio, and input-capture client.**  
> **It is NOT a second gameplay authority.**

All match rules, player physics, ball flight/spin/bounce, contact/possession eligibility, tick progression (`TICK_HZ = 60`), replay hashes (`STATE_PRECISION = 1e9`), and legacy rule identities (`standread-football-m1.1-v1`, `standread-football-m1.3-v2`, `standread-football-m2.1-v3`) remain owned exclusively by the existing deterministic Standread simulation (`lib/league/simulation.ts` → `@standread/simulation`).

**No native C++ physics/simulation port is authorized until:**
1. The M2.2 exact numerical & angular-contract divergence (`Math.atan2` 1-ULP diff between Node `v24.22.1` and Chromium `156.0.8078.4` at tick 1, canonical divergence at tick 336) is formally resolved with a new versioned rules identity (e.g., `v4` deterministic trig/fixed-point contract).
2. Cross-runtime parity (Node, Chromium, C++ native x64, and ARM64) passes exact canonical hash equality over ≥3,600 ticks.
3. Historical `V1`/`V2`/`V3` replay compatibility remains 100%.

---

## 2. Coordinate Frame & Unit Conversion Contract (`[VERIFIED]` Sim → UE5)

| Axis / Property | Standread Sim (`lib/league/simulation.ts`) | Unreal Engine 5 (`Left-Handed, Z-Up, cm`) | Conversion Formula |
| --- | --- | --- | --- |
| Right | `+x` (metres) | `+Y` (cm) | `UE.Y = Sim.x * 100.0` |
| Up | `+y` (metres) | `+Z` (cm) | `UE.Z = Sim.y * 100.0` |
| Forward (Home attacks) | `-z` (metres) | `+X` (cm) | `UE.X = -Sim.z * 100.0` |
| Yaw | `yaw` rad (`facingYaw = Math.atan2(-vx, -vz)`, `bodyForward = (-sin(yaw), -cos(yaw))` in `motor.ts`) | Degrees around `+Z` (`0` along `+X`, `+90°` along `+Y` in UE LH Z-up) | **`UE.Yaw = -RadiansToDegrees(Sim.yaw)`** *(handedness inversion flips sign: running right Sim `+x` / UE `+Y` has `Sim.yaw = -π/2` → `UE.Yaw = +90°`)* |
| Ball Radius | `BALL.radius` (`0.11 m` in `lib/league/laws.ts`) | `11.0 cm` | `UE.BallRadius = Sim.BallRadius * 100.0` |
| Pitch Dimensions | `HALF_WIDTH`, `HALF_LENGTH` (metres in `laws.ts`) | `cm` | Scaled by `100.0` (exact values read from `laws.ts` at G2) |
| Time | `tick` integer at `60 Hz` (`1/60 s`) | Seconds (`double`) | `SimTime = tick / 60.0` |

**Mandatory G2 Verification Test:** Place marker actors at `(0,0,0)`, `(+10,0,0)`, `(0,0,-20)` in sim space; assert UE5 renders them at `(0,0,0)`, `(0,+1000,0)`, `(+2000,0,0)` cm with exact home-goal direction parity against the 2D SVG and 3D Three.js views.

---

## 3. Transport & Protocol: `SimProto v1` (`[PROPOSED]`)

For G2 (local workstation vertical slice), run a lightweight headless Node simulation host process (`services/sim-host`) executing the **unmodified** `@standread/simulation` loop at 60 Hz, communicating with UE 5.8.3 over **localhost WebSocket (`ws://127.0.0.1:<port>/sim`)** (later upgradeable to UDP/FlatBuffers for G9 dedicated servers).

### 3.1 Message Envelope (Every Frame)
```json
{
  "proto": "standread.simproto/1",
  "rulesVersion": "standread-football-m1.3-v2",
  "sessionId": "uuid",
  "tick": 120,
  "authorityHash": "90be01ac",
  "provenance": "synthetic"
}
```

### 3.2 Server → UE5: State Snapshot (`state_snapshot`, 60 Hz)
```json
{
  "type": "state_snapshot",
  "proto": "standread.simproto/1",
  "rulesVersion": "standread-football-m1.3-v2",
  "tick": 120,
  "authorityHash": "...",
  "ball": { "x": 0.0, "y": 0.11, "z": 0.0, "vx": 0.0, "vy": 0.0, "vz": 0.0, "spinX": 0.0, "spinY": 0.0, "spinZ": 0.0 },
  "holder": { "side": "home", "id": "home-0" },
  "players": [
    { "id": "home-0", "side": "home", "role": "F", "x": -9.0, "z": 3.0, "vx": 0.0, "vz": -5.2, "yaw": 0.0, "actionState": "run", "kickPhase": 0.0, "stamina": 1.0 }
  ],
  "events": [
    { "tick": 120, "kind": "contact", "playerId": "home-0" }
  ]
}
```
*(Format note: `stateHash` in `lib/league/simulation.ts` is **32-bit FNV-1a** formatted as an 8-char lowercase hex string matching `/^[0-9a-f]{8}$/`, not SHA-256. Actual `leagueSnapshot(state)` in `lib/league/simulation-view.ts` emits only `{ tick, authorityHash, provenance, ball, players: [{ id, side, x, z, vx, vz, yaw }] }`; fields `holder`, `role`, `kickPhase`, `spin`, `stamina`, `actionState`, and `events` must be treated as `optional` until emitted by the canonical simulation. UE5 must gracefully default absent optional fields and never fabricate authoritative outcomes.)*

### 3.3 UE5 → Server: Input Command (`input_command`)
Matches `SimulationInput` (`lib/league/simulation.ts`) exactly:
```json
{
  "type": "input_command",
  "proto": "standread.simproto/1",
  "clientSeq": 42,
  "targetTick": 121,
  "input": {
    "x": 0.0,
    "z": -1.0,
    "sprint": true,
    "shoot": false,
    "passTargetId": null,
    "selectId": null,
    "pause": false,
    "reset": false
  }
}
```
Reject `NaN`/`Infinity`, preserve `normalizeInput`'s idempotency band (`length > 1 + 1 / STATE_PRECISION` rescaling rather than naive clamping), and preserve `STATE_PRECISION = 1e9` quantization on the simulation host.

### 3.4 Replay & Telemetry Messages
- `replay_load` — Loads a canonical JSON replay (`m11-v1-replay.json`, V2, or V3) and streams ticks for deterministic playback, slow-motion, camera scrub, and contact-error inspection.
- `telemetry_sample` — Reports `simStepMs`, `transportRttMs`, `renderFrameMs`, `interpolationAlpha`, `footToBallErrorCm`, and `droppedSnapshots` to OpenTelemetry/local JSON artifact.

---

## 4. Interpolation, Rendering & Determinism Rules

- **Render loop decoupling:** UE5 runs at monitor refresh / target `60` or `120 FPS` independently of the 60 Hz sim tick. Use a **1–2 tick jitter buffer** (`renderTime = latestSimTime - 1/60 s`) interpolating positions linearly (SLERP for yaw) between `snapshot[n-1]` and `snapshot[n]`.
- **Animation binding:** Pose Search / Motion Matching queries current `velocity`, `acceleration`, `turnRate`, `ballDistance`, and `events` (`kick-start`, `contact`). Foot IK / MotionWarping adjusts visuals to meet the authoritative ball contact point; **it never writes back to ball velocity or possession.**
- **Pause/Reset semantics:** Mirrors PR #2 Pass-latch contract — pausing halts tick advancement while preserving latched inputs cleanly.
- **No silent fallback to UE physics:** Do NOT enable Chaos physics impulses on the authoritative match ball actor. Ball `UStaticMeshComponent` has simulation disabled (`SetSimulatePhysics(false)`).

---

## 5. Planned C++ Module Layout (`apps/unreal/StandreadGame/`)

```text
apps/unreal/StandreadGame/
├── StandreadGame.uproject         # EngineAssociation pinned to 5.8.3 (CL 58210709)
├── Config/                        # DefaultEngine.ini (Vulkan SM6 Linux, Lumen/Nanite toggles)
├── Source/
│   ├── StandreadSimBridge/        # Pure C++ WebSocket client, SimProto v1 codec, coordinate converter, jitter buffer
│   ├── StandreadGameplay/         # AStandreadMatchCoordinator, AStandreadPlayerActor, AStandreadBallActor, cameras
│   ├── StandreadAnimation/        # AnimInstance, PoseSearch query driver, foot-plant IK & contact alignment
│   └── StandreadUI/               # Minimal broadcast scoreboard / debug telemetry HUD (Slate/UMG)
└── Content/
    ├── Characters/                # Imported Blender 5.3.1 original footballer (LFS)
    ├── Stadiums/                  # Original modular stadium #1 (LFS)
    ├── Materials/                 # PBR pitch, skin, kit, boot shaders (LFS)
    └── Maps/                      # L_VerticalSlice_Training.umap (LFS)
```

---

## 6. G2 Vertical Slice Acceptance Target

1. One original Blender 5.3.1 footballer (+ 4 teammates/opponents matching M1.3 `V2` setup) rendered in UE `5.8.3` on a properly scaled original training pitch.
2. Driven live via `SimProto v1` by the unmodified `lib/league/simulation.ts` (`V2`) running at 60 Hz.
3. Exact hash parity between UE5's received `authorityHash` stream and the simultaneous Web `/play` 2D SVG view for a 600-tick seeded replay (and live keyboard/gamepad input).
4. Desktop 1080p sustained FPS & frame-time profile + `footToBallErrorCm` measured on RTX 4080 SUPER (no fabricated numbers).
5. Graceful handling of simulation host disconnect (HUD alert, freeze at last valid snapshot, no phantom local physics).

