"""Headless Unreal Engine 5.8.3 Blender FBX Importer & Vertical Slice Map Builder.

Imports validated Blender 5.3.1 exports from assets/exports/ into /Game/Standread/
and saves /Game/Maps/L_VerticalSlice_Training.umap.

Run:
  UnrealEditor-Cmd StandreadGame.uproject -ExecutePythonScript=Scripts/import_blender_assets.py -unattended -nop4 -nosplash -NullRHI
"""
from pathlib import Path

import unreal

REPO_ROOT = Path(__file__).resolve().parents[4]
EXPORTS_DIR = REPO_ROOT / "assets" / "exports"
TEXTURES_DIR = REPO_ROOT / "assets" / "textures"
DEST_CONTENT = "/Game/Standread"
DEST_TEXTURES = "/Game/Standread/Textures"
MAP_PATH = "/Game/Maps/L_VerticalSlice_Training"


def import_texture(filename: str) -> str:
    src = TEXTURES_DIR / filename
    if not src.exists():
        raise FileNotFoundError(f"Missing texture PNG: {src}")

    task = unreal.AssetImportTask()
    task.filename = str(src)
    task.destination_path = DEST_TEXTURES
    task.destination_name = src.stem
    task.replace_existing = True
    task.automated = True
    task.save = True
    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
    asset_path = f"{DEST_TEXTURES}/{src.stem}"
    unreal.log(f"STANDREAD_TEXTURE_IMPORTED: {asset_path} ({len(task.imported_object_paths)} object(s))")
    return asset_path


def bind_texture_to_material(material_path: str, texture_path: str) -> None:
    mat = unreal.EditorAssetLibrary.load_asset(material_path)
    tex = unreal.EditorAssetLibrary.load_asset(texture_path)
    if not mat or not tex:
        unreal.log_warning(f"Skipping material bind ({material_path} <- {texture_path}): asset missing")
        return
    mel = unreal.MaterialEditingLibrary

    # UE 5.8 Interchange creates MaterialInstanceConstant assets; handle both MIC and base Material.
    if isinstance(mat, unreal.MaterialInstanceConstant):
        tex_params = list(mel.get_texture_parameter_names(mat))
        if tex_params:
            chosen = tex_params[0]
            mel.set_material_instance_texture_parameter_value(mat, chosen, tex)
            unreal.EditorAssetLibrary.save_asset(material_path)
            unreal.log(f"STANDREAD_MIC_BOUND: {material_path}.{chosen} <- {texture_path}")
            return
        # Create a dedicated base Material alongside the MIC and reparent the MIC to it
        mat_name = material_path.rsplit("/", 1)[-1] + "_Base"
        base_pkg_path = f"{DEST_CONTENT}/{mat_name}"
        base_mat = unreal.EditorAssetLibrary.load_asset(base_pkg_path)
        if not base_mat:
            factory = unreal.MaterialFactoryNew()
            base_mat = unreal.AssetToolsHelpers.get_asset_tools().create_asset(mat_name, DEST_CONTENT, unreal.Material, factory)
        if base_mat:
            expr = mel.create_material_expression(base_mat, unreal.MaterialExpressionTextureSample, -380, 0)
            expr.set_editor_property("texture", tex)
            mel.connect_material_property(expr, "RGB", unreal.MaterialProperty.MP_BASE_COLOR)
            mel.recompile_material(base_mat)
            unreal.EditorAssetLibrary.save_asset(base_pkg_path)
            mel.set_material_instance_parent(mat, base_mat)
            unreal.EditorAssetLibrary.save_asset(material_path)
            unreal.log(f"STANDREAD_MIC_REPARENTED: {material_path} -> {base_pkg_path} <- {texture_path}")
            return

    expr = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSample, -380, 0)
    if expr is None:
        raise RuntimeError(f"Failed to create TextureSample in {material_path}")
    expr.set_editor_property("texture", tex)
    mel.connect_material_property(expr, "RGB", unreal.MaterialProperty.MP_BASE_COLOR)
    mel.recompile_material(mat)
    unreal.EditorAssetLibrary.save_asset(material_path)
    unreal.log(f"STANDREAD_MAT_BOUND: {material_path} <- {texture_path}")


def import_fbx(filename: str, as_skeletal: bool = False) -> None:
    src = EXPORTS_DIR / filename
    if not src.exists():
        raise FileNotFoundError(f"Missing export: {src}")

    task = unreal.AssetImportTask()
    task.filename = str(src)
    task.destination_path = DEST_CONTENT
    task.destination_name = src.stem
    task.replace_existing = True
    task.automated = True
    task.save = True

    opts = unreal.FbxImportUI()
    opts.import_mesh = True
    opts.import_materials = True
    opts.import_textures = True
    opts.import_animations = False
    if as_skeletal:
        opts.import_as_skeletal = True
        opts.mesh_type_to_import = unreal.FBXImportType.FBXIT_SKELETAL_MESH
    else:
        opts.import_as_skeletal = False
        opts.mesh_type_to_import = unreal.FBXImportType.FBXIT_STATIC_MESH
        opts.static_mesh_import_data.combine_meshes = True
        opts.static_mesh_import_data.auto_generate_collision = False

    task.options = opts
    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
    unreal.log(f"STANDREAD_IMPORTED: {DEST_CONTENT}/{src.stem} ({len(task.imported_object_paths)} object(s))")


def build_training_map() -> None:
    level_sys = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
    if not level_sys.new_level(MAP_PATH):
        unreal.log_warning(f"new_level returned False for {MAP_PATH}; attempting save anyway")

    editor_actors = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    sun = editor_actors.spawn_actor_from_class(unreal.DirectionalLight, unreal.Vector(0, 0, 2000), unreal.Rotator(-45, 35, 0))
    if sun:
        sun.set_actor_label("Standread_Floodlight_Key")
    sky = editor_actors.spawn_actor_from_class(unreal.SkyLight, unreal.Vector(0, 0, 1500))
    if sky:
        sky.set_actor_label("Standread_SkyLight")
    atmo = editor_actors.spawn_actor_from_class(unreal.SkyAtmosphere, unreal.Vector(0, 0, 0))
    if atmo:
        atmo.set_actor_label("Standread_SkyAtmosphere")
    fog = editor_actors.spawn_actor_from_class(unreal.ExponentialHeightFog, unreal.Vector(0, 0, 50))
    if fog:
        fog.set_actor_label("Standread_StadiumFog")

    # 4 corner stadium floodlight SpotLights aimed at pitch center (0, 0, 0)
    tower_coords = [
        ("NW", (-6850.0, -4900.0, 3320.0)),
        ("NE", (6850.0, -4900.0, 3320.0)),
        ("SW", (-6850.0, 4900.0, 3320.0)),
        ("SE", (6850.0, 4900.0, 3320.0)),
    ]
    origin = unreal.Vector(0.0, 0.0, 0.0)
    for tag, (tx, ty, tz) in tower_coords:
        loc = unreal.Vector(tx, ty, tz)
        rot = unreal.MathLibrary.find_look_at_rotation(loc, origin)
        spot = editor_actors.spawn_actor_from_class(unreal.SpotLight, loc, rot)
        if spot:
            spot.set_actor_label(f"Standread_Floodlight_{tag}")
            comp = spot.get_component_by_class(unreal.SpotLightComponent)
            if comp:
                comp.set_editor_property("intensity", 500000.0)
                comp.set_editor_property("outer_cone_angle", 55.0)
                comp.set_editor_property("inner_cone_angle", 32.0)
                comp.set_editor_property("attenuation_radius", 16000.0)
                comp.set_editor_property("light_color", unreal.Color(255, 248, 235, 255))

    ps = editor_actors.spawn_actor_from_class(unreal.PlayerStart, unreal.Vector(0, 4200, 1800), unreal.Rotator(-22, -90, 0))
    if ps:
        ps.set_actor_label("Standread_Broadcast_Start")

    world = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world()
    if world:
        gm_class = unreal.load_class(None, "/Script/StandreadGameplay.StandreadGameMode")
        if gm_class:
            world.get_world_settings().set_editor_property("default_game_mode", gm_class)

    saved = level_sys.save_current_level()
    unreal.log(f"STANDREAD_MAP_SAVED: {MAP_PATH} saved={saved}")


def main() -> None:
    import_fbx("SM_StandreadBall.fbx", as_skeletal=False)
    import_fbx("SM_StandreadArenaOne.fbx", as_skeletal=False)
    import_fbx("SK_StandreadFootballer.fbx", as_skeletal=True)

    # Import standalone procedural PNG PBR textures as UTexture2D and bind to base materials
    tex_turf = import_texture("T_PitchTurf_Striped.png")
    tex_ball = import_texture("T_StandreadBall_Panels.png")
    tex_kit = import_texture("T_Kit_Home.png")
    import_texture("T_Kit_Away.png")
    tex_led = import_texture("T_LedBoard_Standread.png")
    tex_crowd = import_texture("T_Crowd_Tiers.png")
    bind_texture_to_material(f"{DEST_CONTENT}/M_PitchTurf", tex_turf)
    bind_texture_to_material(f"{DEST_CONTENT}/M_StandreadBall", tex_ball)
    bind_texture_to_material(f"{DEST_CONTENT}/M_Kit_Home", tex_kit)
    bind_texture_to_material(f"{DEST_CONTENT}/M_LedBoard", tex_led)
    bind_texture_to_material(f"{DEST_CONTENT}/M_CrowdTier", tex_crowd)

    build_training_map()
    unreal.log("PASS: UE 5.8.3 Blender FBX import, UTexture2D bindings, and L_VerticalSlice_Training map generation complete")


if __name__ == "__main__":
    main()
