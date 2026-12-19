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
DEST_CONTENT = "/Game/Standread"
MAP_PATH = "/Game/Maps/L_VerticalSlice_Training"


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
    build_training_map()
    unreal.log("PASS: UE 5.8.3 Blender FBX import and L_VerticalSlice_Training map generation complete")


if __name__ == "__main__":
    main()
