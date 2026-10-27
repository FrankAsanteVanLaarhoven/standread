"""Who a customer is, what they bought, and what they may watch.

Three dimensions that are constantly confused and must not be:

**Membership tier** is what NQ-FIN sells — tools, limits, workspaces.
**Content entitlement** is what somebody else licensed — a broadcaster
subscription, or a right NQ-FIN negotiated.
**A rights decision** is the conjunction of both with a jurisdiction, a device
and a requested action.

A Professional subscriber in a territory where nobody holds the video right gets
professional intelligence and no video. That is the product working, not a
degradation, and every type here is shaped so the two cannot be collapsed into
one flag.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from datetime import datetime
from enum import StrEnum, unique
from typing import NewType

CustomerId = NewType("CustomerId", str)
SessionId = NewType("SessionId", str)
ProviderId = NewType("ProviderId", str)
ConnectionId = NewType("ConnectionId", str)
DeviceId = NewType("DeviceId", str)

RightsCompetitionId = NewType("RightsCompetitionId", str)
"""A competition term owned by a **rights holder**, not by NQ-FIN.

Distinct from :class:`nqfin.match.ids.CompetitionId`, which is the match
domain's canonical identity for a competition. The two are different
authorities that happen to share the `cmp_` shape, and that coincidence is
hazardous rather than convenient: a broadcaster's `cmp_league` and a canonical
`cmp_<uuid>` are unrelated strings, and code that compared them would grant a
licence nobody holds.

**Prefix syntax is not a namespace; domain ownership is.** This type exists so
that substituting one for the other is visibly invalid rather than silently
accepted, because `RightsIn.competition_id` was a bare `str` and the type system
had nothing to object with. Lexical equality between the two conveys no
authority — only an explicit holder-scoped binding does.
"""
OrganisationId = NewType("OrganisationId", str)


def new_customer_id() -> CustomerId:
    return CustomerId(f"cus_{uuid.uuid4().hex[:24]}")


def new_session_id() -> SessionId:
    return SessionId(f"ses_{uuid.uuid4().hex[:24]}")


def new_connection_id() -> ConnectionId:
    return ConnectionId(f"pcn_{uuid.uuid4().hex[:24]}")


def new_device_id() -> DeviceId:
    return DeviceId(f"dev_{uuid.uuid4().hex[:24]}")


@unique
class MembershipTier(StrEnum):
    """What NQ-FIN sells. Never what a member may watch.

    Ordered by capability, and the ordering is used — a check for "at least
    professional" is a comparison against this sequence rather than a set
    somebody has to remember to update.
    """

    FREE = "free"
    FAN_PREMIUM = "fan_premium"
    PROFESSIONAL = "professional"
    ENTERPRISE = "enterprise"

    @property
    def rank(self) -> int:
        return _TIER_ORDER[self]

    def at_least(self, other: MembershipTier) -> bool:
        return self.rank >= other.rank


_TIER_ORDER: dict[MembershipTier, int] = {
    MembershipTier.FREE: 0,
    MembershipTier.FAN_PREMIUM: 1,
    MembershipTier.PROFESSIONAL: 2,
    MembershipTier.ENTERPRISE: 3,
}


@unique
class AccountStatus(StrEnum):
    PENDING_VERIFICATION = "pending_verification"
    """Registered, email unproven. May sign in and read; may not link a provider.

    Linking delegates authority against somebody's broadcaster account, and
    doing that on an unproven address means doing it for whoever typed the
    address."""

    ACTIVE = "active"
    SUSPENDED = "suspended"
    DELETION_REQUESTED = "deletion_requested"


@unique
class ProviderConnectionState(StrEnum):
    """What the portal shows for one provider, and what it may not infer.

    None of these is derived from a subscription's branding. They come from what
    the provider's entitlement response actually said, because a customer who
    pays for a package is not thereby entitled to every fixture in it.
    """

    AVAILABLE_TO_LINK = "available_to_link"
    AUTHORIZATION_PENDING = "authorization_pending"
    """Redirected to the provider and not yet returned. A distinct state because
    a stalled authorisation is a support question, and one indistinguishable
    from "never started" cannot be answered."""

    LINKED = "linked"
    ENTITLEMENT_VERIFIED = "entitlement_verified"
    ENTITLEMENT_EXPIRED = "entitlement_expired"
    REAUTHENTICATION_REQUIRED = "reauthentication_required"
    UNSUPPORTED_IN_REGION = "unsupported_in_region"
    PROVIDER_INTEGRATION_UNAVAILABLE = "provider_integration_unavailable"
    PARTNER_PLAYER_ONLY = "partner_player_only"
    METADATA_ONLY = "metadata_only"
    NQFIN_LICENSED = "nqfin_licensed"


@unique
class ViewingAction(StrEnum):
    """What a customer is asking to do. Three grants, never one."""

    LIVE_VIEW = "LIVE_VIEW"
    REPLAY = "REPLAY"
    RECORD = "RECORD"
    EXPORT_CLIP = "EXPORT_CLIP"
    MULTIVIEW = "MULTIVIEW"
    TELESTRATION_OVERLAY = "TELESTRATION_OVERLAY"


@unique
class PlatformCapability(StrEnum):
    """What the membership tier buys, as distinct from what may be watched.

    Separate enum from :class:`ViewingAction` on purpose. Conflating "may this
    person use the tactical board" with "may this person watch this fixture" is
    the single confusion this whole module exists to prevent, and one enum
    holding both would invite exactly that.
    """

    TEXT_COMMENTARY = "TEXT_COMMENTARY"
    LIVE_SCORE = "LIVE_SCORE"
    BASIC_ANALYSIS = "BASIC_ANALYSIS"
    ADVANCED_ANALYSIS = "ADVANCED_ANALYSIS"
    PROVIDER_LINKING = "PROVIDER_LINKING"
    TACTICAL_BOARD = "TACTICAL_BOARD"
    COLLABORATION_ROOMS = "COLLABORATION_ROOMS"
    REPORT_EXPORT = "REPORT_EXPORT"
    ORGANISATION_WORKSPACE = "ORGANISATION_WORKSPACE"


#: What each tier includes. Absence is denial — a capability missing from a
#: tier's set is refused, never defaulted on.
#:
#: Carries no prices. Commercial terms change on a different schedule from
#: entitlement logic, and a domain that knows what a tier costs needs a
#: migration when somebody runs a promotion.
TIER_CAPABILITIES: dict[MembershipTier, frozenset[PlatformCapability]] = {
    MembershipTier.FREE: frozenset(
        {
            PlatformCapability.TEXT_COMMENTARY,
            PlatformCapability.LIVE_SCORE,
            PlatformCapability.BASIC_ANALYSIS,
        }
    ),
    MembershipTier.FAN_PREMIUM: frozenset(
        {
            PlatformCapability.TEXT_COMMENTARY,
            PlatformCapability.LIVE_SCORE,
            PlatformCapability.BASIC_ANALYSIS,
            PlatformCapability.PROVIDER_LINKING,
            PlatformCapability.TACTICAL_BOARD,
        }
    ),
    MembershipTier.PROFESSIONAL: frozenset(
        {
            PlatformCapability.TEXT_COMMENTARY,
            PlatformCapability.LIVE_SCORE,
            PlatformCapability.BASIC_ANALYSIS,
            PlatformCapability.ADVANCED_ANALYSIS,
            PlatformCapability.PROVIDER_LINKING,
            PlatformCapability.TACTICAL_BOARD,
            PlatformCapability.COLLABORATION_ROOMS,
            PlatformCapability.REPORT_EXPORT,
        }
    ),
    MembershipTier.ENTERPRISE: frozenset(PlatformCapability),
}


#: Actions a tier may even ask about. A Free member with somebody else's
#: broadcaster entitlement still gets no multiview, because multiview is a tool
#: NQ-FIN sells rather than a right a broadcaster grants.
TIER_VIEWING_ACTIONS: dict[MembershipTier, frozenset[ViewingAction]] = {
    MembershipTier.FREE: frozenset(),
    MembershipTier.FAN_PREMIUM: frozenset(
        {ViewingAction.LIVE_VIEW, ViewingAction.REPLAY, ViewingAction.TELESTRATION_OVERLAY}
    ),
    MembershipTier.PROFESSIONAL: frozenset(ViewingAction),
    MembershipTier.ENTERPRISE: frozenset(ViewingAction),
}

#: The actions that open a stream, and therefore the only ones concurrent-stream
#: capacity governs.
#:
#: The other three act *on* a stream the member is already watching. Refusing a
#: telestration overlay because every stream is in use would refuse to draw on
#: one of those very streams — it prevents no licence breach and breaks the
#: feature, so it is not the cautious direction, merely the restrictive one.
#: Capacity exists to stop a twenty-tile grid opening streams nobody licensed;
#: an annotation is not a stream.
STREAM_CONSUMING_ACTIONS: frozenset[ViewingAction] = frozenset(
    {ViewingAction.LIVE_VIEW, ViewingAction.REPLAY, ViewingAction.MULTIVIEW}
)


@unique
class DecisionOutcome(StrEnum):
    ALLOW = "ALLOW"
    FALLBACK = "FALLBACK"
    """Not permitted as asked, and something useful is available instead —
    almost always metadata. A first-class product state, not a failure."""

    DENY = "DENY"


@unique
class DeliveryMode(StrEnum):
    NQFIN_LICENSED = "NQFIN_LICENSED"
    """Mode A. NQ-FIN holds the right and controls playback."""

    PROVIDER_PLAYER = "PROVIDER_PLAYER"
    """Mode B. The customer's own broadcaster entitlement, through the
    provider's player or an authorised integration."""

    METADATA_ONLY = "METADATA_ONLY"
    """Mode C. No video right exists for this customer, fixture and territory."""


@unique
class ReasonCode(StrEnum):
    """Why a decision came out as it did. Machine-readable, because a client
    branches on it and prose is not a contract."""

    NO_APPLICABLE_VIDEO_ENTITLEMENT = "NO_APPLICABLE_VIDEO_ENTITLEMENT"
    ENTITLEMENT_EXPIRED = "ENTITLEMENT_EXPIRED"
    TERRITORY_NOT_COVERED = "TERRITORY_NOT_COVERED"
    COMPETITION_NOT_COVERED = "COMPETITION_NOT_COVERED"
    MEMBERSHIP_TIER_INSUFFICIENT = "MEMBERSHIP_TIER_INSUFFICIENT"
    ACTION_NOT_GRANTED = "ACTION_NOT_GRANTED"
    CONCURRENCY_LIMIT_REACHED = "CONCURRENCY_LIMIT_REACHED"
    """Devices or seats. Distinct from `STREAM_CAPACITY_REACHED`, because one
    device on one seat can still open twenty tiles and a member told the wrong
    one will disconnect a device that was never the constraint."""

    STREAM_CAPACITY_REACHED = "STREAM_CAPACITY_REACHED"
    """Every stream this grant permits at once is already playing. The grant
    covers the fixture, the territory and the action — which is why this is
    reported instead of `NO_APPLICABLE_VIDEO_ENTITLEMENT` and never alongside
    it: telling a member no licence covers this match, when one does and it is
    merely full, is a false statement about the licence."""

    COVERAGE_AMBIGUOUS = "COVERAGE_AMBIGUOUS"
    """More than one of the member's grants could authorise this fixture, and
    they are not equivalent.

    Refused rather than resolved by picking one. Which licence a stream was
    drawn on decides whose capacity it consumed and who must be told when the
    contract is audited, so choosing arbitrarily would make that answer depend
    on dictionary order. A member seeing this has coverage; what is missing is a
    rule for preferring one holder over another, and inventing that rule inside
    a resolver would hide a commercial decision in a sort."""

    CONCURRENCY_NOT_ESTABLISHED = "CONCURRENCY_NOT_ESTABLISHED"
    """How much of this grant is already in use could not be established, so no
    stream is granted against it.

    Reported where a caller did not supply usage for a grant. It exists because
    the alternative default — treating unknown as zero — is the defect this
    whole dimension was added to close: `active_device_count` defaulted to `0`,
    the production route never set it, and `0 >= n` disabled every limit on
    every request the API served. Unknown must be visibly refused rather than
    silently permissive."""

    ACCOUNT_NOT_ACTIVE = "ACCOUNT_NOT_ACTIVE"
    PROVIDER_REAUTHENTICATION_REQUIRED = "PROVIDER_REAUTHENTICATION_REQUIRED"
    COMMERCIAL_USE_NOT_PERMITTED = "COMMERCIAL_USE_NOT_PERMITTED"


@dataclass(frozen=True, slots=True)
class CustomerAccount:
    """A subscriber. Deliberately not a :class:`nqfin.auth.principal.Principal`.

    A principal carries scopes and can reach editorial operations. A customer
    carries a membership tier and can reach nothing editorial at all, which is a
    property of there being no path from one type to the other rather than of a
    policy table that could be edited.
    """

    email: str
    password_hash: str
    """Never the password, and never reversible. See
    :mod:`nqfin.customers.passwords`."""

    id: CustomerId = field(default_factory=new_customer_id)
    status: AccountStatus = AccountStatus.PENDING_VERIFICATION
    display_name: str = ""
    organisation_id: OrganisationId | None = None
    created_at: datetime | None = None
    verified_at: datetime | None = None

    @property
    def is_verified(self) -> bool:
        return self.verified_at is not None

    @property
    def may_link_providers(self) -> bool:
        """Linking delegates authority against somebody's broadcaster account.

        Doing that on an unproven address means doing it for whoever typed the
        address, which is why verification gates this specifically rather than
        gating sign-in.
        """
        return self.status is AccountStatus.ACTIVE and self.is_verified


@dataclass(frozen=True, slots=True)
class MembershipSubscription:
    """What a customer bought, and until when.

    Carries no price. Commercial terms change on a different schedule from
    entitlement logic, and a domain that knows what a tier costs is a domain
    that needs a migration when somebody runs a promotion.
    """

    customer_id: CustomerId
    tier: MembershipTier
    started_at: datetime
    expires_at: datetime | None = None
    organisation_id: OrganisationId | None = None

    def active_at(self, moment: datetime) -> bool:
        if moment < self.started_at:
            return False
        return self.expires_at is None or moment < self.expires_at


@dataclass(frozen=True, slots=True)
class GrantUsage:
    """What is already held against **one** grant, at one instant.

    Two numbers because they answer two different questions, and the rights
    model conflated them until now: a device limit says nothing about how many
    tiles one device may open.

    Always scoped to a single grant. Totalling a customer's broadcaster
    entitlement with an NQ-FIN licence would let one grant's capacity be
    consumed by the other's viewers, which is not a limit either rights holder
    agreed to.
    """

    devices: int
    streams: int


@dataclass(frozen=True, slots=True)
class ProviderEntitlement:
    """What a provider said this customer may do, after linking.

    Every field is what the **entitlement response** granted. None of it is
    inferred from the name of a subscription package: a customer who pays for a
    sports tier is not thereby entitled to every competition in it, in every
    territory, on every device.
    """

    provider_id: ProviderId
    competitions: frozenset[str]
    territories: frozenset[str]
    live_view: bool = False
    replay: bool = False
    record: bool = False
    export_clip: bool = False
    multiview: bool = False
    telestration_overlay: bool = False
    embed_permitted: bool = False
    """Whether NQ-FIN may render this inside its own workspace at all. False
    means deep-link to the provider's player and run as a companion."""

    max_concurrent_devices: int = 1
    max_concurrent_streams: int | None = None
    """How many streams may play at once.

    A different question from `max_concurrent_devices`: one device on one seat
    can still open twenty tiles, so a device limit answers nothing about a
    multiview workspace.

    **`None` means no stream grant can be inferred, never "unlimited".** A
    provider that did not state a number has not granted one, and reading
    absence as permission is how a twenty-tile grid ends up claiming a licence
    nobody holds. `stream_capacity()` is the only reader, and it fails closed.
    """

    verified_at: datetime | None = None
    expires_at: datetime | None = None

    def active_at(self, moment: datetime) -> bool:
        return self.expires_at is None or moment < self.expires_at

    def grants(self, action: ViewingAction) -> bool:
        return {
            ViewingAction.LIVE_VIEW: self.live_view,
            ViewingAction.REPLAY: self.replay,
            ViewingAction.RECORD: self.record,
            ViewingAction.EXPORT_CLIP: self.export_clip,
            ViewingAction.MULTIVIEW: self.multiview,
            ViewingAction.TELESTRATION_OVERLAY: self.telestration_overlay,
        }[action]

    def stream_capacity(self) -> int:
        """How many streams this grant permits at once. Fails closed.

        Without `multiview` the answer is one, whatever the number says: a grant
        that does not permit multiview permits one stream by definition, and a
        `max_concurrent_streams` beside a false `multiview` is a number that
        never applies.

        With `multiview` and no number, the answer is **one** — not unlimited,
        and not zero. The rights holder granted the feature and stated no
        capacity, which is not the same as granting capacity, so multiview adds
        nothing here and every tile past the first is refused.

        It is not zero, and this corrects the answer given when nothing yet read
        it. Zero would deny the single stream the same grant licenses through
        `live_view` or `replay`, so setting the multiview flag would *remove* a
        member's video — a permission taking a capability away. That is not the
        cautious direction, it is a contradiction that happens to fail safe.
        One is the largest number consistent with what was actually stated.

        Capacity can never open a stream nobody licensed, whatever it returns:
        an action still has to pass `grants()` and the tier check. This bounds
        how many, never whether.
        """
        if not self.multiview:
            return 1
        return self.max_concurrent_streams or 1


@dataclass(frozen=True, slots=True)
class ProviderConnection:
    """A customer's link to a provider. Holds no password, ever.

    NQ-FIN never sees a broadcaster credential. The link is established through
    the provider's own authorisation, and what is stored is a delegated token
    that the provider issued and can revoke — encrypted at rest and excluded
    from every serialisation boundary.
    """

    customer_id: CustomerId
    provider_id: ProviderId
    state: ProviderConnectionState
    entitlement: ProviderEntitlement | None = None
    id: ConnectionId = field(default_factory=new_connection_id)
    encrypted_token: bytes | None = None
    linked_at: datetime | None = None
    last_verified_at: datetime | None = None


@dataclass(frozen=True, slots=True)
class NqfinContentEntitlement:
    """A right NQ-FIN itself holds, granted to a customer or an organisation.

    Separate from :class:`ProviderEntitlement` because the obligations differ.
    A consumer broadcaster account may never be shared between professional
    users; an NQ-FIN licence is a commercial agreement whose seat, territory and
    public-performance terms are ours to honour and to prove we honoured.
    """

    id: str
    kind: str
    """``NQFIN_DIRECT_LICENSE``, ``NQFIN_ENTERPRISE_POOL``,
    ``NQFIN_EVENT_PASS`` or ``NQFIN_COMPETITION_PACKAGE``."""

    competitions: frozenset[str]
    territories: frozenset[str]
    live_view: bool = True
    replay: bool = False
    record: bool = False
    export_clip: bool = False
    multiview: bool = False
    telestration_overlay: bool = True
    commercial_use: bool = False
    """Whether the agreement covers business use. A personal-viewing licence
    used in a newsroom is a breach, and the flag exists so that is refusable
    rather than merely discouraged."""

    max_concurrent_seats: int = 1
    max_concurrent_streams: int | None = None
    """How many streams may play at once.

    A different question from `max_concurrent_seats`: one device on one seat
    can still open twenty tiles, so a device limit answers nothing about a
    multiview workspace.

    **`None` means no stream grant can be inferred, never "unlimited".** A
    provider that did not state a number has not granted one, and reading
    absence as permission is how a twenty-tile grid ends up claiming a licence
    nobody holds. `stream_capacity()` is the only reader, and it fails closed.
    """

    expires_at: datetime | None = None

    def active_at(self, moment: datetime) -> bool:
        return self.expires_at is None or moment < self.expires_at

    def grants(self, action: ViewingAction) -> bool:
        return {
            ViewingAction.LIVE_VIEW: self.live_view,
            ViewingAction.REPLAY: self.replay,
            ViewingAction.RECORD: self.record,
            ViewingAction.EXPORT_CLIP: self.export_clip,
            ViewingAction.MULTIVIEW: self.multiview,
            ViewingAction.TELESTRATION_OVERLAY: self.telestration_overlay,
        }[action]

    def stream_capacity(self) -> int:
        """How many streams this grant permits at once. Fails closed.

        Without `multiview` the answer is one, whatever the number says: a grant
        that does not permit multiview permits one stream by definition, and a
        `max_concurrent_streams` beside a false `multiview` is a number that
        never applies.

        With `multiview` and no number, the answer is **one** — not unlimited,
        and not zero. The rights holder granted the feature and stated no
        capacity, which is not the same as granting capacity, so multiview adds
        nothing here and every tile past the first is refused.

        It is not zero, and this corrects the answer given when nothing yet read
        it. Zero would deny the single stream the same grant licenses through
        `live_view` or `replay`, so setting the multiview flag would *remove* a
        member's video — a permission taking a capability away. That is not the
        cautious direction, it is a contradiction that happens to fail safe.
        One is the largest number consistent with what was actually stated.

        Capacity can never open a stream nobody licensed, whatever it returns:
        an action still has to pass `grants()` and the tier check. This bounds
        how many, never whether.
        """
        if not self.multiview:
            return 1
        return self.max_concurrent_streams or 1


@dataclass(frozen=True, slots=True)
class CustomerSession:
    """A signed-in browser. The token is never stored, only its digest."""

    customer_id: CustomerId
    token_hash: str
    created_at: datetime
    expires_at: datetime
    id: SessionId = field(default_factory=new_session_id)
    device_id: DeviceId | None = None
    user_agent: str = ""
    revoked_at: datetime | None = None

    def active_at(self, moment: datetime) -> bool:
        if self.revoked_at is not None and self.revoked_at <= moment:
            return False
        return moment < self.expires_at


@dataclass(frozen=True, slots=True)
class ConsentRecord:
    """What a customer agreed to, when, and to which version.

    Insert-only like everything else here. Consent that can be edited is not
    consent, and "what were they shown when they agreed" has to stay answerable.
    """

    customer_id: CustomerId
    purpose: str
    document_version: str
    granted: bool
    recorded_at: datetime


__all__ = [
    "STREAM_CONSUMING_ACTIONS",
    "TIER_CAPABILITIES",
    "TIER_VIEWING_ACTIONS",
    "AccountStatus",
    "ConnectionId",
    "ConsentRecord",
    "CustomerAccount",
    "CustomerId",
    "CustomerSession",
    "DecisionOutcome",
    "DeliveryMode",
    "DeviceId",
    "GrantUsage",
    "MembershipSubscription",
    "MembershipTier",
    "NqfinContentEntitlement",
    "OrganisationId",
    "PlatformCapability",
    "ProviderConnection",
    "ProviderConnectionState",
    "ProviderEntitlement",
    "ProviderId",
    "ReasonCode",
    "RightsCompetitionId",
    "SessionId",
    "ViewingAction",
    "new_connection_id",
    "new_customer_id",
    "new_device_id",
    "new_session_id",
]
