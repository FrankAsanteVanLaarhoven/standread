"""Domain-level exceptions.

These are raised only for violations of domain invariants. Transport concerns
(HTTP status codes, serialisation) are handled at the API boundary so the
domain stays free of framework coupling.
"""

from __future__ import annotations


class NQFinError(Exception):
    """Base class for all NQ-FIN domain errors."""


class AppendOnlyViolationError(NQFinError):
    """Raised on any attempt to mutate or overwrite an existing node.

    The provenance graph is append-only by construction. Corrections are new
    nodes joined by a SUPERSEDES edge, never in-place edits, because the audit
    value of the graph depends on history being unerasable.
    """


class UnknownNodeError(NQFinError):
    """Raised when an edge or query references a node that does not exist."""


class IllegalTransitionError(NQFinError):
    """Raised when a status transition is not permitted by the transition table."""


class EvidenceRequirementError(NQFinError):
    """Raised when a transition is structurally legal but its evidence gate fails.

    Carries the machine-readable reasons so the API can explain a refusal rather
    than merely rejecting it.
    """

    def __init__(self, message: str, reasons: tuple[str, ...] = ()) -> None:
        super().__init__(message)
        self.reasons = reasons


class CyclicProvenanceError(NQFinError):
    """Raised when a derivation or supersession chain would form a cycle."""


class IdentityDecisionError(NQFinError):
    """Raised when an entity identity decision is malformed or unattributable.

    Lives in the domain error hierarchy rather than as a bare ValueError so the
    API maps it consistently. A subsystem that raises builtin exceptions leaks
    500s for what are ordinary client mistakes.
    """


class RelationshipIngestionRefusedError(NQFinError):
    """Raised on an attempt to record a relationship type that has no ingestion path.

    Deliberately a hard refusal rather than a warning. A flag that can be
    ignored is ignored, and the thing being ignored here is medical information
    about an identifiable person.

    Lives in ``domain`` because the refusal has to sit on whatever type the
    projection builder reads. It was attached to the declaration record, and
    when the input authority moved to claim propositions the guard did not move
    with it - a `DIAGNOSED_WITH` proposition constructed and projected an edge.
    Binding it to the vocabulary rather than to one carrier type is what stops
    that recurring.
    """
