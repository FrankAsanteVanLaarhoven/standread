"""Explainable confidence scoring.

Every factor is a named, bounded multiplier with a human-readable explanation
attached. There is no learned model here, and that is a deliberate choice
recorded in ADR-0004: a newsroom that cannot explain why a number moved cannot
defend the number, and a number nobody can defend is worse than no number.

The score is never 0.0 or 1.0. Certainty is not a state this system can reach
from evidence, and reserving the endpoints keeps that visible in the output
rather than buried in a policy document.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime, timedelta
from types import MappingProxyType

from nqfin.domain.enums import TruthStatus
from nqfin.domain.ids import SourceId
from nqfin.domain.models import Source
from nqfin.domain.truth_status import EvidenceView

#: Base credence implied by a claim's status before any modifiers.
BASE_BY_STATUS: Mapping[TruthStatus, float] = MappingProxyType(
    {
        TruthStatus.CONFIRMED_FACT: 0.97,
        TruthStatus.DIRECT_SOURCE_STATEMENT: 0.80,
        TruthStatus.INDEPENDENTLY_CORROBORATED: 0.75,
        TruthStatus.SINGLE_SOURCE_REPORT: 0.45,
        TruthStatus.INFORMED_INFERENCE: 0.35,
        TruthStatus.FORECAST: 0.30,
        TruthStatus.DISPUTED: 0.25,
        TruthStatus.UNRESOLVED: 0.15,
        TruthStatus.FALSE_OR_MANIPULATED: 0.02,
    }
)

#: Time for the recency modifier to fall halfway to its floor.
RECENCY_HALF_LIFE = timedelta(days=21)

#: Recency never drives a score below this fraction of its undecayed value.
#: Old evidence becomes less current, not less true.
RECENCY_FLOOR = 0.70

MIN_SCORE = 0.01
MAX_SCORE = 0.99


@dataclass(frozen=True, slots=True)
class Factor:
    """One named contribution to a confidence score."""

    name: str
    multiplier: float
    explanation: str


@dataclass(frozen=True, slots=True)
class ConfidenceBreakdown:
    """A score together with every input that produced it."""

    score: float
    base: float
    status: TruthStatus
    factors: tuple[Factor, ...]

    def explain(self) -> tuple[str, ...]:
        """Ordered, human-readable account of how the score was reached."""
        lines = [f"base {self.base:.2f} from status {self.status.value}"]
        lines.extend(f"x{f.multiplier:.3f} {f.name}: {f.explanation}" for f in self.factors)
        lines.append(f"= {self.score:.3f}")
        return tuple(lines)


def _source_quality(view: EvidenceView, sources: Mapping[SourceId, Source]) -> Factor:
    priors = sorted(
        (
            sources[e.source_id].reliability_prior
            for e in view.active_supporting
            if e.source_id in sources
        ),
        reverse=True,
    )
    if not priors:
        return Factor("source_quality", 1.0, "no rated supporting source")
    best = priors[:2]
    mean_prior = sum(best) / len(best)
    # Maps a [0, 1] prior onto [0.70, 1.15]. A source with no track record
    # (0.5) is neutral-ish at 0.925 rather than rewarded.
    multiplier = 0.70 + 0.45 * mean_prior
    return Factor(
        "source_quality",
        multiplier,
        f"mean reliability prior {mean_prior:.2f} across {len(best)} strongest source(s)",
    )


def _independence(view: EvidenceView) -> Factor:
    n = view.independent_support_count
    multiplier = min(1.0 + 0.08 * max(n - 1, 0), 1.25)
    return Factor(
        "independence",
        multiplier,
        f"{n} independent origin(s) after collapsing shared roots and derivations",
    )


def _recency(view: EvidenceView, now: datetime) -> Factor:
    if not view.active_supporting:
        return Factor("recency", 1.0, "no active supporting evidence to age")
    newest = max(e.obtained_at for e in view.active_supporting)
    age = now - newest
    if age.total_seconds() < 0:
        age = timedelta(0)
    decay = 0.5 ** (age / RECENCY_HALF_LIFE)
    multiplier = RECENCY_FLOOR + (1.0 - RECENCY_FLOOR) * decay
    return Factor(
        "recency",
        multiplier,
        f"newest support is {age.days}d old (half-life {RECENCY_HALF_LIFE.days}d, "
        f"floor {RECENCY_FLOOR:.2f})",
    )


def _contradiction(view: EvidenceView) -> Factor:
    n = len(view.active_refuting)
    if n == 0:
        return Factor("contradiction", 1.0, "no active refuting evidence")
    multiplier = max(1.0 - 0.15 * n, 0.50)
    return Factor("contradiction", multiplier, f"{n} active refuting item(s)")


def _dependency(view: EvidenceView) -> Factor:
    if not view.depends_on_superseded:
        return Factor("dependency", 1.0, "no superseded dependency")
    return Factor(
        "dependency",
        0.60,
        "claim rests on a superseded claim and has not been re-examined",
    )


def score_claim(
    status: TruthStatus,
    view: EvidenceView,
    sources: Mapping[SourceId, Source],
    now: datetime,
) -> ConfidenceBreakdown:
    """Score a claim, returning the value and every factor behind it.

    ``now`` is required rather than defaulted so that scoring is a pure function
    of its arguments and identical inputs always produce identical output.
    """
    base = BASE_BY_STATUS[status]
    factors = (
        _source_quality(view, sources),
        _independence(view),
        _recency(view, now),
        _contradiction(view),
        _dependency(view),
    )
    raw = base
    for factor in factors:
        raw *= factor.multiplier
    return ConfidenceBreakdown(
        score=min(max(raw, MIN_SCORE), MAX_SCORE),
        base=base,
        status=status,
        factors=factors,
    )
