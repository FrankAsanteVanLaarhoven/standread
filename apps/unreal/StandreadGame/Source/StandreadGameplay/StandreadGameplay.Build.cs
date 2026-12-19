using UnrealBuildTool;

public class StandreadGameplay : ModuleRules
{
    public StandreadGameplay(ReadOnlyTargetRules Target) : base(Target)
    {
        PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
        PublicDependencyModuleNames.AddRange(new string[] {
            "Core",
            "CoreUObject",
            "Engine",
            "InputCore",
            "PoseSearch",
            "StandreadSimBridge",
            "StandreadUI"
        });
        PrivateDependencyModuleNames.AddRange(new string[] {
            "RHI"
        });
    }
}

