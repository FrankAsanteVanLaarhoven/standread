# STANDREAD M1.2 — shared simulation training renderer

Follow-up: the independently identified held-Pass defect is corrected and locally reviewed in [Pass input remediation](STANDREAD-M1.2-PASS-REMEDIATION.md). That record supersedes input acceptance results below; original renderer evidence remains historical.

Status: **implemented and verified locally**. Not deployed, not merged, not a full 22-player match game or public release certification.

Branch: `codex/standread-m1-renderer`. Parent/source baseline: `f7df0f256ab316b1bf00aa0a6725c0fa09cb00d8`. This branch deliberately depends on the reviewed, still-unmerged M1.1 foundation; no merge into main occurred.

## Access

Running local production fixture: http://127.0.0.1:3400/play . From the local app choose **Play → Enter 3D training**. This does not update the existing hosted Standread deployment.

Reproduce from the repository:

```sh
pnpm run build:auth:fixture
pnpm run test:renderer:browser
pnpm run test:renderer
pnpm run test:renderer:mutations
```

The browser runner starts and stops an ephemeral production test server automatically unless `STANDREAD_TEST_ORIGIN` is supplied. Compilation/test fixtures use reserved synthetic origins and unreachable fixture database credentials. **Do not deploy fixture build output.** Normal hosted deployments must build their approved SHA with isolated hosted configuration.

For interactive development use `pnpm exec next dev -p 3400` and open `/play` (stop an already-running process on that port first).

## Behavior

- Dedicated synthetic training entry with three home players and two stationary training opponents. All humanoids are original articulated procedural models; no EA models, animation files, portraits or player likenesses.
- Existing `PitchMesh`, pitch geometry, stadium stands/crowd/benches/scoreboard and kit infrastructure reused. Optional `showOfficials` defaults true for existing tactical scenes and false in training, avoiding decorative officials being confused with gameplay actors.
- One `PlaySession` uses the existing `createSimulation`, `advanceClock`, normalized input and replay API. No possession, passing, shooting or football physics rules are copied into the renderer. The core rules/version are unchanged.
- Fixed 60 Hz simulation advancement occurs outside Canvas/useFrame. Both training views consume the same session. Switching rendering/cameras never resets, advances or copies a second game state.
- Single established coordinate adapter maps league metres to stadium coordinates; `playerPose` uses the same boundary. Humanoid idle/run/turn/pass/shoot presentation derives from simulation ticks, velocity, orientation and action cues. Rendering/camera smoothing cannot advance football rules.
- Broadcast, tactical-overhead and player-follow cameras, selection rings, live tactical minimap and explicit synthetic provenance. Recorded replay is labelled as training; a checksum does not imply observed footage.
- Keyboard WASD/arrows, Shift sprint, E pass, Space shoot, P pause and C camera. Pitch click focuses keyboard controls; real buttons retain native keyboard behavior. Touch/pointer controls and standard browser gamepad axes/buttons normalize into simulation inputs. LB selection uses an edge latch; quick pass/shoot taps persist until the next simulation tick.
- Pause/resume, reset, player selection, verified current-recording playback and JSON export with seed, initial state, rules version, inputs and full replay hashes. Playback rejects live movement input and reproduces the original final state.
- Blur/background inactivity clears held inputs and pauses the session. Explicit WebGL2 capability/context-loss handling offers visible recovery into the still-live 2D view.
- Standalone route includes a descriptive title, original icon, intentional noindex and enabled user zoom. Branded 404 recovery added.

## Scope of existing 2D preservation

The original Night League interface, formations/roster and legacy AI/two-player logic were retained. Its movement/pause checks pass at three widths. The **new training 2D view and new stadium share one deterministic authority**; this is not a claim that the existing legacy 22-player Night League AI has been migrated to that session. No second football rules engine was created: training reuses the previously extracted simulation and motor/pass/possession helpers.

The Reality match-data view is unchanged: missing tracking positions remain unavailable and are not replaced with invented training players. No backend identity, evidence, payments, subscription tier, Workspace or Unreal changes.

## Executed gates

| Gate | Observed result |
| --- | --- |
| Complete unit suite | 233 passed, zero failures/skips |
| TypeScript | Pass, separately from Next ignoreBuildErrors |
| ESLint | Pass |
| Cold final Webpack production build | Pass; production-build.log |
| New three-viewport browser task suite | Pass at 390/768/1280 |
| Virtual gamepad | Axes, pause and held-LB single selection pass; physical controller not tested |
| WebGL unavailable | Visible actionable alert, no uncaught page errors, same state and working 2D movement |
| Navigation/recovery/zoom | Night League entry/back, true 404 recovery, landscape and enlarged text pass |
| New renderer/session mutations | 3/3 detected: reversed rendered axis, independent rendered movement, live input leaking into replay |
| Existing core mutations | 4/4 detected |
| Existing core browser parity | 600 ticks Node/Chromium, seed 334461, hash 90be01ac |
| Existing 2D Night League browser | Movement and keyboard pause pass at 390/768/1280, empty FPL list fixtures isolated from feed availability |
| Whitespace | git diff --check and staged whitespace check pass |
| Remote CI / hosted smoke | Not run for this local branch; no push/deployment authorization inferred |

Actual mobile/desktop and player-follow screenshots were opened and visually inspected. Browser task assertions check canonical movement, pauses, renderer/camera invariance, recorded pass/shot, replay end hash, JSON export, virtual gamepad movement/pause/single switch and overflow. Known local analytics404 remains visible in evidence and is not hidden.

## Performance and bundle evidence

Software WebGL (SwiftShader), 2-second moving samples, local production page:

| Viewport width | Distinct draw-submitting FPS | p95 frame interval |
| --- | --- | --- |
| 390 px | 23.5 | 50.1 ms |
| 768 px | 18.8 | 149.9 ms |
| 1280 px | 16.2 | 83.3 ms |

Default headless Chromium also identified SwiftShader and was separately recorded; it is not described as hardware acceleration.

Visible desktop Chromium, actual **ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Max, Unspecified Version)**, viewport 1280x900: **120.1 draw-submitting FPS**, p95 **9.2 ms**, over a short two-second moving sample. This is a short profile of the training canvas, not a sustained 1080p/full-screen benchmark, scanout/input-latency measurement or state-of-the-art claim. Hardware input latency remains unmeasured. Core simulation-step p95 is separately recorded near 0.10 ms and must not be substituted for rendering performance.

Local JS overhead guard for this slice: at most 20% above the measured current legacy Night League route in the same Webpack/browser profile, not an arbitrary universal budget or a pre-change no-regression claim. Legacy 435,871 encoded bytes; training 505,311; cap 523,045. PASS. Total static build JS is an artifact total, not route transfer. Texture/font/HTML assets are not included in this JS metric.

## Failures caught before delivery

- Camera select initially lacked an unambiguous accessible name; added explicit aria-label.
- Software-renderer player-switch test used an unreliable fixed wait; replaced it with waiting for the same expected selection state, retaining held-button non-oscillation assertions.
- Quick taps could otherwise disappear between render callbacks; queued action pulses until the next fixed tick.
- Actual WebGL-disabled diagnostic revealed repeated Three context-creation errors and hidden Canvas fallback text. Added explicit capability detection and context-loss cleanup; final negative browser check now passes with zero uncaught errors. Historical diagnostic retained under history/ and is not a final passing result.

## Global design/release quality record

Classification: local browser prototype. This assessment covers the new training flow and relevant recovery/navigation only, not unrelated account/provider flows or public Production readiness.

| Check | Result | Evidence / applicability |
| --- | --- | --- |
| Q01 | N/A | Local loopback prototype only; no domain/deployment change. |
| Q02 | PASS | Actual /play title is Standread Play — 3D Training; main H1 and navigation inspected. |
| Q03 | PASS (private scope) | Specific training description, no personal or tenant metadata; noindex/nofollow. |
| Q04 | PASS | Original Standread green-ball SVG linked as favicon and returns HTTP 200. |
| Q05 | N/A | Local non-indexable training prototype, not a public shareable release. |
| Q06 | N/A | No production domain or public canonical URL invented for a local prototype. |
| Q07 | N/A | No public social distribution authorized. |
| Q08 | PASS | New branded recovery page returns real HTTP 404; Open training recovery link exercised. |
| Q09 | PASS | Contextual lazy stadium loading and graphics-check status; fixed scene container preserves layout. |
| Q10 | PASS | Actual WebGL-disabled browser shows actionable error and retains playable shared 2D simulation; no uncaught errors after correction. |
| Q11 | PASS | Page H1 and training H2; actual browser headings/navigation exercised. |
| Q12 | PASS | Named camera selector, keyboard-focusable game region, named Canvas/SVG/minimap, labelled buttons and pressed player/view states. |
| Q13 | PASS (private scope) | Rendered robots noindex,nofollow; no public sitemap or indexing publication needed. |
| Q14 | PASS (scoped) | No page exceptions in normal or disabled-WebGL final runs. Only failed resource is the explained pre-existing local /_vercel/insights/script.js 404; no Vercel analytics service exists on localhost. |
| Q15 | PASS | No debug logging added to shipped components. Test diagnostics stay in scripts/evidence; optional replay checksums serve reproducibility. |
| Q16 | PASS (local artifact) | No .map files in static build; three actual JS map URLs return 404; public compilation fixture secret absent from client JS. |
| Q17 | PASS (measured local scope) | Encoded training JS within the recorded slice-specific overhead budget; distinct WebGL draw-frame FPS and p95 measured. Short GPU sample is not sustained/full-HD certification or input-latency evidence. |
| Q18 | PASS (sampled browser scope) | 390/768/1280 task flows, zero horizontal overflow; 844x390 landscape and 150% text zoom checked; user zoom enabled. Physical mobile hardware not certified. |
| Q19 | PASS | Final mobile, desktop and player-follow screenshots inspected; existing Glass/NeonButton spacing/colors retained. |
| Q20 | PASS (training scope) | Start/pause/reset, camera/view/player switching, move/pass/shoot, touch buttons, virtual gamepad, replay/download and entry/back/404 links exercised. |

## Remaining limitations

- Original stylized rig, not photorealistic licensed characters or motion-captured animation. No full 22-player tactical AI, goalkeeping AI, tackles, match-rule adjudication or live-match reconstruction.
- Legacy Night League's full roster/AI is retained rather than silently migrated; training has its own explicitly synthetic setup using the shared core.
- Playback is the current training recording, not historical match-video replay. Long recording verification/export is synchronous on the UI thread; the core's one-hour maximum is a storage bound, not a latency guarantee.
- Hardware gamepad, physical mobile devices, VR/AR, long-running GPU stability and end-to-end input latency are not certified.
- No new hosted grant, environment/database change, GitHub push, Preview deployment, PR merge or M1.2 release performed. Earlier hosted Gate C access/CI concerns remain separate and are not marked resolved by local tests.
- Evidence reports and screenshots demonstrate local code only. No full-M1 or production-ready claim.

Evidence: m1-renderer/browser-results.json, recovery-results.json, artifact-quality.json, desktop-performance.json, default-backend-performance.json, production-build.log, legacy/browser-results.json and viewport/player-follow/WebGL-fallback screenshots.
