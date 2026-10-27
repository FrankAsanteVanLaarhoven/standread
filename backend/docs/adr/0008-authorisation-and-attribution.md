# ADR-0008 — Authorisation graded by consequence, not by HTTP verb

**Status:** Accepted · **Date:** 2026-08-03

## Context

The obvious authorisation model is read versus write. It is wrong here.
"Attach a report to a claim" and "declare that claim a confirmed fact" are both
writes, but the first is routine unattended ingestion and the second is an
editorial decision the organisation has to stand behind in public and possibly
in court.

## Decision

Four scopes on a consequence gradient, and policy expressed in scopes rather
than roles so adding a role can never quietly widen an existing endpoint.

| Scope | Permits |
| --- | --- |
| `read` | Anything readable |
| `assert` | Create sources, evidence, claims; attach evidence |
| `transition` | Move a claim between low-consequence statuses |
| `editor` | Confirm a fact, declare one false, record a retraction, re-examine a corrected dependency |
| `admin` | Issue and revoke credentials; read the audit log |

The property the split exists for: **an ingestion adapter can pour evidence into
the graph all day and can never confirm anything.** A leaked ingestion
credential creates noise, not manufactured facts. Asserted end to end over HTTP.

Three deliberate choices in that table:

**Retraction is editorial.** It removes support from every claim the evidence
touches, which can silently collapse a published story.

**Re-examination is editorial.** It is the only escape from correction
propagation (ADR-0005). If ingestion could clear a corrected premise, the
propagation mechanism would be defeated by the component least able to judge
whether the premise still holds.

**Admin is not editorial authority.** An administrator can grant themselves
`editor`, and that grant is auditable. What they must not have is silent
editorial power. Conversely, reading the audit log requires `admin` rather than
`editor`: the people who act in the system should not be the only people who can
read what was done in it.

## Attribution

Every write is attributed twice, because the two records answer different
questions:

* **On the node.** `Assertion.asserted_by` carries the actor. "Who attached this
  evidence" is a provenance question and belongs in the graph.
* **In the audit log.** Actor, credential id, operation, subject, outcome, and
  time. "Who operated the system" is a security question.

The audit log records **denied attempts as well as permitted ones**. A log
containing only successes cannot answer the question that matters after an
incident: what did the compromised credential try to do before it was stopped.

Credential id is stored alongside actor id so a *specific* key can be traced and
revoked, rather than only the identity behind it.

## Consequences

Status-graded authorisation cannot live entirely in a route dependency, because
the required scope depends on the request body. Transitions are authorised in
two stages: the base `transition` requirement in the dependency, and the
editorial requirement inside the handler once the target is known. A caller
lacking `transition` is refused before reaching the handler at all — denied
earlier is denied better, and the refusal names the base scope rather than the
editorial one.

Both the key store and the audit log are insert-only, matching the provenance
schema. Revocation is a row in `api_key_revocations` rather than a column update
on `api_keys`, so a credential cannot be quietly un-revoked and the timing of a
revocation survives as evidence.

Four-eyes approval on confirmation was considered and deferred. It is the
control a serious newsroom eventually wants, but it requires a pending-approval
state in the graph, which is a domain change rather than an authorisation one.
