"""Scopes and roles.

Scopes are the unit of authorisation; roles are a naming convenience over sets
of scopes. Policy is always expressed in scopes, never in roles, so that adding
a role can never quietly widen what an existing endpoint permits.

The split that matters is between attaching evidence and changing what a claim
*means*. An ingestion adapter needs to add evidence continuously and
unattended; it must never be able to promote a claim to CONFIRMED_FACT. A
compromised ingestion key should be able to create noise, not manufacture
confirmed facts.
"""

from __future__ import annotations

from collections.abc import Mapping
from enum import StrEnum, unique
from types import MappingProxyType


@unique
class Scope(StrEnum):
    """Atomic permissions. Policy is expressed in these."""

    READ = "read"
    """Read claims, evidence, sources and provenance."""

    ASSERT = "assert"
    """Create sources, evidence and claims, and attach evidence to claims.
    Deliberately does not include changing a claim's status."""

    TRANSITION = "transition"
    """Move a claim between low-risk statuses."""

    EDITOR = "editor"
    """Acts with editorial consequence: confirming a fact, declaring one false,
    recording a retraction, and re-examining a corrected dependency."""

    ADMIN = "admin"
    """Issue and revoke credentials. Never implies editorial authority - an
    administrator can grant themselves EDITOR, and that grant is auditable,
    which is the point."""


@unique
class Role(StrEnum):
    """Named scope bundles, for issuing credentials."""

    READER = "reader"
    INGESTOR = "ingestor"
    REPORTER = "reporter"
    EDITOR = "editor"
    ADMIN = "admin"


ROLE_SCOPES: Mapping[Role, frozenset[Scope]] = MappingProxyType(
    {
        Role.READER: frozenset({Scope.READ}),
        # The role ingestion adapters run as. Read and assert only: it can pour
        # evidence into the graph all day and never confirm anything.
        Role.INGESTOR: frozenset({Scope.READ, Scope.ASSERT}),
        Role.REPORTER: frozenset({Scope.READ, Scope.ASSERT, Scope.TRANSITION}),
        Role.EDITOR: frozenset({Scope.READ, Scope.ASSERT, Scope.TRANSITION, Scope.EDITOR}),
        # Administration is credential management, not editorial authority.
        Role.ADMIN: frozenset({Scope.READ, Scope.ADMIN}),
    }
)


def scopes_for(roles: frozenset[Role]) -> frozenset[Scope]:
    """Union of the scopes granted by a set of roles."""
    granted: set[Scope] = set()
    for role in roles:
        granted |= ROLE_SCOPES[role]
    return frozenset(granted)


def parse_roles(values: object) -> frozenset[Role]:
    """Parse roles from an untrusted claim value.

    Unknown roles are **ignored rather than rejected**: an identity provider
    carrying roles for several applications should not fail authentication here
    just because it also names roles that mean nothing to NQ-FIN. Ignoring is
    safe because an unrecognised role grants no scopes; the failure mode is a
    principal with fewer permissions than expected, never more.
    """
    if not isinstance(values, list | tuple | set | frozenset):
        return frozenset()
    roles: set[Role] = set()
    for value in values:
        if not isinstance(value, str):
            continue
        try:
            roles.add(Role(value.strip().lower()))
        except ValueError:
            continue
    return frozenset(roles)
