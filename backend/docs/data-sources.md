# Data sources — acquisition strategy and integration boundary

**Status:** Planning · **Date:** 2026-08-03 · **No live connectors ship in M0.**

> **All commercial figures, coverage claims, and latency figures below are
> vendor-stated or internally proposed and have NOT been independently verified.
> Verify every one against a current vendor quote and contract before it informs
> a procurement decision.** They are recorded here as the sourcing hypothesis,
> not as fact.

## How external data enters the evidence model

Nothing from an external provider enters NQ-FIN as truth. Every provider record
becomes **evidence attached to a claim**, scored like anything else. The mapping:

| Source type | `EvidenceKind` | `SourceDirectness` | Notes |
| --- | --- | --- | --- |
| Social post (journalist, club, player) | `SOCIAL_POST` | `DIRECT` if the party's own account, else `INDIRECT` | A signal, never a fact |
| Club / league / federation release | `OFFICIAL_ANNOUNCEMENT` | `DIRECT` | Can confirm on its own |
| Licensed structured feed | `LICENSED_FEED_RECORD` | `DIRECT` | Authoritative for what the provider is contracted to record |
| Registration / league record | `REGISTRATION_RECORD` | `DIRECT` | Documentary |
| Third-party reporting | `PUBLISHED_REPORT` | `INDIRECT`, or `AGGREGATOR` if republishing | **Must** carry `derived_from` |

The last row is the one that decides whether the platform works. An adapter that
ingests a rewrite without recording what it was derived from converts circular
reporting into apparent corroboration. **Adapter derivation-tracking is a
credibility-critical control, not a data-quality nicety** — see ADR-0003.

This is now enforced rather than documented. Every adapter must pass the
conformance suite in `tests/conformance/`, which holds it to its own declared
capabilities and is itself tested against deliberately broken adapters. Wiring a
real provider means fetching payloads into `RawItem` and reusing a translation
that is already under test — see ADR-0009.

## Candidate providers

**Social signal layer.** Filtered streaming from X gives the fastest detection of
breaking reports from journalists, clubs, agents and players. Per-post pricing
means broad keyword monitoring is financially unbounded; tightly scoped account
lists and rule routing are a cost control, not an optimisation. A post is a
signal source, never a truth source.

**Deep tactical layer.** Stats Perform / Opta is the strongest option for event,
tracking and tactical differentiation — the basis for match centres, recruitment
intelligence, and automated statistical fact-checking. Enterprise agreement
required; redistribution terms need legal review before any figure derived from
it is published.

**Operational record layer.** Sportradar provides the broadest entity and
lifecycle backbone: competitions, fixtures, rosters, lineups, injuries,
suspensions, permanent transfers, loans, standings. Vendor-stated transfer
latency is within roughly 24 hours of official confirmation — excellent as a
`LICENSED_FEED_RECORD` confirmation tier, and structurally *not* a first-report
source.

**Affordable structured entry point.** Sportmonks is the lower-cost path to broad
structured coverage for an early MVP.

### Recommended acquisition order

1. Social filtered stream + an affordable structured provider, for the live MVP.
2. Official club, league and federation feeds.
3. Build the evidence and identity graph **before** generating confidence scores.
4. Formal licensing comparison between the two enterprise providers.
5. Choose on the axis that matters: operational breadth versus tactical depth.

Step 3 is not negotiable. Confidence scores computed before entity resolution and
provenance are in place are numbers without meaning attached to claims that
cannot be traced.

## Supplementary discovery

Public-web readers, video transcripts, RSS, and public social exploration are
useful for **source discovery and research augmentation**. They must not become
production sources of record: cookie-based scrapers break, conflict with platform
terms, lack redistribution rights, and return incomplete results. Anything they
surface enters as `PUBLISHED_REPORT` or `MEDIA_ARTEFACT` with derivation
recorded, and is corroborated against a licensed or official source before
publication.

## Collection boundary — what must never be collected

Not a style preference. These are legal and ethical hard limits:

- private messages of any kind, including WhatsApp, Telegram DMs, and group chats
- hacked, leaked, or otherwise unauthorised account contents
- players' private location or medical data
- agent or club communications obtained without authorisation

Permitted: public channels, public communities, public websites, official
releases, and material submitted through a consent-based channel with informed
agreement.

Two open questions requiring legal input before ingestion scales:

1. **Copyright and database rights** in ingesting and storing third-party
   reporting at volume, including quotation limits per jurisdiction.
2. **Redistribution terms** of each licensed feed — specifically whether derived
   confidence scores and tactical metrics count as redistribution.

Both are legal determinations. Engineering should not resolve them by default.
