"""provider event ref is required

A ref-less observation could open one chain twice. The opening index was
predicated on `provider_event_ref IS NOT NULL`, and SQL treats NULLs as
distinct — so two openings for one (fixture, source, kind) with no feed key
were both accepted and the chain acquired two derived heads, which is the one
thing the lineage design exists to prevent.

Excluding the shape from the index made it unreachable rather than impossible,
and unreachable lasts only until the next caller. The column becomes NOT NULL
and the predicate drops the clause that was covering for it.

No backfill, and that is deliberate. Every row in this table was written by the
M6.5-C ingestion path, which takes a non-optional `str` — so a NULL here would
mean a row arrived by some route that no longer exists, and inventing a key for
it would attach a fabricated provider reference to a real provider's record.
The upgrade asserts the column is already clean and refuses if it is not, which
is the cautious direction: a migration that fails loudly on unexpected data is
recoverable, and one that guesses is not.

Revision ID: 077673bb09cd
Revises: 71564f485fbd
Create Date: 2026-08-08 06:02:07.357703
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "077673bb09cd"
down_revision: str | None = "71564f485fbd"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_OPENING_INDEX = "uq_match_observations_opening"


def upgrade() -> None:
    bind = op.get_bind()
    orphans = bind.execute(
        sa.text("SELECT COUNT(*) FROM match_observations WHERE provider_event_ref IS NULL")
    ).scalar_one()
    if orphans:
        raise RuntimeError(
            f"{orphans} match_observations rows have no provider_event_ref. "
            "Every row this table has ever accepted came through the M6.5-C "
            "ingestion path, which requires one — so these arrived by a route "
            "that no longer exists. Inventing a key would attach a fabricated "
            "provider reference to a real provider's record; decide what they "
            "are before upgrading."
        )

    with op.batch_alter_table("match_observations", schema=None) as batch_op:
        batch_op.drop_index(_OPENING_INDEX)
        batch_op.alter_column(
            "provider_event_ref", existing_type=sa.String(length=200), nullable=False
        )
        batch_op.create_index(
            _OPENING_INDEX,
            ["fixture_id", "source_id", "provider_event_ref", "kind"],
            unique=True,
            sqlite_where=sa.text("supersedes IS NULL"),
            postgresql_where=sa.text("supersedes IS NULL"),
        )


def downgrade() -> None:
    with op.batch_alter_table("match_observations", schema=None) as batch_op:
        batch_op.drop_index(_OPENING_INDEX)
        batch_op.alter_column(
            "provider_event_ref", existing_type=sa.String(length=200), nullable=True
        )
        batch_op.create_index(
            _OPENING_INDEX,
            ["fixture_id", "source_id", "provider_event_ref", "kind"],
            unique=True,
            sqlite_where=sa.text("supersedes IS NULL AND provider_event_ref IS NOT NULL"),
            postgresql_where=sa.text("supersedes IS NULL AND provider_event_ref IS NOT NULL"),
        )
