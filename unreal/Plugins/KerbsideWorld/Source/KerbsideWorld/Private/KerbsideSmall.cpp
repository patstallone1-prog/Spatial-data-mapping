#include "KerbsideSmall.h"
#include "KerbsideLiveCity.h"

#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/GameModeBase.h"
#include "GameFramework/PlayerController.h"
#include "HAL/IConsoleManager.h"
#include "HAL/PlatformMemory.h"
#include "HAL/PlatformTime.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "WorldPartition/WorldPartitionStreamingSource.h"
#include "WorldPartition/WorldPartitionSubsystem.h"

float UKerbsideSmall::MetresFrom(const TCHAR* CommandLine)
{
    float Asked = 0.f;
    return FParse::Value(CommandLine, TEXT("KerbsideSmall="), Asked) && Asked > 0.f ? FMath::Max(Asked, LeastMetres) : 0.f;
}

float UKerbsideSmall::Metres()
{
    static const float Asked = MetresFrom(FCommandLine::Get());
    return Asked;
}

float UKerbsideSmall::ShareOf(float Of, float Range)
{
    return Of > 0.f && Range > 0.f ? FMath::Min(1.f, Of / Range) : 1.f;
}

int32 UKerbsideSmall::PeopleFor(int32 Most, float Of, float Whole)
{
    return FMath::Clamp(FMath::CeilToInt(Most * ShareOf(Of, Whole)), FMath::Min(Most, 12), Most);
}

float UKerbsideSmall::TourAfter(float Usual)
{
    return Metres() > 0.f ? FMath::Min(Usual, SmallTourAfter) : Usual;
}

void UKerbsideSmall::Initialize(FSubsystemCollectionBase& Collection)
{
    Super::Initialize(Collection);
    if (Metres() <= 0.f) return;
    // (The engine's own switch: a stand-in's square is then passed over when squares are asked for. Said before any is.)
    IConsoleManager::Get().ProcessUserConsoleInput(TEXT("wp.Runtime.HLOD 0"), *GLog, GetWorld());
    // The player's own ring before it asks for its first square.
    Joined = FGameModeEvents::OnGameModePostLoginEvent().AddWeakLambda(this, [this](AGameModeBase* Mode, APlayerController* Player)
    {
        if (Player && Player->GetWorld() == GetWorld()) Shrink(*Player);
    });
}

void UKerbsideSmall::Deinitialize()
{
    FGameModeEvents::OnGameModePostLoginEvent().Remove(Joined);
    Super::Deinitialize();
}

void UKerbsideSmall::Shrink(APlayerController& Player) const
{
    FStreamingSourceShape Shape;
    Shape.bUseGridLoadingRange = true;
    Shape.LoadingRangeScale = ShareOf(Metres(), RangeMetres);
    Player.StreamingSourceShapes = { Shape };
}

void UKerbsideSmall::OnWorldBeginPlay(UWorld& World)
{
    Super::OnWorldBeginPlay(World);
    if (Metres() <= 0.f) return;
    if (APlayerController* Player = World.GetFirstPlayerController()) Shrink(*Player);
    int32 Far = 0;
    for (TActorIterator<AActor> It(&World); It; ++It)
    {
        if (It->ActorHasTag(TEXT("kerbside.far_city"))) { It->Destroy(); ++Far; }
        else if (AKerbsideLiveCity* City = Cast<AKerbsideLiveCity>(*It))
        {
            City->MaxPeople = PeopleFor(City->MaxPeople, Metres(), City->PeopleRadiusCm / 100.f);
            City->PeopleRadiusCm = FMath::Min(City->PeopleRadiusCm, Metres() * 100.f);
        }
    }
    UE_LOG(LogTemp, Display, TEXT("Kerbside small: %.0f m round the player, no stand-ins, %d parts of the far city out. Not for judging loading or speed."), Metres(), Far);
}

void UKerbsideSmall::Tick(float DeltaTime)
{
    Super::Tick(DeltaTime);
    if (bTold) return;
    const APlayerController* Player = GetWorld()->GetFirstPlayerController();
    UWorldPartitionSubsystem* Squares = GetWorld()->GetSubsystem<UWorldPartitionSubsystem>();
    const bool bIn = Player && Player->GetPawn() && Squares && Squares->IsAllStreamingCompleted() && !IsAsyncLoading();
    InFor = bIn ? InFor + DeltaTime : 0.f;
    // (In for half a second on end: the next squares are asked for a moment after the first are done.)
    if (InFor < .5f) return;
    bTold = true;
    UE_LOG(LogTemp, Display, TEXT("Kerbside start: all in %.0f s after the program began, %.0f MB held; %s"), FPlatformTime::Seconds() - GStartTime,
        FPlatformMemory::GetStats().UsedPhysical / 1048576.0, Metres() > 0.f ? *FString::Printf(TEXT("small, %.0f m"), Metres()) : TEXT("the whole city"));
}

TStatId UKerbsideSmall::GetStatId() const
{
    RETURN_QUICK_DECLARE_CYCLE_STAT(UKerbsideSmall, STATGROUP_Tickables);
}
