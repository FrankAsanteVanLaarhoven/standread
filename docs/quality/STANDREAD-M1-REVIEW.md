# M1.1 prerequisite review for M1.2

27 October 2026. PR #1 originally reviewed at
`0646fdc4d8419b63babc35205a630cc3b0c40c3b` against main
`c147cff7eaf6e3ee207b98db897dd7c478804820`. Classification: non-UI correctness
fix, test CI and review documentation. No M1.2 implementation, merge, hosted
configuration change or explicit deployment is included.

## Independently checked scope

A separate reviewer agent independently examined the exact 17-file original
diff and reran all 215 tests. It verified that the untracked audit document in
`/Users/favl/workspace/standread-m1` is absent from the PR, and the original core
worktree remained clean. The original PR contains 7 gameplay files (including
tests), 3 package/lint files, 2 test runners, 1 quality document and 4 generated
evidence files (JSON plus 3 screenshots). No backend, identity authority,
payment integration, auth migration, Workspace, Unreal or M2 files are present.

## Review findings and correction

The reviewer recommended **request changes** on the original commit:

- P2: an accepted loose-ball setup at y = 10 m was instantly claimed by a player
  beneath it and moved to ground level. Away from players, the same unsupported
  airborne ball remained suspended. This violated the initializer's accepted
  state contract, regardless of replay repeatability.
- In-flight passes bypass interception. The reviewer classified this as
  nonblocking for the documented M1.1 collision exclusion, but requested an
  explicit gameplay limitation. Pass/shot determinism does not prove realistic
  football behavior.

The follow-up restricts initial ball height to exactly the existing grounded
radius (0.11 m). It does not invent a new physics engine. One new regression test
covers both unsupported airborne cases, a grounded loose ball away from players,
and valid ground possession. Action-created pass/shot arcs remain supported.
The core document now explicitly states in-flight pass/shot immunity. The
1e−9 precision rule, replay version, seed contract and valid grounded replay
results remain unchanged.

Follow-up local results: **216 tests pass**, TypeScript passes, lint passes and
all four required mutation checks are killed. Core browser verification in
`m1-review/browser-results.json` matches Node/Chromium at every one of 600 ticks
and at 30/60/144 Hz; seed 334461, final fingerprint `90be01ac`. This new evidence
is separate from the original screenshots/results. The test runner accepts
`STANDREAD_TEST_RESULTS_DIR` so CI does not overwrite committed historical evidence.

On follow-up, the independent reviewer confirmed the initializer and TypeScript
height contract fixes, independently reran the typecheck, and found no new
blocking source issue. Its recommendation is **mergeable for M1.1 from source
review, subject to required CI passing**. This remains an agent review rather
than a submitted GitHub approval or an exception to the hosted preview gate.

Cold Webpack production build passes using the documented disposable local-only
auth configuration. Next's generated `next-env.d.ts` changes are excluded.
No UI markup or control binding changed; mobile/desktop screenshots were not
rerun for this initializer-only correction. Original UI evidence remains scoped
to its original build. Independent follow-up recommendation is recorded at delivery.

## Remote prerequisite findings

GitHub CLI access works; the connector's 404 is not proof the repository or PR
is missing. Direct GitHub metadata showed PR #1 open/unmerged with no submitted
GitHub reviews. Its Vercel deployment status was **FAILURE**. Main also had a
failed Vercel deployment status; its failure cause was not independently inspected.

Preview build `dpl_9fodswSKNa9mBNMZtQ4omw7i1CDy` logs show:

1. Frozen-lockfile dependency installation succeeds.
2. Default Turbopack compilation succeeds in 27.2 seconds.
3. Page-data collection fails for `/api/intelligence/link` because
   `BETTER_AUTH_SECRET` is missing; `lib/auth.ts` deliberately refuses production
   startup without it.

No application auth secret was read, printed, copied from production, created in Vercel or added
to source. The existing auth guard remains intact. Fixing hosted preview auth
configuration and explicitly redeploying requires user authorization; local test
configuration is not a suitable hosted secret. Until the applicable remote gates
are green and the reviewed PR is merged, the user's M1.2 prerequisite remains unmet.

The repository had **zero GitHub Actions runs** and no tracked workflow. The new
`Football core quality` workflow supplies a reproducible PR check: pinned official
checkout/setup-node actions, Node 24, pnpm 10.20.0, frozen install, lint, separate
typecheck, unit/determinism tests, four mutations, Chromium/Node replay and a
production build with disposable CI-only configuration. It has read-only repository
permissions and no deployment step. CI is NOT claimed green until GitHub runs it.

## Applicable quality gate

This is not a release review. The original M1 quality gaps remain documented.

| Check | Result | Evidence / applicability |
| --- | --- | --- |
| Q01 | N/A | No production domain or hosted release change. |
| Q02 | N/A | No page title/metadata change. |
| Q03 | N/A | No description/public content change. |
| Q04 | N/A | No icon change. |
| Q05 | N/A | No shareable image/page change. |
| Q06 | N/A | No canonical/route change. |
| Q07 | N/A | No social sharing change. |
| Q08 | N/A | No document routes changed. |
| Q09 | N/A | Pure synchronous initializer correction. |
| Q10 | PASS | Invalid airborne setup rejects with actionable unsupported-state message; valid ground states tested. |
| Q11 | N/A | No UI headings/markup change. |
| Q12 | N/A | No UI/image/control markup change. |
| Q13 | N/A | No indexing or public exposure change. |
| Q14 | PASS (core only) | Isolated Chromium core test has no page errors; no new UI runtime path introduced. |
| Q15 | PASS | No shipped debug output added. |
| Q16 | N/A | No map policy or publicly served artifact changed by the new library validation. |
| Q17 | BLOCKED for M1 | Core replay/timing evidence only; integrated renderer performance remains unimplemented. |
| Q18 | N/A | No layout/UI change; historical screenshots are not claimed as fresh evidence. |
| Q19 | N/A | No spacing/style changes. |
| Q20 | N/A | No control bindings changed; initializer and replay are directly tested. |

No full-M1 completion, realistic ball physics, physical controller support,
GitHub approval or release readiness is claimed.
