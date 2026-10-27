"""distinguish who decided, and a veto from a no match

Three nullable columns for three entity-layer defects. Every one is an
*addition*: no stored value changes meaning, and nothing is backfilled.

`entity_review_items.mention_id` — a restored review item used to carry a
freshly minted `MentionId` that no resolution referred to, because the row
recorded the mention's name and kind and not its id. `re_resolve` clears the
queue by mention id, so after a restart it cleared nothing: the item was never
marked worked, was written back on the next dump, and the entity was reported
as awaiting review for ever.

`entity_resolutions.decided_by_principal` — `resolved_by` records whoever was
passed to the call, on every branch including the automatic ones, so a service
that ran the matcher is indistinguishable from an editor who made a judgement.
Renaming or reinterpreting that column would retroactively decide what every
historical value meant; a second column records the narrower fact and leaves
the first alone.

`entity_resolutions.assessment_decision` — an entirely vetoed candidate set
resolves to `no_match`, because a new entity is created either way, and the
assessment behind it was stored under the resolution's own decision. So the
strongest signal the matcher has — a date-of-birth conflict between two
footballers of one name — was durably indistinguishable from "nobody looked
close enough".

All three are NULL on historical rows, and the loaders fall back to the
previous behaviour when they are. NULL is the honest answer: for these rows the
distinction was never recorded, and inferring it from the shape of the old data
would be inventing the audit trail these columns exist to make truthful.

Revision ID: 71564f485fbd
Revises: be2f3409ebfe
Create Date: 2026-08-06 07:15:51.697844
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "71564f485fbd"
down_revision: str | None = "be2f3409ebfe"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

#: Named rather than left to the dialect. An unnamed constraint cannot be
#: dropped by name, so the downgrade would depend on a naming convention that
#: differs between SQLite and PostgreSQL — and a reverse migration that works on
#: one backend is a reverse migration nobody can rely on.
REVIEW_MENTION_FK = "fk_entity_review_items_mention_id"


def upgrade() -> None:
    with op.batch_alter_table("entity_resolutions", schema=None) as batch_op:
        batch_op.add_column(sa.Column("decided_by_principal", sa.String(length=128), nullable=True))
        batch_op.add_column(sa.Column("assessment_decision", sa.String(length=32), nullable=True))

    with op.batch_alter_table("entity_review_items", schema=None) as batch_op:
        batch_op.add_column(sa.Column("mention_id", sa.String(length=64), nullable=True))
        batch_op.create_index(
            batch_op.f("ix_entity_review_items_mention_id"), ["mention_id"], unique=False
        )
        batch_op.create_foreign_key(REVIEW_MENTION_FK, "entity_mentions", ["mention_id"], ["id"])


def downgrade() -> None:
    with op.batch_alter_table("entity_review_items", schema=None) as batch_op:
        batch_op.drop_constraint(REVIEW_MENTION_FK, type_="foreignkey")
        batch_op.drop_index(batch_op.f("ix_entity_review_items_mention_id"))
        batch_op.drop_column("mention_id")

    with op.batch_alter_table("entity_resolutions", schema=None) as batch_op:
        batch_op.drop_column("assessment_decision")
        batch_op.drop_column("decided_by_principal")
