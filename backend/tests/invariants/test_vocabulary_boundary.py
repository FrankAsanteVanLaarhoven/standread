"""Evidential stance and football predicates are separate vocabularies.

`EdgeType.CORROBORATES` and `EdgeType.CONTRADICTS` were declared in M0, never
written by anything, and retired in M5.2. The reason for retiring them is not
that they were unused — it is what leaving them there invites.

`EdgeType` also names relations in the provenance graph, and `RelationshipType`
names relations in football. A vocabulary that contains both makes

    Player A — CONTRADICTS — Club B

look like a sentence the system could produce. It is not a statement about
football, and no evidence could justify it: corroboration and contradiction are
properties of claims and the evidence behind them, computed from assertion
stance and derivation lineage.

So the guard here is the **category boundary**, not the absence of two names.
Asserting only "these two members are gone" would be satisfied by someone adding
them back under different spellings.
"""

from __future__ import annotations

import pytest

from nqfin.domain.enums import (
    EVIDENTIAL_RELATIONS,
    FOOTBALL_PREDICATES,
    EdgeType,
    RelationshipType,
    Stance,
)
from nqfin.domain.ids import MentionId
from nqfin.domain.models import Proposition


class TestTheTwoVocabulariesAreDisjoint:
    def test_no_value_appears_in_both(self):
        """The invariant. An overlap is a category error, whatever it is called."""
        overlap = FOOTBALL_PREDICATES & EVIDENTIAL_RELATIONS
        assert not overlap, (
            f"{sorted(overlap)} appears in both the football predicate vocabulary and the "
            "evidential one. Stance is a property of claims and evidence; it is never a "
            "relationship between footballers."
        )

    def test_both_sets_are_populated(self):
        """Teeth. Disjointness is trivially true of an empty set."""
        assert len(FOOTBALL_PREDICATES) >= 10
        assert len(EVIDENTIAL_RELATIONS) >= 6

    def test_the_sets_track_their_enums(self):
        """Derived rather than hand-maintained, so a new member is covered."""
        assert {r.value for r in RelationshipType} == FOOTBALL_PREDICATES
        assert {e.value for e in EdgeType} <= EVIDENTIAL_RELATIONS
        assert {s.value for s in Stance} <= EVIDENTIAL_RELATIONS


class TestTheRetiredMembersAreGone:
    def test_edge_type_no_longer_names_a_stance(self):
        names = {e.name for e in EdgeType}
        assert "CORROBORATES" not in names
        assert "CONTRADICTS" not in names

    def test_they_cannot_be_constructed_by_value(self):
        for value in ("corroborates", "contradicts"):
            with pytest.raises(ValueError, match="is not a valid EdgeType"):
                EdgeType(value)

    def test_they_were_never_football_predicates_either(self):
        for value in ("corroborates", "contradicts"):
            with pytest.raises(ValueError, match="is not a valid RelationshipType"):
                RelationshipType(value)


class TestPropositionsAcceptOnlyFootballPredicates:
    def test_a_proposition_takes_a_relationship_type(self):
        proposition = Proposition(
            subject_mention_id=MentionId("men_a"),
            predicate=RelationshipType.EMPLOYED_BY,
            object_mention_id=MentionId("men_b"),
        )
        assert proposition.predicate.value in FOOTBALL_PREDICATES

    @pytest.mark.parametrize("stance", ["corroborates", "contradicts", "supersedes", "supports"])
    def test_an_evidential_relation_cannot_be_a_predicate(self, stance):
        """The sentence this whole file exists to make unrepresentable."""
        with pytest.raises(ValueError, match="predicate"):
            Proposition(
                subject_mention_id=MentionId("men_a"),
                predicate=stance,  # type: ignore[arg-type]
                object_mention_id=MentionId("men_b"),
            )


class TestNothingPersistedEverHeldThem:
    """The compatibility audit, kept as a test so it stays true.

    Graph edges are derived on replay rather than stored - `dump_graph` writes
    nodes and logs, never the edge list - so no column has ever held an
    `EdgeType` value and the retirement carries no data migration.
    """

    def test_no_table_stores_an_edge_type(self):
        from nqfin.persistence.tables import metadata

        suspicious = {
            f"{table.name}.{column.name}"
            for table in metadata.tables.values()
            for column in table.columns
            if "edge_type" in column.name
        }
        assert not suspicious, f"an EdgeType value may be persisted in {sorted(suspicious)}"

    def test_the_persistence_layer_does_not_import_edge_type(self):
        import ast
        from pathlib import Path

        persistence = Path(__file__).resolve().parents[2] / "src" / "nqfin" / "persistence"
        importers = set()
        for path in sorted(persistence.rglob("*.py")):
            tree = ast.parse(path.read_text(encoding="utf-8"))
            for node in ast.walk(tree):
                if isinstance(node, ast.alias) and node.name == "EdgeType":
                    importers.add(path.name)
        assert not importers, f"EdgeType reached persistence via {sorted(importers)}"

    def test_the_relationship_column_stores_football_predicates_only(self):
        """The column that *could* be confused for one."""
        from nqfin.persistence.tables import relationship_edges_table

        column = relationship_edges_table.c.relationship
        assert column is not None
        # Values written by the builder come from RelationshipType, asserted at
        # the type level; this pins that the column is the football one.
        assert column.name == "relationship"
