using UnrealBuildTool;

// Loaded before the graphics start (the .uplugin says PostConfigInit), so it needs nothing but the core.
public class KerbsideMetal : ModuleRules
{
    public KerbsideMetal(ReadOnlyTargetRules Target) : base(Target)
    {
        PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
        PublicDependencyModuleNames.Add("Core");
        if (Target.Platform == UnrealTargetPlatform.Mac) PublicFrameworks.AddRange(new[] { "AppKit", "Foundation", "Metal", "QuartzCore" });
    }
}
