"""Authorisation policy.

One table, graded by consequence rather than by HTTP verb. Grouping by verb
would put "attach a report to a claim" and "declare that claim a confirmed
fact" in the same bucket, when the first is routine ingestion and the second is
an editorial decision the organisation has to stand behind.

The gradient:

* **READ** — anything readable.
* **ASSERT** — add sources, evidence, claims, and attach evidence. What an
  ingestion adapter does continuously and unattended.
* **TRANSITION** — move a claim between low-consequence statuses.
* **EDITOR** — the four acts with real consequence: confirming a fact,
  declaring one false or manipulated, recording a retraction, and re-examining
  a dependency whose premise was corrected.

Re-examination is on that list because it is the only way a claim escapes the
suspicion raised by a corrected premise (ADR-0005). If ingestion could clear
it, correction propagation would be defeated by the component least able to
judge whether the premise still holds.
"""

from __future__ import annotations

from collections.abc import Mapping
from enum import StrEnum, unique
from types import MappingProxyType

from nqfin.auth.principal import Principal
from nqfin.auth.scopes import Scope
from nqfin.domain.enums import TruthStatus
from nqfin.domain.errors import NQFinError


class AuthorizationError(NQFinError):
    """Raised when an authenticated caller lacks the scopes for an operation."""

    def __init__(self, message: str, missing: frozenset[Scope] = frozenset()) -> None:
        super().__init__(message)
        self.missing = missing
        self.reasons: tuple[str, ...] = tuple(
            f"requires scope '{scope.value}'" for scope in sorted(missing)
        )


@unique
class Operation(StrEnum):
    """Every operation the API exposes, named by what it does."""

    READ = "read"
    CREATE_SOURCE = "create_source"
    CREATE_EVIDENCE = "create_evidence"
    CREATE_CLAIM = "create_claim"
    ADD_ASSERTION = "add_assertion"
    ADD_DEPENDENCY = "add_dependency"
    TRANSITION_CLAIM = "transition_claim"
    RETRACT_EVIDENCE = "retract_evidence"
    REEXAMINE_DEPENDENCY = "reexamine_dependency"
    RESOLVE_ENTITY = "resolve_entity"
    MERGE_ENTITIES = "merge_entities"
    OBSERVE_MENTION = "observe_mention"
    """Recording that a source used a name, deciding nothing about who it is.

    Separate from RESOLVE_ENTITY on purpose, even though both sit at ASSERT
    today. They are different acts — one records evidence, the other reaches a
    conclusion about a real person — and an audit log that called them the same
    thing could not answer "did this credential ever decide an identity"."""

    INGEST_STRUCTURED_CLAIM = "ingest_structured_claim"
    """Creating a claim that carries a structured proposition.

    Named apart from CREATE_CLAIM because the consequence differs: an ordinary
    claim is a sentence, and this one is a sentence plus a machine-readable
    assertion that two named parties stand in a typed relationship. Both are
    ASSERT-scoped, and only one of them can end up as an edge."""

    REBUILD_PROJECTION = "rebuild_projection"
    """Recomputing the relationship projection everything downstream reads.

    Editorial, not routine. A rebuild is what makes an adjudication visible as a
    published relationship, so it is the moment an identity decision becomes an
    assertion about real people — and it changes what every reader sees at
    once."""
    MANAGE_CREDENTIALS = "manage_credentials"
    BOOTSTRAP_ADMIN = "bootstrap_admin"
    """Creating the first administrator on a fresh deployment.

    Never reachable over HTTP - there is no credential to present when the first
    one does not exist yet - but named so the act is queryable in the audit log
    like any other. An unnamed bootstrap would be the one privileged operation
    with no vocabulary of its own."""


_BASE_REQUIREMENTS: Mapping[Operation, frozenset[Scope]] = MappingProxyType(
    {
        Operation.READ: frozenset({Scope.READ}),
        Operation.CREATE_SOURCE: frozenset({Scope.ASSERT}),
        Operation.CREATE_EVIDENCE: frozenset({Scope.ASSERT}),
        Operation.CREATE_CLAIM: frozenset({Scope.ASSERT}),
        Operation.ADD_ASSERTION: frozenset({Scope.ASSERT}),
        Operation.ADD_DEPENDENCY: frozenset({Scope.ASSERT}),
        Operation.TRANSITION_CLAIM: frozenset({Scope.TRANSITION}),
        Operation.RETRACT_EVIDENCE: frozenset({Scope.EDITOR}),
        Operation.REEXAMINE_DEPENDENCY: frozenset({Scope.EDITOR}),
        Operation.RESOLVE_ENTITY: frozenset({Scope.ASSERT}),
        # Merging and splitting identities decides which real person a
        # published claim is about. Editorial, always.
        Operation.MERGE_ENTITIES: frozenset({Scope.EDITOR}),
        # What an ingestion adapter does continuously and unattended. Neither
        # can decide an identity or confirm a fact.
        Operation.OBSERVE_MENTION: frozenset({Scope.ASSERT}),
        Operation.INGEST_STRUCTURED_CLAIM: frozenset({Scope.ASSERT}),
        # A rebuild publishes every adjudication made since the last one.
        Operation.REBUILD_PROJECTION: frozenset({Scope.EDITOR}),
        Operation.MANAGE_CREDENTIALS: frozenset({Scope.ADMIN}),
        Operation.BOOTSTRAP_ADMIN: frozenset({Scope.ADMIN}),
    }
)

#: Target statuses that require editorial authority regardless of the caller's
#: TRANSITION scope. Confirming a fact and declaring one false are the two
#: assertions the organisation is most exposed on.
EDITORIAL_STATUSES: frozenset[TruthStatus] = frozenset(
    {TruthStatus.CONFIRMED_FACT, TruthStatus.FALSE_OR_MANIPULATED}
)


def required_scopes(
    operation: Operation, target_status: TruthStatus | None = None
) -> frozenset[Scope]:
    """Scopes required for an operation, graded by target status where relevant."""
    required = _BASE_REQUIREMENTS[operation]
    if operation is Operation.TRANSITION_CLAIM and target_status in EDITORIAL_STATUSES:
        return required | {Scope.EDITOR}
    return required


def authorize(
    principal: Principal,
    operation: Operation,
    target_status: TruthStatus | None = None,
) -> None:
    """Raise unless ``principal`` may perform ``operation``.

    Raises:
        AuthorizationError: carrying the precise scopes that are missing, so a
            403 can say what would be needed instead of only that it was denied.
    """
    required = required_scopes(operation, target_status)
    missing = principal.missing(required)
    if missing:
        detail = operation.value
        if target_status is not None:
            detail = f"{detail} -> {target_status.value}"
        raise AuthorizationError(f"not permitted: {detail}", missing)
