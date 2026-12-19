# STANDREAD NEXT — G0 Blender & Digital Asset Pipeline

**Pinned Tool Version:** Blender `5.3.1` (hash `6dba84d904e6`, built `2026-12-08`) at `/home/favl/.local/bin/blender` `[VERIFIED]`  
**Headless Sanity Check:** `BLENDER_PY_OK 5.3.1` executed cleanly `[VERIFIED]`  
**Target Engine:** Unreal Engine `5.8.3` (`CL 58210709`) `[VERIFIED]`

---

## 1. Original IP & Provenance Mandate

- Every character, face, hairstyle, boot, kit, crest, football, goal, sponsor board, and stadium must be **original Standread IP** or explicitly licensed with written commercial game-redistribution rights.
- **Strictly prohibited:** Real footballer likenesses without image-rights agreements, real club badges/branded kits without licensing, ripped EA/eFootball/GTA assets, or unlicensed marketplace downloads.
- Every asset committed under `assets/` requires a sidecar JSON manifest in `assets/manifests/<asset-id>.json` recording: `assetId`, `version`, `author`, `sourceType` (`original` | `licensed` | `synthetic`), `license`, `rightsScope`, `sha256`, `triangleCounts` (per LOD), `textureResolution`, `collisionVerified`, `exportToolVersion`, and `reviewerApproval`.

---

## 2. Directory Layout (`assets/`, Git LFS-tracked binaries)

```text
assets/
├── blender/
│   ├── scripts/           # Headless Python exporters, validators, LOD generators (regular Git)
│   ├── characters/        # Source .blend files (LFS)
│   ├── stadium_01/        # Modular stadium #1 .blend files (LFS)
│   ├── props/             # Football, goalposts, nets, corner flags, dugouts (LFS)
│   └── kits_boots/        # Original jersey/shorts/socks/boot meshes & patterns (LFS)
├── exports/               # Validated FBX / glTF exports staged for UE 5.8.3 import (LFS)
├── materials/             # Packed PBR textures (BaseColor, Normal, ORM) (LFS)
├── animations/            # Retargeted FBX / BVH clips (LFS)
└── manifests/             # JSON provenance, polycount, license, SHA-256 manifests (regular Git)
```

*Disk warning:* Only **145 GiB free** on `/` `[VERIFIED]`. Keep working caches and high-res raw scan/texture masters in external storage or S3-compatible object storage, staging only validated export artifacts in Git LFS.

---

## 3. Character Production Specification (Footballer v1 → Library)

- **Coordinate & Scale Convention:** Blender `1 unit = 1 metre`, `Z-up`, exported to FBX for UE `5.8.3` (`100 cm = 1 m`, forward axis aligned with UE `+X` / sim `-z`). Automated validator rejects non-applied scale (`scale != (1,1,1)`).
- **Skeleton Compatibility:** Build on a **UE5 Mannequin-compatible humanoid skeleton** (`root`, `pelvis`, `spine_01..05`, `clavicle`, `upperarm/lowerarm/hand`, `thigh/calf/foot/ball` + `ik_foot_root/l/r`, `ik_hand_root/l/r`, optional twist & facial bones) so UE `5.8.3` **IK Retargeter**, **Control Rig**, and **Pose Search** work with zero manual bone remapping.
- **Modular Swappable Parts:** Body base (varying height/build proportions), head/hair/skin tone variants (age-appropriate, original likenesses), kit (shirt/shorts/socks with dynamic team-color mask + number/name UV atlas), boots, GK gloves, referee kit.
- **Cloth Strategy:** Jersey/shorts hem driven by **UE5 Chaos Cloth** (desktop LOD0/LOD1); baked skin weights on LOD2/LOD3 and mobile profiles.
- **Facial Rig:** Blendshapes (ARKit-compatible subset minimum for celebrations, fatigue, exertion) on hero LOD0; MetaHuman optional only where licensing and mobile/desktop budgets permit.

---

## 4. LOD & Asset Budgets (`[PROPOSED]` Initial Targets)

| Asset Class | Profile | LOD0 Triangles | LOD1 | LOD2 | LOD3 | Texture Max |
| --- | --- | --- | --- | --- | --- | --- |
| Hero Footballer (outfield / GK) | Desktop | 35k–55k | 20k | 10k | 4k | 2048–4096 (ORM packed) |
| Hero Footballer | Mobile | 12k–18k | 7k | 3k | 1.5k | 1024 |
| Match Football (FIFA-sized, `r = 0.11 m`) | Desktop / Mobile | 4k / 1.5k | 1.5k / 800 | 600 | — | 2048 / 1024 |
| Modular Stadium #1 (stands/roof/tunnel/dugouts) | Desktop (Nanite opt.) | Modular kit pieces | Auto/manual | Proxy | Impostor | 2048–4096 trim sheets |
| Pitch Surface & Grass | Desktop / Mobile | Flat exact collision plane + grass shader/blades | — | — | — | 4096 seamless + stripe mask |
| Crowd Member (instanced VAT / skeletal) | Desktop | 1.5k–3k | 600 | Billboard/impostor | — | 512 atlas |

**Stadium First Rule:** Build **one original, high-fidelity modular stadium** ("Standread Arena One") completely validated through lighting (Lumen desktop / baked fallback), broadcast camera lines, tunnel, floodlights, LED boards, goals/nets, and pitch wear **before** producing additional stadiums.

---

## 5. PBR Material Standard

- Strictly metallic-roughness PBR workflow:
  - `T_<Name>_BC` (sRGB, Base Color — no baked lighting)
  - `T_<Name>_N` (Linear, OpenGL→DirectX green-channel handled consistently on export/import)
  - `T_<Name>_ORM` (Linear, R=Ambient Occlusion, G=Roughness, B=Metallic)
  - `T_<Name>_MASK` (optional RGBA kit primary/secondary/accent/number mask)
- Skin uses Subsurface Scattering (SSS) profile in UE5. Pitch grass supports wet/dry roughness modulation for weather states.

---

## 6. Automated Headless Export & Validation Pipeline (`G1`/`G2`)

Executed via `/home/favl/.local/bin/blender --background <file.blend> --python assets/blender/scripts/validate_and_export.py -- --manifest assets/manifests/<id>.json`:

1. **Pre-export checks (fail exit code 1):**
   - Non-zero unapplied transforms (scale != 1,1,1 or rotation != 0,0,0).
   - Missing UV maps, inverted normals, zero-area faces, orphan bones, un-weighted vertices (>0%).
   - Missing/expired license metadata or missing SHA-256 entry in manifest.
   - Polygon count exceeding profile LOD budget.
   - Wrong ball radius (`!= 0.11 m ± 0.001 m`) or pitch collision plane deviating from `lib/league/laws.ts`.
2. **Automated outputs:**
   - Generate LOD0–LOD3 meshes (preserve UV seams and silhouette weights).
   - Generate simplified collision primitives (`UCX_*` convex hulls for goalposts/stadium barriers; pitch collision strictly flat at `y = 0`).
   - Export FBX using pinned axis flags verified against `UNREAL-INTEGRATION-CONTRACT.md` §2 (`UE.Yaw = -RadiansToDegrees(Sim.yaw)`) during the G2 orientation unit test + manifest SHA-256.
3. **UE5 headless import verification (G2+):**
   - Run UE `5.8.3` Python/Commandlet import validation confirming zero missing material slots, skeleton bind-pose match, collision shapes present, and successful `L_VerticalSlice_Training` load.

