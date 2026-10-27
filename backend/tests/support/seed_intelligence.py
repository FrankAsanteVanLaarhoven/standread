"""A deterministic, explicitly synthetic graph for end-to-end verification.

Browser journeys against an empty graph prove that pages render, which is the
weakest thing worth knowing. Proving that a customer sees a *narrower* view than
an editor needs both views to have something in them, and proving that a
protected source stays protected needs a protected source to exist.

**Everything here is invented.** Rian Vale, Northbridge Athletic and the
Northbridge Registry are not people, clubs or outlets; the names were chosen so
that nobody reading a test failure could mistake one for a real person, and the
guard in :func:`seed` refuses to run at all unless a caller has explicitly opted
in. Seeding a production store with fictional football would be the single worst
thing this repository could do to its own premise.

Two names differ only by a diacritic — *Rian Vale* and *Rían Vale*. That is not
decoration. An earlier defect graded those as `EXACT_CANONICAL` and
`NORMALISED`, so the ambiguity detector keyed on the grade never fired and the
resolver would have auto-selected one of two different people. The fix keyed
collisions on the comparable form instead, and this pair is what keeps that
fixed.

Written through the domain rather than into tables. `add_source`, `add_evidence`
and `add_claim` run the same validation production ingestion runs, so a fixture
cannot create a state the application would refuse — which is the whole reason a
fixture is worth trusting.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from sqlalchemy import Engine

from nqfin.domain.enums import EvidenceKind, SourceDirectness, Stance, TruthStatus
from nqfin.domain.graph import ProvenanceGraph
from nqfin.domain.ids import ClaimId, EventId, EvidenceId, SourceId
from nqfin.domain.models import Assertion, Claim, Evidence, Source
from nqfin.entities.models import Entity, EntityId, EntityKind
from nqfin.entities.registry import EntityRegistry
from nqfin.persistence.entity_store import dump_registry
from nqfin.persistence.store import dump_graph

#: Opt-in. Absent means refuse.
#:
#: A guard rather than a convention because the failure is unrecoverable in the
#: way that matters: fictional football in a production graph is
#: indistinguishable from real football to every surface downstream, and the
#: append-only design means it cannot be deleted afterwards.
ALLOW_ENV = "NQFIN_ALLOW_TEST_FIXTURES"

#: A fixed instant, so two runs produce identical timestamps and a test can
#: assert on them. Deliberately in the past and obviously synthetic.
EPOCH = datetime(2026, 1, 1, 12, 0, tzinfo=UTC)


class FixtureRefusedError(RuntimeError):
    """Raised when a caller has not opted in to seeding synthetic football."""


@dataclass(frozen=True, slots=True)
class SeededCorpus:
    """What was created, so a test can name it rather than rediscover it."""

    ambiguous_name: str
    ambiguous_variant: str
    unambiguous_name: str
    club_name: str

    ordinary_source_id: str
    derivative_source_id: str
    protected_source_id: str

    corroborated_claim_id: str
    contradicted_claim_id: str
    superseded_claim_id: str
    superseding_claim_id: str
    protected_claim_id: str

    ambiguous_entity_id: str
    ambiguous_variant_entity_id: str
    unambiguous_entity_id: str
    club_entity_id: str


# Fixed identifiers, so the corpus is addressable from a URL in a browser test
# and identical on every run.
ORDINARY = SourceId("src_seed_registry")
DERIVATIVE = SourceId("src_seed_relay")
PROTECTED = SourceId("src_seed_protected")

CLAIM_CORROBORATED = ClaimId("clm_seed_corroborated")
CLAIM_CONTRADICTED = ClaimId("clm_seed_contradicted")
CLAIM_SUPERSEDED = ClaimId("clm_seed_superseded")
CLAIM_SUPERSEDING = ClaimId("clm_seed_superseding")
CLAIM_PROTECTED = ClaimId("clm_seed_protected")

AMBIGUOUS = "Rian Vale"
AMBIGUOUS_VARIANT = "Rían Vale"
UNAMBIGUOUS = "Tomas Ekwueme-Hart"
CLUB = "Northbridge Athletic"


def _guard() -> None:
    if os.environ.get(ALLOW_ENV) != "1":
        raise FixtureRefusedError(
            f"refusing to seed synthetic football: set {ALLOW_ENV}=1 to opt in. "
            "This corpus invents players, clubs and sources, and the graph is "
            "append-only — a production store seeded by accident cannot be cleaned, "
            "only discarded."
        )


ENTITY_AMBIGUOUS = EntityId("ent_seed_vale_a")
ENTITY_AMBIGUOUS_VARIANT = EntityId("ent_seed_vale_b")
ENTITY_UNAMBIGUOUS = EntityId("ent_seed_hart")
ENTITY_CLUB = EntityId("ent_seed_northbridge")


def build_registry() -> EntityRegistry:
    """The identities search actually reads.

    Separate from the graph on purpose, and easy to forget: `entity_search`
    reads the registry, not the provenance graph, so a corpus that seeded claims
    and evidence alone returned "0 found" for every name in it — which reads as
    an empty product rather than an unseeded one.

    The two Vale entities differ only by a diacritic. That pair is the fixture's
    reason for existing: an earlier resolver graded them `EXACT_CANONICAL` and
    `NORMALISED`, so an ambiguity check keyed on the grade never fired and one of
    two different people would have been auto-selected. Neither may be
    auto-selectable.
    """
    registry = EntityRegistry()
    registry.add_entity(
        Entity(
            id=ENTITY_AMBIGUOUS,
            display_name=AMBIGUOUS,
            kind=EntityKind.PLAYER,
            created_at=EPOCH,
        )
    )
    registry.add_entity(
        Entity(
            id=ENTITY_AMBIGUOUS_VARIANT,
            display_name=AMBIGUOUS_VARIANT,
            kind=EntityKind.PLAYER,
            created_at=EPOCH,
        )
    )
    registry.add_entity(
        Entity(
            id=ENTITY_UNAMBIGUOUS,
            display_name=UNAMBIGUOUS,
            kind=EntityKind.PLAYER,
            created_at=EPOCH,
        )
    )
    registry.add_entity(
        Entity(
            id=ENTITY_CLUB,
            display_name=CLUB,
            kind=EntityKind.CLUB,
            created_at=EPOCH,
        )
    )
    return registry


def build_graph() -> tuple[ProvenanceGraph, SeededCorpus]:
    """The corpus in memory, built through the domain's own constructors.

    Idempotent by construction: every identifier is fixed and nothing is
    generated, so building twice yields the same graph rather than a second copy
    of it.
    """
    graph = ProvenanceGraph()

    # --- sources ---------------------------------------------------------
    registry = graph.add_source(
        Source(
            id=ORDINARY,
            display_name="Northbridge Registry",
            directness=SourceDirectness.DIRECT,
            organisation_id=None,
        )
    )
    # Republishes the registry. Its evidence must never count as a second
    # independent origin, which is the property the whole platform rests on.
    graph.add_source(
        Source(
            id=DERIVATIVE,
            display_name="Northbridge Weekly Relay",
            directness=SourceDirectness.INDIRECT,
            root_source_id=registry.id,
        )
    )
    # The one that must never reach a customer surface.
    graph.add_source(
        Source(
            id=PROTECTED,
            display_name="Confidential contact at Northbridge",
            directness=SourceDirectness.DIRECT,
            protected=True,
        )
    )

    # --- claims ----------------------------------------------------------
    corroborated = graph.add_claim(
        Claim(
            id=CLAIM_CORROBORATED,
            statement=f"{AMBIGUOUS} is registered with {CLUB}",
            status=TruthStatus.SINGLE_SOURCE_REPORT,
        )
    )
    contradicted = graph.add_claim(
        Claim(
            id=CLAIM_CONTRADICTED,
            statement=f"{UNAMBIGUOUS} has left {CLUB}",
            status=TruthStatus.DISPUTED,
        )
    )
    superseded = graph.add_claim(
        Claim(
            id=CLAIM_SUPERSEDED,
            statement=f"{UNAMBIGUOUS} joins {CLUB} on a one-year agreement",
            status=TruthStatus.SINGLE_SOURCE_REPORT,
        )
    )
    # Not added yet: `supersede` adds it, which is the supported path.
    superseding = Claim(
        id=CLAIM_SUPERSEDING,
        statement=f"{UNAMBIGUOUS} joins {CLUB} on a two-year agreement",
        status=TruthStatus.SINGLE_SOURCE_REPORT,
    )
    protected_claim = graph.add_claim(
        Claim(
            id=CLAIM_PROTECTED,
            statement=f"{CLUB} has approached a second registered player",
            status=TruthStatus.SINGLE_SOURCE_REPORT,
        )
    )

    # --- evidence --------------------------------------------------------
    # Identifiers are fixed rather than generated. `Evidence` and `Assertion`
    # both default to a fresh id, so a second seed would append a duplicate set
    # rather than skipping one already written — which is the difference between
    # idempotent and merely re-runnable.
    def evidence(
        source: SourceId, summary: str, offset: int, *, derived: EvidenceId | None = None
    ) -> Evidence:
        when = EPOCH + timedelta(days=offset)
        return graph.add_evidence(
            Evidence(
                id=EvidenceId(f"evd_seed_{offset}"),
                kind=EvidenceKind.PUBLISHED_REPORT,
                source_id=source,
                summary=summary,
                derived_from=(derived,) if derived is not None else (),
                obtained_at=when,
                created_at=when,
            )
        )

    def attach(claim: ClaimId, ev: Evidence, stance: Stance) -> None:
        graph.add_assertion(
            Assertion(
                id=EventId(f"asr_seed_{ev.id}_{claim}"),
                claim_id=claim,
                evidence_id=ev.id,
                stance=stance,
                asserted_at=EPOCH + timedelta(days=1),
            )
        )

    first = evidence(ORDINARY, f"Registry entry lists {AMBIGUOUS} at {CLUB}", 0)
    attach(corroborated.id, first, Stance.SUPPORTS)

    # The relay's report derives from the registry's, so it adds reach and no
    # independence. A customer seeing "reported through 2, checkable through 1"
    # is seeing exactly that distinction.
    relayed = evidence(
        DERIVATIVE, f"Relay repeats the registry entry for {AMBIGUOUS}", 1, derived=first.id
    )
    attach(corroborated.id, relayed, Stance.SUPPORTS)

    refuting = evidence(ORDINARY, f"Registry still lists {UNAMBIGUOUS} at {CLUB}", 2)
    attach(contradicted.id, refuting, Stance.REFUTES)

    protected_evidence = evidence(PROTECTED, "Contact describes an approach", 3)
    attach(protected_claim.id, protected_evidence, Stance.SUPPORTS)

    # A second claim on the same protected source. Two claims, one hidden
    # origin: if a customer could tell they share a source, the redaction has
    # been undone by correlation rather than by disclosure.
    second_protected = evidence(PROTECTED, "Contact confirms the registration", 4)
    attach(corroborated.id, second_protected, Stance.SUPPORTS)

    # And a protected *denial*, which this corpus did not have.
    #
    # Every protected source here supported a claim, so the redaction the
    # journeys exercised was only ever the supporting kind — and the
    # contradictions route, which passed its rows through untouched, published
    # the identifier of any protected source that denied something. The browser
    # journey looked straight at it and had nothing to find.
    #
    # A fixture that only contains the cases already handled cannot fail. This
    # one now contains the case that did.
    protected_denial = evidence(PROTECTED, "Contact disputes the departure", 5)
    attach(contradicted.id, protected_denial, Stance.REFUTES)

    # --- supersession ----------------------------------------------------
    #
    # Through the domain, so the successor inherits the predecessor's
    # assertions: a correction restates a claim rather than discarding what was
    # already known about it.
    graph.supersede(superseded.id, superseding, EPOCH + timedelta(days=5))

    return graph, SeededCorpus(
        ambiguous_name=AMBIGUOUS,
        ambiguous_variant=AMBIGUOUS_VARIANT,
        unambiguous_name=UNAMBIGUOUS,
        club_name=CLUB,
        ordinary_source_id=str(ORDINARY),
        derivative_source_id=str(DERIVATIVE),
        protected_source_id=str(PROTECTED),
        corroborated_claim_id=str(CLAIM_CORROBORATED),
        contradicted_claim_id=str(CLAIM_CONTRADICTED),
        superseded_claim_id=str(CLAIM_SUPERSEDED),
        superseding_claim_id=str(CLAIM_SUPERSEDING),
        protected_claim_id=str(CLAIM_PROTECTED),
        ambiguous_entity_id=str(ENTITY_AMBIGUOUS),
        ambiguous_variant_entity_id=str(ENTITY_AMBIGUOUS_VARIANT),
        unambiguous_entity_id=str(ENTITY_UNAMBIGUOUS),
        club_entity_id=str(ENTITY_CLUB),
    )


def seed(engine: Engine) -> SeededCorpus:
    """Write the corpus to a store, once.

    Restart-safe because it goes through `dump_graph`, the same insert-only
    writer production uses: the server reconstructs it on the next boot exactly
    as it reconstructs anything else. Idempotent because every identifier is
    fixed and the writer skips rows that already exist.
    """
    _guard()
    graph, corpus = build_graph()
    registry = build_registry()
    with engine.begin() as conn:
        dump_graph(graph, conn)
        # The registry too, or search finds nothing that the claims talk about.
        dump_registry(registry, conn)
    return corpus


__all__ = [
    "ALLOW_ENV",
    "AMBIGUOUS",
    "AMBIGUOUS_VARIANT",
    "CLUB",
    "UNAMBIGUOUS",
    "FixtureRefusedError",
    "SeededCorpus",
    "build_graph",
    "seed",
]
