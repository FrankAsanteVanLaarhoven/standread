# STANDREAD TacticalMind — Interactive Pitch & Comparison UI Spec (M7)

Shared across **Web (Next.js)**, **Native iOS (SwiftUI)**, **Native Android (Kotlin/Compose)**, and **Unreal Engine `5.8.3`** using one `scenario_id`.

- **Live Before-vs-After Table:** Baseline XI vs Modified XI vs Delta (`pp` for probabilities, `xG`/`xGA`, attacking/defensive/midfield/matchup/pressing indices, undo/redo, save/compare).
- **10 Intelligence Overlays:** Matchup links, Advantage zones, Heatmap, Pitch control, Passing network, Defensive exposure, Expected threat (xT), Simulated movement, Set pieces, Video evidence.
- **4 Synchronized Views:**
  1. `2D Tactical View` (fast lineup drag-drop & stats)
  2. `3D Tactical View` (Three.js/R3F spatial view)
  3. `Unreal Reality View` (governed Blender assets + `SimProto v1`, on demand)
  4. `Video Evidence View` (actual authorized footage only)
- **Live Match Mode (M8):** Conditional in-play updates (score, minute, dismissals, subs) clearly separated from pre-match forecasts; manager remains final decision-maker.

