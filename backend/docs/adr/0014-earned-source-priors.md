# ADR-0014 — Earned source priors, and the feedback loop that must not close

**Status:** Proposed (M5.3) · **Date:** 2026-08-03

## Context

Every source in the graph sits at `reliability_prior = 0.5`, meaning unrated,
permanently. Adapters are forbidden from inventing a prior (ADR-0009) and
nothing ever earns one. The consequence is concrete: "claims from a Tier A
journalist" is unanswerable, because nothing makes a journalist Tier A.

The graph already records what is needed — which claims a source originated, and
how those claims were later adjudicated. This ADR is about computing a prior
from that history without creating four failure modes that are each worse than
the neutral 0.5 we have now.

## Failure mode 1: the feedback loop

**This is the one that matters most, and it is the one most easily built by
accident.**

Source prior feeds confidence. Confidence is displayed alongside status. If
adjudication were influenced by confidence, then a source rated highly would see
its claims confirmed more readily, which would raise its rating further. A
reputation system that scores its own inputs converges on its initial conditions
and calls the result evidence.

**The loop is already broken structurally, and must stay broken.** `CONFIRMED_FACT`
requires documentary support — primary document, official announcement,
registration record, or licensed feed record (ADR-0002). None of those gates
consults confidence or source priors. Adjudication is therefore independent of
reputation by construction.

Two requirements follow:

1. **Only documentary adjudications count toward a prior.** A claim that reached
   `INDEPENDENTLY_CORROBORATED` is not evidence about a source's accuracy,
   because corroboration is partly a function of who else was believed.
2. **A test must assert the independence.** Recomputing all priors, then
   re-adjudicating the corpus, must produce identical adjudications. If it does
   not, the loop has closed somewhere and the scores are self-fulfilling.

## Failure mode 2: reputation laundering

An aggregator republishing confirmed claims accumulates a perfect record without
ever knowing anything. Left unhandled, the highest-rated sources on the platform
would be the ones contributing least.

**Only claims where the source is an *origin* count**, resolved through the same
derivation closure as ADR-0003. Republication earns nothing. This is why source
scoring could not have been built before M2.

## Failure mode 3: small samples

A source with two confirmed claims and no failures is not a perfect source. A
raw success ratio hands it 1.0 and the terminal presents it above a
correspondent with a decade of record.

**Shrinkage toward the neutral prior**, Beta-Binomial with a pseudo-count, and
report a credible interval alongside the point estimate. Any *gating* decision —
tier membership, ranking, "trusted source" filters — uses the **lower bound of
the interval**, never the point estimate. A source with a wide interval sits
where its evidence puts it, which is near neutral.

Context-specific priors make this worse before better: slicing by competition and
club fragments already-thin data. The structure is therefore **hierarchical** —
club-specific shrinks toward transfer-specific, which shrinks toward global,
which shrinks toward neutral. A prior for a source with three Everton claims is
mostly that source's global record, which is the honest answer.

## Failure mode 4: unresolved claims

Most transfer rumours never resolve. If unresolved claims are ignored, the
cheapest strategy is to publish vague, unfalsifiable claims and be scored only
on the ones that happen to land.

Treatment, in order of confidence in the judgement:

* **Confirmed** — positive evidence, weighted by claim specificity.
* **Falsified or retracted** — negative evidence, weighted more heavily than a
  confirmation. Being wrong in public is more informative than being right.
* **Unresolved past a horizon** — weak negative for *specific* claims (a named
  fee, a named date, a stated medical), neutral for general ones. A specific
  claim that never confirmed is mild evidence against; a vague one is evidence
  about nothing.

The horizon and the specificity classifier are both judgement calls that should
be explicit constants with an owner, not thresholds buried in a scorer.

## Shape of the output

```
global_prior, transfer_prior, injury_prior,
club_specific_prior, competition_specific_prior,
sample_size, credible_interval, model_version, calculated_at
```

Each is a pure function of `(immutable graph history, model_version)`.
Recomputing at any time from the same history yields the same numbers, which is
what makes a published score defensible a year later.

## Explicit non-goal: protected sources are never scored

**A confidential source must not receive a reputation score.** A score plus its
sample size, its topic distribution and its calculation timestamps is a
re-identification vector: it narrows a protected identity to whoever was in a
position to know those specific things at those specific times.

This is not in the approved M5 scope document and it should be. Sources flagged
`protected` are excluded from scoring entirely, and the exclusion is asserted in
a test, alongside the redaction tests in `tests/integration/test_authz.py`.
`docs/threat-model.md` gains a line.

## Consequences

Most sources will stay near neutral for a long time, because most sources will
not have enough documentary adjudications. That is the system working: a prior
that moves quickly is a prior driven by noise.

The scorer needs a frozen adjudicated corpus to be validated against, and corpus
selection is where bias enters — selecting on claims that resolved overweights
resolvable claims. The corpus definition is a deliverable in its own right and is
tracked as a blocker rather than assumed away.
