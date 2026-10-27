"""Claims attributable to an entity, through their propositions only.

**Named for what it covers.** A family called "claims about an entity" that
returned relationship-bearing claims only would be worse than no family: a
caller would read an incomplete answer as a complete one, and the gap is large
— most claims carry no proposition at all.

A claim reaches an entity through one route today: its proposition names a
mention, and that mention has a resolution in force. `Claim.subject_actor_ids`
is the other route and is deliberately not used — it is deprecated, unvalidated,
and its migration is blocked on a production census nothing in this repository
can produce (ADR-0020). Using it would mean guessing which stored strings are
entity ids, which is the false binding M5.1.1 exists to prevent.

Every result declares that scope. When the legacy migration completes, the
broader family arrives as its own function rather than this one silently
widening.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime

from nqfin.domain.enums import RelationshipType, TruthStatus
from nqfin.domain.graph import ProvenanceGraph
from nqfin.domain.ids import ClaimId, MentionId
from nqfin.domain.models import Proposition
from nqfin.entities.models import EntityId, Resolution
from nqfin.queries.results import (
    PROPOSITION_SCOPED,
    AppliedFilters,
    Clock,
    Explanation,
    ExplanationStep,
    QueryResult,
    paginate,
)

#: Ordered by when the claim entered the system. "What do we hold about this
#: player" is a question about our record, so it sorts on our clock.
CLOCK = Clock.INGESTION


@dataclass(frozen=True, slots=True)
class EntityClaim:
    """A claim reaching an entity through a proposition endpoint."""

    claim_id: ClaimId
    statement: str
    status: TruthStatus
    predicate: RelationshipType
    role: str
    """``subject`` or ``object`` — which end of the relationship this entity is.

    A club appears as the object of an employment and the subject of a
    sponsorship, and conflating the two would answer "who does Arsenal employ"
    with everyone who employs Arsenal."""

    counterpart_entity_id: EntityId | None
    valid_from: datetime | None
    valid_to: datetime | None
    recorded_at: datetime
    superseded: bool
    explanation: Explanation


def _endpoint_entities(
    proposition: Proposition, resolutions: Mapping[MentionId, Resolution]
) -> tuple[EntityId | None, EntityId | None]:
    subject = resolutions.get(proposition.subject_mention_id)
    obj = resolutions.get(proposition.object_mention_id)
    return (
        subject.entity_id if subject else None,
        obj.entity_id if obj else None,
    )


def proposition_claims_for_entity(
    graph: ProvenanceGraph,
    resolutions: Mapping[MentionId, Resolution],
    entity_id: EntityId,
    *,
    statuses: tuple[TruthStatus, ...] | None = None,
    include_superseded: bool = False,
    after: str | None = None,
    limit: int = 50,
    as_of: datetime | None = None,
) -> QueryResult[EntityClaim]:
    """Claims whose proposition names ``entity_id`` at either end.

    Contested claims are included unless a status filter is given explicitly,
    and any filter is echoed on the result. Hiding disputed claims by default
    would let the volume of reporting decide what a caller sees.

    Superseded revisions are excluded by default and available on request:
    the default answers "what do we hold now", and the option answers "what did
    we hold, and what changed".
    """
    rows: list[tuple[datetime, str, EntityClaim]] = []
    for claim in graph.claims():
        proposition = claim.proposition
        if proposition is None:
            continue
        superseded = graph.is_superseded(claim.id)
        if superseded and not include_superseded:
            continue
        if statuses is not None and claim.status not in statuses:
            continue
        if as_of is not None and claim.created_at > as_of:
            continue

        subject_entity, object_entity = _endpoint_entities(proposition, resolutions)
        if subject_entity == entity_id:
            role, counterpart = "subject", object_entity
        elif object_entity == entity_id:
            role, counterpart = "object", subject_entity
        else:
            continue

        rows.append(
            (
                claim.created_at,
                claim.id,
                EntityClaim(
                    claim_id=claim.id,
                    statement=claim.statement,
                    status=claim.status,
                    predicate=proposition.predicate,
                    role=role,
                    counterpart_entity_id=counterpart,
                    valid_from=proposition.valid_from,
                    valid_to=proposition.valid_to,
                    recorded_at=claim.created_at,
                    superseded=superseded,
                    explanation=Explanation(
                        (
                            ExplanationStep("claim", claim.id, claim.statement),
                            ExplanationStep(
                                "proposition",
                                proposition.predicate.value,
                                f"this entity is the {role}",
                            ),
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
        filters=AppliedFilters(statuses=statuses, subject_entity_id=entity_id),
        coverage=PROPOSITION_SCOPED,
        as_of=as_of,
    )
