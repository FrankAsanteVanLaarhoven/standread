# ADR-0009 — Adapter correctness is a credibility control

**Status:** Accepted · **Date:** 2026-08-03

## Context

ADR-0003 makes independence the load-bearing property of NQ-FIN: two reports
corroborate only when their origin sets are disjoint, computed over derivation
chains and source ancestry. That calculation is only as good as the links
ingestion records.

An adapter that drops a `derived_from` link does not produce a data-quality
defect. It converts circular reporting into apparent independent corroboration —
the exact failure the platform exists to prevent, arriving through the component
least likely to be reviewed carefully. Adapters are the boring plumbing everyone
writes quickly against a provider's API and rarely revisits.

So adapter review is a **credibility** review, not a data-plumbing one, and it
cannot depend on reviewers remembering that.

## Decision

**Adapters are pure translations.** An adapter converts a provider payload into
an `IngestionRecord` and does nothing else: no I/O in `normalise`, no clock, no
randomness, no graph writes. That makes each one testable as a function and
keeps the graph writable only by code that enforces its invariants.

**Adapters emit external keys, never graph ids.** Provider-scoped keys
(`social:post-1`, `licensed_feed:transfer-998`) are resolved by the mapper.
Namespacing is not cosmetic: two providers using integer ids would otherwise
collide, and a collision merges unrelated evidence into one node, which is a
fabricated corroboration.

**Adapters declare their capabilities, and are held to the declaration.** An
adapter states whether it supports derivation, which evidence kinds and
permissions it may emit, and whether it can carry first-hand statements. The
conformance suite checks output against those declarations, so a wrong
declaration fails the build rather than passing silently.

**Interpretation is declared, never inferred.** `author_is_party` and
`author_is_aggregator` are explicit fields on the payload. Directness is never
inferred from a verified badge, a follower count, or the wording of a post —
each of which is trivially gameable and none of which is evidence of proximity
to an event.

**Adapters never invent a reliability prior.** They emit 0.5, meaning unrated.
A prior is earned from an audited accuracy record. An adapter assigning a high
prior because a provider is expensive is laundering a commercial fact into an
evidential one.

## Unseen derivation parents

Items routinely cite things the pipeline never ingested. Dropping the link would
turn a republication into an apparently independent origin, so the mapper
creates a **stub origin**: a placeholder evidence node standing for the unseen
item, attributed to a shared unknown-origin source and never quotable.

Two republications of the same unseen parent both derive from the same stub and
still collapse to one origin.

When the real item arrives *later*, its children cannot be rewired — the graph
is append-only. The real item is therefore recorded as derived from its own
stub. The cost is that the origin is attributed to the stub rather than to the
item's true author, slightly under-crediting it. That is the correct direction
to be wrong in, and it is the same trade ADR-0003 makes: under-crediting
corroboration yields a cautious status, over-crediting yields a false
confirmation.

`IngestionResult.stub_origins` counts these. A number that keeps climbing means
an adapter is citing items it never ingests, and should be investigated rather
than tolerated.

## Replay safety

Ingestion pipelines redeliver: streams reconnect and replay a window, backfills
overlap live feeds, operators re-run jobs. If redelivery created a second
evidence node, one report would be counted twice and duplicate delivery would be
indistinguishable from corroboration. External keys are resolved through a
persistent index, so a re-ingested item resolves to the node it already created.

Sources are never updated from later payloads. A provider that starts reporting
an account as a party to the event does not retroactively change what earlier
evidence was worth, and rewriting it would silently re-score history.

## The suite must have teeth

A conformance suite nobody has tried to fool is a checklist, not a control.
`tests/conformance/test_suite_has_teeth.py` contains adapters broken in ways a
real implementation could plausibly be broken — dropped derivation, substituted
clock, invented prior, laundered aggregator, widened evidence kind — and asserts
that the suite catches each one. It also asserts the honest reference adapter
still passes, guarding the opposite failure: checks so strict that correct
adapters cannot satisfy them, which pressures people into weakening the suite.

A registry test fails if an adapter is defined but never registered, so a new
provider cannot ship untested.

## Consequences

Writing an adapter is more work than calling a provider SDK and inserting rows.
That is the intended cost. The alternative is a system whose central guarantee
depends on plumbing nobody audits.

Live connectors remain out of scope pending the licensing questions in
[`docs/data-sources.md`](../data-sources.md). Wiring a real provider means
fetching payloads into `RawItem` and reusing the translation already under test.
