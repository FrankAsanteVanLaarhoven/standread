"""What a customer may watch, and every way the answer must be no.

Most of this file is refusals. That is the shape of a correct rights engine: the
allow path is one conjunction and the deny paths are everything else, and every
one of them ends in metadata rather than in video somebody was not licensed to
see.

The distinction under test throughout: **membership tier is what NQ-FIN sells;
content entitlement is what somebody else licensed.** Neither implies the other,
and collapsing them is the mistake that ends in a rights letter.
"""

from __future__ import annotations

from dataclasses import replace
from datetime import UTC, datetime, timedelta

import pytest

from nqfin.customers.models import (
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
    ProviderEntitlement,
    ProviderId,
    ReasonCode,
    ViewingAction,
)
from nqfin.customers.rights import RightsRequest, capabilities_for
from nqfin.customers.rights import decide as _decide

NOW = datetime(2026, 8, 4, 15, 0, tzinfo=UTC)

#: A structurally valid hash of nothing. These tests never verify a password;
#: the rights engine does not read the field, and a real hash here would take
#: 32 MB and a few milliseconds per fixture for no assertion at all.
UNUSABLE_HASH = "scrypt$1$1$1$x$y"
GB, US = "GB", "US"
LEAGUE = "cmp_league"


def account(status: AccountStatus = AccountStatus.ACTIVE) -> CustomerAccount:
    return CustomerAccount(
        email="member@example.test",
        password_hash=UNUSABLE_HASH,
        status=status,
        verified_at=NOW - timedelta(days=1),
    )


def ask(
    tier: MembershipTier = MembershipTier.FAN_PREMIUM,
    action: ViewingAction = ViewingAction.LIVE_VIEW,
    *,
    status: AccountStatus = AccountStatus.ACTIVE,
    jurisdiction: str = GB,
    competition: str = LEAGUE,
    commercial: bool = False,
    device: str | None = "dev_1",
) -> RightsRequest:
    """A request that names its device by default.

    Because one that does not cannot be held to a device limit: the slot it
    would take carries no device, so `count(distinct device_id)` never sees it
    and the seat limit reads zero however many streams are running. That is the
    same defect as the `active_device_count` default this milestone removed, and
    `decide` now refuses it rather than passing it. A helper that left the device
    unnamed would make every allow-path test below assert nothing.
    """
    return RightsRequest(
        customer=account(status),
        tier=tier,
        fixture_id="fix_1",
        competition_id=competition,
        jurisdiction=jurisdiction,
        requested_action=action,
        device_id=device,
        commercial_use=commercial,
        usage={},
        at=NOW,
    )


def decide(request, *, connections=(), licences=(), used=None):
    """Resolve, with usage supplied for every grant — exactly as the route does.

    `RightsRequest.usage` is required and keyed per grant, so this fills an
    entry for each grant under test and leaves it at zero unless the test is
    exercising a limit. That zero is a statement that nothing is in use, made by
    the caller, rather than a default nobody set: the predecessor of this field
    defaulted to `0`, the production route never supplied it, and every
    concurrency limit in this file passed while governing nothing.

    A key for a grant that was not passed is refused rather than ignored. A test
    that thinks it is exhausting a licence, and is in fact naming an identifier
    nothing reads, asserts nothing at all.
    """
    remaining = dict(used or {})
    usage = {c.id: remaining.pop(c.id, GrantUsage(devices=0, streams=0)) for c in connections}
    usage.update(
        {
            licence.id: remaining.pop(licence.id, GrantUsage(devices=0, streams=0))
            for licence in licences
        }
    )
    assert not remaining, f"usage named for grants not under test: {sorted(remaining)}"
    return _decide(replace(request, usage=usage), connections=connections, licences=licences)


def linked(**overrides) -> ProviderConnection:
    fields = {
        "provider_id": ProviderId("sandbox-provider"),
        "competitions": frozenset({LEAGUE}),
        "territories": frozenset({GB}),
        "live_view": True,
        "replay": True,
        "telestration_overlay": True,
        "max_concurrent_devices": 2,
        "verified_at": NOW - timedelta(hours=1),
        "expires_at": NOW + timedelta(days=30),
    }
    fields.update(overrides)
    entitlement = ProviderEntitlement(**fields)  # type: ignore[arg-type]
    return ProviderConnection(
        customer_id=account().id,
        provider_id=ProviderId("sandbox-provider"),
        state=ProviderConnectionState.ENTITLEMENT_VERIFIED,
        entitlement=entitlement,
        linked_at=NOW - timedelta(days=2),
    )


def licence(**overrides) -> NqfinContentEntitlement:
    defaults = {
        "id": "lic_1",
        "kind": "NQFIN_DIRECT_LICENSE",
        "competitions": frozenset({LEAGUE}),
        "territories": frozenset({GB}),
        "live_view": True,
        "replay": True,
        "multiview": True,
        "max_concurrent_seats": 3,
        "expires_at": NOW + timedelta(days=30),
    }
    defaults.update(overrides)
    return NqfinContentEntitlement(**defaults)  # type: ignore[arg-type]


class TestTheAllowPath:
    def test_a_linked_provider_grants_what_the_provider_granted(self):
        decision = decide(ask(), connections=[linked()])

        assert decision.decision is DecisionOutcome.ALLOW
        assert decision.mode is DeliveryMode.PROVIDER_PLAYER
        assert decision.provider == "sandbox-provider"
        assert decision.permissions["live_view"] is True

    def test_an_nqfin_licence_is_preferred_over_a_provider_link(self):
        """Where NQ-FIN holds the right it controls playback and can offer more."""
        decision = decide(
            ask(MembershipTier.PROFESSIONAL), connections=[linked()], licences=[licence()]
        )

        assert decision.mode is DeliveryMode.NQFIN_LICENSED
        assert decision.entitlement_id == "lic_1"

    def test_the_decision_carries_its_expiry(self):
        decision = decide(ask(), connections=[linked()])

        assert decision.expires_at == NOW + timedelta(days=30)


class TestMembershipAloneGrantsNoVideo:
    """The first of the two confusions this engine exists to prevent."""

    @pytest.mark.parametrize("tier", list(MembershipTier))
    def test_no_tier_grants_video_without_an_entitlement(self, tier):
        decision = decide(ask(tier))

        assert decision.decision is DecisionOutcome.FALLBACK
        assert decision.mode is DeliveryMode.METADATA_ONLY
        assert decision.permissions["live_view"] is False

    def test_an_enterprise_member_with_nothing_licensed_gets_metadata(self):
        decision = decide(ask(MembershipTier.ENTERPRISE))

        assert decision.mode is DeliveryMode.METADATA_ONLY
        assert ReasonCode.NO_APPLICABLE_VIDEO_ENTITLEMENT in decision.reason_codes

    def test_the_fallback_still_offers_what_is_not_licensed_video(self):
        decision = decide(ask(MembershipTier.FREE))

        assert decision.permissions["live_score"] is True
        assert decision.permissions["text_commentary"] is True
        assert decision.permissions["basic_analysis"] is True


class TestEntitlementAloneGrantsNoTools:
    """The mirror confusion, and the one more likely to be got wrong.

    A broadcaster licenses content. It does not license NQ-FIN's tactical board,
    multiview or clipping — those are things NQ-FIN sells, and a Free member who
    links a subscription does not thereby buy them.
    """

    def test_a_free_member_with_a_linked_provider_gets_no_video_tools(self):
        decision = decide(ask(MembershipTier.FREE), connections=[linked()])

        assert decision.mode is DeliveryMode.METADATA_ONLY
        assert ReasonCode.MEMBERSHIP_TIER_INSUFFICIENT in decision.reason_codes

    def test_multiview_needs_the_tier_even_when_the_provider_permits_it(self):
        decision = decide(
            ask(MembershipTier.FAN_PREMIUM, ViewingAction.MULTIVIEW),
            connections=[linked(multiview=True)],
        )

        assert decision.decision is DecisionOutcome.FALLBACK
        assert ReasonCode.MEMBERSHIP_TIER_INSUFFICIENT in decision.reason_codes

    def test_a_professional_member_may_ask_for_multiview(self):
        decision = decide(
            ask(MembershipTier.PROFESSIONAL, ViewingAction.MULTIVIEW),
            connections=[linked(multiview=True)],
        )

        assert decision.decision is DecisionOutcome.ALLOW


class TestEveryRefusalFailsClosed:
    def test_an_expired_entitlement_is_refused(self):
        decision = decide(ask(), connections=[linked(expires_at=NOW - timedelta(days=1))])

        assert decision.mode is DeliveryMode.METADATA_ONLY
        assert ReasonCode.ENTITLEMENT_EXPIRED in decision.reason_codes

    def test_the_wrong_territory_is_refused(self):
        decision = decide(ask(jurisdiction=US), connections=[linked()])

        assert decision.mode is DeliveryMode.METADATA_ONLY
        assert ReasonCode.TERRITORY_NOT_COVERED in decision.reason_codes

    def test_an_uncovered_competition_is_refused(self):
        decision = decide(ask(competition="cmp_other"), connections=[linked()])

        assert ReasonCode.COMPETITION_NOT_COVERED in decision.reason_codes

    def test_recording_is_denied_unless_explicitly_permitted(self):
        """Viewing, recording and export are three grants. A member entitled to
        watch is not thereby entitled to keep a copy."""
        decision = decide(
            ask(MembershipTier.PROFESSIONAL, ViewingAction.RECORD), connections=[linked()]
        )

        assert decision.decision is DecisionOutcome.FALLBACK
        assert ReasonCode.ACTION_NOT_GRANTED in decision.reason_codes

    def test_export_is_denied_unless_explicitly_permitted(self):
        decision = decide(
            ask(MembershipTier.PROFESSIONAL, ViewingAction.EXPORT_CLIP), connections=[linked()]
        )

        assert decision.permissions["export_clip"] is False

    def test_the_device_limit_is_enforced(self):
        connection = linked()

        decision = decide(
            ask(),
            connections=[connection],
            used={connection.id: GrantUsage(devices=2, streams=0)},
        )

        assert ReasonCode.CONCURRENCY_LIMIT_REACHED in decision.reason_codes

    def test_a_personal_licence_refuses_commercial_use(self):
        """A personal-viewing licence used in a newsroom is a breach."""
        decision = decide(
            ask(MembershipTier.PROFESSIONAL, commercial=True),
            licences=[licence(commercial_use=False)],
        )

        assert decision.mode is DeliveryMode.METADATA_ONLY
        assert ReasonCode.COMMERCIAL_USE_NOT_PERMITTED in decision.reason_codes

    def test_a_commercial_licence_permits_it(self):
        decision = decide(
            ask(MembershipTier.ENTERPRISE, commercial=True),
            licences=[licence(commercial_use=True)],
        )

        assert decision.decision is DecisionOutcome.ALLOW

    @pytest.mark.parametrize(
        "status",
        [
            AccountStatus.PENDING_VERIFICATION,
            AccountStatus.SUSPENDED,
            AccountStatus.DELETION_REQUESTED,
        ],
    )
    def test_an_account_not_in_good_standing_learns_only_that(self, status):
        """It should not also learn what is in the catalogue."""
        decision = decide(ask(status=status), connections=[linked()], licences=[licence()])

        assert decision.reason_codes == (ReasonCode.ACCOUNT_NOT_ACTIVE,)
        assert decision.provider is None
        assert decision.entitlement_id is None

    def test_a_connection_awaiting_reauthentication_is_refused_and_says_so(self):
        connection = ProviderConnection(
            customer_id=account().id,
            provider_id=ProviderId("sandbox-provider"),
            state=ProviderConnectionState.REAUTHENTICATION_REQUIRED,
            entitlement=linked().entitlement,
        )

        decision = decide(ask(), connections=[connection])

        assert ReasonCode.PROVIDER_REAUTHENTICATION_REQUIRED in decision.reason_codes

    @pytest.mark.parametrize(
        "state",
        [
            ProviderConnectionState.AVAILABLE_TO_LINK,
            ProviderConnectionState.AUTHORIZATION_PENDING,
            ProviderConnectionState.LINKED,
            ProviderConnectionState.ENTITLEMENT_EXPIRED,
            ProviderConnectionState.METADATA_ONLY,
        ],
    )
    def test_only_a_verified_entitlement_grants_anything(self, state):
        """`LINKED` is deliberately not enough. A link means the customer
        authorised us; it does not mean the provider said what they may watch."""
        connection = ProviderConnection(
            customer_id=account().id,
            provider_id=ProviderId("sandbox-provider"),
            state=state,
            entitlement=linked().entitlement,
        )

        decision = decide(ask(), connections=[connection])

        assert decision.decision is not DecisionOutcome.ALLOW


class TestTheContract:
    def test_permissions_are_exhaustive_never_partial(self):
        """A consumer treating a missing key as permission would invert the
        whole contract, so nothing is ever omitted."""
        for decision in (
            decide(ask(), connections=[linked()]),
            decide(ask(MembershipTier.FREE)),
        ):
            for action in ViewingAction:
                assert action.value.lower() in decision.permissions

    def test_reasons_do_not_repeat(self):
        decision = decide(
            ask(),
            connections=[
                linked(expires_at=NOW - timedelta(days=1)),
                linked(expires_at=NOW - timedelta(days=2)),
            ],
        )

        assert decision.reason_codes.count(ReasonCode.ENTITLEMENT_EXPIRED) == 1

    def test_metadata_is_a_fallback_not_a_denial(self):
        """A first-class product state. Rendering it as failure would invite
        somebody to fill the gap from elsewhere."""
        decision = decide(ask(MembershipTier.FREE))

        assert decision.decision is DecisionOutcome.FALLBACK
        assert decision.decision is not DecisionOutcome.DENY

    def test_allows_video_is_the_single_predicate_a_player_may_branch_on(self):
        assert decide(ask(), connections=[linked()]).allows_video is True
        assert decide(ask(MembershipTier.FREE)).allows_video is False


class TestTierCapabilities:
    def test_capabilities_grow_with_the_tier(self):
        assert capabilities_for(MembershipTier.FREE) < capabilities_for(MembershipTier.FAN_PREMIUM)
        assert capabilities_for(MembershipTier.FAN_PREMIUM) < capabilities_for(
            MembershipTier.PROFESSIONAL
        )
        assert capabilities_for(MembershipTier.PROFESSIONAL) <= capabilities_for(
            MembershipTier.ENTERPRISE
        )

    def test_report_export_is_professional_and_above(self):
        assert PlatformCapability.REPORT_EXPORT not in capabilities_for(MembershipTier.FAN_PREMIUM)
        assert PlatformCapability.REPORT_EXPORT in capabilities_for(MembershipTier.PROFESSIONAL)

    def test_provider_linking_is_not_a_free_capability(self):
        assert PlatformCapability.PROVIDER_LINKING not in capabilities_for(MembershipTier.FREE)

    def test_every_tier_is_ordered(self):
        assert MembershipTier.ENTERPRISE.at_least(MembershipTier.PROFESSIONAL)
        assert not MembershipTier.FREE.at_least(MembershipTier.FAN_PREMIUM)
