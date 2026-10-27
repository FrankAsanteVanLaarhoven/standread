# NQ-FIN Football Intelligence Explorer

**Internal research preview. Read-only.** Not the journalist terminal, not a
public portal, and not a finished product.

A browser surface over the authenticated `/v1/intelligence` read API. It imports
no backend Python, touches no database, rebuilds no projection and resolves no
identity. Every panel is a rendering of an API response.

## Local run

```bash
# 1. a bootstrapped deployment (see the backend README)
export NQFIN_DATABASE_URL="sqlite+pysqlite:////tmp/nqfin.db"
python -m alembic upgrade head
nqfin admin bootstrap --output json      # prints the key once

# 2. the API
uvicorn nqfin.api.server:create --factory --port 3015

# 3. this app
npm install
NQFIN_API_BASE_URL=http://127.0.0.1:3015 \
NQFIN_API_KEY=<bootstrap-key> \
npm run dev                              # http://localhost:3000
```

Both variables are required. The app fails with an explicit message rather than
starting and rendering empty panels — an unconfigured explorer and a deployment
that genuinely holds nothing must not look the same.

## Authentication

The key is read on the server and never leaves it. Pages are server components;
the browser talks to this app and never to NQ-FIN.

`src/lib/config.ts` and `src/lib/client.ts` both `import "server-only"`, so a
client component pulling either one in fails the build rather than shipping the
credential. `next.config.mjs` declares no `env` passthrough, which would inline
it into the bundle.

Proven by test against the built output: no `nqf_` prefix and no
`NQFIN_API_KEY` appears anywhere in `.next/static`, with an anti-vacuity check
that there were bundles to inspect.

## Implemented panels

| Route | Shows |
| --- | --- |
| `/` | connectivity, queue depths, limitations |
| `/search?q=` | one query, four categories, ranked and bounded separately |
| `/entities/[entityId]` | current and historical relationships, proposition-scoped claims, coverage |
| `/claims/[claimId]` | corroboration lineages, contradictions, revision chain |
| `/relationships/[edgeId]` | the full explanation contract |
| `/sources/[sourceId]` | publication and provenance history, and the claims asserted |
| `/editorial/pending-mentions` | identity decisions awaiting a person |
| `/editorial/blocked-projections` | blocked claims, grouped by who unblocks them |
| `/system/integrity` | coverage, provenance quality, known gaps |

## Finding things

Press <kbd>/</kbd> anywhere to focus the search box. Recent queries are offered
back within the session and live in React state alone — not localStorage, not a
cookie. A search history is a record of what a journalist is working on, and
this preview has no consent flow, no retention policy and no way to clear one.

Results are four labelled categories, never one merged ranking: their scores
measure different things, so a single list would decide which kind of answer
wins for reasons no reader could inspect. Each says how many it matched against
how many it returned.

**Search returns candidates, not identifications.** A row is marked openable
only when the API says so — a prefix or context match is labelled a candidate, a
single-token personal name is labelled as needing corroborating context, and two
entities matching the same form are both labelled ambiguous. That verdict comes
from the API's `auto_selectable`; this app does not recompute it.

## Paging

The API paginates by keyset and the UI exposes it without becoming offset
paging. Next follows the cursor the API returned; Back pops a stack of cursors
already used, carried in the URL so it survives a reload and needs no
JavaScript. Changing the page size clears both, because a cursor names a
boundary at one size and nothing at another. A total is rendered only when the
API returns a real one.

## Not implemented

Watchlists, alerts, saved workspaces, evidence collections, source notebooks,
exportable evidence packs, browser login, and keyboard navigation beyond the
search shortcut and browser defaults. Search matches recorded names, aliases,
provider references and club context — there is no phonetic or fuzzy matching,
by design.

## Coverage limitations, shown in the product

* structured proposition coverage only; claims without a proposition are excluded
* legacy `subject_actor_ids` excluded pending a production census
* no source reputation: the source page shows recorded history and says so
  on the page, and carries no `reliability_prior` — that is a prior rather than
  an earned score, and a reader cannot tell them apart on a page of history
* no confidence reproducibility, no tactical analytics
* no editorial writes; the pending-mentions page deliberately has no buttons

## Threat model

The credential is a **bootstrap administrator key**: read plus credential
management. Anything reaching the browser reaches anyone who opens dev tools, so
the app is built so that nothing does.

Protected sources cannot be reached by name search at all. They are excluded
from the candidate set rather than redacted after matching: the disclosure is
the *match*, and a search that matched then blanked the name would still confirm
to anyone willing to try prefixes that a source by that name exists.

Not addressed here: transport security (run behind TLS), multi-user access (there
is one shared server-side credential), and rate limiting (gateway responsibility,
see `docs/threat-model.md`).

## Dependency advisories

`next` is pinned to an exact patched release. The advisories against 15.1.6 —
which included unauthenticated disclosure of internal server-function endpoints,
middleware authorization bypass, and RCE in the React flight protocol — are
fixed. `vitest` is likewise pinned past an advisory that allows code execution
when its API server is listening; that server is never started here, but a
dev-only exposure is still an exposure on a contributor's machine.

**Two high-severity advisories remain and cannot be cleared on the 15.x line.**
`postcss` and `sharp` reach us only as transitive dependencies of `next`, and
npm's remedy for both is `next@16`, a breaking major. Both are build-time:
`postcss` processes CSS during `next build`, and `sharp` backs image
optimisation, which this app does not use — it renders no images. Neither sits
in the path of a request served to a browser.

That is a reason to schedule the major upgrade deliberately rather than a reason
to treat it as done. Run `npm audit` before any external deployment and decide
with current information; do not read this paragraph as a standing clearance.
