using UnrealBuildTool;

public class KerbsideCrowd : ModuleRules
{
    public KerbsideCrowd(ReadOnlyTargetRules Target) : base(Target)
    {
        PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
        PublicDependencyModuleNames.AddRange(new[] {
            "Core", "CoreUObject", "Engine", "ZoneGraph", "SmartObjectsModule", "GameplayTags"
        });
    }
}
