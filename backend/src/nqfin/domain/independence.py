"""Source independence and circular-reporting detection.

This is the load-bearing module of NQ-FIN. Every credibility claim the platform
makes reduces to one question: *are these two reports actually two reports?*

Aggregation platforms answer it by counting bylines, which is why a single
briefing reproduced by six outlets reads as overwhelming confirmation. Here, two
pieces of evidence corroborate each other only if their origin sets are
disjoint, where an origin set is computed over both the derivation chain of the
evidence and the ancestry of the source that supplied it.

Consequences, stated plainly because they are deliberate:

* An aggregator never contributes an origin of its own. It resolves to whatever
  it republished, or, if that is unrecorded, to an opaque unknown-origin key
  that cannot corroborate anything else.
* Two reporters at one organisation resolve to one origin. This is stricter
  than reality sometimes warrants and will occasionally suppress genuine
  independent corroboration within a large newsroom. That error direction is
  chosen on purpose: under-crediting corroboration produces a cautious status,
  over-crediting it produces a false confirmation.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping

from nqfin.domain.enums import SourceDirectness
from nqfin.domain.errors import CyclicProvenanceError, UnknownNodeError
from nqfin.domain.ids import EvidenceId, SourceId, SourceRootKey
from nqfin.domain.models import Evidence, Source

_MAX_CHAIN_DEPTH = 64


def resolve_source_root(
    source_id: SourceId,
    sources: Mapping[SourceId, Source],
) -> SourceRootKey:
    """Resolve a source to the key identifying its independent origin.

    Follows ``root_source_id`` to the head of the relay chain, then collapses to
    the organisation when one is recorded.

    Raises:
        UnknownNodeError: if the source, or a link in its chain, is not known.
        CyclicProvenanceError: if the relay chain loops.
    """
    seen: set[SourceId] = set()
    current = source_id
    for _ in range(_MAX_CHAIN_DEPTH):
        if current in seen:
            raise CyclicProvenanceError(f"source relay chain loops at {current}")
        seen.add(current)
        source = sources.get(current)
        if source is None:
            raise UnknownNodeError(f"unknown source {current}")
        if source.root_source_id is None:
            if source.organisation_id is not None:
                return SourceRootKey(f"org:{source.organisation_id}")
            return SourceRootKey(f"src:{source.id}")
        current = source.root_source_id
    raise CyclicProvenanceError(f"source relay chain exceeded depth {_MAX_CHAIN_DEPTH}")


#: Marks a root that stands for something we cannot reach. A root carrying it
#: is *unverifiable*, never independent (ADR-0021).
STUB_ROOT_PREFIX = "unverifiable:"


def is_verifiable(root: SourceRootKey) -> bool:
    """Whether this origin is something we actually hold."""
    return not root.startswith(STUB_ROOT_PREFIX)


def origin_keys(
    evidence: Evidence,
    evidence_index: Mapping[EvidenceId, Evidence],
    sources: Mapping[SourceId, Source],
) -> frozenset[SourceRootKey]:
    """Compute the set of independent origins a piece of evidence rests on.

    Walks the ``derived_from`` closure. Evidence with no derivation contributes
    its own source root. Evidence that is derived contributes the origins of
    everything it was derived from, and contributes its own source root *only*
    if the supplying source is not an aggregator - a wire desk adds no
    independent knowledge, a reporter who adds their own checking does.
    """
    roots: set[SourceRootKey] = set()
    seen: set[EvidenceId] = set()
    stack: list[EvidenceId] = [evidence.id]
    index = dict(evidence_index)
    index.setdefault(evidence.id, evidence)

    while stack:
        current_id = stack.pop()
        if current_id in seen:
            continue
        seen.add(current_id)
        if len(seen) > _MAX_CHAIN_DEPTH:
            raise CyclicProvenanceError(
                f"evidence derivation chain exceeded depth {_MAX_CHAIN_DEPTH}"
            )

        current = index.get(current_id)
        if current is None:
            # A derivation pointing outside the known graph is an unverifiable
            # origin. It gets an opaque key so it can never be double-counted
            # as corroboration, and never silently disappears either.
            roots.add(SourceRootKey(f"{STUB_ROOT_PREFIX}unknown-evidence:{current_id}"))
            continue

        source = sources.get(current.source_id)
        if source is None:
            raise UnknownNodeError(f"unknown source {current.source_id}")

        # A cited source we cannot reach contributes an opaque key, so two
        # reports citing the same unreachable thing are not independent - but
        # it is never a verified origin. Prefixed so consumers can tell an
        # unverifiable lineage from an independent one (ADR-0021): counting a
        # stub as independent would launder an inaccessible citation into
        # corroboration.
        for stub_id in current.cites_stubs:
            roots.add(SourceRootKey(f"{STUB_ROOT_PREFIX}{stub_id}"))

        # Citing a stub *is* a derivation - from something we cannot see. An
        # aggregator republishing an unreachable source adds no independent
        # knowledge, exactly as one republishing a wire story does not; treating
        # the citation as no derivation at all would hand it its own origin and
        # turn "we cannot check this" into "an independent outlet said so".
        has_derivation = bool(current.derived_from) or bool(current.cites_stubs)
        contributes_own_origin = (
            not has_derivation or source.directness is not SourceDirectness.AGGREGATOR
        )
        if contributes_own_origin:
            roots.add(resolve_source_root(current.source_id, sources))

        stack.extend(current.derived_from)

    return frozenset(roots)


def independent_groups(
    evidence: Iterable[Evidence],
    evidence_index: Mapping[EvidenceId, Evidence],
    sources: Mapping[SourceId, Source],
) -> tuple[frozenset[SourceRootKey], ...]:
    """Partition evidence into mutually independent origin groups.

    Two pieces of evidence sharing any origin key are merged into one group, so
    the number of groups is the number of genuinely independent lines of
    knowledge. Returned in a deterministic order (sorted by smallest key) so
    that callers and tests never depend on set iteration order.
    """
    groups: list[set[SourceRootKey]] = []
    for item in evidence:
        keys = set(origin_keys(item, evidence_index, sources))
        if not keys:
            continue
        overlapping = [g for g in groups if g & keys]
        merged = keys.union(*overlapping) if overlapping else keys
        groups = [g for g in groups if not (g & keys)]
        groups.append(merged)
    return tuple(sorted((frozenset(g) for g in groups), key=lambda g: min(g)))


def count_verifiable_independent(
    evidence: Iterable[Evidence],
    evidence_index: Mapping[EvidenceId, Evidence],
    sources: Mapping[SourceId, Source],
) -> int:
    """Independent origins that are actually reachable.

    A group whose every root is unverifiable supports nothing: two reports each
    citing something nobody can read are not two-way confirmation, and counting
    them as such is exactly the laundering ADR-0021 forbids.
    """
    return sum(
        1
        for group in independent_groups(evidence, evidence_index, sources)
        if any(is_verifiable(root) for root in group)
    )


def count_independent(
    evidence: Iterable[Evidence],
    evidence_index: Mapping[EvidenceId, Evidence],
    sources: Mapping[SourceId, Source],
) -> int:
    """Number of independent lines of knowledge behind a set of evidence.

    This is the number that gates INDEPENDENTLY_CORROBORATED. It is bounded
    above by the count of evidence items and is frequently much smaller.
    """
    return len(independent_groups(evidence, evidence_index, sources))
