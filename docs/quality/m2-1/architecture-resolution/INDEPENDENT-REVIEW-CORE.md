**Bounded PASS: authoritative 22-player core integration. HOLD: overall `M2.1_INTEGRATION_READY`, pending completed browser evidence.** The two initial reproducible defects are closed. I found no new core blocker within the reviewed slice.

Review covers the local working tree over unchanged HEAD `5a520b25a32373c17c19a928939974f2a65b2f1d`. No edits, publication, service queries, benchmark, browser or mutation runners were performed.

The closures hold under independent probes:

- Selection suppresses conflicting shoot/pass intent before validation at [simulation.ts:154](/Users/favl/workspace/standread-m21-benchmark/lib/league/simulation.ts:154). Combined held Pass + Shoot + selection advances without throwing or starting a kick.
- [play-session.ts:38](/Users/favl/workspace/standread-m21-benchmark/lib/league/play-session.ts:38) records inputs after successful advancement. A probe accepting the first tick and rejecting the second preserved the original state, clock debt and recording; the recording still replayed correctly.
- Legacy rules reject both `blockedClaims` and `receiving`, including a present-but-null `receiving`.
- Both frozen tick-370 checkpoints independently acquired `away-9` at **tick 411**, before 415. Predecessor states remained unchanged. Claim geometry remains `0.6m`.
- Expiry uses the next play tick; physical collision clears receiving plans. Passing tests cover exact expiry, non-expired deflection, obstruction/interception, airborne rejection and selected-human precedence.
- Route source requires explicit local opt-in and rejects hosted/non-loopback requests. Independent guard probes included IPv6 loopback and malformed-host controls.

Source inspection confirms the single runtime authority remains `PlaySession.advance → advanceClock → stepSimulation`: all 22 intents resolve and validate before one motor integration per actor, followed by shared separation and interaction adjudication. Renderer callbacks only read football state. No production imports from `experiments/` were found.

Legacy changes preserve defaults or sit behind the explicit M2.1 branch. Both 600-tick differential fixtures passed every tick. All ten frozen snapshots match their manifest hashes; this establishes integrity, not independent proof of capture chronology. Replay retains AI action-edge state, interaction state and trajectory verification. Geometric eligibility tests exercise contest persistence and exit/re-entry independently of natural seeded outcomes.

One scope limitation deserves explicit disclosure: **the actual route uses `human` control, which disables automatic pass commands for every AI actor**. At `playTicks=120` with an away holder, my intent probe returned no pass in human mode, versus `away-9 → away-10` in automatic mode. Consequently, automatic passing fixtures do not establish passing behavior in the manual route, and its “Both teams use … passing” text overstates that mode. This does not invalidate the bounded authority/replay findings.

Browser acceptance remains **HOLD**. At final inspection, `architecture-resolution/browser.json` was absent. The available implementer `browser.log` ends in an assertion over two aborted Next RSC prefetch requests. These require classification or completed replacement evidence; I cannot infer a gameplay defect or a clean run from them. I inspected the supplied mobile and desktop screenshots: controls wrap and spacing appears coherent. These are implementer captures, not independently exercised browser flows.

The implementer’s final timing record matches current core hashes: median p95 **0.108791ms**, ratio **0.807852**, within the registered limits. Its runner source uses frozen motor/interaction handlers for the baseline. The mutation record reports **12/12 killed**; inspection confirms I3 removes only the receiver wish assignment, preserving pass geometry. Neither runner was independently executed.

Executed verification:

| Command/check | Result |
|---|---|
| `npm test` | 289 passed, 0 failed |
| `node --experimental-strip-types --test experiments/m21/team.test.ts experiments/m21/behavior.test.ts experiments/m21/team.baseline.test.ts` | 33 passed, 0 failed |
| `./node_modules/.bin/tsc --noEmit --incremental false` | Exit 0 |
| Inline read-only Node probes | Snapshot integrity; both reception checkpoints; selection/action suppression; multi-tick rollback; replay; foreign fields; nonholder action rejection; human precedence; airborne claims; local guard |
| Additional bounded stepping probes | 240 ticks each in human/automatic modes: immutable predecessors, 22 intents, pitch and speed bounds |

Node emitted module-type warnings; the npm suite also emitted Better Auth fixture diagnostics.

Quality-gate disposition for this local review, for caller capture:

| Check | Status | Evidence / applicability |
|---|---|---|
| Q01 domain | N/A | Local scope; no release authorized |
| Q02 titles | PASS | Product-specific metadata |
| Q03 description | PASS | Non-sensitive training metadata |
| Q04 icons | BLOCKED | Reference present; runtime loading unverified |
| Q05 OG image | N/A | Local noindex scope |
| Q06 canonical | N/A | No public indexable origin |
| Q07 social previews | N/A | No public sharing acceptance |
| Q08 404 | BLOCKED | Guard calls `notFound`; response/recovery unverified independently |
| Q09 loading | BLOCKED | Contextual source states; runtime unverified |
| Q10 errors | BLOCKED | Core defect closed; browser recovery unverified |
| Q11 headings | PASS | Logical H1/H2 in source |
| Q12 accessible names | BLOCKED | Source labels present; runtime unverified |
| Q13 indexing | PASS | Explicit noindex and local opt-in guard |
| Q14 console | HOLD | Available browser run failed cleanliness assertion |
| Q15 debug output | PASS | No leftover console logging in reviewed sources |
| Q16 source maps | BLOCKED | Release artifact unreviewed |
| Q17 bundle/performance | BLOCKED | Step timing evidence passes; route budget unverified |
| Q18 mobile | BLOCKED | Captures inspected; task completion unverified |
| Q19 spacing | PASS | Supplied mobile/desktop captures visually inspected |
| Q20 controls/focus | BLOCKED | Core input probes pass; browser interaction/focus incomplete |

Full-match tactics, realistic football intelligence, GPU completion/FPS and release readiness remain unverified and unaccepted.

Final reviewed SHA256 values:

```text
f1370ebe4f393fa415c11f4e398ee2f9bddc31b5e0de01c95aa808b5a698a5be  lib/league/simulation.ts
4d2fd8e56ac3e0c117ac61342e326e2b2b91a57bdb48f24a8f8b3e9396843257  lib/league/football-interaction.ts
2ef280f50eeae039d6c19085d702fc16f3aaf29ed05870cf27a1df923c854f10  lib/league/motor.ts
de0d9c97f787d44398185a0d2a0a2b8e6d607a1f09ae6a8a3f06a9b3fca7ee9f  lib/league/team-contract.ts
fd7ff1548b8e92eb908d52ca8b644b25640a59afde17ba3b2888b1bc8528b420  lib/league/team-policy.ts
f8738f816c2aeafc8c245202824ae588bc299c7387fdd19eb847a70401c1fe21  lib/league/team-collision.ts
2dff12a3fc7d7bd41d418044492cce0768b1f0cf6fd26090e3ca9d134952109c  lib/league/play-session.ts
c5fb6427806b3c26f694190566a7c37cd93f9692028b7eef45c24d5a36d3f268  lib/league/team-local-access.ts
21a1f25a873da8ad42d0256de139aee6ff309b61b8682fed2da11a9e64d6a1e8  lib/league/team-integration.test.ts
ccd4f1f5ed12762d930895ef57508b0f1a022074a88fb3b489dda9d85614c5fc  lib/league/team-integrated-behavior.test.ts
afcd97aaab2a1e4f32b87a99a7f30d2e39bf9d1578f5a68e086ef60cab6636f0  app/play/page.tsx
041af045a72c54d34a44d317fc1f550ec23451e402ebe9119d8ac613bf4000c5  components/os/league/play-training.tsx
1ac988e9f4efb03cd2e8e7b88bd8315257809898410687651d01e7b420518af7  components/os/league/play-stadium.tsx
ee2c4e4ca7a11031b001ca3de01557d3360a8543ea7224654b11f000fab83471  components/os/league/play-profile.tsx
```