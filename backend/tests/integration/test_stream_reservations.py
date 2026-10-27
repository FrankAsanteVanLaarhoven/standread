"""Playback capacity, counted from storage rather than from the caller.

The defect this closes was live on every request the API served.
`RightsRequest.active_device_count` defaults to `0` and the production route
never set it, so `count >= max_concurrent_devices` evaluated `0 >= n` and both
the device and the seat limit were dead. A gate reading a request field nobody
populates is the same class of defect as a column no writer fills — the third
found this way.

It also adds the dimension the model could not express. `multiview` is a
boolean: it answers whether a member may use multiview at all, not how many
tiles may play. A twenty-tile workspace asking `MULTIVIEW` once per tile
receives the same answer twenty times, so every tile plays or none does.
"""

from __future__ import annotations

import threading
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import Engine, create_engine, event, insert

from nqfin.customers.models import GrantUsage, NqfinContentEntitlement, ProviderEntitlement
from nqfin.customers.reservations import (
    active_slots,
    concurrency_for,
    expired_or_revoked,
    release,
    reserve,
)
from nqfin.customers.tables import active_stream_sessions_table, customer_accounts_table
from nqfin.persistence.store import create_schema

NOW = datetime(2026, 8, 8, 20, 0, tzinfo=UTC)
CUSTOMER = "cus_capacity"
CONNECTION = "con_alpha"
_OPENED: list[Engine] = []


@pytest.fixture(autouse=True)
def _dispose():
    yield
    while _OPENED:
        _OPENED.pop().dispose()


def _engine(url: str) -> Engine:
    engine = create_engine(url)
    _OPENED.append(engine)

    @event.listens_for(engine, "connect")
    def _fk(dbapi_connection, _record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    return engine


@pytest.fixture
def store(tmp_path):
    engine = _engine(f"sqlite+pysqlite:///{tmp_path / 'cap.db'}")
    create_schema(engine)
    with engine.begin() as conn:
        conn.execute(
            insert(customer_accounts_table),
            {
                "id": CUSTOMER,
                "email": "member@example.test",
                "display_name": "A Member",
                "organisation_id": None,
                "created_at": NOW,
            },
        )
    return engine


def _hold(
    conn,
    *,
    content: str,
    device: str | None = "dev_1",
    connection: str | None = CONNECTION,
    licence: str | None = None,
    index: int = 0,
    lease: timedelta = timedelta(minutes=2),
    started: datetime = NOW,
) -> str:
    slot = f"slot_{content}_{device}"
    conn.execute(
        insert(active_stream_sessions_table),
        {
            "id": slot,
            "customer_id": CUSTOMER,
            "connection_id": connection,
            "licence_id": licence,
            "provider_id": "prv_alpha",
            "device_id": device,
            "content_id": content,
            "slot_index": index,
            "rights_decision_id": "dec_1",
            "started_at": started,
            "lease_expires_at": started + lease,
            "revoked_at": None,
        },
    )
    return slot


class TestCapacityFailsClosed:
    """`None` means no stream grant can be inferred — never "unlimited"."""

    def _entitlement(self, **overrides: object) -> ProviderEntitlement:
        return ProviderEntitlement(
            provider_id="prv_alpha",  # type: ignore[arg-type]
            competitions=frozenset({"cmp_league"}),
            territories=frozenset({"GB"}),
            **overrides,  # type: ignore[arg-type]
        )

    def test_a_grant_without_multiview_permits_exactly_one(self):
        """Whatever the number says. A capacity beside a false `multiview` is a
        number that never applies."""
        assert self._entitlement(max_concurrent_streams=8).stream_capacity() == 1

    def test_multiview_with_no_stated_capacity_adds_nothing(self):
        """The provider granted the feature and stated no capacity, which is
        not the same as granting capacity. Reading absence as permission is how
        a twenty-tile grid claims a licence nobody holds.

        One rather than zero, and the difference is the point. This assertion
        read `== 0` while nothing consumed the value. The moment a stream gate
        did, zero meant that setting `multiview` on a grant that licenses
        `live_view` *removed* the member's video — a permission taking a
        capability away, which fails safe without being right. One grants
        nothing multiview did not state and still honours what the same grant
        plainly says.
        """
        assert self._entitlement(multiview=True).stream_capacity() == 1
        assert self._entitlement(multiview=True, live_view=True).stream_capacity() == 1

    def test_a_twenty_tile_grid_on_an_unstated_capacity_gets_one_tile(self):
        """What the correction above actually costs an over-eager workspace:
        nineteen refusals, not twenty. Absence still never reads as unlimited."""
        assert self._entitlement(multiview=True, live_view=True).stream_capacity() < 20

    def test_a_stated_capacity_is_honoured(self):
        """Positive control: without it the two checks above pass against a
        build that refuses everything, which is not a capacity model."""
        assert self._entitlement(multiview=True, max_concurrent_streams=4).stream_capacity() == 4

    def test_the_same_rule_governs_an_nqfin_licence(self):
        licence = NqfinContentEntitlement(
            id="lic_1",  # type: ignore[arg-type]
            kind="editorial",
            competitions=frozenset({"cmp_league"}),
            territories=frozenset({"GB"}),
            multiview=True,
        )

        assert licence.stream_capacity() == 1
        assert (
            NqfinContentEntitlement(
                id="lic_2",  # type: ignore[arg-type]
                kind="editorial",
                competitions=frozenset({"cmp_league"}),
                territories=frozenset({"GB"}),
                multiview=True,
                max_concurrent_streams=6,
            ).stream_capacity()
            == 6
        )


class TestTheCountComesFromStorage:
    def test_no_slots_means_none_in_use(self, store):
        with store.connect() as conn:
            assert concurrency_for(
                conn, customer_id=CUSTOMER, connection_id=CONNECTION, now=NOW
            ) == GrantUsage(devices=0, streams=0)

    def test_each_live_slot_is_counted(self, store):
        with store.begin() as conn:
            _hold(conn, content="fix_1", index=0)
            _hold(conn, content="fix_2", index=1)
            _hold(conn, content="fix_3", device="dev_2", index=2)

        with store.connect() as conn:
            used = concurrency_for(conn, customer_id=CUSTOMER, connection_id=CONNECTION, now=NOW)

        # Three streams across two devices — the distinction the old model
        # could not draw, and the reason a device limit governs nothing here.
        assert used == GrantUsage(devices=2, streams=3)

    def test_an_expired_lease_stops_counting_with_nothing_having_run(self, store):
        """No reaper, no heartbeat table. A client that crashes stops holding
        capacity because its lease simply stops satisfying the predicate."""
        with store.begin() as conn:
            _hold(conn, content="fix_1", lease=timedelta(minutes=2))

        later = NOW + timedelta(minutes=5)
        with store.connect() as conn:
            assert (
                concurrency_for(
                    conn, customer_id=CUSTOMER, connection_id=CONNECTION, now=later
                ).streams
                == 0
            )
            # Still on the record — expiry is a predicate, not a delete.
            assert expired_or_revoked(conn, customer_id=CUSTOMER, now=later) == 1

    def test_releasing_a_slot_frees_it_immediately(self, store):
        with store.begin() as conn:
            slot = _hold(conn, content="fix_1")
        with store.begin() as conn:
            release(conn, customer_id=CUSTOMER, slot_id=slot, now=NOW)

        with store.connect() as conn:
            assert (
                concurrency_for(
                    conn, customer_id=CUSTOMER, connection_id=CONNECTION, now=NOW
                ).streams
                == 0
            )

    def test_a_release_is_a_stamp_rather_than_a_delete(self, store):
        """How long a stream was held, and under which decision, is operational
        evidence — the same reasoning that keeps a worked review item."""
        with store.begin() as conn:
            slot = _hold(conn, content="fix_1")
        with store.begin() as conn:
            release(conn, customer_id=CUSTOMER, slot_id=slot, now=NOW)

        with store.connect() as conn:
            row = conn.execute(active_stream_sessions_table.select()).mappings().one()

        assert row["revoked_at"] is not None
        assert row["rights_decision_id"] == "dec_1"

    def test_one_grant_never_consumes_another_grant_s_capacity(self, store):
        """Counting a broadcaster entitlement and NQ-FIN's own licence together
        would enforce a limit neither provider agreed to."""
        with store.begin() as conn:
            _hold(conn, content="fix_1")
            _hold(conn, content="fix_2", connection=None, licence="lic_1", device="dev_2")

        with store.connect() as conn:
            assert (
                concurrency_for(
                    conn, customer_id=CUSTOMER, connection_id=CONNECTION, now=NOW
                ).streams
                == 1
            )
            assert (
                concurrency_for(conn, customer_id=CUSTOMER, licence_id="lic_1", now=NOW).streams
                == 1
            )
            assert active_slots(conn, customer_id=CUSTOMER, now=NOW) == 2

    def test_counting_against_both_or_neither_grant_is_refused(self, store):
        with store.connect() as conn:
            for kwargs in ({}, {"connection_id": CONNECTION, "licence_id": "lic_1"}):
                with pytest.raises(ValueError, match="exactly one grant"):
                    concurrency_for(conn, customer_id=CUSTOMER, now=NOW, **kwargs)  # type: ignore[arg-type]


class TestStorageRefusesADoubleHold:
    def test_a_retried_start_cannot_take_a_second_slot(self, store):
        """The failure that exhausts a four-stream entitlement on a twenty-tile
        first render: a client retrying a start rather than a renewal."""
        from sqlalchemy.exc import IntegrityError

        with store.begin() as conn:
            _hold(conn, content="fix_1")

        with pytest.raises(IntegrityError), store.begin() as conn:
            conn.execute(
                insert(active_stream_sessions_table),
                {
                    "id": "slot_other",
                    "customer_id": CUSTOMER,
                    "connection_id": CONNECTION,
                    "licence_id": None,
                    "provider_id": "prv_alpha",
                    "device_id": "dev_1",
                    "content_id": "fix_1",
                    "slot_index": 1,
                    "rights_decision_id": "dec_2",
                    "started_at": NOW,
                    "lease_expires_at": NOW + timedelta(minutes=2),
                    "revoked_at": None,
                },
            )

    def test_a_released_slot_may_be_taken_again(self, store):
        """Otherwise the constraint above would permanently bar a tile that had
        ever played, which is a lock rather than a limit."""
        with store.begin() as conn:
            slot = _hold(conn, content="fix_1")
        with store.begin() as conn:
            release(conn, customer_id=CUSTOMER, slot_id=slot, now=NOW)
        with store.begin() as conn:
            conn.execute(
                insert(active_stream_sessions_table),
                {
                    "id": "slot_again",
                    "customer_id": CUSTOMER,
                    "connection_id": CONNECTION,
                    "licence_id": None,
                    "provider_id": "prv_alpha",
                    "device_id": "dev_1",
                    "content_id": "fix_1",
                    "slot_index": 0,
                    "rights_decision_id": "dec_3",
                    "started_at": NOW,
                    "lease_expires_at": NOW + timedelta(minutes=2),
                    "revoked_at": None,
                },
            )

        with store.connect() as conn:
            assert (
                concurrency_for(
                    conn, customer_id=CUSTOMER, connection_id=CONNECTION, now=NOW
                ).streams
                == 1
            )

    def test_a_slot_must_name_exactly_one_grant(self, store):
        from sqlalchemy.exc import IntegrityError

        with pytest.raises(IntegrityError), store.begin() as conn:
            _hold(conn, content="fix_1", connection=CONNECTION, licence="lic_1")


class TestTwoTilesRacingForTheLastSlot:
    def test_exactly_one_of_them_takes_it(self, store):
        """Storage decides, not a read-then-write check — which loses this race
        by design: both count one slot free, both proceed, and a four-stream
        entitlement plays five."""
        url = str(store.url)
        with store.begin() as conn:
            _hold(conn, content="fix_1", index=0)
            _hold(conn, content="fix_2", device="dev_2", index=1)

        barrier = threading.Barrier(2)
        outcomes: list[str] = []
        lock = threading.Lock()

        def claim(index: int) -> None:
            own = _engine(url)
            barrier.wait()
            try:
                with own.begin() as conn:
                    conn.execute(
                        insert(active_stream_sessions_table),
                        {
                            "id": f"slot_race_{index}",
                            "customer_id": CUSTOMER,
                            "connection_id": CONNECTION,
                            "licence_id": None,
                            "provider_id": "prv_alpha",
                            "device_id": "dev_race",
                            "content_id": "fix_contested",
                            "slot_index": 2,
                            "rights_decision_id": "dec_race",
                            "started_at": NOW,
                            "lease_expires_at": NOW + timedelta(minutes=2),
                            "revoked_at": None,
                        },
                    )
                outcome = "held"
            except Exception:
                outcome = "refused"
            with lock:
                outcomes.append(outcome)

        threads = [threading.Thread(target=claim, args=(i,)) for i in range(2)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()

        assert outcomes.count("held") == 1
        with store.connect() as conn:
            assert (
                concurrency_for(
                    conn, customer_id=CUSTOMER, connection_id=CONNECTION, now=NOW
                ).streams
                == 3
            )


class TestTheIndexIsWhatBoundsCapacity:
    """Positive controls for the constraint the reservation path relies on.

    `uq_active_stream_sessions_slot` is an *expression* index, over
    `coalesce(connection_id, licence_id)`. SQLAlchemy's SQLite dialect skips
    expression indexes when reflecting, so a future migration that recreates
    this table through `batch_alter_table` would drop it silently and every
    test above would still pass — the read-then-write scan in `reserve` would
    simply become the only thing standing between a grid and an over-allocated
    licence. These assert the constraint exists by making it fire.
    """

    def test_two_live_slots_cannot_hold_one_index_on_one_grant(self, store):
        from sqlalchemy.exc import IntegrityError

        with store.begin() as conn:
            _hold(conn, content="fix_1", index=0)

        with pytest.raises(IntegrityError), store.begin() as conn:
            # A different tile on a different device, so only the slot index is
            # contested — the other unique index cannot be what refuses this.
            _hold(conn, content="fix_2", device="dev_9", index=0)

    def test_the_two_grants_have_separate_index_spaces(self, store):
        """Otherwise the constraint would enforce a shared limit, which is the
        conflation `concurrency_for` refuses at the count."""
        with store.begin() as conn:
            _hold(conn, content="fix_1", index=0)
            _hold(conn, content="fix_2", device="dev_2", connection=None, licence="lic_1", index=0)

        with store.connect() as conn:
            assert active_slots(conn, customer_id=CUSTOMER, now=NOW) == 2

    def test_a_released_slot_frees_its_index(self, store):
        with store.begin() as conn:
            slot = _hold(conn, content="fix_1", index=0)
        with store.begin() as conn:
            release(conn, customer_id=CUSTOMER, slot_id=slot, now=NOW)
        with store.begin() as conn:
            _hold(conn, content="fix_2", device="dev_9", index=0)

        with store.connect() as conn:
            assert (
                concurrency_for(
                    conn, customer_id=CUSTOMER, connection_id=CONNECTION, now=NOW
                ).streams
                == 1
            )


class TestALoweredCapacityGrantsNoNewStream:
    def test_slots_above_a_new_limit_still_bar_a_reservation(self, store):
        """The index guarantees one live slot per index value; it cannot read
        `capacity`, so after a rights holder lowers one, the slots sitting at or
        above the new limit are invisible to a scan for a free index below it.
        Bounding the count as well as the index is what stops a grant being
        pushed back past its own ceiling."""
        with store.begin() as conn:
            _hold(conn, content="fix_1", index=0)
            _hold(conn, content="fix_2", device="dev_2", index=1)
            _hold(conn, content="fix_3", device="dev_3", index=2)

        with store.begin() as conn:
            taken = reserve(
                conn,
                slot_id="slot_new",
                customer_id=CUSTOMER,
                connection_id=CONNECTION,
                device_id="dev_4",
                content_id="fix_4",
                rights_decision_id="dec_lower",
                # The licence now permits two, and three are playing.
                capacity=2,
                lease=timedelta(minutes=2),
                now=NOW,
            )

        assert taken is None
        with store.connect() as conn:
            assert active_slots(conn, customer_id=CUSTOMER, now=NOW) == 3

    def test_the_playing_streams_are_left_alone(self, store):
        """Ending a stream somebody is watching is not this function's decision
        to make. The grant drains back inside its licence as leases lapse."""
        with store.begin() as conn:
            _hold(conn, content="fix_1", index=0)
            _hold(conn, content="fix_2", device="dev_2", index=1)

        with store.begin() as conn:
            reserve(
                conn,
                slot_id="slot_new",
                customer_id=CUSTOMER,
                connection_id=CONNECTION,
                device_id="dev_3",
                content_id="fix_3",
                rights_decision_id="dec_lower",
                capacity=1,
                lease=timedelta(minutes=2),
                now=NOW,
            )

        with store.connect() as conn:
            assert active_slots(conn, customer_id=CUSTOMER, now=NOW) == 2
