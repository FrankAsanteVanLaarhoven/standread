"""Correction propagation.

When a claim is corrected, everything that was reasoned from it is suspect until
someone re-examines it. The failure mode this module exists to prevent is the
common one: a newspaper corrects a story and leaves ten follow-ups, a timeline
entry and a confidence score still standing on the retracted premise.

The policy implemented here is deliberately blunt. Any active claim that depends
on a superseded claim is re-tested against the gate for its own current status.
If it no longer passes, it is driven to UNRESOLVED - not to a lower evidential
rung, because we do not know which rung is right until a human looks. UNRESOLVED
is the honest state and it is always reachable.

Propagation runs to a fixpoint: downgrading a claim supersedes it, which makes
*its* dependents suspect in turn.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from nqfin.domain.enums import TruthStatus
from nqfin.domain.graph import ProvenanceGraph
from nqfin.domain.ids import ClaimId
from nqfin.domain.truth_status import GATES

#: Guard against pathological graphs; far above any realistic dependency depth.
_MAX_PROPAGATION_ROUNDS = 1000


@dataclass(frozen=True, slots=True)
class CorrectionImpact:
    """One claim changed by a correction."""

    claim_id: ClaimId
    successor_id: ClaimId
    previous_status: TruthStatus
    new_status: TruthStatus
    reasons: tuple[str, ...]


@dataclass(frozen=True, slots=True)
class CorrectionReport:
    """Everything a correction touched, for the audit log and the KPI clock."""

    origin_claim_id: ClaimId
    impacts: tuple[CorrectionImpact, ...]
    started_at: datetime
    completed_at: datetime

    @property
    def propagated_count(self) -> int:
        return len(self.impacts)

    @property
    def duration_seconds(self) -> float:
        return (self.completed_at - self.started_at).total_seconds()


def propagate_correction(
    graph: ProvenanceGraph,
    origin_claim_id: ClaimId,
    at: datetime,
    *,
    completed_at: datetime | None = None,
) -> CorrectionReport:
    """Re-test every claim downstream of a corrected claim.

    ``origin_claim_id`` is the claim that was superseded. It is not itself
    modified; the caller has already corrected it.
    """
    impacts: list[CorrectionImpact] = []
    affected: set[ClaimId] = set(graph.dependents_of(origin_claim_id))
    rounds = 0
    changed = True

    # Fixpoint rather than a single ordered pass. A claim deep in a chain may
    # look sound on the first sweep and only become unsupported once its own
    # premise has been downgraded, so every claim is re-tested until a full
    # sweep changes nothing. Sorted iteration keeps the report deterministic.
    while changed:
        changed = False
        rounds += 1
        if rounds > _MAX_PROPAGATION_ROUNDS:  # pragma: no cover - defensive
            raise RuntimeError("correction propagation failed to reach a fixpoint")

        for claim_id in sorted(affected):
            current = graph.current_revision(claim_id)
            if graph.is_superseded(current.id):
                continue
            if current.status is TruthStatus.UNRESOLVED:
                # Already at the safe state. Nothing left to downgrade.
                continue

            view = graph.evidence_view(current.id)
            gate = GATES[current.status](view, graph.sources)
            if gate.satisfied:
                continue

            successor = graph.transition_claim(current.id, TruthStatus.UNRESOLVED, at)
            impacts.append(
                CorrectionImpact(
                    claim_id=current.id,
                    successor_id=successor.id,
                    previous_status=current.status,
                    new_status=TruthStatus.UNRESOLVED,
                    reasons=gate.reasons,
                )
            )
            affected |= set(graph.dependents_of(current.id))
            changed = True
            break  # `affected` grew; restart the sweep over the new set

    return CorrectionReport(
        origin_claim_id=origin_claim_id,
        impacts=tuple(impacts),
        started_at=at,
        completed_at=completed_at if completed_at is not None else at,
    )


def find_stale_dependencies(graph: ProvenanceGraph) -> tuple[ClaimId, ...]:
    """Active claims still standing on a superseded premise.

    The post-condition of :func:`propagate_correction` is that this returns
    empty. Asserted as a graph invariant in the test suite, and safe to run as a
    periodic production check.
    """
    stale: list[ClaimId] = []
    for claim in graph.claims():
        if graph.is_superseded(claim.id):
            continue
        if claim.status is TruthStatus.UNRESOLVED:
            continue
        view = graph.evidence_view(claim.id)
        if not view.depends_on_superseded:
            continue
        if not GATES[claim.status](view, graph.sources).satisfied:
            stale.append(claim.id)
    return tuple(sorted(stale))
