"""Projection from the internal evidential ladder to the reader-facing label.

The newsroom works with nine :class:`~nqfin.domain.enums.TruthStatus` values.
Readers see eight coarser :class:`~nqfin.domain.enums.PublicStatus` labels. This
module is the only place the two vocabularies meet.

The projection is intentionally lossy and intentionally one-way. Two facts about
it are worth stating because they are easy to get wrong later:

* ``OFFICIAL`` and ``DATA_CONFIRMED`` are both projections of CONFIRMED_FACT.
  They differ in *provenance*, not in confidence: an official announcement comes
  from the party itself, a data confirmation from a contracted provider that
  records the event, usually with a lag. Readers care about the difference and
  the internal ladder does not encode it, so the projection reads the evidence.
* ``RETRACTED`` is not an internal status at all. It is the condition of a claim
  whose support has been withdrawn by its publisher, which can co-occur with
  almost any ladder position, so it is checked before the ladder is consulted.

No function here reconstructs a TruthStatus from a PublicStatus. If that is ever
needed, the answer is to carry the internal status alongside, not to invert this.
"""

from __future__ import annotations

from nqfin.domain.enums import EvidenceKind, PublicStatus, TruthStatus
from nqfin.domain.truth_status import EvidenceView

#: Evidence kinds that make a confirmation "official" in the reader's sense:
#: the party to the event said so, or a registry recorded it.
_OFFICIAL_KINDS: frozenset[EvidenceKind] = frozenset(
    {
        EvidenceKind.OFFICIAL_ANNOUNCEMENT,
        EvidenceKind.REGISTRATION_RECORD,
        EvidenceKind.PRIMARY_DOCUMENT,
    }
)


def project(status: TruthStatus, view: EvidenceView) -> PublicStatus:
    """Map an internal status plus its evidence to the reader-facing label."""
    # Retraction is orthogonal to the ladder and takes precedence: if every
    # support has been withdrawn, no ladder position is honest to display.
    if view.supporting and not view.active_supporting:
        return PublicStatus.RETRACTED

    match status:
        case TruthStatus.FALSE_OR_MANIPULATED:
            return PublicStatus.FALSE_OR_MISLEADING
        case TruthStatus.DISPUTED:
            return PublicStatus.DISPUTED
        case TruthStatus.FORECAST:
            return PublicStatus.FORECAST
        case TruthStatus.CONFIRMED_FACT:
            if view.has_supporting_kind(_OFFICIAL_KINDS):
                return PublicStatus.OFFICIAL
            return PublicStatus.DATA_CONFIRMED
        case TruthStatus.DIRECT_SOURCE_STATEMENT:
            # A club or player saying it themselves is "official" to a reader.
            # A direct but unofficial statement (an agent briefing on the
            # record) is not, and reads as corroborated instead.
            if view.has_supporting_kind(frozenset({EvidenceKind.OFFICIAL_ANNOUNCEMENT})):
                return PublicStatus.OFFICIAL
            return PublicStatus.CORROBORATED
        case TruthStatus.INDEPENDENTLY_CORROBORATED:
            return PublicStatus.CORROBORATED
        case _:
            # SINGLE_SOURCE_REPORT, INFORMED_INFERENCE, UNRESOLVED. All of these
            # are "we have heard something and have not stood it up".
            return PublicStatus.SIGNAL


#: Labels under which a claim may be presented as established. Anything outside
#: this set must be rendered with its qualifier visible.
ESTABLISHED_PUBLIC_STATUSES: frozenset[PublicStatus] = frozenset(
    {PublicStatus.OFFICIAL, PublicStatus.DATA_CONFIRMED}
)
