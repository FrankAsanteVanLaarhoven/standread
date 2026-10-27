"""The authenticated caller.

A `Principal` is what every write in NQ-FIN is attributed to. It carries an
`actor_id` that goes into the audit log and onto assertions, so "who asserted
this" is answerable for every node in the graph rather than for the subset
someone remembered to annotate.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import StrEnum, unique

from nqfin.auth.scopes import Role, Scope, scopes_for
from nqfin.domain.ids import PrincipalId


@unique
class PrincipalKind(StrEnum):
    SERVICE = "service"
    """An ingestion adapter or other machine caller, authenticated by API key."""

    HUMAN = "human"
    """A person, authenticated by an OIDC token from the newsroom's provider."""


@dataclass(frozen=True, slots=True)
class Principal:
    """An authenticated caller and what it is permitted to do."""

    actor_id: PrincipalId
    kind: PrincipalKind
    display_name: str
    roles: frozenset[Role]
    credential_id: str
    """Key id for a service, subject claim for a human. Recorded in the audit
    log so a specific credential can be traced and revoked after an incident,
    rather than only the identity behind it."""

    @property
    def scopes(self) -> frozenset[Scope]:
        return scopes_for(self.roles)

    def has(self, scope: Scope) -> bool:
        return scope in self.scopes

    def has_all(self, required: frozenset[Scope]) -> bool:
        return required <= self.scopes

    def missing(self, required: frozenset[Scope]) -> frozenset[Scope]:
        """Scopes the caller lacks. Used to explain a refusal precisely."""
        return frozenset(required - self.scopes)
