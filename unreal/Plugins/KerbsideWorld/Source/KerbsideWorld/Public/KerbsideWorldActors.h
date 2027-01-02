#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "GameFramework/Character.h"
#include "GameFramework/GameModeBase.h"
#include "GameFramework/HUD.h"
#include "Kismet/BlueprintFunctionLibrary.h"
#include "KerbsideJump.h"
#include "KerbsideSeat.h"
#include "KerbsideStairWalk.h"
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
    /** How fast somebody really gets on (cm/s), whose movement says ``Asked``: against a thing they cannot pass that goes on saying the pace that
     *  was wanted, or jumps to and fro, and they walked where they stood. ``At`` and ``Way`` are kept from call to call. Pure. */
    static float GroundSpeed(FVector2D& At, FVector2D& Way, const FVector2D& Now, float Asked, float Dt);
    /** The height a body stands at, from the ground under its middle and its two feet (cm). Pure. */
    static float StandsAt(float Middle, float Left, float Right);
    /** How far behind a view that follows at ``Rate`` (a second) still is, after ``Moved`` in ``Dt``: the same whatever the frames' lengths. Pure. */
    static FVector Behind(const FVector& Was, const FVector& Moved, float Dt, float Rate);
    /** The body put on what is under it, after each frame's walk (UKerbsideMovement). */
    void SetOnGround(float DeltaSeconds);
    /** How they are on a flight of steps. */
    const FKerbsideStairWalk& OnStairs() const { return Stairs; }
    /** Wear roster entry Index; false if it is missing or will not load. */
    UFUNCTION(BlueprintCallable, Category="Kerbside|Character") bool WearCharacter(int32 Index);
    /** A body with its own clips on a mesh, so many times its size. */
    static void PutOn(USkeletalMeshComponent* Own, class USkeletalMesh* Body, float Scale);
    /** The player's own body (KerbsideWho.h): made ``MadeCm`` tall, worn ``TallCm`` tall, on soles ``Sole`` thick. */
    void WearBody(class USkeletalMesh* Body, float MadeCm, float TallCm, float Sole, const FString& Called);
    /** Stood at ``At`` (its height looked for) facing ``Yaw``, once there is ground there: the walker
     *  waits, out of the fall, while the tile comes in. Outside their home at first, and back on
     *  the last ground they stood on if they ever get off the city. */
    void StandAt(const FVector2D& At, float Yaw, bool bSeeAlong);
    /** Whether to go on waiting for ground: for as long as the place's tile is still coming in, however slow the
     *  machine (ten minutes were not enough once, and one was put back where one had not asked to be), and a few
     *  seconds beyond for its collision. TileInFor: seconds since nothing more was coming there. Pure. */
    static bool KeepWaiting(float TileInFor) { return TileInFor < 8.f; }
    /** Whether the ground is through your body: nobody stands on one ground with another between their knees and their eyes. Pure. */
    static bool IsSunk(float FeetZ, float GroundZ) { return GroundZ - FeetZ > 60.f && GroundZ - FeetZ < 170.f; }
    /** The city's ground through the body of whoever stands at ``Feet``: never a car, a table or a floor, which are no ground of the city's. */
    static bool StreetOver(const UWorld* World, const FVector& Feet, float& OutZ);
    /** Whether a floor (of a room, or the street unless ``bRoomsOnly``) goes through the body of who stands at ``Feet``, over their
     *  shoes and under their chest: it came in after them. ``OutZ`` is its top. */
    static bool FloorThrough(const UWorld* World, const AActor* Who, const FVector& Feet, bool bRoomsOnly, float& OutZ);
    /** Whether there is no ground at a place yet, and its part of the city is still being read: nobody goes on to it till
        it is in. False the moment it is, and where nothing more is coming. */
    static bool IsComing(const UWorld* World, const FVector& At);
    /** The same anywhere on the way ahead, as far as ``FarCm``. */
    static bool IsComingAhead(const UWorld* World, const FVector& From, const FVector2D& Way, float FarCm);
    /** How far ahead whoever goes so fast (cm/s) looks for it: a jump's length, and room to stop as when the key is let go. Pure. */
    static float LookAheadCm(float Speed) { return 80.f + Speed * .8f; }
    /** Set down at once in a room under the city (a courtroom): it needs no ground of the city's. */
    void StandIn(const FVector& Feet, float Yaw);
    /** In someone's hands (KerbsidePlay.h): walked to ``At`` and turned to ``Yaw`` by them, doing HeldAct. */
    void Hold(const FVector2D& At, float Yaw);
    /** Caught: held where you are at this moment, your run at an end. */
    void HoldStill();
    void LetGo();
    /** Turned to a way at once (carried over a sill: KerbsideGlass.h). */
    void FaceNow(float Yaw) { Heading = Yaw; SetActorRotation(FRotator(0.f, Yaw, 0.f)); }
    bool IsHeldFast() const { return bHeldFast; }
    /** Carried by a move of its own (up a fence: KerbsideClimb.h; on a bicycle: KerbsideBike.h): no walking, no collision of the
     *  walk's, stood where it says each frame till it lets go; in somebody's hands or put elsewhere meanwhile it is over. */
    void Carry(bool bOn);
    void CarryTo(const FVector& Feet, float Yaw, float SpeedCm = 0.f);
    bool IsCarried() const { return bCarried; }
    /** Waiting for the ground of the place it was put at. */
    bool IsWaiting() const { return bWaiting; }
    /** What the move keys ask: ahead and to the right (-1 .. 1), and the way that is, for the view. */
    FVector2D KeysHeld() const { return FVector2D(ForwardHeld, RightHeld); }
    /** Sat down: your feet at ``Feet`` before the seat, facing ``Yaw``, ``RaiseCm`` up for a stool, in the captured pose. A move key gets
     *  you up again where you stood (the page's sitAt and standUp, view.mjs). */
    void SitAt(const FVector& Feet, float Yaw, float RaiseCm);
    /** Sat down on a seat as it really is, by your own few steps and a captured way down (KerbsideSeat.h); a body without those, as above. */
    void SitOnSeat(const FKerbsideSeatPlace& Where);
    FKerbsideSeating& Seats() { return Seating; }
    const FKerbsideSeating& Seats() const { return Seating; }
    void GetUp();
    /** Up by the captured way, on a side that is free; GetUp is at once, for when something else wants you. */
    void StandUp() { if (Seating.IsOn()) Seating.GetUp(); else GetUp(); }
    bool IsSat() const { return bSat; }
    /** In a game of basketball (KerbsideHoops.h): your body, place and view are the game's till it is over. */
    void PlayBall(bool bOn, TSubclassOf<class UAnimInstance> Moves);
    void StandAtBall(const FVector& Feet, float BodyYaw, float Scale);
    bool IsFlying() const { return bFlying; }
    /** The code's next place once ``Pressed`` (0 up, 1 down, 2 left, 3 right) at place ``At``: 8 is the whole of it. Pure. */
    /** How far one way the keys ask to go: ``Value`` of all of them, or of the letters alone while a question has the arrows. */
    static float Steps(float Value, bool bOn, bool bBack, bool bArrowsTaken);
    static int32 CodeNext(int32 At, int32 Pressed)
    {
        static constexpr int32 Code[8] = {0, 0, 1, 1, 2, 3, 2, 3};
        if (At >= 0 && At < 8 && Code[At] == Pressed) return At + 1;
        return Pressed == 0 ? (At == 2 ? 2 : 1) : 0;   // (a third up is still two ups)
    }
    FName HeldAct;
    /** Off in a car or a bus, or back. */
    void Away(bool bAway);
    /** One of the body's own clips, once (KerbsideGaitAnim). */
    void PlayAct(FName Act);
    /** Through your own eyes: your body is drawn for so long, as you are in a move of the library. */
    void ShowMove(float Seconds);
    /** Whether a move or an act has the body: no key moves it till that is over (docs/199-fight.md). */
    bool IsBusy();
    /** A captured pose kept up till it is let go (None). */
    void HoldAct(FName Act);
    /** Which entry a player gets: -KerbsideCharacter=<name or index> if given, else at random. */
    static int32 PickCharacter(const TArray<FString>& Names, int32 Count, const FString& Asked, int32 Roll);
    /** Whether a body of the roster has the captured moves (the app's own people; a MetaHuman has none). Pure. */
    static bool HasMoves(const FSoftObjectPath& Body);
    /** F: through the eyes, or behind (the app's F). The walker starts behind, as the app does. */
    UFUNCTION(BlueprintCallable, Category="Kerbside|Character") void ToggleView();
    UFUNCTION(BlueprintCallable, Category="Kerbside|Character") bool IsFirstPerson() const;
    /** Escape lets the mouse go (a pointer to click with); a click in the window takes it back. */
    UFUNCTION(BlueprintCallable, Category="Kerbside|Controls") void FreeMouse();
    UFUNCTION(BlueprintCallable, Category="Kerbside|Controls") void CaptureMouse();
    UFUNCTION(BlueprintPure, Category="Kerbside|Controls") bool IsMouseFree() const;
    /** ? or /: the controls card (AKerbsideHUD draws it). */
    UPROPERTY(BlueprintReadOnly, Category="Kerbside|Controls") bool bShowControls = false;
    UPROPERTY(BlueprintReadOnly, Category="Kerbside|Controls") float ControlsHintSeconds = 12.f;
    /**
     * W A S D go the way you look (LookWay): the walker turns to it on its feet, and through the
     * eyes sidesteps. The arrows steer as the app's do (page module 26, walkTurn): Up walks the way it faces; Left and
     * Right turn it round a curve whose radius grows with speed (0.3 s of radius, 0.4-2 m, at
     * most 3.3 rad/s), a step turn on the spot below 1.1 m/s; Down pivots it to face back, then
     * walks on. The view swings round behind it as it walks, unless the mouse has just looked.
     * Returns the turn rate (rad/s) and the share of the pace kept on the curve.
     */
    static FVector2D WalkTurn(float SpeedMetresPerSecond);
    /** The way asked for by W/S (``Forward``) and D/A (``Right``) for a view along ``ViewYaw`` (degrees). Pure. */
    static float LookWay(float Forward, float Right, float ViewYaw) { return FRotator::NormalizeAxis(ViewYaw + FMath::RadiansToDegrees(FMath::Atan2(Right, Forward))); }
    /** Turning to a way ``Delta`` degrees off at ``Speed`` (m/s): how far this ``Dt``, and the share of the pace kept. Pure. */
    static FVector2D TurnTo(float Delta, float Speed, float Dt);
    /** The app's paces (module 22 avatarMoveSpeed): a walk is 0.75 of the sprint's 4.29 m/s. */
    static constexpr float SprintCmPerSecond = 429.f;
    static constexpr float WalkCmPerSecond = 322.f;
    /** What a "next" file asks (WaitsForNext): the tour's file and where its pictures go. Pure. */
    static bool ReadNext(const FString& Text, FString& OutTour, FString& OutShots);
    /** The pace asked for: nobody runs indoors (the owner, 28 December 2026). */
    static constexpr float PaceFor(bool bRunning, bool bInside) { return bRunning && !bInside ? SprintCmPerSecond : WalkCmPerSecond; }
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
    void JumpUp();
    void ToggleControls() { bShowControls = !bShowControls; ControlsHintSeconds = 0.f; }
    /** The camera kept as 1.2 had it: how far, and how low (KerbsideBoom.h). */
    void LookFrom();
    void ZoomIn();
    void ZoomOut();
    /** The day's weather and wind, for a developer (exec: KerbsideWeather / KerbsideWind): the app has no key for them. */
    UFUNCTION(Exec) void KerbsideWeather();
    UFUNCTION(Exec) void KerbsideWind();
    UFUNCTION(Exec) void KerbsideCharacter();
    /** Enter: into the car beside you (AKerbsideTraffic), or out of it (the app's Enter). */
    void UseVehicle();
    void Steer(float DeltaSeconds);
    void KeepOnGround(float DeltaSeconds);
    /** How far the body is let down to the ground from where the engine carries it (cm), its place without that, what is left of a
        step up or down it is still going through, and where it last stood. */
    float SetDown = 0.f, WornZ = -87.5f, StepLeft = 0.f, StoodZ = 0.f;
    FVector2D StoodAt = FVector2D::ZeroVector;
    /** GroundSpeed's: where you were, and how you have been getting on. */
    FVector2D WentFrom = FVector2D::ZeroVector, Went = FVector2D::ZeroVector;
    bool bStood = false;
    /** The view, a little behind (Behind). */
    void FollowView(float DeltaSeconds);
    FVector FollowedAt = FVector::ZeroVector, ViewBehind = FVector::ZeroVector;
    void StartAtHome();
    /** The arrows' code (up up down down left right left right): off the ground to look at the city from above, and down again
     *  on what is under you. W A S D or the arrows the way you look, Space up, Ctrl down, Shift faster. Nothing is run into. */
    void ListenForFlight();
    void Fly(bool bOff);
    void FlyOn(float DeltaSeconds);
    /** How fast it is turning (degrees a second), for its feet (UKerbsideGaitAnim). */
    float TurningNow = 0.f;
    FVector2D WaitingAt = FVector2D::ZeroVector, SafeAt = FVector2D::ZeroVector, StartedAt = FVector2D::ZeroVector;
    float WaitingYaw = 0.f, WaitedSeconds = 0.f, TilesInFor = 0.f, SafeZ = 0.f, SinceSafe = 0.f, HomeWait = 30.f, SinceFloor = 0.f;
    bool bDark = false, bWaiting = false, bSeeAlongThen = false, bSafe = false, bHomeDone = false;
    int32 Wearing = INDEX_NONE;
    /** How you were before the game: your body on you, and the view. */
    struct { FTransform Body; float Arm = 342.f, Lens = 80.f; FVector Side = FVector::ZeroVector; bool bClips = false, bEyes = false; } BeforeBall;
    bool bAtBall = false;
    bool bRoofOver = false, bHeldFast = false, bIndoorsBelow = false, bFlying = false, bWasBehind = false;
    int32 CodeAt = 0;
    double CodeLast = 0.0;
    FVector2D HeldAt = FVector2D::ZeroVector;
    float HeldYaw = 0.f, HeldZ = 0.f;
    void BeHeld(float DeltaSeconds);
    void SitOn(float DeltaSeconds);
    /** The seat let go of, wherever you are. */
    void EndSit();
    /** How long the captured way down on to a seat lasts (tools/moves SitDown); 0 without it. */
    float DownFor = 0.f;
    /** In the courthouse the view from behind is higher and more to one side: its rooms are small, and your head filled the picture. */
    bool bCourtView = false;
    /** Where you stood to sit, the seat, for how long, and whether every move key has been let go of since. */
    FVector SatFrom = FVector::ZeroVector, SatAt = FVector::ZeroVector;
    float SatYaw = 0.f, SatFor = 0.f, EyesWere = 0.f;
    bool bSat = false, bKeysUp = false, bCarried = false;
    FKerbsideJump Jumping;
    /** On a flight of steps. */
    FKerbsideStairWalk Stairs;
    virtual void OnJumped_Implementation() override;
    FKerbsideSeating Seating;
    float BaseGroundFriction = 8.f;
    float BaseBraking = 2048.f;
    float ForwardHeld = 0.f, RightHeld = 0.f;
    bool bSprint = false;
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
    struct FTourStop { FString Name; FVector2D At = FVector2D::ZeroVector; float Yaw = 0.f, Pitch = -8.f, Arm = 342.f, Seconds = 8.f, Walk = 0.f, Enter = -1.f, Height = 0.f; bool bEntered = false, bStay = false; TArray<FString> Before; };
    /** Your own body and all that is worn on it, not drawn to you (through the eyes; the view come in to the shoulder). */
    void HideOwnBody(bool bHide);
    /** In first person: the body seen, but for its head, while a move of its own is played. */
    void ShowOwnAct(bool bShow);
    bool bOwnAct = false;
    double OwnActUntil = 0.0;
    void LoadTour(const FString& File);
    /**
     * -KerbsideNext=<dir>: with its pictures taken the game stays open for the next tour (tools/dev/open_game.mjs): it
     * writes "done" there, and takes the tour named in "next" (the tour's file, then where its pictures go), or closes
     * when there is a "close", or after two minutes with nobody.
     */
    bool WaitsForNext(float DeltaSeconds);
    FString NextDir;
    float NextWaited = 0.f;
    void TakeTour(float DeltaSeconds);
    TArray<FTourStop> Tour;
    float TourWalk = 0.f;
    bool bMemoryTold = false;
    float TourWaited = 0.f;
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
    static AKerbsideHUD* Of(const class APlayerController* Player);
    virtual void DrawHUD() override;
    virtual void Tick(float DeltaSeconds) override;

    /** The button held down (the owner, 1 January 2027): the dot in the middle becomes a pointer that goes where you move it
     *  while you hold, and letting go presses what it is on and gives you back the look. A short click is Tapped. Esc, and
     *  whatever has a screen of its own (the phone), frees it for good: a click on a button presses it; a click anywhere
     *  else goes back to looking round with the mouse. */
    void FreeMouse(bool bSay = true);
    void CaptureMouse();
    bool IsMouseFree() const { return bMouseFree || bHeldOut; }
    /** Out only for as long as the button is held. */
    bool IsHeldOut() const { return bHeldOut; }
    /** The button was pressed and let go of at once, just now, while the mouse looks round: a click of the dot's. */
    bool Tapped() const;
    /** Where the pointer points into the street: its eye and its way. */
    bool Ray(FVector& Eye, FVector& Way) const;
    /** How long the button is held before the pointer comes (s), and how far round the ring is of it: 0 with nothing held. Pure. */
    static constexpr double HoldS = .6, TapS = .3;
    static float Held(double DownFor) { return DownFor <= TapS * .5 ? 0.f : FMath::Clamp(static_cast<float>((DownFor - TapS * .5) / (HoldS - TapS * .5)), 0.f, 1.f); }
    struct FButton { FBox2D At; FString Act, Id; };
    /** Something to click, drawn this frame: AKerbsidePlay::Pressed gets ``Act`` and ``Id``. */
    void AddButton(const FBox2D& At, const FString& Act, const FString& Id);
    /** Whether the pointer is out and over a place. */
    bool Over(const FBox2D& At) const;
    FVector2D PointerAt() const { return Pointer; }
    /** The button on top at a place, or null. Pure. */
    static const FButton* ButtonAt(const TArray<FButton>& Among, const FVector2D& Where);
    /** (For a tour: a click at a share of the screen, or on the button of an id.) */
    void ClickOn(const TArray<FString>& Where);
    void HoldFor(double Seconds, const FVector2D& Share);
private:
    /** The help card: KerbsideKeys.h, by what you are doing. */
    void DrawControls();
    void ReadPointer();
    void Click();
    void HoldPointer(APlayerController* Player);
    void DrawPointer();
    TArray<FButton> Buttons;
    FVector2D Pointer = FVector2D(-1.0, -1.0), LastSize = FVector2D::ZeroVector;
    double FreedAt = -100.0;
    bool bMouseFree = false, bPointerSet = false, bHeldOut = false;
    double DownAt = -1.0, TourHoldTill = -1.0;
    uint64 TapFrame = 0;
};

/**
 * The end of the map: a wall nobody sees, a little inside the last street that was built, along
 * every side of a tile with no tile beyond it (setup_world.py gives it the tiles). Walkers and cars
 * stop at it; nothing seen, and no camera, does. (The web city holds you to its own area too.)
 */
UCLASS(Blueprintable)
class KERBSIDEWORLD_API AKerbsideWorldEdge : public AActor
{
    GENERATED_BODY()
public:
    AKerbsideWorldEdge();
    /** The built tiles' indices (x east, y south) and their size (cm). */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Edge") TArray<FIntPoint> Tiles;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Edge") float TileCm = 25000.f;
    /** How far inside the edge the wall stands, how thick and how high. */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Edge") float InsideCm = 400.f;
    static constexpr float ThickCm = 200.f, HighCm = 60000.f;
    /** The walls: a box each, centre and half size. Pure. */
    static TArray<FBox> WallsFor(const TArray<FIntPoint>& Tiles, float TileCm, float InsideCm);
    /** Whether a place is on the map, inside the walls. */
    UFUNCTION(BlueprintPure, Category="Kerbside|Edge") bool Holds(const FVector2D& At) const;
    /** Whether anything was built under a place. (The live city runs on past the map, as its streets do:
        a car out there would drive on nothing.) */
    bool Built(const FVector2D& At) const { return Tiles.Contains(FIntPoint(FMath::FloorToInt32(At.X / TileCm), FMath::FloorToInt32(At.Y / TileCm))); }
    /** How far ahead a car going so fast (cm/s) must see the edge to stop short of it, at a firm brake. Pure. */
    static float StoppingCm(float Speed) { return 450.f + Speed * .3f + Speed * Speed / (2.f * 600.f); }
    /** Told once you come up to it (the HUD shows the line for a few seconds). */
    void Say();
    /** The line to show now, or empty. */
    FString Line() const;
    virtual void BeginPlay() override;
    virtual void Tick(float DeltaSeconds) override;
private:
    double SaidAt = -1000.0;
};

UCLASS()
class KERBSIDEWORLD_API AKerbsideGameMode : public AGameModeBase
{
    GENERATED_BODY()
public:
    AKerbsideGameMode();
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

    /** A tree's trunk to walk into: one upright capsule at its foot (cm), and nothing for its crown. */
    UFUNCTION(BlueprintCallable, Category="Kerbside")
    static bool TrunkCollision(class UStaticMesh* Mesh, const FVector& Foot, float RadiusCm, float TopCm);

    /**
     * No light shape (distance field) for a mesh that is kept out of that lighting: Unreal builds one
     * for it all the same, 1 to 20 s each, when the mesh is first loaded. bBuildNow false where
     * ConfigureSurfaceNanite follows and compiles it. (Python's own way there, the static mesh
     * editor's subsystem, is not in a commandlet.)
     */
    UFUNCTION(BlueprintCallable, Category="Kerbside")
    static bool LeaveOutLightShape(class UStaticMesh* Mesh, bool bBuildNow = true);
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
