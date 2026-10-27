# M5 — Intelligence Queryability and Source Reputation

**Status:** M5.1 implemented; M5.2 and M5.3 specified, not started · **Date:** 2026-08-03

## Objective

Convert the existing append-only truth graph into an operational intelligence
terminal by expanding its ontology, exposing stable analytical queries, and
deriving evidence-based source reliability from adjudicated outcomes.

M5 **does not rebuild the intelligence graph.** The graph — claims, evidence,
sources, corroboration, contradiction, supersession, confidence, forecast — is
M0 and is the most complete subsystem in the repository. M5 makes it askable.

## Decisions this milestone rests on

| ADR | Decision |
| --- | --- |
| [0012](../adr/0012-typed-relationships-are-claim-projections.md) | A typed relationship is a projection of an adjudicated claim, never an independent assertion |
| [0013](../adr/0013-query-semantics.md) | Three clocks, as-of queries, supersession resolved but never hidden, contradictions never filtered by default |
| [0014](../adr/0014-earned-source-priors.md) | Origin-only credit, hierarchical shrinkage, and the reputation feedback loop kept open |
| [0015](../adr/0015-editorial-authority-over-reputation.md) | Computed scores advisory; historical confidence stays reproducible |
| [0016](../adr/0016-projections-are-disposable.md) | Read models rebuildable; the graph remains authoritative; eight executable projection invariants |
| [0017](../adr/0017-ontology-admission.md) | Four admission tests before any ontology type is added |

Read all six before starting. Each records a failure mode that the obvious
implementation walks straight into.

## Scope

### M5.1 — Ontology expansion

Node kinds: coach, academy, owner, sponsor, contract, medical record, document,
journalist, agency, federation, competition season.

Relationship types: `EMPLOYED_BY`, `REPRESENTED_BY`, `OWNS`, `SPONSORS`,
`CONTRACTED_TO`, `LOANED_TO`, `REGISTERED_WITH`, `COACHES`, `MEMBER_OF`,
`DIAGNOSED_WITH`, `AUTHORED_BY`.

Every relationship carries `valid_from`, `valid_to`, provenance, confidence, and
a back-reference to the claim that justifies it. Edges are written only by the
projection builder (ADR-0012). Existing M0–M4 data is preserved unchanged.

Every type is admitted through the four tests in ADR-0017 — identity,
traversal, temporal validity, adjudicability. Two pass with obligations
attached: `REPRESENTED_BY` and `DIAGNOSED_WITH` will be **sparse**, and their
sparsity must never read as a negative finding at the query layer.

`DIAGNOSED_WITH` deserves specific care: medical information about identifiable
people is a distinct legal category in most jurisdictions this platform would
operate in. It is in scope structurally; whether NQ-FIN records specific
diagnoses rather than availability status is a question for the data-protection
review, not for the implementer. M5.1 implements no ingestion path recording a
specific diagnosis.

### M5.2 — Query layer

Read-only query families over the graph: claims for an entity; claims by status
and time range; assertions by a source; first known assertion; independent
corroborations; contradictions for a subject; supersession history; source-to-claim
provenance; claims awaiting adjudication; transfer claims joining two clubs and
a player.

Every result carries its graph path. Ordering is total and its clock is named.
Pagination is keyset. Contradictions are never filtered by default.

### M5.3 — Earned source priors

Replace permanent neutral priors with computed, explainable, uncertainty-aware,
context-specific scores derived only from documentary adjudications of claims
the source *originated*.

Output: `global_prior`, `transfer_prior`, `injury_prior`, `club_specific_prior`,
`competition_specific_prior`, `sample_size`, `credible_interval`,
`model_version`, `calculated_at`.

## Sequencing

**M5.1 → M5.2 → M5.3, in that order, each independently shippable.**

The order is a dependency, not a preference. M5.3 cannot be computed without the
adjudication-history queries from M5.2, and M5.2's relationship queries are
uninteresting without M5.1's edges. Attempting them in parallel produces a
scorer validated against queries that are themselves unvalidated.

**M5.3 is additionally gated on the frozen corpus** (see blockers). If the corpus
is not ready, ship M5.1 and M5.2 and stop. A scorer without a corpus is a number
generator.

## Additions to the approved specification

Four items argued in the ADRs and not present in the approved scope. Each is a
correctness or safety matter rather than a preference.

**1. The reputation feedback loop (ADR-0014).** Source priors feed confidence; if
adjudication were influenced by confidence, reputation would score its own
inputs and converge on its initial conditions. The loop is currently broken by
construction because `CONFIRMED_FACT` gates on evidence kind, not confidence.
M5.3 must keep it broken and must assert it: recomputing all priors, then
re-adjudicating, must change no adjudication.

**2. Protected sources are never scored (ADR-0014).** A score plus sample size,
topic distribution and timestamps narrows a confidential identity to whoever was
positioned to know those things at those times. Exclusion is asserted in a test
and added to `docs/threat-model.md`.

**3. Historical confidence must stay reproducible (ADR-0015).** Once priors
move, yesterday's published figure recomputes differently and nothing explains
the gap. Every confidence breakdown records the `model_version` and
`calculated_at` of the priors that fed it, and `as_of` queries reproduce
published numbers exactly. Without this, M5.3 breaks a guarantee M0 established.

**4. Corrections must be visible through projections (ADR-0016).** A stale read
model can serve a retracted claim as live. The acceptance criterion for M5.2 is
not query latency but that a correction appears in every query family that could
return the corrected claim.

## Acceptance criteria

- Ontology contains the approved node kinds and typed edges, each justified against the ADR-0017 admission tests in the pull request.
- The eight projection invariants of ADR-0016 exist as executable tests in one file.
- A sparse relationship type returns "no confirmed relationship recorded", never an implied negative.
- Every typed edge resolves to the confirmed, unsuperseded claim that justifies it; an edge without one fails the invariant check.
- Disputed relationships produce no edge and remain visible as claims.
- Existing migrations round-trip with no data loss; M0–M4 rows unchanged.
- Every query result exposes its supporting graph path.
- First-assertion queries distinguish originators from republishers via the M2 derivation closure, and declare when the origin is a stub.
- No query family filters contradictions by default; explicit filters are echoed in the response.
- `as_of` queries reproduce historical status **and** historical confidence exactly.
- A full projection rebuild equals the incrementally maintained state.
- A correction is visible in every query family that could return the corrected claim.
- Source priors are reproducible from immutable history given a `model_version`.
- Neutral priors remain where evidence is insufficient; gating uses the credible-interval lower bound.
- Small-sample sources cannot reach extreme scores; asserted with an adversarial test.
- Protected sources receive no score.
- Recomputing all priors changes no claim's status.
- Manual overrides are attributed, justified, insert-only and reversible.
- Backtest demonstrates calibration on the frozen corpus.
- Coverage does not regress below 94%; suite exceeds the 381-test baseline; strict typing, migration up/down, and adversarial tests pass.

## Non-goals

Live-feed licensing integrations · tactical analytics · autonomous social
publishing · newsroom collaboration · real whistleblower submissions ·
private-source identity inference · predictive transfer probabilities · public
journalist leaderboards · commercial source rankings.

## Blockers, tracked not resolved

| Blocker | M5 response |
| --- | --- |
| Live-feed licensing | Fixtures and approved public datasets only; nothing bypasses licensing |
| Calibration corpus | Define and freeze an adjudicated corpus; **selection criteria are the deliverable**, since selecting on resolved claims overweights resolvable ones |
| Whistleblower security | Out of scope until independent security review |

## Strategic result

After M5 the graph is queryable, demonstrable, and credible in a licensing
conversation — because a vendor can be shown what their feed would join into
rather than told. Journalist-terminal prototypes become possible without new
foundations, and earned source tiers become computable for the first time.

Only then should the roadmap proceed to live ingestion, journalist workflows,
and isolated whistleblower infrastructure.
