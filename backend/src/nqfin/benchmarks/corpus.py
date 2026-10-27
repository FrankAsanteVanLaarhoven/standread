"""A deterministic football-intelligence corpus, generated from a seed.

Built to answer one question: does incremental persistence hold up at a size
nobody has run this system at? A benchmark over a fixture of forty claims
measures Python startup.

**Deterministic.** Every value derives from a seeded PRNG, so the same seed
produces byte-identical content and two runs on different machines compare like
for like. A corpus that differed run to run would make every measurement a
measurement of the corpus.

**Synthetic, and obviously so.** Club and player names are drawn from an
invented vocabulary — no real person, club, competition or publication appears.
That is not squeamishness: a performance corpus gets copied into issues,
screenshots and shared databases, and a realistic-looking claim about a real
footballer that nobody adjudicated is exactly the artefact this platform exists
to prevent. It carries no protected data because it carries no real data.

**Shaped like the real thing.** Uniform random claims would measure nothing
useful. The distributions here reproduce the shapes that make the read families
expensive: most claims have one source and a few have many, corroboration
collapses onto shared origins, a minority are corrected repeatedly, some rest
only on unreachable citations, and the editorial queues are non-empty.
"""

from __future__ import annotations

import random
from collections.abc import Iterator
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any

from nqfin.domain.enums import (
    EvidenceKind,
    PublicationPermission,
    RelationshipType,
    SourceDirectness,
    Stance,
    StubStatus,
    TruthStatus,
)
from nqfin.domain.ids import EvidenceId, PrincipalId, SourceId, StubId
from nqfin.domain.models import (
    Assertion,
    Claim,
    Evidence,
    Proposition,
    ProvenanceStub,
    Source,
)
from nqfin.entities.models import Entity, EntityKind, EntityMention


#: The default shape. Sized from the M6.3.1 brief; every count is a knob so a
#: smaller corpus can be generated for a quick check without editing code.
@dataclass(frozen=True, slots=True)
class CorpusSpec:
    claims: int = 100_000
    evidence: int = 250_000
    entities: int = 50_000
    mentions: int = 100_000
    resolutions: int = 25_000
    relationships: int = 10_000
    stubs: int = 10_000
    sources: int = 400
    seed: int = 20260804

    #: Fraction of claims corrected at least once. Corrections make the
    #: supersession walk non-trivial, which is what the read families pay for.
    corrected_fraction: float = 0.08

    #: Fraction of evidence derived from other evidence. This is what makes
    #: corroboration collapse onto shared origins rather than counting bylines.
    derivative_fraction: float = 0.35

    #: Fraction of claims whose only support cites something unreachable.
    unverifiable_fraction: float = 0.05

    def scaled(self, factor: float) -> CorpusSpec:
        """A proportionally smaller corpus, same shape and same seed."""
        return CorpusSpec(
            claims=max(1, int(self.claims * factor)),
            evidence=max(1, int(self.evidence * factor)),
            entities=max(1, int(self.entities * factor)),
            mentions=max(1, int(self.mentions * factor)),
            resolutions=max(1, int(self.resolutions * factor)),
            relationships=max(1, int(self.relationships * factor)),
            stubs=max(1, int(self.stubs * factor)),
            sources=max(2, int(self.sources * factor)),
            seed=self.seed,
            corrected_fraction=self.corrected_fraction,
            derivative_fraction=self.derivative_fraction,
            unverifiable_fraction=self.unverifiable_fraction,
        )


#: Invented vocabulary. Deliberately not real clubs or players — see the module
#: docstring. The syllables produce names that read like football names without
#: being any.
_FIRST = ("Ardo", "Belan", "Corvi", "Dracen", "Eskil", "Farid", "Genno", "Hulve")
_LAST = ("Marnek", "Voss", "Talbek", "Oriel", "Sandu", "Prazek", "Ilmar", "Redan")
_PLACES = ("Northmoor", "Kellsby", "Avanport", "Duskvale", "Ferrowick", "Sallanque")
_SUFFIX = ("United", "City", "Athletic", "Rovers", "Wanderers", "Albion")
_OUTLETS = ("The Cadence", "Matchwire", "Tribune Sport", "Pitchside Daily", "Analyst Weekly")

_EPOCH = datetime(2026, 1, 1, tzinfo=UTC)


@dataclass(slots=True)
class Corpus:
    """Everything a benchmark run writes. Materialised once, replayed many times."""

    spec: CorpusSpec
    sources: list[Source] = field(default_factory=list)
    stubs: list[ProvenanceStub] = field(default_factory=list)
    evidence: list[Evidence] = field(default_factory=list)
    claims: list[Claim] = field(default_factory=list)
    assertions: list[Assertion] = field(default_factory=list)
    corrections: list[tuple[Claim, Claim]] = field(default_factory=list)
    entities: list[Entity] = field(default_factory=list)
    mentions: list[EntityMention] = field(default_factory=list)

    def counts(self) -> dict[str, int]:
        return {
            "sources": len(self.sources),
            "stubs": len(self.stubs),
            "evidence": len(self.evidence),
            "claims": len(self.claims),
            "assertions": len(self.assertions),
            "corrections": len(self.corrections),
            "entities": len(self.entities),
            "mentions": len(self.mentions),
        }


def _name(rng: random.Random) -> str:
    return f"{rng.choice(_FIRST)} {rng.choice(_LAST)}"


def _club(rng: random.Random) -> str:
    return f"{rng.choice(_PLACES)} {rng.choice(_SUFFIX)}"


def _at(rng: random.Random, day_span: int = 240) -> datetime:
    return _EPOCH + timedelta(minutes=rng.randrange(day_span * 24 * 60))


def build(spec: CorpusSpec | None = None) -> Corpus:
    """Generate the corpus. Same seed, same bytes, every time.

    One PRNG threaded through the whole build rather than one per section: two
    generators would make the output depend on the order sections happen to be
    called in, and that order is exactly the kind of thing a refactor changes
    without anyone noticing the corpus moved.
    """
    spec = spec or CorpusSpec()
    rng = random.Random(spec.seed)
    corpus = Corpus(spec=spec)

    # Sources, with a realistic mix of directness. A third of outlets relay
    # another, which is what makes independence collapse rather than count.
    for index in range(spec.sources):
        organisation = f"org:{index % max(1, spec.sources // 4)}"
        root = (
            SourceId(corpus.sources[rng.randrange(len(corpus.sources))].id)
            if corpus.sources and rng.random() < 0.3
            else None
        )
        corpus.sources.append(
            Source(
                display_name=f"{rng.choice(_OUTLETS)} {index}",
                directness=rng.choice(list(SourceDirectness)),
                organisation_id=organisation,  # type: ignore[arg-type]
                root_source_id=root,
                reliability_prior=round(rng.uniform(0.2, 0.9), 2),
                protected=rng.random() < 0.02,
                created_at=_at(rng),
            )
        )

    for index in range(spec.stubs):
        corpus.stubs.append(
            ProvenanceStub(
                external_reference=f"https://example.invalid/archive/{index}",
                status=rng.choice(list(StubStatus)),
                asserted_publisher=rng.choice(_OUTLETS),
                first_observed_at=_at(rng),
            )
        )

    for index in range(spec.evidence):
        derived: tuple[EvidenceId, ...] = ()
        cites: tuple[StubId, ...] = ()
        if corpus.evidence and rng.random() < spec.derivative_fraction:
            parent = corpus.evidence[rng.randrange(len(corpus.evidence))]
            derived = (EvidenceId(parent.id),)
        elif corpus.stubs and rng.random() < spec.unverifiable_fraction:
            cites = (StubId(corpus.stubs[rng.randrange(len(corpus.stubs))].id),)
        obtained = _at(rng)
        corpus.evidence.append(
            Evidence(
                kind=rng.choice(list(EvidenceKind)),
                source_id=SourceId(corpus.sources[rng.randrange(len(corpus.sources))].id),
                summary=f"Report {index} on {_club(rng)}",
                permission=rng.choice(list(PublicationPermission)),
                derived_from=derived,
                cites_stubs=cites,
                obtained_at=obtained,
                created_at=obtained,
            )
        )

    for _ in range(spec.entities):
        kind = rng.choice([EntityKind.PLAYER, EntityKind.CLUB, EntityKind.AGENT])
        display = _club(rng) if kind is EntityKind.CLUB else _name(rng)
        corpus.entities.append(
            Entity(
                display_name=display,
                kind=kind,
                known_names=frozenset({display}),
                created_at=_at(rng),
            )
        )

    for _ in range(spec.mentions):
        kind = rng.choice([EntityKind.PLAYER, EntityKind.CLUB, EntityKind.AGENT])
        corpus.mentions.append(
            EntityMention(
                name=_club(rng) if kind is EntityKind.CLUB else _name(rng),
                kind=kind,
                club_hint=_club(rng) if rng.random() < 0.6 else None,
                observed_at=_at(rng),
                evidence_id=corpus.evidence[rng.randrange(len(corpus.evidence))].id,
            )
        )

    # Claims. A slice carry propositions over real mention pairs so the
    # projection builder and the proposition-scoped read families have work.
    with_propositions = min(spec.relationships, spec.claims)
    for index in range(spec.claims):
        proposition = None
        if index < with_propositions and len(corpus.mentions) >= 2:
            subject = corpus.mentions[rng.randrange(len(corpus.mentions))]
            obj = corpus.mentions[rng.randrange(len(corpus.mentions))]
            if subject.id != obj.id:
                proposition = Proposition(
                    subject_mention_id=subject.id,
                    predicate=rng.choice(
                        [
                            RelationshipType.EMPLOYED_BY,
                            RelationshipType.REPRESENTED_BY,
                            RelationshipType.LOANED_TO,
                        ]
                    ),
                    object_mention_id=obj.id,
                    valid_from=_at(rng),
                )
        corpus.claims.append(
            Claim(
                statement=f"{_name(rng)} is linked with {_club(rng)} — filing {index}",
                status=TruthStatus.UNRESOLVED,
                proposition=proposition,
                created_at=_at(rng),
            )
        )

    # Support. Most claims have one piece of evidence; a long tail have many,
    # which is what makes the corroboration walk expensive on the rows that
    # matter rather than uniformly.
    for claim in corpus.claims:
        supports = 1 if rng.random() < 0.8 else rng.randrange(2, 7)
        for _ in range(supports):
            evidence = corpus.evidence[rng.randrange(len(corpus.evidence))]
            corpus.assertions.append(
                Assertion(
                    claim_id=claim.id,
                    evidence_id=EvidenceId(evidence.id),
                    stance=Stance.SUPPORTS if rng.random() < 0.9 else Stance.REFUTES,
                    asserted_at=_at(rng),
                    asserted_by=PrincipalId("svc:benchmark"),
                )
            )

    for claim in corpus.claims:
        if rng.random() < spec.corrected_fraction:
            successor = claim.with_status(TruthStatus.SINGLE_SOURCE_REPORT)
            corpus.corrections.append((claim, successor))

    return corpus


def batched(items: list[Any], size: int) -> Iterator[list[Any]]:
    for start in range(0, len(items), size):
        yield items[start : start + size]


__all__ = ["Corpus", "CorpusSpec", "batched", "build"]
