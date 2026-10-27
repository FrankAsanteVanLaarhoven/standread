"""The corpus must be reproducible, and it must contain nothing real.

The benchmark itself is not a test — a laptop number that gates a merge teaches
everyone to re-run it until it passes, and on shared CI hardware it is flaky by
construction. What *is* asserted here is that the harness works and that the
corpus is what it claims to be: same seed, same bytes, and no real person.
"""

from __future__ import annotations

import pytest

from nqfin.benchmarks.corpus import CorpusSpec, batched, build

TINY = CorpusSpec().scaled(0.002)


class TestDeterminism:
    def test_the_same_seed_produces_the_same_corpus(self):
        """A corpus that differed run to run would make every measurement a
        measurement of the corpus."""
        first, second = build(TINY), build(TINY)

        assert [c.statement for c in first.claims] == [c.statement for c in second.claims]
        assert [e.summary for e in first.evidence] == [e.summary for e in second.evidence]
        assert [m.name for m in first.mentions] == [m.name for m in second.mentions]

    def test_a_different_seed_produces_different_content(self):
        """Teeth. A generator ignoring its seed would pass the check above."""
        other = CorpusSpec(
            claims=TINY.claims,
            evidence=TINY.evidence,
            entities=TINY.entities,
            mentions=TINY.mentions,
            resolutions=TINY.resolutions,
            relationships=TINY.relationships,
            stubs=TINY.stubs,
            sources=TINY.sources,
            seed=TINY.seed + 1,
        )

        assert [c.statement for c in build(TINY).claims] != [
            c.statement for c in build(other).claims
        ]

    def test_scaling_preserves_the_seed_and_the_shape(self):
        smaller = CorpusSpec().scaled(0.001)

        assert smaller.seed == CorpusSpec().seed
        assert smaller.derivative_fraction == CorpusSpec().derivative_fraction
        assert smaller.claims < CorpusSpec().claims


class TestItContainsNothingReal:
    """A performance corpus gets copied into issues, screenshots and shared
    databases. A realistic-looking claim about a real footballer that nobody
    adjudicated is exactly the artefact this platform exists to prevent."""

    #: Names that must never appear. Not exhaustive and not meant to be — this
    #: is a smoke check on the generator's vocabulary, and the real guarantee is
    #: that the vocabulary is invented rather than sampled.
    REAL_WORLD = (
        "Arsenal",
        "Liverpool",
        "Rashford",
        "Osimhen",
        "Premier League",
        "Sky Sports",
        "The Athletic",
    )

    @pytest.mark.parametrize("name", REAL_WORLD)
    def test_no_real_club_person_or_outlet_appears(self, name):
        corpus = build(TINY)
        rendered = " ".join(
            [c.statement for c in corpus.claims]
            + [e.summary for e in corpus.evidence]
            + [s.display_name for s in corpus.sources]
            + [m.name for m in corpus.mentions]
        )

        assert name.lower() not in rendered.lower()

    def test_cited_references_point_nowhere_resolvable(self):
        """`example.invalid` is reserved and cannot resolve, so a stub in this
        corpus cannot become a request to somebody's server."""
        for stub in build(TINY).stubs:
            assert "example.invalid" in stub.external_reference


class TestItHasTheShapeThatCostsSomething:
    """Uniform random claims would measure nothing useful. These assert the
    distributions that make the read families expensive are actually present."""

    def test_evidence_derives_from_other_evidence(self):
        corpus = build(TINY)
        derived = [e for e in corpus.evidence if e.derived_from]

        assert derived, "no derivation chains; corroboration would never collapse"

    def test_some_evidence_cites_only_something_unreachable(self):
        corpus = build(TINY)

        assert [e for e in corpus.evidence if e.cites_stubs]

    def test_some_claims_carry_propositions_and_most_do_not(self):
        corpus = build(TINY)
        with_proposition = [c for c in corpus.claims if c.proposition is not None]

        assert with_proposition, "nothing for the projection builder to do"
        assert len(with_proposition) < len(corpus.claims), "every claim is a relationship claim"

    def test_some_claims_are_corrected(self):
        assert build(TINY).corrections

    def test_support_is_uneven(self):
        """Most claims have one source and a few have many. A uniform corpus
        would hide the tail, and the tail is where the walks cost."""
        corpus = build(TINY)
        per_claim: dict[str, int] = {}
        for assertion in corpus.assertions:
            per_claim[assertion.claim_id] = per_claim.get(assertion.claim_id, 0) + 1

        assert max(per_claim.values()) > min(per_claim.values())


class TestTheHarness:
    def test_batching_covers_every_item_exactly_once(self):
        items = list(range(17))

        batches = list(batched(items, 5))

        assert [len(b) for b in batches] == [5, 5, 5, 2]
        assert [x for b in batches for x in b] == items

    def test_a_measurement_reports_percentiles_and_statement_counts(self, tmp_path):
        from sqlalchemy import create_engine

        from nqfin.benchmarks.runner import measure, table_sizes
        from nqfin.persistence.repositories import append_source
        from nqfin.persistence.store import create_schema

        engine = create_engine(f"sqlite+pysqlite:///{tmp_path / 'bench.db'}")
        create_schema(engine)
        corpus = build(TINY)

        def write(source):
            def run():
                with engine.begin() as conn:
                    append_source(conn, source)

            return run

        result = measure("sources", engine, [write(s) for s in corpus.sources])

        summary = result.summary()
        assert summary["n"] == len(corpus.sources)
        assert summary["p99_ms"] >= summary["median_ms"]
        assert summary["rows_written"] >= len(corpus.sources)
        assert table_sizes(engine)["sources"] == len(corpus.sources)
        engine.dispose()

    def test_the_command_produces_a_report_a_reader_can_act_on(self, tmp_path):
        """Runs the actual entry point, at a size a test suite can afford.

        A harness that is only ever exercised through its library functions can
        still be broken end to end, and the entry point is what an operator
        types.
        """
        from nqfin.benchmarks.__main__ import main

        report = tmp_path / "baseline.md"
        code = main(
            [
                "--scale",
                "0.002",
                "--out",
                str(report),
                "--database",
                str(tmp_path / "bench.db"),
            ]
        )

        assert code == 0
        text = report.read_text(encoding="utf-8")
        # The three things that make a number a measurement rather than a
        # number: what it ran on, what it ran against, and what it measured.
        assert "Not an SLA" in text
        assert "| commit |" in text
        assert "| backend |" in text
        assert "| corpus_seed |" in text
        assert "claim transition (correction)" in text
        assert "Reconstruction" in text

    def test_the_command_emits_machine_readable_results_on_request(self, tmp_path, capsys):
        import json

        from nqfin.benchmarks.__main__ import main

        main(
            [
                "--scale",
                "0.002",
                "--json",
                "--out",
                str(tmp_path / "baseline.md"),
                "--database",
                str(tmp_path / "bench.db"),
            ]
        )

        payload = json.loads(capsys.readouterr().out)
        assert payload["environment"]["corpus_seed"]
        assert payload["measurements"]
        assert payload["reconstruct_seconds"] >= 0

    def test_the_environment_records_what_the_numbers_are_of(self):
        """A latency figure with no environment attached is a number, not a
        measurement."""
        from nqfin.benchmarks.runner import describe

        environment = describe("sqlite", seed=1, counts={"claims": 1}, concurrency=1, cache="cold")

        assert environment.commit
        assert environment.python
        assert environment.platform
        assert environment.backend == "sqlite"
        assert environment.recorded_at
