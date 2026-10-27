# ADR-0004 — Confidence is a product of named factors, not a learned model

**Status:** Accepted · **Date:** 2026-08-03

## Context

A confidence score attached to a football claim will eventually be quoted back at
NavaQuant — by a club's lawyer, by a rival outlet, or by a reader asking why a
number moved overnight. A learned model would very likely be more accurate on
average. It would also be indefensible in exactly those conversations.

## Decision

The score is a base value determined by truth status, multiplied by five named,
bounded factors, each carrying a human-readable explanation:

| Factor | Range | Reads |
| --- | --- | --- |
| `source_quality` | 0.70–1.15 | mean reliability prior of the two strongest supporting sources |
| `independence` | 1.00–1.25 | independent origins after collapsing shared roots |
| `recency` | 0.70–1.00 | exponential decay, 21-day half-life, floored |
| `contradiction` | 0.50–1.00 | active refuting items |
| `dependency` | 0.60 or 1.00 | rests on a superseded claim, unre-examined |

`ConfidenceBreakdown.explain()` returns the full arithmetic, and a test asserts
the explanation reconstructs the score exactly.

`now` is a required argument, never a default. Scoring is a pure function of its
inputs; identical inputs always produce identical output.

## Two constants worth arguing about

**The score is clamped to [0.01, 0.99].** Certainty is not a state this system
can reach from evidence, and reserving the endpoints keeps that visible in the
output rather than buried in a policy document.

**Recency is floored at 0.70.** Age reduces *currency*, not *truth*. A confirmed
transfer from three seasons ago is not 5% likely to have happened. Unbounded
decay is the standard mistake in feed-ranking systems borrowed into evidence
systems, where it is simply wrong.

## Consequences

The specific constants are not the contract; the four properties are — bounded,
explainable, deterministic, and monotone in the expected directions. Tests assert
those properties, so the constants can be retuned against real outcomes without
rewriting the suite.

A learned scorer may later be introduced as an **advisory** signal presented
alongside this one, never as a replacement for it. If the two disagree, that
disagreement is editorially interesting and should be surfaced rather than
resolved silently.
