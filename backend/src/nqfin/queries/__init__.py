"""Read-only query families over the graph and its projections.

Nothing here writes. Every function takes a graph, or a graph and a projection,
and returns a result envelope; there is no path from this package to a mutation,
which is asserted rather than assumed
(``tests/invariants/test_queries_are_read_only.py``).

Named families rather than a generic filter endpoint, per ADR-0013. A query
language lets a caller construct a silently-wrong question; a named family with
explicit semantics does not. Adding a family is cheap and retracting a wrong
answer is not.
"""

from __future__ import annotations
