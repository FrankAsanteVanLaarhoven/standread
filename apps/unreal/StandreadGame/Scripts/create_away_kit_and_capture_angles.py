"""Create persistent /Game/Standread/M_Kit_Away.uasset and capture 3 UE 5.8.3 broadcast angles.

Exports 1280x720 PNGs to docs/standread-next/screenshots/:
  1. ue5-cam-broadcast-1280.png   (TV gantry broadcast view)
  2. ue5-cam-tactical-1280.png    (High overhead tactical view)
  3. ue5-cam-touchline-1280.png   (Low-angle touchline hero view near the ball)
"""
from __future__ import annotations

import math
import sys
from pathlib import Path

import unreal

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from capture_live_simhost_gpu import (  # noqa: E402
    MAP_PATH,
    OUT_DIR,
    _apply_snapshot_frame,
    _assign_materials_by_slot,
    _flush_shaders,
    _make_runtime_material,
    _record_live_simhost_snapshots,
    _sim_to_ue_pos,
)


def _create_persistent_away_kit() -> None:
    pkg = "/Game/Standread"
    name = "M_Kit_Away"
    full = f"{pkg}/{name}"
    existing = unreal.EditorAssetLibrary.load_asset(full)
    if existing:
        unreal.EditorAssetLibrary.delete_asset(full)

    factory = unreal.MaterialFactoryNew()
    mat = unreal.AssetToolsHelpers.get_asset_tools().create_asset(name, pkg, unreal.Material, factory)
    if mat is None:
        raise RuntimeError(f"Failed to create {full}")

    mel = unreal.MaterialEditingLibrary
    away_tex = unreal.EditorAssetLibrary.load_asset("/Game/Standread/Textures/T_Kit_Away")
    if away_tex is not None:
        ts = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -380, 0)
        ts.set_editor_property("texture", away_tex)
        mel.connect_material_property(ts, "RGB", unreal.MaterialProperty.MP_BASE_COLOR)
    else:
        base = mel.create_material_expression(mat, unreal.MaterialExpressionConstant3Vector, -300, 0)
        base.set_editor_property("constant", unreal.LinearColor(0.32, 0.015, 0.03, 1.0))
        mel.connect_material_property(base, "", unreal.MaterialProperty.MP_BASE_COLOR)

    rough = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -300, 140)
    rough.set_editor_property("r", 0.62)
    mel.connect_material_property(rough, "", unreal.MaterialProperty.MP_ROUGHNESS)

    mat.set_editor_property("used_with_skeletal_mesh", True)
    mel.recompile_material(mat)
    saved = unreal.EditorAssetLibrary.save_asset(full, only_if_is_dirty=False)
    if not saved:
        raise RuntimeError(f"Failed to save {full}")
    unreal.log(f"STANDREAD_SAVED_ASSET: {full}")


def _capture_angle(
    world,
    comp,
    rt,
    cam_actor,
    cam_loc: unreal.Vector,
    look_at: unreal.Vector,
    fov: float,
    out_filename: str,
) -> None:
    cam_rot = unreal.MathLibrary.find_look_at_rotation(cam_loc, look_at)
    cam_actor.set_actor_location_and_rotation(cam_loc, cam_rot, False, False)
    comp.set_editor_property("fov_angle", fov)
    for _ in range(3):
        comp.capture_scene()
        unreal.RenderingLibrary.read_render_target_pixel(world, rt, 640, 360)
    unreal.RenderingLibrary.export_render_target(world, rt, str(OUT_DIR), out_filename)
    unreal.log(f"STANDREAD_CAPTURED_ANGLE: {out_filename} loc=({cam_loc.x:.0f},{cam_loc.y:.0f},{cam_loc.z:.0f}) fov={fov}")


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    # Part A: Persistent M_Kit_Away material asset
    _create_persistent_away_kit()

    # Part B: Record 46 live V3 22-player snapshots from SimHost
    snaps = _record_live_simhost_snapshots(46)
    if len(snaps) < 46:
        raise RuntimeError(f"Expected 46 snapshots, got {len(snaps)}")
    frame_idx = 45
    snap = snaps[frame_idx]

    level_sys = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
    if not level_sys.load_level(MAP_PATH):
        raise RuntimeError(f"Failed to load map {MAP_PATH}")

    editor_actors = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    world = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world()

    for actor in editor_actors.get_all_level_actors():
        lbl = actor.get_actor_label()
        if lbl.startswith("Standread_Floodlight_N") or lbl.startswith("Standread_Floodlight_S"):
            sc = actor.get_component_by_class(unreal.SpotLightComponent)
            if sc:
                sc.set_editor_property("intensity", 24000.0)
        elif lbl == "Standread_Floodlight_Key":
            dc = actor.get_component_by_class(unreal.DirectionalLightComponent)
            if dc:
                dc.set_editor_property("intensity", 1.7)

    m_turf = _make_runtime_material("PM_Turf", (0.07, 0.32, 0.14), 0.85, "/Game/Standread/Textures/T_PitchTurf_Striped")
    m_line = _make_runtime_material("PM_Line", (0.92, 0.94, 0.96), 0.6)
    m_stand = _make_runtime_material("PM_Stand", (0.08, 0.11, 0.16), 0.8)
    m_roof = _make_runtime_material("PM_Roof", (0.14, 0.19, 0.26), 0.45)
    m_dugout = _make_runtime_material("PM_Dugout", (0.04, 0.16, 0.26), 0.35)
    m_led = _make_runtime_material("PM_LedBoard", (0.03, 0.45, 0.65), 0.25, "/Game/Standread/Textures/T_LedBoard_Standread")
    m_crowd = _make_runtime_material("PM_Crowd", (0.08, 0.12, 0.20), 0.82, "/Game/Standread/Textures/T_Crowd_Tiers")
    m_net = _make_runtime_material("PM_GoalNet", (0.86, 0.90, 0.94), 0.75)
    m_flag = _make_runtime_material("PM_CornerFlag", (0.04, 0.72, 0.92), 0.45)
    m_ball = _make_runtime_material("PM_Ball", (0.95, 0.96, 0.98), 0.35, "/Game/Standread/Textures/T_StandreadBall_Panels")

    m_kit_home = _make_runtime_material("PM_KitHome", (0.04, 0.56, 0.84), 0.6, "/Game/Standread/Textures/T_Kit_Home", skeletal=True)
    m_kit_away = unreal.EditorAssetLibrary.load_asset("/Game/Standread/M_Kit_Away")
    m_skin = _make_runtime_material("PM_Skin", (0.48, 0.30, 0.20), 0.5, None, skeletal=True)
    m_shorts = _make_runtime_material("PM_Shorts", (0.04, 0.08, 0.14), 0.7, None, skeletal=True)
    m_socks = _make_runtime_material("PM_Socks", (0.92, 0.95, 0.98), 0.72, None, skeletal=True)
    m_boots = _make_runtime_material("PM_Boots", (0.06, 0.72, 0.51), 0.32, None, skeletal=True)

    stadium_mesh = unreal.EditorAssetLibrary.load_asset("/Game/Standread/SM_StandreadArenaOne")
    ball_mesh = unreal.EditorAssetLibrary.load_asset("/Game/Standread/SM_StandreadBall")
    player_mesh = unreal.EditorAssetLibrary.load_asset("/Game/Standread/SK_StandreadFootballer")
    anim_idle = unreal.EditorAssetLibrary.load_asset("/Game/Standread/Animations/AS_Standread_Idle")
    anim_jog = unreal.EditorAssetLibrary.load_asset("/Game/Standread/Animations/AS_Standread_Jog")
    anim_sprint = unreal.EditorAssetLibrary.load_asset("/Game/Standread/Animations/AS_Standread_Sprint")

    stadium_actor = editor_actors.spawn_actor_from_class(unreal.StaticMeshActor, unreal.Vector(0, 0, 0), unreal.Rotator(0, 0, 0))
    if stadium_actor and stadium_mesh:
        smc = stadium_actor.static_mesh_component
        smc.set_static_mesh(stadium_mesh)
        _assign_materials_by_slot(smc, {
            "Turf": m_turf, "PitchLine": m_line, "Line": m_line, "GoalPost": m_line, "Post": m_line,
            "GoalNet": m_net, "Net": m_net, "CornerFlag": m_flag, "Flag": m_flag,
            "LedBoard": m_led, "Led": m_led, "Crowd": m_crowd,
            "StandConcrete": m_stand, "Concrete": m_stand, "RoofSteel": m_roof, "Roof": m_roof,
            "Dugout": m_dugout, "Bench": m_dugout, "Floodlight": m_line,
        }, m_stand)

    ball_actor = editor_actors.spawn_actor_from_class(unreal.StaticMeshActor, unreal.Vector(0, 0, 14.0), unreal.Rotator(0, 0, 0))
    if ball_actor and ball_mesh:
        bmc = ball_actor.static_mesh_component
        bmc.set_static_mesh(ball_mesh)
        bmc.set_material(0, m_ball)

    player_actors: dict[str, object] = {}
    active_clip: dict[str, object] = {}
    for p in snap["players"]:
        pid = str(p["id"])
        is_home = str(p.get("side", "home")) == "home"
        pa = editor_actors.spawn_actor_from_class(
            unreal.SkeletalMeshActor,
            _sim_to_ue_pos(float(p["x"]), 0.0, float(p["z"])),
            unreal.Rotator(roll=0.0, pitch=0.0, yaw=-math.degrees(float(p["yaw"]))),
        )
        if pa and player_mesh:
            skc = pa.skeletal_mesh_component
            skc.set_skeletal_mesh_asset(player_mesh)
            skc.set_animation_mode(unreal.AnimationMode.ANIMATION_SINGLE_NODE)
            if anim_idle:
                skc.set_animation(anim_idle)
                active_clip[pid] = anim_idle
            _assign_materials_by_slot(skc, {
                "Kit": m_kit_home if is_home else m_kit_away,
                "Shorts": m_shorts, "Skin": m_skin, "Socks": m_socks, "Boots": m_boots,
            }, m_kit_home if is_home else m_kit_away)
            player_actors[pid] = pa

    _apply_snapshot_frame(snap, frame_idx, ball_actor, player_actors, active_clip, anim_idle, anim_jog, anim_sprint)
    _flush_shaders()

    cap_actor = editor_actors.spawn_actor_from_class(unreal.SceneCapture2D, unreal.Vector(0, 6200, 3150), unreal.Rotator(0, 0, 0))
    if not cap_actor:
        raise RuntimeError("Failed to spawn SceneCapture2D")
    comp = cap_actor.capture_component2d
    comp.set_editor_property("capture_source", unreal.SceneCaptureSource.SCS_FINAL_COLOR_LDR)
    comp.set_editor_property("capture_every_frame", False)
    comp.set_editor_property("capture_on_movement", False)

    rt = unreal.RenderingLibrary.create_render_target2d(world, 1280, 720, unreal.TextureRenderTargetFormat.RTF_RGBA8)
    comp.set_editor_property("texture_target", rt)

    b = snap["ball"]
    ball_ue = _sim_to_ue_pos(float(b["x"]), max(0.11, float(b["y"])), float(b["z"]))

    # 1. Broadcast TV gantry
    _capture_angle(world, comp, rt, cap_actor, unreal.Vector(0.0, 6200.0, 3150.0), unreal.Vector(0.0, 0.0, 60.0), 62.0, "ue5-cam-broadcast-1280.png")
    # 2. High Tactical Overhead
    _capture_angle(world, comp, rt, cap_actor, unreal.Vector(0.0, 1200.0, 9400.0), unreal.Vector(0.0, 0.0, 0.0), 68.0, "ue5-cam-tactical-1280.png")
    # 3. Low-angle Touchline Hero near ball
    hero_loc = unreal.Vector(ball_ue.x - 700.0, ball_ue.y + 1150.0, 260.0)
    hero_look = unreal.Vector(ball_ue.x, ball_ue.y, 85.0)
    _capture_angle(world, comp, rt, cap_actor, hero_loc, hero_look, 50.0, "ue5-cam-touchline-1280.png")


if __name__ == "__main__":
    main()

