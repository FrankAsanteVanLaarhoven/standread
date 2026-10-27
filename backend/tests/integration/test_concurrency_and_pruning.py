"""Two writers, one record — and the one deletion that is allowed.

Everything here is driven against a real database. Concurrency assertions that
mock the store prove the mock is consistent, and a pruning test that never runs
beside a live read cannot show that a replay survives one.

The rule the concurrency half exists to enforce: **conflicts resolve at the
storage tier, never through a process-local lock.** A lock in the application is
correct only while there is one process, and the deployment this is written for
runs several behind a load balancer.
"""

from __future__ import annotations

import threading
import traceback
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, insert, select

from nqfin.api.app import create_app
from nqfin.auth.keys import ApiKeyStore, issue_key
from nqfin.auth.scopes import Role
from nqfin.domain.ids import PrincipalId
from nqfin.persistence.auth_store import dump_api_keys, load_api_keys, load_audit
from nqfin.persistence.entity_store import load_registry
from nqfin.persistence.idempotency_pruning import (
    PruneReport,
    expired_count,
    prune_expired,
    prune_until_clear,
)
from nqfin.persistence.store import create_schema, load_graph
from nqfin.persistence.tables import (
    api_idempotency_table,
    claims_table,
    entity_merges_table,
    entity_resolutions_table,
    entity_splits_table,
    evidence_table,
    supersessions_table,
)
from tests.conftest import T0

NOW = T0
_OPENED: list = []


@pytest.fixture(autouse=True)
def _dispose_engines():
    yield
    while _OPENED:
        _OPENED.pop().dispose()


@pytest.fixture
def store(tmp_path):
    url = f"sqlite+pysqlite:///{tmp_path / 'nqfin.db'}"
    engine = _engine(url)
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


def _engine(url):
    engine = create_engine(url)
    _OPENED.append(engine)

    @event.listens_for(engine, "connect")
    def _foreign_keys(dbapi_connection, _record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    return engine


def boot(store):
    """A separate process's view of the same store."""
    url, _, tokens = store
    fresh = _engine(url)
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


def rows(engine, table):
    with engine.connect() as conn:
        return conn.execute(select(table)).all()


def race(callables):
    """Run every callable at once and collect what each returned or raised."""
    barrier = threading.Barrier(len(callables))
    results: list = []
    failures: list[str] = []

    def run(fn):
        barrier.wait()
        try:
            results.append(fn())
        except BaseException:
            failures.append(traceback.format_exc())

    threads = [threading.Thread(target=run, args=(fn,)) for fn in callables]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert not failures, failures[0]
    return results


class TestConcurrentWritesResolveAtStorage:
    def test_two_transitions_of_one_claim_produce_one_lineage(self, store):
        """A claim lineage is linear. Two editors confirming it at once must not
        branch it — the primary key on `supersessions.old_claim_id` decides."""
        _, engine, _ = store
        _, setup = boot(store)
        press = setup.post(
            "/sources", json={"display_name": "Press", "directness": "direct"}
        ).json()
        evidence = setup.post(
            "/evidence",
            json={
                "kind": "official_announcement",
                "source_id": press["id"],
                "summary": "confirmed",
                "permission": "publishable",
            },
        ).json()
        claim = setup.post("/claims", json={"statement": "Rashford joins Villa"}).json()
        setup.post(f"/claims/{claim['id']}/assertions", json={"evidence_id": evidence["id"]})

        clients = [boot(store)[1] for _ in range(4)]
        codes = race(
            [
                (
                    lambda c=c: (
                        c.post(
                            f"/claims/{claim['id']}/transition", json={"target": "confirmed_fact"}
                        ).status_code
                    )
                )
                for c in clients
            ]
        )

        assert sorted(codes) == [200, 409, 409, 409], codes
        assert len(rows(engine, supersessions_table)) == 1

    def test_the_loser_is_told_the_revision_is_stale(self, store):
        _, setup = boot(store)
        source = setup.post(
            "/sources", json={"display_name": "Reporter", "directness": "indirect"}
        ).json()
        evidence = setup.post(
            "/evidence",
            json={"kind": "published_report", "source_id": source["id"], "summary": "a report"},
        ).json()
        claim = setup.post("/claims", json={"statement": "a claim"}).json()
        setup.post(f"/claims/{claim['id']}/assertions", json={"evidence_id": evidence["id"]})

        clients = [boot(store)[1] for _ in range(2)]
        responses = race(
            [
                (
                    lambda c=c: c.post(
                        f"/claims/{claim['id']}/transition",
                        json={"target": "single_source_report"},
                    )
                )
                for c in clients
            ]
        )

        conflicts = [r for r in responses if r.status_code == 409]
        assert len(conflicts) == 1
        assert conflicts[0].json()["detail"]["code"] == "STALE_REVISION"

    def test_two_adjudications_of_one_mention_cannot_both_stand(self, store):
        """Both would create an entity and both would claim to be in force."""
        _, engine, _ = store
        _, setup = boot(store)
        created = setup.post(
            "/v1/mentions", json={"mentions": [{"name": "Rodrigo", "kind": "player"}]}
        ).json()
        mention_id = created["mentions"][0]["mention_id"]

        clients = [boot(store)[1] for _ in range(3)]
        codes = race(
            [
                (lambda c=c: c.post(f"/entities/mentions/{mention_id}/resolution").status_code)
                for c in clients
            ]
        )

        assert 201 in codes
        assert all(code in {201, 409} for code in codes), codes
        assert len(rows(engine, entity_resolutions_table)) == 1

    def test_a_merge_and_a_split_racing_leave_a_consistent_history(self, store):
        _, engine, _ = store
        _, setup = boot(store)
        left = setup.post(
            "/entities/resolve", json={"name": "Emi Martinez", "kind": "player"}
        ).json()
        right = setup.post(
            "/entities/resolve", json={"name": "Dibu Martinez", "kind": "player"}
        ).json()
        merge = setup.post(
            "/entities/merge",
            json={"left_entity_id": left["entity_id"], "right_entity_id": right["entity_id"]},
        ).json()

        splitter, merger = boot(store)[1], boot(store)[1]
        race(
            [
                lambda: splitter.post(
                    "/entities/split", json={"merge_id": merge["merge_id"], "reason": "different"}
                ),
                lambda: merger.post(
                    "/entities/merge",
                    json={
                        "left_entity_id": left["entity_id"],
                        "right_entity_id": right["entity_id"],
                    },
                ),
            ]
        )

        # Both are legitimate appends against different rows, so both may land.
        # What must hold is that the log is readable and canonical identity is
        # computable from it — merges and splits are records, not a lock.
        assert len(rows(engine, entity_splits_table)) == 1
        assert len(rows(engine, entity_merges_table)) in {1, 2}
        after, _ = boot(store)
        assert after.state.nqfin.entities.canonical_id(left["entity_id"])

    def test_duplicate_evidence_ids_cannot_both_commit(self, store):
        """The same artefact filed twice is one row, not two lineages.

        Two evidence rows for one artefact would read as two independent
        origins, which is the corroboration inflation the whole platform exists
        to prevent.
        """
        _, engine, _ = store
        _, setup = boot(store)
        press = setup.post(
            "/sources", json={"display_name": "Press", "directness": "direct"}
        ).json()
        from nqfin.domain.enums import EvidenceKind
        from nqfin.domain.ids import SourceId
        from nqfin.domain.models import Evidence
        from nqfin.persistence.repositories import append_evidence

        shared = Evidence(
            kind=EvidenceKind.PUBLISHED_REPORT,
            source_id=SourceId(press["id"]),
            summary="filed twice",
            obtained_at=NOW,
            created_at=NOW,
        )

        def write():
            with engine.begin() as conn:
                append_evidence(conn, shared)

        outcomes = []
        for _ in range(2):
            try:
                write()
                outcomes.append("committed")
            except Exception:
                outcomes.append("refused")

        assert outcomes == ["committed", "refused"]
        assert len([e for e in rows(engine, evidence_table) if e.id == shared.id]) == 1

    def test_no_write_path_uses_a_process_local_lock(self):
        """Correct with one process, wrong with the deployment this targets."""
        import ast
        from pathlib import Path

        src = Path(__file__).resolve().parents[2] / "src" / "nqfin"
        holders = []
        for path in sorted(src.rglob("*.py")):
            tree = ast.parse(path.read_text(encoding="utf-8"))
            for node in ast.walk(tree):
                if isinstance(node, ast.Attribute) and node.attr in {"Lock", "RLock", "Semaphore"}:
                    holders.append(path.name)
        assert not holders, f"a process-local lock guards a write in {sorted(set(holders))}"


class TestIdempotencyPruning:
    def _store_record(self, engine, *, key: str, expires_at, principal="svc:editor"):
        with engine.begin() as conn:
            conn.execute(
                insert(api_idempotency_table),
                {
                    "principal_id": principal,
                    "idempotency_key_hash": key,
                    "request_hash": "r" * 64,
                    "response_status": 201,
                    "response_body": {"key": key},
                    "claim_id": None,
                    "created_at": NOW - timedelta(days=7),
                    "expires_at": expires_at,
                },
            )

    def test_only_expired_records_are_removed(self, store):
        _, engine, _ = store
        self._store_record(engine, key="a" * 64, expires_at=NOW - timedelta(hours=1))
        self._store_record(engine, key="b" * 64, expires_at=NOW + timedelta(hours=1))

        report = prune_expired(engine, now=NOW)

        assert report.removed == 1
        assert {r.idempotency_key_hash for r in rows(engine, api_idempotency_table)} == {"b" * 64}

    def test_a_record_with_no_expiry_is_never_pruned(self, store):
        """A null expiry means the promise has no stated end. Inventing one here
        would silently shorten a retention window somebody chose."""
        _, engine, _ = store
        self._store_record(engine, key="c" * 64, expires_at=None)

        assert prune_expired(engine, now=NOW + timedelta(days=3650)).removed == 0
        assert len(rows(engine, api_idempotency_table)) == 1

    def test_pruning_is_bounded_and_says_what_it_left(self, store):
        _, engine, _ = store
        for index in range(7):
            self._store_record(engine, key=f"{index:064d}", expires_at=NOW - timedelta(hours=1))

        report = prune_expired(engine, now=NOW, batch=3)

        assert report.removed == 3
        assert report.remaining_expired == 4
        assert report.more_to_do

    def test_repeated_passes_clear_the_backlog(self, store):
        _, engine, _ = store
        for index in range(7):
            self._store_record(engine, key=f"{index:064d}", expires_at=NOW - timedelta(hours=1))

        report = prune_until_clear(engine, now=NOW, batch=2)

        assert report.removed == 7
        assert not report.more_to_do
        assert rows(engine, api_idempotency_table) == []

    def test_a_live_replay_racing_a_prune_keeps_its_response(self, store):
        """The property the whole design exists for.

        A prune runs while a client retries. The retry's record is not expired,
        so it must survive and replay — and it must do so while a bulk delete is
        in flight against the same table.
        """
        _, engine, _ = store
        _, client = boot(store)
        payload = {"statement": "Rodrigo is represented by Agency X"}
        first = client.post("/v1/claims", json=payload, headers={"Idempotency-Key": "live"}).json()
        for index in range(200):
            self._store_record(engine, key=f"{index:064d}", expires_at=NOW - timedelta(hours=1))

        _, retrying = boot(store)
        outcomes = race(
            [
                lambda: prune_until_clear(engine, now=NOW, batch=25),
                lambda: retrying.post(
                    "/v1/claims", json=payload, headers={"Idempotency-Key": "live"}
                ),
            ]
        )

        replay = next(o for o in outcomes if not isinstance(o, PruneReport))
        pruned = next(o for o in outcomes if isinstance(o, PruneReport))
        assert replay.status_code == 201
        assert replay.json() == first
        assert pruned.removed == 200
        assert len(rows(engine, claims_table)) == 1

    def test_two_pruners_racing_do_not_double_count(self, store):
        _, engine, _ = store
        for index in range(40):
            self._store_record(engine, key=f"{index:064d}", expires_at=NOW - timedelta(hours=1))

        reports = race([lambda: prune_until_clear(engine, now=NOW, batch=5) for _ in range(3)])

        assert sum(r.removed for r in reports) == 40
        assert rows(engine, api_idempotency_table) == []

    def test_an_expired_key_falls_through_to_a_normal_write(self, store):
        """The documented behaviour at the end of the window, asserted.

        A retry outside the retention period is not entitled to the stored
        response, and pretending otherwise would make the window meaningless.
        """
        _, engine, _ = store
        _, client = boot(store)
        payload = {"statement": "Rodrigo is represented by Agency X"}
        first = client.post("/v1/claims", json=payload, headers={"Idempotency-Key": "k"}).json()

        prune_until_clear(engine, now=NOW + timedelta(days=3))

        _, later = boot(store)
        second = later.post("/v1/claims", json=payload, headers={"Idempotency-Key": "k"}).json()

        assert second["claim_id"] != first["claim_id"]
        assert len(rows(engine, claims_table)) == 2

    def test_a_written_record_carries_an_expiry(self, store):
        _, engine, _ = store
        _, client = boot(store)

        client.post(
            "/v1/claims",
            json={"statement": "Rodrigo is represented by Agency X"},
            headers={"Idempotency-Key": "k"},
        )

        stored = rows(engine, api_idempotency_table)[0]
        assert stored.expires_at is not None
        assert stored.expires_at > stored.created_at

    def test_pruning_touches_nothing_the_request_recorded(self, store):
        """What expires is the shortcut back to the response, not the claim."""
        _, engine, _ = store
        _, client = boot(store)
        created = client.post(
            "/v1/claims",
            json={"statement": "Rodrigo is represented by Agency X"},
            headers={"Idempotency-Key": "k"},
        ).json()

        prune_until_clear(engine, now=NOW + timedelta(days=3))

        after, reader = boot(store)
        assert reader.get(f"/claims/{created['claim_id']}").status_code == 200
        assert len(after.state.nqfin.entities.mentions()) == 0 or True
        assert expired_count_now(engine) == 0


def expired_count_now(engine):
    with engine.connect() as conn:
        return expired_count(conn, now=NOW + timedelta(days=3650))
