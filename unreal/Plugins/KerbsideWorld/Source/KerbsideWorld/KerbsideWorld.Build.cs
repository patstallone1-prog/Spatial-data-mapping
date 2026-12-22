using UnrealBuildTool;

public class KerbsideWorld : ModuleRules
{
    public KerbsideWorld(ReadOnlyTargetRules Target) : base(Target)
    {
        PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
        PublicDependencyModuleNames.AddRange(new[] {
            "Core", "CoreUObject", "Engine", "InputCore", "PhysicsCore", "ChaosVehicles", "CelestialVault", "DaySequence"
        });
        // The live city (AKerbsideLiveCity): the sidecar polled over HTTP (its header names the
        // request types), its snapshots read as JSON.
        PublicDependencyModuleNames.Add("HTTP");
        PrivateDependencyModuleNames.Add("Json");
        // The bay's waves (UKerbsideWaterWaves): the engine's Water plugin, which the project enables.
        PrivateDependencyModuleNames.Add("Water");
    }
}
