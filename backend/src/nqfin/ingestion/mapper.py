"""Applying ingestion records to the provenance graph.

The mapper is the only component that turns adapter output into graph writes.
It owns two responsibilities that must not be delegated to adapters:

**Replay safety.** Ingestion pipelines redeliver. A stream reconnects and
replays a window, a backfill overlaps a live feed, an operator re-runs a job.
If a redelivered item created a second evidence node, the independence
calculation would count one report twice, and duplicate delivery would look
exactly like corroboration. External keys are resolved through a persistent
index so a re-ingested item resolves to the node it already created.

**Unseen derivation parents.** An item frequently cites something the pipeline
never ingested - an older story, a post from outside the monitored set. Dropping
that link would turn a republication into an apparently independent origin,
which is the precise failure this whole system exists to prevent. Instead the
mapper creates a **stub origin**: a placeholder evidence node standing for the
unseen item. Two republications of the same unseen parent both derive from the
same stub and therefore still collapse to one origin.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime

from nqfin.domain.enums import EvidenceKind, PublicationPermission, SourceDirectness
from nqfin.domain.graph import ProvenanceGraph
from nqfin.domain.ids import EvidenceId, OrganisationId, SourceId
from nqfin.domain.models import Evidence, Source
from nqfin.ingestion.models import IngestionRecord, IngestionResult, SourceSpec

#: External key prefix for placeholder nodes standing in for unseen items.
STUB_PREFIX = "stub-origin:"

#: The source every stub origin is attributed to.
UNKNOWN_ORIGIN_KEY = "nqfin:unknown-origin"


@dataclass
class IngestionMapper:
    """Applies ingestion records to a graph, idempotently."""

    graph: ProvenanceGraph
    _source_ids: dict[str, SourceId] = field(default_factory=dict)
    _evidence_ids: dict[str, EvidenceId] = field(default_factory=dict)
    _stubbed_keys: set[str] = field(default_factory=set)

    def source_id_for(self, external_key: str) -> SourceId | None:
        return self._source_ids.get(external_key)

    def evidence_id_for(self, external_key: str) -> EvidenceId | None:
        return self._evidence_ids.get(external_key)

    def ingest(self, records: list[IngestionRecord], now: datetime) -> IngestionResult:
        """Apply a batch. Safe to call twice with the same batch."""
        evidence_ids: list[str] = []
        warnings: list[str] = []
        created = 0
        already = 0
        stubs = 0

        for record in records:
            key = record.evidence.external_key
            existing = self._evidence_ids.get(key)
            if existing is not None and key not in self._stubbed_keys:
                # Redelivery. Resolving to the same node is what stops duplicate
                # delivery from reading as corroboration.
                evidence_ids.append(existing)
                already += 1
                continue

            source_id = self._ensure_source(record.source, now)

            parents: list[EvidenceId] = []
            if key in self._stubbed_keys and existing is not None:
                # The real item arrived after something already cited it. Items
                # derived from the stub cannot be rewired - the graph is
                # append-only - so the real item is recorded as derived from its
                # own stub. Everything then still resolves to one origin.
                #
                # The cost is that the origin is attributed to the stub rather
                # than to this item's author, which slightly under-credits it.
                # That is the correct direction to be wrong in: under-crediting
                # corroboration yields a cautious status, over-crediting yields
                # a false confirmation.
                parents.append(existing)
                warnings.append(
                    f"{key} was cited before it was ingested; the real item is "
                    "recorded as derived from its stub origin"
                )
                self._stubbed_keys.discard(key)
            for parent_key in record.evidence.derived_from_external_keys:
                if parent_key == key:
                    raise ValueError(f"{key} cannot derive from itself")
                parent_id = self._evidence_ids.get(parent_key)
                if parent_id is None:
                    parent_id = self._create_stub_origin(parent_key, now)
                    stubs += 1
                    warnings.append(
                        f"derivation parent {parent_key} was never ingested; "
                        "recorded as a stub origin"
                    )
                parents.append(parent_id)

            evidence = self.graph.add_evidence(
                Evidence(
                    kind=record.evidence.kind,
                    source_id=source_id,
                    summary=record.evidence.summary,
                    permission=record.evidence.permission,
                    derived_from=tuple(parents),
                    content_hash=record.evidence.content_hash,
                    obtained_at=record.evidence.obtained_at,
                    created_at=now,
                )
            )
            self._evidence_ids[key] = evidence.id
            evidence_ids.append(evidence.id)
            created += 1

        return IngestionResult(
            evidence_ids=tuple(evidence_ids),
            created=created,
            already_present=already,
            stub_origins=stubs,
            warnings=tuple(warnings),
        )

    def _ensure_source(self, spec: SourceSpec, now: datetime) -> SourceId:
        existing = self._source_ids.get(spec.external_key)
        if existing is not None:
            # Sources are never updated from later payloads. A provider that
            # starts reporting an account as a party to the event does not
            # retroactively change what earlier evidence was worth, and
            # rewriting it would silently re-score history.
            return existing

        root_id: SourceId | None = None
        if spec.root_source_external_key is not None:
            root_id = self._source_ids.get(spec.root_source_external_key)
            if root_id is None:
                root_id = self._create_placeholder_source(spec.root_source_external_key, now)

        source = self.graph.add_source(
            Source(
                display_name=spec.display_name,
                directness=spec.directness,
                organisation_id=(
                    OrganisationId(spec.organisation_id) if spec.organisation_id else None
                ),
                root_source_id=root_id,
                reliability_prior=spec.reliability_prior,
                protected=spec.protected,
                created_at=now,
            )
        )
        self._source_ids[spec.external_key] = source.id
        return source.id

    def _create_placeholder_source(self, external_key: str, now: datetime) -> SourceId:
        """A relay parent referenced before it was ingested."""
        source = self.graph.add_source(
            Source(
                display_name=f"[unseen source {external_key}]",
                directness=SourceDirectness.UNKNOWN,
                reliability_prior=0.5,
                created_at=now,
            )
        )
        self._source_ids[external_key] = source.id
        return source.id

    def _create_stub_origin(self, external_key: str, now: datetime) -> EvidenceId:
        """Create the placeholder for an unseen derivation parent.

        Attributed to a single shared unknown-origin source with no
        organisation, so each stub resolves to its own origin key - distinct
        from every other stub, and shared by everything derived from it.
        """
        unknown_source = self._source_ids.get(UNKNOWN_ORIGIN_KEY)
        if unknown_source is None:
            unknown_source = self._create_placeholder_source(UNKNOWN_ORIGIN_KEY, now)

        stub = self.graph.add_evidence(
            Evidence(
                kind=EvidenceKind.PUBLISHED_REPORT,
                source_id=unknown_source,
                summary=f"[unseen item {external_key}]",
                # Never quotable: nobody has seen this artefact, so nothing in
                # it may be published.
                permission=PublicationPermission.BACKGROUND_ONLY,
                obtained_at=now,
                created_at=now,
            )
        )
        self._evidence_ids[f"{STUB_PREFIX}{external_key}"] = stub.id
        self._evidence_ids[external_key] = stub.id
        self._stubbed_keys.add(external_key)
        return stub.id
