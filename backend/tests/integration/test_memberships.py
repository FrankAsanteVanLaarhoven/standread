"""Plans, requests, and the line between asking and receiving.

The property this file exists to hold: **submitting a request changes nothing
about what a member may do.** A product where asking grants the thing asked for
is selling access on the honour system, and the separation is worth testing
directly rather than trusting that nobody will wire the two together later.

The rest is concurrency. Two submissions of one intention are one request, two
assignments of a tier produce one head, and both are settled by storage
constraints rather than by a check two callers can pass at once.
"""

from __future__ import annotations

import sqlite3
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime

import pytest
from sqlalchemy import create_engine
from sqlalchemy.exc import IntegrityError

from nqfin.customers import repositories as repo
from nqfin.customers.memberships import (
    CommercialState,
    MembershipTier,
    RequestMode,
    RequestStatus,
    RequestType,
    commercial_state,
    payload_digest,
    plan_catalogue,
)
from nqfin.customers.models import CustomerId

NOW = datetime(2026, 8, 5, 12, 0, tzinfo=UTC)


class TestTheCatalogue:
    def test_every_tier_is_on_offer(self):
        plans = plan_catalogue()

        assert [p.plan_id for p in plans] == [t.value for t in MembershipTier]

    def test_capabilities_come_from_the_same_mapping_the_engine_uses(self):
        """A second list here would be a second answer to "what does this tier
        include", and the two would drift."""
        from nqfin.customers.models import TIER_CAPABILITIES

        for plan in plan_catalogue():
            expected = sorted(c.value for c in TIER_CAPABILITIES[plan.tier])
            assert list(plan.capabilities) == expected

    def test_no_plan_invents_a_price(self):
        """Nothing has been priced. A plausible number is the one claim on this
        surface a reader would act on financially."""
        for plan in plan_catalogue():
            assert plan.price_display in {"Free", "Contact sales", "Not yet priced"}

    def test_enterprise_requires_a_conversation_rather_than_a_button(self):
        enterprise = next(p for p in plan_catalogue() if p.tier is MembershipTier.ENTERPRISE)

        assert enterprise.request_mode is RequestMode.CONTACT_SALES

    def test_the_plan_a_member_is_on_reads_as_current(self):
        free = next(p for p in plan_catalogue() if p.tier is MembershipTier.FREE)

        state = commercial_state(free, current=MembershipTier.FREE, pending=frozenset())

        assert state is CommercialState.CURRENT

    def test_being_on_a_plan_outranks_having_asked_for_it(self):
        """Otherwise a member who requested an upgrade and received it would
        still be told their request is outstanding."""
        professional = next(p for p in plan_catalogue() if p.tier is MembershipTier.PROFESSIONAL)

        state = commercial_state(
            professional,
            current=MembershipTier.PROFESSIONAL,
            pending=frozenset({MembershipTier.PROFESSIONAL}),
        )

        assert state is CommercialState.CURRENT

    def test_an_outstanding_request_is_reported_as_submitted(self):
        professional = next(p for p in plan_catalogue() if p.tier is MembershipTier.PROFESSIONAL)

        state = commercial_state(
            professional,
            current=MembershipTier.FREE,
            pending=frozenset({MembershipTier.PROFESSIONAL}),
        )

        assert state is CommercialState.REQUEST_SUBMITTED


class TestTheIdempotencyDigest:
    def test_the_same_intention_digests_the_same(self):
        common = {
            "request_type": RequestType.UPGRADE,
            "requested_tier": MembershipTier.PROFESSIONAL,
            "reason": "newsroom work",
            "organisation_name": None,
            "contact_context": None,
        }

        assert payload_digest(**common) == payload_digest(**common)

    def test_a_different_reason_is_a_different_request(self):
        """Returning the original for a changed payload would silently discard
        what the caller just said."""
        base = {
            "request_type": RequestType.UPGRADE,
            "requested_tier": MembershipTier.PROFESSIONAL,
            "organisation_name": None,
            "contact_context": None,
        }

        assert payload_digest(**base, reason="a") != payload_digest(**base, reason="b")

    def test_a_different_tier_is_a_different_request(self):
        base = {
            "request_type": RequestType.UPGRADE,
            "reason": None,
            "organisation_name": None,
            "contact_context": None,
        }

        assert payload_digest(**base, requested_tier=MembershipTier.PROFESSIONAL) != payload_digest(
            **base, requested_tier=MembershipTier.ENTERPRISE
        )


@pytest.fixture
def engine(tmp_path):
    """A store with one account in it.

    Built from the metadata rather than by running migrations: this file tests
    repository behaviour against the schema, and that the migration produces
    that schema is a different question, checked by the upgrade/downgrade round
    trip in CI.
    """
    from nqfin.persistence.tables import metadata

    url = f"sqlite:///{tmp_path / 'm.db'}"
    engine = create_engine(url)
    metadata.create_all(engine)

    connection = sqlite3.connect(tmp_path / "m.db")
    connection.execute(
        "insert into customer_accounts (id, email, display_name, organisation_id, created_at)"
        " values ('cus_1','m@example.invalid','M',NULL,?)",
        (NOW.isoformat(sep=" "),),
    )
    connection.commit()
    connection.close()

    return engine


CUSTOMER = CustomerId("cus_1")


class TestTheSubscriptionChain:
    def test_a_new_account_has_no_head_and_reads_as_free(self, engine):
        with engine.connect() as conn:
            assert repo.head_subscription(conn, CUSTOMER) is None

    def test_assignments_extend_the_chain_rather_than_replacing_it(self, engine):
        """Insert-only. "What tier were they on when this decision was made"
        has to survive a downgrade."""
        for tier in (MembershipTier.PROFESSIONAL, MembershipTier.ENTERPRISE, MembershipTier.FREE):
            with engine.begin() as conn:
                repo.assign_tier(
                    conn,
                    customer_id=CUSTOMER,
                    tier=tier,
                    assigned_by="test",
                    reason="sequence",
                    at=NOW,
                )

        with engine.connect() as conn:
            history = repo.subscription_history(conn, CUSTOMER)
            head = repo.head_subscription(conn, CUSTOMER)

        assert [row.tier for row in history] == ["professional", "enterprise", "free"]
        assert [row.sequence for row in history] == [0, 1, 2]
        # Downgrading to Free did not erase that Enterprise was once held.
        assert head.tier == "free"

    def test_every_assignment_records_who_and_why(self, engine):
        """An unexplained tier change is one nobody can review later, and this
        table is the audit trail."""
        with engine.begin() as conn:
            repo.assign_tier(
                conn,
                customer_id=CUSTOMER,
                tier=MembershipTier.PROFESSIONAL,
                assigned_by="operator-a",
                reason="approved access request mrq_1",
                at=NOW,
            )

        with engine.connect() as conn:
            head = repo.head_subscription(conn, CUSTOMER)

        assert head.assigned_by == "operator-a"
        assert head.assignment_reason == "approved access request mrq_1"

    def test_two_assignments_at_one_sequence_cannot_both_exist(self, engine):
        """The storage constraint, directly. This is what makes "exactly one
        head" true under concurrency rather than merely usual."""
        with engine.begin() as conn:
            repo.assign_tier(
                conn,
                customer_id=CUSTOMER,
                tier=MembershipTier.PROFESSIONAL,
                assigned_by="a",
                reason="first",
                at=NOW,
            )

        # Force the collision the way two racing readers would produce it.
        from sqlalchemy import insert

        from nqfin.customers.tables import membership_subscriptions_table

        with pytest.raises(IntegrityError), engine.begin() as conn:
            conn.execute(
                insert(membership_subscriptions_table),
                {
                    "id": "sub_clash",
                    "customer_id": CUSTOMER,
                    "tier": "enterprise",
                    "organisation_id": None,
                    "started_at": NOW,
                    "expires_at": None,
                    "sequence": 0,
                    "assigned_by": "b",
                    "assignment_reason": "same sequence",
                },
            )

    def test_concurrent_assignments_leave_exactly_one_head(self, engine):
        """Several operators at once. However many lose, the chain stays a
        chain."""

        def assign(tier: MembershipTier) -> bool:
            try:
                with engine.begin() as conn:
                    repo.assign_tier(
                        conn,
                        customer_id=CUSTOMER,
                        tier=tier,
                        assigned_by="racer",
                        reason="concurrent",
                        at=NOW,
                    )
                return True
            except (IntegrityError, sqlite3.OperationalError):
                return False

        tiers = [MembershipTier.PROFESSIONAL, MembershipTier.ENTERPRISE, MembershipTier.FAN_PREMIUM]
        with ThreadPoolExecutor(max_workers=3) as pool:
            list(pool.map(assign, tiers))

        with engine.connect() as conn:
            history = repo.subscription_history(conn, CUSTOMER)

        sequences = [row.sequence for row in history]
        assert len(sequences) == len(set(sequences)), "two rows shared a sequence"
        assert sequences == sorted(sequences)


class TestAccessRequestsChangeNothing:
    def test_a_request_does_not_touch_the_subscription_chain(self, engine):
        """The property this whole module exists to hold."""
        with engine.begin() as conn:
            repo.append_access_request(
                conn,
                request_id="mrq_1",
                customer_id=CUSTOMER,
                request_type=RequestType.PROFESSIONAL_ACCESS.value,
                current_tier="free",
                requested_tier="professional",
                status=RequestStatus.SUBMITTED.value,
                reason="newsroom",
                organisation_name=None,
                contact_context=None,
                idempotency_key="k1",
                digest="d1",
                at=NOW,
            )

        with engine.connect() as conn:
            assert repo.head_subscription(conn, CUSTOMER) is None
            assert len(repo.access_requests(conn, CUSTOMER)) == 1

    def test_one_key_admits_one_request(self, engine):
        def submit() -> bool:
            try:
                with engine.begin() as conn:
                    repo.append_access_request(
                        conn,
                        request_id=f"mrq_{id(object())}",
                        customer_id=CUSTOMER,
                        request_type=RequestType.UPGRADE.value,
                        current_tier="free",
                        requested_tier="professional",
                        status=RequestStatus.SUBMITTED.value,
                        reason=None,
                        organisation_name=None,
                        contact_context=None,
                        idempotency_key="same-key",
                        digest="same-digest",
                        at=NOW,
                    )
                return True
            except (IntegrityError, sqlite3.OperationalError):
                return False

        with ThreadPoolExecutor(max_workers=4) as pool:
            results = list(pool.map(lambda _: submit(), range(4)))

        with engine.connect() as conn:
            rows = repo.access_requests(conn, CUSTOMER)

        assert sum(results) == 1, "more than one submission was accepted"
        assert len(rows) == 1

    def test_a_different_key_is_a_different_request(self, engine):
        for key in ("k1", "k2"):
            with engine.begin() as conn:
                repo.append_access_request(
                    conn,
                    request_id=f"mrq_{key}",
                    customer_id=CUSTOMER,
                    request_type=RequestType.UPGRADE.value,
                    current_tier="free",
                    requested_tier="professional",
                    status=RequestStatus.SUBMITTED.value,
                    reason=None,
                    organisation_name=None,
                    contact_context=None,
                    idempotency_key=key,
                    digest="d",
                    at=NOW,
                )

        with engine.connect() as conn:
            assert len(repo.access_requests(conn, CUSTOMER)) == 2
