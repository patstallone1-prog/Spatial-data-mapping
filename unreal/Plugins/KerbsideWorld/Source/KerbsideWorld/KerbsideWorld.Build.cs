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
        // The basketball games, asked on every frame (KerbsideHoops.cpp).
        PrivateDependencyModuleNames.AddRange(new[] { "Sockets", "Networking" });
        // The phone's words, in letters of any size (KerbsidePhone.cpp).
        PrivateDependencyModuleNames.AddRange(new[] { "Slate", "SlateCore" });
        // The tour's frame times (AKerbsideWalker::TakeTour).
        PrivateDependencyModuleNames.AddRange(new[] { "RenderCore", "RHI" });
        // Graphics memory in smaller blocks, and what the Mac holds for the game (UKerbsideFramePace's trim).
        PrivateDependencyModuleNames.Add("KerbsideMetal");
        // The bay's waves (UKerbsideWaterWaves): the engine's Water plugin, which the project enables.
        PrivateDependencyModuleNames.Add("Water");
        // The hose, the fishing line and the water they carry (UKerbsideWork).
        PrivateDependencyModuleNames.AddRange(new[] { "Niagara", "CableComponent" });
        // The street lines' ribbons and the far city's shells, made in the editor (AKerbsideStreetLines,
        // UKerbsideFarBuilder).
        if (Target.bBuildEditor)
        {
            PrivateDependencyModuleNames.AddRange(new[] { "AssetRegistry", "MeshDescription", "StaticMeshDescription", "ImageCore", "UnrealEd", "TargetPlatform" });
        }
    }
}
