# STANDREAD NEXT — Evaluation Protocol & Acceptance Gates (Scouting & TacticalMind)

**Status:** `[PROPOSED]` preregistered targets (NOT achieved production measurements unless explicitly cited).

---

## 1. Leakage Prevention & Registered Baselines

- **Strict temporal split:** All models (`services/forecasting/temporal.py`, `services/tacticalmind/validation.py`) enforce `max(train.kickoff_ts) < min(test.kickoff_ts)` and zero overlapping `match_id`s.
- **Required baseline comparisons:**
  1. `regular_xi` (most frequent recent starters)
  2. `recent_form_xi` (highest recent-form score obeying constraints)
  3. `position_rating_xi` (highest individual rating ignoring opponent matchups)
  4. `simple_team_strength` (Elo/Poisson baselines for outcome calibration)
- **Causal honesty:** Historical observational data alone **cannot** prove what would have occurred under a different Starting XI. No causal win-rate uplift claim is allowed without properly designed club-pilot evaluation.

---

## 2. Preregistered KPI Matrix

| KPI | Target | Current Verified Status |
| --- | --- | --- |
| Player identity matching precision | `>= 99%` on independently labelled test set | `[UNMEASURED]` (awaits licensed multi-source corpus) |
| Supported event detection F1 | `>= 0.90` | `[UNMEASURED]` (awaits video pipeline & SoccerNet benchmark) |
| Video-event synchronization | `<= 1.0 s` p95 | `[UNMEASURED]` |
| Trailer generation latency | `<= 60 s` from pre-indexed footage | `[UNMEASURED]` (`ffmpeg` missing; planner verified in unit tests) |
| Lineup constraint compliance | **`100%`** | **`100%` verified** on synthetic unit/negative tests (`services/tacticalmind/tests/`) |
| Starting XI optimization latency | `p95 < 5,000 ms` from indexed data | **Verified `< 5,000 ms`** on 19-player (17 available+eligible) top-3 HiGHS MILP unit test |
| Recommendation evidence traceability | **`100%`** | Enforced by `EvidenceStamp` & `contributions` trace in code |
| Rights enforcement | **Zero** unauthorized playback / export | **Verified fail-closed (`403` / `PermissionError`)** in unit/negative controls |
| Forecasting quality | Beat registered statistical baselines held-out | Baselines implemented (`services/forecasting/`); awaits licensed historical data |
| Coach usefulness rating | `>= 80%` useful in participating club pilots | `[UNMEASURED]` |
| Pre-match / screening efficiency | `>= 50%` time reduction in club pilots | `[UNMEASURED]` |

