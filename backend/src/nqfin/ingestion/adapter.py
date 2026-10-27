"""The adapter protocol.

An adapter is a pure function from a provider payload to an
:class:`~nqfin.ingestion.models.IngestionRecord`. It performs no I/O in
``normalise``, holds no state, and never touches the graph.

Adapters declare their capabilities rather than having them inferred, because
the conformance suite uses those declarations to decide which cases apply. An
adapter that claims not to support derivation is held to that claim: emitting a
derivation anyway is a conformance failure, not a quiet success.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol, runtime_checkable

from nqfin.domain.enums import EvidenceKind, PublicationPermission
from nqfin.domain.errors import NQFinError
from nqfin.ingestion.models import IngestionRecord, RawItem


class AdapterError(NQFinError):
    """Raised when a payload cannot be normalised.

    Failing loudly is the point. An adapter that silently drops an item it does
    not understand produces a graph that looks complete and is not.
    """


@dataclass(frozen=True, slots=True)
class AdapterCapabilities:
    """What an adapter claims about its own output.

    Every field is checked by the conformance suite against what the adapter
    actually emits, so a wrong declaration fails the build.
    """

    supports_derivation: bool
    """Whether this provider can express that one item derives from another."""

    permitted_kinds: frozenset[EvidenceKind]
    """Every evidence kind this adapter may emit. A closed set, so an adapter
    cannot start labelling social posts as registration records."""

    permitted_permissions: frozenset[PublicationPermission]
    """Every publication permission this adapter may emit."""

    may_emit_direct_sources: bool
    """Whether this provider can carry first-hand statements at all. False for
    aggregation feeds, whose output must never be marked DIRECT."""


@runtime_checkable
class SourceAdapter(Protocol):
    """Translate one provider's payloads into ingestion records."""

    @property
    def provider(self) -> str:
        """Stable provider identifier, used to namespace external keys."""
        ...

    @property
    def capabilities(self) -> AdapterCapabilities: ...

    def normalise(self, raw: RawItem) -> IngestionRecord:
        """Translate a payload. Pure: no I/O, no clock, no randomness.

        Raises:
            AdapterError: if the payload cannot be represented faithfully.
        """
        ...


def namespaced(provider: str, external_id: str) -> str:
    """Build a globally unique external key from a provider-local id.

    Without namespacing, two providers using integer ids would collide, and a
    collision here silently merges two unrelated pieces of evidence into one
    node - which is a fabricated corroboration.
    """
    if not provider or not external_id:
        raise AdapterError("provider and external id are both required")
    return f"{provider}:{external_id}"
