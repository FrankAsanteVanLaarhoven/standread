# M2.1 controlled review publication

This follow-up preserves the original 219-file integration commit 5c416db8de037a657bb94f776293aafb4642943d unchanged. It adds only an exact branch deployment exclusion and this publication evidence. It supersedes the missing-exclusion portion of publication-preflight/REPORT.md; all hosted release holds remain.

## Pre-push suppression verification

vercel.json now adds `codex/standread-m21-benchmark: false` under git.deploymentEnabled. An independent structural comparison with the original committed JSON removed that one new key and obtained exact equality. All four older exclusions remain; there are no allow rules that match M2.1. Other branches and the main Production behavior are unchanged. No remote project settings, Production, secrets, deployment hooks or domains were modified.

[Vercel Git configuration](https://vercel.com/docs/project-configuration/git-configuration), read for this review, documents branch-specific false values suppressing commit-triggered deployments; unspecified branches remain enabled, and any matching true rule would override a false rule. No conflicting true rule exists here. This is static-policy verification against provider documentation and a live project read, not an independent human approval or a test deployment. No deployment is created to test suppression.

Vercel MCP reads failed/cancelled; read-only authenticated CLI/API succeeded. Filtered live GET confirmed project nq-fin-ui/prj_cClhHMoNAYgzVvjQN9dbzUaLZD0x links the expected GitHub repository, rootDirectory=null, Production branch main, deployHooks=[]. Full pre-push deployment pagination contained nine deployments and no M2.1 branch entry. Filtered account/deployment records live outside the repository at /Users/favl/workspace/standread-deployment-review/m21-publication-preflight/. No environment values were read out or retained.

## Source and tests

Clean starting HEAD and the exact 219-file allowlist were verified against publication-preflight/inventory.json; every inventory hash matched. No accepted gameplay or original evidence bytes were changed. The 290/33 tests, 13 mutations, 12 schedules, 1,200 parity ticks, controls/browser, TypeScript and build evidence were rechecked as retained evidence. Full repository npm run lint was freshly executed successfully (lint.log). Only configuration/documentation changes occur in this follow-up, so no unrelated browser/performance suite is repeated. Normal Git identity/hooks are preserved without bypass.

The local opt-in team mode remains separate from default five-player practice. All 20 local quality dispositions remain architecture-resolution/QUALITY.md, tied to unchanged runtime sources/screenshots. This configuration/documentation increment changes no UI flow; the previous local PASS/N/A reasons apply. Hosted public-release checks remain BLOCKED in RELEASE-AUDIT.md and are not converted to passes by publishing source for review.

## Stack and release inventory

Future M2.1 PR base: codex/standread-m13-movement (5a520b25a32373c17c19a928939974f2a65b2f1d). Current PRs #1–#4 remain open, all report mergeable/CLEAN and successful verify checks at their current heads. No reviewDecision is recorded; that is not approval. PR #3 remains draft. PR #1 targets main; #2 targets PR #1; #3 and #4 both currently target renderer/PR #2, while #3 head is in #4 ancestry. Eventual order #1 → #2 → #3 → #4 requires rechecking bases/diffs after each merge. No PR is merged or retargeted here.

main remains protected=false with repository rulesets=[]. Hosted Gate C and Production/Preview isolation remain unresolved; no access grants or deployments are initiated. Original publication is for GitHub review only, not release readiness.

The current [GitHub deepmerge advisory](https://github.com/advisories/GHSA-gcqx-w48m-w2h4), refreshed during this review, remains low severity, affecting >=4.2.0 <=4.3.1, with no patched version listed. package.json still declares shadcn as a production dependency; lockfile paths include shadcn → deepmerge@4.3.1 and shadcn → @shadcn/registry → deepmerge@4.3.1. Fresh app/lib/components search finds only the shadcn CSS import, no shadcn/deepmerge JS request-path import. That bounds the source-level exposure assessment: untrusted registry/configuration objects passed to tooling can reach the affected merge operation; no affected HTTP path was identified. It does not prove absence from every runtime artifact. No exploit probe, new package audit or accepted risk disposition is claimed. Fix/replacement or explicit disposition remains required before release.

Post-push SHA parity, PR URL, GitHub CI and deployment inventory observations are recorded separately after publication. No merge, deployment, Production change or M2.2 work is authorized by this record.
