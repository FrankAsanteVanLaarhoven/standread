**Verdict: changes required.** I found four concrete correctness defects. All 57 league tests pass, but they do not cover these cases.

Reviewed the working-tree diff, including untracked M1.3 files, against HEAD `7dab0f524c8515a38930f62ce3950b15ed229531`. All actions were local and read-only.

1. **P1 — Crossing a goal-volume boundary teleports the ball.**
   [football-interaction.ts:136](../../../lib/league/football-interaction.ts:136) selects the longitudinal boundary from the ball’s current horizontal position and height. Leaving the mouth shrinks that boundary by 1.5 m, and line 139 immediately clamps the ball to it.

   **Reproduced:** a loose ball at `(3.53, 0.11, −53.5)` with velocity `(12, 0, 0)` becomes `(3.73, 0.11, −52.39)` after one tick. It jumps **1.11 m toward the pitch with zero longitudinal velocity**. Rising above the mouth’s height threshold creates the same discontinuous boundary change. Goal side/roof collisions need their own surfaces rather than a changing longitudinal clamp.

2. **P2 — The previous kicker’s recovery freezes a new carrier’s ball and suppresses their actions.**
   [football-interaction.ts:124](../../../lib/league/football-interaction.ts:124) updates a held ball only when the global kick is null. A released kick remains present throughout recovery, even after another player acquires possession. The same global guard at [line 87](../../../lib/league/football-interaction.ts:87) prevents the receiver from starting a kick.

   **Reproduced from a valid setup:** place `support` at `(0, −1.2)` and pass. Support gains possession on tick 13. From ticks 14–18, support moves while the ball stays exactly at `z = −0.748386977`. Its velocity is continually zeroed. A shoot/pass edge during this interval is also consumed without producing an action. Recovery should belong to the original player, independently of the new holder’s ball handling.

3. **P2 — Contact ticks bypass the possession-loss rule applied during wind-up.**
   Release occurs at [football-interaction.ts:109](../../../lib/league/football-interaction.ts:109), before rival reach is evaluated. Setting `holder = null` and `releasedNow = true` bypasses both free-ball collision processing and the possession check at [line 165](../../../lib/league/football-interaction.ts:165).

   **Reproduced from a valid setup:** place the defender at `(0, −1.27)`, then hold forward, sprint and shoot for 15 ticks. The shot releases while the defender is **0.565 m from the ball**, inside the implementation’s 0.60 m possession-loss radius. The same reach during an earlier wind-up tick steals possession and cancels the kick. The release tick therefore grants an inconsistent one-tick exemption.

4. **P2 — Losing possession during wind-up causes a discontinuous animation reset.**
   [football-interaction.ts:100](../../../lib/league/football-interaction.ts:100) removes the kick immediately. [player-pose.ts:36](../../../lib/league/player-pose.ts:36) then removes all kick positioning, despite the stored animation weights still blending away from the kick state.

   **Reproduced through normal simulation inputs:** with the defender at `(0, −1.1)`, hold forward, sprint and shoot. Possession is lost on tick 9; cancellation on tick 10 moves the calculated toe from approximately `(y=.256, z=.058)` to `(y=.119, z=−.192)`—about **29 cm in one tick**. There is no cancellation/recovery blend preserving the interrupted pose.

The authority and replay design otherwise held up in the checks performed:

- Renderers consume simulation state; I found no new renderer or profiler path that advances gameplay.
- Profiling is opt-in on loopback hosts and does not mutate football state. Its frame cost and actual browser measurements remain unverified.
- V2 tick trajectories and JSON replay pass the existing frame-schedule tests.
- A separate 1,200-tick probe matched current V1 state hashes against HEAD’s simulation implementation, using current shared dependencies. This supports compatibility but is not a historical replay-fixture test.
- Held-pass suppression, release/repress, pause/reset, shot edges, and static release-to-toe alignment pass existing tests. No separate security defect was demonstrated.

The regression suite needs assertions for the four failures above. In particular, [m13.test.ts:65](../../../lib/league/m13.test.ts:65) checks animation states, weights and purity—not continuity—and [m13.test.ts:111](../../../lib/league/m13.test.ts:111) generates and replays V1 using the same current implementation, so it cannot independently detect historical drift.

I read `/Users/favl/DEVELOPMENT_QUALITY.md`. This was a local source review, not release certification:

| Checks | Status and evidence |
|---|---|
| Q01, Q05–Q07 | N/A: no public release, domain or sharing operation in scope. |
| Q02–Q04, Q08–Q13 | N/A to this scoped diff review: unchanged metadata, branding, routing and document semantics were not recertified. |
| Q14 | BLOCKED/NOT RUN: no browser console inspection. |
| Q15 | PASS scoped: no new console/debug logging in changed client code; deliberate profiling is opt-in. |
| Q16–Q19 | BLOCKED/NOT RUN: no release artifact, bundle measurement, runtime performance or viewport screenshot review. |
| Q20 | FAIL scoped: receiver action edges can be lost during another player’s recovery; browser keyboard/focus checks not run. |

No files were modified. Browser/native execution, mobile/desktop screenshots, build, lint, typecheck, mutation runners and hosted checks were not performed. Existing screenshots do not establish M1.3 readiness.
