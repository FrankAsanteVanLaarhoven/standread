# Architecture constitution

Ten articles. Every future ADR is checked against them, and an ADR that
contradicts one is either wrong or is proposing a constitutional amendment —
which is a decision to take deliberately, not to discover afterwards.

**Each article carries its implementation status, and the status is verified
against the code rather than asserted.** An aspirational constitution is worse
than none: it reads as a guarantee and functions as a wish. Where an article is
not yet true, it says so and names what would make it true.

| Article | | Status | Enforced by |
| --- | --- | --- | --- |
| I | Claims are authoritative | Implemented | `tests/invariants/test_projection_invariants.py` — invariants 5, 6 |
| II | Evidence determines truth status | Implemented | `tests/unit/test_truth_status.py` |
| III | Projection derives; it never creates | Implemented | `tests/integration/test_relationship_projection.py`, `tests/invariants/test_projection_invariants.py` |
| IV | Identity resolution is editorial | Implemented | `tests/invariants/test_ingestion_resolution_boundary.py` |
| V | History is append-only | Implemented | `tests/unit/test_graph.py::test_there_is_no_mutation_api` |
| VI | Every published relationship is explainable | Implemented | `ConfidenceBreakdown.explain`, `MatchAssessment.explain`, `RelationshipEdge.justifying_claim_ids` |
| VII | Every relationship is justified by claims in force | Implemented | invariant 1, plus the input-authority tests |
| VIII | Every confidence score is reproducible | **Planned (M5.3)** | nothing — no enforcement exists |
| IX | Trust boundaries are explicit | Implemented | `tests/unit/test_auth_scopes_policy.py`, `tests/integration/test_authz.py` |
| X | Replay is deterministic | Implemented | `tests/invariants/test_projection_invariants.py` — invariants 3, 4 |

Nine of ten are implemented and guarded. The one that is not is set out below,
because a status column that hides its own qualifications is the failure this
document exists to prevent.

## Articles III and VII — closed in M5.1.1-impl increment 6

> **III.** Projection derives; it never creates.
> **VII.** Every relationship is justified by claims in force.

Both held for edge **existence** from M5.1 and failed for edge **content** until
increment 6. Content was unbound: nothing verified that a relationship
declaration described what its claim *said*, so a claim confirmed by a stadium
naming-rights announcement projected an `EMPLOYED_BY` edge between two unrelated
entities. The projection was creating knowledge no claim asserted, which is
precisely what Article III forbids.

It closed by construction rather than by validation. The builder reads the
proposition on the claim revision in force; a proposition is part of its claim,
so there is no reference left that could point at the wrong thing. Declarations
are no longer read at all, asserted structurally — the builder module does not
name the type.

**What still guards it:** the exploit itself is a test asserting absence, and
the input-authority tests assert that every projected field traces to the
confirmed claim revision's proposition and the in-force resolutions of its
endpoint mentions.

## Article IV — now structurally guarded

> Identity resolution is editorial, never ingestion.

This previously held only because resolution had never been wired into
ingestion — a property of what had not been built rather than of anything
enforcing it. *"No ingestion code currently calls resolution"* is not the same
claim as *"the architecture prevents ingestion from calling resolution"*, and
only the second survives a new contributor in a hurry.

`tests/invariants/test_ingestion_resolution_boundary.py` now closes it in three
layers, because there are three ways in:

* **import** — no module under `nqfin/ingestion/` imports from `nqfin.entities`
* **reference** — no ingestion module names a resolution type, which catches a
  registry arriving as a parameter rather than an import
* **wiring** — the modules that may hold an `EntityRegistry` are an allow-list,
  so a new hand-off site is a visible diff rather than a silent capability

Each layer was proved to fail against a deliberate violation before the
guarantee was claimed.

## Article VIII — planned, with nothing standing in for it

> Every confidence score is reproducible.

Not implemented, and there is no partial credit to claim. `model_version`,
`evaluation_time` and `policy_version` appear nowhere in `src`. The
`relationship_edges` table stores a bare `confidence` float with no record of
the conditions that produced it.

Scoring is a pure function of `(status, view, sources, now)`, so a score *can*
be reproduced given identical inputs — but nothing stores the clock or the model
version alongside the result, so nothing can establish that the inputs were
identical.

The consequence is the one ADR-0015 names: after a scoring change, replay cannot
distinguish

* confidence changed because the evidence changed, from
* confidence changed because the algorithm changed.

**What closes it:** M5.3. Every confidence-bearing object carries
`confidence_model_version`, `evaluation_time`, `lineage_version`,
`policy_version` and its scoring explanation, and `as_of` queries reproduce
published figures exactly.

Until then this article is a commitment, not a description, and is labelled as
one.

## Amending this document

An ADR that contradicts an article must say so in its own text and argue the
amendment. Silent divergence is the failure mode; the articles are short so that
a contradiction is obvious rather than arguable.

Status changes are not amendments. Moving Article VIII from Planned to
Implemented is a fact about the code and belongs in the same commit that makes
it true — with `ARCHITECTURE_STATUS.md` updated in that commit, which
`tests/invariants/test_architecture_status.py` enforces.
