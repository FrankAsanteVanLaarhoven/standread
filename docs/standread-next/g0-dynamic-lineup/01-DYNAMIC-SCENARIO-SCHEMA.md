# STANDREAD TacticalMind — Dynamic Scenario Schema (M1)

**Implemented Reference:** `services/tacticalmind/dynamic_lineup.py` (`DynamicScenarioStore`, `ScenarioState`), `app/api/v1/tacticalmind/scenario/route.ts`

Every user action on the interactive pitch mutates an immutable versioned snapshot and increments a strictly monotonic `revision`:

| Field | Purpose |
| --- | --- |
| `scenario_id` | Stable UUID shared across 2D, 3D, Unreal `5.8.3`, Video Evidence, Web, iOS, and Android |
| `revision` | Monotonic integer (`1, 2, 3, ...`) guarding against stale async overwrites |
| `baseline_state` | Preserved original XI / formation / venue snapshot for live before-vs-after diffing |
| `fixture_id`, `opponent_id` | Canonical fixture and opponent identifiers |
| `home_players` / `away_players` | Active starting XI (or `7..11` when red card / removal tested) + bench substitutes |
| `formation`, `instructions` | Formation (`4-3-3`, `4-2-3-1`, `3-5-2`, `4-4-2`), pressing, defensive line, tempo |
| `venue` | `home` \| `away` \| `neutral` (hierarchical estimation — never one universal multiplier) |
| `mode` | `pre_match` \| `in_play` (with `minute_remaining`, `score_diff`) |
| `model_version`, `data_snapshot_id` | Reproducibility stamp for every evaluation |
| `undo_stack` / `redo_stack` | Full reversible history, duplication, persistence & permission-gated sharing |

