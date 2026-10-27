# ADR-0013 — Query semantics over an append-only graph

**Status:** Proposed (M5.2) · **Date:** 2026-08-03

## Context

Everything needed to answer "who first linked Player X with Club Y" is already
recorded: assertions, sources, derivation chains, timestamps. What is missing is
a way to ask.

A query layer over an append-only graph with supersession, corrections and
contradictions is not a thin read API. Every default it picks is an editorial
act performed silently at scale.

## Three clocks, never conflated

| Clock | Meaning | Wrong answer if conflated |
| --- | --- | --- |
| **Event time** | when it happened in football | a medical dated by when we read about it |
| **Publication time** | when a source said it | "who broke it first" ranked by our ingestion order |
| **Ingestion time** | when we recorded it | an outage looks like a slow news day |

Every query result must carry all three where they exist, and every ordering
must name which one it sorts by. `ORDER BY time` with an unspecified clock is
rejected in review.

The "who broke it first" query is the sharp case. Ranking by ingestion time
answers *when our pipeline noticed*, which is a property of our infrastructure,
not of journalism — and publishing it as a scoop attribution would be wrong
about a real person's work.

## Supersession: resolve, never hide

A claim corrected three times exists as four nodes. A naive query returns all
four and double-counts; a careless fix returns only the newest and erases the
correction.

**Default:** queries resolve to the revision currently in force, one row per
claim lineage.

**Always available:** the full revision chain, on the same result, addressable
without a second round trip. A caller that renders only the current status is
making that choice explicitly rather than being handed a graph with the
corrections already stripped out.

**As-of queries are first class.** `as_of=<timestamp>` returns what the system
believed at that moment — the revision in force then, the confidence computed
from the priors in force then (ADR-0015). This is what makes "why did we publish
that" answerable months later, and it is the whole reason the graph is
append-only.

## Contradictions are results, not noise

**No query may filter out `DISPUTED` claims by default.** A default that hides
contested claims makes the platform quietly agree with whichever side has more
volume — the failure ADR-0003 exists to prevent, reintroduced at the read layer.

Filtering by status must be explicit and visible in the response, so a caller
can never receive a filtered result believing it is complete. Where a query
returns a relationship (ADR-0012), it must also return whether contradictory
claims about that relationship exist, because the edge alone cannot express it.

## Originator versus republisher

"Which journalist originated this report rather than repeating it" is answerable
only through the derivation closure built in M2. First-assertion queries must
resolve to the **origin** of the evidence chain, not the earliest row.

This reuses `nqfin.domain.independence` rather than reimplementing chain
walking. Two implementations of origin resolution will diverge, and the moment
they diverge the credibility guarantee is gone in whichever one is newer.

Where the origin is a stub (an item cited but never ingested), the query must
say so. Reporting the earliest *known* assertion as the originator, when the
graph records that something earlier existed, is a false attribution.

## Determinism and pagination

* Every ordering is total: `(chosen_clock, id)`. Timestamps collide, and a
  paginated query with a non-total order silently drops and duplicates rows.
* Pagination is keyset, not offset. Offset pagination over an append-only graph
  shifts under concurrent writes.
* Identical query plus identical `as_of` returns identical results. This is
  testable and should be tested.

## Explanations

Every result carries the graph path that produced it — which assertions, which
evidence, which sources. This is not a debugging affordance; it is the product.
A confidence figure a journalist cannot trace is one they cannot publish behind.

## Machine-readable exclusions, and the reachability rule

A query that returns nothing must say which kind of nothing. `ExclusionCode` is
that vocabulary, and it is machine-readable rather than prose because a terminal
has to distinguish "we have not adjudicated the identity yet" from "the claim
was contested" without parsing a sentence.

**Every declared code must be emitted by some path**, asserted by a sweep in
`tests/integration/test_query_history.py`. A code nothing can emit is worse than
an absent one: a terminal that never sees it concludes the condition does not
happen, rather than that it cannot be represented.

Two consequences of applying that rule during M5.2:

`WITHDRAWN_RESOLUTION` was **removed**. Nothing in the registry withdraws a
resolution — `re_resolve` supersedes, so there is always one in force once a
mention is resolved. The code returns if and when the operation is modelled.

`BLOCKED_RELATIONSHIP_TYPE` is deliberately **unreachable and kept**. A blocked
predicate cannot reach a proposition at all, because `Proposition` refuses one
at construction (ADR-0018). The code exists so the exclusion vocabulary is
complete for a reader, and its unreachability is the stronger guarantee rather
than a gap. This is the one exception, and it is named in the sweep.

## Contradiction is evidence-based, not claim-to-claim

`EdgeType.CORROBORATES` and `EdgeType.CONTRADICTS` were declared in M0, never
written by anything, and **retired in M5.2**.

They were removed for what leaving them invited rather than for being unused.
`EdgeType` names relations in the provenance graph and `RelationshipType` names
relations in football; a vocabulary containing both makes
*Player A — CONTRADICTS — Club B* look like a sentence the system could produce.
It is not a statement about football and no evidence could justify it.

The compatibility audit found no persisted or external use: graph edges are
derived on replay rather than stored, no column has ever held an `EdgeType`
value, neither name appears in the OpenAPI schema, and `git log -S` finds no
commit that referenced either. So removal was immediate rather than staged.

`FOOTBALL_PREDICATES` and `EVIDENTIAL_RELATIONS` in `domain.enums` now declare
the two categories, and `tests/invariants/test_vocabulary_boundary.py` asserts
they stay disjoint. `EVIDENTIAL_RELATIONS` is written literally rather than
derived from `EdgeType`, because a derived version would let retiring a member
remove the protection against re-adding the same concept as a football
predicate — a hole the first version had, found by doing exactly that and
watching the test pass. What the graph records is a **refuting
assertion** attaching evidence to a claim, so the contradiction family reports
`contradicting_evidence_id`. Naming it `contradicting_claim_id` would put a
false label on a real result.

Two claims coexisting is never inferred to be a contradiction. A player with two
spells at one club over different intervals disagrees about nothing, and
inferring conflict from coexistence would manufacture contested findings out of
ordinary careers.

## Consequences

Queries are more expensive than a denormalised search index would be. That is
what ADR-0016 is for — materialise projections, keep the graph authoritative.

The API surface is larger than a generic filter endpoint, because named query
families with explicit semantics are safer than a query language that lets a
caller construct a silently-wrong question. Adding a query family is cheap;
retracting a wrong answer is not.
