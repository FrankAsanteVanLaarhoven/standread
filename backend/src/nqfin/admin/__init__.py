"""Operator commands. Not reachable over HTTP.

Bootstrap creates the first administrator, which by definition cannot be
authenticated by an API that has no credentials yet. It is therefore a local
command against the configured store rather than a route, and there is
deliberately no HTTP path to it: an endpoint that mints an administrator without
a credential is an endpoint that mints an administrator for anyone who reaches
it.
"""

from __future__ import annotations
