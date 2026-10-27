"""Controlled vocabularies for the NQ-FIN evidence model.

Every enumeration here is part of the published contract. Values are stable
strings because they are persisted, transmitted over the API, and appear in
audit records; renaming a member is a breaking change requiring a migration.
"""

from __future__ import annotations

from enum import StrEnum, unique


@unique
class TruthStatus(StrEnum):
    """Evidence-backed status of a claim.

    NQ-FIN never asserts unqualified truth. It asserts the *status* of a claim
    given the evidence currently attached to it, which is a defensible position
    for a newsroom and an auditable one for a court.
    """

    CONFIRMED_FACT = "confirmed_fact"
    DIRECT_SOURCE_STATEMENT = "direct_source_statement"
    INDEPENDENTLY_CORROBORATED = "independently_corroborated"
    SINGLE_SOURCE_REPORT = "single_source_report"
    INFORMED_INFERENCE = "informed_inference"
    FORECAST = "forecast"
    DISPUTED = "disputed"
    FALSE_OR_MANIPULATED = "false_or_manipulated"
    UNRESOLVED = "unresolved"


#: Statuses that represent a negative or contested finding rather than a
#: position on the evidential ladder. Reachable from anywhere.
ADVERSE_STATUSES: frozenset[TruthStatus] = frozenset(
    {
        TruthStatus.DISPUTED,
        TruthStatus.FALSE_OR_MANIPULATED,
        TruthStatus.UNRESOLVED,
    }
)


@unique
class EvidenceKind(StrEnum):
    """What kind of artefact the evidence is.

    Ordering is not implied by declaration order; evidential weight is decided
    explicitly in :mod:`nqfin.domain.confidence`, never by enum position.
    """

    PRIMARY_DOCUMENT = "primary_document"
    OFFICIAL_ANNOUNCEMENT = "official_announcement"
    REGISTRATION_RECORD = "registration_record"
    LICENSED_FEED_RECORD = "licensed_feed_record"
    """A record from a contracted structured provider (Opta, Sportradar,
    Sportmonks). Authoritative for facts the provider is contracted to record,
    and typically lagging the first report of them - see ADR-0006."""

    ON_RECORD_STATEMENT = "on_record_statement"
    BACKGROUND_BRIEFING = "background_briefing"
    PUBLISHED_REPORT = "published_report"
    SOCIAL_POST = "social_post"
    """A public post captured from a social platform. A signal, never a fact:
    it enters the graph as evidence for a claim and is scored like any other
    indirect report."""

    MEDIA_ARTEFACT = "media_artefact"
    DATA_OBSERVATION = "data_observation"
    INFERENCE = "inference"
    RETRACTION_NOTICE = "retraction_notice"
    """A publisher's withdrawal or correction of their own earlier reporting."""


#: Evidence kinds that can, on their own, establish a fact as confirmed.
DOCUMENTARY_KINDS: frozenset[EvidenceKind] = frozenset(
    {
        EvidenceKind.PRIMARY_DOCUMENT,
        EvidenceKind.OFFICIAL_ANNOUNCEMENT,
        EvidenceKind.REGISTRATION_RECORD,
        EvidenceKind.LICENSED_FEED_RECORD,
    }
)


@unique
class StubStatus(StrEnum):
    """Why a cited source is not in the graph (ADR-0021).

    Narrow on purpose. Each value is something a person could check; none of
    them asserts anything about what the cited document says.
    """

    UNINGESTED = "uningested"
    """Reachable in principle; we have not taken it in."""

    INACCESSIBLE = "inaccessible"
    PAYWALLED = "paywalled"
    DELETED = "deleted"
    UNKNOWN = "unknown"


@unique
class SourceDirectness(StrEnum):
    """How close the source is to the event described."""

    DIRECT = "direct"
    """A party to the event: the player, an agent on the deal, a club officer."""

    INDIRECT = "indirect"
    """Someone briefed by a party, without first-hand involvement."""

    AGGREGATOR = "aggregator"
    """Republishes the reporting of others. Never counts as an origin."""

    UNKNOWN = "unknown"


@unique
class Stance(StrEnum):
    """Whether a piece of evidence supports or refutes a claim."""

    SUPPORTS = "supports"
    REFUTES = "refutes"


@unique
class PublicationPermission(StrEnum):
    """What the newsroom is permitted to do with a piece of evidence.

    Evidence that is not publishable can still raise a claim's internal
    confidence while remaining unquotable.

    **Declared here; not yet enforced anywhere.** An earlier version of this
    docstring said the rule "is enforced at the publication boundary, not merely
    displayed". There is no publication boundary in this codebase: the API
    serves a newsroom rather than readers, and it returns the summary of
    off-record evidence in full alongside ``is_quotable: false``.

    That is a reasonable state for a component nobody has built, and a bad
    sentence to leave in a vocabulary, because the next person building a
    reader-facing surface would read it and assume the check already existed
    somewhere. The true state is pinned in
    ``tests/invariants/test_policy_carriers.py``.
    """

    PUBLISHABLE = "publishable"
    EMBARGOED = "embargoed"
    BACKGROUND_ONLY = "background_only"
    OFF_RECORD = "off_record"


#: Permissions under which evidence may be quoted or shown to readers.
QUOTABLE_PERMISSIONS: frozenset[PublicationPermission] = frozenset(
    {PublicationPermission.PUBLISHABLE}
)


@unique
class EdgeType(StrEnum):
    """Typed relationships in the provenance graph."""

    ASSERTED_BY = "asserted_by"
    """Claim -> Evidence. The evidence bears on the claim."""

    ATTRIBUTED_TO_SOURCE = "attributed_to_source"
    """Evidence -> Source. Who provided it."""

    DERIVED_FROM = "derived_from"
    """Evidence -> Evidence. Republication or downstream reporting."""

    SUPERSEDES = "supersedes"
    """Claim -> Claim. A correction replacing an earlier claim."""

    DEPENDS_ON = "depends_on"
    """Claim -> Claim. The subject claim was reasoned from the object claim."""

    CITES_STUB = "cites_stub"
    """Evidence -> Stub. A source cited that we cannot reach (ADR-0021). Never
    an independent origin."""

    RESOLVES_STUB = "resolves_stub"
    """Evidence -> Stub. The cited source later turned up. Appended; the citing
    evidence is not rewritten."""

    RETRACTS = "retracts"
    """Evidence -> Evidence. A publisher withdrew the object evidence. The
    retracted evidence is never deleted; it stops counting toward support."""


@unique
class PublicStatus(StrEnum):
    """The status vocabulary shown to readers.

    Deliberately coarser than :class:`TruthStatus`. Readers need a label they
    can act on in one glance; the newsroom needs the finer ladder plus the
    provenance that produced it. Projection lives in
    :mod:`nqfin.domain.public_status` and is one-way by design - no code path
    reconstructs an internal status from a public one.
    """

    SIGNAL = "signal"
    CORROBORATED = "corroborated"
    OFFICIAL = "official"
    DATA_CONFIRMED = "data_confirmed"
    DISPUTED = "disputed"
    FALSE_OR_MISLEADING = "false_or_misleading"
    RETRACTED = "retracted"
    FORECAST = "forecast"


@unique
class TransferState(StrEnum):
    """Lifecycle states of a transfer deal.

    These are formal event classes with defined entry conditions, not editorial
    slogans. A state is only entered when the evidence predicate for it holds.
    """

    TRANSFER_SIGNAL_DETECTED = "transfer_signal_detected"
    TRANSFER_NEGOTIATIONS_ACTIVE = "transfer_negotiations_active"
    VERBAL_AGREEMENT_REACHED = "verbal_agreement_reached"
    PERSONAL_TERMS_AGREED = "personal_terms_agreed"
    CLUB_AGREEMENT_REACHED = "club_agreement_reached"
    MEDICAL_SCHEDULED = "medical_scheduled"
    MEDICAL_COMPLETED = "medical_completed"
    DOCUMENTS_SIGNED = "documents_signed"
    REGISTRATION_ACCEPTED = "registration_accepted"
    OFFICIALLY_ANNOUNCED = "officially_announced"
    DEAL_COLLAPSED = "deal_collapsed"


@unique
class RelationshipType(StrEnum):
    """Typed relationships admitted under ADR-0017.

    Every member passed all four admission tests - identity, traversal, temporal
    validity, adjudicability. Adding a member requires answering those four in
    the pull request; the vocabulary is deliberately expensive to extend because
    a type is cheap to add and expensive to remove once queries depend on it.
    """

    EMPLOYED_BY = "employed_by"
    REPRESENTED_BY = "represented_by"
    OWNS = "owns"
    SPONSORS = "sponsors"
    CONTRACTED_TO = "contracted_to"
    LOANED_TO = "loaned_to"
    REGISTERED_WITH = "registered_with"
    COACHES = "coaches"
    MEMBER_OF = "member_of"
    DIAGNOSED_WITH = "diagnosed_with"
    AUTHORED_BY = "authored_by"


#: Types whose edges will be sparse because the underlying relationship is
#: rarely documented, not because it rarely happens (ADR-0017).
#:
#: The obligation this creates is at the read layer: absence of an edge here
#: must never render as a negative finding. Most players have an agent; almost
#: none of those arrangements produce a registry entry. A query that answers
#: "no agent" from an empty result asserts something about a real person that
#: nobody claimed.
SPARSE_BY_NATURE: frozenset[RelationshipType] = frozenset(
    {
        RelationshipType.REPRESENTED_BY,
        RelationshipType.DIAGNOSED_WITH,
    }
)

#: Types that are modelled but have no ingestion path.
#:
#: Structurally, a diagnosis as a projection of an adjudicated claim is far
#: safer than a mutable field on a player record. But structurally safe to store
#: is not the same as appropriate to store, and the second question belongs to a
#: data-protection review rather than to this schema. Until that review reports,
#: constructing anything that could project one raises. See ADR-0018.
NO_INGESTION_PATH: frozenset[RelationshipType] = frozenset({RelationshipType.DIAGNOSED_WITH})


#: Predicates describing the **football world**: what holds between two resolved
#: entities. The only vocabulary a :class:`~nqfin.domain.models.Proposition` may
#: use, and the only one that becomes a projected edge.
FOOTBALL_PREDICATES: frozenset[str] = frozenset(r.value for r in RelationshipType)

#: Relations describing the **provenance graph**: how evidence, claims and
#: sources stand to one another. Evidential stance lives here and nowhere else.
#:
#: The two sets are disjoint, and a test enforces it. ``CORROBORATES`` and
#: ``CONTRADICTS`` were retired from :class:`EdgeType` in M5.2 for the failure
#: the separation prevents: left in a vocabulary that also names football
#: predicates, they invite a projected entity edge reading
#: *Player A - CONTRADICTS - Club B*, which is not a statement about football
#: and not something the evidence model can justify. Corroboration and
#: contradiction are properties of claims and their evidence, computed from
#: assertion stance and derivation lineage, never edges between footballers.
#: Written literally rather than derived from :class:`EdgeType`, and that is the
#: whole point. Deriving it would mean retiring a member *removes* the
#: protection against someone re-adding the same concept as a football
#: predicate - which is exactly the hole the first version of this had, found by
#: adding ``CONTRADICTS`` to :class:`RelationshipType` and watching the
#: disjointness test pass. Retired names stay reserved.
EVIDENTIAL_RELATIONS: frozenset[str] = frozenset(
    {
        # Currently in EdgeType.
        "asserted_by",
        "attributed_to_source",
        "derived_from",
        "supersedes",
        "depends_on",
        "retracts",
        "cites_stub",
        "resolves_stub",
        # Currently in Stance.
        "supports",
        "refutes",
        # Retired from EdgeType in M5.2 and permanently reserved.
        "corroborates",
        "contradicts",
    }
)
