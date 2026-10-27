"""Lexical equality conveys no authority.

The defect this file permanently kills: a rights holder's competition term and
the match domain's canonical `CompetitionId` are different authorities that both
happen to render as `cmp_` strings. Comparing them would have granted a licence
nobody holds, and `RightsIn.competition_id` was a bare `str`, so the type system
had nothing to object with.

The two tests at the top are the milestone. Identical literals, opposite
outcomes, and the only difference between them is whether somebody recorded a
holder-scoped binding.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from nqfin.customers.coverage import (
    Covered,
    NotCovered,
    RightsCompetitionBinding,
    resolve_fixture_coverage,
)
from nqfin.customers.models import (
    NqfinContentEntitlement,
    ProviderConnection,
    ProviderConnectionState,
    ProviderEntitlement,
    ProviderId,
    ReasonCode,
    RightsCompetitionId,
)

NOW = datetime(2026, 8, 9, 15, 0, tzinfo=UTC)
GB = "GB"

#: One literal, used as both a canonical match competition and a holder's term.
#: The collision is the point.
SAME = "cmp_same"


def licence(**overrides) -> NqfinContentEntitlement:
    fields = {
        "id": "lic_1",
        "kind": "NQFIN_DIRECT_LICENSE",
        "competitions": frozenset({SAME}),
        "territories": frozenset({GB}),
        "live_view": True,
        "expires_at": NOW + timedelta(days=30),
    }
    fields.update(overrides)
    return NqfinContentEntitlement(**fields)  # type: ignore[arg-type]


def connection(provider: str = "prv_a", **overrides) -> ProviderConnection:
    fields = {
        "provider_id": ProviderId(provider),
        "competitions": frozenset({SAME}),
        "territories": frozenset({GB}),
        "live_view": True,
        "expires_at": NOW + timedelta(days=30),
    }
    fields.update(overrides)
    return ProviderConnection(
        id=f"pcn_{provider}",  # type: ignore[arg-type]
        customer_id="cus_1",  # type: ignore[arg-type]
        provider_id=ProviderId(provider),
        state=ProviderConnectionState.ENTITLEMENT_VERIFIED,
        entitlement=ProviderEntitlement(**fields),  # type: ignore[arg-type]
    )


def binding(holder: str, term: str = SAME, canonical: str = SAME) -> RightsCompetitionBinding:
    return RightsCompetitionBinding(
        rights_holder_id=holder,
        rights_competition_id=RightsCompetitionId(term),
        match_competition_id=canonical,
        recorded_by_principal="svc:editor",
    )


class TestTheSameStringIsNotAuthority:
    """The defect, killed. Both tests use one literal for both namespaces."""

    def test_identical_identifiers_do_not_establish_coverage(self):
        """A match `CompetitionId` and a holder's term with the same characters
        mean nothing to each other. Without a recorded binding the answer is no,
        however alike they look."""
        decision = resolve_fixture_coverage(
            match_competition_id=SAME,
            jurisdiction=GB,
            at=NOW,
            licences=[licence()],
            bindings=[],
        )

        assert decision == NotCovered(ReasonCode.COMPETITION_NOT_COVERED)

    def test_an_explicit_binding_is_what_turns_them_into_coverage(self):
        """The companion. Same characters, same licence, same territory — and
        now one recorded row saying what the holder means."""
        decision = resolve_fixture_coverage(
            match_competition_id=SAME,
            jurisdiction=GB,
            at=NOW,
            licences=[licence()],
            bindings=[binding("lic_1")],
        )

        assert isinstance(decision, Covered)
        assert decision.entitlement_id == "lic_1"
        assert decision.rights_competition_id == SAME
        assert decision.match_competition_id == SAME

    def test_a_binding_owned_by_another_holder_grants_nothing(self):
        """Vocabulary is holder-owned. Broadcaster B saying what its `cmp_same`
        means tells us nothing about the licence held with A."""
        decision = resolve_fixture_coverage(
            match_competition_id=SAME,
            jurisdiction=GB,
            at=NOW,
            licences=[licence()],
            bindings=[binding("prv_someone_else")],
        )

        assert decision == NotCovered(ReasonCode.COMPETITION_NOT_COVERED)

    def test_a_binding_without_the_member_holding_the_term_grants_nothing(self):
        """A binding states a fact about a contract, not a grant. The member
        must actually hold the term for it to authorise anything."""
        decision = resolve_fixture_coverage(
            match_competition_id=SAME,
            jurisdiction=GB,
            at=NOW,
            licences=[licence(competitions=frozenset({"cmp_something_else"}))],
            bindings=[binding("lic_1")],
        )

        assert decision == NotCovered(ReasonCode.COMPETITION_NOT_COVERED)


class TestNothingIsChosenArbitrarily:
    def test_two_grants_that_could_both_authorise_refuse_rather_than_pick(self):
        """Which licence a stream is drawn on decides whose capacity it consumed
        and who is answerable at audit. Choosing by iteration order would hide a
        commercial decision inside a sort."""
        decision = resolve_fixture_coverage(
            match_competition_id=SAME,
            jurisdiction=GB,
            at=NOW,
            licences=[licence()],
            connections=[connection("prv_a")],
            bindings=[binding("lic_1"), binding("prv_a")],
        )

        assert decision == NotCovered(ReasonCode.COVERAGE_AMBIGUOUS)

    def test_one_holder_covering_a_competition_under_two_terms_is_not_ambiguous(self):
        """A package term and a specific term from the *same* holder both
        matching is one authority, not two. Refusing here would deny coverage a
        member plainly has."""
        decision = resolve_fixture_coverage(
            match_competition_id=SAME,
            jurisdiction=GB,
            at=NOW,
            licences=[licence(competitions=frozenset({SAME, "cmp_pack"}))],
            bindings=[binding("lic_1"), binding("lic_1", term="cmp_pack")],
        )

        assert isinstance(decision, Covered)
        assert decision.entitlement_id == "lic_1"


class TestTheBindingCarriesNoTimeOrTerritory:
    def test_territory_is_still_the_entitlement_s_answer(self):
        decision = resolve_fixture_coverage(
            match_competition_id=SAME,
            jurisdiction="US",
            at=NOW,
            licences=[licence()],
            bindings=[binding("lic_1")],
        )

        assert decision == NotCovered(ReasonCode.TERRITORY_NOT_COVERED)

    def test_an_expired_entitlement_is_not_coverage(self):
        decision = resolve_fixture_coverage(
            match_competition_id=SAME,
            jurisdiction=GB,
            at=NOW + timedelta(days=60),
            licences=[licence()],
            bindings=[binding("lic_1")],
        )

        assert decision == NotCovered(ReasonCode.ENTITLEMENT_EXPIRED)

    def test_a_holder_term_may_cover_several_canonical_competitions(self):
        """The many-to-many the domain requires: one package term, two
        competitions. A uniqueness constraint on (holder, term) would have made
        this unrepresentable."""
        pack = [
            binding("lic_1", term="cmp_pack", canonical="cmp_premier"),
            binding("lic_1", term="cmp_pack", canonical="cmp_championship"),
        ]
        held = licence(competitions=frozenset({"cmp_pack"}))

        for canonical in ("cmp_premier", "cmp_championship"):
            decision = resolve_fixture_coverage(
                match_competition_id=canonical,
                jurisdiction=GB,
                at=NOW,
                licences=[held],
                bindings=pack,
            )
            assert isinstance(decision, Covered), canonical
            assert decision.match_competition_id == canonical


class TestRefusalsSayWhichProblemItIs:
    def test_a_fixture_with_no_competition_is_not_a_statement_about_licences(self):
        """Answered before the member's grants are consulted at all, so an
        unidentified competition and an unlicensed member do not share a
        reason."""
        decision = resolve_fixture_coverage(
            match_competition_id=None,
            jurisdiction=GB,
            at=NOW,
            licences=[licence()],
            bindings=[binding("lic_1")],
        )

        assert decision == NotCovered(ReasonCode.COMPETITION_NOT_COVERED)

    def test_holding_nothing_reads_differently_from_holding_the_wrong_thing(self):
        assert resolve_fixture_coverage(
            match_competition_id=SAME, jurisdiction=GB, at=NOW
        ) == NotCovered(ReasonCode.NO_APPLICABLE_VIDEO_ENTITLEMENT)

    def test_absence_of_a_binding_is_never_read_as_unrestricted(self):
        """The whole failure mode in one assertion: no binding must mean no,
        never 'nothing said so it must be fine'."""
        decision = resolve_fixture_coverage(
            match_competition_id="cmp_anything",
            jurisdiction=GB,
            at=NOW,
            licences=[licence(competitions=frozenset({"cmp_anything"}))],
            bindings=[],
        )

        assert isinstance(decision, NotCovered)
