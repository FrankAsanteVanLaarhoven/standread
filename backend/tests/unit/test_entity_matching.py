"""Matching policy tests.

Written adversarially. The question each case asks is not "does this match"
but "could this rule attribute one footballer's transfer to another".
"""

from __future__ import annotations

from datetime import date

import pytest

from nqfin.entities.matching import assess, best_assessment
from nqfin.entities.models import (
    Entity,
    EntityKind,
    EntityMention,
    ExternalRef,
    MatchDecision,
)

DOB = date(1991, 7, 8)
OTHER_DOB = date(1995, 2, 14)


def entity(name: str, **kwargs) -> Entity:  # type: ignore[no-untyped-def]
    kwargs.setdefault("kind", EntityKind.PLAYER)
    return Entity(display_name=name, **kwargs)


def mention(name: str, **kwargs) -> EntityMention:  # type: ignore[no-untyped-def]
    kwargs.setdefault("kind", EntityKind.PLAYER)
    return EntityMention(name=name, **kwargs)


class TestVetoes:
    def test_a_different_kind_is_vetoed_however_well_names_match(self):
        result = assess(
            mention("Barcelona", kind=EntityKind.CLUB),
            entity("Barcelona", kind=EntityKind.COMPETITION),
        )
        assert result.decision is MatchDecision.VETO

    def test_a_conflicting_date_of_birth_beats_an_exact_name(self):
        """The most valuable rule in the file. Namesakes are common; namesakes
        born on the same day are not."""
        result = assess(
            mention("Danny Ward", date_of_birth=DOB),
            entity("Danny Ward", date_of_birth=OTHER_DOB),
        )
        assert result.decision is MatchDecision.VETO
        assert "date_of_birth_conflict" in result.explain()[0]

    def test_a_conflicting_date_of_birth_beats_a_shared_provider_id(self):
        """A provider id and a date of birth that disagree means the provider
        has conflated two people, or we have. Either way, do not merge."""
        ref = ExternalRef("licensed_feed", "9912")
        result = assess(
            mention("Danny Ward", external_ref=ref, date_of_birth=DOB),
            entity("Danny Ward", external_refs=frozenset({ref.key()}), date_of_birth=OTHER_DOB),
        )
        assert result.decision is MatchDecision.VETO

    def test_a_veto_is_distinguishable_from_no_match(self):
        """'We found nothing' and 'we found a reason this cannot be him' are
        different findings for a reviewer."""
        vetoed = assess(
            mention("Danny Ward", date_of_birth=DOB),
            entity("Danny Ward", date_of_birth=OTHER_DOB),
        )
        nothing = assess(mention("Danny Ward"), entity("Kevin De Bruyne"))
        assert vetoed.decision is MatchDecision.VETO
        assert nothing.decision is MatchDecision.NO_MATCH


class TestAutomaticMerges:
    def test_a_shared_provider_identifier_merges(self):
        ref = ExternalRef("licensed_feed", "1234")
        result = assess(
            mention("V. van Dijk", external_ref=ref),
            entity("Virgil van Dijk", external_refs=frozenset({ref.key()})),
        )
        assert result.decision is MatchDecision.AUTO_MERGE
        assert result.score == 1.0

    def test_different_providers_using_the_same_number_do_not_merge(self):
        """Provider ids are namespaced for exactly this reason."""
        result = assess(
            mention("Someone Else", external_ref=ExternalRef("social", "1234")),
            entity("Virgil van Dijk", external_refs=frozenset({"licensed_feed:1234"})),
        )
        assert result.decision is MatchDecision.NO_MATCH

    def test_an_exact_name_with_an_agreeing_date_of_birth_merges(self):
        result = assess(
            mention("Dijk, Virgil van", date_of_birth=DOB),
            entity("Virgil van Dijk", date_of_birth=DOB),
        )
        assert result.decision is MatchDecision.AUTO_MERGE

    def test_a_transliterated_name_with_an_agreeing_date_of_birth_merges(self):
        result = assess(
            mention("Mesut Oezil", date_of_birth=DOB),
            entity("Mesut Özil", date_of_birth=DOB),
        )
        assert result.decision is MatchDecision.AUTO_MERGE

    def test_initials_with_an_agreeing_date_of_birth_merge(self):
        result = assess(
            mention("C. Ronaldo", date_of_birth=DOB),
            entity("Cristiano Ronaldo", date_of_birth=DOB),
        )
        assert result.decision is MatchDecision.AUTO_MERGE


class TestNameAloneNeverMerges:
    def test_an_exact_name_without_corroboration_goes_to_review(self):
        """Football is full of namesakes. An exact name is a candidate, not an
        identification."""
        result = assess(mention("Danny Ward"), entity("Danny Ward"))
        assert result.decision is MatchDecision.REVIEW
        assert any("namesakes" in line for line in result.explain())

    def test_a_mononym_match_is_weaker_than_a_full_name_match(self):
        """Fred, Casemiro, Rodri. Exact single-token matches collide constantly
        and are the case a naive matcher gets confidently wrong."""
        mononym = assess(mention("Fred"), entity("Fred"))
        full = assess(mention("Danny Ward"), entity("Danny Ward"))
        assert mononym.decision is MatchDecision.REVIEW
        assert mononym.score < full.score
        assert any("single token" in line for line in mononym.explain())

    def test_a_mononym_with_an_agreeing_date_of_birth_may_merge(self):
        """The date of birth is doing the work, not the name."""
        result = assess(mention("Fred", date_of_birth=DOB), entity("Fred", date_of_birth=DOB))
        assert result.decision is MatchDecision.AUTO_MERGE

    def test_a_shared_surname_and_date_of_birth_still_needs_review(self):
        """Brothers exist, and so does coincidence within one squad."""
        result = assess(
            mention("Matheus Fernandes", date_of_birth=DOB),
            entity("Bruno Fernandes", date_of_birth=DOB),
        )
        assert result.decision is MatchDecision.REVIEW

    def test_initials_without_a_date_of_birth_go_to_review(self):
        result = assess(mention("C. Ronaldo"), entity("Cristiano Ronaldo"))
        assert result.decision is MatchDecision.REVIEW


class TestNoMatch:
    def test_unrelated_names_do_not_match(self):
        result = assess(mention("Kevin De Bruyne"), entity("Virgil van Dijk"))
        assert result.decision is MatchDecision.NO_MATCH

    def test_a_shared_particle_is_not_a_match(self):
        """Otherwise every Dutch surname would be a candidate for every other."""
        result = assess(mention("Nathan Ake"), entity("Virgil van Dijk"))
        assert result.decision is MatchDecision.NO_MATCH


class TestExplainability:
    def test_every_decision_carries_reasons(self):
        for result in (
            assess(mention("Danny Ward"), entity("Danny Ward")),
            assess(mention("Kevin De Bruyne"), entity("Virgil van Dijk")),
            assess(
                mention("Danny Ward", date_of_birth=DOB),
                entity("Danny Ward", date_of_birth=OTHER_DOB),
            ),
        ):
            assert result.reasons
            assert all(r.name and r.detail for r in result.reasons)


class TestBestAssessment:
    def test_vetoed_candidates_are_excluded_not_ranked(self):
        """A contradicted candidate is not a weak match, it is a wrong one."""
        subject = mention("Danny Ward", date_of_birth=DOB)
        candidates = [
            entity("Danny Ward", date_of_birth=OTHER_DOB),
            entity("Danny Ward", date_of_birth=DOB),
        ]
        chosen, assessment = best_assessment(subject, candidates)
        assert chosen is not None
        assert chosen.date_of_birth == DOB
        assert assessment is not None
        assert assessment.decision is MatchDecision.AUTO_MERGE

    def test_no_candidates_yields_nothing(self):
        assert best_assessment(mention("Anyone"), []) == (None, None)

    def test_only_vetoed_candidates_yields_nothing(self):
        chosen, assessment = best_assessment(
            mention("Danny Ward", date_of_birth=DOB),
            [entity("Danny Ward", date_of_birth=OTHER_DOB)],
        )
        assert chosen is None
        assert assessment is None

    def test_selection_is_deterministic(self):
        subject = mention("Danny Ward")
        candidates = [entity("Danny Ward"), entity("Danny Ward")]
        first = best_assessment(subject, candidates)
        second = best_assessment(subject, list(reversed(candidates)))
        assert first[0] is not None
        assert second[0] is not None
        assert first[0].id == second[0].id


@pytest.mark.parametrize(
    ("left", "right"),
    [
        ("Virgil van Dijk", "Dijk, Virgil van"),
        ("Mesut Özil", "Mesut Ozil"),
        ("N'Golo Kanté", "Ngolo Kante"),
        ("Vinícius Júnior", "Vinicius Junior"),
    ],
)
def test_known_provider_renderings_are_recognised_as_the_same_name(left, right):
    """Each pair is a real difference between a social post and a feed record.
    None of them merges on the name alone - the point is that the name does not
    block the merge once a date of birth agrees."""
    result = assess(
        EntityMention(name=left, kind=EntityKind.PLAYER, date_of_birth=DOB),
        Entity(display_name=right, kind=EntityKind.PLAYER, date_of_birth=DOB),
    )
    assert result.decision is MatchDecision.AUTO_MERGE
