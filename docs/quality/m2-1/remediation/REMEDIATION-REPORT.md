# Standread M2.1 football behavior remediation

**M2.1_DESIGN_VERIFIED = PASS for the registered four-defect experimental acceptance scope.** Independent closure: [INDEPENDENT-REVIEW.md](INDEPENDENT-REVIEW.md). This supersedes the earlier behavioral HOLD only for those fixtures; realistic football intelligence and production/release acceptance remain unestablished.

Date: 2026-10-29. Worktree `/Users/favl/workspace/standread-m21-benchmark`, branch `codex/standread-m21-benchmark`, unchanged HEAD `5a520b25a32373c17c19a928939974f2a65b2f1d`. No commit, push, PR change, deployment, merge or M2.2 work. Production `lib/`, app, components, workflows, dependencies and deployment policy remain untouched. Experimental rules advance explicitly from `fixed60-v2` to `fixed60-v3`; baseline snapshots preserve v2 and its original tests. Production replay rules are unchanged.

## Reproduction, decisions and corrections

Before corrections, reran seeds4/42/43 for1800ticks, the original marked receivers and dense22 fixture. [traces-before.json](traces-before.json) records event-level holder/ball transitions, nearby body geometry, chase targets and ten dense-recovery steps. [PREREGISTRATION.md](PREREGISTRATION.md) was written after those observations and before fixes, with scenario bounds and rationale. No thresholds were relaxed after testing.

1. Recovery failed because target clamps stopped at x±30/z±48, while the ball remained in the playable pitch outside those targets. Seed4 ended with a stationary ball at z50.6562 and nearest outfielder2.52985m away, beyond0.6m claim range. Experimental motor bounds and target bounds now agree on a0.32m body-radius inset. Pursuit uses a deterministic velocity lead capped at one second; low balls still require the authoritative acquisition geometry and existing release-owner eligibility. There is no renderer or wall-clock decision state.
2. Possession oscillated because the held-ball rival test unconditionally transferred ownership on proximity, even when both actors stayed in the same contest. New `interaction.blockedClaims` survives ownership changes and replay serialization. Losing/nearby contestants must leave the1.2m contest area before they can reacquire through0.6m entry. Valid exit/reentry can tackle on the next tick: no new timed possession immunity. Existing pass-release/contact timing remains intact.
3. Passing ignored geometry because the receiver was selected by tick/seed/list index. Candidates now use whole-segment lane clearance, receiver pressure, capped nearby free space, attack progress and distance. Marked or obstructed options are rejected; stable setup order resolves equal scores, and no viable candidate means retention. Free space is a static geometric proxy, not a learned tactical/reachability model.
4. Three separation sweeps left residual overlap and coincidence normals formed long chains. Local avoidance adjusts wishes before the motor. Experimental separation projects deterministic canonical pairs until convergence tolerance or512sweeps. Singular full-squad pile-ups first receive a compact canonical lattice inside pitch limits. Normal non-overlapping play has bounded per-tick displacement; impossible initial coincidence has its separately registered4m recovery bound. Solver changes live only in the experimental interaction fork.

## Before/after results

Each row is the same seeded autonomous start and1800simulation ticks (30seconds). Full comparison: [comparison.json](comparison.json), [before.json](before.json), [after.json](after.json). Final event traces: [traces-after.json](traces-after.json).

| Seed | Total loose ticks before → after | Longest loose episode before → after | Team possession changes before → after | Reacquisitions before → after | Pass contacts before → after |
|---|---:|---:|---:|---:|---:|
| 4 | 1790 → 1072 | 1790 → 406 | 0 → 1 | 0 → 9 | 1 → 10 |
| 42 | 982 → 1424 | 403 → 454 | 278 → 3 | 6 → 7 | 7 → 8 |
| 43 | 1181 → 1254 | 432 → 454 | 239 → 4 | 4 → 9 | 4 → 9 |

Team change compares successive non-null held sides, including across loose intervals. Reacquisition means loose→held. Pass contact means release, **not completed reception**. Seed42/43 total loose time and longest episodes increased: reduced ownership oscillation is not evidence that every aspect of possession quality improved. This remains a simple autonomous prototype.

| Original failing fixture | Before | After |
|---|---|---|
| Home/away original marked receiver7 | Receiver7 still chosen | Receiver10 chosen instead on both sides |
| Mark newly preferred receiver10 | Not part of original report | Both sides switch to receiver6 |
| Mirrored objectively safer receiver fixture | Pressure absent from policy | Safer viable receiver chosen by authoritative step |
| Near-passer/near-receiver lane obstruction | Initial correction missed first5% | Entire segment checked; independent0.7m probes rejected |
| Dense22 central min separation after one step | 0.002764402m | 0.6400002m |
| Dense22 at all corners | Initial correction exceeded4m relocation | Independent maximum3.620388m, min0.6400002m |
| Ordinary seeded minimum separation | ≈0.64m, within1µm | ≥0.640000198m; no below-threshold ticks |

The reviewer-added lane-origin, four-corner and integrated-avoidance tests extend the original fixtures while retaining their thresholds. Initial independent HOLD findings are preserved in [INDEPENDENT-REVIEW-INITIAL.md](INDEPENDENT-REVIEW-INITIAL.md); closure independently reproduced both fixes.

## Acceptance and adversarial evidence

- **264/264 existing production unit tests pass**, `legacy-tests.log`.
- **33/33 local tests pass**: eleven original baseline cases preserved unchanged except import path; eleven corrected prototype invariants; eleven behavior cases, `tests-third.log`. Corrected prototype composition imports the local interaction/motor and uses the new selector rather than the obsolete receiver index; other assertions are retained. Its one direct composition fixture still has old pursuit clamps and omits avoidance in its reconstructed wishes, so it supplies limited coverage; dedicated behavior fixtures exercise those mechanisms and their integration.
- **12/12 extended replay comparisons pass**: seeds4/42/43 ×30/60/144Hz/jitter,600intermediate hashes each. Independent reviewer regenerated them and all three1800tick final hashes/traces, plus1800JSON round-trip and next-step equivalence checks.
- **15/15 targeted corrected-rule mutations detected**, each with a passing designated unmutated test and the expected behavioral/schema assertion: [mutations.json](mutations.json), `mutations.log`. Five disable pursuit, eligibility, pressure choice, converged separation and integrated avoidance; two restore the reviewer-discovered lane/corner bugs; eight retain prior replay/axis/away/authority faults. Double-interaction source-count assertions are removed from that mutant so a body-state mismatch is required. Import/parse errors are rejected as kills.
- **8/8 original v2 mutations still detected**, `baseline-mutations.log`. Original runner now targets frozen baseline files; current-rule mutations use the new runner.
- Full project TypeScript and scoped ESLint pass (exit0, empty `typecheck.log`/`lint.log`). Existing Node module-type inference warning remains CLI-only.

## Performance and browser evidence

Five paired, alternating-order batches, each with2000warmup and10000measured steps per engine: [performance-after.json](performance-after.json). Median step p95 **0.131916ms baseline → 0.147875ms corrected**, ratio **1.120979 (+12.1%)**. Both registered gates pass: ratio≤1.25 and absolute p95≤0.25ms. This is a measured cost increase within the declared no-material-regression tolerance, not zero slowdown. Stepping excludes replay hashing and rendering. The final comparison binds all four corrected source hashes. The independent reviewer inspected measurements but did not independently rerun timing.

[Browser evidence](browser-benchmark.json): AppleM1Max, Chromium156, ANGLEMetal, actual1920×1080framebuffer atDPR1,30.0042seconds. Simulation advanced1800ticks versus1800.252expected, with10.13ms final debt; all11actors on both sides changed position. **119.983 draw submissions/s**, submission-interval p95 **9.3ms**. These are CPU submission observations, not completed/presented GPU FPS, GPU frame time or input latency. Raw minified local bundle1,705,473bytes (previous1,701,867; +3606bytes); not a production-route transfer measurement.

Node/Chromium180tick replay final `7b01d54e`, trajectory `da90caef` match; browser30/60/144Hz schedule probes match. Frozen driver0ticks and lagging driver31ticks/~491msdebt were rejected. Runtime errors array is empty. Desktop1920×1080 and mobile390×844 screenshots were inspected: complete pitch, no overflow, portrait letterboxing and readable benchmark heading. Tiny portrait players are not accepted mobile gameplay. Loading, WebGL-disabled recovery/focus, icon and404 checks passed in the unchanged harness behavior.

Browser harness source remains separate from original evidence and includes all experimental helper hashes. Sandbox initially rejected localhost binding; the authorized loopback rerun succeeded and closed its browser/server. Separate read-only Codex review initially required authorized process startup outside the sandbox. No review approval rejection occurred.

## Changed files

Paths below are relative to repository root. Initial M2.1 work was already untracked, so Git HEAD does not identify either experiment; use the manifests.

| Purpose | Files |
|---|---|
| Corrected authority | `experiments/m21/team.ts`, new `tactics.ts`, `interaction.ts`, `motor.ts` |
| Tests | Updated `experiments/m21/team.test.ts`; new `behavior.test.ts`; frozen `team.baseline.ts`, `team.baseline.test.ts` |
| Reproduction/measurement | New `trace-behavior.ts`, `behavior-audit.baseline.ts`, `behavior-remediation.ts`, `performance-remediation.ts` |
| Historical entrypoints | `experiments/m21/behavior-audit.ts`, `benchmark.ts`, `scripts/test-m21-mutations.mjs` now explicitly target frozen v2 |
| Corrected runners | New `scripts/test-m21-behavior-mutations.mjs`, `scripts/benchmark-m21-remediation-browser.mjs` |
| Records | `docs/quality/m2-1/remediation/` traces, metrics, preregistration, review, logs, screenshots and final manifest; current-state links in existing reports |

`browser.tsx` and original browser harness are unchanged. Experimental fork duplication is intentional isolation; production adoption needs a separately reviewed versioned actor-action contract rather than copying these files into the shared engine.

## Reproduce current verification

```sh
node --experimental-strip-types --test experiments/m21/behavior.test.ts experiments/m21/team.test.ts experiments/m21/team.baseline.test.ts
node --experimental-strip-types experiments/m21/behavior-remediation.ts
node scripts/test-m21-behavior-mutations.mjs
node scripts/test-m21-mutations.mjs
node --experimental-strip-types experiments/m21/performance-remediation.ts after
node scripts/benchmark-m21-remediation-browser.mjs
npm test
./node_modules/.bin/tsc --noEmit --incremental false
```

Writers regenerate only local evidence. `after.json` was generated before independent closure and retains a provisional HOLD classification; the final scoped verdict is this report plus independent closure. Do not reinterpret old source-manifest.json, old timing/UI evidence or the original HOLD report as evidence for corrected rules.

## Remaining limits and release boundary

This is bounded scenario acceptance, not credible full-match AI. Keeper saves/catching, match laws/restarts, pass-completion quality, marking/coverage/formation credibility, manual human-input replay and latency are not established. Higher-speed moving-ball interception, nonvisual gameplay equivalence, broad device/browser coverage, arbitrary invalid cluster guarantees and adversarial replay authenticity remain outside the proof. Existing 32-bit fingerprints provide regression detection, not security. The lattice resolves an invalid full-squad singularity; it is not ordinary football movement.

All20 checks are dispositioned in [QUALITY.md](QUALITY.md). No public-release quality claim is made. Branch protection, deployment-capable main merges, hosted GateC and documented deepmerge disposition remain release holds from the prior audit; live external state was not refreshed. No merge/deploy authority is implied by this experimental PASS.
