# STANDREAD — release continuation

Verdict: **STANDREAD_RELEASE = PARTIAL**. This record supersedes the remaining-audit and PR #1 CI status in RELEASE-HARDENING-1.md; the original reviewed commit 48f9233 remains intact in history.

## Publication safety and CI repair

Read-only Vercel inspection confirmed project nq-fin-ui (`prj_cClhHMoNAYgzVvjQN9dbzUaLZD0x`), GitHub repository FrankAsanteVanLaarhoven/standread, repository root, production branch main, Git deployments enabled and existing authentication protection intact.

`git.deploymentEnabled` now has exact false entries for `codex/standread-m1-core`, `codex/standread-m1-renderer` and `codex/standread-release-hardening-1`. Previously only renderer was excluded on the hardening branch. No wildcard, project-wide setting, deployment protection, environment variable or Production resource changed. All unspecified branches retain Vercel's default behavior. This is a Git trigger exclusion, not an ignored build. The documented semantics were rechecked at https://vercel.com/docs/project-configuration/git-configuration . Rollback: remove only the applicable exact entry through review; this re-enables deployments and requires separate deployment authorization.

PR #1 failed in `Local synthetic authentication integration and browser tests`, `scripts/test-auth-isolation.mjs:129`: historical `git show a677b558...:lib/auth.ts` returned 128 in the shallow checkout. Commit `16e1bb8e6f765cefec584189452dc597e9fe4369` adds only `fetch-depth: 0` and the exact core-branch deployment exclusion. Historical/session/security tests and contents:read workflow permissions are preserved. Local unit, TypeScript, lint, build and 22 authentication checks pass. The actual published SHA passed GitHub workflow https://github.com/FrankAsanteVanLaarhoven/standread/actions/runs/40742301475 . No deployment record was created for this SHA (nine records before and after).

The new PR #1 base exposed a workflow-comment conflict and add/add vercel.json conflict in PR #2. Branch reconciliation commit `756654e50bd08f27c0ef19c349bc0191a3477222` retains PR #2's already-green full-history workflow and unions core/renderer deployment exclusions. Gameplay, input, auth and dependency files on PR #2 are unchanged by this reconciliation. This is base integration into a review branch, not merging either PR into main. CI is separately checked on its published SHA.

## Advisory inventory and remediation

The original production audit's 68 findings and full graph's 69 findings deduplicate to **67 GHSA IDs across 17 packages**. Repeated dependency paths/versions are not separate vulnerabilities. Every unique advisory is assessed in [advisory-inventory.json](release-continuation/advisory-inventory.json), with installed before/after versions, affected/patched ranges, all dependency paths, prerequisites, source-based production reachability, limitations and remediation. [ADVISORIES.md](release-continuation/ADVISORIES.md) groups by package.

No affected HTTP request-path use was identified for the remaining vulnerable build/CLI packages. This is a bounded static assessment, not proof of universal non-exploitability. Evidence includes source imports/configuration and dependency paths. External-file traces alone cannot rule out bundled code. The runtime imports direct patched Zod 4; shadcn is consumed through `app/globals.css`'s static CSS import, not its CLI/MCP JavaScript. Build/CLI processing of malicious configuration, selectors, registry content or source maps remains a separate risk.

Compatible upstream updates: shadcn 4.10.0 → 4.23.0 and direct build PostCSS 8.5.6 → 8.5.32. The maintained shadcn release replaces the old MCP SDK/Zod 3 dependency chain, uses its supported SDK package, and preserves the CSS export. No forced Zod 3→4 or SDK 1→2 transitive override was used. Old Hono/Express/AJV/qs/YAML chains disappear through upstream dependency changes; they were not hidden from audit or relabelled development-only.

Remaining pinned build-tool patches are explicitly scoped to their old installed versions: brace-expansion@5.0.6 → 5.0.12; nanoid@3.3.16 → 3.3.20; baseline-browser-mapping@2.9.19 → 2.11.0; source-map-js@1.2.1 → 1.2.2. These stay within existing major versions and are actual package replacements, not audit exceptions. The lockfile records exact integrity/resolution data. CSS build/browser regressions pass.

Final production and full-graph audits: **0 critical, 0 high, 0 moderate, 1 low**. 66 of the original 67 unique advisories are absent from the final audit. The retained finding is [GHSA-gcqx-w48m-w2h4](https://github.com/advisories/GHSA-gcqx-w48m-w2h4), deepmerge 4.3.1 through shadcn; no patched version is published. Prototype poisoning requires attacker-controlled objects reaching deepmerge. No app request-path import was found, but CLI use on untrusted input remains unsafe. Keep the finding visible, avoid using the CLI on untrusted registry/configuration objects, and require an upstream replacement/fix or explicit risk decision before public release. No risk acceptance is claimed here. `pnpm audit` still exits nonzero for this real unresolved finding.

## Executed local verification

- 247 unit tests and nine runtime-attribution tests pass after final patches.
- TypeScript and ESLint pass; cold Webpack fixture compilation passes.
- 11 gameplay and 17 authentication mutations detected.
- Actual browser suite passes at 390/768/1280, including WebGL fallback, canonical movement, pause, camera/view invariance, replay/export and virtual gamepad.
- Both actual-browser console negative controls are detected; the bounded movement wait is unchanged.
- 22 local SDK/TLS/database/auth browser checks pass, including historical sessions and cross-environment synthetic rejection.
- Final mobile/desktop screenshots were opened and visually inspected; zero horizontal overflow. Encoded route JS is 514,913 bytes, unchanged from the previous hardening build and below the existing 523,045-byte route cap. Software WebGL sampling is not a hardware or latency claim.
- No static source-map files found. Generated next-env.d.ts changes restored; no compiled fixture artifacts are committed or deployed.
- Authorship identity and normal Git hooks preserved; whitespace checks applied. The feed/crawler commit 47e020a is excluded.

Evidence: `docs/quality/release-continuation/` contains structured final browser/auth/mutation results, inventories and inspected screenshots. Full raw audits/build/test logs live in `/Users/favl/workspace/standread-deployment-review/release-continuation/`. No secrets are included.

## Hosted Gate C — BLOCKED, not recertified

The existing Preview is READY at deployment `dpl_A53EEXh7NDj8ViHunbMN3TkBmSeP`, source f7df0f2; its URL is https://nq-fin-jlp01q8zd-frank-asante-van-laarhovens-projects.vercel.app . It is not a deployment of the hardening or CI-repair source. An unauthenticated /sign-in request redirects to Vercel authentication. The deployment API omits protectionBypass; omission and ordinary protection do not establish revocation of the previous temporary grant. No new grant or bypass was created. The requested user confirmation of closure remains pending.

The initial direct Neon metadata request returned HTTP 401. The cached Neon CLI subsequently refreshed its session successfully. Current metadata verifies project `curly-tooth-53951485`, name standread, organization `org-mute-salad-52656912`, London `aws-eu-west-2`, and ready Preview branch `br-shy-hat-zaihwzxn` named preview-pr-1. No connection URI or database credentials were fetched; no infrastructure was changed. This metadata does not establish the actual hosted application's database connection, restricted-role grants or live TLS; Gate B's historical SQL evidence is not relabelled current.

Consequently hosted auth initialization, actual database identity, cookies, origins, console errors and gameplay are **NOT RUN in this continuation**. Local synthetic results do not substitute. Live Production-to-Preview session isolation remains untestable without a live Production database. No Preview/Production deployment, alias or merge occurred. Confirm access-grant closure, then use a separately approved, scoped Preview-access/deployment procedure to recertify the approved hosted SHA.

## Design/release quality gate

Classification: local dependency/configuration hardening with responsive regression testing; public release and hosted certification remain blocked. Source-scoped PASS does not imply all application routes passed.

| Check | Result | Evidence / applicability |
|---|---|---|
| Q01 domain | N/A | No public deployment or domain change; loopback fixtures only. |
| Q02 titles | PASS, source scope | Existing product-specific /play metadata preserved. |
| Q03 descriptions | PASS, source scope | Specific non-sensitive synthetic-training description preserved. |
| Q04 icons | BLOCKED for release recertification | Original icon retained; icon HTTP/visual checks not repeated. |
| Q05 OG image | N/A | Non-indexable local fixture; no public sharing release. |
| Q06 canonical | N/A | No production canonical/domain fabricated for local tests. |
| Q07 social preview | N/A | No public distribution/platform preview tested. |
| Q08 404 | BLOCKED for release recertification | Recovery route unchanged; not recertified on hosted build. |
| Q09 loading | BLOCKED for release recertification | Existing loader retained; slow-network/interruption cases not repeated. |
| Q10 errors | PASS, affected local scope | Actionable WebGL fallback and actual auth/TLS rejection checks pass. |
| Q11 headings | PASS, local scope | Final screenshots retain clear H1/H2 and readable hierarchy. |
| Q12 names/alt | PASS, exercised controls | Browser uses named buttons, selector, region and SVG; no label/image changes. |
| Q13 indexing | PASS, source scope | /play noindex/nofollow retained; no hosted indexing claim. |
| Q14 console | PASS, local scope | Strict error assertions and both actual negative controls pass; explained local Analytics noise retained. |
| Q15 debug | PASS | No shipped application instrumentation/debug output added. |
| Q16 source maps | PASS, local artifact | Zero maps in .next/static; no hosted exposure claim. |
| Q17 performance | PASS, local budget | 514,913 encoded JS bytes below recorded 523,045 cap; no hardware latency claim. |
| Q18 mobile | PASS, sampled scope | Actual tasks at 390/768/1280 and zero overflow; physical device not tested. |
| Q19 spacing | PASS, sampled scope | New shadcn CSS build inspected on mobile/desktop; existing layout preserved. |
| Q20 controls | PASS, training scope | Input, pause/reset, camera/view, replay/export and virtual gamepad exercised; unrelated links not recertified. |

## Remote Pass observation correction

PR #2 reconciliation run 40751146935 failed `keyboard: hold must not pass back` (captain versus support); the initial hardening run 40751707300 passed. A deliberately delayed 3.5-second input command reproduces the failure with unchanged gameplay: the old hold deadline was measured before input delivery. The corrected runner waits for canonical support reception (15-second bound), then observes all 180 hold ticks. Exact three-pass replay assertions and movement timeout remain intact. Delayed input now passes across keyboard/pointer/gamepad; deliberately dropping the Pass key fails the reception wait after 15 seconds. Structured before/after/drop results are retained. No simulation, input latch or shipped UI logic changes were made.
