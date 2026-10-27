"""The one place that decides what a customer may watch.

Every surface consults this. No player, tile, portal card or template may infer
a right locally, and that is not a layering preference — a UI that decided for
itself would be a second rights implementation, in another language, revised on
another schedule, and the failure mode is showing somebody video that NQ-FIN was
not licensed to show them.

**Fail closed, always.** Every path that cannot establish a positive grant
returns `FALLBACK` or `DENY`. There is no default-allow branch, no "probably
fine", and no inference from the name of a subscription package: a customer who
pays for a sports tier is not thereby entitled to every competition in it, in
every territory, on every device.

**Three dimensions, never collapsed.**

* *Membership tier* is what NQ-FIN sells — tools, limits, workspaces.
* *Content entitlement* is what somebody else licensed — a broadcaster
  subscription the customer holds, or a right NQ-FIN negotiated.
* *Context* is jurisdiction, device and the action being requested.

A Professional subscriber in a territory where nobody holds the video right gets
professional intelligence and no video. A Free member who has linked their own
broadcaster gets what the broadcaster granted and none of the tools Professional
buys. Both are the product working correctly.

**Metadata-only is a first-class outcome, not a failure.** It is what a
correctly-functioning deployment returns wherever the video right sits with
somebody who has not granted it, and the temptation this module exists to refuse
is filling that gap from somewhere else.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime

from nqfin.customers.models import (
    STREAM_CONSUMING_ACTIONS,
    TIER_CAPABILITIES,
    TIER_VIEWING_ACTIONS,
    AccountStatus,
    CustomerAccount,
    DecisionOutcome,
    DeliveryMode,
    GrantUsage,
    MembershipTier,
    NqfinContentEntitlement,
    PlatformCapability,
    ProviderConnection,
    ProviderConnectionState,
    ProviderId,
    ReasonCode,
    ViewingAction,
)

#: What a metadata-only tile always offers. Available to everyone including
#: signed-out visitors, because none of it is licensed video.
_METADATA_CAPABILITIES = frozenset(
    {
        PlatformCapability.LIVE_SCORE,
        PlatformCapability.TEXT_COMMENTARY,
        PlatformCapability.BASIC_ANALYSIS,
    }
)


@dataclass(frozen=True, slots=True)
class RightsRequest:
    """What is being asked, by whom, where, on what."""

    customer: CustomerAccount
    tier: MembershipTier
    fixture_id: str
    competition_id: str
    jurisdiction: str
    requested_action: ViewingAction

    usage: Mapping[str, GrantUsage] = field(kw_only=True)
    """What is already in use, **per grant**, keyed by grant identifier: an
    NQ-FIN licence by its `id`, a broadcaster link by its *connection* id.

    Required, with no default, and that is the point. Its predecessor was
    `active_device_count: int = 0`; the production route never supplied it, so
    `count >= max_concurrent_devices` evaluated `0 >= n` and both the device and
    the seat limit were dead on every request the API served. A default that
    means "nothing is in use" cannot fail loudly, so there is no default — a
    caller that has not established usage now cannot express that it has, and
    a grant absent from this mapping is refused rather than assumed free.

    Per grant rather than one number, because :func:`decide` considers several
    grants in one pass. One scalar applied to all of them is the same
    conflation :mod:`nqfin.customers.reservations` refuses at the count: it
    would let one rights holder's capacity be consumed by another's viewers.
    """

    device_id: str | None = None
    commercial_use: bool = False
    """Whether this is business use — a newsroom, a club, a broadcaster. A
    personal-viewing licence used commercially is a breach, so it is asked
    rather than assumed."""

    at: datetime | None = None


@dataclass(frozen=True, slots=True)
class RightsDecision:
    """What the caller may do, and why.

    ``permissions`` is exhaustive for the actions considered: an action absent
    from the mapping is denied. A consumer that treated a missing key as
    permission would invert the whole contract, so nothing is ever omitted.
    """

    decision: DecisionOutcome
    mode: DeliveryMode
    permissions: dict[str, bool]
    reason_codes: tuple[ReasonCode, ...] = ()
    provider: ProviderId | None = None
    entitlement_id: str | None = None
    grant_id: str | None = None
    """Which grant this decision was resolved against, in the vocabulary
    :attr:`RightsRequest.usage` is keyed by — a licence id, or a connection id.
    Present so a reservation is drawn against the grant that authorised it
    rather than against one the caller chose afterwards."""

    expires_at: datetime | None = None
    capabilities: frozenset[PlatformCapability] = field(default_factory=frozenset)

    stream_capacity: int = 0
    """How many streams the resolved grant permits at once. Zero on every
    fallback, which is the truth: no grant applied, so no capacity did."""

    streams_in_use: int = 0
    """How many were already playing against that grant when this was decided —
    *before* this request takes one. A surface reporting "7 of 10 licensed
    streams active" reads these two, and gets a number that came from stored
    leases rather than from a client's own tally."""

    @property
    def allows_video(self) -> bool:
        return self.decision is DecisionOutcome.ALLOW and self.mode is not (
            DeliveryMode.METADATA_ONLY
        )

    @property
    def streams_available(self) -> int:
        """Never negative. A capacity lowered while streams were playing leaves
        more in use than permitted, and reporting that as `-2` invites a caller
        to add it to something."""
        return max(0, self.stream_capacity - self.streams_in_use)


def _metadata_fallback(
    reasons: Sequence[ReasonCode], tier: MembershipTier = MembershipTier.FREE
) -> RightsDecision:
    """The honest answer when no video right applies.

    Returned with the reasons that led here, so a portal can say *why* rather
    than rendering an unexplained absence — which a reader would take for a
    fault in the product rather than a fact about the licence.
    """
    return RightsDecision(
        decision=DecisionOutcome.FALLBACK,
        mode=DeliveryMode.METADATA_ONLY,
        permissions={action.value.lower(): False for action in ViewingAction}
        | {
            "text_commentary": True,
            "live_score": True,
            "basic_analysis": True,
        },
        reason_codes=tuple(reasons),
        capabilities=_METADATA_CAPABILITIES & TIER_CAPABILITIES.get(tier, frozenset()),
    )


def _granted(
    action: ViewingAction,
    *,
    provider_grants: bool,
    tier: MembershipTier,
) -> bool:
    """Both dimensions, both required.

    An action needs the content right *and* the tier that includes the tool. A
    Free member whose broadcaster grants multiview still does not get multiview,
    because multiview is something NQ-FIN sells rather than something a
    broadcaster licenses.
    """
    return provider_grants and action in TIER_VIEWING_ACTIONS.get(tier, frozenset())


def decide(
    request: RightsRequest,
    *,
    connections: Sequence[ProviderConnection] = (),
    licences: Sequence[NqfinContentEntitlement] = (),
) -> RightsDecision:
    """Resolve one request against every entitlement the customer has.

    Order matters and is deliberate. Account state first, because a suspended
    account should learn that and nothing about the catalogue. Then NQ-FIN's own
    licences, because where we hold the right we control playback and can offer
    more. Then the customer's own provider links. Then metadata.
    """
    now = request.at or datetime.now(UTC)
    reasons: list[ReasonCode] = []
    matched_any_entitlement = False

    if request.customer.status is not AccountStatus.ACTIVE:
        # Nothing about the catalogue is disclosed to an account that is not in
        # good standing. It learns its own state and stops there.
        return _metadata_fallback([ReasonCode.ACCOUNT_NOT_ACTIVE])

    if request.requested_action not in TIER_VIEWING_ACTIONS.get(request.tier, frozenset()):
        reasons.append(ReasonCode.MEMBERSHIP_TIER_INSUFFICIENT)

    # --- Mode A: a right NQ-FIN holds -------------------------------------
    for licence in licences:
        if not licence.active_at(now):
            reasons.append(ReasonCode.ENTITLEMENT_EXPIRED)
            continue
        if request.competition_id not in licence.competitions:
            reasons.append(ReasonCode.COMPETITION_NOT_COVERED)
            continue
        if request.jurisdiction not in licence.territories:
            reasons.append(ReasonCode.TERRITORY_NOT_COVERED)
            continue
        if request.commercial_use and not licence.commercial_use:
            # A personal-viewing licence used in a newsroom is a breach. Refusing
            # is the whole reason the flag exists.
            reasons.append(ReasonCode.COMMERCIAL_USE_NOT_PERMITTED)
            continue

        # The licence covers this fixture, this territory and this use. Recorded
        # here rather than after the capacity gates below, because everything
        # past this point is about *this request*, not about coverage — and a
        # member told "no licence covers this match" when one does and is merely
        # full has been told something false about the licence.
        matched_any_entitlement = True

        used = request.usage.get(licence.id)
        if used is None or not _countable(request):
            reasons.append(ReasonCode.CONCURRENCY_NOT_ESTABLISHED)
            continue
        if used.devices >= licence.max_concurrent_seats:
            reasons.append(ReasonCode.CONCURRENCY_LIMIT_REACHED)
            continue
        capacity = licence.stream_capacity()
        if consumes_a_stream(request.requested_action) and used.streams >= capacity:
            reasons.append(ReasonCode.STREAM_CAPACITY_REACHED)
            continue
        if not _granted(
            request.requested_action,
            provider_grants=licence.grants(request.requested_action),
            tier=request.tier,
        ):
            reasons.append(ReasonCode.ACTION_NOT_GRANTED)
            continue
        return RightsDecision(
            decision=DecisionOutcome.ALLOW,
            mode=DeliveryMode.NQFIN_LICENSED,
            permissions=_permissions(licence.grants, request.tier),
            entitlement_id=licence.id,
            grant_id=licence.id,
            expires_at=licence.expires_at,
            capabilities=TIER_CAPABILITIES.get(request.tier, frozenset()),
            stream_capacity=capacity,
            streams_in_use=used.streams,
        )

    # --- Mode B: the customer's own broadcaster ---------------------------
    for connection in connections:
        if connection.state is ProviderConnectionState.REAUTHENTICATION_REQUIRED:
            reasons.append(ReasonCode.PROVIDER_REAUTHENTICATION_REQUIRED)
            continue
        if connection.state is not ProviderConnectionState.ENTITLEMENT_VERIFIED:
            continue
        entitlement = connection.entitlement
        if entitlement is None:
            continue
        if not entitlement.active_at(now):
            reasons.append(ReasonCode.ENTITLEMENT_EXPIRED)
            continue
        if request.competition_id not in entitlement.competitions:
            reasons.append(ReasonCode.COMPETITION_NOT_COVERED)
            continue
        if request.jurisdiction not in entitlement.territories:
            reasons.append(ReasonCode.TERRITORY_NOT_COVERED)
            continue

        # As in Mode A: coverage is settled here, and the gates below are about
        # this request rather than about what the broadcaster licensed.
        matched_any_entitlement = True

        # Keyed by the *connection*, never by the entitlement row. A refresh
        # appends a new entitlement row with a new identifier, so keying on it
        # would zero the count every time a member refreshed their provider —
        # doubling their capacity with a button the product offers them.
        used = request.usage.get(connection.id)
        if used is None or not _countable(request):
            reasons.append(ReasonCode.CONCURRENCY_NOT_ESTABLISHED)
            continue
        if used.devices >= entitlement.max_concurrent_devices:
            reasons.append(ReasonCode.CONCURRENCY_LIMIT_REACHED)
            continue
        capacity = entitlement.stream_capacity()
        if consumes_a_stream(request.requested_action) and used.streams >= capacity:
            reasons.append(ReasonCode.STREAM_CAPACITY_REACHED)
            continue
        if not _granted(
            request.requested_action,
            provider_grants=entitlement.grants(request.requested_action),
            tier=request.tier,
        ):
            reasons.append(ReasonCode.ACTION_NOT_GRANTED)
            continue
        return RightsDecision(
            decision=DecisionOutcome.ALLOW,
            # Where the provider does not permit embedding, the customer is sent
            # to the provider's own player and NQ-FIN runs as a companion. The
            # mode is the same either way; what differs is where the pixels come
            # from, and that is the provider's decision to make.
            mode=DeliveryMode.PROVIDER_PLAYER,
            permissions=_permissions(entitlement.grants, request.tier),
            provider=connection.provider_id,
            grant_id=connection.id,
            expires_at=entitlement.expires_at,
            capabilities=TIER_CAPABILITIES.get(request.tier, frozenset()),
            stream_capacity=capacity,
            streams_in_use=used.streams,
        )

    # Reported whenever nothing matched, even alongside other reasons. A Free
    # member asking for live video fails two ways at once — the tier does not
    # include the tool *and* nobody has licensed them the content — and telling
    # them only "upgrade" is misleading, because upgrading alone would still
    # leave them without video.
    if not matched_any_entitlement:
        reasons.append(ReasonCode.NO_APPLICABLE_VIDEO_ENTITLEMENT)
    return _metadata_fallback(_dedupe(reasons), request.tier)


def consumes_a_stream(action: ViewingAction) -> bool:
    """Whether granting this action opens a stream.

    Capacity governs only these. Refusing a telestration overlay because every
    stream is in use would refuse to draw on one of those very streams: it
    prevents no breach and breaks the feature, which is restrictive rather than
    cautious. The direction that matters is the other one — never opening a
    stream beyond what was licensed.

    Public because the reservation route needs the same answer. A route that
    took a slot for every allowed action would consume capacity for annotations,
    on a count that never gated them — a second, quieter copy of the defect this
    milestone closes.
    """
    return action in STREAM_CONSUMING_ACTIONS


def _countable(request: RightsRequest) -> bool:
    """Whether this request can be held to a device limit at all.

    A request that opens a stream without naming its device cannot: the slot it
    would take carries no device, so it is invisible to
    `count(distinct device_id)` and the seat limit reads zero however many
    streams are running. That is the original defect exactly — a gate comparing
    against something nobody populated — arriving through a nullable field
    instead of a defaulted one, and it fails closed here rather than passing
    silently.
    """
    return request.device_id is not None or not consumes_a_stream(request.requested_action)


def _permissions(grants: Callable[[ViewingAction], bool], tier: MembershipTier) -> dict[str, bool]:
    """Every action, explicitly true or false. Never a partial mapping."""
    return {
        action.value.lower(): _granted(action, provider_grants=grants(action), tier=tier)
        for action in ViewingAction
    } | {"text_commentary": True, "live_score": True, "basic_analysis": True}


def _dedupe(reasons: Sequence[ReasonCode]) -> tuple[ReasonCode, ...]:
    """Preserve order, drop repeats. Three expired entitlements are one reason."""
    seen: list[ReasonCode] = []
    for reason in reasons:
        if reason not in seen:
            seen.append(reason)
    return tuple(seen)


def capabilities_for(tier: MembershipTier) -> frozenset[PlatformCapability]:
    """What this tier includes. Absence is denial."""
    return TIER_CAPABILITIES.get(tier, frozenset())


__all__ = [
    "RightsDecision",
    "RightsRequest",
    "capabilities_for",
    "consumes_a_stream",
    "decide",
]
