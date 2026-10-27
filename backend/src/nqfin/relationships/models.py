"""The projected relationship edge.

:class:`RelationshipEdge` is **derived**. It exists only where the claim behind
it is live, unsuperseded and at ``CONFIRMED_FACT``, it is written only by the
builder in :mod:`nqfin.relationships.projection`, and dropping every edge loses
nothing (ADR-0016). There is no constructor path from an API caller to an edge
and there must never be one.

**The declaration record that used to live here is gone** (ADR-0019). It named a
subject, predicate, object and interval and pointed at a justifying claim, and
that pointer could point at the wrong claim - which is how a stadium
naming-rights announcement projected an employment edge between unrelated
entities. What a claim asserts is now part of the claim, as
:class:`nqfin.domain.models.Proposition`, so there is nothing left to mis-point.

The four timestamps are kept separate because conflating any two of them answers
a different question than the one asked. See the table in ADR-0012.
"""

from __future__ import annotations

import hashlib
from dataclasses import dataclass
from datetime import datetime

from nqfin.domain.enums import NO_INGESTION_PATH, SPARSE_BY_NATURE, RelationshipType
from nqfin.domain.errors import RelationshipIngestionRefusedError
from nqfin.domain.ids import ClaimId
from nqfin.entities.models import EntityId

__all__ = [
    "NO_INGESTION_PATH",
    "SPARSE_BY_NATURE",
    "RelationshipEdge",
    "RelationshipIngestionRefusedError",
    # Re-exported from nqfin.domain.enums, where it moved when claims began
    # carrying structured propositions (ADR-0019). Importing it from here still
    # works and still reads correctly at the call sites that think in
    # relationships rather than in claim internals.
    "RelationshipType",
]


@dataclass(frozen=True, slots=True)
class RelationshipEdge:
    """A projected relationship. Derived, disposable, never authoritative.

    Only :mod:`nqfin.relationships.projection` constructs these. An edge in
    hand means: at the time of the build, at least one live, unsuperseded claim
    at ``CONFIRMED_FACT`` asserted this relationship over this interval.
    """

    relationship: RelationshipType
    subject_id: EntityId
    object_id: EntityId
    valid_from: datetime | None
    valid_to: datetime | None
    asserted_at: datetime
    recorded_at: datetime
    confirmed_at: datetime
    """When the justifying claim reached CONFIRMED_FACT. Answers "what did we
    believe last Tuesday" - not when the relationship began."""

    justifying_claim_ids: tuple[ClaimId, ...]
    """Every live, unsuperseded, confirmed claim supporting this edge, sorted.

    Never empty. An edge whose justifying claims cannot be produced fails the
    invariant check, which is the check that catches an edge outliving the claim
    behind it.
    """

    independent_lineages: int = 1
    """How many independent evidential lineages support this edge.

    Distinct from ``len(justifying_claim_ids)`` and usually smaller. Three
    confirmed claims that all trace to one press release are three claims and
    one lineage, and a reader who sees only the claim count would read that as
    three-way corroboration. Both numbers are published so neither can be
    mistaken for the other.
    """

    confidence: float = 0.0

    def __post_init__(self) -> None:
        if not self.justifying_claim_ids:
            raise ValueError(
                f"projected {self.relationship.value} edge has no justifying claim; "
                "an edge without a live confirmed claim must not exist"
            )

    @property
    def interval_key(self) -> tuple[str, str, str, str]:
        return (
            self.relationship.value,
            self.subject_id,
            self.object_id,
            self.valid_from.isoformat() if self.valid_from is not None else "",
        )

    @property
    def edge_id(self) -> str:
        """A stable address for this edge, derived from its content.

        Not the storage row id. Row identity is build metadata and changes on
        every rebuild (ADR-0016 invariant 8), so an id a caller can hold on to
        has to come from what the edge *says* rather than from where it was
        written. The same relationship over the same interval addresses the same
        way after any number of rebuilds.
        """
        digest = hashlib.sha256("\x1f".join(self.interval_key).encode("utf-8")).hexdigest()
        return f"rel_{digest[:24]}"

    def held_at(self, moment: datetime) -> bool:
        """Whether the relationship held in the world at ``moment``.

        Reads the world clock only. A relationship that held in March is still
        true of March after it ends, and an edge confirmed yesterday can be true
        of last year.
        """
        if self.valid_from is not None and moment < self.valid_from:
            return False
        return not (self.valid_to is not None and moment >= self.valid_to)
