"""Shared fixture for proposition-driven projection.

Building a projectable relationship now needs four things to line up: a claim
carrying a proposition, evidence confirming that claim, two mentions, and an
in-force resolution for each. Assembling that inline in every test would bury
the thing each test is actually about.
"""

from __future__ import annotations

from datetime import datetime, timedelta

from nqfin.domain.enums import EvidenceKind, RelationshipType, SourceDirectness, TruthStatus
from nqfin.domain.graph import ProvenanceGraph
from nqfin.domain.ids import ClaimId, MentionId
from nqfin.domain.models import Claim, Proposition
from nqfin.entities.models import EntityId, EntityKind, EntityMention
from nqfin.entities.registry import EntityRegistry
from nqfin.relationships.projection import build_relationship_projection
from tests.conftest import T0, attach, make_evidence, make_source


class World:
    """A graph, a registry, and helpers to say things about two resolved mentions."""

    def __init__(self) -> None:
        self.graph = ProvenanceGraph()
        self.registry = EntityRegistry()
        self.press = self.graph.add_source(
            make_source("Club press office", directness=SourceDirectness.DIRECT)
        )
        self.reporter = self.graph.add_source(
            make_source("Reporter", directness=SourceDirectness.INDIRECT)
        )
        self.player = self.mention("Marcus Rashford", EntityKind.PLAYER)
        self.club = self.mention("Aston Villa", EntityKind.CLUB)
        self.agency = self.mention("An Agency", EntityKind.AGENCY)

    def mention(self, name: str, kind: EntityKind, *, resolve: bool = True) -> MentionId:
        """Observe a mention, optionally leaving it unadjudicated."""
        observed = EntityMention(name=name, kind=kind, observed_at=T0, evidence_id="evd_source")
        if resolve:
            self.registry.resolve(observed, T0)
            return observed.id
        # Recorded as seen but never resolved: the endpoint exists and has no
        # entity behind it, which must project nothing rather than guessing.
        self.registry.restore(mentions=[observed])
        return observed.id

    def entity_of(self, mention_id: MentionId) -> EntityId:
        resolution = self.registry.resolution_in_force(mention_id)
        assert resolution is not None
        assert resolution.entity_id is not None
        return self.registry.canonical_id(resolution.entity_id)

    def proposition(self, **kwargs: object) -> Proposition:
        defaults: dict[str, object] = {
            "subject_mention_id": self.player,
            "predicate": RelationshipType.EMPLOYED_BY,
            "object_mention_id": self.club,
        }
        defaults.update(kwargs)
        return Proposition(**defaults)  # type: ignore[arg-type]

    def claim(
        self,
        statement: str = "Rashford joins Villa",
        *,
        proposition: Proposition | None = None,
        asserted_at: datetime | None = None,
    ) -> Claim:
        return self.graph.add_claim(
            Claim(statement=statement, proposition=proposition, created_at=asserted_at or T0)
        )

    def confirm(self, claim: Claim, *, at: datetime | None = None) -> ClaimId:
        """Promote a claim on an official announcement."""
        evidence = self.graph.add_evidence(
            make_evidence(self.press, kind=EvidenceKind.OFFICIAL_ANNOUNCEMENT)
        )
        attach(self.graph, claim, evidence)
        return self.graph.transition_claim(
            claim.id, TruthStatus.CONFIRMED_FACT, at or T0 + timedelta(hours=2)
        ).id

    def dispute(self, claim: Claim) -> ClaimId:
        support = self.graph.add_evidence(
            make_evidence(self.reporter, kind=EvidenceKind.PUBLISHED_REPORT, summary="for")
        )
        refute = self.graph.add_evidence(
            make_evidence(self.press, kind=EvidenceKind.ON_RECORD_STATEMENT, summary="against")
        )
        attach(self.graph, claim, support)
        from nqfin.domain.enums import Stance

        attach(self.graph, claim, refute, stance=Stance.REFUTES)
        return self.graph.transition_claim(
            claim.id, TruthStatus.DISPUTED, T0 + timedelta(hours=2)
        ).id

    def confirmed_relationship(self, **kwargs: object) -> ClaimId:
        """The common case: a confirmed claim carrying a proposition."""
        return self.confirm(self.claim(proposition=self.proposition(**kwargs)))

    def build(self, now: datetime | None = None):
        return build_relationship_projection(
            self.graph,
            resolutions=self.registry.canonical_by_mention(),
            now=now or T0 + timedelta(days=1),
        )
