# STANDREAD-M1.1 — deterministic core

27 October 2026. Non-UI simulation library and legacy-adapter refactor, tested in
local development and a local production build. Branch `codex/standread-m1-core`
starts at verified main `c147cff7eaf6e3ee207b98db897dd7c478804820` (the only change
after audited `b1bfc8d` was README). The audit branch/worktree is preserved.
This delivers M1.1; it does not deliver the animated 3D M1 vertical slice.

## Shared authority

`lib/league/simulation.ts` owns a pure 60 Hz transition. Renderers never supply
delta to `stepSimulation`. `advanceClock` accepts elapsed seconds, consumes
whole ticks, exposes unconsumed time and preserves catch-up debt when its work
budget is exhausted. Inputs are indexed by transport tick; callers must record
the normalized input for every executed tick, including neutral and paused ticks.
Camera state does not enter the gameplay contract.

The core reuses `stepBody`, `stepMove`, `queueMove`, `touchFlight`, `passFlight`
and the existing possession rule. `stepSquad` extracts the pure transition from
`advanceSquad`; the latter retains its legacy mutation and body-cache interface.
The possession rule moves unchanged into `possession.ts`, re-exported from
`versus.ts`. This also removes the roster/localStorage hydration import from
the core dependency graph. Backend authority and account gates are untouched.

World units are metres, seconds and radians. Gameplay +x is right, +y up, −z is
home's attacking direction. Pitch dimensions remain 105 × 68 m and the ball radius
0.11 m. `simulation-space.ts` is the sole stadium rotation: world X = −gameplay Z,
world Z = gameplay X; height is unchanged. `simulation-view.ts` offers stateless
2D/3D projections with the same tick and authority fingerprint. These adapters are
tested but are not yet wired into the existing UI render loops.

## Precision, behavior and replay

Rules version: `standread-football-m1.1-v1`. Tick-boundary dynamic state and input
axes are quantized to 1e−9 units. A Chromium/Node test originally caught an
approximately 1e−15 difference in the existing exponential movement calculation;
the explicit precision rule resolves it for the tested environments. Analog
normalization is idempotent within one quantization unit of the unit circle.
This is measured replay parity, not a proof of arbitrary cross-engine numerical
equivalence. New platforms need the same replay test before support is claimed.

Seed is a required unsigned 32-bit integer and is retained through reset.
V1 gameplay contains no stochastic rule and does not call ambient randomness.
Tests use xorshift32 seeded command sequences to exercise analog directions.
The seed binds replay identity; it does not purport to vary deterministic physics.

Passing uses the already-existing `passFlight` law with loft 0.8 and grants
possession through `takeBall` only when the receiver remains in reach. Tests
verify a receiver who runs away cannot receive remotely. The older UI's separate
pass closure is not copied into the core: its seconds/duration handling and
unconditional receiver assignment are not a suitable deterministic contract.
Existing UI passing is unchanged in this increment. Shots retain the existing
bounded touch trajectory. This is not a complete football ruleset, collision
solver, scoring system or tactical AI implementation.

Independent review additionally identified an unsupported initial-state case:
an airborne loose ball was either claimed at ground level or left suspended.
The initializer now accepts only a grounded ball (`y = 0.11 m`), whether above a
player or away from all players. Only explicit pass/shot actions create airborne
trajectories. This validation fix does not add a free-flight physics integrator.
Possession is evaluated at flight completion: **in-flight passes/shots cannot be
intercepted in v1**. That gameplay limitation is not a determinism guarantee or a
claim of realistic ball control; interception/height-aware collision acceptance
remains future gameplay work.

`recordReplay` stores the complete initial state, rules version, required seed,
normalized tick inputs, initial/final state fingerprints and a trajectory checksum.
Replay validates the initial state against the initializer, then compares the
final state and the entire state/event trajectory. An altered action before reset
cannot hide behind an identical final state. Replay is JSON-serializable and
limited to 216,000 ticks. Fingerprints use canonical JSON plus FNV-1a 32-bit;
they are regression checksums, not signatures or tamper-proof evidence.
Every state/replay explicitly says `synthetic-simulation`; an observed provenance
label is rejected. No real match evidence is reconstructed or modified.

Pause and reset buttons are edge-triggered. Paused transport ticks still record
input but do not advance play time, body motion, action age or flight age. Reset
restores the original seeded setup while retaining monotonic transport tick.
Shoot and pass commands are also edge-triggered; selection only controls home
players. Device event collection and camera/UI integration remain M1.2/M1.4 work.

## Verification

Run with Node 24+ and pnpm, then `pnpm install --frozen-lockfile`:

```sh
pnpm test
pnpm run typecheck
pnpm run lint
pnpm run test:simulation:mutations
pnpm run test:simulation:browser
```

For browser tests install Playwright Chromium if absent (`pnpm exec playwright
install chromium`). Setting `STANDREAD_TEST_ORIGIN=http://127.0.0.1:3217` also
exercises the existing Night League UI against a separately running local server.
The browser runner bundles/injects the library for verification; it adds no debug
route or instrumentation to the shipped app. It deliberately supplies empty
public-feed responses, exercises the fictional fallback squad, and makes no
claim about live provider availability.

Evidence is in `docs/quality/m1-core/`: browser results plus screenshots at
390 × 900, 768 × 900 and 1280 × 900. Mobile and desktop screenshots were visually
inspected. Movement heads toward −z; keyboard Enter pauses; no horizontal overflow
or page exception occurred. The local production analytics request
`/_vercel/insights/script.js` returns 404 because that Vercel-hosted endpoint is not
available on `next start`. This pre-existing environment-specific console error
is recorded, not suppressed. No zero-console-error claim is made.

Required mutations are applied to temporary copies, never the working source:

| Mutation | Expected detector | Observed |
| --- | --- | --- |
| Use render delta for movement | 30/60/144 Hz per-tick state comparison | KILLED |
| Reverse a coordinate sign | Goal/line/shot spatial alignment | KILLED |
| Remove seed from replay | JSON replay validation | KILLED |
| Give 3D independent player movement | 2D/3D state consistency | KILLED |

The fourth mutation tests the projection boundary, not a future renderer that has
not yet been implemented. An independent reviewer agent examined the exact
17-file `0646fdc4` diff, reran 215 tests and reproduced the airborne-initialization
problem above. Its initial recommendation was request changes. The follow-up
review record is in `STANDREAD-M1-REVIEW.md`; this is not a GitHub approval.

The legacy 199 tests are preserved. New tests cover pure/legacy transition parity,
no body-cache writes from the core, schedules with jitter and delayed renders,
catch-up debt, pause/reset, pass/shoot, possession, analog normalization, spatial
alignment, shared projections, replay validation and changes erased by reset.
Original results at `0646fdc4`: **215 tests pass** (199 legacy + 16 new), TypeScript passes, lint
passes, all four mutations are killed, and `git diff --check` passes. Browser and
Node match at every tick of the seeded 600-tick analog/turn/pass/shot/pause/reset
scenario; final fingerprint is `90be01ac` for seed `334461`. The browser independently
repeats it at 30/60/144 Hz. Node also checks jitter and a delayed render schedule.

Lint is now a real pinned ESLint installation/configuration. It parses all existing
TS/TSX and enforces a conservative baseline; full recommended TypeScript rules
apply to the new simulation, pure movement and possession files. This does not
claim that the entire legacy app meets the full Next/React ruleset. Existing inline
Next/React rule annotations are recognized. A separate typecheck is required
because existing Next configuration still skips build-time type errors.

## Build and performance limits

Cold production build: `pnpm exec next build --webpack`, with a disposable
local-only `BETTER_AUTH_SECRET` and localhost `BETTER_AUTH_URL`, passes. No database
or production credential is used. `.next` was absent before this build (the
earlier generated directory was moved to a private temporary path). Default
Turbopack build is environment-blocked: Google Fonts access initially failed,
then its CSS worker failed to bind a port. Auth correctly refused an earlier
unconfigured production build; no auth bypass or production config change was made.
Next's generated `next-env.d.ts` edits are excluded from the commit.

Browser timing is a two-player core step microbenchmark on Apple M1 Max arm64,
headless Chromium; see the JSON for exact timing and versions. A 0 ms median means
below the browser timer's resolution, not zero computational cost. Bundle figures
in that file describe the injected verification bundle, not an app-route transfer.
The core is not imported into either UI yet. Route JS byte counts are also
recorded; a before/after app budget has not been established. M1's rendered 3D FPS,
frame-time, device-to-visible latency, physical gamepad and animation quality gates
remain NOT RUN pending integration. No 60 FPS or full-M1 completion claim is made.

The final browser sample reports core step p95 about **0.10 ms**, maximum **0.50
ms**, and a verification bundle of 337,686 bytes / 69,145 bytes gzip. Loaded local
Night League route JS was 422,079 encoded bytes / 425,679 transfer bytes at each
tested width. These are measurements, not a before/after budget pass.

## Design/release gate for this increment

No public release or route/UI change. Scope is a non-UI core and a compatible
legacy helper extraction; this table is not a release-wide pass.

| Check | Status | Evidence / applicability |
| --- | --- | --- |
| Q01 domain | N/A | Local test server; no deployment or domain change. |
| Q02 title | N/A | No page/metadata change; legacy view inspected in screenshots. |
| Q03 description | N/A | No public content or metadata change. |
| Q04 icons | N/A | No icon/asset change in core. |
| Q05 OG image | N/A | No shareable page introduced. |
| Q06 canonical | N/A | No route/origin/indexing change. |
| Q07 social preview | N/A | No public sharing feature changed. |
| Q08 404 | N/A | No document routes changed. |
| Q09 loading | N/A | Pure synchronous core; no asynchronous app operation added. |
| Q10 safe errors | PASS | Invalid seed/version/setup/input and corrupt replay reject; UI error presentation is not changed. |
| Q11 headings | N/A | No markup change. |
| Q12 names/alt | N/A | No image/control markup change. |
| Q13 indexing | N/A | Local verification; no indexing/public exposure change. |
| Q14 console | PASS (scoped) | No core/page exceptions; known local Vercel analytics 404 recorded above. |
| Q15 debug | PASS | No client debug output added; test-runner output is deliberate. |
| Q16 maps | PASS (artifact only) | No `.map` files found under cold build `.next/static`; public URLs not tested. |
| Q17 performance | BLOCKED for M1 | Core and route measurements recorded; integrated 3D budget/benchmark remains outstanding. |
| Q18 mobile | PASS (regression) | 390/768/1280: movement and pause work; overflow 0; screenshots inspected. |
| Q19 spacing | PASS (regression) | Existing layout retained; mobile/desktop screenshots inspected. |
| Q20 controls | PASS (scoped) | Legacy movement and keyboard pause tested; core commands tested. Camera/device integration is pending. |

No configured executable authorship hooks were found (only Git sample hooks);
none are bypassed. Git author/committer identity is checked against the existing
repository configuration. No merge, deployment or protected subsystem change is
part of this increment. Remote branch parity and PR result are reported at delivery.
