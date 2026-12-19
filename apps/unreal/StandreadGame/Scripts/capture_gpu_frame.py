"""Headless RTX 4080 SUPER Vulkan GPU offscreen render capture for Standread Arena One (UE 5.8.3).

Loads /Game/Maps/L_VerticalSlice_Training, spawns temporary preview actors WITHOUT modifying
the saved .umap, captures a 1280x720 broadcast frame via SceneCapture2D, and exports it to
docs/standread-next/screenshots/ue5-arena-one-1280.png.
"""
from __future__ import annotations

import time
from pathlib import Path

import unreal

REPO_ROOT = Path(__file__).resolve().parents[4]
OUT_DIR = REPO_ROOT / "docs" / "standread-next" / "screenshots"
OUT_BASE = "ue5-arena-one-1280.png"
MAP_PATH = "/Game/Maps/L_VerticalSlice_Training"


def _make_runtime_material(name: str, color: tuple[float, float, float], roughness: float, tex_path: str | None = None) -> unreal.Material:
    pkg = "/Game/Standread/PreviewMats"
    full = f"{pkg}/{name}"
    existing = unreal.EditorAssetLibrary.load_asset(full)
    if existing:
        unreal.EditorAssetLibrary.delete_asset(full)
    factory = unreal.MaterialFactoryNew()
    mat = unreal.AssetToolsHelpers.get_asset_tools().create_asset(name, pkg, unreal.Material, factory)
    mel = unreal.MaterialEditingLibrary
    if tex_path:
        tex = unreal.EditorAssetLibrary.load_asset(tex_path)
        if tex:
            sample = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -360, 0)
            sample.set_editor_property("texture", tex)
            mel.connect_material_property(sample, "RGB", unreal.MaterialProperty.MP_BASE_COLOR)
    else:
        const = mel.create_material_expression(mat, unreal.MaterialExpressionConstant3Vector, -300, 0)
        const.set_editor_property("constant", unreal.LinearColor(color[0], color[1], color[2], 1.0))
        mel.connect_material_property(const, "", unreal.MaterialProperty.MP_BASE_COLOR)
    rnode = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -300, 140)
    rnode.set_editor_property("r", roughness)
    mel.connect_material_property(rnode, "", unreal.MaterialProperty.MP_ROUGHNESS)
    mel.recompile_material(mat)
    return mat


def _assign_materials_by_slot(comp, slot_map: dict[str, unreal.Material], fallback: unreal.Material) -> None:
    names = list(comp.get_material_slot_names())
    for idx, sname in enumerate(names):
        key = str(sname)
        chosen = fallback
        for pat, mat in slot_map.items():
            if pat in key:
                chosen = mat
                break
        comp.set_material(idx, chosen)


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    level_sys = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
    if not level_sys.load_level(MAP_PATH):
        raise RuntimeError(f"Failed to load map {MAP_PATH}")

    editor_actors = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    world = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world()

    # Tone down lights in-memory (map NOT saved) for clean broadcast exposure
    for actor in editor_actors.get_all_level_actors():
        lbl = actor.get_actor_label()
        if lbl.startswith("Standread_Floodlight_N") or lbl.startswith("Standread_Floodlight_S"):
            sc = actor.get_component_by_class(unreal.SpotLightComponent)
            if sc:
                sc.set_editor_property("intensity", 45000.0)
        elif lbl == "Standread_Floodlight_Key":
            dc = actor.get_component_by_class(unreal.DirectionalLightComponent)
            if dc:
                dc.set_editor_property("intensity", 2.2)

    # Create explicit compiled PBR preview materials (guarantees zero WorldGridMaterial checkerboard)
    m_turf = _make_runtime_material("PM_Turf", (0.07, 0.32, 0.14), 0.85, "/Game/Standread/Textures/T_PitchTurf_Striped")
    m_line = _make_runtime_material("PM_Line", (0.92, 0.94, 0.96), 0.6)
    m_stand = _make_runtime_material("PM_Stand", (0.08, 0.11, 0.16), 0.8)
    m_roof = _make_runtime_material("PM_Roof", (0.14, 0.19, 0.26), 0.45)
    m_dugout = _make_runtime_material("PM_Dugout", (0.04, 0.16, 0.26), 0.35)
    m_kit_home = _make_runtime_material("PM_KitHome", (0.04, 0.56, 0.84), 0.6, "/Game/Standread/Textures/T_Kit_Home")
    m_kit_away = _make_runtime_material("PM_KitAway", (0.88, 0.18, 0.28), 0.6)
    m_skin = _make_runtime_material("PM_Skin", (0.48, 0.30, 0.20), 0.5)
    m_shorts = _make_runtime_material("PM_Shorts", (0.04, 0.08, 0.14), 0.7)
    m_ball = _make_runtime_material("PM_Ball", (0.95, 0.96, 0.98), 0.35, "/Game/Standread/Textures/T_StandreadBall_Panels")

    stadium_mesh = unreal.EditorAssetLibrary.load_asset("/Game/Standread/SM_StandreadArenaOne")
    ball_mesh = unreal.EditorAssetLibrary.load_asset("/Game/Standread/SM_StandreadBall")
    player_mesh = unreal.EditorAssetLibrary.load_asset("/Game/Standread/SK_StandreadFootballer")

    stadium_actor = editor_actors.spawn_actor_from_class(unreal.StaticMeshActor, unreal.Vector(0, 0, 0), unreal.Rotator(0, 0, 0))
    if stadium_actor and stadium_mesh:
        smc = stadium_actor.static_mesh_component
        smc.set_static_mesh(stadium_mesh)
        _assign_materials_by_slot(smc, {
            "Turf": m_turf, "Line": m_line, "Post": m_line,
            "Concrete": m_stand, "Roof": m_roof, "Dugout": m_dugout, "Floodlight": m_line,
        }, m_stand)

    ball_actor = editor_actors.spawn_actor_from_class(unreal.StaticMeshActor, unreal.Vector(0, 0, 14.0), unreal.Rotator(0, 0, 0))
    if ball_actor and ball_mesh:
        bmc = ball_actor.static_mesh_component
        bmc.set_static_mesh(ball_mesh)
        bmc.set_material(0, m_ball)

    positions = [
        (-2400.0, 0.0, 0.0, True),
        (-1300.0, -1200.0, 0.0, True),
        (-1300.0, 1200.0, 0.0, True),
        (-450.0, -520.0, 0.0, True),
        (-220.0, 320.0, 0.0, True),
        (2400.0, 0.0, 180.0, False),
        (1300.0, -1200.0, 180.0, False),
        (1300.0, 1200.0, 180.0, False),
        (450.0, 520.0, 180.0, False),
        (220.0, -320.0, 180.0, False),
    ]
    if player_mesh:
        for px, py, yaw, is_home in positions:
            pa = editor_actors.spawn_actor_from_class(unreal.SkeletalMeshActor, unreal.Vector(px, py, 0.0), unreal.Rotator(0.0, yaw, 0.0))
            if pa:
                skc = pa.skeletal_mesh_component
                skc.set_skeletal_mesh_asset(player_mesh)
                _assign_materials_by_slot(skc, {
                    "Kit": m_kit_home if is_home else m_kit_away,
                    "Shorts": m_shorts, "Skin": m_skin, "Socks": m_line, "Boots": m_dugout,
                }, m_kit_home if is_home else m_kit_away)

    rt = unreal.RenderingLibrary.create_render_target2d(world, 1280, 720, unreal.TextureRenderTargetFormat.RTF_RGBA8)
    cam_loc = unreal.Vector(-350.0, 5400.0, 2750.0)
    cam_rot = unreal.MathLibrary.find_look_at_rotation(cam_loc, unreal.Vector(0.0, -150.0, 80.0))
    cap_actor = editor_actors.spawn_actor_from_class(unreal.SceneCapture2D, cam_loc, cam_rot)
    if not cap_actor:
        raise RuntimeError("Failed to spawn SceneCapture2D")

    comp = cap_actor.capture_component2d
    comp.set_editor_property("texture_target", rt)
    comp.set_editor_property("fov_angle", 60.0)
    comp.set_editor_property("capture_source", unreal.SceneCaptureSource.SCS_FINAL_COLOR_LDR)
    comp.set_editor_property("capture_every_frame", False)
    comp.set_editor_property("capture_on_movement", False)

    t0 = time.perf_counter()
    comp.capture_scene()
    t1 = time.perf_counter()
    comp.capture_scene()
    capture_ms = round((time.perf_counter() - t1) * 1000.0, 2)
    warmup_ms = round((t1 - t0) * 1000.0, 2)

    unreal.RenderingLibrary.export_render_target(world, rt, str(OUT_DIR), OUT_BASE)
    unreal.log(f"STANDREAD_GPU_CAPTURE_DONE: dir={OUT_DIR} name={OUT_BASE} warmup_ms={warmup_ms} capture_ms={capture_ms}")


if __name__ == "__main__":
    main()
