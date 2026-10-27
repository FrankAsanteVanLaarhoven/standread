"""The truth-status state machine.

Two independent things must hold before a claim's status changes:

1. **Structural legality** - the transition appears in :data:`TRANSITION_TABLE`.
2. **Evidence sufficiency** - the gate predicate for the target status is
   satisfied by the evidence currently attached to the claim.

Separating them matters. A refusal can then be explained precisely ("that
transition is not permitted from CONFIRMED_FACT" versus "only one independent
origin, two required"), and the table can be audited on its own without reading
any predicate logic.

The single most important rule in this file is that CONFIRMED_FACT has no
outgoing edge to any lesser evidential status. A confirmed fact is not quietly
demoted to a rumour; it is corrected, which means DISPUTED, FALSE_OR_MANIPULATED
or UNRESOLVED, all of which are visible corrections that propagate.
"""

from __future__ import annotations

from collections.abc import Callable, Iterable, Mapping
from dataclasses import dataclass, field
from types import MappingProxyType

from nqfin.domain.enums import (
    ADVERSE_STATUSES,
    DOCUMENTARY_KINDS,
    EvidenceKind,
    SourceDirectness,
    TruthStatus,
)
from nqfin.domain.errors import EvidenceRequirementError, IllegalTransitionError
from nqfin.domain.ids import EvidenceId, SourceId
from nqfin.domain.independence import count_independent
from nqfin.domain.models import Claim, Evidence, Source

#: Statuses that place a claim somewhere on the evidential ladder.
EVIDENTIAL_STATUSES: frozenset[TruthStatus] = frozenset(
    {
        TruthStatus.SINGLE_SOURCE_REPORT,
        TruthStatus.INDEPENDENTLY_CORROBORATED,
        TruthStatus.DIRECT_SOURCE_STATEMENT,
        TruthStatus.INFORMED_INFERENCE,
        TruthStatus.FORECAST,
        TruthStatus.CONFIRMED_FACT,
    }
)

#: Evidence kinds that can carry a first-hand statement from a direct source.
_DIRECT_STATEMENT_KINDS: frozenset[EvidenceKind] = frozenset(
    {
        EvidenceKind.ON_RECORD_STATEMENT,
        EvidenceKind.OFFICIAL_ANNOUNCEMENT,
        EvidenceKind.SOCIAL_POST,
        EvidenceKind.MEDIA_ARTEFACT,
    }
)

#: Minimum independent origins required for INDEPENDENTLY_CORROBORATED.
MIN_INDEPENDENT_ORIGINS = 2


def _table() -> Mapping[TruthStatus, frozenset[TruthStatus]]:
    adverse = ADVERSE_STATUSES
    evidential = EVIDENTIAL_STATUSES
    return MappingProxyType(
        {
            # Entry point. Anything is reachable given sufficient evidence.
            TruthStatus.UNRESOLVED: frozenset(evidential | (adverse - {TruthStatus.UNRESOLVED})),
            # Ordinary movement along the ladder in either direction, plus
            # corrections. Promotion to CONFIRMED_FACT is gated on documentary
            # evidence, not on where the claim currently sits.
            TruthStatus.SINGLE_SOURCE_REPORT: frozenset(
                (evidential | adverse) - {TruthStatus.SINGLE_SOURCE_REPORT}
            ),
            TruthStatus.INDEPENDENTLY_CORROBORATED: frozenset(
                (evidential | adverse) - {TruthStatus.INDEPENDENTLY_CORROBORATED}
            ),
            TruthStatus.DIRECT_SOURCE_STATEMENT: frozenset(
                (evidential | adverse) - {TruthStatus.DIRECT_SOURCE_STATEMENT}
            ),
            TruthStatus.INFORMED_INFERENCE: frozenset(
                (evidential | adverse) - {TruthStatus.INFORMED_INFERENCE}
            ),
            TruthStatus.FORECAST: frozenset((evidential | adverse) - {TruthStatus.FORECAST}),
            # A confirmed fact is corrected, never demoted.
            TruthStatus.CONFIRMED_FACT: frozenset(adverse),
            # Contested claims can be resolved in any direction.
            TruthStatus.DISPUTED: frozenset(
                evidential | {TruthStatus.FALSE_OR_MANIPULATED, TruthStatus.UNRESOLVED}
            ),
            # Rehabilitation is deliberately slow: a claim found false must pass
            # back through UNRESOLVED or DISPUTED before it can be published
            # again at any evidential status.
            TruthStatus.FALSE_OR_MANIPULATED: frozenset(
                {TruthStatus.UNRESOLVED, TruthStatus.DISPUTED}
            ),
        }
    )


#: Legal structural transitions. Absence of a pair means the transition is
#: refused regardless of evidence.
TRANSITION_TABLE: Mapping[TruthStatus, frozenset[TruthStatus]] = _table()


@dataclass(frozen=True, slots=True)
class GateResult:
    """Outcome of an evidence gate, with reasons whether or not it passed."""

    satisfied: bool
    reasons: tuple[str, ...] = ()

    def __bool__(self) -> bool:
        return self.satisfied


@dataclass(frozen=True, slots=True)
class EvidenceView:
    """The evidence bearing on one claim, resolved and counted.

    Built by :func:`build_evidence_view` so that gate predicates are pure
    functions of a plain data structure and can be exhaustively tested without
    constructing a graph.
    """

    supporting: tuple[Evidence, ...] = ()
    refuting: tuple[Evidence, ...] = ()
    independent_support_count: int = 0
    retracted_evidence_ids: frozenset[EvidenceId] = frozenset()
    forecast_horizon_days: int | None = None
    depends_on_superseded: bool = False
    """True when this claim was reasoned from a claim that has since been
    superseded. Blocks promotion until the dependency is re-examined."""

    active_supporting: tuple[Evidence, ...] = field(init=False)
    active_refuting: tuple[Evidence, ...] = field(init=False)

    def __post_init__(self) -> None:
        object.__setattr__(
            self,
            "active_supporting",
            tuple(e for e in self.supporting if e.id not in self.retracted_evidence_ids),
        )
        object.__setattr__(
            self,
            "active_refuting",
            tuple(e for e in self.refuting if e.id not in self.retracted_evidence_ids),
        )

    def has_supporting_kind(self, kinds: frozenset[EvidenceKind]) -> bool:
        return any(e.kind in kinds for e in self.active_supporting)

    def has_refuting_kind(self, kinds: frozenset[EvidenceKind]) -> bool:
        return any(e.kind in kinds for e in self.active_refuting)


def build_evidence_view(
    supporting: Iterable[Evidence],
    refuting: Iterable[Evidence],
    evidence_index: Mapping[EvidenceId, Evidence],
    sources: Mapping[SourceId, Source],
    *,
    retracted_evidence_ids: frozenset[EvidenceId] = frozenset(),
    forecast_horizon_days: int | None = None,
    depends_on_superseded: bool = False,
) -> EvidenceView:
    """Resolve evidence into a view, computing independence once.

    Independence is computed over *active* supporting evidence only: retracted
    reporting contributes no origin.
    """
    supporting_t = tuple(supporting)
    active = [e for e in supporting_t if e.id not in retracted_evidence_ids]
    return EvidenceView(
        supporting=supporting_t,
        refuting=tuple(refuting),
        independent_support_count=count_independent(active, evidence_index, sources),
        retracted_evidence_ids=retracted_evidence_ids,
        forecast_horizon_days=forecast_horizon_days,
        depends_on_superseded=depends_on_superseded,
    )


def _gate_confirmed_fact(view: EvidenceView, _sources: Mapping[SourceId, Source]) -> GateResult:
    reasons: list[str] = []
    if not view.has_supporting_kind(DOCUMENTARY_KINDS):
        reasons.append(
            "CONFIRMED_FACT requires at least one documentary support "
            "(primary document, official announcement, registration record, "
            "or licensed feed record)"
        )
    if view.has_refuting_kind(DOCUMENTARY_KINDS):
        reasons.append(
            "documentary evidence refuting this claim is present; resolve to "
            "DISPUTED or FALSE_OR_MANIPULATED instead"
        )
    if view.depends_on_superseded:
        reasons.append("claim depends on a superseded claim and must be re-examined")
    return GateResult(not reasons, tuple(reasons))


def _gate_direct_source(view: EvidenceView, sources: Mapping[SourceId, Source]) -> GateResult:
    for evidence in view.active_supporting:
        source = sources.get(evidence.source_id)
        if (
            source is not None
            and source.directness is SourceDirectness.DIRECT
            and evidence.kind in _DIRECT_STATEMENT_KINDS
        ):
            return GateResult(True)
    return GateResult(
        False,
        (
            "DIRECT_SOURCE_STATEMENT requires supporting evidence from a source "
            "marked DIRECT carrying a first-hand statement",
        ),
    )


def _gate_independently_corroborated(
    view: EvidenceView, _sources: Mapping[SourceId, Source]
) -> GateResult:
    if view.independent_support_count >= MIN_INDEPENDENT_ORIGINS:
        return GateResult(True)
    return GateResult(
        False,
        (
            f"INDEPENDENTLY_CORROBORATED requires {MIN_INDEPENDENT_ORIGINS} independent "
            f"origins, found {view.independent_support_count}; reports sharing a source "
            "root, an organisation, or a derivation ancestor count once",
        ),
    )


def _gate_single_source(view: EvidenceView, _sources: Mapping[SourceId, Source]) -> GateResult:
    if view.active_supporting:
        return GateResult(True)
    return GateResult(False, ("SINGLE_SOURCE_REPORT requires at least one active support",))


def _gate_informed_inference(view: EvidenceView, _sources: Mapping[SourceId, Source]) -> GateResult:
    if not view.active_supporting:
        return GateResult(False, ("INFORMED_INFERENCE requires evidence to reason from",))
    if view.depends_on_superseded:
        return GateResult(False, ("inference rests on a superseded claim and must be re-examined",))
    return GateResult(True)


def _gate_forecast(view: EvidenceView, _sources: Mapping[SourceId, Source]) -> GateResult:
    reasons: list[str] = []
    if view.forecast_horizon_days is None or view.forecast_horizon_days <= 0:
        reasons.append("FORECAST requires a positive resolution horizon in days")
    if not view.active_supporting:
        reasons.append("FORECAST requires evidence to reason from")
    return GateResult(not reasons, tuple(reasons))


def _gate_disputed(view: EvidenceView, _sources: Mapping[SourceId, Source]) -> GateResult:
    if view.active_supporting and view.active_refuting:
        return GateResult(True)
    return GateResult(False, ("DISPUTED requires both supporting and refuting active evidence",))


def _gate_false(view: EvidenceView, _sources: Mapping[SourceId, Source]) -> GateResult:
    if view.has_refuting_kind(DOCUMENTARY_KINDS):
        return GateResult(True)
    return GateResult(
        False,
        (
            "FALSE_OR_MANIPULATED requires documentary refutation; a contested "
            "report without documentary refutation is DISPUTED",
        ),
    )


def _gate_unresolved(_view: EvidenceView, _sources: Mapping[SourceId, Source]) -> GateResult:
    # Always available. Retreating to "we do not know" must never be blocked,
    # because it is the safe state and the destination of every correction.
    return GateResult(True)


_Gate = Callable[[EvidenceView, Mapping[SourceId, Source]], GateResult]

#: Evidence gate for each target status.
GATES: Mapping[TruthStatus, _Gate] = MappingProxyType(
    {
        TruthStatus.CONFIRMED_FACT: _gate_confirmed_fact,
        TruthStatus.DIRECT_SOURCE_STATEMENT: _gate_direct_source,
        TruthStatus.INDEPENDENTLY_CORROBORATED: _gate_independently_corroborated,
        TruthStatus.SINGLE_SOURCE_REPORT: _gate_single_source,
        TruthStatus.INFORMED_INFERENCE: _gate_informed_inference,
        TruthStatus.FORECAST: _gate_forecast,
        TruthStatus.DISPUTED: _gate_disputed,
        TruthStatus.FALSE_OR_MANIPULATED: _gate_false,
        TruthStatus.UNRESOLVED: _gate_unresolved,
    }
)


def is_structurally_legal(current: TruthStatus, target: TruthStatus) -> bool:
    """Whether the table permits this transition, ignoring evidence."""
    return target in TRANSITION_TABLE.get(current, frozenset())


def evaluate_transition(
    current: TruthStatus,
    target: TruthStatus,
    view: EvidenceView,
    sources: Mapping[SourceId, Source],
) -> GateResult:
    """Check a transition without applying it.

    Returns a failing :class:`GateResult` rather than raising, so callers can
    present every reason a claim cannot yet be promoted.
    """
    if not is_structurally_legal(current, target):
        return GateResult(
            False, (f"transition {current.value} -> {target.value} is not permitted",)
        )
    return GATES[target](view, sources)


def apply_transition(
    claim: Claim,
    target: TruthStatus,
    view: EvidenceView,
    sources: Mapping[SourceId, Source],
) -> Claim:
    """Return a successor claim at ``target``.

    The original claim is untouched. The caller is responsible for recording the
    SUPERSEDES edge; :mod:`nqfin.domain.graph` does this in one step via
    :meth:`ProvenanceGraph.transition_claim`.

    Raises:
        IllegalTransitionError: the transition is not in the table.
        EvidenceRequirementError: the transition is legal but unsupported.
    """
    if not is_structurally_legal(claim.status, target):
        raise IllegalTransitionError(
            f"transition {claim.status.value} -> {target.value} is not permitted"
        )
    gate = GATES[target](view, sources)
    if not gate.satisfied:
        raise EvidenceRequirementError(f"evidence does not support {target.value}", gate.reasons)
    return claim.with_status(target)
