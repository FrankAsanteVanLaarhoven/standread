"""What NQ-FIN sells, what a member asked for, and the gap between them.

Three things are kept apart here, and the separation is the point:

* **A plan** is what is on offer. Configuration, not stored state.
* **A subscription** is what a member actually holds. Append-only, so "what
  tier were they on when this decision was made" survives a downgrade.
* **A request** is what a member asked for. It changes nothing.

Submitting a request must never move a tier. Only an authorised assignment
appends a subscription, and keeping requests in a different table from
subscriptions makes that structural rather than a rule somebody has to
remember. A product that let a request grant its own upgrade would be selling
access on the honour system.

**No prices are invented.** Nothing here has been priced, and a plausible
number is the one claim on a membership surface a reader would act on
financially.
"""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from datetime import datetime
from enum import StrEnum, unique

from nqfin.customers.models import TIER_CAPABILITIES, CustomerId, MembershipTier, PlatformCapability


@unique
class CommercialState(StrEnum):
    """Where a plan stands commercially. Never inferred from its name."""

    CURRENT = "CURRENT"
    AVAILABLE = "AVAILABLE"
    REQUEST_SUBMITTED = "REQUEST_SUBMITTED"
    SALES_REVIEW_REQUIRED = "SALES_REVIEW_REQUIRED"
    NOT_YET_PRICED = "NOT_YET_PRICED"
    UNAVAILABLE = "UNAVAILABLE"


@unique
class RequestType(StrEnum):
    UPGRADE = "UPGRADE"
    PROFESSIONAL_ACCESS = "PROFESSIONAL_ACCESS"
    ENTERPRISE_CONTACT = "ENTERPRISE_CONTACT"


@unique
class RequestStatus(StrEnum):
    SUBMITTED = "SUBMITTED"
    UNDER_REVIEW = "UNDER_REVIEW"
    APPROVED = "APPROVED"
    DECLINED = "DECLINED"
    WITHDRAWN = "WITHDRAWN"


@unique
class RequestMode(StrEnum):
    """How a member moves toward a plan, when they can at all."""

    #: Already on it.
    NONE = "NONE"
    #: A request that a human reviews. There is no self-service path.
    REQUEST_ACCESS = "REQUEST_ACCESS"
    #: Needs a conversation before anything is decided.
    CONTACT_SALES = "CONTACT_SALES"


@dataclass(frozen=True, slots=True)
class MembershipPlan:
    """One plan on offer.

    Capabilities come from `TIER_CAPABILITIES`, the same mapping the rights
    engine consults. Listing them separately here would be a second answer to
    "what does this tier include", and the two would drift.
    """

    plan_id: str
    name: str
    summary: str
    tier: MembershipTier
    capabilities: tuple[str, ...]
    price_display: str
    request_mode: RequestMode


#: Deliberately no numbers. `price_display` says what is true — that nothing has
#: been priced — rather than a figure somebody would plan around.
_PLAN_COPY: dict[MembershipTier, tuple[str, str, str, RequestMode]] = {
    MembershipTier.FREE: (
        "Free",
        "Follow the game with the evidence attached.",
        "Free",
        RequestMode.NONE,
    ),
    MembershipTier.FAN_PREMIUM: (
        "Fan Premium",
        "For readers who want the full evidence trail.",
        "Not yet priced",
        RequestMode.REQUEST_ACCESS,
    ),
    MembershipTier.PROFESSIONAL: (
        "Professional",
        "For journalists, analysts and agents who have to be right.",
        "Not yet priced",
        RequestMode.REQUEST_ACCESS,
    ),
    MembershipTier.ENTERPRISE: (
        "Enterprise",
        "For clubs, broadcasters and newsrooms.",
        "Contact sales",
        RequestMode.CONTACT_SALES,
    ),
}


def plan_catalogue() -> tuple[MembershipPlan, ...]:
    """Every plan, in tier order."""
    return tuple(
        MembershipPlan(
            plan_id=tier.value,
            name=name,
            summary=summary,
            tier=tier,
            capabilities=tuple(sorted(c.value for c in TIER_CAPABILITIES.get(tier, frozenset()))),
            price_display=price,
            request_mode=mode,
        )
        for tier, (name, summary, price, mode) in _PLAN_COPY.items()
    )


def commercial_state(
    plan: MembershipPlan,
    *,
    current: MembershipTier,
    pending: frozenset[MembershipTier],
) -> CommercialState:
    """Where this plan stands for this member.

    Order matters. Being on a plan outranks having asked for it, which outranks
    how it is sold — otherwise a member who requested an upgrade and received it
    would still be told their request is outstanding.
    """
    if plan.tier is current:
        return CommercialState.CURRENT
    if plan.tier in pending:
        return CommercialState.REQUEST_SUBMITTED
    if plan.request_mode is RequestMode.CONTACT_SALES:
        return CommercialState.SALES_REVIEW_REQUIRED
    if plan.price_display == "Not yet priced":
        return CommercialState.NOT_YET_PRICED
    return CommercialState.AVAILABLE


@dataclass(frozen=True, slots=True)
class AccessRequest:
    """What a member asked for, and what became of it."""

    id: str
    customer_id: CustomerId
    request_type: RequestType
    current_tier: MembershipTier
    requested_tier: MembershipTier
    status: RequestStatus
    submitted_at: datetime
    updated_at: datetime
    reason: str | None = None
    organisation_name: str | None = None
    contact_context: str | None = None

    @property
    def open(self) -> bool:
        """Still awaiting an answer. Withdrawn and decided requests are not."""
        return self.status in {RequestStatus.SUBMITTED, RequestStatus.UNDER_REVIEW}


def payload_digest(
    *,
    request_type: RequestType,
    requested_tier: MembershipTier,
    reason: str | None,
    organisation_name: str | None,
    contact_context: str | None,
) -> str:
    """A stable fingerprint of what was asked.

    Two submissions under one idempotency key are the same request only if they
    say the same thing. Returning the original for a *different* payload would
    silently discard the second, so the digest is what turns that into a
    conflict the caller is told about.
    """
    canonical = json.dumps(
        {
            "request_type": request_type.value,
            "requested_tier": requested_tier.value,
            "reason": reason,
            "organisation_name": organisation_name,
            "contact_context": contact_context,
        },
        sort_keys=True,
        separators=(",", ":"),
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


#: Which tier each kind of request is asking for. A request type that could name
#: any tier would let a caller ask for Enterprise through the upgrade route and
#: skip the review that Enterprise exists to require.
REQUEST_TARGET: dict[RequestType, MembershipTier | None] = {
    RequestType.UPGRADE: None,  # caller names it, validated against the catalogue
    RequestType.PROFESSIONAL_ACCESS: MembershipTier.PROFESSIONAL,
    RequestType.ENTERPRISE_CONTACT: MembershipTier.ENTERPRISE,
}


def capabilities_of(tier: MembershipTier) -> tuple[PlatformCapability, ...]:
    return tuple(sorted(TIER_CAPABILITIES.get(tier, frozenset())))


__all__ = [
    "REQUEST_TARGET",
    "AccessRequest",
    "CommercialState",
    "MembershipPlan",
    "RequestMode",
    "RequestStatus",
    "RequestType",
    "capabilities_of",
    "commercial_state",
    "payload_digest",
    "plan_catalogue",
]
