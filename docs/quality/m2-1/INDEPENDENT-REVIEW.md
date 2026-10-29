# M2.1 independent correctness review

Reviewed 2026-10-29. Local experimental benchmark only; no production acceptance or hosted operations. Implementation was read-only. This report is the only file written by this reviewer.

Verdict: **two correctness/benchmark acceptance blockers**, plus one measurement limitation. Ten focused tests pass, but do not cover the blockers below.

## Reviewed source identity

Repository: `/Users/favl/workspace/standread-m21-benchmark`; base HEAD `5a520b25a32373c17c19a928939974f2a65b2f1d`. Experimental files are untracked, so HEAD alone does not identify the experiment. Sources changed during review and were re-read after the implementer declared them stable. Final reviewed SHA-256:

| File | SHA-256 |
|---|---|
| experiments/m21/team.ts | 995aee228b67cb47d09fe89de73618e409069de1db720a04581be9822c8470ce |
| experiments/m21/team.test.ts | 5edd82042ebf60ac62b89c2e0e4891ca22b12600d212e65386bbe5fae03aeba0 |
| experiments/m21/browser.tsx | 96ec22e4ddb7476eeceefa0fa499b5660167cecfcdc6e46176e9eee4e8e17920 |
| scripts/benchmark-m21-browser.mjs | ed5201660cb6ca4f7a21603ed56094f442e6e9941f41fc087a6ddb240e23a088 |
| scripts/test-m21-mutations.mjs | 348833355b1cd66d8b3d7b9e227c8451f0d26f248d6cd01ef204706ab6e22f88 |

## Blocker 1 — side adapter changes free-ball tie priority

**P2, reproduced.** `experiments/m21/team.ts:47–55` chooses a relabeling side from `controlledId` when there is no holder or pending kick. Although the setup array order is preserved, shared `stepInteraction` partitions players into home/away lists (`lib/league/football-interaction.ts:208–210`). `nearestClaim` visits home first and retains the first equal-distance candidate (`lib/league/possession.ts:41–45`). Relabeling therefore changes effective tie order. Restoring the returned holder's canonical side does not restore the original winner.

Reproduction, executed in memory without file writes:

```js
const s = createTeamSimulation(42)
s.simulation.tick = s.simulation.playTicks = 2
s.simulation.holder = null
s.simulation.ball = { x: 0, y: .11, z: 0 }
s.simulation.bodies['home-0'] = { x: -.4, z: 0, vx: 0, vz: 0, yaw: 0 }
s.simulation.bodies['away-0'] = { x: .4, z: 0, vx: 0, vz: 0, yaw: Math.PI }
for (const actor of ['home-9', 'away-9']) {
  const t = structuredClone(s)
  t.simulation.controlledId = actor
  console.log(actor, stepTeamSimulation(t).simulation.holder)
}
```

Observed: `home-9 → home-0/home`; `away-9 → away-0/away`. Resulting bodies are identical in both runs: keeper positions are symmetric at approximately `(±.399899747, ∓.012281053)`. These are deliberately constructed valid body positions to isolate the adapter, not a claim about normal keeper tactics.

Impact: an otherwise presentation/actor-selection difference changes canonical possession in a tied free-ball contest. The prototype's stated preservation of shared setup-order tie semantics is inaccurate. This remains deterministic for an identical complete state; it is an adapter equivalence failure, not random nondeterminism. Decide and document the intended canonical tie rule, preserve it at the adapter boundary, and cover both actor-side choices with the same tied geometry. No production authority change is requested by this review.

## Blocker 2 — frozen or lagging simulation can meet the browser target

**P2, directly established by control flow.** `scripts/benchmark-m21-browser.mjs:37–57` waits for a boolean, collects draw intervals, and copies a single final stats object into the report. It never asserts 22 players, advancing ticks, changing body state, or bounded catch-up debt. `targetMet` depends exclusively on draw cadence. `experiments/m21/browser.tsx:15` marks ready on a timer callback, independently of WebGL or a successfully advanced tick.

A driver that stops advancing after readiness can continue rendering the same state and obtain `targetMet: true`. Similarly a steadily lagging driver can pass. The current observed stats are encouraging evidence, but the harness does not reject these regressions. Its `>100` draw samples do not establish that an active 22-player simulation ran for 30 seconds.

Required acceptance evidence: baseline and final tick/body observations inside the measured interval; expected simulated progress relative to measured elapsed time with an explicit tolerance/debt policy; 22 canonical actors and meaningful movement evidence for both teams; negative controls proving a frozen driver and accumulating simulation debt cannot pass. This is a blocker to automated full-team benchmark acceptance, not evidence that the inspected run actually froze.

## Measurement limitation — submitted draws are not completed/presented frames

`scripts/benchmark-m21-browser.mjs:28–35,44–57` records CPU timestamps at the first WebGL draw call per RAF timestamp. That is stronger than counting bare RAF callbacks and avoids counting every mesh as a frame. It does **not** measure GPU completion, presentation, or GPU frame duration. Shadows/offscreen passes can provide the first observed draw. Describe the values as draw-submission cadence unless independently correlated with completed/presented frames.

Intervals also omit the start-to-first-draw and last-draw-to-end gaps. A delayed start or long terminal stall can be excluded from FPS and all percentiles. Use the complete measurement window for throughput and account for boundary stalls. The existing report's approximately 120 Hz draw cadence is not independently demonstrated 120 FPS presentation.

The script genuinely checks a 1920×1080 canvas backing store at DPR 1 and requests its actual WebGL2 context, rather than merely claiming a 1080p viewport. Existing implementer evidence names ANGLE Metal on Apple M1 Max. Neither the renderer string nor framebuffer dimensions alone prove completed GPU work. The script records GPU identity but does not reject software rendering; interpret results with the recorded backend.

## Other correctness checks and test interpretation

- Independently ran `node --experimental-strip-types --test experiments/m21/team.test.ts` against the final suite: **10 passed, 0 failed**. Node emits its module-type inference warning; this is not a browser console failure.
- Independently constructed pending-pass turnovers for both home and away. Started the kick, placed an opposing player at the carrier's foot, then advanced once. Both directions restored the correct canonical opposing holder, cancelled the old kick into recovery, and emitted no contact. No additional pending-kick crossing-side blocker was found. Kick/recovery/contact records store player IDs, so they do not require side-label restoration.
- Fixed `1/60` motors and interaction stepping are outside render callbacks. The renderer reads snapshots; camera smoothing uses render delta only for presentation. Timer scheduling/render contention can alter wall-clock progress and catch-up debt, but the tested per-tick trajectory is invariant across the supplied frame schedules. No interpolation or cross-engine bitwise determinism claim was established.
- Frozen-input test passes; motors create new body objects and shared interaction clones prior interaction state. No input-state mutation was observed in exercised paths. This is not a guarantee that all returned nested objects are deeply isolated from future caller edits.
- Replay is automatic regeneration from seed plus tick count, not replay of recorded user commands or arbitrary snapshots. That is appropriate to this autonomous scope. Strict schema and regenerated trajectory checks reject the tested malformed/tampered records. Verification performs two simulation traversals; its timing must not be presented as pure stepping cost.
- `team.ts:79` compares 32-bit fingerprints of complete replay records instead of comparing validated fields/contiguous tick sequence directly. This is regression evidence, not collision-proof validation or authenticity. Existing experiment documentation explicitly acknowledges the 32-bit limitation; no adversarial replay-security blocker is asserted for this local benchmark.
- Mutation script was inspected but **not executed**: it creates/deletes mutant files in the implementation tree, outside this review's write authorization. Seven kills are implementer-reported, not independently reproduced. Final script removes source-count assertions for the double-interaction mutant, addressing the earlier possibility of a purely textual kill. The remaining oracle exercises returned bodies/ball/events, but does not establish exhaustive runtime call counting. Other mutations have passing-baseline and assertion/schema-failure guards. None covers the tie-priority or frozen-browser-driver failures above.
- Final responsive stage code preserves a 16:9 render area by letterboxing portrait viewports. Inspected pre-recapture desktop/mobile screenshots; the older mobile screenshot crops the pitch. Those screenshots cannot validate final responsive code. Final browser recapture was still implementer-owned work at review cutoff. The browser report hardcodes only the base commit and omits experimental source/bundle hashes, so fresh evidence should be bound to the final sources above.

## Quality gate applicability record

Classification: local noindex experimental UI/code review; no implementation completion or public release claim. Read `/Users/favl/DEVELOPMENT_QUALITY.md`. Browser script was not run by this reviewer because it overwrites benchmark records/screenshots and launches a headed browser. Existing screenshots were inspected; they are not independent runtime verification of final code.

| Check | Status | Evidence / applicability |
|---|---|---|
| Q01 domain | N/A | Loopback experiment; no public release/domain authorized. |
| Q02 titles | PASS | Benchmark HTML has descriptive Standread M2.1 title, source inspected. |
| Q03 metadata | PASS | Non-sensitive local description and noindex metadata/header in harness. |
| Q04 icons | FAIL | HTML intentionally uses empty `data:,` favicon; no branded icon. Cosmetic local gate gap, not a correctness blocker. |
| Q05 OG image | N/A | Not a public shareable page. |
| Q06 canonical | N/A | No approved public origin; loopback only. |
| Q07 social preview | N/A | No external sharing surface. |
| Q08 404 | FAIL | Harness returns 404 text, but no accessible branded recovery link/page. Local gate gap. |
| Q09 loading | BLOCKED | Shared graphics-check status exists; final runtime pending/recovery not independently exercised. |
| Q10 errors | FAIL | Inherited renderer fallback instructs switching to 2D, but experiment has no such control; recovery runtime untested. |
| Q11 headings | PASS | Single descriptive H1 in source and inspected earlier screenshots. |
| Q12 names/alt | BLOCKED | Canvas has accessible name in shared component; equivalent scene information/accessibility not runtime assessed. |
| Q13 indexing | PASS | Loopback binding plus noindex HTML/header; no public sitemap needed. |
| Q14 console | BLOCKED | Earlier implementer report says no errors; final recapture not independently observed. |
| Q15 debug | PASS | Scoped client source has intentional bounded stats exposure; no console debug logging found. |
| Q16 source maps | PASS | Local benchmark bundler explicitly uses `sourcemap:false`; no public artifact published. |
| Q17 performance | BLOCKED | Existing bundle byte count and draw cadence recorded; validity gaps above and no complete budget/baseline comparison. |
| Q18 mobile | BLOCKED | Final letterbox recapture pending at cutoff; older inspected screenshot crops pitch. |
| Q19 spacing | BLOCKED | Final responsive layout lacks independently inspected final screenshots. |
| Q20 controls | N/A | Autonomous benchmark has no interactive controls/links; inherited misleading error instruction is recorded under Q10. |

No implementation fixes, deployment, hosted operations, or existing runtime-authority changes were performed. Resolve the two blockers before treating the automated results as correctness-backed full-team benchmark acceptance; retain the narrower draw-submission metric label and final evidence limitations.

## Closure addendum — final corrected local experiment, 2026-10-29

**Bounded verdict: both original blockers CLOSED for this local autonomous benchmark. No remaining blocker identified within the reviewed scope. This is not public-release readiness, production gameplay acceptance, or a GPU/presentation FPS result.** Original findings above remain unchanged as historical evidence.

Final evidence: `docs/quality/m2-1/browser-benchmark.json`, filesystem modification time **2026-10-29T20:14:06.734Z**. Independently compared all three recorded source hashes with current files after final recapture: all match.

| Final source | SHA-256 |
|---|---|
| experiments/m21/team.ts | ce915968300434338c3fc23b3ce1c6688b10092001f494236cabbc3ca3059614 |
| experiments/m21/browser.tsx | 4cb01a7f34832e5cc0ef19be36464662f788ffba17c9b638b6aab5ceaa6f8540 |
| scripts/benchmark-m21-browser.mjs | 06abc907782edefd00d76fe786befc08c20971fc910fdf0e3c7b80b6fbc3ac71 |

Final bundle SHA-256 is `3326d0c35867a004b7cc879b5c82a5ac653d8c4e4efa048f14e601b3154894bd`. Independently rebuilt the browser bundle in memory with the harness options and matched this hash. The final loading-state change affects harness HTML/testing, not that bundle. No implementation files or benchmark artifacts were written by this reviewer.

**Blocker 1 closure:** `TEAM_RULES` is now experimental `fixed60-v2`. Loose-ball interaction uses canonical sides and a canonical home actor; relabeling is restricted to an away holder. Independently ran the corrected focused suite: **11 passed, 0 failed**. Its added regression exercises tied geometry with both controlled actor sides and with/without a pending away kick. It checks canonical shared-rule possession, unchanged input, ball, bodies, events, and kick cancellation/recovery. The former failure now yields canonical `home-0` in all four cases. Ordinary home/away passes and turnover restoration continue passing. Eight mutant kills, including restoration of the old loose-ball adapter, are evidenced in implementer logs; these were inspected, not independently executed because the mutation runner writes implementation-tree files. The double-interaction mutant log shows a behavioral body mismatch, rather than just a source-count failure.

**Blocker 2 closure:** final harness requires 22 reported players, 22 final body records, elapsed-time tick progress within four ticks, final debt at most 50 ms, and displacement on each side. Final saved run reports **1801 ticks versus 1800.258 expected over 30004.300 ms**, **6.767 ms** debt, and **10 displaced bodies per side**. Freeze control produced **0 ticks** and was rejected; lag control produced **32 ticks and 505.9 ms debt** and was rejected. The same validator is used for the real run and negative controls. Independently extracted that validator without executing the browser harness: valid synthetic progress passed, frozen progress failed, and a separate 500 ms debt case failed. These checks close the reported frozen/lagging-driver false acceptance path.

**Measurement wording/boundaries resolved:** report now explicitly calls the metric first WebGL draw-submission cadence per RAF, excludes GPU completion/presentation/input-to-photon claims, and computes throughput over the whole measurement duration. Interval samples include start/end boundaries. Final observed rate is **119.983 submissions/s**, with **9.400 ms p95 submission interval**; these are not GPU FPS/frame-time measurements. Canvas backing store is recorded at **1920×1080**, DPR 1, ANGLE Metal on Apple M1 Max. `targetMet:true` applies to the stated local submission-cadence target after simulation validation succeeds.

**Final UI evidence:** independently inspected corrected desktop 1920×1080 and mobile 390×844 captures from the corrected run: portrait rendering letterboxes the complete pitch instead of clipping it. Final recapture uses the same client bundle and layout. Final harness source gates the bundle request until the initial contextual `role=status` is visible, then releases it and reaches readiness. It also checks the local WebGL-disabled alert, reload-link destination and programmatic focus, 404 status/recovery text, and successful icon response before writing the report. These are implementer-run browser checks, not an independently launched browser session. Final saved exercised-page errors array is empty. Icon/404/fallback/loading fixes resolve the corresponding original local source-level gaps; do not read this as exhaustive accessibility or recovery validation.

Remaining limitations, none a new blocker for the stated experiment:

- Browser execution is implementer-owned evidence reviewed against matching source/bundle hashes. The reviewer independently ran core tests, validator probes, and in-memory bundling, and inspected captures; did not rerun the headed harness or mutation writer.
- Progress validates measurement endpoints and per-side movement, not continuous movement of every actor or maximum debt at every intermediate instant. It asserts final body count explicitly; missing matching baseline body entries would fail displacement access. Fault controls cover the specific freeze/debt regressions, not arbitrary falsified telemetry.
- Node/Chromium parity covers the recorded 180-tick seed-42 trajectory and 30/60/144 schedules. This does not establish universal browser/CPU determinism. Replay remains automatic regeneration with noncryptographic 32-bit fingerprints and two verification traversals.
- WebGL draw submissions do not prove GPU completion/presentation. No input latency, full match laws, realistic tactics, production integration, or broader hardware performance has been accepted. Bundle size is recorded; a production transfer/performance budget was not established.
- The quality table above is historical. Q09 now has final delayed-bundle evidence; Q18/Q19 have corrected screenshot evidence for the tested desktop/mobile sizes. Full accessibility equivalence, tablet/zoom coverage, manual keyboard activation/recovery, and exhaustive failure states were not established. Q17 remains bounded experimental measurement rather than a production performance gate. No all-20-check release pass is claimed.

Closure applies only to the final hashes and local evidence identified here. No hosted operations, deployment, or existing runtime-authority changes were performed by this reviewer.
