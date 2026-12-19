"""Headless UE 5.8.3 Vertical Slice Map, Asset, Material & Lighting Integrity Verifier.

Run:
  UnrealEditor-Cmd StandreadGame.uproject -ExecutePythonScript=Scripts/verify_vertical_slice.py -unattended -nop4 -nosplash -NullRHI
"""
import sys

import unreal

MAP_PATH = "/Game/Maps/L_VerticalSlice_Training"
REQUIRED_MESHES = [
    "/Game/Standread/SM_StandreadBall",
    "/Game/Standread/SM_StandreadArenaOne",
    "/Game/Standread/SK_StandreadFootballer",
]
REQUIRED_TEXTURES = [
    "/Game/Standread/Textures/T_PitchTurf_Striped",
    "/Game/Standread/Textures/T_StandreadBall_Panels",
    "/Game/Standread/Textures/T_Kit_Home",
]
REQUIRED_MICS = [
    "/Game/Standread/M_PitchTurf",
    "/Game/Standread/M_StandreadBall",
    "/Game/Standread/M_Kit_Home",
]
REQUIRED_ACTORS = {
    "Standread_Floodlight_Key",
    "Standread_SkyLight",
    "Standread_SkyAtmosphere",
    "Standread_StadiumFog",
    "Standread_Broadcast_Start",
    "Standread_Floodlight_NW",
    "Standread_Floodlight_NE",
    "Standread_Floodlight_SW",
    "Standread_Floodlight_SE",
}


def main() -> None:
    failures: list[str] = []

    for path in REQUIRED_MESHES + REQUIRED_TEXTURES:
        if not unreal.EditorAssetLibrary.load_asset(path):
            failures.append(f"Missing asset: {path}")

    mel = unreal.MaterialEditingLibrary
    for mic_path in REQUIRED_MICS:
        mic = unreal.EditorAssetLibrary.load_asset(mic_path)
        if not mic:
            failures.append(f"Missing MIC: {mic_path}")
            continue
        tex_val = mel.get_material_instance_texture_parameter_value(mic, "DiffuseColorMap")
        if not tex_val:
            failures.append(f"Unbound DiffuseColorMap on {mic_path}")

    level_sys = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
    if not level_sys.load_level(MAP_PATH):
        failures.append(f"Failed to load map: {MAP_PATH}")
    else:
        world = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world()
        gm = world.get_world_settings().get_editor_property("default_game_mode") if world else None
        if not gm or "StandreadGameMode" not in gm.get_name():
            failures.append(f"Unexpected default_game_mode: {gm}")

        actors = unreal.get_editor_subsystem(unreal.EditorActorSubsystem).get_all_level_actors()
        labels = {a.get_actor_label() for a in actors}
        missing_actors = sorted(REQUIRED_ACTORS - labels)
        if missing_actors:
            failures.append(f"Missing required map actors: {missing_actors}")

    if failures:
        for f in failures:
            unreal.log_error(f"VERIFY_FAIL: {f}")
        sys.exit(2)

    unreal.log("PASS: UE 5.8.3 vertical slice integrity verified (meshes, UTexture2D, MIC bindings, GameMode, 9 actors)")


if __name__ == "__main__":
    main()

