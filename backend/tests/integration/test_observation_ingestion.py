"""M6.5-C ingestion, attacked at the three dispositions and the boundary.

The properties, and the reader-facing failure each prevents:

* **A redelivery is not a second report.** A reconnecting feed replays its
  buffer; a second evidence node from one payload would be counted by the
  independence engine as corroboration, and a fact would be confirmed by one
  provider saying it twice.
* **A revision destroys nothing.** Both payloads survive, linked, so *what did
  this provider tell us and when* has a complete answer rather than a current
  one.
* **`REVISION_APPENDED` is not acceptance.** No claim is superseded, no truth
  status moves. A feed that could adjudicate itself is a feed that can confirm
  anything by filing it twice.
* **Nothing here decides between providers.** Two feeds under one external key
  produce two independent chains, because the key is scoped to the source.
"""

from __future__ import annotations

import threading
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import Engine, create_engine, event, func, insert, select

from nqfin.domain.enums import EvidenceKind, Stance, TruthStatus
from nqfin.domain.ids import MentionId, SourceId
from nqfin.ingestion.observations import (
    ObservationDisposition,
    ObservationDraft,
    ObservationIngestionRequest,
    PayloadNotCanonicalisableError,
    canonical_payload,
    payload_digest,
)
from nqfin.match.clocks import ClockReading, EventAt, IngestedAt, PublishedAt
from nqfin.match.fixture import FixtureState
from nqfin.match.ids import new_fixture_id
from nqfin.match.lineage import heads
from nqfin.match.models import Fixture, ObservationKind
from nqfin.match.period import Period
from nqfin.persistence.match_store import append_fixture, load_fixture_observations
from nqfin.persistence.observation_store import (
    ObservationIngestionError,
    ingest_observation,
    ingestion_chain,
)
from nqfin.persistence.store import create_schema
from nqfin.persistence.tables import (
    assertions_table,
    claims_table,
    evidence_table,
    match_observation_ingestions_table,
    sources_table,
    supersessions_table,
)

NOW = datetime(2026, 8, 6, 19, 0, tzinfo=UTC)
NAMESPACE = "alpha:events:v3"

_OPENED: list[Engine] = []


@pytest.fixture(autouse=True)
def _dispose_engines():
    yield
    while _OPENED:
        _OPENED.pop().dispose()


def _engine(url: str) -> Engine:
    engine = create_engine(url)
    _OPENED.append(engine)

    @event.listens_for(engine, "connect")
    def _foreign_keys(dbapi_connection, _record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    return engine


@pytest.fixture
def store(tmp_path):
    url = f"sqlite+pysqlite:///{tmp_path / 'ingest.db'}"
    engine = _engine(url)
    create_schema(engine)
    with engine.begin() as conn:
        for provider in ("alpha", "beta"):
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
    fixture = Fixture(
        id=new_fixture_id(),
        home_club_mention_id=MentionId("men_home"),
        away_club_mention_id=MentionId("men_away"),
        source_id=SourceId("src_alpha"),
        # A fixture the calendar feed filed earlier, standing in for whatever
        # created it. Ingestion does not create fixtures; that is stated in the
        # engineering contract as an open gap rather than assumed away.
        evidence_id=_seed_evidence(engine, "alpha", "calendar"),
        published_at=PublishedAt(NOW - timedelta(days=1)),
        ingested_at=IngestedAt(NOW - timedelta(days=1)),
    )
    with engine.begin() as conn:
        append_fixture(conn, fixture)
    return engine, fixture


def _seed_evidence(engine: Engine, provider: str, tag: str) -> str:
    identifier = f"evd_{provider}_{tag}"
    with engine.begin() as conn:
        conn.execute(
            insert(evidence_table),
            {
                "id": identifier,
                "kind": EvidenceKind.LICENSED_FEED_RECORD.value,
                "source_id": f"src_{provider}",
                "summary": f"{provider} {tag}",
                "permission": "background_only",
                "content_hash": None,
                "obtained_at": NOW,
                "created_at": NOW,
            },
        )
    return identifier


def _request(
    fixture: Fixture,
    *,
    provider: str = "alpha",
    key: str = "alpha:ev:1",
    namespace: str = NAMESPACE,
    payload: dict | None = None,
    **draft_overrides: object,
) -> ObservationIngestionRequest:
    draft_payload: dict[str, object] = {
        "fixture_id": fixture.id,
        "kind": ObservationKind.GOAL,
        "statement": "alpha reports a goal for the home side at 62:14",
        "published_at": PublishedAt(NOW),
        "reading": ClockReading(period=Period.SECOND_HALF, elapsed_seconds=3734),
        "subject_mention_id": MentionId("men_scorer"),
    }
    draft_payload.update(draft_overrides)
    return ObservationIngestionRequest(
        source_id=SourceId(f"src_{provider}"),
        provider_namespace=namespace,
        external_event_key=key,
        payload=payload if payload is not None else {"type": "goal", "minute": 62, "second": 14},
        draft=ObservationDraft(**draft_payload),  # type: ignore[arg-type]
    )


# ---------------------------------------------------------------------------
# The canonical digest
# ---------------------------------------------------------------------------


class TestThePayloadDigest:
    def test_key_order_and_whitespace_are_not_content(self):
        """Transport artefacts with no possible meaning. Treating them as
        content would make every redelivery a revision, and the revision chain
        would become a log of the provider's serialiser."""
        assert payload_digest({"a": 1, "b": 2}) == payload_digest({"b": 2, "a": 1})

    def test_a_changed_value_changes_the_digest(self):
        assert payload_digest({"minute": 62}) != payload_digest({"minute": 61})

    def test_nesting_is_canonicalised_all_the_way_down(self):
        assert payload_digest({"o": {"a": 1, "b": [1, {"y": 2, "x": 3}]}}) == payload_digest(
            {"o": {"b": [1, {"x": 3, "y": 2}], "a": 1}}
        )

    def test_an_aware_timestamp_is_normalised_to_utc(self):
        """Two feeds reporting one instant in different offsets are reporting
        one instant. Digesting the local rendering would file a revision every
        time a provider changed its timezone configuration."""
        utc = datetime(2026, 8, 6, 19, 0, tzinfo=UTC)
        elsewhere = utc.astimezone(tz=_plus_two())

        assert payload_digest({"at": utc}) == payload_digest({"at": elsewhere})

    def test_a_naive_timestamp_is_refused_rather_than_assumed(self):
        with pytest.raises(PayloadNotCanonicalisableError, match="naive"):
            payload_digest({"at": NOW.replace(tzinfo=None)})

    def test_a_set_is_refused_because_its_order_is_not_stable(self):
        with pytest.raises(PayloadNotCanonicalisableError, match="not stable"):
            payload_digest({"tags": {"a", "b"}})

    def test_nan_is_refused_because_it_never_equals_itself(self):
        """A payload containing NaN would file a revision against itself on
        every redelivery, forever."""
        with pytest.raises(PayloadNotCanonicalisableError):
            payload_digest({"x": float("nan")})

    def test_an_arbitrary_object_is_refused_rather_than_repr_digested(self):
        """A `default=str` fallback would digest a memory address, so the same
        payload would digest differently on every call."""

        class Opaque:
            pass

        with pytest.raises(PayloadNotCanonicalisableError, match="Opaque"):
            payload_digest({"thing": Opaque()})

    def test_number_formatting_counts_and_that_is_the_safe_direction(self):
        """Stated as behaviour because it is a known limit. A provider that
        starts emitting 1.0 where it emitted 1 files a revision — noise. The
        alternative is a digest that decides which differences do not matter,
        and every such decision is a way for a real change to arrive as a
        replay and be discarded."""
        assert payload_digest({"n": 1}) != payload_digest({"n": 1.0})

    def test_a_date_and_a_decimal_are_rendered_exactly(self):
        """A `Decimal` is digested as its own string rather than as a float:
        the decimal is exact and the float is not, so digesting the float would
        make 0.10 and its nearest double collide — two different payloads
        reading as a replay of each other."""
        from datetime import date
        from decimal import Decimal

        assert payload_digest({"d": date(2026, 8, 6)}) == payload_digest({"d": date(2026, 8, 6)})
        assert payload_digest({"x": Decimal("0.10")}) != payload_digest({"x": Decimal("0.1")})
        assert payload_digest({"x": Decimal("0.1")}) != payload_digest({"x": 0.1})

    def test_the_bytes_that_were_compared_are_inspectable(self):
        """So a disagreement about whether two payloads are the same can be
        settled by looking, rather than by two hex strings that differ for a
        reason nobody can see."""
        assert canonical_payload({"b": 2, "a": 1}) == b'{"a":1,"b":2}'


def _plus_two():
    from datetime import timezone

    return timezone(timedelta(hours=2))


# ---------------------------------------------------------------------------
# The three dispositions
# ---------------------------------------------------------------------------


class TestCreated:
    def test_one_payload_becomes_source_evidence_claim_assertion_and_observation(self, store):
        engine, fixture = store

        with engine.begin() as conn:
            result = ingest_observation(conn, _request(fixture), now=NOW)

        assert result.disposition is ObservationDisposition.CREATED
        assert result.predecessor_evidence_id is None
        assert len(result.assertion_ids) == 1

        with engine.connect() as conn:
            evidence = (
                conn.execute(
                    select(evidence_table).where(evidence_table.c.id == result.evidence_id)
                )
                .mappings()
                .one()
            )
            claim = (
                conn.execute(select(claims_table).where(claims_table.c.id == result.claim_id))
                .mappings()
                .one()
            )
            assertion = (
                conn.execute(
                    select(assertions_table).where(assertions_table.c.id == result.assertion_ids[0])
                )
                .mappings()
                .one()
            )
            observations = load_fixture_observations(conn, fixture.id)

        assert evidence["kind"] == EvidenceKind.LICENSED_FEED_RECORD.value
        assert evidence["source_id"] == "src_alpha"
        assert claim["status"] == TruthStatus.UNRESOLVED.value
        assert assertion["stance"] == Stance.SUPPORTS.value
        assert [o.id for o in observations] == [result.observation_id]
        assert observations[0].evidence_id == result.evidence_id

    def test_a_feed_cannot_file_a_payload_that_confirms_itself(self, store):
        """An ingestion credential can pour evidence in all day and can never
        confirm a fact (ADR-0008). The claim's status is not an input."""
        engine, fixture = store

        with engine.begin() as conn:
            result = ingest_observation(conn, _request(fixture), now=NOW)

        with engine.connect() as conn:
            status = conn.execute(
                select(claims_table.c.status).where(claims_table.c.id == result.claim_id)
            ).scalar_one()

        assert status == TruthStatus.UNRESOLVED.value

    def test_the_claim_carries_no_proposition(self, store):
        """A structured proposition needs a relationship predicate, and the
        match vocabulary has none. Minting one here would admit a predicate
        without the ADR-0017 tests."""
        from nqfin.persistence.tables import claim_propositions_table

        engine, fixture = store
        with engine.begin() as conn:
            ingest_observation(conn, _request(fixture), now=NOW)

        with engine.connect() as conn:
            assert (
                conn.execute(
                    select(func.count()).select_from(claim_propositions_table)
                ).scalar_one()
                == 0
            )


class TestIdempotentReplay:
    def test_the_same_payload_under_the_same_key_writes_nothing(self, store):
        """A reconnecting feed replays its buffer. A second evidence node would
        be counted by the independence engine as a second report, and one
        provider would confirm a fact by saying it twice."""
        engine, fixture = store

        with engine.begin() as conn:
            first = ingest_observation(conn, _request(fixture), now=NOW)
        with engine.begin() as conn:
            second = ingest_observation(conn, _request(fixture), now=NOW + timedelta(minutes=5))

        assert second.disposition is ObservationDisposition.IDEMPOTENT_REPLAY
        assert not second.wrote_anything
        assert first.wrote_anything
        assert (second.evidence_id, second.claim_id) == (first.evidence_id, first.claim_id)
        assert second.assertion_ids == first.assertion_ids
        assert second.observation_id == first.observation_id

        with engine.connect() as conn:
            assert (
                conn.execute(select(func.count()).select_from(evidence_table)).scalar_one() == 2
            )  # the calendar evidence, and one ingestion
            assert len(load_fixture_observations(conn, fixture.id)) == 1

    def test_a_reordered_payload_is_still_a_replay(self, store):
        engine, fixture = store

        with engine.begin() as conn:
            first = ingest_observation(conn, _request(fixture, payload={"a": 1, "b": 2}), now=NOW)
        with engine.begin() as conn:
            second = ingest_observation(conn, _request(fixture, payload={"b": 2, "a": 1}), now=NOW)

        assert second.disposition is ObservationDisposition.IDEMPOTENT_REPLAY
        assert second.evidence_id == first.evidence_id


class TestRevisionAppended:
    def test_both_payloads_survive_and_are_linked(self, store):
        engine, fixture = store

        with engine.begin() as conn:
            first = ingest_observation(conn, _request(fixture), now=NOW)
        with engine.begin() as conn:
            second = ingest_observation(
                conn,
                _request(
                    fixture,
                    payload={"type": "goal", "minute": 61, "second": 5},
                    statement="alpha restamps the goal to 61:05",
                    reading=ClockReading(period=Period.SECOND_HALF, elapsed_seconds=3665),
                ),
                now=NOW + timedelta(minutes=2),
            )

        assert second.disposition is ObservationDisposition.REVISION_APPENDED
        assert second.predecessor_evidence_id == first.evidence_id
        assert second.evidence_id != first.evidence_id
        assert second.claim_id != first.claim_id

        with engine.connect() as conn:
            stored = load_fixture_observations(conn, fixture.id)
            chain = ingestion_chain(conn, _request(fixture))

        assert len(stored) == 2, "the superseded observation is still stored"
        assert [o.id for o in heads(stored)] == [second.observation_id]
        assert [row["evidence_id"] for row in chain] == [first.evidence_id, second.evidence_id]

    def test_a_revision_is_not_acceptance(self, store):
        """The distinction the whole disposition rests on. Both accounts being
        on the record is not the same statement as the second one being right,
        and a feed that could supersede its own claim could confirm anything by
        filing it twice."""
        engine, fixture = store

        with engine.begin() as conn:
            first = ingest_observation(conn, _request(fixture), now=NOW)
        with engine.begin() as conn:
            second = ingest_observation(
                conn,
                _request(fixture, payload={"type": "goal", "minute": 61}),
                now=NOW + timedelta(minutes=2),
            )

        with engine.connect() as conn:
            supersessions = conn.execute(
                select(func.count()).select_from(supersessions_table)
            ).scalar_one()
            statuses = conn.execute(select(claims_table.c.status)).scalars().all()

        assert supersessions == 0, "no claim was superseded"
        assert set(statuses) == {TruthStatus.UNRESOLVED.value}
        assert first.claim_id != second.claim_id

    def test_the_revision_evidence_is_not_recorded_as_derived_from_its_predecessor(self, store):
        """A corrected payload is not a republication of the one it corrects —
        the provider authored both. Independence already collapses them by
        source root, so a derivation edge would add nothing and misstate the
        relationship in the one graph that exists to state it precisely."""
        from nqfin.persistence.tables import evidence_derivation_table

        engine, fixture = store
        with engine.begin() as conn:
            ingest_observation(conn, _request(fixture), now=NOW)
        with engine.begin() as conn:
            ingest_observation(
                conn,
                _request(fixture, payload={"type": "goal", "minute": 61}),
                now=NOW + timedelta(minutes=2),
            )

        with engine.connect() as conn:
            assert (
                conn.execute(
                    select(func.count()).select_from(evidence_derivation_table)
                ).scalar_one()
                == 0
            )

    def test_a_third_payload_extends_the_chain_rather_than_forking_it(self, store):
        engine, fixture = store
        digests = []

        for minute in (62, 61, 63):
            with engine.begin() as conn:
                result = ingest_observation(
                    conn,
                    _request(fixture, payload={"type": "goal", "minute": minute}),
                    now=NOW + timedelta(minutes=minute),
                )
            digests.append(result.evidence_id)

        with engine.connect() as conn:
            chain = ingestion_chain(conn, _request(fixture))
            stored = load_fixture_observations(conn, fixture.id)

        assert [row["evidence_id"] for row in chain] == digests
        assert len(heads(stored)) == 1

    def test_a_provider_reverting_to_an_earlier_payload_is_a_replay_not_a_revision(self, store):
        """A known consequence of keying on the digest, stated rather than
        discovered: a feed that restamps 62 to 61 and then back to 62 finds its
        original payload and returns it. The revision chain records that both
        accounts exist, not how many times each was sent — and the alternative,
        an append per delivery, would make a flapping feed look like a provider
        correcting itself dozens of times."""
        engine, fixture = store

        with engine.begin() as conn:
            first = ingest_observation(conn, _request(fixture, payload={"minute": 62}), now=NOW)
        with engine.begin() as conn:
            ingest_observation(
                conn, _request(fixture, payload={"minute": 61}), now=NOW + timedelta(minutes=1)
            )
        with engine.begin() as conn:
            back = ingest_observation(
                conn, _request(fixture, payload={"minute": 62}), now=NOW + timedelta(minutes=2)
            )

        assert back.disposition is ObservationDisposition.IDEMPOTENT_REPLAY
        assert back.evidence_id == first.evidence_id


# ---------------------------------------------------------------------------
# The boundary
# ---------------------------------------------------------------------------


class TestTheKeyIsScopedToTheProvider:
    def test_two_providers_using_one_external_key_produce_two_chains(self, store):
        """Dropping `source_id` from the key would collapse two providers'
        accounts of one incident into one record, and the second provider's
        write would be discarded at the point of capture."""
        engine, fixture = store

        with engine.begin() as conn:
            alpha = ingest_observation(conn, _request(fixture, key="ev:1"), now=NOW)
        with engine.begin() as conn:
            beta = ingest_observation(
                conn,
                _request(
                    fixture,
                    provider="beta",
                    key="ev:1",
                    statement="beta reports the same goal at 62:09",
                ),
                now=NOW,
            )

        assert alpha.disposition is ObservationDisposition.CREATED
        assert beta.disposition is ObservationDisposition.CREATED
        assert beta.predecessor_evidence_id is None

        with engine.connect() as conn:
            stored = load_fixture_observations(conn, fixture.id)

        assert len(heads(stored)) == 2, "neither provider's account displaced the other"

    def test_one_provider_using_one_key_in_two_namespaces_produces_two_chains(self, store):
        """Without the namespace, a provider's event keys collide with its own
        fixture keys, or with those of a feed it later migrated to."""
        engine, fixture = store

        with engine.begin() as conn:
            first = ingest_observation(conn, _request(fixture, namespace="alpha:v3"), now=NOW)
        with engine.begin() as conn:
            second = ingest_observation(conn, _request(fixture, namespace="alpha:v4"), now=NOW)

        assert second.disposition is ObservationDisposition.CREATED
        assert second.evidence_id != first.evidence_id


class TestConcurrentDelivery:
    def test_two_processes_delivering_one_payload_create_exactly_one(self, store):
        """A read-then-write guard loses this race by design: both find no row,
        both proceed, and one payload becomes two evidence nodes that the
        independence engine counts as two reports.

        **The property is "exactly one delivery creates", not "the loser
        raises".** Two legitimate shapes reach that outcome, and which one
        occurs is a scheduling detail:

        * the transactions overlap, both insert, and uniqueness refuses one;
        * they serialise, the second reads the winner's row and replays.

        An earlier version asserted the first shape only. It passed alone and
        failed intermittently in the full suite, because under load the
        barrier releases and one thread can finish before the other starts —
        which is not a defect, and the invariant held in every one of 150
        loaded trials. A test that demands a particular interleaving reports a
        scheduling accident as a broken guarantee, and the next person to see
        it red learns to re-run rather than to look.

        What must never happen is two creations, and that is what is asserted.
        """
        engine, fixture = store
        url = str(engine.url)

        barrier = threading.Barrier(2)
        outcomes: list[str] = []
        lock = threading.Lock()

        def deliver() -> None:
            own = _engine(url)
            request = _request(fixture)
            barrier.wait()
            try:
                with own.begin() as conn:
                    outcome = ingest_observation(conn, request, now=NOW).disposition.value
            except Exception:
                outcome = "refused"
            with lock:
                outcomes.append(outcome)

        threads = [threading.Thread(target=deliver) for _ in range(2)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()

        assert outcomes.count(ObservationDisposition.CREATED.value) == 1
        assert sorted(outcomes) in (
            [ObservationDisposition.CREATED.value, "refused"],
            [ObservationDisposition.CREATED.value, ObservationDisposition.IDEMPOTENT_REPLAY.value],
        )
        with engine.connect() as conn:
            assert len(load_fixture_observations(conn, fixture.id)) == 1

    def test_the_storage_tier_declares_the_uniqueness_the_race_relies_on(self, store):
        """The teeth the concurrent test cannot guarantee it exercises.

        If the race serialises, the application's own read short-circuits and
        no constraint is ever reached — so on its own the test above passes
        against a schema with no uniqueness at all. Verified by mutation:
        removing both constraints left every behavioural test in this file
        green.

        An earlier version of this check inserted a forged duplicate row and
        asserted `IntegrityError`. It passed for the wrong reason. The forged
        row named an `evidence_id` that did not exist, so the database refused
        it on a **foreign key** and never evaluated uniqueness at all — a green
        assertion about a constraint the test had not reached.

        Two constraints carry the guarantee together, and both are named
        because removing either leaves the other covering a first delivery:

        * `uq_..._payload` — one row per (source, namespace, key, digest), so a
          replayed payload cannot become a second evidence node;
        * `uq_..._opening` — one chain root per (source, namespace, key), so
          two concurrent first deliveries cannot both open a chain.
        """
        table = match_observation_ingestions_table
        constraints = {c.name: c for c in table.constraints if c.name}
        indexes = {i.name for i in table.indexes}

        assert "uq_match_observation_ingestions_payload" in constraints
        assert "uq_match_observation_ingestions_opening" in indexes

        # `source_id` is load-bearing: without it two providers' accounts of one
        # incident collide and the second is discarded at the point of capture,
        # which is the failure this milestone exists to prevent.
        assert {
            column.name for column in constraints["uq_match_observation_ingestions_payload"].columns
        } == {"source_id", "provider_namespace", "external_event_key", "payload_digest"}

    def test_the_loser_of_the_race_finds_the_winners_record_on_retry(self, store):
        """What the caller does with the refusal. The retry is a replay, not a
        second creation, so a client that retries on conflict converges rather
        than duplicating."""
        engine, fixture = store

        with engine.begin() as conn:
            winner = ingest_observation(conn, _request(fixture), now=NOW)
        with engine.begin() as conn:
            retry = ingest_observation(conn, _request(fixture), now=NOW + timedelta(seconds=1))

        assert retry.disposition is ObservationDisposition.IDEMPOTENT_REPLAY
        assert retry.evidence_id == winner.evidence_id


class TestAtomicity:
    def test_a_failure_after_the_evidence_leaves_no_evidence(self, store):
        """The failure point M6.5-B's crash tests name. Separate transactions
        would leave an evidence node no claim asserts, no observation cites and
        no index row keys — invisible to every reader, and unreachable by the
        next redelivery, which would key on the event and create a second."""
        engine, fixture = store
        before = _counts(engine)

        with pytest.raises(RuntimeError, match="deliberate"):
            _ingest_then_fail(engine, fixture)

        assert _counts(engine) == before

    def test_the_next_delivery_after_a_rolled_back_one_creates_cleanly(self, store):
        engine, fixture = store

        with pytest.raises(RuntimeError, match="deliberate"):
            _ingest_then_fail(engine, fixture)

        with engine.begin() as conn:
            result = ingest_observation(conn, _request(fixture), now=NOW)

        assert result.disposition is ObservationDisposition.CREATED


def _ingest_then_fail(engine: Engine, fixture: Fixture) -> None:
    """Ingest, then raise before the transaction commits.

    A raise rather than a mocked failure: the point is that every one of the
    five writes has already been issued when the transaction is abandoned, so
    what survives is decided by the transaction and by nothing else.
    """
    with engine.begin() as conn:
        ingest_observation(conn, _request(fixture), now=NOW)
        raise RuntimeError("deliberate failure after every write")


def _counts(engine: Engine) -> tuple[int, ...]:
    with engine.connect() as conn:
        return tuple(
            conn.execute(select(func.count()).select_from(table)).scalar_one()
            for table in (
                evidence_table,
                claims_table,
                assertions_table,
                match_observation_ingestions_table,
            )
        )


class TestTheIngestionIndexIsGuardedOnRead:
    def test_a_chain_whose_opening_payload_is_missing_is_refused(self, store):
        """Defence in depth against a bulk import run with foreign keys off,
        which is how bulk imports are routinely run. A chain with no opening
        has no derivable head, and answering with an arbitrary row would be a
        silently wrong account of what a provider said."""
        engine, fixture = store

        with engine.begin() as conn:
            ingest_observation(conn, _request(fixture), now=NOW)
        with engine.begin() as conn:
            ingest_observation(
                conn,
                _request(fixture, payload={"minute": 61}),
                now=NOW + timedelta(minutes=1),
            )

        careless = create_engine(str(engine.url))
        _OPENED.append(careless)
        with careless.begin() as conn:
            conn.execute(
                match_observation_ingestions_table.delete().where(
                    match_observation_ingestions_table.c.predecessor_evidence_id.is_(None)
                )
            )

        with engine.connect() as conn, pytest.raises(ObservationIngestionError, match="not stored"):
            ingestion_chain(conn, _request(fixture))

    def test_a_chain_broken_in_the_middle_is_refused_rather_than_answered(self, store):
        """Deleting the middle of a chain leaves two rows neither of which is
        replaced, so "what did this provider last say" has two answers. That is
        what a retention job pruning by age does, and returning either answer
        would be a silently wrong account of a provider's reporting."""
        engine, fixture = store
        recorded = []

        for minute in (62, 61, 63):
            with engine.begin() as conn:
                recorded.append(
                    ingest_observation(
                        conn,
                        _request(fixture, payload={"minute": minute}),
                        now=NOW + timedelta(minutes=minute),
                    ).evidence_id
                )

        careless = create_engine(str(engine.url))
        _OPENED.append(careless)
        with careless.begin() as conn:
            conn.execute(
                match_observation_ingestions_table.delete().where(
                    match_observation_ingestions_table.c.evidence_id == recorded[1]
                )
            )

        with engine.connect() as conn, pytest.raises(ObservationIngestionError, match="2 heads"):
            ingestion_chain(conn, _request(fixture))

    def test_nothing_is_returned_for_a_key_that_was_never_ingested(self, store):
        engine, fixture = store

        with engine.connect() as conn:
            assert ingestion_chain(conn, _request(fixture)) == ()


class TestNothingHereMintsACanonicalIdentity:
    def test_the_result_carries_no_match_event_identity(self):
        """M6.5-C records what a provider said. Minting a `MatchEventId`, a
        `ProviderEventId` or an `EventAssertionId` would pre-commit the
        reconciliation policy M6.5-D exists to argue about."""
        from nqfin.ingestion.observations import ObservationIngestionResult

        fields = set(ObservationIngestionResult.__dataclass_fields__)

        assert not fields & {
            "match_event_id",
            "provider_event_id",
            "event_assertion_id",
            "canonical_event_id",
            "score",
            "accepted",
        }
        assert "predecessor_evidence_id" in fields  # positive control

    def test_the_ingestion_index_stores_no_verdict(self):
        columns = set(match_observation_ingestions_table.c.keys())

        assert not columns & {"status", "accepted", "verdict", "canonical", "is_head", "score"}
        assert "payload_digest" in columns  # positive control


class TestTheObservationIsBornWithItsFeedKey:
    def test_the_key_is_recorded_qualified_by_its_namespace(self, store):
        """Two things at once. M6.5-B's opening index then applies as well, so
        the storage tier refuses a second opening even if a caller reaches
        `append_observation` directly — and the bare key is not stored alone,
        because a provider that migrates feeds reissues its numbering and
        `ev:1` in two namespaces is two events."""
        engine, fixture = store

        with engine.begin() as conn:
            ingest_observation(conn, _request(fixture, key="ev:77", namespace="alpha:v3"), now=NOW)

        with engine.connect() as conn:
            (observation,) = load_fixture_observations(conn, fixture.id)

        assert observation.provider_event_ref == "alpha:v3/ev:77"

    def test_a_state_change_payload_carries_its_state(self, store):
        engine, fixture = store

        with engine.begin() as conn:
            ingest_observation(
                conn,
                _request(
                    fixture,
                    key="alpha:state:1",
                    kind=ObservationKind.FIXTURE_STATE_CHANGE,
                    fixture_state=FixtureState.LIVE,
                    statement="alpha reports kickoff",
                    reading=None,
                    event_at=EventAt(NOW),
                ),
                now=NOW,
            )

        with engine.connect() as conn:
            (observation,) = load_fixture_observations(conn, fixture.id)

        assert observation.fixture_state is FixtureState.LIVE
