# STANDREAD NEXT — G0 Security, Privacy, Governance & Rights Audit

**Audit Date:** 2026-12-19  
**Scope:** Read-only assessment of current repository, GitHub governance, dependency posture, deployment isolation, and target IP/media/privacy controls.

---

## 1. Verified Current Security Posture (`[VERIFIED]`)

| Control | Current State | Evidence | Verdict |
| --- | --- | --- | --- |
| **GitHub branch protection** | **ALL 8 branches `protected=false`**, `rulesets=[]` | GitHub API (`repos/.../branches`, `/rulesets`) | **FAIL (CRITICAL)** |
| **GitHub Environment gates** | `Preview` & `Production` have `protection_rules=[]`, `can_admins_bypass=true` | GitHub API (`/environments`) | **FAIL (HIGH)** |
| **Dependabot alerts** | **Disabled** (`HTTP 403`) | GitHub API (`/dependabot/alerts`) | **FAIL (HIGH)** |
| **Security Advisories** | `HTTP 404` | GitHub API (`/security-advisories`) | **UNCONFIGURED** |
| **Root CI workflows on `main`** | **Absent** (only `backend/.github/workflows/` exists) | `git ls-tree main .github` (empty) | **FAIL (HIGH)** |
| **Vercel Preview/Production isolation** | Implemented on PR #1 (`m1-core`) via `lib/auth-environment.ts` & `lib/auth-factory.ts`; **NOT on `main`** | `m1-core` diff + PR #1/#3 bodies | **PARTIAL / UNMERGED** |
| **Hosted Gate C (live DB isolation)** | **Blocked**: PR #3 states temporary-grant revocation unverified & hosted Neon connectivity untested | PR #3 body (`codex/standread-release-hardening-1`) | **BLOCKED** |
| **Vercel CLI access on workstation** | Local token invalid/expired | `vercel whoami` exit 0 w/ error message | **UNVERIFIED / NO ACCESS** |
| **Self-service paid tier escalation guard** | Implemented on `main` (`043cc57`, `56d4354`), tested (`lib/profile-tier-writers.test.ts`, `lib/tier-authority.ts`) | `main` git log & files | **PASS (source)** |
| **M2.1 local-only opt-in gate** | `localTeamPractice` fails closed on non-loopback host, missing `enabled==='1'`, or `hosted==='1'` | `m22-native-gates:lib/league/team-local-access.ts` | **PASS (unmerged)** |
| **TypeScript build gate on `main`** | `next.config.mjs` sets `typescript: { ignoreBuildErrors: true }` | `main:next.config.mjs` | **FAIL (MEDIUM)** |
| **Dependency vulnerabilities** | PR #3 remediated 67 GHSAs → 1 unresolved low advisory (`deepmerge@4.3.1`, `GHSA-gcqx-w48m-w2h4`, via `shadcn`). **`main` has NOT received PR #3 upgrades!** | PR #3 body & `m21` publication report | **FAIL on `main` / LOW on PR #3** |
| **Secret hygiene (`.env` / git remote)** | `.env.example` clean; `.gitignore` hardened (`12516a8`); audit clone `.git/config` contains zero tokens | Verified after G0 clone | **PASS** |
| **Auth identity & hooks preservation** | `user.name=Frank Asante Van Laarhoven`, `core.hookspath=/home/favl/.git-hooks` intact | `git config --list --show-origin` | **PASS** |

---

## 2. Mandatory Security & Governance Remediation Plan

1. **Immediate (Before Any G1 Merge):**
   - Enable GitHub branch protection & rulesets on `main` (require PR review, CI `verify` check, block force-push/deletion).
   - Add required reviewers to `Production` environment; document break-glass policy.
   - Enable GitHub Dependabot alerts & secret scanning.
   - Merge PR #1–#3 dependency & auth-isolation fixes (once hosted Gate C is verified).
   - Move `shadcn` out of production `dependencies` (or accept documented low risk) to clear `GHSA-gcqx-w48m-w2h4`.
   - Remove `typescript: { ignoreBuildErrors: true }` from `next.config.mjs` once CI typecheck is green on `main`.
2. **Environment & Credential Management:**
   - Strictly separate Preview, Staging, and Production credentials (`DATABASE_URL`, `BETTER_AUTH_SECRET`, S3 buckets, Redis, API keys, IVS signing keys).
   - Never reuse Production secrets in CI or local `.env.local`; never log tokens or connection strings in error messages (match existing `lib/auth-environment.ts` redaction standard).
   - Rotate expired local Vercel CLI token if remote CLI verification is desired.
3. **API, WebSocket & Multiplayer Security:**
   - Enforce least-privilege RBAC/ABAC on every route; default-deny on missing session/scope.
   - Apply rate limiting on auth, API, search, AI hypothesis desk (cost control!), and WebSocket chat/input endpoints.
   - Validate all external and client payloads with strict schemas (Zod / Pydantic / `SimProto v1` bounds — reject `NaN`/`Infinity`).
   - Emit structured security audit logs (login, role change, entitlement grant, moderation action, rights override, export).
4. **Payments & Subscriptions Freeze Gate:**
   - **Do NOT activate** Stripe, StoreKit 2, or Google Play Billing until separate security, fraud/webhook-signature verification, tax/VAT, and app-store compliance gates are explicitly approved in G10/G11.

---

## 3. Rights, IP & Privacy Controls (Fail-Closed)

| Domain | Mandatory Rule | Technical Enforcement |
| --- | --- | --- |
| **Player likenesses, club badges, kits** | No real likenesses/trademarks without written license | Asset manifest check (`assets/manifests/*.json`) required in CI before import/export. |
| **Football broadcast video** | No unauthorized retransmission; data rights ≠ video rights | Playback endpoint checks signed rights record + territory + entitlement; **fail closed (`403`)**. |
| **Commercial football data** | Respect vendor caching TTL, display scope, and ML training rights | Provenance envelope (`licenseScope`, `ttlSeconds`) enforced at API & training dataset loader. |
| **MotionField datasets** | Athlete consent / commercial game-animation rights required | `motionfield/registry.json` blocks training jobs lacking approved license entry. |
| **Privacy / GDPR / UK GDPR** | Data minimization, right to access/export/delete, retention limits | Pseudonymization pattern (`auth1` readiness precedent), account deletion workflow, iOS Privacy Manifest & Play Data Safety before G11. |
| **No-secret-leak policy** | Zero credentials/PII in logs, evidence artifacts, or screenshots | Automated secret scan + log redaction tests in CI. |

---

## 4. Incident Response & Rollback Baseline

- **Web (Vercel):** Instant rollback to prior verified Production deployment SHA; isolate Preview vs Production DB branches so bad Preview schema changes cannot touch Production.
- **Database (PostgreSQL/Alembic/Drizzle):** Additive expand-contract migrations only; verified backup snapshot before every schema migration; explicit dry-run gate on legacy subject migration (`backend/ARCHITECTURE_STATUS.md`).
- **Live Media:** One-click stream kill-switch + signing-key rotation revoking unauthorized/leaked playback URLs immediately.
- **Game Client / Sim:** Versioned `rulesVersion` rejects incompatible replays/clients explicitly instead of silently corrupting state.

