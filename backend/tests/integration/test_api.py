"""API contract tests.

These exercise the full stack through HTTP, including the two behaviours that
must never regress at the boundary: protected sources are redacted, and a
refused promotion explains itself.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from nqfin.api.schemas import REDACTED_NAME
from nqfin.auth.scopes import Role
from tests.conftest import build_auth_env


@pytest.fixture
def client() -> TestClient:
    """Authenticated as an editor.

    These tests are about evidence behaviour, not authorisation; the
    authorisation matrix lives in test_authz.py.
    """
    env = build_auth_env()
    return TestClient(env.app, headers=env.headers(Role.EDITOR))


def _source(client: TestClient, **kwargs) -> str:  # type: ignore[no-untyped-def]
    payload = {"display_name": "Source", "directness": "indirect", **kwargs}
    response = client.post("/sources", json=payload)
    assert response.status_code == 201, response.text
    return response.json()["id"]


def _evidence(client: TestClient, source_id: str, **kwargs) -> str:  # type: ignore[no-untyped-def]
    payload = {
        "kind": "published_report",
        "source_id": source_id,
        "summary": "a report",
        "permission": "publishable",
        **kwargs,
    }
    response = client.post("/evidence", json=payload)
    assert response.status_code == 201, response.text
    return response.json()["id"]


def _claim(client: TestClient, statement: str = "Player X joins Club Y") -> str:
    response = client.post("/claims", json={"statement": statement})
    assert response.status_code == 201, response.text
    return response.json()["id"]


class TestHealth:
    def test_health_reports_version(self, client: TestClient):
        response = client.get("/health")
        assert response.status_code == 200
        assert response.json()["status"] == "ok"
        assert response.json()["version"]


class TestSourceProtection:
    def test_a_protected_source_is_redacted_on_read(self, client: TestClient):
        source_id = _source(
            client, display_name="Confidential contact", organisation_id="club-x", protected=True
        )
        body = client.get(f"/sources/{source_id}").json()
        assert body["display_name"] == REDACTED_NAME
        assert body["organisation_id"] is None
        assert body["protected"] is True

    def test_a_protected_source_is_redacted_on_creation_response(self, client: TestClient):
        response = client.post(
            "/sources",
            json={"display_name": "Confidential", "directness": "direct", "protected": True},
        )
        assert response.json()["display_name"] == REDACTED_NAME

    def test_an_unprotected_source_is_returned_in_full(self, client: TestClient):
        source_id = _source(client, display_name="Public wire", organisation_id="wire")
        body = client.get(f"/sources/{source_id}").json()
        assert body["display_name"] == "Public wire"
        assert body["organisation_id"] == "wire"

    def test_unknown_source_is_a_404(self, client: TestClient):
        response = client.get("/sources/src_nonexistent")
        assert response.status_code == 404
        assert response.json()["error"] == "UnknownNodeError"


class TestClaimLifecycle:
    def test_a_new_claim_starts_unresolved_and_reads_as_signal(self, client: TestClient):
        body = client.get(f"/claims/{_claim(client)}").json()
        assert body["status"] == "unresolved"
        assert body["public_status"] == "signal"
        assert body["independent_support_count"] == 0

    def test_promotion_returns_the_successor_and_keeps_the_original(self, client: TestClient):
        source_id = _source(client, organisation_id="outlet-a")
        evidence_id = _evidence(client, source_id)
        claim_id = _claim(client)
        client.post(f"/claims/{claim_id}/assertions", json={"evidence_id": evidence_id})

        response = client.post(
            f"/claims/{claim_id}/transition", json={"target": "single_source_report"}
        )
        assert response.status_code == 200
        successor = response.json()
        assert successor["id"] != claim_id
        assert successor["status"] == "single_source_report"
        assert successor["revision"] == 2

        original = client.get(f"/claims/{claim_id}").json()
        assert original["status"] == "unresolved"
        assert original["superseded_by"] == successor["id"]
        assert client.get(f"/claims/{claim_id}/current").json()["id"] == successor["id"]

    def test_circular_reporting_is_refused_with_an_explanation(self, client: TestClient):
        """The headline behaviour, asserted end to end over HTTP."""
        wire = _source(client, display_name="Wire", directness="direct")
        wire_story = _evidence(client, wire, summary="original")
        claim_id = _claim(client)
        client.post(f"/claims/{claim_id}/assertions", json={"evidence_id": wire_story})

        for i in range(4):
            aggregator = _source(client, display_name=f"Aggregator {i}", directness="aggregator")
            rewrite = _evidence(client, aggregator, summary="rewrite", derived_from=[wire_story])
            client.post(f"/claims/{claim_id}/assertions", json={"evidence_id": rewrite})

        current = client.get(f"/claims/{claim_id}").json()
        assert current["supporting_count"] == 5
        assert current["independent_support_count"] == 1

        response = client.post(
            f"/claims/{claim_id}/transition", json={"target": "independently_corroborated"}
        )
        assert response.status_code == 422
        body = response.json()
        assert body["error"] == "EvidenceRequirementError"
        assert any("independent origins" in reason for reason in body["reasons"])

    def test_genuine_corroboration_is_accepted(self, client: TestClient):
        claim_id = _claim(client)
        for org in ("outlet-a", "outlet-b"):
            source_id = _source(client, organisation_id=org)
            evidence_id = _evidence(client, source_id)
            client.post(f"/claims/{claim_id}/assertions", json={"evidence_id": evidence_id})

        response = client.post(
            f"/claims/{claim_id}/transition", json={"target": "independently_corroborated"}
        )
        assert response.status_code == 200
        assert response.json()["public_status"] == "corroborated"

    def test_demoting_a_confirmed_fact_is_refused_as_illegal(self, client: TestClient):
        club = _source(client, display_name="Club", directness="direct", reliability_prior=0.99)
        announcement = _evidence(client, club, kind="official_announcement")
        claim_id = _claim(client)
        client.post(f"/claims/{claim_id}/assertions", json={"evidence_id": announcement})
        confirmed = client.post(
            f"/claims/{claim_id}/transition", json={"target": "confirmed_fact"}
        ).json()
        assert confirmed["public_status"] == "official"

        response = client.post(
            f"/claims/{confirmed['id']}/transition", json={"target": "single_source_report"}
        )
        assert response.status_code == 409
        assert response.json()["error"] == "IllegalTransitionError"


class TestExplainability:
    def test_confidence_is_returned_with_its_full_derivation(self, client: TestClient):
        source_id = _source(client, organisation_id="outlet-a", reliability_prior=0.9)
        evidence_id = _evidence(client, source_id)
        claim_id = _claim(client)
        client.post(f"/claims/{claim_id}/assertions", json={"evidence_id": evidence_id})
        body = client.get(f"/claims/{claim_id}").json()

        confidence = body["confidence"]
        assert 0 < confidence["score"] < 1
        assert confidence["factors"]
        assert all(f["explanation"] for f in confidence["factors"])
        assert confidence["explanation"][0].startswith("base")

    def test_available_transitions_explain_what_is_missing(self, client: TestClient):
        claim_id = _claim(client)
        options = client.get(f"/claims/{claim_id}/transitions").json()
        by_target = {o["target"]: o for o in options}

        # The claim's own status is not offered as a destination: a no-op is
        # not a transition, and listing it would invite an audit record that
        # says nothing happened.
        assert "unresolved" not in by_target
        corroborated = by_target["independently_corroborated"]
        assert corroborated["structurally_legal"] is True
        assert corroborated["evidence_satisfied"] is False
        assert corroborated["reasons"]

    def test_provenance_returns_the_evidence_chain(self, client: TestClient):
        source_id = _source(client, organisation_id="outlet-a")
        evidence_id = _evidence(client, source_id)
        claim_id = _claim(client)
        client.post(f"/claims/{claim_id}/assertions", json={"evidence_id": evidence_id})

        edges = client.get(f"/claims/{claim_id}/provenance").json()
        kinds = {e["edge_type"] for e in edges}
        assert "asserted_by" in kinds
        assert "attributed_to_source" in kinds


class TestRetraction:
    def test_retracted_evidence_stops_supporting_the_claim(self, client: TestClient):
        source_id = _source(client, organisation_id="outlet-a")
        evidence_id = _evidence(client, source_id)
        claim_id = _claim(client)
        client.post(f"/claims/{claim_id}/assertions", json={"evidence_id": evidence_id})
        promoted = client.post(
            f"/claims/{claim_id}/transition", json={"target": "single_source_report"}
        ).json()

        response = client.post(
            f"/evidence/{evidence_id}/retraction",
            json={"notice_source_id": source_id, "summary": "we withdraw this"},
        )
        assert response.status_code == 201
        assert response.json()["retracted"] is True

        body = client.get(f"/claims/{promoted['id']}").json()
        assert body["supporting_count"] == 0
        assert body["public_status"] == "retracted"


class TestTransfers:
    def test_states_are_listed(self, client: TestClient):
        states = client.get("/transfers/states").json()
        assert "deal_collapsed" in states
        assert len(states) == 11

    def test_a_valid_sequence_returns_next_options(self, client: TestClient):
        response = client.post(
            "/transfers/validate",
            json={"states": ["transfer_signal_detected", "transfer_negotiations_active"]},
        )
        body = response.json()
        assert body["valid"] is True
        assert "verbal_agreement_reached" in body["next_legal_states"]

    def test_an_impossible_sequence_is_reported_not_raised(self, client: TestClient):
        response = client.post(
            "/transfers/validate",
            json={"states": ["transfer_signal_detected", "registration_accepted"]},
        )
        assert response.status_code == 200
        assert response.json()["valid"] is False
        assert "registration_accepted" in response.json()["error"]

    def test_collapse_is_terminal_over_http(self, client: TestClient):
        assert client.get("/transfers/states/deal_collapsed/next").json() == []


class TestOpenAPI:
    def test_the_contract_is_generated(self, client: TestClient):
        spec = client.get("/openapi.json").json()
        assert spec["info"]["title"] == "NQ-FIN Evidence API"
        assert "/claims/{claim_id}/transitions" in spec["paths"]


class TestClaimPropositions:
    """The optional proposition payload on claim creation.

    Every identifier is a string at the transport boundary, so the type system
    that keeps `PrincipalId`, `EntityId` and `MentionId` apart cannot help here.
    These rejections are what stands in for it.
    """

    @pytest.fixture
    def authed(self):
        env = build_auth_env()
        return env, TestClient(env.app, headers=env.headers(Role.EDITOR))

    def _mention_id(self, env) -> str:
        """Through the API, not by poking the registry object.

        This fixture used to call `registry.resolve` directly, and passed only
        because persistence was a full-state sync that swept up whatever it
        found in memory. With incremental writes a route persists what its own
        act created, so a mention nobody recorded through a route was never
        recorded — and the proposition's foreign key says so.

        The fixture was wrong, not the constraint: reaching behind the API to
        create state the API is then asked to reference tests a path no client
        has.
        """
        from fastapi.testclient import TestClient

        from nqfin.auth.scopes import Role

        client = TestClient(env.app, headers=env.headers(Role.EDITOR))
        body = client.post(
            "/v1/mentions", json={"mentions": [{"name": "Marcus Rashford", "kind": "player"}]}
        ).json()
        return body["mentions"][0]["mention_id"]

    def test_a_claim_without_a_proposition_is_still_accepted(self, authed):
        """No existing caller has to change. Zero is the normal case."""
        env, client = authed
        response = client.post(
            "/claims", json={"statement": "medical scheduled"}, headers=env.headers(Role.EDITOR)
        )
        assert response.status_code == 201

    def test_a_claim_with_a_valid_proposition_is_accepted(self, authed):
        env, client = authed
        subject = self._mention_id(env)
        other = self._mention_id(env)
        response = client.post(
            "/claims",
            json={
                "statement": "Rashford joins Villa",
                "proposition": {
                    "subject_mention_id": subject,
                    "predicate": "employed_by",
                    "object_mention_id": other,
                },
            },
            headers=env.headers(Role.EDITOR),
        )
        assert response.status_code == 201

    def test_an_entity_id_endpoint_is_rejected(self, authed):
        """Which entity a mention refers to is an editorial decision (ADR-0010)."""
        env, client = authed
        response = client.post(
            "/claims",
            json={
                "statement": "x",
                "proposition": {
                    "subject_mention_id": "ent_0123456789abcdef01234567",
                    "predicate": "employed_by",
                    "object_mention_id": self._mention_id(env),
                },
            },
            headers=env.headers(Role.EDITOR),
        )
        assert response.status_code == 422
        assert "editorial decision" in response.text

    def test_a_principal_id_endpoint_is_rejected(self, authed):
        """A service account is not a party to a football relationship."""
        env, client = authed
        response = client.post(
            "/claims",
            json={
                "statement": "x",
                "proposition": {
                    "subject_mention_id": "svc:editor",
                    "predicate": "employed_by",
                    "object_mention_id": self._mention_id(env),
                },
            },
            headers=env.headers(Role.EDITOR),
        )
        assert response.status_code == 422
        assert "security principal" in response.text

    def test_an_unknown_mention_is_rejected(self, authed):
        env, client = authed
        response = client.post(
            "/claims",
            json={
                "statement": "x",
                "proposition": {
                    "subject_mention_id": self._mention_id(env),
                    "predicate": "employed_by",
                    "object_mention_id": "men_never_observed000000",
                },
            },
            headers=env.headers(Role.EDITOR),
        )
        assert response.status_code == 422
        assert "unknown mention" in response.text

    def test_an_unsupported_predicate_is_rejected(self, authed):
        env, client = authed
        response = client.post(
            "/claims",
            json={
                "statement": "x",
                "proposition": {
                    "subject_mention_id": self._mention_id(env),
                    "predicate": "became_friends_with",
                    "object_mention_id": self._mention_id(env),
                },
            },
            headers=env.headers(Role.EDITOR),
        )
        assert response.status_code == 422

    def test_a_list_of_propositions_is_refused_outright(self, authed):
        """`extra="forbid"` means the plural field is not a field at all."""
        env, client = authed
        response = client.post(
            "/claims",
            json={"statement": "x", "propositions": [{"predicate": "employed_by"}]},
            headers=env.headers(Role.EDITOR),
        )
        assert response.status_code == 422
