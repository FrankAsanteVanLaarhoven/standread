# ADR-0003 — Independence is computed over derivation *and* source ancestry

**Status:** Accepted · **Date:** 2026-08-03

## Context

Every credibility claim NQ-FIN makes reduces to one question: **are these two
reports actually two reports?**

Aggregation platforms answer by counting bylines. That is why a single briefing
reproduced by six outlets reads as overwhelming confirmation, and why a
well-placed false story propagates faster than it can be corrected. Circular
reporting is not an edge case in football transfer coverage; it is the dominant
failure mode.

## Decision

Two pieces of evidence corroborate each other only when their **origin sets are
disjoint**. An origin set is computed by walking the `derived_from` closure of
the evidence and resolving each contributing source through its relay chain to a
root key.

Specific rules:

1. A source with a `root_source_id` resolves to the head of that chain.
2. A source with an `organisation_id` and no relay parent resolves to
   `org:<id>` — colleagues at one outlet are one origin.
3. An **aggregator** contributes no origin of its own. It resolves to whatever
   it republished. A non-aggregator that derives from something *does* add its
   own origin: a reporter who advances a story contributes knowledge, a wire desk
   that reprints it does not.
4. Evidence whose derivation points outside the known graph contributes an opaque
   `unknown-evidence:<id>` key, which can never match anything else. Two reports
   each citing an unrecorded source do not confirm each other.

`INDEPENDENTLY_CORROBORATED` requires at least **two** independent origins.

## Consequences

This is stricter than reality sometimes warrants. Two genuinely independent
investigations inside one large newsroom will be counted once, and corroboration
will occasionally be under-credited.

That error direction is chosen deliberately: **under-crediting corroboration
produces a cautious status; over-crediting it produces a false confirmation.**
The first costs a delayed publication, the second costs the platform's reason to
exist.

The rules depend entirely on ingestion recording `derived_from` and
`organisation_id` honestly. An ingestion adapter that drops derivation links
silently converts circular reporting into apparent corroboration — which makes
adapter correctness a **credibility** concern, not a data-quality one, and it
should be reviewed on that basis.

## Verification

`tests/unit/test_independence.py` is the file that must not be weakened. It
covers the four-outlets-one-wire case, diamond derivations, relay chains,
same-organisation collusion, unresolvable ancestry, and property tests asserting
that shared origins always collapse to one regardless of volume.
