#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "GameFramework/Character.h"
#include "GameFramework/GameModeBase.h"
#include "GameFramework/HUD.h"
#include "Kismet/BlueprintFunctionLibrary.h"
#include "KerbsideWorldActors.generated.h"

/** One native atmosphere rig. Does not alter city geometry or surveyed elevations. */
UCLASS(Blueprintable)
class KERBSIDEWORLD_API AKerbsideSky : public AActor
{
    GENERATED_BODY()
public:
    AKerbsideSky();
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly) TObjectPtr<class USkyAtmosphereComponent> Atmosphere;
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly) TObjectPtr<class UDirectionalLightComponent> Sun;
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly) TObjectPtr<class USkyLightComponent> SkyLight;
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly) TObjectPtr<class UExponentialHeightFogComponent> Fog;
    /** The whole world's camera look (unbound): exposure metered as the page's eye would. */
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly) TObjectPtr<class UPostProcessComponent> Look;
    /** EV below what auto exposure picks: it meters a street of dark asphalt and shade, and
     *  lifted sunlit walls to white (a 0.2-0.4 albedo house read as paper). */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Daylight") float ExposureBias = -1.f;
    /** Degrees above horizon, not a claim about live weather/time. East=X, south=Y. */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Daylight", meta=(ClampMin="-10", ClampMax="90"))
    float SunElevation = 45.f;
    /** Bearing clockwise from true north. */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Daylight") float SunBearing = 210.f;
    UFUNCTION(BlueprintCallable, Category="Daylight") void UpdateDaylight();
    virtual void OnConstruction(const FTransform& Transform) override;
};

/** One thing within the walker's interaction radius, as the importer tagged it from docs/object-catalogue.json. */
USTRUCT(BlueprintType)
struct KERBSIDEWORLD_API FKerbsideNearbyThing
{
    GENERATED_BODY()
    /** kerbside.archetype:... -- e.g. furniture.street_light, vegetation.tree. */
    UPROPERTY(BlueprintReadOnly, Category="Kerbside|Nearby") FName Archetype;
    UPROPERTY(BlueprintReadOnly, Category="Kerbside|Nearby") FName Material;
    /** go_around, step_over, climb_over, walk_under, pass_through, enter, walk_on, swim. */
    UPROPERTY(BlueprintReadOnly, Category="Kerbside|Nearby") FName Traversal;
    /** To the nearest surface a probe ray met at knee or chest height; -1 where only overlapped. */
    UPROPERTY(BlueprintReadOnly, Category="Kerbside|Nearby") float DistanceCm = -1.f;
};

/**
 * What is round the walker, within the same radius the page uses (object catalogue
 * player.interaction_radius_m): every tagged city actor the radius overlaps, nearest first.
 * The city is merged a surface per tile, so one entry is "street lights within reach", not one
 * light. Collision itself is the meshes' own (setup_world.py makes the catalogue's solid
 * surfaces BlockAll); this only describes.
 */
UCLASS(ClassGroup=(Kerbside), meta=(BlueprintSpawnableComponent))
class KERBSIDEWORLD_API UKerbsideNearbyComponent : public UActorComponent
{
    GENERATED_BODY()
public:
    UKerbsideNearbyComponent();
    /** docs/object-catalogue.json player.interaction_radius_m, in centimetres. */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Nearby") float RadiusCm = 600.f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Nearby") float IntervalSeconds = .5f;
    /** A developer's readout (-KerbsideNearby turns it on): the app shows no such list. */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Nearby") bool bShowOnScreen = false;
    UPROPERTY(BlueprintReadOnly, Category="Kerbside|Nearby") TArray<FKerbsideNearbyThing> Nearby;
    UFUNCTION(BlueprintCallable, Category="Kerbside|Nearby") void Refresh();
    virtual void TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction) override;
private:
    float SinceRefresh = 0.f;
};

/** Collision-driven walker: no free-flight pawn, camera motion never translates feet. */
UCLASS(Blueprintable, Config=Game)
class KERBSIDEWORLD_API AKerbsideWalker : public ACharacter
{
    GENERATED_BODY()
public:
    /** Its movement is UKerbsideMovement: Unreal's own, swimming in Kerbside water (KerbsideWater.h). */
    AKerbsideWalker(const FObjectInitializer& ObjectInitializer);
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly) TObjectPtr<class UCameraComponent> Camera;
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly) TObjectPtr<UKerbsideNearbyComponent> NearbyThings;
    /** Behind the shoulder, for seeing who you are (V switches to it and back). */
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly) TObjectPtr<class USpringArmComponent> Boom;
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly) TObjectPtr<class UCameraComponent> ShoulderCamera;
    /**
     * The default characters a player is given one of at random (tools/unreal/characters_setup.py
     * writes the list into DefaultGame.ini). Each entry is a skeletal mesh on the UE5 mannequin
     * skeleton, worn as the walker's own mesh, or an actor class -- a built MetaHuman -- whose
     * skeletal meshes follow the walker's animated mesh.
     */
    UPROPERTY(Config, EditAnywhere, BlueprintReadWrite, Category="Kerbside|Character") TArray<FSoftObjectPath> Roster;
    /** Shown in the corner and the log: the roster entry's own name. */
    UPROPERTY(Config, EditAnywhere, BlueprintReadWrite, Category="Kerbside|Character") TArray<FString> RosterNames;
    /** The animation the walker's mesh plays: Epic's unarmed locomotion. */
    UPROPERTY(Config, EditAnywhere, BlueprintReadWrite, Category="Kerbside|Character") FSoftClassPath Animation;
    /** The body that poses a MetaHuman when the roster has no mannequin of its own. */
    UPROPERTY(Config, EditAnywhere, BlueprintReadWrite, Category="Kerbside|Character")
    FSoftObjectPath PoseMesh = FSoftObjectPath(TEXT("/Game/Characters/Mannequins/Meshes/SKM_Quinn_Simple.SKM_Quinn_Simple"));
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category="Kerbside|Character") FString CharacterName;
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category="Kerbside|Character") TObjectPtr<class UChildActorComponent> Appearance;

    /** How far under its zero a body's shoes reach (cm): it is stood that much higher. */
    static float SoleCm(const class USkeletalMesh* Body);
    /** Wear roster entry Index; false if it is missing or will not load. */
    UFUNCTION(BlueprintCallable, Category="Kerbside|Character") bool WearCharacter(int32 Index);
    /** Which entry a player gets: -KerbsideCharacter=<name or index> if given, else at random. */
    static int32 PickCharacter(const TArray<FString>& Names, int32 Count, const FString& Asked, int32 Roll);
    /** F: through the eyes, or behind (the app's F). The walker starts behind, as the app does. */
    UFUNCTION(BlueprintCallable, Category="Kerbside|Character") void ToggleView();
    UFUNCTION(BlueprintCallable, Category="Kerbside|Character") bool IsFirstPerson() const;
    /** Escape lets the mouse go (a pointer to click with); a click in the window takes it back. */
    UFUNCTION(BlueprintCallable, Category="Kerbside|Controls") void FreeMouse();
    UFUNCTION(BlueprintCallable, Category="Kerbside|Controls") void CaptureMouse();
    UFUNCTION(BlueprintPure, Category="Kerbside|Controls") bool IsMouseFree() const { return bMouseFree; }
    /** ? or /: the controls card (AKerbsideHUD draws it). */
    UPROPERTY(BlueprintReadOnly, Category="Kerbside|Controls") bool bShowControls = false;
    UPROPERTY(BlueprintReadOnly, Category="Kerbside|Controls") float ControlsHintSeconds = 12.f;
    /**
     * How the app's walker steers (page module 26, walkTurn): Up walks the way it faces; Left and
     * Right turn it round a curve whose radius grows with speed (0.3 s of radius, 0.4-2 m, at
     * most 3.3 rad/s), a step turn on the spot below 1.1 m/s; Down pivots it to face back, then
     * walks on. The view swings round behind it as it walks, unless the mouse has just looked.
     * Returns the turn rate (rad/s) and the share of the pace kept on the curve.
     */
    static FVector2D WalkTurn(float SpeedMetresPerSecond);
    /** The app's paces (module 22 avatarMoveSpeed): a walk is 0.75 of the sprint's 5.36 m/s. */
    static constexpr float SprintCmPerSecond = 536.f;
    static constexpr float WalkCmPerSecond = 402.f;
    /**
     * How grippy the ground is underfoot scales how hard the walker can turn and stop:
     * CharacterMovement's own ground friction ignores the surface, so a soaked painted line would
     * otherwise feel like dry asphalt. Friction 0.7 (dry asphalt) is the walker's normal grip.
     */
    static float GripFor(float SurfaceFriction);
    virtual void SetupPlayerInputComponent(UInputComponent* Input) override;
    virtual void BeginPlay() override;
    virtual void Tick(float DeltaSeconds) override;
private:
    void MoveForward(float Value);
    void MoveRight(float Value);
    void LookYaw(float Value);
    void LookPitch(float Value);
    void SprintOn() { bSprint = true; }
    void SprintOff() { bSprint = false; }
    void JumpUp() { Jump(); }
    void Click();
    void ToggleControls() { bShowControls = !bShowControls; ControlsHintSeconds = 0.f; }
    void ZoomIn();
    void ZoomOut();
    /** The day's weather and wind, for a developer (exec: KerbsideWeather / KerbsideWind): the app has no key for them. */
    UFUNCTION(Exec) void KerbsideWeather();
    UFUNCTION(Exec) void KerbsideWind();
    UFUNCTION(Exec) void KerbsideCharacter();
    /** Enter: into the car beside you (AKerbsideTraffic), or out of it (the app's Enter). */
    void UseVehicle();
    void Steer(float DeltaSeconds);
    int32 Wearing = INDEX_NONE;
    float BaseGroundFriction = 8.f;
    float BaseBraking = 2048.f;
    float ForwardHeld = 0.f, RightHeld = 0.f;
    bool bSprint = false, bMouseFree = false;
    /** Facing, degrees: the walker's own, not the view's. */
    float Heading = 0.f;
    /** A turn to face back still to make (degrees, signed), and whether Down is walking on after it. */
    float TurnBackLeft = 0.f;
    bool bBackLatched = false;
    float SinceLook = 10.f;
public:
    /** How far the view turns for the mouse: under half the engine's own (which flung the view
     *  round). Kerbside.ini [/Script/KerbsideWorld.KerbsideWalker] LookSensitivity, or -KerbsideLook=. */
    UPROPERTY(Config, EditAnywhere, BlueprintReadWrite, Category="Kerbside|Camera") float LookSensitivity = .45f;
private:
    /**
     * -KerbsideShots=<dir>: pictures of the street round the walker, for checking a build by
     * eye where no one can look at the window (four ways round, then from above the shoulder
     * looking down the street), taken once the world has had -KerbsideShotsAfter seconds
     * (default 60) to stream in; -KerbsideShotsQuit ends the game after.
     */
    void TakeShots(float DeltaSeconds);
    /**
     * -KerbsideTour=<file>: a walk round the city for checking it, a line a stop: name, x, y (world
     * cm), yaw[, pitch, arm cm, seconds, walk 0-1]. At each a picture <name>.png in the shots
     * folder and a line in the log: the frame rate there, its worst frame, what the game, render
     * and GPU each took, and the memory left.
     */
    struct FTourStop { FString Name; FVector2D At = FVector2D::ZeroVector; float Yaw = 0.f, Pitch = -8.f, Arm = 342.f, Seconds = 8.f, Walk = 0.f; };
    void LoadTour();
    void TakeTour(float DeltaSeconds);
    TArray<FTourStop> Tour;
    float TourUntil = 0.f, TourTime = 0.f, TourWorst = 0.f;
    int32 TourFrames = 0, TourSlow = 0;
    double TourGame = 0.0, TourRender = 0.0, TourGpu = 0.0;
    FString ShotsDir;
    float ShotsAfter = 60.f, ShotsClock = 0.f;
    int32 ShotsTaken = 0;
    bool bShotsQuit = false;
    bool bShotsPlaced = false;
};

/** The few words the app has on screen: the controls card (? or /) and, at first, how to get them. */
UCLASS()
class KERBSIDEWORLD_API AKerbsideHUD : public AHUD
{
    GENERATED_BODY()
public:
    virtual void DrawHUD() override;
    /** The app's key table (src/smc/city/ACTIONS.md) as far as Unreal plays it. */
    static TArray<FString> ControlLines();
};

UCLASS()
class KERBSIDEWORLD_API AKerbsideGameMode : public AGameModeBase
{
    GENERATED_BODY()
public:
    AKerbsideGameMode();
};

/**
 * The grass on a tile's lawns: clumps of blades as hierarchical instances, placed by the
 * exporter on park and yard ground and off every path, court and kerb. Its material bends the
 * blades in the wind and away from the walker (KerbsideCelestialSky::FoliageParameters). Drawn
 * only near the camera; never collides. Inferred ground cover, not surveyed plants.
 */
UCLASS(Blueprintable)
class KERBSIDEWORLD_API AKerbsideGrassField : public AActor
{
    GENERATED_BODY()
public:
    AKerbsideGrassField();
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category="Kerbside|Foliage") TObjectPtr<class UHierarchicalInstancedStaticMeshComponent> Grass;
    /** Clumps as (x, y, z cm, yaw degrees) and scale; the mesh and material set before. */
    UFUNCTION(BlueprintCallable, Category="Kerbside|Foliage")
    int32 PlantClumps(class UStaticMesh* Clump, class UMaterialInterface* Material, const TArray<FTransform>& Clumps, float CullCm = 6000.f);
};

/** Editor importer bridge; the imported city is static, never simulated as a loose body. */
UCLASS()
class KERBSIDEWORLD_API UKerbsideWorldLibrary : public UBlueprintFunctionLibrary
{
    GENERATED_BODY()
public:
    UFUNCTION(BlueprintCallable, Category="Kerbside")
    static bool ConfigureWorldMesh(class UStaticMesh* Mesh, bool BlocksPlayer);

    /**
     * Ground and paint through the ground runtime virtual textures (tools/unreal/ground_setup.py).
     * Ground draws itself and writes into Textures (bDrawInMainPass); paint only writes into them,
     * and is never drawn as a mesh of its own. Priority is the page's depth
     * order (0 at the bottom), so paint lands over asphalt as the browser draws it, with no two
     * coplanar surfaces in the main pass to fight.
     */
    UFUNCTION(BlueprintCallable, Category="Kerbside")
    static bool ConfigureGroundLayer(class UPrimitiveComponent* Component, const TArray<class URuntimeVirtualTexture*>& Textures,
                                     bool bDrawInMainPass, int32 Priority);

    /**
     * Nanite on or off for one surface, decided by what it is (ground_setup.nanite_policy). On,
     * its vertex positions step 2^-PositionPrecision cm rather than Nanite's automatic step for a
     * 250 m tile, so kerb lips and ramp edges keep their measured heights, and its fallback (what
     * collision cooks from) keeps every source triangle, compiled once. Off for paint: thin layers
     * are what Nanite's simplification pushes asphalt through. bFullFallback false for what
     * nothing collides with: the engine's own small fallback.
     */
    UFUNCTION(BlueprintCallable, Category="Kerbside")
    static bool ConfigureSurfaceNanite(class UStaticMesh* Mesh, bool bEnabled, int32 PositionPrecision, bool bPreserveArea = false, bool bFullFallback = true);
};

/**
 * One tile's street lamps (tools/unreal/lighting_setup.py places them where the page draws each
 * lamp's night glow): a downward spot light per lamp head, lit from dusk to dawn by the sun's
 * elevation, which it reads from the atmosphere's sun (the Celestial Vault sky). With MegaLights
 * on (install_runtime: r.MegaLights.EnableForProject) every lamp casts its shadow; without, none
 * does, so a Mac without MegaLights is not asked for hundreds of shadowed lights. It also writes
 * the city's night (0 day .. 1 night) into NightParameters "Night", which lit windows read.
 */
UCLASS(Blueprintable)
class KERBSIDEWORLD_API AKerbsideStreetLights : public AActor
{
    GENERATED_BODY()
public:
    AKerbsideStreetLights();
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category="Kerbside|Lights") TArray<TObjectPtr<class USpotLightComponent>> Lamps;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Lights") float LampLumens = 8000.f;
    /** Fully lit with the sun this far below the horizon, off this far above it. */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Lights") float FullBelowDegrees = -4.f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Lights") float OffAboveDegrees = 2.f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Lights") float AttenuationCm = 2500.f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Lights") TSoftObjectPtr<class UMaterialParameterCollection> NightParameters;
    /** Editor import: one lamp per position (world cm), in its colour. Returns how many. */
    UFUNCTION(BlueprintCallable, Category="Kerbside|Lights") int32 PlaceLamps(const TArray<FVector>& At, const TArray<FLinearColor>& Colours);
    /** 0 by day, 1 by night, smooth between (the importer's tests mirror this). */
    UFUNCTION(BlueprintPure, Category="Kerbside|Lights") static float NightFor(float SunElevationDegrees, float FullBelow, float OffAbove);
    UFUNCTION(BlueprintPure, Category="Kerbside|Lights") float SunElevationDegrees() const;
    UFUNCTION(BlueprintPure, Category="Kerbside|Lights") static bool MegaLightsEnabled();
    virtual void BeginPlay() override;
    virtual void Tick(float DeltaSeconds) override;
private:
    float SinceCheck = 10.f;
    float AppliedNight = -1.f;
    mutable TWeakObjectPtr<class UDirectionalLightComponent> Sun;
};

/**
 * Instances of one mesh placed by the importer: a tree species grown in the Procedural Vegetation
 * Editor where the page has that kind of tree (vegetation_setup.py), or one kind of furniture in
 * the rooms the interior engine laid out (interiors_setup.py).
 */
UCLASS(Blueprintable)
class KERBSIDEWORLD_API AKerbsideInstanceSet : public AActor
{
    GENERATED_BODY()
public:
    AKerbsideInstanceSet();
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category="Kerbside|Instances") TObjectPtr<class UHierarchicalInstancedStaticMeshComponent> Instances;
    UFUNCTION(BlueprintCallable, Category="Kerbside|Instances")
    int32 PlaceInstances(class UStaticMesh* Mesh, const TArray<FTransform>& Transforms, bool bCastShadow, bool bCollide);
};
