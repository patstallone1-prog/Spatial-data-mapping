#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "Subsystems/WorldSubsystem.h"
#include "KerbsideDoors.generated.h"

class UBoxComponent;
class UInstancedStaticMeshComponent;
class UPointLightComponent;
class UStaticMesh;
class UStaticMeshComponent;

/** One leaf of a door: which of its tile's leaf meshes draw it, and where it hangs. */
USTRUCT(BlueprintType)
struct KERBSIDEWORLD_API FKerbsideDoorLeaf
{
    GENERATED_BODY()
    /** Its parts, as AKerbsideDoors::AddLeafMesh numbered them (a glazed leaf has several). */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Doors") TArray<int32> Parts;
    /** Which instance of each part it is (set by AddDoor). */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Doors") TArray<int32> Instances;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Doors") FVector Hinge = FVector::ZeroVector;
    /** Along the leaf from its hinge, shut (degrees, world), and which way it turns into the house. */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Doors") float Yaw = 0.f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Doors") float Swing = 1.f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Doors") float WidthCm = 100.f;
    /** How much its mesh is widened: a made door's is a metre wide and hung at any width. */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Doors") float Scale = 1.f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Doors") bool bSliding = false;
};

/** A street door, a shop's, or the gate of an entry (docs/147-unreal-parity.md, "Going indoors"). */
USTRUCT(BlueprintType)
struct KERBSIDEWORLD_API FKerbsideDoor
{
    GENERATED_BODY()
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Doors") FName Building;
    /** home, shop or gate. */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Doors") FName Kind;
    /** opens; or why it does not: no_rooms, at_grade, no_way, shell (tools/unreal/doors.mjs doorState). */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Doors") FName State;
    /** The middle of the doorway, at the sill; into the house; the floor behind it. */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Doors") FVector At = FVector::ZeroVector;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Doors") FVector2D Into = FVector2D(1.0, 0.0);
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Doors") float WidthCm = 100.f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Doors") float FloorZ = 0.f;
    /** A floor over the pavement by more than a step (check_doors.mjs rampFor): how far out the way up
        to it starts (cm; 0: none), the ground there and its top. Nobody sees it; you walk up it. */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Doors") FVector Ramp = FVector::ZeroVector;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Doors") TArray<FKerbsideDoorLeaf> Leaves;

    bool Opens() const { return State == FName(TEXT("opens")); }
    bool IsGate() const { return Kind == FName(TEXT("gate")); }
};

/**
 * A tile's street doors: every shut leaf an instance of a few meshes (no tick, a box each to walk
 * into), streamed with the tile and part of its far stand-in. A leaf that moves is taken out of its
 * set and drawn by a component of its own until it is shut again, so a street of doors costs what
 * the one being opened does. UKerbsideDoorways opens them.
 */
UCLASS()
class KERBSIDEWORLD_API AKerbsideDoors : public AActor
{
    GENERATED_BODY()
public:
    AKerbsideDoors();

    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category="Kerbside|Doors") TArray<TObjectPtr<UInstancedStaticMeshComponent>> Shut;
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category="Kerbside|Doors") TArray<FKerbsideDoor> Doors;
    /** Where the rooms behind them are lit from. */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Doors") TArray<FVector> Lights;
    /** The yaw the import gives every mesh so that x is east (setup_world import_probe). */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Doors") float ImportYaw = 0.f;

    /** A leaf's mesh in this tile; its number, for FKerbsideDoorLeaf::Parts. */
    UFUNCTION(BlueprintCallable, Category="Kerbside|Doors") int32 AddLeafMesh(UStaticMesh* Mesh);
    UFUNCTION(BlueprintCallable, Category="Kerbside|Doors") int32 AddDoor(FKerbsideDoor Door);
    /** Gives a leaf's mesh a plain box to be walked into, in the editor. */
    UFUNCTION(BlueprintCallable, Category="Kerbside|Doors") static bool BoxLeaf(UStaticMesh* Mesh);

    /** Where a leaf's mesh stands with its door open ``AngleDegrees``. */
    static FTransform LeafAt(const FKerbsideDoorLeaf& Leaf, const FVector2D& Into, float AngleDegrees, float ImportYaw);
    /** The nearest of ``Doors`` to feet at ``Feet``, within ``ReachCm`` and about its height, or -1. */
    static int32 Nearest(const TArray<FKerbsideDoor>& Doors, const FVector& Feet, float ReachCm, float& OutCm);

    /** The ramp's box: its middle and the way it lies, and half its size. */
    static FTransform RampAt(const FKerbsideDoor& Door, FVector& OutHalf);

    /** One door's leaves out of the shut set, or back in it. */
    void ShowShut(int32 Door, bool bShown);

    virtual void BeginPlay() override;
    virtual void EndPlay(const EEndPlayReason::Type Reason) override;
};

/**
 * Who opens the doors: Enter at one (AKerbsideWalker::UseVehicle, a car nearer than it first), as on
 * the page. It opens once the rooms behind it are in, swings away from you (in from the street, out from inside), is not shut on anybody,
 * and shuts by itself behind you. Also the one lamp in the room you are in (module 24 indoorLight).
 */
UCLASS()
class KERBSIDEWORLD_API UKerbsideDoorways : public UTickableWorldSubsystem
{
    GENERATED_BODY()
public:
    virtual void Tick(float DeltaTime) override;
    virtual TStatId GetStatId() const override;

    void Know(AKerbsideDoors* Tile) { Tiles.AddUnique(Tile); }
    void Forget(AKerbsideDoors* Tile);

    /** How far the door nearest you is (cm), or -1 with none in reach that opens. */
    float DoorCm() const { return bAtDoor && NearTile.IsValid() && NearTile->Doors.IsValidIndex(NearDoor) && NearTile->Doors[NearDoor].Opens() ? NearCm : -1.f; }
    /** Enter: the door nearest you opened, or shut, or why not said. False with none in reach. */
    bool Use(bool bAnswered = false);
    /** What there is to say just now, or nothing. */
    FString Line() const { return Said; }
    bool IsIndoors() const { return bIndoors; }
    /** What you stand on is a room's: its floor, or the boxes its furniture is met by (KerbsideRoomSolids.h). On those alone you were
     *  "outside" in the middle of your own room, and the camera went through its ceiling (1 January 2027). */
    static bool IsOfRooms(const AActor* Under);
    /** The shops you may be standing in, the nearest door first, with the lamps about it (KerbsideShopFloor.h). */
    struct FShopDoor { FString Building; FVector At; FVector2D Into; float FloorZ = 0.f; TArray<FVector> Lamps; };
    void ShopsRound(const FVector& Feet, TArray<FShopDoor>& Out) const;
    /** Whether a street door is within ``Cm`` of a place on the ground. */
    bool DoorNear(const FVector2D& At, float Cm) const;
    /** The door Enter would use, or null; whether it stands open, and whether it is somebody else's and shut to you (UKerbsideChoices). */
    const FKerbsideDoor* NearestDoor(bool& bOpen, bool& bLocked) const;
    /** The home whose rooms you may be in: the nearest home's door about this floor. */
    bool HomeRound(const FVector& Feet, FKerbsideDoor& Out) const;

    /** What a door says and what Enter does at it. */
    static FString LineFor(const FKerbsideDoor& Door, bool bOpen, bool bInside, bool bWaiting, const FString& Shut = FString());
    /** The shops about you that are shut (building -> "opens 10:00"): their doors say so and stay shut to who is outside. */
    TMap<FString, FString> ShopsShut;
    /** A leaf's next angle, on its way open or shut (degrees). */
    static float Turn(float Angle, bool bOpen, float Dt, float OpenDegrees, float PerSecond);
    /** Which way a door opened from ``From`` turns: 1 into the house, -1 out, always away from who opens it. */
    static float SideFor(const FKerbsideDoor& Door, const FVector2D& From);
    /** How far (cm) ``At`` is from a leaf open ``AngleDegrees``, on the ground. */
    static float LeafCm(const FKerbsideDoorLeaf& Leaf, float AngleDegrees, const FVector2D& At);
    /** Whether an open door shuts by itself: nobody by it, for long enough. */
    static bool ShutsItself(float AwayCm, float AloneSeconds) { return AwayCm > 260.f && AloneSeconds > 2.5f; }

    /** A door is reached from here (cm); the page's 2.5 m, to the middle of the doorway. */
    static constexpr float ReachCm = 250.f;
    static constexpr float OpenDegrees = 85.5f;
    static constexpr float DegreesPerSecond = 200.f;

private:
    struct FMoving
    {
        TWeakObjectPtr<AKerbsideDoors> Tile;
        int32 Door = INDEX_NONE;
        float Angle = 0.f, Alone = 0.f, Waited = 0.f, Side = 1.f;   // (Side: 1 into the house, -1 out over the step)
        bool bOpen = true;
        TArray<TWeakObjectPtr<UStaticMeshComponent>> Leaves;
        TWeakObjectPtr<UBoxComponent> Ramp;
    };
    FMoving* Find(const AKerbsideDoors* Tile, int32 Door);
    /** From the street: somebody else's lock, or a home's door that never opens. */
    bool AsksFirst(const FKerbsideDoor& Door) const;
    bool AsksWork(const FKerbsideDoor& Door) const;
    bool RoomIn(const FKerbsideDoor& Door) const;
    void Hang(FMoving& Moving);
    void PutBack(FMoving& Moving);
    void Lamp(const FVector& Feet, float Dt);

    TArray<TWeakObjectPtr<AKerbsideDoors>> Tiles;
    TArray<FMoving> Moving;
    TWeakObjectPtr<AKerbsideDoors> NearTile;
    UPROPERTY(Transient) TObjectPtr<AActor> LampActor;
    UPROPERTY(Transient) TObjectPtr<UPointLightComponent> RoomLamp;
    int32 NearDoor = INDEX_NONE;
    float NearCm = 0.f, SinceLook = 1.f, SaidFor = 0.f;
    bool bAtDoor = false, bIndoors = false;
    FString Said;
};
