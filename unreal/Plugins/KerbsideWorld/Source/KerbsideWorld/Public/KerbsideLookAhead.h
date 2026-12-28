#pragma once

#include "CoreMinimal.h"
#include "Subsystems/WorldSubsystem.h"
#include "WorldPartition/WorldPartitionStreamingSource.h"
#include "KerbsideLookAhead.generated.h"

/**
 * The city made ready before it is seen. World Partition loads the tiles round the player as they
 * come into range, and lets them go as they leave it: walked back and forth over a tile's edge,
 * it was read again each time, and at a run the street ahead was still its far stand-in. This
 * asks for more, in the background and behind the player's own tiles:
 *
 * - ahead: where the walker or the car will be in a few seconds;
 * - in view: a wedge the way the camera looks, further than the ring round the player reaches;
 * - behind: the last places stood at, kept in memory a while, so turning back is not a load.
 *
 * - left: the square one began in and those of the last two places one was at, whatever memory is short of: a square
 *   left behind is cleared (docs/183), and reading one again took longer than ten minutes on a machine short of memory.
 *
 * All of them are only held ready (Loaded): what is drawn is still the player's own range, with the
 * far stand-ins beyond, so nothing has to be waited for. Short of memory, the view and the places behind are let go.
 */
UCLASS(Config=Game)
class KERBSIDEWORLD_API UKerbsideLookAhead : public UTickableWorldSubsystem, public IWorldPartitionStreamingSourceProvider
{
    GENERATED_BODY()

public:
    /** How far ahead to look, in seconds of the player's speed, and the furthest that is taken (cm). */
    UPROPERTY(Config) float LeadSeconds = 4.f;
    UPROPERTY(Config) float FurthestLeadCm = 16000.f;
    /** The wedge the camera looks down: its width, and its reach as a share of the tiles' range. */
    UPROPERTY(Config) float ViewDegrees = 70.f;
    UPROPERTY(Config) float ViewReach = 1.35f;
    /** Places kept behind: how many, how far apart (cm), and for how long. */
    UPROPERTY(Config) int32 KeptPlaces = 3;
    UPROPERTY(Config) float PlaceStepCm = 6000.f;
    UPROPERTY(Config) float KeepSeconds = 90.f;
    /** Free memory (MB) under which only the way ahead is made ready. */
    UPROPERTY(Config) float SpareMemoryMB = 1500.f;
    /** And the share of the machine's memory the city itself may have before the same. */
    UPROPERTY(Config) float MostOfMemory = .7f;

    struct FPlace { FVector At = FVector::ZeroVector; float Left = 0.f; };
    /** The places after Dt seconds more with the player at Here: the nearest first. Pure. */
    static void Remember(TArray<FPlace>& Places, const FVector& Here, float Dt, float StepCm, float Keep, int32 Most);
    /** Where a player at At going Velocity (cm/s) will be: never further than Furthest. Pure. */
    static FVector Ahead(const FVector& At, const FVector& Velocity, float Seconds, float Furthest);

    /** The areas kept: Areas[0] is where one began, then the last two left. From: where the last one was entered. A jump
     *  (over 50 m in a frame) leaves the place it is made from; a way on foot or by car one every 250 m. Pure. */
    static void KeepAreas(TArray<FVector>& Areas, FVector& From, const FVector& Was, const FVector& Here);

    /** Is there room to hold more than the way ahead? bHad: was there, a moment ago. Pure. */
    static bool HasSpare(float FreeMB, float UsedMB, float TotalMB, float NeedMB, float MostUsed, bool bHad);

    virtual bool ShouldCreateSubsystem(UObject* Outer) const override;
    virtual void OnWorldBeginPlay(UWorld& World) override;
    virtual void Deinitialize() override;
    virtual void Tick(float DeltaTime) override;
    virtual TStatId GetStatId() const override;

    virtual bool GetStreamingSources(TArray<FWorldPartitionStreamingSource>& Sources) const override;
    virtual const UObject* GetStreamingSourceOwner() const override { return this; }

private:
    TArray<FPlace> Places;
    TArray<FVector> Areas;
    FVector EnteredAt = FVector::ZeroVector;
    float Begun = 0.f;
    FVector At = FVector::ZeroVector, Velocity = FVector::ZeroVector;
    float Yaw = 0.f, SinceMemory = 10.f;
    bool bHasPlayer = false, bSpare = true;
};
