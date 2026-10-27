"""The administrative commands, invoked the way an operator invokes them.

Written because a command whose *logic* is tested and whose *entry point* is not
can be completely broken while the suite stays green. `prune-idempotency` was:
`main()` read an argument only `bootstrap` declares, so every other subcommand
raised `AttributeError` before reaching any of the tested code. The pruning
functions had coverage; the command nobody could run did not.

So each test here goes through `main(argv)` — argument parsing, dispatch and
all — rather than calling the function underneath.
"""

from __future__ import annotations

import json
import sqlite3
from datetime import UTC, datetime

import pytest
from sqlalchemy import create_engine

from nqfin.admin.cli import main
from nqfin.customers import repositories as repo
from nqfin.customers.models import CustomerId, MembershipTier
from nqfin.persistence.tables import metadata

NOW = datetime(2026, 8, 5, 12, 0, tzinfo=UTC)
CUSTOMER = CustomerId("cus_cli")


@pytest.fixture
def store(tmp_path):
    path = tmp_path / "cli.db"
    url = f"sqlite:///{path}"
    metadata.create_all(create_engine(url))

    connection = sqlite3.connect(path)
    connection.execute(
        "insert into customer_accounts (id, email, display_name, organisation_id, created_at)"
        " values (?,?,?,NULL,?)",
        (CUSTOMER, "cli@example.invalid", "CLI", NOW.isoformat(sep=" ")),
    )
    connection.commit()
    connection.close()
    return url


class TestEverySubcommandIsReachable:
    """The regression that motivated this file.

    Each of these would have failed with `AttributeError: 'Namespace' object has
    no attribute 'expires_at'` before the dispatch order was fixed.
    """

    def test_prune_idempotency_runs(self, store, capsys):
        assert main(["admin", "prune-idempotency", "--database-url", store]) == 0
        assert "idempotency record" in capsys.readouterr().out

    def test_assign_tier_runs(self, store, capsys):
        code = main(
            [
                "admin",
                "assign-tier",
                "--database-url",
                store,
                "--customer-id",
                CUSTOMER,
                "--tier",
                "professional",
                "--reason",
                "reachability",
            ]
        )

        assert code == 0
        assert "professional" in capsys.readouterr().out


class TestAssigningATier:
    def test_the_assignment_reaches_the_chain(self, store):
        main(
            [
                "admin",
                "assign-tier",
                "--database-url",
                store,
                "--customer-id",
                CUSTOMER,
                "--tier",
                "enterprise",
                "--reason",
                "signed agreement",
            ]
        )

        with create_engine(store).connect() as conn:
            head = repo.head_subscription(conn, CUSTOMER)

        assert head.tier == MembershipTier.ENTERPRISE.value
        assert head.sequence == 0

    def test_a_reason_is_required(self, store):
        """An unexplained tier change is one nobody can review later."""
        with pytest.raises(SystemExit):
            main(
                [
                    "admin",
                    "assign-tier",
                    "--database-url",
                    store,
                    "--customer-id",
                    CUSTOMER,
                    "--tier",
                    "professional",
                ]
            )

    def test_an_unknown_tier_is_refused_before_anything_is_written(self, store):
        with pytest.raises(SystemExit):
            main(
                [
                    "admin",
                    "assign-tier",
                    "--database-url",
                    store,
                    "--customer-id",
                    CUSTOMER,
                    "--tier",
                    "platinum",
                    "--reason",
                    "invented",
                ]
            )

        with create_engine(store).connect() as conn:
            assert repo.head_subscription(conn, CUSTOMER) is None

    def test_who_assigned_it_is_recorded(self, store):
        main(
            [
                "admin",
                "assign-tier",
                "--database-url",
                store,
                "--customer-id",
                CUSTOMER,
                "--tier",
                "professional",
                "--reason",
                "approved mrq_9",
                "--assigned-by",
                "operator-jo",
            ]
        )

        with create_engine(store).connect() as conn:
            head = repo.head_subscription(conn, CUSTOMER)

        assert head.assigned_by == "operator-jo"
        assert head.assignment_reason == "approved mrq_9"

    def test_repeated_assignments_extend_the_chain(self, store):
        for tier in ("professional", "enterprise", "free"):
            main(
                [
                    "admin",
                    "assign-tier",
                    "--database-url",
                    store,
                    "--customer-id",
                    CUSTOMER,
                    "--tier",
                    tier,
                    "--reason",
                    f"to {tier}",
                ]
            )

        with create_engine(store).connect() as conn:
            history = repo.subscription_history(conn, CUSTOMER)

        assert [row.tier for row in history] == ["professional", "enterprise", "free"]
        # The downgrade did not erase what came before it.
        assert history[1].tier == "enterprise"

    def test_json_output_carries_the_subscription_it_wrote(self, store, capsys):
        main(
            [
                "admin",
                "assign-tier",
                "--database-url",
                store,
                "--customer-id",
                CUSTOMER,
                "--tier",
                "professional",
                "--reason",
                "audit",
                "--output",
                "json",
            ]
        )

        payload = json.loads(capsys.readouterr().out)
        assert payload["subscription_id"].startswith("sub_")
        assert payload["tier"] == "professional"


class TestThereIsNoCustomerPath:
    def test_no_http_route_can_assign_a_tier(self):
        """The security design, asserted structurally.

        A customer cannot upgrade themselves because there is nothing to call —
        no route reaches this code. Self-service needs billing or an approval
        workflow, and until one exists an operator does it deliberately.
        """
        from nqfin.api.routers import customers as router_module

        source = router_module.__file__
        with open(source, encoding="utf-8") as handle:
            text = handle.read()

        assert "assign_tier" not in text
        assert "append_subscription" not in text
