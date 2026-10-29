# Standread M2.1 integration-readiness audit

**Verdict: M2.1_INTEGRATION_READY = HOLD.** The accepted four-defect experiment remains PASS. Its behavior can inform a controlled integration, but directly wiring the experimental engine into PlaySession would preserve two rules implementations, bypass production lifecycle/replay contracts and mislabel corrected state as M1.3. This report prepares integration; it does not implement it.

Repository: `FrankAsanteVanLaarhoven/standread`. Worktree `/Users/favl/workspace/standread-m21-benchmark`; branch `codex/standread-m21-benchmark`; unchanged HEAD `5a520b25a32373c17c19a928939974f2a65b2f1d`. Initial prototype and remediation remain uncommitted. Audit writes are a new offline diagnostic and this records directory. No accepted gameplay source, production/authentication/deployment/ingestion source, dependency or workflow was changed. No commit, push, merge, deploy or M2.2 work. No remote account state was queried.

## 1. Source identity and complete classification

The accepted [remediation manifest](../remediation/source-manifest-final.json) identifies untracked source more precisely than HEAD. This audit verifies its file hashes remain unchanged. [CHANGE-INVENTORY.json](CHANGE-INVENTORY.json) lists every untracked experimental/record/runner file individually, with categories, rationale and whether it is historical, accepted, or audit-only. Final audit source/evidence hashes are in source-manifest.json.

| File / exact symbols | Classification | Integration disposition |
|---|---|---|
| [team.ts:15](/Users/favl/workspace/standread-m21-benchmark/experiments/m21/team.ts:15) `createTeamSimulation`; [line30](/Users/favl/workspace/standread-m21-benchmark/experiments/m21/team.ts:30) `stepTeamSimulation` | Simulation authority, plus inline tactical policy | Preserve as experimental oracle, not a production controller. Move decisions into a policy layer consumed by one new versioned branch in stepSimulation. Replace suffix/index roles with explicit validated ID→role assignments. |
| [team.ts:65](/Users/favl/workspace/standread-m21-benchmark/experiments/m21/team.ts:65) `advanceTeamClock`; lines72–86 replay functions | Simulation authority / test harness | Keep archived autonomous replay/clock; do not run beside production advanceClock. Automatic tick-token replay cannot replace manual-input replay. |
| [tactics.ts:6](/Users/favl/workspace/standread-m21-benchmark/experiments/m21/tactics.ts:6) `pursuitTarget`; line11 `avoidWish`; lines54/71 receiver scoring/choice | Tactical policy | Pure wishes/targets only. Decide at a versioned tick cadence from canonical state; never set bodies, holder or ball. Static free-space proxy is not a reception prediction. |
| [tactics.ts:4](/Users/favl/workspace/standread-m21-benchmark/experiments/m21/tactics.ts:4) limits; [line24](/Users/favl/workspace/standread-m21-benchmark/experiments/m21/tactics.ts:24) `resolveSeparation` | Simulation authority, mixed into policy file | Extract into versioned motor/collision geometry; one adjudication in interaction. Bound numerical residuals and invalid-state recovery explicitly. |
| [interaction.ts:15](/Users/favl/workspace/standread-m21-benchmark/experiments/m21/interaction.ts:15) `blockedClaims`; [line95](/Users/favl/workspace/standread-m21-benchmark/experiments/m21/interaction.ts:95) `stepInteraction` | Simulation authority | Fork of production interaction. Integrate geometric eligibility and separation behind new rules, with canonical sides and explicit acting IDs. Do not ship a second full fork. |
| [interaction.ts:22](/Users/favl/workspace/standread-m21-benchmark/experiments/m21/interaction.ts:22) `footGoals`; lines18–73 rig/contact/precision helpers | Presentation calculation and shared contact geometry | Do not fork animation/rig constants independently. `footContact` and precision affect rules; `footGoals` also computes cancelFeet persisted in canonical kick recovery. Preserve the versioned geometry/animation hash contract. Production playerPose currently reads the production copies. |
| [motor.ts:9](/Users/favl/workspace/standread-m21-benchmark/experiments/m21/motor.ts:9) inset; [line52](/Users/favl/workspace/standread-m21-benchmark/experiments/m21/motor.ts:52) `stepBody` | Simulation authority | The material motor delta is inset1.2→0.32m. Version this limit; keep historical defaults. Do not adopt copied remember/recall global-cache helpers. |
| [browser.tsx:8](/Users/favl/workspace/standread-m21-benchmark/experiments/m21/browser.tsx:8) clock; line10 session cast; lines14–23 timer | Test infrastructure and isolated authority driver | Not renderer-only: it advances experimental rules. Exclude from app imports; replace cast with an explicit read-only render interface in integration. |
| browser.tsx lines24–34 | Renderer-only benchmark shell/recovery | Reuses PlayStadium. No renderer-owned football state is introduced here; no production UI change is needed for this audit. |
| `team.test.ts`, `behavior.test.ts`, `team.baseline.test.ts`; baseline source | Test infrastructure; archived authority oracle | Preserve all eleven original cases, eleven corrected invariants and eleven behavior tests. Keep baseline only for compatibility/evidence. |
| `behavior-audit*.ts`, `behavior-remediation.ts`, `trace-behavior.ts`, `benchmark.ts`, `performance-remediation.ts`; four existing m21 runner scripts | Test infrastructure | Retain seeded starts, source hashes, 12schedule comparisons, passing/collision probes and designated mutation reasons. Archived entrypoints stay explicitly baseline-only. |
| `results.local.json`, all prior `docs/quality/m2-1/` reports/JSON/logs/PNG | Documentation / verification evidence | Preserve, with version/source-specific interpretation. An old PASS or timing result does not certify the integrated branch. |
| `scripts/audit-m21-integration.mjs`, this directory | Audit-only test infrastructure and documentation | Counterfactual copies are temporary and deleted; no game fix or new gameplay authority is delivered. |

## 2. Current production call path and exact consuming interfaces

The live `/play` path is [app/play/page.tsx:3](/Users/favl/workspace/standread-m21-benchmark/app/play/page.tsx:3) → [PlayTraining:17](/Users/favl/workspace/standread-m21-benchmark/components/os/league/play-training.tsx:17) `new PlaySession` → [PlaySession.advance:24](/Users/favl/workspace/standread-m21-benchmark/lib/league/play-session.ts:24) → [advanceClock:238](/Users/favl/workspace/standread-m21-benchmark/lib/league/simulation.ts:238) → [stepSimulation:126](/Users/favl/workspace/standread-m21-benchmark/lib/league/simulation.ts:126). The requestAnimationFrame loop supplies elapsed time at [play-training.tsx:49](/Users/favl/workspace/standread-m21-benchmark/components/os/league/play-training.tsx:49); it does not define simulation delta. advanceClock retains debt and invokes fixed ticks.

| Improvement | Current production interface | Proposed consumer and ordering |
|---|---|---|
| Pursuit, support, role anchors, pressure-aware passing | `stepSimulation(state, raw)` at simulation.ts:126; `stepSquad(..., extras, realistic)` at [drive.ts:32](/Users/favl/workspace/standread-m21-benchmark/lib/league/drive.ts:32). Current caller supplies `extras=[]` at simulation.ts:148. | New typed team policy returns exactly one intent for every canonical ID. Merge selected human intent before motor integration; policy cannot override a human actor's accepted action. Validate complete actor set, side and target ownership. |
| Avoidance and motor limits | [motor.ts:51](/Users/favl/workspace/standread-m21-benchmark/lib/league/motor.ts:51) `stepBody`; drive.ts:54–82 selected/extra/parked branches | Adjust wishes, then integrate each actor once at1/60. Supply zero wishes explicitly rather than fall through to old anchor parking. Version per-actor keeper/outfield locomotion and inset; old keeper uses non-realistic tracking while outfield uses realistic mode. |
| Separation and geometric possession | [football-interaction.ts:115](/Users/favl/workspace/standread-m21-benchmark/lib/league/football-interaction.ts:115) `stepInteraction`; lines125/139/208 separation/held/loose ownership; [possession.ts:9](/Users/favl/workspace/standread-m21-benchmark/lib/league/possession.ts:9) `takeBall` | One versioned interaction call after all body integration. Canonical sides remain stable. Adjudicate actor-specific kick/release, eligibility, one collision solve, ball physics and events inside this call. Keep V1 takeBall semantics unchanged. |
| Replay and tactical state | simulation.ts:88 `SimulationState`, :257 replay schema, :267 recordReplay, :282 replaySimulation | A distinct production rules/state/input/replay contract contains roles, policy revision/config/cadence, contest eligibility and any future PRNG/receiving assignments. Manual tick inputs regenerate AI actions; trajectory hash binds resolved action frame plus state/events. |
| Lifecycle and device input | [play-session.ts:17](/Users/favl/workspace/standread-m21-benchmark/lib/league/play-session.ts:17), :38–49 hardcoded initialization/record/reset; :78 deviceInput | Parameterize an explicit approved setup/rules configuration in one PlaySession. Keep one input recorder and one clock. Preserve pass-release edges, selection, pause/reset, blur/visibility, end limits and verified playback. |
| Read-only presentation | [simulation-view.ts:5](/Users/favl/workspace/standread-m21-benchmark/lib/league/simulation-view.ts:5), [player-pose.ts:20](/Users/favl/workspace/standread-m21-benchmark/lib/league/player-pose.ts:20), [play-stadium.tsx:31](/Users/favl/workspace/standread-m21-benchmark/components/os/league/play-stadium.tsx:31), :73 | Consume snapshot/pose only. Camera delta at stadium:84 remains presentation-only; position/ball/animation derive from canonical ticks. Replace concrete PlaySession renderer typing with a narrow read-only state/cues/running interface. |

`league-pitch.tsx:188` is a separate legacy tactical-board adapter using mutable advanceSquad and wall-clock flight state ([lines176–179](/Users/favl/workspace/standread-m21-benchmark/components/os/league/league-pitch.tsx:176)); it is not the deterministic `/play` session. Integrating AI there would add another moving authority. Exclude it from the playable team integration. Production stepSimulation already uses the pure stepSquad path, not rememberBody/recallBody.

## 3. Single-authority and contract audit

**Current isolation PASS; direct integration FAIL.** Static import inspection found no imports of experiments from production app/components/lib. The local harness has one 60Hz driver and one interaction call per experimental tick. Both renderers currently read state. Nevertheless, the experiment **duplicates** motor, interaction, step/clock and replay implementations. Its isolation is valuable evidence, not proof of production integration readiness.

[interface-probes.json](interface-probes.json) reproduces:

- Outer rules are experimental`fixed60-v3`, while inner state declares production`standread-football-m1.3-v2` ([team.ts:3/23](/Users/favl/workspace/standread-m21-benchmark/experiments/m21/team.ts:23)). `stepSimulation` accepts that inner state. One neutral tick yields production hash`fb1890cf` with0moving bodies versus experimental inner hash`6f179f04` with22moving bodies. A renderer-compatible shape can therefore be fed to the wrong authority without a version error. Do not pass this inner state into a production session.
- Setting the inherited `paused=true` then stepping experimentally still advances playTicks0→1 and body positions. Autonomous replay has no pause/reset/manual command surface. This is an integration gap, not a reopened failure of the accepted autonomous scope.
- Production replay rejects the **complete** experimental replay packet, including its rulesVersion. Production input is a single actor schema (simulation.ts:55); experimental replay is seed/config plus automatic tick tokens (team.ts:72). Neither can silently substitute for the other.
- The setup schema allows only home-controlled players and1.2m body inset (simulation.ts:28/46). Experimental actor can be away and its body inset is0.32m. The side-swap kick adapter (team.ts:53–60) is not a production action API.
- Production quantizes motors before interaction (simulation.ts:150); the experiment quantizes returned interaction state after its motors/decisions. Moving a function without preserving rounding/phase order can change receiver viability, contact and hashes at thresholds.
- Roles are derived from `i%11` and IDs ending`-0` (team.ts:35–38), not a validated role contract. Experimentally added blockedClaims is absent from the production Interaction type. Hidden extra runtime fields are not a sufficient production schema.

Required boundary: existing PlaySession owns one advanceClock; advanceClock invokes one stepSimulation dispatcher per tick; dispatcher selects **one** versioned rules path. A new rules branch resolves all22intents, integrates all22bodies once, adjudicates once and emits one immutable next state. Historical V1/V2 paths stay available for replay without running alongside the new branch. No post-step team movement, renderer physics, side relabeling, second timer or second ball/possession store.

## 4. Increased loose-ball time: measured investigation

The new audit helper reruns both accepted engines plus five counterfactual variants in temporary source copies. It verifies original source text, final1800tick hashes and aggregate counts match the accepted records, then deletes copies. It records release/reception episodes and mutually exclusive loose endpoint bins. [Detailed data](loose-ball-investigation.json), [summary](loose-ball-summary.json), `investigation.log`.

| Seed | Baseline → corrected loose ticks | Baseline → corrected longest episode | Baseline → corrected direct held→held transfers | Corrected fast-pursuit loose ticks | Corrected intended receptions / closed pass episodes |
|---|---:|---:|---:|---:|---:|
| 4 |1790→1072|1790→406|0→0|964/1072|7/9|
| 42 |982→1424 (+442)|403→454|275→0|1210/1424 (85.0%)|3/7|
| 43 |1181→1254 (+73)|432→454|237→0|1109/1254 (88.4%)|4/9|

These direct transfers differ from the previously reported team-change measure, which includes changes across loose intervals. Intended reception is the first eventual claimant matching target ID; it is **not** necessarily a timely successful pass. Closed episodes exclude right-censored final passes. Endpoint bins observe returned state, not every intra-step eligibility test.

**The longest shared failure is a moving-receiver miss followed by prolonged pursuit.** In both corrected seeds42/43, tick371 releases `away-5→away-9`, about15.35m away, at24m/s. At tick412, when the ball crosses the original target plane, the receiver has moved≈2.54m and remains≈2.48m from the ball—well beyond0.6m acquisition reach. The ball is not acquired until tick825, by home-2. The454loose ticks comprise1release+320fast-pursuit+95slow-pursuit+38stationary-pursuit ticks, with **zero eligibility-blocked endpoint ticks**. The target is the selected chaser for430ticks and travels≈32.78m, so simply assigning it as chaser does not establish reception. Source explanation: scoring is static (tactics.ts:54–68), release aims at current destination position with capped pace (interaction.ts:153–157), while chase leads the moving ball by up to0.5seconds (tactics.ts:8–9). There is no shared timed receiver/intercept commitment or reachable-arrival check.

Counterfactual loose ticks (other corrected mechanisms retained):

| Variant | Seed4 | Seed42 | Seed43 |
|---|---:|---:|---:|
| Corrected |1072|1424|1254|
| Old eligibility filter only |1072|1424|1254|
| Old receiver choice only |997|1465|1081|
| Old choice and eligibility |1448|1307|1038|
| Old bounded/reactive pursuit only |1328|1322|1325|
| Avoidance disabled |1071|1424|1424|

Disabling only the new eligibility filter leaves all three final hashes unchanged, not merely their aggregate counts. This rules it out as the direct cause on these corrected trajectories; it does not invalidate its separate contest fixture. Choice/pursuit/avoidance interactions change future paths, with effects of either sign. Do not assign additive causal percentages to this nonlinear rollout. Corrected average release distances are **shorter**,25.20→20.11m and37.39→19.66m, so “safer decisions caused longer passes” is not supported. More releases and different target/flight/receiver paths, coupled with high-speed missed receptions, account for free-ball exposure; the experiment still lacks reception coordination. No fix or tuned pass success target was implemented in this audit.

Before policy integration, specify reachable interception/receiving fixtures and freeze integrator-derived windows; see [ACCEPTANCE-SCENARIOS.md](ACCEPTANCE-SCENARIOS.md). Do not remove geometric possession rules to improve an aggregate loose-time number.

## 5. Concrete proposed contracts, not implementation

Proposed production version name `standread-football-m2.1-v3` is **not registered or enabled** by this audit. The experimental tag remains unchanged. Review these choices before I1:

- New versioned setup explicitly maps22unique IDs to canonical sides,1GK/4D/4M/2F roles and formation anchors. Body limits are versioned with the motor and collision solver. Validate every pass target/actor against that setup; reject missing/duplicate/unknown actors, wrong-side targets and non-finite wishes.
- `TeamPolicyContext` reads immutable canonical state, rules/config/policy revision and simulation tick. `resolveTeamIntents(context, humanIntent)` returns exactly one canonical `ActorIntent` per ID (`moveX`, `moveZ`, `sprint`, `shoot`, `passTargetId`), including neutral intents. Human input owns the selected actor; deterministic AI owns others. Define shoot-vs-pass and side/control selection precedence in the versioned contract. Retain current60Hz decision behavior for the first compatibility attempt; any reduced cadence requires a separately versioned state/trace and measurement.
- Tactical state includes ID→role, possession phase, primary presser/receiver assignments when introduced, decision cadence, policy version/config and any future PRNG state. Interaction includes a required, canonical eligibility field rather than an untyped optional addition. All future-affecting state belongs in hashes and reset/replay initialization.
- V3 replay records the validated complete tick-zero state, rules/policy config/seed, normalized **human tick commands** and initial/final/trajectory hashes. Replay regenerates AI within stepSimulation; the trajectory chain also binds the resolved action frame and ordered events. An autonomous run is a sequence of neutral human commands, not a separate replay engine. Pin bounds, reset semantics and quantization order. Human selection and consumed device edges must be reproducible. No ambient random, camera, device clock or body cache enters policy.
- Export a read-only render-session interface containing state/cues/running. Both2D/3D and profiling accept it; they cannot obtain step/reset/possession mutators. Remove the benchmark `as unknown as PlaySession` pattern from any future application integration.

V1/V2 schemas, default motor limits and trajectories remain frozen. Preserve existing V1 fixture `lib/league/fixtures/m11-v1-replay.json` and add a source-bound V2 golden fixture before extraction: current V2 schedule/replay tests generate expected output at runtime and are not a substitute for a frozen pre-refactor oracle. Record V3 reference frames from the accepted experiment and document any deliberate, reviewed differences caused by boundary cleanup or reception changes.

## 6. File-by-file integration plan

All rows below are **proposed**, not authorized implementations in this audit.

| Increment | File | Proposed change / review and tests |
|---|---|---|
| I1 contract and oracles | `lib/league/team-contract.ts` (new) | Versioned state/setup/role/human-input/resolved-action schemas; explicit limits/cadence. Fail malformed/ambiguous frames. No app activation. |
| I1 | `lib/league/fixtures/m13-v2-replay.json` (new), new V3 fixture directory | Freeze pre-change V2 trace and accepted3seed experimental outputs/frames; preserve existing V1 fixture and all33cases. New fixtures do not certify new implementation. |
| I2 single tick authority | `lib/league/simulation.ts` | Add explicit new-version dispatch after lifecycle/input handling; use existing clock, one actor frame, one motor pass, one interaction. Extend types without changing old schema behavior. Prove paused/reset/manual semantics. |
| I2 | `lib/league/drive.ts`, `lib/league/motor.ts` | Introduce reviewed versioned limits/per-actor locomotion in pure path. Preserve legacy defaults/board adapter; supply neutral intents for all nonselected actors, avoiding anchor-parking resets. |
| I2 | `lib/league/football-interaction.ts`, `lib/league/collision.ts` (new, proposed split) | Factor separation/eligibility behind the new rules path; preserve historical interaction defaults. Explicit actor/side actions remove home-side swap. Decide canonical kick contention if multiple human/AI actions request contact; one ball contact authority. |
| I2 | `lib/league/possession.ts` | Reuse stable claim math; do not replace V1 lock behavior with new geometric rule. Add isolated helper only if it avoids duplicating ownership adjudication. |
| I3 policies and receiving quality | `lib/league/team-policy.ts` (new) | Move pure pursuit/avoidance/scoring/anchors out of engine/renderer. Validate ID-role binding, neutral/human precedence and action-order invariance. Freeze receiving/interception windows before changes; do not present four-regression PASS as reception acceptance. |
| I3 | `experiments/m21/team.ts`, `tactics.ts`, `interaction.ts`, `motor.ts` | Preserve accepted sources unchanged as reference. Compare new core to them; do not import their clock/stepper into app or ship both forks. Document intentional V3 trace differences separately. |
| I4 replay | `lib/league/simulation.ts`, new `lib/league/team-replay.test.ts` | One record/replay dispatcher for all versions; hash policy/eligibility/normalized actions/events and complete initial state. JSON, seed/rules/policy/config tampering, pause/reset/select/held input and12schedules. Measure memory/hash overhead for22actors. |
| I5 controlled runtime | `lib/league/play-session.ts` | Explicit setup/rules options; one initialization/record/reset/playback config and216000-vs36000record-limit decision, reviewed rather than silently enlarged. Default existing5-player training unchanged. |
| I5 | `lib/league/simulation-view.ts`, `player-pose.ts`, `simulation-space.ts` | Consume read-only versioned snapshot/pose; preserve one world-space transform and matching contact/rig semantics. No motion integration. |
| I5 | `components/os/league/play-training.tsx` | One session.advance call; preserve focus, gamepad/touch selection, held Pass release, blur/visibility and replay controls. Product count/copy only when approved integrated mode exists. |
| I5 | `components/os/league/play-stadium.tsx`, `play-profile.tsx` | Narrow read-only interface; draw/camera/pose only. No experimental timer or frame-delta gameplay. |
| I5 | `app/play/page.tsx` | Keep local/noindex training defaults. Any opt-in mode exposure needs a separately reviewed local UI increment; no hosting/domain/auth changes. |
| I6 acceptance infrastructure | `lib/league/*test.ts`, m21 mutation/browser/performance runners | Port source-location mutations while retaining named behavioral reasons. Run old8+new15coverage, production tests, both11case suites and11behavior cases;12intermediate replay comparisons, cross-runtime parity, integrated controls/browser evidence. |
| I6 | Quality/review records | Independent review of core integration, actual390/768/desktop runtime/screenshots, fail/empty/loading/recovery/focus states, full20check disposition at release boundary. Record integrated timings and route bundle transfers separately from experimental bundle. |
| Excluded | auth/account/data/feed/crawler/DB/deployment/workflows; legacy board integration | No changes as part of these proposed gameplay increments without separate scope review. M2.2, full match laws, keeper saves and hosted release readiness remain separate. |

Increment dependency graph: [DEPENDENCIES.mmd](DEPENDENCIES.mmd). I1 establishes contracts/oracles; I2 establishes the neutral22actor single-authority path; I3 adds pure policies and receiving evidence; I4 closes manual replay; I5 wires a single opt-in local session; I6 is integrated verification. Each increment preserves legacy gates before the next begins.

```mermaid
flowchart TD
  Contract["I1: versioned setup, state, human input and replay contract"]
  Dispatcher["I2: stepSimulation dispatch and existing advanceClock"]
  Motor["I2: per-actor motor limits and complete 22-player wishes"]
  Interaction["I2: one separation, possession and ball adjudication"]
  Policy["I3: deterministic pursuit, avoidance and receiver policy"]
  Reception["I3: timed reception and loose-ball regression evidence"]
  Replay["I4: human-input replay with policy state and action digest"]
  Session["I5: PlaySession initialization, pause, reset and playback"]
  View["I5: read-only session interface for 2D, 3D and profiling"]
  Runtime["I6: integrated browser, controls, mutation and performance gates"]
  Legacy["Frozen V1/V2 replay and original prototype evidence"]
  Contract --> Dispatcher
  Contract --> Motor
  Contract --> Interaction
  Contract --> Policy
  Dispatcher --> Motor
  Motor --> Interaction
  Policy --> Reception
  Dispatcher --> Policy
  Dispatcher --> Replay
  Contract --> Replay
  Interaction --> Replay
  Reception --> Replay
  Replay --> Session
  Session --> View
  View --> Runtime
  Legacy --> Dispatcher
  Legacy --> Runtime
  Motor --> Runtime
  Interaction --> Runtime
```

## 7. Gate disposition and current evidence

| Gate | Accepted local experiment / current audit | Integration readiness |
|---|---|---|
| No second gameplay authority | PASS isolation; FAIL if imported directly. Two clocks/steppers and forked motor/interaction exist; production import boundary remains clean. | **HOLD** until I2/I5 route new rules exclusively through existing clock/dispatcher/session. |
| Deterministic replay | PASS12fresh600tick comparisons, original3seed1800tick hashes reproduced. Old accepted source hashes unchanged. | **HOLD** for human-input/pause/reset/selection and typed versioned state; automatic replay alone insufficient. |
| Existing tests | PASS264production tests freshly rerun, `production-tests.log`. | Preserve on every increment; no production implementation is delivered. |
| Registered regressions | PASS33fresh local tests; source-bound existing15corrective+8baseline mutation evidence preserved, not rerun or overwritten. | Port fixtures/mutations to core boundaries and preserve expected reasons; no weakened tests. |
| Performance | PASS preservation of same baseline/source-bound measurements:0.131916→0.147875ms p95,+12.1%, within≤1.25ratio/≤0.25ms gates. No fresh timing claimed. | **HOLD/NOT RUN** for integrated22actor session, input validation/replay/hash cost, worst-case collision and route bundle transfer. Use same baseline/machine/batch protocol; do not reset the baseline to corrected engine. |
| Auth/deployment/ingestion isolation | PASS unchanged tracked sources and accepted-file hashes; no external mutation. | Remains excluded. Branch protection/GateC/deepmerge release holds are not resolved by this audit. |
| Keeper/formation/transitions | Specific proposed fixtures and rationales in ACCEPTANCE-SCENARIOS.md. | **NOT RUN**, separate unverified capabilities; only preservation-level tracking/lifecycle gates apply to first integration. |

The audit uses offline source inspection, reproducible probes and temporary counterfactuals. It does not claim a new independent architecture review, browser run or public quality certification. The prior independent four-defect acceptance remains valid for its unchanged hashes.

## 8. Reproduce audit and stop boundary

```sh
node scripts/audit-m21-integration.mjs
npm test
node --experimental-strip-types --test experiments/m21/behavior.test.ts experiments/m21/team.test.ts experiments/m21/team.baseline.test.ts
./node_modules/.bin/eslint scripts/audit-m21-integration.mjs
```

The audit script writes only this evidence directory and temporary counterfactual copies, then verifies accepted core text was unchanged. It does not fix gameplay or run hosted operations. [QUALITY.md](QUALITY.md) records all20checks for the non-UI audit. Next reviewable work is I1 contract/oracle preparation; no integration implementation, M2.2, publication or release action has begun. Final status remains **M2.1_INTEGRATION_READY = HOLD**.
