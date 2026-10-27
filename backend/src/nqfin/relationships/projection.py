"""The relationship projection builder.

This module is the only thing that constructs a :class:`RelationshipEdge`. That
is not a convention, it is the enforcement point for ADR-0012: an edge asserts,
a claim is contestable, and the only way to keep the two apart is to make edges
unreachable except by deriving them from adjudicated claims.

The predicate the whole file turns on is :func:`justifying_claim`. It is written
once, named, and used everywhere, so that weakening it is a single visible edit
rather than a condition quietly relaxed at one call site.

Everything here is a pure function of ``(graph, declarations, now)``. Nothing
reads a clock it was not given, which is what makes invariants 3 and 4 of
ADR-0016 - deterministic order, byte-identical replay - testable rather than
aspirational.
"""

from __future__ import annotations

import hashlib
import json
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime

from nqfin.domain.confidence import score_claim
from nqfin.domain.enums import TruthStatus
from nqfin.domain.errors import UnknownNodeError
from nqfin.domain.graph import ProvenanceGraph
from nqfin.domain.ids import ClaimId, MentionId, SourceRootKey
from nqfin.domain.independence import origin_keys
from nqfin.domain.models import Claim, Proposition
from nqfin.entities.models import EntityId
from nqfin.relationships.models import SPARSE_BY_NATURE, RelationshipEdge, RelationshipType

#: Identifies the projection logic that produced a build.
#:
#: Bump this whenever a change would alter the edges produced from an unchanged
#: graph. The content hash is stable only *for a given builder version*
#: (ADR-0016 invariant 8): a hash forbidden from ever changing would block
#: legitimate fixes and get suppressed the first time someone found a bug.
BUILDER_VERSION = "relationship-projection/3"


def justifying_claim(graph: ProvenanceGraph, claim_id: ClaimId) -> Claim | None:
    """The **live, unsuperseded, confirmed** claim behind ``claim_id``, or ``None``.

    All three words are load-bearing and none of them may be dropped.

    *Live and unsuperseded*: the supersession chain is followed to the revision
    currently in force, which by construction has nothing superseding it. This
    is what makes a correction remove an edge on the next build rather than
    leaving one justified by a claim nobody stands behind any more.

    *Confirmed*: that revision must be at ``CONFIRMED_FACT``. A relationship
    everyone in the game believes but no document records is not an edge; it
    stays a claim, visible with its evidence, and the query layer must not
    present the missing edge as a negative (ADR-0013).

    Following the chain also handles the ordinary promotion case: a declaration
    is attached to a claim while it is still ``UNRESOLVED``, the claim is later
    confirmed, and the confirmation produces a *new* claim id. Resolving to the
    current revision is what lets the edge appear at all, and it is why the
    edge's back-reference points at the revision in force rather than at the
    claim the declaration was written against.
    """
    try:
        current = graph.current_revision(claim_id)
    except UnknownNodeError:
        return None
    if current.status is not TruthStatus.CONFIRMED_FACT:
        return None
    return current


def confirmed_at(graph: ProvenanceGraph, claim: Claim) -> datetime:
    """When ``claim`` reached its current status.

    A confirmation is recorded as a supersession, so the time the successor was
    written is the time the claim became confirmed. A claim created already at
    ``CONFIRMED_FACT`` has no supersession behind it and falls back to its own
    creation time.

    This is the third clock in ADR-0012 and it answers "what did we believe last
    Tuesday". It is not when the relationship began; conflating it with
    ``valid_from`` misdates every transfer that was announced after it happened.
    """
    for _old, new, at in graph.supersession_log():
        if new == claim.id:
            return at
    return claim.created_at


@dataclass(frozen=True, slots=True)
class RelationshipAnswer:
    """What the projection can say about one relationship question.

    Exists so that "we hold no confirmed edge" and "the relationship does not
    exist" cannot be returned as the same value. They are different findings and
    only one of them is something NQ-FIN is entitled to publish about a person.
    """

    relationship: RelationshipType
    subject_id: EntityId
    edges: tuple[RelationshipEdge, ...]

    @property
    def found(self) -> bool:
        return bool(self.edges)

    @property
    def sparse_by_nature(self) -> bool:
        """Whether absence is expected for this type even when the relationship holds."""
        return self.relationship in SPARSE_BY_NATURE

    def summary(self) -> str:
        """A sentence that states what is recorded, never what is the case.

        An empty result renders as "no confirmed relationship recorded" and
        never as an absence in the world. Most players have an agent and almost
        none of those arrangements are documented anywhere NQ-FIN can read; a
        query that answered "no agent" from an empty table would assert
        something about a real person that no source ever claimed.
        """
        if self.edges:
            return (
                f"{len(self.edges)} confirmed {self.relationship.value} "
                f"relationship(s) recorded for {self.subject_id}"
            )
        # The phrase "no confirmed relationship recorded" is kept contiguous
        # rather than interpolated through, because it is quoted verbatim in the
        # M5 acceptance criteria and a reader scanning for it is scanning for
        # those words in that order.
        sentence = (
            f"no confirmed relationship recorded: {self.relationship.value} for {self.subject_id}"
        )
        if self.sparse_by_nature:
            return (
                f"{sentence}; this relationship is rarely documented, so the absence "
                "of an edge is not evidence that none exists"
            )
        return (
            f"{sentence}; an absent edge means no claim reached CONFIRMED_FACT, "
            "not that the relationship is absent"
        )


@dataclass(frozen=True, slots=True)
class ProjectionBuild:
    """One run of the builder, with everything needed to judge its staleness.

    Disposable. Dropping every build and every edge loses nothing: rerunning the
    builder over the same graph reproduces this object exactly, apart from the
    fields that record when it ran.
    """

    builder_version: str
    built_at: datetime
    built_from: datetime | None
    """High-water mark of the inputs consumed. ``None`` means there were none.

    A consumer comparing this against the graph can tell how stale the read
    model is, which turns staleness into a visible condition instead of a
    silently wrong answer (ADR-0016 rule 3)."""

    content_hash: str
    edges: tuple[RelationshipEdge, ...]

    def edges_for(
        self,
        subject_id: EntityId,
        relationship: RelationshipType,
        *,
        at: datetime | None = None,
    ) -> RelationshipAnswer:
        """Every confirmed edge of ``relationship`` out of ``subject_id``.

        ``at`` filters on the world clock, so "was he a Liverpool player in
        March" is answered from March rather than from today.
        """
        matched = tuple(
            edge
            for edge in self.edges
            if edge.subject_id == subject_id
            and edge.relationship is relationship
            and (at is None or edge.held_at(at))
        )
        return RelationshipAnswer(relationship=relationship, subject_id=subject_id, edges=matched)


def _canonical_content(edges: Sequence[RelationshipEdge]) -> str:
    """The part of a build that a rebuild must reproduce exactly.

    Excludes ``built_at``, the watermark and row identity, because a hash that
    changed on every rebuild would be deleted by the first person it woke up.

    Excludes ``confidence`` for the same reason and a sharper one: confidence
    decays against wall-clock time (ADR-0004), so two builds of an unchanged
    graph an hour apart legitimately score differently. Including it would make
    invariant 8 fail on a system that was working correctly, which is how a real
    invariant gets reclassified as flaky.
    """
    return json.dumps(
        [
            {
                "relationship": edge.relationship.value,
                "subject_id": edge.subject_id,
                "object_id": edge.object_id,
                "valid_from": edge.valid_from.isoformat() if edge.valid_from else None,
                "valid_to": edge.valid_to.isoformat() if edge.valid_to else None,
                "asserted_at": edge.asserted_at.isoformat(),
                "recorded_at": edge.recorded_at.isoformat(),
                "confirmed_at": edge.confirmed_at.isoformat(),
                "justifying_claim_ids": list(edge.justifying_claim_ids),
                "independent_lineages": edge.independent_lineages,
            }
            for edge in edges
        ],
        sort_keys=True,
        separators=(",", ":"),
    )


def content_hash_of(edges: Sequence[RelationshipEdge], builder_version: str) -> str:
    """Hash of the projected content under a named builder version.

    The version is inside the hash on purpose. The property being asserted is
    *determinism* - same graph, same builder, same bytes - not *permanence*.
    """
    payload = f"{builder_version}\n{_canonical_content(edges)}"
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


@dataclass(frozen=True, slots=True)
class _Bound:
    """A confirmed claim's proposition with both endpoints resolved.

    Everything the builder needs and nothing it does not. Assembling this is the
    only place a mention becomes an entity, so a proposition whose endpoints
    cannot both be resolved never reaches the fold.
    """

    claim: Claim
    proposition: Proposition
    subject_id: EntityId
    object_id: EntityId

    @property
    def interval_key(self) -> tuple[str, str, str, str]:
        return (
            self.proposition.predicate.value,
            self.subject_id,
            self.object_id,
            self.proposition.valid_from.isoformat()
            if self.proposition.valid_from is not None
            else "",
        )


def _claim_roots(graph: ProvenanceGraph, claim: Claim) -> frozenset[SourceRootKey]:
    """The independent origins the claim's active support rests on.

    Reuses :mod:`nqfin.domain.independence` rather than reimplementing the walk.
    A second implementation of "what does this trace back to" would drift from
    the first, and the first is what every credibility claim in the platform is
    downstream of (ADR-0003).
    """
    view = graph.evidence_view(claim.id)
    roots: set[SourceRootKey] = set()
    for evidence in view.active_supporting:
        roots |= origin_keys(evidence, graph.evidence_index, graph.sources)
    return frozenset(roots)


def _lineages(graph: ProvenanceGraph, group: Sequence[_Bound]) -> list[list[_Bound]]:
    """Partition supporting claims into independent evidential lineages.

    Two claims are in the same lineage when their origin sets touch, directly or
    transitively. A club announcement and a federation record that both trace to
    one press release share a root, so they are one lineage however separate
    they look at claim level - which is ADR-0003's failure mode arriving at the
    projection layer, where nobody would think to look for it.

    Grouping is by connected component and the result is sorted, so a rebuild
    produces the same partition from the same graph.
    """
    roots = {bound.claim.id: _claim_roots(graph, bound.claim) for bound in group}
    components: list[tuple[set[SourceRootKey], list[_Bound]]] = []
    for bound in sorted(group, key=lambda b: b.claim.id):
        mine = roots[bound.claim.id]
        touching = [c for c in components if not mine.isdisjoint(c[0])] if mine else []
        if not touching:
            components.append((set(mine), [bound]))
            continue
        merged_roots: set[SourceRootKey] = set(mine)
        merged_members: list[_Bound] = [bound]
        for component in touching:
            merged_roots |= component[0]
            merged_members.extend(component[1])
            components.remove(component)
        components.append((merged_roots, sorted(merged_members, key=lambda b: b.claim.id)))
    return [members for _roots, members in sorted(components, key=lambda c: c[1][0].claim.id)]


def _fold(graph: ProvenanceGraph, group: Sequence[_Bound], now: datetime) -> RelationshipEdge:
    """Collapse every confirmed claim about one interval into a single edge.

    Every field is a function of the confirmed claim revisions in the group and
    the in-force resolutions of their endpoint mentions. Nothing else is
    consulted, which is what makes the projected edge unable to say anything the
    claims do not.
    """
    claims = {bound.claim.id: bound.claim for bound in group}
    first = group[0]

    ends = [b.proposition.valid_to for b in group if b.proposition.valid_to is not None]
    # Earliest end wins. Asserting that an employment ran longer than it did is
    # the over-call - it keeps a player at a club he has left - and under-calling
    # is recoverable by superseding the claim that closed it early. A later end
    # date never silently extends a relationship that another confirmed claim
    # says has finished.
    valid_to = min(ends) if ends else None

    # Confidence is folded over independent lineages, not over claim rows.
    # Existence of the edge is existential - one confirmed claim is enough - so
    # confidence follows the same quantifier and reports the best-supported
    # lineage still in force. Grouping first is what stops several claims that
    # all trace to one press release reading as several supports.
    lineages = _lineages(graph, group)
    lineage_scores = [
        max(
            score_claim(b.claim.status, graph.evidence_view(b.claim.id), graph.sources, now).score
            for b in lineage
        )
        for lineage in lineages
    ]
    confidence = max(lineage_scores)

    return RelationshipEdge(
        relationship=first.proposition.predicate,
        subject_id=first.subject_id,
        object_id=first.object_id,
        valid_from=first.proposition.valid_from,
        valid_to=valid_to,
        asserted_at=min(_first_asserted_at(graph, claim) for claim in claims.values()),
        recorded_at=min(claim.created_at for claim in claims.values()),
        confirmed_at=min(confirmed_at(graph, claim) for claim in claims.values()),
        justifying_claim_ids=tuple(sorted(claims)),
        independent_lineages=len(lineages),
        confidence=confidence,
    )


def _first_asserted_at(graph: ProvenanceGraph, claim: Claim) -> datetime:
    """When a source first said so, for the claim revision in force.

    Reads inherited assertions, not only logged ones. A correction restates a
    claim and the successor inherits what was known; reading only the log would
    date every confirmed transfer to the moment it was confirmed, which is the
    conflation ADR-0012's clock table exists to prevent.
    """
    assertions = graph.assertions_for(claim.id)
    if not assertions:
        return claim.created_at
    return min(a.asserted_at for a in assertions)


def build_relationship_projection(
    graph: ProvenanceGraph,
    *,
    resolutions: Mapping[MentionId, EntityId],
    now: datetime,
) -> ProjectionBuild:
    """Derive every relationship edge the graph currently justifies.

    **The only input authority is the proposition on the claim revision in
    force.** Relationship declarations are no longer read. A declaration could
    name a subject, predicate, object and interval that the claim it pointed at
    never asserted, and that mis-pointing is what let a stadium naming-rights
    announcement project an employment edge between unrelated entities. The
    proposition cannot be mis-pointed because it is part of the claim.

    ``resolutions`` maps a mention to its canonical entity and is passed in
    rather than looked up, so nothing here can reach a resolver and make an
    identity decision (ADR-0010). A mention absent from it has no adjudicated
    resolution, and its proposition projects nothing - fail closed, in both
    directions: withdrawing a resolution removes the edge on the next build.

    A full rebuild every time. There is no incremental path and no cache, which
    is what makes "a rebuild from empty equals the maintained state" true by
    construction rather than by discipline.
    """
    grouped: dict[tuple[str, str, str, str], list[_Bound]] = {}
    for claim in graph.claims():
        # Only revisions in force. Resolving every id through the chain would
        # process a corrected claim once per revision it ever had.
        if graph.is_superseded(claim.id):
            continue
        if claim.status is not TruthStatus.CONFIRMED_FACT or claim.proposition is None:
            continue
        subject = resolutions.get(claim.proposition.subject_mention_id)
        object_ = resolutions.get(claim.proposition.object_mention_id)
        if subject is None or object_ is None:
            continue
        bound = _Bound(claim, claim.proposition, subject, object_)
        grouped.setdefault(bound.interval_key, []).append(bound)

    # Sorted by interval key, and each group by claim id, so two replicas
    # holding the same graph emit the same bytes (ADR-0016 invariant 3).
    edges = tuple(
        _fold(graph, sorted(grouped[key], key=lambda b: b.claim.id), now) for key in sorted(grouped)
    )

    watermarks: list[datetime] = [c.created_at for c in graph.claims()]
    watermarks.extend(at for _old, _new, at in graph.supersession_log())

    return ProjectionBuild(
        builder_version=BUILDER_VERSION,
        built_at=now,
        built_from=max(watermarks) if watermarks else None,
        content_hash=content_hash_of(edges, BUILDER_VERSION),
        edges=edges,
    )


def unjustified_edges(
    graph: ProvenanceGraph, build: ProjectionBuild
) -> tuple[RelationshipEdge, ...]:
    """Edges whose justifying claims can no longer be produced.

    The check behind ADR-0016 invariant 1. A non-empty result means an edge has
    outlived the claim that justified it, which is the state that leaves a
    retracted transfer standing as a fact. It is a bug in the builder or a
    projection that was written by something other than the builder; either way
    the graph is right and the projection is wrong.
    """
    stale: list[RelationshipEdge] = []
    for edge in build.edges:
        live = [
            claim_id
            for claim_id in edge.justifying_claim_ids
            if justifying_claim(graph, claim_id) is not None
        ]
        if not live:
            stale.append(edge)
    return tuple(stale)


def sparse_type_report(build: ProjectionBuild) -> Mapping[RelationshipType, int]:
    """Edge counts for the types ADR-0017 admitted knowing they would be sparse.

    Surfaced deliberately. An empty table for a sparse type is the expected
    condition and must never be read as a finding about the entities that have
    no row in it.
    """
    counts = dict.fromkeys(SPARSE_BY_NATURE, 0)
    for edge in build.edges:
        if edge.relationship in counts:
            counts[edge.relationship] += 1
    return counts
