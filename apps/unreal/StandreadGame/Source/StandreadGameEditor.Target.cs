using UnrealBuildTool;
using System.Collections.Generic;

public class StandreadGameEditorTarget : TargetRules
{
    public StandreadGameEditorTarget(TargetInfo Target) : base(Target)
    {
        Type = TargetType.Editor;
        DefaultBuildSettings = BuildSettingsVersion.Latest;
        IncludeOrderVersion = EngineIncludeOrderVersion.Latest;
        ExtraModuleNames.AddRange(new string[] { "StandreadSimBridge", "StandreadUI", "StandreadGameplay" });
    }
}

