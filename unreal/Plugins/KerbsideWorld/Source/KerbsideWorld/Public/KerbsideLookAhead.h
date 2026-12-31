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
 * - ahead: where the walker or the car will be in a few seconds; kept up one way, further and further ahead, and at a
 *   car's speed in a narrow strip that is read before the squares to the sides (docs/192);
 * - in view: a wedge the way the camera looks, further than the ring round the player reaches;
 * - behind: the last places stood at, kept in memory a while, so turning back is not a load.
 *
 * - left: the square one began in and those of the last two places one was at, whatever memory is short of: a square
 *   left behind is cleared (docs/184), and reading one again took longer than ten minutes on a machine short of memory.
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
    /** Kept up one way: so many seconds more ahead at most (one for each gone), and the furthest then (cm). */
    UPROPERTY(Config) float MostGoingSeconds = 8.f;
    UPROPERTY(Config) float FurthestStripCm = 45000.f;
    /** Half as wide as this either side of the way: standing or at a walk, and at a car's speed (cm). */
    UPROPERTY(Config) float WideCm = 16000.f;
    UPROPERTY(Config) float NarrowCm = 7000.f;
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

    struct FStrip { float LeadCm = 0.f; float HalfCm = 0.f; float Narrow = 0.f; };
    /** How long one has gone on the same way, Dt seconds later: up with the time, down with it three times as fast at a
     *  stand, and at once by as much as one has turned off the way gone so far. Pure. */
    static float Going(float Was, const FVector& Way, const FVector& Now, float Dt, float Most);
    /** What is read ahead at this speed (cm/s) after going on for so long. Pure. */
    static FStrip Strip(float Speed, float GoingSeconds, float LeadSeconds, float Furthest, float WideCm, float NarrowCm);
    /** Where the strip's circles stand, so many cm along the way: the furthest first, none behind. Pure. */
    static void Circles(const FStrip& Strip, TArray<float>& Along);

    /** How fast a pawn really goes (cm/s): the player's own car has no movement component, and Unreal answers
     *  nought for its GetVelocity(); its body knows. */
    static FVector Moving(const APawn& Pawn);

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
    float GoneOn = 0.f;
    /** One way by car, told in the log at its end: how far the road ahead was in at the least, and how long the car was held for it. */
    struct FDrive { float Cm = 0.f; float Seconds = 0.f; float TopSpeed = 0.f; float LeastCm = 0.f; float Held = 0.f; float SinceLook = 0.f; } Drive;
    void WatchDrive(const FVector& Now, float Dt);
    /** After a jump of over 100 m (a tour, a door far off): how long until everything round the player is in, said in the log. */
    struct FArrival { float Seconds = -1.f; float Settled = 0.f; float LongestMs = 0.f; int32 Over100Ms = 0; int32 MostReading = 0; int32 Maps = 0; } Arrival;
    void WatchArrival(bool bJumped, float Dt);
    /** So many seconds more until the light's map of shapes is made anew for the last time after an arrival; under nought: not asked for. */
    float MapIn = -1.f;
    /** A square asked for again while the engine is still clearing it away is held by that very request as it is: a world
     *  without its level. It counts as read, has nothing in it and is asked for again in every frame, for ever: black picture,
     *  and whoever is carried there waits for ground without end (31 December 2026). Looked for ten times a second; such
     *  remains get another name, and the square is read anew. */
    void SetRemainsAside(float Dt);
    float SinceRemains = 0.f;
    /** Seen so once: only at the second look are they remains, and never while the square is really being read. */
    TSet<FName> Suspects;
    int32 ReadAnew = 0;
    bool bHasPlayer = false, bSpare = true;
};
