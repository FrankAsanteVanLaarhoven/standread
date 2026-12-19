"""Generate 4 original 30 FPS football locomotion animations on SK_StandreadFootballer_Armature (Blender 5.3.1).

Exports animation-only FBX files into assets/exports/animations/ without modifying
the base character .blend file, and writes assets/manifests/standread_animations_v1.json.

Run:
  blender --background --python-exit-code 1 --python assets/blender/scripts/generate_animations.py
"""
from __future__ import annotations

import hashlib
import json
import math
from pathlib import Path

import bpy

REPO_ROOT = Path(__file__).resolve().parents[3]
BASE_BLEND = REPO_ROOT / "assets" / "blender" / "characters" / "standread_footballer_v1.blend"
OUT_DIR = REPO_ROOT / "assets" / "exports" / "animations"
MANIFEST_PATH = REPO_ROOT / "assets" / "manifests" / "standread_animations_v1.json"
FPS = 30


def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def _reset_pose(arm_obj: bpy.types.Object) -> None:
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "XYZ"
        pb.rotation_euler = (0.0, 0.0, 0.0)
        pb.location = (0.0, 0.0, 0.0)
        pb.scale = (1.0, 1.0, 1.0)


def _key_bone_rot(arm_obj: bpy.types.Object, bone_name: str, frame: int, rx_deg: float = 0.0, ry_deg: float = 0.0, rz_deg: float = 0.0) -> None:
    pb = arm_obj.pose.bones.get(bone_name)
    if pb is None:
        return
    pb.rotation_mode = "XYZ"
    pb.rotation_euler = (math.radians(rx_deg), math.radians(ry_deg), math.radians(rz_deg))
    pb.keyframe_insert(data_path="rotation_euler", frame=frame)


def _key_bone_loc(arm_obj: bpy.types.Object, bone_name: str, frame: int, lx: float = 0.0, ly: float = 0.0, lz: float = 0.0) -> None:
    pb = arm_obj.pose.bones.get(bone_name)
    if pb is None:
        return
    pb.location = (lx, ly, lz)
    pb.keyframe_insert(data_path="location", frame=frame)


def _make_action(arm_obj: bpy.types.Object, name: str, frame_end: int) -> bpy.types.Action:
    _reset_pose(arm_obj)
    if arm_obj.animation_data is None:
        arm_obj.animation_data_create()
    action = bpy.data.actions.new(name=name)
    arm_obj.animation_data.action = action
    bpy.context.scene.frame_start = 1
    bpy.context.scene.frame_end = frame_end
    bpy.context.scene.render.fps = FPS
    return action


def _build_idle(arm_obj: bpy.types.Object) -> tuple[bpy.types.Action, int, str]:
    frames = 60
    action = _make_action(arm_obj, "AS_Standread_Idle", frames)
    for f in range(1, frames + 1):
        # Use /frames (not /(frames-1)) so loop wraps seamlessly with zero duplicate pose
        t = (f - 1) / float(frames) * 2.0 * math.pi
        breath = math.sin(t)
        shift = math.sin(t)
        _key_bone_loc(arm_obj, "pelvis", f, 0.0, shift * 0.015, breath * 0.012)
        _key_bone_rot(arm_obj, "spine_01", f, 0.0, 2.0 + breath * 2.5, shift * 1.5)
        _key_bone_rot(arm_obj, "spine_02", f, 0.0, breath * 1.8, -shift * 1.2)
        _key_bone_rot(arm_obj, "head", f, 0.0, -breath * 1.2, shift * 2.0)
        _key_bone_rot(arm_obj, "upperarm_l", f, 0.0, 4.0 + breath * 2.0, 0.0)
        _key_bone_rot(arm_obj, "upperarm_r", f, 0.0, 4.0 - breath * 2.0, 0.0)
        _key_bone_rot(arm_obj, "lowerarm_l", f, 0.0, 14.0, 0.0)
        _key_bone_rot(arm_obj, "lowerarm_r", f, 0.0, 14.0, 0.0)
        _key_bone_rot(arm_obj, "thigh_l", f, 0.0, -5.0, 0.0)
        _key_bone_rot(arm_obj, "thigh_r", f, 0.0, -5.0, 0.0)
        _key_bone_rot(arm_obj, "calf_l", f, 0.0, 8.0, 0.0)
        _key_bone_rot(arm_obj, "calf_r", f, 0.0, 8.0, 0.0)
    return action, frames, "idle"


def _build_jog(arm_obj: bpy.types.Object) -> tuple[bpy.types.Action, int, str]:
    frames = 30
    action = _make_action(arm_obj, "AS_Standread_Jog", frames)
    for f in range(1, frames + 1):
        phase = (f - 1) / float(frames) * 2.0 * math.pi
        s = math.sin(phase)
        bob = abs(math.cos(phase)) * 0.045
        _key_bone_loc(arm_obj, "pelvis", f, 0.0, 0.0, bob)
        _key_bone_rot(arm_obj, "spine_01", f, 0.0, 7.0, -s * 4.0)
        _key_bone_rot(arm_obj, "spine_02", f, 0.0, 3.0, s * 5.0)
        _key_bone_rot(arm_obj, "thigh_l", f, 0.0, s * 28.0, 0.0)
        _key_bone_rot(arm_obj, "thigh_r", f, 0.0, -s * 28.0, 0.0)
        _key_bone_rot(arm_obj, "calf_l", f, 0.0, max(0.0, math.cos(phase)) * 45.0, 0.0)
        _key_bone_rot(arm_obj, "calf_r", f, 0.0, max(0.0, -math.cos(phase)) * 45.0, 0.0)
        _key_bone_rot(arm_obj, "upperarm_l", f, 0.0, -s * 22.0, 0.0)
        _key_bone_rot(arm_obj, "upperarm_r", f, 0.0, s * 22.0, 0.0)
        _key_bone_rot(arm_obj, "lowerarm_l", f, 0.0, 35.0, 0.0)
        _key_bone_rot(arm_obj, "lowerarm_r", f, 0.0, 35.0, 0.0)
    return action, frames, "locomotion_jog"


def _build_sprint(arm_obj: bpy.types.Object) -> tuple[bpy.types.Action, int, str]:
    frames = 24
    action = _make_action(arm_obj, "AS_Standread_Sprint", frames)
    for f in range(1, frames + 1):
        phase = (f - 1) / float(frames) * 2.0 * math.pi
        s = math.sin(phase)
        bob = abs(math.cos(phase)) * 0.075
        _key_bone_loc(arm_obj, "pelvis", f, 0.0, 0.0, bob)
        _key_bone_rot(arm_obj, "spine_01", f, 0.0, 14.0, -s * 6.0)
        _key_bone_rot(arm_obj, "spine_02", f, 0.0, 6.0, s * 8.0)
        _key_bone_rot(arm_obj, "head", f, 0.0, -10.0, 0.0)
        _key_bone_rot(arm_obj, "thigh_l", f, 0.0, s * 52.0, 0.0)
        _key_bone_rot(arm_obj, "thigh_r", f, 0.0, -s * 52.0, 0.0)
        _key_bone_rot(arm_obj, "calf_l", f, 0.0, max(0.0, math.cos(phase)) * 78.0, 0.0)
        _key_bone_rot(arm_obj, "calf_r", f, 0.0, max(0.0, -math.cos(phase)) * 78.0, 0.0)
        _key_bone_rot(arm_obj, "upperarm_l", f, 0.0, -s * 45.0, 0.0)
        _key_bone_rot(arm_obj, "upperarm_r", f, 0.0, s * 45.0, 0.0)
        _key_bone_rot(arm_obj, "lowerarm_l", f, 0.0, 75.0, 0.0)
        _key_bone_rot(arm_obj, "lowerarm_r", f, 0.0, 75.0, 0.0)
    return action, frames, "locomotion_sprint"


def _build_kick(arm_obj: bpy.types.Object) -> tuple[bpy.types.Action, int, str]:
    frames = 30
    action = _make_action(arm_obj, "AS_Standread_Kick", frames)
    for f in range(1, frames + 1):
        u = (f - 1) / (frames - 1)  # 0..1
        if u < 0.35:
            # Wind-up phase
            k = u / 0.35
            thigh_r = -42.0 * k
            calf_r = 68.0 * k
            spine_twist = -18.0 * k
            lean = -8.0 * k
        elif u < 0.60:
            # Strike / contact phase
            k = (u - 0.35) / 0.25
            thigh_r = -42.0 + 100.0 * k  # -> +58 deg follow-through
            calf_r = 68.0 * (1.0 - k)
            spine_twist = -18.0 + 34.0 * k
            lean = -8.0 + 16.0 * k
        else:
            # Recovery phase
            k = (u - 0.60) / 0.40
            thigh_r = 58.0 * (1.0 - k)
            calf_r = 12.0 * (1.0 - k)
            spine_twist = 16.0 * (1.0 - k)
            lean = 8.0 * (1.0 - k)

        _key_bone_loc(arm_obj, "pelvis", f, 0.0, 0.0, -0.04 * math.sin(u * math.pi))
        _key_bone_rot(arm_obj, "spine_01", f, 0.0, lean, 0.0)
        _key_bone_rot(arm_obj, "spine_02", f, 0.0, lean * 0.4, spine_twist)
        _key_bone_rot(arm_obj, "thigh_l", f, 0.0, -10.0 * math.sin(u * math.pi), 0.0)
        _key_bone_rot(arm_obj, "calf_l", f, 0.0, 14.0 * math.sin(u * math.pi), 0.0)
        _key_bone_rot(arm_obj, "thigh_r", f, 0.0, thigh_r, 0.0)
        _key_bone_rot(arm_obj, "calf_r", f, 0.0, calf_r, 0.0)
        _key_bone_rot(arm_obj, "upperarm_l", f, 0.0, 26.0 * math.sin(u * math.pi), -15.0 * math.sin(u * math.pi))
        _key_bone_rot(arm_obj, "upperarm_r", f, 0.0, -24.0 * math.sin(u * math.pi), 10.0 * math.sin(u * math.pi))
    return action, frames, "action_kick"


def _export_action_fbx(arm_obj: bpy.types.Object, action: bpy.types.Action, frames: int, out_path: Path) -> None:
    bpy.ops.object.select_all(action="DESELECT")
    arm_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj
    arm_obj.animation_data.action = action
    bpy.context.scene.frame_start = 1
    bpy.context.scene.frame_end = frames
    bpy.ops.export_scene.fbx(
        filepath=str(out_path),
        use_selection=True,
        object_types={"ARMATURE"},
        bake_anim=True,
        bake_anim_use_all_actions=False,
        bake_anim_use_nla_strips=False,
        bake_anim_force_startend_keying=True,
        add_leaf_bones=False,
        axis_forward="-Z",
        axis_up="Y",
        apply_unit_scale=True,
        bake_space_transform=False,
    )


def main() -> None:
    if not BASE_BLEND.exists():
        raise FileNotFoundError(f"Base character blend missing: {BASE_BLEND}")
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    MANIFEST_PATH.parent.mkdir(parents=True, exist_ok=True)

    bpy.ops.wm.open_mainfile(filepath=str(BASE_BLEND))
    arm_obj = bpy.data.objects.get("SK_StandreadFootballer_Armature")
    if arm_obj is None or arm_obj.type != "ARMATURE":
        raise RuntimeError("SK_StandreadFootballer_Armature not found in base blend file")

    bone_count = len(arm_obj.data.bones)
    builders = (_build_idle, _build_jog, _build_sprint, _build_kick)
    clips = []
    for builder in builders:
        action, frames, category = builder(arm_obj)
        out_path = OUT_DIR / f"{action.name}.fbx"
        _export_action_fbx(arm_obj, action, frames, out_path)
        size_bytes = out_path.stat().st_size
        if size_bytes < 4096:
            raise RuntimeError(f"Exported FBX unexpectedly small: {out_path} ({size_bytes} bytes)")
        clips.append({
            "name": action.name,
            "file": f"assets/exports/animations/{action.name}.fbx",
            "sha256": _sha256(out_path),
            "sizeBytes": size_bytes,
            "frames": frames,
            "durationSec": round(frames / FPS, 3),
            "category": category,
        })
        print(f"STANDREAD_ANIM_EXPORTED: {action.name} frames={frames} bytes={size_bytes}")

    manifest = {
        "schemaVersion": "1.0",
        "provenance": "original-standread-blender-5.3.1",
        "sourceBlend": "assets/blender/characters/standread_footballer_v1.blend",
        "armatureName": arm_obj.name,
        "skeletonBones": bone_count,
        "fps": FPS,
        "clipCount": len(clips),
        "clips": clips,
    }
    MANIFEST_PATH.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"PASS: wrote {MANIFEST_PATH} ({len(clips)} clips, {bone_count} bones)")


if __name__ == "__main__":
    main()

