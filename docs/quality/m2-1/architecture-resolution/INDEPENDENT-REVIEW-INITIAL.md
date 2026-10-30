**M2.1_INTEGRATION_READY: HOLD.** Two reproducible defects remain despite passing tests. Review applies to the local working tree over HEAD `5a520b25a32373c17c19a928939974f2a65b2f1d`. No files were edited or published.

1. **P1 — Switching player while passing can crash advancement and poison the recording.**

   [play-session.ts:95](/Users/favl/workspace/standread-m21-benchmark/lib/league/play-session.ts:95) chooses the nearest teammate using the **previously selected** actor. [simulation.ts:150](/Users/favl/workspace/standread-m21-benchmark/lib/league/simulation.ts:150) then applies selection before validating the resulting intents. Selecting that pass target makes the command a self-pass, rejected by [team-contract.ts:31](/Users/favl/workspace/standread-m21-benchmark/lib/league/team-contract.ts:31).

   Reproducer, run inline with `node --experimental-strip-types --input-type=module -e`:

   ```js
   import {PlaySession, deviceInput} from "./lib/league/play-session.ts";
   const s = new PlaySession({fullTeam:true, seed:42});
   s.running = true;
   s.advance(1/60, state => deviceInput(
     new Set(["KeyE"]), null, state, s.passAction,
     {selectId:"home-6"}
   ));
   ```

   Observed: `Invalid same-side pass target`; state tick remains `0`, but `inputs.length` becomes `1` and `running` remains `true`. Subsequent `s.record()` throws the same error because [play-session.ts:40](/Users/favl/workspace/standread-m21-benchmark/lib/league/play-session.ts:40) records input before successful stepping.

   This is reachable through the selection controls while Pass is held. The animation callback has no catch around `session.advance`; its next frame is scheduled afterward, so this exception also stops that loop. Resolve selection and pass targeting consistently, and prevent rejected steps from corrupting the recording.

2. **P2 — Foreign-version rejection misses `interaction.receiving`.**

   [simulation.ts:137](/Users/favl/workspace/standread-m21-benchmark/lib/league/simulation.ts:137) rejects `team` and `blockedClaims` under legacy rules, but accepts the other M2.1-only interaction field.

   Reproducer:

   ```js
   const s = createSimulation(TRAINING_SETUP, 42, M13_RULES);
   s.interaction.receiving = {
     id:"wing", until:100, point:{x:0,z:0}
   };
   stepSimulation(s, {...NEUTRAL_INPUT}); // accepted
   ```

   The equivalent `blockedClaims=[]` probe correctly rejects. This leaves the explicit version boundary incomplete; the existing rejection test covers only `blockedClaims`.

**Bounded PASS findings**

- The runtime advance path remains `PlaySession.advance → advanceClock → stepSimulation`. The training component owns one animation loop; stadium/profile callbacks read simulation state and do not step it.
- M2.1 has an explicit version branch. No production imports from `experiments/` were found in `app`, `components`, or `lib`.
- Source inspection shows all 22 intents resolved and validated, then one motor call per actor, then shared separation/interaction adjudication.
- Legacy changes are gated or preserve prior defaults. Both frozen 600-tick differential goldens passed every tick and include pass, shoot, pause and reset inputs.
- All ten frozen snapshot SHA256 values match `frozen/manifest.json`. This verifies snapshot integrity; it cannot independently establish when those snapshots were captured.
- Independently replaying both tick-370 reception checkpoints acquired `away-9` at **tick 411**, before the 415 deadline. The claim radius remains `0.6m`; receiver braking is a zero movement intent processed by the motor.
- Selected human movement takes precedence over receiving intent. Tests cover airborne rejection, geometric contest exit/re-entry, turnover, mirrored recovery, formation recovery, separation and schedule-equivalent replay.
- Replay includes team action-edge state (`previousActor`, `previousAction`), interaction state and per-tick trajectory checks.
- The existing I6 performance record reports median p95 `0.100458ms`, ratio `0.799138`, within the registered limits. Its listed core hashes and baseline hash match reviewed files. **I did not rerun the benchmark.**

**Remaining evidence gaps**

- The reception tests lack a clean integration-level negative control disabling only receiving intent while preserving the same pass. My exploratory removal of the kick target also altered pass geometry, so I do **not** count it as causal evidence.
- Marked/obstructed tests establish receiver-selection behavior, not the full reception checkpoint under obstruction or deflection.
- Receiving state clears on possession or expiry; collisions do not invalidate it. Intent resolution also reads the preceding tick before expiry cleanup. Add focused deflection and exact-expiry controls to establish intended behavior.
- Browser interaction, keyboard/focus behavior and current mobile/desktop screenshots were not independently exercised, as prohibited. UI completion therefore remains blocked.
- The route selects team mode directly from `mode=team`; I found no route-level loopback restriction. The page does set `noindex`. Any required host restriction needs explicit evidence before treating the contract’s “loopback” scope as enforced.

**Executed verification**

| Verification | Result |
|---|---|
| `npm test` | 286 passed, 0 failed |
| `node --experimental-strip-types --test experiments/m21/team.test.ts experiments/m21/behavior.test.ts experiments/m21/team.baseline.test.ts` | 33 passed, 0 failed |
| `./node_modules/.bin/tsc --noEmit --incremental false` | Exit 0 |
| Inline read-only Node probes | Selection/pass failure, recording corruption, foreign-field acceptance, both reception checkpoints, frozen integrity and fixture contents |
| Source inspection | Requested core/UI files, diffs, authority/import searches, contract and quality records |
| SHA256 | Listed below |

Node emitted module-type inference warnings. `npm test` also emitted Better Auth fixture diagnostics; its tests passed. An initial heredoc probe was denied because the shell attempted a temporary file; probes were rerun using inline `-e`. No benchmark, browser, mutation runner or service query was initiated.

Quality-gate disposition for this **local integration review**, recorded here for caller capture:

| Check | Status | Evidence / applicability |
|---|---|---|
| Q01 domain | N/A | No public release authorized |
| Q02 titles | PASS | Product-specific page metadata |
| Q03 description | PASS | Synthetic-training description in source |
| Q04 icons | BLOCKED | Branded reference present; loading/legibility unverified |
| Q05 OG image | N/A | Local noindex practice scope |
| Q06 canonical | N/A | Local noindex practice scope |
| Q07 social previews | N/A | No public sharing acceptance |
| Q08 404 | N/A | Unchanged recovery route |
| Q09 loading | BLOCKED | Contextual source states; runtime unverified |
| Q10 errors | FAIL | Selection/pass exception lacks recovery |
| Q11 headings | PASS | Source has H1 and subordinate H2 |
| Q12 accessible names | BLOCKED | Names present; runtime accessibility unverified |
| Q13 indexing | PASS | Explicit `index:false, follow:false` in source |
| Q14 console | BLOCKED | Browser prohibited |
| Q15 debug output | PASS | No leftover console logging in reviewed files; profiler is opt-in and bounded |
| Q16 source maps | BLOCKED | Release artifact not inspected |
| Q17 bundle/performance | BLOCKED | Step record reviewed; route bundle budget unverified |
| Q18 mobile | BLOCKED | Current browser/screenshots unverified |
| Q19 spacing | BLOCKED | Visual inspection unverified |
| Q20 controls/focus | FAIL | Reproducible combined selection/pass failure |

Reviewed SHA256 values, paths relative to the workspace:

```text
0f74eca19ebc2b614adda04fc8378c62df3ab251ee224c0151154b5b3b3a9bdb  lib/league/simulation.ts
e094f11286f54209a26f0198d03a89dd50c7dfebee14f78658e8cf78380a67fc  lib/league/football-interaction.ts
2ef280f50eeae039d6c19085d702fc16f3aaf29ed05870cf27a1df923c854f10  lib/league/motor.ts
de0d9c97f787d44398185a0d2a0a2b8e6d607a1f09ae6a8a3f06a9b3fca7ee9f  lib/league/team-contract.ts
821bd13c68c8d6df4f51677e03d2f4dddccfd947c5ae1a65921f0efb6f8c5839  lib/league/team-policy.ts
f8738f816c2aeafc8c245202824ae588bc299c7387fdd19eb847a70401c1fe21  lib/league/team-collision.ts
8f0dcb236156758b027a2b53ec50adb7f1ce3ae0ae3e1fb5471e0a3ded757f41  lib/league/play-session.ts
d1581048d0ca000382038f8f8fedff91eee104a73bfc470aa92d82a82fa1956d  lib/league/team-integration.test.ts
ccd4f1f5ed12762d930895ef57508b0f1a022074a88fb3b489dda9d85614c5fc  lib/league/team-integrated-behavior.test.ts
1fe12fd365a13d525eaa758379b0c91be646c69a0fa9328cc6d6b6ec201f20bf  app/play/page.tsx
31074b646e7fdb9172374accc5c150e1816c7a727496dd13865ea2f777138b8c  components/os/league/play-training.tsx
1ac988e9f4efb03cd2e8e7b88bd8315257809898410687651d01e7b420518af7  components/os/league/play-stadium.tsx
ee2c4e4ca7a11031b001ca3de01557d3360a8543ea7224654b11f000fab83471  components/os/league/play-profile.tsx
```

No graphics/GPU FPS, realistic football intelligence or release-readiness acceptance is asserted.