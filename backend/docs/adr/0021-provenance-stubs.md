# ADR-0021 — A cited source we cannot reach is a stub, not a rejection

**Status:** Proposed (M5.2) · **Date:** 2026-08-03 · **Amends:** ADR-0001, ADR-0003

## Context

`ProvenanceGraph.add_evidence` refuses evidence whose `derived_from` names a
parent it does not hold. That looks like ordinary referential integrity and it
is not: it discards the citing report.

A report citing something paywalled, offline, deleted, or simply not yet
ingested is ordinary journalism. Refusing it loses two things at once — the
report itself, and the fact that its provenance is incomplete. The second loss
is worse, because incompleteness is a finding.

The inconsistency was found while building the first query family. Three parts
of the system disagree:

| Component | Position |
| --- | --- |
| `ProvenanceGraph.add_evidence` | refuses evidence citing an unknown parent |
| `independence.origin_keys` | handles it — *"an unverifiable origin… never silently disappears either"* |
| ADR-0013 | requires the query layer to declare a stub origin |

Two subsystems and an ADR anticipate a state the graph forbids. The graph is the
component that is wrong.

## Decision

**A cited source we cannot reach is recorded as a typed stub. Evidence may cite
a stub. A stub never counts as a verified origin.**

```
ProvenanceStub
  id
  external_reference      what the citing report pointed at
  asserted_title          what the citing report said it was called
  asserted_publisher      who the citing report said published it
  asserted_published_at   when the citing report said it appeared
  first_observed_at       when we first saw it cited
  status                  UNINGESTED | INACCESSIBLE | PAYWALLED | DELETED | UNKNOWN
```

Every `asserted_*` field is named for what it is: **an attribution made by the
citing report**, not a fact we hold. That naming is the whole safety property.
`title` would invite a reader to treat it as the document's title; the document
may not exist.

### The rule everything else follows from

> **A stub records that a source was cited. It does not establish that the
> source exists, that it says what is attributed to it, or that it is
> independent.**

From which:

* a stub cannot confirm a claim — confirmation needs documentary evidence we
  hold, and we hold a citation rather than a document
* a stub cannot earn source reliability — there is no source, only a claim about
  one
* **a stub lineage is an unverifiable lineage, never an independent one**
* the query layer labels it unresolved, visibly, in the explanation

That last point is the one that would be easiest to get wrong. Counting a stub
as an independent lineage would launder an inaccessible citation into
corroboration: two reports each citing something nobody can read would read as
two-way confirmation. The safe rule is

```
stub lineage = unverifiable lineage
```

not

```
stub lineage = independent lineage
```

### Why a separate field rather than `derived_from`

Evidence gains `cites_stubs`, distinct from `derived_from`.

Overloading `derived_from` would erase the distinction that matters. "Derived
from evidence we hold" and "cites something we cannot see" have opposite
consequences for independence, and a single field would force every consumer to
re-derive which kind it was looking at — which is how the two get confused once.

### Resolution is append-only

Later ingestion may resolve a stub: the real evidence arrives and is linked to
the stub. That link is appended and **the citing evidence is never rewritten**.
A report that cited an inaccessible source did cite an inaccessible source, and
the record of what we could see at the time is part of the audit trail.

**Two stubs are not merged on title similarity alone.** Same rule as ADR-0010
for entities, and for the same reason: a name is not an identifier, and merging
two citations because they look alike would manufacture corroboration out of a
string comparison.

## Consequences

**The graph admission contract changes**, which is why this amends ADR-0001. The
append-only guarantee is untouched: a stub is a node, resolution is a link,
nothing is rewritten.

**Independence gains a third category.** ADR-0003 counted origins as independent
or shared. There is now *unverifiable* as well, and a lineage that is entirely
unverifiable supports nothing. Consumers that reported a single "independent
origins" number must report the unverifiable count beside it or they will
overstate corroboration by exactly the amount this ADR is protecting against.

**A stub can be abused as a citation to nothing.** Nothing stops a source citing
a document that never existed; the stub records the citation faithfully and
grants it no weight, which is the correct handling. What it must never do is
accumulate: a source whose citations never resolve is a signal for M5.3's
reliability work, not something to act on here.

## Alternatives rejected

*Keep refusing the citing evidence.* Loses the report and the finding. The
status quo, and the reason this ADR exists.

*Accept the citation silently with no stub node.* The gap becomes invisible, and
"we could not see the source" degrades into "there was no source" — a stronger
claim than the evidence supports, made by omission.

*Treat a stub as a normal source with low reliability.* Manufactures a source
that may not exist and lets it earn a track record. ADR-0014's origin-only
credit rule already forbids scoring things that are not origins.
