"""Capacity through the door production traffic actually uses.

Every guarantee here already had a passing test at its own seam. That was the
problem. `tests/integration/test_stream_reservations.py` proved the counting,
the lease and the uniqueness against `active_stream_sessions` directly, while
`/v1/rights/decide` — the only caller a member ever reaches — did not supply a
count at all, so `0 >= max_concurrent_devices` was the comparison every limit
ran on every request the API served.

The engineering contract states the standard this file exists to meet: *name
the production writer and the production reader; a passing test is not evidence
for a production invariant when the tested seam is not reachable from the
route.* So nothing below touches the reservation functions. Every assertion goes
through HTTP.
"""

from __future__ import annotations

import threading
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, insert, select

from nqfin.api.app import create_app
from nqfin.api.routers.customers import CSRF_HEADER
from nqfin.customers.delivery import RecordingDelivery
from nqfin.customers.models import MembershipSubscription, MembershipTier
from nqfin.customers.providers import SANDBOX_PROVIDER, TokenVault
from nqfin.customers.repositories import append_subscription
from nqfin.customers.security import new_secret
from nqfin.customers.tables import (
    active_stream_sessions_table,
    nqfin_content_entitlements_table,
    nqfin_entitlement_grants_table,
    provider_entitlements_table,
)
from nqfin.persistence.store import create_schema

NOW = datetime(2026, 8, 8, 19, 0, tzinfo=UTC)
PASSPHRASE = "a-long-enough-passphrase"  # noqa: S105
EMAIL = "member@example.test"
LEAGUE = "cmp_league"
_OPENED: list = []


@pytest.fixture(autouse=True)
def _dispose():
    yield
    while _OPENED:
        _OPENED.pop().dispose()


def _engine(url):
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
    url = f"sqlite+pysqlite:///{tmp_path / 'nqfin.db'}"
    create_schema(_engine(url))
    return url, new_secret(), TokenVault.generate_key(), RecordingDelivery()


def boot(store, *, clock=None):
    url, secret, vault_key, delivery = store
    engine = _engine(url)
    app = create_app(
        clock=clock or (lambda: NOW),
        engine=engine,
        customer_secret=secret,
        email_delivery=delivery,
    )
    app.state.nqfin.token_vault = TokenVault(vault_key)
    return app, TestClient(app)


def member(client, store, *, email: str = EMAIL, tier: MembershipTier | None = None) -> dict:
    """A verified, signed-in account. Returns the sign-in payload.

    A tier is granted because the default is `FREE`, which may ask for no
    viewing action at all — so every capacity assertion below would pass against
    a build with no capacity model, refused one step earlier for the wrong
    reason. Tier and content entitlement are the two dimensions this system
    exists to keep apart, and a capacity test has to clear the first to be
    testing the second.
    """
    client.post("/v1/customers/signup", json={"email": email, "password": PASSPHRASE})
    token = store[3].latest("verification", email)
    assert token
    client.post("/v1/customers/verify-email", json={"token": token})
    response = client.post("/v1/customers/login", json={"email": email, "password": PASSPHRASE})
    assert response.status_code == 200, response.text
    payload = response.json()
    engine = _engine(store[0])
    with engine.begin() as conn:
        append_subscription(
            conn,
            MembershipSubscription(
                customer_id=payload["customer_id"],
                tier=tier or MembershipTier.PROFESSIONAL,
                started_at=NOW - timedelta(days=1),
                expires_at=NOW + timedelta(days=90),
            ),
        )
    return payload


def grant_licence(store, customer_id: str, **overrides) -> str:
    """An NQ-FIN licence held by this member, written the way storage holds one."""
    fields = {
        "id": "lic_capacity",
        "kind": "NQFIN_DIRECT_LICENSE",
        "competitions": [LEAGUE],
        "territories": ["GB"],
        "live_view": True,
        "replay": True,
        "record": False,
        "export_clip": False,
        "multiview": True,
        "telestration_overlay": True,
        "commercial_use": False,
        "max_concurrent_seats": 10,
        "max_concurrent_streams": 2,
        "expires_at": NOW + timedelta(days=30),
    }
    fields.update(overrides)
    engine = _engine(store[0])
    with engine.begin() as conn:
        conn.execute(insert(nqfin_content_entitlements_table), fields)
        conn.execute(
            insert(nqfin_entitlement_grants_table),
            {"entitlement_id": fields["id"], "customer_id": customer_id, "granted_at": NOW},
        )
    return str(fields["id"])


def link_provider(client, csrf: str) -> None:
    started = client.post(
        f"/v1/providers/{SANDBOX_PROVIDER}/authorize",
        json={"return_path": "/portal/providers"},
        headers={CSRF_HEADER: csrf},
    ).json()
    client.get(
        "/v1/providers/callback",
        headers={
            "X-NQFIN-Auth-State": started["state"],
            "X-NQFIN-Auth-Nonce": started["nonce"],
        },
    )


def ask(client, **overrides) -> dict:
    body = {
        "fixture_id": "fix_1",
        "competition_id": LEAGUE,
        "jurisdiction": "GB",
        "requested_action": "LIVE_VIEW",
        "device_id": "dev_1",
    }
    body.update(overrides)
    return client.post("/v1/rights/decide", json=body).json()


def take(client, csrf: str, **overrides):
    body = {
        "fixture_id": "fix_1",
        "competition_id": LEAGUE,
        "jurisdiction": "GB",
        "requested_action": "LIVE_VIEW",
        "device_id": "dev_1",
    }
    body.update(overrides)
    return client.post("/v1/rights/reserve", json=body, headers={CSRF_HEADER: csrf})


def slots(store):
    engine = _engine(store[0])
    with engine.connect() as conn:
        return conn.execute(select(active_stream_sessions_table)).mappings().all()


class TestTheRouteSuppliesTheCounts:
    """The defect: a gate reading a request field nobody populated."""

    def test_a_second_stream_is_refused_once_the_capacity_is_full(self, store):
        """The whole point. Before this, the route left `active_device_count`
        at its default and every concurrency comparison was `0 >= n`, so a
        two-stream licence would have served a third, a twentieth and a
        hundredth request identically."""
        _, client = boot(store)
        me = member(client, store)
        grant_licence(store, me["customer_id"], max_concurrent_streams=2)

        assert take(client, me["csrf_token"], content_id="a").json()["reserved"] is True
        assert take(client, me["csrf_token"], content_id="b").json()["reserved"] is True
        third = take(client, me["csrf_token"], content_id="c").json()

        assert third["reserved"] is False
        assert third["decision"]["decision"] == "FALLBACK"
        assert "STREAM_CAPACITY_REACHED" in third["decision"]["reason_codes"]

    def test_the_refusal_never_claims_no_licence_covers_the_match(self, store):
        """It does cover it. Telling a member otherwise is a false statement
        about the licence, and the one they would act on — by buying a second
        subscription for a fixture they are already entitled to watch."""
        _, client = boot(store)
        me = member(client, store)
        grant_licence(store, me["customer_id"], max_concurrent_streams=1)
        take(client, me["csrf_token"], content_id="a")

        refused = take(client, me["csrf_token"], content_id="b").json()["decision"]

        assert "STREAM_CAPACITY_REACHED" in refused["reason_codes"]
        assert "NO_APPLICABLE_VIDEO_ENTITLEMENT" not in refused["reason_codes"]

    def test_the_seat_limit_is_consulted_rather_than_merely_present(self, store):
        """`max_concurrent_seats` was as dead as the stream limit, and for the
        same reason. Two devices against a one-seat licence."""
        _, client = boot(store)
        me = member(client, store)
        grant_licence(store, me["customer_id"], max_concurrent_seats=1, max_concurrent_streams=8)
        take(client, me["csrf_token"], device_id="dev_1", content_id="a")

        refused = take(client, me["csrf_token"], device_id="dev_2", content_id="b").json()

        assert refused["reserved"] is False
        assert "CONCURRENCY_LIMIT_REACHED" in refused["decision"]["reason_codes"]

    def test_the_decision_route_reports_capacity_from_stored_leases(self, store):
        """So a workspace renders "1 of 3 licensed streams active" from what
        storage holds rather than from its own tally of tiles it opened — a
        tally a crash, a second tab or a lapsed lease has already made wrong."""
        _, client = boot(store)
        me = member(client, store)
        grant_licence(store, me["customer_id"], max_concurrent_streams=3)
        take(client, me["csrf_token"], content_id="a")

        decision = ask(client, fixture_id="fix_2")

        assert decision["stream_capacity"] == 3
        assert decision["streams_in_use"] == 1
        assert decision["streams_available"] == 2

    def test_a_tile_asking_again_does_not_refuse_itself(self, store):
        """Its own live slot must not count against the capacity it is asking
        to occupy. Without the exclusion a one-stream licence would refuse the
        very tile already playing on it, on its first re-render."""
        _, client = boot(store)
        me = member(client, store)
        grant_licence(store, me["customer_id"], max_concurrent_streams=1)
        # Reserved under the fixture's own identifier, which is what the decide
        # route derives its content from — the ordinary case for a match tile.
        assert take(client, me["csrf_token"]).json()["reserved"] is True

        again = ask(client, device_id="dev_1")

        assert again["decision"] == "ALLOW"
        assert "STREAM_CAPACITY_REACHED" not in again["reason_codes"]
        # And a *different* tile on the same full grant is still refused, so the
        # exclusion is narrow rather than a hole in the limit.
        assert "STREAM_CAPACITY_REACHED" in ask(client, fixture_id="fix_other")["reason_codes"]


class TestADeviceLimitCountsDevicesRatherThanStreams:
    """One device on one seat can still open twenty tiles. Counting the second
    tile as a second device is how a stream limit becomes unreachable and a
    member is sent to disconnect something that was never in their way."""

    def test_a_second_tile_on_one_device_is_not_a_second_device(self, store):
        """A one-seat licence with four streams must serve four tiles to one
        device. Counting the requesting device against itself refused the second
        with `CONCURRENCY_LIMIT_REACHED` while three streams were free — and
        `STREAM_CAPACITY_REACHED` could then never fire for any grant sitting at
        its device limit, which is most of them: the model's default is one."""
        _, client = boot(store)
        me = member(client, store)
        csrf = me["csrf_token"]
        grant_licence(store, me["customer_id"], max_concurrent_seats=1, max_concurrent_streams=4)

        outcomes = [take(client, csrf, content_id=f"t{i}").json() for i in range(4)]

        assert [out["reserved"] for out in outcomes] == [True, True, True, True]

    def test_a_second_device_is_still_refused_at_one_seat(self, store):
        """The positive control. Without it the fix above would pass against a
        build that had simply stopped enforcing the seat limit."""
        _, client = boot(store)
        me = member(client, store)
        csrf = me["csrf_token"]
        grant_licence(store, me["customer_id"], max_concurrent_seats=1, max_concurrent_streams=4)
        assert take(client, csrf, device_id="dev_1", content_id="a").json()["reserved"] is True

        second = take(client, csrf, device_id="dev_2", content_id="b").json()

        assert second["reserved"] is False
        assert "CONCURRENCY_LIMIT_REACHED" in second["decision"]["reason_codes"]

    def test_a_request_that_names_no_device_cannot_open_a_stream(self, store):
        """`device_id` is nullable, and a slot with no device is invisible to
        `count(distinct device_id)` — so a client that simply omitted the field
        got `0 >= max_concurrent_seats` on every request, which is the original
        defect arriving through a nullable field instead of a defaulted one."""
        _, client = boot(store)
        me = member(client, store)
        csrf = me["csrf_token"]
        grant_licence(store, me["customer_id"], max_concurrent_seats=1, max_concurrent_streams=9)

        refused = take(client, csrf, device_id=None, content_id="a").json()

        assert refused["reserved"] is False
        assert "CONCURRENCY_NOT_ESTABLISHED" in refused["decision"]["reason_codes"]
        assert slots(store) == []

    def test_an_action_that_opens_no_stream_still_needs_no_device(self, store):
        """The refusal above is about capacity, not about identity. An overlay
        consumes no slot, so requiring a device for one would refuse a feature
        for a reason that does not apply to it."""
        _, client = boot(store)
        me = member(client, store)
        grant_licence(store, me["customer_id"])

        decision = ask(client, requested_action="TELESTRATION_OVERLAY", device_id=None)

        assert decision["decision"] == "ALLOW"


class TestOnlyAStreamConsumesAStream:
    def test_an_overlay_is_allowed_and_takes_no_slot(self, store):
        """`allows_video` is true for a telestration overlay, so reserving on it
        alone consumed an index for an annotation — capacity spent by an action
        the capacity gate never governed."""
        _, client = boot(store)
        me = member(client, store)
        csrf = me["csrf_token"]
        grant_licence(store, me["customer_id"], max_concurrent_streams=1)

        overlay = take(client, csrf, requested_action="TELESTRATION_OVERLAY").json()

        assert overlay["decision"]["decision"] == "ALLOW"
        assert overlay["reserved"] is False
        assert slots(store) == []
        # And the stream it would have displaced is still available.
        assert take(client, csrf, content_id="a").json()["reserved"] is True


class TestADecisionAndAReservationAgreeOnWhatATileIs:
    def test_a_tile_that_names_its_own_content_does_not_refuse_itself(self, store):
        """`content_id` existed only on the reserve input, so a second camera
        angle was keyed by content when reserved and excluded by fixture when
        asked about — and re-asking about a playing stream returned
        `STREAM_CAPACITY_REACHED` for a slot that reserve would have renewed."""
        _, client = boot(store)
        me = member(client, store)
        grant_licence(store, me["customer_id"], max_concurrent_streams=1)
        assert take(client, me["csrf_token"], content_id="angle_2").json()["reserved"] is True

        again = ask(client, content_id="angle_2")

        assert again["decision"] == "ALLOW"
        assert "STREAM_CAPACITY_REACHED" not in again["reason_codes"]


class TestARetiredGrantGivesBackItsStreams:
    def test_relinking_a_provider_is_not_a_way_to_double_capacity(self, store):
        """Capacity is keyed per connection and a re-link mints a new one. The
        old connection's slots stayed live, counted against an identifier
        nothing reads any more, while the new connection started from zero — a
        one-stream grant holding two live streams, reproduced end to end."""
        _, client = boot(store)
        me = member(client, store)
        csrf = me["csrf_token"]
        link_provider(client, csrf)
        assert take(client, csrf, content_id="a").json()["reserved"] is True
        assert take(client, csrf, content_id="b").json()["reserved"] is False

        link_provider(client, csrf)  # re-link: a new connection identity
        after = take(client, csrf, content_id="c").json()

        assert after["reserved"] is True
        live = [row for row in slots(store) if row["revoked_at"] is None]
        assert len(live) == 1, "the retired connection's slot is still holding capacity"

    def test_disconnecting_ends_the_streams_it_authorised(self, store):
        """The route promises every rights decision after it fails closed. A
        live lease granted under authority the member has withdrawn is that
        promise unkept for as long as the lease runs."""
        _, client = boot(store)
        me = member(client, store)
        csrf = me["csrf_token"]
        link_provider(client, csrf)
        assert take(client, csrf, content_id="a").json()["reserved"] is True

        client.delete(f"/v1/providers/{SANDBOX_PROVIDER}/connection", headers={CSRF_HEADER: csrf})

        assert client.get("/v1/rights/reservations").json() == []
        assert [row["revoked_at"] for row in slots(store)] != [None]


class TestCapacityIsGrantedPerGrant:
    def test_a_licence_and_a_broadcaster_link_do_not_share_a_limit(self, store):
        """Totalling them would enforce a limit neither rights holder agreed
        to, and the member would lose a stream they had paid two parties for."""
        _, client = boot(store)
        me = member(client, store)
        link_provider(client, me["csrf_token"])
        grant_licence(store, me["customer_id"], max_concurrent_streams=1)

        # Mode A: resolved against the NQ-FIN licence, which fills at one.
        assert take(client, me["csrf_token"], content_id="a").json()["reserved"] is True
        held = slots(store)

        assert len(held) == 1
        assert held[0]["licence_id"] == "lic_capacity"
        assert held[0]["connection_id"] is None

    def test_a_provider_refresh_does_not_hand_back_the_capacity(self, store):
        """A slot keyed on the provider-entitlement row would stop counting the
        moment a member pressed refresh: `append_entitlement` mints a new row
        and `live_connections` reads the latest. Capacity anybody can double
        with a button the product offers them is not a limit."""
        _, client = boot(store)
        me = member(client, store)
        link_provider(client, me["csrf_token"])
        csrf = me["csrf_token"]
        assert take(client, csrf, requested_action="LIVE_VIEW", content_id="a").json()["reserved"]

        client.post(f"/v1/providers/{SANDBOX_PROVIDER}/refresh", headers={CSRF_HEADER: csrf})

        # The refresh really did append a second entitlement row...
        engine = _engine(store[0])
        with engine.connect() as conn:
            assert len(conn.execute(select(provider_entitlements_table)).all()) == 2
        # ...and the slot still counts against the same grant.
        second = take(client, csrf, content_id="b").json()
        assert second["reserved"] is False
        assert "STREAM_CAPACITY_REACHED" in second["decision"]["reason_codes"]


class TestTheStatedCapacitySurvivesStorage:
    def test_a_licence_capacity_reaches_the_decision(self, store):
        """The route built every licence without `max_concurrent_streams` until
        this milestone, so a stated number read back as NULL and the dimension
        the schema had gained was invisible to the only code that decides."""
        _, client = boot(store)
        me = member(client, store)
        grant_licence(store, me["customer_id"], max_concurrent_streams=7)

        assert ask(client)["stream_capacity"] == 7

    def test_a_provider_capacity_is_written_and_read_back(self, store):
        """`append_entitlement` did not write the column and `live_connections`
        did not read it — a column no production writer fills, which is the
        pattern this repository keeps finding."""
        _, client = boot(store)
        me = member(client, store)
        link_provider(client, me["csrf_token"])

        engine = _engine(store[0])
        with engine.connect() as conn:
            row = conn.execute(select(provider_entitlements_table)).mappings().one()

        # The sandbox states no capacity, and that absence must round-trip as
        # absence rather than as a number storage invented.
        assert "max_concurrent_streams" in row
        assert row["max_concurrent_streams"] is None


class TestReleasingFreesCapacityImmediately:
    def test_a_released_slot_lets_another_tile_play(self, store):
        _, client = boot(store)
        me = member(client, store)
        csrf = me["csrf_token"]
        grant_licence(store, me["customer_id"], max_concurrent_streams=1)
        first = take(client, csrf, content_id="a").json()
        assert take(client, csrf, content_id="b").json()["reserved"] is False

        released = client.delete(
            f"/v1/rights/reservations/{first['slot_id']}", headers={CSRF_HEADER: csrf}
        ).json()

        assert released["released"] is True
        assert released["streams_in_use"] == 0
        assert take(client, csrf, content_id="b").json()["reserved"] is True

    def test_another_member_cannot_release_a_stranger_s_stream(self, store):
        """A slot identifier travels through a client and is not a secret.
        Releasing on the identifier alone is a denial of service written as a
        convenience."""
        _, client = boot(store)
        me = member(client, store)
        grant_licence(store, me["customer_id"], max_concurrent_streams=2)
        held = take(client, me["csrf_token"], content_id="a").json()

        _, other = boot(store)
        other.post(
            "/v1/customers/signup", json={"email": "other@example.test", "password": PASSPHRASE}
        )
        token = store[3].latest("verification", "other@example.test")
        other.post("/v1/customers/verify-email", json={"token": token})
        stranger = other.post(
            "/v1/customers/login", json={"email": "other@example.test", "password": PASSPHRASE}
        ).json()

        refused = other.delete(
            f"/v1/rights/reservations/{held['slot_id']}",
            headers={CSRF_HEADER: stranger["csrf_token"]},
        ).json()

        assert refused["released"] is False
        assert [row["revoked_at"] for row in slots(store)] == [None]

    def test_releasing_twice_is_not_an_error(self, store):
        """A client releasing a tile it had already released has done nothing
        wrong, and an error there teaches it to ignore errors."""
        _, client = boot(store)
        me = member(client, store)
        csrf = me["csrf_token"]
        grant_licence(store, me["customer_id"], max_concurrent_streams=2)
        held = take(client, csrf, content_id="a").json()
        path = f"/v1/rights/reservations/{held['slot_id']}"

        assert client.delete(path, headers={CSRF_HEADER: csrf}).json()["released"] is True
        again = client.delete(path, headers={CSRF_HEADER: csrf})

        assert again.status_code == 200
        assert again.json()["released"] is False

    def test_releasing_requires_csrf(self, store):
        _, client = boot(store)
        me = member(client, store)
        grant_licence(store, me["customer_id"])
        held = take(client, me["csrf_token"], content_id="a").json()

        response = client.delete(f"/v1/rights/reservations/{held['slot_id']}")

        assert response.status_code == 403
        assert [row["revoked_at"] for row in slots(store)] == [None]


class TestARetriedStartIsNotASecondStream:
    def test_the_same_tile_renews_rather_than_consuming_another_slot(self, store):
        """The failure that exhausts a four-stream licence on a twenty-tile
        first render: a client retrying a start rather than a renewal."""
        _, client = boot(store)
        me = member(client, store)
        csrf = me["csrf_token"]
        grant_licence(store, me["customer_id"], max_concurrent_streams=2)

        first = take(client, csrf, content_id="a").json()
        second = take(client, csrf, content_id="a").json()

        assert second["reserved"] is True
        assert second["renewed"] is True
        assert second["slot_id"] == first["slot_id"]
        assert len(slots(store)) == 1

    def test_a_renewal_extends_the_lease(self, store):
        moving = [NOW]
        _, client = boot(store, clock=lambda: moving[0])
        me = member(client, store)
        csrf = me["csrf_token"]
        grant_licence(store, me["customer_id"], max_concurrent_streams=2)
        first = take(client, csrf, content_id="a").json()

        moving[0] = NOW + timedelta(seconds=30)
        renewed = take(client, csrf, content_id="a").json()

        assert renewed["lease_expires_at"] > first["lease_expires_at"]


class TestALapsedLeaseFreesItsCapacity:
    def test_a_crashed_client_stops_holding_a_stream(self, store):
        """No reaper and no heartbeat. The slot stops counting because its lease
        stops satisfying the predicate — and its index becomes takeable again on
        the path that needs it."""
        moving = [NOW]
        _, client = boot(store, clock=lambda: moving[0])
        me = member(client, store)
        csrf = me["csrf_token"]
        grant_licence(store, me["customer_id"], max_concurrent_streams=1)
        take(client, csrf, content_id="a")

        moving[0] = NOW + timedelta(hours=1)
        after = take(client, csrf, content_id="b").json()

        assert after["reserved"] is True
        assert client.get("/v1/rights/reservations").json()[0]["content_id"] == "b"

    def test_a_lapse_is_distinguishable_from_a_release(self, store):
        """ "Did they stop watching, or did their client die" is a different
        question from "is this slot free", and one stamp answering both loses
        it. A lapse records the moment the lease ran out, not the moment
        somebody noticed."""
        moving = [NOW]
        _, client = boot(store, clock=lambda: moving[0])
        me = member(client, store)
        csrf = me["csrf_token"]
        grant_licence(store, me["customer_id"], max_concurrent_streams=2)
        take(client, csrf, content_id="a")

        moving[0] = NOW + timedelta(hours=1)
        take(client, csrf, content_id="b")

        lapsed = next(row for row in slots(store) if row["content_id"] == "a")
        assert lapsed["revoked_at"] == lapsed["lease_expires_at"]


class TestReservationsAreVisibleAcrossAReload:
    def test_a_member_can_read_back_the_slots_they_hold(self, store):
        _, client = boot(store)
        me = member(client, store)
        csrf = me["csrf_token"]
        grant_licence(store, me["customer_id"], max_concurrent_streams=3)
        take(client, csrf, content_id="a")
        take(client, csrf, content_id="b")

        listed = client.get("/v1/rights/reservations").json()

        assert sorted(row["content_id"] for row in listed) == ["a", "b"]
        assert {row["grant_id"] for row in listed} == {"lic_capacity"}

    def test_a_stranger_sees_none_of_them(self, store):
        _, client = boot(store)
        me = member(client, store)
        grant_licence(store, me["customer_id"], max_concurrent_streams=3)
        take(client, me["csrf_token"], content_id="a")

        _, other = boot(store)
        other.post(
            "/v1/customers/signup", json={"email": "other@example.test", "password": PASSPHRASE}
        )
        token = store[3].latest("verification", "other@example.test")
        other.post("/v1/customers/verify-email", json={"token": token})
        other.post(
            "/v1/customers/login", json={"email": "other@example.test", "password": PASSPHRASE}
        )

        assert other.get("/v1/rights/reservations").json() == []


class TestTwentyTilesOnAFourStreamLicence:
    def test_four_play_and_sixteen_degrade(self, store):
        """ADR-0022's product ceiling, asserted rather than described: the tile
        count is a UI ceiling and never an entitlement. A workspace may hold
        twenty match contexts while the rights engine permits video on four."""
        _, client = boot(store)
        me = member(client, store)
        csrf = me["csrf_token"]
        grant_licence(store, me["customer_id"], max_concurrent_streams=4, max_concurrent_seats=40)

        outcomes = [
            take(client, csrf, content_id=f"tile_{index}", fixture_id=f"fix_{index}").json()
            for index in range(20)
        ]

        assert sum(1 for out in outcomes if out["reserved"]) == 4
        degraded = [out["decision"] for out in outcomes if not out["reserved"]]
        assert len(degraded) == 16
        # Every one of the sixteen says why, and says it is metadata rather than
        # a failure. A hardcoded client-side string is what this replaces.
        assert all(d["mode"] == "METADATA_ONLY" for d in degraded)
        assert all("STREAM_CAPACITY_REACHED" in d["reason_codes"] for d in degraded)
        assert all(d["permissions"]["live_score"] for d in degraded)


class TestTwoTilesRacingForTheLastStream:
    def test_different_content_cannot_both_take_the_last_slot(self, store):
        """The race the same-tile uniqueness index does not catch, and the one
        that matters for a grid: two *different* fixtures both count one stream
        free against a capacity of two, both insert, and three play.

        A read-then-write check loses this by construction. The winner is
        decided by a unique index over the grant's slot indexes, where exactly
        one writer can win.
        """
        _, client = boot(store)
        me = member(client, store)
        csrf = me["csrf_token"]
        grant_licence(store, me["customer_id"], max_concurrent_streams=1, max_concurrent_seats=40)

        barrier = threading.Barrier(2)
        results: list[bool] = []
        lock = threading.Lock()

        def claim(index: int) -> None:
            _, own = boot(store)
            own.cookies = client.cookies
            barrier.wait()
            try:
                reserved = bool(
                    take(own, csrf, content_id=f"tile_{index}", device_id=f"dev_{index}").json()[
                        "reserved"
                    ]
                )
            except Exception:
                reserved = False
            with lock:
                results.append(reserved)

        threads = [threading.Thread(target=claim, args=(i,)) for i in range(2)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()

        assert results.count(True) == 1, results
        live = [row for row in slots(store) if row["revoked_at"] is None]
        assert len(live) == 1


class TestTheLiveWallJourney:
    """The wall's capacity contract as one sequence, before any media exists.

    Each step below is already asserted somewhere above in isolation. A wall is
    not a set of isolated steps: it fills, refuses, has a tile closed, and
    admits a waiting one — and the interesting failures are between the steps,
    where a released index is not reused, a refusal is sticky, or a count drifts
    from the rows it claims to count.

    Pinned now rather than after HLS or DRM arrives, because a capacity defect
    found through a media stack is a capacity defect found expensively.
    """

    def test_a_four_stream_grant_fills_refuses_and_readmits(self, store):
        _, client = boot(store)
        me = member(client, store)
        csrf = me["csrf_token"]
        grant_licence(store, me["customer_id"], max_concurrent_streams=4, max_concurrent_seats=40)

        opened = [take(client, csrf, content_id=f"tile_{i}").json() for i in range(1, 5)]
        assert [out["reserved"] for out in opened] == [True, True, True, True]

        fifth = take(client, csrf, content_id="tile_5").json()
        assert fifth["reserved"] is False
        assert "STREAM_CAPACITY_REACHED" in fifth["decision"]["reason_codes"]
        # The wall keeps the context; only the video degrades.
        assert fifth["decision"]["mode"] == "METADATA_ONLY"
        assert fifth["decision"]["permissions"]["live_score"] is True

        closed = client.delete(
            f"/v1/rights/reservations/{opened[1]['slot_id']}", headers={CSRF_HEADER: csrf}
        ).json()
        assert closed["released"] is True
        assert closed["streams_in_use"] == 3

        readmitted = take(client, csrf, content_id="tile_5").json()
        assert readmitted["reserved"] is True, "a freed index was not reusable"
        assert len(client.get("/v1/rights/reservations").json()) == 4

    def test_the_wall_reports_capacity_the_client_never_counts(self, store):
        """LW-1 renders "7 of 10" from these three numbers. They come from
        stored leases, so a second tab, a crash or a lapsed lease cannot put the
        wall's own tally out of step with what the licence permits."""
        _, client = boot(store)
        me = member(client, store)
        csrf = me["csrf_token"]
        grant_licence(store, me["customer_id"], max_concurrent_streams=10, max_concurrent_seats=40)
        for index in range(7):
            take(client, csrf, content_id=f"tile_{index}")

        wall = ask(client, fixture_id="fix_unopened")

        assert (wall["stream_capacity"], wall["streams_in_use"]) == (10, 7)
        assert wall["streams_available"] == 3

    def test_two_browsers_contest_the_final_slot_of_four(self, store):
        """The race that matters for a wall, at a grant that is already three
        quarters full rather than empty: two tiles, two clients, one slot. A
        read-then-write loses this by construction — both count one free."""
        _, client = boot(store)
        me = member(client, store)
        csrf = me["csrf_token"]
        grant_licence(store, me["customer_id"], max_concurrent_streams=4, max_concurrent_seats=40)
        for index in range(3):
            assert take(client, csrf, content_id=f"held_{index}").json()["reserved"] is True

        barrier = threading.Barrier(2)
        outcomes: list[bool] = []
        lock = threading.Lock()

        def contest(index: int) -> None:
            _, own = boot(store)
            own.cookies = client.cookies
            barrier.wait()
            try:
                taken = bool(
                    take(own, csrf, content_id=f"last_{index}", device_id=f"dev_{index}").json()[
                        "reserved"
                    ]
                )
            except Exception:
                taken = False
            with lock:
                outcomes.append(taken)

        threads = [threading.Thread(target=contest, args=(i,)) for i in range(2)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()

        assert outcomes.count(True) == 1, outcomes
        assert len([row for row in slots(store) if row["revoked_at"] is None]) == 4
