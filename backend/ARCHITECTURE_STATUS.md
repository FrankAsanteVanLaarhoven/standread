# Architecture status

What exists, what is specified, and what has not been started. One page, so a
review does not have to infer a subsystem's state from the absence of a document
about it — and does not have to trust this page either, because
`tests/invariants/test_architecture_status.py` checks every row against the tree
and fails the build when one drifts.

**Status vocabulary**

| Status | Means |
| --- | --- |
| `Implemented` | in `src`, tested, behaviour relied upon |
| `Partial` | exists and works for a subset; the gap is named |
| `Specified` | decided and written down; **no code** |
| `Blocked` | built as far as code can take it; completion needs something outside this repository |
| `Planned` | scheduled, not yet specified in detail |
| `Not started` | acknowledged, nothing decided |

The `Evidence` column is machine-checked. A path must exist; a `symbol:` entry
must import. Rows that are not `Implemented` or `Partial` must have evidence that
does **not** resolve — so the first commit that implements one fails this test
until the page is updated in the same change.

A `gone:` prefix inverts that, for work that completes by **deletion**: retiring
a type is done when the symbol stops resolving. Without the prefix the plain
rule would read the unfinished state as finished.

## Truth infrastructure

| Subsystem | Status | Evidence |
| --- | --- | --- |
| Provenance graph | Implemented | `src/nqfin/domain/graph.py` |
| Truth-status machine | Implemented | `src/nqfin/domain/truth_status.py` |
| Independence engine | Implemented | `src/nqfin/domain/independence.py` |
| Confidence scoring | Implemented | `src/nqfin/domain/confidence.py` |
| Correction propagation | Implemented | `src/nqfin/domain/corrections.py` |
| Transfer lifecycle | Implemented | `src/nqfin/domain/transfer.py` |
| Public status projection | Implemented | `src/nqfin/domain/public_status.py` |
| Insert-only persistence | Implemented | `src/nqfin/persistence/store.py` |
| Authentication, authorisation, audit | Implemented | `src/nqfin/auth/policy.py` |
| Ingestion adapter contract | Implemented | `src/nqfin/ingestion/adapter.py` |
| Provenance stubs for unreachable sources | Implemented | `symbol:nqfin.domain.models.ProvenanceStub` |

## Identity

| Subsystem | Status | Evidence |
| --- | --- | --- |
| Entity resolution — matching and registry | Implemented | `src/nqfin/entities/registry.py` |
| Reversible merges and splits | Implemented | `src/nqfin/entities/models.py` |
| Mention and resolution persistence | Implemented | `symbol:nqfin.persistence.tables.entity_resolutions_table` |
| Ingestion–resolution boundary | Implemented | `tests/invariants/test_ingestion_resolution_boundary.py` |
| Policy-carrier binding audit | Implemented | `tests/invariants/test_policy_carriers.py` |
| Publication boundary | Not started | `symbol:nqfin.publication.boundary` |
| Identity type separation — `PrincipalId` | Implemented | `symbol:nqfin.domain.ids.PrincipalId` |
| `Actor` retirement | Implemented | `gone:symbol:nqfin.domain.models.Actor` |
| Legacy subject classifier | Implemented | `symbol:nqfin.persistence.legacy_subjects.classify` |
| Legacy subject **migration** | Blocked | `symbol:nqfin.persistence.legacy_subjects.migrate_subjects` |

**Mention and resolution persistence — completed in M5.1.1-impl increment 2.**
Every resolution outcome is now recorded, not only the `REVIEW` minority:
`AUTO_MERGE` and new-entity creation were previously unwritten, which meant the
decisions no human reviewed were the ones with no reasoning kept. The stored
mention carries `external_ref`, `date_of_birth`, `observed_at`, `club_hint`,
`nationality`, `source_provider` and `evidence_id` — the last being the link
that makes a resolution auditable back to the artefact that produced it.

`entity_review_items` is unchanged and keeps its own meaning: it is the work
queue that empties as items are worked, while `entity_mentions` and
`entity_resolutions` are the record and only grow. Conflating them would make
"how long did this sit unreviewed" and "what did we decide" the same row, so
answering one destroys the other.

Re-adjudication supersedes rather than rewrites, and which resolution is in
force is computed from the log rather than read off a mutable flag — the same
shape as canonical identity over unreversed merges.

**`Actor` retirement** used the inverted `gone:` form: the evidence symbol is
the class that had to *stop* existing, so the row failed the moment it was
removed and forced this page to be updated in the same commit. It did.

**The legacy subject migration is blocked on data, not on code.** The
classifier, the dry-run report and the approval gate are implemented and proved
against a synthetic corpus covering every class. The migration itself cannot
honestly run until a dry-run report from a real deployment has been reviewed and
approved — the row-level inventory cannot be produced from this repository. That
is an external acceptance dependency, not an implementation failure, and the
gate refuses rather than guessing.

**`ActorId` survives, narrowed.** Every security use moved to `PrincipalId`;
what remains is `Claim.subject_actor_ids`, the unvalidated column holding real
production data of unknown shape. It is retired by its own migration increment,
kept separate because it is the risky one.

## Relationships

| Subsystem | Status | Evidence |
| --- | --- | --- |
| Relationship ontology | Implemented | `src/nqfin/relationships/models.py` |
| Relationship projection builder | Implemented | `src/nqfin/relationships/projection.py` |
| Projection invariants — the eight of ADR-0016 | Implemented | `tests/invariants/test_projection_invariants.py` |
| Proposition model on `Claim` | Implemented | `symbol:nqfin.domain.models.Proposition` |
| Semantic binding — projection from propositions | Implemented | `src/nqfin/relationships/projection.py` |
| Declaration retirement | Implemented | `gone:symbol:nqfin.relationships.models.RelationshipClaim` |
| Lineage-aware confidence fold | Implemented | `symbol:nqfin.relationships.projection._lineages` |

**Semantic laundering is closed.** Every projected edge field is now a function
of the proposition on the claim revision in force and the in-force resolutions
of its endpoint mentions. A confirmed stadium naming-rights claim projects
nothing, because it carries no proposition — and a declaration constructed
against it changes nothing, because the builder no longer reads declarations at
all. The exploit that motivated M5.1.1 is the first test in
`tests/integration/test_relationship_projection.py` and it asserts absence.

Constitutional Articles III and VII are satisfied and guarded as of this
increment.

**Declaration retirement is done.** The type, its writer, its reader and its
live table are gone. Historical rows were **archived, not dropped** — a
declaration was the authoritative record of what somebody said a claim asserted,
and some of those rows are the evidence that the laundering path was real.
Destroying them would erase the only account of what the system believed before
the correction, which is the failure this repository exists to prevent in its own
data. They live in `relationship_claims_archive`, unchanged and unread, and the
migration reverses.

## Intelligence layer

M5.2 read families are complete and published under `/v1/intelligence` — ten
authenticated, GET-only routes. The query package remains pure: routes assemble
plain data from application state and hand it in, so no query module can hold a
registry or rebuild a projection
(`tests/invariants/test_intelligence_routes.py`).

**Local workflow.** `nqfin admin bootstrap --database-url <url>` issues the
first credential, then `uvicorn nqfin.api.server:create --factory` serves from
the same store. No development key is hard-coded and none is hidden.

**Administrator recovery does not exist.** A lost bootstrap credential currently
has no supported path back; the command says so rather than offering a bypass.

**There is now an internal read-only explorer** — `apps/intelligence-explorer`,
a research preview over the published API. It is not the journalist terminal and
not a public product; see `docs/product/m6-intelligence-explorer.md`.

**It is navigable by name (M6.1).** Entity search, source pages, a
category-preserving global search and keyset paging controls mean a journalist
can reach a record without knowing an internal identifier. Search returns
candidates and refuses to identify: a mononym for a person, an ambiguous form,
a prefix and a context match are all labelled as such, and `auto_selectable` is
the single verdict a client may act on. Protected sources are excluded from the
search candidate set rather than redacted after matching. See
`docs/product/m6.1-discovery.md`.

**Writes are durable as of M6.3.** A successful response means the record is in
the database, not in a process. Structured ingestion commits its mentions,
claim, proposition, assertions, audit row and idempotency record in **one**
transaction; the remaining write routes persist through a coarse sync in a
transaction of their own, which is durable but not fine-grained — that gap is
its own row above rather than a footnote.

The order is commit-then-apply: storage first, memory afterwards. M6.2 had it
reversed, which meant a storage failure left records in memory that had to be
unwound, which needed a removal primitive on an append-only store. Reversing the
order removed the need and the primitive with it, and
`tests/invariants/test_write_boundary.py` now asserts that no record container
can be shortened at all.

Idempotency is durable and cross-process: the key is a primary key, so two
workers racing the same retried request resolve by constraint rather than by a
read-then-write check that loses the race by design. Records carry a 48-hour
expiry and are pruned in bounded batches; what expires is the shortcut back to
the response, never the claim, mentions, assertions or audit row the request
created.

**Measured, at 100,000 claims.** An incremental correction costs 0.5 ms median
and 3.6 ms at P99, constant in the size of the graph. The retired full-state
sync costs **476–482 ms per write** against the same corpus with every row
already present — roughly a thousandfold, and the shapes differ more than the
numbers: the old cost grew with the graph and the new one does not.

The bottleneck this identifies is **startup reconstruction at 11.1 s for
102,000 claims** — the only measured figure that grows with the corpus. Tolerable
for a nightly deploy, not for autoscaling or crash recovery under load. The next
gate is a decision between lazy reconstruction, a snapshot, or a capped
deployment size, taken with a production census rather than with a synthetic
corpus. Nothing here establishes production scalability: one process, one
thread, one laptop, one SQLite file. See `docs/performance/baseline.md`.

**A concurrency test found a real identity defect.** Three simultaneous
adjudications of one mention all committed — each minted a fresh resolution id
and each created its own entity, leaving one mention with three decisions and
"which is in force" settled by list order. A partial unique index now allows a
supersession chain but exactly one row at its head. Identity is the last thing
this system should decide by accident. Startup either reconstructs
the deployment or refuses to start — a server that failed to load and started
anyway answers every read as though the deployment held nothing, which this
product renders as an open-world absence.

**A proposition-bearing claim can now be created over HTTP (M6.2).**
`POST /v1/claims` accepts a claim with at most one structured proposition whose
endpoints are described inline, and returns the durable mention ids it recorded;
`POST /v1/mentions` records names on their own. The gap this closes was found by
running the product in M6.1 — no route returned a mention id for a mention that
resolved without review, so no client could construct a proposition.

**Ingestion records identity claims and decides none of them.** A mention
created this way is durable, immutable and unadjudicated: it has no resolution
in force, so a proposition naming it projects nothing. Deciding is a separate,
separately authorised act — `POST /entities/mentions/{id}/resolution` — and
publishing the result is a third, `POST /v1/projections/rebuild`, which is
editorial because a rebuild makes every adjudication since the last one visible
at once.

`nqfin/api/writes.py` is the second module admitted to the registry-holder
allow-list, and the constraint on it runs the opposite way to the ingestion
package's: it may observe and may not resolve, merge, split or re-resolve
(`tests/invariants/test_write_boundary.py`).

**The API itself still has no UI.** A complete read API visible through Swagger is
not a browser-ready product.


M5.2 has started. The query package is read-only, asserted structurally and
behaviourally by `tests/invariants/test_queries_are_read_only.py` — a family that
wrote would make reading an editorial act at terminal scale.


| Subsystem | Status | Evidence |
| --- | --- | --- |
| Query layer — first-assertion provenance | Implemented | `symbol:nqfin.queries.provenance.first_assertions` |
| Query layer — corroboration and lineage detail | Implemented | `symbol:nqfin.queries.provenance.corroboration_detail` |
| Query layer — relationship families | Implemented | `symbol:nqfin.queries.relationships.relationship_explanation` |
| Query layer — contradictions and supersession | Implemented | `symbol:nqfin.queries.history.claim_revision_chain` |
| Query layer — editorial families | Implemented | `symbol:nqfin.queries.editorial.blocked_projections` |
| Query layer — proposition-scoped claims by entity | Implemented | `symbol:nqfin.queries.claims.proposition_claims_for_entity` |
| Query layer — entity search | Implemented | `symbol:nqfin.queries.search.entity_search` |
| Entity search catalogue | Implemented | `symbol:nqfin.entities.catalogue.search_catalogue` |
| Query layer — claims by source | Implemented | `symbol:nqfin.queries.sources.claims_by_source` |
| Query layer — source publication history | Implemented | `symbol:nqfin.queries.sources.source_profile` |
| Query layer — category-preserving global search | Implemented | `symbol:nqfin.queries.discovery.global_search` |
| Intelligence read API — `/v1/intelligence` | Implemented | `symbol:nqfin.api.routers.intelligence.router` |
| Credential bootstrap | Implemented | `symbol:nqfin.admin.bootstrap.bootstrap_admin` |
| Configured server factory | Implemented | `symbol:nqfin.api.server.create` |
| Administrator recovery | Not started | `symbol:nqfin.admin.recovery` |
| Structured claim ingestion | Implemented | `symbol:nqfin.api.routers.ingestion.router` |
| Transactional API unit of work | Implemented | `symbol:nqfin.persistence.unit_of_work.commit_write` |
| Write idempotency | Implemented | `symbol:nqfin.api.idempotency.IdempotencyStore` |
| Explicit projection rebuild | Implemented | `symbol:nqfin.api.routers.ingestion.rebuild_projection` |
| Unadjudicated mention queue | Implemented | `symbol:nqfin.api.routers.entities.unresolved_mentions` |
| Durable API write persistence | Implemented | `symbol:nqfin.api.persistence.commit_and_apply` |
| Cross-process idempotency | Implemented | `symbol:nqfin.persistence.tables.api_idempotency_table` |
| Incremental per-operation persistence | Implemented | `symbol:nqfin.persistence.repositories.append_claim_revision` |
| Realistic-scale performance baseline | Implemented | `docs/performance/baseline.md` |
| Deterministic benchmark corpus | Implemented | `symbol:nqfin.benchmarks.corpus.build` |
| Production scalability | Not started | `docs/performance/production-capacity.md` |
| Idempotency retention and pruning | Implemented | `symbol:nqfin.persistence.idempotency_pruning.prune_expired` |
| Multi-writer concurrency coverage | Implemented | `tests/integration/test_concurrency_and_pruning.py` |
| Confidence reproducibility metadata | Planned | `symbol:nqfin.domain.confidence.ConfidenceProvenance` |
| Earned source priors | Planned | `symbol:nqfin.reputation.priors` |

## Product layer

| Subsystem | Status | Evidence |
| --- | --- | --- |
| Football Intelligence Explorer | Implemented | `apps/intelligence-explorer/package.json` |
| Explorer discovery surface | Implemented | `apps/intelligence-explorer/src/app/search/page.tsx` |
| Explorer pagination controls | Implemented | `apps/intelligence-explorer/src/components/pagination.tsx` |
| Explorer source pages | Implemented | `apps/intelligence-explorer/src/app/sources/[sourceId]/page.tsx` |
| Provenance explorer | Not started | `symbol:nqfin.terminal.provenance` |
| Editorial workbench | Not started | `symbol:nqfin.terminal.workbench` |
| Browser editorial write UI | Not started | `symbol:nqfin.terminal.editorial` |
| Journalist terminal | Not started | `symbol:nqfin.terminal.app` |
| Customer identity domain | Implemented | `symbol:nqfin.customers.models.CustomerAccount` |
| Membership tiers and capabilities | Implemented | `symbol:nqfin.customers.models.TIER_CAPABILITIES` |
| Rights decision service | Implemented | `symbol:nqfin.customers.rights.decide` |
| Customer signup and verification | Implemented | `symbol:nqfin.api.routers.customers.signup` |
| Customer session authentication | Implemented | `symbol:nqfin.api.routers.customers.current_customer` |
| Password reset | Implemented | `symbol:nqfin.api.routers.customers.confirm_password_reset` |
| CSRF and durable rate limiting | Implemented | `symbol:nqfin.customers.security.check_csrf` |
| Provider entitlement persistence | Implemented | `symbol:nqfin.customers.repositories.append_entitlement` |
| Rights decision HTTP API | Implemented | `symbol:nqfin.api.routers.customers.decide_rights` |
| Provider linking (sandbox, delegated) | Implemented | `symbol:nqfin.customers.providers.begin_authorization` |
| Customer storage schema | Implemented | `symbol:nqfin.customers.tables.customer_accounts_table` |
| Delegated token encryption at rest | Implemented | `symbol:nqfin.customers.providers.TokenVault` |
| Public landing and member portal | Partial | `apps/public-web/package.json` |
| Membership plans and current subscription | Implemented | `symbol:nqfin.customers.memberships.plan_catalogue` |
| Durable membership access requests | Implemented | `symbol:nqfin.customers.repositories.append_access_request` |
| Authorised tier assignment | Implemented | `symbol:nqfin.customers.repositories.assign_tier` |
| Transactional email delivery | Implemented | `symbol:nqfin.customers.delivery.SmtpDelivery` |
| Billing | Not started | `symbol:nqfin.billing.charges` |
| Customer self-service tier activation | Not started | `symbol:nqfin.customers.self_service` |
| Customer-safe intelligence facade | Implemented | `symbol:nqfin.api.routers.customer_intelligence.router` |
| Customer intelligence portal contexts | Implemented | `apps/public-web/e2e/intelligence.spec.ts` |
| Protected-source customer redaction | Implemented | `symbol:nqfin.api.customer_schemas.CustomerOriginRef` |
| Tier-scoped customer intelligence | Implemented | `symbol:nqfin.customers.intelligence_policy.scope_for` |
| Deterministic intelligence E2E corpus | Implemented | `tests/support/seed_intelligence.py` |
| Editorial queues for customers | Not started | `symbol:nqfin.customers.editorial_queue` |
| Protected-source identity for customers | Not started | `symbol:nqfin.customers.protected_identity` |
| Match, fixture and live-event domain | Specified | `symbol:nqfin.matches.domain` |
| Stream entitlement and rights policy | Specified | `symbol:nqfin.rights.entitlements` |
| Live match command centre | Specified | `symbol:nqfin.matches.command_centre` |
| Football intelligence reporting platform | Not started | `symbol:nqfin.reporting.engine` |
| Club portal | Not started | `symbol:nqfin.portals.club` |

## Blocked, not unbuilt

These are not engineering gaps and should not be scheduled as though they were.

| Item | Blocked on |
| --- | --- |
| Live feed connectors | copyright and redistribution determinations — `docs/data-sources.md` |
| Forecast calibration | a frozen backtest corpus; building the harness first produces a scorer with nothing to score |
| Whistleblower infrastructure | independent security review |
| Recording specific diagnoses | data-protection review — ADR-0018; the type is modelled and refuses construction |
