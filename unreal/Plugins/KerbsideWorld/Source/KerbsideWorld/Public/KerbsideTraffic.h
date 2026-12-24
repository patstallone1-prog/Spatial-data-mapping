#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "Engine/StreamableManager.h"
#include "WheeledVehiclePawn.h"
#include "KerbsideTraffic.generated.h"

/** One direction of one street, on its own side of the road (cars_setup.py drive_lanes). */
USTRUCT(BlueprintType)
struct FKerbsideTrafficLane
{
    GENERATED_BODY()
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Traffic") TArray<FVector> Points;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Traffic") float SpeedCms = 1100.f;
};

/** A kind of car: its Chaos vehicle (City Sample's, or the template's sports car), how many of the
 *  city's cars are one, and its paints with their shares (the web city's PAINT_MIX for the kind;
 *  none for a kind with a livery of its own -- taxi, bus). */
USTRUCT(BlueprintType)
struct FKerbsideCarKind
{
    GENERATED_BODY()
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Traffic") FName Kind;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Traffic") FSoftClassPath Vehicle;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Traffic") float Share = 1.f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Traffic") TArray<FLinearColor> Paints;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Traffic") TArray<float> PaintShares;
};

/**
 * The city's traffic: Chaos vehicles driven along the streets' lanes round the player.
 *
 * Memory: only cars within SpawnMaxCm are made, MaxCars at most; a kind's Blueprint is loaded
 * (asynchronously) when a car of it is first wanted and let go UnloadAfterSeconds after the last
 * one goes. Cost: within PhysicsCm a car is a full Chaos vehicle -- suspension, tyres, its wheels
 * turning and bouncing, City Sample's own crumpling when it hits something; beyond it its physics
 * is off and it glides along its lane (it is too far to see a wheel turn). Its meshes' own LODs
 * (City Sample's skeletal LODs) swap by screen size as ever.
 *
 * E beside a car: get in and drive it (W/S or arrows, A/D steer, Space handbrake); E again: out on
 * the kerb side, the car left parked.
 */
UCLASS()
class KERBSIDEWORLD_API AKerbsideTraffic : public AActor
{
    GENERATED_BODY()
public:
    AKerbsideTraffic();

    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Traffic") TArray<FKerbsideTrafficLane> Lanes;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Traffic") TArray<FKerbsideCarKind> Kinds;
    /** Vector parameters of the cars' materials that are their paint (cars_setup.py reads them off the vehicles). */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Traffic") TArray<FName> PaintParameters;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Traffic") int32 MaxCars = 24;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Traffic") float SpawnMinCm = 6000.f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Traffic") float SpawnMaxCm = 22000.f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Traffic") float DespawnCm = 30000.f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Traffic") float PhysicsCm = 12000.f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Traffic") float UnloadAfterSeconds = 60.f;

    UFUNCTION(BlueprintCallable, Category="Kerbside|Traffic") bool EnterNearest(APlayerController* Player, APawn* Who, float WithinCm = 450.f);
    UFUNCTION(BlueprintCallable, Category="Kerbside|Traffic") bool ExitCar(APlayerController* Player);
    UFUNCTION(BlueprintPure, Category="Kerbside|Traffic") int32 CarCount() const { return Cars.Num(); }

    virtual void BeginPlay() override;
    virtual void Tick(float DeltaSeconds) override;

private:
    struct FCar
    {
        TWeakObjectPtr<AWheeledVehiclePawn> Pawn;
        int32 Lane = 0, Seg = 0, Next = INDEX_NONE, Kind = 0;
        float Along = 0.f;
        bool bPhysics = true, bStuckAtEnd = false;
    };
    TArray<FCar> Cars;
    TArray<TWeakObjectPtr<AWheeledVehiclePawn>> Parked;
    TArray<TArray<int32>> Following;
    TMap<int32, TSharedPtr<FStreamableHandle>> Loaded;
    TMap<int32, double> LastUsed;
    FStreamableManager Streamable;
    TWeakObjectPtr<AWheeledVehiclePawn> Driven;
    TWeakObjectPtr<APawn> Walker;
    uint64 EnteredFrame = 0;
    float SpawnClock = 0.f;
    FRandomStream Random;

    void LinkLanes();
    int32 PickNext(int32 Lane);
    bool Advance(FCar& Car);
    FVector PointAhead(const FCar& Car, const FVector& From, float Distance) const;
    void Drive(FCar& Car, AWheeledVehiclePawn* Pawn);
    void Glide(FCar& Car, AWheeledVehiclePawn* Pawn, float Dt);
    void SetPhysics(FCar& Car, AWheeledVehiclePawn* Pawn, bool bOn);
    bool TrySpawn(const FVector& Viewer);
    int32 PickKind();
    void Paint(AWheeledVehiclePawn* Pawn, const FKerbsideCarKind& Kind);
    void DriveByKeys(APlayerController* Player);
    /** The car you drive coming up to the end of the map: braked short of it, and you are put out. */
    bool StopAtEdge(APlayerController* Player, class AWheeledVehiclePawn* Car, class UChaosVehicleMovementComponent* Move);
    bool bStoppingAtEdge = false;
    void LetGoOfKinds(double Now);
};
