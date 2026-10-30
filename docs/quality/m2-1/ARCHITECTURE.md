Current scoped result (2026-10-29): **M2.1_DESIGN_VERIFIED = PASS for the registered four-defect experimental remediation**, following independent closure. See [remediation/REMEDIATION-REPORT.md](remediation/REMEDIATION-REPORT.md) for final sources, before/after metrics, evidence and limitations. Earlier sections below describe historical v2/HOLD evidence. Production release remains on hold; nothing committed or published.

# Standread M2.1 — full-team design and isolated benchmark

Status: local experiment and proposed contract. Not a released match engine.
Base: `5a520b25a32373c17c19a928939974f2a65b2f1d`.
Worktree: `/Users/favl/workspace/standread-m21-benchmark`.
No existing `lib/`, application route, component, workflow, dependency or deployment configuration is modified.

## Audit and contract constraints

`simulation.ts` validates up to 22 players but integrates a single selected home player through `stepSquad`. V1 and V2 input schemas carry one action; control and pass targets are home-specific. `stepInteraction` already adjudicates collisions, possession, timed releases and animation for every setup player. Its contact and locomotion functions can be reused without inventing ball physics. Three collision relaxation passes examine 231 player pairs each at 22 bodies: benchmark this rather than prematurely adding spatial indexing.

V1/V2 replay records must remain frozen. Silently adding team AI would change every subsequent state hash. Proposed production evolution is a separately versioned rules contract with a canonical per-tick action vector keyed by stable player ID. Human control supplies the selected actor's intent; deterministic tactical policies supply the others. The simulation alone validates actions and owns movement, possession, contact and events. Rendering reads immutable snapshots and derives poses from simulation ticks. Tactical decision cadence, seed/PRNG state, role assignments and tie-breaking belong to replay state; no wall-clock, ambient random or camera information enters rules.

## Experimental composition

`experiments/m21/team.ts` deliberately runs outside the application and exported production replay APIs. It reuses `createSimulation` for a validated 22-player initial state, `stepBody` once per body at 1/60, and `stepInteraction` once for the entire squad. Its outer experimental version/seed/config encloses the M1.3-shaped state solely for renderer compatibility. It never calls `stepSimulation` then changes positions afterward. The benchmark is the only experimental authority; production PlaySession is unchanged.

Both teams use mirrored 4-4-2 anchors with 1 GK, 4 defenders, 4 midfielders and 2 forwards. A nearest outfielder contests loose/opposition balls; the carrier progresses goalward and teammates provide simple support. Seeded deterministic offsets and stable setup order resolve choices. Goalkeepers track a bounded lateral target through the existing motor. This tests scale, not goalkeeper saves or tactically credible decisions.

The old interaction function's home-only action assumption is adapted at one experimental boundary: away-holder labels temporarily become home for the kick action, with positions/order unchanged, then holder sides restore from canonical player IDs. Loose-ball adjudication always retains canonical sides, including when the previously selected actor or cancelled pending kicker belongs to away; this preserves the existing home-first tie priority. Tests cover away passing, turnovers and loose-ball claims. This adapter must NOT become the production team API: an explicit actor/side action vector should remove this implicit assumption in the future version. Keeper displacement under collision, setup-order bias and simplistic pass targets remain documented limitations.

Experimental replay includes version, seed, complete fixed configuration, initial state hash, bounded contiguous automatic tick tokens, final state hash and a chained trajectory hash. It is not accepted by V1/V2 playback and has no manual match-control claim. The 32-bit fingerprint detects regression divergence; it is not an authenticity signature. Input-recorded team decisions, pause/reset, match scoring and restart rules require a reviewed production contract.

## Measurements and acceptance

Node measures warmed step p50/p95/p99 separately from full replay validation and hashing. Browser profiling bundles the unchanged M1.3 PlayStadium, uses a fixed-step timer outside render callbacks and retains catch-up debt. The 22 articulated players share that renderer; there is no duplicate render-side motion code. Record real WebGL draw submissions, GPU, browser, DPR, framebuffer dimensions and elapsed sample period. Require 1920×1080 framebuffer at DPR 1; viewport dimensions alone are insufficient. Local benchmark target: 60 draw submissions per second and p95 submission interval ≤16.7 ms; this does not measure GPU completion/presentation, explicitly machine-specific. No input-to-photon or manual-control latency is inferred from an autonomous benchmark. Bundle byte count is the raw local experimental bundle, not application route transfer.

Tests must prove all 22 move, 11 per side and correct roles, immutable stepping, goalkeeper target/no teleport in uncrowded scenarios, both-side contact, one action per held input, canonical side restoration, identical intermediate trajectories under 30/60/144 Hz and jitter, replay identity rejection and shared collision adjudication. Mutations must each fail a named discriminating test: frame-delta dependence, frozen away bodies, missing replay seed, reversed axis, broken acting-side adapter, duplicate interaction, loose-ball side-priority changes and unchecked trajectory. Browser freeze/lag fault injections must also fail the elapsed-time progress/debt gate. A passing replay proves consistency, not football realism.

## Incremental production plan (not implemented here)

1. Review M1 stack and close hosted release gates. Freeze V1/V2 fixtures and define V3 actor actions, roles, tactical cadence and complete replay envelope; do not publish or migrate contracts speculatively.
2. Integrate deterministic 22-body action processing into the existing simulation authority with neutral AI. Prove V1/V2 hashes unchanged and renderer independence. Reject duplicate, absent and wrong-team actors.
3. Add formation anchors, team possession, support/chase policies and seeded tie-breaking behind V3. Test mirrored attacks, passing under pressure, keeper positioning, collision congestion and turnovers. Preserve release cooldown and contact/recovery rules.
4. Improve team decisions only against reproducible tactical fixtures: pass-lane blocking, closest-player press, cover/marking, defender retreat and goalkeeper interception. Report success/failure rates and deterministic traces; do not equate an animated run with tactical intelligence.
5. Run real 1080p and constrained-device profiling on the integrated production scene. Measure input latency with substantially more samples and physical controller/touch coverage. Set reviewed budgets from measured baseline and known target devices.

Out of scope: 22-player release implementation, scoring/offside/fouls/restarts, goalkeeper catching, advanced AI, real-player tracking/scouting, real-event reconstruction, Unreal, licensed assets, publication, deployment and merge. No external Astra review was available; independent local agent review is identified separately.
