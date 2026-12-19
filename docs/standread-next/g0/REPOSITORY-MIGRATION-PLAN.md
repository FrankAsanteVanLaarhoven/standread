# STANDREAD NEXT — G0 Repository Migration Plan

**Status:** `[PROPOSED]` — Zero-data-loss evolutionary consolidation. Do **NOT** execute until G0 is approved and owner authorizes branch/PR operations.

---

## 1. Phase 0: Pre-Migration Safety & Governance (Before Any Merge)

1. **Recover unpublished crawler branch (B4):** Check the owner's MacBook for the local feed/crawler branch cited in PR #2; push to a dedicated `archive/feed-crawler` or review branch (never directly to `main`).
2. **Tag rollback snapshots locally/remotely:** Create annotated backup tags (after authorization) at `main` (`4c1dd8ed47`), `m22-native-gates` (`334ddd2548`), and `auth1-migration-readiness` (`1681cf61c4`).
3. **Enable branch protection & rulesets (B5):** Protect `main` (require PR, CI status check, linear history or clean merge, block force-push); add required reviewer approval gate on `Production` environment; enable Dependabot alerts.
4. **Harden `vercel.json`:** Move the `git.deploymentEnabled` exclusions into `main` so review branches never accidentally trigger Preview deployments.
5. **Reconcile `manifest.json` (B12):** Update `public/images/standread/manifest.json` so `surfaces.mobile` reflects native SwiftUI & Kotlin/Compose rather than Expo/React Native.

---

## 2. Phase 1: PR Stack Consolidation Order

Current problem: `main` is 2 commits ahead of `c147cff` (`ccbd7c02f6`, `4c1dd8ed47` — purely additive under `public/images/standread/`), and PR #3 + PR #4 both target PR #2 while PR #3's head is already inside PR #4's ancestry.

Recommended **exact sequential consolidation** (zero history rewriting, zero dropped commits):

1. **PR #1 (`codex/standread-m1-core` → `main`):** Rebase/merge latest `main` asset commits (disjoint paths: zero content conflicts expected). Verify CI green (`football-core.yml`) + confirm hosted Gate C prerequisite (`BETTER_AUTH_SECRET` on Preview) **before** merging.
2. **PR #2 (`codex/standread-m1-renderer` → `main` after #1):** Retarget base to `main`, verify CI green.
3. **PR #3 (`codex/standread-release-hardening-1` → `main` after #2):** Resolve `deepmerge@4.3.1` disposition (move `shadcn` to `devDependencies` if unused at runtime, or document explicit acceptance), lift draft once Gate C passes, merge.
4. **PR #4 (`codex/standread-m13-movement` → `main` after #3):** Verify diff against `main` excludes PR #3's already-merged commits, confirm CI green, merge.
5. **PR #5 (`codex/standread-m21-benchmark` → `main` after #4):** Cherry-pick/bring the single browser-wait fix from `codex/standread-m22-native-gates` (`scripts/fallback-keyboard-check.mjs` + 5-line diff across 2 hunks in `scripts/test-training-browser.mjs`). Confirm CI Run passes cleanly (keep M2.1 opt-in / local-only by default). Merge.
6. **Branch `codex/standread-m22-native-gates`:** Extract `.github/workflows/m22-native-verification.yml`, `experiments/m22-determinism-v3/`, `fixtures/m22-determinism/`, and `scripts/diagnose-fallback.mjs` as a **non-blocking diagnostic PR** (or nightly/manual workflow) so the unresolved M2.2 parity research evidence is preserved on `main` without breaking normal PR CI or altering production math.
7. **Branch `auth1-migration-readiness`:** Do **not** blindly merge (20 commits behind `main`, branched off `Initial commit`). Re-evaluate whether the operator readiness route is still needed against the current Neon/Better Auth store; if yes, port cleanly onto `main` as a fresh PR with full tests.

---

## 3. Phase 2: Evolutionary Directory Mapping

Adapt the blueprint's logical layout incrementally **without** breaking Vercel (`rootDirectory=null` until explicitly moved) or Python `nqfin` imports:

| Blueprint Logical Path | Actual Current Path (`main` + PRs) | Migration Action (Increment) |
| --- | --- | --- |
| `apps/web/` | Root (`app/`, `components/`, `lib/`, `public/`, `package.json`) | **Keep at root during G1–G2** to avoid breaking Vercel Production (`prj_cClhHMoNAYgzVvjQN9dbzUaLZD0x`). Re-home to `apps/web/` only as a dedicated CI+Vercel-coordinated PR in G1.5+ (or keep root as web workspace with `pnpm-workspace.yaml`). |
| `apps/unreal/` | *New* | Create `apps/unreal/StandreadGame/` (UE `5.8.3` C++ project, LFS-tracked binaries). |
| `apps/ios/` | *New* | Create `apps/ios/` (Xcode/SwiftUI project, managed on MacBook). |
| `apps/android/` | *New* | Create `apps/android/` (Gradle/Kotlin/Jetpack Compose project). |
| `services/api/` | `backend/` (`src/nqfin/`) | Keep path `backend/` initially (symlink/workspace alias in docs), migrate to `services/api/` only when CI matrix and Dockerfiles are updated together. |
| `backend/apps/intelligence-os/` | Duplicate older snapshot of root Next.js app | Archive to git tag + remove duplicate after diff-checking for any unique files (`[VERIFIED]` needed before deletion). |
| `backend/apps/{intelligence-explorer, public-web}/` | Active sub-apps in `backend/` | Retain inside `backend/apps/` or migrate under `apps/` after workspace unification. |
| `engine/simulation/` | `lib/league/` (PRs #1–#5) | Extract pure TS simulation + `SimProto v1` bridge into workspace package `@standread/simulation` imported by both Web and Node bridge server. **Zero arithmetic changes.** |
| `motionfield/` | *New* | Create `motionfield/{capture,tracking,pose,reconstruction,motion-learning,evaluation}/` (datasets stored outside Git in S3/external disk). |
| `assets/` | `public/images/standread/` (web reference images) | Keep web static images in `public/`; create `assets/{blender,characters,stadiums,animations,materials,manifests}/` with **Git LFS**. |
| `packages/contracts/` | `lib/contracts/` (web) + Pydantic schemas (`backend/`) | Add OpenAPI 3.1 + AsyncAPI + `SimProto v1` JSON Schemas with generated TS/Swift/Kotlin/C++ types. |
| `packages/design-tokens/` | `app/globals.css` | Extract JSON design tokens (W3C DTCG format) → Style Dictionary outputs for CSS/Swift/Kotlin/UE5 Slate. |
| `packages/provider-sdk/` | `lib/server/providers/` + `backend/src/nqfin/ingestion/` | Define unified `FootballProvider` interface & provenance schema. |
| `experiments/` | `experiments/m21/`, `experiments/m22-*` | Preserve verbatim (read-only historical artifacts). |
| `docs/` | `docs/quality/`, `docs/standread-next/g0/` | Preserve all quality evidence verbatim. |

---

## 4. Git LFS Policy (Configure in G1 Before Any UE5 / Blender Binary Commit)

No `.gitattributes` exists today `[VERIFIED]`. Before creating any asset under `assets/` or `apps/unreal/`, commit `.gitattributes`:

```gitattributes
*.uasset filter=lfs diff=lfs merge=lfs -text
*.umap filter=lfs diff=lfs merge=lfs -text
*.blend filter=lfs diff=lfs merge=lfs -text
*.fbx filter=lfs diff=lfs merge=lfs -text
*.glb filter=lfs diff=lfs merge=lfs -text
*.exr filter=lfs diff=lfs merge=lfs -text
*.hdr filter=lfs diff=lfs merge=lfs -text
*.tga filter=lfs diff=lfs merge=lfs -text
*.psd filter=lfs diff=lfs merge=lfs -text
*.wav filter=lfs diff=lfs merge=lfs -text
*.mp4 filter=lfs diff=lfs merge=lfs -text
*.webm filter=lfs diff=lfs merge=lfs -text
*.onnx filter=lfs diff=lfs merge=lfs -text
*.pt filter=lfs diff=lfs merge=lfs -text
*.pth filter=lfs diff=lfs merge=lfs -text
```

**Hard Rule:** Raw multi-camera video datasets, mocap recordings, and UE5 `DerivedDataCache/`, `Intermediate/`, `Saved/`, `Binaries/` are **strictly excluded from Git and Git LFS** (use S3-compatible storage + SHA-256 manifests in `assets/manifests/`). Note GitHub LFS quota limits on private repos — verify budget before uploading large assets.

---

## 5. Worktree Ownership & Rollback

- Use isolated `git worktree add` directories per specialist stream (e.g., `../standread-wt-unreal`, `../standread-wt-blender`, `../standread-wt-g1-contracts`) with non-overlapping file ownership declared in `ENGINEERING-BACKLOG.md`.
- **Rollback:** Every phase uses additive PRs. If any consolidation step fails verification, revert the merge commit (`git revert -m 1 <sha>`), restore Vercel deployment alias to prior known-good SHA, and retain the failed branch/evidence artifact for post-mortem. Never force-push `main`.

