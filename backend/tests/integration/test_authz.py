"""Authorisation matrix and audit, exercised over HTTP.

The unit tests prove the policy table is right. These prove the API actually
consults it, which is the part that silently rots when a new endpoint is added.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from nqfin.auth.audit import AuditOutcome
from nqfin.auth.policy import Operation
from nqfin.auth.scopes import Role
from tests.conftest import build_auth_env


@pytest.fixture
def env():  # type: ignore[no-untyped-def]
    return build_auth_env()


@pytest.fixture
def client(env) -> TestClient:  # type: ignore[no-untyped-def]
    return TestClient(env.app)


def _seed_claim_with_official_evidence(client: TestClient, env) -> tuple[str, str]:  # type: ignore[no-untyped-def]
    """A claim with documentary support, ready to be confirmed."""
    editor = env.headers(Role.EDITOR)
    source = client.post(
        "/sources",
        json={"display_name": "Club", "directness": "direct", "reliability_prior": 0.99},
        headers=editor,
    ).json()["id"]
    evidence = client.post(
        "/evidence",
        json={
            "kind": "official_announcement",
            "source_id": source,
            "summary": "official",
            "permission": "publishable",
        },
        headers=editor,
    ).json()["id"]
    claim = client.post(
        "/claims", json={"statement": "Player X joins Club Y"}, headers=editor
    ).json()["id"]
    client.post(f"/claims/{claim}/assertions", json={"evidence_id": evidence}, headers=editor)
    return claim, evidence


class TestAuthentication:
    def test_an_unauthenticated_write_is_401(self, client: TestClient):
        response = client.post("/claims", json={"statement": "anything"})
        assert response.status_code == 401
        assert response.json()["error"] == "AuthenticationError"

    def test_an_unauthenticated_read_is_401(self, client: TestClient):
        assert client.get("/claims/clm_whatever").status_code == 401

    def test_a_401_carries_www_authenticate(self, client: TestClient):
        """RFC 9110 requires it, and without it a client cannot tell what kind
        of credential to present."""
        response = client.post("/claims", json={"statement": "x"})
        assert response.headers["WWW-Authenticate"].startswith("Bearer")

    def test_a_bogus_credential_is_401(self, client: TestClient):
        response = client.get("/claims/clm_x", headers={"Authorization": "Bearer nqf_dead.beef"})
        assert response.status_code == 401

    def test_health_needs_no_credential(self, client: TestClient):
        """A liveness probe that needs a credential fails for the wrong reasons
        during an incident."""
        assert client.get("/health").status_code == 200

    def test_a_revoked_key_stops_working_mid_session(self, client: TestClient, env):
        headers = env.headers(Role.EDITOR)
        assert (
            client.post("/claims", json={"statement": "before"}, headers=headers).status_code == 201
        )

        key_id = next(
            r.key_id for r in env.api_keys.all_records().values() if Role.EDITOR in r.roles
        )
        env.api_keys.revoke(key_id, env.app.state.nqfin.clock())

        assert (
            client.post("/claims", json={"statement": "after"}, headers=headers).status_code == 401
        )


class TestAuthorizationMatrix:
    @pytest.mark.parametrize(
        ("role", "expected"),
        [(Role.READER, 403), (Role.INGESTOR, 201), (Role.REPORTER, 201), (Role.EDITOR, 201)],
    )
    def test_creating_a_claim_requires_assert(self, client, env, role, expected):
        response = client.post("/claims", json={"statement": "a claim"}, headers=env.headers(role))
        assert response.status_code == expected

    @pytest.mark.parametrize(
        ("role", "expected"),
        [(Role.READER, 403), (Role.INGESTOR, 403), (Role.REPORTER, 200), (Role.EDITOR, 200)],
    )
    def test_ordinary_transitions_require_transition_scope(self, client, env, role, expected):
        claim, _ = _seed_claim_with_official_evidence(client, env)
        response = client.post(
            f"/claims/{claim}/transition",
            json={"target": "single_source_report"},
            headers=env.headers(role),
        )
        assert response.status_code == expected

    @pytest.mark.parametrize(
        ("role", "expected"),
        [(Role.INGESTOR, 403), (Role.REPORTER, 403), (Role.EDITOR, 200)],
    )
    def test_confirming_a_fact_requires_editorial_authority(self, client, env, role, expected):
        """A reporter with full TRANSITION scope still cannot confirm."""
        claim, _ = _seed_claim_with_official_evidence(client, env)
        response = client.post(
            f"/claims/{claim}/transition",
            json={"target": "confirmed_fact"},
            headers=env.headers(role),
        )
        assert response.status_code == expected

    def test_an_ingestion_key_can_pour_in_evidence_but_never_confirm(self, client, env):
        """The property the whole scope split exists for: a leaked ingestion
        credential can create noise, not manufacture confirmed facts."""
        ingestor = env.headers(Role.INGESTOR)
        source = client.post(
            "/sources",
            json={"display_name": "Feed", "directness": "direct"},
            headers=ingestor,
        )
        assert source.status_code == 201
        evidence = client.post(
            "/evidence",
            json={
                "kind": "official_announcement",
                "source_id": source.json()["id"],
                "summary": "looks official",
            },
            headers=ingestor,
        )
        assert evidence.status_code == 201
        claim = client.post("/claims", json={"statement": "manufactured"}, headers=ingestor)
        assert claim.status_code == 201
        assert (
            client.post(
                f"/claims/{claim.json()['id']}/assertions",
                json={"evidence_id": evidence.json()["id"]},
                headers=ingestor,
            ).status_code
            == 201
        )
        denied = client.post(
            f"/claims/{claim.json()['id']}/transition",
            json={"target": "confirmed_fact"},
            headers=ingestor,
        )
        assert denied.status_code == 403
        # Refused at the base TRANSITION requirement, before the status-graded
        # editor check is even reached. Denied earlier is denied better.
        assert denied.json()["reasons"] == ["requires scope 'transition'"]

    @pytest.mark.parametrize(("role", "expected"), [(Role.REPORTER, 403), (Role.EDITOR, 201)])
    def test_retraction_is_editorial(self, client, env, role, expected):
        _claim, evidence = _seed_claim_with_official_evidence(client, env)
        source = client.post(
            "/sources", json={"display_name": "Outlet"}, headers=env.headers(Role.EDITOR)
        ).json()["id"]
        response = client.post(
            f"/evidence/{evidence}/retraction",
            json={"notice_source_id": source, "summary": "withdrawn"},
            headers=env.headers(role),
        )
        assert response.status_code == expected

    def test_reading_the_audit_log_requires_admin_not_editor(self, client, env):
        assert client.get("/audit", headers=env.headers(Role.EDITOR)).status_code == 403
        assert client.get("/audit", headers=env.headers(Role.ADMIN)).status_code == 200

    def test_a_refusal_names_the_missing_scope(self, client, env):
        response = client.post("/claims", json={"statement": "x"}, headers=env.headers(Role.READER))
        assert response.status_code == 403
        assert response.json()["reasons"] == ["requires scope 'assert'"]


class TestAudit:
    def test_a_permitted_act_is_attributed(self, client, env):
        claim = client.post(
            "/claims", json={"statement": "attributed"}, headers=env.headers(Role.EDITOR)
        ).json()["id"]

        events = env.audit.for_subject(claim)
        assert events
        event = events[0]
        assert event.operation is Operation.CREATE_CLAIM
        assert event.outcome is AuditOutcome.PERMITTED
        assert event.actor_id == "svc:editor"
        assert event.credential_id

    def test_a_denied_act_is_recorded(self, client, env):
        """A log of successes only cannot answer what a compromised credential
        tried to do before it was stopped."""
        client.post("/claims", json={"statement": "x"}, headers=env.headers(Role.READER))

        denials = env.audit.denials()
        assert len(denials) == 1
        assert denials[0].operation is Operation.CREATE_CLAIM
        assert denials[0].actor_id == "svc:reader"

    def test_a_denied_transition_records_its_target(self, client, env):
        claim, _ = _seed_claim_with_official_evidence(client, env)
        client.post(
            f"/claims/{claim}/transition",
            json={"target": "confirmed_fact"},
            headers=env.headers(Role.REPORTER),
        )
        denials = env.audit.denials()
        assert any("confirmed_fact" in d.detail for d in denials)

    def test_assertions_carry_the_actor_on_the_node(self, client, env):
        """Attribution belongs in the graph, not only in the audit log: 'who
        attached this evidence' is a provenance question."""
        _claim, _evidence = _seed_claim_with_official_evidence(client, env)
        graph = env.app.state.nqfin.graph
        assertions = graph.assertions()
        assert assertions
        assert all(a.asserted_by == "svc:editor" for a in assertions)

    def test_the_audit_endpoint_filters_denials(self, client, env):
        client.post("/claims", json={"statement": "x"}, headers=env.headers(Role.READER))
        client.post("/claims", json={"statement": "y"}, headers=env.headers(Role.EDITOR))

        all_events = client.get("/audit", headers=env.headers(Role.ADMIN)).json()
        denied = client.get(
            "/audit", params={"denied_only": True}, headers=env.headers(Role.ADMIN)
        ).json()
        assert len(all_events) > len(denied)
        assert all(e["outcome"] == "denied" for e in denied)
