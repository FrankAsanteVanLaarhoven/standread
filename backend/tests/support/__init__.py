"""Fixtures for verification, deliberately outside the shipped package.

`src/nqfin/` is what gets installed. Nothing here is, so a deployment cannot
import this code even by mistake — which is a stronger guarantee than a runtime
guard, and the reason the corpus lives here rather than in `src`.

It also keeps a full-state `dump_graph` out of the shipped tree, which
`tests/invariants/test_write_boundary.py` requires: a request that scans every
table makes the cost of one write grow with the size of the graph, and that
invariant is easier to hold when the only callers are outside the package.
"""
