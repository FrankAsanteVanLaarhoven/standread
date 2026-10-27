# ADR-0007 — Service keys for machines, OIDC for people

**Status:** Accepted · **Date:** 2026-08-03

## Context

M0 had no identity layer and was deployable only behind a trusted gateway. The
threat model called that a hard prerequisite before the system holds real
evidence. Two populations need access and they have nothing in common:

* **Machines** — ingestion adapters, scheduled jobs, internal services. Long
  running, unattended, credentials living in config and CI secrets.
* **People** — journalists and editors, who already exist in the newsroom's
  identity provider and whose access must end everywhere at once when they
  leave.

## Decision

Both, with the credential type chosen by *shape* rather than by a header the
caller controls. A bearer value beginning `nqf_` is a service key; anything else
is treated as a JWT. Letting a caller declare its own credential type is an
invitation to confuse the two.

### Service keys

Format `nqf_<key_id>.<secret>`, 256 bits of entropy in the secret.

* The `nqf_` prefix makes keys recognisable to **secret scanners**, which is how
  leaked credentials are actually caught in practice.
* `key_id` is a public handle, so verification is one indexed read rather than a
  scan over every stored key. It appears in the audit log, so a specific
  credential can be traced and revoked without storing its secret.
* Secrets are hashed with a **single SHA-256**, not a slow KDF. Password KDFs
  exist because passwords are low-entropy and guessable; a 256-bit random secret
  is not, and running Argon2 on every API call would be a self-inflicted denial
  of service. This is the same reasoning behind GitHub's and Stripe's token
  designs.
* Comparison is constant-time, and an unknown `key_id` is compared against a
  dummy hash so a miss costs the same as a wrong secret.
* "Unknown key" and "wrong secret" return an identical message. Distinguishing
  them tells an attacker which half of a guess was right.

### OIDC

* **Asymmetric algorithms only.** Permitting HS256 alongside RS256 is the
  classic JWT vulnerability: an attacker signs a token with the *public* key as
  an HMAC secret, and a verifier that trusts the header's `alg` accepts it. The
  algorithm list is closed and the header is never consulted for that decision.
  There is a test that hand-crafts this exact forgery and asserts rejection.
* `exp`, `iat`, `sub`, `iss` and `aud` are all required. A JWT without `exp` is
  a permanent credential.
* The actor id is issuer-scoped (`oidc:<issuer>#<sub>`), so two providers cannot
  collide on a bare subject like `1234`.
* Unrecognised roles in a token are **ignored, not rejected**. An IdP carrying
  roles for several applications should not fail authentication here. Ignoring
  is safe: an unknown role grants no scopes, so the failure mode is a principal
  with fewer permissions than expected, never more.

## Consequences

Two authentication paths mean two sets of failure modes and two things to test.
Accepted, because the alternative — issuing NQ-FIN passwords to journalists — is
an application-local credential store that quietly outlives an offboarding.

OIDC is optional in configuration. A deployment serving only machine callers has
no identity provider, and in that configuration a JWT is simply not a valid
credential rather than a half-checked one.

Key rotation is manual in M1: issue, deploy, revoke. Automatic rotation and
short-lived derived credentials are M2.
