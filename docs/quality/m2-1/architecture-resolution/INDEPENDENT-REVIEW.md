**M2.1_INTEGRATION_READY: bounded PASS** for the local, opt-in, single-authority 22-player slice. No reproducible blocker found in the reviewed closures. This is not release readiness or acceptance of full-match tactics, realistic football intelligence, or GPU completion/FPS.

Reviewed working tree remains over HEAD `5a520b25a32373c17c19a928939974f2a65b2f1d`. No files edited, services queried, or browser, benchmark, mutation, writer or publication runners executed.

Independent findings:

- Authority remains `PlaySession.advance → advanceClock → stepSimulation`. All 22 intents resolve and validate before motor integration, separation and shared interaction adjudication. Renderers observe state; no second gameplay timer or production experiment import found.
- Source-level legacy changes retain defaults or use the explicit M2.1 branch. Both frozen 600-tick differential goldens pass every tick. All ten frozen source snapshots match their manifest. Hash integrity does not independently prove capture chronology.
- Selection clears conflicting actions before validation at `simulation.ts:154–156`. Recorder inputs append only after successful advancement at `play-session.ts:38–45`. An independent rejected-second-tick probe preserved state, recording and clock debt.
- Both frozen reception checkpoints acquire `away-9` at **tick 411**, before the 415 deadline, without predecessor mutation. Acquisition radius remains **0.6m**. Receiver braking, expiry and collision clearing are consistent with the registered window.
- Regression coverage exercises geometric contest persistence and exit/re-entry, exact expiry, deflection, obstructed interception, airborne rejection and selected-human precedence.
- The human-mode closure passes independently with **seed 43 on both sides**: nonselected holders each pass while selected `home-0` retains movement input and control. Pitch and speed bounds held throughout these probes.
- AI action-edge state and interaction state remain replayed and hashed. The supplied browser recording independently replays to its final hash.
- Route source retains explicit opt-in, loopback and hosted-process rejection. Mode links disable prefetch and remount the session.

Compared with the preserved core report, reviewed source changes are `team-policy.ts`, `team-integration.test.ts` and `app/play/page.tsx`; the other listed hashes are unchanged.

Executed verification:

| Check | Result |
|---|---|
| `npm test` | **290 passed**, 0 failed |
| `node --experimental-strip-types --test experiments/m21/team.test.ts experiments/m21/behavior.test.ts experiments/m21/team.baseline.test.ts` | **33 passed**, 0 failed |
| `./node_modules/.bin/tsc --noEmit --incremental false` | Exit 0 |
| Inline read-only Node probes | Frozen integrity, checkpoint reception, immutable predecessors, mirrored human-mode AI, human movement precedence, motor bounds, batch rollback, foreign-field rejection, browser source hashes and exported replay: passed |

The initial heredoc probe was rejected by the read-only sandbox before execution; it was rerun successfully using inline `node -e`. Node emitted module-type warnings; npm tests also emitted Better Auth fixture diagnostics.

The **implementer’s browser evidence**, not an independently run browser session, now covers the compiled route, manual lifecycle, renderer parity, mode remount, responsive touch movement, WebGL recovery and nonlocal-host 404. Its recorded source hashes match current sources. I inspected desktop, tablet and mobile screenshots: controls wrap coherently with no visible clipping or spacing blocker. Runtime records contain no uncaught exception; the Analytics 404 and exact RSC prefetch cancellations are narrowly classified.

The **implementer’s performance evidence** reports median step p95 **0.105750ms** versus frozen baseline **0.135917ms**, ratio **0.77805**, within the registered limits. Runner inspection confirms frozen hot motor/interaction handlers. The mutation record now contains **13 cases**, including the human-mode regression; I3 removes only the braking wish assignment. Neither runner was independently executed.

Browser cadence remains **119.989 draw submissions/s**, p95 submission interval **9.5ms**, at **1230×558 canvas resolution**. These are not GPU-completed FPS or 1080p rendering measurements.

Quality disposition for caller capture:

| Checks | Status and evidence |
|---|---|
| Q01, Q05–Q07 | N/A: local noindex scope; no public domain/sharing release |
| Q02–Q03 | PASS: descriptive, non-sensitive route metadata |
| Q04 | BLOCKED: icon reference reviewed; runtime loading not independently verified |
| Q08 | PASS for guarded-route 404 via implementer evidence; broader recovery unverified |
| Q09 | BLOCKED: contextual loading source present; slow/interrupted flow not verified |
| Q10 | PASS for bounded replay rejection and graphics recovery |
| Q11–Q12 | PASS in reviewed source: heading hierarchy and accessible names |
| Q13 | PASS: noindex and explicit local access restriction |
| Q14 | PASS on supplied bounded browser evidence, with classified diagnostics |
| Q15 | PASS: no leftover debug logging in reviewed sources |
| Q16 | BLOCKED: release source-map exposure not independently assessed |
| Q17 | PASS for supplied step gate; broader route bundle budget BLOCKED |
| Q18–Q19 | PASS on supplied responsive evidence and inspected screenshots |
| Q20 | PASS for exercised primary flows; exhaustive focus/accessibility acceptance remains unverified |

Final reviewed SHA256 values:

```text
f1370ebe4f393fa415c11f4e398ee2f9bddc31b5e0de01c95aa808b5a698a5be  lib/league/simulation.ts
4d2fd8e56ac3e0c117ac61342e326e2b2b91a57bdb48f24a8f8b3e9396843257  lib/league/football-interaction.ts
2ef280f50eeae039d6c19085d702fc16f3aaf29ed05870cf27a1df923c854f10  lib/league/motor.ts
de0d9c97f787d44398185a0d2a0a2b8e6d607a1f09ae6a8a3f06a9b3fca7ee9f  lib/league/team-contract.ts
b7efd516631206b8209536562ca8db48b7bbc1c2bc732b1771090296a176bead  lib/league/team-policy.ts
f8738f816c2aeafc8c245202824ae588bc299c7387fdd19eb847a70401c1fe21  lib/league/team-collision.ts
2dff12a3fc7d7bd41d418044492cce0768b1f0cf6fd26090e3ca9d134952109c  lib/league/play-session.ts
c5fb6427806b3c26f694190566a7c37cd93f9692028b7eef45c24d5a36d3f268  lib/league/team-local-access.ts
599fc858a8b1354970ea437cb41d82fd7afc7eb63c7da4fcd6d9bf81cc355793  lib/league/team-integration.test.ts
ccd4f1f5ed12762d930895ef57508b0f1a022074a88fb3b489dda9d85614c5fc  lib/league/team-integrated-behavior.test.ts
4dfecf46563afc26681dd5ea538e44ec327f4282a801930b6819cb717279028b  app/play/page.tsx
041af045a72c54d34a44d317fc1f550ec23451e402ebe9119d8ac613bf4000c5  components/os/league/play-training.tsx
1ac988e9f4efb03cd2e8e7b88bd8315257809898410687651d01e7b420518af7  components/os/league/play-stadium.tsx
ee2c4e4ca7a11031b001ca3de01557d3360a8543ea7224654b11f000fab83471  components/os/league/play-profile.tsx
```