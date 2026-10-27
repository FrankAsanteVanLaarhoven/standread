"""What a source has said, and how much of it stood up.

The other half of discovery. Entity search answers *who*; this answers *who
said so*, which is the question a journalist asks second and an editor asks
first. It is also the family most likely to be misread, so two things are
deliberate:

**No reputation score, and no number that could be mistaken for one.** This
returns publication and provenance history: how much a source originated, how
much it relayed, how much has since been corrected, how much rests on citations
nobody can reach. Every one of those is a recorded fact. Ranking sources by
earned accuracy is Article VIII work and is not implemented; a page that showed
a descriptive history next to a plausible-looking figure would be read as an
editorial ranking whatever the caption said. :data:`SourceProfile` therefore
carries no ``reliability_prior`` — the field exists on the domain model, it is a
prior set from an audited track record rather than an outcome, and putting it on
a page headed "this source's record" would make it into one. The absence is
asserted structurally, not left to review.

**No source identity.** These records carry a ``source_id`` and never a display
name. Redaction of a protected source lives in one place — ``SourceOut``, at the
serialisation boundary — and a second implementation is how the two diverge. The
query layer has nothing to redact because it never holds the name.

One row per claim **lineage**, never per revision. A claim corrected three times
is four nodes and one piece of journalism; returning four rows would tell an
editor this source filed four stories.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, fields
from datetime import datetime
from enum import StrEnum, unique

from nqfin.domain.enums import SourceDirectness, Stance, TruthStatus
from nqfin.domain.graph import ProvenanceGraph
from nqfin.domain.ids import ClaimId, EvidenceId, SourceId
from nqfin.domain.independence import is_verifiable, origin_keys
from nqfin.domain.models import Assertion, Evidence
from nqfin.queries.provenance import corroboration_detail
from nqfin.queries.results import (
    AppliedFilters,
    Clock,
    Coverage,
    Explanation,
    ExplanationStep,
    QueryResult,
    paginate,
)

#: What a source page says where a score would otherwise go. Rendered verbatim
#: by every surface, so the disclaimer cannot drift from the thing it disclaims.
REPUTATION_NOT_IMPLEMENTED = (
    "Source reputation scoring is not implemented. This shows recorded "
    "publication and provenance history only."
)

#: "What has this source published" is a question about journalism, so it sorts
#: on the publication clock. Ingestion time would order a source's output by
#: when our pipeline happened to reach it.
CLOCK = Clock.PUBLICATION

SOURCE_HISTORY = Coverage(
    scope="claims_this_source_asserted",
    includes_unstructured_claims=True,
    legacy_subjects_included=False,
    reason=REPUTATION_NOT_IMPLEMENTED,
)


@unique
class OriginRole(StrEnum):
    """Whether this source did the reporting or passed it along.

    The distinction the whole platform is built on, applied to one source. An
    outlet with two hundred derivative rows and no originating ones has a large
    footprint and has broken nothing, and a page that could not say so would be
    counting republication as journalism.
    """

    ORIGINATOR = "originator"
    """The evidence is a root of its chain: it derives from nothing we hold and
    cites nothing we cannot reach."""

    DERIVATIVE = "derivative"
    """It derives from evidence we hold from somewhere else. The origin is
    recorded and it is not here."""

    UNVERIFIABLE_ANCESTRY = "unverifiable_ancestry"
    """Every origin behind it is a source we cannot reach (ADR-0021). Structurally
    this is support; evidentially it is a citation nobody can follow, and the two
    must never render the same."""


@dataclass(frozen=True, slots=True)
class SourceClaim:
    """One claim lineage this source asserted, and what became of it."""

    source_id: SourceId
    claim_lineage_id: ClaimId
    """The first revision. Stable for the life of the lineage: later corrections
    append, so this never changes under a paginated read."""

    revision_in_force: ClaimId
    statement_summary: str
    """The statement of the revision in force, verbatim and unabridged.

    Named a summary because that is what a list column is, but nothing here
    shortens it. A truncated claim loses its qualifying clause first — *"is
    expected to"*, *"subject to a medical"* — and a list that dropped those
    would read as a row of assertions this source never made."""

    status: TruthStatus
    stance: Stance
    """This source's earliest stance on the lineage. A source that later reversed
    itself carries a warning; the row does not silently show only the last word."""

    first_published_at: datetime
    """When this source published, on the publication clock."""

    first_asserted_at: datetime
    """When we recorded it, on the ingestion clock. Both are present because
    conflating them attributes our outage to their silence."""

    origin_role: OriginRole
    independent_lineages: int
    verifiable_independent_lineages: int
    warnings: tuple[str, ...]
    explanation: Explanation

    @property
    def was_corrected(self) -> bool:
        return self.revision_in_force != self.claim_lineage_id

    @property
    def rests_on_unverifiable_support_only(self) -> bool:
        return self.verifiable_independent_lineages == 0


@dataclass(frozen=True, slots=True)
class SourceProfile:
    """A source's recorded publication history. Not a rating.

    Every field is a count of things that happened. None of them is combined
    into a figure, and combining them is the thing Article VIII exists to do
    properly rather than the thing this page should approximate.
    """

    source_id: SourceId
    directness: SourceDirectness
    protected: bool
    """Carried so a caller knows the identity is withheld rather than missing.
    The name itself is never here; redaction happens once, at serialisation."""

    first_published_at: datetime | None
    latest_published_at: datetime | None
    evidence_count: int
    originating_count: int
    derivative_count: int
    unverifiable_ancestry_count: int
    retracted_evidence_count: int
    """Evidence this source's publisher later withdrew. A fact about the record,
    not a mark against the source: publishing a retraction is what a responsible
    outlet does, and a page that scored it would punish the behaviour."""

    cited_stub_count: int
    claim_lineage_count: int
    supporting_count: int
    refuting_count: int
    corrected_lineage_count: int
    reputation_note: str
    """Always :data:`REPUTATION_NOT_IMPLEMENTED`. Present on the record rather
    than only in the template so that no surface can render the history without
    it."""

    explanation: Explanation


#: Every field :class:`SourceProfile` may carry, written literally. The invariant
#: sweep compares this to the dataclass, so adding a field is a visible diff on
#: a list whose subject is what a source page is allowed to say.
PROFILE_FIELDS: frozenset[str] = frozenset(
    {
        "source_id",
        "directness",
        "protected",
        "first_published_at",
        "latest_published_at",
        "evidence_count",
        "originating_count",
        "derivative_count",
        "unverifiable_ancestry_count",
        "retracted_evidence_count",
        "cited_stub_count",
        "claim_lineage_count",
        "supporting_count",
        "refuting_count",
        "corrected_lineage_count",
        "reputation_note",
        "explanation",
    }
)

#: Fields a source page must never carry, and why.
#:
#: ``reliability_prior`` is a prior, set from an audited track record and
#: defaulting to 0.5 meaning *no track record yet*. On a page headed with a
#: source's publication history a reader has no way to tell a prior from an
#: earned score, and 0.5 would read as "average" — which is precisely what its
#: docstring says it never means. ``display_name`` and ``organisation_id`` are
#: absent because redaction belongs at one boundary and a record that cannot
#: hold a name cannot leak one.
WITHHELD_PROFILE_FIELDS: frozenset[str] = frozenset(
    {"reliability_prior", "display_name", "organisation_id", "root_source_id"}
)


def profile_field_names() -> frozenset[str]:
    return frozenset(f.name for f in fields(SourceProfile))


def _lineage_root(graph: ProvenanceGraph) -> Mapping[ClaimId, ClaimId]:
    """Map every claim to the first revision of its lineage.

    Built from the supersession log rather than walked per claim, because the
    log is the record and re-deriving the chain twice is how two answers to
    "which lineage is this" come to disagree.
    """
    predecessor: dict[ClaimId, ClaimId] = {new: old for old, new, _ in graph.supersession_log()}
    roots: dict[ClaimId, ClaimId] = {}
    for claim in graph.claims():
        current = claim.id
        seen: set[ClaimId] = set()
        while current in predecessor and current not in seen:
            seen.add(current)
            current = predecessor[current]
        roots[claim.id] = current
    return roots


def _origin_role(graph: ProvenanceGraph, evidence: Evidence) -> OriginRole:
    """Classify one piece of evidence against the chain behind it."""
    if not evidence.derived_from and not evidence.cites_stubs:
        return OriginRole.ORIGINATOR
    roots = origin_keys(evidence, graph.evidence_index, graph.sources)
    if roots and not any(is_verifiable(root) for root in roots):
        return OriginRole.UNVERIFIABLE_ANCESTRY
    return OriginRole.DERIVATIVE


def _source_evidence(graph: ProvenanceGraph, source_id: SourceId) -> dict[EvidenceId, Evidence]:
    return {e.id: e for e in graph.evidence_index.values() if e.source_id == source_id}


def _row_warnings(
    graph: ProvenanceGraph,
    *,
    lineage_id: ClaimId,
    in_force: ClaimId,
    stances: set[Stance],
    role: OriginRole,
    verifiable: int,
) -> tuple[str, ...]:
    out: list[str] = []
    if in_force != lineage_id:
        out.append("this claim has been corrected since; the row shows the revision in force")
    if len(stances) > 1:
        out.append(
            "this source both supported and refuted this claim; the row shows its earliest stance"
        )
    view = graph.evidence_view(in_force)
    if view.active_refuting:
        out.append("other evidence points against this claim")
    if role is OriginRole.UNVERIFIABLE_ANCESTRY:
        out.append("every origin behind this rests on a source we cannot reach")
    if verifiable == 0:
        out.append("no independently checkable origin supports this claim")
    return tuple(out)


def claims_by_source(
    graph: ProvenanceGraph,
    source_id: SourceId,
    *,
    published_from: datetime | None = None,
    published_to: datetime | None = None,
    statuses: tuple[TruthStatus, ...] | None = None,
    stance: Stance | None = None,
    after: str | None = None,
    limit: int = 50,
) -> QueryResult[SourceClaim]:
    """Claim lineages this source asserted, oldest publication first.

    Contested and corrected claims are included unless a status filter is given
    explicitly, and the filter is echoed. A source page that hid the disputed
    rows by default would be a reputation score with the arithmetic left out.
    """
    evidence_by_id = _source_evidence(graph, source_id)
    roots = _lineage_root(graph)

    # Explicitly recorded assertions only. A successor inherits its
    # predecessor's assertions, and counting the inherited copies would credit
    # this source once per correction somebody else made.
    grouped: dict[ClaimId, list[Assertion]] = {}
    for assertion in graph.assertions():
        if assertion.evidence_id not in evidence_by_id:
            continue
        lineage = roots.get(assertion.claim_id, assertion.claim_id)
        grouped.setdefault(lineage, []).append(assertion)

    rows: list[tuple[datetime, str, SourceClaim]] = []
    for lineage_id, assertions in grouped.items():
        ordered = sorted(
            assertions, key=lambda a: (evidence_by_id[a.evidence_id].obtained_at, a.evidence_id)
        )
        earliest = ordered[0]
        earliest_evidence = evidence_by_id[earliest.evidence_id]
        stances = {a.stance for a in ordered}

        if stance is not None and stance not in stances:
            continue
        published = earliest_evidence.obtained_at
        if published_from is not None and published < published_from:
            continue
        if published_to is not None and published >= published_to:
            continue

        in_force = graph.current_revision(lineage_id)
        if statuses is not None and in_force.status not in statuses:
            continue

        role = _origin_role(graph, earliest_evidence)
        corroboration = corroboration_detail(graph, in_force.id)
        warnings = _row_warnings(
            graph,
            lineage_id=lineage_id,
            in_force=in_force.id,
            stances=stances,
            role=role,
            verifiable=corroboration.verifiable_count,
        )

        rows.append(
            (
                published,
                lineage_id,
                SourceClaim(
                    source_id=source_id,
                    claim_lineage_id=lineage_id,
                    revision_in_force=in_force.id,
                    statement_summary=in_force.statement,
                    status=in_force.status,
                    stance=earliest.stance,
                    first_published_at=published,
                    first_asserted_at=min(a.asserted_at for a in ordered),
                    origin_role=role,
                    independent_lineages=corroboration.independent_count,
                    verifiable_independent_lineages=corroboration.verifiable_count,
                    warnings=warnings,
                    explanation=Explanation(
                        (
                            ExplanationStep("source", source_id, "the source being examined"),
                            ExplanationStep(
                                "evidence",
                                earliest_evidence.id,
                                f"its earliest item on this lineage, {role.value}",
                            ),
                            ExplanationStep(
                                "lineage",
                                lineage_id,
                                f"in force as {in_force.id} with status {in_force.status.value}",
                            ),
                            ExplanationStep(
                                "lineages",
                                f"{corroboration.independent_count}/"
                                f"{corroboration.verifiable_count}",
                                "reported origins over independently checkable ones",
                            ),
                        )
                    ),
                ),
            )
        )

    return QueryResult(
        page=paginate(rows, clock=CLOCK, after=after, limit=limit),
        filters=AppliedFilters(
            statuses=statuses,
            source_id=source_id,
            stance=stance,
            published_from=published_from,
            published_to=published_to,
        ),
        coverage=SOURCE_HISTORY,
    )


def source_profile(graph: ProvenanceGraph, source_id: SourceId) -> SourceProfile:
    """A source's recorded publication and provenance history.

    Counts only. Nothing here is combined into a figure, and the record carries
    the reason why so that no surface can render it without one.
    """
    source = graph.sources[source_id]
    evidence = sorted(_source_evidence(graph, source_id).values(), key=lambda e: e.obtained_at)
    roles = [_origin_role(graph, item) for item in evidence]

    evidence_ids = {item.id for item in evidence}
    lineages: dict[ClaimId, set[Stance]] = {}
    roots = _lineage_root(graph)
    for assertion in graph.assertions():
        if assertion.evidence_id not in evidence_ids:
            continue
        lineage = roots.get(assertion.claim_id, assertion.claim_id)
        lineages.setdefault(lineage, set()).add(assertion.stance)

    corrected = sum(1 for lineage in lineages if graph.current_revision(lineage).id != lineage)

    return SourceProfile(
        source_id=source_id,
        directness=source.directness,
        protected=source.protected,
        first_published_at=evidence[0].obtained_at if evidence else None,
        latest_published_at=evidence[-1].obtained_at if evidence else None,
        evidence_count=len(evidence),
        originating_count=sum(1 for role in roles if role is OriginRole.ORIGINATOR),
        derivative_count=sum(1 for role in roles if role is OriginRole.DERIVATIVE),
        unverifiable_ancestry_count=sum(
            1 for role in roles if role is OriginRole.UNVERIFIABLE_ANCESTRY
        ),
        retracted_evidence_count=sum(1 for item in evidence if graph.is_retracted(item.id)),
        cited_stub_count=sum(len(item.cites_stubs) for item in evidence),
        claim_lineage_count=len(lineages),
        supporting_count=sum(1 for stances in lineages.values() if Stance.SUPPORTS in stances),
        refuting_count=sum(1 for stances in lineages.values() if Stance.REFUTES in stances),
        corrected_lineage_count=corrected,
        reputation_note=REPUTATION_NOT_IMPLEMENTED,
        explanation=Explanation(
            (
                ExplanationStep("source", source_id, f"directness {source.directness.value}"),
                ExplanationStep(
                    "reporting",
                    f"{sum(1 for r in roles if r is OriginRole.ORIGINATOR)}/{len(evidence)}",
                    "items that originated here, over items published",
                ),
                ExplanationStep("scoring", "not_implemented", REPUTATION_NOT_IMPLEMENTED),
            )
        ),
    )


def profile_warnings(profile: SourceProfile) -> tuple[str, ...]:
    """What a reader must be told before drawing a conclusion from a profile."""
    out = [REPUTATION_NOT_IMPLEMENTED]
    if profile.evidence_count == 0:
        out.append(
            "no evidence recorded from this source; absence of a record is not evidence "
            "that this source has published nothing"
        )
    if profile.unverifiable_ancestry_count:
        out.append(
            f"{profile.unverifiable_ancestry_count} item(s) rest entirely on sources we "
            "cannot reach and corroborate nothing"
        )
    return tuple(out)


__all__ = [
    "PROFILE_FIELDS",
    "REPUTATION_NOT_IMPLEMENTED",
    "SOURCE_HISTORY",
    "WITHHELD_PROFILE_FIELDS",
    "OriginRole",
    "SourceClaim",
    "SourceProfile",
    "claims_by_source",
    "profile_field_names",
    "profile_warnings",
    "source_profile",
]
