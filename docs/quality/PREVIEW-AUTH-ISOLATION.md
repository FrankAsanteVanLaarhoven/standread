# Preview authentication isolation — Gate A

Date: 27 October 2026. Base: `a677b55810769fe88fab84dc279246a8b32a834a`.
Scope: local source implementation and synthetic integration verification only.
The branch is the isolated local PR branch `codex/standread-m1-core`. No push,
hosted variable change, hosted database provisioning, deployment, merge or M1.2
work is authorized by this increment. A push would automatically trigger Vercel,
so the final commit is deliberately local-only.

## Configuration before and after

| Area | Before | After |
| --- | --- | --- |
| Environment | Public app-env flag could override production classification. | Hosted selection uses `VERCEL_ENV`; missing/unknown hosted scope fails closed. Public app flags do not select auth policy. |
| Preview origin | Production URL preferred over deployment URL. | Exact HTTPS deployment origin from `VERCEL_URL`; conflicting override or production origin rejects. |
| Trusted origins | Production and deployment origins included together; development wildcards. | Only selected canonical origin; no automatic aliases, wildcards or proxy-header discovery. |
| Preview database | Generic `DATABASE_URL`. | Required `PREVIEW_DATABASE_URL`; generic Production credentials cause rejection. |
| Preview signing/encryption | SDK could consult ambient generic credentials. | Required `PREVIEW_BETTER_AUTH_SECRET` and an explicit Preview-only SDK versioned key list. |
| Rotation | Implicit SDK parsing could override explicit single-secret selection and echo malformed input. | Preview rejects generic rotation/auth keys; Production rotation is parsed with redacted failures and explicitly supplied. |
| Cookies | SDK defaults with development iframe exception. | Host-only; Preview prefix; Secure/HttpOnly/SameSite=Lax; Production cookie name/lifetime retained. |
| TLS | Connection string interpreted without application validation. | Certificate verification required for hosted connections; no query-based host/user/TLS override; optional environment-specific CA. |
| OAuth | No providers configured. | Explicit empty provider configuration; no new provider or callback registration. |
| Readiness | Secret presence alone. | Hosted database and appropriate secret required before constructing auth/pool. |

`resolveAuthEnvironment` validates configuration only. `createStandreadAuth` still
constructs the existing Better Auth 1.6.26 instance; no parallel authentication
implementation, backend identity authority or table migration is introduced.
The small factory extraction lets app and integration tests exercise the same
construction, instead of duplicating security options in a test-only server.

Required Preview variables are `PREVIEW_DATABASE_URL` and
`PREVIEW_BETTER_AUTH_SECRET`, with optional `PREVIEW_DATABASE_CA_CERT`. Generic
`DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_SECRETS` and `AUTH_SECRET` must
not be inherited into Preview. `BETTER_AUTH_URL`, when provided in Preview, must
equal the verified deployment origin. Production retains its own `DATABASE_URL`,
`BETTER_AUTH_SECRET`, optional `BETTER_AUTH_SECRETS`, `DATABASE_CA_CERT` and an
explicit HTTPS `BETTER_AUTH_URL`. No actual hosted values were accessed or changed.

The resolver strips permitted `sslmode=verify-full` from the URL before supplying
the separate verified TLS options, avoiding pg connection-string replacement of
an explicit CA/TLS policy. All other connection-string parameters are rejected.
Database/credential names alone do not establish physical infrastructure isolation;
provider resource IDs, grants, endpoint aliases and effective deployed scopes
remain mandatory Gate B/C checks.

## Independent findings and resolution

A separate read-only reviewer found a real bypass: the installed SDK prefers
`BETTER_AUTH_SECRETS` over `secret`, and its malformed-input exception could echo
that value. Preview now rejects inherited rotation keys, and its explicit SDK
key list prevents a later ambient value from overriding the selected Preview key.
The factory also rejects ambient rotation input absent from its validated config.
Malformed Production rotation errors contain no input value.

The reviewer also requested real hostname-verification evidence and preservation
of existing Production legacy-key semantics. Both were added. New Preview keys
must have at least 32 characters. Existing short Production keys remain accepted
with the SDK's original warnings; this change does not silently rotate keys or
invalidate those sessions. Rotation order, legacy fallback bytes and historical
previous keys retain the installed SDK's behavior. Future newly provisioned keys
must be cryptographically secure; legacy acceptance is compatibility, not a claim
that weak keys are suitable for provisioning.

Final independent source recommendation: **Gate A PASS, no remaining blocking
source findings**, contingent on refreshing the final integration evidence after
the short-legacy-key case. That refresh is recorded in `auth-isolation/results.json`.
This is an independent agent review, not a GitHub approval or hosted authorization.

## Actual verification

Commands:

```sh
pnpm test
pnpm run typecheck
pnpm run lint
pnpm run test:auth:mutations
pnpm run test:simulation:mutations
pnpm run build:auth:fixture
pnpm run test:auth:integration
git diff --check
```

- Full unit suite: **230 passed, zero failed/skipped** (216 existing + 14 auth tests).
- Auth mutations: **17/17 killed**. They deliberately reintroduce missing-key
  acceptance, generic credential fallback, Production origin/trust inheritance,
  insecure cookie flags/domain/prefix, shared or ambient SDK keys, OAuth, TLS/host
  verification bypasses, connection-string TLS downgrade, and credential logging.
- Existing deterministic-core mutations: **4/4 killed**; `lib/league` is unchanged
  against the base SHA.
- TypeScript and lint pass. New auth helpers/tests use the recommended TypeScript
  lint rules. Next still skips its own type validation, so the separate typecheck
  is required and was run.
- Cold local production build passes in Webpack mode, with sanitized public
  compilation fixtures and an initially absent `.next`. No test build output is
  deployed. Default Turbopack is not newly certified in this local environment.
- `auth-isolation/build-artifact.json`: no public `.map` files and no compilation
  fixture secret in client JS. All static scripts total 2,739,053 bytes across
  60 files; this is artifact size, not initial transfer or an accepted route budget.

The integration runner creates a private, ephemeral, loopback-only PostgreSQL
cluster. It uses two separate databases, different restricted roles, synthetic
accounts, and a locally generated test CA/server certificate. It applies schema
only inside that fixture cluster. Runtime roles have no cross-database CONNECT
permission. The fixture server, pools, child app and temporary certificate/data
directory are stopped/removed at the end. No hosted database or real credentials
are needed. Tests require local PostgreSQL binaries, OpenSSL and Playwright Chromium;
missing tooling is a blocking failure, never a skipped pass.

Actual handler/TLS checks prove:

- Both scopes use their intended database/role over authorized TLS.
- An untrusted CA and a trusted CA with wrong SAN both fail real handshakes.
- The Preview role cannot connect to the Production **fixture** database.
- The same synthetic email can register independently in both scopes.
- Issued cookies have the required flags, separate prefixes and no Domain.
- Sessions fail in both cross-environment directions, even with forced cookie-name
  substitution, while each own session remains valid.
- Wrong-environment Origin/callback URLs are rejected; spoofed proxy headers cannot
  change the configured auth origin; OAuth does not redirect to a provider.
- The exact pre-change committed Production configuration issues sessions that
  remain valid with the new configuration: ordinary keys, short historical keys,
  and versioned rotation configuration are all exercised against real PostgreSQL.
- Error responses and captured SDK error/warning logs do not contain fixture
  credentials, database URLs or signing keys.

The final structured integration report records **22 PASS checks**, including
the completed browser runs; no integration check is skipped. Four SDK warnings
are expected from the deliberately short legacy-key compatibility fixtures, and
five SDK errors are expected from invalid-origin/callback/provider tests. Their
contents are checked for credential disclosure before only counts are recorded.

Chromium additionally drives the actual built Next app configured as Preview,
with fixture-only DNS mapping for its database and a local transport relay for
reserved HTTPS `.example.test` origins. It tests pending/disabled sign-in,
invalid-password recovery, keyboard sign-in, authenticated account rendering,
logout, protected-route denial, and cookie isolation in both browser directions
at **390, 768 and 1280 px**. The relay does not contact an external Preview or
Production website. Because route interception does not follow redirected URLs,
the actual server's logged-out 307 is asserted directly and the browser then loads
its destination; real hosted redirect transport remains a Gate C test.

Six screenshots were captured. Sign-in/account screenshots at mobile and desktop
were visually inspected. The sign-in button now retains its accessible name and
busy state while displaying the spinner; no styling or account/plan logic changed.
Browser page exceptions and horizontal overflow are zero in the completed runs.
Expected incorrect-password 401s and the existing local Vercel analytics 404 are
recorded. No unexplained browser error is suppressed.

## Failures encountered, not counted as passes

- Initial context assertion assumed SDK trusted-origin deduplication; the SDK
  duplicates its own base origin. The assertion now compares unique origins.
- The initial legacy harness evaluated a TS assertion as JS; it now strips types
  from the exact pinned baseline before injecting only synthetic dependencies.
- The original loading button lost its accessible name when showing a spinner;
  the small ARIA correction above makes the actual pending state testable.
- Initial football API stubs lacked the app's Envelope contract and caused a
  client exception. The fixture now returns explicitly synthetic valid envelopes.
- Following a logged-out redirect through reserved-host interception caused DNS
  failure. Real redirect status/location and its destination are now tested
  separately, with the transport limitation disclosed above.
- Independent review's rotation override/redaction finding and missing hostname
  test were genuine security/evidence gaps; they are resolved, not waived.
- Earlier versions tightened Production legacy-key length unnecessarily. This
  was corrected, and real old-session compatibility is now explicitly tested.
- SDK warnings for intentionally short **public legacy fixtures**, Node module/type
  stripping warnings and the local analytics 404 are classified environment/test
  output. No actual Production key was read, changed or printed.

## Design and release quality record

Classification: local authentication/configuration change, not public release.

| Check | Result | Evidence or applicability |
| --- | --- | --- |
| Q01 domain | N/A | Reserved local test origins; no domain/deployment change. |
| Q02 titles | N/A | No title/metadata change; existing Standread page identity is retained. |
| Q03 description | N/A | No public indexable content or metadata change. |
| Q04 icons | N/A | No icon/asset changes. |
| Q05 OG image | N/A | No shareable public page introduced. |
| Q06 canonical | N/A | No public origin/canonical changes. |
| Q07 social preview | N/A | No social feature changed; no hosted release. |
| Q08 404 | N/A | No document routes added or changed. |
| Q09 loading | PASS | Actual pending sign-in disabled, stable accessible label/busy state, error recovery. |
| Q10 errors | PASS (tested paths) | Invalid credentials/configuration and cross-origin failures reject without credential disclosure. |
| Q11 headings | PASS | AuthShell primary headings verified in actual views/screenshots. |
| Q12 accessible names | PASS | Sign-in retains a name during its spinner; named fields/buttons exercised. |
| Q13 indexing | N/A locally | Test origins are local-only; protection/noindex remains a hosted Gate C check. |
| Q14 console | PASS (scoped) | No page exceptions; expected 401/analytics404 and negative SDK errors recorded. |
| Q15 debug | PASS | No shipped debug output added; test stdout is deliberate and redacted. |
| Q16 maps | PASS (local artifact) | No `.map` in `.next/static`; no public URL certification. |
| Q17 performance | BLOCKED for release | Artifact measured; no established before/after route budget or hosted measurement. |
| Q18 mobile | PASS | All three widths exercise real auth flows; overflow 0; screenshots inspected. |
| Q19 spacing | PASS | Existing design system retained; mobile/desktop views inspected. |
| Q20 controls | PASS (auth scope) | Login, invalid-password recovery, keyboard submit, account, logout and protected-route response exercised. |

## Remaining gates and risks

**Gate A:** local source isolation and verification closed after the final recorded
run. This does not prove a manually supplied Preview URL points to a dedicated
provider database; **Gate B remains unprovisioned/unverified**, and **Gate C has not
run**. Per-PR schema-only resources, dedicated grants/credentials, metadata audit,
effective branch-variable precedence and no copied Production identities remain
required before deployment authorization.

Production intentionally now requires an explicit canonical origin/database/TLS
configuration, as approved in the design. Aliases and old development iframe
wildcards are no longer automatically trusted. No providers, account schema,
backend identity/membership authority, payments or football simulation changed.
Legacy weak Production keys are not strengthened or audited by this patch.

CI workflow source is updated but **not pushed or remotely executed**. The earlier
remote green CI belongs to `a677b558`, not this new local commit. Hosted PR state,
environment settings, Production variables and main are untouched. Future push,
provisioning, deployment and merge each require the separate applicable approval.
No hosted isolation, production readiness or full-M1 completion is claimed.
