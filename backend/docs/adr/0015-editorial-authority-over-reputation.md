# ADR-0015 — Computed reputation is advisory; editors remain accountable

**Status:** Proposed (M5.3) · **Date:** 2026-08-03

## Context

Once source priors are computed rather than fixed, a number produced by a script
starts influencing what a newsroom publishes and how confident it appears. That
number will eventually be wrong about a working journalist, and someone will
have to answer for it.

The question this ADR settles is whether a computed score is a *decision* or an
*input*.

## Decision

**Computed scores are advisory. The prior in force is either the computed value
or a recorded editorial override.**

Overrides follow the pattern already established for entity merges (ADR-0010):
attributed to an actor, carrying a written reason, insert-only, and reversible.
An override is a claim about a source made by a person, and it is held to the
same standard as any other claim: evidenced and attributable.

A newsroom that cannot say "we do not agree with that number, here is why, here
is who decided" does not control its own editorial output. An override mechanism
is not a weakening of the model — it is what makes deploying the model
acceptable at all.

## Historical confidence must remain reproducible

This is the non-obvious consequence and it is easy to get wrong.

Confidence is computed at read time from the prior currently in force. The
moment priors start moving, **yesterday's published confidence figure can no
longer be reproduced** — a claim published at 0.72 recomputes today at 0.64, and
nothing explains the difference. For a platform whose product is defensibility,
that is a serious regression introduced by an apparent improvement.

Therefore: every `ConfidenceBreakdown` records the `model_version` and the
`calculated_at` of each prior that fed it. An `as_of` query (ADR-0013)
recomputes using the priors in force at that time, and reproduces the published
number exactly.

Without this, M5.3 quietly breaks a guarantee M0 established.

## Bounds on automatic movement

* A computed prior never changes a claim's **status**. Status transitions are
  gated on evidence kind and independence, never on confidence (ADR-0002), and
  that separation must survive this milestone. A test should assert that
  recomputing every prior changes no claim's status.
* A prior change that would move a published claim's confidence by more than a
  defined threshold is **surfaced for review** rather than applied silently. The
  threshold is an explicit constant, not a magic number.
* Scores are recomputed on a schedule, not per request. A confidence figure that
  drifts between two page loads is not defensible and reads as instability.

## Explicit non-goals, and why

The approved scope rules out public journalist leaderboards and commercial
source rankings. Both are correct and the reasons are worth recording, because
they will be proposed again as a growth feature.

**A public ranking of named journalists by reliability is a published claim about
a person's professional competence.** It carries the same exposure as any other
claim the platform makes, with none of the evidential process — nobody adjudicates
a ranking. It is also immediately gameable: the moment ranking is public,
sources optimise for the metric rather than for being right.

**Internal use is different in kind.** A newsroom weighting its own confidence by
its own audited experience of a source is ordinary editorial judgement, made
explicit and reviewable. Publishing that judgement as a scoreboard is not.

## Consequences

The override log becomes an editorially sensitive artefact: it records
individuals' judgements about named journalists. It should be readable under
`admin` scope only, and should be considered in any future data-subject access
request, since it contains opinions about identifiable people.

Two prior values now exist for every source — computed and effective. Every
surface must be explicit about which it is showing, and "effective" is the one
that fed any published number.
