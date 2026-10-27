"""Who said it first, and did they say it or repeat it.

The sharp case in ADR-0013. Answering it from the earliest assertion row would
credit whoever we happened to ingest first, which is a fact about our pipeline;
answering it from the earliest *publication* time of the earliest row would
credit the fastest republisher. Neither is the journalist who did the work, and
publishing either as a scoop attribution would be wrong about a real person.

So the answer resolves through the derivation closure to the **origin** of the
evidence chain, reusing :mod:`nqfin.domain.independence` rather than
reimplementing the walk. Two implementations of origin resolution will diverge,
and the moment they diverge the credibility guarantee is gone in whichever one
is newer.

Where the chain names a parent we never ingested, the origin is a **stub** and
the result says so. Reporting the earliest known assertion as the originator,
when the graph itself records that something earlier existed, is a false
attribution dressed as a finding.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from nqfin.domain.graph import ProvenanceGraph
from nqfin.domain.ids import ClaimId, EvidenceId, SourceId, SourceRootKey
from nqfin.domain.independence import independent_groups, is_verifiable, origin_keys
from nqfin.domain.models import Evidence
from nqfin.domain.truth_status import MIN_INDEPENDENT_ORIGINS
from nqfin.queries.results import (
    AppliedFilters,
    Clock,
    Explanation,
    ExplanationStep,
    OriginCertainty,
    Page,
    QueryResult,
    paginate,
)

#: The clock this family sorts and reports by, stated once so no caller can
#: read a publication-time answer as an ingestion-time one.
CLOCK = Clock.PUBLICATION


@dataclass(frozen=True, slots=True)
class FirstAssertion:
    """The earliest independent origin behind a claim."""

    claim_id: ClaimId
    origin_evidence_id: EvidenceId | None
    origin_source_id: SourceId | None
    """``None`` when the origin is a stub: we know something earlier exists and
    we do not know whose it was. Naming the republisher here would be the false
    attribution this family exists to avoid."""

    published_at: datetime
    certainty: OriginCertainty
    republisher_count: int
    """How many further pieces of evidence derive from this origin. The number
    that distinguishes one story from eleven reports of one story."""

    explanation: Explanation

    @property
    def is_attributable(self) -> bool:
        return self.certainty is OriginCertainty.INGESTED


def _roots(graph: ProvenanceGraph, evidence: Evidence) -> tuple[list[Evidence], list[EvidenceId]]:
    """Walk to the ends of the derivation chain.

    Returns the ingested roots and the ids named but never ingested. Both
    matter: the first is who we can credit, the second is why we may not be able
    to credit anyone.
    """
    ingested: list[Evidence] = []
    missing: list[EvidenceId] = []
    seen: set[EvidenceId] = set()
    stack = [evidence.id]
    while stack:
        current_id = stack.pop()
        if current_id in seen:
            continue
        seen.add(current_id)
        current = graph.evidence_index.get(current_id)
        if current is None:
            missing.append(current_id)
            continue
        if current.derived_from:
            stack.extend(current.derived_from)
        else:
            ingested.append(current)
    return ingested, missing


def first_assertion(graph: ProvenanceGraph, claim_id: ClaimId) -> FirstAssertion | None:
    """The origin of the earliest evidence chain supporting ``claim_id``.

    ``None`` when nothing supports the claim — distinct from a stub origin,
    which means something supports it and we cannot say who.
    """
    supporting = [
        graph.evidence_index[a.evidence_id]
        for a in graph.assertions_for(claim_id)
        if a.evidence_id in graph.evidence_index
    ]
    supporting = [e for e in supporting if not graph.is_retracted(e.id)]
    if not supporting:
        return None

    ingested: list[Evidence] = []
    missing: list[EvidenceId] = []
    for evidence in supporting:
        roots, gaps = _roots(graph, evidence)
        ingested.extend(roots)
        missing.extend(gaps)

    steps = [
        ExplanationStep("claim", claim_id, "the claim being attributed"),
        ExplanationStep("assertions", str(len(supporting)), "active supporting evidence items"),
    ]

    if missing:
        # Something earlier exists and we do not hold it. Crediting the earliest
        # thing we do hold would name a republisher as the originator.
        earliest = min(supporting, key=lambda e: (e.obtained_at, e.id))
        steps.append(
            ExplanationStep(
                "gap",
                sorted(missing)[0],
                "derivation names evidence never ingested; origin is not attributable",
            )
        )
        return FirstAssertion(
            claim_id=claim_id,
            origin_evidence_id=None,
            origin_source_id=None,
            published_at=earliest.obtained_at,
            certainty=OriginCertainty.STUB,
            republisher_count=len(supporting) - 1,
            explanation=Explanation(tuple(steps)),
        )

    origin = min(ingested, key=lambda e: (e.obtained_at, e.id))
    derived = sum(1 for e in supporting if e.id != origin.id)
    steps.append(
        ExplanationStep("evidence", origin.id, f"origin of the chain, {origin.kind.value}")
    )
    steps.append(ExplanationStep("source", origin.source_id, "credited as the originating source"))
    if derived:
        steps.append(
            ExplanationStep("derivations", str(derived), "further items deriving from this origin")
        )
    return FirstAssertion(
        claim_id=claim_id,
        origin_evidence_id=origin.id,
        origin_source_id=origin.source_id,
        published_at=origin.obtained_at,
        certainty=OriginCertainty.INGESTED,
        republisher_count=derived,
        explanation=Explanation(tuple(steps)),
    )


def first_assertions(
    graph: ProvenanceGraph,
    *,
    after: str | None = None,
    limit: int = 50,
    as_of: datetime | None = None,
) -> QueryResult[FirstAssertion]:
    """First-assertion attribution for every claim in force.

    One row per claim lineage, resolved to the revision currently in force:
    a claim corrected three times exists as four nodes, and returning all four
    would double-count the same piece of journalism.

    No status filter. A contested claim still has an originator, and hiding it
    here would let the volume of reporting decide what the platform shows.
    """
    rows: list[tuple[datetime, str, FirstAssertion]] = []
    for claim in graph.claims():
        if graph.is_superseded(claim.id):
            continue
        if as_of is not None and claim.created_at > as_of:
            continue
        found = first_assertion(graph, claim.id)
        if found is None:
            continue
        if as_of is not None and found.published_at > as_of:
            continue
        rows.append((found.published_at, found.claim_id, found))

    return QueryResult(
        page=paginate(rows, clock=CLOCK, after=after, limit=limit),
        filters=AppliedFilters(),
        as_of=as_of,
    )


def empty_page() -> Page[FirstAssertion]:
    """An empty page that still names its clock."""
    return Page(rows=(), ordered_by=CLOCK)


@dataclass(frozen=True, slots=True)
class Lineage:
    """One independent line of support behind a claim."""

    root_keys: tuple[SourceRootKey, ...]
    evidence_ids: tuple[EvidenceId, ...]
    source_ids: tuple[SourceId, ...]
    earliest_published_at: datetime
    verifiable: bool
    """False when every root traces to something we cannot reach (ADR-0021).

    An unverifiable lineage is support in structure and nothing in evidence."""


@dataclass(frozen=True, slots=True)
class Corroboration:
    """How many genuinely separate lines of support a claim has.

    Computed from assertion stance and derivation lineage, never from an edge
    between entities. ``EdgeType.CORROBORATES`` was retired precisely because
    corroboration is a property of claims and their evidence; this family is
    what proves the retirement matched the architecture rather than merely
    tidying it.
    """

    claim_id: ClaimId
    lineages: tuple[Lineage, ...]
    independent_count: int
    verifiable_count: int
    explanation: Explanation

    @property
    def meets_corroboration_threshold(self) -> bool:
        """Whether enough *checkable* lines exist to call this corroborated.

        Counts verifiable lineages only. Two reports each citing something
        nobody can read are structurally two and evidentially none, and the
        threshold that matters is the second number.
        """
        return self.verifiable_count >= MIN_INDEPENDENT_ORIGINS


def corroboration_detail(graph: ProvenanceGraph, claim_id: ClaimId) -> Corroboration:
    """Break a claim's support into independent lineages, with the detail.

    Not a count. A journalist asking "is this corroborated" needs to see which
    outlets collapse into one origin, because that is the finding.
    """
    view = graph.evidence_view(claim_id)
    active = view.active_supporting
    groups = independent_groups(active, graph.evidence_index, graph.sources)

    lineages: list[Lineage] = []
    for group in groups:
        members = [
            evidence
            for evidence in active
            if origin_keys(evidence, graph.evidence_index, graph.sources) & group
        ]
        if not members:  # pragma: no cover - defensive
            continue
        verifiable = any(is_verifiable(root) for root in group)
        lineages.append(
            Lineage(
                root_keys=tuple(sorted(group)),
                evidence_ids=tuple(sorted(e.id for e in members)),
                source_ids=tuple(sorted({e.source_id for e in members})),
                earliest_published_at=min(e.obtained_at for e in members),
                verifiable=verifiable,
            )
        )

    lineages.sort(key=lambda line: (line.earliest_published_at, line.root_keys))
    verifiable_count = sum(1 for line in lineages if line.verifiable)

    steps = [
        ExplanationStep("claim", claim_id, "the claim being assessed"),
        ExplanationStep("evidence", str(len(active)), "active supporting items"),
        ExplanationStep(
            "lineages",
            f"{len(lineages)}/{verifiable_count}",
            "independent lines of support over independently checkable ones",
        ),
    ]
    if len(lineages) > verifiable_count:
        steps.append(
            ExplanationStep(
                "warning",
                claim_id,
                f"{len(lineages) - verifiable_count} lineage(s) rest only on sources "
                "we cannot reach and do not corroborate",
            )
        )
    if len(active) > len(lineages):
        steps.append(
            ExplanationStep(
                "collapsed",
                str(len(active) - len(lineages)),
                "supporting items share an origin with another and count once",
            )
        )

    return Corroboration(
        claim_id=claim_id,
        lineages=tuple(lineages),
        independent_count=len(lineages),
        verifiable_count=verifiable_count,
        explanation=Explanation(tuple(steps)),
    )
