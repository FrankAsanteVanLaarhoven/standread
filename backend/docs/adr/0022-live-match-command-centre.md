# ADR-0022 — Live match is a fifth clock, a rights gate, and no new truth model

**Status:** Proposed (M6.5–M6.11) · **Date:** 2026-08-04 · **Extends:** ADR-0013, ADR-0021 · **Implements nothing**

> **Numbering correction, 2026-08-04.** This ADR was written against milestones
> M6.4–M6.10. M6.4 was subsequently assigned to the Public Landing, Membership
> and Entitlement Portal, so the programme moved up by one — the match domain is
> M6.5 and the twenty-screen centre is M6.11. **No decision below changed.**
> The correction is recorded rather than applied silently.

This ADR is specification only. No code in this repository implements it, and
none should until the milestones it defines are scheduled. It exists now because
the decisions below constrain the match-event domain that M6.5 will build, and
deciding them after that domain exists would mean rebuilding it.

> **Implementation clarification, 2026-08-05 (M6.5-A).** Match observations
> reuse the existing claim, assertion, evidence, truth-status, supersession and
> correction machinery. **M6.5 does not introduce a second adjudication state
> machine** — no `EventDispute` object, no parallel event-status vocabulary.
>
> The M6.5 specification originally proposed one, with states
> `UNRESOLVED / CORROBORATED / CONTRADICTED / SUPERSEDED / CORRECTED /
> OFFICIALLY_CONFIRMED`. Those are near-duplicates of `TruthStatus` plus
> `SUPERSEDES` edges, and a parallel vocabulary would not inherit
> `corrections.py`: a goal corrected to disallowed would leave a derived score
> standing on a retracted premise, which is the exact failure correction
> propagation exists to prevent. Two machines would also eventually disagree
> about whether a goal, card, substitution or lineup change remains in force.
>
> So the pipeline is:
>
> ```
> provider observation → Evidence(LICENSED_FEED_RECORD) → one atomic Claim
>   → optional structured match-event proposition
>   → existing truth-status adjudication
>   → in-force canonical match-event projection
>   → derived score and match state
> ```
>
> Provider disagreement is competing claims and assertions, using `Stance`,
> `SUPERSEDES`, retraction, correction propagation and independent-lineage
> counting. The retired `EdgeType.CORROBORATES` and `EdgeType.CONTRADICTS` are
> **not** reintroduced: disagreement belongs in assertions and provenance, not
> in typed football-entity edges.
>
> This is a clarification of §5 and of the consequences section, not an
> amendment. No decision below changed.

> **Implementation clarification, 2026-08-06 (M6.5-B and M6.5-C).** The same
> reuse, stated for the two increments that persist and ingest.
>
> A live-match observation is carried end to end by machinery that already
> exists: `Source`, `Evidence`, `Claim`, `Proposition`, `Assertion`,
> `TruthStatus`, `Stance`, the append-only provenance graph, `SUPERSEDES`,
> retraction, and correction propagation. **M6.5-B and M6.5-C add no
> adjudication vocabulary of any kind** — no `EventDispute`, no event-specific
> truth statuses, no second conflict state machine, and no status column on any
> table either increment introduces.
>
> Three consequences are worth stating, because each is a place where the
> obvious implementation would quietly decide something these increments must
> not decide.
>
> **"In force" is per chain, never per fixture.** A revision supersedes its own
> predecessor, and the head of a chain is the revision nothing supersedes.
> Which of two providers' chains is *right* is not asked here. The storage tier
> does **not** enforce one revision per fixture, because that constraint would
> discard the second provider's account at the point of capture, and unstored
> data cannot be recovered by an append.
>
> "One head per chain" is three separate properties, and an earlier draft of
> this paragraph conflated them:
>
> 1. **one opening revision per chain** — a partial unique index over
>    `(fixture_id, lineage key, observation kind) WHERE supersedes IS NULL`;
> 2. **no fork from an existing revision** — a unique constraint on `supersedes`
>    itself, so one revision cannot have two successors;
> 3. **one derived head** — which follows from (1) and (2) over a finite
>    append-only chain, and from neither alone.
>
> The `entity_resolutions` index enforces only (1), per mention. It does not
> prohibit two rows superseding the same revision, so a chain there can fork and
> present two heads. Match-observation persistence therefore adds (2) as well,
> because nothing in this design wants a branching revision chain for one
> provider — and it scopes (1) per provenance lineage rather than per fixture,
> which is the difference that lets competing providers coexist.
>
> The lineage key is the one already carried: `MatchObservation.source_id`, with
> `provider_event_ref` for the feed's own key. Minting a separate provider
> identity would fragment the source-provenance model and hide match
> observations from the independence engine.
>
> A successor must also stay inside its own chain — same fixture, same lineage,
> same observation kind — enforced transactionally rather than by a read-then-write
> check. Without it, one provider's clock revision can supersede another's, which
> is reconciliation performed by an INSERT.
>
> **The head is derived, never stored.** There is no `is_head` column and no
> head-advancement step. A stored head is a second write after the append, and
> the window between them is a crash window in which storage holds a revision no
> reader can see. Deriving the head from the supersession lineage removes the
> window rather than narrowing it.
>
> **A provider revising its own payload is a correction *candidate*.** M6.5-C
> records that a later payload arrived under a key an earlier payload already
> held, and links the two. It does not supersede the earlier claim, does not
> move any truth status, and does not decide that the later payload is better.
> `REVISION_APPENDED` means *both accounts are now on the record*, which is not
> the same statement as *the second one is accepted*.
>
> Neither increment mints a `MatchEventId`, a `ProviderEventId`, an
> `EventAssertionId` or any other canonical event identity; neither derives a
> score; neither reconciles competing observations. Those belong to M6.5-D,
> whose scope is recorded in the programme document.
>
> A clarification of how §5 and the consequences section are implemented, not an
> amendment. No decision below changed.

> **Product-ceiling clarification, 2026-08-07.** The workspace ceiling is
> **twenty** tiles, not eighteen, on the ladder
> `1 · 2 · 4 · 6 · 9 · 12 · 16 · 20`. The milestone is renamed *M6.11 —
> 20-Screen Live Intelligence Command Centre*. **No decision below changed:**
> the one-stream principle, the five clocks, the rights gate, the annotation
> stub rule and the refusal of a second truth model are all independent of the
> tile count, and the "start at the full grid" alternative stays rejected for
> the reason it was rejected — defects hide behind an impressive grid, and each
> is cheaper to find at one stream.
>
> One consequence needs recording, because the obvious implementation asserts a
> licence nobody holds. **The tile count is a UI ceiling and never an
> entitlement.** A workspace may hold twenty match *contexts* while the rights
> engine permits video on four of them; the other sixteen degrade to score,
> commentary, timeline, analytics, tracking and intelligence, which §3 already
> makes a first-class state rather than a failure.
>
> The rights model does not express that today, and the gap is worth naming
> before the grid is built. `ProviderEntitlement.multiview` is a **boolean**:
> it answers "may this member use multiview at all", not "how many tiles may
> play". `max_concurrent_devices` and `max_concurrent_seats` are neighbouring
> but different questions — one device and one seat can still open twenty
> tiles. A grid that asks `ViewingAction.MULTIVIEW` once per tile therefore
> receives the same answer twenty times, and every tile plays or none does.
>
> Whoever builds M6.11 must add a concurrent-stream dimension to the
> entitlement model first, or the per-tile rights evaluation the acceptance
> target requires cannot be written truthfully — it would be twenty calls
> returning one decision, which is capability theatre with extra requests.

## Context

The proposed Live Match Command Centre is a twenty-tile workspace showing
licensed match video alongside tactical telestration, live event data, social
signals, analyst hypotheses and collaborative rooms.

The obvious reading is that this is a video product with intelligence bolted on.
That reading produces a system with two truth models — one for claims, one for
whatever a pundit draws on a screen at 62:14 — and the second one wins, because
it is the one with the video behind it.

Three things about this product are genuinely new to the architecture, and
everything else must be made to reduce to what already exists.

**Video is time-addressed and the graph is not.** Every read family here names
its clock (ADR-0013) and the three clocks are event, publication and ingestion.
A frame of match video sits at a source timecode which is none of them, and a
match clock is not event time either — it stops, it has added time, and two
providers disagree about when it started.

**Video is the one artefact NQ-FIN may not be able to re-serve.** Every other
piece of evidence in the graph can be produced on demand to justify a published
claim. A licensed stream cannot: the licence is time-bounded, territory-bounded
and revocable, and an annotation drawn over a frame outlives the right to show
that frame.

**A pundit's observation is a claim about a real person.** *"Player X is being
targeted because of a recurring body-orientation weakness"* is exactly the kind
of statement this platform exists to hold to a standard. It arrives through a
drawing tool instead of an ingestion adapter, which changes nothing about what
it is.

## Decision

### 1. Five clocks, named, never conflated

ADR-0013's three clocks stand. Live match adds two, and the additions are
declared rather than folded into the existing ones.

| Clock | What it answers | Why it cannot be one of the others |
| --- | --- | --- |
| `event_time` | when it happened in the world | unchanged from ADR-0013 |
| `publication_time` | when a source said it | unchanged |
| `ingestion_time` | when we recorded it | unchanged |
| `match_clock` | where the referee's watch was | stops, restarts, carries added time; not monotonic in wall time |
| `source_timecode` | where the frame sits in this rendition | provider-specific; two renditions of one match disagree by seconds |

**`match_clock` is not a refinement of `event_time`.** A goal at 62:14 has an
event time and a match clock, and the two are independent facts: a match
restarted after a floodlight failure has one event time per goal and a match
clock that ran backwards in wall time. Storing one and deriving the other loses
the disagreement, and the disagreement is a finding — it is how a mis-stamped
provider feed is caught.

**`source_timecode` belongs to a rendition, not to a match.** An annotation
carries the stream it was drawn on. The same drawing replayed against a
different rendition must be re-aligned, not assumed.

### 2. Drift is measured and published, never silently corrected

Four independent producers — the video, the match clock, the event feed and the
intelligence graph — will disagree. The system publishes the offsets rather than
picking one and quietly adjusting the rest:

```
stream_delay          wall time behind live
data_offset           event feed against match clock
annotation_offset     source timecode against match clock at draw time
provider_disagreement spread across event providers for one incident
```

A tile whose offsets exceed a declared bound enters `DESYNCHRONISED` and says so.
It does not interpolate. A telestration drawn over the wrong frame because the
system smoothed a two-second drift is a diagram asserting something false about
a real player, and it will be screenshotted.

### 3. Rights are a gate, not a feature flag

Three stream modes, and the third is a first-class product state rather than a
degraded one:

| Mode | Source | What NQ-FIN may do |
| --- | --- | --- |
| **A — Native licensed** | NQ-FIN holds the right | ingest, transcode, DVR, and whatever the contract permits |
| **B — Authorised provider** | the user's own broadcaster entitlement | overlay around the provider's player, only where technically and contractually permitted |
| **C — Metadata-only** | no video right exists | score, clock, timeline, tactical data, commentary, social intelligence |

**Unauthorised ingestion, DRM circumvention and rebroadcasting are refused by
construction, not by policy.** No component accepts a stream URL that has not
come from an entitlement decision, and there is no code path from a user-supplied
address to a decoder.

**Viewing entitlement, recording entitlement and export entitlement are three
different grants.** A user permitted to watch is not thereby permitted to record,
and one permitted to record is not thereby permitted to publish. Modelling them
as one flag is the mistake that ends in a rights letter.

**Mode C must never be presented as failure.** A metadata tile is the product
working correctly in a territory where the video right sits elsewhere, and the
interface says which. The temptation this decision exists to refuse is filling
that tile from somewhere else.

### 4. An annotation over a frame we cannot re-serve is a provenance stub

This is the reuse that keeps the product inside the architecture.

An annotation references `(stream_id, source_timecode, frame_reference)`. When
the licence for that stream ends, that reference becomes exactly what ADR-0021
already describes: **a cited source we cannot reach**. It is recorded, it is
never a verified origin, and anything resting only on it is structurally support
and evidentially nothing.

So a tactical diagram published a year after the licence lapsed carries the same
warning as a report citing a deleted article. The alternative — treating a
drawing as self-evidencing because it looks like proof — would make the most
persuasive artefact on the platform the one with the weakest provenance.

**Annotations are non-destructive vector layers.** Nothing is burned into source
video, both because burning it in would be a derivative work and because a layer
that cannot be hidden cannot be corrected.

### 5. A hypothesis is a claim

No parallel truth model. An analyst hypothesis enters as a `Claim`, adjudicates
through the ADR-0002 status machine, accumulates supporting and refuting evidence
through ordinary assertions, and is corrected by supersession like anything else.

```
PROPOSED   → UNRESOLVED
SUPPORTED  → the ordinary corroboration path
CONTRADICTED → DISPUTED or FALSE_OR_MANIPULATED
RETRACTED  → superseded, both revisions readable
```

The states in the product brief map onto the existing machine; they do not
replace it. What the hypothesis layer adds is a **structured proposition
vocabulary for tactical assertions**, which must pass the ADR-0017 admission
tests before any predicate is minted — and most tactical observations will fail
the identity test and stay as claim text, exactly as *"medical scheduled
Tuesday"* does today.

**A hypothesis about a named player is a claim about a real person.** It carries
the same confidence, the same provenance and the same correction obligations.
The drawing tool is an input device, not an exemption.

### 6. Social signals are evidence, never content

An X post or a Reddit thread enters as `Evidence` attached to a `Source`, through
authorised APIs only, subject to every existing rule: independence collapses
across one organisation, aggregators contribute no origin of their own, and an
unreachable citation is a stub.

**No social item may render as an unlabelled fact.** The failure mode is
specific and observed everywhere else: a screenshot of a post appears beside a
live match and acquires the authority of the video next to it.

### 7. Resource tiers are a correctness concern

Eighteen simultaneous full-rate decoders exhaust GPU, memory and network long
before the layout runs out of room. The tiers — master, focused secondary,
visible background, minimised, suspended — exist so that degradation is chosen
and declared rather than arriving as dropped frames.

A tile that has been downgraded says so. A tactical judgement made from a
tile silently reduced to a poster frame is a judgement made from something other
than what the analyst believed they were watching.

### 8. Sessions replay deterministically or they are not evidence

An analysis session — layouts, promotions, annotations, hypotheses, voice
commentary, clip marks — is recorded as an ordered log of attributed operations
against named clocks, and replays to the same result.

A session that replays differently cannot support a published conclusion, and
the sessions worth publishing are precisely the contested ones.

### 9. Gamification rewards calibration, and cannot reward volume

Scoring is computed from calibration, evidence completeness, correction
compliance, peer review and detection lead time. **Activity counts are not
inputs.** A platform that pays for engagement gets sensationalism, and this one
would get it in the form of confident tactical assertions about named players.

## Consequences

**M6.5 must model the match domain before any video work begins.** Fixtures,
squads, line-ups, the official clock, goals, cards, substitutions, VAR decisions,
provider provenance and disputed events. The command centre synchronises against
that domain; building the grid first would mean synchronising against nothing.

**Event-provider disagreement becomes a first-class case.** Two providers timing
one goal differently is not an error to resolve at ingestion — it is two claims,
and the existing machinery already knows what to do with those.

**The write rate changes by orders of magnitude.** Annotations, hypotheses, room
events and clip marks arrive at interaction speed rather than editorial speed.
The coarse persistence sync that serves journalism-rate writes today is not
adequate, which is why M6.3.1 precedes all of this.

**Rights state must be queryable, auditable and time-bounded.** An export
permitted in March may be forbidden in June, and a system that cannot answer
*what were we permitted to do at the time* cannot defend what it published.

## What this decision refuses

* Unauthorised streams, DRM circumvention, and rebroadcasting — by construction.
* A second truth model for anything drawn, spoken or observed live.
* Treating video as self-evidencing because it is persuasive.
* Silent drift correction across the five clocks.
* One entitlement flag covering viewing, recording and export.
* Rendering a metadata-only tile as a failure.
* Any scoring input that rewards volume.

## Alternatives considered

**Hypotheses as their own type with their own lifecycle.** Rejected: it produces
two truth models, and the one attached to live video would win every disagreement
by force of presentation.

**Store the match clock and derive event time from it.** Rejected: it destroys
provider disagreement, which is the signal that catches a mis-stamped feed.

**Burn annotations into an exported rendition.** Rejected twice over — it creates
a derivative work of licensed footage, and a diagram that cannot be corrected is
one this platform's own standards forbid it to publish.

**Start at the full grid and optimise later.** Rejected: synchronisation,
entitlement, failover and replay defects all hide behind an impressive grid, and
each is cheaper to find with one stream than with twenty.
