# ADR-0018 — Folding several confirmed claims into one edge

**Status:** Proposed (M5.1) · **Date:** 2026-08-03

## Context

ADR-0012 says an edge exists where a confirmed, unsuperseded claim asserts a
relationship. It does not say what happens when **several** confirmed claims
assert the same one, which is the ordinary case rather than the exception: a
club announces a signing, the federation records a registration, and a later
claim says the contract ended. Three claims, one relationship.

ADR-0016 invariant 1 anticipates this — "a relationship may legitimately be
supported by several confirmed claims" — and fixes the existence rule at *at
least one in force*. It leaves open what the resulting edge should say when
those claims do not agree, and one field where they can disagree is dangerous.

Four decisions were needed to build the projection. Each is a place where the
obvious choice is wrong in the direction that publishes something false.

## Decision 1 — The interval key includes `valid_from`

Claims fold into one edge when they agree on
`(relationship, subject, object, valid_from)`.

Keying on the pair alone would merge a player's two spells at the same club into
one continuous employment and answer "was he there in March" wrongly for the gap
between them. The cost is that a claim closing a loan must restate which loan it
closes; that is the correct cost, because a closure that does not say what it
closes is ambiguous in exactly the cases where it matters.

## Decision 2 — The earliest confirmed end date wins

Where several confirmed claims supply a `valid_to`, the edge takes the
**minimum**.

Two confirmed claims can disagree about when a contract ended — a termination
announcement and a registry record written to the original expiry. Taking the
later one keeps a player at a club he has left, which is the over-call and the
one that gets published. Taking the earlier one ends a relationship that may
still be running, which under-calls and is recoverable: supersede the claim that
closed it early and the next build reopens it.

This is a folding rule, **not a resolution of the contradiction.** Every
justifying claim stays on the edge, so the disagreement is recoverable at the
read layer. Surfacing it as a contradiction is M5.2's job (ADR-0013) and this
ADR does not discharge that obligation.

## Decision 3 — Confidence is the maximum across justifying claims

The existence rule is existential: one confirmed claim is enough. Confidence
follows the same quantifier and reports the best-supported justification still
in force.

The minimum was rejected as perverse rather than cautious. It would let an extra
corroborating claim *lower* the score of a relationship that is no less well
evidenced than it was before, which punishes corroboration — the opposite of
what ADR-0003 and ADR-0004 are for. Caution is not served by understating a
number attached to an edge that exists either way; the cautious decision was
made upstream, in refusing to project the edge at all without documentary
evidence.

## Decision 4 — The content hash excludes confidence

ADR-0016 invariant 8 requires the hash to be stable for a given
`(graph state, builder version)` and to exclude build metadata. Confidence is
not obviously build metadata, but it behaves like it: the recency factor in
ADR-0004 decays against wall-clock time, so two builds of an unchanged graph an
hour apart legitimately score differently.

Including it would make invariant 8 fail on a system that was working perfectly.
An invariant that fails when nothing is wrong gets reclassified as flaky and
then deleted, which is precisely the outcome ADR-0016 was written to prevent. So
the hash covers *which relationships exist over which intervals, justified by
which claims*, and confidence is verified by its own tests.

The builder version is inside the hash, so a builder change moves it. That is
intended: the property is determinism, not permanence.

## `DIAGNOSED_WITH` is modelled and refuses construction

ADR-0017 admitted the type with an obligation, and the M5.1 brief says to model
it structurally while implementing no ingestion path that records a specific
diagnosis. This is implemented as a **hard refusal in the constructor** of
`RelationshipClaim`, not a convention and not a warning.

An advisory flag is one that gets passed. What would be passed here is medical
information about an identifiable person, where a wrong projection is not a
data-quality issue but a disclosure. The refusal names the review it is waiting
on, so lifting it is a decision somebody takes deliberately rather than a
default nobody chose.

**Correction, M5.1.1-impl increment 7.** This refusal was implemented in the
constructor of the declaration record. When increment 6 moved the projection's
input authority to claim propositions, the guard did not move with it: a
`DIAGNOSED_WITH` proposition constructed cleanly and projected an edge. The
refusal now sits on `Proposition` and the vocabulary metadata lives in
`domain.enums` beside the type itself.

The general lesson is worth more than the fix. **A guard attached to one carrier
type is lost the moment that type is superseded.** The tests were rewritten to
assert the property over `NO_INGESTION_PATH` and over the builder's output,
rather than over the class that happened to carry the check, so the next change
of input authority fails loudly instead of silently widening what the system
will publish about someone's health.

**Open question, deliberately not resolved here:** whether NQ-FIN should record
specific diagnoses at all, as against availability status — fit, doubtful, ruled
out, with a return date — which carries most of the journalistic value at a
fraction of the exposure. That is a data-protection determination. Engineering
should not settle it by shipping a working path and waiting to see if anyone
objects.

## What this does not close: the declaration-to-claim binding

ADR-0012 shuts the laundering path it names — write the claim, fail to get it
confirmed, write the edge anyway. A second path is left open and should be
stated plainly rather than discovered later.

Nothing verifies that a `RelationshipClaim` describes what its claim actually
says. A claim confirmed by a stadium naming-rights announcement will carry an
`EMPLOYED_BY` declaration between two unrelated entities, and the projection
will build the edge, because the adjudication gate answers *whether this claim
is confirmed* and never *is this what the claim asserts*.

It cannot be closed at this layer today. A claim carries `subject_actor_ids`
(`act_…`) while relationships join entities (`ent_…`), and there is no mapping
between the two because entity resolution is not wired into ingestion — a
deliberate gap, since automatic resolution would let an ingestion credential
drive identity decisions (ADR-0010). Enforcing the join before that link exists
would reject every legitimate declaration.

The exposure today is structural rather than live: M5.1 ships no ingestion path
and no API that writes a declaration, so nothing outside the test suite can
create one. It becomes real the moment something does, which is why it is
recorded now and not when the first adapter needs it.

The eventual fix is a checked binding: a declaration names the resolved entities
its claim is about, and the builder refuses one whose subject and object are not
among them. That requires resolution in the ingestion path and belongs with that
work, not here.

## Consequences

A relationship whose end date is contested reads as ended on the earlier date
until an editor supersedes the claim behind it. Under-reporting the tail of a
relationship is visible and correctable; the alternative is not.

Two confirmed claims that disagree about an end date currently produce a
quiet fold rather than a surfaced contradiction. This is a known gap, owned by
M5.2, and the information needed to close it is preserved on the edge.

The folding rules live in one function, `_fold`, so changing any of them is a
single visible edit rather than a condition adjusted at a call site.
