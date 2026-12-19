using UnrealBuildTool;
using System.Collections.Generic;

public class StandreadGameTarget : TargetRules
{
    public StandreadGameTarget(TargetInfo Target) : base(Target)
    {
        Type = TargetType.Game;
        DefaultBuildSettings = BuildSettingsVersion.Latest;
        IncludeOrderVersion = EngineIncludeOrderVersion.Latest;
        ExtraModuleNames.AddRange(new string[] { "StandreadSimBridge", "StandreadUI", "StandreadGameplay" });
    }
}

