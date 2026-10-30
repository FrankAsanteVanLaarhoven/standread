Current scoped result (2026-10-29): **M2.1_DESIGN_VERIFIED = PASS for the registered four-defect experimental remediation**, following independent closure. See [remediation/REMEDIATION-REPORT.md](remediation/REMEDIATION-REPORT.md) for final sources, before/after metrics, evidence and limitations. Earlier sections below describe historical v2/HOLD evidence. Production release remains on hold; nothing committed or published.

# M2.1 second verification: football behavior

2026-10-29. Verdict: **M2.1_DESIGN_VERIFIED = HOLD**. Local prototype remains computationally feasible; football behavior acceptance is not established. No implementation increment, commit, publication, merge or deployment was performed. This is a second verification by the current agent, not a newly independent review.

Identity: unchanged team.ts SHA-256 `ce915968300434338c3fc23b3ce1c6688b10092001f494236cabbc3ca3059614`, base `5a520b25a32373c17c19a928939974f2a65b2f1d`. Exact diagnostic and dependency hashes, full per-player travel, counts and final hashes are in behavior-audit.json. The diagnostic writes only its local JSON/log; it does not change simulation policy or production source. Existing prototype artifacts were preserved.

Reproduce from this worktree:

```sh
node --experimental-strip-types experiments/m21/behavior-audit.ts
node --experimental-strip-types --test experiments/m21/team.test.ts
./node_modules/.bin/eslint experiments/m21/behavior-audit.ts
./node_modules/.bin/tsc --noEmit --incremental false
```

## Observed results

Three autonomous starts, seeds 4/42/43, each 1,800 ticks (30 simulated seconds), 22 actors throughout. These are diagnostic fixtures, not a statistically representative match sample.

| Seed | Min separation (m, rounded) | Ticks below 0.64m minus 1µm | Loose-ball ticks | Claims from loose | Changes between last held team and next held team | Completed pass contacts |
|---|---:|---:|---:|---:|---:|---:|
| 4 | 0.640000 | 0 | 1790 | 0 | 0 | 1 |
| 42 | 0.640000 | 0 | 982 | 6 | 278 | 7 |
| 43 | 0.640000 | 0 | 1181 | 4 | 239 | 4 |

A team change counts a change from the last non-null holder side, including across loose intervals. Pass contact is a release event, **not** a completed reception or successful pass. No pass-completion rate was established. Counts above are not presented as realistic turnovers or successful football.

- **Separation — sampled ordinary starts PASS; dense recovery FAIL.** All sampled ordinary ticks preserved 0.64m disk separation within 1µm. A constructed 22-body coincident pile-up leaves a minimum 0.0027644m separation after one step. Three relaxation passes do not guarantee universal separation. This is a severe stress fixture, not evidence that normal starts pile up. Dense-cluster recovery needs a specified time/penetration bound before production acceptance; no production solver was changed.
- **Formation — initialization PASS; tactical retention BLOCKED.** Existing 11-per-side 1/4/4/2 role test passes. All 22 accumulate movement in each longer run; all body numbers remain finite. Maximum displacement from static anchors is 51.17/29.30/34.55m, including carriers and designated chasers; these values alone cannot diagnose formation failure. No role-aware shape, marking, coverage or transition acceptance oracle exists. Static anchor return is not proof of a credible 4-4-2.
- **Passing decisions — pressure awareness FAIL.** For both sides, seed 42 carrier 9 selects receiver 7 whether unmarked or marked by an opponent initially 0.7m away. Windup target is unchanged. This isolates target choice before contact/interception physics; it does not demonstrate the ball crossing an obstructed lane or prove the receiver is always tactically wrong. Source selects by period/seed/list index, with no lane or receiver-risk scoring. Passing mechanics tests still pass.
- **Possession — canonical identity PASS; sustained football behavior FAIL.** Canonical holder-side assertions pass throughout all sampled ticks. Seed 4 has one release and no reacquisition for the remaining 1,790 ticks (29.83 seconds). Seeds 42/43 have 278/239 team changes in 30 seconds. These are reproducible tactical acceptance gaps, not evidence of healthy possession play. Root cause and a reviewed stability policy remain work for the implementation increment; these metrics do not establish a single cause.
- **Goalkeepers — sampled tracking PASS; defensive response BLOCKED.** In these starts, keeper lateral displacement stays within 2.779m and depth remains at ±49m. Existing bounded tracking/no-teleport test passes. Shot selection, threat prediction, saves/catching and realistic keeper choices are absent; moving laterally is not a save. No new shot-response acceptance was fabricated.
- **Replay — scoped PASS.** Every intermediate state hash matches a direct fixed-step reference for seeds 4/42/43 across 600 ticks each, under 30/60/144Hz and jitter schedules (12 comparisons, 7,200 compared tick hashes). All actors move in the longer-run fixtures. This is Node schedule invariance, not new Node/Chromium parity, cross-engine proof, cryptographic validation or recorded human-input replay. Previous 180-tick Node/Chromium evidence remains separately scoped.

The existing focused suite was rerun: **11 passed**. Scoped diagnostic ESLint passed. Full project TypeScript check passed (exit 0); its empty success log is preserved in behavior-typecheck.log. No legacy production regression suite or browser benchmark was repeated because this increment changes only offline diagnostic code and records. Node emits the existing module-type inference warning. No UI completion or fresh performance claim is made; **119.98 is historical draw submissions/sec, and 9.4ms is a submission-interval p95, neither verified completed GPU FPS nor GPU frame time**.

## Required next increment and review boundary

Keep the prototype isolated. Define the following as proposed acceptance fixtures, review thresholds, then implement a bounded increment under a separately reviewed actor-action contract:

1. Seed-4 reacquisition: identify why nearest-outfielder pursuit fails, then assert recovery within a reviewed finite bound in reachable stationary and rolling-ball cases on both sides. Keep moving-ball interception and boundary/restart cases explicit.
2. Possession contests: trace seed-42/43 holder changes and define a stable contest/release policy. Assert no repeated alternating claims without meaningful new contact geometry. Do not hide the symptom by counting fewer events.
3. Passing: compare a marked receiver/blocked lane against a viable open alternative for mirrored teams; assert the reviewed choice and record actual reception/interception outcomes separately from kick contact.
4. Shape and keepers: test role-specific support, cover and retreat during both possession transitions. Define keeper shot response scope before accepting defensive behavior; source omissions remain blocked until implemented or explicitly excluded from the milestone.
5. Congestion: test dense, boundary and ordinary clusters with an explicit maximum penetration/recovery-time policy, finite positions and bounded displacement. Preserve old replay contracts; do not silently patch the shared production solver.
6. Preserve the 22-player intermediate replay checks, old V1/V2 fixtures and canonical side semantics. Independently review the implementation and rerun affected browser flows with desktop/mobile screenshot inspection when UI/runtime changes occur.

Do not promote the milestone on diagnostic script success: the script deliberately reports known failing football observations. Acceptance thresholds above are proposals, not user-approved football design or claims of completion.

## Quality applicability for this verification increment

Classification: non-UI local diagnostic and documentation only; no application, renderer, harness, dependency or deployment change. The existing QUALITY.md remains historical UI evidence and is not re-certified here. All 20 checks are assessed for this increment below; public release remains blocked.

| Check | Status | Evidence / concrete applicability |
|---|---|---|
| Q01 production domain | N/A | Offline diagnostic; no hosted target or release. |
| Q02 titles | N/A | No page/view added or changed. |
| Q03 descriptions | N/A | No web metadata changed. |
| Q04 icons | N/A | No UI/assets changed. |
| Q05 OG image | N/A | No public sharing surface added. |
| Q06 canonical | N/A | No URLs or indexable pages changed. |
| Q07 social previews | N/A | No shareable page changed. |
| Q08 404 | N/A | No routes/server changes. |
| Q09 loading | N/A | No pending user-facing flow changed. |
| Q10 safe errors | N/A | Local assertions only; no product error flow changed. |
| Q11 headings | N/A | No app document/view changed. |
| Q12 alt/names | N/A | No image or interactive UI changed. |
| Q13 indexing | N/A | Offline output; no new server or publication. |
| Q14 browser console | N/A | No browser code changed; no new browser execution claimed. |
| Q15 debug output | PASS | Only explicit offline CLI JSON report; no shipped client logging added. |
| Q16 source maps | N/A | No release/browser artifact produced. |
| Q17 performance | N/A | No shipped bundle or runtime policy change; no fresh timing claim. |
| Q18 mobile | N/A | No UI change; historical screenshots not recertified. |
| Q19 spacing | N/A | No UI layout/style change. |
| Q20 controls/focus | N/A | No product controls or links changed. |

Release holds from RELEASE-AUDIT.md remain: branch protection, deployment-capable main merges, hosted Gate C/access closure and documented deepmerge disposition. Their live external status was not refreshed in this local audit. PR1 → PR2 → PR3 → PR4 remains a conditional recommendation pending current-base/content checks, not an executed or approved merge. No remote operations were performed.
