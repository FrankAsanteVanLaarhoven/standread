"""Measure the write and read paths, and record what the numbers are of.

A latency figure with no environment attached is not a measurement, it is a
number. Every report here carries the commit, the backend, the seed, the machine
and the cache state, because the only useful comparison is between two runs that
differ in one of those.

**This is a bottleneck-finding exercise, not a production SLA.** A laptop with a
file-backed SQLite database is not the deployment, and the absolute numbers
should never be quoted as capacity. What transfers between environments is the
*shape*: which operations are constant, which grow with the corpus, and which
grow faster than it.

Percentiles rather than means. A mean hides the tail, and the tail is where a
read family that walks a supersession chain or a derivation closure shows up.
"""

from __future__ import annotations

import gc
import platform
import statistics
import subprocess
import time
import tracemalloc
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from dataclasses import asdict, dataclass, field
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import Engine, event, func, select
from sqlalchemy.engine import Connection

from nqfin.persistence.tables import metadata


@dataclass(frozen=True, slots=True)
class Environment:
    """What the numbers are of. Recorded, never assumed."""

    commit: str
    dirty: bool
    """Whether the tree had uncommitted changes. A benchmark run against a dirty
    tree cannot be reproduced from the commit alone, and saying so is cheaper
    than discovering it when the numbers are questioned."""

    python: str
    platform: str
    processor: str
    backend: str
    corpus_seed: int
    corpus_counts: dict[str, int]
    concurrency: int
    cache: str
    recorded_at: str


def describe(
    backend: str, *, seed: int, counts: dict[str, int], concurrency: int, cache: str
) -> Environment:
    try:
        commit = subprocess.run(
            ["git", "rev-parse", "HEAD"], capture_output=True, text=True, check=True
        ).stdout.strip()
        dirty = bool(
            subprocess.run(
                ["git", "status", "--porcelain"], capture_output=True, text=True, check=True
            ).stdout.strip()
        )
    except (subprocess.CalledProcessError, FileNotFoundError):  # pragma: no cover - no git
        commit, dirty = "unknown", True
    return Environment(
        commit=commit,
        dirty=dirty,
        python=platform.python_version(),
        platform=f"{platform.system()} {platform.release()} {platform.machine()}",
        processor=platform.processor() or "unknown",
        backend=backend,
        corpus_seed=seed,
        corpus_counts=counts,
        concurrency=concurrency,
        cache=cache,
        recorded_at=datetime.now(UTC).isoformat(),
    )


@dataclass
class Measurement:
    """One operation, timed repeatedly, with the storage work it caused."""

    name: str
    samples: list[float] = field(default_factory=list)
    rows_read: int = 0
    rows_written: int = 0
    transaction_seconds: float = 0.0
    peak_memory_bytes: int = 0

    def record(self, seconds: float) -> None:
        self.samples.append(seconds)

    def _percentile(self, fraction: float) -> float:
        if not self.samples:
            return 0.0
        ordered = sorted(self.samples)
        index = min(len(ordered) - 1, int(fraction * len(ordered)))
        return ordered[index]

    def summary(self) -> dict[str, Any]:
        total = sum(self.samples)
        return {
            "operation": self.name,
            "n": len(self.samples),
            "median_ms": round(statistics.median(self.samples) * 1000, 3) if self.samples else 0.0,
            "p95_ms": round(self._percentile(0.95) * 1000, 3),
            "p99_ms": round(self._percentile(0.99) * 1000, 3),
            "throughput_per_s": round(len(self.samples) / total, 1) if total else 0.0,
            "rows_read": self.rows_read,
            "rows_written": self.rows_written,
            "transaction_seconds": round(self.transaction_seconds, 3),
            "peak_memory_mb": round(self.peak_memory_bytes / 1_048_576, 1),
        }


class RowCounter:
    """Counts statements and rows a block of work caused.

    Attached to the engine rather than inferred from the corpus, because the
    interesting number is what the code actually asked the database to do — and
    the whole point of M6.3.1 was that the previous implementation asked for far
    more than the act required.
    """

    def __init__(self, engine: Engine) -> None:
        self.engine = engine
        self.reads = 0
        self.writes = 0
        self._hook: Callable[..., None] | None = None

    def __enter__(self) -> RowCounter:
        def before(_conn: Connection, _cursor: Any, statement: str, *_rest: Any) -> None:
            head = statement.lstrip()[:6].upper()
            if head.startswith("SELECT"):
                self.reads += 1
            elif head.startswith(("INSERT", "UPDATE", "DELETE")):
                self.writes += 1

        self._hook = before
        event.listen(self.engine, "before_cursor_execute", before)
        return self

    def __exit__(self, *_exc: object) -> None:
        if self._hook is not None:
            event.remove(self.engine, "before_cursor_execute", self._hook)
            self._hook = None


@contextmanager
def timed(measurement: Measurement) -> Iterator[None]:
    start = time.perf_counter()
    try:
        yield
    finally:
        measurement.record(time.perf_counter() - start)


def measure(
    name: str,
    engine: Engine,
    operations: list[Callable[[], object]],
    *,
    track_memory: bool = False,
) -> Measurement:
    """Time each operation, counting the statements it caused.

    Garbage collection is disabled during the run and forced before it. A
    collection landing inside one sample inflates a percentile by an amount that
    has nothing to do with the code under test, and the tail is the part of this
    report that matters.
    """
    result = Measurement(name=name)
    gc.collect()
    gc.disable()
    if track_memory:
        tracemalloc.start()
    try:
        with RowCounter(engine) as counter:
            wall = time.perf_counter()
            for operation in operations:
                with timed(result):
                    operation()
            result.transaction_seconds = time.perf_counter() - wall
        result.rows_read = counter.reads
        result.rows_written = counter.writes
        if track_memory:
            _, peak = tracemalloc.get_traced_memory()
            result.peak_memory_bytes = peak
    finally:
        if track_memory:
            tracemalloc.stop()
        gc.enable()
    return result


def table_sizes(engine: Engine) -> dict[str, int]:
    """Row counts per table, for the report's provenance section."""
    sizes: dict[str, int] = {}
    with engine.connect() as conn:
        for table in metadata.sorted_tables:
            sizes[table.name] = int(
                conn.execute(select(func.count()).select_from(table)).scalar_one()
            )
    return {name: count for name, count in sizes.items() if count}


def render_markdown(
    environment: Environment, measurements: list[Measurement], sizes: dict[str, int]
) -> str:
    """A report a reader can act on, not a wall of numbers."""
    lines = [
        "# Performance baseline",
        "",
        "**Not an SLA.** A laptop with a file-backed SQLite database is not the",
        "deployment. What transfers is the shape — which operations are constant,",
        "which grow with the corpus, and which grow faster than it.",
        "",
        "## Environment",
        "",
        "| Field | Value |",
        "| --- | --- |",
    ]
    for key, value in asdict(environment).items():
        if key == "corpus_counts":
            continue
        lines.append(f"| {key} | `{value}` |")
    lines += [
        "",
        "## Corpus",
        "",
        "| Table | Rows |",
        "| --- | --- |",
    ]
    for name, count in sorted(sizes.items()):
        lines.append(f"| `{name}` | {count:,} |")
    lines += [
        "",
        "## Measurements",
        "",
        "| Operation | n | median ms | P95 ms | P99 ms | ops/s | SQL reads | SQL writes |",
        "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    ]
    for measurement in measurements:
        row = measurement.summary()
        lines.append(
            f"| {row['operation']} | {row['n']} | {row['median_ms']} | {row['p95_ms']} | "
            f"{row['p99_ms']} | {row['throughput_per_s']} | {row['rows_read']} | "
            f"{row['rows_written']} |"
        )
    return "\n".join(lines) + "\n"


__all__ = [
    "Environment",
    "Measurement",
    "RowCounter",
    "describe",
    "measure",
    "render_markdown",
    "table_sizes",
    "timed",
]
