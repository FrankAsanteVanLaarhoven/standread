"""Writing one provider observation, atomically (M6.5-C).

:mod:`nqfin.ingestion.observations` says what an ingestion *is*. This module
performs it: five rows — evidence, claim, assertion, observation, ingestion
index — in the caller's transaction, or none of them.

Why one transaction and not five calls
======================================

The failure the atomicity is aimed at has a name in M6.5-B's crash tests: a
process killed between persisting the evidence and creating the claim. If those
were separate transactions the store would hold an evidence node no claim
asserts, no observation cites, and no ingestion row keys — invisible to every
reader, unreachable by the next redelivery (which would key on the external
event key, find nothing, and create a second evidence node), and indistinguish-
able from a legitimately unasserted artefact.

So there is no partial state to reconcile, and no reconciliation routine to
write. A redelivery after a crash sees exactly what a first delivery sees.

What this module does not do
============================

It does not supersede a claim, move a truth status, derive a score, reconcile
two providers, or mint any canonical event identity. A provider revising its
own payload advances *that provider's* observation chain and links the two
payloads; whether the revision is right is adjudicated by the machinery that
adjudicates everything else (ADR-0022).

It also does not touch the in-memory graph. A caller holding one applies the
returned records after its transaction commits, in the order
:mod:`nqfin.persistence.unit_of_work` describes: commit first, then apply, so a
storage failure leaves nothing to unwind.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import insert, select
from sqlalchemy.engine import Connection

from nqfin.domain.enums import EvidenceKind, Stance, TruthStatus
from nqfin.domain.errors import NQFinError
from nqfin.domain.ids import (
    ClaimId,
    EventId,
    EvidenceId,
    PrincipalId,
    new_claim_id,
    new_event_id,
    new_evidence_id,
)
from nqfin.domain.models import Assertion, Claim, Evidence
from nqfin.ingestion.observations import (
    ObservationDisposition,
    ObservationIngestionRequest,
    ObservationIngestionResult,
    payload_digest,
)
from nqfin.match.clocks import IngestedAt
from nqfin.match.ids import MatchObservationId, new_match_observation_id
from nqfin.match.models import MatchObservation
from nqfin.persistence.match_store import append_observation
from nqfin.persistence.tables import (
    assertions_table,
    claims_table,
    evidence_table,
    match_observation_ingestions_table,
)


class ObservationIngestionError(NQFinError):
    """The stored ingestion index cannot answer what a payload should become."""


#: What every ingested observation's evidence is. Named here rather than taken
#: from the caller: a payload from a contracted structured provider is a
#: licensed feed record, and letting an adapter choose would let it declare its
#: own output a primary document.
INGESTED_EVIDENCE_KIND = EvidenceKind.LICENSED_FEED_RECORD


def _existing_for_key(
    conn: Connection, request: ObservationIngestionRequest
) -> list[dict[str, Any]]:
    source_id, namespace, key = request.key()
    rows = conn.execute(
        select(match_observation_ingestions_table).where(
            match_observation_ingestions_table.c.source_id == source_id,
            match_observation_ingestions_table.c.provider_namespace == namespace,
            match_observation_ingestions_table.c.external_event_key == key,
        )
    ).mappings()
    return [dict(row) for row in rows]


def _head(rows: list[dict[str, Any]]) -> dict[str, Any]:
    """The ingestion nothing replaces.

    Derived, like every other head in this domain. The storage tier makes the
    answer unique — one opening per key, and at most one successor per payload
    — and this recomputes it rather than trusting a stored flag that would need
    a second write to maintain.
    """
    replaced = {row["predecessor_evidence_id"] for row in rows if row["predecessor_evidence_id"]}
    heads = [row for row in rows if row["evidence_id"] not in replaced]
    if len(heads) != 1:
        raise ObservationIngestionError(
            f"ingestion chain for this key has {len(heads)} heads; "
            "the revision chain has forked or is missing its opening payload"
        )
    return heads[0]


def _assertion_ids(conn: Connection, claim_id: str, evidence_id: str) -> tuple[EventId, ...]:
    rows = conn.execute(
        select(assertions_table.c.id)
        .where(
            assertions_table.c.claim_id == claim_id,
            assertions_table.c.evidence_id == evidence_id,
        )
        .order_by(assertions_table.c.id)
    ).all()
    return tuple(EventId(row.id) for row in rows)


def ingest_observation(
    conn: Connection,
    request: ObservationIngestionRequest,
    *,
    now: datetime,
    asserted_by: PrincipalId | None = None,
) -> ObservationIngestionResult:
    """Record one provider payload, or recognise that it is already recorded.

    Performs no commit. The caller owns the transaction, so that the evidence,
    the claim, the assertion, the observation and the index row either all land
    or none do.
    """
    digest = payload_digest(request.payload)
    existing = _existing_for_key(conn, request)

    replay = next((row for row in existing if row["payload_digest"] == digest), None)
    if replay is not None:
        # The same provider, the same key, the same bytes. Writing a second
        # evidence node here is what would make a reconnecting feed's replayed
        # buffer read as corroboration.
        return ObservationIngestionResult(
            source_id=request.source_id,
            evidence_id=EvidenceId(replay["evidence_id"]),
            claim_id=ClaimId(replay["claim_id"]),
            assertion_ids=_assertion_ids(conn, replay["claim_id"], replay["evidence_id"]),
            disposition=ObservationDisposition.IDEMPOTENT_REPLAY,
            external_event_key=request.external_event_key,
            payload_digest=digest,
            predecessor_evidence_id=(
                EvidenceId(replay["predecessor_evidence_id"])
                if replay["predecessor_evidence_id"]
                else None
            ),
            observation_id=replay["observation_id"],
        )

    predecessor = _head(existing) if existing else None

    evidence = Evidence(
        id=new_evidence_id(),
        kind=INGESTED_EVIDENCE_KIND,
        source_id=request.source_id,
        summary=request.summary or request.draft.statement,
        permission=request.permission,
        # Deliberately no `derived_from` on a revision. A corrected payload is
        # not a republication of the one it corrects — the provider authored
        # both — and independence already collapses them, because both carry
        # the same source root. Recording a derivation would misstate the
        # relationship in the one graph that exists to state it precisely.
        content_hash=request.content_hash,
        obtained_at=now,
        created_at=now,
    )
    claim = Claim(
        id=new_claim_id(),
        statement=request.draft.statement,
        # Unresolved, always. An ingestion credential can pour evidence in all
        # day and can never confirm a fact (ADR-0008); a payload arriving
        # `CONFIRMED` would be a feed adjudicating itself.
        status=TruthStatus.UNRESOLVED,
        proposition=None,
        created_at=now,
    )
    assertion = Assertion(
        id=new_event_id(),
        claim_id=claim.id,
        evidence_id=evidence.id,
        stance=Stance.SUPPORTS,
        asserted_at=now,
        asserted_by=asserted_by,
    )

    draft = request.draft
    observation = MatchObservation(
        id=new_match_observation_id(),
        fixture_id=draft.fixture_id,
        kind=draft.kind,
        provider_event_ref=request.provider_event_ref,
        reading=draft.reading,
        precision=draft.precision,
        clock_running=draft.clock_running,
        kick_index=draft.kick_index,
        event_at=draft.event_at,
        match_team_id=draft.match_team_id,
        subject_mention_id=draft.subject_mention_id,
        related_mention_id=draft.related_mention_id,
        fixture_state=draft.fixture_state,
        supersedes=(
            MatchObservationId(predecessor["observation_id"]) if predecessor is not None else None
        ),
        source_id=request.source_id,
        evidence_id=evidence.id,
        published_at=draft.published_at,
        ingested_at=IngestedAt(now),
    )

    conn.execute(
        insert(evidence_table),
        {
            "id": evidence.id,
            "kind": evidence.kind.value,
            "source_id": evidence.source_id,
            "summary": evidence.summary,
            "permission": evidence.permission.value,
            "content_hash": evidence.content_hash,
            "obtained_at": evidence.obtained_at,
            "created_at": evidence.created_at,
        },
    )
    conn.execute(
        insert(claims_table),
        {
            "id": claim.id,
            "statement": claim.statement,
            "status": claim.status.value,
            "subject_actor_ids": [],
            "deal_id": None,
            "revision": claim.revision,
            "created_at": claim.created_at,
        },
    )
    conn.execute(
        insert(assertions_table),
        {
            "id": assertion.id,
            "claim_id": assertion.claim_id,
            "evidence_id": assertion.evidence_id,
            "stance": assertion.stance.value,
            "asserted_at": assertion.asserted_at,
            "asserted_by": assertion.asserted_by,
        },
    )
    append_observation(conn, observation)
    conn.execute(
        insert(match_observation_ingestions_table),
        {
            "evidence_id": evidence.id,
            "source_id": request.source_id,
            "provider_namespace": request.provider_namespace,
            "external_event_key": request.external_event_key,
            "payload_digest": digest,
            "claim_id": claim.id,
            "observation_id": observation.id,
            "predecessor_evidence_id": (
                predecessor["evidence_id"] if predecessor is not None else None
            ),
            "recorded_at": now,
        },
    )

    return ObservationIngestionResult(
        source_id=request.source_id,
        evidence_id=evidence.id,
        claim_id=claim.id,
        assertion_ids=(assertion.id,),
        disposition=(
            ObservationDisposition.CREATED
            if predecessor is None
            else ObservationDisposition.REVISION_APPENDED
        ),
        external_event_key=request.external_event_key,
        payload_digest=digest,
        predecessor_evidence_id=(
            EvidenceId(predecessor["evidence_id"]) if predecessor is not None else None
        ),
        observation_id=observation.id,
    )


def ingestion_chain(
    conn: Connection, request: ObservationIngestionRequest
) -> tuple[dict[str, Any], ...]:
    """Every payload recorded under this key, oldest first.

    The audit answer to *what has this provider told us about this event*. Both
    accounts survive a revision, so the question has a complete answer rather
    than a current one.
    """
    rows = {row["evidence_id"]: row for row in _existing_for_key(conn, request)}
    if not rows:
        return ()

    walked: list[dict[str, Any]] = []
    cursor: str | None = _head(list(rows.values()))["evidence_id"]
    seen: set[str] = set()
    while cursor is not None:
        if cursor in seen:  # pragma: no cover - the unique constraint forbids it
            raise ObservationIngestionError(f"ingestion chain is cyclic at {cursor}")
        seen.add(cursor)
        row = rows.get(cursor)
        if row is None:
            raise ObservationIngestionError(
                f"ingestion chain names payload {cursor}, which is not stored"
            )
        walked.append(row)
        cursor = row["predecessor_evidence_id"]
    return tuple(reversed(walked))


__all__ = [
    "INGESTED_EVIDENCE_KIND",
    "ObservationIngestionError",
    "ingest_observation",
    "ingestion_chain",
]
