"""The customer-safe response contract, held to its own promises.

A response typed `Any` is a contract nobody wrote down: the frontend reads
whatever the query layer happens to return today, redaction becomes a property
of what somebody remembered not to render, and the next internal field added to
a dataclass is published to every customer with nothing failing.

These tests exist so that stays impossible. They check the *models*, not a
sample response, because a sample only proves what today's data contains — and
the field that leaks is always the one no fixture happened to populate.
"""

from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path

import pytest
from pydantic import BaseModel, ValidationError

from nqfin.api import customer_schemas as cs
from nqfin.api.routers import customer_intelligence as facade
from nqfin.domain.enums import SourceDirectness, TruthStatus
from nqfin.domain.ids import ClaimId, SourceId
from nqfin.queries.history import RevisionChain, RevisionStep
from nqfin.queries.sources import SourceProfile

ROOT = Path(__file__).resolve().parents[2]

#: The published contract, read once. If this file is stale the test that keeps
#: it current lives in CI, not here.
CONTRACT = json.loads((ROOT / "docs" / "openapi.json").read_text())


def _models(module: object) -> list[type[BaseModel]]:
    """Every response model a module defines.

    Collected rather than listed. The hand-written list this replaces was
    correct when it was written and then silently stopped being: the four models
    added to close the protected-source leak — `CustomerOriginRef`,
    `CustomerFirstAssertion`, `CustomerLineage`, `CustomerCorroboration` — were
    never added to it, so the forbidden-field and `extra="forbid"` checks below
    ran on everything except the models written specifically to hold a
    redaction. A guard that has to be extended by hand covers whatever somebody
    last remembered.
    """
    return sorted(
        (
            obj
            for obj in vars(module).values()
            if isinstance(obj, type)
            and issubclass(obj, BaseModel)
            and obj.__module__ == module.__name__  # type: ignore[attr-defined]
        ),
        key=lambda model: model.__name__,
    )


CUSTOMER_MODELS = _models(cs) + _models(facade)


def profile(*, protected: bool = False, **overrides: object) -> SourceProfile:
    defaults: dict[str, object] = {
        "source_id": SourceId("src_1"),
        "directness": SourceDirectness.INDIRECT,
        "protected": protected,
        "first_published_at": None,
        "latest_published_at": None,
        "evidence_count": 4,
        "originating_count": 2,
        "derivative_count": 2,
        "unverifiable_ancestry_count": 1,
        "retracted_evidence_count": 0,
        "cited_stub_count": 0,
        "claim_lineage_count": 3,
        "supporting_count": 3,
        "refuting_count": 0,
        "corrected_lineage_count": 1,
        "reputation_note": "no score",
        "explanation": None,
    }
    return SourceProfile(**{**defaults, **overrides})  # type: ignore[arg-type]


COVERAGE = cs.CustomerCoverage(scope="test", known_gaps=())


class TestTheGuardSeesEveryModel:
    def test_collection_found_the_models_that_hold_a_redaction(self):
        """Anti-vacuity. Every check below is parametrised over this list, so a
        collection that quietly returned nothing would pass all of them — and
        the models most worth checking are the ones a hand-written list omitted
        once already."""
        found = {model.__name__ for model in CUSTOMER_MODELS}

        assert {
            "CustomerContradiction",
            "CustomerCorroboration",
            "CustomerFirstAssertion",
            "CustomerLineage",
            "CustomerOriginRef",
            "CustomerSourceProfile",
        } <= found
        assert len(CUSTOMER_MODELS) >= 14

    def test_no_model_is_counted_twice_or_borrowed_from_another_module(self):
        names = [model.__name__ for model in CUSTOMER_MODELS]

        assert len(names) == len(set(names))


class TestNoForbiddenFieldExists:
    @pytest.mark.parametrize("model", CUSTOMER_MODELS, ids=lambda m: m.__name__)
    def test_the_model_declares_no_forbidden_field(self, model: type[BaseModel]):
        """Checked over every model rather than the ones somebody remembered.

        Adding `publisher` or `raw_evidence` to a customer model is a build
        failure, not something a reviewer has to notice."""
        offenders = set(model.model_fields) & cs.FORBIDDEN_FIELDS

        assert offenders == set()

    @pytest.mark.parametrize("model", CUSTOMER_MODELS, ids=lambda m: m.__name__)
    def test_the_model_refuses_an_unexpected_key(self, model: type[BaseModel]):
        """`extra="forbid"`, so a future field cannot arrive by passthrough."""
        assert model.model_config.get("extra") == "forbid"

    def test_a_forbidden_field_cannot_be_smuggled_in_at_construction(self):
        with pytest.raises(ValidationError):
            cs.CustomerSourceProfile(  # type: ignore[call-arg]
                source_ref="src_1",
                display_label="src_1",
                source_type="indirect",
                origin_role="originating",
                publication_count=1,
                correction_count=0,
                independent_lineages=1,
                verifiable_independent_lineages=1,
                redacted=False,
                redaction_reason=None,
                coverage=COVERAGE,
                publisher="The Guardian",
            )


class TestProtectedSourcesSurviveSerialisation:
    def test_a_protected_source_has_no_reference_at_all(self):
        """Deliberately not a stable pseudonym. One would let a reader correlate
        claims back to a single hidden source, rebuilding identity out of the
        thing we withheld."""
        out = cs.CustomerSourceProfile.from_profile(
            profile(protected=True), coverage=COVERAGE, warnings=()
        )

        assert out.source_ref is None
        assert out.display_label == "Protected source"
        assert out.redacted is True
        assert out.redaction_reason == cs.PROTECTED_SOURCE

    def test_the_real_identifier_appears_nowhere_in_the_serialised_response(self):
        """Nested serialisation is where redaction usually fails: a field is
        cleared at the top level and survives inside an explanation object."""
        out = cs.CustomerSourceProfile.from_profile(
            profile(protected=True, source_id=SourceId("src_whistleblower_42")),
            coverage=COVERAGE,
            warnings=(),
        )

        serialised = json.dumps(out.model_dump(mode="json"))

        assert "src_whistleblower_42" not in serialised
        assert "whistleblower" not in serialised

    def test_an_unprotected_source_keeps_its_reference(self):
        out = cs.CustomerSourceProfile.from_profile(
            profile(protected=False), coverage=COVERAGE, warnings=()
        )

        assert out.source_ref == "src_1"
        assert out.redacted is False
        assert out.redaction_reason is None

    def test_what_was_withheld_is_named_rather_than_silently_absent(self):
        """A member must be able to tell withheld from missing. "We are not
        telling you" and "there is nothing" are different facts."""
        out = cs.CustomerSourceProfile.from_profile(
            profile(protected=True), coverage=COVERAGE, warnings=()
        )

        withheld = {redaction.field for redaction in out.redactions}
        assert withheld == {"source_ref", "display_label"}
        assert all(r.reason == cs.PROTECTED_SOURCE for r in out.redactions)


class TestTheTwoLineageCountsStayApart:
    def test_reported_and_checkable_are_separate_numbers(self):
        """Collapsing them into one confidence figure is the move this product
        exists to refuse."""
        out = cs.CustomerSourceProfile.from_profile(
            profile(claim_lineage_count=5, unverifiable_ancestry_count=2),
            coverage=COVERAGE,
            warnings=(),
        )

        assert out.independent_lineages == 5
        assert out.verifiable_independent_lineages == 3

    def test_checkable_never_exceeds_reported_and_never_goes_negative(self):
        out = cs.CustomerSourceProfile.from_profile(
            profile(claim_lineage_count=1, unverifiable_ancestry_count=9),
            coverage=COVERAGE,
            warnings=(),
        )

        assert out.verifiable_independent_lineages == 0
        assert out.verifiable_independent_lineages <= out.independent_lineages


def chain() -> RevisionChain:
    first = RevisionStep(
        claim_id=ClaimId("clm_1"),
        status=TruthStatus.SINGLE_SOURCE_REPORT,
        proposition=None,
        superseded_at=datetime(2026, 1, 2, tzinfo=UTC),
        successor_claim_id=ClaimId("clm_2"),
    )
    second = RevisionStep(
        claim_id=ClaimId("clm_2"),
        status=TruthStatus.CONFIRMED_FACT,
        proposition=None,
        superseded_at=None,
        successor_claim_id=None,
    )
    return RevisionChain(
        original_claim_id=ClaimId("clm_1"),
        steps=(first, second),
        revision_in_force=ClaimId("clm_2"),
        explanation=None,  # type: ignore[arg-type]
    )


class TestTheRevisionChainKeepsItsCorrections:
    def test_every_revision_is_returned_not_only_the_one_in_force(self):
        """Returning only the current revision hands a reader a graph with the
        corrections already stripped out."""
        out = cs.CustomerRevisionChain.from_chain(
            chain(), claim_id="clm_1", clock_name="ingestion", coverage=COVERAGE
        )

        assert [node.revision_id for node in out.nodes] == ["clm_1", "clm_2"]
        assert out.revision_in_force == "clm_2"
        assert out.lineage_id == "clm_1"

    def test_exactly_one_revision_is_in_force(self):
        out = cs.CustomerRevisionChain.from_chain(
            chain(), claim_id="clm_1", clock_name="ingestion", coverage=COVERAGE
        )

        assert sum(1 for node in out.nodes if node.active_as_of) == 1

    def test_each_correction_becomes_a_transition_with_its_instant(self):
        out = cs.CustomerRevisionChain.from_chain(
            chain(), claim_id="clm_1", clock_name="ingestion", coverage=COVERAGE
        )

        assert len(out.transitions) == 1
        transition = out.transitions[0]
        assert (transition.from_revision_id, transition.to_revision_id) == ("clm_1", "clm_2")
        assert transition.occurred_at == datetime(2026, 1, 2, tzinfo=UTC)

    def test_no_reviewer_identity_or_free_text_note_is_carried(self):
        """Who adjudicated a claim is editorial information, and a free-text
        note is the likeliest place a protected source's name appears in prose."""
        fields = set(cs.CustomerRevisionTransition.model_fields)

        assert not fields & {"reviewer", "reviewer_id", "note", "notes", "correction_note"}

    def test_a_proposition_is_summarised_without_naming_its_endpoints(self):
        """Endpoints are mentions — what a source said, before any decision
        about who it refers to. Publishing those identifiers would leak an
        editorial decision the resolution layer has not made."""
        summary = cs._summarise(None)

        assert summary == "no structured proposition recorded"
        assert "mention" not in summary


SCHEMAS: dict[str, dict] = CONTRACT["components"]["schemas"]

#: Every facade route and the schema its 200 must name. Written out rather than
#: read back from the contract, so a route repointed at the wrong envelope is a
#: failure here instead of a contract that agrees with itself about the wrong
#: thing.
FACADE_RESPONSES = {
    "/v1/customer-intelligence/search": "CustomerSearchOut",
    "/v1/customer-intelligence/entities/{entity_id}": "CustomerEntityRelationshipsOut",
    "/v1/customer-intelligence/entities/{entity_id}/relationships": (
        "CustomerEntityRelationshipsOut"
    ),
    "/v1/customer-intelligence/entities/{entity_id}/claims": "CustomerEntityClaimsOut",
    "/v1/customer-intelligence/claims/{claim_id}": "CustomerFirstAssertionOut",
    "/v1/customer-intelligence/claims/{claim_id}/corroboration": "CustomerCorroborationOut",
    "/v1/customer-intelligence/claims/{claim_id}/contradictions": "CustomerContradictionsOut",
    "/v1/customer-intelligence/claims/{claim_id}/supersession": "CustomerRevisionChain",
    "/v1/customer-intelligence/sources/{source_id}": "CustomerSourceOut",
}

#: The row types the facade may return. An envelope whose `rows` points anywhere
#: else is either a route wired to the wrong response or a new family nobody
#: reviewed.
ROW_MODELS = {
    "CustomerSearchEntityRow",
    "CustomerEntityRelationshipRow",
    "CustomerEntityClaimRow",
    "CustomerFirstAssertion",
    "CustomerCorroboration",
    "CustomerContradiction",
}


def _response_ref(path: str) -> str | None:
    schema = CONTRACT["paths"][path]["get"]["responses"]["200"]["content"]["application/json"][
        "schema"
    ]
    ref = schema.get("$ref")
    return None if ref is None else str(ref).split("/")[-1]


def _customer_schemas() -> dict[str, dict]:
    return {name: schema for name, schema in SCHEMAS.items() if name.startswith("Customer")}


class TestTheContractIsDeclaredInOpenApi:
    def test_the_facade_serves_exactly_the_routes_this_file_pins(self):
        """Anti-vacuity for everything below. A route added without a line here
        would be checked by nothing, and a route removed would leave a
        parametrised test passing over a path that no longer exists."""
        served = {path for path in CONTRACT["paths"] if "customer-intelligence" in path}

        assert served == set(FACADE_RESPONSES)

    @pytest.mark.parametrize(("path", "expected"), sorted(FACADE_RESPONSES.items()))
    def test_the_route_names_the_envelope_it_returns(self, path: str, expected: str):
        """A route without a named schema publishes whatever the function
        happens to return, which is the untyped contract these models replace.
        Naming the *expected* one also catches a route wired to the wrong
        envelope — which compiles, runs, and renders the wrong list."""
        assert _response_ref(path) == expected

    @pytest.mark.parametrize("row", sorted(ROW_MODELS))
    def test_every_row_model_is_published(self, row: str):
        """A row model FastAPI cannot see is a row model the generated client
        cannot type. `tuple[Any, ...]` published an array with no item schema at
        all, so none of these appeared and the portal narrowed by hand."""
        assert row in SCHEMAS
        assert SCHEMAS[row].get("properties"), row

    def test_every_envelope_pins_its_rows_to_a_declared_row_model(self):
        """The property `rows: tuple[Any, ...]` could not express. An array with
        an empty `items` schema is JSON Schema for "anything at all"."""
        unpinned: list[str] = []

        for name, schema in _customer_schemas().items():
            rows = schema.get("properties", {}).get("rows")
            if rows is None:
                continue
            referenced = (rows.get("items") or {}).get("$ref", "").split("/")[-1]
            if referenced not in ROW_MODELS:
                unpinned.append(f"{name}.rows -> {referenced or rows.get('items')}")

        assert unpinned == []
        # And at least one envelope was actually examined.
        assert (
            sum(1 for s in _customer_schemas().values() if "rows" in s.get("properties", {})) == 5
        )

    def test_no_customer_schema_is_an_unconstrained_object(self):
        """`additionalProperties: true` is the JSON-Schema spelling of `Any`."""
        for name, schema in _customer_schemas().items():
            assert schema.get("additionalProperties") is not True, name
            assert schema.get("properties"), name
            assert schema.get("type") == "object", name

    def test_no_customer_schema_declares_a_property_with_no_type(self):
        """A property with neither a type, a `$ref` nor an `anyOf` is an
        untyped hole in a schema that otherwise looks pinned — which is how a
        generated client ends up with `any` on one field out of thirty."""
        untyped: list[str] = []

        for name, schema in _customer_schemas().items():
            for field, spec in schema.get("properties", {}).items():
                if not ({"type", "$ref", "anyOf", "allOf"} & set(spec)):
                    untyped.append(f"{name}.{field}")

        assert untyped == []

    def test_no_forbidden_field_name_appears_in_any_customer_schema(self):
        offenders: list[str] = []

        for name, schema in _customer_schemas().items():
            for field in schema.get("properties", {}):
                if field in cs.FORBIDDEN_FIELDS:
                    offenders.append(f"{name}.{field}")

        assert offenders == []

    def test_coverage_is_required_on_every_envelope(self):
        """A member seeing a reduced view needs the statement about its edges
        more than a member seeing everything. Optional coverage is coverage that
        will be omitted the first time it is inconvenient, and a missing
        coverage line reads as "nothing was out of scope"."""
        for name, schema in _customer_schemas().items():
            if "rows" not in schema.get("properties", {}):
                continue
            assert "coverage" in schema.get("required", []), name
            assert "warnings" in schema.get("required", []), name
