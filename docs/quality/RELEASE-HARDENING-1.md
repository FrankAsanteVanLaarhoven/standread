# STANDREAD — RELEASE-HARDENING-1

Verdict: **RELEASE_HARDENING = PARTIAL**. The console guard and seven critical advisory remediations pass local gates. The PR stack remains blocked for release: outstanding high/moderate/low advisories, PR #1 CI, hosted Gate C and deployment/merge authorization are not cleared here.

Scope: local synthetic production compilation and loopback Chromium/PostgreSQL fixtures, macOS Apple M1 Max, Node 25.5.0, pnpm 10.20.0. Branch `codex/standread-release-hardening-1`, based exactly on published PR #2 HEAD `563d9d5ec5e30c2bfadc677e55cfe85939400eb9`. No hosted settings, secrets, resources, deployments, Git pushes or merges changed. Feed/crawler commit `47e020a` is excluded. Auth/session policy and football simulation source are unchanged.

## Runtime error gate

`browser-runtime-guard.mjs` records console message, page URL, source URL/line/column and argument count, uncaught exception message/stack, failed response URL/status/type and failed request attribution. The guard applies to all three regular viewports and WebGL fallback. Unexpected errors fail assertions, rather than merely appearing in a PASS report. The canonical movement wait and its 15-second bound are unchanged.

The single console exception requires a correlated HTTP 404 script response at the exact loopback `/_vercel/insights/script.js` URL, the exact Chromium diagnostic, matching source URL and zero console arguments. An application `console.error` with the same text has arguments and fails. This exception never applies to hosted origins. No broad substring filter is used.

Observed Chromium `net::ERR_ABORTED` requests are retained in evidence. Only a correlated local Analytics 404 cancellation, or an aborted same-origin `/app` fetch with `_rsc`, `next-router-prefetch: 1` and `rsc: 1`, is classified as an expected framework cancellation. Connection errors, script failures, auth requests and unmarked fetches fail. Unit controls prove these distinctions.

Both real-browser negative controls fail the actual responsive runner with the intended console assertion: an injected application error and an Analytics-lookalike application error. The harness checks exit 1, FAIL status and the intended diagnostic, so unrelated startup/syntax/timeouts cannot count as mutation detection. Injection exists only in test scripts, not shipped components. CI runs policy tests and both browser mutations after compilation.

## Critical advisory dispositions

All seven were already present in the baseline; advisory severity is not proof of exploitability. Each is removed from the final lockfile audit without ignores or severity changes. Full prerequisites, dependency paths and compatibility notes: [critical-advisories.json](release-hardening-1/critical-advisories.json).

| Advisory | Package: before → after | Affected range; first patched version | Exposure in reviewed app |
|---|---|---|---|
| [GHSA-p293-qw3h-jr36](https://github.com/advisories/GHSA-p293-qw3h-jr36) | next 16.3.0 → 16.4.3 | >=16.0.0 <16.3.3; 16.3.3 | Windows-hosted server prerequisite; local macOS and Ubuntu CI observed. |
| [GHSA-2xp9-vwfh-vxw4](https://github.com/advisories/GHSA-2xp9-vwfh-vxw4) | next 16.3.0 → 16.4.3 | >=16.0.0 <16.3.3; 16.3.3 | AVIF optimizer prerequisite; `images.unoptimized=true`. |
| [GHSA-vcvr-r3jv-pc5j](https://github.com/advisories/GHSA-vcvr-r3jv-pc5j) | next 16.3.0 → 16.4.3 | >=16.2.0 <16.3.6; 16.3.6 | Attacker-controlled SVG in Node ImageResponse; no such app route/import found. |
| [GHSA-jqcg-44mw-7w3h](https://github.com/advisories/GHSA-jqcg-44mw-7w3h) | proxy-addr 2.0.7 → 2.0.8 | >=1.1.0 <2.0.8; 2.0.8 | Transitive production-listed shadcn → MCP SDK → Express; no app Express/trust-proxy use found. |
| [GHSA-2464-fhr4-w9xw](https://github.com/advisories/GHSA-2464-fhr4-w9xw) | next 16.3.0 → 16.4.3 | >=16.0.0 <=16.4.0; 16.4.1 | glibc SVG optimization prerequisite; optimizer disabled. Next also updates sharp 0.35.3 → 0.35.5. |
| [GHSA-673q-mjm6-r5xr](https://github.com/advisories/GHSA-673q-mjm6-r5xr) | next 16.3.0 → 16.4.3 | >=16.0.0 <=16.4.0; 16.4.1 | Cache Components/use-cache typed-array prerequisite; feature disabled, no app directives found. |
| [GHSA-965c-763c-88jm](https://github.com/advisories/GHSA-965c-763c-88jm) | better-auth 1.6.26 → 1.7.14 | >=1.4.0-beta.18 <1.7.7; 1.7.7 | Magic Link plus OAuth prerequisite; current factory has neither enabled. |

Next and Better Auth are direct production dependencies; proxy-addr remains transitive production-listed (not moved into dev to conceal it). Updates stay within existing major versions. Matching Next ESLint plugin is 16.4.3. npm peer metadata accepts the current React/Next/Drizzle versions. Better Auth compatibility risk was tested with actual historical sessions, including short legacy keys, whitespace-preserving keys and rotation configurations. No policy weakening was needed.

Additional minimal upgrade: direct Zod 4.4.3 → 4.6.7, addressing its collection-validation advisory in the direct application dependency. The separate transitive Zod 3.25.76 in shadcn remains reported; this is not an all-Zod-clean claim.

## Executed verification

| Gate | Result |
|---|---|
| Baseline / after Next / after Better Auth / final unit suite | 247 pass at each stage |
| Runtime attribution policy tests | 9 pass |
| Actual browser negative controls | 2/2 detected, final cold build |
| Existing core / renderer / Pass mutations | 4 + 3 + 4 detected |
| Existing auth mutations | 17 detected |
| Node/Chromium replay | 600 ticks, seed 334461, final hash 90be01ac |
| Local real SDK, TLS, PostgreSQL and auth browser checks | 22 pass, final cold build |
| Responsive training browser | PASS at 390/768/1280; fallback, keyboard, pointer, virtual gamepad, pause/camera/view/replay/export |
| TypeScript / ESLint | PASS |
| Cold Webpack fixture build | PASS after deleting only this worktree's generated `.next` |
| Dependency audit | Critical 7 → 0; production remaining 31 high / 31 moderate / 6 low; full graph 31 high / 32 moderate / 6 low |
| Whitespace | `git diff --check`, staged diff check |
| Authorship / repository policy | Configured user identity retained; no active custom Git hooks, no bypass flags; only intended paths staged |
| Publication / hosted tests | NOT RUN; no push/deployment authorization inferred |

Audit exits nonzero because the remaining advisories are real unresolved findings. [remaining-advisories.json](release-hardening-1/remaining-advisories.json) preserves all remaining advisory IDs, affected/patched ranges and dependency paths. Most tooling-chain findings are pulled through production-listed shadcn; they are not automatically runtime exploits. They require a separate package/path-specific remediation pass before release certification, including any necessary major-version compatibility review. No broad `audit fix`, override or severity suppression was applied.

Cold compilation emits Better Auth schema-validation errors because the established compile-only fixture intentionally references an unreachable reserved database. This was not hidden or disabled; actual database integration passes using verified local TLS and reviewed synthetic schema. Initial sandbox font-fetch failure was rerun with approved network access. An initial integration browser run against stale pre-upgrade build output could not start; final fresh-build integration passes. The first strict browser pass exposed attributed prefetch cancellations; final policy records/classifies these narrowly and passes. These failures were not counted as passing runs.

Evidence: `release-hardening-1/` contains final structured browser/auth/replay/mutation results, critical/remaining advisory inventories and final mobile/desktop screenshots. Full local command logs and raw audits are under `/Users/favl/workspace/standread-deployment-review/release-hardening-1/`. Screenshots at both sizes were opened and visually inspected. Software-WebGL frame samples are not hardware performance or latency certification.

## Required design/release checklist

Classification: local non-indexable training route, tooling/dependency hardening; no public release. PASS entries below are scoped observations, not recertification of unrelated routes or the hosted site.

| Check | Result | Evidence / applicability |
|---|---|---|
| Q01 domain | N/A | Loopback fixture only; no approved production domain changed or asserted. |
| Q02 title | PASS, source scope | Existing `/play` metadata remains descriptive: Standread Play — 3D Training; no metadata changes. |
| Q03 description | PASS, source scope | Specific synthetic-training description retained; no private content in metadata. |
| Q04 icons | BLOCKED for release recertification | Existing original icon retained; icon HTTP/visual test not repeated in this hardening pass. |
| Q05 OG | N/A | Local non-indexable fixture; no public sharing publication. |
| Q06 canonical | N/A | Local fixture; no public canonical or domain fabricated. |
| Q07 social previews | N/A | No public sharing release or platform preview test authorized. |
| Q08 custom 404 | BLOCKED for release recertification | Existing recovery page unchanged; new framework build's 404 recovery flow not retested here. |
| Q09 loading | BLOCKED for release recertification | Existing loading UI retained; slow-network/interruption tests not repeated. |
| Q10 safe errors | PASS, affected scope | Real WebGL-unavailable fallback remains actionable and playable; synthetic auth rejection/TLS/log tests pass. |
| Q11 headings | PASS, affected scope | Mobile/desktop screenshots retain clear H1 and training H2. |
| Q12 names/alt | PASS, affected scope | Browser tasks use named camera, controls, canvas/SVG and buttons. No image/label change. |
| Q13 indexing | PASS, source scope | Existing `/play` noindex,nofollow retained; no hosted indexing certification. |
| Q14 console | PASS, affected scope | Strict three-viewport/fallback assertions and actual negative controls; only documented local resource noise/cancellations retained. |
| Q15 debug | PASS | Instrumentation stays in scripts; no shipped component/application source modified. |
| Q16 maps | PASS, local artifact | Zero `.map` files in `.next/static`; no hosted map exposure claim. |
| Q17 JS budget | PASS, local route budget | Final route encoded JS 514,913 bytes, below existing recorded cap 523,045; above old 505,311. Software draw timings separately recorded. |
| Q18 mobile | PASS, affected scope | Actual 390/768/1280 gameplay flows, zero horizontal overflow; physical devices/latency not tested. |
| Q19 spacing | PASS, affected scope | Final mobile/desktop screenshots visually inspected; established design preserved. |
| Q20 controls | PASS, training scope | Keyboard, pointer, virtual gamepad, pass/shoot, camera/view, pause/reset, replay/export exercised. Unrelated site links not recertified. |

## Publication and outstanding release blockers

Read-only GitHub verification: PR #1 remains OPEN at f7df0f2 with failed core CI; PR #2 remains OPEN at 563d9d5 with green CI. The historical checkout repair (`fetch-depth: 0`, contents:read) is retained in this branch but has not been published/backported to PR #1, so this report does not relabel PR #1 green.

The inherited Vercel exclusion covers only `codex/standread-m1-renderer`, not this hardening branch. Therefore this branch is **not pushed**. Its deployment behavior must be independently verified/suppressed before publication. No Vercel setting was changed here. Existing main merge/Production deployment policy remains unapproved. Hosted Gate C security/browser checks and temporary-access closure remain outstanding; local synthetic tests do not prove live Production/Preview session isolation.

Do not merge, deploy, begin M1.3 or include the unpublished feed/crawler work on the strength of these local results.

## Exact changed paths

- `.github/workflows/football-core.yml`: policy and actual browser negative controls.
- `package.json`, `pnpm-lock.yaml`: targeted security updates and test scripts.
- `scripts/test-training-browser.mjs`: strict normal/fallback runtime guards; movement assertion preserved.
- `scripts/browser-runtime-guard.mjs`, `scripts/browser-runtime-guard.test.mjs`: attribution/classification and nine positive/negative cases.
- `scripts/test-browser-console-mutations.mjs`: two actual-browser negative controls.
- `docs/quality/RELEASE-HARDENING-1.md`: this review and all 20 quality dispositions.
- `docs/quality/release-hardening-1/critical-advisories.json`, `remaining-advisories.json`: advisory evidence.
- `docs/quality/release-hardening-1/auth-results.json`, `browser-results.json`, `console-mutations.json`, `replay-results.json`: executed local verification.
- `docs/quality/release-hardening-1/stadium-390.png`, `stadium-1280.png`: inspected final-build screenshots.
