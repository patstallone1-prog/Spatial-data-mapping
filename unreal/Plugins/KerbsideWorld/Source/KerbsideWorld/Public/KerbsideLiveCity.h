#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "GameFramework/Character.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "HAL/PlatformProcess.h"
#include "Interfaces/IHttpRequest.h"
#include "Interfaces/IHttpResponse.h"
#include "KerbsideCarContact.h"
#include "KerbsideCarDrive.h"
#include "KerbsideGaitAnim.h"
#include "KerbsideLiveCity.generated.h"

class FJsonObject;
class UStaticMesh;
class UStaticMeshComponent;
class USkeletalMesh;
class UAnimInstance;
class AKerbsidePlay;
class AKerbsideHoops;

/** A wheel of a car (tools/unreal/car_wheels.mjs): the part it is, the point it turns about and its
 *  radius (cm, in the model's frame: its front is -Y), and whether it is steered. */
USTRUCT(BlueprintType)
struct FKerbsideWheel
{
    GENERATED_BODY()
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") FName Part;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") FVector Hub = FVector::ZeroVector;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") float Radius = 0.f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") bool bFront = false;
};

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
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") TArray<FKerbsideWheel> Wheels;
    /** The middles of its number plates (cm, the model's frame): the one with Y < 0 is its front's. */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") TArray<FVector> Plates;
};

/** The colours one outfit is worn in (tools/people/wardrobe.json): the top, the legs or skirt, and what is under an open front. */
USTRUCT(BlueprintType)
struct FKerbsideWay
{
    GENERATED_BODY()
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") FLinearColor Top = FLinearColor::White;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") FLinearColor Bottom = FLinearColor::White;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") FLinearColor Under = FLinearColor::White;
};

/** One of the outfits a person (a body of PeopleMeshes, by its folder's name) is seen in. */
USTRUCT(BlueprintType)
struct FKerbsidePersonLook
{
    GENERATED_BODY()
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") FString Person;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") FSoftObjectPath Mesh;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") TArray<FKerbsideWay> Ways;
};

/** A vehicle kind's model when the snapshot's own is not imported. */
USTRUCT(BlueprintType)
struct FKerbsideLiveKindModel
{
    GENERATED_BODY()
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") FName Kind;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") FName Model;
};

/** One lens of a traffic signal's head: where it is (world cm), the way it faces (the page's yaw,
 *  radians: it faces (sin, cos) in x east, z south) and which it is (0 red, 1 amber, 2 green). */
USTRUCT(BlueprintType)
struct FKerbsideSignalLens
{
    GENERATED_BODY()
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") FVector At = FVector::ZeroVector;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") float PageYaw = 0.f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") int32 Lens = 0;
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
 *  the sidecar says (no movement of its own), solid to the player when near. Pooled by AKerbsideLiveCity. */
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
 * Ten times a second it asks the sidecar where everyone is (GET /live?frame=ue) and draws each one
 * a moment behind, between the two places it was given either side of then: vehicles as pooled static mesh parts of the page's own models (paint as custom primitive
 * data 0-2; lights as 3 head, 4 brake), people as pooled characters wearing the player roster's
 * meshes with the walker's animation driven by their speed. Ten times a second it tells the sidecar
 * where the player is (POST /command), so the city round them is the one kept and the drivers
 * brake for them and the people step round them; and nobody is drawn into the player whatever the
 * sidecar says. Ground height is traced here (the sidecar has none), on the ground alone.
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
    /** The part of the city the sidecar keeps ("built": the squares in the map, server/live/squares.mjs; "marina": its box alone; empty: all of it). */
    UPROPERTY(Config, EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") FString LiveArea = TEXT("built");
    /** New bodies and cars made for one snapshot, at most: the rest come with the next. */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") int32 MaxMadeAtOnce = 4;
    UPROPERTY(Config, EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") TArray<FKerbsideLiveModel> Models;
    UPROPERTY(Config, EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") TArray<FKerbsideLiveKindModel> KindModels;
    /** People's meshes (empty: the player roster, [/Script/KerbsideWorld.KerbsideWalker] Roster). */
    UPROPERTY(Config, EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") TArray<FSoftObjectPath> PeopleMeshes;
    /** What each of them is seen in (none: the body as it came). A person changes once a day. */
    UPROPERTY(Config, EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") TArray<FKerbsidePersonLook> PeopleLooks;
    /** Where the phone lies in a hand held to the ear (cm along the fingers, out of the palm). */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") FVector2D PhoneInHand = FVector2D(8.5, 2.2);
    /** Their animation (empty: the walker's, [/Script/KerbsideWorld.KerbsideWalker] Animation). */
    UPROPERTY(Config, EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") FSoftClassPath PeopleAnimation;
    /** The import's own turn (setup_world.py import_probe), added to every model's. */
    UPROPERTY(Config, EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") float ImportYaw = 0.f;
    /** A roster mesh's own turn (the UE5 mannequin faces +Y). */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") float PersonYawOffset = -90.f;
    /** The app's crowd bodies face the other way from Epic's mannequins once imported. */
    UPROPERTY(Config, EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") float CrowdYawOffset = -90.f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") int32 MaxPeople = 140;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") int32 MaxVehicles = 140;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") float VisibleRadiusCm = 28000.f;
    /** People have a body only this near (cm): past it they are a line in the sidecar's books, a few
     *  pixels high (server/live/sim.mjs LIMITS.people_m). And they cast a shadow only this near. */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") float PeopleRadiusCm = 15000.f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") float PeopleShadowCm = 4500.f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") float PollSeconds = .1f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") float PlayerSeconds = .1f;

    /** Every traffic signal lens of the city (live_city_setup.py, from the export), and what they are lit with. */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") TArray<FKerbsideSignalLens> SignalLenses;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") TSoftObjectPtr<class UMaterialInterface> SignalMaterial;
    UPROPERTY(BlueprintReadOnly, Category="Kerbside|Live") int32 SignalsLit = 0;

    /** What the doors, stretchers and light bars of play.mjs are drawn in (KerbsidePlay.h). */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Live") TSoftObjectPtr<class UMaterialInterface> PlayMaterial;
    /** The basketball on its courts. */
    UPROPERTY(Transient) TObjectPtr<AKerbsideHoops> Hoops = nullptr;
    /** A car or a bus there is to get into. */
    struct FTaken
    {
        FString Id;
        bool bBus = false, bTaxi = false;
        FVector At = FVector::ZeroVector;
        float Yaw = 0.f, Turn = 0.f;
        FBox Box = FBox(ForceInit);
        FLinearColor Paint = FLinearColor::Gray;
        TArray<TObjectPtr<UStaticMesh>> Meshes;
        /** Of each mesh, the wheel it is (its Radius 0: none), and what is written on it. */
        TArray<FKerbsideWheel> Wheels;
        FName Kind;
        FString Plate, Route, Bound;
        /** What it does: its row of the city's table. */
        FKerbsideCarDrive Drive;
        TArray<FVector> Plates;
        int32 Dmg = 0;
    };
    /** Where a wheel's part goes for it to have rolled ``Roll`` (radians) and be steered ``Steer``
     *  (radians, clockwise from above): turned about its hub, in the model's frame. */
    static FTransform WheelTurn(const FKerbsideWheel& Wheel, float Roll, float Steer);
    /** The angle its front wheels are at to have turned ``YawDeg`` over ``WentCm`` (radians). */
    static float SteerFor(float YawDeg, float WentCm, float WheelbaseCm);
    static float WheelbaseOf(const TArray<FKerbsideWheel>& Wheels);
    /** What is written on a car, hung on ``Root`` (the model's frame by ``Base``): its number plates, a cab's
     *  roof sign, a bus's route and where it is going (the page's: vehicles.mjs PLATE, TAXI_SIGN, BUS_SIGN). */
    static void Letter(AActor* Owner, USceneComponent* Root, const FTransform& Base, const FTaken& Of, class UMaterialInterface* Material, TArray<TObjectPtr<USceneComponent>>& Out);
    /** The nearest parked car or stood bus to ``From``, by its sides. */
    bool NearestVehicle(const FVector& From, float WithinCm, FTaken& Out) const;
    /** The nearest bicycle that stands somewhere (``Only``: that one), by its middle (KerbsideBike.h). */
    bool NearestBike(const FVector& From, float WithinCm, FTaken& Out, const FString& Only = FString()) const;
    /** The player has it: it is drawn by AKerbsideCar from now on. */
    void Take(const FString& Id);
    /** Left standing in the street: the city's to draw again. */
    void GiveBack(const FString& Id) { Taken.Remove(Id); }
    bool WhereIs(const FString& Id, FVector& At, FRotator& Facing, float& SpeedCm) const;
    /** The city's vehicles within ``Cm`` of a place and on its level, as bodies to run into (KerbsideCarContact.h), but for ``Not``. */
    void VehiclesNear(const FVector& At, double Cm, TArray<FString>& Ids, TArray<FKerbsideBody2D>& Bodies, const FString& Not = FString()) const;
    /** What a crash finds of one of the city's cars; null: none is known of it (a bicycle). */
    const FKerbsideCarShell* ShellOf(const FString& Id) const;
    /** Struck in this tick: it wears what shows it at once, not when the sidecar next speaks of it. */
    void DressNow(const FString& Id);
    /** It was pushed: it goes off so, and is Unreal's to place till the sidecar, which is told, has it there too. */
    void Shove(const FString& Id, const FKerbsideBody2D& After);
    /** It stands there now: your car had no room to stand clear of it. */
    void Put(const FString& Id, const FVector2D& At);
    static constexpr double NearCarsCm = 1400.0;
    /** A car by its number: the one that stands there, or else one of this model, ``Row`` of the city's table, paint and plate. False: no such model. */
    bool CarOf(const FString& Id, FName Model, FName Row, const FLinearColor& Paint, const FString& Plate, FTaken& Out) const;
#if !UE_BUILD_SHIPPING
    /** A car of this model and paint, as one taken from the street would be (pictures only: Kerbside.Hurt). */
    bool ExampleOf(FName Model, const FLinearColor& Paint, FTaken& Out) const;
#endif
    /** Where a bonnet is that smokes, in the model's frame (cm): over its front wheels. */
    static FTransform BonnetOf(const FBox& Box);
    /** Those within ``WithinCm`` of a place, by id, and where their feet are. */
    TArray<TPair<FString, FVector>> PeopleNear(const FVector& From, float WithinCm) const;
    /** Whether somebody could walk aside if they were asked to: not one who sits, lies, is held or has both hands at something. */
    bool CanStepAside(const FString& Person) const;
    /** The body one of them is drawn with just now, and whose a body is (KerbsideMoves.h). */
    AActor* BodyOf(const FString& Person) const;
    FString PersonIn(const AActor* Body) const;
    /** The nearest officer on foot, else the nearest patrol car, that is drawn. */
    bool PoliceNear(const FVector& From, float WithinCm, FVector& Out) const;
    /** One message to the sidecar (JSON), nothing waited for. */
    void Tell(const FString& Body);
    /** Asked, with the whole answer to ``Then`` on the game's own thread; null when the city did not answer (or is not there: at once). */
    void Ask(const FString& Body, TFunction<void(const TSharedPtr<class FJsonObject>&)> Then);

    /** Whether an actor is ground to walk on: the importer's tag from docs/object-catalogue.json. */
    static bool IsGround(const AActor* Actor);
    /** The highest ground under (or a little over) a point: anything else in the way -- a car, a
     *  roof, an awning, a planter -- is looked through. False where there is none (a tile not in yet). */
    /** How high something on wheels is after ``Dt``: along the street's rise with it (``Rise`` cm for each cm of ``Went``), and what is
     *  left of a kerb or a bump in a moment; never deeper in what it stands on than a tyre gives (SinkCm). Pure. */
    static float OnWheels(float Was, float Want, float Rise, float Went, float Dt, float Rate);
    static constexpr float SinkCm = 3.f;
    /** The right hand of a body on the app's bones: where it is, the way its fingers go and the way its palm faces. */
    static bool HandOf(const class USkeletalMeshComponent* Body, FVector& At, FVector& Along, FVector& Palm);
    static bool FindGround(const UWorld* World, const FVector& Top, float Down, float& OutZ, bool* bBare = nullptr);
    /** The floor of a room at a place, for whoever is in it: rooms are not ground (StreetOver), so people indoors stood on the
     *  street or the soil under the house. The floor at ``Level`` (the player's feet) where there is one, else the lowest from a
     *  little under ``Street`` to a raised ground floor over it: not a bay's over the sidewalk. ``Street`` null: only by Level. */
    static bool FindRoomFloor(const UWorld* World, const FVector2D& At, const float* Street, float Level, float& OutZ);
    /** What a signal lens shows to the traffic it faces: ``Ways`` is the junction's light by the
     *  bearing the traffic travels, sixteen of them (the sidecar's lightsNear). */
    static bool LensLit(const FString& Ways, float PageYaw, int32 Lens);
    /** Where someone on their way from ``From`` to ``To`` gets to this frame, never within
     *  ``Clear`` of ``You``: round, not through. */
    static FVector2D StepRound(const FVector2D& From, const FVector2D& To, const FVector2D& You, float Clear);

    /** Right outside the player's home, facing the street (world cm; its height not known), once the
     *  sidecar has said: where they start and are put back. */
    UPROPERTY(BlueprintReadOnly, Category="Kerbside|Live") bool bHasHome = false;
    UPROPERTY(BlueprintReadOnly, Category="Kerbside|Live") FVector HomeAt = FVector::ZeroVector;
    UPROPERTY(BlueprintReadOnly, Category="Kerbside|Live") float HomeYaw = 0.f;
    /** A new player: up the street from the door, and looking along the line to it (tutorial.mjs). */
    bool bHomeAhead = false;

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
    /** What is on you: what tips, a sale and a till come to. */
    UPROPERTY(BlueprintReadOnly, Category="Kerbside|Live") int64 CashCents = 0;
    UPROPERTY(BlueprintReadOnly, Category="Kerbside|Live") int64 OwedCents = 0;
    /** "+ $12.50", just come in: whole for a second, then gone in a little over half of one. Empty with nothing new. */
    FString EarnedText(float& OutAlpha) const;
    static constexpr double EarnedS = 1.0;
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
    /** What is in the bank, and beside it what is in your pockets (cents). */
    static FString MoneyText(int64 Card, int64 Cash, const FString& Sign);
    /** The city's money sign, as the sidecar has it from the rules (docs/city/rules.json currency): never written here. */
    FString MoneySign;

    virtual void BeginPlay() override;
    virtual void EndPlay(const EEndPlayReason::Type Reason) override;
    virtual void Tick(float DeltaSeconds) override;

private:
    int64 CountedCents = 0, EarnedCents = 0;
    double EarnedAt = -100.0;
    bool bCounted = false;
    /** Where one was at a moment of the sidecar's. */
    struct FSeen
    {
        double T = 0.0;
        FVector At = FVector::ZeroVector;
        float Yaw = 0.f, Pitch = 0.f, Roll = 0.f, Speed = 0.f, Turn = 0.f;
        bool bMoving = false;
    };
    struct FAgent
    {
        int32 Slot = INDEX_NONE;
        TArray<FSeen, TInlineAllocator<4>> Seen;   // oldest first
        FSeen Drawn;                                // as last drawn
        bool bSeen = false, bFirst = true, bDrawn = false, bGround = false, bSolid = false;
        FName Model;
        float GroundZ = 0.f, GroundPitch = 0.f, GroundRoll = 0.f;
        FVector2D Traced = FVector2D(1e12, 1e12);
        double TraceAgain = 0.0, FloorAgain = 0.0, GroundAgain = 0.0;
        /** On the bare terrain that lies some 40 cm under every street: the street is likely still on its way. */
        bool bBare = false;
        int32 BareLooks = 0;
        float TracedYaw = 0.f;
        /** What they are doing (a clip's name), how open their mouth is, how far off the ground they are (on a stretcher). */
        FName Act;
        float Mouth = 0.f, Lift = 0.f;
        /** What they sit on: chair or bench, and how high it is (cm); 0 where the city does not say. */
        FName SeatKind;
        float SeatCm = 0.f;
        /** On the ground, by the city's count. */
        bool bDown = false;
        /** How full the bag on their arm is; below 0, none. */
        float Bag = -1.f;
        /** A vehicle's kind, whether it stands parked, and its paint. */
        FName Kind;
        bool bParked = false;
        /** Its siren going: its lamps flash, front and back by turns. */
        bool bSiren = false;
        int32 Flash = 0;
        FLinearColor Paint = FLinearColor::Gray;
        FString Plate, Route, Bound, Car;
        /** How far its wheels have rolled and are steered (radians). */
        float Roll = 0.f, Steer = 0.f;
        /** What a crash or a shot has left on it, by the sidecar's number (KerbsideCarMarks.h), and how much it smokes. */
        int32 Dmg = 0;
        float Smoke = 0.f;
        /** Pushed by you: where it is by Unreal's count. */
        FKerbsideLoose Loose;
    };
    struct FCarSlot
    {
        TObjectPtr<USceneComponent> Root = nullptr;
        TArray<TObjectPtr<UStaticMeshComponent>> Parts;
        FName Model;
        bool bUsed = false;
        /** Its lettering, made when it is first near enough to read, and whose it is. */
        TArray<TObjectPtr<USceneComponent>> Letters;
        FString LettersOf;
        bool bLettersShown = false;
        /** What is drawn on it of what it has been through (UKerbsideCarMarks::Show), and its smoke. */
        int32 Hurt = 0;
        TArray<TObjectPtr<USceneComponent>> Puffs;
    };
    TMap<FString, FAgent> People, Vehicles;
    /** The cars of the city by what they are ("sedan.civic"), asked for once (docs/city/cars.mjs). */
    TMap<FString, FKerbsideCarDrive> Cars;
    double CarsAsked = -1e9;
    void AskCars(double Now);
    TArray<FCarSlot> CarSlots;
    UPROPERTY(Transient) TArray<TObjectPtr<AKerbsideLiveNpc>> NpcPool;
    TArray<bool> NpcUsed;
    TMap<FName, TArray<TObjectPtr<UStaticMesh>>> MeshesOf;
    /** (What keeps the meshes and the cars' parts from being collected: the maps above are not seen by the GC.) */
    UPROPERTY(Transient) TArray<TObjectPtr<UStaticMesh>> LoadedMeshes;
    bool bMarksReady = false;
    UPROPERTY(Transient) TArray<TObjectPtr<USceneComponent>> CarParts;
    TMap<FName, float> YawOf;
    /** Of each of a model's meshes, the wheel it is; and where its plates go. */
    TMap<FName, TArray<FKerbsideWheel>> WheelsOf;
    TMap<FName, TArray<FVector>> PlatesOf;
    /** Each model's own box (cm, all its parts): how long it stands on the road, and whether you are in its way. */
    TMap<FName, FBox> BoxOf;
    TMap<FName, FName> ModelOfKind;
    UPROPERTY(Transient) TArray<TObjectPtr<USkeletalMesh>> Wearable;
    TArray<int32> WearableF, WearableM;
    /** By Wearable index: the outfits of the person whose first one it is, and the colours each comes in. */
    TMap<int32, TArray<int32>> LooksOf;
    TMap<int32, TArray<FKerbsideWay>> WaysOf;
    /** The colours, the shade of the hair and of the skin of the body in a slot, by whose it is. */
    void Dye(USkeletalMeshComponent* Body, int32 Index, int32 Seed) const;
    /** A phone in the right hand of someone on a call, near enough to see one. */
    void HoldPhone(int32 Slot, bool bOn);
    /** The pistol of an officer who is aiming (docs/174). */
    void HoldPistol(int32 Slot, bool bOn);
    UPROPERTY(Transient) TArray<TObjectPtr<UStaticMeshComponent>> NpcPhone;
    UPROPERTY(Transient) TArray<TObjectPtr<UStaticMeshComponent>> NpcPistol;
    /** "police:f" and so on: which body wears that uniform. */
    TMap<FName, int32> Uniforms;
    TSet<FString> Taken;
    UPROPERTY(Transient) TObjectPtr<AKerbsidePlay> Play = nullptr;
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
    double LastPoll = -1e9, LastPlayer = -1e9, LastT = 0.0, ClockOffset = 0.0, Interval = .1, RetryAt = 0.0, LastDraw = 0.0;
    /** The signals' lights: one component a colour, an instance a lens; which lens each is, and lit. */
    UPROPERTY(Transient) TArray<TObjectPtr<class UInstancedStaticMeshComponent>> SignalLights;
    TArray<int32> LensInstance;
    TArray<bool> LensOn;
    int32 Failures = 0, Launches = 0, MadeNow = 0;
    bool bLaunched = false, bReading = false, bEnded = false;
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
    /** The helper that lies inside the packed game with a Node of its own (tools/unreal/bundle_helper.mjs), or empty: in the
     *  editor and with -game there is none, and RepoPath's is started as ever. Where there is one, no other is asked. */
    static FString FindPackedHelper();
    static int32 FreePort();
    bool LaunchPacked();
    FString PackedHelper;
    /** Agent's ground under ``At`` (its GroundZ, and for a car its slope), looked for again as it goes. */
    void GroundUnder(FAgent& Agent, const FVector& At, float Yaw, const FBox* Car, bool bNear, double Now);
    void MakeSignals();
    void LightSignals(const TSharedPtr<FJsonObject>& Root);
    /** Where an agent is at ``T`` of the sidecar's clock. */
    static FSeen Between(const FAgent& Agent, double T);
    void SetSolid(FAgent& Agent, bool bSolid);
    int32 TakeCar(FName Model);
    void FreeCar(int32 Slot);
    void Roll(FAgent& Agent, const FSeen& Was, const FSeen& Is, float Dt);
    void ShowLetters(const FString& Id, const FAgent& Agent, bool bNear);
    void FillTaken(const FString& Id, const FAgent& Agent, FTaken& Out) const;
    void Pace(int32 Slot, float SpeedCm, float Turning);
    int32 TakeNpc(const TSharedPtr<FJsonObject>& Look, const FString& Role);
    void FreeNpc(int32 Slot);
    void Draw(double Now);
    FKerbsideBody2D AsBody(const FAgent& Agent) const;
    /** A pushed car a moment on, through no wall and no other car; where it is goes into ``S``. */
    void Slide(const FString& Id, FAgent& Agent, FSeen& S, double Now, double Dt);
};
