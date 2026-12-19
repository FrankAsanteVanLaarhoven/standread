# STANDREAD NEXT — Tactical Simulation Integration Contract

**Implemented Reference:** `services/tacticalmind/simulator.py`, `services/sim-host/server.mjs`, `apps/unreal/StandreadGame/`

---

## 1. Two-Tier Simulation Strategy (Cost & Fidelity)

1. **Tier 1 — Lightweight Statistical Monte Carlo (`services/tacticalmind/simulator.py`):**
   - Evaluates thousands (`N = 2,000` default) of counterfactual fixture outcomes across alternative Starting XIs, formations (`4-3-3`, `4-2-3-1`, `3-5-2`), substitutions, and probable opposition lineups in milliseconds on CPU.
   - Emits deterministic seed-reproducible Win / Draw / Loss probabilities summing to `100%`, 95% confidence intervals, expected goals (`xG` / `xGA`), and explicit sensitivity disclaimers.
2. **Tier 2 — Selective High-Fidelity Unreal Engine `5.8.3` Visualization (`SimProto v1`):**
   - Only selected candidate scenarios are rendered through `services/sim-host/` → `apps/unreal/StandreadGame/` using governed Blender `5.3.1` assets and MotionField animations (avoiding wasteful GPU cost on thousands of batch rollouts).
   - Preserves single-authority invariant (`lib/league/simulation.ts` `V1`/`V2`/`V3` rules identities; **zero** UE physics adjudication).
   - **M2.2 numerical parity gate remains `UNRESOLVED`** — UE5 integration never bypasses it.

---

## 2. Four Mandatory Visualization Mode Labels

Photorealistic rendering must **never** blur observed reality with counterfactual modelling. Every frame/report MUST declare exactly one mode:

| Mode Enum | Meaning |
| --- | --- |
| `ORIGINAL_FOOTAGE` | Actual authorized/licensed match video |
| `OBSERVED_RECONSTRUCTION` | 2D/3D spatial replay driven by measured optical/broadcast tracking data |
| `ESTIMATED_RECONSTRUCTION` | Spatial visualization containing model-inferred positions or poses |
| `TACTICAL_SIMULATION` | Hypothetical or counterfactual simulation (Monte Carlo or deterministic game engine) |

