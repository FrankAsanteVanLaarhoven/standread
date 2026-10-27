"""Entity matching policy.

The asymmetry that governs every rule here: **wrongly merging two people is far
worse than failing to merge one person.** An under-merge produces a duplicate
entity — visible in the data, annoying, fixable. An over-merge attributes one
footballer's transfer, injury or disciplinary record to another, publishes it,
and is defamatory. The first is a data problem; the second ends the platform's
reason to exist.

So the policy is deliberately reluctant:

* **Only provider identifiers merge automatically on their own.** They are the
  only identifiers that actually assert identity rather than resemble it.
* **A name never merges anything by itself, however exact.** Football is full
  of namesakes, and the mononyms common in Brazilian football collide
  constantly.
* **Conflicting strong attributes veto**, no matter how well the names match. A
  different date of birth means a different person, full stop.
* **Everything plausible-but-unproven goes to a human**, with the reasons
  attached so the review is a judgement rather than a rubber stamp.

There is no learned model here, for the same reason there is none in confidence
scoring (ADR-0004): a merge that cannot be explained cannot be defended, and
these are decisions about real people.
"""

from __future__ import annotations

from nqfin.entities import names
from nqfin.entities.models import (
    Entity,
    EntityMention,
    MatchAssessment,
    MatchDecision,
    MatchReason,
)

#: Token overlap at or above which two names are worth a human looking.
REVIEW_OVERLAP_THRESHOLD = 0.5


def _entity_name_variants(entity: Entity) -> frozenset[str]:
    forms: set[str] = set(names.variants(entity.display_name))
    for known in entity.known_names:
        forms |= names.variants(known)
    return frozenset(forms)


def _shared_external_ref(mention: EntityMention, entity: Entity) -> str | None:
    if mention.external_ref is None:
        return None
    key = mention.external_ref.key()
    return key if key in entity.external_refs else None


def assess(mention: EntityMention, entity: Entity) -> MatchAssessment:
    """Compare a mention against a candidate entity.

    Returns a decision with every reason behind it. Order matters: vetoes are
    evaluated before any positive signal, so a strong name match can never
    override a contradicting date of birth.
    """
    reasons: list[MatchReason] = []

    # --- Vetoes. Evaluated first, and nothing overrides them. ---------------

    if mention.kind is not entity.kind:
        return MatchAssessment(
            MatchDecision.VETO,
            0.0,
            (
                MatchReason(
                    "kind_conflict",
                    f"mention is a {mention.kind.value}, candidate is a {entity.kind.value}",
                ),
            ),
        )

    if (
        mention.date_of_birth is not None
        and entity.date_of_birth is not None
        and mention.date_of_birth != entity.date_of_birth
    ):
        # The single most useful veto in football data. Namesakes are common;
        # namesakes born on the same day are not.
        return MatchAssessment(
            MatchDecision.VETO,
            0.0,
            (
                MatchReason(
                    "date_of_birth_conflict",
                    f"mention has {mention.date_of_birth.isoformat()}, "
                    f"candidate has {entity.date_of_birth.isoformat()}",
                ),
            ),
        )

    # --- Identifier agreement: the only unaided automatic merge. ------------

    shared_ref = _shared_external_ref(mention, entity)
    if shared_ref is not None:
        return MatchAssessment(
            MatchDecision.AUTO_MERGE,
            1.0,
            (
                MatchReason(
                    "external_ref",
                    f"both carry provider identifier {shared_ref}",
                    weight=1.0,
                ),
            ),
        )

    # --- Name comparison. Never decisive alone. -----------------------------

    mention_variants = names.variants(mention.name)
    entity_variants = _entity_name_variants(entity)
    shared_variants = mention_variants & entity_variants

    dob_agrees = (
        mention.date_of_birth is not None
        and entity.date_of_birth is not None
        and mention.date_of_birth == entity.date_of_birth
    )

    if shared_variants:
        reasons.append(
            MatchReason(
                "name_exact",
                f"names agree on the normalised form {sorted(shared_variants)[0]!r}",
                weight=0.6,
            )
        )
        if dob_agrees:
            reasons.append(
                MatchReason(
                    "date_of_birth_agrees",
                    f"both give {mention.date_of_birth.isoformat()}",  # type: ignore[union-attr]
                    weight=0.4,
                )
            )
            return MatchAssessment(MatchDecision.AUTO_MERGE, 1.0, tuple(reasons))

        if names.is_mononym(mention.name):
            # Fred, Casemiro, Rodri. An exact match on a single token is weak
            # evidence, not strong evidence, and it is exactly the case a naive
            # matcher gets confidently wrong.
            reasons.append(
                MatchReason(
                    "mononym",
                    "name is a single token, which collides frequently in "
                    "football; identity needs a date of birth or a provider id",
                )
            )
            return MatchAssessment(MatchDecision.REVIEW, 0.4, tuple(reasons))

        reasons.append(
            MatchReason(
                "no_corroborating_identifier",
                "names match but no date of birth or provider id confirms it; "
                "namesakes are common in football",
            )
        )
        return MatchAssessment(MatchDecision.REVIEW, 0.6, tuple(reasons))

    if names.initials_compatible(mention.name, entity.display_name):
        reasons.append(
            MatchReason(
                "initials_compatible",
                f"{mention.name!r} could be an abbreviation of {entity.display_name!r}",
                weight=0.45,
            )
        )
        if dob_agrees:
            reasons.append(MatchReason("date_of_birth_agrees", "dates of birth agree", weight=0.4))
            return MatchAssessment(MatchDecision.AUTO_MERGE, 0.9, tuple(reasons))
        return MatchAssessment(MatchDecision.REVIEW, 0.45, tuple(reasons))

    overlap = names.token_overlap(mention.name, entity.display_name)
    if overlap >= REVIEW_OVERLAP_THRESHOLD:
        reasons.append(
            MatchReason(
                "token_overlap",
                f"name tokens overlap {overlap:.2f}",
                weight=overlap * 0.5,
            )
        )
        if dob_agrees:
            reasons.append(MatchReason("date_of_birth_agrees", "dates of birth agree", weight=0.4))
            # Partial name plus an exact date of birth is strong, but a shared
            # surname within one squad is common enough - brothers, and simple
            # coincidence - that a person should still confirm it.
            return MatchAssessment(MatchDecision.REVIEW, 0.8, tuple(reasons))
        return MatchAssessment(MatchDecision.REVIEW, overlap * 0.5, tuple(reasons))

    if dob_agrees and names.surname_core(mention.name) == names.surname_core(entity.display_name):
        # Different forenames, same surname, same date of birth. Usually two
        # people - twins and brothers are common in football - but the
        # coincidence is strong enough that a person should look rather than
        # the system silently deciding they are unrelated. Surfacing costs a
        # review; missing it costs a split identity nobody notices.
        reasons.append(
            MatchReason(
                "surname_and_date_of_birth",
                f"surname {names.surname_core(mention.name)!r} and date of birth "
                "both agree while forenames differ",
                weight=0.5,
            )
        )
        return MatchAssessment(MatchDecision.REVIEW, 0.5, tuple(reasons))

    if mention.club_hint and mention.club_hint == entity.display_name:
        reasons.append(MatchReason("club_hint", "club hint matches the candidate name"))

    return MatchAssessment(
        MatchDecision.NO_MATCH,
        0.0,
        tuple(reasons) or (MatchReason("no_signal", "no name, identifier or date agreement"),),
    )


def best_assessment(
    mention: EntityMention, candidates: list[Entity]
) -> tuple[Entity | None, MatchAssessment | None]:
    """Assess a mention against candidates and return the strongest non-veto.

    Vetoed candidates are excluded rather than ranked: a contradicted candidate
    is not a weak match, it is a wrong one. So a resolution over an entirely
    vetoed candidate set correctly creates a new entity — `VETO` is a verdict
    about one candidate, never the outcome of resolving a mention.
    """
    best: tuple[Entity | None, MatchAssessment | None] = (None, None)
    for candidate in sorted(candidates, key=lambda e: e.id):
        assessment = assess(mention, candidate)
        if assessment.decision in (MatchDecision.VETO, MatchDecision.NO_MATCH):
            continue
        if best[1] is None or assessment.score > best[1].score:
            best = (candidate, assessment)
    return best


def rejection_reasons(mention: EntityMention, candidates: list[Entity]) -> tuple[MatchReason, ...]:
    """Why every candidate was rejected, for a resolution that matched none.

    Without this the durable record of a no-match says only "no match, new
    entity created" — and the strongest signal the matcher has, a date-of-birth
    conflict between two footballers with the same name, is discarded at the
    moment it fires. A reviewer later asking why two records were kept apart
    finds nothing, and the obvious remedy is to merge them.
    """
    return tuple(
        reason
        for candidate in sorted(candidates, key=lambda e: e.id)
        for reason in assess(mention, candidate).reasons
    )


def rejection_verdict(mention: EntityMention, candidates: list[Entity]) -> MatchDecision:
    """Whether the candidates were *ruled out* or merely not matched.

    `VETO` and `NO_MATCH` are different facts and the difference is the whole
    reason both members exist. A veto is positive evidence that two records are
    different people — a conflicting date of birth between two footballers of
    the same name. A no-match is the absence of evidence that they are the
    same.

    Recording the first as the second discards the strongest signal the matcher
    has at the moment it fires. The reasons survive as text, but text is not
    what a merge-suggestion job reads: it reads the verdict, sees `no_match`,
    and offers the same two records again next week with no record that the
    system already ruled it out.

    Returns the *assessment's* verdict about the candidate set. It is never the
    outcome of resolving the mention — that stays `NO_MATCH`, because a new
    entity was created either way.
    """
    if any(assess(mention, c).decision is MatchDecision.VETO for c in candidates):
        return MatchDecision.VETO
    return MatchDecision.NO_MATCH
