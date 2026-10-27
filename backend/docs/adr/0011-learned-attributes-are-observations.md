# ADR-0011 — A learned attribute is an observation, not a column

**Status:** Accepted · **Date:** 2026-08-03

## Context

Persisting entity resolution exposed the first genuine tension with the
append-only rule that has governed the schema since ADR-0001.

An entity is created from whatever a mention carried. Later payloads teach us
more: an alternative name, a provider identifier, a date of birth that was
missing the first time. The registry's `_absorb_mention` fills those in. In a
column model that is an `UPDATE` — and this schema has no `UPDATE` path
anywhere, deliberately.

The easy resolution is to say entity rows are "just cache" and may be updated.
That is exactly the reasoning that erodes an append-only design one exception at
a time, and each exception is individually reasonable.

## Decision

`entities` holds only what was true at creation: id, display name, kind,
timestamp. Everything learned afterwards lives in its own insert-only child
table:

* `entity_names` — every surface form ever seen
* `entity_external_refs` — every provider identifier
* `entity_dates_of_birth` — every date of birth observed

Loading reconstructs the entity by folding its observations.

## Why this is better than an update, not just more compliant

**Provider disagreement stays visible.** More than one row in
`entity_dates_of_birth` is not a constraint violation; it means two providers
disagree about a footballer's age, which is a real and reasonably common
situation. In a column model the second write either overwrites the first or is
silently dropped, and either way nobody can later ask which providers said what.
Here both rows survive, and the *earliest* observation wins on load — so what
the system decided first is stable, and the conflict is available to whoever
needs it.

**"When did we learn this" becomes answerable.** Each observation carries the
time it was recorded. That is the same property the provenance graph provides
for claims, extended to entities.

**No write path can silently rewrite identity.** A bug that mangles a name adds
a row; it cannot destroy the name that was there.

## The same reasoning applied to the review queue

A worked review item is **marked resolved, not deleted**. How long an identity
decision sat unreviewed is an operational fact, and a queue that empties without
trace cannot be measured. `entity_review_resolutions` records the resolution;
the item stays.

## Reconstruction goes through an explicit seam

`EntityRegistry.restore` exists so the persistence layer never reaches into
private state. It appends only — it cannot invent an entity and cannot rewrite a
decision — and it validates that merges reference restored entities and splits
reference known merges. Reconstruction must not be able to install state the
registry itself would never have produced, which is the usual way corrupt state
enters a system that can be reloaded from storage.

## Consequences

Loading an entity is a fold over several tables rather than a single row read.
At football's scale — tens of thousands of entities, not millions — this is not
a performance concern, and if it becomes one the fix is a derived read model,
not an `UPDATE` on the source of truth.

Writing a *conflicting* date of birth is currently accepted silently apart from
the extra row. Surfacing that conflict to a reviewer, the way claim
contradictions are surfaced, is the obvious next step and is not yet done.
