#include "KerbsideLookAhead.h"

#include "Camera/PlayerCameraManager.h"
#include "Engine/World.h"
#include "GameFramework/Pawn.h"
#include "GameFramework/PlayerController.h"
#include "HAL/PlatformMemory.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "WorldPartition/WorldPartitionSubsystem.h"

bool UKerbsideLookAhead::ShouldCreateSubsystem(UObject* Outer) const
{
    const UWorld* World = Cast<UWorld>(Outer);
    return Super::ShouldCreateSubsystem(Outer) && World && World->IsGameWorld() && !IsRunningCommandlet()
        && !FParse::Param(FCommandLine::Get(), TEXT("KerbsideNoLookAhead"));
}

void UKerbsideLookAhead::OnWorldBeginPlay(UWorld& World)
{
    Super::OnWorldBeginPlay(World);
    if (UWorldPartitionSubsystem* Partition = World.GetSubsystem<UWorldPartitionSubsystem>()) Partition->RegisterStreamingSourceProvider(this);
}

void UKerbsideLookAhead::Deinitialize()
{
    if (UWorld* World = GetWorld())
        if (UWorldPartitionSubsystem* Partition = World->GetSubsystem<UWorldPartitionSubsystem>()) Partition->UnregisterStreamingSourceProvider(this);
    Super::Deinitialize();
}

void UKerbsideLookAhead::Remember(TArray<FPlace>& Places, const FVector& Here, float Dt, float StepCm, float Keep, int32 Most)
{
    for (FPlace& Place : Places) Place.Left -= Dt;
    if (Places.IsEmpty() || FVector::DistSquared2D(Places[0].At, Here) > FMath::Square(StepCm))
    {
        // Back at a place still kept: that one again, not a second of it.
        Places.RemoveAll([&](const FPlace& Place) { return FVector::DistSquared2D(Place.At, Here) < FMath::Square(StepCm * .5f); });
        Places.Insert({Here, Keep}, 0);
    }
    else Places[0].Left = Keep;
    Places.RemoveAll([](const FPlace& Place) { return Place.Left <= 0.f; });
    if (Places.Num() > Most) Places.SetNum(FMath::Max(0, Most));
}

void UKerbsideLookAhead::KeepAreas(TArray<FVector>& Areas, FVector& From, const FVector& Was, const FVector& Here)
{
    constexpr double Near = 12500.0;   // half a square of the city
    if (Areas.IsEmpty()) Areas.Add(Was);
    const bool bJump = FVector::DistSquared2D(Was, Here) > FMath::Square(5000.0);
    if (!bJump && FVector::DistSquared2D(From, Here) < FMath::Square(25000.0)) return;
    const FVector Left = bJump ? Was : From;
    From = Here;
    if (FVector::DistSquared2D(Areas[0], Left) < FMath::Square(Near)) return;
    for (int32 I = Areas.Num() - 1; I > 0; --I) if (FVector::DistSquared2D(Areas[I], Left) < FMath::Square(Near)) Areas.RemoveAt(I);
    Areas.Insert(Left, 1);
    if (Areas.Num() > 3) Areas.SetNum(3);
}

// What is free is not the whole of it: a Mac keeps some 1.5 GB free by writing the rest to the disk,
// so the city took 21 GB of a 16 GB machine and was still told there was room.
bool UKerbsideLookAhead::HasSpare(float FreeMB, float UsedMB, float TotalMB, float NeedMB, float MostUsed, bool bHad)
{
    return FreeMB > NeedMB * (bHad ? 1.f : 1.3f) && UsedMB < TotalMB * MostUsed * (bHad ? 1.f : .92f);
}

FVector UKerbsideLookAhead::Ahead(const FVector& At, const FVector& Velocity, float Seconds, float Furthest)
{
    return At + (FVector(Velocity.X, Velocity.Y, 0.f) * Seconds).GetClampedToMaxSize(Furthest);
}

void UKerbsideLookAhead::Tick(float DeltaTime)
{
    Super::Tick(DeltaTime);
    const APlayerController* Player = GetWorld()->GetFirstPlayerController();
    const APawn* Pawn = Player ? Player->GetPawn() : nullptr;
    bHasPlayer = Pawn != nullptr;
    if (!Pawn) return;
    const FVector Was = At;
    At = Pawn->GetActorLocation();
    // (The first seconds are the map's own start and the way to one's front door: no place one was at.)
    if ((Begun += DeltaTime) < 20.f) EnteredAt = At; else KeepAreas(Areas, EnteredAt, Was, At);
    // Smoothed: a step to the side is not a journey.
    Velocity = FMath::VInterpTo(Velocity, Pawn->GetVelocity(), DeltaTime, 1.5f);
    if (Player->PlayerCameraManager) Yaw = Player->PlayerCameraManager->GetCameraRotation().Yaw;
    Remember(Places, At, DeltaTime, PlaceStepCm, KeepSeconds, KeptPlaces);
    SinceMemory += DeltaTime;
    if (SinceMemory > 5.f)
    {
        SinceMemory = 0.f;
        // (A little more to come back than to stop, so it does not turn on and off at the edge.)
        const FPlatformMemoryStats Memory = FPlatformMemory::GetStats();
        bSpare = HasSpare(Memory.AvailablePhysical / 1048576.f, Memory.UsedPhysical / 1048576.f, Memory.TotalPhysical / 1048576.f, SpareMemoryMB, MostOfMemory, bSpare);
    }
}

bool UKerbsideLookAhead::GetStreamingSources(TArray<FWorldPartitionStreamingSource>& Sources) const
{
    if (!bHasPlayer) return false;
    auto Add = [&Sources](FName Name, const FVector& Where, float YawDegrees, EStreamingSourcePriority Priority) -> FWorldPartitionStreamingSource&
    {
        FWorldPartitionStreamingSource& Source = Sources.Emplace_GetRef(Name, Where, FRotator(0.f, YawDegrees, 0.f),
            EStreamingSourceTargetState::Loaded, /*bBlockOnSlowLoading*/ false, Priority, /*bRemote*/ false);
        return Source;
    };
    if (Velocity.SizeSquared2D() > FMath::Square(80.f))
    {
        FWorldPartitionStreamingSource& Way = Add(TEXT("KerbsideAhead"), Ahead(At, Velocity, LeadSeconds, FurthestLeadCm), Yaw, EStreamingSourcePriority::Low);
        FStreamingSourceShape Shape;
        Shape.LoadingRangeScale = .8f;
        Way.Shapes.Add(Shape);
    }
    for (int32 I = 0; I < Areas.Num(); ++I)
    {
        FWorldPartitionStreamingSource& Kept = Add(FName(TEXT("KerbsideLeft"), I), Areas[I], 0.f, EStreamingSourcePriority::Lowest);
        FStreamingSourceShape Shape;
        Shape.bUseGridLoadingRange = false;
        Shape.Radius = 100.f;   // (the one square it lies in)
        Kept.Shapes.Add(Shape);
    }
    if (!bSpare) return Sources.Num() > 0;
    {
        FWorldPartitionStreamingSource& View = Add(TEXT("KerbsideView"), At, Yaw, EStreamingSourcePriority::Lowest);
        FStreamingSourceShape Shape;
        Shape.LoadingRangeScale = ViewReach;
        Shape.bIsSector = true;
        Shape.SectorAngle = ViewDegrees;
        View.Shapes.Add(Shape);
    }
    for (int32 I = 1; I < Places.Num(); ++I)
    {
        FWorldPartitionStreamingSource& Behind = Add(FName(TEXT("KerbsideBehind"), I), Places[I].At, 0.f, EStreamingSourcePriority::Lowest);
        FStreamingSourceShape Shape;
        Shape.LoadingRangeScale = .9f;
        Behind.Shapes.Add(Shape);
    }
    return true;
}

TStatId UKerbsideLookAhead::GetStatId() const
{
    RETURN_QUICK_DECLARE_CYCLE_STAT(UKerbsideLookAhead, STATGROUP_Tickables);
}
