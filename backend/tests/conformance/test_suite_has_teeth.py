"""Proof that the conformance suite catches bad adapters.

A suite nobody has tried to fool is a checklist, not a control. Each adapter
below is broken in a way a real implementation could plausibly be broken - and
each break is subtle enough to survive code review, which is exactly why the
check has to exist rather than the convention.

If one of these stops failing, the corresponding check has rotted.
"""

from __future__ import annotations

from dataclasses import dataclass, replace
from datetime import UTC, datetime

import pytest

from nqfin.domain.enums import EvidenceKind, PublicationPermission, SourceDirectness
from nqfin.ingestion.adapter import AdapterCapabilities
from nqfin.ingestion.adapters import SocialPostAdapter
from nqfin.ingestion.models import IngestionRecord, RawItem
from tests.conformance.cases import (
    PUBLISHED_AT,
    check_derivation_declaration_is_honoured,
    check_directness_declaration_is_honoured,
    check_kind_is_declared,
    check_normalisation_is_deterministic,
    check_obtained_at_is_the_publication_time,
    check_reliability_prior_is_not_invented,
)

RAW = RawItem(
    provider="social",
    external_id="post-2",
    text="Deal is done.",
    author_handle="reporter_b",
    author_organisation="outlet-b",
    published_at=PUBLISHED_AT,
    repost_of_external_id="post-1",
)


@dataclass(frozen=True, slots=True)
class DerivationDroppingAdapter:
    """Claims to support derivation, then drops it.

    The realistic version of this bug: a provider stops populating the
    repost field after an API change, nobody notices, and every republication
    starts counting as an independent origin.
    """

    provider: str = "social"

    @property
    def capabilities(self) -> AdapterCapabilities:
        return SocialPostAdapter().capabilities

    def normalise(self, raw: RawItem) -> IngestionRecord:
        record = SocialPostAdapter().normalise(raw)
        return IngestionRecord(
            source=record.source,
            evidence=replace(record.evidence, derived_from_external_keys=()),
        )


@dataclass(frozen=True, slots=True)
class ClockReadingAdapter:
    """Stamps ingestion time instead of publication time."""

    provider: str = "social"

    @property
    def capabilities(self) -> AdapterCapabilities:
        return SocialPostAdapter().capabilities

    def normalise(self, raw: RawItem) -> IngestionRecord:
        record = SocialPostAdapter().normalise(raw)
        return IngestionRecord(
            source=record.source,
            evidence=replace(record.evidence, obtained_at=datetime.now(UTC)),
        )


@dataclass(frozen=True, slots=True)
class PriorInventingAdapter:
    """Assigns a high prior because the source 'looks reliable'."""

    provider: str = "social"

    @property
    def capabilities(self) -> AdapterCapabilities:
        return SocialPostAdapter().capabilities

    def normalise(self, raw: RawItem) -> IngestionRecord:
        record = SocialPostAdapter().normalise(raw)
        return IngestionRecord(
            source=replace(record.source, reliability_prior=0.95), evidence=record.evidence
        )


@dataclass(frozen=True, slots=True)
class AggregatorLaunderingAdapter:
    """Marks a declared aggregator as an ordinary indirect source.

    The most dangerous break in the file: it makes wire republication look like
    independent reporting, which manufactures corroboration out of nothing.
    """

    provider: str = "social"

    @property
    def capabilities(self) -> AdapterCapabilities:
        return SocialPostAdapter().capabilities

    def normalise(self, raw: RawItem) -> IngestionRecord:
        record = SocialPostAdapter().normalise(raw)
        return IngestionRecord(
            source=replace(record.source, directness=SourceDirectness.INDIRECT),
            evidence=record.evidence,
        )


@dataclass(frozen=True, slots=True)
class KindWideningAdapter:
    """Labels a social post as an official announcement.

    Would let any post confirm a claim on its own.
    """

    provider: str = "social"

    @property
    def capabilities(self) -> AdapterCapabilities:
        return AdapterCapabilities(
            supports_derivation=True,
            permitted_kinds=frozenset({EvidenceKind.SOCIAL_POST}),
            permitted_permissions=frozenset({PublicationPermission.PUBLISHABLE}),
            may_emit_direct_sources=True,
        )

    def normalise(self, raw: RawItem) -> IngestionRecord:
        record = SocialPostAdapter().normalise(raw)
        return IngestionRecord(
            source=record.source,
            evidence=replace(record.evidence, kind=EvidenceKind.OFFICIAL_ANNOUNCEMENT),
        )


class TestTheSuiteCatchesBrokenAdapters:
    def test_a_dropped_derivation_link_is_caught(self):
        with pytest.raises(AssertionError, match="apparent independent corroboration"):
            check_derivation_declaration_is_honoured(DerivationDroppingAdapter(), RAW)

    def test_a_substituted_clock_is_caught(self):
        with pytest.raises(AssertionError, match="Recency scoring"):
            check_obtained_at_is_the_publication_time(ClockReadingAdapter(), RAW)

    def test_an_invented_reliability_prior_is_caught(self):
        with pytest.raises(AssertionError, match="audited accuracy record"):
            check_reliability_prior_is_not_invented(PriorInventingAdapter(), RAW)

    def test_laundering_an_aggregator_is_caught(self):
        aggregator_raw = replace(RAW, author_is_aggregator=True)
        with pytest.raises(AssertionError, match="AGGREGATOR"):
            check_directness_declaration_is_honoured(AggregatorLaunderingAdapter(), aggregator_raw)

    def test_widening_the_evidence_kind_is_caught(self):
        with pytest.raises(AssertionError, match="not in its declared kinds"):
            check_kind_is_declared(KindWideningAdapter(), RAW)

    def test_a_nondeterministic_adapter_is_caught(self):
        with pytest.raises(AssertionError, match="not deterministic"):
            check_normalisation_is_deterministic(ClockReadingAdapter(), RAW)


class TestTheHonestAdapterStillPasses:
    """Guards against the opposite failure: checks so strict that a correct
    adapter cannot satisfy them, which would push people to weaken the suite."""

    def test_the_reference_adapter_passes_every_check_the_broken_ones_fail(self):
        adapter = SocialPostAdapter()
        check_derivation_declaration_is_honoured(adapter, RAW)
        check_obtained_at_is_the_publication_time(adapter, RAW)
        check_reliability_prior_is_not_invented(adapter, RAW)
        check_directness_declaration_is_honoured(adapter, replace(RAW, author_is_aggregator=True))
        check_kind_is_declared(adapter, RAW)
        check_normalisation_is_deterministic(adapter, RAW)
