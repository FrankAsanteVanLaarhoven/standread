# ADR-0019 — Claims carry structured propositions; declarations do not exist

**Status:** Proposed (M5.1.1) · **Date:** 2026-08-03

> Written against the reported M5.1 design rather than against code review — the
> M5.1 branch has not been pushed. Where this contradicts what was built, the
> code is the fact and this ADR should be corrected, not the code bent to fit.

## Context

M5.1 projects a typed relationship edge from a **declaration** that names a
subject, a predicate, an object, an interval, and a justifying claim. The
builder verifies that the claim's revision in force is confirmed.

It does not verify that the claim *says* what the declaration declares. A claim
confirmed by a stadium naming-rights announcement can justify an `EMPLOYED_BY`
edge between two unrelated entities. This was found and reproduced during M5.1.

Exposure today is structural — nothing outside the test suite can write a
declaration, and no writable relationship route exists in the OpenAPI schema.
It becomes a live integrity vulnerability the moment an adapter gains
declaration-writing authority.

## Why text comparison is not the fix

The tempting repair is to compare the declaration against the claim's statement
text with embeddings or keyword matching. That would place a probabilistic
judgement inside a structural invariant, in a system whose entire proposition is
that assertions are evidenced rather than inferred. A similarity threshold is a
model deciding what a claim means, and no threshold is defensible to a subject
who was wrongly linked to a club.

## The two options as posed, and why neither is taken

The choice offered was:

* **A** — assertions carry structured propositions; the builder reads them
  directly; declarations become unnecessary.
* **B** — claims carry propositions; a declaration references one by id.

The tiebreak offered was whether claims routinely carry multiple football facts.
They do, and not exceptionally: *"Player X joins Club Y from Club Z on a
five-year deal for £40m, medical Tuesday"* carries an employment, a contract
term, a departure, a fee and a scheduled medical. Dense claims are the norm in
transfer reporting, not the edge case.

But that observation argues against B's *premise*, not for B. B keeps the
declaration abstraction alive solely to select among propositions — and the
declaration is the thing that created the vulnerability, because a pointer can
point at the wrong thing.

## Correction, 2026-08-03

**The first version of this ADR said a claim carries *zero or more*
propositions. That was wrong and is corrected below.**

A claim has exactly one status. A claim carrying three propositions therefore
adjudicates all three together — so documentary evidence of a transfer would
confirm the shirt number nobody documented. That is evidential piggybacking:
the same laundering pattern this ADR exists to close, reintroduced one level
down inside the fix for it.

The corrected rule is **at most one proposition per claim** — never two. Zero is
normal and expected: most claims are not relationship claims at all (*"medical
scheduled for Tuesday"*, *"fee agreed at £40m"*), and they simply project no
edge.

"Exactly one" appeared in an earlier draft of this section and contradicted the
consequences below, which state that a confirmed claim may carry no proposition.
"At most one" is the rule. Recorded rather than silently rewritten, per the
project's own standard for corrections.

## Decision

**A claim asserts at most one structured proposition, never two. The projection
builder reads propositions. There is no declaration object.**

```
Proposition
  claim_id             (0..1 per claim; never 2)
  subject_mention_id
  predicate
  object_mention_id | literal_value
  valid_from
  valid_to
```

Object may be a mention or a literal, which widens what can be structured well
beyond entity-to-entity relationships:

```
mention  → EMPLOYED_BY          → mention     Player A employed by Club B
mention  → ASSIGNED_SHIRT_NUMBER → literal     Player A wears 7
mention  → MEDICAL_SCHEDULED_ON  → literal     Player A, medical on 4 Aug
document → EXPIRES_ON            → literal     Contract X expires 2029-06-30
```

### Why 0..1 and not exactly one

Widening the shapes makes *most* claims structurable, and a rule of "exactly one
proposition per adjudicable claim" becomes tempting. It should be resisted.

Exactly-one requires a predicate vocabulary total over football journalism. That
vocabulary does not exist and cannot be finished. *"Club Y are unhappy with the
player's attitude"* is adjudicable — it can be sourced, corroborated, disputed,
corrected — and it has no honest predicate. Under exactly-one the options are to
refuse the claim, or to mint a catch-all like `ASSERTS_TEXT`, which is free text
wearing a proposition's clothes and would fail ADR-0017's admission gate on
sight.

**0..1 keeps unstructured claims first-class.** They adjudicate normally,
supersede normally, contradict normally. They simply project no edge — which is
already the semantics of a record gap rather than a negative finding.

The gain claimed for exactly-one is that every claim becomes machine-readable.
The real effect is that claims which resist structuring get structured
dishonestly, and a query layer then treats a catch-all predicate as though it
meant something. Better to have a claim the graph admits it cannot traverse.

All evidence, status transitions, supersession, contradiction and correction
semantics apply to that one proposition. The adjudication unit and the semantic
unit are the same object, which is what makes independent lifecycles possible:

> *"Player X joins Club Y from Club Z on a five-year deal, shirt number 7"*

is **three claims**. The transfer can confirm while the contract length is still
single-sourced and the shirt number is still a rumour — which is what actually
happens, and what a single multi-proposition claim could not represent.

**The complexity moves to the ingestion mapper, not the truth-status machine.**
A payload carrying three factual statements emits three claims. The M0 status
machine is unchanged, which is the point: nothing is moved beneath `Claim`.

The laundering path closes **by construction rather than by validation**: there
is no longer a reference that could be wrong, because the proposition *is* the
claim's structured content. Nothing to mis-point, so nothing to check.

This is the same move ADR-0012 made for edges. An edge could not assert
independently, so it became a projection of a claim. A declaration could not
assert independently either, so it becomes part of the claim.

## Endpoints: propositions reference mentions, not entities

**Second correction, 2026-08-03.** An earlier version of this section said a
proposition stores the **entity id resolved at assertion time**. That is wrong
for the same reason storing the *canonical* id was wrong, one level further out,
and the implementation question that exposed it is worth recording:

> If proposition endpoints must be `EntityId`, an adapter cannot create a claim
> without either resolving identity during ingestion — forbidden by ADR-0010 —
> or blocking on a human.

Neither branch is acceptable. The resolution is to move the endpoint one step
back:

**A proposition references `MentionId`. The builder resolves mention → adjudicated
entity → canonical entity at build time. An unresolved or unadjudicated mention
projects no edge.**

This dissolves the gate. An adapter can state, structurally, *"this name is
employed by that name"* — which is exactly what the source said — without
deciding who either party is. Identity stays editorial, ingestion stays
unblocked, and nothing projects until a human has adjudicated.

### Why mention rather than entity

The chain is `proposition → mention → resolution → entity → canonical entity`,
and **every link after the first can change**:

| Link | Changes when | Should the edge follow? |
| --- | --- | --- |
| mention → entity | a resolution is re-adjudicated or reversed | **yes** — we decided it was a different player |
| entity → canonical | a merge or a split | **yes** — ADR-0010 |

Storing the entity id freezes the first of those. A corrected resolution would
then leave the edge pointing at the player we have since decided it was not
about — which is the failure this whole milestone exists to prevent, arriving
through the fix for it.

Storing the mention makes both re-point on the next build, with no migration and
no rewritten history. It is fail-closed in both directions: withdraw the
resolution and the edge disappears.

This works only because mentions are immutable, resolutions are append-only
(ADR-0020), merges are reversible links (ADR-0010) and projections are
disposable (ADR-0016). It is the first place all four compound, and none was
made with this in mind.

### A guarantee relocated, not lost

An earlier instruction was that claims preserve the original ingestion identity.
Under this design the claim does not hold it — the **mention** does, and the
proposition points at the mention.

That is a genuine change of location for a stated guarantee and is recorded as
such rather than assumed equivalent. It is safe only under the four properties
above; if any one were relaxed, the guarantee would be lost rather than moved.

## What this costs

Most of M5.1 survives: the projection builder, the folding rules, the eight
invariants, the edge schema and the migration. What is superseded is the
**declaration record and its write path**, plus the tests that pin its
behaviour.

That is a bounded unwind, and it is much cheaper now than after M5.2 builds
query families on top of the declaration abstraction. It is the reason M5.1.1
precedes M5.2 rather than being deferred.

## Third correction, 2026-08-03

**The consequences below were written before the second correction and
contradicted it in two places. Both are corrected here rather than edited away.**

The first said *"propositions require resolved entities, which means a claim
cannot carry one until its subjects have been through entity resolution"*, and
concluded that an ingested claim arrives with no propositions and acquires them
through an editorial step. That is exactly the blocking behaviour the second
correction exists to remove. A proposition references a `MentionId`, so a claim
carries its proposition from the moment it is ingested; what waits on editorial
adjudication is the **edge**, not the proposition.

The second said `subject_actor_ids` is *"populated by convention in tests and by
nothing in the API"*. That is false and was corrected in ADR-0020 from code:
`ClaimCreate` types it `tuple[str, ...]` with no value validation and
`graph_router.create_claim` passes it straight through, so it is reachable from
`POST /claims` and any deployment that has served traffic holds real data in it.
The corrected consequence is a migration obligation, not a note.

## Consequences

**A claim carries its proposition from ingestion; only the edge waits.** An
adapter states structurally that *this name* is employed by *that name*, which
is what the source said, without deciding who either party is. The proposition
is present and adjudicable immediately. No edge is projected until a mention has
an adjudicated resolution, so deciding which real person a relationship concerns
remains an editorial act that an ingestion credential structurally cannot make.

**A claim can be confirmed while carrying no proposition.** It simply projects
no edge. Absence of an edge continues to mean "no confirmed relationship
recorded", never a negative finding.

**A confirmed claim whose proposition's mentions are unresolved projects no
edge either**, and for the same reason. Fail closed in both directions:
withdrawing a resolution removes the edge on the next build.

**`subject_actor_ids` on `Claim` is superseded for relationship purposes**, and
carries real unvalidated production data that must be triaged rather than cast
(ADR-0020). Whether to deprecate the field is out of scope here; how to migrate
its contents is not optional and is specified in the milestone.
