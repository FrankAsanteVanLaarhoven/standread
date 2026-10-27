"""Operator commands: bootstrap the first administrator, prune expired promises.

``bootstrap`` prints the plaintext key once. That is the only moment it exists
outside the operator's hands: it is not stored, not audited, not logged, and
cannot be recovered. Saying so in the output is part of the contract.
"""

from __future__ import annotations

import argparse
import json
import sys
from collections.abc import Sequence
from datetime import UTC, datetime

from sqlalchemy import Engine, create_engine

from nqfin.admin.bootstrap import BootstrapRefusedError, BootstrapResult, bootstrap_admin
from nqfin.customers.models import MembershipTier
from nqfin.persistence.idempotency_pruning import DEFAULT_BATCH, prune_until_clear

#: Where the CLI and the server both look, so a bootstrap cannot land in one
#: store while the API serves from another.
DATABASE_URL_ENV = "NQFIN_DATABASE_URL"


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="nqfin", description="NQ-FIN operator commands.")
    sub = parser.add_subparsers(dest="group", required=True)
    admin = sub.add_parser("admin", help="Administrative commands.")
    admin_sub = admin.add_subparsers(dest="command", required=True)

    boot = admin_sub.add_parser(
        "bootstrap",
        help="Create the first administrator and issue its API key. Runs once.",
    )
    boot.add_argument("--principal-id", default="svc:admin")
    boot.add_argument("--display-name", default="NQ-FIN Administrator")
    boot.add_argument("--database-url", default=None)
    boot.add_argument("--output", choices=("text", "json"), default="text")
    boot.add_argument("--expires-at", default=None, help="ISO timestamp; omit for no expiry.")

    prune = admin_sub.add_parser(
        "prune-idempotency",
        help="Remove idempotency records past their expiry. Safe to run beside live traffic.",
    )
    prune.add_argument("--database-url", default=None)
    prune.add_argument(
        "--batch",
        type=int,
        default=DEFAULT_BATCH,
        help=(
            "Rows per transaction. Bounded on purpose: an unbounded delete takes a lock "
            "proportional to how long since anyone ran it, so the first run is the worst."
        ),
    )
    prune.add_argument(
        "--max-batches",
        type=int,
        default=100,
        help="Backstop. A sweep that never returns is worse than one that leaves work.",
    )
    prune.add_argument("--output", choices=("text", "json"), default="text")

    # Tier assignment is a command, not a route, and that is the security
    # design. A customer cannot call it because there is nothing to call: no
    # HTTP surface reaches this code, so "the customer must not be able to
    # upgrade themselves" is a property of the shape rather than of a
    # permission check somebody could get wrong.
    #
    # Self-service upgrade needs billing or an approval workflow. Until one
    # exists, an operator does this deliberately and the reason is recorded.
    tier = admin_sub.add_parser(
        "assign-tier",
        help="Assign a membership tier to a customer. Appends to their subscription chain.",
    )
    tier.add_argument("--database-url", default=None)
    tier.add_argument("--customer-id", required=True)
    tier.add_argument(
        "--tier",
        required=True,
        choices=tuple(t.value for t in MembershipTier),
        help="The tier to put in force.",
    )
    tier.add_argument(
        "--reason",
        required=True,
        help=(
            "Why. Required, because an unexplained tier change is one nobody can "
            "review later and this table is the audit trail."
        ),
    )
    tier.add_argument("--assigned-by", default="admin-cli")
    tier.add_argument("--output", choices=("text", "json"), default="text")
    return parser


def _assign_tier(engine: Engine, args: argparse.Namespace) -> int:
    """Append a new head to a customer's subscription chain.

    Concurrency is settled by the uniqueness constraint on
    (customer_id, sequence): two operators assigning at once both read head `n`
    and both try to write `n + 1`, and one loses at the storage tier. Reporting
    that as a conflict is correct — the loser's intent was formed against a tier
    that is no longer current.
    """
    from sqlalchemy.exc import IntegrityError

    from nqfin.customers import repositories as repo
    from nqfin.customers.models import CustomerId
    from nqfin.customers.models import MembershipTier as Tier

    now = datetime.now(UTC)
    try:
        with engine.begin() as conn:
            subscription_id = repo.assign_tier(
                conn,
                customer_id=CustomerId(args.customer_id),
                tier=Tier(args.tier),
                assigned_by=args.assigned_by,
                reason=args.reason,
                at=now,
            )
    except IntegrityError:
        print(
            "CONFLICT: another assignment for this customer committed first. "
            "Re-read the current tier and decide again.",
            file=sys.stderr,
        )
        return 3

    if args.output == "json":
        print(
            json.dumps(
                {
                    "subscription_id": subscription_id,
                    "customer_id": args.customer_id,
                    "tier": args.tier,
                    "assigned_at": now.isoformat(),
                },
                indent=2,
            )
        )
    else:
        print(f"Assigned {args.tier} to {args.customer_id} (subscription {subscription_id}).")
    return 0


def _render(result: BootstrapResult, output: str) -> str:
    if output == "json":
        # Only what the operator needs. No verifier material, no row ids, no
        # storage metadata - a JSON payload gets piped into places a human
        # never reads.
        return json.dumps(
            {
                "principal_id": result.principal_id,
                "api_key": result.api_key,
                "shown_once": True,
            },
            indent=2,
        )
    return (
        "Bootstrap complete.\n"
        f"Principal: {result.principal_id}\n"
        f"API key: {result.api_key}\n"
        "This key will not be shown again."
    )


def _prune(engine: Engine, args: argparse.Namespace) -> int:
    """Report what was removed rather than logging it.

    An idempotency record is a promise with a stated expiry, not a recorded
    fact: once past `expires_at` it asserts nothing, and a retry of that key was
    never entitled to the stored response. The claim, mentions, assertions and
    audit row it once pointed at are untouched.
    """
    try:
        report = prune_until_clear(
            engine,
            now=datetime.now(UTC),
            batch=args.batch,
            max_batches=args.max_batches,
        )
    except ValueError as error:
        print(f"INVALID_CONFIGURATION: {error}", file=sys.stderr)
        return 2

    if args.output == "json":
        print(
            json.dumps(
                {
                    "removed": report.removed,
                    "remaining_expired": report.remaining_expired,
                    "more_to_do": report.more_to_do,
                    "scanned_at": report.scanned_at.isoformat(),
                },
                indent=2,
            )
        )
    else:
        print(f"Removed {report.removed} expired idempotency record(s).")
        if report.more_to_do:
            print(
                f"{report.remaining_expired} still expired; the batch cap was reached. "
                "Run again, or raise --max-batches."
            )
    return 0


def main(argv: Sequence[str] | None = None) -> int:
    import os

    args = _parser().parse_args(list(argv) if argv is not None else None)
    url = args.database_url or os.environ.get(DATABASE_URL_ENV)
    if not url:
        print(
            "INVALID_CONFIGURATION: pass --database-url or set " + DATABASE_URL_ENV,
            file=sys.stderr,
        )
        return 2

    engine = create_engine(url)

    # Dispatch before touching any command-specific argument. Reading
    # `args.expires_at` up here crashed every subcommand that does not declare
    # it — which was all of them except `bootstrap`, so `prune-idempotency` had
    # never once run from the command line. The pruning logic was tested; the
    # entry point that reaches it was not.
    if args.command == "prune-idempotency":
        return _prune(engine, args)

    if args.command == "assign-tier":
        return _assign_tier(engine, args)

    expires_at = None
    if args.expires_at:
        try:
            expires_at = datetime.fromisoformat(args.expires_at)
        except ValueError:
            print("INVALID_CONFIGURATION: --expires-at must be an ISO timestamp", file=sys.stderr)
            return 2

    try:
        with engine.begin() as conn:
            result = bootstrap_admin(
                conn,
                principal_id=args.principal_id,
                display_name=args.display_name,
                now=datetime.now(UTC),
                expires_at=expires_at,
            )
    except BootstrapRefusedError as refused:
        # The code first, so a script can branch on it without parsing prose.
        print(f"{refused.code.value}: {refused}", file=sys.stderr)
        return 1
    except Exception as error:
        print(f"BOOTSTRAP_ROLLED_BACK: {type(error).__name__}", file=sys.stderr)
        return 1

    print(_render(result, args.output))
    return 0


if __name__ == "__main__":  # pragma: no cover - entry point
    raise SystemExit(main())
