# Standread release integration audit

Date: 29 October 2026. Reviewer: Codex, independent integration reviewer, not Astra.

**Verdict: HOLD for release and main integration.** All four published heads have successful `verify` checks, but that is neither review approval nor hosted release certification. No merge, push, deployment, hosted test access, protection change, database access or hosted mutation was performed. The only intended write is this local report. Repository working tree was clean when inspected.

Scope: `/Users/favl/workspace/standread-m13-movement`, its release-continuation and M1.3 quality records, and `/Users/favl/workspace/standread-deployment-review`. Read `/Users/favl/DEVELOPMENT_QUALITY.md`. This is an evidence/ancestry audit, not a new implementation or runtime certification. No test/build suites were rerun and no screenshots were newly generated.

## Findings requiring release decisions

1. **Main integration can trigger Production; review-branch exclusions do not protect main.** Current source excludes exactly core, renderer, hardening and movement branches. None excludes `main`; main currently has no `vercel.json`. Last recorded Vercel metadata identifies `main` as Production branch and Git deployments as enabled. Therefore treat every main merge/push as deployment-capable until an authorized operator verifies and establishes the intended release controls. No main integration is authorized by this audit. A filtered GET-only Vercel project request in this audit returned **403**: current hosted Git policy/protection could not be independently refreshed. Historical metadata must not be represented as live confirmation.
2. **GitHub main has no observed protection enforcement.** Live branch API returned main SHA `c147cff7eaf6e3ee207b98db897dd7c478804820`, `protected:false`, protection `enabled:false`, required checks enforcement `off`, and empty check contexts. Protection endpoint returned 404 “Branch not protected”; repository rulesets returned `[]`. The conclusion uses the successful branch response, not an inference from 404 alone. No required approving-review count is established. Green `verify` checks are observed checks, not demonstrated mandatory merge requirements. Organizational controls outside the inspected APIs are not certified.
3. **Hosted Gate C is stale and incomplete for this stack.** Existing evidence concerns `f7df0f256ab316b1bf00aa0a6725c0fa09cb00d8`, deployment `dpl_A53EEXh7NDj8ViHunbMN3TkBmSeP`, not any of the four current heads. READY only establishes deployment state. The initial CI shallow-checkout failure is now repaired at PR1, but hosted app verification and temporary-grant closure remain separate open holds. No new hosted access was attempted.
4. **deepmerge remains an unaccepted dependency risk.** Installed `deepmerge@4.3.1` is affected by GHSA-gcqx-w48m-w2h4 / CVE-2026-93753. GitHub currently labels it low severity, affected `>=4.2.0 <=4.3.1`, with no patched version. Attacker-controlled merge objects can poison the returned object's prototype. Recorded final production and full audits each retain one low finding, zero critical/high/moderate, and no suppression or acceptance. No fresh package audit was run. A fix/replacement or explicit documented risk decision remains required before public release under the existing release record.
5. **No submitted GitHub review approvals exist.** Live reviews and reviewThreads queries returned empty arrays for each PR; reviewDecision is empty/null throughout. There are no unresolved GitHub review threads, but also no evidence of reviewer approval. PR3 remains draft. Local bounded correctness closures do not approve the integrated release.

## Published heads, checks and ancestry

| PR | Exact head | Current base | State | Observed verify run |
|---|---|---|---|---|
| [1](https://github.com/FrankAsanteVanLaarhoven/standread/pull/1) | `16e1bb8e6f765cefec584189452dc597e9fe4369` | main | Open, not draft | SUCCESS, [40742301475](https://github.com/FrankAsanteVanLaarhoven/standread/actions/runs/40742301475) |
| [2](https://github.com/FrankAsanteVanLaarhoven/standread/pull/2) | `dc92f274415d5c7c5a3577f54a22226295c69045` | codex/standread-m1-core | Open, not draft | SUCCESS, [40754469874](https://github.com/FrankAsanteVanLaarhoven/standread/actions/runs/40754469874) |
| [3](https://github.com/FrankAsanteVanLaarhoven/standread/pull/3) | `7dab0f524c8515a38930f62ce3950b15ed229531` | codex/standread-m1-renderer | Open, draft | SUCCESS, [40754662762](https://github.com/FrankAsanteVanLaarhoven/standread/actions/runs/40754662762) |
| [4](https://github.com/FrankAsanteVanLaarhoven/standread/pull/4) | `5a520b25a32373c17c19a928939974f2a65b2f1d` | codex/standread-m1-renderer | Open, not draft | SUCCESS, [40799920243](https://github.com/FrankAsanteVanLaarhoven/standread/actions/runs/40799920243) |

Live GraphQL reported all four MERGEABLE. This is a conflict calculation, not authorization or release acceptance. Git ancestry checks succeeded for main → PR1 → PR2 → PR3 → PR4. PR3 is a merge commit incorporating PR2; PR4's direct parent is PR3. PR4 currently targets PR2's branch, so its present PR diff includes PR3 hardening as well as movement. It is not an independent movement-only change against its current base.

**Recommended eventual integration order: PR1 → PR2 → PR3 → PR4**, only after release holds and explicit merge/deployment authorization are resolved. Review PR4 against PR3 for its movement delta. At each authorized integration, verify/retarget the next PR base and inspect the resulting diff; do not assume automatic base updates. Preserve ancestry where practical. Squash/rebase changes identities and can cause subsequent stacked PRs to re-present earlier commits; reconcile and revalidate if used. Check the resulting integrated commit, not just these pre-integration heads. Do not merge PR4 directly into main to bypass earlier reviews or PR3's draft hold. No retargeting was performed here.

## Advisory exposure assessment

`package.json` lists shadcn as a production dependency; `pnpm-lock.yaml` resolves shadcn 4.23.0 → deepmerge 4.3.1, and also shadcn → @shadcn/registry 0.2.1 → deepmerge 4.3.1. This is not merely a devDependency finding. Source search of app/lib/components identified the static `app/globals.css` import of `shadcn/tailwind.css`, with no direct shadcn/deepmerge JavaScript request-path import. That supports the existing bounded conclusion: no affected HTTP path identified, while registry/configuration tooling consuming untrusted objects remains exposed. CSS import alone does not execute the CLI, but absence of imports is not proof of absence from every bundled/runtime path. No fresh deployment artifact reachability analysis or exploit probe was performed.

The release inventory records 67 unique advisories across 17 packages and remediation of 66. PR4's delta does not change the lockfile. Its inherited advisory evidence remains relevant to dependency identity, but audit freshness and integrated artifact provenance remain gaps. Keep the remaining finding visible; do not relabel it harmless or audit-clean. [Current advisory](https://github.com/advisories/GHSA-gcqx-w48m-w2h4).

## Outstanding reviews and superseded findings

Live PR discussion inspection found only PR1's historical Vercel deployment bot comment; PR2–4 have no discussion comments. That bot's READY link refers to the old Preview, not deployment of these heads.

`docs/quality/m1-3/review-initial.md` and `review-second.md` preserve earlier correctness findings. `independent-review.md`, `review-precision.md`, and `review-handoff.md` explicitly close the demonstrated goal collision, receiver recovery, contact/possession ordering, cancellation continuity, precision and handoff-braking cases within bounded local coverage. Do not report the older P2 as still open without contrary evidence. The final addendum records 66 passing league tests. These are supplied review records, not tests independently rerun in this audit; browser provenance and hardware/performance limitations remain as stated there.

Outstanding acceptance work: independent integrated release approval; PR3 draft disposition; dependency risk resolution/decision; temporary-grant closure evidence; exact approved hosted SHA and auth/database/TLS/browser certification; main deployment controls and authorization; full applicable quality gate. `STANDREAD-M1.3.md` still says no branch was pushed/PR created: those statements are now historical relative to live PR4 and `m13-publication/`. Reconcile publication chronology before using it as the final release record.

## Hosted evidence boundaries and paths

All paths below are local, relative to `/Users/favl/workspace/standread-deployment-review` unless prefixed with the repository path.

- `gate-c/REPORT.md`, `gate-c/REMEDIATION-STATUS.md`, `gate-c/temporary-access.json`: original PARTIAL/BLOCKED status. Grant creation 27 October 21:28:51 UTC; requested expiry 21:58:51 UTC. Revocation and expiry independently unverified. Elapsed time, a normal protection redirect, or omitted bypass metadata do not close this hold.
- Repository `docs/quality/RELEASE-CONTINUATION.md`: supersedes the old PR1 CI-failure status, but explicitly leaves Gate C blocked. Neon project/branch metadata recovery is not evidence of the hosted app's actual database, role grants or TLS connection.
- `release-continuation/audit-final-prod.json`, `audit-final-all.json`; repository `docs/quality/release-continuation/ADVISORIES.md`, `advisory-inventory.json`: retained risk and historical remediation evidence.
- `release-continuation/deployment-verification.json`, `m13-publication/vercel-before.json`, `vercel-resume-preflight.json`, `vercel-final.json`: historical deployment inventory/configuration evidence. Resume preflight is timestamped 29 October 01:18:35 UTC, reports nine deployments and no M1.3 deployment. Not refreshed by today's failed project GET.
- Repository `docs/quality/STANDREAD-M1.3.md`, `docs/quality/m1-3/` and external `m13-publication/`: local correctness/browser/performance/publication evidence. Local synthetic auth does not prove live Production–Preview isolation. No live Production database/session isolation has been certified.

The old access-grant stop instruction remains in effect. Closure and any later scoped Preview access/deployment need their own authorization; this audit grants neither. Existing CI compilation uses disposable fixture values explicitly marked never deploy. Do not promote those artifacts or substitute Preview credentials for Production configuration.

## Quality acceptance record

Classification: read-only release integration audit of local evidence and a historically protected Preview; no public release performed. The table records this audit's certification status, not a blanket reversal of earlier scoped local passes. Existing local measurements/screenshots do not establish quality on a new hosted release SHA.

| Check | Audit status | Evidence / gap |
|---|---|---|
| Q01 production domain | BLOCKED | No approved Production target verified; recorded vercel.app target is Preview only. |
| Q02 titles | BLOCKED | Prior source-scoped evidence; integrated hosted views not inspected. |
| Q03 descriptions | BLOCKED | Public release metadata not recertified; private Preview public SEO is N/A. |
| Q04 icons | BLOCKED | Existing record explicitly leaves release recertification open. |
| Q05 OG image | BLOCKED | Public shareable release needs target-specific evidence; protected Preview sharing is N/A. |
| Q06 canonical | BLOCKED | Approved Production origin and canonical behavior unverified; private Preview public canonical is N/A. |
| Q07 social previews | BLOCKED | No public release social-card validation; private Preview crawler access is N/A. |
| Q08 custom 404 | BLOCKED | Hosted recovery/status not exercised. |
| Q09 loading | BLOCKED | Slow/interrupted hosted operations not exercised. |
| Q10 safe errors | BLOCKED | Local auth/fallback results exist; actual hosted failures not exercised. |
| Q11 headings | BLOCKED | Prior sampled local evidence only. |
| Q12 alt/names | BLOCKED | Prior exercised local controls only. |
| Q13 sitemap/indexing | BLOCKED | Historical protected Preview noindex evidence; current hosted policy GET failed. Public indexing/sitemap requires separate target decision. |
| Q14 console | BLOCKED | Strict local checks exist; new hosted SHA not exercised. |
| Q15 debug logs | BLOCKED | Prior scoped source pass; no fresh whole-release debug-output certification. |
| Q16 source maps | BLOCKED | Historical local artifact scan is not current hosted exposure verification. |
| Q17 bundle/performance | BLOCKED | Existing local budget/results; no integrated hosted transfer or hardware certification. |
| Q18 mobile | BLOCKED | Supplied 390/768/1280 local evidence; no current hosted tasks/screenshots. |
| Q19 spacing | BLOCKED | Supplied local screenshot review; no current hosted release inspection. |
| Q20 controls/focus | BLOCKED | Local training checks do not certify hosted auth/navigation/keyboard flows. |

No new runtime pass is claimed. Before release, record the exact approved build, environment, viewport evidence and result for every applicable check. This audit does not require unrelated regression reruns merely to update documentation.

Read-only methods: git status/log/show/merge-base; scoped source/record reads; GitHub PR/check/comment/GraphQL review queries; main branch/protection/rulesets APIs; filtered Vercel GET (403); current GitHub advisory and [Vercel Git configuration documentation](https://vercel.com/docs/project-configuration/git-configuration), which documents unspecified branches defaulting to enabled. No credential values or full Vercel responses are recorded.
