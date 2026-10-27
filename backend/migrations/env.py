"""Alembic environment.

``target_metadata`` points at the single source of truth in
:mod:`nqfin.persistence.tables`, so autogenerate diffs against the real schema
and a drifted migration shows up as a diff rather than a production surprise.
"""

from __future__ import annotations

import os

from alembic import context
from sqlalchemy import engine_from_config, pool

# Both table modules are imported for their side effect: a `Table` attaches to
# the shared metadata when its module is executed, so a module nobody imports is
# a set of tables autogenerate cannot see. That failure is silent — it produces
# an empty migration rather than an error — which is why the import is here and
# annotated rather than left to look accidental.
import nqfin.customers.tables  # noqa: F401
from nqfin.persistence.tables import metadata

config = context.config

if url := os.environ.get("NQFIN_DATABASE_URL"):
    config.set_main_option("sqlalchemy.url", url)

target_metadata = metadata


def run_migrations_offline() -> None:
    context.configure(
        url=config.get_main_option("sqlalchemy.url"),
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        compare_type=True,
    )
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    connectable = engine_from_config(
        config.get_section(config.config_ini_section, {}),
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )
    with connectable.connect() as connection:
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            compare_type=True,
            render_as_batch=True,
        )
        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
