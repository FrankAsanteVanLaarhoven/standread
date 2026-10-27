"""What disagrees with a statement, and how the statement changed.

Two families, deliberately not merged. "What conflicts" and "what changed" have
different semantics and a generic history endpoint would answer neither
precisely: a contradiction is evidence pointing the other way *now*, while a
supersession is a correction that happened *then*. Flattening both into a
timeline loses which is which.

**Contradiction is evidence-based here, not claim-to-claim.** ``EdgeType`` has
declared `CORROBORATES` and `CONTRADICTS` since M0 and nothing has ever written
either; what the graph actually records is a refuting assertion attaching
evidence to a claim. The field is therefore named ``contradicting_evidence_id``
rather than ``contradicting_claim_id``, because naming it for a model that does
not exist would be a false label on a real result.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from nqfin.domain.confidence import score_claim
from nqfin.domain.enums import Stance, TruthStatus
from nqfin.domain.graph import ProvenanceGraph
from nqfin.domain.ids import ClaimId, EvidenceId, SourceId, SourceRootKey
from nqfin.domain.independence import is_verifiable, origin_keys
from nqfin.domain.models import Proposition
from nqfin.queries.results import (
    FULL_GRAPH,
    AppliedFilters,
    Clock,
    Explanation,
    ExplanationStep,
    QueryResult,
    paginate,
)

#: Contradictions sort on when a source said the opposing thing. Ordering them
#: by ingestion time would rank a denial by when our pipeline noticed it.
CONTRADICTION_CLOCK = Clock.PUBLICATION

#: Corrections sort on when the correction was recorded - an editorial act, and
#: the only clock on which "what did we believe last Tuesday" is answerable.
SUPERSESSION_CLOCK = Clock.INGESTION


@dataclass(frozen=True, slots=True)
class Contradiction:
    """One piece of evidence pointing against a claim."""

    subject_claim_id: ClaimId
    contradicting_evidence_id: EvidenceId
    stance: Stance
    source_id: SourceId
    published_at: datetime
    subject_status: TruthStatus

    active: bool
    """False when the contradicting evidence has been retracted.

    Retracted contradictions stay in the result. A denial that was withdrawn is
    part of the story of a claim, and removing it would erase the fact that the
    claim was once contested."""

    against_superseded_revision: bool
    """True when this contradicts a claim revision that has since been corrected.

    The contradiction remains attributable to the revision it was made against;
    silently re-pointing it at the successor would attribute a source's denial
    to a statement they never saw."""

    origin_lineage: tuple[SourceRootKey, ...]
    verifiable_origin: bool
    """False when every origin behind the contradiction traces to something we
    cannot reach. A denial nobody can check is not a refutation (ADR-0021)."""

    subject_confidence: float
    reason: str


@dataclass(frozen=True, slots=True)
class RevisionStep:
    """One link in a claim's correction chain."""

    claim_id: ClaimId
    status: TruthStatus
    proposition: Proposition | None
    superseded_at: datetime | None
    successor_claim_id: ClaimId | None

    @property
    def in_force(self) -> bool:
        return self.successor_claim_id is None


@dataclass(frozen=True, slots=True)
class RevisionChain:
    """A claim's whole history, never flattened to its final state.

    A journalist needs to see what changed, when, and on whose evidence.
    Returning only the revision in force would hand them a graph with the
    corrections already stripped out (ADR-0013).
    """

    original_claim_id: ClaimId
    steps: tuple[RevisionStep, ...]
    revision_in_force: ClaimId
    explanation: Explanation

    @property
    def correction_count(self) -> int:
        return max(len(self.steps) - 1, 0)

    def status_at(self, step_index: int) -> TruthStatus:
        return self.steps[step_index].status


def _lineage(graph: ProvenanceGraph, evidence_id: EvidenceId) -> tuple[SourceRootKey, ...]:
    evidence = graph.evidence_index.get(evidence_id)
    if evidence is None:  # pragma: no cover - defensive
        return ()
    return tuple(sorted(origin_keys(evidence, graph.evidence_index, graph.sources)))


def contradictions_for_claim(
    graph: ProvenanceGraph,
    claim_id: ClaimId,
    *,
    as_of: datetime | None = None,
    after: str | None = None,
    limit: int = 50,
) -> QueryResult[Contradiction]:
    """Evidence pointing against ``claim_id``, active and withdrawn alike.

    Nothing is filtered by default. A query that returned only live
    contradictions would let a withdrawn denial vanish from the record, and a
    query that returned only claims with none would be answering a different
    question than the one asked.
    """
    claim = graph.claim(claim_id)
    superseded = graph.is_superseded(claim_id)
    rows: list[tuple[datetime, str, Contradiction]] = []

    for assertion in graph.assertions_for(claim_id):
        if assertion.stance is not Stance.REFUTES:
            continue
        evidence = graph.evidence_index.get(assertion.evidence_id)
        if evidence is None:  # pragma: no cover - defensive
            continue
        if as_of is not None and evidence.obtained_at > as_of:
            # A contradiction is not active before it was asserted.
            continue
        lineage = _lineage(graph, evidence.id)
        retracted = graph.is_retracted(evidence.id)
        breakdown = score_claim(
            claim.status, graph.evidence_view(claim_id), graph.sources, as_of or claim.created_at
        )
        verifiable = any(is_verifiable(root) for root in lineage)
        reason = "active contradiction"
        if retracted:
            reason = "contradiction withdrawn by its publisher; kept on the record"
        elif superseded:
            reason = "contradicts a revision that has since been corrected"
        elif not verifiable:
            reason = "contradiction rests only on sources we cannot reach"
        rows.append(
            (
                evidence.obtained_at,
                evidence.id,
                Contradiction(
                    subject_claim_id=claim_id,
                    contradicting_evidence_id=evidence.id,
                    stance=assertion.stance,
                    source_id=evidence.source_id,
                    published_at=evidence.obtained_at,
                    subject_status=claim.status,
                    active=not retracted,
                    against_superseded_revision=superseded,
                    origin_lineage=lineage,
                    verifiable_origin=verifiable,
                    subject_confidence=breakdown.score,
                    reason=reason,
                ),
            )
        )

    return QueryResult(
        page=paginate(rows, clock=CONTRADICTION_CLOCK, after=after, limit=limit),
        filters=AppliedFilters(),
        coverage=FULL_GRAPH,
        as_of=as_of,
    )


def claim_revision_chain(graph: ProvenanceGraph, claim_id: ClaimId) -> RevisionChain:
    """The full correction chain from ``claim_id`` to the revision in force.

    Walks forward from the id given. Passing a mid-chain revision returns the
    chain from there, which is what a caller holding an old id needs — they are
    asking what happened to *their* revision, not what the newest one says.
    """
    steps: list[RevisionStep] = []
    supersessions = {old: (new, at) for old, new, at in graph.supersession_log()}

    seen: set[ClaimId] = set()
    current = claim_id
    while True:
        if current in seen:  # pragma: no cover - graph forbids cycles
            raise ValueError(f"supersession chain loops at {current}")
        seen.add(current)
        claim = graph.claim(current)
        successor = supersessions.get(current)
        steps.append(
            RevisionStep(
                claim_id=current,
                status=claim.status,
                proposition=claim.proposition,
                superseded_at=successor[1] if successor else None,
                successor_claim_id=successor[0] if successor else None,
            )
        )
        if successor is None:
            break
        current = successor[0]

    in_force = [step for step in steps if step.in_force]
    if len(in_force) != 1:  # pragma: no cover - defensive
        raise ValueError(f"chain from {claim_id} has {len(in_force)} revisions in force")

    explanation = Explanation(
        (
            ExplanationStep("claim", claim_id, "the revision asked about"),
            ExplanationStep(
                "corrections", str(max(len(steps) - 1, 0)), "supersessions recorded since"
            ),
            ExplanationStep(
                "in_force", in_force[0].claim_id, f"currently {in_force[0].status.value}"
            ),
        )
    )
    return RevisionChain(
        original_claim_id=claim_id,
        steps=tuple(steps),
        revision_in_force=in_force[0].claim_id,
        explanation=explanation,
    )


def entity_relationship_changes(
    graph: ProvenanceGraph,
    *,
    start: datetime,
    end: datetime,
    after: str | None = None,
    limit: int = 50,
) -> QueryResult[RevisionChain]:
    """Correction chains for proposition-bearing claims recorded in ``[start, end)``.

    Ordered on the ingestion clock, because a correction is an editorial act and
    "when did we change our mind" is a question about us.
    """
    if end <= start:
        raise ValueError("end must be after start")
    rows: list[tuple[datetime, str, RevisionChain]] = []
    originals = {old for old, _new, _at in graph.supersession_log()}
    successors = {new for _old, new, _at in graph.supersession_log()}

    for claim in graph.claims():
        if claim.id in successors:
            continue  # not the head of a chain
        if claim.id not in originals and claim.proposition is None:
            continue
        if not (start <= claim.created_at < end):
            continue
        rows.append((claim.created_at, claim.id, claim_revision_chain(graph, claim.id)))

    return QueryResult(
        page=paginate(rows, clock=SUPERSESSION_CLOCK, after=after, limit=limit),
        filters=AppliedFilters(),
        coverage=FULL_GRAPH,
        as_of=end,
    )
