# ADR-0012 — A typed relationship is a projection of an adjudicated claim

**Status:** Proposed (M5.1) · **Date:** 2026-08-03

## Context

The ontology today is five entity kinds and no typed relationships between
them. Everything relational — who employs whom, who represents whom, who owns
what — exists only as free text inside a claim statement. That is why the
terminal views and the "who first linked X to Y" queries cannot be built: there
is nothing to traverse.

The obvious fix is to add `EMPLOYED_BY`, `OWNS`, `CONTRACTED_TO` and the rest as
graph edges. The obvious fix has a trap in it.

## The trap

An edge asserts. A claim is contestable. If `EMPLOYED_BY` is an independent
edge that anyone can write, then the moment two sources disagree about whether a
player has signed, the graph holds a fact with no evidence behind it and no way
to express the disagreement. Every guarantee in ADR-0001 through ADR-0005 is
routed around, because the edge did not come through the truth-status machine.

Worse, it creates a laundering path: write the claim, fail to get it confirmed,
write the edge anyway. Nothing in the schema would stop it.

## Decision

**A typed relationship edge is a derived projection of an adjudicated claim. It
is never an independent assertion.**

Concretely:

* An edge exists **if and only if** there is a claim at `CONFIRMED_FACT`
  asserting that relationship, and that claim is not superseded.
* Every edge carries a back-reference to the claim that justifies it. An edge
  whose claim cannot be produced is a bug, and the invariant check should say so.
* A **disputed** relationship produces **no edge**. It remains a claim, with its
  supporting and refuting evidence, exactly as today. The absence of an edge is
  not the absence of information — it is the presence of unresolved information,
  and the query layer must surface it as such (ADR-0013).
* Edges are written only by the projection builder, never by an API caller.
  There is no `POST /relationships`.

This keeps one rule intact: **nothing enters the graph as fact without passing
the evidence gate.** Relationships get the same treatment as every other claim,
which is the entire point of the platform.

## Bitemporal validity without an UPDATE

Relationships need `valid_from` and `valid_to` — a loan runs for a season, a
contract expires, a coach is sacked. The end date is almost always learned
*after* the start date, which in a column model is an `UPDATE`, and ADR-0011
established that this schema has none.

Here the problem dissolves, and it dissolves *because* edges are projections.
"The loan ended" is a new claim. When it reaches `CONFIRMED_FACT`, the projection
is rebuilt and the edge acquires its `valid_to`. Nothing was updated; a
derived view was recomputed from an append-only source. This is the payoff for
ADR-0016 and it is why projections and typed relationships had to be decided
together.

Four timestamps therefore attach to every edge, and conflating any two of them
produces a wrong answer to a real question:

| Field | Question it answers |
| --- | --- |
| `valid_from` / `valid_to` | when the relationship held in the world |
| `asserted_at` | when a source first said so |
| `recorded_at` | when we ingested it |
| `confirmed_at` | when it reached CONFIRMED_FACT |

"Who knew first" reads `asserted_at`. "Was he a Liverpool player in March" reads
`valid_from`/`valid_to`. "What did we believe last Tuesday" reads `confirmed_at`.
See ADR-0013.

## Consequences

**Relationship coverage will lag reality**, because a relationship only becomes
an edge once documentary evidence confirms it. A transfer that everyone in the
game knows about produces no `EMPLOYED_BY` edge until the club announces or the
registry records it. That is correct and it is the same trade as everywhere
else: the graph is not the fastest picture of football, it is the defensible one.
The fast picture is the claim stream, which is queryable in its own right.

**Some relationships will never confirm.** Agent representation is rarely
announced officially. Those stay as claims with whatever status the evidence
supports, and the query layer must not present their absence as a negative.

**Migrations must preserve M0–M4 data unchanged.** Edges are additive and
derived; nothing existing is rewritten. A migration that alters a claim to fit
the relationship model is out of scope and would need its own ADR.

## Alternatives rejected

*Edges as independent facts with their own provenance fields.* Duplicates the
evidence model badly, and creates the laundering path above.

*Relationships as a separate store outside the graph.* Loses the ability to ask
"what evidence supports this relationship" in one traversal, which is the only
reason to build the thing.
