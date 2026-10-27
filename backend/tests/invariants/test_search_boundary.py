"""What discovery may read, and what it must never do.

Search is a new kind of surface for this system. Every earlier read family
answers a question about an identifier the caller already had; this one takes a
name and hands back identifiers, which makes it both the entry point to the
product and a general-purpose lookup over recorded personal data. Two guarantees
follow, and neither survives on convention:

* **A search field is a disclosure channel.** A caller who can filter on an
  attribute can enumerate it, whether or not any response ever prints one. So
  the searchable surface is an allow-list checked against the record type, not a
  set of fields that happen not to be wired up yet.
* **Looking for a player is not an editorial act.** Search must not resolve a
  mention, record a decision, work the review queue or rebuild a projection —
  at terminal scale, a read that wrote would rewrite identity by being used.

Structural where structure can carry it, behavioural where it cannot. The
structural half is parsed rather than grepped: a docstring that *names* a
protected attribute in order to explain why it is excluded is prose, and a text
scan that cannot tell prose from a violation gets an exception added to it —
which is where the real violation eventually hides.
"""

from __future__ import annotations

import ast
from dataclasses import fields
from pathlib import Path
from typing import ClassVar

import pytest

from nqfin.entities.catalogue import (
    NON_SEARCHABLE_ATTRIBUTES,
    SEARCHABLE_FIELDS,
    CatalogueEntry,
    search_catalogue,
)
from nqfin.entities.models import (
    ORGANISATIONAL_KINDS,
    PERSONAL_KINDS,
    Entity,
    EntityKind,
    EntityMention,
)
from nqfin.entities.registry import EntityRegistry
from nqfin.queries.search import EntityMatch, MatchType, _auto_selectable, entity_search
from tests.conftest import T0

SRC = Path(__file__).resolve().parents[2] / "src" / "nqfin"
SEARCH_MODULE = SRC / "queries" / "search.py"


def _catalogue(registry: EntityRegistry):
    return search_catalogue(registry)


class TestTheSearchableSurfaceIsBounded:
    def test_the_record_type_carries_exactly_the_allow_listed_fields(self):
        """The allow-list is written literally; this is what ties it to reality.

        Widening the record without widening the list fails here, and widening
        the list is a visible diff on a file whose whole subject is what a
        search may read.
        """
        actual = {f.name for f in fields(CatalogueEntry)}
        assert actual == SEARCHABLE_FIELDS, (
            f"the searchable record changed: {sorted(actual ^ SEARCHABLE_FIELDS)}. "
            "A field on this type is a field a caller can filter on, and a field a "
            "caller can filter on is one they can enumerate."
        )

    def test_no_protected_attribute_is_a_search_field(self):
        assert not (SEARCHABLE_FIELDS & NON_SEARCHABLE_ATTRIBUTES)
        assert NON_SEARCHABLE_ATTRIBUTES, "the excluded set is empty; this asserts nothing"

    def test_a_date_of_birth_never_reaches_the_catalogue(self):
        """The behavioural half. The type check cannot see a value smuggled through."""
        from datetime import date

        registry = EntityRegistry()
        registry.add_entity(
            Entity(
                display_name="Bukayo Saka",
                kind=EntityKind.PLAYER,
                date_of_birth=date(2001, 9, 5),
                known_names=frozenset({"Bukayo Saka"}),
                created_at=T0,
            )
        )

        rendered = repr(_catalogue(registry))

        assert "2001" not in rendered
        assert "09-05" not in rendered

    def test_the_matcher_keeps_the_attribute_search_is_denied(self):
        """The positive control, and the distinction worth stating.

        A date of birth *vetoes* a merge. Using an attribute to refuse a false
        identity is the opposite act from using it to find people, and the
        exclusion above would be indistinguishable from having deleted the field
        if nothing asserted the matcher still has it.
        """
        assert "date_of_birth" in {f.name for f in fields(Entity)}
        source = (SRC / "entities" / "matching.py").read_text(encoding="utf-8")
        assert "date_of_birth" in source, "the matcher no longer uses date of birth to veto"


class TestSearchIsNotAnEditorialAct:
    @pytest.fixture
    def registry(self) -> EntityRegistry:
        registry = EntityRegistry()
        # The same name twice with no date of birth to confirm it: plausibly one
        # person, not provably, so the second resolution queues a human decision.
        for _ in range(2):
            registry.resolve(
                EntityMention(name="Victor Osimhen", kind=EntityKind.PLAYER, observed_at=T0), T0
            )
        return registry

    def test_searching_records_no_identity_decision(self, registry):
        before = registry.resolutions()
        entities_before = registry.entities()

        entity_search(_catalogue(registry), "Victor Osimhen")

        assert registry.resolutions() == before
        assert registry.entities() == entities_before

    def test_searching_does_not_work_the_review_queue(self, registry):
        before = registry.review_queue()

        entity_search(_catalogue(registry), "Victor Osimhen")

        assert registry.review_queue() == before
        assert before, "the fixture raised no review item; this asserts nothing"

    def test_building_the_catalogue_records_no_decision(self, registry):
        before = (registry.resolutions(), registry.merges(), registry.splits())

        _catalogue(registry)
        _catalogue(registry)

        assert (registry.resolutions(), registry.merges(), registry.splits()) == before

    def test_the_search_module_names_no_resolver(self):
        """Injection by parameter, not by import.

        The read-only sweep already blocks a query module *calling* a writer.
        This blocks the shape one step earlier: holding the thing that can.
        """
        tree = ast.parse(SEARCH_MODULE.read_text(encoding="utf-8"))
        named = {
            node.id
            for node in ast.walk(tree)
            if isinstance(node, ast.Name) and node.id in {"EntityRegistry", "new_registry_with"}
        }
        assert not named, f"queries/search.py holds {sorted(named)}"

    def test_the_search_module_reads_no_projection_builder(self):
        source = SEARCH_MODULE.read_text(encoding="utf-8")
        tree = ast.parse(source)
        calls = {
            node.func.id
            for node in ast.walk(tree)
            if isinstance(node, ast.Call) and isinstance(node.func, ast.Name)
        }
        assert "build_relationship_projection" not in calls
        assert calls, "no calls parsed from the search module; the walk is not working"


class TestTheMononymRuleCoversEveryKind:
    """A new entity kind must be placed, not defaulted.

    The rule is lenient for organisations, and lenient is the direction a new
    kind would drift in if the two sets were derived from one another. Placing
    it is a one-line decision; discovering months later that a new person-kind
    was auto-selectable on a bare forename is not.
    """

    def test_the_two_sets_partition_the_vocabulary(self):
        assert set(EntityKind) == PERSONAL_KINDS | ORGANISATIONAL_KINDS, (
            f"unplaced kinds: {sorted(set(EntityKind) - PERSONAL_KINDS - ORGANISATIONAL_KINDS)}. "
            "Every EntityKind must be declared a person or an organisation, because the "
            "mononym rule is lenient for one of them."
        )

    def test_no_kind_is_in_both(self):
        assert not (PERSONAL_KINDS & ORGANISATIONAL_KINDS)

    def test_a_person_mononym_is_not_auto_selectable(self):
        registry = EntityRegistry()
        registry.add_entity(
            Entity(
                display_name="Casemiro",
                kind=EntityKind.PLAYER,
                known_names=frozenset({"Casemiro"}),
                created_at=T0,
            )
        )

        rows = entity_search(_catalogue(registry), "Casemiro").rows

        assert rows[0].requires_context
        assert not rows[0].auto_selectable

    def test_an_organisation_mononym_is(self):
        """The positive control. Without it, blocking everything would pass."""
        registry = EntityRegistry()
        registry.add_entity(
            Entity(
                display_name="Arsenal",
                kind=EntityKind.CLUB,
                known_names=frozenset({"Arsenal"}),
                created_at=T0,
            )
        )

        rows = entity_search(_catalogue(registry), "Arsenal").rows

        assert not rows[0].requires_context
        assert rows[0].auto_selectable

    def test_two_organisations_of_one_name_are_still_a_collision(self):
        """Leniency about shape, never about ambiguity."""
        registry = EntityRegistry()
        for _ in range(2):
            registry.add_entity(
                Entity(
                    display_name="Arsenal",
                    kind=EntityKind.CLUB,
                    known_names=frozenset({"Arsenal"}),
                    created_at=T0,
                )
            )

        rows = entity_search(_catalogue(registry), "Arsenal").rows

        assert len(rows) == 2
        assert not any(row.auto_selectable for row in rows)


class TestTheRefusalRulesReachTheWire:
    """`auto_selectable` must be a field, not a property.

    A property does not serialise, so a client would have to recombine
    `match_type`, `requires_context` and `resolution_status` for itself — a
    second implementation of the refusal rules, in another language, revised on
    another schedule.
    """

    def test_auto_selectable_is_a_serialisable_field(self):
        assert "auto_selectable" in {f.name for f in fields(EntityMatch)}

    def test_it_agrees_with_the_rule_it_stands_for(self):
        registry = EntityRegistry()
        registry.add_entity(
            Entity(
                display_name="Victor Osimhen",
                kind=EntityKind.PLAYER,
                known_names=frozenset({"Victor Osimhen"}),
                created_at=T0,
            )
        )
        registry.add_entity(
            Entity(
                display_name="Casemiro",
                kind=EntityKind.PLAYER,
                known_names=frozenset({"Casemiro"}),
                created_at=T0,
            )
        )
        catalogue = _catalogue(registry)

        for query in ("Victor Osimhen", "Casemiro", "Victo"):
            for row in entity_search(catalogue, query).rows:
                assert row.auto_selectable == _auto_selectable(
                    row.match_type,
                    requires_context=row.requires_context,
                    status=row.resolution_status,
                ), query


class TestEveryDeclaredGradeIsReachable:
    """A grade no path can emit is worse than an absent one.

    A terminal that never sees ``CONTEXTUAL_MATCH`` concludes the condition does
    not happen, rather than that it cannot be represented — the same reasoning
    that removed ``WITHDRAWN_RESOLUTION`` from the exclusion codes in M5.2.
    """

    def _world(self) -> EntityRegistry:
        registry = EntityRegistry()
        registry.add_entity(
            Entity(
                display_name="Mesut Özil",
                kind=EntityKind.PLAYER,
                known_names=frozenset({"Mesut Özil", "Ozil"}),
                external_refs=frozenset({"opta:p99"}),
                created_at=T0,
            )
        )
        registry.add_entity(
            Entity(
                display_name="Arsenal",
                kind=EntityKind.CLUB,
                known_names=frozenset({"Arsenal"}),
                created_at=T0,
            )
        )
        registry.resolve(
            EntityMention(
                name="Bukayo Saka",
                kind=EntityKind.PLAYER,
                club_hint="Arsenal",
                observed_at=T0,
            ),
            T0,
        )
        registry.add_entity(
            Entity(
                display_name="Danny Ward",
                kind=EntityKind.PLAYER,
                known_names=frozenset({"Danny Ward"}),
                created_at=T0,
            )
        )
        registry.add_entity(
            Entity(
                display_name="Danny  Ward",
                kind=EntityKind.PLAYER,
                known_names=frozenset({"Danny  Ward"}),
                created_at=T0,
            )
        )
        return registry

    QUERIES: ClassVar[dict[MatchType, str]] = {
        MatchType.EXACT_CANONICAL: "Mesut Özil",
        MatchType.EXACT_ALIAS: "Ozil",
        MatchType.NORMALISED_NAME: "Mesut Oezil",
        MatchType.PREFIX: "Buka",
        MatchType.CONTEXTUAL_MATCH: "Arsenal",
        MatchType.AMBIGUOUS: "Danny Ward",
    }

    def test_the_query_table_covers_every_declared_grade(self):
        assert set(self.QUERIES) == set(MatchType), (
            f"grades with no query: {sorted(set(MatchType) - set(self.QUERIES))}"
        )

    @pytest.mark.parametrize("grade", list(MatchType), ids=lambda g: g.value)
    def test_the_grade_is_produced_by_a_real_query(self, grade):
        rows = entity_search(_catalogue(self._world()), self.QUERIES[grade]).rows
        assert grade in {row.match_type for row in rows}, (
            f"{grade.value} is declared but no query produces it"
        )
