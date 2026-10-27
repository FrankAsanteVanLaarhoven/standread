# NQ-FIN — Football Intelligence Network

The provenance and verification layer for football information: the part that
decides **what is known, who knows it, how reliable it is, and what would change
the answer.**

NQ-FIN does not assert truth. It asserts the *status of a claim given the
evidence currently attached to it*, and it keeps every step of how that status
was reached. That distinction is what makes the system defensible in a newsroom,
and it is enforced structurally rather than editorially — the append-only graph
has no update path, so a status cannot be changed without leaving the reasoning
behind it in place.

Most sports data products answer *what is the latest value*. This one answers
*what was first reported, by whom, resting on which original source, what
changed since, what is independently verifiable, and what should a professional
do next*.

```
Licensed feeds · primary documents · first-party observation · public sources
                              │
                    provenance and truth graph
                              │
   discrepancy detection · correction history · source reliability
   claim adjudication · entity resolution · rights-gated delivery
```

---

## Status

**M6.5-C.** The verification core, query layer, customer-facing facade,
membership and rights model, two web applications, and the match/live-event
domain through provider ingestion are implemented and gated. Video playback,
multiview, telestration and tracking are specified but not built — see
[ADR-0022](docs/adr/0022-live-match-command-centre.md).

| Gate | Result |
| --- | --- |
| Python | 2 189 tests — 397 unit · 1 208 integration · 521 invariant · 38 conformance · 25 regression |
| `apps/public-web` | 357 tests · 53 browser journeys |
| `apps/intelligence-explorer` | 157 tests |
| End-to-end | 57 smoke checks against a real API and a production build |
| Types | `mypy --strict`, `tsc --noEmit` on both applications |
| Coverage floor | 90 % (currently 93.6 %) |
| Published contract | 74 routes, 149 schemas, no untyped envelope |

Everything above runs in CI on every push to `main` and on every pull request.

**This is not yet deployable.** Four integrity defects are open and recorded in
[the engineering contract](docs/engineering-contract.md#current-state-and-known-gaps);
two more were closed this week. `README` claims are checked against the code by
[`docs/product/CAPABILITY_TRUTH_MATRIX.md`](docs/product/CAPABILITY_TRUTH_MATRIX.md)
and its validator, which fails the build when a documented capability is not
backed by a named test.

---

## The central guarantee

Volume of reporting never substitutes for independence.

```text
one wire story  ->  4 outlets rewrite it  ->  independent origins = 1
                                          ->  INDEPENDENTLY_CORROBORATED refused
```

Independence is computed over both the *derivation* chain of a piece of evidence
and the *source ancestry* behind it. Two reports are independent only when their
origin sets are disjoint. Colleagues at one organisation resolve to one origin;
an aggregator contributes no origin of its own; a derivation pointing outside
the known graph gets an opaque key that can never corroborate anything.

This is deliberately stricter than reality sometimes warrants — it will
occasionally suppress genuine corroboration inside a large newsroom. That error
direction is chosen on purpose: under-crediting corroboration produces a cautious
status, over-crediting it produces a false confirmation.

The same principle governs every uncertain call in the system:

| Decision | Under-call costs | Over-call costs |
| --- | --- | --- |
| Corroboration | delayed publication | false confirmation |
| Entity identity | a duplicate entity | a claim about the wrong footballer |
| Correction propagation | extra editorial review | a live false claim |
| Adapter derivation | a missed candidate | circular reporting reading as independent |

---

## Architecture

```
                    ┌─────────────────────────────────┐
   ingestion  ──▶   │  provenance graph (append-only) │
   adapters         │  evidence · claims · assertions │
                    └───────────────┬─────────────────┘
                                    │
              ┌─────────────────────┼─────────────────────┐
              ▼                     ▼                     ▼
      truth-status machine   independence engine   correction propagation
              │                     │                     │
              └─────────────────────┼─────────────────────┘
                                    ▼
                    entity resolution · relationship projection
                                    │
                    ┌───────────────┴───────────────┐
                    ▼                               ▼
          /v1/intelligence                /v1/customer-intelligence
          (editorial, principal)          (member, tier-scoped, redacted)
                    │                               │
                    ▼                               ▼
        apps/intelligence-explorer          apps/public-web
```

### Core

| Capability | Module | Why it is load-bearing |
| --- | --- | --- |
| Append-only provenance graph | `domain/graph.py` | Corrections are new nodes joined by edges. No update or delete path, so history cannot be quietly rewritten. |
| Truth-status state machine | `domain/truth_status.py` | Nine statuses, an explicit transition table, a separate evidence gate per target. Refusals explain themselves. |
| Source-independence engine | `domain/independence.py` | The anti-circular-reporting check. Four outlets rewriting one wire story count as **one** origin. |
| Explainable confidence | `domain/confidence.py` | Named bounded factors with human-readable reasons. No opaque model, and certainty is unreachable. |
| Correction propagation | `domain/corrections.py` | Everything downstream of a corrected claim is re-tested to a fixpoint. |
| Transfer lifecycle | `domain/transfer.py` | Eleven event classes with real predecessor rules and parallel negotiation tracks. |
| Reader-facing projection | `domain/public_status.py` | Nine internal statuses onto eight public labels, one way only. |

### Identity and relationships

| Capability | Module | Notes |
| --- | --- | --- |
| Entity resolution | `entities/` | Reluctant matching, explainable decisions, reversible merges. A name never merges two entities by itself. |
| Learned attributes | `persistence/entity_store.py` | Stored as observations rather than columns, so merges survive a restart (ADR-0011). |
| Typed relationships | `relationships/` | A projection of adjudicated claims, never authoritative (ADR-0012, ADR-0016). |

### Query and delivery

| Capability | Module | Notes |
| --- | --- | --- |
| Query families | `queries/` | Three clocks, keyset pagination, coverage declared on every result (ADR-0013). |
| Editorial API | `api/routers/intelligence.py` | 14 routes, typed envelopes, requires a `Principal`. |
| Customer facade | `api/routers/customer_intelligence.py` | 9 routes, tier-scoped, protected sources redacted wherever an identifier is emitted. |
| Membership and rights | `customers/` | Tier decides tools; broadcaster entitlement decides content. The two never merge. |

### Match domain

| Capability | Module | Notes |
| --- | --- | --- |
| Fixtures, clocks, periods | `match/` | Football time is a `ClockReading` holding no instant — it cannot be derived from wall time. |
| Lineage and revisions | `match/lineage.py` | One chain per provider per fixture. Competing providers coexist; the head is derived, never stored. |
| Persistence and restart | `persistence/match_store.py` | Incremental, insert-only, reconstruction proven by a real process kill. |
| Provider ingestion | `ingestion/observations.py` | Provider records enter as `LICENSED_FEED_RECORD` evidence on atomic claims. A provider event is an assertion, not a fact. |

### Applications

| Application | Purpose |
| --- | --- |
| [`apps/public-web`](apps/public-web/README.md) | The member portal: landing narrative, authentication, membership, rights inspector, and the customer intelligence workspace. |
| [`apps/intelligence-explorer`](apps/intelligence-explorer/README.md) | Internal read-only research surface over the editorial API. |

---

## Quick start

```bash
make install       # editable install with dev extras
make web-install   # npm ci for both JavaScript applications

make check         # the whole gate: Python (lint, mypy --strict, tests with
                   # coverage) and both applications (eslint, tsc, vitest, build)
make check-py      # Python half only — explicit escape hatch when node is absent
make web           # the applications only
make e2e           # browser journeys against a production build
make smoke         # end to end: real API + production build + a real account
make openapi       # regenerate docs/openapi.json (CI fails if stale)
```

Database schema, then the API:

```bash
export NQFIN_DATABASE_URL="sqlite:///$PWD/nqfin.db"   # or postgresql+psycopg://...
alembic upgrade head

make run           # the durable API on :8000
```

`make run` refuses to start without `NQFIN_DATABASE_URL`. It previously started
an in-memory application that accepted reads and rejected **every** durable write
with `PERSISTENCE_UNAVAILABLE` — so following the documented workflow produced an
API where signup, sign-in and the member portal all failed, with nothing to
indicate the server was the reason. That variant survives as `make run-ephemeral`,
named so nobody reaches for it by accident.

A deployment is bootstrapped once:

```bash
nqfin admin bootstrap    # creates the first administrator, prints its key once
```

**Fresh** means no `admin_bootstrap` row *and* no existing credential carrying
`Scope.ADMIN` — one empty table is not evidence of a fresh deployment when
another already holds administrators.

---

## API shape

All routes except `/health` require `Authorization: Bearer <credential>` — a
service key (`nqf_...`) or an OIDC token — except the customer families, which
use a session cookie and a session-derived CSRF header.

**Editorial core** (scope in brackets):

```
POST /sources                         register a source [assert]
POST /evidence                        record an artefact, optionally derived [assert]
POST /evidence/{id}/retraction        publisher withdrawal; evidence stays readable [editor]
POST /claims                          open a claim [assert]
POST /claims/{id}/assertions          attach supporting or refuting evidence [assert]
POST /claims/{id}/dependencies        record that a claim was reasoned from another [assert]
POST /claims/{id}/transition          move status [transition; +editor to confirm or falsify]
POST /claims/{id}/reexamination       clear a corrected premise [editor]
GET  /claims/{id}/transitions         every candidate status + why it is/isn't available [read]
GET  /claims/{id}/provenance          the full evidence chain — "show your working" [read]
GET  /claims/{id}/current             follow the correction chain to the live revision [read]
GET  /audit                           who did what, including denied attempts [admin]
```

**Identity** — resolution is on demand, never automatic during ingestion:

```
POST /entities/resolve                resolve a mention to an entity [assert]
GET  /entities/review/queue           mentions awaiting a human decision [read]
POST /entities/merge                  record that two entities are one person [editor]
POST /entities/split                  reverse a merge; both stay in the log [editor]
GET  /entities/{id}/aliases           every id resolving to the same entity [read]
```

**Intelligence** — `/v1/intelligence/*` for editorial readers, 14 routes;
`/v1/customer-intelligence/*` for members, 9 routes, tier-scoped and redacted.
The two families are separate routers with separate response models that do not
inherit from one another, so a field added for a journalist cannot reach a
member.

**Membership, providers and rights** — `/v1/customers/*`, `/v1/memberships/*`,
`/v1/providers/*`, `/v1/rights/decide`. Membership controls scope and limits and
never alters the underlying truth state; content rights come from a broadcaster
entitlement and are decided server-side per request.

Status semantics: **401** we do not know who you are · **403** we know and you
may not · **409** not a legal move · **422** legal but the evidence has not
earned it.

A refused promotion returns the gate's own reasons, so an editorial interface
never has to guess what is missing:

```json
{
  "error": "EvidenceRequirementError",
  "detail": "evidence does not support independently_corroborated",
  "reasons": [
    "INDEPENDENTLY_CORROBORATED requires 2 independent origins, found 1; reports sharing a source root, an organisation, or a derivation ancestor count once"
  ]
}
```

---

## Verification

```bash
make check
```

The suite is organised by what each layer proves:

| Layer | Proves |
| --- | --- |
| `tests/unit` | The transition table exhaustively, via property tests; circular-reporting cases individually. |
| `tests/integration` | The API contract end to end, against a real database, including restart and concurrency. |
| `tests/invariants` | Architectural properties: no write path outside the domain, no `EntityId` in the match layer, no capability computed in the browser. |
| `tests/conformance` | Every ingestion adapter against its own declarations — and `test_suite_has_teeth.py` proves the suite catches a broken one. |
| `tests/regression` | Defects that shipped once, pinned so they cannot ship again. |

Two disciplines apply throughout and are worth stating, because they are what
the test count is actually worth:

**A guard is verified by watching it fail.** Absence checks pass on an empty
scan, so every one carries a positive control naming something it must find.
Several guards in this repository were found passing while constraining nothing
— a credential scan reading a directory that did not exist, a schema sweep
comparing `Column` objects against strings — and each was caught by asking
whether a green test *could* go red.

**A fix is not implemented until every production path has it.** A field written
by one writer and not another, or a gate reading a request field nobody
populates, is a defect that every test passes. Three were found that way.

---

## Documentation

| Document | Contents |
| --- | --- |
| [`docs/engineering-contract.md`](docs/engineering-contract.md) | Invariants that must not be weakened, quality gates, review protocol, and the current known-gap list. **Read before changing the domain, entity or conformance layers.** |
| [`docs/architecture-constitution.md`](docs/architecture-constitution.md) | The ten articles every change is checked against. |
| [`GOVERNANCE.md`](GOVERNANCE.md) | Authorship policy and its enforcement. |
| [`ARCHITECTURE_STATUS.md`](ARCHITECTURE_STATUS.md) | Per-subsystem implementation state. |
| [`docs/product/CAPABILITY_TRUTH_MATRIX.md`](docs/product/CAPABILITY_TRUTH_MATRIX.md) | Every user-visible statement, mapped to the backend that serves it and the test that proves it. Validated in CI. |
| [`docs/threat-model.md`](docs/threat-model.md) | What the protected-source flag does and does not guarantee. |
| [`docs/data-sources.md`](docs/data-sources.md) | Supplier landscape. Vendor figures are marked unverified until a contract is in hand. |
| [`docs/adr/`](docs/adr/) | 22 architecture decision records, each naming the failure that motivated it. |

Key decisions, in the order they constrain the system:

- [0001](docs/adr/0001-append-only-provenance-graph.md) append-only graph ·
  [0002](docs/adr/0002-truth-status-state-machine.md) status table separate from evidence gates ·
  [0003](docs/adr/0003-source-independence.md) independence over derivation *and* ancestry
- [0004](docs/adr/0004-explainable-confidence.md) no learned model for confidence ·
  [0005](docs/adr/0005-correction-propagation.md) corrections drive dependents to `UNRESOLVED` ·
  [0006](docs/adr/0006-public-status-projection.md) two vocabularies, one-way projection
- [0007](docs/adr/0007-authentication-model.md) service keys for machines, OIDC for people ·
  [0008](docs/adr/0008-authorisation-and-attribution.md) authorisation graded by consequence ·
  [0009](docs/adr/0009-ingestion-adapter-contract.md) adapter correctness is a credibility control
- [0010](docs/adr/0010-entity-resolution.md) resolution is reluctant, explainable, reversible ·
  [0011](docs/adr/0011-learned-attributes-are-observations.md) a learned attribute is an observation ·
  [0012](docs/adr/0012-typed-relationships-are-claim-projections.md) a typed relationship is a projection
- [0013](docs/adr/0013-query-semantics.md) query semantics over an append-only graph ·
  [0014](docs/adr/0014-earned-source-priors.md) the reputation feedback loop that must not close ·
  [0015](docs/adr/0015-editorial-authority-over-reputation.md) computed reputation is advisory
- [0016](docs/adr/0016-projections-are-disposable.md) projections are disposable ·
  [0017](docs/adr/0017-ontology-admission.md) admission rules for ontology types ·
  [0018](docs/adr/0018-folding-claims-into-edges.md) folding confirmed claims into one edge
- [0019](docs/adr/0019-claims-carry-structured-propositions.md) one claim, at most one proposition ·
  [0020](docs/adr/0020-identity-boundary.md) the identity boundary ·
  [0021](docs/adr/0021-provenance-stubs.md) a source we cannot reach is a stub
- [0022](docs/adr/0022-live-match-command-centre.md) live match is a fifth clock, a rights gate, and no new truth model

---

## Scope boundaries

Each of these is absent for a stated reason, not by oversight.

**Confidential source intake.** SecureDrop-style anonymous submission is a
separately audited, separately deployed programme. The `protected` flag and
boundary redaction here reduce accidental disclosure; they do not constitute
source protection. See [`docs/threat-model.md`](docs/threat-model.md).

**Forecast calibration.** `FORECAST` is a reachable status, but the calibration
scoring rule and backtest corpus are unimplemented. A calibration number without
a scoring rule and a corpus is a fabricated number, so none is produced.

**Automatic resolution during ingestion.** Mentions are resolved on demand
rather than automatically: automatic resolution would let an ingestion
credential drive identity decisions, and identity is editorial.

**Live third-party connectors.** The adapter contract and its conformance suite
ship (ADR-0009), with reference adapters for social, licensed-feed and
official-announcement shapes driven by fixtures. No network connectors ship —
ingesting third-party reporting at scale carries copyright and terms-of-service
exposure that is a legal question, not an engineering one. See
[`docs/data-sources.md`](docs/data-sources.md).

**Video, multiview, telestration and tracking.** Specified in
[ADR-0022](docs/adr/0022-live-match-command-centre.md) and gated on the match
domain being complete and restart-proven. The workspace ceiling is twenty match
contexts; how many may play licensed video is a server-enforced rights decision,
never the tile count.

**Billing.** Membership tiers are assigned by an administrator through the CLI.
There is no checkout, and the pricing surface offers *request access* rather
than a purchase flow, because a purchase flow that cannot take payment is a lie
told in a button.

---

## Contributing

[`docs/engineering-contract.md`](docs/engineering-contract.md) states the
invariants, the gates and the review protocol. Three rules matter more than the
rest:

1. **When a test fails, fix the code.** If the test is genuinely wrong, say so
   explicitly and explain why in the commit — never weaken an assertion to
   reach green.
2. **Be wrong in the cautious direction.** Under-calling costs time.
   Over-calling publishes something false about a real person.
3. **Read the ADR before changing the behaviour it covers.** A change that
   contradicts one is proposing an amendment and must say so.

`make check` must be green before every commit.
