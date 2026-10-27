"""Reference adapters for the three source shapes NQ-FIN ingests.

No network calls and no credentials. Each adapter is a pure translation from a
provider payload to an ingestion record, which is the whole surface the
conformance suite needs to hold it to. Wiring a real provider means fetching
payloads into :class:`~nqfin.ingestion.models.RawItem` and reusing the
translation below - the part that has to be correct stays under test.
"""

from __future__ import annotations

from dataclasses import dataclass

from nqfin.domain.enums import EvidenceKind, PublicationPermission, SourceDirectness
from nqfin.ingestion.adapter import AdapterCapabilities, AdapterError, namespaced
from nqfin.ingestion.models import EvidenceSpec, IngestionRecord, RawItem, SourceSpec

_SUMMARY_LIMIT = 2000


def _summarise(text: str, fallback: str) -> str:
    cleaned = text.strip()
    if not cleaned:
        return fallback
    return cleaned[:_SUMMARY_LIMIT]


@dataclass(frozen=True, slots=True)
class SocialPostAdapter:
    """Public posts from journalists, clubs, players and agents.

    A social post is a **signal**, never a fact. It enters as evidence for a
    claim and is scored like any other indirect report, no matter who posted it
    or how confidently.

    Directness comes only from the declared ``author_is_party`` flag. It is
    never inferred from a verified badge, a follower count, or the wording of
    the post - each of which is trivially gameable and none of which is evidence
    of proximity to the event.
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
        if not raw.author_handle:
            raise AdapterError(f"{raw.external_id} has no author; cannot attribute it")

        if raw.author_is_aggregator:
            directness = SourceDirectness.AGGREGATOR
        elif raw.author_is_party:
            directness = SourceDirectness.DIRECT
        else:
            directness = SourceDirectness.INDIRECT

        source = SourceSpec(
            external_key=namespaced(self.provider, f"account:{raw.author_handle}"),
            display_name=raw.author_display_name or raw.author_handle,
            directness=directness,
            organisation_id=raw.author_organisation,
        )
        evidence = EvidenceSpec(
            external_key=namespaced(self.provider, raw.external_id),
            kind=EvidenceKind.SOCIAL_POST,
            summary=_summarise(raw.text, f"post {raw.external_id}"),
            # A public post is quotable. Nothing else about it is trusted.
            permission=PublicationPermission.PUBLISHABLE,
            obtained_at=raw.published_at,
            content_hash=raw.content_hash,
            derived_from_external_keys=tuple(
                namespaced(self.provider, parent) for parent in raw.derivation_parents()
            ),
        )
        return IngestionRecord(source=source, evidence=evidence)


@dataclass(frozen=True, slots=True)
class LicensedFeedAdapter:
    """Records from a contracted structured provider.

    Authoritative for what the provider is contracted to record, and
    structurally *late*: these feeds publish after official confirmation, so a
    licensed record is a confirmation tier, never a first report.

    Emits no derivation. The provider's own sourcing is not exposed to us, so
    claiming a derivation we cannot see would be a fabrication - and declaring
    ``supports_derivation=False`` means the conformance suite fails this adapter
    if it ever starts emitting one.
    """

    provider: str = "licensed_feed"
    feed_name: str = "licensed feed"
    organisation_id: str = "licensed-feed"

    @property
    def capabilities(self) -> AdapterCapabilities:
        return AdapterCapabilities(
            supports_derivation=False,
            permitted_kinds=frozenset({EvidenceKind.LICENSED_FEED_RECORD}),
            permitted_permissions=frozenset({PublicationPermission.PUBLISHABLE}),
            may_emit_direct_sources=True,
        )

    def normalise(self, raw: RawItem) -> IngestionRecord:
        source = SourceSpec(
            external_key=namespaced(self.provider, f"feed:{self.feed_name}"),
            display_name=self.feed_name,
            directness=SourceDirectness.DIRECT,
            organisation_id=self.organisation_id,
            # Contracted providers earn a prior from an audited record of their
            # accuracy, not from being paid for.
            reliability_prior=0.5,
        )
        evidence = EvidenceSpec(
            external_key=namespaced(self.provider, raw.external_id),
            kind=EvidenceKind.LICENSED_FEED_RECORD,
            summary=_summarise(raw.text, f"feed record {raw.external_id}"),
            permission=PublicationPermission.PUBLISHABLE,
            obtained_at=raw.published_at,
            content_hash=raw.content_hash,
        )
        return IngestionRecord(source=source, evidence=evidence)


@dataclass(frozen=True, slots=True)
class OfficialAnnouncementAdapter:
    """Club, league and federation releases.

    The one adapter whose output can confirm a claim on its own, so the check
    that matters is that it refuses anything not actually from the party:
    ``author_is_party`` must be set, and a payload without it is an error rather
    than a downgrade. Silently emitting a weaker kind would let a
    misconfigured feed quietly stop confirming anything.
    """

    provider: str = "official"

    @property
    def capabilities(self) -> AdapterCapabilities:
        return AdapterCapabilities(
            supports_derivation=False,
            permitted_kinds=frozenset({EvidenceKind.OFFICIAL_ANNOUNCEMENT}),
            permitted_permissions=frozenset({PublicationPermission.PUBLISHABLE}),
            may_emit_direct_sources=True,
        )

    def normalise(self, raw: RawItem) -> IngestionRecord:
        if not raw.author_is_party:
            raise AdapterError(
                f"{raw.external_id} is not marked as coming from a party to the "
                "event; an official announcement adapter must not guess"
            )
        if raw.author_is_aggregator:
            raise AdapterError(
                f"{raw.external_id} is attributed to an aggregator; an official "
                "announcement cannot be republished into existence"
            )

        source = SourceSpec(
            external_key=namespaced(self.provider, f"org:{raw.author_handle}"),
            display_name=raw.author_display_name or raw.author_handle,
            directness=SourceDirectness.DIRECT,
            organisation_id=raw.author_organisation or raw.author_handle,
            reliability_prior=0.5,
        )
        evidence = EvidenceSpec(
            external_key=namespaced(self.provider, raw.external_id),
            kind=EvidenceKind.OFFICIAL_ANNOUNCEMENT,
            summary=_summarise(raw.text, f"announcement {raw.external_id}"),
            permission=PublicationPermission.PUBLISHABLE,
            obtained_at=raw.published_at,
            content_hash=raw.content_hash,
        )
        return IngestionRecord(source=source, evidence=evidence)
