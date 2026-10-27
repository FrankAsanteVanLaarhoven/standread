"""The append-only provenance graph.

There is no update method and no delete method on this class, and that is the
whole point. A correction is a new claim plus a SUPERSEDES edge; a withdrawal is
a RETRACTS edge; a mistake in ingestion is fixed by superseding, not by editing.
Anything that has ever been asserted stays readable forever, which is what makes
"every correction remains visible" a property of the data structure rather than
a promise in a style guide.

The in-memory implementation here is the reference semantics. The SQL-backed
store in :mod:`nqfin.persistence` must reproduce these behaviours exactly, which
``tests/integration/test_persistence_roundtrip.py`` checks by comparing observed
behaviour rather than stored rows.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime

from nqfin.domain.enums import EdgeType, Stance, TruthStatus
from nqfin.domain.errors import (
    AppendOnlyViolationError,
    CyclicProvenanceError,
    UnknownNodeError,
)
from nqfin.domain.ids import ClaimId, EventId, EvidenceId, SourceId, StubId, new_event_id
from nqfin.domain.models import Assertion, Claim, Evidence, ProvenanceStub, Source
from nqfin.domain.truth_status import EvidenceView, apply_transition, build_evidence_view


@dataclass(frozen=True, slots=True)
class Edge:
    """A typed, immutable relationship between two nodes."""

    edge_type: EdgeType
    source_id: str
    target_id: str
    recorded_at: datetime


class ProvenanceGraph:
    """Append-only store of claims, evidence, sources and their relationships."""

    def __init__(self) -> None:
        self._sources: dict[SourceId, Source] = {}
        self._evidence: dict[EvidenceId, Evidence] = {}
        self._claims: dict[ClaimId, Claim] = {}
        self._assertions: list[Assertion] = []
        self._edges: list[Edge] = []
        self._assertions_by_claim: dict[ClaimId, list[Assertion]] = defaultdict(list)
        self._superseded: dict[ClaimId, ClaimId] = {}
        self._retracted_evidence: set[EvidenceId] = set()
        self._stubs: dict[StubId, ProvenanceStub] = {}
        self._stub_resolutions: dict[StubId, EvidenceId] = {}
        self._stub_resolution_log: list[tuple[StubId, EvidenceId, datetime]] = []
        self._depends_on: dict[ClaimId, set[ClaimId]] = defaultdict(set)
        self._dependents: dict[ClaimId, set[ClaimId]] = defaultdict(set)
        self._cleared_dependencies: set[tuple[ClaimId, ClaimId]] = set()
        # Durable logs. Only explicitly recorded acts are logged; anything
        # derived during supersession is recomputed on replay rather than
        # stored, so the log has exactly one row per editorial decision.
        self._assertion_log: list[Assertion] = []
        self._supersession_log: list[tuple[ClaimId, ClaimId, datetime]] = []
        self._retraction_log: list[tuple[EvidenceId, EvidenceId, datetime]] = []
        self._dependency_log: list[tuple[ClaimId, ClaimId, datetime]] = []
        self._reexamination_log: list[tuple[ClaimId, ClaimId, ClaimId, datetime]] = []

    # ---------------------------------------------------------------- reads

    @property
    def sources(self) -> Mapping[SourceId, Source]:
        return self._sources

    @property
    def evidence_index(self) -> Mapping[EvidenceId, Evidence]:
        return self._evidence

    @property
    def edges(self) -> tuple[Edge, ...]:
        return tuple(self._edges)

    @property
    def stubs(self) -> Mapping[StubId, ProvenanceStub]:
        return self._stubs

    def stub_resolution_log(self) -> tuple[tuple[StubId, EvidenceId, datetime], ...]:
        return tuple(self._stub_resolution_log)

    def resolved_stub(self, stub_id: StubId) -> EvidenceId | None:
        """The evidence that later turned up for this stub, if any."""
        return self._stub_resolutions.get(stub_id)

    def claim(self, claim_id: ClaimId) -> Claim:
        claim = self._claims.get(claim_id)
        if claim is None:
            raise UnknownNodeError(f"unknown claim {claim_id}")
        return claim

    def claims(self) -> tuple[Claim, ...]:
        return tuple(self._claims.values())

    def assertions_for(self, claim_id: ClaimId) -> tuple[Assertion, ...]:
        """Every assertion bearing on ``claim_id``, including inherited ones.

        A correction restates a claim rather than discarding what was known, so
        a successor inherits its predecessor's assertions. Those inherited
        assertions are recomputed on replay rather than logged, which is why
        :meth:`assertions` does not show them and this accessor exists: "when
        did a source first say so" has to read the inherited ones or it dates a
        confirmed transfer to the moment it was confirmed.
        """
        return tuple(self._assertions_by_claim.get(claim_id, ()))

    def assertions(self) -> tuple[Assertion, ...]:
        """Explicitly recorded assertions, excluding those inherited by successors."""
        return tuple(self._assertion_log)

    def supersession_log(self) -> tuple[tuple[ClaimId, ClaimId, datetime], ...]:
        return tuple(self._supersession_log)

    def retraction_log(self) -> tuple[tuple[EvidenceId, EvidenceId, datetime], ...]:
        return tuple(self._retraction_log)

    def dependency_log(self) -> tuple[tuple[ClaimId, ClaimId, datetime], ...]:
        return tuple(self._dependency_log)

    def reexamination_log(self) -> tuple[tuple[ClaimId, ClaimId, ClaimId, datetime], ...]:
        return tuple(self._reexamination_log)

    def is_superseded(self, claim_id: ClaimId) -> bool:
        return claim_id in self._superseded

    def superseded_by(self, claim_id: ClaimId) -> ClaimId | None:
        return self._superseded.get(claim_id)

    def is_retracted(self, evidence_id: EvidenceId) -> bool:
        return evidence_id in self._retracted_evidence

    def current_revision(self, claim_id: ClaimId) -> Claim:
        """Follow the supersession chain to the claim currently in force."""
        seen: set[ClaimId] = set()
        current = claim_id
        while current in self._superseded:
            if current in seen:
                raise CyclicProvenanceError(f"supersession chain loops at {current}")
            seen.add(current)
            current = self._superseded[current]
        return self.claim(current)

    def dependents_of(self, claim_id: ClaimId) -> frozenset[ClaimId]:
        """Claims that were reasoned from ``claim_id``, transitively."""
        out: set[ClaimId] = set()
        stack = list(self._dependents.get(claim_id, ()))
        while stack:
            current = stack.pop()
            if current in out:
                continue
            out.add(current)
            stack.extend(self._dependents.get(current, ()))
        return frozenset(out)

    # ---------------------------------------------------------------- checks
    #
    # Every `add_*` below validates and then mutates. Persisting before applying
    # needs the first half without the second: a route has to know a write will
    # be accepted *before* it opens a transaction, because the alternative is to
    # mutate, then persist, then unwind on failure — and unwinding is what M6.3
    # removed.
    #
    # One implementation, two entry points. The `add_*` methods call these, so a
    # rule cannot hold in the check and not in the write.

    def check_source(self, source: Source) -> None:
        """Raise unless :meth:`add_source` would accept this source."""
        if source.id in self._sources:
            raise AppendOnlyViolationError(f"source {source.id} already exists")
        if source.root_source_id is not None and source.root_source_id not in self._sources:
            raise UnknownNodeError(f"unknown root source {source.root_source_id}")
        if source.root_source_id == source.id:
            raise CyclicProvenanceError(f"source {source.id} cannot be its own root")

    def check_evidence(self, evidence: Evidence) -> None:
        """Raise unless :meth:`add_evidence` would accept this evidence."""
        if evidence.id in self._evidence:
            raise AppendOnlyViolationError(f"evidence {evidence.id} already exists")
        if evidence.source_id not in self._sources:
            raise UnknownNodeError(f"unknown source {evidence.source_id}")
        for parent in evidence.derived_from:
            if parent not in self._evidence:
                raise UnknownNodeError(f"unknown parent evidence {parent}")
        for stub_id in evidence.cites_stubs:
            if stub_id not in self._stubs:
                raise UnknownNodeError(f"unknown provenance stub {stub_id}")

    def check_claim(self, claim: Claim) -> None:
        if claim.id in self._claims:
            raise AppendOnlyViolationError(f"claim {claim.id} already exists")

    def check_assertion(self, assertion: Assertion) -> None:
        if assertion.claim_id not in self._claims:
            raise UnknownNodeError(f"unknown claim {assertion.claim_id}")
        if assertion.evidence_id not in self._evidence:
            raise UnknownNodeError(f"unknown evidence {assertion.evidence_id}")

    def check_supersession(self, old_id: ClaimId, new_claim: Claim) -> None:
        if old_id not in self._claims:
            raise UnknownNodeError(f"unknown claim {old_id}")
        if old_id in self._superseded:
            raise AppendOnlyViolationError(
                f"claim {old_id} is already superseded by {self._superseded[old_id]}"
            )
        if new_claim.id == old_id:
            raise CyclicProvenanceError("a claim cannot supersede itself")

    def check_dependency(self, dependent: ClaimId, depends_on: ClaimId) -> None:
        for claim_id in (dependent, depends_on):
            if claim_id not in self._claims:
                raise UnknownNodeError(f"unknown claim {claim_id}")
        if dependent == depends_on or depends_on in self.dependents_of(dependent):
            raise CyclicProvenanceError(f"dependency {dependent} -> {depends_on} is circular")

    def check_retraction(self, retracted_id: EvidenceId) -> None:
        if retracted_id not in self._evidence:
            raise UnknownNodeError(f"unknown evidence {retracted_id}")

    def check_reexamination(
        self, dependent: ClaimId, stale_parent: ClaimId, current_parent: ClaimId
    ) -> None:
        for claim_id in (dependent, stale_parent, current_parent):
            if claim_id not in self._claims:
                raise UnknownNodeError(f"unknown claim {claim_id}")
        if not self.is_superseded(stale_parent):
            raise AppendOnlyViolationError(
                f"claim {stale_parent} is not superseded; nothing to re-examine"
            )

    # --------------------------------------------------------------- writes

    def add_source(self, source: Source) -> Source:
        self.check_source(source)
        self._sources[source.id] = source
        return source

    def add_stub(self, stub: ProvenanceStub) -> ProvenanceStub:
        """Record that a source was cited which we cannot reach (ADR-0021).

        Adding one asserts nothing about the cited source. It records that a
        citation was made, so that the gap is visible rather than the citing
        report being discarded.
        """
        if stub.id in self._stubs:
            raise AppendOnlyViolationError(f"stub {stub.id} already exists")
        self._stubs[stub.id] = stub
        return stub

    def resolve_stub(self, stub_id: StubId, evidence: Evidence, at: datetime) -> Evidence:
        """Link a stub to the evidence that later turned up.

        Append-only: the citing evidence is **not** rewritten. A report that
        cited an inaccessible source did cite an inaccessible source, and what
        we could see at the time is part of the audit trail.
        """
        if stub_id not in self._stubs:
            raise UnknownNodeError(f"unknown stub {stub_id}")
        if stub_id in self._stub_resolutions:
            raise AppendOnlyViolationError(
                f"stub {stub_id} is already resolved by {self._stub_resolutions[stub_id]}"
            )
        if evidence.id not in self._evidence:
            self.add_evidence(evidence)
        self._stub_resolutions[stub_id] = evidence.id
        self._stub_resolution_log.append((stub_id, evidence.id, at))
        self._append_edge(EdgeType.RESOLVES_STUB, evidence.id, stub_id, at)
        return evidence

    def add_evidence(self, evidence: Evidence) -> Evidence:
        # A cited source we cannot reach is a stub, not a reason to discard the
        # citing report (ADR-0021). The stub must exist: an unregistered id
        # would make the gap invisible, which is the failure being avoided.
        self.check_evidence(evidence)
        self._evidence[evidence.id] = evidence
        self._append_edge(
            EdgeType.ATTRIBUTED_TO_SOURCE, evidence.id, evidence.source_id, evidence.created_at
        )
        for parent in evidence.derived_from:
            self._append_edge(EdgeType.DERIVED_FROM, evidence.id, parent, evidence.created_at)
        for stub_id in evidence.cites_stubs:
            self._append_edge(EdgeType.CITES_STUB, evidence.id, stub_id, evidence.created_at)
        return evidence

    def add_claim(self, claim: Claim) -> Claim:
        self.check_claim(claim)
        self._claims[claim.id] = claim
        return claim

    def add_assertion(self, assertion: Assertion) -> Assertion:
        self.check_assertion(assertion)
        self._assertions.append(assertion)
        self._assertion_log.append(assertion)
        self._assertions_by_claim[assertion.claim_id].append(assertion)
        self._append_edge(
            EdgeType.ASSERTED_BY, assertion.claim_id, assertion.evidence_id, assertion.asserted_at
        )
        return assertion

    def add_dependency(self, dependent: ClaimId, depends_on: ClaimId, at: datetime) -> None:
        """Record that ``dependent`` was reasoned from ``depends_on``.

        Rejects cycles: an inference chain that depends on itself would make
        correction propagation non-terminating and the reasoning circular.
        """
        self.check_dependency(dependent, depends_on)
        self._depends_on[dependent].add(depends_on)
        self._dependents[depends_on].add(dependent)
        self._dependency_log.append((dependent, depends_on, at))
        self._append_edge(EdgeType.DEPENDS_ON, dependent, depends_on, at)

    def retract_evidence(
        self, retracted_id: EvidenceId, notice: Evidence, at: datetime
    ) -> Evidence:
        """Record a publisher's withdrawal of their own evidence.

        The retracted evidence remains in the graph and remains readable. It
        simply stops counting toward support, everywhere, immediately.
        """
        self.check_retraction(retracted_id)
        if notice.id not in self._evidence:
            self.add_evidence(notice)
        self._retracted_evidence.add(retracted_id)
        self._retraction_log.append((retracted_id, notice.id, at))
        self._append_edge(EdgeType.RETRACTS, notice.id, retracted_id, at)
        return notice

    def supersede(self, old_id: ClaimId, new_claim: Claim, at: datetime) -> Claim:
        """Replace ``old_id`` with ``new_claim``, keeping both readable."""
        self.check_supersession(old_id, new_claim)
        if new_claim.id not in self._claims:
            self.add_claim(new_claim)
        self._superseded[old_id] = new_claim.id
        self._supersession_log.append((old_id, new_claim.id, at))
        self._append_edge(EdgeType.SUPERSEDES, new_claim.id, old_id, at)
        # The successor inherits the predecessor's assertions and dependencies:
        # a correction restates the claim, it does not discard what was known.
        for assertion in self._assertions_by_claim.get(old_id, ()):
            inherited = assertion.model_copy(
                update={"claim_id": new_claim.id, "id": EventId(new_event_id())}
            )
            self._assertions.append(inherited)
            self._assertions_by_claim[new_claim.id].append(inherited)
        for parent in self._depends_on.get(old_id, set()):
            self._depends_on[new_claim.id].add(parent)
            self._dependents[parent].add(new_claim.id)
            if (old_id, parent) in self._cleared_dependencies:
                self._cleared_dependencies.add((new_claim.id, parent))
        # Dependents are deliberately NOT repointed at the new revision. A
        # dependency is on a specific revision of a specific claim; when that
        # revision is corrected, everything built on it is suspect until a
        # human looks at it. Auto-repointing would silently heal the dependency
        # and defeat the entire purpose of propagation. Re-attachment is an
        # explicit editorial act - see `reexamine_dependency`.
        return new_claim

    def reexamine_dependency(
        self, dependent: ClaimId, stale_parent: ClaimId, current_parent: ClaimId, at: datetime
    ) -> None:
        """Record that a human re-examined a dependency and re-attached it.

        This is the only way a claim escapes the suspicion raised by a corrected
        premise. It is a deliberate editorial act with its own audit record; the
        DEPENDS_ON edge to the stale parent remains in the edge log forever.
        """
        self.check_reexamination(dependent, stale_parent, current_parent)
        # The stale link is cleared, not deleted. It stays in the dependency
        # index and the edge log so the history of what this claim once rested
        # on is still answerable; it simply stops raising suspicion.
        self._cleared_dependencies.add((dependent, stale_parent))
        self._depends_on[dependent].add(current_parent)
        self._dependents[current_parent].add(dependent)
        self._reexamination_log.append((dependent, stale_parent, current_parent, at))
        self._append_edge(EdgeType.DEPENDS_ON, dependent, current_parent, at)

    # ------------------------------------------------------------- services

    def evidence_view(self, claim_id: ClaimId) -> EvidenceView:
        """Resolve everything the status machine and scorer need for a claim."""
        if claim_id not in self._claims:
            raise UnknownNodeError(f"unknown claim {claim_id}")
        supporting: list[Evidence] = []
        refuting: list[Evidence] = []
        for assertion in self._assertions_by_claim.get(claim_id, ()):
            evidence = self._evidence[assertion.evidence_id]
            if assertion.stance is Stance.SUPPORTS:
                supporting.append(evidence)
            else:
                refuting.append(evidence)
        depends_on_superseded = any(
            parent in self._superseded and (claim_id, parent) not in self._cleared_dependencies
            for parent in self._depends_on.get(claim_id, set())
        )
        return build_evidence_view(
            supporting,
            refuting,
            self._evidence,
            self._sources,
            retracted_evidence_ids=frozenset(self._retracted_evidence),
            depends_on_superseded=depends_on_superseded,
        )

    def transition_claim(self, claim_id: ClaimId, target: TruthStatus, at: datetime) -> Claim:
        """Move a claim to ``target``, recording the correction as a supersession.

        Raises the same errors as
        :func:`~nqfin.domain.truth_status.apply_transition`, and makes no change
        to the graph when it does.
        """
        claim = self.claim(claim_id)
        view = self.evidence_view(claim_id)
        successor = apply_transition(claim, target, view, self._sources)
        return self.supersede(claim_id, successor, at)

    def _append_edge(
        self, edge_type: EdgeType, source_id: str, target_id: str, at: datetime
    ) -> None:
        self._edges.append(Edge(edge_type, source_id, target_id, at))

    # ------------------------------------------------------------ invariants

    def assert_invariants(self) -> None:
        """Check the structural guarantees the audit story depends on.

        Cheap enough to run in tests and after ingestion batches; not intended
        for the hot path.
        """
        for old_id, new_id in self._superseded.items():
            if old_id not in self._claims or new_id not in self._claims:
                raise UnknownNodeError(f"supersession references missing claim {old_id}->{new_id}")
            self.current_revision(old_id)  # raises on cycles
        for evidence in self._evidence.values():
            if evidence.source_id not in self._sources:
                raise UnknownNodeError(f"evidence {evidence.id} references unknown source")
        for retracted in self._retracted_evidence:
            if retracted not in self._evidence:
                raise UnknownNodeError(f"retraction references unknown evidence {retracted}")
