# STANDREAD M1.3 — realistic football movement

Verdict: **M1.3_READY_FOR_PR (local implementation and review)**. Publication, hosted deployment and merging are not authorized or performed. This is the five-player training slice, not full match AI or a production release.

## Baseline, authority and scope

Branch `codex/standread-m13-movement` is isolated from the clean reviewed base `7dab0f524c8515a38930f62ce3950b15ed229531`. PR #3 was open with green CI at that base. Existing release/Gate C holds and the unpatched deepmerge tooling advisory remain separate. No auth, backend identity/evidence, payments, feed/crawler or Unreal work is included.

`PlaySession` still owns the existing fixed 60 Hz clock. Both training views consume it. Simulation rules are explicitly versioned: the default V1 API and historical replays remain supported; the training session opts into `standread-football-m1.3-v2`. No renderer, camera, profile hook or animation callback advances physics, possession or simulation time.

The legacy board uses the same motor/adapter with its original default behavior. M1.3 supplies an explicit movement profile and interaction state through the same simulation API. The new contact/velocity transition is invoked by `stepSimulation`; it is not a second renderer-owned physics engine. V1 and V2 record and verify their own initial state, seed, rules, canonical inputs, final hash and full trajectory checksum. All training results remain labelled synthetic simulation.

No branch is pushed. A local-only exact Vercel exclusion is added for this M1.3 branch, preserving the three existing exclusions and all other branch defaults. It does not authorize deployment or replace publication preflight. No hosted settings, environment variables, secrets, databases or Production resources were changed.

## Gameplay and original rig

- Acceleration, braking, directional momentum and speed-dependent turn limits are deterministic. Engineering calibration uses 4.8/7.6 m/s running/sprint limits, 7/9 m/s² acceleration, 18 m/s² braking, and bounded turning. Control handoff now brakes the old player rather than erasing velocity; the V1 adapter retains its original behavior.
- Original procedural two-bone leg rigs include hip/knee/ankle articulation, planted contact, torso lean and arm swing. Idle, walk, run, sprint, turning, pass, shot and recovery states/weights follow canonical tick state and travelled distance. No EA models, likenesses, third-party animations or motion-capture assets were added.
- Kick intent and physical release are distinct. Pass wind-up is 10 ticks; shot wind-up is 14. `kick-start`, `contact`, and pass/shot events are deterministic. The ball stays controlled during wind-up and releases from the boot-contact point once. Held input cannot trigger additional kicks without a release/repress.
- Recovery is per player. The receiver can move or kick while the previous player recovers. Lost possession cancels wind-up; interrupted foot goals blend out over 12 ticks. Pass aiming precedes possession adjudication, so the checked foot point is the release point.
- Free ball state uses deterministic velocity, gravity, rolling drag, bounce, player collision, measured posts/bar, and separate goal side/roof/back surfaces. Players use disk collision approximations. A receiver claims only a low ball within physical reach; player selection cannot assign possession. Initial non-cardinal foot/ball offsets use declared numeric precision.
- Rendering only applies canonical body/ball poses. Optional loopback `?profile=1` records bounded read-only performance marks and actual Three hierarchy contact measurements. Its code does not normalize inputs or step gameplay. Full-state hashing was removed from the per-render camera projection; authority hashing remains at the snapshot/replay boundaries.

These are original stylized procedural players and approximate football dynamics, not photorealistic humans, motion matching, a calibrated professional biomechanics model, cloth/ragdoll physics or complete aerodynamic ball spin.

## Measured results

Accepted delivery build, Apple M1 Max (32 GPU cores), Chromium **156.0.8078.4**, ANGLE Metal renderer. Viewport **1920×1080**, DPR **1**; actual 3D canvas **1230×558**. Five player rigs, one ball, existing low-power stadium/pitch and 1024 shadow map. Warm-up is five seconds; gameplay sample is **30.0034 seconds**. Video recording, draw-call wrappers and local profiling were enabled; overhead is included. These are actual WebGL draw-submission intervals, not simulation timings or display-photon measurements.

| Measurement | Accepted sample |
|---|---:|
| Render FPS | **119.6** |
| Frame p50 / p95 / p99 | **8.3 / 9.4 / 9.5 ms** |
| Minimum frames in any complete measured second | **116** |
| Frames at or below 16.7 ms | **99.916%** |
| Input event → acknowledged-state draw p50 / p95 | **2.9 / 20.5 ms** |
| Input event → contact draw, passes | **160.4–178.9 ms**, 3 samples |
| Input event → contact draw, shots | **226.8–239.6 ms**, 3 samples |
| Isolated simulation step p50 / p95 / p99 | timer-quantized **0 / 0.1 / 0.2 ms** |
| Actual rendered contact samples | **6**, all contact frames observed |
| Geometric toe-to-ball-surface contact error | **below 0.001 mm** in those samples |

Nine keyboard events were sampled (three movement, three pass, three shot); this small sample is not a general latency certification. Contact delay includes intentional wind-up. The browser clock’s tick phase and draw scheduling explain variation from nominal 166.7/233.3 ms simulation wind-up. A p50 reported as zero is timer resolution, not zero computation cost. Physical gamepad/touch hardware latency, input-to-photon latency, full-canvas 1080p, mobile GPU performance and sustained long matches are not certified.

The measured scenario meets the 60 FPS target on this specified machine/canvas. It does not establish a universal device target. The six Three hierarchy contacts and source-level all-angle tests support alignment in the checked cases; they are not a claim of complete visual/biomechanical correctness in all scenarios.

Detailed measurements and full raw samples: [performance.json](m1-3/performance.json). Video: [gameplay.webm](m1-3/gameplay.webm). Screenshots: [mobile](m1-3/stadium-390.png), [desktop](m1-3/stadium-1280.png), [player camera](m1-3/player-follow-1280.png), [fallback](m1-3/webgl-fallback.png).

## Assurance and independent review

| Gate | Result |
|---|---|
| Full unit suite | **264 passed**, no failures/skips |
| Runtime console-policy suite | **9 passed** |
| TypeScript / ESLint | PASS |
| Cold Webpack production fixture build | PASS |
| Responsive gameplay/browser | PASS at **390 / 768 / 1280**, including 2D/3D authority, keyboard, pointer, virtual gamepad, camera, pause/reset, held Pass, replay/export and WebGL fallback |
| Six new M1.3 negative controls | All detected: render-delta movement, early release, wrong rig-contact timing, held-Pass rearming, broken sprint transition, disabled replay trajectory verification |
| Existing gameplay mutations | **11/11 detected** |
| Existing authentication policy mutations | **17/17 detected**; auth implementation unchanged |
| Existing actual-browser console mutations | Both detected; unexplained application errors still fail |
| V1 Node/Chromium replay | 600 matching ticks/events, final hash **90be01ac** |
| V2 Node/Chromium replay | 600 matching ticks/events, final hash **0c6f0d01** |
| V2 browser frame schedules | 1,800 ticks at 30/60/144 Hz; final **5bc24a00**, trajectory **3f2521a4** |
| V2 unit schedules | Every tick matches across 30/60/144 Hz and jitter |
| Historical V1 fixture | Frozen 120-input replay from base, final **8bbb5ee6**, trajectory **21979f2f**; independently verified against Git historical source |
| Whitespace / authorship | Normal Git identity/hooks preserved; diff checks applied; intended files only |
| Hosted/remote M1.3 CI | NOT RUN: branch unpublished; no hosted certification claimed |

V2 input tests now assert wind-up at the first activation and release at contact (e.g. pass tick 11), rather than treating immediate V1 release as correct for V2. Exact one-press/one-pass counts, release/repress and pause/camera invariance remain discriminating. Existing V1 simulation behavior/hash fixtures are retained.

Initial independent review found four defects: a goal-volume teleport, recovery blocking a receiver, release-tick possession inconsistency, and cancellation foot snapping. Each was reproduced and corrected with focused regressions; a narrower pass-aiming ordering case was also closed. The independent final closure and precision/control-handoff addenda report no remaining demonstrated blockers in checked cases. The reviewer independently ran local league tests and historical replay/trajectory probes. GPU/browser measurements were supplied evidence, not separately rerun by the reviewer.

Reports: [closure](m1-3/independent-review.md), [precision addendum](m1-3/review-precision.md), [handoff addendum](m1-3/review-handoff.md). Earlier findings remain in review-initial.md/review-second.md for auditability and are superseded by those closures. Foot-contact math is tested through actual hierarchical Three transforms rather than copying a ball target into an assertion.

The cold compilation fixture deliberately uses reserved unreachable authentication/database hosts, so Better Auth may log schema-validation errors during compilation. These are not hidden or weakened, and no real authentication database is used. Browser gameplay is local and synthetic. Node module-type/timer-resolution warnings are distinguished from unexplained browser application errors.

## Design and release quality checklist

Classification: local, non-indexable training implementation. All PASS statements are scoped to the affected local flows. Broader app/hosted release readiness is not asserted.

| Check | Result | Evidence / applicability |
|---|---|---|
| Q01 production domain | N/A | Loopback only; no public deployment or domain change. |
| Q02 titles | PASS | Browser title is Standread Play — 3D Training. |
| Q03 descriptions | PASS | Actual description identifies synthetic training; no sensitive metadata. |
| Q04 branded icons | PASS | Original green football SVG is linked, returns 200 and retains its product title/branding. |
| Q05 OG image | N/A | Local non-indexable prototype; no public sharing release. |
| Q06 canonical | N/A | No public canonical or production domain invented. |
| Q07 social previews | N/A | No public social publication authorized; platform previews not tested. |
| Q08 custom 404 | PASS | Real 404, branded recovery, keyboard Open training link reaches the stadium. |
| Q09 loading | PASS | Held stadium chunks expose contextual named loading status; stable scene container. |
| Q10 safe errors | PASS | Actual WebGL-unavailable alert offers working shared 2D fallback. |
| Q11 headings | PASS | Browser verifies one H1 and training H2. |
| Q12 names / alt | PASS | Named Canvas/SVG, camera and controls exercised; no unnamed added image actions. |
| Q13 indexing | PASS, local scope | Actual noindex,nofollow; no public sitemap needed for this local route. |
| Q14 console | PASS, exercised scope | Strict normal/fallback browser guards; only correlated local Analytics noise retained. |
| Q15 debug output | PASS | No new client console logging; intentional profiling is bounded, opt-in and loopback-only. |
| Q16 maps | PASS, local artifact | No static .map files; three actual map URLs return 404. |
| Q17 bundle/performance | PASS | Measured route JS remains below recorded 523,045-byte cap; exact bytes in browser-results.json. GPU and simulation metrics reported separately above. |
| Q18 mobile | PASS, sampled scope | Actual 390/768/1280 tasks, zero horizontal overflow; no physical mobile/GPU certification. |
| Q19 spacing | PASS | Mobile/desktop/player-camera screenshots inspected; existing Glass/Neon layout retained. |
| Q20 controls/links | PASS | Core tasks plus training↔Night League navigation and keyboard 404 recovery; unrelated app links not recertified. |

Actual quality probe output: [quality-smoke.json](m1-3/quality-smoke.json). The new rig does not change auth, subscription or onboarding flows; those are outside this local gameplay review.

## Reproduction and remaining limits

```sh
pnpm test
pnpm run typecheck
pnpm run lint
pnpm run test:m13:mutations
pnpm run build:auth:fixture
pnpm run test:renderer:browser
STANDREAD_SIMULATION_RULES=standread-football-m1.3-v2 pnpm run test:simulation:browser
pnpm run test:m13:browser  # macOS Metal, headed hardware measurement
```

Browser runners start/stop disposable loopback servers automatically. The quality smoke runner uses an already-running local server (default port 3402). Fixture compilation credentials are public test placeholders, not hosted credentials; never deploy fixture artifacts. The persistent review demo is http://127.0.0.1:3402/play . It is a local training demo, not a working hosted authentication environment.

Limitations retained: five players; stationary opponents; stylized procedural art; approximate collisions/ground drag; no advanced tackling, team AI, headers, goalkeeper animation, ragdolls, cloth, cinematic likenesses or full match rules. Hardware input latency is not measured. V1 compatibility is covered by frozen fixtures and scenarios, not every conceivable historical recording. Pre-final unpublished M1.3 recordings with unquantized non-cardinal starting coordinates may need regeneration; no published V1 recording is silently reinterpreted.

No push, PR creation, hosted deployment, Production change, merge, full 22-player AI or Unreal integration occurred. Existing release/Gate C holds remain in force. Final source hashes and exact changed paths are recorded alongside this report; the delivery commit SHA is returned in the user-facing handoff.
