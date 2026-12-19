"""Import Blender 5.3.1 animation FBX clips into UE 5.8.3 and build Pose Search DB via C++ helper.

Creates:
  /Game/Standread/Animations/{AS_Standread_Idle,AS_Standread_Jog,AS_Standread_Sprint,AS_Standread_Kick}
  /Game/Standread/MotionMatching/PSS_StandreadLocomotion (PoseSearchSchema)
  /Game/Standread/MotionMatching/PSD_StandreadLocomotion (PoseSearchDatabase, 4 clips)

Run:
  UnrealEditor-Cmd StandreadGame.uproject -ExecutePythonScript=Scripts/import_animations_and_posesearch.py -unattended -nop4 -nosplash -NullRHI
"""
from __future__ import annotations

from pathlib import Path

import unreal

REPO_ROOT = Path(__file__).resolve().parents[4]
ANIM_DIR = REPO_ROOT / "assets" / "exports" / "animations"
SKELETON_PATH = "/Game/Standread/SK_StandreadFootballer_Skeleton"
DEST_ANIMS = "/Game/Standread/Animations"
SCHEMA_PKG = "/Game/Standread/MotionMatching/PSS_StandreadLocomotion"
DB_PKG = "/Game/Standread/MotionMatching/PSD_StandreadLocomotion"

CLIP_NAMES = (
    "AS_Standread_Idle",
    "AS_Standread_Jog",
    "AS_Standread_Sprint",
    "AS_Standread_Kick",
)


def _import_anim_fbx(name: str, skeleton: unreal.Skeleton) -> unreal.AnimSequence:
    src = ANIM_DIR / f"{name}.fbx"
    if not src.exists():
        raise FileNotFoundError(f"Missing animation FBX: {src}")

    task = unreal.AssetImportTask()
    task.filename = str(src)
    task.destination_path = DEST_ANIMS
    task.destination_name = name
    task.replace_existing = True
    task.automated = True
    task.save = True

    opts = unreal.FbxImportUI()
    opts.import_mesh = False
    opts.import_materials = False
    opts.import_textures = False
    opts.import_animations = True
    opts.skeleton = skeleton
    opts.mesh_type_to_import = unreal.FBXImportType.FBXIT_ANIMATION
    task.options = opts

    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])

    asset_path = f"{DEST_ANIMS}/{name}"
    anim = unreal.EditorAssetLibrary.load_asset(asset_path)
    if anim is None or not isinstance(anim, unreal.AnimSequence):
        for p in task.imported_object_paths:
            cand = unreal.EditorAssetLibrary.load_asset(str(p))
            if isinstance(cand, unreal.AnimSequence):
                anim = cand
                break
    if anim is None or not isinstance(anim, unreal.AnimSequence):
        raise RuntimeError(f"Failed to import AnimSequence for {name} (paths={list(task.imported_object_paths)})")

    play_len = float(anim.get_play_length())
    unreal.EditorAssetLibrary.save_asset(anim.get_path_name().split(".")[0])
    unreal.log(f"STANDREAD_ANIM_IMPORTED: {anim.get_path_name()} length_s={play_len:.3f}")
    return anim


def main() -> None:
    skeleton = unreal.EditorAssetLibrary.load_asset(SKELETON_PATH)
    if skeleton is None or not isinstance(skeleton, unreal.Skeleton):
        raise RuntimeError(f"Skeleton not found: {SKELETON_PATH}")

    anims = [_import_anim_fbx(name, skeleton) for name in CLIP_NAMES]
    added_count = int(
        unreal.StandreadPoseSearchLibrary.build_locomotion_pose_search_assets(
            skeleton, anims, SCHEMA_PKG, DB_PKG
        )
    )
    if added_count != len(anims):
        raise RuntimeError(f"Expected {len(anims)} animations in PoseSearchDatabase, got {added_count}")

    unreal.log(
        f"STANDREAD_ANIM_POSESEARCH_DONE: clips={len(anims)} db_added={added_count} "
        f"schema={SCHEMA_PKG} db={DB_PKG}"
    )


if __name__ == "__main__":
    main()
