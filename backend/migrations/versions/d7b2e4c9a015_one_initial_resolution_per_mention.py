"""one initial resolution per mention

Found by a concurrency test, not by review: three simultaneous adjudications of
one mention all committed. Each minted a fresh resolution id and each created
its own new entity, so the mention ended with three decisions, three entities,
and "which is in force" settled by list order.

A supersession chain is many rows for one mention and is correct. What must be
unique is the row at the head of it — the first adjudication, the one with
nothing behind it — so the index is partial.

Enforced in storage rather than by a read-then-write check, because two
processes both read "no resolution yet" and both proceed; only a constraint can
decide between them.

Revision ID: d7b2e4c9a015
Revises: c41a8f2b9d07
Create Date: 2026-08-04 05:10:00.000000
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "d7b2e4c9a015"
down_revision: str | None = "c41a8f2b9d07"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_index(
        "uq_entity_resolutions_initial_per_mention",
        "entity_resolutions",
        ["mention_id"],
        unique=True,
        sqlite_where=sa.text("supersedes_resolution_id IS NULL"),
        postgresql_where=sa.text("supersedes_resolution_id IS NULL"),
    )


def downgrade() -> None:
    op.drop_index("uq_entity_resolutions_initial_per_mention", table_name="entity_resolutions")
