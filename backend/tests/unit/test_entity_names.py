"""Name normalisation tests.

Every case here is a real way football names differ across providers.
"""

from __future__ import annotations

import pytest
from hypothesis import given
from hypothesis import strategies as st

from nqfin.entities import names


class TestInvertedOrdering:
    def test_a_feed_ordering_is_reordered(self):
        assert names.normalised("Dijk, Virgil van") == "virgil van dijk"

    def test_a_name_with_several_commas_is_not_reinterpreted(self):
        """Two commas usually means a feed packed extra fields into the name.
        Guessing at its structure would invent a different person."""
        assert names.normalised("Silva, Thiago, CB") == "silva thiago cb"

    def test_an_empty_half_is_not_treated_as_an_inversion(self):
        assert names.normalised("Ronaldo,") == "ronaldo"


class TestDiacritics:
    def test_stripped_and_transliterated_forms_are_both_produced(self):
        """Ozil and Oezil are both real renderings of the same player. Picking
        one as canonical makes the other a permanent non-match."""
        forms = names.variants("Özil")
        assert "ozil" in forms
        assert "oezil" in forms

    @pytest.mark.parametrize(
        ("written", "stripped"),
        [("Müller", "muller"), ("Håland", "haland"), ("Nuñez", "nunez")],
    )
    def test_accented_names_normalise_to_their_bare_form(self, written, stripped):
        assert stripped in names.variants(written)

    def test_german_transliteration_is_available(self):
        assert "mueller" in names.variants("Müller")

    def test_an_already_transliterated_name_still_matches(self):
        assert names.variants("Mueller") & names.variants("Müller")


class TestPunctuation:
    def test_apostrophes_are_removed(self):
        assert names.normalised("N'Golo Kanté") == "ngolo kante"

    def test_hyphens_become_nothing_not_spaces(self):
        """Pierre-Emerick and PierreEmerick must compare equal; a space would
        split one forename into two tokens and weaken the overlap score."""
        assert names.normalised("Pierre-Emerick") == "pierreemerick"


class TestParticles:
    @pytest.mark.parametrize(
        "written",
        ["Virgil van Dijk", "Van Dijk", "Dijk, Virgil van", "van dijk"],
    )
    def test_the_surname_core_survives_every_particle_style(self, written):
        assert names.surname_core(written) == "dijk"

    def test_a_particle_only_name_still_yields_something(self):
        assert names.surname_core("van") == "van"

    def test_de_bruyne_reduces_to_bruyne(self):
        assert names.surname_core("Kevin De Bruyne") == "bruyne"


class TestSuffixes:
    def test_a_generational_suffix_is_dropped_from_the_end(self):
        assert names.drop_suffixes("vinicius junior") == "vinicius"

    def test_a_forename_that_looks_like_a_suffix_is_kept(self):
        """Junior Firpo's forename is not a suffix. Dropping from the front
        would erase him."""
        assert names.drop_suffixes("junior firpo") == "junior firpo"

    def test_a_lone_suffix_is_not_stripped_to_nothing(self):
        assert names.drop_suffixes("junior") == "junior"


class TestMononyms:
    @pytest.mark.parametrize("name", ["Fred", "Casemiro", "Rodri", "Ederson"])
    def test_single_token_names_are_flagged(self, name):
        assert names.is_mononym(name)

    def test_a_two_part_name_is_not_a_mononym(self):
        assert not names.is_mononym("Roberto Firmino")


class TestInitials:
    def test_an_abbreviated_forename_matches_its_expansion(self):
        assert names.initials_compatible("C. Ronaldo", "Cristiano Ronaldo")

    def test_a_different_forename_does_not_match(self):
        """The check that stops C. Ronaldo absorbing every Ronaldo."""
        assert not names.initials_compatible("B. Ronaldo", "Cristiano Ronaldo")

    def test_a_different_surname_does_not_match(self):
        assert not names.initials_compatible("C. Ronaldo", "Cristiano Silva")

    def test_differing_token_counts_do_not_match(self):
        assert not names.initials_compatible("C. Ronaldo", "Cristiano Ronaldo dos Santos")

    def test_an_empty_name_matches_nothing(self):
        assert not names.initials_compatible("", "Cristiano Ronaldo")


class TestTokenOverlap:
    def test_identical_names_overlap_fully(self):
        assert names.token_overlap("Bruno Fernandes", "Bruno Fernandes") == 1.0

    def test_a_shared_surname_partially_overlaps(self):
        assert 0 < names.token_overlap("Bruno Fernandes", "Matheus Fernandes") < 1

    def test_unrelated_names_do_not_overlap(self):
        assert names.token_overlap("Bruno Fernandes", "Kevin De Bruyne") == 0.0

    def test_particles_do_not_inflate_overlap(self):
        """Otherwise every Dutch and Portuguese name would partially match
        every other one on 'van' or 'de'."""
        assert names.token_overlap("Virgil van Dijk", "Nathan Ake de Vries") == 0.0

    def test_an_empty_name_overlaps_nothing(self):
        assert names.token_overlap("", "Bruno Fernandes") == 0.0


class TestProperties:
    @given(name=st.text(min_size=1, max_size=40))
    def test_normalisation_is_idempotent(self, name: str):
        once = names.normalised(name)
        assert names.normalised(once) == once

    @given(name=st.text(min_size=1, max_size=40))
    def test_variants_never_contain_empty_strings(self, name: str):
        assert all(v for v in names.variants(name))

    @given(name=st.text(min_size=1, max_size=40))
    def test_blocking_keys_include_every_variant(self, name: str):
        assert names.variants(name) <= names.blocking_keys(name)

    @given(
        name=st.text(
            alphabet=st.characters(min_codepoint=97, max_codepoint=122), min_size=1, max_size=20
        )
    )
    def test_a_name_always_matches_itself(self, name: str):
        assert names.variants(name) & names.variants(name)
