"""durable cross-process idempotency

Replaces the per-process dictionary that protected one worker against its own
retries and nothing else. Two workers behind a load balancer received the same
retried request and both wrote it, which is exactly the case a feed adapter
produces.

Uniqueness is enforced by the primary key rather than by a read-then-write check
in the application: two concurrent requests both find no row, both proceed, and
exactly one commits.

Revision ID: c41a8f2b9d07
Revises: aeb2d3a150c3
Create Date: 2026-08-04 03:40:00.000000
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

import nqfin.persistence.tables

revision: str = "c41a8f2b9d07"
down_revision: str | None = "aeb2d3a150c3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "api_idempotency",
        # Scoped to the principal, not global. A shared key space would let one
        # client replay another's response by guessing a key, and would let one
        # client deny another the use of a key it had chosen.
        sa.Column("principal_id", sa.String(length=128), nullable=False),
        # The key itself is never stored, only its digest: a client chooses that
        # value and it can carry anything, including a subject's name.
        sa.Column("idempotency_key_hash", sa.String(length=64), nullable=False),
        sa.Column("request_hash", sa.String(length=64), nullable=False),
        sa.Column("response_status", sa.Integer(), nullable=False),
        sa.Column("response_body", sa.JSON(), nullable=False),
        sa.Column("claim_id", sa.String(length=64), nullable=True),
        sa.Column(
            "created_at", nqfin.persistence.tables.UtcDateTime(timezone=True), nullable=False
        ),
        sa.Column("expires_at", nqfin.persistence.tables.UtcDateTime(timezone=True), nullable=True),
        sa.PrimaryKeyConstraint("principal_id", "idempotency_key_hash"),
    )
    op.create_index(
        op.f("ix_api_idempotency_claim_id"), "api_idempotency", ["claim_id"], unique=False
    )
    op.create_index(
        op.f("ix_api_idempotency_created_at"), "api_idempotency", ["created_at"], unique=False
    )


def downgrade() -> None:
    op.drop_index(op.f("ix_api_idempotency_created_at"), table_name="api_idempotency")
    op.drop_index(op.f("ix_api_idempotency_claim_id"), table_name="api_idempotency")
    op.drop_table("api_idempotency")
