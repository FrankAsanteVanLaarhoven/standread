"""One persisted fixture, followed to a member and into the capacity lifecycle.

This is the milestone's proof, and it is deliberately end-to-end through HTTP
rather than through the query service. `queries/wall.py` already has its own
tests; what those cannot show is that a fixture written by the canonical
persistence path comes back through a route a signed-in member can reach, and
that its identifier is the one the reservation flow accepts.

The engineering contract's standard is the reason: a passing test at a seam is
not evidence for a production invariant. `load_match_records` has been
seam-proven since M6.5-B and reachable from nothing, which is the gap this
closes.

**The fixture is written through `append_fixture`, not inserted.** That is the
canonical writer, with its provenance foreign keys enforced — a source and an
evidence node must exist first, and this file creates them exactly as the match
persistence tests do. Nothing here fabricates a fixture row.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, insert

from nqfin.api.app import create_app
from nqfin.api.routers.customers import CSRF_HEADER
from nqfin.customers.delivery import RecordingDelivery
from nqfin.customers.models import MembershipSubscription, MembershipTier
from nqfin.customers.providers import TokenVault
from nqfin.customers.repositories import append_subscription
from nqfin.customers.security import new_secret
from nqfin.customers.tables import (
    nqfin_content_entitlements_table,
    nqfin_entitlement_grants_table,
)
from nqfin.entities.models import MentionId
from nqfin.match.clocks import EventAt, IngestedAt, PublishedAt
from nqfin.match.ids import CompetitionId, FixtureId, MatchTeamId, SeasonId
from nqfin.match.models import Competition, Fixture, MatchSide, MatchTeam, Season
from nqfin.persistence.match_store import (
    append_competition,
    append_fixture,
    append_match_team,
    append_season,
)
from nqfin.persistence.store import create_schema
from nqfin.persistence.tables import evidence_table, sources_table

NOW = datetime(2026, 8, 9, 12, 0, tzinfo=UTC)
KICKOFF = NOW + timedelta(hours=3)
PASSPHRASE = "a-long-enough-passphrase"  # noqa: S105
EMAIL = "member@example.test"
LICENCE_COMPETITION = "cmp_league"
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


def boot(store):
    url, secret, vault_key, delivery = store
    engine = _engine(url)
    app = create_app(
        clock=lambda: NOW, engine=engine, customer_secret=secret, email_delivery=delivery
    )
    app.state.nqfin.token_vault = TokenVault(vault_key)
    return app, TestClient(app)


def member(client, store, *, email: str = EMAIL) -> dict:
    client.post("/v1/customers/signup", json={"email": email, "password": PASSPHRASE})
    client.post(
        "/v1/customers/verify-email", json={"token": store[3].latest("verification", email)}
    )
    payload = client.post(
        "/v1/customers/login", json={"email": email, "password": PASSPHRASE}
    ).json()
    with _engine(store[0]).begin() as conn:
        append_subscription(
            conn,
            MembershipSubscription(
                customer_id=payload["customer_id"],
                tier=MembershipTier.PROFESSIONAL,
                started_at=NOW - timedelta(days=1),
                expires_at=NOW + timedelta(days=90),
            ),
        )
    return payload


def _stamps(source: str = "alpha", index: int = 0) -> dict[str, object]:
    return {
        "source_id": f"src_{source}",
        "evidence_id": f"evd_{source}_{index}",
        "published_at": PublishedAt(NOW + timedelta(minutes=index)),
        "ingested_at": IngestedAt(NOW + timedelta(minutes=index, seconds=5)),
    }


def provenance(store, *providers: str) -> None:
    """A source and its evidence nodes. Both are foreign keys on every match
    record, so a fixture genuinely cannot be written without them."""
    with _engine(store[0]).begin() as conn:
        for provider in providers:
            conn.execute(
                insert(sources_table),
                {
                    "id": f"src_{provider}",
                    "display_name": f"{provider} feed",
                    "directness": "unknown",
                    "organisation_id": None,
                    "root_source_id": None,
                    "reliability_prior": 0.5,
                    "protected": False,
                    "created_at": NOW,
                },
            )
            for index in range(4):
                conn.execute(
                    insert(evidence_table),
                    {
                        "id": f"evd_{provider}_{index}",
                        "kind": "licensed_feed_record",
                        "source_id": f"src_{provider}",
                        "summary": f"{provider} payload {index}",
                        "permission": "background_only",
                        "content_hash": None,
                        "obtained_at": NOW,
                        "created_at": NOW,
                    },
                )


def persist_competition(store, *, source: str = "alpha") -> SeasonId:
    """The competition and its season, once. Appended separately from a fixture
    because `(id, source_id)` is unique per lineage — appending the same
    competition beside every fixture is a duplicate write, not a revision."""
    with _engine(store[0]).begin() as conn:
        append_competition(
            conn,
            Competition(  # type: ignore[arg-type]
                id=CompetitionId("cmp_wall"),
                competition_mention_id=MentionId("men_cmp"),
                asserted_name="Northern Invitational",
                **_stamps(source),
            ),
        )
        append_season(
            conn,
            Season(  # type: ignore[arg-type]
                id=SeasonId("ssn_1"),
                competition_id=CompetitionId("cmp_wall"),
                asserted_label="2026/27",
                **_stamps(source),
            ),
        )
    return SeasonId("ssn_1")


def persist_fixture(
    store,
    *,
    fixture_id: str = "fix_wall_1",
    home: str | None = "Northgate United",
    away: str | None = "Rivermouth Athletic",
    season_id: SeasonId | None = None,
    source: str = "alpha",
) -> str:
    """One fixture through the canonical appenders. Returns its identifier."""
    with _engine(store[0]).begin() as conn:
        append_fixture(
            conn,
            Fixture(  # type: ignore[arg-type]
                id=FixtureId(fixture_id),
                season_id=season_id,
                home_club_mention_id=MentionId("men_home"),
                away_club_mention_id=MentionId("men_away"),
                scheduled_kickoff=EventAt(KICKOFF),
                **_stamps(source),
            ),
        )
        for side, name, tid in (
            (MatchSide.HOME, home, "mtm_h"),
            (MatchSide.AWAY, away, "mtm_a"),
        ):
            if name is None:
                continue
            append_match_team(
                conn,
                MatchTeam(  # type: ignore[arg-type]
                    id=MatchTeamId(f"{tid}_{source}_{fixture_id}"),
                    fixture_id=FixtureId(fixture_id),
                    side=side,
                    club_mention_id=MentionId("men_home" if side is MatchSide.HOME else "men_away"),
                    asserted_name=name,
                    **_stamps(source, 1),
                ),
            )
    return fixture_id


def grant_licence(store, customer_id: str, **overrides) -> None:
    fields = {
        "id": "lic_wall",
        "kind": "NQFIN_DIRECT_LICENSE",
        "competitions": [LICENCE_COMPETITION],
        "territories": ["GB"],
        "live_view": True,
        "replay": True,
        "record": False,
        "export_clip": False,
        "multiview": True,
        "telestration_overlay": True,
        "commercial_use": False,
        "max_concurrent_seats": 40,
        "max_concurrent_streams": 4,
        "expires_at": NOW + timedelta(days=30),
    }
    fields.update(overrides)
    with _engine(store[0]).begin() as conn:
        conn.execute(insert(nqfin_content_entitlements_table), fields)
        conn.execute(
            insert(nqfin_entitlement_grants_table),
            {"entitlement_id": fields["id"], "customer_id": customer_id, "granted_at": NOW},
        )


class TestAPersistedFixtureReachesAMember:
    def test_the_route_returns_the_fixture_that_was_written(self, store):
        """The gap this milestone closes. `load_match_records` has been
        seam-proven since M6.5-B and reachable from nothing; this is the first
        test in which a member's HTTP request causes it to run."""
        _, client = boot(store)
        member(client, store)
        provenance(store, "alpha")
        fixture_id = persist_fixture(store, season_id=persist_competition(store))

        body = client.get("/v1/wall/fixtures").json()

        assert body["total"] == 1
        [row] = body["rows"]
        assert row["fixture_id"] == fixture_id
        assert row["home"]["asserted_name"] == "Northgate United"
        assert row["away"]["asserted_name"] == "Rivermouth Athletic"
        assert row["competition_name"] == "Northern Invitational"
        assert row["scheduled_kickoff"].startswith("2026-08-09T15:00")

    def test_an_unauthenticated_caller_is_refused(self, store):
        _, client = boot(store)
        provenance(store, "alpha")
        persist_fixture(store)

        assert client.get("/v1/wall/fixtures").status_code == 401

    def test_an_empty_domain_returns_no_rows_rather_than_failing(self, store):
        _, client = boot(store)
        member(client, store)

        body = client.get("/v1/wall/fixtures").json()

        assert body["rows"] == []
        assert body["total"] == 0

    def test_the_response_states_what_it_does_not_cover(self, store):
        """What a wall is not showing is the part a member cannot infer from
        what it is showing."""
        _, client = boot(store)
        member(client, store)

        gaps = " ".join(client.get("/v1/wall/fixtures").json()["known_gaps"])

        assert "supersedes" in gaps
        assert "no score" in gaps
        assert "says nothing about whether it may be streamed" in gaps


class TestTheRouteInventsNothing:
    def test_a_fixture_with_no_team_sheet_has_unnamed_sides(self, store):
        """Absent rather than guessed. A fixture filed before any team sheet is
        an ordinary state, not a broken row to paper over."""
        _, client = boot(store)
        member(client, store)
        provenance(store, "alpha")
        persist_fixture(store, home=None, away=None)

        [row] = client.get("/v1/wall/fixtures").json()["rows"]

        assert row["home"]["asserted_name"] is None
        assert row["away"]["asserted_name"] is None
        assert row["home"]["mention_id"] == "men_home"

    def test_a_fixture_with_no_season_has_no_competition(self, store):
        _, client = boot(store)
        member(client, store)
        provenance(store, "alpha")
        persist_fixture(store)

        [row] = client.get("/v1/wall/fixtures").json()["rows"]

        assert row["competition_id"] is None
        assert row["competition_name"] is None

    def test_no_state_is_asserted_where_no_source_asserted_one(self, store):
        """`scheduled` would be right most of the time, which is what makes
        guessing it dangerous."""
        _, client = boot(store)
        member(client, store)
        provenance(store, "alpha")
        persist_fixture(store)

        [row] = client.get("/v1/wall/fixtures").json()["rows"]

        assert row["asserted_state"] is None
        assert row["sources_asserting_state"] == 0
        assert row["state_contested"] is False

    def test_the_row_publishes_no_score_odds_or_prediction(self, store):
        _, client = boot(store)
        member(client, store)
        provenance(store, "alpha")
        persist_fixture(store)

        [row] = client.get("/v1/wall/fixtures").json()["rows"]

        for invented in ("score", "home_score", "odds", "prediction", "form", "stream_url"):
            assert invented not in row

    def test_the_row_publishes_no_entity_identifier(self, store):
        """A participant is a mention. The match domain refuses the conversion
        to an entity and a sweep asserts no function performs it."""
        _, client = boot(store)
        member(client, store)
        provenance(store, "alpha")
        persist_fixture(store)

        [row] = client.get("/v1/wall/fixtures").json()["rows"]

        assert "entity_id" not in row["home"]
        assert set(row["home"]) == {"mention_id", "asserted_name", "contested"}


class TestFixtureIdentityDrivesTheCapacityLifecycle:
    """The vertical slice: the tile's own identifier is what reserves a stream.

    Nothing about capacity changes here. What changes is that the fixture id
    the reservation flow has always accepted can now come from a real persisted
    fixture a member can see, rather than from a string a test made up.
    """

    def _reserve(self, client, csrf: str, fixture_id: str, competition: str, **over):
        body = {
            "fixture_id": fixture_id,
            "competition_id": competition,
            "jurisdiction": "GB",
            "requested_action": "LIVE_VIEW",
            "device_id": "dev_1",
        }
        body.update(over)
        return client.post("/v1/rights/reserve", json=body, headers={CSRF_HEADER: csrf})

    def test_four_stream_then_the_fifth_is_refused_and_a_release_admits_it(self, store):
        """The member journey, driven by fixture identifiers the wall published
        rather than by strings this test invented."""
        _, client = boot(store)
        me = member(client, store)
        csrf = me["csrf_token"]
        provenance(store, "alpha")
        season = persist_competition(store)
        for index in range(5):
            persist_fixture(store, fixture_id=f"fix_wall_{index}", season_id=season)
        grant_licence(store, me["customer_id"], max_concurrent_streams=4)

        published = [row["fixture_id"] for row in client.get("/v1/wall/fixtures").json()["rows"]]
        assert len(published) == 5

        held = [
            self._reserve(client, csrf, fixture_id, LICENCE_COMPETITION).json()
            for fixture_id in published[:4]
        ]
        assert [out["reserved"] for out in held] == [True, True, True, True]

        fifth = self._reserve(client, csrf, published[4], LICENCE_COMPETITION).json()
        assert fifth["reserved"] is False
        assert "STREAM_CAPACITY_REACHED" in fifth["decision"]["reason_codes"]

        client.delete(f"/v1/rights/reservations/{held[1]['slot_id']}", headers={CSRF_HEADER: csrf})
        readmitted = self._reserve(client, csrf, published[4], LICENCE_COMPETITION).json()

        assert readmitted["reserved"] is True

    def test_a_reservation_is_held_against_the_real_fixture_identifier(self, store):
        """The slot's content is the fixture, so "what was playing" resolves to
        a record rather than to a client-invented string."""
        _, client = boot(store)
        me = member(client, store)
        csrf = me["csrf_token"]
        provenance(store, "alpha")
        fixture_id = persist_fixture(store)
        grant_licence(store, me["customer_id"])

        self._reserve(client, csrf, fixture_id, LICENCE_COMPETITION)

        [slot] = client.get("/v1/rights/reservations").json()
        assert slot["content_id"] == fixture_id

    def test_the_match_competition_id_is_not_a_licence_key_and_fails_closed(self, store):
        """Two namespaces that look alike. A match-domain `cmp_` identifier is
        not a rights holder's licence term, and passing one must refuse rather
        than match — the type system cannot catch this, so the behaviour is
        pinned instead."""
        _, client = boot(store)
        me = member(client, store)
        csrf = me["csrf_token"]
        provenance(store, "alpha")
        fixture_id = persist_fixture(store, season_id=persist_competition(store))
        grant_licence(store, me["customer_id"])

        [row] = client.get("/v1/wall/fixtures").json()["rows"]
        refused = self._reserve(client, csrf, fixture_id, row["competition_id"]).json()

        assert row["competition_id"] == "cmp_wall"
        assert refused["reserved"] is False
        assert "COMPETITION_NOT_COVERED" in refused["decision"]["reason_codes"]
        assert refused["decision"]["mode"] == "METADATA_ONLY"

    def test_a_fixture_existing_says_nothing_about_streaming_it(self, store):
        """The separation the wall depends on: discovery and capacity are
        different questions, and a member with no licence still sees the match."""
        _, client = boot(store)
        member(client, store)
        provenance(store, "alpha")
        persist_fixture(store)

        rows = client.get("/v1/wall/fixtures").json()["rows"]
        decision = client.post(
            "/v1/rights/decide",
            json={
                "fixture_id": rows[0]["fixture_id"],
                "competition_id": LICENCE_COMPETITION,
                "jurisdiction": "GB",
                "requested_action": "LIVE_VIEW",
                "device_id": "dev_1",
            },
        ).json()

        assert len(rows) == 1
        assert decision["decision"] == "FALLBACK"
        assert decision["stream_capacity"] == 0
