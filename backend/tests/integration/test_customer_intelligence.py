"""The customer facade, attacked rather than exercised.

Three properties carry this file, and each is a thing a facade gets wrong
quietly:

* **Tier changes scope, never truth.** A contested claim is contested for
  everybody. If membership could alter what a record says, the tier would be a
  second opinion about the evidence — the one thing this product cannot sell.
* **No tier unlocks a protected source.** Redaction is not a feature anybody
  buys, and "Enterprise sees more" must not quietly include the identity a
  source was promised would stay hidden.
* **A customer session cannot reach editorial authority.** Not by permission
  check but by construction: the internal family requires a `Principal`, and a
  customer session cannot produce one.
"""

from __future__ import annotations

import inspect
import itertools
import json
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import pytest

from nqfin.api import customer_schemas as cs
from nqfin.api.routers import customer_intelligence as facade
from nqfin.api.routers import intelligence as internal
from nqfin.customers.intelligence_policy import (
    INTELLIGENCE_SCOPE,
    IntelligenceCapability,
    effective_limit,
    scope_for,
)
from nqfin.customers.models import MembershipTier
from nqfin.domain.enums import EvidenceKind, SourceDirectness, Stance, TruthStatus
from nqfin.domain.graph import ProvenanceGraph
from nqfin.domain.ids import ClaimId, EventId, EvidenceId, SourceId
from nqfin.domain.models import Assertion, Claim, Evidence, Source

EPOCH = datetime(2026, 1, 1, tzinfo=UTC)
#: Invented, like everything else the tests put in a graph.
OPEN = SourceId("src_open_registry")
HIDDEN = SourceId("src_confidential_contact")
CONTESTED = ClaimId("clm_contested")

#: Every list response the facade returns. One shared envelope became five, so
#: anything asserted about "the envelope" has to be asserted about each.
ENVELOPES = (
    cs.CustomerEntityRelationshipsOut,
    cs.CustomerEntityClaimsOut,
    cs.CustomerFirstAssertionOut,
    cs.CustomerCorroborationOut,
    cs.CustomerContradictionsOut,
)


class TestTierChangesScopeNeverTruth:
    def test_every_tier_gets_a_scope_and_an_unknown_one_gets_the_narrowest(self):
        """Fail closed. A tier this build does not know about must not receive
        the widest view by falling through a lookup."""
        for tier in MembershipTier:
            assert tier in INTELLIGENCE_SCOPE

        narrowest = INTELLIGENCE_SCOPE[MembershipTier.FREE]
        assert scope_for("not_a_tier") is narrowest  # type: ignore[arg-type]

    def test_scope_widens_monotonically(self):
        """A higher tier may never lose a capability a lower one has. Otherwise
        upgrading could remove something, which nobody would predict."""
        order = [
            MembershipTier.FREE,
            MembershipTier.FAN_PREMIUM,
            MembershipTier.PROFESSIONAL,
            MembershipTier.ENTERPRISE,
        ]
        for lower, higher in itertools.pairwise(order):
            assert scope_for(lower).capabilities <= scope_for(higher).capabilities
            assert scope_for(lower).page_limit <= scope_for(higher).page_limit

    def test_free_cannot_reach_the_deep_provenance_families(self):
        free = scope_for(MembershipTier.FREE)

        for capability in (
            IntelligenceCapability.CORROBORATION,
            IntelligenceCapability.CONTRADICTIONS,
            IntelligenceCapability.SUPERSESSION,
            IntelligenceCapability.SOURCE_HISTORY,
        ):
            assert not free.allows(capability)

    def test_professional_reaches_all_of_them(self):
        professional = scope_for(MembershipTier.PROFESSIONAL)

        for capability in IntelligenceCapability:
            assert professional.allows(capability)

    def test_no_tier_has_a_capability_that_is_not_declared(self):
        """A capability added to the enum is invisible to every tier until
        somebody decides which ones get it — rather than appearing everywhere
        because a set was built by exclusion."""
        declared = set(IntelligenceCapability)
        for scope in INTELLIGENCE_SCOPE.values():
            assert scope.capabilities <= declared


class TestLimitsAreServerSide:
    def test_a_requested_limit_is_clamped_to_the_tier_ceiling(self):
        """A limit the client chooses is a limit the client can raise."""
        assert effective_limit(MembershipTier.FREE, 5000) == 10
        assert effective_limit(MembershipTier.FAN_PREMIUM, 5000) == 25
        assert effective_limit(MembershipTier.PROFESSIONAL, 5000) == 100

    def test_a_smaller_request_is_honoured(self):
        assert effective_limit(MembershipTier.PROFESSIONAL, 7) == 7

    def test_no_limit_means_the_ceiling_rather_than_everything(self):
        assert effective_limit(MembershipTier.FREE, None) == 10

    @pytest.mark.parametrize("requested", [0, -1, -1000])
    def test_a_nonsense_limit_never_becomes_unbounded(self, requested: int):
        assert effective_limit(MembershipTier.FREE, requested) == 1

    def test_an_unknown_tier_gets_the_narrowest_page(self):
        assert effective_limit("not_a_tier", 500) == 10  # type: ignore[arg-type]


class TestThereIsNoCustomerPathToEditorialAuthority:
    def test_the_facade_never_imports_the_editorial_query_family(self):
        """`editorial` holds pending mentions, blocked projections and review
        reasons — the adjudication queue. A customer has no business in it, and
        the facade proves that by not importing it.

        Checked against the module's real imports rather than its text: the word
        appears in the docstring explaining this very boundary."""
        import ast

        tree = ast.parse(inspect.getsource(facade))
        imported = {
            alias.name
            for node in ast.walk(tree)
            if isinstance(node, ast.ImportFrom)
            for alias in node.names
        }

        assert "editorial" not in imported
        assert not any("editorial" in name for name in imported)

    def test_the_facade_exposes_no_editorial_route(self):
        paths = {route.path for route in facade.router.routes}  # type: ignore[attr-defined]

        for forbidden in ("mentions/pending", "projections/blocked", "audit", "review"):
            assert not any(forbidden in path for path in paths)

    def test_every_facade_route_is_a_read(self):
        """A facade that could write would be an editorial surface with a
        customer's session on it."""
        for route in facade.router.routes:
            assert set(route.methods or set()) <= {"GET", "HEAD"}  # type: ignore[attr-defined]

    def test_the_internal_family_requires_a_principal_the_customer_cannot_produce(self):
        """The boundary is structural, not a permission check. A customer
        session yields a `CustomerId`; the internal routes want a `Principal`,
        and there is no conversion between them anywhere."""
        internal_source = inspect.getsource(internal)

        assert "ReadDep" in internal_source
        assert "ReadDep" not in inspect.getsource(facade)

    def test_every_route_is_annotated_with_a_customer_and_never_a_principal(self):
        """Checked on the actual signatures. `Principal` appears in the module
        docstring describing what a customer cannot produce, so matching text
        would be checking the explanation rather than the code."""
        import typing

        for route in facade.router.routes:
            endpoint = getattr(route, "endpoint", None)
            if endpoint is None:
                continue
            hints = typing.get_type_hints(endpoint, include_extras=True)
            rendered = " ".join(str(v) for v in hints.values())
            assert "Principal" not in rendered, endpoint.__name__
            assert "SignedInCustomer" in rendered, endpoint.__name__


class TestRedactionIsNotAFeature:
    def test_no_capability_exists_that_could_unlock_a_protected_identity(self):
        """Paying more must never purchase the thing a source was promised.

        There is no capability for it, so no tier can hold one — the policy
        cannot express the grant at all."""
        assert not any("PROTECT" in capability.value for capability in IntelligenceCapability)
        for scope in INTELLIGENCE_SCOPE.values():
            assert not any("PROTECT" in c.value for c in scope.capabilities)

    def test_a_source_reaches_a_member_only_through_the_customer_projection(self):
        """One place where redaction happens, and the route is not it.

        The facade builds no label of its own: it hands the profile to
        `CustomerSourceProfile.from_profile`, which is a projection rather than
        a copy-with-exclusions. An exclusion list is a promise to remember; a
        projection cannot leak a field nobody wrote down.
        """
        source = inspect.getsource(facade.source_detail)

        assert "CustomerSourceProfile.from_profile" in source
        # No label, name or redaction decision is made at the route.
        for constructed in ("display_label=", "Protected source", "redacted="):
            assert constructed not in source

    def test_the_row_type_the_facade_returns_carries_no_name_to_leak(self):
        """Inherited rather than re-earned. `SourceProfile` has no name field at
        all, so there is nothing at this boundary to strip — and a future field
        called `name` or `title` would fail here before it could reach a
        member."""
        from nqfin.queries.sources import SourceProfile

        fields = set(SourceProfile.__dataclass_fields__)

        assert "protected" in fields, "a caller must be able to tell withheld from missing"
        for leaky in ("name", "display_name", "title", "url", "external_reference", "publisher"):
            assert leaky not in fields


class TestAmbiguitySurvivesTheFacade:
    def test_the_candidate_shape_carries_the_refusal_to_identify(self):
        """`auto_selectable` is the only field a client may use to open a row
        unprompted, so it has to cross the boundary intact."""
        fields = cs.CustomerSearchEntityRow.model_fields

        for required in ("auto_selectable", "requires_context", "resolution_status", "matched_on"):
            assert required in fields

    def test_no_tier_can_make_a_candidate_auto_selectable(self):
        """A mononym is unanswerable for an Enterprise member exactly as it is
        for a Free one: the evidence does not distinguish two people, and that
        is not a subscription question."""
        source = inspect.getsource(facade.customer_search)

        assert "auto_selectable=row.auto_selectable" in source
        assert "auto_selectable=True" not in source

    def test_the_response_states_ambiguity_rather_than_leaving_it_inferred(self):
        assert "ambiguous" in cs.CustomerSearchOut.model_fields


class TestTheResponseContract:
    REQUIRED = (
        "as_of",
        "clock_name",
        "coverage",
        "warnings",
        "pagination",
        "membership_tier",
        "capability_applied",
        "redaction_policy",
    )

    @pytest.mark.parametrize("field", REQUIRED)
    @pytest.mark.parametrize("envelope", ENVELOPES, ids=lambda m: m.__name__)
    def test_every_envelope_carries(self, envelope: type, field: str):
        """Every envelope, not one shared class. Five response models replaced
        the single `CustomerEnvelope`, and a base class holding these fields is
        only a guarantee for as long as each one keeps inheriting it."""
        assert field in envelope.model_fields

    @pytest.mark.parametrize("envelope", ENVELOPES, ids=lambda m: m.__name__)
    def test_every_envelope_pins_a_row_type(self, envelope: type):
        """`tuple[Any, ...]` is what FastAPI cannot describe, so the published
        contract declared an array of anything and no row model appeared in it
        at all."""
        rows = envelope.model_fields["rows"].annotation

        assert rows is not None
        assert "Any" not in str(rows), envelope.__name__

    def test_warnings_are_not_filtered_by_tier(self):
        """A member seeing a reduced view needs the warnings more than a member
        seeing everything, not less."""
        source = inspect.getsource(facade._envelope)

        assert "warnings=tuple(warnings)" in source
        assert "if" not in source.split("warnings=")[1][:80]

    def test_coverage_is_carried_verbatim_from_the_query(self):
        """A facade that summarised coverage in its own words would be the
        second description that drifts."""
        source = inspect.getsource(facade._envelope)

        assert "result.coverage.scope" in source
        assert "result.coverage.describe()" in source

    def test_a_refusal_names_the_tier_that_decides_it(self):
        """A member told only "forbidden" cannot tell a permission problem from
        a fault."""
        error = facade._deny(IntelligenceCapability.CORROBORATION, MembershipTier.FREE)

        assert error.status_code == 403
        assert error.detail["capability"] == "CORROBORATION"
        assert error.detail["membership_tier"] == "free"
        assert "not on what is true" in error.detail["detail"]


class TestTheRouteSurfaceIsExactlyWhatWasAgreed:
    def test_nine_routes_and_no_more(self):
        paths = sorted({route.path for route in facade.router.routes})  # type: ignore[attr-defined]

        assert paths == [
            "/v1/customer-intelligence/claims/{claim_id}",
            "/v1/customer-intelligence/claims/{claim_id}/contradictions",
            "/v1/customer-intelligence/claims/{claim_id}/corroboration",
            "/v1/customer-intelligence/claims/{claim_id}/supersession",
            "/v1/customer-intelligence/entities/{entity_id}",
            "/v1/customer-intelligence/entities/{entity_id}/claims",
            "/v1/customer-intelligence/entities/{entity_id}/relationships",
            "/v1/customer-intelligence/search",
            "/v1/customer-intelligence/sources/{source_id}",
        ]

    def test_the_prefix_cannot_collide_with_the_internal_family(self):
        assert facade.router.prefix == "/v1/customer-intelligence"
        assert internal.router.prefix != facade.router.prefix


class TestAnIdentifierIsRedactedWhereverItIsEmitted:
    """The leak a browser journey found, and review did not.

    Omitting `source_ref` on the source page was only half the job. The claim
    families return rows built for an editorial audience: `FirstAssertion`
    carries `origin_source_id` and `Lineage` carries `source_ids`, both
    unconditionally. A member opening any claim a protected source supports
    received that identifier — one they had never seen — and could then match it
    across every other claim it supports. A correlation handle reached through
    the claim endpoint is the same handle the source endpoint refuses to give.
    """

    def test_a_protected_origin_yields_no_reference(self):
        from nqfin.api.customer_schemas import PROTECTED_SOURCE, CustomerOriginRef

        out = CustomerOriginRef.of("src_confidential", protected=True)

        assert out.source_ref is None
        assert out.redacted is True
        assert out.redaction_reason == PROTECTED_SOURCE

    def test_an_ordinary_origin_keeps_its_reference(self):
        """Otherwise the check above would pass for a build that redacted
        everything, which is not a policy boundary."""
        from nqfin.api.customer_schemas import CustomerOriginRef

        out = CustomerOriginRef.of("src_registry", protected=False)

        assert out.source_ref == "src_registry"
        assert out.redacted is False

    def test_a_stub_origin_is_absent_rather_than_redacted(self):
        """`None` means earlier reporting exists and nobody can say whose.
        Reporting that as withheld would claim a decision nobody made."""
        from nqfin.api.customer_schemas import CustomerOriginRef

        out = CustomerOriginRef.of(None, protected=False)

        assert out.source_ref is None
        assert out.redacted is False
        assert out.redaction_reason is None

    def test_a_lineage_carries_counts_and_never_identifiers(self):
        """The count is what makes independence legible; the identifiers are
        what make a protected source findable."""
        from nqfin.api.customer_schemas import CustomerLineage

        fields = set(CustomerLineage.model_fields)

        assert "source_count" in fields
        for leaky in ("source_ids", "root_keys", "evidence_ids"):
            assert leaky not in fields

    def test_the_projected_models_carry_no_raw_identifier_field(self):
        from nqfin.api.customer_schemas import CustomerCorroboration, CustomerFirstAssertion

        for model in (CustomerFirstAssertion, CustomerCorroboration):
            for leaky in ("origin_source_id", "source_ids", "root_keys", "explanation"):
                assert leaky not in model.model_fields

    def test_the_route_projects_rather_than_passing_rows_through(self):
        """`_envelope` takes projected rows as a required argument, so there is
        no longer a call that forgets to project — the version with a
        pass-the-query-rows-through default is how this leaked twice."""
        source = inspect.getsource(facade.claim_detail)
        envelope = inspect.signature(facade._envelope)

        assert "CustomerFirstAssertion(" in source
        assert envelope.parameters["rows"].default is inspect.Parameter.empty
        assert "Sequence[BaseModel]" in str(envelope.parameters["rows"].annotation)

    def test_every_lineage_source_is_checked_against_the_graph(self):
        """Looked up per identifier rather than trusted from the row, because
        the row was built for an audience allowed to see it."""
        source = inspect.getsource(facade)

        assert "_is_protected(state" in source


def _contested(*, protected_refutes: bool) -> tuple[object, ClaimId]:
    """A disputed claim, refuted by a protected source or an ordinary one.

    Built rather than mocked. The row that leaked is produced by the query layer
    from a real graph, and a hand-made row would prove the projection handles a
    shape somebody typed out rather than the shape the query actually returns.
    """
    graph = ProvenanceGraph()
    graph.add_source(
        Source(
            id=OPEN,
            display_name="Northbridge Registry",
            directness=SourceDirectness.DIRECT,
            organisation_id=None,
        )
    )
    graph.add_source(
        Source(
            id=HIDDEN,
            display_name="Confidential contact at Northbridge",
            directness=SourceDirectness.DIRECT,
            protected=True,
        )
    )
    claim = graph.add_claim(
        Claim(id=CONTESTED, statement="a registration", status=TruthStatus.DISPUTED)
    )
    denier = HIDDEN if protected_refutes else OPEN
    evidence = graph.add_evidence(
        Evidence(
            id=EvidenceId("evd_denial"),
            kind=EvidenceKind.PUBLISHED_REPORT,
            source_id=denier,
            summary="the registration did not happen",
            obtained_at=EPOCH,
            created_at=EPOCH,
        )
    )
    graph.add_assertion(
        Assertion(
            id=EventId("asr_denial"),
            claim_id=claim.id,
            evidence_id=evidence.id,
            stance=Stance.REFUTES,
            asserted_at=EPOCH + timedelta(days=1),
        )
    )
    return graph, claim.id


def _contradictions(graph: object, claim_id: ClaimId) -> list[object]:
    """The rows the route itself returns.

    Deliberately the route rather than `_contradiction`. Calling the projection
    directly proves the projection is correct and says nothing about whether the
    route uses it — which is precisely the defect: the projection for supporting
    sources already existed and this route did not call one. A test that cannot
    tell those apart would have passed on the leaking build.
    """
    customer = SimpleNamespace(tier=MembershipTier.PROFESSIONAL)
    envelope = facade.claim_contradictions(
        str(claim_id), customer, SimpleNamespace(graph=graph), limit=50
    )
    return list(envelope.rows)


class TestAContradictionDoesNotNameItsSource:
    """The half of the redaction fix the first pass did not reach.

    `CustomerOriginRef` closed the routes where a protected source *supports* a
    claim. The contradictions route passed its rows through untouched, and a
    `Contradiction` carries `source_id` and an `origin_lineage` of root keys
    unconditionally — so a member opening a claim that a protected source
    **refuted** received exactly the identifier the source page withholds.

    The seeded corpus hid this: its protected source supports and never denies,
    so the browser journey that found the first leak had nothing to find here.
    """

    def test_a_protected_denier_is_not_named_in_the_serialised_response(self):
        graph, claim_id = _contested(protected_refutes=True)

        payload = json.dumps(
            [row.model_dump(mode="json") for row in _contradictions(graph, claim_id)]
        )

        assert str(HIDDEN) not in payload
        assert "Confidential contact" not in payload

    def test_an_ordinary_denier_keeps_its_reference(self):
        """Otherwise the test above passes for a build that withheld every
        contradiction, which is data loss rather than a policy boundary."""
        graph, claim_id = _contested(protected_refutes=False)

        rows = _contradictions(graph, claim_id)

        assert [row.origin.source_ref for row in rows] == [str(OPEN)]
        assert [row.redacted for row in [r.origin for r in rows]] == [False]

    def test_the_contradiction_still_appears_rather_than_being_dropped(self):
        """Removing the row would let a claim look uncontested because the
        objection came from somebody who cannot be named. Redaction hides an
        identity; it must never hide a dispute."""
        graph, claim_id = _contested(protected_refutes=True)

        rows = _contradictions(graph, claim_id)

        assert len(rows) == 1
        assert rows[0].stance == "refutes"
        assert rows[0].active is True
        assert rows[0].subject_status == "disputed"

    def test_what_was_withheld_is_named(self):
        graph, claim_id = _contested(protected_refutes=True)

        withheld = {r.field for r in _contradictions(graph, claim_id)[0].redactions}

        assert withheld == {"origin.source_ref", "evidence_ref"}

    def test_no_root_key_is_emitted_for_any_contradiction(self):
        """Withheld for ordinary sources too. A root key is an internal address
        for an origin, and publishing them only for unprotected sources lets a
        reader subtract: the lineage list shorter than its count is the one with
        something hidden behind it."""
        for protected_refutes in (True, False):
            graph, claim_id = _contested(protected_refutes=protected_refutes)

            payload = json.dumps(
                [row.model_dump(mode="json") for row in _contradictions(graph, claim_id)]
            )

            assert "src:" not in payload
            assert "org:" not in payload
            assert "origin_lineage_count" in payload

    def test_a_protected_lineage_is_counted_as_withheld(self):
        """A count, so the member can tell "one origin, withheld" from "no
        origin recorded" without being handed the origin."""
        graph, claim_id = _contested(protected_refutes=True)

        row = _contradictions(graph, claim_id)[0]

        assert row.origin_lineage_count == 1
        assert row.redacted_lineage_count == 1

    def test_the_evidence_handle_goes_with_the_identity(self):
        """An evidence identifier is a handle to a specific thing a hidden
        source said. Two of them place that source at two claims, which is the
        correlation the missing `source_ref` exists to prevent."""
        graph, claim_id = _contested(protected_refutes=True)

        assert _contradictions(graph, claim_id)[0].evidence_ref is None

    def test_the_route_projects_rather_than_passing_rows_through(self):
        source = inspect.getsource(facade.claim_contradictions)

        assert "_contradiction(" in source
