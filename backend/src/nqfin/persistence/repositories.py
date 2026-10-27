"""One function per recorded act. No generic row writer.

M6.3 made writes durable by syncing the whole in-memory state to storage after
each request. That was correct and the wrong shape: the dump functions compare
against every existing id in every table, so the cost of recording one source
grew with the size of the graph. At journalism volume nobody notices. At the
write rate the live-match programme implies — annotations, hypotheses and room
events arriving at interaction speed — it is the first thing that falls over.

Each function here writes exactly the rows its act creates and nothing else.

**Deliberately not a generic ``insert(table, row)``.** A generic writer would
make every table reachable from every route, and the schema's whole safety
argument is that particular rows can only be produced by particular acts: a
supersession row means an editor corrected a claim, and nothing else in the
system should be able to write one. Naming the operations keeps that true in the
code as well as in the comments.

Every function takes a connection and performs no commit. The caller owns the
transaction, because the audit row describing an act and the rows constituting
it have to land together or not at all.
"""

from __future__ import annotations

from collections.abc import Sequence
from datetime import datetime

from sqlalchemy import insert
from sqlalchemy.engine import Connection

from nqfin.auth.audit import AuditEvent
from nqfin.domain.ids import ClaimId, EvidenceId, StubId
from nqfin.domain.models import Assertion, Claim, Evidence, ProvenanceStub, Source
from nqfin.entities.models import Entity, EntityMention, MergeRecord, Resolution, SplitRecord
from nqfin.persistence.tables import (
    assertions_table,
    audit_events_table,
    claim_propositions_table,
    claims_table,
    dependencies_table,
    dependency_reexaminations_table,
    entities_table,
    entity_dates_of_birth_table,
    entity_external_refs_table,
    entity_mentions_table,
    entity_merges_table,
    entity_names_table,
    entity_resolutions_table,
    entity_review_items_table,
    entity_review_resolutions_table,
    entity_splits_table,
    evidence_derivation_table,
    evidence_stub_citations_table,
    evidence_table,
    provenance_stubs_table,
    retractions_table,
    sources_table,
    stub_resolutions_table,
    supersessions_table,
)

# ----------------------------------------------------------------- provenance


def append_source(conn: Connection, source: Source) -> None:
    conn.execute(
        insert(sources_table),
        {
            "id": source.id,
            "display_name": source.display_name,
            "directness": source.directness.value,
            "organisation_id": source.organisation_id,
            "root_source_id": source.root_source_id,
            "reliability_prior": source.reliability_prior,
            "protected": source.protected,
            "created_at": source.created_at,
        },
    )


def append_stub(conn: Connection, stub: ProvenanceStub) -> None:
    conn.execute(
        insert(provenance_stubs_table),
        {
            "id": stub.id,
            "external_reference": stub.external_reference,
            "status": stub.status.value,
            "asserted_title": stub.asserted_title,
            "asserted_publisher": stub.asserted_publisher,
            "asserted_published_at": stub.asserted_published_at,
            "first_observed_at": stub.first_observed_at,
        },
    )


def append_evidence(conn: Connection, evidence: Evidence) -> None:
    """The evidence row and both of its edge tables, together.

    Derivations and stub citations live in separate tables because "derived from
    evidence we hold" and "cites something we cannot see" have opposite
    consequences for independence. They are written here rather than by separate
    calls so that a caller cannot record the artefact and forget its lineage —
    evidence whose parents went missing reads as an original.
    """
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
    if evidence.derived_from:
        conn.execute(
            insert(evidence_derivation_table),
            [
                {"evidence_id": evidence.id, "parent_id": parent, "position": index}
                for index, parent in enumerate(evidence.derived_from)
            ],
        )
    if evidence.cites_stubs:
        conn.execute(
            insert(evidence_stub_citations_table),
            [
                {"evidence_id": evidence.id, "stub_id": stub_id, "position": index}
                for index, stub_id in enumerate(evidence.cites_stubs)
            ],
        )


def append_claim(conn: Connection, claim: Claim) -> None:
    """The claim and its proposition, in one call.

    A proposition is part of its claim (ADR-0019). Separate calls would allow a
    claim to exist for an instant without the relationship it was created to
    assert, and the storage layer should not represent a state the model cannot.
    """
    conn.execute(
        insert(claims_table),
        {
            "id": claim.id,
            "statement": claim.statement,
            "status": claim.status.value,
            "subject_actor_ids": list(claim.subject_actor_ids),
            "deal_id": claim.deal_id,
            "revision": claim.revision,
            "created_at": claim.created_at,
        },
    )
    proposition = claim.proposition
    if proposition is not None:
        conn.execute(
            insert(claim_propositions_table),
            {
                "claim_id": claim.id,
                "subject_mention_id": proposition.subject_mention_id,
                "predicate": proposition.predicate.value,
                "object_mention_id": proposition.object_mention_id,
                "valid_from": proposition.valid_from,
                "valid_to": proposition.valid_to,
            },
        )


def append_assertions(conn: Connection, assertions: Sequence[Assertion]) -> None:
    if not assertions:
        return
    conn.execute(
        insert(assertions_table),
        [
            {
                "id": a.id,
                "claim_id": a.claim_id,
                "evidence_id": a.evidence_id,
                "stance": a.stance.value,
                "asserted_at": a.asserted_at,
                "asserted_by": a.asserted_by,
            }
            for a in assertions
        ],
    )


def append_claim_revision(
    conn: Connection, *, successor: Claim, supersedes: ClaimId, at: datetime
) -> None:
    """A correction: the new revision and the link recording what it replaces.

    The primary key on ``supersessions.old_claim_id`` is what makes two
    concurrent transitions of one claim resolve at the storage tier. Both
    transactions read an unsuperseded claim, both compute a successor, and
    exactly one commits — the other gets an integrity error rather than a second
    branch of a lineage that is supposed to be linear.
    """
    append_claim(conn, successor)
    conn.execute(
        insert(supersessions_table),
        {"old_claim_id": supersedes, "new_claim_id": successor.id, "recorded_at": at},
    )


def append_retraction(
    conn: Connection, *, retracted: EvidenceId, notice: Evidence, at: datetime
) -> None:
    append_evidence(conn, notice)
    conn.execute(
        insert(retractions_table),
        {"evidence_id": retracted, "notice_evidence_id": notice.id, "recorded_at": at},
    )


def append_dependency(
    conn: Connection, *, dependent: ClaimId, depends_on: ClaimId, at: datetime
) -> None:
    conn.execute(
        insert(dependencies_table),
        {"dependent_claim_id": dependent, "depends_on_claim_id": depends_on, "recorded_at": at},
    )


def append_reexamination(
    conn: Connection,
    *,
    dependent: ClaimId,
    stale_parent: ClaimId,
    current_parent: ClaimId,
    at: datetime,
) -> None:
    conn.execute(
        insert(dependency_reexaminations_table),
        {
            "dependent_claim_id": dependent,
            "stale_parent_claim_id": stale_parent,
            "current_parent_claim_id": current_parent,
            "recorded_at": at,
        },
    )
    conn.execute(
        insert(dependencies_table),
        {
            "dependent_claim_id": dependent,
            "depends_on_claim_id": current_parent,
            "recorded_at": at,
        },
    )


def append_stub_resolution(
    conn: Connection, *, stub_id: StubId, evidence: Evidence, at: datetime, is_new: bool
) -> None:
    if is_new:
        append_evidence(conn, evidence)
    conn.execute(
        insert(stub_resolutions_table),
        {"stub_id": stub_id, "evidence_id": evidence.id, "recorded_at": at},
    )


# --------------------------------------------------------------------- identity


def append_entity(conn: Connection, entity: Entity, *, at: datetime) -> None:
    """The entity and everything observed about it at creation.

    Names, references and dates of birth are child rows rather than columns
    because a learned attribute is an observation and observations accumulate
    (ADR-0011). More than one date of birth is not an error; it means two
    payloads disagreed, and the disagreement stays visible.
    """
    conn.execute(
        insert(entities_table),
        {
            "id": entity.id,
            "display_name": entity.display_name,
            "kind": entity.kind.value,
            "created_at": entity.created_at or at,
        },
    )
    names = {entity.display_name, *entity.known_names}
    conn.execute(
        insert(entity_names_table),
        [{"entity_id": entity.id, "name": name, "recorded_at": at} for name in sorted(names)],
    )
    if entity.external_refs:
        conn.execute(
            insert(entity_external_refs_table),
            [
                {"entity_id": entity.id, "external_ref": ref, "recorded_at": at}
                for ref in sorted(entity.external_refs)
            ],
        )
    if entity.date_of_birth is not None:
        conn.execute(
            insert(entity_dates_of_birth_table),
            {
                "entity_id": entity.id,
                "date_of_birth": entity.date_of_birth.isoformat(),
                "recorded_at": at,
            },
        )


def append_entity_observations(
    conn: Connection,
    *,
    entity: Entity,
    names: Sequence[str],
    external_refs: Sequence[str],
    at: datetime,
) -> None:
    """Attributes learned after creation. Additive, never an overwrite."""
    if names:
        conn.execute(
            insert(entity_names_table),
            [{"entity_id": entity.id, "name": name, "recorded_at": at} for name in names],
        )
    if external_refs:
        conn.execute(
            insert(entity_external_refs_table),
            [
                {"entity_id": entity.id, "external_ref": ref, "recorded_at": at}
                for ref in external_refs
            ],
        )


def append_mention(conn: Connection, mention: EntityMention, *, at: datetime) -> None:
    conn.execute(
        insert(entity_mentions_table),
        {
            "id": mention.id,
            "name": mention.name,
            "kind": mention.kind.value,
            "external_ref": mention.external_ref.key() if mention.external_ref else None,
            "date_of_birth": mention.date_of_birth.isoformat() if mention.date_of_birth else None,
            "club_hint": mention.club_hint,
            "nationality": mention.nationality,
            "source_provider": mention.source_provider,
            "observed_at": mention.observed_at,
            "evidence_id": mention.evidence_id,
            "recorded_at": at,
        },
    )


def append_review_item(
    conn: Connection, resolution: Resolution, *, entity_created_at: datetime | None, at: datetime
) -> None:
    """Queue one mention for a human identity decision, durably.

    The queue was in-memory only on every path a request can reach. Nothing but
    `dump_registry` — which no production caller invokes — wrote
    `entity_review_items`, so a mention the matcher flagged as ambiguous
    survived exactly as long as the process did. After a restart the portal
    reported an empty review queue while the unresolved identities were still
    unresolved, which is worse than reporting a backlog: it says the work is
    finished.

    Idempotent on `entity_id`, because the queue is keyed on the entity and a
    second ambiguous mention for one entity is the same outstanding decision.
    """
    if resolution.entity_id is None:
        return
    assessment = resolution.assessment
    conn.execute(
        insert(entity_review_items_table).prefix_with("OR IGNORE"),
        {
            "entity_id": resolution.entity_id,
            # Named so a restored item can be cleared. An item that comes back
            # carrying a freshly minted mention id can never be matched by the
            # operations that clear the queue, so it is re-queued for ever.
            "mention_id": resolution.mention.id,
            "mention_name": resolution.mention.name,
            "mention_kind": resolution.mention.kind.value,
            "decision": resolution.decision.value,
            "score": assessment.score if assessment else None,
            "reasons": list(assessment.explain()) if assessment else [],
            "candidates": list(resolution.review_candidates),
            "recorded_at": entity_created_at or at,
        },
    )


def complete_review_items(conn: Connection, entity_ids: Sequence[str], *, at: datetime) -> None:
    """Mark queue items worked. A tombstone, never a delete.

    How long an identity decision sat unreviewed is operational evidence, so
    the item stays and gains a completion row. `awaiting_review` is then the
    items with no completion — derived, so there is no mutable "done" flag to
    be flipped without trace.

    Carries no acting principal. The only reachable completion today is a side
    effect of `POST /entities/merge`, and there is no dedicated review-completion
    operation to attribute one to — `re_resolve` still has no route. A column
    every production row left NULL would be an audit field that audits nothing,
    which is the shape this repository has been removing.
    """
    if not entity_ids:
        return
    conn.execute(
        insert(entity_review_resolutions_table).prefix_with("OR IGNORE"),
        [{"entity_id": entity_id, "resolved_at": at} for entity_id in sorted(set(entity_ids))],
    )


def append_resolution(conn: Connection, resolution: Resolution, *, at: datetime) -> None:
    """One identity decision. Insert-only, including the confident ones.

    Every branch of resolution is recorded, not only the ambiguous minority that
    reaches a human: the auto-merges are the decisions nobody looked at, so they
    are the ones whose reasoning has to survive (ADR-0020).
    """
    assessment = resolution.assessment
    conn.execute(
        insert(entity_resolutions_table),
        {
            "id": resolution.id,
            "mention_id": resolution.mention.id,
            "decision": resolution.decision.value,
            "selected_entity_id": resolution.entity_id,
            "created_new_entity": resolution.created_new_entity,
            "score": assessment.score if assessment else None,
            "reasons": list(assessment.explain()) if assessment else [],
            "candidate_entity_ids": list(resolution.review_candidates),
            "resolved_by": resolution.resolved_by,
            # Both added when the columns were, and both omitted here — so the
            # fix ran only through `dump_registry`, which nothing outside tests
            # calls. Every resolution written by the API had a NULL verdict and
            # a NULL decider while the contract said otherwise.
            "decided_by_principal": resolution.decided_by_principal,
            "assessment_decision": assessment.decision.value if assessment else None,
            "resolver_version": resolution.resolver_version,
            "supersedes_resolution_id": resolution.supersedes,
            "recorded_at": resolution.recorded_at or at,
        },
    )


def append_merge(conn: Connection, record: MergeRecord) -> None:
    conn.execute(
        insert(entity_merges_table),
        {
            "id": record.id,
            "left_entity_id": record.left,
            "right_entity_id": record.right,
            "decision": record.decision.value,
            "actor_id": record.actor_id,
            "recorded_at": record.recorded_at,
        },
    )


def append_split(conn: Connection, record: SplitRecord) -> None:
    conn.execute(
        insert(entity_splits_table),
        {
            "id": record.id,
            "merge_id": record.merge_id,
            "reason": record.reason,
            "actor_id": record.actor_id,
            "recorded_at": record.recorded_at,
        },
    )


# ------------------------------------------------------------------------ audit


def append_audit_event(conn: Connection, event: AuditEvent) -> None:
    """Written inside the transaction it describes, always.

    An audit row outside that transaction is either a record of something that
    did not happen or a missing record of something that did, and both are worse
    than no log.
    """
    conn.execute(
        insert(audit_events_table),
        {
            "id": event.id,
            "actor_id": event.actor_id,
            "credential_id": event.credential_id,
            "principal_kind": event.principal_kind.value,
            "operation": event.operation.value,
            "outcome": event.outcome.value,
            "subject_id": event.subject_id,
            "detail": event.detail,
            "recorded_at": event.recorded_at,
        },
    )


__all__ = [
    "append_assertions",
    "append_audit_event",
    "append_claim",
    "append_claim_revision",
    "append_dependency",
    "append_entity",
    "append_entity_observations",
    "append_evidence",
    "append_mention",
    "append_merge",
    "append_reexamination",
    "append_resolution",
    "append_retraction",
    "append_source",
    "append_split",
    "append_stub",
    "append_stub_resolution",
]
