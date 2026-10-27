"""concurrent stream capacity and reservations

Revision ID: f60c157b090a
Revises: 077673bb09cd
Create Date: 2026-08-08 06:59:46.754832
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

import nqfin.persistence.tables

revision: str = "f60c157b090a"
down_revision: str | None = "077673bb09cd"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # Nullable, and left NULL on every existing row. A provider that never
    # stated a stream capacity has not granted one, and a backfilled default
    # would be this migration inventing a licence term — `stream_capacity()`
    # reads NULL as zero, so the cautious direction is also the cheap one.
    with op.batch_alter_table("provider_entitlements", schema=None) as batch_op:
        batch_op.add_column(sa.Column("max_concurrent_streams", sa.Integer(), nullable=True))
    with op.batch_alter_table("nqfin_content_entitlements", schema=None) as batch_op:
        batch_op.add_column(sa.Column("max_concurrent_streams", sa.Integer(), nullable=True))

    op.create_table(
        "active_stream_sessions",
        sa.Column("id", sa.String(length=64), nullable=False),
        sa.Column("customer_id", sa.String(length=64), nullable=False),
        sa.Column("entitlement_id", sa.String(length=64), nullable=True),
        sa.Column("licence_id", sa.String(length=64), nullable=True),
        sa.Column("provider_id", sa.String(length=64), nullable=True),
        sa.Column("device_id", sa.String(length=128), nullable=True),
        sa.Column("content_id", sa.String(length=128), nullable=False),
        sa.Column("rights_decision_id", sa.String(length=64), nullable=False),
        sa.Column("started_at", nqfin.persistence.tables.UtcDateTime(), nullable=False),
        sa.Column("lease_expires_at", nqfin.persistence.tables.UtcDateTime(), nullable=False),
        sa.Column("revoked_at", nqfin.persistence.tables.UtcDateTime(), nullable=True),
        sa.ForeignKeyConstraint(["customer_id"], ["customer_accounts.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.CheckConstraint(
            "(entitlement_id IS NULL) <> (licence_id IS NULL)",
            name="ck_active_stream_sessions_one_grant",
        ),
    )
    with op.batch_alter_table("active_stream_sessions", schema=None) as batch_op:
        for column in ("customer_id", "entitlement_id", "licence_id", "provider_id", "device_id"):
            batch_op.create_index(batch_op.f(f"ix_active_stream_sessions_{column}"), [column])
        batch_op.create_index(
            batch_op.f("ix_active_stream_sessions_lease_expires_at"), ["lease_expires_at"]
        )
        batch_op.create_index(batch_op.f("ix_active_stream_sessions_revoked_at"), ["revoked_at"])
        # One live slot per customer, device and content: a retried start must
        # not consume a second slot for the same tile, which is what would
        # exhaust a four-stream entitlement on a twenty-tile first render.
        batch_op.create_index(
            "uq_active_stream_sessions_live",
            ["customer_id", "device_id", "content_id"],
            unique=True,
            sqlite_where=sa.text("revoked_at IS NULL"),
            postgresql_where=sa.text("revoked_at IS NULL"),
        )


def downgrade() -> None:
    op.drop_table("active_stream_sessions")
    with op.batch_alter_table("nqfin_content_entitlements", schema=None) as batch_op:
        batch_op.drop_column("max_concurrent_streams")
    with op.batch_alter_table("provider_entitlements", schema=None) as batch_op:
        batch_op.drop_column("max_concurrent_streams")
