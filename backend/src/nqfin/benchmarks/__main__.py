"""``python -m nqfin.benchmarks`` — build the corpus, measure, write the report.

Deliberately a command rather than a test. A benchmark that runs in CI becomes a
flaky test on shared hardware, and one that gates a merge on a laptop number
teaches everyone to re-run it until it passes. The suite asserts the corpus is
*deterministic* and that the harness *works*; the numbers are produced on
demand, by someone who then records where they came from.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from collections.abc import Callable, Sequence
from dataclasses import asdict
from datetime import UTC, datetime
from functools import partial
from pathlib import Path
from typing import Any

from sqlalchemy import Engine, create_engine, event

from nqfin.benchmarks.corpus import CorpusSpec, batched, build
from nqfin.benchmarks.runner import describe, measure, render_markdown, table_sizes
from nqfin.persistence.repositories import (
    append_assertions,
    append_claim,
    append_claim_revision,
    append_evidence,
    append_mention,
    append_source,
    append_stub,
)
from nqfin.persistence.store import create_schema, load_graph


def _engine(path: Path) -> Engine:
    engine = create_engine(f"sqlite+pysqlite:///{path}")

    @event.listens_for(engine, "connect")
    def _pragmas(dbapi_connection: Any, _record: Any) -> None:
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    return engine


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="nqfin-benchmark")
    parser.add_argument(
        "--scale",
        type=float,
        default=1.0,
        help="Fraction of the full corpus. 1.0 is 100,000 claims.",
    )
    parser.add_argument("--seed", type=int, default=CorpusSpec().seed)
    parser.add_argument("--out", type=Path, default=Path("docs/performance/baseline.md"))
    parser.add_argument("--database", type=Path, default=Path("/tmp/nqfin-benchmark.db"))
    parser.add_argument("--json", action="store_true", help="Also emit machine-readable results.")
    args = parser.parse_args(argv)

    spec = CorpusSpec(seed=args.seed).scaled(args.scale)
    print(f"building corpus (scale {args.scale}, seed {args.seed}) …", file=sys.stderr)
    started = time.perf_counter()
    corpus = build(spec)
    build_seconds = time.perf_counter() - started
    print(f"  {corpus.counts()} in {build_seconds:.1f}s", file=sys.stderr)

    if args.database.exists():
        args.database.unlink()
    engine = _engine(args.database)
    create_schema(engine)

    measurements: list[Any] = []

    def load(name: str, items: Sequence[Any], writer: Any, chunk: int = 500) -> None:
        batches: list[Callable[[], object]] = []
        for group in batched(list(items), chunk):
            batches.append(partial(_write, engine, group, writer))
        measurements.append(measure(name, engine, batches))

    load("write sources", corpus.sources, append_source, chunk=100)
    load("write stubs", corpus.stubs, append_stub)
    load("write evidence", corpus.evidence, append_evidence, chunk=200)
    load("write mentions", corpus.mentions, lambda conn, m: append_mention(conn, m, at=_now()))
    load("write claims (with propositions)", corpus.claims, append_claim, chunk=200)
    load("write assertions", corpus.assertions, lambda conn, a: append_assertions(conn, [a]))

    corrections = corpus.corrections[: min(2000, len(corpus.corrections))]

    def correction(pair: tuple[Any, Any]) -> Callable[[], object]:
        def run() -> None:
            with engine.begin() as conn:
                append_claim_revision(conn, successor=pair[1], supersedes=pair[0].id, at=_now())

        return run

    measurements.append(
        measure(
            "claim transition (correction)",
            engine,
            [correction(pair) for pair in corrections],
        )
    )

    print("reconstructing state from storage …", file=sys.stderr)
    started = time.perf_counter()
    with engine.connect() as conn:
        graph = load_graph(conn)
    reconstruct_seconds = time.perf_counter() - started
    print(f"  {len(graph.claims()):,} claims in {reconstruct_seconds:.1f}s", file=sys.stderr)

    sizes = table_sizes(engine)
    environment = describe(
        "sqlite+pysqlite (file)",
        seed=args.seed,
        counts=corpus.counts(),
        concurrency=1,
        cache="cold (fresh database file per run)",
    )
    report = render_markdown(environment, measurements, sizes)
    report += (
        f"\n## Reconstruction\n\n"
        f"Startup rebuilt {len(graph.claims()):,} claims from storage in "
        f"{reconstruct_seconds:.1f}s. Corpus generation took {build_seconds:.1f}s and is not "
        f"part of any measurement above.\n"
    )
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(report, encoding="utf-8")
    print(f"wrote {args.out}", file=sys.stderr)

    if args.json:
        print(
            json.dumps(
                {
                    "environment": asdict(environment),
                    "measurements": [m.summary() for m in measurements],
                    "sizes": sizes,
                    "reconstruct_seconds": reconstruct_seconds,
                },
                indent=2,
                default=str,
            )
        )
    return 0


def _now() -> datetime:
    return datetime.now(UTC)


def _write(engine: Engine, group: Sequence[Any], writer: Any) -> None:
    with engine.begin() as conn:
        for item in group:
            writer(conn, item)


if __name__ == "__main__":  # pragma: no cover - entry point
    raise SystemExit(main())
