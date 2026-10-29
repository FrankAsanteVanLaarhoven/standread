# M2.1 local commit and publication preflight

Verdict: **M2.1_COMMITTED_READY_FOR_PUBLICATION = HOLD**. The accepted local, opt-in integration may be committed; publication is blocked. This report is prepared before the commit; the actual SHA and post-commit status are delivered in a separate receipt to avoid a self-referential commit hash.

## Reviewed scope and authority

The eight existing-file modifications are app/play/page.tsx; components/os/league/play-{profile,stadium,training}.tsx; lib/league/{football-interaction,motor,play-session,simulation}.ts. Six new team modules/tests, twelve M2.1 scripts, the historical experiments/m21 oracle, and docs/quality/m2-1 acceptance records are included. inventory.json enumerates every included file with its hash and classification; it excludes itself to avoid a recursive hash.

Production remains PlaySession.advance (lib/league/play-session.ts:39) → advanceClock → stepSimulation (lib/league/simulation.ts:264). The production path does not import the experimental engine. Historical experimental steppers remain offline test/benchmark oracles, not an additional runtime authority. V1/V2 rules reject foreign team state; retained differential/replay evidence verifies behavior rather than relying on type compatibility.

Team practice remains disabled by default: app/play/page.tsx:13 requires STANDREAD_LOCAL_TEAM_PRACTICE=1, a loopback host, and VERCEL not equal to 1 through lib/league/team-local-access.ts. Existing five-player entry remains the default. No authentication, payment, deployment, dependency, workflow or ingestion source/configuration is changed. The unpublished feed/crawler commit 47e020a is not an ancestor and its files are excluded. Source and evidence hashes from architecture-resolution/source-manifest.json were rechecked: 42 source records and 92 evidence records matched. Credential-pattern scan found no private-key, GitHub-token or OpenAI project-key patterns; this is a bounded scan, not a full secret audit.

## Verification

Fresh executions for this commit preflight: npm test — 290 passed; preserved prototype command — 33 passed; tsc --noEmit --incremental false — exit 0. Logs are alongside this report. Source/documentation whitespace checks pass. The full staged whitespace check reports trailing whitespace/blank EOF lines only in retained raw .log evidence; these bytes are intentionally preserved so the registered evidence hashes remain valid. No implementation source changed after the independent review.

Retained, hash-verified evidence (not newly executed in this preflight): architecture-resolution/final-mutations.json records all 13 integrated mutants detected for their designated reasons; core team-integration tests preserve the 12 schedule comparisons and legacy differentials. browser.json/browser-replay.json record 1,200 Node/Chromium tick comparisons, manual input, pause/reset, passing/shooting, replay and same-state 2D/3D checks. desktop/tablet/mobile and keyboard-focus captures, quality-runtime.json, lint/build logs and INDEPENDENT-REVIEW.md preserve the bounded approval. Prior prototype mutations and historical failed runs are kept as historical evidence, not recast as fresh passes.

Retained paired performance protocol: integrated p95 0.105750 ms versus frozen baseline 0.135917 ms (ratio 0.77805); acceptance ratio ≤1.25 and p95 ≤0.25 ms. Browser submission/frame intervals are separate measurements and do not establish completed GPU FPS or physical input latency. The 454-tick reception regressions became 40 ticks within the registered window. No full-match or goalkeeper-intelligence claim is made.

The complete 20-check local quality disposition remains architecture-resolution/QUALITY.md, tied to unchanged sources and actual browser artifacts. Public-release dispositions remain BLOCKED in RELEASE-AUDIT.md; local N/A reasons do not certify public release. No new UI or deployment was introduced during preflight.

## Dependency ancestry, freshly read from GitHub

Base HEAD: 5a520b25a32373c17c19a928939974f2a65b2f1d (PR #4 head). Intended future M2.1 PR base: codex/standread-m13-movement, not main.

| PR | Current head | Current base | State |
|---|---|---|---|
| #1 | codex/standread-m1-core / 16e1bb8 | main / c147cff | open |
| #2 | codex/standread-m1-renderer / dc92f27 | codex/standread-m1-core | open |
| #3 | codex/standread-release-hardening-1 / 7dab0f5 | codex/standread-m1-renderer | open, draft |
| #4 | codex/standread-m13-movement / 5a520b2 | codex/standread-m1-renderer | open |

PR #3's head is an ancestor of the M2.1 base, so PR #4 currently includes the hardening increment in its diff against PR #2. Eventual merge order remains #1 → #2 → #3 → #4, with bases/diffs rechecked after every merge. This task does not retarget or publish any PR. Fetch completed without changing local source.

## Publication blockers

1. **Exact M2.1 branch deployment exclusion absent.** vercel.json disables four older named branches but does not disable codex/standread-m21-benchmark. A hosted project-settings query did not complete (cancelled MCP call); hosted overrides were not certified. No deployment configuration was modified, and no push is allowed on this evidence. Resolve and independently verify the exact branch exclusion before publication.
2. **main remains unprotected.** Fresh GitHub branch API returned protected=false and repository rulesets returned []. Merge-to-main Production-trigger risk remains unresolved. This task does not modify rules or Production.
3. **Hosted Gate C remains open.** Local controls/replays do not certify hosted Production/Preview isolation or the release target. See RELEASE-AUDIT.md for the existing access-grant stop constraint and old deployment evidence; no hosted access/deployment is initiated here.
4. **deepmerge advisory disposition remains outstanding.** The retained release audit identifies deepmerge@4.3.1 / GHSA-gcqx-w48m-w2h4 (CVE-2026-93753). Dependencies are unchanged; no new registry/security audit or mitigation acceptance is claimed. A reviewer must document current applicability, mitigation or accepted risk before release.
5. **Stack and whole-release review remain required.** PR #3 is draft; no whole-release approval is inferred from the bounded local integration review. Public release quality/security evidence must identify its actual SHA/environment.

Normal configured author and committer are Frank Asante Van Laarhoven <frankleroyvan@gmail.com>, matching prior commits. No author override or hook bypass is used. Only a local commit is authorized here. No push, merge, deployment, Production modification or M2.2 work.
