"""Entity lookup by the name a journalist knows.

The adversarial cases are the point. Search is the one read family whose wrong
answer is invisible downstream: everything after it renders a complete,
well-provenanced page about whoever the search returned, and nothing in that
page knows who was being looked for. So these tests are mostly about what search
declines to do.
"""

from __future__ import annotations

from datetime import timedelta

import pytest

from nqfin.entities.catalogue import search_catalogue
from nqfin.entities.models import Entity, EntityKind, EntityMention
from nqfin.entities.registry import EntityRegistry
from nqfin.queries.results import Ordering
from nqfin.queries.search import (
    MatchType,
    ResolutionStatus,
    entity_search,
    search_warnings,
)
from tests.conftest import T0


@pytest.fixture
def registry() -> EntityRegistry:
    return EntityRegistry()


def add(
    registry: EntityRegistry,
    name: str,
    kind: EntityKind = EntityKind.PLAYER,
    *,
    known_names: frozenset[str] = frozenset(),
    external_refs: frozenset[str] = frozenset(),
) -> Entity:
    return registry.add_entity(
        Entity(
            display_name=name,
            kind=kind,
            known_names=known_names or frozenset({name}),
            external_refs=external_refs,
            created_at=T0,
        )
    )


def observe(
    registry: EntityRegistry, name: str, kind: EntityKind, *, club_hint: str | None = None
) -> EntityMention:
    mention = EntityMention(name=name, kind=kind, club_hint=club_hint, observed_at=T0)
    registry.resolve(mention, T0)
    return mention


def search(registry: EntityRegistry, query: str, **kwargs):
    return entity_search(search_catalogue(registry), query, **kwargs)


class TestFindingSomethingWeHold:
    def test_an_exact_canonical_name_is_graded_as_such(self, registry):
        victor = add(registry, "Victor Osimhen")

        rows = search(registry, "Victor Osimhen").rows

        assert [r.entity_id for r in rows] == [victor.id]
        assert rows[0].match_type is MatchType.EXACT_CANONICAL
        assert rows[0].match_score == 1.0
        assert rows[0].auto_selectable

    def test_an_exact_name_matches_regardless_of_case(self, registry):
        victor = add(registry, "Victor Osimhen")

        rows = search(registry, "victor osimhen").rows

        assert [r.entity_id for r in rows] == [victor.id]
        assert rows[0].match_type is MatchType.EXACT_CANONICAL

    def test_a_historical_alias_stays_searchable(self, registry):
        """A corrected feed name is still the name a journalist remembers."""
        player = add(
            registry,
            "Vinícius Júnior",
            known_names=frozenset({"Vinícius Júnior", "Vinicius Jr"}),
        )

        rows = search(registry, "Vinicius Jr").rows

        assert [r.entity_id for r in rows] == [player.id]
        assert rows[0].match_type is MatchType.EXACT_ALIAS
        assert rows[0].matched_on == "Vinicius Jr"
        assert rows[0].auto_selectable

    def test_a_provider_reference_is_graded_with_the_canonical_name(self, registry):
        """The only identifier strong enough to merge on unaided (ADR-0010)."""
        player = add(registry, "Bukayo Saka", external_refs=frozenset({"opta:p4123"}))

        rows = search(registry, "opta:p4123").rows

        assert [r.entity_id for r in rows] == [player.id]
        assert rows[0].match_type is MatchType.EXACT_CANONICAL

    def test_accents_and_inversion_reach_the_same_entity(self, registry):
        player = add(registry, "Mesut Özil")

        for query in ("Mesut Ozil", "Mesut Oezil", "Özil, Mesut"):
            rows = search(registry, query).rows
            assert [r.entity_id for r in rows] == [player.id], query
            assert rows[0].match_type is MatchType.NORMALISED_NAME, query

    def test_a_prefix_is_a_candidate_and_never_an_answer(self, registry):
        add(registry, "Declan Rice")

        rows = search(registry, "Decl").rows

        assert rows[0].match_type is MatchType.PREFIX
        assert not rows[0].auto_selectable

    def test_a_prefix_shorter_than_the_floor_matches_nothing(self, registry):
        add(registry, "Declan Rice")

        assert search(registry, "De").rows == ()

    def test_club_context_surfaces_players_alongside_the_club(self, registry):
        arsenal = add(registry, "Arsenal", EntityKind.CLUB)
        observe(registry, "Bukayo Saka", EntityKind.PLAYER, club_hint="Arsenal")

        rows = search(registry, "Arsenal").rows

        assert rows[0].entity_id == arsenal.id
        assert rows[0].match_type is MatchType.EXACT_CANONICAL
        contextual = [r for r in rows if r.match_type is MatchType.CONTEXTUAL_MATCH]
        assert [r.canonical_name for r in contextual] == ["Bukayo Saka"]
        assert not contextual[0].auto_selectable

    def test_results_are_ordered_by_relevance_and_say_so(self, registry):
        add(registry, "Arsenal", EntityKind.CLUB)
        observe(registry, "Bukayo Saka", EntityKind.PLAYER, club_hint="Arsenal")

        result = search(registry, "Arsenal")

        assert result.page.ordered_by is Ordering.RELEVANCE
        scores = [r.match_score for r in result.rows]
        assert scores == sorted(scores, reverse=True)

    def test_kind_narrows_the_candidate_set_and_is_echoed(self, registry):
        add(registry, "Arsenal", EntityKind.CLUB)
        add(registry, "Arsenal", EntityKind.ACADEMY)

        rows = search(registry, "Arsenal", kind=EntityKind.CLUB).rows

        assert [r.entity_kind for r in rows] == [EntityKind.CLUB]


class TestRefusingToChoose:
    def test_an_ambiguous_name_returns_every_candidate(self, registry):
        left = add(registry, "Danny Ward", EntityKind.PLAYER)
        right = add(registry, "Danny Ward", EntityKind.PLAYER)

        rows = search(registry, "Danny Ward").rows

        assert {r.entity_id for r in rows} == {left.id, right.id}
        assert all(r.match_type is MatchType.AMBIGUOUS for r in rows)
        assert not any(r.auto_selectable for r in rows)

    def test_an_ambiguous_result_is_warned_about(self, registry):
        add(registry, "Danny Ward", EntityKind.PLAYER)
        add(registry, "Danny Ward", EntityKind.PLAYER)

        warnings = search_warnings(search(registry, "Danny Ward"))

        assert any("chooses between them" in w for w in warnings)

    def test_an_accented_variant_collides_with_its_unaccented_twin(self, registry):
        """Ambiguity is keyed on the comparable form, not the raw string."""
        add(registry, "Rodrigo", EntityKind.PLAYER)
        add(registry, "Rodrígo", EntityKind.PLAYER)

        rows = search(registry, "Rodrigo").rows

        assert len(rows) == 2
        assert all(r.match_type is MatchType.AMBIGUOUS for r in rows)

    def test_a_mononym_is_never_auto_selected_even_when_unique(self, registry):
        add(registry, "Casemiro", EntityKind.PLAYER)

        rows = search(registry, "Casemiro").rows

        assert len(rows) == 1
        assert rows[0].match_type is MatchType.EXACT_CANONICAL
        assert rows[0].requires_context
        assert not rows[0].auto_selectable

    def test_a_mononym_is_not_rescued_by_a_kind_filter(self, registry):
        """Every Fred in the catalogue is a player; `kind` narrows nothing here."""
        add(registry, "Fred", EntityKind.PLAYER)

        rows = search(registry, "Fred", kind=EntityKind.PLAYER).rows

        assert rows[0].requires_context
        assert not rows[0].auto_selectable

    def test_a_mononym_with_corroborating_context_becomes_selectable(self, registry):
        observe(registry, "Fred", EntityKind.PLAYER, club_hint="Fenerbahce")

        rows = search(registry, "Fred", context="Fenerbahce").rows

        assert [r.canonical_name for r in rows] == ["Fred"]
        assert rows[0].context == ("Fenerbahce",)
        assert not rows[0].requires_context
        assert rows[0].auto_selectable

    def test_context_narrows_two_freds_but_review_still_blocks_selection(self, registry):
        """Two guards composing.

        Context answers *which* Fred the query means. It does not answer whether
        the two Freds are one person — the registry has that queued for a human,
        and until it is decided neither row may be opened unchosen.
        """
        observe(registry, "Fred", EntityKind.PLAYER, club_hint="Fenerbahce")
        observe(registry, "Fred", EntityKind.PLAYER, club_hint="Manchester United")

        rows = search(registry, "Fred", context="Fenerbahce").rows

        assert [r.context for r in rows] == [("Fenerbahce",)]
        assert not rows[0].requires_context
        assert rows[0].resolution_status is ResolutionStatus.AWAITING_REVIEW
        assert not rows[0].auto_selectable

    def test_a_mononym_result_is_warned_about(self, registry):
        add(registry, "Casemiro", EntityKind.PLAYER)

        warnings = search_warnings(search(registry, "Casemiro"))

        assert any("mononym" in w for w in warnings)

    def test_an_entity_awaiting_review_is_never_auto_selected(self, registry):
        """Its identity is an open question by our own record."""
        add(registry, "Joao Pedro", EntityKind.PLAYER)
        registry.resolve(
            EntityMention(name="João Pedro", kind=EntityKind.PLAYER, observed_at=T0), T0
        )

        rows = search(registry, "Joao Pedro").rows

        queued = [r for r in rows if r.resolution_status is ResolutionStatus.AWAITING_REVIEW]
        assert queued, "expected the near-duplicate to raise a review item"
        assert not any(r.auto_selectable for r in queued)

    def test_nothing_found_uses_open_world_language(self, registry):
        add(registry, "Declan Rice")

        result = search(registry, "Nobody At All")

        assert result.rows == ()
        assert any("not evidence that" in w for w in search_warnings(result))

    def test_an_empty_query_matches_nothing(self, registry):
        add(registry, "Declan Rice")

        assert search(registry, "   ").rows == ()


class TestIdentityDecisionsAreReflected:
    def test_a_merge_resolves_both_names_to_the_canonical_entity(self, registry):
        left = add(registry, "Emiliano Martinez", known_names=frozenset({"Emiliano Martinez"}))
        right = add(registry, "Dibu Martinez", known_names=frozenset({"Dibu Martinez"}))
        registry.confirm_merge(left.id, right.id, T0, actor_id="editor-1")
        canonical = registry.canonical_id(left.id)

        for query in ("Emiliano Martinez", "Dibu Martinez"):
            rows = search(registry, query).rows
            assert [r.entity_id for r in rows] == [canonical], query

    def test_a_merged_away_entity_never_appears_as_a_result(self, registry):
        left = add(registry, "Emiliano Martinez")
        right = add(registry, "Dibu Martinez")
        registry.confirm_merge(left.id, right.id, T0, actor_id="editor-1")
        merged_away = next(
            eid for eid in (left.id, right.id) if eid != registry.canonical_id(left.id)
        )

        rows = search(registry, "Martinez").rows

        assert merged_away not in {r.entity_id for r in rows}

    def test_a_merge_is_declared_on_the_row(self, registry):
        left = add(registry, "Emiliano Martinez")
        right = add(registry, "Dibu Martinez")
        registry.confirm_merge(left.id, right.id, T0, actor_id="editor-1")

        rows = search(registry, "Dibu Martinez").rows

        assert rows[0].resolution_status is ResolutionStatus.CANONICAL_AFTER_MERGE
        assert rows[0].merged_from

    def test_a_split_invalidates_the_stale_canonical_result(self, registry):
        left = add(registry, "Emiliano Martinez")
        right = add(registry, "Dibu Martinez")
        merge = registry.confirm_merge(left.id, right.id, T0, actor_id="editor-1")
        canonical = registry.canonical_id(left.id)
        assert search(registry, "Dibu Martinez").rows[0].entity_id == canonical

        registry.split(merge.id, "different keepers", T0 + timedelta(days=1), actor_id="editor-1")

        rows = search(registry, "Dibu Martinez").rows
        assert [r.entity_id for r in rows] == [right.id]
        assert rows[0].resolution_status is not ResolutionStatus.CANONICAL_AFTER_MERGE

    def test_both_entities_are_findable_again_after_a_split(self, registry):
        left = add(registry, "Emiliano Martinez")
        right = add(registry, "Dibu Martinez")
        merge = registry.confirm_merge(left.id, right.id, T0, actor_id="editor-1")
        registry.split(merge.id, "different keepers", T0 + timedelta(days=1), actor_id="editor-1")

        queries = ("Emiliano Martinez", "Dibu Martinez")
        found = {search(registry, q).rows[0].entity_id for q in queries}

        assert found == {left.id, right.id}


class TestPagination:
    def test_a_page_carries_a_cursor_only_when_more_exist(self, registry):
        for index in range(3):
            add(registry, f"Declan Rice {index}")

        page = search(registry, "Declan", limit=2)

        assert len(page.rows) == 2
        assert page.page.has_more
        assert page.page.cursor is not None

    def test_paging_returns_every_row_exactly_once(self, registry):
        for index in range(5):
            add(registry, f"Declan Rice {index}")

        seen: list[str] = []
        cursor = None
        for _ in range(5):
            page = search(registry, "Declan", limit=2, after=cursor)
            seen.extend(r.entity_id for r in page.rows)
            if not page.page.has_more:
                break
            cursor = page.page.cursor

        assert len(seen) == 5
        assert len(set(seen)) == 5

    def test_a_row_added_mid_page_never_duplicates_or_drops_an_earlier_one(self, registry):
        """The append-only case keyset pagination exists for."""
        for index in range(4):
            add(registry, f"Declan Rice {index}")

        first = search(registry, "Declan", limit=2)
        add(registry, "Declan Rice 9")
        second = search(registry, "Declan", limit=10, after=first.page.cursor)

        first_ids = [r.entity_id for r in first.rows]
        second_ids = [r.entity_id for r in second.rows]
        assert not set(first_ids) & set(second_ids)
        assert len(set(first_ids + second_ids)) == len(first_ids) + len(second_ids)

    def test_coverage_names_what_search_does_not_read(self, registry):
        add(registry, "Declan Rice")

        result = search(registry, "Declan Rice")

        assert "names" in result.coverage.scope or "name" in result.coverage.scope
        assert not result.coverage.includes_unstructured_claims
