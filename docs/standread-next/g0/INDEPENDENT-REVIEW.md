# STANDREAD NEXT — G0 Independent Review (`INDEPENDENT-REVIEW.md`)

**Reviewer Role:** A15 — Independent G0 Reviewer (read-only audit, separate agent conversation)  
**Review Date:** 2026-12-19  
**Reviewed Directory:** `/home/favl/.gemini/antigravity/scratch/standread/docs/standread-next/g0/` (15 files present; this document becomes the 16th)  
**Repository Clone Checked:** `/home/favl/.gemini/antigravity/scratch/standread` (`main` @ `4c1dd8ed479dc20a1e6195c14f54632511c2cf6a`)

---

## Independent G0 Verdict: **`PARTIAL`**

**Rationale:** The 15 G0 documents form a thorough, candid, secret-free architectural baseline that accurately mirrors the cloned Git repository across branches, SHAs, file counts, route counts (25), image counts (19), rules identities, `manifest.json` contradictions, `next.config.mjs` settings, `backend/` status, and `thesportsdb.ts` posture. However, G0 **cannot receive an unqualified `PASS`** because:

1. **`UNREAL-INTEGRATION-CONTRACT.md` contained a verified coordinate-handedness sign error** (`UE.Yaw = RadiansToDegrees(Sim.yaw)` instead of `-RadiansToDegrees(Sim.yaw)`), a **wrong source-file attribution** (`BALL.radius` in `team-contract.ts` instead of `lib/league/laws.ts`), an **imprecise hash format hint** (`sha256-or-existing-stateHash` when `stateHash` is 8-hex-char 32-bit FNV-1a), and incomplete optional-field caveats for `state_snapshot`.
2. **`ACCEPTANCE-GATES.md` contained a verified benchmark misattribution/typo** (`PR #2` at `1222×558` vs actual `PR #4` `m1-3/performance.json` canvas `1230×558` at viewport `1920×1080`, whereas `PR #2` `desktop-performance.json` was `1280×900`).
3. **Several external, live-host, and network claims could not be independently re-verified** from inside the reviewer's read-only sandbox (GitHub API branch protection/rulesets, CI Run logs/artifact hashes, Vercel CLI/deployments, live Neon DB, UE 5.8.3 / Blender 5.3.1 / RTX 4080 SUPER / `145 GiB` disk host state, `git-lfs`, and public vendor pricing).
4. **Hard governance and engineering blockers (B1–B9)** remain unresolved and must block G1 merges / runtime porting until explicitly closed.

---

## 1. Scope & Limitations

### Directly Verified by Independent Reviewer (Read-Only Access)
- **All 15 G0 Markdown files** listed, read in full, and scanned for secret/credential patterns.
- **Git repository objects & refs** at `/home/favl/.gemini/antigravity/scratch/standread`:
  - All 8 branches, full head SHAs, file counts, ahead/behind counts vs `main`, merge bases (`c147cff`, `14f17f0`), zero tags, zero root `.github/`/`.gitattributes`/`.gitmodules`/`vercel.json` on `main`, `backend/.github/workflows/{ci.yml,sole-authorship.yml}`.
  - PR #3 (`codex/standread-release-hardening-1`) confirmed as an ancestor of PR #4 (`codex/standread-m13-movement`).
  - Commit SHAs `043cc57`, `56d4354`, `12516a8`, `c147cff`, `ccbd7c0`, `4c1dd8e`, `14f17f0`.
  - Git config `user.name`, `core.hookspath`, and `origin` remote URL (redacted check; no embedded tokens).
- **Direct file inspections on `main`:**
  - `public/images/standread/manifest.json` + directory listing (**19** non-manifest images).
  - `next.config.mjs`, `package.json`, `.env.example`, `backend/pyproject.toml`, `backend/ARCHITECTURE_STATUS.md`, `lib/server/providers/thesportsdb.ts`, `lib/tier-authority.ts`, `app/api/multiview/route.ts`, `backend/apps/intelligence-os/package.json`.
  - `app/` pages (5 pages) and `app/api/` route handlers (**25** `route.ts` files).
- **Direct file inspections on unmerged branches (`origin/codex/*` & `origin/auth1-migration-readiness`):**
  - `lib/league/{laws,motor,simulation,simulation-space,simulation-view,team-contract,team-local-access}.ts`.
  - `scripts/test-training-browser.mjs` (line 238) and diff vs `m22-native-gates` (`scripts/fallback-keyboard-check.mjs`).
  - `vercel.json` on `m21-benchmark` (5 exclusions) and `m22-native-gates` (6 exclusions).
  - `.github/workflows/m22-native-verification.yml`, `experiments/m22-determinism-v3/continuation.mjs`, `fixtures/m22-determinism/failing-case.json` (`600` inputs, `passing-triangle`).
  - `docs/quality/RELEASE-CONTINUATION.md`, `docs/quality/m2-1/publication-readiness/REPORT.md`, `docs/quality/m2-1/architecture-resolution/{REPORT.md,final-performance.json}`, `docs/quality/m1-renderer/desktop-performance.json`, `docs/quality/m1-3/performance.json`.
  - `pnpm-lock.yaml` & `package.json` (`shadcn` / `@shadcn/registry@0.2.1` / `deepmerge@4.3.1`).
  - All 31 referenced source/workflow/doc paths verified present via `git cat-file -e`.
- **Subset of workstation checks visible inside reviewer sandbox:**
  - Kernel `Linux 6.8.0-149-generic x86_64`, `28` logical CPUs, `Python 3.10.12`, `OpenJDK 11.0.33.1`, `node v22.23.2`, `git 2.34.1`, `/usr/bin/docker`, `/usr/bin/pnpm`.
  - Confirmed absent on PATH: `ffmpeg`, `ninja`, `gradle`, `kotlinc`, `swift`, `xcodebuild`.

### Could NOT Be Independently Re-Verified Inside Reviewer Sandbox
- Host-mounted paths/hardware hidden from the read-only sandbox: `/home/favl/Unreal/UE_5.8.3-58210709`, `/home/favl/.local/bin/blender`, `/home/favl/.venv-train/bin/python` (`torch 2.11.0+cu128`), `git-lfs 3.8.0`, RTX 4080 SUPER GPU/driver, 31 GiB RAM, host `/` disk (`145 GiB free`; sandbox `/` shows `16G` overlay).
- GitHub API metadata (no network/token in reviewer sandbox): branch protection, rulesets, environment gates, Dependabot `403`, Advisories `404`, PR numbers/titles/draft/mergeable states, CI Run IDs, M2.2 artifact SHA-256, and exact IEEE-754 hex values.
- Vercel live state (deployments `8685801210` / `8685923271`, `vercel whoami` error, live Neon DB / Gate C).
- Public vendor pricing tiers (`DATA-PROVIDER-PROCUREMENT.md` web lookups).
- Owner MacBook (unpublished local feed/crawler branch cited in PR #2).

*(Verified directly by the parent execution turn outside the read-only reviewer sandbox; not re-verified inside the reviewer sandbox due to isolation.)*

---

## 2. Document-by-Document Verification Matrix

All **15 audit files** + this review file = **16 total** in `/home/favl/.gemini/antigravity/scratch/standread/docs/standread-next/g0/`:

| # | Document | Initial Review Status | Key Findings |
| --- | --- | --- | --- |
| 1 | `CAPABILITY-INVENTORY.md` | PASS (minor caveats) | All 8 branch SHAs, file counts, PR #3-in-#4 ancestry, 19 images + Expo mismatch, `ignoreBuildErrors`, `thesportsdb.ts`, `auth1`, `deepmerge`, `backend/` verified. |
| 2 | `CURRENT-ARCHITECTURE.md` | PASS | 25 API routes, 5 `main` pages, 12 `.env.example` keys, `backend/pyproject.toml`, `yaw - Math.PI / 2`, `continuation.mjs` verified. |
| 3 | `TARGET-ARCHITECTURE.md` | PASS | Single-authority invariant, rules preservation, epistemic separation, no premature microservices. |
| 4 | `GAP-ANALYSIS.md` | PASS | B1–B14 blockers accurately match repo/doc evidence. |
| 5 | `REPOSITORY-MIGRATION-PLAN.md` | PASS (D5 fixed) | PR stack consolidation order sound; `.gitattributes` LFS policy well-scoped. |
| 6 | `UNREAL-INTEGRATION-CONTRACT.md` | **D1–D3, D6–D7 fixed** | Handedness sign flip (`UE.Yaw`), `BALL.radius` source file (`laws.ts`), FNV-1a `stateHash`, optional fields, `normalizeInput` band. |
| 7 | `BLENDER-ASSET-PIPELINE.md` | PASS (D8 fixed) | Correctly cites `lib/league/laws.ts` (`0.11 m`); strong IP/provenance manifest design. |
| 8 | `MOTIONFIELD-SPECIFICATION.md` | PASS | Properly tags measured/inferred/synthetic; strict consent/licensing gate; `ffmpeg` absence verified. |
| 9 | `MOBILE-ARCHITECTURE.md` | PASS | Reconciles Expo mismatch vs native SwiftUI/Compose; JDK 11 / missing SDKs verified. |
| 10 | `DATA-PROVIDER-PROCUREMENT.md` | PASS (pricing unverified in sandbox) | `thesportsdb.ts` key `"123"`, FPL, RSS verified; commercial terms flagged for direct vendor confirmation. |
| 11 | `LIVE-MEDIA-ARCHITECTURE.md` | PASS | Separates data vs broadcast rights; unused Twitch env vars & `/api/multiview` verified. |
| 12 | `SECURITY-AND-RIGHTS.md` | PASS | `ignoreBuildErrors`, `shadcn`/`deepmerge@4.3.1`, Gate C, commits `043cc57`/`56d4354`/`12516a8`, git config verified. |
| 13 | `DEPENDENCY-GRAPH.md` | PASS (D9 fixed) | Sound DAG ordering across GOV → PR → G1 → G11. |
| 14 | `ACCEPTANCE-GATES.md` | **D4, D9 fixed** | PR #2 vs PR #4 Web R3F baseline corrected (`1230×558`); M2.1 step times (`0.135917 ms` → `0.105750 ms`) verified. |
| 15 | `ENGINEERING-BACKLOG.md` | PASS (D10 fixed) | Non-overlapping A01–A15 scopes; actionable GOV → G2 tasks. |

---

## 3. Concrete Discrepancies & Corrections Found

| ID | Severity | Document | Issue Found | Verified Truth |
| --- | --- | --- | --- | --- |
| **D1** | **HIGH** | `UNREAL-INTEGRATION-CONTRACT.md` §2 | `UE.Yaw = RadiansToDegrees(Sim.yaw)` | Sign flip due to handedness inversion: `UE.Yaw = -RadiansToDegrees(Sim.yaw)` (running right Sim `+x` / UE `+Y`: `Sim.yaw = -π/2` → `UE.Yaw = +90°`). |
| **D2** | **MEDIUM** | `UNREAL-INTEGRATION-CONTRACT.md` §2 | Attributed `BALL.radius` to `team-contract.ts` | `BALL = { radius: 0.11, ... }` is exported from `lib/league/laws.ts`. |
| **D3** | **MEDIUM** | `UNREAL-INTEGRATION-CONTRACT.md` §3.1 | `"authorityHash": "sha256-or-existing-stateHash"` | `stateHash` (`lib/league/simulation.ts:244-258`) is **32-bit FNV-1a** 8-char lowercase hex (`/^[0-9a-f]{8}$/`). |
| **D4** | **MEDIUM** | `ACCEPTANCE-GATES.md` §3 | `"PR #2 was ~120 FPS at 1222×558"` | PR #2 (`desktop-performance.json`): `1280×900`, `120.05 FPS`, `frameP95Ms: 9.20`; PR #4 (`m1-3/performance.json`): `1920×1080` viewport, **`1230×558`** canvas DPR 1, `119.60 FPS`, `frameP95Ms: 9.40`. |
| **D5** | **LOW** | `REPOSITORY-MIGRATION-PLAN.md` §2 | Described browser-wait fix as `"3-line diff"` | Actual diff is 5 changed lines across 2 hunks (+1 import, -2/+2). |
| **D6** | **LOW** | `UNREAL-INTEGRATION-CONTRACT.md` §3.2 | Optional-fields note omitted `holder`, `role`, `kickPhase`, `events` | `leagueSnapshot(state)` emits only `{ tick, authorityHash, provenance, ball, players: [{ id, side, x, z, vx, vz, yaw }] }`. |
| **D7** | **LOW** | `UNREAL-INTEGRATION-CONTRACT.md` §3.3 | `"clamp vector magnitude to 1.0"` | `normalizeInput` rescales when `length > 1 + 1 / STATE_PRECISION` to preserve double-quantization idempotency. |
| **D8** | **LOW** | `BLENDER-ASSET-PIPELINE.md` §6 | Unpinned FBX axis wording | Pin verified Blender `5.3.1` FBX axis flags in G2 orientation test matching D1. |
| **D9** | **LOW** | `ACCEPTANCE-GATES.md`, `DEPENDENCY-GRAPH.md` | `"16 docs + review"` wording | Clarified as 15 audit docs + `INDEPENDENT-REVIEW.md` = 16 total. |
| **D10** | **LOW** | `ENGINEERING-BACKLOG.md` (G1-05) | Deletion note for `backend/apps/intelligence-os` | Preserve unique scripts (`typecheck`, `lint:fix`) from `intelligence-os/package.json` before archival/removal. |

---

## 4. Secret & Credential Hygiene Check

- Regex scan across all 15 G0 files for API keys, tokens, DB URIs with embedded passwords, private keys, and hardcoded secrets returned **ZERO matches**.
- Verified `git remote -v` contains no embedded credentials.

---

## 5. Remediation Status After Independent Review (Parent Turn Note)

- **D1–D10** were applied directly to the G0 Markdown documents on 2026-12-19 immediately after this independent review completed.
- **Zero tracked repository files were modified.**
- **Overall Milestone G0 Verdict remains `PARTIAL` (Governance/Blockers Open — Ready for Owner Review of G0 Package; NOT Ready for Unconditional G1 Merge/Runtime Start)** until owner resolves/authorizes GOV-01..GOV-04 (MacBook crawler branch recovery, disk headroom >=250 GiB free, GitHub branch protection + Dependabot, hosted Gate C / Vercel token).

