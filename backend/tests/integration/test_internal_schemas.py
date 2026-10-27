"""The internal response contract, held to its own promises.

Two envelopes served fourteen routes and both carried `rows: tuple[Any, ...]`.
FastAPI cannot describe `Any`, so the published contract said `items: {}` — an
array of anything — and not one of the seventeen row shapes behind those routes
appeared in it. The explorer rendering them therefore had a hand-written mirror
with nothing comparing it to the backend.

These tests check the *models and the published contract*, not a sample
response. A sample proves what today's data contains, and the field that drifts
is always the one no fixture happened to populate.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from pydantic import BaseModel

from nqfin.api import customer_schemas as cs
from nqfin.api import internal_schemas as ns
from nqfin.api.routers import intelligence as router

ROOT = Path(__file__).resolve().parents[2]
CONTRACT = json.loads((ROOT / "docs" / "openapi.json").read_text())
SCHEMAS: dict[str, dict] = CONTRACT["components"]["schemas"]


def _models(module: object) -> list[type[BaseModel]]:
    """Every response model a module defines, collected rather than listed."""
    return sorted(
        (
            obj
            for obj in vars(module).values()
            if isinstance(obj, type)
            and issubclass(obj, BaseModel)
            and obj.__module__ == module.__name__  # type: ignore[attr-defined]
            # Pydantic materialises `Base[Row]` as a class in the defining
            # module. Those are the machinery, not models somebody wrote.
            and "[" not in obj.__name__
        ),
        key=lambda model: model.__name__,
    )


INTERNAL_MODELS = _models(ns)

#: Every internal route and the schema its 200 must name. Written out rather
#: than read back from the contract, so a route repointed at another envelope
#: fails here instead of producing a contract that agrees with itself about the
#: wrong thing.
INTERNAL_RESPONSES = {
    "/v1/intelligence/provenance/first-assertions": "InternalFirstAssertionsOut",
    "/v1/intelligence/claims/{claim_id}/corroboration": "InternalCorroborationOut",
    "/v1/intelligence/claims/{claim_id}/contradictions": "InternalContradictionsOut",
    "/v1/intelligence/claims/{claim_id}/supersession": "InternalSupersessionOut",
    "/v1/intelligence/entities/{entity_id}/relationships/current": "InternalRelationshipsOut",
    "/v1/intelligence/entities/{entity_id}/relationships/history": "InternalRelationshipsOut",
    "/v1/intelligence/relationships/{edge_id}": "InternalRelationshipExplanationOut",
    "/v1/intelligence/mentions/pending": "InternalPendingMentionsOut",
    "/v1/intelligence/projections/blocked": "InternalBlockedProjectionsOut",
    "/v1/intelligence/entities/{entity_id}/proposition-claims": "InternalPropositionClaimsOut",
    "/v1/intelligence/entities/search": "InternalEntitySearchOut",
    "/v1/intelligence/search": "InternalGlobalSearchOut",
    "/v1/intelligence/sources/{source_id}": "InternalSourceDetailOut",
    "/v1/intelligence/sources/{source_id}/claims": "InternalSourceClaimsOut",
}

#: The row types the internal API may return.
ROW_MODELS = {
    "InternalSearchEntityRow",
    "InternalSearchClaimRow",
    "InternalSearchSourceRow",
    "InternalSearchRelationshipRow",
    "InternalFirstAssertionRow",
    "InternalCorroborationRow",
    "InternalLineageRow",
    "InternalContradictionRow",
    "InternalRelationshipRow",
    "InternalRelationshipExplanationRow",
    "InternalRevisionChainRow",
    "InternalRevisionRow",
    "InternalPendingMentionRow",
    "InternalBlockedProjectionRow",
    "InternalClaimRow",
    "InternalSourceClaimRow",
}


def _internal_schemas() -> dict[str, dict]:
    return {name: schema for name, schema in SCHEMAS.items() if name.startswith("Internal")}


def _is_named(schema: dict) -> bool:
    """Whether a response schema points at a component rather than an inline shape.

    An array of a named item counts: `list[SourceOut]` publishes `SourceOut`,
    which is a shape a generated client can name.
    """
    return bool(schema.get("$ref") or (schema.get("items") or {}).get("$ref"))


def _response_ref(path: str) -> str | None:
    schema = CONTRACT["paths"][path]["get"]["responses"]["200"]["content"]["application/json"][
        "schema"
    ]
    ref = schema.get("$ref")
    return None if ref is None else str(ref).split("/")[-1]


class TestTheGuardSeesEveryModel:
    def test_collection_found_the_models(self):
        """Anti-vacuity. Every parametrised check below runs over this list, and
        a collection returning nothing would satisfy all of them."""
        found = {model.__name__ for model in INTERNAL_MODELS}

        assert found >= ROW_MODELS
        assert set(INTERNAL_RESPONSES.values()) <= found
        assert len(INTERNAL_MODELS) >= 30

    def test_the_router_publishes_exactly_the_routes_this_file_pins(self):
        served = {path for path in CONTRACT["paths"] if path.startswith("/v1/intelligence")}

        assert served == set(INTERNAL_RESPONSES)
        assert served == set(router.PUBLISHED_PATHS)


class TestNoModelIsAPassthrough:
    @pytest.mark.parametrize("model", INTERNAL_MODELS, ids=lambda m: m.__name__)
    def test_the_model_refuses_an_unexpected_key(self, model: type[BaseModel]):
        """`extra="forbid"`, so a future field cannot arrive by passthrough."""
        assert model.model_config.get("extra") == "forbid"

    @pytest.mark.parametrize("model", INTERNAL_MODELS, ids=lambda m: m.__name__)
    def test_the_model_declares_no_forbidden_field(self, model: type[BaseModel]):
        """Shorter than the customer list by design. A journalist may see a
        source identifier and a mention; nobody gets a number presented as an
        earned judgement, or a blob smuggling the record through one field."""
        offenders = set(model.model_fields) & ns.FORBIDDEN_FIELDS

        assert offenders == set()

    @pytest.mark.parametrize("model", INTERNAL_MODELS, ids=lambda m: m.__name__)
    def test_no_field_is_typed_any_or_an_open_mapping(self, model: type[BaseModel]):
        """`Any` and a bare `dict` are the two spellings of "whatever arrived".
        Both publish an unconstrained object, and both put the frontend back in
        the position of being the schema."""
        loose = [
            name
            for name, field in model.model_fields.items()
            if any(
                token in str(field.annotation)
                for token in ("Any", "dict[str, Any]", "Mapping[str, Any]", "object")
            )
        ]

        assert loose == []


class TestTheContractIsDeclaredInOpenApi:
    @pytest.mark.parametrize(("path", "expected"), sorted(INTERNAL_RESPONSES.items()))
    def test_the_route_names_the_envelope_it_returns(self, path: str, expected: str):
        assert _response_ref(path) == expected

    @pytest.mark.parametrize("row", sorted(ROW_MODELS))
    def test_every_row_model_is_published(self, row: str):
        assert row in SCHEMAS, row
        assert SCHEMAS[row].get("properties"), row

    def test_no_schema_anywhere_still_emits_an_array_of_anything(self):
        """`items: {}` is JSON Schema for "an array of literally anything", and
        it is what `tuple[Any, ...]` published. Checked across the whole
        contract rather than the internal family, because the customer half
        had the same defect and a guard scoped to one would have found it
        twice."""
        unpinned = [
            f"{name}.{field}"
            for name, schema in SCHEMAS.items()
            for field, spec in (schema.get("properties") or {}).items()
            if spec.get("type") == "array" and spec.get("items") == {}
        ]

        assert unpinned == []

    def test_every_internal_envelope_pins_its_rows_to_a_declared_row_model(self):
        unpinned: list[str] = []
        pinned = 0

        for name, schema in _internal_schemas().items():
            rows = schema.get("properties", {}).get("rows")
            if rows is None:
                continue
            pinned += 1
            referenced = (rows.get("items") or {}).get("$ref", "").split("/")[-1]
            if referenced not in ROW_MODELS:
                unpinned.append(f"{name}.rows -> {referenced or rows.get('items')}")

        assert unpinned == []
        # Ten clock envelopes, one ranked envelope, four search categories.
        assert pinned == 15

    def test_no_internal_schema_is_an_unconstrained_object(self):
        for name, schema in _internal_schemas().items():
            assert schema.get("additionalProperties") is not True, name
            assert schema.get("properties"), name
            assert schema.get("type") == "object", name

    def test_no_internal_schema_declares_a_property_with_no_type(self):
        untyped = [
            f"{name}.{field}"
            for name, schema in _internal_schemas().items()
            for field, spec in schema.get("properties", {}).items()
            if not ({"type", "$ref", "anyOf", "allOf"} & set(spec))
        ]

        assert untyped == []

    @pytest.mark.parametrize(
        "field", ["rows", "coverage", "warnings", "filters", "pagination", "clock_name", "as_of"]
    )
    def test_every_clock_envelope_requires(self, field: str):
        """Coverage and filters are not decoration. A response that does not say
        what it left out reads as the whole record, and a narrowed answer read
        as complete is the failure the envelope exists to prevent — so they are
        required rather than optional, on every envelope rather than on the ones
        a route remembered to fill in."""
        envelopes = [
            model.__name__
            for model in INTERNAL_MODELS
            if issubclass(model, ns.InternalEnvelopeBase) and model is not ns.InternalEnvelopeBase
        ]
        assert len(envelopes) == 10, envelopes

        missing = [name for name in envelopes if field not in SCHEMAS[name].get("required", [])]

        assert missing == []

    @pytest.mark.parametrize("field", ["rows", "query", "ordered_by", "coverage", "warnings"])
    def test_the_ranked_envelope_requires(self, field: str):
        """Ranked by relevance rather than a clock, so it carries `query` and
        `ordered_by` where the others carry `as_of` — and still has to state
        what it left out."""
        assert field in SCHEMAS["InternalEntitySearchOut"].get("required", [])

    @pytest.mark.parametrize("field", ["category", "rows", "matched", "limit", "truncated"])
    def test_every_search_category_requires(self, field: str):
        """`matched` against `len(rows)` is the anti-silent-cap contract. A
        category that returned its best ten of two hundred and said nothing
        would read as *that is all there is*."""
        categories = [
            model.__name__
            for model in INTERNAL_MODELS
            if issubclass(model, ns.InternalCategoryBase) and model is not ns.InternalCategoryBase
        ]
        assert len(categories) == 4, categories

        missing = [name for name in categories if field not in SCHEMAS[name].get("required", [])]

        assert missing == []

    def test_every_model_the_module_defines_reaches_the_contract(self):
        """A model written and never wired to a route is not harmless: it is a
        row shape somebody believed was published. The generic bases are the
        only exemption, because they are abstract by construction — a response
        model is always one of their concrete subclasses."""
        abstract = {
            "InternalEnvelopeBase",
            "InternalRankedEnvelopeBase",
            "InternalCategoryBase",
        }
        unpublished = sorted(
            model.__name__
            for model in INTERNAL_MODELS
            if model.__name__ not in abstract and model.__name__ not in SCHEMAS
        )

        assert unpublished == []

    def test_no_schema_name_is_namespaced_by_a_collision(self):
        """FastAPI disambiguates two models of the same name by publishing both
        fully qualified — `nqfin__api__routers__x__CoverageOut`. Every guard
        here and in the customer suite filters on a name prefix, so a collision
        renames a schema out of its own guard's reach and it stops being
        checked. That had already happened once: the customer envelope's
        coverage and pagination models collided with the internal router's and
        neither was examined by the rule written for them."""
        namespaced = sorted(name for name in SCHEMAS if "__" in name)

        assert namespaced == []

    def test_no_intelligence_route_serves_an_anonymous_response(self):
        """Both intelligence families, customer and internal."""
        anonymous = [
            f"{method.upper()} {path}"
            for path, operations in CONTRACT["paths"].items()
            if "intelligence" in path
            for method, operation in operations.items()
            if method in {"get", "post", "put", "patch", "delete"}
            and not (operation["responses"]["200"]["content"]["application/json"]["schema"]).get(
                "$ref"
            )
        ]

        assert anonymous == []

    def test_the_routes_still_serving_an_inline_shape_are_exactly_these(self):
        """A frozen list, not a clean bill of health.

        Ten routes outside the intelligence families still return an inline
        `dict[str, str]` or `list[str]` rather than a named model — session and
        provider acknowledgements, mostly, which `public-web` reads by key. That
        is the same defect this increment closed for intelligence, one layer
        down: a renamed key breaks a caller with nothing failing.

        They are out of this increment's scope and listed rather than ignored,
        so the number cannot grow quietly. A new anonymous response fails here
        and has to be either typed or argued for."""
        anonymous = sorted(
            f"{method.upper()} {path}"
            for path, operations in CONTRACT["paths"].items()
            for method, operation in operations.items()
            if method in {"get", "post", "put", "patch", "delete"}
            and (operation.get("responses", {}).get("200") or {}).get("content")
            and not _is_named(
                operation["responses"]["200"]["content"]
                .get("application/json", {})
                .get("schema", {})
            )
        )

        assert anonymous == [
            "DELETE /v1/customers/sessions/{session_id}",
            "DELETE /v1/providers/{provider_id}/connection",
            "GET /entities/{entity_id}/aliases",
            "GET /health",
            "GET /v1/providers/callback",
            "POST /v1/customers/logout",
            "POST /v1/customers/password-reset/confirm",
            "POST /v1/customers/password-reset/request",
            "POST /v1/customers/verify-email",
            "POST /v1/providers/{provider_id}/authorize",
        ]


class TestTheTwoContractFamiliesStayApart:
    """An internal model may carry what an authorised reader may see. A customer
    model may not. Keeping that true depends on the families being unrelated
    types rather than on somebody remembering which is which."""

    @pytest.mark.parametrize("model", _models(cs), ids=lambda m: m.__name__)
    def test_no_customer_model_inherits_from_an_internal_one(self, model: type[BaseModel]):
        """Inheritance would publish every field later added to the parent, to
        every member, with nothing failing. That is the passthrough this whole
        increment removes, reintroduced through a base class."""
        assert not (set(model.__mro__) & set(INTERNAL_MODELS)), model.__name__

    @pytest.mark.parametrize("model", INTERNAL_MODELS, ids=lambda m: m.__name__)
    def test_no_internal_model_inherits_from_a_customer_one(self, model: type[BaseModel]):
        """The other direction matters less but is not harmless: it would make a
        customer redaction load-bearing for a journalist's answer, so tightening
        the customer contract would silently narrow the internal one."""
        customer = set(_models(cs))

        assert not (set(model.__mro__) & customer), model.__name__

    def test_the_two_schema_families_share_no_name(self):
        internal = {name for name in SCHEMAS if name.startswith("Internal")}
        customer = {name for name in SCHEMAS if name.startswith("Customer")}

        # Anti-vacuity: two empty sets share no name either.
        assert internal
        assert customer
        assert not (internal & customer)

    def test_the_customer_family_publishes_no_editorial_row(self):
        """Pending mentions, blocked projections and resolution decisions are
        the state of an unfinished judgement about a real person."""
        customer = {name for name in SCHEMAS if name.startswith("Customer")}

        for editorial in ("PendingMention", "BlockedProjection", "MentionResolution", "Exclusion"):
            assert not any(editorial in name for name in customer), editorial


class TestTheEnvelopeCannotFallBackToRawRows:
    def test_projected_rows_are_a_required_argument(self):
        """The version this replaces read `result.rows` itself, so a route that
        forgot to project published the query row — which is how a protected
        identifier reached a member twice on the customer side."""
        import inspect

        signature = inspect.signature(router._envelope)

        assert signature.parameters["rows"].default is inspect.Parameter.empty
        assert "Sequence[BaseModel]" in str(signature.parameters["rows"].annotation)

    def test_the_router_holds_no_response_model_of_its_own(self):
        """Response models live in `internal_schemas`. A model declared in the
        router is one the collection above never sees, so none of the
        forbidden-field or `extra="forbid"` checks would run on it."""
        assert _models(router) == []
