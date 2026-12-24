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
    At = Pawn->GetActorLocation();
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
