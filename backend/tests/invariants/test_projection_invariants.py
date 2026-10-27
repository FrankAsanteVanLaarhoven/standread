"""The eight projection invariants of ADR-0016, executable.

They live in one file on purpose. Informal expectations rot, and an expectation
spread across a suite is weakened one assertion at a time by people who each
believed they were fixing a flaky test. Collected here, weakening one is a
visible act: the diff says which invariant, and the ADR says what it was
preventing.

Two of them are conditional and the conditions are load-bearing.

Invariant 1 requires a **live, unsuperseded, confirmed** claim, not "at least
one claim". The weaker phrasing is satisfied by an edge justified by a
superseded claim as long as another still points at it, which is exactly the
state that survives a correction.

Invariant 8 holds **for a given builder version** and hashes **content only**. A
hash covering build metadata changes on every rebuild and gets deleted; a hash
forbidden from ever changing blocks legitimate builder fixes and gets
suppressed. The property is determinism, not permanence.

The input authority changed in M5.1.1-impl increment 6 — edges derive from the
proposition on the claim revision in force, not from a declaration pointing at
one. Every invariant below survived that change unaltered in meaning, which is
most of the point of having written them down.

If a test here fails, the projection is wrong and the graph is right.
"""

from __future__ import annotations

import ast
from datetime import timedelta
from pathlib import Path

import pytest
from sqlalchemy import create_engine

from nqfin.api.app import create_app
from nqfin.domain.enums import RelationshipType, TruthStatus
from nqfin.domain.models import Claim
from nqfin.entities.models import EntityKind
from nqfin.persistence.entity_store import dump_registry
from nqfin.persistence.relationship_store import (
    drop_projection,
    read_latest_projection,
    write_projection,
)
from nqfin.persistence.store import create_schema, dump_graph
from nqfin.relationships.projection import (
    BUILDER_VERSION,
    content_hash_of,
    justifying_claim,
    unjustified_edges,
)
from tests.conftest import T0
from tests.conftest_propositions import World

NOW = T0 + timedelta(days=1)
SRC = Path(__file__).resolve().parents[2] / "src" / "nqfin"


@pytest.fixture
def world() -> World:
    return World()


@pytest.fixture
def conn(world):
    engine = create_engine("sqlite+pysqlite:///:memory:")
    create_schema(engine)
    with engine.begin() as conn:
        dump_registry(world.registry, conn)
        yield conn


def _python_sources() -> list[Path]:
    return sorted(SRC.rglob("*.py"))


class TestInvariant1EveryEdgeResolvesToALiveConfirmedClaim:
    """Fails as: an edge outlives the claim that justified it."""

    def test_a_freshly_built_projection_has_no_unjustified_edge(self, world):
        world.confirmed_relationship()
        assert unjustified_edges(world.graph, world.build()) == ()

    def test_correcting_the_only_justification_removes_the_edge(self, world):
        claim_id = world.confirmed_relationship()
        assert len(world.build().edges) == 1
        world.graph.transition_claim(claim_id, TruthStatus.UNRESOLVED, T0 + timedelta(days=2))
        assert world.build().edges == ()

    def test_a_superseded_claim_does_not_justify_an_edge_even_with_a_live_sibling(self, world):
        """The precise state "at least one claim exists" would wave through.

        Two confirmed claims support the same relationship; one is corrected.
        The weaker predicate is satisfied by the corrected one still describing
        it. The invariant is that at least one is currently *in force*, and the
        back-reference must name only those.
        """
        corrected = world.confirmed_relationship()
        standing = world.confirm(
            world.claim("registration accepted", proposition=world.proposition())
        )
        world.graph.transition_claim(corrected, TruthStatus.UNRESOLVED, T0 + timedelta(days=2))

        edge = world.build().edges[0]
        assert edge.justifying_claim_ids == (standing,)
        assert justifying_claim(world.graph, corrected) is None

    def test_the_edge_disappears_once_the_last_justification_is_superseded(self, world):
        first = world.confirmed_relationship()
        second = world.confirm(world.claim("also", proposition=world.proposition()))
        world.graph.transition_claim(first, TruthStatus.UNRESOLVED, T0 + timedelta(days=2))
        world.graph.transition_claim(second, TruthStatus.UNRESOLVED, T0 + timedelta(days=3))
        assert world.build().edges == ()

    def test_a_stale_build_held_across_a_correction_is_reported_as_unjustified(self, world):
        world.confirmed_relationship()
        stale = world.build()
        claim_id = stale.edges[0].justifying_claim_ids[0]
        world.graph.transition_claim(claim_id, TruthStatus.UNRESOLVED, T0 + timedelta(days=2))
        assert len(unjustified_edges(world.graph, stale)) == 1


class TestInvariant2RebuildEqualsMaintainedState:
    """Fails as: drift accumulates silently."""

    def test_a_rebuild_from_empty_matches_the_incrementally_maintained_projection(
        self, world, conn
    ):
        """The single check that keeps the projection honest.

        Data arrives over three builds, exactly as it would in service. Then
        everything derived is dropped and rebuilt once from the graph. Any state
        the builder carried between runs shows up here as a hash difference.
        """
        last_build_at = NOW
        for index in range(3):
            club = world.mention(f"Club {index}", EntityKind.CLUB)
            world.confirm(
                world.claim(
                    f"claim {index}", proposition=world.proposition(object_mention_id=club)
                ),
                at=T0 + timedelta(days=index + 1),
            )
            last_build_at = NOW + timedelta(days=index)
            dump_graph(world.graph, conn)
            dump_registry(world.registry, conn)
            write_projection(world.build(now=last_build_at), conn)

        maintained = read_latest_projection(conn)
        assert maintained is not None
        assert len(maintained.edges) == 3

        drop_projection(conn)
        rebuilt = world.build(now=last_build_at)
        assert rebuilt.content_hash == maintained.content_hash
        assert rebuilt.edges == maintained.edges

    def test_a_rebuild_at_a_later_clock_agrees_on_content_and_differs_only_in_confidence(
        self, world, conn
    ):
        """Rebuilding tomorrow must not read as drift.

        Confidence decays against the wall clock by design (ADR-0004, ADR-0018),
        so the comparison that means anything is over content. Asserting whole
        objects across different build clocks would fail on a correct system and
        is how this invariant would get weakened.
        """
        world.confirmed_relationship()
        dump_graph(world.graph, conn)
        write_projection(world.build(now=NOW), conn)

        maintained = read_latest_projection(conn)
        rebuilt = world.build(now=NOW + timedelta(days=99))
        assert maintained is not None
        assert rebuilt.content_hash == maintained.content_hash
        assert rebuilt.edges[0].confidence < maintained.edges[0].confidence
        assert rebuilt.edges[0].justifying_claim_ids == maintained.edges[0].justifying_claim_ids

    def test_a_correction_arriving_between_builds_leaves_no_residue(self, world, conn):
        claim_id = world.confirmed_relationship()
        dump_graph(world.graph, conn)
        write_projection(world.build(), conn)

        world.graph.transition_claim(claim_id, TruthStatus.UNRESOLVED, T0 + timedelta(days=2))
        dump_graph(world.graph, conn)
        write_projection(world.build(now=NOW + timedelta(days=2)), conn)

        maintained = read_latest_projection(conn)
        assert maintained is not None
        assert maintained.edges == ()
        assert world.build(now=NOW + timedelta(days=3)).content_hash == maintained.content_hash


class TestInvariant3BuildOrderIsDeterministic:
    """Fails as: two replicas disagree."""

    def test_the_edge_sequence_is_totally_ordered(self, world):
        """Sorted output is what makes two replicas emit the same bytes."""
        for index in range(4):
            club = world.mention(f"Club {index}", EntityKind.CLUB)
            world.confirm(
                world.claim(f"claim {index}", proposition=world.proposition(object_mention_id=club))
            )
        keys = [edge.interval_key for edge in world.build().edges]
        assert keys == sorted(keys)
        assert len(keys) == 4

    def test_claim_insertion_order_does_not_change_the_edge_count_or_ordering(self, world):
        clubs = [world.mention(f"Club {i}", EntityKind.CLUB) for i in range(3)]
        for index, club in enumerate(reversed(clubs)):
            world.confirm(
                world.claim(f"claim {index}", proposition=world.proposition(object_mention_id=club))
            )
        keys = [edge.interval_key for edge in world.build().edges]
        assert keys == sorted(keys)

    def test_the_back_reference_list_is_ordered_not_merely_present(self, world):
        """Two justifications arriving in either order must hash the same."""
        world.confirmed_relationship()
        world.confirm(world.claim("also", proposition=world.proposition()))
        ids = world.build().edges[0].justifying_claim_ids
        assert list(ids) == sorted(ids)


class TestInvariant4ReplayIsByteIdentical:
    """Fails as: non-determinism hides real drift."""

    def test_the_same_graph_at_the_same_builder_version_replays_identically(self, world):
        world.confirmed_relationship()
        assert world.build().content_hash == world.build().content_hash
        assert world.build().edges == world.build().edges

    def test_replay_is_stable_across_the_wall_clock_the_build_ran_at(self, world):
        world.confirmed_relationship()
        assert (
            world.build(now=NOW).content_hash
            == world.build(now=NOW + timedelta(days=365)).content_hash
        )


class TestInvariant5OnlyTheBuilderWritesProjections:
    """Fails as: a manual fix becomes authoritative.

    Enforced structurally rather than by convention, because a convention is
    what someone breaks at 2am when the projection is wrong and rebuilding feels
    slower than patching a row.
    """

    def test_only_the_relationship_store_writes_the_edge_table(self):
        writers = {
            path.relative_to(SRC).as_posix()
            for path in _python_sources()
            if "relationship_edges_table" in path.read_text(encoding="utf-8")
        }
        assert writers == {"persistence/tables.py", "persistence/relationship_store.py"}

    def test_only_the_builder_constructs_an_edge(self):
        """A RelationshipEdge built anywhere else is an unadjudicated assertion."""
        constructors = set()
        for path in _python_sources():
            tree = ast.parse(path.read_text(encoding="utf-8"))
            for node in ast.walk(tree):
                if (
                    isinstance(node, ast.Call)
                    and isinstance(node.func, ast.Name)
                    and node.func.id == "RelationshipEdge"
                ):
                    constructors.add(path.relative_to(SRC).as_posix())
        assert constructors == {
            "relationships/projection.py",
            "persistence/relationship_store.py",
        }

    def test_the_store_reconstructs_edges_only_from_rows_the_builder_wrote(self, world, conn):
        """The one non-builder constructor is a read path and must stay one."""
        world.confirmed_relationship()
        dump_graph(world.graph, conn)
        original = world.build()
        write_projection(original, conn)
        assert read_latest_projection(conn) == original

    def test_no_http_route_can_write_a_relationship(self):
        """There is no POST /relationships and there must never be one.

        Scanned from the OpenAPI schema rather than ``app.routes``, because
        mounted routers appear there as opaque objects and a walk over the top
        level finds nothing and passes vacuously. The first assertion is the
        teeth.
        """
        paths = create_app().openapi()["paths"]
        writable = {
            f"{method.upper()} {path}"
            for path, operations in paths.items()
            for method in operations
            if method.upper() in {"POST", "PUT", "PATCH", "DELETE"}
        }
        assert writable, "schema scan found no writable routes; the check is not looking at the app"
        assert {path for path in writable if "relationship" in path.lower()} == set()


class TestInvariant6DroppingProjectionsLosesNothing:
    """Fails as: state was hiding in a cache."""

    def test_a_rebuild_after_dropping_everything_restores_the_projection(self, world, conn):
        world.confirmed_relationship()
        dump_graph(world.graph, conn)
        original = world.build()
        write_projection(original, conn)

        drop_projection(conn)
        assert read_latest_projection(conn) is None

        rebuilt = world.build()
        assert rebuilt.content_hash == original.content_hash
        assert rebuilt.edges == original.edges

    def test_dropping_projections_does_not_touch_the_claims_behind_them(self, world, conn):
        """Claims are authoritative and must survive the drop.

        If they did not, the rebuild above would be restoring from nothing and
        the invariant would be passing vacuously.
        """
        world.confirmed_relationship()
        dump_graph(world.graph, conn)
        before = len(world.graph.claims())
        drop_projection(conn)
        assert len(world.graph.claims()) == before
        assert len(world.build().edges) == 1


class TestInvariant7StalenessIsVisible:
    """Fails as: staleness is invisible."""

    def test_every_build_records_the_builder_version(self, world):
        assert world.build().builder_version == BUILDER_VERSION

    def test_every_build_records_the_watermark_of_what_it_consumed(self, world):
        latest = T0 + timedelta(days=9)
        world.confirm(world.claim("late", proposition=world.proposition(), asserted_at=latest))
        assert world.build().built_from == latest

    def test_a_build_over_nothing_declares_an_absent_watermark_rather_than_guessing(self):
        from nqfin.domain.graph import ProvenanceGraph
        from nqfin.relationships.projection import build_relationship_projection

        empty = build_relationship_projection(ProvenanceGraph(), resolutions={}, now=NOW)
        assert empty.built_from is None

    def test_the_watermark_moves_when_a_correction_lands(self, world):
        """A correction is an input. A watermark ignoring it would report a
        projection as current when the thing it must reflect arrived later."""
        claim_id = world.confirmed_relationship()
        before = world.build().built_from

        correction_time = T0 + timedelta(days=30)
        world.graph.transition_claim(claim_id, TruthStatus.UNRESOLVED, correction_time)
        after = world.build().built_from
        assert before is not None
        assert after == correction_time > before

    def test_both_survive_storage(self, world, conn):
        world.confirmed_relationship()
        dump_graph(world.graph, conn)
        build = world.build()
        write_projection(build, conn)

        restored = read_latest_projection(conn)
        assert restored is not None
        assert restored.builder_version == build.builder_version
        assert restored.built_from == build.built_from


class TestInvariant8TheContentHashIsStableForAGivenBuilderVersion:
    """Conditional on the builder version, and hashes content only.

    Fails as: either a hash that changes on every rebuild and gets deleted, or
    one forbidden from ever changing that blocks a legitimate fix.
    """

    def test_an_unchanged_graph_hashes_the_same(self, world):
        world.confirmed_relationship()
        assert world.build().content_hash == world.build().content_hash

    def test_build_metadata_is_excluded(self, world):
        """built_at and the watermark move on every run and must not be hashed."""
        world.confirmed_relationship()
        early = world.build(now=NOW)
        late = world.build(now=NOW + timedelta(days=200))
        assert early.built_at != late.built_at
        assert early.content_hash == late.content_hash

    def test_confidence_is_excluded_because_it_decays_against_the_wall_clock(self, world):
        """Including it would fail this invariant on a system working correctly."""
        world.confirmed_relationship()
        early = world.build(now=NOW)
        late = world.build(now=NOW + timedelta(days=200))
        assert early.edges[0].confidence != late.edges[0].confidence
        assert early.content_hash == late.content_hash

    def test_row_identity_is_excluded(self, world, conn):
        """Two stores of the same build mint different row ids and must still agree."""
        world.confirmed_relationship()
        dump_graph(world.graph, conn)
        build = world.build()
        first_id = write_projection(build, conn)
        second_id = write_projection(build, conn)
        assert first_id != second_id
        restored = read_latest_projection(conn)
        assert restored is not None
        assert restored.content_hash == build.content_hash

    def test_the_hash_moves_when_the_relationship_changes(self, world):
        """A hash nothing can move detects nothing."""
        world.confirmed_relationship()
        before = world.build().content_hash
        world.confirm(
            world.claim("loan", proposition=world.proposition(predicate=RelationshipType.LOANED_TO))
        )
        assert world.build().content_hash != before

    def test_the_hash_is_scoped_to_the_builder_version(self, world):
        """A builder fix *should* move the hash. Permanence would forbid the fix."""
        world.confirmed_relationship()
        edges = world.build().edges
        assert content_hash_of(edges, BUILDER_VERSION) != content_hash_of(
            edges, "relationship-projection/99"
        )


class TestTheInputAuthority:
    """The property the other eight were quietly assuming.

    Not an ADR-0016 invariant, but it belongs beside them: until M5.1.1-impl
    increment 6 every one of them held over edges whose *content* nothing
    verified.
    """

    def test_every_projected_field_traces_to_the_claim_revision_in_force(self, world):
        claim_id = world.confirmed_relationship()
        edge = world.build().edges[0]
        claim = world.graph.claim(claim_id)
        assert claim.proposition is not None
        assert edge.relationship is claim.proposition.predicate
        assert edge.valid_from == claim.proposition.valid_from
        assert edge.justifying_claim_ids == (claim_id,)

    def test_a_confirmed_claim_about_something_else_projects_nothing(self, world):
        """The laundering path, as an invariant rather than a regression test."""
        world.confirm(world.claim("Club renews stadium naming rights"))
        assert world.build().edges == ()

    def test_the_builder_never_reads_a_declaration(self):
        """Structural: the module no longer names the declaration type at all."""
        source = (SRC / "relationships" / "projection.py").read_text(encoding="utf-8")
        named = {
            node.id
            for node in ast.walk(ast.parse(source))
            if isinstance(node, ast.Name) and node.id == "RelationshipClaim"
        }
        assert not named, "the projection builder still references RelationshipClaim"

    def test_a_claim_with_no_proposition_adjudicates_exactly_as_before(self, world):
        """Zero is the normal case, not a degraded one."""
        claim = world.claim("medical scheduled Tuesday")
        confirmed = world.confirm(claim)
        assert isinstance(world.graph.claim(confirmed), Claim)
        assert world.graph.claim(confirmed).status is TruthStatus.CONFIRMED_FACT
        assert world.build().edges == ()


class TestNoIngestionPathIsEnforcedWhereverProjectionReads:
    """ADR-0018's medical guard, bound to the vocabulary rather than a carrier.

    This exists because the guard was lost once already. It sat in
    ``RelationshipClaim.__post_init__``, and when M5.1.1-impl increment 6 moved
    the projection's input authority from declarations to claim propositions the
    refusal did not move with it: a ``DIAGNOSED_WITH`` proposition constructed
    cleanly and projected an edge. Medical information about an identifiable
    person, published because a guard was attached to a type that got
    superseded.

    The lesson is in the shape of these tests. They assert the property over
    ``NO_INGESTION_PATH`` and over *whatever the builder currently reads*, so
    the next change of input authority fails here rather than quietly widening
    what the system will publish.
    """

    def test_no_blocked_type_can_be_put_on_a_proposition(self):
        from nqfin.domain.enums import NO_INGESTION_PATH
        from nqfin.domain.errors import RelationshipIngestionRefusedError
        from nqfin.domain.ids import MentionId
        from nqfin.domain.models import Proposition

        assert NO_INGESTION_PATH, "the block list is empty; this check guards nothing"
        for predicate in NO_INGESTION_PATH:
            with pytest.raises(RelationshipIngestionRefusedError, match="data-protection"):
                Proposition(
                    subject_mention_id=MentionId("men_a"),
                    predicate=predicate,
                    object_mention_id=MentionId("men_b"),
                )

    def test_no_blocked_type_can_reach_a_projected_edge(self, world):
        """The property that actually matters, stated over the output.

        Independent of which type carries the predicate: whatever the builder
        reads, an edge of a blocked type must not come out of it.
        """
        from nqfin.domain.enums import NO_INGESTION_PATH

        for _ in range(3):
            world.confirmed_relationship()
        projected = {edge.relationship for edge in world.build().edges}
        assert not (projected & NO_INGESTION_PATH)

    def test_a_blocked_type_is_still_part_of_the_published_vocabulary(self):
        """Modelled but unpopulated, which is the ADR-0018 position exactly.

        Removing it from the enum would be a different decision - one that says
        the relationship cannot exist rather than that we decline to record it -
        and it is not the decision that was taken.
        """
        from nqfin.domain.enums import NO_INGESTION_PATH

        assert RelationshipType.DIAGNOSED_WITH in RelationshipType
        assert RelationshipType.DIAGNOSED_WITH in NO_INGESTION_PATH


class TestDeclarationsAreRetired:
    """The declaration record is gone, not merely unread.

    Increment 6 stopped the builder reading declarations; this asserts there is
    nothing left to read. Kept beside the invariants because the guarantee it
    protects is the same one: relationship content comes from the claim, and a
    second carrier for that content is a second thing that can disagree with it.
    """

    def test_the_type_no_longer_exists(self):
        import nqfin.relationships.models as models

        assert not hasattr(models, "RelationshipClaim")
        assert not hasattr(models, "RelationshipClaimId")
        assert not hasattr(models, "new_relationship_claim_id")

    def test_no_persistence_method_can_create_a_declaration_row(self):
        import nqfin.persistence.relationship_store as store

        assert not hasattr(store, "dump_relationship_claims")
        assert not hasattr(store, "load_relationship_claims")

    def test_no_module_reads_or_writes_the_retired_table(self):
        """The live table is gone; only the archive definition remains.

        Asserted over the whole tree rather than the projection layer, because
        the failure being prevented is a new writer appearing anywhere.
        """
        users = {
            path.relative_to(SRC).as_posix()
            for path in _python_sources()
            if "relationship_claims_table" in path.read_text(encoding="utf-8")
        }
        assert users == set(), f"the retired declaration table is still referenced by {users}"

    def test_the_archive_is_defined_but_has_no_writer(self):
        """History is kept and inert. A writer would resurrect the carrier."""
        writers = {
            path.relative_to(SRC).as_posix()
            for path in _python_sources()
            if "relationship_claims_archive_table" in path.read_text(encoding="utf-8")
        }
        assert writers == {"persistence/tables.py"}

    def test_no_writable_route_accepts_declaration_data(self):
        paths = create_app().openapi()["paths"]
        writable = {
            f"{method.upper()} {path}"
            for path, operations in paths.items()
            for method in operations
            if method.upper() in {"POST", "PUT", "PATCH", "DELETE"}
        }
        assert writable, "schema scan found no writable routes; the check is not looking at the app"
        schema = str(create_app().openapi())
        assert "RelationshipClaim" not in schema
        assert not {p for p in writable if "declaration" in p.lower()}
