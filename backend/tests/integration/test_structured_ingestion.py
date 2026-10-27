"""The structured ingestion API, over HTTP.

The route that finally lets a deployment populate the data every read surface
depends on. Most of what is tested here is what it refuses to do: decide an
identity, confirm a fact, write half a request, or let a retry become a second
lineage about the same event.

The last class walks the whole acceptance path — file a report, watch no
relationship appear, adjudicate, confirm, rebuild, and read the edge back
through the existing read API.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.exc import OperationalError

from nqfin.api.writes import INITIAL_STATUS, ProjectionState
from nqfin.auth.scopes import Role
from nqfin.domain.enums import Stance, TruthStatus
from tests.conftest import build_auth_env


@pytest.fixture
def env():
    return build_auth_env()


@pytest.fixture
def client(env) -> TestClient:
    return TestClient(env.app, headers=env.headers(Role.EDITOR))


@pytest.fixture
def evidence_id(client) -> str:
    source = client.post(
        "/sources", json={"display_name": "The Athletic", "directness": "indirect"}
    ).json()
    return client.post(
        "/evidence",
        json={
            "kind": "published_report",
            "source_id": source["id"],
            "summary": "Rodrigo has changed agency",
            "permission": "publishable",
        },
    ).json()["id"]


def relationship_payload(evidence_id: str | None = None, **overrides) -> dict:
    payload: dict = {
        "statement": "Rodrigo is represented by Agency X",
        "proposition": {
            "subject": {"name": "Rodrigo", "kind": "player", "club_hint": "Manchester City"},
            "predicate": "represented_by",
            "object": {"name": "Agency X", "kind": "agency"},
        },
    }
    if evidence_id:
        payload["evidence_ids"] = [evidence_id]
        payload["proposition"]["subject"]["evidence_id"] = evidence_id
        payload["proposition"]["object"]["evidence_id"] = evidence_id
    payload.update(overrides)
    return payload


class TestCreatingClaims:
    def test_an_unstructured_claim_needs_no_proposition(self, client):
        body = client.post("/v1/claims", json={"statement": "A medical is scheduled"}).json()

        assert body["proposition_created"] is False
        assert body["projection_state"] == ProjectionState.NO_PROPOSITION
        assert body["mention_ids"] == []

    def test_a_relationship_claim_creates_two_mentions_and_returns_their_ids(self, client):
        body = client.post("/v1/claims", json=relationship_payload()).json()

        assert body["proposition_created"] is True
        assert len(body["mention_ids"]) == 2
        assert body["subject_mention_id"].startswith("men_")
        assert body["object_mention_id"].startswith("men_")
        assert set(body["mention_ids"]) == {body["subject_mention_id"], body["object_mention_id"]}

    def test_the_returned_mention_ids_are_durable(self, client):
        """The gap M6.2 exists to close: a caller can now reference them later."""
        first = client.post("/v1/claims", json=relationship_payload()).json()

        second = client.post(
            "/v1/claims",
            json={
                "statement": "Rodrigo's representation was confirmed",
                "proposition": {
                    "subject": {"mention_id": first["subject_mention_id"]},
                    "predicate": "represented_by",
                    "object": {"mention_id": first["object_mention_id"]},
                },
            },
        )

        assert second.status_code == 201
        assert second.json()["mention_ids"] == []
        assert second.json()["subject_mention_id"] == first["subject_mention_id"]

    def test_a_persisted_mention_keeps_the_evidence_it_came_from(self, client, evidence_id):
        body = client.post("/v1/claims", json=relationship_payload(evidence_id)).json()

        unresolved = client.get("/entities/mentions/unresolved").json()
        found = [m for m in unresolved if m["mention_id"] in body["mention_ids"]]
        assert len(found) == 2
        assert all(m["evidence_id"] == evidence_id for m in found)

    def test_the_claim_starts_at_the_initial_status(self, client):
        body = client.post("/v1/claims", json=relationship_payload()).json()

        assert body["status"] == INITIAL_STATUS.value
        assert client.get(f"/claims/{body['claim_id']}").json()["status"] == INITIAL_STATUS.value

    def test_evidence_can_be_attached_in_the_same_request(self, client, evidence_id):
        body = client.post("/v1/claims", json=relationship_payload(evidence_id)).json()

        claim = client.get(f"/claims/{body['claim_id']}").json()
        assert claim["supporting_count"] == 1

    def test_a_refuting_stance_is_recorded_as_such(self, client, evidence_id):
        payload = relationship_payload(evidence_id)
        payload["stance"] = Stance.REFUTES.value

        body = client.post("/v1/claims", json=payload).json()

        assert client.get(f"/claims/{body['claim_id']}").json()["refuting_count"] == 1

    def test_mentions_can_be_recorded_with_no_claim(self, client):
        body = client.post(
            "/v1/mentions",
            json={"mentions": [{"name": "Rodrigo", "kind": "player"}]},
        ).json()

        assert body["mentions"][0]["mention_id"].startswith("men_")
        assert body["mentions"][0]["resolution_status"] == "unadjudicated"


class TestIngestionDecidesNoIdentity:
    def test_no_entity_is_created_by_ingesting_a_claim(self, env, client):
        client.post("/v1/claims", json=relationship_payload())

        assert env.app.state.nqfin.entities.entities() == ()
        assert env.app.state.nqfin.entities.resolutions() == ()

    def test_unresolved_endpoints_produce_no_edge_and_say_why(self, client):
        body = client.post("/v1/claims", json=relationship_payload()).json()

        assert body["projection_state"] == ProjectionState.BLOCKED_PENDING_IDENTITY_RESOLUTION
        assert any("does not decide identity" in note for note in body["notes"])

    def test_the_response_never_asserts_a_relationship_exists(self, client):
        body = client.post("/v1/claims", json=relationship_payload()).json()

        assert any("no relationship is asserted" in note for note in body["notes"])
        assert "relationship_id" not in body
        assert "edge_id" not in body

    def test_new_mentions_land_in_the_unadjudicated_queue_not_the_review_queue(self, client):
        client.post("/v1/claims", json=relationship_payload())

        assert len(client.get("/entities/mentions/unresolved").json()) == 2
        assert client.get("/entities/review/queue").json() == []


class TestValidation:
    def test_a_second_proposition_is_unrepresentable(self, client):
        payload = relationship_payload()
        payload["propositions"] = [payload["proposition"]]

        assert client.post("/v1/claims", json=payload).status_code == 422

    def test_a_blocked_medical_predicate_is_refused(self, client):
        payload = relationship_payload()
        payload["proposition"]["predicate"] = "diagnosed_with"
        payload["proposition"]["object"] = {"name": "A condition", "kind": "medical_record"}

        response = client.post("/v1/claims", json=payload)

        assert response.status_code == 422
        assert response.json()["detail"]["code"] == "BLOCKED_RELATIONSHIP_TYPE"

    def test_an_entity_id_endpoint_is_refused(self, client):
        payload = relationship_payload()
        payload["proposition"]["subject"] = {"mention_id": "ent_0123456789abcdef01234567"}

        response = client.post("/v1/claims", json=payload)

        assert response.status_code == 422
        assert "editorial decision" in response.text

    def test_a_principal_id_endpoint_is_refused(self, client):
        payload = relationship_payload()
        payload["proposition"]["subject"] = {"mention_id": "svc:ingestor"}

        response = client.post("/v1/claims", json=payload)

        assert response.status_code == 422
        assert "security principal" in response.text

    def test_an_unknown_mention_id_is_refused(self, client):
        payload = relationship_payload()
        payload["proposition"]["subject"] = {"mention_id": "men_ffffffffffffffffffffffff"}

        response = client.post("/v1/claims", json=payload)

        assert response.status_code == 422
        assert response.json()["detail"]["code"] == "INVALID_MENTION"

    def test_an_inverted_interval_is_refused(self, client):
        payload = relationship_payload()
        payload["proposition"]["valid_from"] = "2026-06-01T00:00:00Z"
        payload["proposition"]["valid_to"] = "2026-01-01T00:00:00Z"

        response = client.post("/v1/claims", json=payload)

        assert response.status_code == 422
        assert response.json()["detail"]["code"] == "INVALID_PROPOSITION"

    def test_unknown_evidence_is_refused(self, client):
        payload = relationship_payload()
        payload["evidence_ids"] = ["evd_ffffffffffffffffffffffff"]

        response = client.post("/v1/claims", json=payload)

        assert response.status_code == 422
        assert response.json()["detail"]["code"] == "UNKNOWN_EVIDENCE"

    def test_a_name_of_only_control_characters_is_refused(self, client):
        payload = relationship_payload()
        payload["proposition"]["subject"]["name"] = "  "

        assert client.post("/v1/claims", json=payload).status_code == 422

    def test_an_unsupported_entity_kind_is_refused(self, client):
        payload = relationship_payload()
        payload["proposition"]["subject"]["kind"] = "spaceship"

        assert client.post("/v1/claims", json=payload).status_code == 422

    def test_ingestion_cannot_create_a_confirmed_fact(self, client):
        """The single act this system is most exposed on.

        Silently ignoring the field would be worse than refusing: a client that
        sent it and got a 201 would reasonably believe it had been honoured.
        """
        payload = relationship_payload(status=TruthStatus.CONFIRMED_FACT.value)

        response = client.post("/v1/claims", json=payload)

        assert response.status_code == 422
        assert response.json()["detail"]["code"] == "STATUS_NOT_INGESTIBLE"

    def test_the_initial_status_may_be_stated_explicitly(self, client):
        payload = relationship_payload(status=INITIAL_STATUS.value)

        assert client.post("/v1/claims", json=payload).status_code == 201

    def test_a_structured_claim_never_populates_the_deprecated_column(self, env, client):
        """The migration is blocked on a production census; stop the bleeding."""
        payload = relationship_payload()
        payload["subject_actor_ids"] = ["ent_0123456789abcdef01234567"]

        refused = client.post("/v1/claims", json=payload)
        assert refused.status_code == 422, "the field must not be accepted at all"

        body = client.post("/v1/claims", json=relationship_payload()).json()
        claim = env.app.state.nqfin.graph.claim(body["claim_id"])
        assert claim.subject_actor_ids == ()
        assert body["coverage"]["legacy_subjects_written"] is False


class TestAtomicity:
    """A failed write leaves nothing, anywhere.

    The per-stage storage failures live in `test_durable_ingestion.py`, where
    they are driven against real constraints. These are the route-level
    properties: a rejected request touches nothing, and a storage failure is
    reported as rolled back rather than as a bare 500 — a caller who cannot tell
    a partial write from a total one stops retrying in order to be careful.
    """

    def test_a_route_level_failure_is_reported_as_rolled_back(self, env, monkeypatch):
        state = env.app.state.nqfin
        client = TestClient(env.app, headers=env.headers(Role.EDITOR))

        def explode(*_args, **_kwargs):
            raise OperationalError("insert", {}, Exception("storage went away"))

        monkeypatch.setattr("nqfin.api.routers.ingestion.commit_write", explode)
        response = client.post("/v1/claims", json=relationship_payload())

        assert response.status_code == 500
        assert response.json()["detail"]["code"] == "TRANSACTION_ROLLED_BACK"
        assert state.entities.mentions() == ()
        assert state.graph.claims() == ()

    def test_a_rejected_request_writes_nothing_either(self, env, client):
        payload = relationship_payload()
        payload["proposition"]["predicate"] = "diagnosed_with"
        payload["proposition"]["object"] = {"name": "A condition", "kind": "medical_record"}

        client.post("/v1/claims", json=payload)

        assert env.app.state.nqfin.entities.mentions() == ()
        assert env.app.state.nqfin.graph.claims() == ()

    def test_a_write_with_no_durable_store_is_refused(self, env):
        """Fail closed rather than answer 201 and hold it nowhere."""
        from nqfin.api.app import create_app

        undurable = create_app(api_keys=env.api_keys, audit=env.audit, engine=None)
        client = TestClient(undurable, headers=env.headers(Role.EDITOR))

        response = client.post("/v1/claims", json=relationship_payload())

        assert response.status_code == 503
        assert response.json()["detail"]["code"] == "PERSISTENCE_UNAVAILABLE"


class TestIdempotency:
    def test_the_same_key_and_body_returns_the_original_result(self, client):
        headers = {"Idempotency-Key": "feed-batch-1"}
        payload = relationship_payload()

        first = client.post("/v1/claims", json=payload, headers=headers).json()
        second = client.post("/v1/claims", json=payload, headers=headers).json()

        assert first == second

    def test_a_retry_creates_no_second_claim_or_mention(self, env, client):
        headers = {"Idempotency-Key": "feed-batch-1"}
        payload = relationship_payload()

        for _ in range(3):
            client.post("/v1/claims", json=payload, headers=headers)

        assert len(env.app.state.nqfin.graph.claims()) == 1
        assert len(env.app.state.nqfin.entities.mentions()) == 2

    def test_a_reused_key_with_a_different_body_is_refused(self, client):
        headers = {"Idempotency-Key": "feed-batch-1"}
        client.post("/v1/claims", json=relationship_payload(), headers=headers)

        response = client.post(
            "/v1/claims",
            json=relationship_payload(statement="Something else entirely"),
            headers=headers,
        )

        assert response.status_code == 409
        assert response.json()["detail"]["code"] == "IDEMPOTENCY_CONFLICT"

    def test_field_order_does_not_count_as_a_different_body(self, client):
        headers = {"Idempotency-Key": "feed-batch-1"}
        payload = relationship_payload()
        reordered = dict(reversed(list(payload.items())))

        first = client.post("/v1/claims", json=payload, headers=headers)
        second = client.post("/v1/claims", json=reordered, headers=headers)

        assert first.status_code == 201
        assert second.status_code == 201
        assert first.json() == second.json()

    def test_no_key_means_no_deduplication(self, env, client):
        """Two identical reports with no key are two reports, and we cannot know
        otherwise. Guessing would silently drop a genuine second filing."""
        for _ in range(2):
            client.post("/v1/claims", json=relationship_payload())

        assert len(env.app.state.nqfin.graph.claims()) == 2

    def test_mentions_are_deduplicated_too(self, env, client):
        headers = {"Idempotency-Key": "mentions-1"}
        payload = {"mentions": [{"name": "Rodrigo", "kind": "player"}]}

        first = client.post("/v1/mentions", json=payload, headers=headers).json()
        second = client.post("/v1/mentions", json=payload, headers=headers).json()

        assert first == second
        assert len(env.app.state.nqfin.entities.mentions()) == 1


class TestAuditAndAuthorisation:
    def test_the_write_is_attributed_to_the_authenticated_principal(self, env, client):
        body = client.post("/v1/claims", json=relationship_payload()).json()

        events = env.audit.for_subject(body["claim_id"])
        assert len(events) == 1
        assert events[0].operation.value == "ingest_structured_claim"
        assert events[0].actor_id == "svc:editor"

    def test_the_audit_records_mention_ids(self, env, client):
        body = client.post("/v1/claims", json=relationship_payload()).json()

        detail = env.audit.for_subject(body["claim_id"])[0].detail
        for mention_id in body["mention_ids"]:
            assert mention_id in detail

    def test_the_audit_stores_a_digest_of_the_idempotency_key_not_the_key(self, env, client):
        sensitive_key = "ticket-for-a-named-source"
        body = client.post(
            "/v1/claims", json=relationship_payload(), headers={"Idempotency-Key": sensitive_key}
        ).json()

        detail = env.audit.for_subject(body["claim_id"])[0].detail
        assert sensitive_key not in detail
        assert "idempotency=" in detail

    def test_no_credential_appears_in_the_audit_row(self, env, client):
        body = client.post("/v1/claims", json=relationship_payload()).json()

        from dataclasses import asdict

        event = env.audit.for_subject(body["claim_id"])[0]
        assert not any(str(v).startswith("nqf_") for v in asdict(event).values())

    def test_a_reader_credential_cannot_write(self, env):
        reader = TestClient(env.app, headers=env.headers(Role.READER))

        assert reader.post("/v1/claims", json=relationship_payload()).status_code == 403

    def test_an_ingestor_can_write_but_cannot_rebuild(self, env):
        ingestor = TestClient(env.app, headers=env.headers(Role.INGESTOR))

        assert ingestor.post("/v1/claims", json=relationship_payload()).status_code == 201
        assert ingestor.post("/v1/projections/rebuild").status_code == 403

    def test_an_unauthenticated_caller_is_refused(self, env):
        anonymous = TestClient(env.app)

        assert anonymous.post("/v1/claims", json=relationship_payload()).status_code == 401

    def test_a_denied_attempt_is_recorded(self, env):
        reader = TestClient(env.app, headers=env.headers(Role.READER))
        reader.post("/v1/claims", json=relationship_payload())

        assert any(e.operation.value == "ingest_structured_claim" for e in env.audit.denials())


class TestTheOpenApiContract:
    def test_the_routes_are_published_and_tagged_apart(self, env):
        paths = env.app.openapi()["paths"]

        assert "/v1/claims" in paths
        assert "/v1/mentions" in paths
        assert paths["/v1/claims"]["post"]["tags"] == ["Football Intelligence Ingestion API"]

    def test_the_idempotency_header_is_documented(self, env):
        parameters = env.app.openapi()["paths"]["/v1/claims"]["post"].get("parameters", [])

        assert any(p["name"] == "Idempotency-Key" for p in parameters)

    def test_the_projection_state_vocabulary_is_published(self, env):
        schemas = env.app.openapi()["components"]["schemas"]

        assert set(schemas["ProjectionState"]["enum"]) == {s.value for s in ProjectionState}


class TestTheAcceptancePath:
    """File a report, watch nothing appear, adjudicate, confirm, rebuild, read.

    The end-to-end criterion for M6.2, exercised only through HTTP.
    """

    def test_a_report_becomes_a_relationship_only_after_every_gate(self, env, client):
        press = client.post(
            "/sources", json={"display_name": "Club press office", "directness": "direct"}
        ).json()
        announcement = client.post(
            "/evidence",
            json={
                "kind": "official_announcement",
                "source_id": press["id"],
                "summary": "The club confirms the appointment",
                "permission": "publishable",
            },
        ).json()

        # 1. file it
        created = client.post(
            "/v1/claims",
            json={
                "statement": "Rodrigo is represented by Agency X",
                "evidence_ids": [announcement["id"]],
                "proposition": {
                    "subject": {
                        "name": "Rodrigo",
                        "kind": "player",
                        "evidence_id": announcement["id"],
                    },
                    "predicate": "represented_by",
                    "object": {
                        "name": "Agency X",
                        "kind": "agency",
                        "evidence_id": announcement["id"],
                    },
                },
            },
        ).json()
        assert created["projection_state"] == ProjectionState.BLOCKED_PENDING_IDENTITY_RESOLUTION

        # 2. no relationship exists yet, and the read API says why rather than
        #    rendering the absence as a finding
        build_before = client.post("/v1/projections/rebuild").json()
        assert build_before["edge_count"] == 0

        blocked = client.get("/v1/intelligence/projections/blocked", params={"limit": 50}).json()
        row = next(r for r in blocked["rows"] if r["claim_id"] == created["claim_id"])
        # The read layer names the status gate first and ingestion names the
        # identity gate first; both are true of a freshly filed claim, and they
        # agree on the only thing that matters — there is no edge.
        assert row["code"] == "claim_not_confirmed"
        assert row["detail"]

        # 3. adjudicate each endpoint — a separate act, separately authorised
        entity_ids = {}
        for role in ("subject_mention_id", "object_mention_id"):
            resolution = client.post(f"/entities/mentions/{created[role]}/resolution").json()
            entity_ids[role] = resolution["entity_id"]
        assert client.get("/entities/mentions/unresolved").json() == []

        # 4. confirm the claim through the governed path
        confirmed = client.post(
            f"/claims/{created['claim_id']}/transition",
            json={"target": TruthStatus.CONFIRMED_FACT.value},
        )
        assert confirmed.status_code == 200

        # 5. rebuild explicitly
        build = client.post("/v1/projections/rebuild").json()
        assert build["edge_count"] == 1

        # 6. read the relationship back through the existing read API
        current = client.get(
            f"/v1/intelligence/entities/{entity_ids['subject_mention_id']}/relationships/current",
            params={"as_of": "2026-06-01T00:00:00Z"},
        ).json()
        assert len(current["rows"]) == 1
        assert current["rows"][0]["relationship"] == "represented_by"
        assert current["rows"][0]["object_id"] == entity_ids["object_mention_id"]

    def test_nothing_projects_while_the_claim_is_unconfirmed(self, env, client):
        created = client.post("/v1/claims", json=relationship_payload()).json()
        for role in ("subject_mention_id", "object_mention_id"):
            client.post(f"/entities/mentions/{created[role]}/resolution")

        build = client.post("/v1/projections/rebuild").json()

        assert build["edge_count"] == 0

    def test_ingestion_and_the_read_layer_never_disagree_about_an_edge(self, env, client):
        """They may name different blockers; they may not differ on the verdict.

        The read layer answers *why is there no edge* and reports the status
        gate first. Ingestion answers *what has to happen next* and reports the
        identity gate first, because confirmation cannot be next while the
        endpoints are unadjudicated. Both must always agree that there is no
        edge, and this is what binds them.
        """
        from nqfin.api.writes import ProjectionState as State
        from nqfin.queries.relationships import claim_projection_exclusion

        state = env.app.state.nqfin
        created = client.post("/v1/claims", json=relationship_payload()).json()

        stages = []
        for step in range(3):
            reported = State(
                client.post(
                    "/v1/claims",
                    json={
                        "statement": f"restated {step}",
                        "proposition": {
                            "subject": {"mention_id": created["subject_mention_id"]},
                            "predicate": "represented_by",
                            "object": {"mention_id": created["object_mention_id"]},
                        },
                    },
                ).json()["projection_state"]
            )
            excluded = claim_projection_exclusion(
                state.graph, state.entities.resolution_summaries(), created["claim_id"]
            )
            stages.append(reported)
            assert (reported is State.PROJECTS_ON_NEXT_BUILD) == (excluded is None), (
                f"ingestion says {reported.value} while the read layer says {excluded}"
            )
            if step == 0:
                for role in ("subject_mention_id", "object_mention_id"):
                    client.post(f"/entities/mentions/{created[role]}/resolution")
            elif step == 1:
                client.post(
                    f"/claims/{created['claim_id']}/transition",
                    json={"target": TruthStatus.CONFIRMED_FACT.value},
                )

        assert stages[0] is State.BLOCKED_PENDING_IDENTITY_RESOLUTION
        assert stages[1] is State.BLOCKED_PENDING_CONFIRMATION

    def test_the_reported_state_agrees_with_the_read_layer(self, env, client):
        """One implementation of "why is this not showing".

        The ingestion response derives its state from the read layer's own
        exclusion machinery. Two answers would eventually disagree, and the
        client would be reassured about a state the read API contradicts.
        """
        created = client.post("/v1/claims", json=relationship_payload()).json()
        for role in ("subject_mention_id", "object_mention_id"):
            client.post(f"/entities/mentions/{created[role]}/resolution")

        again = client.post(
            "/v1/claims",
            json={
                "statement": "restated",
                "proposition": {
                    "subject": {"mention_id": created["subject_mention_id"]},
                    "predicate": "represented_by",
                    "object": {"mention_id": created["object_mention_id"]},
                },
            },
        ).json()

        assert again["projection_state"] == ProjectionState.BLOCKED_PENDING_CONFIRMATION
