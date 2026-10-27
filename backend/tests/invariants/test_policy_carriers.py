"""Policies must not depend on the type that happens to carry them.

This file exists because one already did. ADR-0018's refusal to record a
specific diagnosis lived in the constructor of the relationship declaration
record. When the projection's input authority moved to claim propositions, the
guard did not move with it, and a `DIAGNOSED_WITH` proposition constructed
cleanly and projected an edge. No test noticed, because every test asserted the
refusal *through* the class that carried it.

The audit that followed classified every policy guard in the tree by what it is
bound to:

* **vocabulary** — the rule is stated over an enum or constant, so any carrier
  reading that vocabulary inherits it
* **builder output** — the rule is asserted over what the system emits, so the
  carrier is irrelevant
* **carrier type** — the rule lives in one class's constructor or validator
* **route** — the rule lives in one serialisation path

The last two are the fragile ones, and the tests here are the carrier-independent
half for the policies that had nothing else holding them.
"""

from __future__ import annotations

import ast
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from nqfin.api.schemas import REDACTED_NAME
from nqfin.auth.scopes import Role
from nqfin.domain.enums import EvidenceKind, PublicationPermission
from tests.conftest import build_auth_env

SRC = Path(__file__).resolve().parents[2] / "src" / "nqfin"
API = SRC / "api"

PROTECTED_NAME = "Confidential Whistleblower At A Small Club"


@pytest.fixture
def env():
    return build_auth_env()


@pytest.fixture
def client(env) -> TestClient:
    return TestClient(env.app, headers=env.headers(Role.EDITOR))


class TestProtectedSourceRedaction:
    """Bound to a single serialisation path, and M5.2 is about to add more.

    `SourceOut.from_domain` is the only place a protected source's name is
    replaced. Two routes call it today. A query family that returns a source by
    any other route — which is exactly what the read model milestone builds —
    would expose the name with nothing failing.

    Redaction is not a formatting concern. `docs/threat-model.md` treats a
    protected identity as the thing whose disclosure has consequences outside
    this system.
    """

    def _protected_source(self, client: TestClient) -> str:
        response = client.post(
            "/sources",
            json={
                "display_name": PROTECTED_NAME,
                "directness": "direct",
                "organisation_id": "org:small-club",
                "protected": True,
            },
        )
        assert response.status_code == 201, response.text
        return response.json()["id"]

    def test_the_api_layer_reads_a_source_name_in_exactly_one_place(self):
        """Structural. A second reader is a second thing that can forget.

        Parsed rather than grepped: an attribute access is a use, a docstring
        mentioning the field is not.
        """
        readers: set[str] = set()
        for path in sorted(API.rglob("*.py")):
            tree = ast.parse(path.read_text(encoding="utf-8"))
            for node in ast.walk(tree):
                if (
                    isinstance(node, ast.Attribute)
                    and node.attr == "display_name"
                    and isinstance(node.value, ast.Name)
                    and node.value.id == "source"
                ):
                    readers.add(path.relative_to(SRC).as_posix())
        assert readers == {"api/schemas.py"}, (
            f"a source display name is read in {sorted(readers)}; redaction lives in "
            "SourceOut.from_domain and every reader must go through it"
        )

    def test_no_read_route_returns_a_protected_source_name(self, client):
        """Behavioural, and route-agnostic on purpose.

        Walks every GET the schema exposes rather than the two that redact
        today, so a new read path that skips `SourceOut.from_domain` fails here
        rather than in production.
        """
        source_id = self._protected_source(client)
        app = client.app
        paths = app.openapi()["paths"]  # type: ignore[attr-defined]

        checked = 0
        for path, operations in paths.items():
            if "get" not in operations:
                continue
            url = path.replace("{source_id}", source_id)
            if "{" in url:
                continue  # needs an id this test does not have
            response = client.get(url)
            if response.status_code >= 400:
                continue
            checked += 1
            assert PROTECTED_NAME not in response.text, f"GET {url} leaked a protected source name"
        assert checked >= 2, f"only {checked} read routes exercised; the sweep is too narrow"

    def test_the_redacting_path_still_redacts(self, client):
        """Teeth. The sweep above passes trivially if nothing returns sources."""
        source_id = self._protected_source(client)
        body = client.get(f"/sources/{source_id}").json()
        assert body["display_name"] == REDACTED_NAME
        assert body["organisation_id"] is None
        assert body["protected"] is True

    def test_an_unprotected_source_is_not_redacted(self, client):
        """The other direction: redaction must not become blanket suppression."""
        response = client.post(
            "/sources", json={"display_name": "Ordinary Outlet", "directness": "indirect"}
        )
        source_id = response.json()["id"]
        assert client.get(f"/sources/{source_id}").json()["display_name"] == "Ordinary Outlet"


class TestPublicationPermissionIsNotYetEnforced:
    """A policy claimed in a docstring and bound to nothing.

    `PublicationPermission` says of itself: *"This is enforced at the publication
    boundary, not merely displayed."* There is no publication boundary in this
    codebase. `EvidenceOut` returns the summary of off-record evidence in full,
    alongside `is_quotable: false`.

    That is defensible — the API serves a newsroom, not readers, and the
    boundary is a component nobody has built. It is *not* defensible for the
    vocabulary to describe an enforcement that does not exist, because the next
    person to build a reader-facing surface will read that sentence and assume
    the check is already somewhere.

    These tests pin the true state so the claim and the code cannot drift
    further apart, and so that building the boundary has a failing test waiting
    for it.
    """

    def _off_record_evidence(self, client: TestClient) -> dict[str, object]:
        source = client.post(
            "/sources", json={"display_name": "Briefing source", "directness": "direct"}
        ).json()
        response = client.post(
            "/evidence",
            json={
                "kind": EvidenceKind.BACKGROUND_BRIEFING.value,
                "source_id": source["id"],
                "summary": "the unquotable detail",
                "permission": PublicationPermission.OFF_RECORD.value,
            },
        )
        assert response.status_code == 201, response.text
        return response.json()

    def test_unquotable_evidence_is_flagged(self, client):
        evidence = self._off_record_evidence(client)
        assert evidence["is_quotable"] is False
        assert evidence["permission"] == PublicationPermission.OFF_RECORD.value

    def test_its_content_is_returned_in_full_because_no_boundary_exists(self, client):
        """Recording the gap, not endorsing it.

        If a publication boundary is built and this starts failing, the boundary
        is working and this test should be replaced by one asserting suppression.
        """
        assert self._off_record_evidence(client)["summary"] == "the unquotable detail"

    def test_the_quotable_predicate_is_bound_to_the_vocabulary(self):
        """What *is* solid: the rule is stated over the enum, not a carrier.

        Any surface deciding what to publish reads the same constant, so the
        boundary that gets built will inherit the definition rather than restate
        it.
        """
        from nqfin.domain.enums import QUOTABLE_PERMISSIONS
        from nqfin.domain.models import Evidence

        assert {PublicationPermission.PUBLISHABLE} == QUOTABLE_PERMISSIONS
        for permission in PublicationPermission:
            evidence = Evidence(
                kind=EvidenceKind.PUBLISHED_REPORT,
                source_id="src_x",  # type: ignore[arg-type]
                summary="x",
                permission=permission,
            )
            assert evidence.is_quotable == (permission in QUOTABLE_PERMISSIONS)


class TestPoliciesAlreadyBoundBeyondTheirCarrier:
    """The audit's clean results, asserted so they stay clean."""

    def test_restricted_relationship_types_are_bound_to_the_vocabulary(self):
        """Fixed after the regression. The rule is over the enum, not a class."""
        from nqfin.domain.enums import NO_INGESTION_PATH, RelationshipType

        assert set(RelationshipType) >= NO_INGESTION_PATH
        assert NO_INGESTION_PATH

    def test_identity_decisions_require_attribution_on_every_write(self):
        """Merge, split and re-resolution each refuse an unattributed caller.

        Asserted over all three rather than one, because the failure mode is a
        fourth write path being added without the check.
        """
        from datetime import timedelta

        from nqfin.domain.errors import IdentityDecisionError, UnknownNodeError
        from tests.conftest import T0
        from tests.conftest_propositions import World

        world = World()
        entity = world.entity_of(world.player)
        other = world.entity_of(world.club)

        with pytest.raises(IdentityDecisionError, match="attributed"):
            world.registry.confirm_merge(entity, other, T0, actor_id="")
        with pytest.raises(IdentityDecisionError, match="attributed"):
            world.registry.split("mrg_whatever", "reason", T0, actor_id="")
        with pytest.raises((IdentityDecisionError, UnknownNodeError)):
            world.registry.re_resolve(world.player, other, T0 + timedelta(days=1), actor_id="")

    def test_disputed_claims_are_suppressed_by_builder_output_not_by_a_carrier(self):
        """The rule is asserted over what the builder emits.

        Whatever type carries a relationship next, an edge from a non-confirmed
        claim would fail the projection invariants rather than this test.
        """
        from nqfin.domain.enums import TruthStatus
        from tests.conftest_propositions import World

        world = World()
        world.dispute(world.claim(proposition=world.proposition()))
        assert world.build().edges == ()
        assert any(
            c.status is TruthStatus.DISPUTED
            for c in world.graph.claims()
            if not world.graph.is_superseded(c.id)
        )

    def test_the_append_only_rule_is_bound_to_the_class_surface(self):
        """Not a constructor guard: the absence of a mutation API is the rule.

        `tests/unit/test_graph.py` asserts no method named update, delete or
        similar exists. That survives any carrier change because it is stated
        over the class rather than inside one method.
        """
        from nqfin.domain.graph import ProvenanceGraph

        forbidden = {"update", "delete", "remove", "edit", "set_status", "patch"}
        assert not {name for name in dir(ProvenanceGraph) if name in forbidden}
