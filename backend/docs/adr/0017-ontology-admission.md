# ADR-0017 — Admission rules for ontology types

**Status:** Proposed (M5.1) · **Date:** 2026-08-03

## Context

M5.1 adds eleven node kinds and eleven relationship types in one milestone.
Left ungoverned, an ontology accretes: someone needs `SPONSORS_KIT_ONLY`, then
`SPONSORS_SLEEVE`, then a type for a specific competition's registration quirk.
Each addition is individually reasonable and the aggregate is unmaintainable —
every query has to know the whole vocabulary, and half the types are empty.

A gate is needed. The obvious gate — *"can this be represented as an assertion
instead?"* — does not work, because **everything can be represented as an
assertion.** Taken literally it always answers "add nothing", so in practice it
gets ignored, which is worse than having no rule.

## Decision

A candidate type is admitted only if it passes **all four** tests. Otherwise it
stays as claim content.

**1. Identity.** Does it need to be resolved across providers? Anything that two
sources will name differently and that must be joined needs a node kind, because
joining is what entity resolution does and it only operates on entities. A
concept never referred to by name across sources does not need one.

**2. Traversal.** Do we need to query *through* it, not merely *about* it?
`AUTHORED_BY` earns its place because "what else has this journalist written"
traverses it. An attribute that is only ever read off a single claim does not.

**3. Temporal validity.** Does it start and end? Relationships that hold over an
interval need `valid_from`/`valid_to` and belong as typed edges. Point-in-time
facts are claims.

**4. Adjudicability.** *This one is specific to this architecture and it is the
sharpest filter.* Under ADR-0012 an edge exists only where a claim reached
`CONFIRMED_FACT`, which requires documentary evidence. So: **is there a kind of
document that could ever confirm this relationship?** If not, the edge can never
be projected, and adding the type creates a permanently empty table whose
emptiness reads as a negative finding.

## What test 4 rejects, including from our own list

`REPRESENTED_BY` is the uncomfortable case. Agent representation is rarely
announced officially and almost never appears in a registry. It passes tests 1
through 3 comfortably and fails 4 much of the time.

It is admitted anyway, because representation *is* sometimes documented — agency
filings, regulatory registers, club announcements on completed deals — but it
will be **sparse**, and the sparsity is not evidence that players lack agents.
Any query returning representation must distinguish "no edge" from "no
relationship", and the M5.2 query layer must not present an absent edge as a
negative (ADR-0013).

That distinction is the general obligation this test creates: a type admitted
knowing it will be sparse must have its sparsity handled at the read layer, or
it will quietly assert things about people that nobody claimed.

## `DIAGNOSED_WITH` and the fifth question

One more test applies to a small number of types: **what is the cost of being
wrong, and who bears it?**

Medical information about identifiable people is a distinct legal category in
essentially every jurisdiction NQ-FIN would operate in, and a wrongly projected
`DIAGNOSED_WITH` edge is not a data-quality issue but a disclosure about
someone's health.

The structural model is right — a diagnosis as a projection of an adjudicated
claim, temporal and attributable, is far safer than a mutable field on a player
record. But *structurally safe to store* is not the same as *appropriate to
store*, and the second question is not an engineering one.

M5.1 therefore models the type and implements **no ingestion path that records a
specific diagnosis.** Availability status — fit, doubtful, ruled out, with a
return date — carries most of the journalistic value at a fraction of the
exposure. Whether to go further is for the data-protection review.

## Applying the gate to the M5.1 list

All eleven relationship types pass 1–3. On test 4:

- **Strong** — `EMPLOYED_BY`, `CONTRACTED_TO`, `LOANED_TO`, `REGISTERED_WITH`,
  `COACHES`, `OWNS`, `MEMBER_OF`: routinely documented by clubs, registries or
  regulators.
- **Moderate** — `SPONSORS`, `AUTHORED_BY`: usually documented, sometimes only
  in passing.
- **Sparse by nature** — `REPRESENTED_BY`, `DIAGNOSED_WITH`: admitted with the
  obligations above.

## Consequences

Adding a type after M5.1 requires answering the four tests in the pull request.
That is friction by design; a type is cheap to add and expensive to remove once
queries depend on it.

The gate will sometimes reject something genuinely useful that simply is not
documentable. The answer there is a claim, which loses traversal but keeps the
information — and keeps it honestly labelled as unconfirmed.
