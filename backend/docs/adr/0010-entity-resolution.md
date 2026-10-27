# ADR-0010 — Entity resolution is reluctant, explainable and reversible

**Status:** Accepted · **Date:** 2026-08-03

## Context

Until now, `Virgil van Dijk` in a social post and `Dijk, Virgil van` in a
licensed feed were unrelated strings. Claims about one transfer, arriving from
two providers, could not be joined — which makes independence counting, the
transfer lifecycle, and every cross-source view meaningless in production.

The obvious solution is fuzzy name matching. The obvious solution is dangerous.

## The asymmetry that governs everything here

**Wrongly merging two people is far worse than failing to merge one person.**

An under-merge produces a duplicate entity: visible in the data, annoying,
fixable. An over-merge attributes one footballer's transfer, injury or
disciplinary record to another, publishes it under NQ-FIN's confidence score,
and is defamatory. The first is a data problem. The second is the kind of error
a platform selling evidential rigour does not survive.

Every rule below follows from that asymmetry, and it is the same error direction
chosen in ADR-0003 for corroboration.

## Decision

**Only provider identifiers merge automatically on their own.** A shared
`provider:external_id` is the only signal that asserts identity rather than
resembling it.

**A name never merges anything by itself, however exact.** Football is full of
namesakes. An exact name match with no corroborating identifier produces a
*review*, not a merge.

**Conflicting strong attributes veto**, regardless of how well names match. A
different date of birth means a different person — including when a provider id
agrees, because that means the provider has conflated two people, or we have.
Nationality is deliberately *not* a veto: dual nationality and changes of
allegiance are common enough that a mismatch proves nothing.

**Mononyms are treated as weak evidence.** Fred, Casemiro, Rodri, Ederson.
Single-token names collide constantly, both with each other and with forenames,
and an exact match on one is precisely the case a naive matcher gets confidently
wrong. A mononym needs a date of birth or a provider id before it merges.

**Four outcomes, not two.** `AUTO_MERGE`, `REVIEW`, `NO_MATCH`, `VETO`. A binary
match/no-match forces every uncertain case into one of the failure modes, and
uncertain cases are exactly what a person needs to see. `VETO` is separate from
`NO_MATCH` so a reviewer can distinguish "we found nothing" from "we found a
reason this cannot be the same person".

**Unresolved mentions create a new entity rather than guessing.** Two entities
that turn out to be one person can be merged later; one entity that turns out to
be two people has already published.

**No learned model.** Same reason as ADR-0004: a merge that cannot be explained
cannot be defended, and these are decisions about real people. Every assessment
carries named reasons, so a review is a judgement rather than a rubber stamp.

## Merges are links, not rewrites

The usual implementation rewrites the loser's ids into the winner and deletes
the loser. It is unrecoverable: nothing records that the two were ever separate,
so when somebody notices the published claim was about the wrong player, the
error cannot even be located.

Here, identity is **derived** by traversing recorded merges. A split marks a
merge inactive, the closure is recomputed, and both the merge and its reversal
stay in the log. The canonical entity is chosen deterministically — smallest id
wins — so it does not depend on the order merges arrived in.

Merges and splits both require an `actor_id`. Identity decisions about real
people are attributable acts, not background jobs, and at the API they require
editorial authority (ADR-0008).

## What the name layer does and does not do

`nqfin.entities.names` encodes real provider variation: inverted `Surname,
Forename` ordering, diacritic stripping *and* German transliteration as parallel
variants (`Özil` → both `ozil` and `oezil`, because neither is more correct),
particles (`van`, `de`, `dos`), Brazilian generational suffixes, and initialised
forenames.

It produces comparable forms and decides nothing. Two names match when their
variant *sets intersect*, never when one canonical string is equal — picking a
single canonical romanisation would make every other rendering a permanent
non-match.

Blocking keys are a performance device, not a correctness one. They are
generated generously; a missed block costs a comparison, not a wrong answer.

## Consequences

**The review queue is load-bearing.** Anything plausible-but-unproven lands
there, and a queue nobody works silently splits identities. Its depth belongs on
a dashboard with an alert, not just in a UI.

**Duplicate entities are expected in normal operation.** They are the visible
cost of refusing to guess, and they are what the review queue exists to resolve.

**Dates of birth matter enormously.** They are the discriminator that turns a
review into an automatic merge. Adapters that can supply one should, and
providers that supply one are worth more than their coverage numbers suggest.

**Not yet done:** entity resolution is in-memory and not persisted (M4), and
mentions are resolved on demand rather than automatically during ingestion. The
wiring is deliberate — automatic resolution during ingestion would let an
ingestion credential drive identity decisions, and identity is editorial.
