# ADR-0020 — There is no actor–entity boundary; there is a conflated type

**Status:** Proposed (M5.1.1, prerequisite) · **Date:** 2026-08-03

## Context

Before a proposition can bind relationship endpoints (ADR-0019), the
relationship between `ActorId` and `EntityId` has to be settled. The question
was framed as defining a boundary between two legitimate concepts — actor as
the source-payload participant, entity as the canonical football identity —
bridged by an append-only, editorially adjudicated link.

Reading the code first changes the question. **There are not two football
identity concepts. There is one, plus a dead placeholder, plus a security
identity wearing the placeholder's type.**

## What is actually there

`ActorId` is a bare `NewType` over `str`, and it is used for three unrelated
things:

| Use | What it holds today | What it means |
| --- | --- | --- |
| `Principal.actor_id`, `ApiKeyRecord.actor_id`, `AuditEvent.actor_id` | `svc:editor`, `oidc:https://idp/#user-42` | **who performed a write** — a security identity |
| `Assertion.asserted_by` | the same principal values | **who attached this evidence** |
| `Claim.subject_actor_ids` | whatever a `POST /claims` caller sent — unvalidated | **what the claim is about** |

`Actor` — the model whose docstring reads *"A football entity a claim can be
about: player, club, agent, official"* — is **never constructed anywhere in
`src` or `tests`.** It is an M0 placeholder. `Entity` and `EntityKind`
implement that exact concept, added in M3, and nothing was removed when they
arrived.

The full audit, since the decision to retire rests entirely on it:

| Check | Result |
| --- | --- |
| Occurrences in `src` and `tests` | one — its own definition, `domain/models.py:146` |
| Construction sites | none |
| Exported from `domain/__init__.py` | no |
| Present in `docs/openapi.json` | no |
| `git log -S "Actor("` over `src`/`tests` | only the commit that introduced it, `6428261` |
| `new_actor_id()` call sites | **none — no `act_` identifier has ever been minted** |

`new_actor_id()` never having been called is the finding that sharpens the
migration. No stored `subject_actor_ids` value can be a legacy actor id, because
the system has never produced one. Migration code treating `act_` as observed
production data would be speculative.

The audit proves `Actor` was never *used*. It cannot prove no *intent* existed,
and that limit is stated rather than glossed — see the consequences.

`Claim.subject_actor_ids` is **reachable from the public API**. `ClaimCreate`
types it `tuple[str, ...]` with no value validation, and
`graph_router.create_claim` passes it straight through as `ActorId`. So
`{"statement": "...", "subject_actor_ids": ["svc:editor"]}` is an accepted
request body today. This is not a hypothetical.

So the proposed `ActorEntityLink` would be a **third** identity system, bridging
a live concept to a dead one.

## Decision

**1. Split the security identity out.** `PrincipalId` for who acted —
`Principal`, `ApiKeyRecord`, `AuditEvent`, `Assertion.asserted_by`. It has
nothing to do with football and must not be assignable where a footballer is
expected.

**2. Retire `Actor` and `ActorId`.** `Entity` and `EntityKind` already are the
canonical football identity, with resolution, reversible merges and persistence
behind them (M3, M4). Two types for one concept is how the confusion started.

**3. Relationship endpoints are `MentionId`.** *Corrected — an earlier draft of
this ADR said `EntityId`, resolved at assertion time.* ADR-0019's second
correction supersedes it: a proposition references a mention, and the builder
resolves mention → adjudicated entity → canonical entity at build time.

The reason is the one this ADR is about. Storing the entity id freezes the
mention → entity link, so a re-adjudicated resolution would leave an edge
pointing at the player we have since decided it was not about. It also forces an
adapter to resolve identity during ingestion, which ADR-0010 forbids. Both
branches are unacceptable; referencing the mention dissolves them.

**4. The mention is the bridge, and it already exists.** `EntityMention` is
"what the source payload said" — name, kind, provider ref, date of birth, and
the evidence it came from. `Resolution` is the adjudicated link from that
mention to an entity, already carrying a decision, a score and its reasons.

What is missing is not a new model. But the gap is larger than "not persisted",
and an earlier draft of this ADR described it wrongly. Corrected:

`entity_review_items` stores `mention_name`, `mention_kind`, `decision`,
`score`, `reasons`, `candidates` and `recorded_at`, and `load_registry`
reconstructs a `Resolution` wrapping an `EntityMention` from those rows. So
mentions and resolutions are **partially** persisted already. The three real
gaps:

* **Only `REVIEW` resolutions are recorded at all.** `registry.resolve` appends
  to the queue solely inside the REVIEW branch; `AUTO_MERGE` and the
  new-entity path return without a trace. The ambiguous minority is stored and
  the confident majority is not — which is backwards for an audit chain.
* **The stored mention drops `external_ref`, `date_of_birth`, `observed_at`,
  `club_hint` and `nationality`**, so a reconstructed mention cannot be
  re-adjudicated against the evidence that produced it.
* **`evidence_id` is dropped in every case.** Its own docstring says it exists
  "so a resolution can be audited back to the artefact that produced it." It is
  precisely the link this ADR relies on, and it is never written.

Closing those delivers everything the proposed `ActorEntityLink` was for:

* historical ingestion identity preserved — the mention records what the source
  said, unchanged, forever
* the link is append-only and editorially adjudicated — already true of
  `Resolution`, `confirm_merge` and `split`
* one mention resolves to one entity; many mentions resolve to one entity;
  a merge or split re-points canonically at build time without rewriting either
* every projected edge traces back to the mention that produced it

## Answering the questions as posed

*Is `Actor` a source-participant concept and `Entity` the canonical identity?* —
No. `EntityMention` is the source-participant concept. `Actor` is dead code.

*Can every relationship endpoint be an `EntityId`?* — No, and it must not be;
see decision 3. The endpoint is a `MentionId` and the entity is resolved at
build time. The intent behind the question still holds: an endpoint whose
mention has no adjudicated resolution is never projected as a fact about a
person.

*How does an unresolved mention later link to an entity?* — Through `resolve`,
which already creates a new entity rather than guessing, and queues ambiguity
for a human (ADR-0010).

*Can one source-identity map to multiple entities over time?* — Yes, and this is
the case for retiring `Actor` rather than bridging it. A mention is a
point-in-time observation; re-resolving it later produces a new resolution
record without invalidating the old one.

*What happens on merge or split?* — Nothing, to stored data. Projections
re-canonicalise on the next build.

*Does claim history preserve original ingestion identity?* — Yes, in the
persisted mention, which is never rewritten.

## Consequences

**This is a breaking change to `Claim`**, and the largest since M0. An earlier
draft called the migration cheap on the grounds that nothing populated the
field. That was wrong: any deployment that has served `POST /claims` holds real
data in that column, of unknown quality, mixing entity ids with whatever
callers sent.

The migration therefore needs the same triage path acceptance case 10 already
demands for declarations — an unbindable value must **fail loudly with the
offending rows named**, not be silently dropped or silently carried. It is still
cheapest now, but for a different reason: the column's contents only grow, and
query families built over a field that means two things are harder to unpick
than a migration.

**Persisting resolutions is not a small task.** Recording every resolution
rather than the ambiguous minority, and widening the mention row to carry the
evidence link, is the bulk of the work in this ADR — not a byproduct of it.

**Retiring a dead type is not risk-free** — `Actor` may have been a placeholder
for something intended and never built. The audit establishes it was never used;
it cannot establish that no intent existed, and engineering decisions run on
observable contracts rather than hypothetical intent. Removal proceeds with a
compatibility note. If an intent did exist, it should be recorded as a new ADR
rather than kept alive as an empty class that lends its id type to security
identities.

**The audit log's `actor_id` column keeps its name** to avoid rewriting audit
history; only the Python type changes. A column rename on an append-only audit
table is not worth the risk it introduces.
