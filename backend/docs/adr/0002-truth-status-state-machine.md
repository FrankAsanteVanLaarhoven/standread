# ADR-0002 — Structural legality and evidence sufficiency are separate checks

**Status:** Accepted · **Date:** 2026-08-03

## Context

A claim's status can change for two very different reasons, and conflating them
produces refusals nobody can act on. "You cannot do that" and "you have not
earned that yet" are different messages to an editor, and they map to different
HTTP semantics.

## Decision

Two independent gates, both of which must pass:

1. **Structural legality** — the `(from, to)` pair appears in `TRANSITION_TABLE`.
2. **Evidence sufficiency** — the gate predicate for the target status is
   satisfied by the evidence currently attached.

The table can be audited without reading a single predicate; the predicates are
pure functions of an `EvidenceView` and can be tested without constructing a
graph. At the API boundary, structural failure is `409` and evidence failure is
`422`.

Three rules in the table carry most of the weight:

**`CONFIRMED_FACT` has no outgoing edge to any lesser evidential status.** A
confirmed fact is corrected — to `DISPUTED`, `FALSE_OR_MANIPULATED` or
`UNRESOLVED` — never quietly demoted to a rumour. Demotion would let a story
lose its confirmation without triggering a correction.

**`UNRESOLVED` is reachable from everywhere and its gate always passes.**
Retreating to "we do not know" must never be blocked. It is the safe state and
the destination of every correction.

**`FALSE_OR_MANIPULATED` cannot return directly to any evidential status.** A
claim found false must pass back through `UNRESOLVED` or `DISPUTED` before it can
be published again at any confidence.

## Consequences

The table is verbose and partly redundant with the gates. That redundancy is the
point: a reviewer can read the legal moves without trusting the predicate logic,
and property tests assert the two never disagree about what is reachable.

Self-transitions are rejected. A no-op is not a transition, and permitting one
would create audit records that say nothing happened.

`GET /claims/{id}/transitions` returns every candidate with both gate results and
the gate's own reasons, so editorial tooling never guesses at a refusal.
