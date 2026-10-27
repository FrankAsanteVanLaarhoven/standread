"""What a human still has to decide, and what is stuck behind it.

The editorial half of the read model. The public half answers *what is true and
what changed*; this half answers *what cannot be published yet* and *what
requires adjudication* — and a terminal without it shows a confident picture
with no way to see the queue behind it.

Read-only like every family here. Nothing marks an item worked, because a query
that mutated a queue would make looking at it an editorial act.

Takes resolutions and review items as plain data rather than a registry, so
nothing downstream of identity can reach a resolver (ADR-0010).
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime

from nqfin.domain.graph import ProvenanceGraph
from nqfin.domain.ids import ClaimId, MentionId
from nqfin.entities.models import EntityId, EntityKind, Resolution
from nqfin.queries.relationships import Exclusion, ExclusionCode, projection_exclusions
from nqfin.queries.results import (
    FULL_GRAPH,
    PROPOSITION_SCOPED,
    AppliedFilters,
    Clock,
    Explanation,
    ExplanationStep,
    QueryResult,
    paginate,
)

#: Both families sort on when we recorded the thing needing attention. "How long
#: has this sat unreviewed" is a question about our own operations.
CLOCK = Clock.INGESTION


@dataclass(frozen=True, slots=True)
class PendingMention:
    """A mention a person still has to adjudicate.

    The queue depth is worth alerting on: a queue nobody works is a queue that
    silently drops identity, and every item in it is a claim that cannot become
    a relationship until someone decides who it is about.
    """

    mention_id: MentionId
    name: str
    kind: EntityKind
    observed_at: datetime | None
    evidence_id: str | None
    provisional_entity_id: EntityId | None
    """The entity created rather than guessed at. Resolution is reluctant: an
    unmatched mention makes a new entity instead of merging on a name, so this
    is a placeholder awaiting a decision rather than an answer."""

    candidate_entity_ids: tuple[EntityId, ...]
    score: float | None
    reasons: tuple[str, ...]
    waiting_since: datetime | None
    explanation: Explanation


def pending_mentions(
    review_items: Sequence[Resolution],
    *,
    after: str | None = None,
    limit: int = 50,
) -> QueryResult[PendingMention]:
    """Mentions queued for a human decision.

    Ordered oldest first on the ingestion clock, because the operational
    question is what has been waiting longest.
    """
    rows: list[tuple[datetime, str, PendingMention]] = []
    for resolution in review_items:
        mention = resolution.mention
        waiting_since = resolution.recorded_at or mention.observed_at
        steps = [
            ExplanationStep("mention", mention.id, f"{mention.kind.value} named {mention.name!r}"),
            ExplanationStep(
                "decision",
                resolution.decision.value,
                "matcher found a plausible but unproven match",
            ),
        ]
        if resolution.review_candidates:
            steps.append(
                ExplanationStep(
                    "candidates",
                    str(len(resolution.review_candidates)),
                    "existing entities this might be",
                )
            )
        if mention.evidence_id:
            steps.append(
                ExplanationStep("evidence", mention.evidence_id, "the artefact it came from")
            )
        rows.append(
            (
                waiting_since or datetime.min,
                mention.id,
                PendingMention(
                    mention_id=mention.id,
                    name=mention.name,
                    kind=mention.kind,
                    observed_at=mention.observed_at,
                    evidence_id=mention.evidence_id,
                    provisional_entity_id=resolution.entity_id,
                    candidate_entity_ids=resolution.review_candidates,
                    score=resolution.assessment.score if resolution.assessment else None,
                    reasons=(resolution.assessment.explain() if resolution.assessment else ()),
                    waiting_since=waiting_since,
                    explanation=Explanation(tuple(steps)),
                ),
            )
        )

    return QueryResult(
        page=paginate(rows, clock=CLOCK, after=after, limit=limit),
        filters=AppliedFilters(),
        coverage=FULL_GRAPH,
    )


@dataclass(frozen=True, slots=True)
class BlockedProjection:
    """A claim that would be a relationship but is not, and why."""

    claim_id: ClaimId
    statement: str
    code: ExclusionCode
    detail: str
    recorded_at: datetime
    explanation: Explanation

    @property
    def awaits_a_person(self) -> bool:
        """Whether a human decision is what unblocks this.

        Distinguishes "somebody must adjudicate an identity" from "the evidence
        is not there yet", which are different queues with different owners.
        """
        return self.code in {
            ExclusionCode.UNRESOLVED_SUBJECT_MENTION,
            ExclusionCode.UNRESOLVED_OBJECT_MENTION,
        }


def blocked_projections(
    graph: ProvenanceGraph,
    resolutions: Mapping[MentionId, Resolution],
    *,
    after: str | None = None,
    limit: int = 50,
) -> QueryResult[BlockedProjection]:
    """Proposition-bearing claims that produced no edge, with machine-readable reasons.

    Absence of a relationship is never a negative finding, and this is where a
    terminal learns which kind of absence it is looking at. A claim missing
    because nobody has adjudicated an identity is an operations problem; one
    missing because the evidence is contested is a journalism problem.
    """
    rows: list[tuple[datetime, str, BlockedProjection]] = []
    for exclusion in projection_exclusions(graph, resolutions, set()):
        if exclusion.claim_id is None:  # pragma: no cover - defensive
            continue
        claim = graph.claim(exclusion.claim_id)
        rows.append(
            (
                claim.created_at,
                claim.id,
                BlockedProjection(
                    claim_id=claim.id,
                    statement=claim.statement,
                    code=exclusion.code,
                    detail=exclusion.detail,
                    recorded_at=claim.created_at,
                    explanation=Explanation(
                        (
                            ExplanationStep("claim", claim.id, claim.statement),
                            ExplanationStep("blocked", exclusion.code.value, exclusion.detail),
                            ExplanationStep(
                                "status", claim.status.value, "current adjudication state"
                            ),
                        )
                    ),
                ),
            )
        )

    return QueryResult(
        page=paginate(rows, clock=CLOCK, after=after, limit=limit),
        filters=AppliedFilters(),
        coverage=PROPOSITION_SCOPED,
    )


def blocking_summary(result: QueryResult[BlockedProjection]) -> Mapping[ExclusionCode, int]:
    """Counts per reason, for the panel that says how big each queue is."""
    counts: dict[ExclusionCode, int] = {}
    for row in result.rows:
        counts[row.code] = counts.get(row.code, 0) + 1
    return counts


__all__ = [
    "BlockedProjection",
    "Exclusion",
    "ExclusionCode",
    "PendingMention",
    "blocked_projections",
    "blocking_summary",
    "pending_mentions",
]
