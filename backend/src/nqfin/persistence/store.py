"""Durable store for the provenance graph.

The graph in memory is a projection of the rows in :mod:`nqfin.persistence.tables`.
Loading replays the log through the same public API that live ingestion uses, so
a graph rebuilt from the database is validated by exactly the same invariants
that guarded it when it was first constructed. There is no privileged
"restore" path that can insert a state the domain would have rejected - a
loophole that is the usual way corrupt state enters an event-sourced system.

Ordering is resolved by repeated passes rather than a topological sort. Sources
may reference parent sources and evidence may reference parent evidence, both to
arbitrary depth; a fixpoint loop handles that without a separate sort and fails
loudly if the log is not self-consistent.
"""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any

from sqlalchemy import Engine, insert, select
from sqlalchemy.engine import Connection

from nqfin.domain.enums import (
    EvidenceKind,
    PublicationPermission,
    RelationshipType,
    SourceDirectness,
    Stance,
    StubStatus,
    TruthStatus,
)
from nqfin.domain.errors import NQFinError
from nqfin.domain.graph import ProvenanceGraph
from nqfin.domain.ids import (
    ActorId,
    ClaimId,
    DealId,
    EventId,
    EvidenceId,
    MentionId,
    PrincipalId,
    SourceId,
    StubId,
)
from nqfin.domain.models import Assertion, Claim, Evidence, Proposition, ProvenanceStub, Source
from nqfin.persistence.tables import (
    assertions_table,
    claim_propositions_table,
    claims_table,
    dependencies_table,
    dependency_reexaminations_table,
    evidence_derivation_table,
    evidence_stub_citations_table,
    evidence_table,
    metadata,
    provenance_stubs_table,
    retractions_table,
    sources_table,
    stub_resolutions_table,
    supersessions_table,
)


class PersistenceError(NQFinError):
    """Raised when the stored log cannot be replayed into a valid graph."""


def create_schema(engine: Engine) -> None:
    """Create tables. Production uses Alembic; this is for tests and local runs."""
    metadata.create_all(engine)


def _existing_ids(conn: Connection, table: Any, column: str) -> set[str]:
    return {row[0] for row in conn.execute(select(table.c[column]))}


def dump_graph(graph: ProvenanceGraph, conn: Connection) -> None:
    """Persist every node and relationship not already stored.

    Idempotent by primary key: re-dumping an unchanged graph writes nothing.
    Because the graph is append-only, this never needs to update a row.
    """
    known_sources = _existing_ids(conn, sources_table, "id")
    new_sources = [s for s in graph.sources.values() if s.id not in known_sources]
    if new_sources:
        # Parents before children so the self-referential FK holds.
        ordered = _order_sources(new_sources)
        conn.execute(
            insert(sources_table),
            [
                {
                    "id": s.id,
                    "display_name": s.display_name,
                    "directness": s.directness.value,
                    "organisation_id": s.organisation_id,
                    "root_source_id": s.root_source_id,
                    "reliability_prior": s.reliability_prior,
                    "protected": s.protected,
                    "created_at": s.created_at,
                }
                for s in ordered
            ],
        )

    known_stubs = _existing_ids(conn, provenance_stubs_table, "id")
    new_stubs = [s for s in graph.stubs.values() if s.id not in known_stubs]
    if new_stubs:
        conn.execute(
            insert(provenance_stubs_table),
            [
                {
                    "id": s.id,
                    "external_reference": s.external_reference,
                    "status": s.status.value,
                    "asserted_title": s.asserted_title,
                    "asserted_publisher": s.asserted_publisher,
                    "asserted_published_at": s.asserted_published_at,
                    "first_observed_at": s.first_observed_at,
                }
                for s in new_stubs
            ],
        )

    known_evidence = _existing_ids(conn, evidence_table, "id")
    new_evidence = [e for e in graph.evidence_index.values() if e.id not in known_evidence]
    if new_evidence:
        ordered_evidence = _order_evidence(new_evidence)
        conn.execute(
            insert(evidence_table),
            [
                {
                    "id": e.id,
                    "kind": e.kind.value,
                    "source_id": e.source_id,
                    "summary": e.summary,
                    "permission": e.permission.value,
                    "content_hash": e.content_hash,
                    "obtained_at": e.obtained_at,
                    "created_at": e.created_at,
                }
                for e in ordered_evidence
            ],
        )
        derivations = [
            {"evidence_id": e.id, "parent_id": parent, "position": i}
            for e in ordered_evidence
            for i, parent in enumerate(e.derived_from)
        ]
        if derivations:
            conn.execute(insert(evidence_derivation_table), derivations)
        citations = [
            {"evidence_id": e.id, "stub_id": stub_id, "position": i}
            for e in ordered_evidence
            for i, stub_id in enumerate(e.cites_stubs)
        ]
        if citations:
            conn.execute(insert(evidence_stub_citations_table), citations)

    known_claims = _existing_ids(conn, claims_table, "id")
    new_claims = [c for c in graph.claims() if c.id not in known_claims]
    if new_claims:
        conn.execute(
            insert(claims_table),
            [
                {
                    "id": c.id,
                    "statement": c.statement,
                    "status": c.status.value,
                    "subject_actor_ids": list(c.subject_actor_ids),
                    "deal_id": c.deal_id,
                    "revision": c.revision,
                    "created_at": c.created_at,
                }
                for c in new_claims
            ],
        )
        # Written with the claim rather than separately: a proposition is part
        # of its claim, and storing them in one step keeps that true of the
        # schema as well as the model.
        proposition_rows = [
            {
                "claim_id": c.id,
                "subject_mention_id": c.proposition.subject_mention_id,
                "predicate": c.proposition.predicate.value,
                "object_mention_id": c.proposition.object_mention_id,
                "valid_from": c.proposition.valid_from,
                "valid_to": c.proposition.valid_to,
            }
            for c in new_claims
            if c.proposition is not None
        ]
        if proposition_rows:
            conn.execute(insert(claim_propositions_table), proposition_rows)

    known_assertions = _existing_ids(conn, assertions_table, "id")
    rows = [
        {
            "id": a.id,
            "claim_id": a.claim_id,
            "evidence_id": a.evidence_id,
            "stance": a.stance.value,
            "asserted_at": a.asserted_at,
            "asserted_by": a.asserted_by,
        }
        for a in graph.assertions()
        if a.id not in known_assertions
    ]
    if rows:
        conn.execute(insert(assertions_table), rows)

    known_supersessions = _existing_ids(conn, supersessions_table, "old_claim_id")
    supersessions = [
        {"old_claim_id": old, "new_claim_id": new, "recorded_at": at}
        for old, new, at in graph.supersession_log()
        if old not in known_supersessions
    ]
    if supersessions:
        conn.execute(insert(supersessions_table), supersessions)

    known_retractions = _existing_ids(conn, retractions_table, "evidence_id")
    retractions = [
        {"evidence_id": ev, "notice_evidence_id": notice, "recorded_at": at}
        for ev, notice, at in graph.retraction_log()
        if ev not in known_retractions
    ]
    if retractions:
        conn.execute(insert(retractions_table), retractions)

    known_deps = {
        (row[0], row[1])
        for row in conn.execute(
            select(
                dependencies_table.c.dependent_claim_id,
                dependencies_table.c.depends_on_claim_id,
            )
        )
    }
    deps = [
        {"dependent_claim_id": dep, "depends_on_claim_id": parent, "recorded_at": at}
        for dep, parent, at in graph.dependency_log()
        if (dep, parent) not in known_deps
    ]
    if deps:
        conn.execute(insert(dependencies_table), deps)

    known_stub_resolutions = _existing_ids(conn, stub_resolutions_table, "stub_id")
    stub_rows = [
        {"stub_id": stub_id, "evidence_id": evidence_id, "recorded_at": stamp}
        for stub_id, evidence_id, stamp in graph.stub_resolution_log()
        if stub_id not in known_stub_resolutions
    ]
    if stub_rows:
        conn.execute(insert(stub_resolutions_table), stub_rows)

    known_reexams = {
        (row[0], row[1])
        for row in conn.execute(
            select(
                dependency_reexaminations_table.c.dependent_claim_id,
                dependency_reexaminations_table.c.stale_parent_claim_id,
            )
        )
    }
    reexams = [
        {
            "dependent_claim_id": dep,
            "stale_parent_claim_id": stale,
            "current_parent_claim_id": current,
            "recorded_at": at,
        }
        for dep, stale, current, at in graph.reexamination_log()
        if (dep, stale) not in known_reexams
    ]
    if reexams:
        conn.execute(insert(dependency_reexaminations_table), reexams)


def _order_sources(sources: Sequence[Source]) -> list[Source]:
    remaining = list(sources)
    placed: set[SourceId] = set()
    ordered: list[Source] = []
    while remaining:
        progressed = False
        for source in list(remaining):
            if source.root_source_id is None or source.root_source_id in placed:
                ordered.append(source)
                placed.add(source.id)
                remaining.remove(source)
                progressed = True
        if not progressed:
            # Every remaining source depends on one outside this batch; those
            # are already stored, so order among them no longer matters.
            ordered.extend(remaining)
            break
    return ordered


def _order_evidence(evidence: Sequence[Evidence]) -> list[Evidence]:
    remaining = list(evidence)
    placed: set[EvidenceId] = set()
    ordered: list[Evidence] = []
    while remaining:
        progressed = False
        for item in list(remaining):
            if all(parent in placed for parent in item.derived_from):
                ordered.append(item)
                placed.add(item.id)
                remaining.remove(item)
                progressed = True
        if not progressed:
            ordered.extend(remaining)
            break
    return ordered


def load_graph(conn: Connection) -> ProvenanceGraph:
    """Rebuild a graph by replaying the stored log through the domain API."""
    graph = ProvenanceGraph()

    source_rows = list(conn.execute(select(sources_table)).mappings())
    pending = list(source_rows)
    while pending:
        progressed = False
        for row in list(pending):
            root = row["root_source_id"]
            if root is not None and root not in graph.sources:
                continue
            graph.add_source(
                Source(
                    id=SourceId(row["id"]),
                    display_name=row["display_name"],
                    directness=SourceDirectness(row["directness"]),
                    organisation_id=row["organisation_id"],
                    root_source_id=SourceId(root) if root else None,
                    reliability_prior=row["reliability_prior"],
                    protected=bool(row["protected"]),
                    created_at=row["created_at"],
                )
            )
            pending.remove(row)
            progressed = True
        if not progressed:
            raise PersistenceError("source relay chain in storage is unresolvable")

    for row in conn.execute(select(provenance_stubs_table)).mappings():
        graph.add_stub(
            ProvenanceStub(
                id=StubId(row["id"]),
                external_reference=row["external_reference"],
                status=StubStatus(row["status"]),
                asserted_title=row["asserted_title"],
                asserted_publisher=row["asserted_publisher"],
                asserted_published_at=row["asserted_published_at"],
                first_observed_at=row["first_observed_at"],
            )
        )

    citations: dict[str, list[tuple[int, str]]] = {}
    for row in conn.execute(select(evidence_stub_citations_table)).mappings():
        citations.setdefault(row["evidence_id"], []).append((row["position"], row["stub_id"]))

    derivations: dict[str, list[tuple[int, str]]] = {}
    for row in conn.execute(select(evidence_derivation_table)).mappings():
        derivations.setdefault(row["evidence_id"], []).append((row["position"], row["parent_id"]))

    evidence_rows = list(conn.execute(select(evidence_table)).mappings())
    pending_ev = list(evidence_rows)
    while pending_ev:
        progressed = False
        for row in list(pending_ev):
            parents = tuple(EvidenceId(pid) for _, pid in sorted(derivations.get(row["id"], [])))
            if any(p not in graph.evidence_index for p in parents):
                continue
            graph.add_evidence(
                Evidence(
                    id=EvidenceId(row["id"]),
                    kind=EvidenceKind(row["kind"]),
                    source_id=SourceId(row["source_id"]),
                    summary=row["summary"],
                    permission=PublicationPermission(row["permission"]),
                    derived_from=parents,
                    cites_stubs=tuple(
                        StubId(sid) for _, sid in sorted(citations.get(row["id"], []))
                    ),
                    content_hash=row["content_hash"],
                    obtained_at=row["obtained_at"],
                    created_at=row["created_at"],
                )
            )
            pending_ev.remove(row)
            progressed = True
        if not progressed:
            raise PersistenceError("evidence derivation chain in storage is unresolvable")

    propositions = {
        row["claim_id"]: Proposition(
            subject_mention_id=MentionId(row["subject_mention_id"]),
            predicate=RelationshipType(row["predicate"]),
            object_mention_id=MentionId(row["object_mention_id"]),
            valid_from=row["valid_from"],
            valid_to=row["valid_to"],
        )
        for row in conn.execute(select(claim_propositions_table)).mappings()
    }

    for row in conn.execute(select(claims_table)).mappings():
        graph.add_claim(
            Claim(
                id=ClaimId(row["id"]),
                statement=row["statement"],
                status=TruthStatus(row["status"]),
                subject_actor_ids=tuple(ActorId(a) for a in (row["subject_actor_ids"] or ())),
                deal_id=DealId(row["deal_id"]) if row["deal_id"] else None,
                proposition=propositions.get(row["id"]),
                revision=row["revision"],
                created_at=row["created_at"],
            )
        )

    for row in conn.execute(select(assertions_table)).mappings():
        graph.add_assertion(
            Assertion(
                id=EventId(row["id"]),
                claim_id=ClaimId(row["claim_id"]),
                evidence_id=EvidenceId(row["evidence_id"]),
                stance=Stance(row["stance"]),
                asserted_at=row["asserted_at"],
                asserted_by=PrincipalId(row["asserted_by"]) if row["asserted_by"] else None,
            )
        )

    for row in conn.execute(select(dependencies_table)).mappings():
        graph.add_dependency(
            ClaimId(row["dependent_claim_id"]),
            ClaimId(row["depends_on_claim_id"]),
            row["recorded_at"],
        )

    for row in conn.execute(select(retractions_table)).mappings():
        notice = graph.evidence_index[EvidenceId(row["notice_evidence_id"])]
        graph.retract_evidence(EvidenceId(row["evidence_id"]), notice, row["recorded_at"])

    for row in conn.execute(
        select(stub_resolutions_table).order_by(stub_resolutions_table.c.recorded_at)
    ).mappings():
        graph.resolve_stub(
            StubId(row["stub_id"]),
            graph.evidence_index[EvidenceId(row["evidence_id"])],
            row["recorded_at"],
        )

    # Supersessions last, and in chain order: an older correction must be
    # replayed before a newer one built on top of it.
    supersessions = [
        (row["old_claim_id"], row["new_claim_id"], row["recorded_at"])
        for row in conn.execute(
            select(supersessions_table).order_by(supersessions_table.c.recorded_at)
        ).mappings()
    ]
    pending_sup = list(supersessions)
    while pending_sup:
        progressed = False
        for old, new, at in list(pending_sup):
            if graph.is_superseded(ClaimId(old)):
                pending_sup.remove((old, new, at))
                progressed = True
                continue
            graph.supersede(ClaimId(old), graph.claim(ClaimId(new)), at)
            pending_sup.remove((old, new, at))
            progressed = True
        if not progressed:  # pragma: no cover - defensive
            raise PersistenceError("supersession chain in storage is unresolvable")

    # Re-examinations last: each requires its stale parent to already be
    # superseded, which is only true once the supersession log has replayed.
    for row in conn.execute(select(dependency_reexaminations_table)).mappings():
        graph.reexamine_dependency(
            ClaimId(row["dependent_claim_id"]),
            ClaimId(row["stale_parent_claim_id"]),
            ClaimId(row["current_parent_claim_id"]),
            row["recorded_at"],
        )

    graph.assert_invariants()
    return graph
