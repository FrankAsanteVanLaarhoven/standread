"""The provider-observation ingestion contract (M6.5-C).

Pure. Nothing here opens a connection, reads a clock or mints an identifier;
:mod:`nqfin.persistence.observation_store` does the writing. The split is the
same one the adapter contract already keeps (ADR-0009): what a payload *means*
has to be testable as a function, and what a payload *does* has to happen in one
transaction.

What an observation ingestion is
================================

One provider payload becomes exactly one chain of four existing things::

    Source  →  Evidence(LICENSED_FEED_RECORD)  →  one atomic Claim  →  Assertion

and one :class:`~nqfin.match.models.MatchObservation` carrying the same
provenance. No new vocabulary, no event-specific status, no second adjudication
machine (ADR-0022).

**One claim, not one per field.** A payload saying *a goal, by this player, at
62:14* is one assertion by the provider and adjudicates as one. Splitting it
into three claims would let documentary evidence of the goal confirm a minute
nobody documented — the evidential piggybacking `Claim.proposition` is singular
to prevent.

**The claim carries no proposition.** A structured proposition needs a
`RelationshipType` predicate, and the match vocabulary has none; minting one
would be admitting a predicate without the ADR-0017 tests. Most match
observations are read off one feed and never joined across providers, so they
stay claim text — exactly as *"medical scheduled Tuesday"* does.

Idempotency, and what it is scoped to
=====================================

The key is ``(source_id, provider_namespace, external_event_key)``.

All three parts are load-bearing. Dropping ``source_id`` would collapse two
providers' accounts of one incident into one record — the second provider's
write silently discarded, which is the failure this milestone exists to
prevent. Dropping ``provider_namespace`` would collide a provider's event keys
with its own fixture keys, or with the keys of a feed it later migrated to.

Against that key a payload is compared **by digest**, and there are exactly
three outcomes:

``CREATED``
    Nothing has been ingested under this key.

``IDEMPOTENT_REPLAY``
    The same key and the same payload. Nothing is written and the existing ids
    come back. This is what stops a reconnecting feed replaying its buffer from
    reading as corroboration: a second evidence node from one payload would be
    counted as a second report of the same fact.

``REVISION_APPENDED``
    The same key, a different payload. **Both are kept.** The new observation
    supersedes the old one in the provider's own revision chain — *what this
    source last says* — and the two payloads are linked by
    ``predecessor_evidence_id``.

    **This is not acceptance.** No claim is superseded, no truth status moves,
    and nothing decides the later payload is better. The provider corrected
    itself; whether the correction is right is adjudicated by the machinery
    that adjudicates everything else.

The digest, and what it is deliberately blind to
================================================

:func:`payload_digest` hashes a canonical JSON rendering — sorted keys, no
whitespace, no NaN. Two limits are stated rather than engineered away, because
both errors run in the safe direction:

* **Number formatting counts.** A provider that starts emitting ``1.0`` where
  it emitted ``1`` files a revision. That is noise, and the alternative is
  worse: a digest that normalised would have to decide which differences do not
  matter, and every such decision is a way for a real change to arrive as a
  replay and be discarded.
* **Key order does not count, and nor does whitespace.** Those are transport
  artefacts with no possible meaning, and treating them as content would make
  every redelivery a revision — which would turn the revision chain into a log
  of the provider's serialiser.
"""

from __future__ import annotations

import hashlib
import json
from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import UTC, date, datetime
from decimal import Decimal
from enum import StrEnum, unique
from typing import Any

from nqfin.domain.enums import PublicationPermission
from nqfin.domain.ids import ClaimId, EventId, EvidenceId, MentionId, SourceId
from nqfin.match.clocks import ClockPrecision, ClockReading, EventAt, PublishedAt
from nqfin.match.fixture import FixtureState
from nqfin.match.ids import FixtureId, MatchTeamId
from nqfin.match.models import ObservationKind

#: The digest algorithm, named in the stored row's length and here so a change
#: is a visible decision. Changing it makes every stored digest incomparable,
#: so every key's next payload would read as a revision.
DIGEST = "sha256"


@unique
class ObservationDisposition(StrEnum):
    """What ingestion did with a payload. Three outcomes and no fourth.

    There is deliberately no ``REJECTED`` and no ``SUPERSEDED``. A payload this
    contract cannot store raises, because a disposition saying "we dropped it"
    is a dropped provider assertion with a label on it; and superseding is an
    adjudication this increment does not perform.
    """

    CREATED = "created"
    IDEMPOTENT_REPLAY = "idempotent_replay"
    REVISION_APPENDED = "revision_appended"


class PayloadNotCanonicalisableError(ValueError):
    """A payload holds something with no stable byte representation."""


def _encode(value: Any) -> Any:
    """Render the types a feed adapter actually produces, deterministically.

    Anything else raises. A ``default=str`` fallback would digest an object's
    repr — which embeds a memory address for most types, so the same payload
    would digest differently on every call and every redelivery would file a
    revision.
    """
    if isinstance(value, datetime):
        if value.tzinfo is None:
            raise PayloadNotCanonicalisableError(
                "naive datetime in payload; an offset cannot be guessed and two "
                "readers would guess differently"
            )
        return {"__utc__": value.astimezone(UTC).isoformat()}
    if isinstance(value, date):
        return {"__date__": value.isoformat()}
    if isinstance(value, Decimal):
        # `str` rather than `float`: the decimal is exact and the float is not,
        # so digesting the float would make 0.1 and its nearest double collide.
        return {"__decimal__": str(value)}
    if isinstance(value, frozenset | set):
        raise PayloadNotCanonicalisableError(
            "set in payload; iteration order is not stable across processes"
        )
    raise PayloadNotCanonicalisableError(
        f"{type(value).__name__} has no canonical representation in a payload"
    )


def canonical_payload(payload: Mapping[str, Any]) -> bytes:
    """The exact bytes :func:`payload_digest` hashes.

    Exposed so a disagreement about whether two payloads are the same can be
    settled by looking at what was compared, rather than by two hex strings
    that differ for a reason nobody can see.
    """
    try:
        rendered = json.dumps(
            payload,
            sort_keys=True,
            separators=(",", ":"),
            ensure_ascii=False,
            allow_nan=False,
            default=_encode,
        )
    except ValueError as exc:
        if isinstance(exc, PayloadNotCanonicalisableError):
            raise
        # `allow_nan=False` raises here. NaN is never equal to itself, so a
        # payload containing one would file a revision against itself forever.
        raise PayloadNotCanonicalisableError(f"payload cannot be canonicalised: {exc}") from exc
    return rendered.encode("utf-8")


def payload_digest(payload: Mapping[str, Any]) -> str:
    """A stable digest of what the provider sent."""
    return hashlib.sha256(canonical_payload(payload)).hexdigest()


@dataclass(frozen=True, slots=True)
class ObservationDraft:
    """What a provider asserted, before it has provenance or an identity.

    Deliberately not a :class:`~nqfin.match.models.MatchObservation`. That
    record requires an ``evidence_id``, which does not exist until ingestion
    mints it — so a draft is the only shape an adapter can honestly produce,
    and an adapter that could produce a complete observation could produce one
    with invented provenance.
    """

    fixture_id: FixtureId
    kind: ObservationKind
    statement: str
    """The claim's text. Written by the adapter because only it knows what the
    payload said; a statement generated from field names here would describe
    the schema rather than the assertion."""

    published_at: PublishedAt
    reading: ClockReading | None = None
    precision: ClockPrecision = ClockPrecision.SECOND
    clock_running: bool | None = None
    kick_index: int | None = None
    event_at: EventAt | None = None
    match_team_id: MatchTeamId | None = None
    subject_mention_id: MentionId | None = None
    related_mention_id: MentionId | None = None
    fixture_state: FixtureState | None = None


@dataclass(frozen=True, slots=True)
class ObservationIngestionRequest:
    """One payload, keyed and described.

    ``payload`` is the provider's own structure, kept whole. It is digested,
    never stored field by field: a stored projection would drift from what
    arrived, and the digest exists precisely to answer *is this the same thing
    they sent before* against the thing they sent.
    """

    source_id: SourceId
    provider_namespace: str
    external_event_key: str
    payload: Mapping[str, Any]
    draft: ObservationDraft
    summary: str = ""
    """The evidence node's summary. Defaults to the draft's statement."""

    permission: PublicationPermission = PublicationPermission.BACKGROUND_ONLY
    content_hash: str | None = None

    def key(self) -> tuple[str, str, str]:
        return (self.source_id, self.provider_namespace, self.external_event_key)

    @property
    def provider_event_ref(self) -> str:
        """The feed's key, qualified by the namespace it is unique within.

        Stored on the observation rather than the bare key, because the bare
        key is not an identity: a provider that migrates feeds reissues its
        numbering, so ``ev:1`` in two namespaces is two events. Recording only
        ``ev:1`` would make M6.5-B's opening index refuse the second one —
        dropping a real assertion because two namespaces happened to number
        from the same place.
        """
        return f"{self.provider_namespace}/{self.external_event_key}"


@dataclass(frozen=True, slots=True)
class ObservationIngestionResult:
    """What ingestion did, in terms a caller can act on and an auditor can read."""

    source_id: SourceId
    evidence_id: EvidenceId
    claim_id: ClaimId
    assertion_ids: tuple[EventId, ...] = field(default_factory=tuple)
    """Plural because a replay returns whatever assertions the claim has
    accumulated, which an editor may have added to since. A created ingestion
    returns exactly one."""

    disposition: ObservationDisposition = ObservationDisposition.CREATED
    external_event_key: str = ""
    payload_digest: str = ""
    predecessor_evidence_id: EvidenceId | None = None
    """The payload this one replaces, when it replaces one. Set on
    ``REVISION_APPENDED`` and on nothing else — and it records that a later
    account exists, not that it was accepted."""

    observation_id: str = ""

    @property
    def wrote_anything(self) -> bool:
        return self.disposition is not ObservationDisposition.IDEMPOTENT_REPLAY


__all__ = [
    "DIGEST",
    "ObservationDisposition",
    "ObservationDraft",
    "ObservationIngestionRequest",
    "ObservationIngestionResult",
    "PayloadNotCanonicalisableError",
    "canonical_payload",
    "payload_digest",
]
