"""Which licence, if any, authorises a fixture for a member.

The one place that connects two authorities which must never be connected by
resemblance. A rights holder's competition term is that holder's own vocabulary;
a `match.CompetitionId` is the match domain's canonical identity. Both currently
appear as `cmp_` strings, and that is a hazard rather than a convenience —
`cmp_league` from a broadcaster and `cmp_<uuid>` from the match domain are
unrelated, and comparing them would grant a licence nobody holds.

**Lexical equality conveys no authority.** Coverage exists only where somebody
recorded a holder-scoped binding saying what that holder's term means, *and* the
member holds an active entitlement carrying that term. Two identical strings in
the two namespaces establish nothing, and a test proves it.

**Nothing here chooses.** Where several of a member's grants could authorise one
fixture, the answer is `COVERAGE_AMBIGUOUS` rather than the first match. Which
licence a stream is drawn on decides whose capacity it consumed and who is
answerable at audit; picking one by iteration order would hide a commercial
decision inside a sort.

The binding answers *what does this holder mean by this term*. The entitlement
answers *does this member hold that term, here, now*. Keeping those separate is
why territory and validity live on the entitlement and not on a binding.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime

from nqfin.customers.models import (
    NqfinContentEntitlement,
    ProviderConnection,
    ProviderConnectionState,
    ReasonCode,
    RightsCompetitionId,
)


@dataclass(frozen=True, slots=True)
class RightsCompetitionBinding:
    """What one rights holder means by one of its own competition terms.

    Carries no validity interval and no territory. Time and place are the
    entitlement's to answer, and a second copy here would be a second answer to
    one question.
    """

    rights_holder_id: str
    rights_competition_id: RightsCompetitionId
    match_competition_id: str
    recorded_by_principal: str


@dataclass(frozen=True, slots=True)
class Covered:
    """A named authority, never a guessed string.

    Every field is required so a caller cannot half-use this: a reservation
    drawn on a licence must record which licence, and an entitlement id without
    the term it was matched on cannot be audited back to a contract.
    """

    entitlement_id: str
    rights_holder_id: str
    rights_competition_id: RightsCompetitionId
    match_competition_id: str


@dataclass(frozen=True, slots=True)
class NotCovered:
    reason: ReasonCode


CoverageDecision = Covered | NotCovered


def bindings_for(
    bindings: Sequence[RightsCompetitionBinding],
    *,
    rights_holder_id: str,
    match_competition_id: str,
) -> tuple[RightsCompetitionBinding, ...]:
    """Every term this holder uses for this canonical competition.

    Plural on purpose: a holder may cover one competition under more than one
    term, and the storage carries no uniqueness that would prevent it.
    """
    return tuple(
        binding
        for binding in bindings
        if binding.rights_holder_id == rights_holder_id
        and binding.match_competition_id == match_competition_id
    )


def resolve_fixture_coverage(
    *,
    match_competition_id: str | None,
    jurisdiction: str,
    at: datetime,
    connections: Sequence[ProviderConnection] = (),
    licences: Sequence[NqfinContentEntitlement] = (),
    bindings: Sequence[RightsCompetitionBinding] = (),
) -> CoverageDecision:
    """Resolve a canonical competition to the member's own applicable grant.

    Pure over what the caller loaded, like the rights engine it feeds. The
    member is expressed as the grants they hold rather than as an account,
    because that is the only aspect of them coverage depends on — and a resolver
    that took an account could be asked about somebody else's.

    Order of refusal is deliberate. A fixture whose competition was never
    established cannot be covered by anything, so that is answered before the
    member's grants are consulted at all; otherwise a member with no licence and
    a member watching an unidentified competition would receive the same reason
    for different problems.
    """
    if match_competition_id is None:
        # The fixture's competition was never filed. Nothing can bind to it, and
        # this is not a statement about the member's licences.
        return NotCovered(ReasonCode.COMPETITION_NOT_COVERED)

    found: list[Covered] = []
    saw_active_grant = False
    territory_refused = False
    expired = False

    for licence in licences:
        if not licence.active_at(at):
            expired = True
            continue
        saw_active_grant = True
        if jurisdiction not in licence.territories:
            territory_refused = True
            continue
        for binding in bindings_for(
            bindings, rights_holder_id=licence.id, match_competition_id=match_competition_id
        ):
            # The binding names the term; the licence must actually carry it.
            # A binding alone is a statement about a contract, not a grant.
            if binding.rights_competition_id in licence.competitions:
                found.append(
                    Covered(
                        entitlement_id=licence.id,
                        rights_holder_id=licence.id,
                        rights_competition_id=binding.rights_competition_id,
                        match_competition_id=match_competition_id,
                    )
                )

    for connection in connections:
        if connection.state is not ProviderConnectionState.ENTITLEMENT_VERIFIED:
            continue
        entitlement = connection.entitlement
        if entitlement is None:
            continue
        if not entitlement.active_at(at):
            expired = True
            continue
        saw_active_grant = True
        if jurisdiction not in entitlement.territories:
            territory_refused = True
            continue
        for binding in bindings_for(
            bindings,
            rights_holder_id=connection.provider_id,
            match_competition_id=match_competition_id,
        ):
            if binding.rights_competition_id in entitlement.competitions:
                found.append(
                    Covered(
                        # The connection, not the entitlement row: a refresh
                        # mints a new row and capacity is counted per connection.
                        entitlement_id=connection.id,
                        rights_holder_id=connection.provider_id,
                        rights_competition_id=binding.rights_competition_id,
                        match_competition_id=match_competition_id,
                    )
                )

    distinct = {(c.rights_holder_id, c.entitlement_id) for c in found}
    if len(distinct) > 1:
        return NotCovered(ReasonCode.COVERAGE_AMBIGUOUS)
    if found:
        return found[0]
    if territory_refused:
        return NotCovered(ReasonCode.TERRITORY_NOT_COVERED)
    if not saw_active_grant:
        # Distinguishes "you hold nothing that is live" from "you hold something
        # and it does not cover this". A member told the wrong one acts on the
        # wrong thing — renewing a licence that was never the obstacle.
        return NotCovered(
            ReasonCode.ENTITLEMENT_EXPIRED
            if expired
            else ReasonCode.NO_APPLICABLE_VIDEO_ENTITLEMENT
        )
    return NotCovered(ReasonCode.COMPETITION_NOT_COVERED)


__all__ = [
    "CoverageDecision",
    "Covered",
    "NotCovered",
    "RightsCompetitionBinding",
    "bindings_for",
    "resolve_fixture_coverage",
]
