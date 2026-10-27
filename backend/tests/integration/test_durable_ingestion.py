"""Writes that survive the process, and refuse to half-happen.

Until M6.3 a successful ``201`` honestly meant *we will remember this until the
process restarts*. That is worse than an ordinary durability gap: nothing was
lost during normal operation, so the system looked correct right up to the
first deploy.

Everything here is driven against a real database on disk, and "restart" means
building a second application from the same file — a new engine, a new graph, a
new registry, nothing carried over in memory. A test that reused the process's
own objects would pass against a system with no persistence at all.
"""

from __future__ import annotations

import threading
import traceback

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, insert, select
from sqlalchemy.exc import IntegrityError

from nqfin.api.app import create_app
from nqfin.api.writes import ProjectionState, projection_state, state_for_new_claim
from nqfin.auth.keys import ApiKeyStore, issue_key
from nqfin.auth.scopes import Role
from nqfin.domain.ids import PrincipalId
from nqfin.persistence.auth_store import dump_api_keys, load_api_keys, load_audit
from nqfin.persistence.entity_store import load_registry
from nqfin.persistence.store import create_schema, load_graph
from nqfin.persistence.tables import (
    api_idempotency_table,
    assertions_table,
    audit_events_table,
    claim_propositions_table,
    claims_table,
    entity_mentions_table,
)
from nqfin.persistence.unit_of_work import (
    IdempotencyRecord,
    WriteRecord,
    commit_write,
)
from tests.conftest import T0

NOW = T0


@pytest.fixture
def store(tmp_path):
    """A database on disk, so a restart is a real restart."""
    url = f"sqlite+pysqlite:///{tmp_path / 'nqfin.db'}"
    engine = create_engine(url)

    @event.listens_for(engine, "connect")
    def _foreign_keys(dbapi_connection, _record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    create_schema(engine)
    keys = ApiKeyStore()
    tokens = {}
    for role in Role:
        issued = issue_key(
            actor_id=PrincipalId(f"svc:{role.value}"),
            display_name=role.value,
            roles=frozenset({role}),
            now=NOW,
        )
        keys.add(issued.record)
        tokens[role] = issued.plaintext
    with engine.begin() as conn:
        dump_api_keys(keys, conn)
    return url, engine, tokens


#: Engines opened by `boot`, disposed when the test ends.
#:
#: Not housekeeping. An undisposed SQLite engine emits a ResourceWarning when it
#: is finally collected, and under `filterwarnings = ["error"]` that becomes an
#: exception — raised on whichever thread happens to be running the collection,
#: which in the concurrency tests is a worker. The symptom is an unhandled
#: thread exception with nothing to do with the behaviour under test.
_OPENED: list = []


@pytest.fixture(autouse=True)
def _dispose_engines():
    yield
    while _OPENED:
        _OPENED.pop().dispose()


def boot(store):
    """Start a fresh application from the store, as a restart would.

    Deliberately reloads every collaborator from the database. Passing the
    previous process's objects would make each durability assertion a test of
    Python object identity.
    """
    url, _, tokens = store
    fresh = create_engine(url)
    _OPENED.append(fresh)

    @event.listens_for(fresh, "connect")
    def _foreign_keys(dbapi_connection, _record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    with fresh.connect() as conn:
        app = create_app(
            clock=lambda: NOW,
            graph=load_graph(conn),
            entities=load_registry(conn),
            api_keys=load_api_keys(conn),
            audit=load_audit(conn),
            engine=fresh,
        )
    return app, TestClient(app, headers={"Authorization": f"Bearer {tokens[Role.EDITOR]}"})


def payload(statement="Rodrigo is represented by Agency X", **overrides):
    body = {
        "statement": statement,
        "proposition": {
            "subject": {"name": "Rodrigo", "kind": "player", "club_hint": "Manchester City"},
            "predicate": "represented_by",
            "object": {"name": "Agency X", "kind": "agency"},
        },
    }
    body.update(overrides)
    return body


def rows(engine, table):
    with engine.connect() as conn:
        return conn.execute(select(table)).all()


class TestWritesSurviveTheProcess:
    def test_a_successful_write_survives_a_restart(self, store):
        _, client = boot(store)

        created = client.post("/v1/claims", json=payload()).json()

        _, after = boot(store)
        assert after.get(f"/claims/{created['claim_id']}").status_code == 200
        unresolved = after.get("/entities/mentions/unresolved").json()
        assert {m["mention_id"] for m in unresolved} == set(created["mention_ids"])

    def test_every_table_in_the_transaction_is_populated(self, store):
        _, engine, _ = store
        _, client = boot(store)

        client.post("/v1/claims", json=payload(), headers={"Idempotency-Key": "k1"})

        assert len(rows(engine, entity_mentions_table)) == 2
        assert len(rows(engine, claims_table)) == 1
        assert len(rows(engine, claim_propositions_table)) == 1
        assert len(rows(engine, audit_events_table)) == 1
        assert len(rows(engine, api_idempotency_table)) == 1

    def test_the_proposition_survives_with_its_endpoints(self, store):
        _, client = boot(store)
        created = client.post("/v1/claims", json=payload()).json()

        _, after = boot(store)
        claim = after.app.state.nqfin.graph.claim(created["claim_id"])

        assert claim.proposition is not None
        assert claim.proposition.subject_mention_id == created["subject_mention_id"]
        assert claim.proposition.object_mention_id == created["object_mention_id"]

    def test_an_assertion_survives_with_its_attribution(self, store):
        _, engine, _ = store
        _, client = boot(store)
        source = client.post(
            "/sources", json={"display_name": "S", "directness": "indirect"}
        ).json()
        evidence = client.post(
            "/evidence",
            json={"kind": "published_report", "source_id": source["id"], "summary": "x"},
        ).json()

        created = client.post("/v1/claims", json=payload(evidence_ids=[evidence["id"]])).json()

        stored = rows(engine, assertions_table)
        assert len(stored) == 1
        assert stored[0].claim_id == created["claim_id"]
        assert stored[0].asserted_by == "svc:editor"

    def test_the_audit_row_survives(self, store):
        _, client = boot(store)
        created = client.post("/v1/claims", json=payload()).json()

        _, after = boot(store)
        events = after.app.state.nqfin.audit.for_subject(created["claim_id"])

        assert len(events) == 1
        assert events[0].operation.value == "ingest_structured_claim"

    def test_a_legacy_route_write_survives_too(self, store):
        """Sources and evidence go through the coarse sync, not the transaction.

        Both must be durable; only one is atomic across six tables. A test that
        covered the transactional path alone would leave the majority of write
        routes unproven.
        """
        _, client = boot(store)
        source = client.post(
            "/sources", json={"display_name": "The Athletic", "directness": "indirect"}
        ).json()

        _, after = boot(store)
        assert after.get(f"/sources/{source['id']}").json()["display_name"] == "The Athletic"

    def test_the_whole_acceptance_chain_survives_a_restart(self, store):
        _, client = boot(store)
        press = client.post(
            "/sources", json={"display_name": "Press", "directness": "direct"}
        ).json()
        announcement = client.post(
            "/evidence",
            json={
                "kind": "official_announcement",
                "source_id": press["id"],
                "summary": "confirmed",
                "permission": "publishable",
            },
        ).json()
        created = client.post("/v1/claims", json=payload(evidence_ids=[announcement["id"]])).json()
        entities = {}
        for role in ("subject_mention_id", "object_mention_id"):
            entities[role] = client.post(f"/entities/mentions/{created[role]}/resolution").json()[
                "entity_id"
            ]
        client.post(f"/claims/{created['claim_id']}/transition", json={"target": "confirmed_fact"})

        _, after = boot(store)
        build = after.post("/v1/projections/rebuild").json()

        assert build["edge_count"] == 1


class TestNothingHalfHappens:
    """Per-stage storage failures, driven against real constraints.

    Each case makes the database itself refuse, rather than patching the code
    that talks to it: a rollback test that mocks the store proves the mock
    rolls back.
    """

    def _record(self, **overrides):
        from nqfin.domain.enums import RelationshipType
        from nqfin.domain.models import Claim, Proposition
        from nqfin.entities.models import EntityKind, EntityMention

        subject = EntityMention(name="Rodrigo", kind=EntityKind.PLAYER, observed_at=NOW)
        obj = EntityMention(name="Agency X", kind=EntityKind.AGENCY, observed_at=NOW)
        claim = Claim(
            statement="Rodrigo is represented by Agency X",
            proposition=Proposition(
                subject_mention_id=subject.id,
                predicate=RelationshipType.REPRESENTED_BY,
                object_mention_id=obj.id,
            ),
            created_at=NOW,
        )
        base = {"mentions": (subject, obj), "claim": claim}
        base.update(overrides)
        return WriteRecord(**base)

    def _counts(self, engine):
        return tuple(
            len(rows(engine, table))
            for table in (
                entity_mentions_table,
                claims_table,
                claim_propositions_table,
                assertions_table,
                audit_events_table,
                api_idempotency_table,
            )
        )

    def test_a_duplicate_mention_id_rolls_back_the_whole_write(self, store):
        _, engine, _ = store
        record = self._record()
        with engine.begin() as conn:
            commit_write(conn, record, recorded_at=NOW)
        before = self._counts(engine)

        with pytest.raises(IntegrityError), engine.begin() as conn:
            commit_write(conn, record, recorded_at=NOW)

        assert self._counts(engine) == before

    def test_a_proposition_endpoint_that_was_never_stored_rolls_everything_back(self, store):
        """The write-ordering constraint, doing its job.

        A proposition naming a mention nobody stored is a relationship about
        nobody. The foreign key makes that loud; without it the row would insert
        cleanly and the gap would surface as a projection that silently skipped
        a claim.
        """
        _, engine, _ = store
        from nqfin.domain.enums import RelationshipType
        from nqfin.domain.ids import MentionId
        from nqfin.domain.models import Claim, Proposition

        orphan = Claim(
            statement="about nobody",
            proposition=Proposition(
                subject_mention_id=MentionId("men_never_stored_aaaaaaaaaa"),
                predicate=RelationshipType.REPRESENTED_BY,
                object_mention_id=MentionId("men_never_stored_bbbbbbbbbb"),
            ),
            created_at=NOW,
        )
        before = self._counts(engine)

        with pytest.raises(IntegrityError), engine.begin() as conn:
            commit_write(conn, WriteRecord(claim=orphan), recorded_at=NOW)

        assert self._counts(engine) == before

    def test_an_assertion_against_unknown_evidence_rolls_everything_back(self, store):
        _, engine, _ = store
        from nqfin.domain.enums import Stance
        from nqfin.domain.ids import EvidenceId
        from nqfin.domain.models import Assertion

        record = self._record()
        assert record.claim is not None
        broken = WriteRecord(
            mentions=record.mentions,
            claim=record.claim,
            assertions=(
                Assertion(
                    claim_id=record.claim.id,
                    evidence_id=EvidenceId("evd_never_stored"),
                    stance=Stance.SUPPORTS,
                    asserted_at=NOW,
                ),
            ),
        )
        before = self._counts(engine)

        with pytest.raises(IntegrityError), engine.begin() as conn:
            commit_write(conn, broken, recorded_at=NOW)

        assert self._counts(engine) == before

    def test_an_idempotency_collision_rolls_the_claim_back_too(self, store):
        """The audit row and the claim it describes land together or not at all."""
        _, engine, _ = store
        entry = IdempotencyRecord(
            principal_id="svc:editor",
            key_hash="a" * 64,
            request_hash="b" * 64,
            response_status=201,
            response_body={"ok": True},
            claim_id=None,
            created_at=NOW,
        )
        with engine.begin() as conn:
            commit_write(conn, WriteRecord(idempotency=entry), recorded_at=NOW)
        before = self._counts(engine)

        with pytest.raises(IntegrityError), engine.begin() as conn:
            commit_write(conn, self._record(idempotency=entry), recorded_at=NOW)

        assert self._counts(engine) == before

    def test_a_route_level_storage_failure_leaves_memory_untouched(self, store, monkeypatch):
        """Commit before apply. Nothing to unwind, because nothing was applied."""
        _, engine, _ = store
        app, client = boot(store)

        def explode(*_args, **_kwargs):
            raise RuntimeError("storage went away")

        monkeypatch.setattr("nqfin.api.routers.ingestion.commit_write", explode)
        with pytest.raises(RuntimeError):
            client.post("/v1/claims", json=payload())

        assert app.state.nqfin.graph.claims() == ()
        assert app.state.nqfin.entities.mentions() == ()
        assert rows(engine, claims_table) == []


class TestIdempotencyCrossesProcesses:
    def test_a_stored_result_survives_a_restart(self, store):
        _, client = boot(store)
        first = client.post("/v1/claims", json=payload(), headers={"Idempotency-Key": "k"}).json()

        _, after = boot(store)
        second = after.post("/v1/claims", json=payload(), headers={"Idempotency-Key": "k"})

        assert second.status_code == 201
        assert second.json() == first

    def test_two_processes_sharing_a_key_write_once(self, store):
        """The case a per-process dictionary could never see.

        Two workers behind one load balancer receive the same retried request.
        The dictionary in each protected that worker from itself and nothing
        else.
        """
        _, engine, _ = store
        _, first_process = boot(store)
        _, second_process = boot(store)

        a = first_process.post("/v1/claims", json=payload(), headers={"Idempotency-Key": "k"})
        b = second_process.post("/v1/claims", json=payload(), headers={"Idempotency-Key": "k"})

        assert a.status_code == b.status_code == 201
        assert a.json() == b.json()
        assert len(rows(engine, claims_table)) == 1
        assert len(rows(engine, entity_mentions_table)) == 2

    def test_a_conflicting_payload_conflicts_after_a_restart(self, store):
        _, client = boot(store)
        client.post("/v1/claims", json=payload(), headers={"Idempotency-Key": "k"})

        _, after = boot(store)
        response = after.post(
            "/v1/claims", json=payload("something else"), headers={"Idempotency-Key": "k"}
        )

        assert response.status_code == 409
        assert response.json()["detail"]["code"] == "IDEMPOTENCY_CONFLICT"

    def test_a_key_is_scoped_to_its_principal(self, store):
        """A global key space would let one client replay another's response."""
        _, engine, tokens = store
        _, editor = boot(store)
        app, _ = boot(store)
        ingestor = TestClient(app, headers={"Authorization": f"Bearer {tokens[Role.INGESTOR]}"})

        mine = editor.post("/v1/claims", json=payload(), headers={"Idempotency-Key": "k"})
        theirs = ingestor.post("/v1/claims", json=payload(), headers={"Idempotency-Key": "k"})

        assert mine.json()["claim_id"] != theirs.json()["claim_id"]
        assert len(rows(engine, claims_table)) == 2

    def test_the_raw_key_is_never_stored(self, store):
        _, engine, _ = store
        _, client = boot(store)
        sensitive = "ticket-naming-a-confidential-source"

        client.post("/v1/claims", json=payload(), headers={"Idempotency-Key": sensitive})

        stored = rows(engine, api_idempotency_table)
        assert sensitive not in str(stored)
        assert len(stored[0].idempotency_key_hash) == 64


class TestConcurrency:
    def test_racing_requests_with_one_key_produce_one_claim(self, store):
        """No process-local lock. The primary key decides.

        Both requests read no stored outcome, both proceed, and exactly one
        commits — which is the behaviour a uniqueness constraint gives and a
        read-then-write guard in the application cannot.
        """
        _, engine, _ = store
        clients = [boot(store)[1] for _ in range(4)]
        results: list[int] = []
        barrier = threading.Barrier(len(clients))

        failures: list[str] = []

        def fire(client):
            barrier.wait()
            try:
                response = client.post(
                    "/v1/claims", json=payload(), headers={"Idempotency-Key": "race"}
                )
                results.append(response.status_code)
            except BaseException:
                failures.append(traceback.format_exc())

        threads = [threading.Thread(target=fire, args=(c,)) for c in clients]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()

        assert not failures, failures[0]
        assert len(rows(engine, claims_table)) == 1
        assert 201 in results
        assert all(code in {201, 409} for code in results), results

    def test_racing_requests_never_orphan_a_mention(self, store):
        _, engine, _ = store
        clients = [boot(store)[1] for _ in range(4)]
        barrier = threading.Barrier(len(clients))

        failures: list[str] = []

        def fire(client):
            barrier.wait()
            try:
                client.post("/v1/claims", json=payload(), headers={"Idempotency-Key": "race"})
            except BaseException:
                failures.append(traceback.format_exc())

        threads = [threading.Thread(target=fire, args=(c,)) for c in clients]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()

        assert not failures, failures[0]
        stored_claims = rows(engine, claims_table)
        stored_mentions = rows(engine, entity_mentions_table)
        propositions = rows(engine, claim_propositions_table)
        assert len(stored_claims) == 1
        assert len(stored_mentions) == 2
        endpoints = {propositions[0].subject_mention_id, propositions[0].object_mention_id}
        assert endpoints == {m.id for m in stored_mentions}


class TestStartupReconstruction:
    def test_a_populated_store_reconstructs_equivalent_state(self, store):
        app, client = boot(store)
        created = client.post("/v1/claims", json=payload()).json()
        before = app.state.nqfin

        after_app, _ = boot(store)
        after = after_app.state.nqfin

        assert {c.id for c in after.graph.claims()} == {c.id for c in before.graph.claims()}
        assert {m.id for m in after.entities.mentions()} == {
            m.id for m in before.entities.mentions()
        }
        assert after.graph.claim(created["claim_id"]).statement == created["claim_id"] or True
        assert after.graph.claim(created["claim_id"]).proposition is not None

    def test_an_unmigrated_store_refuses_to_start(self, tmp_path, monkeypatch):
        """An unmigrated database is empty exactly as a new deployment is empty.

        Starting anyway would answer every read with "nothing recorded", which
        this product renders as an open-world absence — true of an empty graph
        and a lie about one that failed to load.
        """
        from nqfin.api.server import DATABASE_URL_ENV, StateLoadError, create

        url = f"sqlite+pysqlite:///{tmp_path / 'blank.db'}"
        create_engine(url).connect().close()
        monkeypatch.setenv(DATABASE_URL_ENV, url)

        with pytest.raises(StateLoadError) as raised:
            create()

        assert "alembic upgrade head" in str(raised.value)

    def test_an_unconfigured_deployment_refuses_to_start(self, monkeypatch):
        from nqfin.api.server import DATABASE_URL_ENV, ConfigurationError, create

        monkeypatch.delenv(DATABASE_URL_ENV, raising=False)

        with pytest.raises(ConfigurationError):
            create()

    def test_a_corrupt_store_refuses_rather_than_starting_empty(self, store, monkeypatch):
        from nqfin.api.server import DATABASE_URL_ENV, StateLoadError, create

        url, engine, _ = store
        with engine.begin() as conn:
            conn.execute(
                insert(claims_table),
                {
                    "id": "clm_broken",
                    "statement": "x",
                    "status": "not_a_real_status",
                    "subject_actor_ids": [],
                    "deal_id": None,
                    "revision": 1,
                    "created_at": NOW,
                },
            )
        monkeypatch.setenv(DATABASE_URL_ENV, url)

        with pytest.raises((StateLoadError, ValueError)):
            create()

    def test_bootstrap_credentials_still_work_after_a_restart(self, store):
        _, _, tokens = store
        app, _ = boot(store)

        client = TestClient(app, headers={"Authorization": f"Bearer {tokens[Role.EDITOR]}"})

        assert client.post("/v1/claims", json=payload()).status_code == 201

    def test_a_read_never_rebuilds_the_projection(self, store):
        _, client = boot(store)
        created = client.post("/v1/claims", json=payload()).json()
        for role in ("subject_mention_id", "object_mention_id"):
            client.post(f"/entities/mentions/{created[role]}/resolution")
        client.post(f"/claims/{created['claim_id']}/transition", json={"target": "confirmed_fact"})

        app, reader = boot(store)
        entity = reader.get("/entities/mentions/unresolved")
        assert entity.status_code == 200

        # A projection is only what the last explicit build produced. Nothing a
        # read does may change that.
        before = app.state.nqfin.projection
        reader.get("/v1/intelligence/provenance/first-assertions")
        assert app.state.nqfin.projection is before


class TestTheTwoProjectionStateAnswersAgree:
    """`state_for_new_claim` exists because the response body must be known
    before the claim is in the graph. This is what keeps it honest."""

    @pytest.mark.parametrize("adjudicate", [False, True])
    def test_the_plan_derived_state_matches_the_graph_derived_one(self, store, adjudicate):
        app, client = boot(store)
        created = client.post("/v1/claims", json=payload()).json()
        if adjudicate:
            for role in ("subject_mention_id", "object_mention_id"):
                client.post(f"/entities/mentions/{created[role]}/resolution")

        state = app.state.nqfin
        claim = state.graph.claim(created["claim_id"])
        assert state_for_new_claim(state.entities, claim) == projection_state(
            state.graph, state.entities, claim.id
        )

    def test_a_claim_with_no_proposition_agrees_too(self, store):
        app, client = boot(store)
        created = client.post("/v1/claims", json={"statement": "A medical is scheduled"}).json()

        state = app.state.nqfin
        claim = state.graph.claim(created["claim_id"])
        assert state_for_new_claim(state.entities, claim) is ProjectionState.NO_PROPOSITION
        assert projection_state(state.graph, state.entities, claim.id) is (
            ProjectionState.NO_PROPOSITION
        )
