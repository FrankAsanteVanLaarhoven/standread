# ADR-0006 — Two status vocabularies, projected one way

**Status:** Accepted · **Date:** 2026-08-03

## Context

Two status vocabularies were specified for this platform at different times: a
nine-value editorial ladder (`CONFIRMED_FACT` … `UNRESOLVED`) and an eight-value
reader-facing set (`Signal`, `Corroborated`, `Official`, `Data-confirmed`,
`Disputed`, `False/misleading`, `Retracted`, `Forecast`).

They are not the same set, and collapsing them into one enum loses information
in both directions.

## Decision

The nine-value ladder is canonical internally. The reader-facing set is a
**one-way projection** over it, computed in `domain/public_status.py`, and no
code path reconstructs an internal status from a public one.

The projection is not a lookup table because two public labels are not ladder
positions at all:

**`OFFICIAL` vs `DATA_CONFIRMED`** are both projections of `CONFIRMED_FACT`. They
differ in *provenance*, not confidence: the party itself announced it, versus a
contracted provider recorded it — typically with a lag. Readers care about that
difference and the ladder does not encode it, so the projection reads the
evidence kinds.

**`RETRACTED`** is not an internal status. It is the condition of a claim whose
support has been withdrawn, which can co-occur with almost any ladder position.
It is therefore checked *before* the ladder is consulted; otherwise a withdrawn
story keeps its old badge until someone reruns the state machine.

## Consequences

The projection is lossy by design. `SINGLE_SOURCE_REPORT`, `INFORMED_INFERENCE`
and `UNRESOLVED` all read as `SIGNAL` — externally they are the same statement:
*we have heard something and have not stood it up.*

`DIRECT_SOURCE_STATEMENT` is the awkward case. A club or player saying it
themselves reads as `OFFICIAL`; a direct but unofficial statement (an agent
briefing on the record) reads as `CORROBORATED`, which slightly overstates it —
there is no public label for "one very good source". Accepted for now; a
`SOURCED` public label is the obvious fix if it proves misleading in practice.

`ESTABLISHED_PUBLIC_STATUSES` names the two labels under which a claim may
present as settled. A property test asserts nothing below `CONFIRMED_FACT`
reaches them, except a direct official announcement.
