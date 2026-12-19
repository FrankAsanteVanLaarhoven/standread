# STANDREAD TacticalMind — Historical Video Evidence Integration (M7/L5)

Every player swap, matchup advantage delta, or tactical instruction recommendation links to relevant authorized historical footage via `services/scouting/trailer_engine.py` and `services/media/rights-gate.ts`:

- **Evidence types linked:** Opponent vulnerability clips, candidate successful **AND unsuccessful** actions, comparable tactical situations, and prior failures of the proposed strategy.
- **Fail-closed enforcement:** Missing `rights_granted` or `derivative_trailer_allowed` returns HTTP `403` with zero playback URLs.
- **Output formats:** Interactive clip bookmarks + optional automated `120–180 s` tactical briefing plan (`ffmpeg` render worker pending install & licensed video agreement).

