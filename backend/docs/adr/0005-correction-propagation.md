# ADR-0005 — A corrected premise drives dependents to UNRESOLVED

**Status:** Accepted · **Date:** 2026-08-03

## Context

The failure this exists to prevent is ordinary and near-universal: a publisher
corrects a story and leaves the follow-ups, the timeline entry, and the
confidence score still standing on the retracted premise. The correction is
technically published; the false picture stays up.

## Decision

When a claim is superseded, every claim that was reasoned from it is re-tested
against the gate for **its own current status**. If it no longer passes, it is
driven to `UNRESOLVED` — not to a lower rung on the ladder, because we do not
know which rung is correct until a human looks.

Propagation runs to a **fixpoint**, not a single pass. Downgrading a claim
supersedes it, which makes *its* dependents suspect in turn. A claim deep in a
chain may look sound on the first sweep and only become unsupported once its own
premise has fallen.

### Dependents are not auto-repointed

This was implemented the wrong way first and the bug is worth recording. The
initial version repointed a dependent at the corrected claim's successor during
supersession. That silently *healed* the dependency: by the time propagation ran,
nothing looked suspect, and propagation reported zero impacts on a graph full of
claims resting on corrected premises.

A dependency is on **a specific revision of a specific claim**. When that
revision is corrected, everything built on it stays suspect until a human looks.
Re-attachment is an explicit editorial act (`reexamine_dependency`), recorded in
its own insert-only table, and the stale link remains in the edge log forever.

## Consequences

Propagation is blunt and will over-flatten. A claim that happened to hold
independently of its corrected premise still drops to `UNRESOLVED` if its gate
fails, and someone must re-examine it to restore it. That is the intended
trade: an editor's time is cheaper than a live false claim.

`find_stale_dependencies` returns the set of active claims still standing on a
superseded premise. Its post-condition after propagation is empty, asserted as a
graph invariant in the test suite and safe to run as a periodic production check.

The KPI "corrections propagate in minutes" is measured by `CorrectionReport`,
which carries the impacted set and wall-clock duration. The KPI is meaningful
only because the stronger invariant above holds.
