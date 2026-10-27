"""Entity types.

A **mention** is what a provider said: a name, maybe a date of birth, maybe a
club, attached to a payload. An **entity** is what NQ-FIN believes exists. The
two are kept distinct because a mention is evidence about an entity, not the
entity itself, and conflating them is how a typo in one feed becomes a
permanent second player.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from datetime import date, datetime
from enum import StrEnum, unique
from typing import NewType

from nqfin.domain.ids import MentionId

EntityId = NewType("EntityId", str)
ResolutionId = NewType("ResolutionId", str)

#: Re-exported: ``MentionId`` moved to :mod:`nqfin.domain.ids` when claims began
#: carrying structured propositions, whose endpoints name mentions (ADR-0019).
#: It is minted here and belongs to this vocabulary conceptually, so importing
#: it from here still reads correctly.
__all__ = [
    "ORGANISATIONAL_KINDS",
    "PERSONAL_KINDS",
    "RESOLVER_VERSION",
    "Entity",
    "EntityId",
    "EntityKind",
    "EntityMention",
    "ExternalRef",
    "MatchAssessment",
    "MatchDecision",
    "MatchReason",
    "MentionId",
    "MergeRecord",
    "Resolution",
    "ResolutionId",
    "SplitRecord",
    "new_entity_id",
    "new_mention_id",
    "new_resolution_id",
]

#: Identifies the matching logic that produced a resolution.
#:
#: Recorded on every resolution so a decision can be re-examined against the
#: policy that made it rather than against today's. Bump when a change would
#: alter the decision reached on unchanged inputs.
RESOLVER_VERSION = "entity-resolver/1"


def new_entity_id() -> EntityId:
    return EntityId(f"ent_{uuid.uuid4().hex[:24]}")


def new_mention_id() -> MentionId:
    return MentionId(f"men_{uuid.uuid4().hex[:24]}")


def new_resolution_id() -> ResolutionId:
    return ResolutionId(f"res_{uuid.uuid4().hex[:24]}")


@unique
class EntityKind(StrEnum):
    """What kind of thing an entity is.

    The first five are M0. The rest arrive with M5.1 so that the typed
    relationships of ADR-0012 have both ends to attach to: an ``EMPLOYED_BY``
    edge is worthless if the employer cannot be resolved across providers.

    Each was admitted through the ADR-0017 identity test - two sources will name
    it differently and it must be joined - which is why "condition" and
    "position" are absent. Those are read off a single claim and never joined,
    so they stay claim content.
    """

    PLAYER = "player"
    CLUB = "club"
    COMPETITION = "competition"
    AGENT = "agent"
    OFFICIAL = "official"

    COACH = "coach"
    ACADEMY = "academy"
    OWNER = "owner"
    SPONSOR = "sponsor"
    CONTRACT = "contract"
    MEDICAL_RECORD = "medical_record"
    """Modelled so a diagnosis has somewhere to point. Nothing in M5.1 creates
    one; see :mod:`nqfin.relationships.models` and ADR-0018."""

    DOCUMENT = "document"
    JOURNALIST = "journalist"
    AGENCY = "agency"
    FEDERATION = "federation"
    COMPETITION_SEASON = "competition_season"
    """Distinct from COMPETITION: "the Premier League" and "the 2025/26 Premier
    League" are joined differently and a registration belongs to the season."""


#: Kinds whose entities are individual people.
#:
#: The distinction exists for one rule: a single-token name is a collision
#: hazard for a person and the normal form for an organisation. *Fred*,
#: *Casemiro* and *Rodri* collide with each other and with forenames, so one is
#: never sufficient evidence of identity; *Arsenal* and *Chelsea* are simply
#: what those clubs are called. Applying the same caution to both would make
#: every club in the catalogue unopenable and teach users to click through the
#: warning — which would then be ignored where it matters.
#:
#: Two clubs called Arsenal are still a collision, and that is handled where it
#: belongs: by ambiguity detection over the result set, not by a rule about the
#: shape of the query.
#:
#: Written literally, and paired with :data:`ORGANISATIONAL_KINDS` so that a new
#: kind must be placed in one of them. A set derived from the other would let a
#: new person-kind default into the lenient half in silence.
PERSONAL_KINDS: frozenset[EntityKind] = frozenset(
    {
        EntityKind.PLAYER,
        EntityKind.AGENT,
        EntityKind.OFFICIAL,
        EntityKind.COACH,
        EntityKind.OWNER,
        EntityKind.JOURNALIST,
    }
)

#: Everything else. ``OWNER`` is deliberately *not* here even though an owner is
#: often a company: the cautious direction for a kind that is sometimes a person
#: is to treat it as one.
ORGANISATIONAL_KINDS: frozenset[EntityKind] = frozenset(
    {
        EntityKind.CLUB,
        EntityKind.COMPETITION,
        EntityKind.ACADEMY,
        EntityKind.SPONSOR,
        EntityKind.CONTRACT,
        EntityKind.MEDICAL_RECORD,
        EntityKind.DOCUMENT,
        EntityKind.AGENCY,
        EntityKind.FEDERATION,
        EntityKind.COMPETITION_SEASON,
    }
)


@unique
class MatchDecision(StrEnum):
    """What the matcher concluded about two records.

    Three outcomes, not two. A binary match/no-match forces every uncertain
    case into one of the failure modes, and the uncertain cases are exactly the
    ones a person needs to see.
    """

    AUTO_MERGE = "auto_merge"
    """Strong identifier agreement. Safe to merge without review."""

    REVIEW = "review"
    """Plausibly the same, not provably. Queued for a human."""

    NO_MATCH = "no_match"

    VETO = "veto"
    """Actively contradicted - a conflicting date of birth or entity kind.
    Distinct from NO_MATCH so a reviewer can tell "we found nothing" from
    "we found a reason this cannot be the same person"."""


@dataclass(frozen=True, slots=True)
class ExternalRef:
    """A provider's own identifier for an entity.

    The only identifier strong enough to merge on unaided.
    """

    provider: str
    external_id: str

    def key(self) -> str:
        return f"{self.provider}:{self.external_id}"


@dataclass(frozen=True, slots=True)
class EntityMention:
    """What one provider said about an entity on one occasion."""

    name: str
    kind: EntityKind
    id: MentionId = field(default_factory=new_mention_id)
    external_ref: ExternalRef | None = None
    date_of_birth: date | None = None
    club_hint: str | None = None
    nationality: str | None = None
    """Recorded but never used to veto a match. Dual nationality and changes of
    allegiance are common enough that a mismatch proves nothing."""

    observed_at: datetime | None = None
    evidence_id: str | None = None
    """The evidence this mention came from, so a resolution can be audited back
    to the artefact that produced it."""

    source_provider: str | None = None
    """Which provider supplied the payload this mention was read from.

    Distinct from ``external_ref.provider``, which is only present when the
    provider issued an identifier. A feed can name a player without giving him
    an id, and the audit chain still has to say where the name came from."""


@dataclass(frozen=True, slots=True)
class Entity:
    """A canonical football entity."""

    display_name: str
    kind: EntityKind
    id: EntityId = field(default_factory=new_entity_id)
    date_of_birth: date | None = None
    external_refs: frozenset[str] = frozenset()
    known_names: frozenset[str] = frozenset()
    created_at: datetime | None = None


@dataclass(frozen=True, slots=True)
class MatchReason:
    """One named contribution to a match decision."""

    name: str
    detail: str
    weight: float = 0.0


@dataclass(frozen=True, slots=True)
class MatchAssessment:
    """A decision with everything behind it.

    Same principle as confidence scoring (ADR-0004): a reviewer must be able to
    see why the system thinks two records are the same person, or the review is
    a rubber stamp.
    """

    decision: MatchDecision
    score: float
    reasons: tuple[MatchReason, ...]

    def explain(self) -> tuple[str, ...]:
        return tuple(f"{r.name}: {r.detail}" for r in self.reasons)


@dataclass(frozen=True, slots=True)
class MergeRecord:
    """A recorded decision that two entities are the same.

    Merges are links, never destructive rewrites. Both entities remain, and the
    canonical entity is derived by traversing active merges - which is what
    makes a wrong merge reversible.
    """

    left: EntityId
    right: EntityId
    decision: MatchDecision
    recorded_at: datetime
    actor_id: str | None = None
    assessment: MatchAssessment | None = None
    id: str = field(default_factory=lambda: f"mrg_{uuid.uuid4().hex[:24]}")


@dataclass(frozen=True, slots=True)
class SplitRecord:
    """A recorded reversal of a merge.

    The merge stays in the log; this marks it inactive. History of the mistake
    survives, which matters when the mistake was published.
    """

    merge_id: str
    reason: str
    recorded_at: datetime
    actor_id: str | None = None
    id: str = field(default_factory=lambda: f"spl_{uuid.uuid4().hex[:24]}")


@dataclass(frozen=True, slots=True)
class Resolution:
    """The outcome of resolving one mention. Insert-only, like every decision here.

    Every branch of :meth:`EntityRegistry.resolve` produces one of these and
    every one is recorded — not only the ambiguous cases that reach a human.
    Storing the minority that needed review and discarding the confident
    majority is backwards for an audit chain: the auto-merges are the decisions
    nobody looked at, so they are the ones whose reasoning has to survive.

    There is deliberately **no mutable "active" flag.** A resolution is in force
    when nothing supersedes it, computed from the log the way
    :meth:`EntityRegistry.canonical_id` is computed from active merges. A flag
    could be flipped without trace; a supersession is a row.
    """

    mention: EntityMention
    entity_id: EntityId | None
    decision: MatchDecision
    assessment: MatchAssessment | None = None
    created_new_entity: bool = False
    review_candidates: tuple[EntityId, ...] = ()
    id: ResolutionId = field(default_factory=new_resolution_id)
    recorded_at: datetime | None = None
    resolved_by: str | None = None
    """Whoever was passed to the call that produced this resolution.

    **Not necessarily who decided.** `resolve` and `adjudicate` stamp their
    `actor_id` on every branch, including the automatic ones, so an ingestion
    service that ran the matcher appears here exactly as an editor who made a
    judgement does. Only `re_resolve` and the merge path *require* an actor, and
    only there does the value mean a person decided.

    A consumer treating this as "a human looked at this" is therefore wrong,
    which is what :attr:`decided_by_principal` exists to answer. This field is
    deliberately **not** renamed or reinterpreted: it is a persisted column, and
    changing what it means would change what every historical value means —
    a migration with a policy question inside it, retroactively answered."""

    decided_by_principal: str | None = None
    """Who *judged*, when a person judged. `None` when the matcher decided.

    Populated only where an actor is required and the act is editorial:
    :meth:`EntityRegistry.re_resolve` today. An automatic resolution leaves it
    `None` even though :attr:`resolved_by` names the service that ran the
    matcher, because "a service ran the resolver" and "a person decided who
    this is" are different facts and a compliance report that counts the first
    as the second reports human review that never happened.

    Added beside `resolved_by` rather than replacing it, so no stored value
    changes meaning. Historical rows are `None`, which is the honest answer:
    we do not know whether a person decided, and inferring it from the shape of
    the old column would be inventing the audit trail this field exists to
    make truthful."""

    resolver_version: str = RESOLVER_VERSION
    supersedes: ResolutionId | None = None
    """The resolution this one replaces. The replaced record is never rewritten,
    so re-adjudicating a mention leaves both decisions readable."""
