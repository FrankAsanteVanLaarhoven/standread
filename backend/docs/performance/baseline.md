# Performance baseline

**Not an SLA.** A laptop with a file-backed SQLite database is not the
deployment. What transfers is the shape — which operations are constant,
which grow with the corpus, and which grow faster than it.

## Environment

| Field | Value |
| --- | --- |
| commit | `bf0dfc894919798620bfeb0ce603d72af344c2f2` |
| dirty | `True` |
| python | `3.11.4` |
| platform | `Darwin 25.3.0 arm64` |
| processor | `arm` |
| backend | `sqlite+pysqlite (file)` |
| corpus_seed | `20260804` |
| concurrency | `1` |
| cache | `cold (fresh database file per run)` |
| recorded_at | `2026-08-04T04:24:21.521965+00:00` |

## Corpus

| Table | Rows |
| --- | --- |
| `assertions` | 160,419 |
| `claim_propositions` | 10,798 |
| `claims` | 102,000 |
| `entity_mentions` | 100,000 |
| `evidence` | 250,000 |
| `evidence_derivation` | 87,707 |
| `evidence_stub_citations` | 8,102 |
| `provenance_stubs` | 10,000 |
| `sources` | 400 |
| `supersessions` | 2,000 |

## Measurements

| Operation | n | median ms | P95 ms | P99 ms | ops/s | SQL reads | SQL writes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| write sources | 4 | 3.223 | 4.142 | 4.142 | 295.0 | 0 | 400 |
| write stubs | 20 | 13.225 | 14.163 | 14.163 | 76.1 | 0 | 10000 |
| write evidence | 1250 | 18.238 | 22.606 | 29.265 | 56.3 | 0 | 345809 |
| write mentions | 200 | 32.724 | 40.83 | 43.359 | 32.4 | 0 | 100000 |
| write claims (with propositions) | 500 | 11.738 | 14.865 | 17.258 | 87.9 | 0 | 110000 |
| write assertions | 321 | 26.148 | 35.751 | 48.272 | 38.4 | 0 | 160419 |
| claim transition (correction) | 2000 | 0.507 | 1.967 | 3.625 | 1425.2 | 0 | 4798 |

## Reconstruction

Startup rebuilt 102,000 claims from storage in **11.1s**. Corpus generation took
6.0s and is not part of any measurement above.

## How to read the write rows

The bulk loads are **batched** — 100 to 500 rows per transaction — so their
figures are per *transaction*, not per row. `write evidence` at 18 ms median is
200 rows, about 0.09 ms each. They are here to build the corpus and to show that
batching works, not as a per-request number.

**`claim transition (correction)` is the row that matters.** It is one
transaction per operation, exactly what a request does: 0.5 ms median, 3.6 ms at
P99, 1,425/s, and 4,798 statements for 2,000 corrections — a claim row plus a
supersession row each. That cost is constant in the size of the graph, which is
the property M6.3.1 existed to obtain.

## What the retired implementation cost

M6.3 persisted by syncing the whole in-memory state after each request. Measured
against this corpus, with **every row already present so the sync writes
nothing**:

| Path | Per write, at 102,000 claims |
| --- | --- |
| `dump_graph` alone | **411–415 ms** |
| `dump_graph` + `dump_registry` + `dump_audit` | **476–482 ms** |
| Incremental correction (this build) | **0.5 ms** median, 3.6 ms P99 |

Roughly **a thousandfold** on the same operation, and the shapes differ more
than the numbers do: the old cost grows with the graph and the new one does not.
A deployment on the old path would have spent about half a second of database
work per request before doing anything, and that half-second would keep growing.

This is the concrete answer to the question M6.3.1 was created to ask.

## The bottleneck this identifies

**Startup reconstruction, at 11.1s for 102,000 claims.** It is the only measured
figure that grows with the corpus, and it grows roughly linearly — a million
claims implies something near two minutes before a process serves its first
request. That is tolerable for a nightly deploy and not tolerable for autoscaling
or for crash recovery under load.

Three directions, none of them started and none of them urgent yet:

* **Lazy or partial reconstruction** — load what a request touches rather than
  the whole graph. Changes what "the in-memory graph" means and needs its own
  decision.
* **A snapshot** — periodically materialise the reconstructed state so startup
  replays a shorter log. Introduces a second representation that can disagree
  with storage, which is exactly the class of bug this architecture avoids
  elsewhere.
* **Accept it and cap deployment size** — honest, and the right answer until
  somebody has a real corpus.

The next engineering gate should be a decision between those, taken with a
production census rather than with this corpus.

## What this does not establish

Nothing about production scalability. One process, one thread, one laptop, one
SQLite file. No concurrent load, no network, no replication, no contention, no
other backend. Concurrency behaviour is proved for *correctness* in
`tests/integration/test_concurrency_and_pruning.py` and has not been measured
for throughput.

Reproduce with:

```bash
python -m nqfin.benchmarks --scale 1.0 --seed 20260804
```

Same seed, same corpus, byte for byte.
