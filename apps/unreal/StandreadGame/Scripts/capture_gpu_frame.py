"""Headless RTX 4080 SUPER Vulkan GPU offscreen render capture & 1080p benchmark for Standread Arena One (UE 5.8.3).

Loads /Game/Maps/L_VerticalSlice_Training, spawns temporary preview actors (11v11 kickoff formation,
zero saved changes to the .umap), compiles all static and skeletal PBR preview materials before
rendering, captures docs/standread-next/screenshots/ue5-arena-one-1280.png (1280x720), and executes
a 60-frame 1920x1080 Vulkan offscreen benchmark written to
docs/standread-next/benchmarks/ue5-rtx4080-1080p.json.
"""
from __future__ import annotations

import json
import subprocess
import time
from datetime import datetime, timezone
from pathlib import Path

import unreal

REPO_ROOT = Path(__file__).resolve().parents[4]
OUT_DIR = REPO_ROOT / "docs" / "standread-next" / "screenshots"
BENCH_DIR = REPO_ROOT / "docs" / "standread-next" / "benchmarks"
OUT_BASE = "ue5-arena-one-1280.png"
BENCH_JSON = BENCH_DIR / "ue5-rtx4080-1080p.json"
MAP_PATH = "/Game/Maps/L_VerticalSlice_Training"


def _query_gpu_metadata() -> dict[str, str]:
    try:
        out = subprocess.check_output(
            ["nvidia-smi", "--query-gpu=name,driver_version,memory.total", "--format=csv,noheader"],
            text=True,
            timeout=5,
        ).strip()
        parts = [p.strip() for p in out.split(",")]
        return {
            "gpuName": parts[0] if len(parts) > 0 else "unknown",
            "driverVersion": parts[1] if len(parts) > 1 else "unknown",
            "vramTotal": parts[2] if len(parts) > 2 else "unknown",
        }
    except Exception:
        return {"gpuName": "unknown", "driverVersion": "unknown", "vramTotal": "unknown"}


def _make_runtime_material(
    name: str,
    color: tuple[float, float, float],
    roughness: float,
    tex_path: str | None = None,
    skeletal: bool = False,
) -> unreal.Material:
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
    else:
        const = mel.create_material_expression(mat, unreal.MaterialExpressionConstant3Vector, -300, 0)
        const.set_editor_property("constant", unreal.LinearColor(color[0], color[1], color[2], 1.0))
        mel.connect_material_property(const, "", unreal.MaterialProperty.MP_BASE_COLOR)
    rnode = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -300, 140)
    rnode.set_editor_property("r", roughness)
    mel.connect_material_property(rnode, "", unreal.MaterialProperty.MP_ROUGHNESS)

    # Set skeletal mesh usage flag BEFORE recompiling so UE does not drop frame-1 skeletal draws.
    if skeletal:
        mat.set_editor_property("used_with_skeletal_mesh", True)

    mel.recompile_material(mat)
    return mat


def _assign_materials_by_slot(
    comp,
    slot_map: dict[str, unreal.Material],
    fallback: unreal.Material,
    label: str,
) -> list[str]:
    names = [str(n) for n in comp.get_material_slot_names()]
    matched_log = []
    for idx, key in enumerate(names):
        low = key.lower()
        chosen = fallback
        chosen_pat = "FALLBACK"
        for pat, mat in slot_map.items():
            if pat.lower() in low:
                chosen = mat
                chosen_pat = pat
                break
        comp.set_material(idx, chosen)
        matched_log.append(f"{idx}:{key}->{chosen_pat}")
    unreal.log(f"STANDREAD_SLOT_MAP[{label}]: {', '.join(matched_log)}")
    return names


def _flush_shaders() -> None:
    try:
        acm = unreal.AssetCompilingManager.get_asset_compiling_manager()
        if acm is not None:
            acm.finish_all_compilation()
            unreal.log("STANDREAD_SHADER_FLUSH: AssetCompilingManager.finish_all_compilation() complete")
    except Exception as exc:
        unreal.log_warning(f"STANDREAD_SHADER_FLUSH skipped: {exc}")


def _percentile(sorted_vals: list[float], pct: float) -> float:
    if not sorted_vals:
        return 0.0
    k = (len(sorted_vals) - 1) * (pct / 100.0)
    f = int(k)
    c = min(f + 1, len(sorted_vals) - 1)
    if f == c:
        return sorted_vals[f]
    return sorted_vals[f] + (sorted_vals[c] - sorted_vals[f]) * (k - f)


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    BENCH_DIR.mkdir(parents=True, exist_ok=True)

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

    # Static stadium/prop materials
    m_turf = _make_runtime_material("PM_Turf", (0.07, 0.32, 0.14), 0.85, "/Game/Standread/Textures/T_PitchTurf_Striped")
    m_line = _make_runtime_material("PM_Line", (0.92, 0.94, 0.96), 0.6)
    m_stand = _make_runtime_material("PM_Stand", (0.08, 0.11, 0.16), 0.8)
    m_roof = _make_runtime_material("PM_Roof", (0.14, 0.19, 0.26), 0.45)
    m_dugout = _make_runtime_material("PM_Dugout", (0.04, 0.16, 0.26), 0.35)
    m_ball = _make_runtime_material("PM_Ball", (0.95, 0.96, 0.98), 0.35, "/Game/Standread/Textures/T_StandreadBall_Panels")

    # Skeletal footballer materials (used_with_skeletal_mesh=True BEFORE recompile)
    m_kit_home = _make_runtime_material("PM_KitHome", (0.04, 0.56, 0.84), 0.6, "/Game/Standread/Textures/T_Kit_Home", skeletal=True)
    m_kit_away = _make_runtime_material("PM_KitAway", (0.88, 0.16, 0.26), 0.6, None, skeletal=True)
    m_skin = _make_runtime_material("PM_Skin", (0.48, 0.30, 0.20), 0.5, None, skeletal=True)
    m_shorts = _make_runtime_material("PM_Shorts", (0.04, 0.08, 0.14), 0.7, None, skeletal=True)
    m_socks = _make_runtime_material("PM_Socks", (0.92, 0.95, 0.98), 0.72, None, skeletal=True)
    m_boots = _make_runtime_material("PM_Boots", (0.06, 0.72, 0.51), 0.32, None, skeletal=True)

    stadium_mesh = unreal.EditorAssetLibrary.load_asset("/Game/Standread/SM_StandreadArenaOne")
    ball_mesh = unreal.EditorAssetLibrary.load_asset("/Game/Standread/SM_StandreadBall")
    player_mesh = unreal.EditorAssetLibrary.load_asset("/Game/Standread/SK_StandreadFootballer")

    stadium_actor = editor_actors.spawn_actor_from_class(unreal.StaticMeshActor, unreal.Vector(0, 0, 0), unreal.Rotator(0, 0, 0))
    if stadium_actor and stadium_mesh:
        smc = stadium_actor.static_mesh_component
        smc.set_static_mesh(stadium_mesh)
        _assign_materials_by_slot(
            smc,
            {
                "Turf": m_turf,
                "PitchLine": m_line,
                "Line": m_line,
                "GoalPost": m_line,
                "Post": m_line,
                "StandConcrete": m_stand,
                "Concrete": m_stand,
                "RoofSteel": m_roof,
                "Roof": m_roof,
                "Dugout": m_dugout,
                "Bench": m_dugout,
                "Floodlight": m_line,
            },
            m_stand,
            "SM_StandreadArenaOne",
        )

    ball_actor = editor_actors.spawn_actor_from_class(unreal.StaticMeshActor, unreal.Vector(0, 0, 14.0), unreal.Rotator(0, 0, 0))
    if ball_actor and ball_mesh:
        bmc = ball_actor.static_mesh_component
        bmc.set_static_mesh(ball_mesh)
        bmc.set_material(0, m_ball)

    # Full 11v11 kickoff formation (4-3-3 vs 4-3-3, pitch coords in cm)
    home_11 = [
        (-4500.0, 0.0),      # GK
        (-3200.0, -2000.0),  # LB
        (-3400.0, -700.0),   # LCB
        (-3400.0, 700.0),    # RCB
        (-3200.0, 2000.0),   # RB
        (-2050.0, 0.0),      # DM
        (-1550.0, -1050.0),  # LCM
        (-1550.0, 1050.0),   # RCM
        (-450.0, -1850.0),   # LW
        (-260.0, 0.0),       # ST
        (-450.0, 1850.0),    # RW
    ]
    away_11 = [(-x, -y) for (x, y) in home_11]
    positions = [(x, y, 0.0, True) for (x, y) in home_11] + [(x, y, 180.0, False) for (x, y) in away_11]

    spawned_players = 0
    if player_mesh:
        for idx, (px, py, yaw, is_home) in enumerate(positions):
            # Use keyword args: positional Rotator(roll, pitch, yaw) would pitch away players underground!
            pa = editor_actors.spawn_actor_from_class(
                unreal.SkeletalMeshActor,
                unreal.Vector(px, py, 0.0),
                unreal.Rotator(roll=0.0, pitch=0.0, yaw=yaw),
            )
            if pa:
                skc = pa.skeletal_mesh_component
                skc.set_skeletal_mesh_asset(player_mesh)
                _assign_materials_by_slot(
                    skc,
                    {
                        "Kit": m_kit_home if is_home else m_kit_away,
                        "Shorts": m_shorts,
                        "Skin": m_skin,
                        "Socks": m_socks,
                        "Boots": m_boots,
                    },
                    m_kit_home if is_home else m_kit_away,
                    f"SK_Player_{idx}" if idx == 0 else "SK_Player",
                )
                spawned_players += 1

    _flush_shaders()

    cam_loc = unreal.Vector(0.0, 6200.0, 3150.0)
    cam_rot = unreal.MathLibrary.find_look_at_rotation(cam_loc, unreal.Vector(0.0, 0.0, 60.0))
    cap_actor = editor_actors.spawn_actor_from_class(unreal.SceneCapture2D, cam_loc, cam_rot)
    if not cap_actor:
        raise RuntimeError("Failed to spawn SceneCapture2D")

    comp = cap_actor.capture_component2d
    comp.set_editor_property("fov_angle", 68.0)
    comp.set_editor_property("capture_source", unreal.SceneCaptureSource.SCS_FINAL_COLOR_LDR)
    comp.set_editor_property("capture_every_frame", False)
    comp.set_editor_property("capture_on_movement", False)

    # 1. Capture 1280x720 preview PNG after 5 shader warmup frames + synchronous readback
    rt_preview = unreal.RenderingLibrary.create_render_target2d(world, 1280, 720, unreal.TextureRenderTargetFormat.RTF_RGBA8)
    comp.set_editor_property("texture_target", rt_preview)
    for _ in range(5):
        comp.capture_scene()
        unreal.RenderingLibrary.read_render_target_pixel(world, rt_preview, 640, 360)
    unreal.RenderingLibrary.export_render_target(world, rt_preview, str(OUT_DIR), OUT_BASE)

    # 2. Real 60-frame 1920x1080 Vulkan offscreen benchmark with synchronous pixel readback flush
    rt_1080 = unreal.RenderingLibrary.create_render_target2d(world, 1920, 1080, unreal.TextureRenderTargetFormat.RTF_RGBA8)
    comp.set_editor_property("texture_target", rt_1080)
    for _ in range(5):
        comp.capture_scene()
        unreal.RenderingLibrary.read_render_target_pixel(world, rt_1080, 960, 540)

    frame_times_ms: list[float] = []
    for _ in range(60):
        t0 = time.perf_counter()
        comp.capture_scene()
        unreal.RenderingLibrary.read_render_target_pixel(world, rt_1080, 960, 540)
        frame_times_ms.append((time.perf_counter() - t0) * 1000.0)

    sorted_ms = sorted(frame_times_ms)
    mean_ms = sum(sorted_ms) / len(sorted_ms)
    p50_ms = _percentile(sorted_ms, 50.0)
    p95_ms = _percentile(sorted_ms, 95.0)
    min_ms = sorted_ms[0]
    max_ms = sorted_ms[-1]
    implied_fps = 1000.0 / mean_ms if mean_ms > 0 else 0.0

    gpu_meta = _query_gpu_metadata()
    actor_count = len(editor_actors.get_all_level_actors())
    bench_payload = {
        "schemaVersion": "1.0",
        "capturedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "engine": "Unreal Engine 5.8.3",
        "rhi": "Vulkan (-RenderOffScreen)",
        "resolution": "1920x1080",
        "renderTargetFormat": "RTF_RGBA8",
        "warmupFrames": 5,
        "measuredFrames": len(frame_times_ms),
        "playerCount": spawned_players,
        "actorCount": actor_count,
        "gpu": gpu_meta,
        "timingsMs": {
            "mean": round(mean_ms, 3),
            "p50": round(p50_ms, 3),
            "p95": round(p95_ms, 3),
            "min": round(min_ms, 3),
            "max": round(max_ms, 3),
        },
        "impliedFpsFromMean": round(implied_fps, 2),
        "passes60FpsBudget": bool(p95_ms <= 16.67),
        "caveat": (
            "Measured via synchronous SceneCapture2D.capture_scene() + read_render_target_pixel() GPU "
            "flush/readback loop inside UnrealEditor-Cmd (includes single-pixel readback & editor overhead; "
            "excludes swapchain presentation, Chaos Cloth, and Lumen hardware ray tracing; static "
            "bind-pose scene with stationary camera and zero skeletal animation or game-loop ticking)."
        ),
    }
    BENCH_JSON.write_text(json.dumps(bench_payload, indent=2) + "\n", encoding="utf-8")
    unreal.log(
        f"STANDREAD_GPU_CAPTURE_DONE: dir={OUT_DIR} name={OUT_BASE} players={spawned_players} "
        f"mean_ms={mean_ms:.2f} p50_ms={p50_ms:.2f} p95_ms={p95_ms:.2f} fps={implied_fps:.1f}"
    )


if __name__ == "__main__":
    main()
