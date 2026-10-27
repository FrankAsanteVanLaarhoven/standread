# ADR-0016 — Projections are disposable; the graph is authoritative

**Status:** Proposed (M5.2) · **Date:** 2026-08-03

## Context

The query families in ADR-0013 traverse derivation closures, supersession chains
and assertion sets. Computed from the graph on every request, the expensive ones
will not serve a terminal at interactive latency.

The standard answer is materialised read models. The standard failure is that
the read model gradually becomes the thing people actually query, then the thing
people trust, then — after someone fixes a bug directly in the projection because
it was faster — the thing that disagrees with the graph and wins.

## Decision

**Every projection is disposable, rebuildable, and never authoritative.**

Four rules:

1. **No projection accepts a write from anything but the projection builder.**
   No API path, no manual correction, no backfill script. A wrong projection is
   fixed by fixing the builder and rebuilding.
2. **A full rebuild from an empty state must equal the incrementally maintained
   state.** This is asserted by a test that builds both and compares, and it is
   the single check that keeps the projection honest. When it fails, the
   projection has drifted and the graph is right.
3. **Projections carry their `built_from` watermark and builder version.** A
   consumer can tell how stale a read model is, and a stale read model is a
   visible condition rather than a silent wrong answer.
4. **Dropping every projection table loses nothing.** If a rebuild cannot restore
   it, it was not a projection — it was state hiding in a cache, and it needs to
   be in the graph with the guarantees that implies.

## Why this matters more here than in a typical system

In an ordinary application a stale read model shows an old number. Here it can
show a **retracted claim as live**, or a confirmed correction as unapplied. The
correction-propagation guarantee of ADR-0005 is a property of the graph, and it
only reaches a reader through whatever the query layer serves.

So projections must be rebuilt or invalidated on correction, and the acceptance
criterion for M5.2 is not "queries are fast" but **"a correction is visible in
every query family that could return the corrected claim."** A projection that
serves stale corrections is worse than no projection, because the platform's
distinguishing promise is that corrections propagate.

## The invariants, stated as tests

Informal expectations rot. These are executable, and they belong in a single
file so that weakening one is a visible act rather than an edit buried in a
refactor.

| # | Invariant | How it fails in practice |
| --- | --- | --- |
| 1 | Every projected edge resolves to at least one **live, unsuperseded, confirmed** claim | an edge outlives the claim that justified it |
| 2 | A rebuild from an empty database equals the incrementally maintained state | drift accumulates silently |
| 3 | Build order is deterministic; concurrent input order does not change output | two replicas disagree |
| 4 | Replay of the same graph at the same builder version is byte-identical | non-determinism hides real drift |
| 5 | No projection is written by anything but the builder | a manual fix becomes authoritative |
| 6 | Dropping every projection table loses nothing recoverable | state was hiding in a cache |
| 7 | Builder version and `built_from` watermark are recorded | staleness is invisible |
| 8 | The content hash is stable for a given `(graph state, builder version)` | see below |

Two of these need precision, or they become flaky tests that somebody deletes.

**Invariant 1 says "live, unsuperseded, confirmed", not "at least one claim".**
A weaker phrasing admits an edge justified by a superseded claim as long as some
other claim also points at it, which is exactly the state that survives a
correction. A relationship may legitimately be supported by several confirmed
claims; the invariant is that **at least one is currently in force**, and that
when the last one is superseded or retracted the edge disappears on the next
build.

**Invariant 8 is conditional on the builder version, and hashes content only.**
A hash that changed on every rebuild would be useless, so it must exclude build
metadata — `built_at`, watermarks, row identity — and canonicalise ordering.
Equally, the hash **should** change when the builder changes: a global "hash
never changes" rule would forbid legitimate improvements and get suppressed the
first time someone fixed a bug. The property is *determinism*, not *permanence*.

## Relationship edges are projections too

The typed relationships in ADR-0012 fall under this ADR entirely. They are
derived from adjudicated claims, written only by the builder, and rebuildable
from scratch. That is what allows a relationship's `valid_to` to be learned
later without an `UPDATE` on authoritative state: the claim is appended, the
projection is recomputed.

## Consequences

Rebuild cost grows with history. At football's scale this is not a near-term
concern, and when it becomes one the answer is incremental rebuild with periodic
full verification — not making the projection authoritative.

Two code paths compute the same answer: the direct graph traversal and the
projection. They must be tested against each other, which is real ongoing cost.
It is also the only thing that keeps them honest, and it is cheaper than an
incident where the terminal and the audit log disagree about what was published.
