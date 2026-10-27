"""archive retired relationship declarations

Declarations were retired in M5.1.1 (ADR-0019): what a claim asserts about a
relationship is part of the claim now, and nothing reads `relationship_claims`.

**Archived rather than dropped, and the distinction is deliberate.** A
declaration is not a projection - it was the authoritative record of what
somebody said a claim asserted, and some of those rows are the evidence that the
laundering path was real. Dropping the table would destroy the only account of
what the system believed before the correction, which is precisely the failure
this repository exists to prevent in its own data.

So the rows move to `relationship_claims_archive`, unchanged, and the live table
is dropped. The archive carries no foreign keys: it must survive its referents
being corrected or superseded, and a constraint would make preserving history
conditional on the present.

Reversible. The downgrade recreates the live table and copies every row back.

Revision ID: bd2756e17316
Revises: 1660c234aa22
Create Date: 2026-08-03 21:54:37.478126
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

import nqfin.persistence.tables

revision: str = "bd2756e17316"
down_revision: str | None = "1660c234aa22"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_COLUMNS = (
    "id",
    "claim_id",
    "relationship",
    "subject_entity_id",
    "object_entity_id",
    "valid_from",
    "valid_to",
    "asserted_at",
    "recorded_at",
)

_INDEXES = (
    ("ix_relationship_claims_claim_id", "claim_id"),
    ("ix_relationship_claims_object_entity_id", "object_entity_id"),
    ("ix_relationship_claims_relationship", "relationship"),
    ("ix_relationship_claims_subject_entity_id", "subject_entity_id"),
)


def _declaration_columns() -> list[sa.Column]:  # type: ignore[type-arg]
    utc = nqfin.persistence.tables.UtcDateTime
    return [
        sa.Column("id", sa.String(length=64), nullable=False),
        sa.Column("claim_id", sa.String(length=64), nullable=False),
        sa.Column("relationship", sa.String(length=48), nullable=False),
        sa.Column("subject_entity_id", sa.String(length=64), nullable=False),
        sa.Column("object_entity_id", sa.String(length=64), nullable=False),
        sa.Column("valid_from", utc(timezone=True), nullable=True),
        sa.Column("valid_to", utc(timezone=True), nullable=True),
        sa.Column("asserted_at", utc(timezone=True), nullable=False),
        sa.Column("recorded_at", utc(timezone=True), nullable=False),
    ]


def _copy(source: str, target: str) -> None:
    columns = ", ".join(_COLUMNS)
    op.execute(f"INSERT INTO {target} ({columns}) SELECT {columns} FROM {source}")  # noqa: S608


def upgrade() -> None:
    op.create_table(
        "relationship_claims_archive",
        *_declaration_columns(),
        sa.PrimaryKeyConstraint("id"),
    )
    _copy("relationship_claims", "relationship_claims_archive")

    with op.batch_alter_table("relationship_claims", schema=None) as batch_op:
        for name, _column in _INDEXES:
            batch_op.drop_index(batch_op.f(name))
    op.drop_table("relationship_claims")


def downgrade() -> None:
    op.create_table(
        "relationship_claims",
        *_declaration_columns(),
        sa.ForeignKeyConstraint(["claim_id"], ["claims.id"]),
        sa.ForeignKeyConstraint(["object_entity_id"], ["entities.id"]),
        sa.ForeignKeyConstraint(["subject_entity_id"], ["entities.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("relationship_claims", schema=None) as batch_op:
        for name, column in _INDEXES:
            batch_op.create_index(batch_op.f(name), [column], unique=False)
    _copy("relationship_claims_archive", "relationship_claims")
    op.drop_table("relationship_claims_archive")
