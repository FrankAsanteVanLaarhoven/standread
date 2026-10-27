"""Entity endpoints over HTTP, including who is allowed to decide identity."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from nqfin.auth.scopes import Role
from tests.conftest import build_auth_env

DOB = "1991-07-08"
OTHER_DOB = "1997-03-22"


@pytest.fixture
def env():  # type: ignore[no-untyped-def]
    return build_auth_env()


@pytest.fixture
def client(env) -> TestClient:  # type: ignore[no-untyped-def]
    return TestClient(env.app)


def _resolve(client, env, role=Role.EDITOR, **payload):  # type: ignore[no-untyped-def]
    body = {"kind": "player", **payload}
    return client.post("/entities/resolve", json=body, headers=env.headers(role))


class TestResolution:
    def test_a_mention_resolves_and_explains_itself(self, client, env):
        response = _resolve(client, env, name="Virgil van Dijk", date_of_birth=DOB)
        assert response.status_code == 201
        body = response.json()
        assert body["entity_id"]
        assert body["created_new_entity"] is True

    def test_two_providers_resolve_to_one_entity(self, client, env):
        first = _resolve(client, env, name="Virgil van Dijk", date_of_birth=DOB).json()
        second = _resolve(
            client,
            env,
            name="Dijk, Virgil van",
            date_of_birth=DOB,
            provider="licensed_feed",
            external_id="5521",
        ).json()

        assert second["decision"] == "auto_merge"
        assert second["entity_id"] == first["entity_id"]
        assert second["reasons"]

    def test_namesakes_with_different_birthdays_stay_separate(self, client, env):
        first = _resolve(client, env, name="Danny Ward", date_of_birth=DOB).json()
        second = _resolve(client, env, name="Danny Ward", date_of_birth=OTHER_DOB).json()
        assert first["entity_id"] != second["entity_id"]

    def test_an_uncertain_match_lands_in_the_review_queue(self, client, env):
        _resolve(client, env, name="Danny Ward")
        second = _resolve(client, env, name="Danny Ward").json()
        assert second["decision"] == "review"
        assert second["review_candidates"]

        queue = client.get("/entities/review/queue", headers=env.headers(Role.EDITOR)).json()
        assert len(queue) == 1
        assert queue[0]["mention_name"] == "Danny Ward"
        assert queue[0]["reasons"]

    def test_ingestion_may_resolve_but_not_decide_identity(self, client, env):
        """An ingestion key can propose entities all day and never merge two
        people together."""
        assert _resolve(client, env, role=Role.INGESTOR, name="Someone").status_code == 201
        denied = client.post(
            "/entities/merge",
            json={"left_entity_id": "ent_a", "right_entity_id": "ent_b"},
            headers=env.headers(Role.INGESTOR),
        )
        assert denied.status_code == 403
        assert denied.json()["reasons"] == ["requires scope 'editor'"]

    def test_a_reader_cannot_resolve(self, client, env):
        assert _resolve(client, env, role=Role.READER, name="Someone").status_code == 403


class TestMergeAndSplit:
    def _two_namesakes(self, client, env):  # type: ignore[no-untyped-def]
        first = _resolve(client, env, name="Danny Ward").json()
        second = _resolve(client, env, name="Danny Ward").json()
        return first["entity_id"], second["entity_id"]

    def test_an_editor_can_merge_and_the_alias_resolves(self, client, env):
        left, right = self._two_namesakes(client, env)
        response = client.post(
            "/entities/merge",
            json={"left_entity_id": left, "right_entity_id": right},
            headers=env.headers(Role.EDITOR),
        )
        assert response.status_code == 200
        body = response.json()
        assert set(body["aliases"]) == {left, right}

        aliases = client.get(f"/entities/{right}/aliases", headers=env.headers(Role.EDITOR)).json()
        assert set(aliases) == {left, right}

    def test_a_merge_is_reversible_over_http(self, client, env):
        left, right = self._two_namesakes(client, env)
        merge = client.post(
            "/entities/merge",
            json={"left_entity_id": left, "right_entity_id": right},
            headers=env.headers(Role.EDITOR),
        ).json()

        split = client.post(
            "/entities/split",
            json={"merge_id": merge["merge_id"], "reason": "different players"},
            headers=env.headers(Role.EDITOR),
        )
        assert split.status_code == 200

        aliases = client.get(f"/entities/{right}/aliases", headers=env.headers(Role.EDITOR)).json()
        assert aliases == [right]

    def test_a_merge_is_attributed_in_the_audit_log(self, client, env):
        """Identity decisions about real people are attributable acts."""
        left, right = self._two_namesakes(client, env)
        client.post(
            "/entities/merge",
            json={"left_entity_id": left, "right_entity_id": right},
            headers=env.headers(Role.EDITOR),
        )
        merges = env.app.state.nqfin.entities.merges()
        assert merges[0].actor_id == "svc:editor"

    def test_splitting_an_unknown_merge_is_a_404(self, client, env):
        response = client.post(
            "/entities/split",
            json={"merge_id": "mrg_nope", "reason": "x"},
            headers=env.headers(Role.EDITOR),
        )
        assert response.status_code == 404
