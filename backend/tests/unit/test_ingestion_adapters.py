"""Adapter refusals.

What an adapter does with a payload it cannot represent faithfully matters more
than what it does with a clean one. Silently downgrading is the dangerous
behaviour: a misconfigured feed that quietly stops emitting official
announcements stops confirming anything, and nobody notices for weeks.
"""

from __future__ import annotations

import pytest

from nqfin.domain.enums import EvidenceKind, SourceDirectness
from nqfin.ingestion.adapter import AdapterError, namespaced
from nqfin.ingestion.adapters import (
    LicensedFeedAdapter,
    OfficialAnnouncementAdapter,
    SocialPostAdapter,
)
from nqfin.ingestion.models import RawItem
from tests.conftest import T0


def _raw(**kwargs) -> RawItem:  # type: ignore[no-untyped-def]
    base = {
        "provider": "p",
        "external_id": "1",
        "text": "some text",
        "author_handle": "handle",
        "published_at": T0,
    }
    base.update(kwargs)
    return RawItem(**base)  # type: ignore[arg-type]


class TestNamespacing:
    def test_a_missing_component_is_an_error(self):
        with pytest.raises(AdapterError):
            namespaced("", "1")
        with pytest.raises(AdapterError):
            namespaced("p", "")


class TestSocialAdapter:
    def test_an_unattributable_post_is_refused(self):
        with pytest.raises(AdapterError, match="cannot attribute"):
            SocialPostAdapter().normalise(_raw(author_handle=""))

    def test_an_empty_post_still_gets_a_readable_summary(self):
        record = SocialPostAdapter().normalise(_raw(text="   ", external_id="post-9"))
        assert "post-9" in record.evidence.summary

    def test_a_party_account_is_direct(self):
        record = SocialPostAdapter().normalise(_raw(author_is_party=True))
        assert record.source.directness is SourceDirectness.DIRECT

    def test_an_aggregator_beats_a_party_claim(self):
        """If a payload claims both, the safer reading wins. An aggregator that
        also claims to be a party is a misconfiguration, and treating it as
        DIRECT would let republication confirm things."""
        record = SocialPostAdapter().normalise(
            _raw(author_is_party=True, author_is_aggregator=True)
        )
        assert record.source.directness is SourceDirectness.AGGREGATOR

    def test_an_ordinary_reporter_is_indirect(self):
        record = SocialPostAdapter().normalise(_raw())
        assert record.source.directness is SourceDirectness.INDIRECT

    def test_a_long_post_is_truncated_not_rejected(self):
        record = SocialPostAdapter().normalise(_raw(text="x" * 5000))
        assert len(record.evidence.summary) <= 2000


class TestOfficialAdapter:
    def test_a_payload_not_from_a_party_is_refused_not_downgraded(self):
        """Refusing is louder than downgrading, and this adapter's output can
        confirm a claim on its own."""
        with pytest.raises(AdapterError, match="must not guess"):
            OfficialAnnouncementAdapter().normalise(_raw(author_is_party=False))

    def test_an_aggregator_cannot_republish_an_announcement_into_existence(self):
        with pytest.raises(AdapterError, match="republished into existence"):
            OfficialAnnouncementAdapter().normalise(
                _raw(author_is_party=True, author_is_aggregator=True)
            )

    def test_a_valid_release_is_documentary(self):
        record = OfficialAnnouncementAdapter().normalise(
            _raw(author_is_party=True, author_organisation="club-y")
        )
        assert record.evidence.kind is EvidenceKind.OFFICIAL_ANNOUNCEMENT
        assert record.source.organisation_id == "club-y"

    def test_the_handle_is_the_fallback_organisation(self):
        record = OfficialAnnouncementAdapter().normalise(_raw(author_is_party=True))
        assert record.source.organisation_id == "handle"


class TestLicensedFeedAdapter:
    def test_a_record_is_attributed_to_the_feed_not_the_payload_author(self):
        """The feed is the source. Who the provider names inside a record is
        not a source we can verify."""
        adapter = LicensedFeedAdapter(feed_name="example feed", organisation_id="example")
        record = adapter.normalise(_raw(author_handle="someone_else"))
        assert record.source.organisation_id == "example"
        assert record.source.display_name == "example feed"

    def test_derivation_is_dropped_because_it_cannot_be_seen(self):
        record = LicensedFeedAdapter().normalise(
            _raw(cites_external_ids=("upstream-1", "upstream-2"))
        )
        assert record.evidence.derived_from_external_keys == ()

    def test_an_empty_record_still_gets_a_summary(self):
        record = LicensedFeedAdapter().normalise(_raw(text="", external_id="t-5"))
        assert "t-5" in record.evidence.summary
