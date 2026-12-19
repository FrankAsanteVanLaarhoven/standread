# STANDREAD NEXT — G0 Dependency Graph

**Status:** `[PROPOSED]` — Dependency-ordered milestone & workstream DAG from `G0` through `G11`.

---

## 1. Milestone & Critical-Path Diagram

```mermaid
flowchart TD
  G0["G0: Read-Only Audit (CURRENT)\n15 Audit Docs + INDEPENDENT-REVIEW.md (16 Total)"]
  GOV["Prereq: Branch Protection +\nRecover Crawler Branch + Free Disk"]
  PR["Consolidate PR Stack #1->#5\n+ Fix M2.1 CI + Archive M2.2"]
  G1["G1: Architecture, OpenAPI/SimProto v1,\nGit LFS, Design Tokens & Toolchains"]

  G2["G2: UE 5.8.3 Sim Bridge +\nOriginal Playable Character Vertical Slice"]
  G3["G3: Blender 5.3.1 Pipeline +\nOriginal Stadium #1 (Standread Arena One)"]
  G4["G4: MotionField Vertical Slice\n(Licensed Capture + Pose Search + IK)"]
  M22["Gate M2.2: Resolve 1-ULP atan2 Parity\n(New v4 Rules ID, >=3600 Ticks)"]

  G5["G5: Qualified 22-Player Gameplay\n(11v11 Rules, GK, Tactical AI, Fatigue)"]
  G6["G6: Intelligence + Forecasting\n(Sportmonks/StatsBomb + Elo/Dixon-Coles/GBDT)"]
  G7["G7: Native iOS (SwiftUI) &\nAndroid (Compose) — 13 Screens"]
  G8["G8: Standread Live\n(Lawful Creator Streams + Watch Parties)"]
  G9["G9: Authoritative Multiplayer\n& Competitions (Dedicated Servers)"]
  G10["G10: Cross-Platform Security,\nPerf & Production Qualification"]
  G11["G11: Separately Authorized\nControlled Release"]

  G0 --> GOV
  GOV --> PR --> G1
  G1 --> G2
  G1 --> G3
  G1 --> G6
  G2 & G3 --> G4
  G1 -. "install ffmpeg + mocap rights" .-> G4
  G2 & G4 --> G5
  G1 --> M22
  M22 -. "required before C++ sim port or lockstep" .-> G9
  G5 --> G9
  G1 -. "OpenAPI + Design Tokens + Android SDK/MacBook" .-> G7
  G6 --> G7
  G1 -. "Legal/Media Budget + Fail-Closed Rights" .-> G8
  G8 --> G7
  G5 & G6 & G7 & G8 & G9 --> G10
  G10 --> G11
```

---

## 2. Detailed Dependency Table

| Milestone / Gate | Hard Predecessors | External / Hardware Prerequisites | Unblocks |
| --- | --- | --- | --- |
| **G0** (Current) | None | Read-only GitHub auth (`FrankAsanteVanLaarhoven`) | User approval for GOV/PR/G1 |
| **GOV** (Governance) | G0 approved | GitHub admin access; MacBook access (for crawler branch B4); free >=100 GiB additional disk (B6) | PR consolidation, LFS commits |
| **PR Stack** (#1→#5) | GOV | Hosted Gate C (`BETTER_AUTH_SECRET` on Preview, Neon DB check); `deepmerge` disposition | Clean `main` baseline for G1 |
| **G1** (Foundation) | PR Stack merged | Git LFS quota verified; `pnpm`/Python 3.11+ env pinned | G2, G3, G6, G7, G8, M2.2 |
| **G2** (UE5 Slice) | G1 (`SimProto v1`) | UE `5.8.3` (`[VERIFIED]` installed), RTX 4080 SUPER (`[VERIFIED]`), Blender character v0 | G4, G5 |
| **G3** (Blender & Stadium #1) | G1 (Git LFS + manifest spec) | Blender `5.3.1` (`[VERIFIED]` installed), disk expansion recommended | G4, G5 |
| **G4** (MotionField) | G2, G3 | **`ffmpeg` install**, licensed mocap/footage + consent registry, RTX 4080 SUPER (`torch cu128` `[VERIFIED]`) | G5 |
| **M2.2** (Determinism) | G1 (`fixtures/m22-determinism` preserved) | Native x64 + Chromium + ARM64 CI runners | Native C++ sim port (optional), deterministic lockstep G9 |
| **G5** (22-Player Gameplay) | G2, G4 | Complete rules spec (offside, fouls, GK, fatigue, subs) | G9, G10 |
| **G6** (Intel & Forecasting) | G1 | Commercial data agreement (**Sportmonks** Phase 1; RFP Opta/SkillCorner), temporal dataset | G7, G10 |
| **G7** (Native Mobile) | G1, G6 (API contracts), G8 (for Watch tab) | **MacBook** (Xcode/Swift/Apple Dev) for iOS; **JDK 17+ & Android SDK** for Android; mobile play benchmark spike | G10 |
| **G8** (Standread Live) | G1 | Cloud media budget (AWS IVS / LiveKit / S3), legal sign-off (original creator streams only) | G7 (Live tab), G10 |
| **G9** (Multiplayer & Arena) | G5, M2.2 (for lockstep/native server decision) | Dedicated server hosting budget, anti-cheat & matchmaking spec | G10 |
| **G10** (Qualification) | G5–G9 | Full security audit, pen-test, payment gate review, GDPR/Privacy manifests, performance benchmarks | G11 |
| **G11** (Controlled Release) | G10 **PASS** | Explicit written owner authorization, Production rollback rehearsal | Public launch |

---

## 3. Parallelizable Streams (After G1 Contracts Are Frozen)

Once `packages/contracts` (`OpenAPI 3.1`, `AsyncAPI`, `SimProto v1`, `packages/design-tokens`) and Git LFS rules are frozen at **G1**, these streams can safely run in parallel in **isolated git worktrees** with zero overlapping file ownership:
1. **Workstream A (UE5 C++ Bridge)** — `apps/unreal/`, `services/sim-host/`
2. **Workstream B (Blender Pipeline & Stadium #1)** — `assets/`
3. **Workstream E/F/G (Intelligence, Forecasting, Providers)** — `backend/src/nqfin/`, `services/forecasting/`
4. **Workstream H (Native Mobile)** — `apps/ios/` (MacBook), `apps/android/` (Linux/MacBook)
5. **Workstream I (Standread Live)** — `services/media/`, `services/watch-party/`
6. **Workstream J (Web Design Tokens)** — `packages/design-tokens/`, web UI consumers

