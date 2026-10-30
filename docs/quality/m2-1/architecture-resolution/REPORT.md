# Standread M2.1 architecture resolution and integrated acceptance

**M2.1_INTEGRATION_READY = PASS for the local, explicitly enabled, single-authority22-player practice slice.** Independent final closure: [INDEPENDENT-REVIEW.md](INDEPENDENT-REVIEW.md). This is not public-release readiness, realistic match intelligence, goalkeeper-save acceptance or M2.2.

Branch `codex/standread-m21-benchmark`, unchanged HEAD `5a520b25a32373c17c19a928939974f2a65b2f1d`. Work remains local and uncommitted. No push, merge, deployment, hosted Production change or M2.2 work. Authentication, ingestion, dependencies, deployment configuration and workflows are unchanged. The earlier HOLD audit remains historical; this report supplies implementation evidence for its bounded blockers.

## Authority and compatibility

[AUTHORITY-MAP.md](AUTHORITY-MAP.md) identifies every experimental driver/stepper/motor/interaction and its production consuming interface. The application retains **PlaySession.advance → advanceClock → stepSimulation**, with one1/60tick, one22actor intent vector, one motor integration per actor and one shared interaction/ball adjudication. No production app/component/core import points at the experiment. Renderers accept a narrow SimulationReader; no renderer-owned position, holder, ball or rules clock was added.

Full-team rules have explicit version `standread-football-m2.1-v3`, validated stable IDs/roles, policy revision/control configuration, action-edge state, geometric eligibility and receiving plans. Legacy M1.3-labelled states carrying team-only fields are rejected. The old home/away kick adapter is absent from the integrated branch. Both sides use canonical actors and sides. M1.3 remains a supported, unchanged historical rules path in the same authoritative dispatcher; it is not replaced by the experimental engine.

Before core edits, source snapshots and600tick V1/V2 differential recordings were frozen. The new test checks every intermediate hash for manual movement, selection, pass, shoot, pause and reset. Golden regeneration refuses to overwrite those records. Existing264production tests remain included in the final290. Snapshot integrity and differential behavior were independently checked; source capture chronology is documented by this session rather than a signed external attestation.

## Reconciled increments and failures retained

The user's sequence and prior readiness dependency plan were reconciled in [CONTRACT.md](CONTRACT.md) before integration. Reception reproduction needs movement wishes, so I3 brings the movement-policy prerequisite into the dispatcher; I4 adds periodic pressure-aware release decisions.

| Increment | Delivered | Verification at that stage | Step p95 / paired baseline |
|---|---|---|---|
| I1 | Frozen legacy goldens, explicit foreign-state guard |267core tests;33prototype tests; foreign-guard mutation detected |0.096375/0.125500ms; pre-team neutral legacy measurement |
| I2 |22ID role/config schema, new rules identity, neutral dispatch using same clock |268core;33prototype; role-validation mutation detected (through completed I3 harness) |0.084875/0.126166ms |
| I3 | Shared actor-aware interaction, geometric eligibility, receiver braking/window |269core;33prototype; braking-only mutation fails registered checkpoint |0.097292/0.116708ms |
| I4 | Pure pursuit/avoidance/pressure scoring, action-edge state and AI releases |269core+8relevant ported behavior cases;33prototype; pressure-choice mutation detected |0.107958/0.128500ms |
| I5 | Shared versioned solver, explicit role anchors, phase/formation and12schedule tests |283core including11ported behavior cases;33prototype; separation/eligibility mutations detected |0.097417/0.117750ms |
| I6 | One configured PlaySession, manual lifecycle/replay, read-only views, local opt-in route |Final290core;33prototype;13targeted integrated mutations total; real compiled browser acceptance |Final0.105750/0.135917ms, fully frozen hot baseline |

Per-increment measurements are source-bound progression evidence, not equivalent work claims before all policies existed. The final measurement freezes the original motor/interaction as well as the same experimental-v2 team baseline; earlier progression runs used then-current legacy-default dependencies.

Preserved failed evidence includes I3's initial missed checkpoint caused by a null/undefined receiving-plan condition; I4's three ported collision failures before the I5 solver; initial scoped lint failures; the independent selection/pass and receiving-version findings; and the first browser run's rejected cancelled mode-prefetches. No failing threshold was relaxed. Original separation/receiver/possession assertions were ported to the actual core, not replaced with source-count success checks.

## Reception: triggering condition and smallest correction

[reception-before.json](reception-before.json) records both tick370 checkpoints and every subsequent ball/receiver/relative-velocity/eligibility/ownership sample through825. In both seeds, release occurs371, original target-plane crossing412, receiver displacement≈2.54m and miss distance≈2.48m. Original acquisition does not occur until825, after454loose ticks.

The correction is a receiving **movement intent**: the intended AI receiver brakes through windup and a window derived from the same fixed-step ball gravity/friction/drag. It does not freeze coordinates, widen the0.6m acquisition radius or suppress an eligible opponent. Human input for a selected receiver wins. Collision, possession and exact expiry clear the plan. The frozen checkpoint contract required intended acquisition by415 before this correction was implemented.

| Seed | Before acquisition | Integrated acquisition | Loose episode before → after |
|---|---:|---:|---:|
|42|825|411|454→40ticks|
|43|825|411|454→40ticks|

The reviewer independently reproduced both tick411claims and immutable predecessors. A mutation removing only receiver braking leaves pass geometry intact and fails the designated window assertion. Exact-expiry, non-expired deflection, blocked/intercepted pass, airborne rejection and human-precedence controls pass. This establishes causal evidence for this receiver fixture; it does not establish a universal pass-completion rate.

## Original seeded regressions,1800ticks each

Values compare the accepted corrected experiment against the integrated authoritative engine. Initial pre-remediation values remain in prior before.json/comparison.json.

| Seed | Total loose ticks | Longest loose episode | Team changes across held sides | Reacquisitions | Pass contacts |
|---|---:|---:|---:|---:|---:|
|4|1072→667|406→55|1→0|9→15|10→15|
|42|1424→643|454→55|3→0|7→15|8→15|
|43|1254→657|454→54|4→0|9→15|9→15|

All22players move in each run. Sampled minimum separation stays≥0.640000198m. Dense central/corner faults recover to the registered0.64m-minus1µm bound; ordinary head-on/boundary motion retains≤0.2m step displacement. Full traces/checkpoint outputs and final hashes: [integrated-metrics.json](integrated-metrics.json).

Zero team changes in these simple automatic runs is a limitation of the sampled uncontested passing pattern, **not** a target possession statistic or credible match intelligence. Controlled valid-tackle, three-contestant historical evidence, exit/re-entry and obstruction fixtures establish that eligible opposition can still win the ball. The new geometric mechanism's causal evidence comes from those discriminating contest fixtures, not from a claimed contribution to the natural seeded improvement.

## Manual controls, replay and independent findings

The actual route uses human mode: the selected home actor consumes normalized keyboard/touch/gamepad commands; other actors retain AI positioning/passing. Mirrored tests and independent seed43probes show home and away AI holders can pass while selected home-0 retains movement/control. AI action-edge state, resolved intents, role/config state and interaction state are included in canonical hashes. Replay reconstructs the same initial configuration and normalized inputs. M21recording is bounded to36000ticks; legacy limits remain216000.

Independent review initially found two real defects. Selection during held Pass could create a self-target and append rejected input to the recording; foreign M1.3 state could carry receiving metadata. Both are fixed with dedicated regressions. Selection cancels conflicting kick intent, and PlaySession commits its input batch only after successful advanceClock. A rejected later tick rolls back the entire advancement/recording/debt consistently. Legacy guards cover both receiving and blockedClaims. The review also exposed human-mode AI passing being disabled; it is now enabled for nonselected actors and protected by a mutation.

Final evidence:

- **290core tests pass**:264existing+26integrated tests, including11ported behavioral assertions, frozen differential oracles, formation/phase, manual lifecycle and negative controls.
- **33preserved experimental tests pass**: original11baseline,11corrected invariant and11behavior cases. Accepted experiment source files remain unchanged.
- **12integrated600tick schedule comparisons pass**, seeds4/42/43 ×30/60/144Hz/jitter, with every intermediate hash checked and JSON replay verified.
- **13integrated mutations detected**, each with a passing unmutated test and the designated behavioral failure. Import/parse failures do not count. [final-mutations.json](final-mutations.json).
- Original15corrective/8baseline mutation records and source oracles are preserved; those writers were not rerun as part of the final integration pass. New integrated mutations target the actual shared core rather than only the experiment.
- TypeScript, scoped ESLint, diff whitespace check and compiled local Next build pass. Build's pre-existing ignoreBuildErrors setting is not used as typecheck evidence; tsc ran separately. Autogenerated next-env imports were restored to their original tracked form.
- Independent final review reran290+33tests and typecheck, probed both checkpoints, selection/rollback, version boundaries and human-mode passing, and checked source/evidence hashes. Browser/performance/mutations were implementer-run evidence inspected by the reviewer, not independently executed writers.

## Actual compiled browser and performance

[browser.json](browser.json) covers the compiled `/play?mode=team` route, not a renderer stub: manual movement/pass/shoot, simultaneous selection/Pass, pause/reset, downloaded replay verified by Node, playback, unchanged hash switching2D/3D,22bodies/11selection controls,5↔22mode remount, touchscreen movement and WebGL-disabled2Drecovery. Node/Chromium parity checks all600intermediate hashes in both human and automatic modes, including pause/reset/selection. Nonlocal team requests return404.

Desktop1920×1080, tablet768×1024 and mobile390×844captures were inspected, along with visible keyboard focus. Controls wrap coherently; touch movement and no-horizontal-overflow checks pass. Broadcast camera deliberately shows a local view; minimap/2D remain available. No full-pitch portrait or nonvisual gameplay-equivalence claim.

Over30.0028s, DOM-observed simulation advanced1799ticks versus≈1800expected (100msUIrefresh introduces endpoint sampling tolerance). AppleM1Max/ANGLEMetal/Chromium156 recorded **119.989draw submissions/s**, p95 **9.5ms submission interval** and **9.3ms RAF interval**, actual canvas **1230×558**, DPR1. These are browser-observed cadence metrics, not completed GPU FPS, GPU frame time,1080prendering or input-to-photon latency. No physical controller latency was measured.

Five alternating paired10000step batches with2000warmup: median p95 **0.135917ms frozen baseline →0.105750ms integrated**, ratio **0.77805**. Both unchanged registered gates pass (≤1.25ratio,≤0.25ms). [final-performance.json](final-performance.json) includes all batches and current source hashes; frozen hot baseline handlers prevent later shared-core edits from inflating the comparator. Different trajectories and eliminated setup cloning/constant receiver rescoring mean these are fixture-specific end-to-end step costs, not identical-work or universal speedup claims. Rendering and replay hashing are excluded.

Actual compressed route JS bodies total523180bytes. In-memory builds of the same PlayTraining entry/dependencies against frozen HEAD and current sources measure1707237→1716495raw minified bytes,+9258(+0.54%), within the declared5%local growth budget. Raw bundle size and compressed HTTP transfer are distinct observations. [bundle.json](bundle.json).

Runtime has no uncaught exceptions or unexplained failures. The strict pre-existing guard retains exact localhost Analytics404 and `/app` RSC prefetch cancellation evidence; these are classified environment/navigation observations, not hidden app errors. New mode links disable unnecessary prefetch instead of weakening the guard. Additional [quality-runtime.json](quality-runtime.json) verifies delayed-client loading status, branded icon200, branded404, keyboard focus/Enter navigation, no public client maps and guessed-map404.

## Changed sources and operating boundary

| Sources | Change |
|---|---|
| `lib/league/simulation.ts` | Same clock/dispatcher; new explicit branch/schema/replay version, canonical intents, lifecycle and version guards. |
| `lib/league/team-contract.ts`, `team-policy.ts`, `team-collision.ts` | New explicit ID-role/config contract, pure decisions and versioned collision solve. No clock/stepper. |
| `lib/league/football-interaction.ts`, `motor.ts` | Shared actor-aware team behavior, receiving/eligibility, optional operational motor bounds; legacy defaults frozen. |
| `lib/league/play-session.ts` | Configured22player initialization/record/reset/replay, atomic recording commit, read-only renderer interface. |
| `lib/league/team-local-access.ts`, `app/play/page.tsx` | Explicit local opt-in, loopback/non-hosted enforcement, guarded mode navigation/remount. |
| `components/os/league/play-training.tsx`, `play-stadium.tsx`, `play-profile.tsx` | Accurate mode/role/record-limit labels and read-only consumer typing; existing controls/design system retained. |
| `team-integration.test.ts`, `team-integrated-behavior.test.ts`; new scripts/records | Differential, behavioral, reception, mutation, performance, bundle and actual browser acceptance with frozen source/evidence manifests. |

Team mode requires `STANDREAD_LOCAL_TEAM_PRACTICE=1`, a loopback Host and absence of hosted Vercel flag. The flag was set only in temporary local fixture processes. Default5player training is retained; no hosted settings were changed. Browser/server fixtures closed after checks. Source-level user reproduction is through the existing dev server with explicit local flag; no permanent demo server was left running.

## Remaining limitations and final boundary

Initial placements retain the conservative existing1.2m setup inset; integrated motor/collision movement uses0.32m bounds. This slice starts from validated setups and does not provide an untrusted arbitrary checkpoint-import API. Simple role anchors, mirrored offsets, static receiver-risk scores, bounded pursuit and short receiving plans are not professional tactics. Full match laws/restarts, goalkeeper saves/catching, advanced defensive marking, physical gamepad/touch latency, exhaustive accessibility and broader browser/device coverage remain unverified. The older Night League tactical-board adapter is unchanged and outside this `/play` migration. FNV32hashes remain regression fingerprints, not replay authenticity signatures.

[QUALITY.md](QUALITY.md) records all20local dispositions. No public-domain/social/SEO, hosted auth/security, supply-chain disposition or release-wide readiness claim is made. Main protection, deployment-capable merges, hosted GateC and deepmerge disposition remain outside this implementation's closure. Nothing was committed, pushed, merged or deployed. Final bounded verdict: **M2.1_INTEGRATION_READY = PASS**.
