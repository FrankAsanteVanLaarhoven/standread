"""The end-to-end corpus, and what it exists to prove.

A browser journey against an empty graph proves that pages render, which is the
weakest thing worth knowing. These tests hold the fixture to the properties the
journeys depend on: that it is deterministic, that it cannot be run by accident,
that it survives a restart, and — the one that matters — that the internal and
customer surfaces diverge exactly where policy says and nowhere else.
"""

from __future__ import annotations

import json
import sqlite3

import pytest
from sqlalchemy import create_engine

from nqfin.api.customer_schemas import CustomerCoverage, CustomerSourceProfile
from nqfin.domain.enums import Stance
from nqfin.domain.ids import SourceId
from nqfin.persistence.store import load_graph
from nqfin.persistence.tables import metadata
from nqfin.queries import sources as sources_q
from tests.support.seed_intelligence import (
    ALLOW_ENV,
    AMBIGUOUS,
    AMBIGUOUS_VARIANT,
    FixtureRefusedError,
    build_graph,
    seed,
)

COVERAGE = CustomerCoverage(scope="test", known_gaps=())


@pytest.fixture(autouse=True)
def opted_in(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv(ALLOW_ENV, "1")


@pytest.fixture
def store(tmp_path):
    url = f"sqlite:///{tmp_path / 'seed.db'}"
    engine = create_engine(url)
    metadata.create_all(engine)
    return engine, tmp_path / "seed.db"


def counts(path) -> tuple[int, ...]:
    connection = sqlite3.connect(path)
    return connection.execute(
        "select (select count(*) from sources), (select count(*) from claims),"
        " (select count(*) from evidence), (select count(*) from assertions)"
    ).fetchone()


class TestItCannotRunByAccident:
    def test_seeding_is_refused_without_an_explicit_opt_in(
        self, store, monkeypatch: pytest.MonkeyPatch
    ):
        """The graph is append-only. A production store seeded with fictional
        football cannot be cleaned afterwards, only discarded — so the guard is
        a mechanism rather than a note in a docstring."""
        engine, _ = store
        monkeypatch.delenv(ALLOW_ENV, raising=False)

        with pytest.raises(FixtureRefusedError, match="refusing to seed"):
            seed(engine)

    def test_the_refusal_says_how_to_opt_in(self, store, monkeypatch: pytest.MonkeyPatch):
        engine, _ = store
        monkeypatch.setenv(ALLOW_ENV, "no")

        with pytest.raises(FixtureRefusedError, match=ALLOW_ENV):
            seed(engine)

    def test_nothing_is_written_when_the_guard_refuses(
        self, store, monkeypatch: pytest.MonkeyPatch
    ):
        engine, path = store
        monkeypatch.delenv(ALLOW_ENV, raising=False)

        with pytest.raises(FixtureRefusedError):
            seed(engine)

        assert counts(path) == (0, 0, 0, 0)


class TestDeterministicAndIdempotent:
    def test_two_builds_produce_the_same_identifiers(self):
        """A browser test addresses this corpus by URL. Generated identifiers
        would make every run a different graph."""
        first, corpus_a = build_graph()
        second, corpus_b = build_graph()

        assert sorted(map(str, first.sources)) == sorted(map(str, second.sources))
        assert sorted(str(c.id) for c in first.claims()) == sorted(
            str(c.id) for c in second.claims()
        )
        assert corpus_a == corpus_b

    def test_seeding_three_times_leaves_one_corpus(self, store):
        """`Evidence` and `Assertion` both default to a fresh id, so an earlier
        version appended a duplicate set on every run — re-runnable, but not
        idempotent, and the difference shows up as doubled lineage counts."""
        engine, path = store

        seed(engine)
        once = counts(path)
        seed(engine)
        seed(engine)

        assert counts(path) == once
        assert once == (3, 5, 6, 6)

    def test_the_corpus_holds_everything_the_journeys_need(self):
        graph, corpus = build_graph()

        assert corpus.ambiguous_name == AMBIGUOUS
        assert corpus.ambiguous_variant == AMBIGUOUS_VARIANT
        # Ordinary, derivative and protected: the three shapes a source page has
        # to be able to render.
        assert len(list(graph.sources)) == 3
        assert graph.superseded_by(corpus.superseded_claim_id) == corpus.superseding_claim_id

    def test_the_protected_source_both_supports_and_denies(self):
        """The corpus used to contain only supporting protected evidence, so
        the redaction the journeys exercised was only ever the supporting kind
        — and the contradictions route, which published its source identifier,
        was looked at by a browser test that had nothing to find.

        A fixture holding only the cases already handled cannot fail."""
        graph, corpus = build_graph()
        protected = SourceId(corpus.protected_source_id)

        stances = {
            assertion.stance
            for assertion in graph.assertions()
            if graph.evidence_index[assertion.evidence_id].source_id == protected
        }

        assert Stance.SUPPORTS in stances
        assert Stance.REFUTES in stances

    def test_the_graph_satisfies_its_own_invariants(self):
        """Built through `add_source`, `add_claim` and `supersede`, so a fixture
        cannot reach a state the application would refuse."""
        graph, _ = build_graph()

        graph.assert_invariants()


class TestItSurvivesARestart:
    def test_the_corpus_reconstructs_from_the_store(self, store):
        """`load_graph` is what the server runs on boot. Reconstructing here is
        the same operation, so a corpus that survives this survives a restart."""
        engine, _ = store
        seed(engine)

        with engine.connect() as conn:
            graph = load_graph(conn)

        assert len(list(graph.sources)) == 3
        graph.assert_invariants()

    def test_the_protection_flag_survives_the_round_trip(self, store):
        """The one field whose loss would be silent and catastrophic: an
        unprotected reload publishes a confidential identity to every surface."""
        engine, _ = store
        seed(engine)

        with engine.connect() as conn:
            graph = load_graph(conn)

        assert graph.sources[SourceId("src_seed_protected")].protected is True


class TestTheSurfacesDivergeOnlyWherePolicySays:
    def test_the_internal_surface_retains_the_identity(self):
        """The facade is a policy boundary, not data loss. If the identity were
        missing internally too, the redaction below would prove nothing."""
        graph, corpus = build_graph()

        source = graph.sources[SourceId(corpus.protected_source_id)]

        assert source.display_name == "Confidential contact at Northbridge"
        assert source.protected is True

    def test_the_customer_projection_withholds_it(self):
        graph, corpus = build_graph()
        profile = sources_q.source_profile(graph, SourceId(corpus.protected_source_id))

        out = CustomerSourceProfile.from_profile(profile, coverage=COVERAGE, warnings=())

        assert out.source_ref is None
        assert out.display_label == "Protected source"
        assert out.redacted is True
        assert out.redaction_reason == "PROTECTED_SOURCE"

    def test_neither_the_name_nor_the_identifier_survives_serialisation(self):
        """Nested serialisation is where redaction usually fails: a field is
        cleared at the top level and survives inside an explanation object."""
        graph, corpus = build_graph()
        profile = sources_q.source_profile(graph, SourceId(corpus.protected_source_id))

        payload = json.dumps(
            CustomerSourceProfile.from_profile(profile, coverage=COVERAGE, warnings=()).model_dump(
                mode="json"
            )
        )

        assert "Confidential contact" not in payload
        assert corpus.protected_source_id not in payload
        assert "Northbridge" not in payload

    def test_an_ordinary_source_is_not_redacted(self):
        """Otherwise the test above would pass for a build that redacted
        everything, which is not a policy boundary either."""
        graph, corpus = build_graph()
        profile = sources_q.source_profile(graph, SourceId(corpus.ordinary_source_id))

        out = CustomerSourceProfile.from_profile(profile, coverage=COVERAGE, warnings=())

        assert out.redacted is False
        assert out.source_ref == corpus.ordinary_source_id

    def test_two_claims_on_one_protected_source_share_no_handle(self):
        """Redaction undone by correlation is redaction undone. The corpus puts
        the same hidden source behind two claims precisely so this can be
        checked rather than assumed."""
        graph, corpus = build_graph()

        references = set()
        for _ in (corpus.protected_claim_id, corpus.corroborated_claim_id):
            profile = sources_q.source_profile(graph, SourceId(corpus.protected_source_id))
            out = CustomerSourceProfile.from_profile(profile, coverage=COVERAGE, warnings=())
            references.add(out.source_ref)

        assert references == {None}


class TestTheCorpusInventsNobody:
    def test_no_real_person_club_or_outlet_is_named(self):
        """A fixture is the likeliest place a real name gets typed in, and the
        graph is append-only — a name seeded once is a name kept."""
        graph, _ = build_graph()

        text = " ".join(
            [s.display_name for s in graph.sources.values()] + [c.statement for c in graph.claims()]
        )

        for real in (
            "Arsenal",
            "Chelsea",
            "Liverpool",
            "Real Madrid",
            "Premier League",
            "Guardian",
            "BBC",
            "Sky",
            "Haaland",
            "Messi",
        ):
            assert real not in text

    def test_the_ambiguous_pair_differs_only_by_a_diacritic(self):
        """The pair exists to keep a fixed defect fixed. An earlier resolver
        graded these as EXACT_CANONICAL and NORMALISED, so an ambiguity check
        keyed on the grade never fired and one of two different people would
        have been auto-selected."""
        assert AMBIGUOUS != AMBIGUOUS_VARIANT
        assert AMBIGUOUS.replace("i", "í") == AMBIGUOUS_VARIANT


class TestTheAmbiguousPairIsWhyTheFixtureExists:
    """The corpus carries a known-defect regression, not just sample data."""

    def test_neither_vale_is_auto_selectable(self):
        """An earlier resolver graded these `EXACT_CANONICAL` and `NORMALISED`,
        so an ambiguity check keyed on the grade never fired and one of two
        different people would have been opened on the member's behalf. The fix
        keyed collisions on the comparable form; this pair keeps it fixed."""
        from nqfin.entities.catalogue import search_catalogue
        from nqfin.queries import search as search_q
        from tests.support.seed_intelligence import build_registry

        result = search_q.entity_search(search_catalogue(build_registry()), AMBIGUOUS, limit=10)

        assert len(result.rows) == 2
        assert all(not row.auto_selectable for row in result.rows)
        assert {row.canonical_name for row in result.rows} == {AMBIGUOUS, AMBIGUOUS_VARIANT}

    def test_the_search_says_it_is_not_choosing(self):
        from nqfin.entities.catalogue import search_catalogue
        from nqfin.queries import search as search_q
        from tests.support.seed_intelligence import build_registry

        result = search_q.entity_search(search_catalogue(build_registry()), AMBIGUOUS, limit=10)

        assert any(
            "nothing here chooses between them" in w for w in search_q.search_warnings(result)
        )

    def test_an_unambiguous_name_is_still_answerable(self):
        """Otherwise the pair above would pass for a resolver that refused
        everything, which is not ambiguity detection."""
        from nqfin.entities.catalogue import search_catalogue
        from nqfin.queries import search as search_q
        from tests.support.seed_intelligence import UNAMBIGUOUS, build_registry

        result = search_q.entity_search(search_catalogue(build_registry()), UNAMBIGUOUS, limit=10)

        assert len(result.rows) == 1
        assert result.rows[0].auto_selectable is True
