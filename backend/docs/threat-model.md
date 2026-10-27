# Threat model — M0 scope

**Status:** M0 · **Date:** 2026-08-03

This document states plainly what the M0 core does and does not protect, because
the gap between "we have a `protected` flag" and "we protect sources" is where
people get hurt.

## What M0 protects

**Accidental disclosure through the API.** Sources marked `protected` are
redacted at the serialisation boundary in `api/schemas.py`: display name replaced,
organisation and relay parent nulled. Organisation is redacted too, because
naming the outlet of a protected source in a small newsroom identifies the
person. Enforced in `SourceOut.from_domain`, the single serialisation path, and
asserted by API tests.

**Silent history rewriting.** The append-only graph (ADR-0001) means a claim's
history cannot be altered after the fact by anyone using the domain API, and the
storage schema has no UPDATE path to reach for instead.

**False confirmation through circular reporting.** ADR-0003. This is a
credibility control, but it is also an *integrity* control: an adversary seeding
one story into several outlets cannot manufacture `INDEPENDENTLY_CORROBORATED`.

**Stale claims surviving a correction.** ADR-0005, with `find_stale_dependencies`
available as a periodic production check.

**Unauthenticated and unattributed writes.** Added in M1 (ADR-0007, ADR-0008).
Every write requires a credential and is attributed to an actor both on the node
and in an insert-only audit log that records denied attempts as well as
permitted ones. Authorisation is graded by consequence, so a leaked ingestion
credential can create noise but cannot confirm a fact, record a retraction, or
clear a corrected premise.

## What M0 does NOT protect — read this before using it

**This is not a confidential source intake system.** There is no anonymous
submission channel, no metadata stripping, no Tor-facing service, no
compartmented storage, and no operational security programme. The `protected`
flag reduces *accidental* disclosure by a careless API consumer. It does not
defend against:

- an attacker with database access, where `display_name` sits in plaintext
- an attacker with application-server access
- correlation attacks — a protected source's `reliability_prior`, creation
  timestamp, and the evidence attributed to it are all still exposed, and in a
  small pool that combination can identify a person
- legal compulsion; nothing here is designed to make disclosure impossible
- traffic analysis against whoever submits the evidence

**Anonymous submission is a separate programme**, separately deployed,
separately audited, on its own infrastructure, with its own threat model and an
external review before it touches real submissions. It is out of M0 scope on
purpose. Building it casually is worse than not building it, because a channel
that *looks* safe attracts submissions a plain email would not.

**No rate limiting, quotas, or abuse controls.** A valid credential can issue
unbounded requests. Deploy behind a gateway that enforces limits.

**No encryption at rest.** A deployment requirement, not currently enforced by
this codebase.

## Residual risks accepted for M0

| Risk | Why accepted | Mitigation before production |
| --- | --- | --- |
| Protected source identity in plaintext at rest | M0 handles no real confidential sources | Field-level encryption, restricted DB roles |
| No rate limiting | Gateway responsibility | Per-credential quotas |
| Manual key rotation | Small credential population in M1 | Automatic rotation, short-lived derived credentials |
| Audit log readable by any admin | Small admin population | Separate audit-reader role, log shipping to append-only external storage |
| Correlation attack on protected sources | Pool is synthetic in M0 | Suppress timestamps and priors from public projections |
| Ingestion adapters could drop derivation links | No live adapters ship in M0 | Adapter conformance suite; treat as credibility-critical review |

## Reporting

Security concerns should not be filed as public issues. Contact the maintainer
directly.
