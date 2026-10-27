"""Adapters under conformance test.

Adding an adapter means adding one entry here. The suite then runs every check
against it automatically, so a new provider cannot ship without meeting the
contract.
"""

from __future__ import annotations

from nqfin.ingestion.adapters import (
    LicensedFeedAdapter,
    OfficialAnnouncementAdapter,
    SocialPostAdapter,
)
from nqfin.ingestion.models import RawItem
from tests.conformance.cases import PUBLISHED_AT, AdapterUnderTest

REGISTRY: tuple[AdapterUnderTest, ...] = (
    AdapterUnderTest(
        name="social",
        adapter=SocialPostAdapter(),
        raw=RawItem(
            provider="social",
            external_id="post-2",
            text="Deal is done, medical tomorrow.",
            author_handle="reporter_b",
            author_display_name="Reporter B",
            author_organisation="outlet-b",
            published_at=PUBLISHED_AT,
            content_hash="sha256:abc",
            repost_of_external_id="post-1",
            cites_external_ids=("post-0",),
        ),
    ),
    AdapterUnderTest(
        name="licensed_feed",
        adapter=LicensedFeedAdapter(),
        # Declares derivation parents deliberately: an adapter that says it
        # cannot see provenance must drop them rather than invent them.
        raw=RawItem(
            provider="licensed_feed",
            external_id="transfer-998",
            text="Player X registered with Club Y.",
            author_handle="feed",
            author_is_party=True,
            published_at=PUBLISHED_AT,
            content_hash="sha256:def",
            cites_external_ids=("some-upstream-record",),
        ),
    ),
    AdapterUnderTest(
        name="official",
        adapter=OfficialAnnouncementAdapter(),
        raw=RawItem(
            provider="official",
            external_id="release-77",
            text="Club Y is delighted to announce the signing of Player X.",
            author_handle="clubY",
            author_display_name="Club Y",
            author_organisation="club-y",
            author_is_party=True,
            published_at=PUBLISHED_AT,
            content_hash="sha256:ghi",
            cites_external_ids=("press-kit-3",),
        ),
    ),
)
