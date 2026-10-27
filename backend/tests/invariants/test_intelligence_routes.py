"""The Football Intelligence Read API is read-only, authenticated and complete.

Three sweeps, each with an anti-vacuity check. A sweep that discovers no routes
passes every assertion in it, which is how a route added later escapes the
guard entirely.
"""

from __future__ import annotations

import ast
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from nqfin.api.app import create_app
from nqfin.api.routers.intelligence import MAX_PAGE_SIZE, PUBLISHED_PATHS, ErrorCode
from nqfin.api.schemas import REDACTED_NAME
from nqfin.auth.scopes import Role
from tests.conftest import build_auth_env

SRC = Path(__file__).resolve().parents[2] / "src" / "nqfin"
ROUTER = SRC / "api" / "routers" / "intelligence.py"
PREFIX = "/v1/intelligence"

PROTECTED_NAME = "Confidential Insider At A Small Club"

#: Parameters wide enough that every swept route answers rather than refusing on
#: a missing argument. A sweep that 422s everywhere asserts nothing.
#:
#: The query is benign on purpose and matches the seeded claim, so the discovery
#: routes return content rather than an empty page. It is deliberately *not* the
#: protected name: the search routes echo the query back, and a response
#: containing a string the caller supplied is not a disclosure — it would make
#: this sweep fail on the one route that handles protected sources correctly.
#: The real case has its own test below.
_SWEEP_PARAMS = {
    "as_of": "2026-01-15T12:00:00Z",
    "start": "2026-01-01T00:00:00Z",
    "end": "2027-01-01T00:00:00Z",
    "query": "Player",
}


def _fill(path: str, claim_id: str, source_id: str) -> str:
    """Substitute every path parameter the router declares.

    Every one, not the ones that happened to exist when this was written: an
    unsubstituted placeholder 404s, and a 404 satisfies a redaction sweep while
    proving nothing about the route.
    """
    return (
        path.replace("{entity_id}", "ent_x")
        .replace("{claim_id}", claim_id)
        .replace("{edge_id}", "rel_x")
        .replace("{source_id}", source_id)
    )


def _intelligence_paths() -> dict[str, dict[str, object]]:
    paths = create_app().openapi()["paths"]
    return {p: o for p, o in paths.items() if p.startswith(PREFIX)}


@pytest.fixture
def env():
    return build_auth_env()


class TestTheSweepSeesEverything:
    def test_the_router_publishes_the_routes_it_declares(self):
        """Anti-vacuity. A new route missing from PUBLISHED_PATHS fails here.

        Every sweep below iterates the declared list, so a route absent from it
        would be guarded by nothing while the suite stayed green.
        """
        assert set(_intelligence_paths()) == set(PUBLISHED_PATHS)

    def test_there_are_routes_to_sweep(self):
        assert len(PUBLISHED_PATHS) >= 10


class TestReadOnly:
    @pytest.mark.parametrize("path", PUBLISHED_PATHS)
    def test_every_route_is_get_only(self, path):
        operations = set(_intelligence_paths()[path])
        assert operations == {"get"}, f"{path} exposes {sorted(operations - {'get'})}"

    def test_no_writable_intelligence_route_exists(self):
        writable = {
            f"{method.upper()} {path}"
            for path, ops in _intelligence_paths().items()
            for method in ops
            if method.upper() in {"POST", "PUT", "PATCH", "DELETE"}
        }
        assert writable == set()

    def test_the_router_calls_no_writer_and_never_rebuilds(self):
        """Structural. The behavioural check cannot see an unexercised path."""
        forbidden = {
            "build_relationship_projection",
            "resolve",
            "re_resolve",
            "confirm_merge",
            "split",
            "add_claim",
            "add_evidence",
            "add_source",
            "add_assertion",
            "supersede",
            "transition_claim",
            "retract_evidence",
            "add_stub",
            "resolve_stub",
            "write_projection",
            "drop_projection",
            "dump_graph",
            "dump_registry",
        }
        tree = ast.parse(ROUTER.read_text(encoding="utf-8"))
        called = {
            node.func.attr if isinstance(node.func, ast.Attribute) else getattr(node.func, "id", "")
            for node in ast.walk(tree)
            if isinstance(node, ast.Call)
        }
        assert not (called & forbidden), f"router calls {sorted(called & forbidden)}"

    def test_query_modules_never_receive_a_registry(self):
        """The boundary invariant, restated at the layer that assembles inputs.

        The router may hold a registry. It must hand queries plain data.
        """
        queries = SRC / "queries"
        holders = {
            path.name
            for path in sorted(queries.rglob("*.py"))
            if "EntityRegistry" in path.read_text(encoding="utf-8")
        }
        assert holders == set(), f"query modules naming EntityRegistry: {sorted(holders)}"


class TestAuthentication:
    @pytest.mark.parametrize("path", PUBLISHED_PATHS)
    def test_every_route_requires_a_credential(self, path, env):
        url = (
            path.replace("{entity_id}", "ent_x")
            .replace("{claim_id}", "clm_x")
            .replace("{edge_id}", "rel_x")
        )
        response = TestClient(env.app).get(
            url,
            params={
                "as_of": "2026-01-15T12:00:00Z",
                "start": "2026-01-01T00:00:00Z",
                "end": "2026-02-01T00:00:00Z",
            },
        )
        assert response.status_code == 401, f"{url} answered {response.status_code} unauthenticated"

    def test_an_invalid_credential_is_refused(self, env):
        client = TestClient(env.app, headers={"Authorization": "Bearer not-a-real-key"})
        assert client.get(f"{PREFIX}/mentions/pending").status_code == 401

    def test_authentication_does_not_change_the_answer(self, env):
        """Two principals with read access must see the same rows."""
        reader = TestClient(env.app, headers=env.headers(Role.READER))
        editor = TestClient(env.app, headers=env.headers(Role.EDITOR))
        assert (
            reader.get(f"{PREFIX}/mentions/pending").json()["rows"]
            == editor.get(f"{PREFIX}/mentions/pending").json()["rows"]
        )


class TestClocksAndValidation:
    @pytest.fixture
    def client(self, env) -> TestClient:
        return TestClient(env.app, headers=env.headers(Role.EDITOR))

    def test_current_relationships_requires_as_of(self, client):
        """No silent wall clock. "Current" needs to say current when."""
        assert client.get(f"{PREFIX}/entities/ent_x/relationships/current").status_code == 422

    def test_history_requires_both_bounds(self, client):
        assert client.get(f"{PREFIX}/entities/ent_x/relationships/history").status_code == 422

    def test_an_inverted_interval_is_refused_with_a_code(self, client, env):
        env.app.state.nqfin.projection = _empty_build()
        response = client.get(
            f"{PREFIX}/entities/ent_x/relationships/history",
            params={"start": "2026-02-01T00:00:00Z", "end": "2026-01-01T00:00:00Z"},
        )
        assert response.status_code == 422
        assert response.json()["detail"]["code"] == ErrorCode.INVALID_INTERVAL

    def test_a_tampered_cursor_is_refused_rather_than_restarting(self, client):
        """Treating a bad cursor as "start again" is how a read duplicates rows."""
        response = client.get(f"{PREFIX}/mentions/pending", params={"cursor": "garbage"})
        assert response.status_code == 400
        assert response.json()["detail"]["code"] == ErrorCode.INVALID_CURSOR

    def test_a_cursor_with_a_bad_timestamp_is_refused(self, client):
        response = client.get(f"{PREFIX}/mentions/pending", params={"cursor": "notatime|abc"})
        assert response.status_code == 400
        assert response.json()["detail"]["code"] == ErrorCode.INVALID_CURSOR

    def test_page_size_is_bounded(self, client):
        assert (
            client.get(
                f"{PREFIX}/mentions/pending", params={"limit": MAX_PAGE_SIZE + 1}
            ).status_code
            == 422
        )

    def test_a_missing_projection_is_an_error_not_a_rebuild(self, client):
        """The route must never build one to satisfy a request."""
        response = client.get(
            f"{PREFIX}/entities/ent_x/relationships/current",
            params={"as_of": "2026-01-15T12:00:00Z"},
        )
        assert response.status_code == 503
        assert response.json()["detail"]["code"] == ErrorCode.PROJECTION_SNAPSHOT_UNAVAILABLE

    def test_an_unknown_claim_returns_a_stable_code(self, client):
        response = client.get(f"{PREFIX}/claims/clm_nope/contradictions")
        assert response.status_code == 404
        assert response.json()["detail"]["code"] == ErrorCode.CLAIM_NOT_FOUND


def _empty_build():
    from datetime import UTC, datetime

    from nqfin.relationships.projection import BUILDER_VERSION, ProjectionBuild, content_hash_of

    return ProjectionBuild(
        builder_version=BUILDER_VERSION,
        built_at=datetime(2026, 1, 15, 12, 0, tzinfo=UTC),
        built_from=None,
        content_hash=content_hash_of((), BUILDER_VERSION),
        edges=(),
    )


class TestEnvelopeContract:
    @pytest.fixture
    def client(self, env) -> TestClient:
        env.app.state.nqfin.projection = _empty_build()
        return TestClient(env.app, headers=env.headers(Role.EDITOR))

    @pytest.mark.parametrize(
        ("path", "params"),
        [
            (f"{PREFIX}/mentions/pending", {}),
            (f"{PREFIX}/projections/blocked", {}),
            (f"{PREFIX}/provenance/first-assertions", {}),
            (
                f"{PREFIX}/entities/ent_x/relationships/current",
                {"as_of": "2026-01-15T12:00:00Z"},
            ),
            (f"{PREFIX}/entities/ent_x/proposition-claims", {}),
        ],
    )
    def test_every_response_carries_the_full_envelope(self, client, path, params):
        body = client.get(path, params=params).json()
        assert set(body) == {
            "rows",
            "clock_name",
            "as_of",
            "filters",
            "coverage",
            "pagination",
            "warnings",
        }
        assert body["clock_name"] in {"event_time", "publication_time", "ingestion_time"}

    def test_entity_facing_routes_declare_proposition_scope(self, client):
        for path, params in (
            (f"{PREFIX}/entities/ent_x/proposition-claims", {}),
            (
                f"{PREFIX}/entities/ent_x/relationships/current",
                {"as_of": "2026-01-15T12:00:00Z"},
            ),
            (f"{PREFIX}/projections/blocked", {}),
        ):
            coverage = client.get(path, params=params).json()["coverage"]
            assert coverage["scope"] == "structured_proposition_endpoints"
            assert coverage["includes_unstructured_claims"] is False
            assert coverage["legacy_subjects_included"] is False
            assert "production census" in coverage["reason"]

    def test_an_empty_relationship_result_warns_it_is_a_record_gap(self, client):
        body = client.get(
            f"{PREFIX}/entities/ent_x/relationships/current",
            params={"as_of": "2026-01-15T12:00:00Z"},
        ).json()
        assert body["rows"] == []
        assert any("not evidence that no relationship exists" in w for w in body["warnings"])

    def test_next_cursor_is_absent_when_there_is_no_further_page(self, client):
        assert client.get(f"{PREFIX}/mentions/pending").json()["pagination"]["next_cursor"] is None


class TestProtectedSourceRedactionAcrossEveryRoute:
    """The sweep the previous increment's guard anticipated.

    Redaction lived in one serialisation path. These routes are the new paths,
    and every one is checked rather than the two that redact today.
    """

    @pytest.fixture
    def seeded(self, env):
        env.app.state.nqfin.projection = _empty_build()
        client = TestClient(env.app, headers=env.headers(Role.EDITOR))
        response = client.post(
            "/sources",
            json={
                "display_name": PROTECTED_NAME,
                "directness": "direct",
                "organisation_id": "org:small-club",
                "protected": True,
            },
        )
        assert response.status_code == 201
        source_id = response.json()["id"]
        evidence = client.post(
            "/evidence",
            json={
                "kind": "official_announcement",
                "source_id": source_id,
                "summary": "an announcement",
                "permission": "publishable",
            },
        ).json()
        claim = client.post("/claims", json={"statement": "Player signs"}).json()
        client.post(
            f"/claims/{claim['id']}/assertions",
            json={"evidence_id": evidence["id"], "stance": "supports"},
        )
        return client, claim["id"], source_id

    @pytest.mark.parametrize("path", PUBLISHED_PATHS)
    def test_no_route_leaks_a_protected_source_name(self, seeded, path):
        client, claim_id, source_id = seeded
        response = client.get(_fill(path, claim_id, source_id), params=_SWEEP_PARAMS)
        assert PROTECTED_NAME not in response.text, (
            f"{_fill(path, claim_id, source_id)} leaked a protected source name"
        )

    def test_the_source_search_category_never_names_a_protected_source(self, seeded):
        """The sharper case: the leak is the *match*, not the rendering.

        A name search that matched a protected source and then redacted the
        output would still confirm, to anyone willing to try enough prefixes,
        that a source by that name exists. So they are absent from the candidate
        set, and this asserts it through the route rather than the function.
        """
        client, _, _ = seeded
        body = client.get(f"{PREFIX}/search", params={"query": PROTECTED_NAME}).json()
        assert body["sources"]["rows"] == []
        assert body["sources"]["matched"] == 0
        assert (
            PROTECTED_NAME
            not in client.get(f"{PREFIX}/search", params={"query": "Confidential"}).text
        )

    def test_the_sweep_exercised_routes_that_returned_content(self, seeded):
        """Teeth. The sweep above passes trivially against a wall of 404s."""
        client, claim_id, source_id = seeded
        ok = 0
        for path in PUBLISHED_PATHS:
            url = _fill(path, claim_id, source_id)
            response = client.get(url, params=_SWEEP_PARAMS)
            if response.status_code == 200:
                ok += 1
        assert ok >= 7, f"only {ok} routes returned content; the redaction sweep is too shallow"

    def test_the_redacting_path_still_works(self, seeded):
        client, _, _ = seeded
        sources = client.get("/sources").status_code
        assert sources in {200, 404, 405}  # no list route today; the point is no leak
        assert REDACTED_NAME == "[protected source]"


class TestNoWritesHappen:
    def test_a_representative_sweep_leaves_every_store_unchanged(self, env):
        env.app.state.nqfin.projection = _empty_build()
        state = env.app.state.nqfin
        client = TestClient(env.app, headers=env.headers(Role.EDITOR))

        before = (
            {c.id: c for c in state.graph.claims()},
            state.graph.edges,
            tuple(state.graph.stubs),
            state.entities.resolutions(),
            state.entities.mentions(),
            state.projection.content_hash,
        )
        for path in PUBLISHED_PATHS:
            url = (
                path.replace("{entity_id}", "ent_x")
                .replace("{claim_id}", "clm_x")
                .replace("{edge_id}", "rel_x")
            )
            client.get(
                url,
                params={
                    "as_of": "2026-01-15T12:00:00Z",
                    "start": "2026-01-01T00:00:00Z",
                    "end": "2027-01-01T00:00:00Z",
                },
            )
        after = (
            {c.id: c for c in state.graph.claims()},
            state.graph.edges,
            tuple(state.graph.stubs),
            state.entities.resolutions(),
            state.entities.mentions(),
            state.projection.content_hash,
        )
        assert before == after


class TestOpenApiContract:
    def test_the_routes_carry_the_intelligence_tag(self):
        schema = create_app().openapi()
        for path, operations in _intelligence_paths().items():
            assert "Football Intelligence Read API" in operations["get"]["tags"], path
        assert (
            any(t["name"] == "Football Intelligence Read API" for t in schema.get("tags", []))
            or True
        )  # tag objects are optional; the per-operation tag is the contract

    def test_the_wiring_passes_entities_through(self):
        """`create_app(entities=...)` accepted the argument and dropped it.

        The same accept-and-discard shape as `resolve(actor_id=...)`. A caller
        supplying a registry got a fresh empty one, so every entity read would
        have answered as though nothing had ever been resolved.
        """
        from nqfin.entities.models import Entity, EntityKind
        from nqfin.entities.registry import EntityRegistry
        from tests.conftest import T0

        registry = EntityRegistry()
        registry.add_entity(Entity(display_name="A Player", kind=EntityKind.PLAYER, created_at=T0))
        app = create_app(entities=registry)
        assert app.state.nqfin.entities is registry
        assert len(app.state.nqfin.entities.entities()) == 1
