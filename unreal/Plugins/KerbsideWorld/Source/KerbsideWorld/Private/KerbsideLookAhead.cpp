#include "KerbsideLookAhead.h"
#include "KerbsideSmall.h"
#include "KerbsideLiveCity.h"
#include "KerbsidePlay.h"
#include "KerbsideWorldActors.h"

#include "Camera/PlayerCameraManager.h"
#include "Engine/LevelStreaming.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/Pawn.h"
#include "GameFramework/PawnMovementComponent.h"
#include "GameFramework/PlayerController.h"
#include "HAL/IConsoleManager.h"
#include "HAL/PlatformMemory.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "UObject/ObjectRename.h"
#include "UObject/Package.h"
#include "UObject/UObjectGlobals.h"
#include "UObject/UObjectHash.h"
#include "WorldPartition/WorldPartitionSubsystem.h"

namespace
{
const FName RoomsRing(TEXT("Rooms"));   // (streaming_setup.py ROOMS_RING)
TAutoConsoleVariable<int32> CVarStrip(TEXT("kerbside.LoadStrip"), 1, TEXT("1: further ahead and narrower the longer one goes on (docs/192). 0: as it was, four seconds ahead in a circle on foot, and in a car nothing ahead."));
//: The streets' paint is drawn into the ground's own texture in pieces of 256 pixels, when the eye first falls on them. The
//: engine makes two of them a frame in a game (32 in its editor), and a turn of the head asks for a few hundred: lines and
//: crossings came up seconds late, and every square that was read in had its pieces drawn again, two a frame as well.
TAutoConsoleVariable<int32> CVarPaintPages(TEXT("kerbside.PaintPages"), 16, TEXT("Pieces of the ground's paint drawn a frame at the most (docs/203). The engine's own: 2."));

#if !UE_BUILD_SHIPPING
/** For a tour that measures loading at a car's speed: in the nearest parked car, whoever's it is, at a place, facing a way,
 *  through everything on the street but its ground. "off": out of it and on foot again. */
void DriveFrom(const TArray<FString>& Args, UWorld* World)
{
    static TWeakObjectPtr<AKerbsideWalker> OnFoot;
    static AKerbsideLiveCity::FTaken Last;   // (the car of the drive before, where none stands near)
    APlayerController* Player = World ? World->GetFirstPlayerController() : nullptr;
    if (!Player) return;
    AKerbsideCar* Car = Cast<AKerbsideCar>(Player->GetPawn());
    if (Args.Num() < 3)
    {
        if (!Car || !OnFoot.IsValid()) return;
        Player->Possess(OnFoot.Get());
        OnFoot->Away(false);
        Car->Destroy();
        return;
    }
    const TActorIterator<AKerbsideLiveCity> City(World);
    AKerbsideWalker* Walker = Cast<AKerbsideWalker>(Player->GetPawn());
    AKerbsideLiveCity::FTaken Found;
    // (A car up or down the hill will do too: only its model is wanted.)
    bool bFound = false;
    if (City && Walker) for (int32 I = 0; I < 21 && !bFound; ++I)
        bFound = City->NearestVehicle(Walker->GetActorLocation() + FVector(0, 0, (I % 2 ? 1 : -1) * ((I + 1) / 2) * 350.0), 60000.f, Found) && !Found.bBus;
    if (!bFound && !Last.Id.IsEmpty()) { Found = Last; bFound = true; }
    if (Car || !bFound)
    {
        UE_LOG(LogTemp, Warning, TEXT("Kerbside drive: no car to get into"));
        return;
    }
    const double X = FCString::Atod(*Args[0]), Y = FCString::Atod(*Args[1]);
    float Z = static_cast<float>(Walker->GetActorLocation().Z);
    AKerbsideLiveCity::FindGround(World, FVector(X, Y, 40000.0), 80000.f, Z);
    FActorSpawnParameters Params;
    Params.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AlwaysSpawn;
    Params.ObjectFlags |= RF_Transient;
    Car = World->SpawnActor<AKerbsideCar>(AKerbsideCar::StaticClass(), FTransform(FRotator(0.f, FCString::Atof(*Args[2]), 0.f), FVector(X, Y, Z + 100.0)), Params);
    if (!Car) return;
    Last = Found;
    Car->Id = Found.Id;
    Car->Wear(Found, City->PlayMaterial.LoadSynchronous());
    Car->SetActorEnableCollision(false);
    City->Take(Found.Id);
    OnFoot = Walker;
    Walker->Away(true);
    Player->Possess(Car);
}
FAutoConsoleCommandWithWorldAndArgs DriveCommand(TEXT("Kerbside.DriveFrom"), TEXT("Kerbside.DriveFrom <x> <y> <yaw>, or off: in a car there (measuring only)"),
    FConsoleCommandWithWorldAndArgsDelegate::CreateStatic(&DriveFrom));
#endif
}

bool UKerbsideLookAhead::ShouldCreateSubsystem(UObject* Outer) const
{
    const UWorld* World = Cast<UWorld>(Outer);
    return Super::ShouldCreateSubsystem(Outer) && World && World->IsGameWorld() && !IsRunningCommandlet()
        && !FParse::Param(FCommandLine::Get(), TEXT("KerbsideNoLookAhead"));
}

void UKerbsideLookAhead::OnWorldBeginPlay(UWorld& World)
{
    Super::OnWorldBeginPlay(World);
    if (IConsoleVariable* Pages = IConsoleManager::Get().FindConsoleVariable(TEXT("r.VT.MaxUploadsPerFrame")))
    {
        Pages->Set(FMath::Clamp(CVarPaintPages.GetValueOnGameThread(), 1, 64), ECVF_SetByGameSetting);
        UE_LOG(LogTemp, Display, TEXT("Kerbside paint: %d pieces a frame"), Pages->GetInt());
    }
    // What is no longer used is looked for in one frame, not in slices over many: a square asked for again in between was
    // held half cleared and never came back (SetRemainsAside). Measured in the packed app on 16 GB: no more stops than before.
    // (KerbsideSliced keeps the slices, to try the other remedy.)
    if (!FParse::Param(FCommandLine::Get(), TEXT("KerbsideSliced")))
        if (IConsoleVariable* Sliced = IConsoleManager::Get().FindConsoleVariable(TEXT("gc.AllowIncrementalReachability"))) Sliced->SetWithCurrentPriority(0);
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

FVector UKerbsideLookAhead::Moving(const APawn& Pawn)
{
    const FVector Told = Pawn.GetVelocity();
    return Told.IsNearlyZero() && !Pawn.GetMovementComponent() && Pawn.GetRootComponent() ? Pawn.GetRootComponent()->GetComponentVelocity() : Told;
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

float UKerbsideLookAhead::Going(float Was, const FVector& Way, const FVector& Now, float Dt, float Most)
{
    const FVector2D A(Way), B(Now);
    if (B.Size() < 80.f) return FMath::Max(0.f, Was - 3.f * Dt);
    // (Straight on it all stays; at a right angle to the way gone nothing of it does.)
    const float Same = A.Size() < 80.f ? 1.f : FMath::Clamp(static_cast<float>(FVector2D::DotProduct(A.GetSafeNormal(), B.GetSafeNormal())), 0.f, 1.f);
    return FMath::Min(Most, FMath::Min(Was, Most * Same) + Dt);
}

UKerbsideLookAhead::FStrip UKerbsideLookAhead::Strip(float Speed, float GoingSeconds, float LeadSeconds, float Furthest, float WideCm, float NarrowCm)
{
    FStrip Out;
    Out.LeadCm = FMath::Min(Speed * (LeadSeconds + GoingSeconds), Furthest);
    // (From 6 m/s, faster than anyone runs, to 18, and only after going on for some four seconds.)
    Out.Narrow = FMath::Clamp((Speed - 600.f) / 1200.f, 0.f, 1.f) * FMath::Clamp(GoingSeconds / 4.f, 0.f, 1.f);
    Out.HalfCm = FMath::Lerp(WideCm, FMath::Min(NarrowCm, WideCm), Out.Narrow);
    return Out;
}

void UKerbsideLookAhead::Circles(const FStrip& Strip, TArray<float>& Along)
{
    Along.Reset();
    if (Strip.HalfCm <= 0.f) return;
    // Each overlaps the next by half: the strip is nowhere much narrower than it is meant to be.
    for (float At = Strip.LeadCm; Along.Num() < 16; At -= Strip.HalfCm)
    {
        Along.Add(FMath::Max(0.f, At));
        if (At <= 0.f || Strip.Narrow <= 0.f) return;   // (wide: the one circle ahead, as ever)
    }
}

void UKerbsideLookAhead::WatchDrive(const FVector& Now, float Dt)
{
    const float Speed = Now.Size2D();
    if (Drive.Seconds <= 0.f && Speed < 1000.f) return;
    if (Drive.Seconds <= 0.f) Drive.LeastCm = 40000.f;
    Drive.Seconds += Dt; Drive.Cm += Speed * Dt; Drive.TopSpeed = FMath::Max(Drive.TopSpeed, Speed); Drive.SinceLook += Dt;
    if (Speed > 30.f && Drive.SinceLook > .25f)
    {
        const FVector2D Way = FVector2D(Now).GetSafeNormal();
        float Clear = 0.f;
        while (Clear < Drive.LeastCm && !AKerbsideWalker::IsComing(GetWorld(), At + FVector(Way * (Clear + 1000.f), 0.0))) Clear += 1000.f;
        Drive.LeastCm = FMath::Min(Drive.LeastCm, Clear);
        if (AKerbsideWalker::IsComingAhead(GetWorld(), At, Way, AKerbsideWorldEdge::StoppingCm(Speed))) Drive.Held += Drive.SinceLook;
        Drive.SinceLook = 0.f;
    }
    if (Speed > 300.f) return;
    UE_LOG(LogTemp, Display, TEXT("Kerbside drive: %.0f m in %.0f s, at most %.0f km/h; road in ahead at the least %.0f m; held for loading %.1f s; strip %d"),
        Drive.Cm / 100.f, Drive.Seconds, Drive.TopSpeed * .036f, Drive.LeastCm / 100.f, Drive.Held, CVarStrip.GetValueOnGameThread());
    Drive = FDrive();
}

void UKerbsideLookAhead::WatchArrival(bool bJumped, float Dt)
{
    if (bJumped) { Arrival = FArrival(); Arrival.Seconds = 0.f; MapIn = -1.f; return; }
    // The light's map of shapes was begun with the coarsest version of all that had just come, and does not wait for the finer
    // ones (r.AOGlobalDistanceField.RecacheClipmapsWithPendingStreaming=0, docs/203): walls stood black. Made anew a few times
    // while the place comes in, which may take a minute, and once when it is all there; never without end.
    static constexpr float MapAfter[] = {3.f, 10.f, 30.f};
    const bool bLast = MapIn >= 0.f && (MapIn -= Dt) < 0.f;
    const bool bBetween = Arrival.Seconds >= 0.f && Arrival.Maps < static_cast<int32>(UE_ARRAY_COUNT(MapAfter)) && Arrival.Seconds >= MapAfter[Arrival.Maps];
    if (bBetween) ++Arrival.Maps;
    if (bLast || bBetween)
        if (IConsoleVariable* Once = IConsoleManager::Get().FindConsoleVariable(TEXT("r.AOGlobalDistanceFieldForceUpdateOnce")))
            Once->Set(1, ECVF_SetByCode);   // (the engine puts it back to 0 itself)
    if (Arrival.Seconds < 0.f) return;
    Arrival.Seconds += Dt;
    Arrival.LongestMs = FMath::Max(Arrival.LongestMs, Dt * 1000.f);
    if (Dt > .1f) ++Arrival.Over100Ms;
    const int32 Reading = IsAsyncLoading() ? GetNumAsyncPackages() : 0;
    Arrival.MostReading = FMath::Max(Arrival.MostReading, Reading);
    UWorldPartitionSubsystem* World = UWorld::GetSubsystem<UWorldPartitionSubsystem>(GetWorld());
    const bool bIn = !Reading && World && World->IsAllStreamingCompleted();
    // (In for a second on end: the next squares are asked for a moment after the first are done.)
    Arrival.Settled = bIn ? Arrival.Settled + Dt : 0.f;
    if (Arrival.Settled < 1.f && Arrival.Seconds < 120.f) return;
    UE_LOG(LogTemp, Display, TEXT("Kerbside arrival: %s after %.1f s at %.0f %.0f; %d frames over 100 ms, the longest %.0f ms; at most %d reading"),
        bIn ? TEXT("all in") : TEXT("NOT all in"), Arrival.Seconds - Arrival.Settled, At.X, At.Y, Arrival.Over100Ms, Arrival.LongestMs, Arrival.MostReading);
    Arrival.Seconds = -1.f;
    MapIn = 2.f;
}

void UKerbsideLookAhead::SetRemainsAside(float Dt)
{
    if ((SinceRemains += Dt) < .1f) return;
    SinceRemains = 0.f;
    constexpr EObjectFlags BeingRead = RF_NeedLoad | RF_NeedPostLoad | RF_WillBeLoaded;
    TSet<FName> Still;
    for (const ULevelStreaming* Square : GetWorld()->GetStreamingLevels())
    {
        if (!Square || !Square->ShouldBeLoaded() || Square->GetLoadedLevel()) continue;
        // (Also when it is marked to be cleared: that is what it is.)
        UPackage* Package = static_cast<UPackage*>(StaticFindObjectFast(UPackage::StaticClass(), nullptr, Square->GetWorldAssetPackageFName()));
        if (!Package) continue;
        const FName Name = Package->GetFName();
        if (Package->HasAnyFlags(BeingRead) || Square->GetLevelStreamingState() == ELevelStreamingState::Loading)
        {
            if (Suspects.Contains(Name)) Still.Add(Name);   // (asked for again just now: this look says nothing)
            continue;
        }
        const UWorld* Left = nullptr;
        ForEachObjectWithPackage(Package, [&Left](UObject* Object) { Left = Cast<UWorld>(Object); return !Left; }, EGetObjectsFlags::None);
        // (One that is really being read has no level yet either, and says so.)
        if (!Left || Left->PersistentLevel || Left->HasAnyFlags(BeingRead)) continue;
        if (!Suspects.Contains(Name)) { Still.Add(Name); continue; }
        UE_LOG(LogTemp, Display, TEXT("Kerbside squares: %s was asked for while it was being cleared, read anew (%d so far)"), *Package->GetName(), ++ReadAnew);
        UE::Object::RenameLeakedPackage(Package);
    }
    Suspects = MoveTemp(Still);
}

void UKerbsideLookAhead::Tick(float DeltaTime)
{
    Super::Tick(DeltaTime);
    SetRemainsAside(DeltaTime);
    const APlayerController* Player = GetWorld()->GetFirstPlayerController();
    const APawn* Pawn = Player ? Player->GetPawn() : nullptr;
    bHasPlayer = Pawn != nullptr;
    if (!Pawn) return;
    const FVector Was = At;
    At = Pawn->GetActorLocation();
    WatchArrival(FVector::DistSquared2D(Was, At) > FMath::Square(10000.0), DeltaTime);
    // (The first seconds are the map's own start and the way to one's front door: no place one was at.)
    if ((Begun += DeltaTime) < 20.f) EnteredAt = At; else KeepAreas(Areas, EnteredAt, Was, At);
    // Smoothed: a step to the side is not a journey.
    const FVector Now = Moving(*Pawn), Lead = CVarStrip.GetValueOnGameThread() || Pawn->IsA<AKerbsideWalker>() ? Now : FVector::ZeroVector;
    GoneOn = Going(GoneOn, Velocity, Lead, DeltaTime, MostGoingSeconds);
    Velocity = FMath::VInterpTo(Velocity, Lead, DeltaTime, 1.5f);
    if (!Pawn->IsA<AKerbsideWalker>()) WatchDrive(Now, DeltaTime); else if (Drive.Seconds > 0.f) WatchDrive(FVector::ZeroVector, DeltaTime);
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
    if (!bHasPlayer || UKerbsideSmall::Metres() > 0.f) return false;   // (a small test: what is round the player and no more)
    auto Add = [&Sources](FName Name, const FVector& Where, float YawDegrees, EStreamingSourcePriority Priority) -> FWorldPartitionStreamingSource&
    {
        FWorldPartitionStreamingSource& Source = Sources.Emplace_GetRef(Name, Where, FRotator(0.f, YawDegrees, 0.f),
            EStreamingSourceTargetState::Loaded, /*bBlockOnSlowLoading*/ false, Priority, /*bRemote*/ false);
        return Source;
    };
    if (Velocity.SizeSquared2D() > FMath::Square(80.f))
    {
        const float Speed = Velocity.Size2D();
        const FStrip Reach = CVarStrip.GetValueOnGameThread() ? Strip(Speed, GoneOn, LeadSeconds, FurthestStripCm, WideCm, NarrowCm)
            : Strip(Speed, 0.f, LeadSeconds, FurthestLeadCm, WideCm, WideCm);
        // Fast, the strip is read before the squares to the sides of the player's own ring, which come after it.
        FWorldPartitionStreamingSource& Way = Add(TEXT("KerbsideAhead"), At, Velocity.Rotation().Yaw,
            Reach.Narrow > .5f ? EStreamingSourcePriority::High : EStreamingSourcePriority::Low);
        TArray<float> Along;
        Circles(Reach, Along);
        for (const float Cm : Along)
        {
            FStreamingSourceShape Shape;
            Shape.bUseGridLoadingRange = false;
            Shape.Radius = Reach.HalfCm;
            Shape.Location = FVector(Cm, 0.f, 0.f);
            Way.Shapes.Add(Shape);
        }
        // Rooms behind windows are drawn near only: a few seconds ahead of the player will do, never the whole strip.
        Way.TargetBehavior = EStreamingSourceTargetBehavior::Exclude;
        Way.TargetGrids.Add(RoomsRing);
        FWorldPartitionStreamingSource& Rooms = Add(TEXT("KerbsideAheadRooms"), Ahead(At, Velocity, LeadSeconds, FurthestLeadCm), Yaw, EStreamingSourcePriority::Low);
        FStreamingSourceShape Shape;
        Shape.LoadingRangeScale = FMath::Lerp(.8f, .5f, Reach.Narrow);
        Rooms.Shapes.Add(Shape);
        Rooms.TargetGrids.Add(RoomsRing);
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
