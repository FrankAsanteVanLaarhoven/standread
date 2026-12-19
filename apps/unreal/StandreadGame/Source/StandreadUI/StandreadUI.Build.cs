using UnrealBuildTool;

public class StandreadUI : ModuleRules
{
    public StandreadUI(ReadOnlyTargetRules Target) : base(Target)
    {
        PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
        PublicDependencyModuleNames.AddRange(new string[] {
            "Core",
            "CoreUObject",
            "Engine",
            "StandreadSimBridge"
        });
    }
}

