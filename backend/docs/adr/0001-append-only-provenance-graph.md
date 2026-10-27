# ADR-0001 — The provenance graph is append-only

**Status:** Accepted · **Date:** 2026-08-03

## Context

NQ-FIN's value proposition is that every published claim has a traceable evidence
chain and every correction remains visible. Both properties are trivially
falsifiable if any node can be edited in place: a claim silently upgraded from
`SINGLE_SOURCE_REPORT` to `CONFIRMED_FACT` leaves no trace that it was ever
lower, and an audit six months later cannot reconstruct what was known when.

Most editorial systems treat status as a mutable column because it is the
cheapest thing to build. The cost surfaces during an incident, which is exactly
when the system needs to be trustworthy.

## Decision

Nodes are immutable. `ProvenanceGraph` exposes no update, delete, or
set-status method, and a test asserts that no such method appears in its public
surface.

- A status change creates a **new claim** joined to the old by a `SUPERSEDES` edge.
- A withdrawal creates a `RETRACTS` edge; the retracted evidence stays readable.
- An ingestion mistake is fixed by superseding, not by editing.

The storage schema mirrors this: insert-only tables, no nullable
"current status" column, and corrections represented as rows in `supersessions`.

## Consequences

**Accepted costs.** Storage grows monotonically. Reads that want "the current
revision" must follow a supersession chain (`current_revision`, O(chain length),
cycle-checked). Every correction allocates new node ids, so external references
to a claim id refer to a *revision*, not a lineage — callers wanting the live
version must ask for it explicitly.

**What this buys.** "What did we know at time T, and on whose word?" is
answerable by construction rather than by discipline. Correction propagation
(ADR-0005) becomes a graph traversal instead of a policy. The audit story stops
depending on anyone remembering to write an audit record.

## Alternatives rejected

*Mutable nodes with a separate audit log.* The audit log and the live state drift
apart the first time anything writes around the logger, and nothing structurally
prevents that.

*Event sourcing with periodic snapshots.* Equivalent guarantees, materially more
machinery. Revisited if graph size makes full replay impractical; the insert-only
log already provides the substrate for it.
