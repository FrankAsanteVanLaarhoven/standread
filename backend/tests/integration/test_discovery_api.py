"""The discovery routes, over HTTP.

The query layer's own tests cover the matching rules. These cover what only the
route layer can get wrong: that categories arrive separately, that a ranked
cursor is validated as a rank rather than a clock, that a source page carries
its disclaimer, and that the whole surface stays read-only and authenticated.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from nqfin.auth.scopes import Role
from nqfin.entities.models import Entity, EntityKind, EntityMention
from nqfin.queries.discovery import SearchCategory
from nqfin.queries.sources import REPUTATION_NOT_IMPLEMENTED
from tests.conftest import T0, build_auth_env

PREFIX = "/v1/intelligence"


@pytest.fixture
def env():
    return build_auth_env()


@pytest.fixture
def client(env) -> TestClient:
    registry = env.app.state.nqfin.entities
    registry.add_entity(
        Entity(
            display_name="Arsenal",
            kind=EntityKind.CLUB,
            known_names=frozenset({"Arsenal", "Arsenal FC"}),
            created_at=T0,
        )
    )
    registry.add_entity(
        Entity(
            display_name="Victor Osimhen",
            kind=EntityKind.PLAYER,
            known_names=frozenset({"Victor Osimhen"}),
            created_at=T0,
        )
    )
    registry.resolve(
        EntityMention(
            name="Bukayo Saka", kind=EntityKind.PLAYER, club_hint="Arsenal", observed_at=T0
        ),
        T0,
    )
    return TestClient(env.app, headers=env.headers(Role.EDITOR))


@pytest.fixture
def seeded(client) -> TestClient:
    """A source, its evidence, and a claim it asserted."""
    source = client.post(
        "/sources", json={"display_name": "The Athletic", "directness": "indirect"}
    ).json()
    evidence = client.post(
        "/evidence",
        json={
            "kind": "published_report",
            "source_id": source["id"],
            "summary": "a report",
            "permission": "publishable",
        },
    ).json()
    claim = client.post("/claims", json={"statement": "Saka signs a new Arsenal contract"}).json()
    client.post(
        f"/claims/{claim['id']}/assertions",
        json={"evidence_id": evidence["id"], "stance": "supports"},
    )
    client.source_id = source["id"]  # type: ignore[attr-defined]
    client.claim_id = claim["id"]  # type: ignore[attr-defined]
    return client


class TestEntitySearchRoute:
    def test_a_name_returns_ranked_candidates(self, client):
        body = client.get(f"{PREFIX}/entities/search", params={"query": "Arsenal"}).json()

        assert body["query"] == "Arsenal"
        assert body["ordered_by"] == "relevance"
        assert body["rows"][0]["canonical_name"] == "Arsenal"
        assert body["rows"][0]["auto_selectable"] is True

    def test_a_ranked_response_never_claims_a_clock(self, client):
        body = client.get(f"{PREFIX}/entities/search", params={"query": "Arsenal"}).json()

        assert "clock_name" not in body
        assert body["pagination"]["ordered_by"] == "relevance"

    def test_the_page_reports_a_real_total(self, client):
        body = client.get(
            f"{PREFIX}/entities/search", params={"query": "Arsenal", "limit": 1}
        ).json()

        assert len(body["rows"]) == 1
        assert body["pagination"]["total_matched"] == 2  # the club and Saka's context
        assert body["pagination"]["has_more"] is True

    def test_the_total_does_not_shrink_as_a_reader_pages(self, client):
        first = client.get(
            f"{PREFIX}/entities/search", params={"query": "Arsenal", "limit": 1}
        ).json()
        second = client.get(
            f"{PREFIX}/entities/search",
            params={"query": "Arsenal", "limit": 1, "cursor": first["pagination"]["next_cursor"]},
        ).json()

        assert second["pagination"]["total_matched"] == first["pagination"]["total_matched"]

    def test_a_clock_cursor_is_refused_on_a_ranked_route(self, client):
        """Each ordering validates its own cursor.

        A shared validator would have to accept both forms, which means
        accepting anything shaped like a pair.
        """
        response = client.get(
            f"{PREFIX}/entities/search",
            params={"query": "Arsenal", "cursor": "2026-01-15T12:00:00+00:00|ent_x"},
        )

        assert response.status_code == 400
        assert response.json()["detail"]["code"] == "INVALID_CURSOR"

    def test_a_mononym_result_is_not_auto_selectable_and_says_why(self, client):
        env_registry = client.app.state.nqfin.entities
        env_registry.add_entity(
            Entity(
                display_name="Casemiro",
                kind=EntityKind.PLAYER,
                known_names=frozenset({"Casemiro"}),
                created_at=T0,
            )
        )

        body = client.get(f"{PREFIX}/entities/search", params={"query": "Casemiro"}).json()

        assert body["rows"][0]["auto_selectable"] is False
        assert any("mononym" in w for w in body["warnings"])

    def test_an_empty_result_uses_open_world_language(self, client):
        body = client.get(f"{PREFIX}/entities/search", params={"query": "Nobody At All"}).json()

        assert body["rows"] == []
        assert any("not evidence that" in w for w in body["warnings"])

    def test_a_missing_query_is_refused_rather_than_matching_everything(self, client):
        assert client.get(f"{PREFIX}/entities/search").status_code == 422


class TestGlobalSearchRoute:
    def test_every_declared_category_is_present_in_the_response(self, seeded):
        body = seeded.get(f"{PREFIX}/search", params={"query": "Arsenal"}).json()

        assert {c.value for c in SearchCategory} <= set(body)

    def test_a_category_that_matched_nothing_is_present_and_empty(self, seeded):
        """Absent keys make "none matched" and "not searched" identical."""
        body = seeded.get(f"{PREFIX}/search", params={"query": "Arsenal"}).json()

        assert body["sources"]["rows"] == []
        assert body["sources"]["matched"] == 0

    def test_categories_are_never_merged_into_one_ranking(self, seeded):
        body = seeded.get(f"{PREFIX}/search", params={"query": "Arsenal"}).json()

        assert "rows" not in body
        assert "results" not in body
        for category in SearchCategory:
            assert isinstance(body[category.value]["rows"], list)

    def test_each_category_reaches_its_own_kind_of_object(self, seeded):
        entities = seeded.get(f"{PREFIX}/search", params={"query": "Arsenal"}).json()
        claims = seeded.get(f"{PREFIX}/search", params={"query": "Saka signs"}).json()
        sources = seeded.get(f"{PREFIX}/search", params={"query": "The Athletic"}).json()

        assert entities["entities"]["rows"], "no entity matched a club name"
        assert claims["claims"]["rows"], "no claim matched its own statement"
        assert sources["sources"]["rows"], "no source matched its own name"
        assert claims["claims"]["rows"][0]["claim_lineage_id"].startswith("clm_")

    def test_a_truncated_category_says_so_rather_than_capping_silently(self, seeded):
        for index in range(4):
            seeded.post("/claims", json={"statement": f"Arsenal transfer note {index}"})

        body = seeded.get(f"{PREFIX}/search", params={"query": "Arsenal", "limit": 2}).json()

        assert body["claims"]["truncated"] is True
        assert body["claims"]["matched"] > len(body["claims"]["rows"])
        assert any("showing 2 of" in w for w in body["warnings"])

    def test_a_missing_projection_is_declared_rather_than_shown_as_no_relationships(self, seeded):
        seeded.app.state.nqfin.projection = None

        body = seeded.get(f"{PREFIX}/search", params={"query": "Arsenal"}).json()

        assert body["relationships"]["rows"] == []
        assert any("was not searched" in w for w in body["warnings"])

    def test_nothing_found_uses_open_world_language(self, seeded):
        body = seeded.get(f"{PREFIX}/search", params={"query": "Nothing Whatsoever"}).json()

        assert any("not evidence that" in w for w in body["warnings"])


class TestSourceRoutes:
    def test_the_detail_page_carries_its_disclaimer(self, seeded):
        body = seeded.get(f"{PREFIX}/sources/{seeded.source_id}").json()

        assert body["reputation_note"] == REPUTATION_NOT_IMPLEMENTED
        assert REPUTATION_NOT_IMPLEMENTED in body["warnings"]

    def test_the_detail_page_publishes_no_score(self, seeded):
        response = seeded.get(f"{PREFIX}/sources/{seeded.source_id}")

        assert "reliability_prior" not in response.json()["history"]
        assert "score" not in response.text.lower().replace("scoring is not implemented", "")

    def test_identity_and_history_stay_separate(self, seeded):
        body = seeded.get(f"{PREFIX}/sources/{seeded.source_id}").json()

        assert body["identity"]["display_name"] == "The Athletic"
        assert "display_name" not in body["history"]

    def test_originating_and_derivative_reporting_are_distinguished(self, seeded):
        body = seeded.get(f"{PREFIX}/sources/{seeded.source_id}").json()

        assert body["history"]["originating_count"] == 1
        assert body["history"]["derivative_count"] == 0

    def test_claims_by_source_returns_the_lineage(self, seeded):
        body = seeded.get(f"{PREFIX}/sources/{seeded.source_id}/claims").json()

        assert [r["claim_lineage_id"] for r in body["rows"]] == [seeded.claim_id]
        assert body["clock_name"] == "publication_time"
        assert REPUTATION_NOT_IMPLEMENTED in body["warnings"]

    def test_an_unknown_source_returns_a_stable_code(self, seeded):
        response = seeded.get(f"{PREFIX}/sources/src_nope")

        assert response.status_code == 404
        assert response.json()["detail"]["code"] == "SOURCE_NOT_FOUND"

    def test_an_inverted_publication_window_is_refused(self, seeded):
        response = seeded.get(
            f"{PREFIX}/sources/{seeded.source_id}/claims",
            params={
                "published_from": "2026-02-01T00:00:00Z",
                "published_to": "2026-01-01T00:00:00Z",
            },
        )

        assert response.status_code == 422
        assert response.json()["detail"]["code"] == "INVALID_INTERVAL"


class TestDiscoveryChangesNothing:
    def test_searching_leaves_every_store_untouched(self, seeded):
        """The behavioural half of the read-only guarantee, through HTTP."""
        state = seeded.app.state.nqfin
        before = (
            {c.id: c for c in state.graph.claims()},
            state.graph.edges,
            state.entities.resolutions(),
            state.entities.entities(),
            state.entities.review_queue(),
        )

        for path, params in (
            (f"{PREFIX}/search", {"query": "Arsenal"}),
            (f"{PREFIX}/entities/search", {"query": "Arsenal"}),
            (f"{PREFIX}/sources/{seeded.source_id}", {}),
            (f"{PREFIX}/sources/{seeded.source_id}/claims", {}),
        ):
            assert seeded.get(path, params=params).status_code == 200

        assert (
            {c.id: c for c in state.graph.claims()},
            state.graph.edges,
            state.entities.resolutions(),
            state.entities.entities(),
            state.entities.review_queue(),
        ) == before

    @pytest.mark.parametrize(
        "path",
        [
            f"{PREFIX}/search",
            f"{PREFIX}/entities/search",
            f"{PREFIX}/sources/src_x",
            f"{PREFIX}/sources/src_x/claims",
        ],
    )
    def test_every_discovery_route_requires_a_credential(self, env, path):
        anonymous = TestClient(env.app)

        assert anonymous.get(path, params={"query": "Arsenal"}).status_code == 401
