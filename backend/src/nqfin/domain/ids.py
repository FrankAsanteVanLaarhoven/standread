"""Identifier types.

Distinct ``NewType`` aliases rather than bare ``str`` so that passing a source
id where an evidence id is expected is a type error, not a runtime mystery.
"""

from __future__ import annotations

import uuid
from typing import NewType

SourceId = NewType("SourceId", str)
EvidenceId = NewType("EvidenceId", str)
ClaimId = NewType("ClaimId", str)
PrincipalId = NewType("PrincipalId", str)
"""Who performed a write: a service account, an editor, an OIDC subject.

A security identity. It has nothing to do with football and must never be
assignable where a footballer is expected — the conflation of the two is what
ADR-0020 exists to undo."""

ActorId = NewType("ActorId", str)
"""**Deprecated.** What a claim is about, on ``Claim.subject_actor_ids`` only.

Every security use moved to :data:`PrincipalId` in M5.1.1. What remains is the
unvalidated claim-subject column, which holds real production data of unknown
shape and is retired by its own migration increment — deliberately separated,
because it is the risky one."""
DealId = NewType("DealId", str)
EventId = NewType("EventId", str)
OrganisationId = NewType("OrganisationId", str)

StubId = NewType("StubId", str)
"""A source cited by evidence we hold, which we cannot reach (ADR-0021)."""

MentionId = NewType("MentionId", str)
"""What one source said about an entity on one occasion.

Lives here rather than in :mod:`nqfin.entities` because a claim's structured
proposition names its endpoints by mention (ADR-0019), and ``Claim`` is a domain
model. Re-exported from ``nqfin.entities.models`` where it is minted."""

#: Opaque key identifying an independent origin of information. Two pieces of
#: evidence sharing a root are never counted as independent corroboration.
SourceRootKey = NewType("SourceRootKey", str)


def _mint(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:24]}"


def new_source_id() -> SourceId:
    return SourceId(_mint("src"))


def new_evidence_id() -> EvidenceId:
    return EvidenceId(_mint("evd"))


def new_claim_id() -> ClaimId:
    return ClaimId(_mint("clm"))


def new_actor_id() -> ActorId:
    return ActorId(_mint("act"))


def new_deal_id() -> DealId:
    return DealId(_mint("dea"))


def new_event_id() -> EventId:
    return EventId(_mint("evt"))


def new_stub_id() -> StubId:
    return StubId(_mint("stb"))
