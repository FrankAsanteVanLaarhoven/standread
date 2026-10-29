# Source-level authority map

Scope: local `/play`/PlaySession integration, not migration of the older Night League tactical-board adapter. Frozen source snapshots in `frozen/manifest.json` identify the exact pre-edit implementations. Experimental sources remain historical test oracles and have no production import path.

| Responsibility | Historical experiment | Existing production | Resolution |
|---|---|---|---|
| Driver/clock | `experiments/m21/browser.tsx:14` timer, `team.ts:65 advanceTeamClock` | `play-training.tsx:49` elapsed-time scheduler → `play-session.ts:34 advance` → `simulation.ts:264 advanceClock` | Application uses only existing scheduler/accumulator. No experimental timer imported; no new gameplay clock. |
| Tick transition | `experiments/m21/team.ts:30 stepTeamSimulation` | `lib/league/simulation.ts:134 stepSimulation` | Explicit M21 branch inside existing dispatcher. Neither new policy nor collision module has a step/clock entry point. |
| State identity | Experimental outer tag enclosing M1.3-labelled inner state | `createSimulation`, RulesVersion, replay schema | `team-contract.ts:3 M21_RULES`; required validated22-ID role/config state, M21 interaction fields. Legacy dispatch rejects team, blockedClaims and receiving. Factory-produced integrated states are never labelled M1.3. |
| Movement | Forked `experiments/m21/motor.ts:52` | `lib/league/motor.ts:51 stepBody` | One common motor. Legacy default inset remains1.2m; M21 passes0.32m explicitly. Each canonical actor integrates once. Initial placement retains conservative base schema bounds; runtime bounds are versioned at the motor/solver. |
| Role/formation | FORMATION/index/suffix role assumptions in team.ts | Previously selected actor plus extras | `team-contract.ts:10 createTeamSetup` / :15 validateTeamSetup; explicit ID→role, canonical setup order, phase-aware wishes. Seed offsets are mirrored. Optional activeIds is validated/replayed fixture configuration, not renderer state. |
| Policy decisions | Wishes and pass choice embedded in experimental engine | No full-team policy in stepSimulation | `team-policy.ts:49 resolveTeamIntents`, :6 pursuit, :11 avoidance, :23/:40 scoring/selection. Pure decisions only; human selection takes precedence. Automatic and human modes allow nonselected AI passing; neutral mode disables AI. |
| Contact/ownership/ball | Forked interaction.ts, temporary home/away swapping | `football-interaction.ts:118 stepInteraction` | One shared handler with explicit actor/side options for M21. Legacy defaults preserved. Geometric eligibility and receiving state live in Interaction; no side relabel or secondary ball/holder store. |
| Separation | Solver mixed into tactics.ts | Legacy three-sweep separatePlayers | `team-collision.ts:6 resolveSeparation`, called once from shared M21 interaction. Canonical projection/compact singular-cluster recovery. Old rules retain their old solver. |
| Reception | Aim at moving destination, then receiver chased ball | Existing0.6m ground claim and kick timing | Receiving actor brakes through windup/derived arrival window, using normal motor acceleration. `football-interaction.ts:261 arrivalWindow` follows existing gravity/friction/drag. Collision/expiry/possession cancels plans. Radius unchanged. |
| Human recording/replay | Autonomous seed/tick-token record | `PlaySession`, normalizeInput, recordReplay/replaySimulation | Same recorder/replay dispatcher now supports M21 setup/state/inputs. Full resolved intents, action edges and interaction state are hashed. Input batches append after successful advancement. |
| Rendering/profiling | Benchmark cast to PlaySession | 2D snapshot, playerPose, PlayStadium, FrameProfile | `play-session.ts:116 SimulationReader` exposes read-only state/cues/running; renderers do not receive advance/reset operations. Only camera interpolation uses render delta. |
| Legacy board | Not the team experiment | `league-pitch.tsx:188 advanceSquad`, separate mutable board/flight adapter | Unchanged and outside this playable-session migration. It is not used by either `/play` renderer or team practice. No global claim that every historical board tool has been migrated. |

One application tick:

```mermaid
flowchart LR
  Input[Recorded human input] --> Clock[Existing advanceClock at60Hz]
  Clock --> Step[Existing stepSimulation dispatcher]
  Step --> Policy[Resolve22canonical intents]
  Policy --> Motor[Common motor once per actor]
  Motor --> Interaction[Shared separation contact possession ball]
  Interaction --> State[One next state and event vector]
  State --> Replay[Existing hash and replay path]
  State --> Views[Read-only2D3DHUD]
```

Version dispatch selects one historical algorithm per tick; it never runs M1.3 and M21 in parallel. Frozen V1/V2 playback retains its rules; the new explicit M21 version enables full-team behavior without changing M1.3 trajectories. The presence of isolated reference steppers in experiment/test files is not permission to connect them to the live session.
