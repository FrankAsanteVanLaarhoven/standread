Current integration result: **M2.1_INTEGRATION_READY = PASS for the local opt-in single-authority22-player slice**. See [architecture-resolution/REPORT.md](architecture-resolution/REPORT.md) and independent closure for current sources/results. No publication or release action authorized/performed. Earlier sections below remain historical evidence.

Current scoped result (2026-10-29): **M2.1_DESIGN_VERIFIED = PASS for the registered four-defect experimental remediation**, following independent closure. See [remediation/REMEDIATION-REPORT.md](remediation/REMEDIATION-REPORT.md) for final sources, before/after metrics, evidence and limitations. Earlier sections below describe historical v2/HOLD evidence. Production release remains on hold; nothing committed or published.

# Standread — M1 release audit and M2.1 preparation

Verdicts: **M1_RELEASE = HOLD**; **M2.1_BENCHMARK = LOCAL_PROTOTYPE**, not full M2.1 or tactical acceptance.

## Release track

All four published PR heads have green verify checks. No submitted GitHub reviews exist, PR3 is draft, main reports unprotected, and main integration is deployment-capable. Live Vercel project metadata refresh returned403; do not treat historical settings as current verification. Hosted Gate C/access-grant closure and the remaining low deepmerge advisory disposition remain open. Recommended eventual order PR1 → PR2 → PR3 → PR4, verifying/retargeting each stacked diff after integration. No merge or deployment authorized/performed. Detailed exact heads, ancestry and findings: RELEASE-AUDIT.md.

## Local prototype and measurements

Separate worktree `/Users/favl/workspace/standread-m21-benchmark`, branch `codex/standread-m21-benchmark`, based on `5a520b25a32373c17c19a928939974f2a65b2f1d`. New experiment files only; all existing application, simulation, dependencies and deployment policy files untouched. Local changes have not been committed or published. Source identity is bound by source-manifest.json and browser source/bundle hashes.

- 22 players, mirrored4-4-2 roles, deterministic support/chase and basic keeper tracking; one existing motor per body and one existing contact adjudication per tick.
- 264 legacy tests and11 focused tests pass;8 prototype mutations detected, plus browser freeze/lag negative controls. TypeScript and scoped ESLint pass. Saved logs include failures encountered and later corrections.
- Node warmed step timing,10000 samples: p50 0.119 ms, p95 0.149 ms, p99 0.226 ms. Excludes rendering/hashing.600-tick complete replay verification p95 217.42 ms (25samples; includes two traversals/hashing).
- AppleM1Max / ANGLEMetal / Chromium156.0.8078.4,1920×1080 actual framebuffer,DPR1,30.004 seconds: 119.98 first-draw submissions/sec; p50/p95/p99 intervals 8.3/9.4/10.4 ms, including boundary gaps. CPU submission cadence, NOT completed/presented FPS or GPU frame time.
- Measured interval simulation advanced 1801 ticks vs 1800.26 expected. Both teams moved; debt 6.77 ms. Frozen and accumulating-debt drivers were independently rejected.
- Node/Chromium180-tick replay matches: final `b695c3a6`, trajectory `07818d06`. Browser30/60/144Hz and Node jitter/schedule coverage; no cross-engine universal bitwise claim.
- Raw minified local bundle 1701867 bytes, source maps disabled. This is not a production route transfer measurement or accepted app bundle budget.
- Actual desktop/mobile screenshots inspected.390px portrait letterboxes full pitch; no claim of usable mobile manual gameplay. Runtime errors absent; intentional WebGL-disabled recovery,404 and pending script loading exercised.

## Reproduce

From the worktree (dependencies reused read-only from M1.3 node_modules):

```sh
node --experimental-strip-types --test experiments/m21/team.test.ts
node scripts/test-m21-mutations.mjs
node --experimental-strip-types experiments/m21/benchmark.ts
node scripts/benchmark-m21-browser.mjs
```

The last command starts a temporary loopback-only server and headed Chromium, measures and overwrites local evidence, then closes both. It does not deploy or leave a permanent demo server. Existing product demo/runtime untouched.

## Review and next implementation boundary

Independent review found side-adapter tie-priority and permissive browser-progress flaws. They were fixed with tied-looseball regression, an eighth mutation, elapsed-time/debt/body checks and two browser faults. Independent reviewer closure is recorded in INDEPENDENT-REVIEW.md: both blockers closed for the local benchmark, final source hashes matched and11 tests independently passed. Original findings remain in REVIEW-INITIAL.md. No Astra service was available; independent Codex agents reviewed the work, not Astra.

ARCHITECTURE.md supplies the proposed versioned actor-action contract and incremental implementation plan. The experimental home/away action adapter is not a recommended production API. A production V3 team-action contract must preserve V1/V2 replay fixtures, remove home-only action assumptions explicitly, integrate policies into the existing authority and add scenario-driven tactical acceptance.

No scoring, offside, fouls, restarts, keeper saves/catching, advanced tactical credibility, live tracking or manual full-match input is established. Input latency not measured. Keeper collision constraints, setup-order bias, simplistic passes and noncryptographic hashes remain limitations. Full Next build not repeated because production files and dependencies are unchanged; the experimental renderer bundle was compiled and executed. All20 local applicability checks are recorded in QUALITY.md; no public release certification claimed.

Stop boundary honored: no publication, GitHub PR changes, deployments, merges, Production modifications, feed/crawler publication or Unreal integration.

## Second football-behavior verification

See [BEHAVIOR-VERIFICATION.md](BEHAVIOR-VERIFICATION.md) and behavior-audit.json for the 2026-10-29 diagnostic follow-up. **M2.1_DESIGN_VERIFIED = HOLD**: long loose-ball pursuit, excessive possession switching, pressure-insensitive pass choice and dense-cluster separation need bounded acceptance and implementation work. Three-seed 600-tick intermediate schedule replay comparisons pass. No production rules, UI or release state changed; no commit, publication, merge or deployment performed. This follow-up was not separately independently reviewed.
