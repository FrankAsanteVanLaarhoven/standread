"""Live SimHost-driven RTX 4080 SUPER Vulkan GPU capture & 60-frame 1080p animated benchmark (UE 5.8.3).

1. Connects via Python stdlib RFC 6455 WebSocket to live ws://127.0.0.1:8787/sim.
2. Switches SimHost to standread-football-m2.1-v3 (22-player match) and drives 60 live ticks
   with dynamic input commands (movement + sprint + pass trigger on tick 20).
3. Inside UE 5.8.3 (-RenderOffScreen), moves all 22 SkeletalMeshActors and the ball across all 60
   authoritative snapshots while updating each player's UAnimSequence pose (Idle / Jog / Sprint).
4. Exports docs/standread-next/screenshots/ue5-live-simhost-1280.png (peak mid-play frame 45)
   and docs/standread-next/benchmarks/ue5-rtx4080-live-motion-1080p.json.
"""
from __future__ import annotations

import base64
import hashlib
import json
import math
import os
import socket
import struct
import subprocess
import time
from datetime import datetime, timezone
from pathlib import Path

import unreal

REPO_ROOT = Path(__file__).resolve().parents[4]
OUT_DIR = REPO_ROOT / "docs" / "standread-next" / "screenshots"
BENCH_DIR = REPO_ROOT / "docs" / "standread-next" / "benchmarks"
OUT_BASE = "ue5-live-simhost-1280.png"
BENCH_JSON = BENCH_DIR / "ue5-rtx4080-live-motion-1080p.json"
MAP_PATH = "/Game/Maps/L_VerticalSlice_Training"


# --- Minimal RFC 6455 WebSocket Client (stdlib only) ---

class _SimpleWsClient:
    def __init__(self, host: str = "127.0.0.1", port: int = 8787, path: str = "/sim") -> None:
        self.sock = socket.create_connection((host, port), timeout=5.0)
        key = base64.b64encode(os.urandom(16)).decode("ascii")
        req = (
            f"GET {path} HTTP/1.1\r\n"
            f"Host: {host}:{port}\r\n"
            "Upgrade: websocket\r\n"
            "Connection: Upgrade\r\n"
            f"Sec-WebSocket-Key: {key}\r\n"
            "Sec-WebSocket-Version: 13\r\n\r\n"
        )
        self.sock.sendall(req.encode("ascii"))
        buf = b""
        while b"\r\n\r\n" not in buf:
            chunk = self.sock.recv(4096)
            if not chunk:
                raise RuntimeError("WebSocket handshake closed prematurely")
            buf += chunk
        header, self._buf = buf.split(b"\r\n\r\n", 1)
        expected = base64.b64encode(
            hashlib.sha1((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode("ascii")).digest()
        ).decode("ascii")
        if expected not in header.decode("ascii", errors="ignore"):
            raise RuntimeError("Invalid Sec-WebSocket-Accept header")

    def _recv_exact(self, n: int) -> bytes:
        while len(self._buf) < n:
            chunk = self.sock.recv(65536)
            if not chunk:
                raise RuntimeError("WebSocket closed while reading frame")
            self._buf += chunk
        out, self._buf = self._buf[:n], self._buf[n:]
        return out

    def send_json(self, obj: dict) -> None:
        payload = json.dumps(obj).encode("utf-8")
        mask = os.urandom(4)
        length = len(payload)
        if length < 126:
            header = struct.pack("!BB", 0x81, 0x80 | length)
        elif length < 65536:
            header = struct.pack("!BBH", 0x81, 0x80 | 126, length)
        else:
            header = struct.pack("!BBQ", 0x81, 0x80 | 127, length)
        masked = bytes(b ^ mask[i % 4] for i, b in enumerate(payload))
        self.sock.sendall(header + mask + masked)

    def recv_json(self) -> dict:
        while True:
            b0, b1 = self._recv_exact(2)
            opcode = b0 & 0x0F
            masked = (b1 & 0x80) != 0
            length = b1 & 0x7F
            if length == 126:
                length = struct.unpack("!H", self._recv_exact(2))[0]
            elif length == 127:
                length = struct.unpack("!Q", self._recv_exact(8))[0]
            mask = self._recv_exact(4) if masked else None
            payload = self._recv_exact(length)
            if mask:
                payload = bytes(b ^ mask[i % 4] for i, b in enumerate(payload))
            if opcode == 0x08:
                raise RuntimeError("Server sent close frame")
            if opcode == 0x01:
                return json.loads(payload.decode("utf-8"))

    def close(self) -> None:
        try:
            self.sock.sendall(struct.pack("!BB4s", 0x88, 0x80, os.urandom(4)))
        except Exception:
            pass
        self.sock.close()


def _record_live_simhost_snapshots(n_frames: int = 60) -> list[dict]:
    ws = _SimpleWsClient("127.0.0.1", 8787, "/sim")
    snaps: list[dict] = []
    try:
        # Drain initial snapshot and switch to V3 22-player match
        _ = ws.recv_json()
        ws.send_json({"type": "session_mode", "proto": "standread.simproto/1", "rulesVersion": "standread-football-m2.1-v3"})
        # Wait for V3 snapshot
        while True:
            msg = ws.recv_json()
            if msg.get("type") == "state_snapshot" and msg.get("rulesVersion") == "standread-football-m2.1-v3":
                snaps.append(msg)
                break

        # Drive 60 live authoritative ticks
        for seq in range(1, n_frames):
            angle = (seq / float(n_frames)) * 1.4
            x = round(math.cos(angle) * 0.92, 4)
            z = round(math.sin(angle) * 0.35, 4)
            # Trigger valid V3 same-side pass mid-sequence to create visible ball travel across pitch
            pass_target = "home-10" if seq == 20 else None
            ws.send_json({
                "type": "input_command",
                "proto": "standread.simproto/1",
                "clientSeq": seq,
                "stepNow": True,
                "input": {
                    "x": x,
                    "z": z,
                    "sprint": True,
                    "shoot": False,
                    "passTargetId": pass_target,
                    "selectId": None,
                    "pause": False,
                    "reset": False,
                },
            })
            while True:
                msg = ws.recv_json()
                if msg.get("type") == "state_snapshot" and msg.get("rulesVersion") == "standread-football-m2.1-v3":
                    snaps.append(msg)
                    break

        # Restore V2 cleanly
        ws.send_json({"type": "session_mode", "proto": "standread.simproto/1", "rulesVersion": "standread-football-m1.3-v2"})
    finally:
        ws.close()
    return snaps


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
    if skeletal:
        mat.set_editor_property("used_with_skeletal_mesh", True)
    mel.recompile_material(mat)
    return mat


def _assign_materials_by_slot(comp, slot_map: dict[str, unreal.Material], fallback: unreal.Material) -> None:
    for idx, sname in enumerate(comp.get_material_slot_names()):
        low = str(sname).lower()
        chosen = fallback
        for pat, mat in slot_map.items():
            if pat.lower() in low:
                chosen = mat
                break
        comp.set_material(idx, chosen)


def _flush_shaders() -> None:
    try:
        acm = unreal.AssetCompilingManager.get_asset_compiling_manager()
        if acm is not None:
            acm.finish_all_compilation()
    except Exception:
        pass


def _percentile(sorted_vals: list[float], pct: float) -> float:
    if not sorted_vals:
        return 0.0
    k = (len(sorted_vals) - 1) * (pct / 100.0)
    f = int(k)
    c = min(f + 1, len(sorted_vals) - 1)
    return sorted_vals[f] if f == c else sorted_vals[f] + (sorted_vals[c] - sorted_vals[f]) * (k - f)


def _sim_to_ue_pos(sim_x: float, sim_y: float, sim_z: float) -> unreal.Vector:
    # Matches StandreadCoordTransform.h: UE.X = -Sim.z*100, UE.Y = Sim.x*100, UE.Z = Sim.y*100
    return unreal.Vector(-sim_z * 100.0, sim_x * 100.0, sim_y * 100.0)


def _apply_snapshot_frame(
    snap: dict,
    frame_idx: int,
    ball_actor,
    player_actors: dict[str, object],
    active_clip: dict[str, object],
    anim_idle,
    anim_jog,
    anim_sprint,
) -> int:
    b = snap["ball"]
    if ball_actor:
        ball_actor.set_actor_location(
            _sim_to_ue_pos(float(b["x"]), max(0.11, float(b["y"])), float(b["z"])),
            False,
            False,
        )

    switches = 0
    t_sec = frame_idx / 60.0
    for p in snap["players"]:
        pid = str(p["id"])
        actor = player_actors.get(pid)
        if not actor:
            continue
        yaw_deg = -math.degrees(float(p["yaw"]))
        actor.set_actor_location_and_rotation(
            _sim_to_ue_pos(float(p["x"]), 0.0, float(p["z"])),
            unreal.Rotator(roll=0.0, pitch=0.0, yaw=yaw_deg),
            False,
            False,
        )
        speed = math.hypot(float(p.get("vx", 0.0)), float(p.get("vz", 0.0)))
        clip = anim_idle if speed < 0.6 else (anim_jog if speed <= 4.8 else anim_sprint)
        if clip is not None:
            skc = actor.skeletal_mesh_component
            if active_clip.get(pid) is not clip:
                skc.set_animation(clip)
                active_clip[pid] = clip
                switches += 1
            clip_len = max(0.1, float(clip.get_play_length()))
            skc.set_position(math.fmod(t_sec * (1.2 if speed > 4.8 else 1.0), clip_len), False)
    return switches


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    BENCH_DIR.mkdir(parents=True, exist_ok=True)

    snaps = _record_live_simhost_snapshots(60)
    if len(snaps) < 60:
        raise RuntimeError(f"Expected 60 live SimHost snapshots, got {len(snaps)}")

    # Compute genuine motion displacement across the 60 recorded live ticks
    b0, b1 = snaps[0]["ball"], snaps[-1]["ball"]
    ball_disp_m = math.hypot(b1["x"] - b0["x"], b1["z"] - b0["z"])
    p0_map = {str(p["id"]): p for p in snaps[0]["players"]}
    max_player_disp_m = max(
        math.hypot(float(p["x"]) - float(p0_map[str(p["id"])]["x"]), float(p["z"]) - float(p0_map[str(p["id"])]["z"]))
        for p in snaps[-1]["players"]
        if str(p["id"]) in p0_map
    )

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
                sc.set_editor_property("intensity", 45000.0)
        elif lbl == "Standread_Floodlight_Key":
            dc = actor.get_component_by_class(unreal.DirectionalLightComponent)
            if dc:
                dc.set_editor_property("intensity", 2.2)

    m_turf = _make_runtime_material("PM_Turf", (0.07, 0.32, 0.14), 0.85, "/Game/Standread/Textures/T_PitchTurf_Striped")
    m_line = _make_runtime_material("PM_Line", (0.92, 0.94, 0.96), 0.6)
    m_stand = _make_runtime_material("PM_Stand", (0.08, 0.11, 0.16), 0.8)
    m_roof = _make_runtime_material("PM_Roof", (0.14, 0.19, 0.26), 0.45)
    m_dugout = _make_runtime_material("PM_Dugout", (0.04, 0.16, 0.26), 0.35)
    m_ball = _make_runtime_material("PM_Ball", (0.95, 0.96, 0.98), 0.35, "/Game/Standread/Textures/T_StandreadBall_Panels")

    m_kit_home = _make_runtime_material("PM_KitHome", (0.04, 0.56, 0.84), 0.6, "/Game/Standread/Textures/T_Kit_Home", skeletal=True)
    m_kit_away = _make_runtime_material("PM_KitAway", (0.88, 0.16, 0.26), 0.6, None, skeletal=True)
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
    for p in snaps[0]["players"]:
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

    # Flush any pending shader/asset compilation before timing warmup
    _flush_shaders()

    # Warmup 5 frames at 1920x1080: pre-warm all 3 locomotion clips across all 22 actors,
    # then restore snaps[0] for 2 additional steady-state warmup captures.
    rt_1080 = unreal.RenderingLibrary.create_render_target2d(world, 1920, 1080, unreal.TextureRenderTargetFormat.RTF_RGBA8)
    comp.set_editor_property("texture_target", rt_1080)
    for w_clip in (anim_idle, anim_jog, anim_sprint):
        if w_clip is not None:
            for pid, pa in player_actors.items():
                skc = pa.skeletal_mesh_component
                skc.set_animation(w_clip)
                skc.set_position(0.1, False)
                active_clip[pid] = w_clip
        comp.capture_scene()
        unreal.RenderingLibrary.read_render_target_pixel(world, rt_1080, 960, 540)
    for _ in range(2):
        _apply_snapshot_frame(snaps[0], 0, ball_actor, player_actors, active_clip, anim_idle, anim_jog, anim_sprint)
        comp.capture_scene()
        unreal.RenderingLibrary.read_render_target_pixel(world, rt_1080, 960, 540)

    # 60-frame live animated SimHost benchmark (cached set_animation only on clip change)
    frame_times_ms: list[float] = []
    clip_switch_count = 0
    for f_idx, snap in enumerate(snaps[:60]):
        t0 = time.perf_counter()
        clip_switch_count += _apply_snapshot_frame(snap, f_idx, ball_actor, player_actors, active_clip, anim_idle, anim_jog, anim_sprint)
        comp.capture_scene()
        unreal.RenderingLibrary.read_render_target_pixel(world, rt_1080, 960, 540)
        frame_times_ms.append((time.perf_counter() - t0) * 1000.0)

    # Capture peak mid-play animated preview PNG (frame 45)
    rt_preview = unreal.RenderingLibrary.create_render_target2d(world, 1280, 720, unreal.TextureRenderTargetFormat.RTF_RGBA8)
    comp.set_editor_property("texture_target", rt_preview)
    _apply_snapshot_frame(snaps[45], 45, ball_actor, player_actors, active_clip, anim_idle, anim_jog, anim_sprint)
    for _ in range(2):
        comp.capture_scene()
        unreal.RenderingLibrary.read_render_target_pixel(world, rt_preview, 640, 360)
    unreal.RenderingLibrary.export_render_target(world, rt_preview, str(OUT_DIR), OUT_BASE)

    sorted_ms = sorted(frame_times_ms)
    mean_ms = sum(sorted_ms) / len(sorted_ms)
    p50_ms = _percentile(sorted_ms, 50.0)
    p95_ms = _percentile(sorted_ms, 95.0)
    implied_fps = 1000.0 / mean_ms if mean_ms > 0 else 0.0

    bench_payload = {
        "schemaVersion": "1.0",
        "capturedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "engine": "Unreal Engine 5.8.3",
        "rhi": "Vulkan (-RenderOffScreen)",
        "resolution": "1920x1080",
        "renderTargetFormat": "RTF_RGBA8",
        "mode": "live-simhost-v3-22-player-animated",
        "simHostUrl": "ws://127.0.0.1:8787/sim",
        "rulesVersion": "standread-football-m2.1-v3",
        "startTick": snaps[0]["tick"],
        "endTick": snaps[-1]["tick"],
        "startAuthorityHash": snaps[0]["authorityHash"],
        "endAuthorityHash": snaps[-1]["authorityHash"],
        "playerCount": len(player_actors),
        "ballDisplacementMeters": round(ball_disp_m, 3),
        "maxPlayerDisplacementMeters": round(max_player_disp_m, 3),
        "warmupFrames": 5,
        "warmupClipsPrewarmed": True,
        "clipSwitchCount": clip_switch_count,
        "top5SlowestFramesMs": [round(x, 3) for x in sorted(frame_times_ms, reverse=True)[:5]],
        "measuredFrames": len(frame_times_ms),
        "gpu": _query_gpu_metadata(),
        "timingsMs": {
            "mean": round(mean_ms, 3),
            "p50": round(p50_ms, 3),
            "p95": round(p95_ms, 3),
            "min": round(sorted_ms[0], 3),
            "max": round(sorted_ms[-1], 3),
        },
        "impliedFpsFromMean": round(implied_fps, 2),
        "passes60FpsBudget": bool(p95_ms <= 16.67),
        "caveat": (
            "Measured with live 22-player SimHost trajectory updates and per-frame UAnimSequence pose "
            "evaluation via synchronous SceneCapture2D.capture_scene() + read_render_target_pixel() "
            "inside UnrealEditor-Cmd (includes single-pixel readback & editor overhead; excludes "
            "swapchain presentation, Chaos Cloth, and Lumen hardware ray tracing)."
        ),
    }
    BENCH_JSON.write_text(json.dumps(bench_payload, indent=2) + "\n", encoding="utf-8")
    unreal.log(
        f"STANDREAD_LIVE_GPU_DONE: players={len(player_actors)} ball_disp_m={ball_disp_m:.2f} "
        f"max_plr_disp_m={max_player_disp_m:.2f} mean_ms={mean_ms:.2f} p95_ms={p95_ms:.2f} fps={implied_fps:.1f}"
    )


if __name__ == "__main__":
    main()

