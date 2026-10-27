"""holder scoped rights competition bindings

What a rights holder means by one of its own competition terms.

The relationship this table makes explicit is the one the system had no way to
state: a holder's competition term and the match domain's canonical
`CompetitionId` are different authorities that both render as `cmp_` strings.
Comparing them would have granted a licence nobody holds.

Three absences are deliberate and each would be a defect if added carelessly.

**No uniqueness on (holder, rights term).** A package term legitimately covers
several canonical competitions, and a constraint there would force an author to
discard every competition after the first.

**No validity interval.** Time already has an owner — the entitlement carrying
the term is bounded by `active_at`/`expires_at`, and `live_connections` reads
only the latest entitlement row, so nothing consults a historical vocabulary. A
second set of temporal columns would be a second answer to one question.

**No territory.** `entitlement.territories` answers where a member may watch;
this answers what a term means. Copying territory here would let two places
disagree.

Revision ID: 0c12f769aaa4
Revises: fd193516a4dd
Create Date: 2026-08-09 18:02:11.409633
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

import nqfin.persistence.tables

revision: str = "0c12f769aaa4"
down_revision: str | None = "fd193516a4dd"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "rights_competition_bindings",
        sa.Column("id", sa.String(length=64), nullable=False),
        sa.Column("rights_holder_id", sa.String(length=64), nullable=False),
        sa.Column("rights_competition_id", sa.String(length=64), nullable=False),
        sa.Column("match_competition_id", sa.String(length=64), nullable=False),
        sa.Column("recorded_by_principal", sa.String(length=128), nullable=False),
        sa.Column("recorded_at", nqfin.persistence.tables.UtcDateTime(), nullable=False),
        sa.Column("note", sa.String(length=500), nullable=True),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "rights_holder_id",
            "rights_competition_id",
            "match_competition_id",
            name="uq_rights_competition_binding",
        ),
    )
    with op.batch_alter_table("rights_competition_bindings", schema=None) as batch_op:
        for column in ("rights_holder_id", "rights_competition_id", "match_competition_id"):
            batch_op.create_index(batch_op.f(f"ix_rights_competition_bindings_{column}"), [column])


def downgrade() -> None:
    op.drop_table("rights_competition_bindings")
