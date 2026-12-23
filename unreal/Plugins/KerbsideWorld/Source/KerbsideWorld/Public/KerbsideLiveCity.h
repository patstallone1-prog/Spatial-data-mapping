#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "GameFramework/Character.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "HAL/PlatformProcess.h"
#include "Interfaces/IHttpRequest.h"
#include "Interfaces/IHttpResponse.h"
#include "KerbsideGaitAnim.h"
#include "KerbsideLiveCity.generated.h"

class FJsonObject;
class UStaticMesh;
class UStaticMeshComponent;
class USkeletalMesh;
class UAnimInstance;

/** One of the web city's vehicle bodies, imported by live_city_setup.py: its parts (static meshes,
 *  drawn at one transform), the vehicle kinds it is drawn for, its turn (the page's models face -z:
 *  90 degrees on top of the import's own) and the material slot its paint goes on. */
USTRUCT(BlueprintType)
struct FKerbsideLiveModel
{
    GENERATED_BODY()
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") FName Model;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") TArray<FSoftObjectPath> Meshes;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") TArray<FName> Kinds;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") float YawOffset = 90.f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") FName PaintSlot;
};

/** A vehicle kind's model when the snapshot's own is not imported. */
USTRUCT(BlueprintType)
struct FKerbsideLiveKindModel
{
    GENERATED_BODY()
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") FName Kind;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") FName Model;
};

/** A shop of the city's record near the player (what a buy may name). */
USTRUCT(BlueprintType)
struct FKerbsideLiveShop
{
    GENERATED_BODY()
    UPROPERTY(BlueprintReadOnly, Category="Kerbside|Live") FString Id;
    UPROPERTY(BlueprintReadOnly, Category="Kerbside|Live") FString Name;
    UPROPERTY(BlueprintReadOnly, Category="Kerbside|Live") FVector Location = FVector::ZeroVector;
    UPROPERTY(BlueprintReadOnly, Category="Kerbside|Live") float DistanceCm = 0.f;
    UPROPERTY(BlueprintReadOnly, Category="Kerbside|Live") TArray<FString> Items;
};

/** Movement for a live person: nothing simulated, only the velocity and acceleration the sidecar's
 *  walk gives, for the walker's animation Blueprint to read (its speed and "should move"). */
UCLASS()
class KERBSIDEWORLD_API UKerbsideLiveMovement : public UCharacterMovementComponent
{
    GENERATED_BODY()
public:
    UKerbsideLiveMovement();
    void Drive(const FVector& NewVelocity);
    virtual void TickComponent(float DeltaTime, enum ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction) override;
};

/** One of the city's people as drawn: a roster character with the walker's animation, put where
 *  the sidecar says (no collision, no movement of its own). Pooled by AKerbsideLiveCity. */
UCLASS(NotPlaceable, Transient)
class KERBSIDEWORLD_API AKerbsideLiveNpc : public ACharacter
{
    GENERATED_BODY()
public:
    AKerbsideLiveNpc(const FObjectInitializer& ObjectInitializer);
    UKerbsideLiveMovement* LiveMovement() const;
};

DECLARE_DYNAMIC_MULTICAST_DELEGATE_ThreeParams(FKerbsideLiveCommandDone, const FString&, Command, bool, bOk, const FString&, ResultJson);

/**
 * The web city's living city: its people, traffic (cars, taxis, vans, buses, bicycles) and
 * economy, as the page runs them -- not a copy. The simulation is docs/city (fleet.mjs, transit.mjs,
 * the city server's CityWorld) run headless by the sidecar, ``node server/live/serve.mjs``
 * (docs/146-unreal-live-city.md), which this actor starts if it is not running and RepoPath (or the
 * repository two folders above the project) has it.
 *
 * Ten times a second it asks the sidecar where everyone is (GET /live?frame=ue) and eases each one
 * there: vehicles as pooled static mesh parts of the page's own models (paint as custom primitive
 * data 0-2; lights as 3 head, 4 brake), people as pooled characters wearing the player roster's
 * meshes with the walker's animation driven by their speed. Twice a second it tells the sidecar
 * where the player is (POST /command), so the city round them is the one kept and the drivers
 * brake for them. Ground height is traced here (the sidecar has none).
 */
UCLASS(Config=Game, Blueprintable)
class KERBSIDEWORLD_API AKerbsideLiveCity : public AActor
{
    GENERATED_BODY()
public:
    AKerbsideLiveCity();

    /** Where the sidecar answers. */
    UPROPERTY(Config, EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") FString SidecarUrl = TEXT("http://127.0.0.1:8791");
    /** Start ``node server/live/serve.mjs`` when nothing answers (and stop it at the end of play). */
    UPROPERTY(Config, EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") bool bLaunchSidecar = true;
    /** The repository holding server/live/serve.mjs (empty: KERBSIDE_REPO, else two folders above the project). */
    UPROPERTY(Config, EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") FString RepoPath;
    /** Node (empty: /opt/homebrew/bin/node, /usr/local/bin/node, /usr/bin/node). */
    UPROPERTY(Config, EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") FString NodePath;
    /** The part of the city the sidecar keeps ("marina": the exported map, half the memory; empty: all of it). */
    UPROPERTY(Config, EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") FString LiveArea = TEXT("marina");
    /** New bodies and cars made for one snapshot, at most: the rest come with the next. */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") int32 MaxMadeAtOnce = 4;
    UPROPERTY(Config, EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") TArray<FKerbsideLiveModel> Models;
    UPROPERTY(Config, EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") TArray<FKerbsideLiveKindModel> KindModels;
    /** People's meshes (empty: the player roster, [/Script/KerbsideWorld.KerbsideWalker] Roster). */
    UPROPERTY(Config, EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") TArray<FSoftObjectPath> PeopleMeshes;
    /** Their animation (empty: the walker's, [/Script/KerbsideWorld.KerbsideWalker] Animation). */
    UPROPERTY(Config, EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") FSoftClassPath PeopleAnimation;
    /** The import's own turn (setup_world.py import_probe), added to every model's. */
    UPROPERTY(Config, EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") float ImportYaw = 0.f;
    /** A roster mesh's own turn (the UE5 mannequin faces +Y). */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") float PersonYawOffset = -90.f;
    /** The app's crowd bodies face the other way from Epic's mannequins once imported. */
    UPROPERTY(Config, EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") float CrowdYawOffset = -90.f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") int32 MaxPeople = 300;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") int32 MaxVehicles = 150;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") float VisibleRadiusCm = 40000.f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") float PollSeconds = .1f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") float PlayerSeconds = .5f;

    // ---- for the HUD ---------------------------------------------------------------------------
    UPROPERTY(BlueprintReadOnly, Category="Kerbside|Live") bool bConnected = false;
    UPROPERTY(BlueprintReadOnly, Category="Kerbside|Live") bool bWarming = true;
    /** The game's clock (a day in 72 real minutes): "Thu 19:05", its hour (0-24), day number, night. */
    UPROPERTY(BlueprintReadOnly, Category="Kerbside|Live") FString ClockLabel;
    UPROPERTY(BlueprintReadOnly, Category="Kerbside|Live") float GameHour = 12.f;
    UPROPERTY(BlueprintReadOnly, Category="Kerbside|Live") int32 GameDay = 0;
    UPROPERTY(BlueprintReadOnly, Category="Kerbside|Live") bool bNight = false;
    /** The player's wallet and what they owe, in cents (the city server's books). */
    UPROPERTY(BlueprintReadOnly, Category="Kerbside|Live") bool bJoined = false;
    UPROPERTY(BlueprintReadOnly, Category="Kerbside|Live") int64 WalletCents = 0;
    UPROPERTY(BlueprintReadOnly, Category="Kerbside|Live") int64 OwedCents = 0;
    UPROPERTY(BlueprintReadOnly, Category="Kerbside|Live") FString Job;
    UPROPERTY(BlueprintReadOnly, Category="Kerbside|Live") TArray<FKerbsideLiveShop> NearbyShops;
    UPROPERTY(BlueprintReadOnly, Category="Kerbside|Live") int32 PeopleShown = 0;
    UPROPERTY(BlueprintReadOnly, Category="Kerbside|Live") int32 VehiclesShown = 0;
    UPROPERTY(BlueprintAssignable, Category="Kerbside|Live") FKerbsideLiveCommandDone OnCommandDone;

    /** A command to the city (CityWorld's: "status", "buy", "take_job", "clock_in", ...); ``ArgsJson``
     *  a JSON object ("{}" for none). The answer comes to OnCommandDone. */
    UFUNCTION(BlueprintCallable, Category="Kerbside|Live") void SendCommand(const FString& Command, const FString& ArgsJson);
    /** Buy ``Item`` at a nearby shop (one of NearbyShops). */
    UFUNCTION(BlueprintCallable, Category="Kerbside|Live") void Buy(const FString& ShopId, const FString& Item, int32 Quantity = 1);
    UFUNCTION(BlueprintPure, Category="Kerbside|Live") FString WalletText() const;

    virtual void BeginPlay() override;
    virtual void EndPlay(const EEndPlayReason::Type Reason) override;
    virtual void Tick(float DeltaSeconds) override;

private:
    struct FAgent
    {
        int32 Slot = INDEX_NONE;
        FVector From = FVector::ZeroVector, To = FVector::ZeroVector;
        float FromYaw = 0.f, ToYaw = 0.f, Speed = 0.f;
        double T0 = 0.0;
        bool bMoving = false, bSeen = false, bFirst = true;
        FName Model;
        float GroundZ = 0.f;
        FVector2D Traced = FVector2D(1e12, 1e12);
    };
    struct FCarSlot
    {
        TObjectPtr<USceneComponent> Root = nullptr;
        TArray<TObjectPtr<UStaticMeshComponent>> Parts;
        FName Model;
        bool bUsed = false;
    };
    TMap<FString, FAgent> People, Vehicles;
    TArray<FCarSlot> CarSlots;
    UPROPERTY(Transient) TArray<TObjectPtr<AKerbsideLiveNpc>> NpcPool;
    TArray<bool> NpcUsed;
    TMap<FName, TArray<TObjectPtr<UStaticMesh>>> MeshesOf;
    /** (What keeps the meshes and the cars' parts from being collected: the maps above are not seen by the GC.) */
    UPROPERTY(Transient) TArray<TObjectPtr<UStaticMesh>> LoadedMeshes;
    UPROPERTY(Transient) TArray<TObjectPtr<USceneComponent>> CarParts;
    TMap<FName, float> YawOf;
    TMap<FName, FName> ModelOfKind;
    UPROPERTY(Transient) TArray<TObjectPtr<USkeletalMesh>> Wearable;
    TArray<int32> WearableF, WearableM;
    /** A body's own clips (the app's crowd, people_setup.py: Idle, Walk, Run beside the mesh),
     *  by Wearable index; none where the body walks on the animation Blueprint. */
    UPROPERTY(Transient) TArray<FKerbsideGaitClips> WearClips;
    /** Each body's own height, cm (its bounds), so a person is scaled to their own height. */
    TArray<float> WearHeight;
    //: How far each body\'s shoes reach below its zero (cm).
    TArray<float> WearSole;
    /** Per pooled person: which body. */
    TArray<int32> NpcWear;
    UPROPERTY(Transient) TObjectPtr<UClass> AnimClass = nullptr;

    TSharedPtr<IHttpRequest, ESPMode::ThreadSafe> Pending;
    double LastPoll = -1e9, LastPlayer = -1e9, LastSnapshot = 0.0, Interval = .1, RetryAt = 0.0;
    int32 Failures = 0, Launches = 0, MadeNow = 0;
    bool bLaunched = false, bReading = false;
    FProcHandle Sidecar;

    void LoadAssets();
    void Poll(double Now);
    void OnLive(FHttpRequestPtr Request, FHttpResponsePtr Response, bool bOk);
    void Apply(const TSharedPtr<FJsonObject>& Root, double Now);
    void ReadEconomy(const TSharedPtr<FJsonObject>& Root);
    void SendPlayer(double Now);
    void Post(const FString& Body, const FString& Command);
    bool LaunchSidecar();
    FString FindRepo() const;
    FString FindNode() const;
    float GroundAt(FAgent& Agent, const FVector& At);
    int32 TakeCar(FName Model);
    void FreeCar(int32 Slot);
    void Pace(int32 Slot, float SpeedCm);
    int32 TakeNpc(const TSharedPtr<FJsonObject>& Look);
    void FreeNpc(int32 Slot);
    void Draw(double Now);
};
