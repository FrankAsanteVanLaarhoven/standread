"""Durable storage for the relationship projection.

Projection builds and their edges are written wholesale by the builder and may
be dropped entirely, which :func:`drop_projection` exists to prove.

The declaration reader and writer that used to live here are gone (ADR-0019).
What a claim asserts about a relationship is part of the claim now, so it is
stored and loaded with the claim by :mod:`nqfin.persistence.store`.

This module is deliberately the only place in ``src`` that writes
``relationship_edges``, and :func:`write_projection` accepts nothing but a
:class:`~nqfin.relationships.projection.ProjectionBuild`. There is no path from
an API caller, a backfill script or a manual correction to an edge, because a
projection that anyone can patch becomes the thing people trust and then the
thing that disagrees with the graph and wins (ADR-0016 rule 1).
"""

from __future__ import annotations

import uuid

from sqlalchemy import delete, insert, select
from sqlalchemy.engine import Connection

from nqfin.domain.ids import ClaimId
from nqfin.entities.models import EntityId
from nqfin.persistence.tables import (
    relationship_edge_claims_table,
    relationship_edges_table,
    relationship_projection_builds_table,
)
from nqfin.relationships.models import RelationshipEdge, RelationshipType
from nqfin.relationships.projection import ProjectionBuild


def write_projection(build: ProjectionBuild, conn: Connection) -> str:
    """Store a build and its edges, returning the build id.

    Takes a whole :class:`ProjectionBuild` rather than loose edges so that the
    only way to write an edge is to have run the builder. Previous builds are
    left in place: how the projection looked at each build is an operational
    fact, and :func:`read_latest_projection` reads the newest.
    """
    build_id = f"bld_{uuid.uuid4().hex[:24]}"
    conn.execute(
        insert(relationship_projection_builds_table),
        [
            {
                "id": build_id,
                "builder_version": build.builder_version,
                "built_at": build.built_at,
                "built_from": build.built_from,
                "content_hash": build.content_hash,
            }
        ],
    )
    if not build.edges:
        return build_id

    edge_rows: list[dict[str, object]] = []
    claim_rows: list[dict[str, object]] = []
    for index, edge in enumerate(build.edges):
        edge_id = f"edg_{build_id[4:14]}_{index:06d}"
        edge_rows.append(
            {
                "id": edge_id,
                "build_id": build_id,
                "relationship": edge.relationship.value,
                "subject_entity_id": edge.subject_id,
                "object_entity_id": edge.object_id,
                "valid_from": edge.valid_from,
                "valid_to": edge.valid_to,
                "asserted_at": edge.asserted_at,
                "recorded_at": edge.recorded_at,
                "confirmed_at": edge.confirmed_at,
                "independent_lineages": edge.independent_lineages,
                "confidence": edge.confidence,
            }
        )
        claim_rows.extend(
            {"edge_id": edge_id, "claim_id": claim_id} for claim_id in edge.justifying_claim_ids
        )
    conn.execute(insert(relationship_edges_table), edge_rows)
    conn.execute(insert(relationship_edge_claims_table), claim_rows)
    return build_id


def read_latest_projection(conn: Connection) -> ProjectionBuild | None:
    """Reconstruct the most recent build, or ``None`` if nothing has been built."""
    build_row = (
        conn.execute(
            select(relationship_projection_builds_table)
            .order_by(
                relationship_projection_builds_table.c.built_at.desc(),
                relationship_projection_builds_table.c.id.desc(),
            )
            .limit(1)
        )
        .mappings()
        .first()
    )
    if build_row is None:
        return None

    back_references: dict[str, list[ClaimId]] = {}
    for row in conn.execute(
        select(relationship_edge_claims_table).order_by(
            relationship_edge_claims_table.c.edge_id,
            relationship_edge_claims_table.c.claim_id,
        )
    ).mappings():
        back_references.setdefault(row["edge_id"], []).append(ClaimId(row["claim_id"]))

    edges = tuple(
        RelationshipEdge(
            relationship=RelationshipType(row["relationship"]),
            subject_id=EntityId(row["subject_entity_id"]),
            object_id=EntityId(row["object_entity_id"]),
            valid_from=row["valid_from"],
            valid_to=row["valid_to"],
            asserted_at=row["asserted_at"],
            recorded_at=row["recorded_at"],
            confirmed_at=row["confirmed_at"],
            independent_lineages=row["independent_lineages"],
            justifying_claim_ids=tuple(back_references.get(row["id"], ())),
            confidence=row["confidence"],
        )
        for row in conn.execute(
            select(relationship_edges_table)
            .where(relationship_edges_table.c.build_id == build_row["id"])
            .order_by(relationship_edges_table.c.id)
        ).mappings()
    )
    return ProjectionBuild(
        builder_version=build_row["builder_version"],
        built_at=build_row["built_at"],
        built_from=build_row["built_from"],
        content_hash=build_row["content_hash"],
        edges=edges,
    )


def drop_projection(conn: Connection) -> None:
    """Delete every projected row.

    The only delete in this package, and it is here to be exercised rather than
    used: if a rebuild after this cannot restore the projection, the projection
    was not a projection - it was state hiding in a cache, and it belongs in the
    graph with the guarantees that implies (ADR-0016 rule 4).
    """
    conn.execute(delete(relationship_edge_claims_table))
    conn.execute(delete(relationship_edges_table))
    conn.execute(delete(relationship_projection_builds_table))
