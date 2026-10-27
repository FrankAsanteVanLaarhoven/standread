# M5.1.1 — Semantic binding between claims and projected relationships

**Status:** Closed, except one external data dependency · **Blocks:** M5.2 ·
**Date:** 2026-08-03

## Two phases, and only one of them is finished

| Phase | State |
| --- | --- |
| **M5.1.1-arch** — resolve the architectural uncertainty | **Closed** |
| **M5.1.1-impl** — close the vulnerability in code | **Closed** |

Closing the architecture phase is a governance decision and it is the right one:
the design questions are answered, the contradictions between ADR-0019, ADR-0020
and this document are corrected, and no further ADR churn should block coding.

**The vulnerability is closed.** The exploit — a claim confirmed by a stadium
naming-rights announcement projecting an `EMPLOYED_BY` edge between two
unrelated entities — projects nothing, and does so for two independent reasons:
the claim carries no proposition, and the declaration record no longer exists.

Delivered across seven increments: the ingestion–resolution boundary, durable
mentions and a complete resolution audit, the `PrincipalId` split and `Actor`
retirement, the legacy subject classifier and its migration gate, the optional
proposition on `Claim`, proposition-driven projection, and declaration
retirement — plus one regression fix, recorded below.

**One thing remains open and it is not code.** The legacy `subject_actor_ids`
migration needs a dry-run report from a real deployment, reviewed and approved.
The classifier, the report and the gate exist and are proved against a synthetic
corpus; the row-level inventory cannot be produced from this repository.

**One regression was introduced and caught here.** Moving the projection's input
authority to propositions silently removed ADR-0018's medical guard, which had
been attached to the declaration record's constructor. A `DIAGNOSED_WITH`
proposition constructed and projected an edge. The lesson is recorded in
ADR-0018: a guard attached to one carrier type is lost the moment that type is
superseded, so the tests now assert the property over the vocabulary and over
the builder's output rather than over any class.

**M5.1.1-arch exit criteria — met:**

* identity boundary decided — ADR-0020
* proposition cardinality fixed at 0..1 — ADR-0019
* mention bridge adopted; endpoints reference `MentionId` — ADR-0019
* ingestion/editorial separation preserved — ADR-0010 upheld by the mention model
* ADR lineage reconciled, superseded decisions recorded — `docs/adr/README.md`
* architectural contradictions removed

**M5.1.1-impl exit criteria — none met.** The acceptance cases below are the
list, and `ARCHITECTURE_STATUS.md` carries the per-subsystem state. Until they
pass, constitutional Articles III and VII remain violated.

## Why this exists

M5.1 projects a typed edge from a declaration that names a subject, predicate,
object and justifying claim, and verifies the claim's revision in force is
confirmed. It does not verify the claim *says* what the declaration declares.

A stadium naming-rights claim can justify an `EMPLOYED_BY` edge between
unrelated entities. Found and reproduced during M5.1.

| | |
| --- | --- |
| Severity | High — evidence laundering, false relationship publication |
| Exploitable today | No — nothing outside the test suite writes declarations; no writable relationship route exists |
| Exploitable after adapters | Yes, immediately |
| Must close before | Any external declaration writer is enabled, and before M5.2 |

## Decisions this rests on

[ADR-0019](../adr/0019-claims-carry-structured-propositions.md) — **one claim,
at most one proposition**; the declaration object does not exist. The gap closes
by construction rather than by validation. Zero is normal: most claims are not
relationship claims and simply project nothing.

[ADR-0020](../adr/0020-identity-boundary.md) — prerequisite. `ActorId` currently
means both "who performed a write" and "what a claim is about"; `Actor` is dead
code that `Entity` superseded in M3. Propositions cannot safely bind endpoints
until that is untangled.

## Scope

**1. One proposition per claim.**

```
Proposition
  claim_id (0..1 per claim; never 2)
  subject_mention_id, predicate, object_mention_id | literal_value
  valid_from, valid_to
```

Objects may be literals, so shirt numbers, expiry dates and scheduled medicals
are structurable — not only entity-to-entity relationships. Cardinality stays
**0..1**: a predicate vocabulary total over football journalism does not exist,
and forcing one produces a catch-all predicate that is free text in disguise.
See ADR-0019.

Endpoints are **mentions, not entities** (ADR-0019, second correction). The
builder resolves mention → adjudicated entity → canonical entity at build time;
an unadjudicated mention projects nothing. This is what lets an adapter state a
relationship structurally without deciding who the parties are.

A payload carrying three facts emits three claims, each with its own lifecycle.
The complexity lands in the ingestion mapper. **The M0 truth-status machine is
unchanged** — nothing moves beneath `Claim`.

**2. Identity untangling (ADR-0020).** Split `PrincipalId` from the football
sense; retire `Actor`/`ActorId`. `new_actor_id()` has never been called and no
`act_` identifier exists anywhere in the tree, so the triage classifies stored
`subject_actor_ids` values as entity-shaped, principal-shaped, or free text —
there is no legacy actor form to preserve.

**3. Complete the mention/resolution record.** They already model "what the
source said" and "how it was adjudicated", and are already *partially* durable.
No new link model is needed, but this is the bulk of the milestone, not a
byproduct:

* record **every** resolution, not only the `REVIEW` minority — `AUTO_MERGE` and
  new-entity paths currently leave no trace, which is backwards for an audit
  chain
* widen the stored mention to carry `external_ref`, `date_of_birth`,
  `observed_at`, `club_hint`, `nationality`
* persist `evidence_id`, whose docstring says it exists "so a resolution can be
  audited back to the artefact that produced it" and which is dropped in every
  case today

**4. Lineage-aware confidence fold**, contained to `_fold`.

Also in scope, carried from review of M5.1:

**The confidence fold must be over independent lineages, not claim rows.** Max
across supporting claims lets ten republications of one wire story raise an
edge's confidence above its origin — ADR-0003's failure mode reappearing at the
projection layer, where nobody would look for it. Use
`nqfin.domain.independence` rather than a second implementation.

**Invariant 2's confidence exclusion needs its own positive test.** Excluding
confidence from rebuild-equality is correct, since it decays by design — but it
creates a blind spot where a folding bug goes undetected. A separate test with a
pinned clock must assert the folded value itself, not merely document the
exclusion.

## The drift signal

**If M5.1.1 substantially rewrites the projection builder, the design has
drifted.** M5.1's projection logic is correct for admissible inputs; this
milestone changes what reaches it. Expect changes to the claim model, the
ingestion mapper and `_fold` — and almost nothing else in `projection.py`. A
large diff there means the model change is being worked around rather than
absorbed, and is grounds to stop and re-examine.

## Acceptance cases

Grouped and renumbered from a flat list that had grown suffixes. Cite these by
name as well as number.

**Proposition binding**

1. *matching proposition* — proposition and confirmed claim agree → edge projected.
2. *wrong subject* — no edge.
3. *wrong object* — no edge.
4. *wrong predicate* — no edge.
5. *stadium claim* — a confirmed sponsorship claim cannot produce `EMPLOYED_BY`.
6. *endpoint not a claim subject* — a proposition whose endpoint mention is absent from its claim's subject mentions is rejected.

**Cardinality and decomposition**

7. *zero is legal* — a claim with no proposition adjudicates normally, projects nothing, and renders as a record gap rather than a negative finding.
8. *two is rejected* — a claim carrying two propositions is refused at the model boundary.
9. *payload decomposition* — a multi-fact payload produces multiple claims, deterministically, one proposition each.
10. *no cross-confirmation* — evidence attached to one claim cannot confirm another claim's proposition; supersession operates per proposition.
11. *successor rebinding* — a superseded claim whose successor carries a different object loses its old edge; a new edge appears only if the successor's own proposition supports it.

**Identity and resolution**

12. *unresolved projects nothing* — a proposition whose mention has no adjudicated resolution projects no edge and says so as a record gap.
13. *re-adjudication re-points* — re-adjudicating a resolution re-points the edge on the next build; withdrawing it removes the edge. No migration, no rewritten history.
14. *merge and split* — entity merge repoints affected edges on the next build; split un-points them. No migration, no history rewrite.
15. *principal is not an endpoint* — a principal id is not assignable as a relationship endpoint, and `mypy --strict` rejects the interchange.
16. *every decision persisted* — `AUTO_MERGE` and new-entity paths included, not only `REVIEW`; each survives reload.
17. *evidence chain intact* — a reloaded resolution carries `evidence_id` and traces back to the evidence that produced its mention.

**Migration**

18. *declarations fail loudly* — existing M5.1 fixtures migrate without inventing bindings; a declaration whose claim does not support it halts the migration rather than being silently dropped or silently kept.
19. *subject_actor_ids triage* — the same treatment applies to `Claim.subject_actor_ids`. Unbindable values halt the migration with the offending rows named.
20. *classifier is total* — every synthetic row lands in exactly one class, `DANGLING_ENTITY_REF` included, and every non-valid class halts naming the row.
21. *synthetic proof first* — **the row-level inventory needs a production database and cannot be produced from the repository.** That gates the migration, not the work: the classifier is written and proved against synthetic rows of every class — entity-shaped, dangling, principal-shaped, free text, empty. *"We could not inventory"* must not become *"we skipped the triage"*.
22. *round-trip* — migrations apply and reverse with M0–M5.1 rows byte-identical and no legacy subject value lost.

**Projection and confidence**

23. *no write path* — nothing outside the editorial path can write a proposition, asserted against the OpenAPI schema, with the scan proving it found writable routes at all.
24. *lineage fold* — edge confidence over N derivative supports equals confidence over their single origin.
25. *pinned clock* — the folded confidence value is asserted directly, not merely documented as excluded from the hash.
26. *contained diff* — `projection.py` changes are confined to `_fold` and its callers; anything wider is reviewed as drift.

Cases 18 and 19 — *declarations fail loudly* and *subject_actor_ids triage* —
are the ones to get right. A migration that quietly discards or quietly casts an
unbindable value hides exactly the defect this milestone exists to close.

## The `subject_actor_ids` migration gate

The column is reachable from `POST /claims` with no value validation, so any
deployment that has served it holds data of unknown quality. `new_actor_id()`
has never been called and no `act_` identifier exists in the tree, so there is
no legacy actor form to preserve — migration code treating `act_` as observed
production data would be speculative.

Classification:

```
VALID_ENTITY_ID        ent_… and the entity exists — the only bindable class
DANGLING_ENTITY_REF    ent_… well formed, and no such entity
VALID_PRINCIPAL_ID     svc:… / oidc:… — the conflation, materialised
AMBIGUOUS              ent_ prefix with a malformed body, or an unissued scheme
LEGACY_FREE_TEXT       no identifier shape at all — typically a name
UNBINDABLE             empty, whitespace-only, or carrying control characters
```

`AMBIGUOUS` was added during implementation. An earlier draft of this list and
a later review each had five classes but not the same five, and the union is
six: a value shaped like an identifier this system cannot confirm is neither a
dangling reference nor free text, and collapsing it into either loses the fact
that somebody plainly intended an id.

`DANGLING_ENTITY_REF` is split out from "ambiguous" deliberately. A well-formed
reference to an entity that does not exist is not caller sloppiness — it is a
data-loss signal, and it is the one class where halting and investigating
matters more than triaging. Grouping it with free text would let the most
alarming finding hide inside the noisiest bucket.

**No production migration proceeds without a dry-run report:**

```
total_rows
count per class
sampled examples per class
zero-destructive-write confirmation
```

The row-level inventory needs a database snapshot and cannot be produced from
the repository. That gates the *migration*, not the *work*: the classifier and
its triage must be written and proved against synthetic rows of every class
first, each asserted to halt with the offending row named.

## Claim subjects and proposition endpoints

`subject_actor_ids` becomes `subject_mention_ids`. It is not made redundant by
propositions: a claim can be *about* a player without asserting a relationship
(*"medical scheduled Tuesday"*), so subjects and propositions are different
things.

Where both exist, they must agree:

> **A proposition's endpoint mentions must appear among its claim's subject
> mentions.**

A cheap structural check that catches a real authoring error — a proposition
quietly about parties the claim never claimed to concern — at no runtime cost.

## Sizing note

Two sizing claims in an earlier draft of ADR-0020 were wrong and are corrected
there. Both make this milestone **larger**, not smaller: the claim migration has
real data to triage, and completing the resolution record is the bulk of the
work rather than a byproduct. Plan accordingly.

## Out of scope

Text or embedding similarity between claim statements and propositions.
Deprecating `Claim.subject_actor_ids`. Anything in M5.2.

## Acceptance

`make check` green; coverage not below 94%; suite above the M5.1 baseline;
migration applies and reverses with M0–M4 rows byte-identical; the eight
projection invariants still pass; single author.
