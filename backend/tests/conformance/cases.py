"""The adapter conformance suite.

Plain functions rather than test methods, for two reasons. They run against
every registered adapter automatically, so adding an adapter means adding one
registry entry rather than a test file. And they can be invoked directly
against a deliberately broken adapter to prove the suite actually catches it -
see ``test_suite_has_teeth.py``. A conformance suite nobody has tried to fool
is a checklist, not a control.

Each check raises ``AssertionError`` with a message written for whoever is
about to wire a real provider, not for whoever wrote the check.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime

from nqfin.domain.enums import SourceDirectness
from nqfin.ingestion.adapter import SourceAdapter
from nqfin.ingestion.models import RawItem

PUBLISHED_AT = datetime(2026, 3, 1, 9, 30, tzinfo=UTC)


@dataclass(frozen=True)
class AdapterUnderTest:
    """An adapter plus payloads exercising its declared capabilities."""

    name: str
    adapter: SourceAdapter
    raw: RawItem
    """A payload that declares derivation parents. Adapters that support
    derivation must carry them through; adapters that do not must drop them."""


def check_normalisation_is_deterministic(adapter: SourceAdapter, raw: RawItem) -> None:
    """Same payload, same record. No clock, no randomness, no hidden state."""
    first = adapter.normalise(raw)
    second = adapter.normalise(raw)
    assert first == second, (
        f"{adapter.provider}: normalise is not deterministic. An adapter that "
        "reads the clock or generates ids cannot be replayed, and replay is how "
        "ingestion recovers."
    )


def check_kind_is_declared(adapter: SourceAdapter, raw: RawItem) -> None:
    record = adapter.normalise(raw)
    permitted = adapter.capabilities.permitted_kinds
    assert record.evidence.kind in permitted, (
        f"{adapter.provider}: emitted {record.evidence.kind.value}, which is not "
        f"in its declared kinds {sorted(k.value for k in permitted)}. Evidence "
        "kind decides what can confirm a claim, so an adapter must not widen "
        "its own vocabulary."
    )


def check_permission_is_declared(adapter: SourceAdapter, raw: RawItem) -> None:
    record = adapter.normalise(raw)
    permitted = adapter.capabilities.permitted_permissions
    assert record.evidence.permission in permitted, (
        f"{adapter.provider}: emitted permission "
        f"{record.evidence.permission.value}, not in its declared set. "
        "Publication permission is enforced at the publishing boundary; an "
        "adapter that widens it can make unquotable material quotable."
    )


def check_keys_are_namespaced(adapter: SourceAdapter, raw: RawItem) -> None:
    """Two providers using integer ids must never collide.

    A collision merges unrelated evidence into one node, which is a fabricated
    corroboration - the exact failure the independence engine exists to stop.
    """
    record = adapter.normalise(raw)
    for label, key in (
        ("evidence", record.evidence.external_key),
        ("source", record.source.external_key),
    ):
        assert key.startswith(f"{adapter.provider}:"), (
            f"{adapter.provider}: {label} key {key!r} is not namespaced by "
            "provider, so it can collide with another provider's ids."
        )


def check_obtained_at_is_the_publication_time(adapter: SourceAdapter, raw: RawItem) -> None:
    """Never substitute ingestion time for publication time.

    Recency scoring reads this field. Stamping 'now' on a three-year-old
    article makes it score as breaking news.
    """
    record = adapter.normalise(raw)
    assert record.evidence.obtained_at == raw.published_at, (
        f"{adapter.provider}: obtained_at is {record.evidence.obtained_at}, not "
        f"the payload's {raw.published_at}. Recency scoring reads this field."
    )


def check_content_hash_is_preserved(adapter: SourceAdapter, raw: RawItem) -> None:
    """The hash is what lets an assertion be re-verified against the bytes seen."""
    record = adapter.normalise(raw)
    if raw.content_hash is not None:
        assert record.evidence.content_hash == raw.content_hash, (
            f"{adapter.provider}: dropped the content hash. Without it, an "
            "assertion cannot be re-verified against what was actually seen."
        )


def check_reliability_prior_is_not_invented(adapter: SourceAdapter, raw: RawItem) -> None:
    """0.5 means 'unrated'. A prior is earned from an audited record.

    An adapter that assigns a high prior because a provider is expensive, or a
    handle is verified, is laundering a commercial fact into an evidential one.
    """
    record = adapter.normalise(raw)
    assert record.source.reliability_prior == 0.5, (
        f"{adapter.provider}: assigned a reliability prior of "
        f"{record.source.reliability_prior}. Adapters must emit 0.5 (unrated); "
        "priors are set from an audited accuracy record, not by the adapter."
    )


def check_directness_declaration_is_honoured(adapter: SourceAdapter, raw: RawItem) -> None:
    """An adapter that cannot carry first-hand statements must never say DIRECT."""
    record = adapter.normalise(raw)
    if not adapter.capabilities.may_emit_direct_sources:
        assert record.source.directness is not SourceDirectness.DIRECT, (
            f"{adapter.provider}: emitted a DIRECT source despite declaring it "
            "cannot carry first-hand statements. DIRECT unlocks "
            "DIRECT_SOURCE_STATEMENT."
        )
    if raw.author_is_aggregator:
        assert record.source.directness is SourceDirectness.AGGREGATOR, (
            f"{adapter.provider}: payload is from a declared aggregator but the "
            "source was not marked AGGREGATOR. Aggregators must contribute no "
            "origin of their own, or republication reads as corroboration."
        )


def check_derivation_declaration_is_honoured(adapter: SourceAdapter, raw: RawItem) -> None:
    """The check this whole suite exists for.

    An adapter that drops a derivation link converts circular reporting into
    apparent independent corroboration. That is not a data-quality defect; it is
    the failure mode the platform is built to prevent.
    """
    record = adapter.normalise(raw)
    emitted = set(record.evidence.derived_from_external_keys)
    declared_parents = raw.derivation_parents()

    if not adapter.capabilities.supports_derivation:
        assert not emitted, (
            f"{adapter.provider}: emitted derivation keys while declaring "
            "supports_derivation=False. Either the declaration is wrong or the "
            "adapter is inventing provenance it cannot actually see."
        )
        return

    assert declared_parents, (
        "conformance payload must declare derivation parents to exercise this "
        "check; fix the registry entry, not the adapter"
    )
    for parent in declared_parents:
        expected = f"{adapter.provider}:{parent}"
        assert expected in emitted, (
            f"{adapter.provider}: payload declares it derives from {parent!r}, "
            f"but {expected!r} is not in the emitted derivation keys "
            f"{sorted(emitted)}. A dropped derivation link turns republication "
            "into apparent independent corroboration."
        )


def check_summary_is_populated(adapter: SourceAdapter, raw: RawItem) -> None:
    record = adapter.normalise(raw)
    assert record.evidence.summary.strip(), (
        f"{adapter.provider}: emitted an empty summary. Evidence nobody can "
        "read is evidence nobody can check."
    )


#: Every check, run against every registered adapter.
CONFORMANCE_CHECKS = (
    check_normalisation_is_deterministic,
    check_kind_is_declared,
    check_permission_is_declared,
    check_keys_are_namespaced,
    check_obtained_at_is_the_publication_time,
    check_content_hash_is_preserved,
    check_reliability_prior_is_not_invented,
    check_directness_declaration_is_honoured,
    check_derivation_declaration_is_honoured,
    check_summary_is_populated,
)
