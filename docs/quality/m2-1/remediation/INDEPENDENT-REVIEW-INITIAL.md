**HOLD for the bounded four-defect remediation.** All 30 permitted tests passed, but independent probes reproduced two correctness gaps.

- **Blocked passing lanes can remain eligible** — [tactics.ts:51](/Users/favl/workspace/standread-m21-benchmark/experiments/m21/tactics.ts:51). Put the passer at `(0,0)`, receiver at `(0,-30)`, and opponent at `(0.7,-1)`, with other players distant. The opponent obstructs the lane within 0.8 m, but its projection falls inside the excluded first 5%. The scorer returns `lane: Infinity`, `viable: true`, and selects that receiver. Mirroring sides reproduces it. The existing fixture combines receiver pressure and lane obstruction on the same rejected target, so it does not independently establish lane rejection.

- **Dense recovery exceeds the 4 m displacement bound at a corner** — [tactics.ts:24](/Users/favl/workspace/standread-m21-benchmark/experiments/m21/tactics.ts:24). Set all 22 bodies to `(LIMIT_X,LIMIT_Z)`, clear possession, then call `stepTeamSimulation` once. Maximum displacement is **5.120001247 m**. Separation converges, but relocation exceeds the stated bound. The registered central coincidence fixture passes; its test does not cover this boundary variant.

Verification performed:

- Ran exactly `node --experimental-strip-types --test experiments/m21/behavior.test.ts experiments/m21/team.test.ts experiments/m21/team.baseline.test.ts`: **30/30 passed**, including both eleven-case suites.
- Ran independent inline Node probes: lane eligibility for both sides; central/corner dense separation; authoritative corner recovery; three-contestant turnover, release, exit/reentry; and `blockedClaims` hash sensitivity.
- Independently compared **12 replay schedules × 600 intermediate hashes**: seeds 4/42/43 with 30/60/144 Hz and jitter. All matched. **1,800 JSON round-trip and next-step comparisons** also matched.
- Read the required quality checklist and preregistration. Inspected implementation, test differences, hash serialization, version identity and existing performance evidence.
- `git diff HEAD -- lib` was empty; no untracked production `lib` files were reported. Experimental v3 uses local motor/interaction code; baseline v2 retains production imports.

Reachable recovery, tested keeper tracking, central separation, and tested possession hysteresis passed. The composition oracle still contains old pursuit clamps and omits avoidance, so its passing fixture provides limited independent coverage. Avoidance’s direct helper assertion alone does not prove path-level integration.

No browser harness, mutation runner, external service, write, or Git mutation was performed. A here-document probe was rejected before execution because the shell required a temporary file; it was rerun successfully with inline `-e`. Performance was **not rerun**; the existing report records median-p95 ratio **1.175984834127137** and current p95 **0.155083 ms**.

SHA256 values were identical at the initial and final checks:

```text
team.ts         a03b0cc404a091ee48b11e5c1baedb3454a2344f92753da8c3ff7be9bc7cac94
tactics.ts      b009b559bbe51b58383cc3c2c13e710fc4ac1055c79198301dc687c7390d8ece
interaction.ts  73d3ae0830bdb0d8da1811c8fcfdc2359c9229c6dcfe228110228d1a4d6d46da
motor.ts        9d8ff05050b86d315b82d3b4cb05e315a0aeac2e7752e1a940351049b22158da
```

No reviewed implementation change was detected. Repository activity was visible: an additional untracked behavior-mutation script appeared during review.

This is a local simulation correctness review with no new UI implementation; it does **not** certify the 20 UI/release checks. Realistic match AI, keeper saves, release readiness and GPU FPS remain outside scope.