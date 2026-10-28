# STANDREAD M1.2 — Pass input remediation

Verdict: **M1.2_READY_FOR_PR** for local source review. No push, deployment or merge performed; this is not public release certification.

Branch: `codex/standread-m1-renderer`. Reviewed parent: `fa38a5761a340d723e9e85b8d0562e9552419aaf`. The remediation commit is the commit introducing this record; get its exact SHA with `git log -1 --format=%H -- docs/quality/STANDREAD-M1.2-PASS-REMEDIATION.md`.

## Defect and correction

Before correction, one uninterrupted E hold generated passes at ticks **1,45,89,133,177** in 180 ticks. The nearest target changed after possession transfer, creating a new canonical target edge despite no new physical activation.

`PassAction` now retains the activation target at the shared device-input boundary. Keyboard, on-screen controls and standard gamepad feed the same action policy used by both training views. Possession, selection and camera changes cannot rearm it. Only observed release or explicit session reset rearms the action. Replay resets device-session state but consumes only its recorded canonical inputs.

Independent review caught a paused-release edge case in the first candidate. The final adapter observes physical releases even while transport is paused, including synchronous keyboard/pointer releases. If a release/repress occurred before another simulation tick, the next recorded input is neutral before emitting the new target. No canonical state is mutated during pause. Quick Pass pulses remain queued until that neutral rearm tick is consumed. An uninterrupted hold through pause emits no new pass on resume.

Football rules, replay format/rules version, renderer, authentication, backend and hosted configuration are unchanged. `play-training.tsx` changes only shared input observation/queued actions; no Pass logic was added to `play-stadium.tsx`.

## Executed acceptance gates

| Gate | Result |
|---|---|
| Initial defect reproduction | Five passes from one180-tick hold, reproduced before editing |
| Focused session tests | 16/16 pass |
| Renderer authority guard | Pass; source guard rejects deviceInput/stepSimulation/advanceClock/session.advance calls in stadium |
| Full unit suite | **247 passed**, zero failures/skips |
| TypeScript / ESLint | Pass / Pass |
| Production compilation | Pass, isolated Webpack fixture build, initial .next moved outside worktree; network retry needed for existing Google Fonts after sandbox DNS failure |
| Browser input regression | Pass at390/768/1280 widths; desktop/mobile screenshots opened and inspected |
| Long Pass holds | Keyboard, on-screen pointer and virtual gamepad: one activation per press; three intended activations each across long hold, possession transfer, pause/camera/resume, release/repress and paused release/repress |
| Complete deterministic trajectory | 601 state hashes and complete events match across nine runs:2D/3D/alternating views ×30/60/144Hz; includes paused release/repress; JSON replay verified |
| Existing cross-runtime replay | Chromium/Node600ticks, seed334461, final hash90be01ac; per-tick hashes match |
| New Pass mutations | **4/4 detected**, each separately against its intended assertion |
| Existing renderer/core mutations | **3/3 +4/4 detected** |
| Whitespace | git diff --check passes |
| Independent review | APPROVED; no concrete source blockers remain; read-only reviewer reran17focused/authority tests and quick-pulse probes at30/60/144Hz |

New mutations: M1 removes target retention; M2 rearms after controlled-player/possession change; M3 ignores release forever; M4 injects Pass-triggered simulation advancement into the renderer. The runner verifies mutation application, intended assertion failure, and absence of missing-module/syntax/file errors. M4 is a source architecture guard; it is not represented as a GPU/runtime mutation proof.

## Reproduction and evidence

```sh
pnpm run test:renderer
node --experimental-strip-types --test lib/league/renderer-authority.test.ts
pnpm run test:pass:mutations
pnpm test
pnpm run typecheck
pnpm run lint
pnpm run test:renderer:mutations
pnpm run test:simulation:mutations
pnpm run build:auth:fixture
pnpm run test:renderer:browser
pnpm run test:simulation:browser
git diff --check
```

Use an isolated worktree for the cold build when the user's local demo is running. The fixture build uses reserved synthetic origins and an unreachable fixture database; never deploy its output. Browser tasks start/stop an ephemeral loopback server automatically. Network access is needed for existing next/font dependencies; browser execution needs loopback/browser-launch permissions.

Portable evidence: [browser results](m1-pass-remediation/browser-results.json), [mobile screenshot](m1-pass-remediation/stadium-390.png), [desktop screenshot](m1-pass-remediation/stadium-1280.png). Complete local command logs and cross-runtime JSON are under `/Users/favl/workspace/standread-deployment-review/m12-pass-remediation/`.

## Global quality checks — scoped input correction

Local non-indexable prototype; unchanged discovery/branding/recovery features are explicitly outside this input-only change. Original renderer evidence remains in STANDREAD-M1.2.md and must not be mistaken for new public-release verification.

| Check | Result | Evidence / applicability |
|---|---|---|
| Q01 Production domain | N/A | Local source correction, no public deployment authorized. |
| Q02 Page titles | N/A | No route/title changes; this patch only changes shared Pass input and tests. Original renderer metadata evidence retained. |
| Q03 Meta descriptions | N/A | No metadata/content publication change; existing private/local metadata retained. |
| Q04 Favicon/icons | N/A | No asset/icon changes; unchanged existing branded icon. |
| Q05 Open Graph | N/A | No public sharing/release. |
| Q06 Canonical | N/A | No public indexable origin or routing change. |
| Q07 Social previews | N/A | No social publication authorized. |
| Q08 Custom404 | N/A | Recovery routing unchanged by input remediation; not independently recertified here. |
| Q09 Loading | N/A | No loading operations or graphics-loading changes. |
| Q10 Safe errors | PASS(scoped) | Browser replay verification and WebGL fallback recovery pass; no new auth/network error behavior introduced. |
| Q11 Headings | PASS | Mobile/desktop screenshots retain page H1/training H2, unchanged by patch. |
| Q12 Names/accessibility | PASS(scoped) | Named Pass/control region and keyboard/button input exercised; no full assistive-technology claim. |
| Q13 Indexing | N/A | No route/indexing changes; existing local training noindex retained; no sitemap publication. |
| Q14 Console | PASS(scoped) | Zero page exceptions; only explained existing localhost Vercel Analytics script404 in each viewport, preserved in report. Console is not claimed completely empty. |
| Q15 Debug output | PASS | No shipped console/debug instrumentation added; test diagnostics remain in scripts. |
| Q16 Source maps | PASS(local artifact) | Isolated build static tree contains no .map files or sourceMappingURL references; no hosted map-exposure certification. |
| Q17 JS/performance | PASS(scoped) | Measured505193encoded routeJS bytes vs independent parent504983(+210bytes), below recorded523045budget. No dependencies added. Short softwareWebGL samples17–26FPS; hardware120FPS from parent review not remeasured or substituted for latency. |
| Q18 Mobile | PASS |390/768/1280 browser task runs, zero horizontal overflow; new screenshots visually inspected. Pointer-driven touch, not physical-device certification. |
| Q19 Spacing | PASS | New mobile/desktop screenshots retain established layout/style; no visual source changes. |
| Q20 Controls | PASS | Continuous-hold suppression, rearm, pause/camera, paused release, pointer/gamepad, replay/reset/download tasks pass. |

## Remaining limits

Physical gamepad/mobile touch hardware and input-to-photon latency were not measured. The scene remains five-player synthetic training with stationary opponents. Live data, auth isolation, hosted CI/deployment and Production-to-Preview sessions were not tested or changed. The existing local Analytics404 is classified, not suppressed. Nothing here authorizes push, deployment or merge.
