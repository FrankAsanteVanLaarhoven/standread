"""STANDREAD NEXT — Headless Blender 5.3.1 Original Asset Generator.

Generates three original, clean-topology, UV-unwrapped, PBR-materialized assets
with exact FIFA Law 1 / Standread laws.ts dimensions and applied transforms:
  1. assets/blender/characters/standread_footballer_v1.blend -> SK_StandreadFootballer.{fbx,glb}
  2. assets/blender/props/standread_ball_v1.blend           -> SM_StandreadBall.{fbx,glb}
  3. assets/blender/stadium_01/standread_arena_one_v1.blend -> SM_StandreadArenaOne.{fbx,glb}

Run:
  /home/favl/.local/bin/blender --background --python assets/blender/scripts/generate_assets.py
"""
from __future__ import annotations

import math
import os
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector

REPO_ROOT = Path(__file__).resolve().parents[3]
ASSETS_DIR = REPO_ROOT / "assets"
EXPORT_DIR = ASSETS_DIR / "exports"

# Exact dimensions matching lib/league/laws.ts
PITCH_LENGTH = 105.0
PITCH_WIDTH = 68.0
HALF_LENGTH = PITCH_LENGTH / 2.0
HALF_WIDTH = PITCH_WIDTH / 2.0
GOAL_WIDTH = 7.32
GOAL_HEIGHT = 2.44
POST_RADIUS = 0.06
PENALTY_DEPTH = 16.5
PENALTY_WIDTH = 40.32
GOAL_AREA_DEPTH = 5.5
GOAL_AREA_WIDTH = 18.32
CENTER_RADIUS = 9.15
BALL_RADIUS = 0.11


def reset_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_pbr_material(name: str, base_color: tuple[float, float, float, float], roughness: float = 0.55, metallic: float = 0.0) -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = base_color
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
    return mat


def make_textured_pbr_material(
    name: str,
    image_name: str,
    width: int,
    height: int,
    pixel_fn,
    roughness: float = 0.55,
    metallic: float = 0.0,
) -> bpy.types.Material:
    """Create a deterministic procedural RGBA PNG texture, save to assets/textures/, pack into .blend, and wire to Principled BSDF."""
    tex_dir = ASSETS_DIR / "textures"
    tex_dir.mkdir(parents=True, exist_ok=True)
    img_path = tex_dir / f"{image_name}.png"

    img = bpy.data.images.new(image_name, width=width, height=height, alpha=True)
    pixels = [0.0] * (width * height * 4)
    for y in range(height):
        for x in range(width):
            r, g, b, a = pixel_fn(x, y, width, height)
            idx = (y * width + x) * 4
            pixels[idx] = r
            pixels[idx + 1] = g
            pixels[idx + 2] = b
            pixels[idx + 3] = a
    img.pixels.foreach_set(pixels)
    img.filepath_raw = str(img_path)
    img.file_format = "PNG"
    img.save()
    img.pack()

    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tex_node = nt.nodes.new(type="ShaderNodeTexImage")
    tex_node.image = img
    if bsdf:
        nt.links.new(tex_node.outputs["Color"], bsdf.inputs["Base Color"])
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
    return mat


def _turf_pixel(x: int, y: int, w: int, h: int) -> tuple[float, float, float, float]:
    # Mowed pitch stripes + subtle deterministic micro-grain
    stripe = ((x // 32) % 2) == 0
    grain = (((x * 37 + y * 17) ^ (x * 13 - y * 29)) & 31) / 31.0
    delta = (grain - 0.5) * 0.045
    if stripe:
        return (0.08 + delta * 0.5, 0.37 + delta, 0.16 + delta * 0.5, 1.0)
    return (0.06 + delta * 0.5, 0.30 + delta, 0.13 + delta * 0.5, 1.0)


def _ball_panel_pixel(x: int, y: int, w: int, h: int) -> tuple[float, float, float, float]:
    # Clean geometric seam grid with cyan accent panels
    u = x / float(w)
    v = y / float(h)
    gx = abs((u * 6.0) % 1.0 - 0.5)
    gy = abs((v * 4.0) % 1.0 - 0.5)
    if gx > 0.46 or gy > 0.46:
        return (0.06, 0.10, 0.16, 1.0)
    if ((int(u * 6.0) + int(v * 4.0)) % 3) == 0:
        return (0.05, 0.65, 0.91, 1.0)
    return (0.95, 0.96, 0.98, 1.0)


def _kit_home_pixel(x: int, y: int, w: int, h: int) -> tuple[float, float, float, float]:
    # Standread cyan/navy diagonal pattern with subtle fabric weave
    band = ((x + y) // 28) % 3
    weave = 0.025 if ((x + y) % 2 == 0) else -0.025
    if band == 0:
        return (0.04, 0.56 + weave, 0.84 + weave, 1.0)
    if band == 1:
        return (0.03, 0.44 + weave, 0.70 + weave, 1.0)
    return (0.03, 0.18 + weave, 0.32 + weave, 1.0)


def _kit_away_pixel(x: int, y: int, w: int, h: int) -> tuple[float, float, float, float]:
    # Rich deep crimson & obsidian chevron pattern tuned for night floodlight exposure
    cx = abs(x - w // 2)
    band = ((cx + y) // 24) % 3
    weave = 0.012 if ((x + y) % 2 == 0) else -0.012
    if band == 0:
        return (max(0.0, 0.36 + weave), max(0.0, 0.015), max(0.0, 0.03), 1.0)
    if band == 1:
        return (max(0.0, 0.24 + weave), max(0.0, 0.01), max(0.0, 0.02), 1.0)
    return (max(0.0, 0.05 + weave * 0.5), 0.02, 0.03, 1.0)


def _led_board_pixel(x: int, y: int, w: int, h: int) -> tuple[float, float, float, float]:
    # Original geometric Standread Arena One LED perimeter band (zero third-party logos)
    ny = y / float(h)
    if ny < 0.08 or ny > 0.92:
        return (0.04, 0.65, 0.90, 1.0)
    stripe = ((x + y // 2) // 32) % 4
    if stripe == 0 and 0.30 <= ny <= 0.70:
        return (0.04, 0.72, 0.88, 1.0)
    if stripe == 2 and 0.36 <= ny <= 0.64:
        return (0.08, 0.76, 0.54, 1.0)
    return (0.02, 0.05, 0.10, 1.0)


def _crowd_tier_pixel(x: int, y: int, w: int, h: int) -> tuple[float, float, float, float]:
    # Deterministic multi-row stadium seating & spectator mosaic
    row = y // 16
    seat = x // 10
    if (y % 16) < 4:
        return (0.03, 0.05, 0.09, 1.0)
    hval = ((seat * 73856093) ^ (row * 19349663)) & 255
    if hval < 95:
        return (0.05, 0.09, 0.16, 1.0)
    if hval < 150:
        return (0.10, 0.16, 0.26, 1.0)
    if hval < 192:
        return (0.03, 0.42, 0.66, 1.0)
    if hval < 224:
        return (0.34, 0.05, 0.08, 1.0)
    if hval < 244:
        return (0.62, 0.68, 0.76, 1.0)
    return (0.82, 0.66, 0.48, 1.0)


def ensure_box_uv(obj: bpy.types.Object) -> None:
    if obj.type != "MESH":
        return
    mesh = obj.data
    if not mesh.uv_layers:
        mesh.uv_layers.new(name="UVMap")
    bm = bmesh.new()
    bm.from_mesh(mesh)
    uv_layer = bm.loops.layers.uv.verify()
    for face in bm.faces:
        n = face.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in face.loops:
            co = loop.vert.co
            if az >= ax and az >= ay:
                loop[uv_layer].uv = (co.x, co.y)
            elif ax >= ay:
                loop[uv_layer].uv = (co.y, co.z)
            else:
                loop[uv_layer].uv = (co.x, co.z)
    bm.to_mesh(mesh)
    bm.free()


def apply_all_transforms(obj: bpy.types.Object) -> None:
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)


def export_fbx_and_glb(base_name: str, objects: list[bpy.types.Object]) -> None:
    EXPORT_DIR.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]

    # UE5 LH Z-up verified export flags (matches UE.Yaw = -RadiansToDegrees(Sim.yaw))
    fbx_path = EXPORT_DIR / f"{base_name}.fbx"
    bpy.ops.export_scene.fbx(
        filepath=str(fbx_path),
        use_selection=True,
        apply_unit_scale=True,
        apply_scale_options="FBX_SCALE_ALL",
        axis_forward="-Z",
        axis_up="Y",
        add_leaf_bones=False,
        bake_anim=False,
        mesh_smooth_type="FACE",
        path_mode="COPY",
        embed_textures=True,
    )
    glb_path = EXPORT_DIR / f"{base_name}.glb"
    bpy.ops.export_scene.gltf(
        filepath=str(glb_path),
        use_selection=True,
        export_format="GLB",
        export_yup=True,
    )


def add_cylinder_part(name: str, p0: tuple[float, float, float], p1: tuple[float, float, float], radius: float, mat: bpy.types.Material, segments: int = 12) -> bpy.types.Object:
    v0 = Vector(p0)
    v1 = Vector(p1)
    diff = v1 - v0
    length = diff.length
    mid = (v0 + v1) * 0.5
    bpy.ops.mesh.primitive_cylinder_add(vertices=segments, radius=radius, depth=length, location=mid)
    obj = bpy.context.active_object
    obj.name = name
    quat = Vector((0, 0, 1)).rotation_difference(diff.normalized())
    obj.rotation_euler = quat.to_euler()
    obj.data.materials.append(mat)
    apply_all_transforms(obj)
    ensure_box_uv(obj)
    return obj


def add_box_part(name: str, center: tuple[float, float, float], size: tuple[float, float, float], mat: bpy.types.Material) -> bpy.types.Object:
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=center)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    obj.data.materials.append(mat)
    apply_all_transforms(obj)
    ensure_box_uv(obj)
    return obj


def build_football() -> None:
    reset_scene()
    mat_ball = make_textured_pbr_material("M_StandreadBall", "T_StandreadBall_Panels", 512, 512, _ball_panel_pixel, roughness=0.35, metallic=0.05)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=BALL_RADIUS, location=(0, 0, 0))
    ball = bpy.context.active_object
    ball.name = "SM_StandreadBall"
    ball.data.materials.append(mat_ball)
    apply_all_transforms(ball)
    ensure_box_uv(ball)

    blend_path = ASSETS_DIR / "blender/props/standread_ball_v1.blend"
    blend_path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(blend_path))
    export_fbx_and_glb("SM_StandreadBall", [ball])


def build_footballer() -> None:
    reset_scene()
    mat_kit = make_textured_pbr_material("M_Kit_Home", "T_Kit_Home", 512, 512, _kit_home_pixel, roughness=0.62)
    # Also emit deterministic deep-crimson Away kit texture for UE5 persistent M_Kit_Away
    make_textured_pbr_material("M_Kit_Away_Ref", "T_Kit_Away", 256, 256, _kit_away_pixel, roughness=0.62)
    mat_shorts = make_pbr_material("M_Shorts_Home", (0.04, 0.08, 0.14, 1.0), roughness=0.7)
    mat_skin = make_pbr_material("M_Skin_Base", (0.48, 0.30, 0.20, 1.0), roughness=0.48)
    mat_boots = make_pbr_material("M_Boots_Pro", (0.06, 0.72, 0.51, 1.0), roughness=0.32, metallic=0.15)
    mat_socks = make_pbr_material("M_Socks_Home", (0.92, 0.95, 0.98, 1.0), roughness=0.72)

    # Create UE5 Mannequin-compatible humanoid skeleton (1.80 m tall, Z-up, faces +X)
    bpy.ops.object.armature_add(enter_editmode=True, location=(0, 0, 0))
    arm_obj = bpy.context.active_object
    arm_obj.name = "SK_StandreadFootballer_Armature"
    eb = arm_obj.data.edit_bones
    eb.remove(eb[0])

    def add_bone(name: str, head: tuple[float, float, float], tail: tuple[float, float, float], parent: str | None = None) -> None:
        b = eb.new(name)
        b.head = head
        b.tail = tail
        if parent:
            b.parent = eb[parent]

    add_bone("root", (0, 0, 0), (0, 0, 0.15))
    add_bone("pelvis", (0, 0, 0.95), (0, 0, 1.05), "root")
    add_bone("spine_01", (0, 0, 1.05), (0, 0, 1.20), "pelvis")
    add_bone("spine_02", (0, 0, 1.20), (0, 0, 1.38), "spine_01")
    add_bone("spine_03", (0, 0, 1.38), (0, 0, 1.50), "spine_02")
    add_bone("neck_01", (0, 0, 1.50), (0, 0, 1.58), "spine_03")
    add_bone("head", (0, 0, 1.58), (0, 0, 1.80), "neck_01")

    for side, sgn in (("l", 1.0), ("r", -1.0)):
        add_bone(f"clavicle_{side}", (0, sgn * 0.05, 1.45), (0, sgn * 0.19, 1.44), "spine_03")
        add_bone(f"upperarm_{side}", (0, sgn * 0.19, 1.44), (0, sgn * 0.24, 1.15), f"clavicle_{side}")
        add_bone(f"lowerarm_{side}", (0, sgn * 0.24, 1.15), (0.04, sgn * 0.25, 0.90), f"upperarm_{side}")
        add_bone(f"hand_{side}", (0.04, sgn * 0.25, 0.90), (0.06, sgn * 0.25, 0.80), f"lowerarm_{side}")
        add_bone(f"thigh_{side}", (0, sgn * 0.11, 0.95), (0, sgn * 0.11, 0.50), "pelvis")
        add_bone(f"calf_{side}", (0, sgn * 0.11, 0.50), (0, sgn * 0.11, 0.09), f"thigh_{side}")
        add_bone(f"foot_{side}", (0, sgn * 0.11, 0.09), (0.14, sgn * 0.11, 0.03), f"calf_{side}")
        add_bone(f"ball_{side}", (0.14, sgn * 0.11, 0.03), (0.24, sgn * 0.11, 0.02), f"foot_{side}")

    bpy.ops.object.mode_set(mode="OBJECT")

    # Build clean modular footballer geometry (LOD0)
    parts: list[tuple[bpy.types.Object, str]] = []
    parts.append((add_box_part("Shorts", (0, 0, 0.92), (0.24, 0.34, 0.28), mat_shorts), "pelvis"))
    parts.append((add_box_part("Jersey", (0, 0, 1.26), (0.24, 0.38, 0.44), mat_kit), "spine_02"))
    parts.append((add_cylinder_part("Neck", (0, 0, 1.48), (0, 0, 1.59), 0.06, mat_skin, 12), "neck_01"))

    bpy.ops.mesh.primitive_uv_sphere_add(segments=18, ring_count=12, radius=0.11, location=(0, 0, 1.69))
    head = bpy.context.active_object
    head.name = "Head"
    head.data.materials.append(mat_skin)
    apply_all_transforms(head)
    ensure_box_uv(head)
    parts.append((head, "head"))

    for side, sgn in (("l", 1.0), ("r", -1.0)):
        parts.append((add_cylinder_part(f"Sleeve_{side}", (0, sgn * 0.19, 1.44), (0, sgn * 0.23, 1.26), 0.065, mat_kit, 12), f"upperarm_{side}"))
        parts.append((add_cylinder_part(f"Forearm_{side}", (0, sgn * 0.23, 1.26), (0.04, sgn * 0.25, 0.90), 0.048, mat_skin, 12), f"lowerarm_{side}"))
        parts.append((add_cylinder_part(f"Hand_{side}", (0.04, sgn * 0.25, 0.90), (0.06, sgn * 0.25, 0.80), 0.04, mat_skin, 10), f"hand_{side}"))
        parts.append((add_cylinder_part(f"Thigh_{side}", (0, sgn * 0.11, 0.90), (0, sgn * 0.11, 0.50), 0.082, mat_skin, 14), f"thigh_{side}"))
        parts.append((add_cylinder_part(f"Sock_{side}", (0, sgn * 0.11, 0.50), (0, sgn * 0.11, 0.10), 0.058, mat_socks, 14), f"calf_{side}"))
        parts.append((add_box_part(f"Boot_{side}", (0.09, sgn * 0.11, 0.055), (0.27, 0.105, 0.09), mat_boots), f"foot_{side}"))

    # Weight each part cleanly to its corresponding bone and join into one skeletal mesh
    for obj, bone_name in parts:
        vg = obj.vertex_groups.new(name=bone_name)
        vg.add([v.index for v in obj.data.vertices], 1.0, "REPLACE")

    bpy.ops.object.select_all(action="DESELECT")
    for obj, _ in parts:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = parts[0][0]
    bpy.ops.object.join()
    body = bpy.context.active_object
    body.name = "SK_StandreadFootballer"
    apply_all_transforms(body)

    # Bind mesh to armature
    body.parent = arm_obj
    mod = body.modifiers.new(name="Armature", type="ARMATURE")
    mod.object = arm_obj

    # Generate LOD1 duplicate with decimate (50% target)
    lod1 = body.copy()
    lod1.data = body.data.copy()
    lod1.name = "SK_StandreadFootballer_LOD1"
    bpy.context.collection.objects.link(lod1)
    dec = lod1.modifiers.new(name="DecimateLOD1", type="DECIMATE")
    dec.ratio = 0.5
    bpy.ops.object.select_all(action="DESELECT")
    lod1.select_set(True)
    bpy.context.view_layer.objects.active = lod1
    bpy.ops.object.modifier_apply(modifier=dec.name)
    lod1.hide_render = True

    blend_path = ASSETS_DIR / "blender/characters/standread_footballer_v1.blend"
    blend_path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(blend_path))
    export_fbx_and_glb("SK_StandreadFootballer", [arm_obj, body])


def build_stadium_arena_one() -> None:
    reset_scene()
    mat_turf = make_textured_pbr_material("M_PitchTurf", "T_PitchTurf_Striped", 512, 512, _turf_pixel, roughness=0.88)
    mat_line = make_pbr_material("M_PitchLine", (0.97, 0.98, 0.99, 1.0), roughness=0.6)
    mat_post = make_pbr_material("M_GoalPost", (0.96, 0.97, 0.98, 1.0), roughness=0.25, metallic=0.8)
    mat_stand = make_pbr_material("M_StandConcrete", (0.12, 0.16, 0.22, 1.0), roughness=0.78)
    mat_roof = make_pbr_material("M_RoofSteel", (0.20, 0.25, 0.32, 1.0), roughness=0.42, metallic=0.7)
    mat_light = make_pbr_material("M_Floodlight", (1.0, 0.98, 0.92, 1.0), roughness=0.1)
    mat_dugout = make_pbr_material("M_Dugout", (0.06, 0.12, 0.19, 1.0), roughness=0.35, metallic=0.3)
    mat_led = make_textured_pbr_material("M_LedBoard", "T_LedBoard_Standread", 512, 64, _led_board_pixel, roughness=0.25, metallic=0.1)
    mat_crowd = make_textured_pbr_material("M_CrowdTier", "T_Crowd_Tiers", 512, 256, _crowd_tier_pixel, roughness=0.82)
    mat_net = make_pbr_material("M_GoalNet", (0.86, 0.90, 0.94, 1.0), roughness=0.75)
    mat_flag = make_pbr_material("M_CornerFlag", (0.04, 0.72, 0.92, 1.0), roughness=0.45)

    objs: list[bpy.types.Object] = []

    # Flat exact pitch collision plane (105m x 68m along X x Y in Blender Z-up)
    bpy.ops.mesh.primitive_plane_add(size=1.0, location=(0, 0, 0))
    pitch = bpy.context.active_object
    pitch.name = "UCX_Pitch"
    pitch.scale = (PITCH_LENGTH, PITCH_WIDTH, 1.0)
    pitch.data.materials.append(mat_turf)
    apply_all_transforms(pitch)
    ensure_box_uv(pitch)
    objs.append(pitch)

    # Outer pitch surround apron
    apron = add_box_part("PitchApron", (0, 0, -0.06), (PITCH_LENGTH + 16.0, PITCH_WIDTH + 14.0, 0.10), mat_stand)
    objs.append(apron)

    # White pitch lines (raised 0.015 m to avoid z-fighting)
    lw = 0.12
    z_line = 0.015
    line_specs = [
        ("Line_Halfway", (0, 0, z_line), (lw, PITCH_WIDTH, 0.01)),
        ("Line_Touch_N", (0, HALF_WIDTH, z_line), (PITCH_LENGTH, lw, 0.01)),
        ("Line_Touch_S", (0, -HALF_WIDTH, z_line), (PITCH_LENGTH, lw, 0.01)),
        ("Line_Goal_E", (HALF_LENGTH, 0, z_line), (lw, PITCH_WIDTH, 0.01)),
        ("Line_Goal_W", (-HALF_LENGTH, 0, z_line), (lw, PITCH_WIDTH, 0.01)),
    ]
    for sign in (-1.0, 1.0):
        px = sign * (HALF_LENGTH - PENALTY_DEPTH)
        gx = sign * (HALF_LENGTH - GOAL_AREA_DEPTH)
        line_specs += [
            (f"Line_PenFront_{int(sign)}", (px, 0, z_line), (lw, PENALTY_WIDTH, 0.01)),
            (f"Line_PenSideN_{int(sign)}", (sign * (HALF_LENGTH - PENALTY_DEPTH / 2), PENALTY_WIDTH / 2, z_line), (PENALTY_DEPTH, lw, 0.01)),
            (f"Line_PenSideS_{int(sign)}", (sign * (HALF_LENGTH - PENALTY_DEPTH / 2), -PENALTY_WIDTH / 2, z_line), (PENALTY_DEPTH, lw, 0.01)),
            (f"Line_GoalAreaFront_{int(sign)}", (gx, 0, z_line), (lw, GOAL_AREA_WIDTH, 0.01)),
        ]
    for name, c, s in line_specs:
        objs.append(add_box_part(name, c, s, mat_line))

    # Centre circle
    bpy.ops.mesh.primitive_torus_add(major_segments=48, minor_segments=6, major_radius=CENTER_RADIUS, minor_radius=0.06, location=(0, 0, z_line))
    circle = bpy.context.active_object
    circle.name = "Line_CenterCircle"
    circle.scale = (1.0, 1.0, 0.15)
    circle.data.materials.append(mat_line)
    apply_all_transforms(circle)
    ensure_box_uv(circle)
    objs.append(circle)

    # Two FIFA Law 1 goals (7.32m x 2.44m, post radius 0.06m)
    post_y = GOAL_WIDTH / 2.0 + POST_RADIUS
    bar_z = GOAL_HEIGHT + POST_RADIUS
    for tag, gx in (("HomeAttack", HALF_LENGTH), ("AwayAttack", -HALF_LENGTH)):
        objs.append(add_cylinder_part(f"Goal_{tag}_PostL", (gx, post_y, 0), (gx, post_y, bar_z), POST_RADIUS, mat_post, 10))
        objs.append(add_cylinder_part(f"Goal_{tag}_PostR", (gx, -post_y, 0), (gx, -post_y, bar_z), POST_RADIUS, mat_post, 10))
        objs.append(add_cylinder_part(f"Goal_{tag}_Bar", (gx, -post_y, bar_z), (gx, post_y, bar_z), POST_RADIUS, mat_post, 10))
        # Rear net support frame
        back_x = gx + (2.0 if gx > 0 else -2.0)
        objs.append(add_cylinder_part(f"Goal_{tag}_BackL", (back_x, post_y, 0), (back_x, post_y, bar_z), 0.03, mat_roof, 8))
        objs.append(add_cylinder_part(f"Goal_{tag}_BackR", (back_x, -post_y, 0), (back_x, -post_y, bar_z), 0.03, mat_roof, 8))
        objs.append(add_cylinder_part(f"Goal_{tag}_BackBar", (back_x, -post_y, bar_z), (back_x, post_y, bar_z), 0.03, mat_roof, 8))
        # Net mesh slats (back + top)
        for ni in range(5):
            nz = 0.4 + ni * 0.48
            objs.append(add_cylinder_part(f"Goal_{tag}_NetH_{ni}", (back_x, -post_y, nz), (back_x, post_y, nz), 0.015, mat_net, 6))
        for nj in range(7):
            ny = -post_y + nj * (GOAL_WIDTH / 6.0)
            objs.append(add_cylinder_part(f"Goal_{tag}_NetV_{nj}", (back_x, ny, 0), (back_x, ny, bar_z), 0.015, mat_net, 6))
            objs.append(add_cylinder_part(f"Goal_{tag}_NetTop_{nj}", (gx, ny, bar_z), (back_x, ny, bar_z), 0.015, mat_net, 6))

    # Penalty spots (11.0 m from each goal line)
    for tag, px in (("East", HALF_LENGTH - 11.0), ("West", -(HALF_LENGTH - 11.0))):
        bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.18, depth=0.012, location=(px, 0.0, z_line))
        spot = bpy.context.active_object
        spot.name = f"PenaltySpot_{tag}"
        spot.data.materials.append(mat_line)
        apply_all_transforms(spot)
        ensure_box_uv(spot)
        objs.append(spot)

    # 4 FIFA Law 1 corner flags
    for ix, sx in enumerate((-1.0, 1.0)):
        for iy, sy in enumerate((-1.0, 1.0)):
            fx, fy = sx * HALF_LENGTH, sy * HALF_WIDTH
            objs.append(add_cylinder_part(f"CornerFlagPole_{ix}_{iy}", (fx, fy, 0.0), (fx, fy, 1.55), 0.025, mat_post, 8))
            objs.append(add_box_part(f"CornerFlagPennant_{ix}_{iy}", (fx - sx * 0.22, fy, 1.38), (0.45, 0.02, 0.30), mat_flag))

    # 4 Perimeter LED advertising boards (original geometric Standread bands)
    objs.append(add_box_part("LedBoard_N", (0.0, HALF_WIDTH + 2.4, 0.525), (PITCH_LENGTH - 1.0, 0.22, 1.05), mat_led))
    objs.append(add_box_part("LedBoard_S", (0.0, -(HALF_WIDTH + 2.4), 0.525), (PITCH_LENGTH - 1.0, 0.22, 1.05), mat_led))
    objs.append(add_box_part("LedBoard_E", (HALF_LENGTH + 4.5, 0.0, 0.525), (0.22, PITCH_WIDTH - 2.0, 1.05), mat_led))
    objs.append(add_box_part("LedBoard_W", (-(HALF_LENGTH + 4.5), 0.0, 0.525), (0.22, PITCH_WIDTH - 2.0, 1.05), mat_led))

    # 4 tiered stadium stands + spectator crowd fascia overlays + roof canopies (Standread Arena One)
    for tier in range(3):
        h = 3.2 + tier * 2.8
        d = 6.0
        off_y = HALF_WIDTH + 9.0 + tier * 5.2
        off_x = HALF_LENGTH + 10.0 + tier * 5.2
        objs.append(add_box_part(f"Stand_N_T{tier}", (0, off_y, h / 2), (PITCH_LENGTH + 12.0, d, h), mat_stand))
        objs.append(add_box_part(f"Stand_S_T{tier}", (0, -off_y, h / 2), (PITCH_LENGTH + 12.0, d, h), mat_stand))
        objs.append(add_box_part(f"Stand_E_T{tier}", (off_x, 0, h / 2), (d, PITCH_WIDTH + 10.0, h), mat_stand))
        objs.append(add_box_part(f"Stand_W_T{tier}", (-off_x, 0, h / 2), (d, PITCH_WIDTH + 10.0, h), mat_stand))
        # Inner front-face crowd seating mosaic overlays
        objs.append(add_box_part(f"Crowd_N_T{tier}", (0, off_y - d / 2 - 0.06, h / 2 + 0.1), (PITCH_LENGTH + 11.6, 0.08, h - 0.4), mat_crowd))
        objs.append(add_box_part(f"Crowd_S_T{tier}", (0, -(off_y - d / 2 - 0.06), h / 2 + 0.1), (PITCH_LENGTH + 11.6, 0.08, h - 0.4), mat_crowd))
        objs.append(add_box_part(f"Crowd_E_T{tier}", (off_x - d / 2 - 0.06, 0, h / 2 + 0.1), (0.08, PITCH_WIDTH + 9.6, h - 0.4), mat_crowd))
        objs.append(add_box_part(f"Crowd_W_T{tier}", (-(off_x - d / 2 - 0.06), 0, h / 2 + 0.1), (0.08, PITCH_WIDTH + 9.6, h - 0.4), mat_crowd))

    objs.append(add_box_part("Roof_N", (0, HALF_WIDTH + 17.0, 15.5), (PITCH_LENGTH + 16.0, 20.0, 0.8), mat_roof))
    objs.append(add_box_part("Roof_S", (0, -(HALF_WIDTH + 17.0), 15.5), (PITCH_LENGTH + 16.0, 20.0, 0.8), mat_roof))
    objs.append(add_box_part("Roof_E", (HALF_LENGTH + 18.0, 0, 15.5), (20.0, PITCH_WIDTH + 14.0, 0.8), mat_roof))
    objs.append(add_box_part("Roof_W", (-(HALF_LENGTH + 18.0), 0, 15.5), (20.0, PITCH_WIDTH + 14.0, 0.8), mat_roof))

    # 4 corner floodlight towers
    for ix, sx in enumerate((-1.0, 1.0)):
        for iy, sy in enumerate((-1.0, 1.0)):
            tx, ty = sx * (HALF_LENGTH + 16.0), sy * (HALF_WIDTH + 15.0)
            objs.append(add_cylinder_part(f"Tower_{ix}_{iy}", (tx, ty, 0), (tx, ty, 32.0), 0.7, mat_roof, 10))
            objs.append(add_box_part(f"Floodlight_{ix}_{iy}", (tx, ty, 33.2), (2.2, 6.0, 2.4), mat_light))

    # Team dugouts
    objs.append(add_box_part("Dugout_Home", (-12.0, HALF_WIDTH + 4.2, 1.2), (8.0, 2.2, 2.4), mat_dugout))
    objs.append(add_box_part("Dugout_Away", (12.0, HALF_WIDTH + 4.2, 1.2), (8.0, 2.2, 2.4), mat_dugout))

    blend_path = ASSETS_DIR / "blender/stadium_01/standread_arena_one_v1.blend"
    blend_path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(blend_path))
    export_fbx_and_glb("SM_StandreadArenaOne", objs)


def main() -> None:
    os.environ["PYTHONHASHSEED"] = "0"
    build_football()
    build_footballer()
    build_stadium_arena_one()
    print("PASS: generated Standread Footballer, Match Football, and Standread Arena One (.blend/.fbx/.glb)")


if __name__ == "__main__":
    main()

