# M6 — Football Intelligence Explorer

**Status:** Implemented as an internal read-only research preview · **Date:** 2026-08-04

## What this is

The first browser-visible NQ-FIN surface. It consumes only the published
`/v1/intelligence` API and exists to make the read model demonstrable, not to be
a product.

## Why a preview rather than the terminal

Four M5.2 families landed only in Increment A, and the editorial half of the read
model — pending mentions, blocked projections — is what separates a terminal from
a news site. Building the full journalist terminal before those existed would
have produced a surface that answered *what is asserted* and could not answer
*what cannot be published yet*.

## The design constraint that shaped it

Every panel renders coverage, warnings, clocks and lineage counts. That is not
decoration: the backend spends most of its invariants ensuring a partial answer
cannot be read as a complete one, and a UI that dropped those fields would undo
that work at the last step.

Two specifics:

**Lineage counts are shown separately.** *Reported origins* and *independently
checkable origins* appear as distinct numbers, with a warning when the second is
zero. Collapsing them into one figure would present an inaccessible citation as
corroboration (ADR-0021).

**Empty states use open-world language.** The API returns no confirmed negative
propositions, so no panel says "this player has no agent". A test scans the
source for closed-world phrasing and fails on it.

## Verified

Against a real deployment: `nqfin admin bootstrap` issued a credential, the API
served from that store on 3015, and the explorer served all seven routes on 3000
with the key absent from every rendered page and from the client bundle.

## Not built

Search, watchlists, alerts, saved workspaces, keyboard navigation, pagination
controls, entity lookup by name. Editorial writes are excluded by design rather
than by omission — adjudicating a mention is an attributable act with its own
authorisation, and a button here would route around both.
