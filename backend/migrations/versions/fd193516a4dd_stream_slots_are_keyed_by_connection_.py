"""stream slots are keyed by connection and bounded by index

Two corrections to `active_stream_sessions`, which `f60c157b090a` created one
revision ago.

**`entitlement_id` becomes `connection_id`.** A slot drawn against a customer's
broadcaster link was keyed on the provider-entitlement row. That row is
insert-only and `append_entitlement` mints a new identifier on every refresh,
with `live_connections` reading the latest — so every slot a member held would
stop counting against their grant the moment they pressed refresh, and their
concurrent-stream capacity would double. The connection is what survives a
refresh, so the connection is what the grant is. The column now says what it
holds.

**`slot_index` is added.** Capacity was going to be enforced by counting free
slots and then inserting one, which loses the race it exists to win: two tiles
opening *different* fixtures both count one stream free, both insert, and a
four-stream licence plays five. `uq_active_stream_sessions_live` does not catch
that — it only refuses a second slot for the same tile. Each slot now carries an
index below its grant's capacity, unique among that grant's unrevoked slots, so
the last free index is contested where exactly one writer can win.

The new unique index is over `coalesce(connection_id, licence_id)` rather than
over both columns. Exactly one of the two is NULL by the check constraint, NULLs
do not compare equal inside a unique index on PostgreSQL, and indexing both
would have treated every licence-held slot as distinct from every other — the
constraint would have permitted precisely the duplicates it was added to refuse.

**The table is recreated rather than altered, and that is lossless here.** No
production writer for `active_stream_sessions` exists at this revision: nothing
under `src/nqfin/api/`, `src/nqfin/admin/` or any worker inserts a row, which is
the reachability status the engineering contract records for it. Any deployment
holding this table therefore holds it empty. Recreating is stated rather than
assumed, because a rewrite that silently discarded live leases would end streams
somebody had paid for.

Revision ID: fd193516a4dd
Revises: f60c157b090a
Create Date: 2026-08-08 12:14:03.117402
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

import nqfin.persistence.tables

revision: str = "fd193516a4dd"
down_revision: str | None = "f60c157b090a"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

#: Every column but the grant key and the index, which are what this revision
#: changes. Shared by both directions so they cannot drift apart — a downgrade
#: that restores a subtly different table is a downgrade that has not reversed.
_COMMON = (
    ("id", sa.String(length=64), False),
    ("customer_id", sa.String(length=64), False),
    ("licence_id", sa.String(length=64), True),
    ("provider_id", sa.String(length=64), True),
    ("device_id", sa.String(length=128), True),
    ("content_id", sa.String(length=128), False),
    ("rights_decision_id", sa.String(length=64), False),
)

_TIMESTAMPS = (
    ("started_at", False),
    ("lease_expires_at", False),
    ("revoked_at", True),
)


def _columns(grant_column: str) -> list[sa.Column]:
    columns = [sa.Column("id", sa.String(length=64), nullable=False)]
    columns.append(sa.Column("customer_id", sa.String(length=64), nullable=False))
    columns.append(sa.Column(grant_column, sa.String(length=64), nullable=True))
    columns += [
        sa.Column(name, type_, nullable=nullable)
        for name, type_, nullable in _COMMON
        if name not in {"id", "customer_id"}
    ]
    columns += [
        sa.Column(name, nqfin.persistence.tables.UtcDateTime(), nullable=nullable)
        for name, nullable in _TIMESTAMPS
    ]
    return columns


def _create(grant_column: str, *, with_slot_index: bool) -> None:
    columns = _columns(grant_column)
    if with_slot_index:
        columns.append(sa.Column("slot_index", sa.Integer(), nullable=False))

    constraints: list[sa.schema.SchemaItem] = [
        sa.ForeignKeyConstraint(["customer_id"], ["customer_accounts.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.CheckConstraint(
            f"({grant_column} IS NULL) <> (licence_id IS NULL)",
            name="ck_active_stream_sessions_one_grant",
        ),
    ]
    if with_slot_index:
        constraints.append(
            sa.CheckConstraint("slot_index >= 0", name="ck_active_stream_sessions_slot_index")
        )

    op.create_table("active_stream_sessions", *columns, *constraints)

    with op.batch_alter_table("active_stream_sessions", schema=None) as batch_op:
        for column in ("customer_id", grant_column, "licence_id", "provider_id", "device_id"):
            batch_op.create_index(batch_op.f(f"ix_active_stream_sessions_{column}"), [column])
        batch_op.create_index(
            batch_op.f("ix_active_stream_sessions_lease_expires_at"), ["lease_expires_at"]
        )
        batch_op.create_index(batch_op.f("ix_active_stream_sessions_revoked_at"), ["revoked_at"])
        # One live slot per customer, device and content: a retried start must
        # not consume a second slot for the same tile.
        batch_op.create_index(
            "uq_active_stream_sessions_live",
            ["customer_id", "device_id", "content_id"],
            unique=True,
            sqlite_where=sa.text("revoked_at IS NULL"),
            postgresql_where=sa.text("revoked_at IS NULL"),
        )

    if with_slot_index:
        # Outside batch mode: the key is an expression, not a column list.
        op.create_index(
            "uq_active_stream_sessions_slot",
            "active_stream_sessions",
            [
                sa.text("customer_id"),
                sa.text(f"coalesce({grant_column}, licence_id)"),
                sa.text("slot_index"),
            ],
            unique=True,
            sqlite_where=sa.text("revoked_at IS NULL"),
            postgresql_where=sa.text("revoked_at IS NULL"),
        )


def upgrade() -> None:
    op.drop_table("active_stream_sessions")
    _create("connection_id", with_slot_index=True)


def downgrade() -> None:
    op.drop_table("active_stream_sessions")
    _create("entitlement_id", with_slot_index=False)
