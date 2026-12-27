#include "KerbsideTraffic.h"

#include "ChaosVehicleMovementComponent.h"
#include "KerbsideWorldActors.h"
#include "Components/MeshComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/PlayerController.h"
#include "InputCoreTypes.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Materials/MaterialInterface.h"

namespace
{
    //: Lanes meet when one's end is this near the next one's start.
    constexpr float JoinCm = 800.f;
    //: How far ahead a driver looks for its line, at rest and per cm/s.
    constexpr float LookCm = 900.f, LookPerCms = .6f;
    //: The steering angle (radians) that is full lock, and how much a car slows for full lock.
    constexpr float FullLock = .6f, TurnSlowing = .55f;
}

AKerbsideTraffic::AKerbsideTraffic()
{
    PrimaryActorTick.bCanEverTick = true;
    PaintParameters = { FName(TEXT("Paint Color")), FName(TEXT("PaintColor")), FName(TEXT("Paint_Color")),
                        FName(TEXT("Body Color")), FName(TEXT("BodyColor")), FName(TEXT("Car Color")), FName(TEXT("CarColor")) };
}

void AKerbsideTraffic::BeginPlay()
{
    Super::BeginPlay();
    Random.Initialize(0x4b657262);
    LinkLanes();
}

void AKerbsideTraffic::LinkLanes()
{
    // Which lanes a car can go on to from each lane's end: those starting there, not back the way
    // it came (the other side of its own street starts there too, facing it).
    Following.SetNum(Lanes.Num());
    for (int32 I = 0; I < Lanes.Num(); ++I)
    {
        const TArray<FVector>& A = Lanes[I].Points;
        if (A.Num() < 2) continue;
        const FVector End = A.Last(), Dir = (A.Last() - A[A.Num() - 2]).GetSafeNormal2D();
        for (int32 J = 0; J < Lanes.Num(); ++J)
        {
            const TArray<FVector>& B = Lanes[J].Points;
            if (J == I || B.Num() < 2 || FVector::DistSquared2D(End, B[0]) > JoinCm * JoinCm) continue;
            if (FVector::DotProduct(Dir, (B[1] - B[0]).GetSafeNormal2D()) < -.2f) continue;
            Following[I].Add(J);
        }
    }
}

int32 AKerbsideTraffic::PickNext(int32 Lane)
{
    if (!Following.IsValidIndex(Lane) || Following[Lane].Num() == 0) return INDEX_NONE;
    return Following[Lane][Random.RandRange(0, Following[Lane].Num() - 1)];
}

bool AKerbsideTraffic::Advance(FCar& Car)
{
    // On to the next segment; at a lane's end, on to the lane it chose.
    Car.Seg += 1;
    if (Car.Seg < Lanes[Car.Lane].Points.Num() - 1) return true;
    if (Car.Next == INDEX_NONE) { Car.Seg = Lanes[Car.Lane].Points.Num() - 2; Car.bStuckAtEnd = true; return false; }
    Car.Lane = Car.Next;
    Car.Seg = 0;
    Car.Next = PickNext(Car.Lane);
    return true;
}

FVector AKerbsideTraffic::PointAhead(const FCar& Car, const FVector& From, float Distance) const
{
    // Along its lane (and the next) from its segment, ``Distance`` from where it is.
    int32 Lane = Car.Lane, Seg = Car.Seg;
    FVector At = From;
    for (int32 Guard = 0; Guard < 64; ++Guard)
    {
        const TArray<FVector>& P = Lanes[Lane].Points;
        if (Seg >= P.Num() - 1)
        {
            if (Lane == Car.Lane && Car.Next != INDEX_NONE) { Lane = Car.Next; Seg = 0; continue; }
            return P.Last();
        }
        const FVector To = P[Seg + 1];
        const float Left = FVector::Dist2D(At, To);
        if (Left >= Distance) return At + (To - At).GetSafeNormal() * Distance;
        Distance -= Left;
        At = To;
        Seg += 1;
    }
    return At;
}

void AKerbsideTraffic::Drive(FCar& Car, AWheeledVehiclePawn* Pawn)
{
    UChaosVehicleMovementComponent* Move = Pawn->GetVehicleMovementComponent();
    if (!Move) return;
    const FVector Loc = Pawn->GetActorLocation();
    // Past the end of its segment: the next.
    for (int32 Guard = 0; Guard < 8; ++Guard)
    {
        const TArray<FVector>& P = Lanes[Car.Lane].Points;
        const FVector A = P[Car.Seg], AB = P[Car.Seg + 1] - A;
        const float T = FVector::DotProduct(FVector(Loc - A) * FVector(1, 1, 0), AB * FVector(1, 1, 0)) / FMath::Max(1.f, AB.SizeSquared2D());
        if (T <= 1.f || !Advance(Car)) break;
    }
    const float Speed = Move->GetForwardSpeed();
    const FVector Target = PointAhead(Car, Loc, LookCm + FMath::Max(0.f, Speed) * LookPerCms);
    const FVector Fwd = Pawn->GetActorForwardVector().GetSafeNormal2D(), To = (Target - Loc).GetSafeNormal2D();
    // Unreal's +Y is to the right of +X: a target to the right is a positive cross.
    const float Angle = FMath::Atan2(Fwd.X * To.Y - Fwd.Y * To.X, FVector::DotProduct(Fwd, To));
    const float Steer = FMath::Clamp(Angle / FullLock, -1.f, 1.f);
    float Want = Lanes[Car.Lane].SpeedCms * (1.f - TurnSlowing * FMath::Abs(Steer));
    if (Car.bStuckAtEnd && FVector::Dist2D(Loc, Lanes[Car.Lane].Points.Last()) < 1200.f) Want = 0.f;
    // Something ahead -- a car, a person: slow to keep the gap, stop short of it.
    const float Reach = 600.f + FMath::Max(0.f, Speed) * 1.6f;
    const FVector Eye = Loc + FVector(0, 0, 80) + Fwd * 250.f;
    FCollisionObjectQueryParams Things(ECC_Vehicle);
    Things.AddObjectTypesToQuery(ECC_Pawn);
    FCollisionQueryParams Query(SCENE_QUERY_STAT(KerbsideTraffic), false, Pawn);
    FHitResult Hit;
    if (GetWorld()->LineTraceSingleByObjectType(Hit, Eye, Eye + Fwd * Reach, Things, Query))
        Want = Hit.Distance < 350.f ? 0.f : FMath::Min(Want, Lanes[Car.Lane].SpeedCms * (Hit.Distance - 350.f) / Reach);
    const float Error = Want - Speed;
    Move->SetSteeringInput(Steer);
    Move->SetThrottleInput(Error > 0.f ? FMath::Clamp(Error / 400.f, 0.f, 1.f) : 0.f);
    Move->SetBrakeInput(Error < 0.f ? FMath::Clamp(-Error / 300.f, 0.f, 1.f) : 0.f);
    Move->SetHandbrakeInput(Want < 30.f && Speed < 50.f);
}

void AKerbsideTraffic::Glide(FCar& Car, AWheeledVehiclePawn* Pawn, float Dt)
{
    // Far: its physics off, along its lane at the lane's speed.
    Car.Along += Lanes[Car.Lane].SpeedCms * Dt;
    for (int32 Guard = 0; Guard < 16; ++Guard)
    {
        const TArray<FVector>& P = Lanes[Car.Lane].Points;
        const float Length = FVector::Dist(P[Car.Seg], P[Car.Seg + 1]);
        if (Car.Along <= Length) break;
        Car.Along -= Length;
        if (!Advance(Car)) { Car.Along = FVector::Dist(Lanes[Car.Lane].Points[Car.Seg], Lanes[Car.Lane].Points[Car.Seg + 1]); break; }
    }
    const TArray<FVector>& P = Lanes[Car.Lane].Points;
    const FVector A = P[Car.Seg], B = P[Car.Seg + 1];
    const FVector At = A + (B - A).GetSafeNormal() * Car.Along;
    Pawn->SetActorLocationAndRotation(At + FVector(0, 0, 5), (B - A).Rotation(), false, nullptr, ETeleportType::TeleportPhysics);
}

void AKerbsideTraffic::SetPhysics(FCar& Car, AWheeledVehiclePawn* Pawn, bool bOn)
{
    USkeletalMeshComponent* Mesh = Pawn->GetMesh();
    if (!Mesh) return;
    if (bOn)
    {
        Mesh->SetSimulatePhysics(true);
        Mesh->SetPhysicsLinearVelocity(Pawn->GetActorForwardVector() * Lanes[Car.Lane].SpeedCms * .8f);
    }
    else
    {
        // Where along its segment it is, to glide on from there.
        const TArray<FVector>& P = Lanes[Car.Lane].Points;
        const FVector A = P[Car.Seg], AB = P[Car.Seg + 1] - A;
        Car.Along = FMath::Clamp(FVector::DotProduct(Pawn->GetActorLocation() - A, AB.GetSafeNormal()), 0.f, AB.Size());
        Mesh->SetSimulatePhysics(false);
    }
    Car.bPhysics = bOn;
}

int32 AKerbsideTraffic::PickKind()
{
    float Total = 0.f;
    for (const FKerbsideCarKind& Kind : Kinds) if (Kind.Vehicle.IsValid()) Total += FMath::Max(0.f, Kind.Share);
    if (Total <= 0.f) return INDEX_NONE;
    float U = Random.FRand() * Total;
    for (int32 I = 0; I < Kinds.Num(); ++I)
    {
        if (!Kinds[I].Vehicle.IsValid()) continue;
        U -= FMath::Max(0.f, Kinds[I].Share);
        if (U <= 0.f) return I;
    }
    return Kinds.Num() - 1;
}

void AKerbsideTraffic::Paint(AWheeledVehiclePawn* Pawn, const FKerbsideCarKind& Kind)
{
    if (Kind.Paints.Num() == 0 || PaintParameters.Num() == 0) return;
    float Total = 0.f;
    for (int32 I = 0; I < Kind.Paints.Num(); ++I) Total += Kind.PaintShares.IsValidIndex(I) ? Kind.PaintShares[I] : 1.f;
    float U = Random.FRand() * Total;
    int32 Pick = Kind.Paints.Num() - 1;
    for (int32 I = 0; I < Kind.Paints.Num(); ++I)
    {
        U -= Kind.PaintShares.IsValidIndex(I) ? Kind.PaintShares[I] : 1.f;
        if (U <= 0.f) { Pick = I; break; }
    }
    TArray<UMeshComponent*> Meshes;
    Pawn->GetComponents<UMeshComponent>(Meshes);
    for (UMeshComponent* Mesh : Meshes)
        for (int32 Slot = 0; Slot < Mesh->GetNumMaterials(); ++Slot)
        {
            UMaterialInterface* Material = Mesh->GetMaterial(Slot);
            if (!Material) continue;
            for (const FName& Name : PaintParameters)
            {
                FLinearColor Was;
                if (!Material->GetVectorParameterValue(FHashedMaterialParameterInfo(FMaterialParameterInfo(Name)), Was)) continue;
                if (UMaterialInstanceDynamic* Own = Mesh->CreateDynamicMaterialInstance(Slot, Material))
                    Own->SetVectorParameterValue(Name, Kind.Paints[Pick]);
                break;
            }
        }
}

bool AKerbsideTraffic::TrySpawn(const FVector& Viewer)
{
    if (Lanes.Num() == 0) return false;
    const int32 KindIx = PickKind();
    if (KindIx == INDEX_NONE) return false;
    const FKerbsideCarKind& Kind = Kinds[KindIx];
    // Its Blueprint loaded in the background the first time; a car of it next time round.
    if (!Loaded.Contains(KindIx))
    {
        Loaded.Add(KindIx, Streamable.RequestAsyncLoad(Kind.Vehicle, FStreamableDelegate()));
        LastUsed.Add(KindIx, GetWorld()->GetTimeSeconds());
        return false;
    }
    UClass* Class = Kind.Vehicle.ResolveClass();
    if (!Class || !Class->IsChildOf(AWheeledVehiclePawn::StaticClass())) return false;
    for (int32 Try = 0; Try < 40; ++Try)
    {
        const int32 Lane = Random.RandRange(0, Lanes.Num() - 1);
        const TArray<FVector>& P = Lanes[Lane].Points;
        if (P.Num() < 2) continue;
        const int32 Seg = Random.RandRange(0, P.Num() - 2);
        const float Away = FVector::Dist2D(P[Seg], Viewer);
        if (Away < SpawnMinCm || Away > SpawnMaxCm) continue;
        bool bClear = true;
        for (const FCar& Other : Cars)
            if (Other.Pawn.IsValid() && FVector::DistSquared2D(Other.Pawn->GetActorLocation(), P[Seg]) < 1500.f * 1500.f) { bClear = false; break; }
        if (!bClear) continue;
        FActorSpawnParameters Params;
        Params.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AdjustIfPossibleButDontSpawnIfColliding;
        AWheeledVehiclePawn* Pawn = GetWorld()->SpawnActor<AWheeledVehiclePawn>(Class, P[Seg] + FVector(0, 0, 60), FRotator(0, (P[Seg + 1] - P[Seg]).Rotation().Yaw, 0), Params);
        if (!Pawn) continue;
        // An AI controller of its own: Chaos vehicles take inputs from a controlled pawn.
        Pawn->SpawnDefaultController();
        Paint(Pawn, Kind);
        FCar Car;
        Car.Pawn = Pawn; Car.Lane = Lane; Car.Seg = Seg; Car.Kind = KindIx; Car.Next = PickNext(Lane);
        Cars.Add(Car);
        if (Away > PhysicsCm) SetPhysics(Cars.Last(), Pawn, false);
        return true;
    }
    return false;
}

void AKerbsideTraffic::LetGoOfKinds(double Now)
{
    TSet<int32> InUse;
    for (const FCar& Car : Cars) InUse.Add(Car.Kind);
    for (auto It = Loaded.CreateIterator(); It; ++It)
    {
        if (InUse.Contains(It.Key())) { LastUsed.Add(It.Key(), Now); continue; }
        if (Now - LastUsed.FindRef(It.Key()) < UnloadAfterSeconds) continue;
        if (It.Value().IsValid()) It.Value()->ReleaseHandle();
        It.RemoveCurrent();
    }
}

bool AKerbsideTraffic::EnterNearest(APlayerController* Player, APawn* Who, float WithinCm)
{
    if (!Player || !Who || Driven.IsValid()) return false;
    AWheeledVehiclePawn* Best = nullptr;
    float BestCm = WithinCm;
    int32 FromTraffic = INDEX_NONE, FromParked = INDEX_NONE;
    for (int32 I = 0; I < Cars.Num(); ++I)
        if (AWheeledVehiclePawn* Pawn = Cars[I].Pawn.Get())
        {
            const float Cm = FVector::Dist(Pawn->GetActorLocation(), Who->GetActorLocation());
            if (Cm < BestCm) { BestCm = Cm; Best = Pawn; FromTraffic = I; FromParked = INDEX_NONE; }
        }
    for (int32 I = 0; I < Parked.Num(); ++I)
        if (AWheeledVehiclePawn* Pawn = Parked[I].Get())
        {
            const float Cm = FVector::Dist(Pawn->GetActorLocation(), Who->GetActorLocation());
            if (Cm < BestCm) { BestCm = Cm; Best = Pawn; FromParked = I; FromTraffic = INDEX_NONE; }
        }
    if (!Best) return false;
    if (FromTraffic != INDEX_NONE)
    {
        if (!Cars[FromTraffic].bPhysics) SetPhysics(Cars[FromTraffic], Best, true);
        Cars.RemoveAtSwap(FromTraffic);
    }
    if (FromParked != INDEX_NONE) Parked.RemoveAtSwap(FromParked);
    if (AController* Ai = Best->GetController()) { Ai->UnPossess(); Ai->Destroy(); }
    Walker = Who;
    Who->SetActorHiddenInGame(true);
    Who->SetActorEnableCollision(false);
    Who->SetActorTickEnabled(false);
    Player->Possess(Best);
    Driven = Best;
    EnteredFrame = GFrameCounter;
    return true;
}

bool AKerbsideTraffic::ExitCar(APlayerController* Player)
{
    AWheeledVehiclePawn* Car = Driven.Get();
    APawn* Who = Walker.Get();
    if (!Player || !Car || !Who) return false;
    if (UChaosVehicleMovementComponent* Move = Car->GetVehicleMovementComponent())
    {
        Move->SetThrottleInput(0.f);
        Move->SetBrakeInput(1.f);
        Move->SetHandbrakeInput(true);
    }
    // Out of the driver's door: the left, in San Francisco.
    // (By the other door where that side is past the end of the map.)
    const TActorIterator<AKerbsideWorldEdge> Edge(GetWorld());
    const FVector Left = -Car->GetActorRightVector() * 220.f;
    const bool bOther = Edge && Edge->Tiles.Num() && !Edge->Holds(FVector2D(Car->GetActorLocation() + Left * 1.3f));
    Who->TeleportTo(Car->GetActorLocation() + (bOther ? -Left : Left) + FVector(0, 0, 100), FRotator(0, Car->GetActorRotation().Yaw, 0));
    Who->SetActorHiddenInGame(false);
    Who->SetActorEnableCollision(true);
    Who->SetActorTickEnabled(true);
    Player->Possess(Who);
    Parked.Add(Car);
    Driven = nullptr;
    return true;
}

bool AKerbsideTraffic::StopAtEdge(APlayerController* Player, AWheeledVehiclePawn* Car, UChaosVehicleMovementComponent* Move)
{
    const TActorIterator<AKerbsideWorldEdge> Edge(GetWorld());
    if (!Edge || !Edge->Tiles.Num()) return false;
    // The way it is going, or, stood still, the way the pedal would take it.
    const FVector2D At(Car->GetActorLocation()), Nose(Car->GetActorForwardVector()), Going(Car->GetVelocity());
    const float Speed = Going.Size();
    const bool bBack = Player->IsInputKeyDown(EKeys::S) || Player->IsInputKeyDown(EKeys::Down);
    const FVector2D Way = Speed > 60.f ? Going.GetSafeNormal() : bBack ? -Nose : Nose;
    if (Edge->Holds(At + Way * AKerbsideWorldEdge::StoppingCm(Speed)))
    {
        // Ground that is still being read ahead: braked and held, you stay in, and it goes on when that is in.
        if (!AKerbsideWalker::IsComingAhead(GetWorld(), Car->GetActorLocation(), Way, AKerbsideWorldEdge::StoppingCm(Speed))) return false;
        Move->SetThrottleInput(0.f);
        Move->SetHandbrakeInput(true);
        Move->SetBrakeInput(Move->GetForwardSpeed() > 100.f ? 1.f : 0.f);
        return true;
    }
    // (Parked facing it: got into again, it may stand there till a pedal is pressed, and back away.)
    const bool bPedal = bBack || Player->IsInputKeyDown(EKeys::W) || Player->IsInputKeyDown(EKeys::Up);
    if (Speed < 60.f && !bPedal && !bStoppingAtEdge) return false;
    bStoppingAtEdge = true;
    Move->SetThrottleInput(0.f);
    Move->SetSteeringInput(0.f);
    Move->SetHandbrakeInput(true);
    // (The brake held at a stop is reverse: only while it is still rolling forward.)
    Move->SetBrakeInput(Move->GetForwardSpeed() > 100.f ? 1.f : 0.f);
    if (Speed > 60.f) return true;
    bStoppingAtEdge = false;
    Edge->Say();
    ExitCar(Player);
    return true;
}

void AKerbsideTraffic::DriveByKeys(APlayerController* Player)
{
    AWheeledVehiclePawn* Car = Driven.Get();
    if (GFrameCounter != EnteredFrame && Player->WasInputKeyJustPressed(EKeys::Enter)) { ExitCar(Player); return; }
    UChaosVehicleMovementComponent* Move = Car ? Car->GetVehicleMovementComponent() : nullptr;
    if (!Move) return;
    // The end of the map: it is stopped short of it and you are out (docs/161).
    if (StopAtEdge(Player, Car, Move)) return;
    bStoppingAtEdge = false;
    const auto Down = [Player](const FKey& A, const FKey& B) { return Player->IsInputKeyDown(A) || Player->IsInputKeyDown(B) ? 1.f : 0.f; };
    // (Brake held at a stop is reverse: Chaos's bReverseAsBrake.)
    Move->SetThrottleInput(Down(EKeys::W, EKeys::Up));
    Move->SetBrakeInput(Down(EKeys::S, EKeys::Down));
    Move->SetSteeringInput(Down(EKeys::D, EKeys::Right) - Down(EKeys::A, EKeys::Left));
    Move->SetHandbrakeInput(Player->IsInputKeyDown(EKeys::SpaceBar));
}

void AKerbsideTraffic::Tick(float DeltaSeconds)
{
    Super::Tick(DeltaSeconds);
    APlayerController* Player = GetWorld()->GetFirstPlayerController();
    if (!Player) return;
    if (Driven.IsValid()) DriveByKeys(Player);
    FVector Viewer;
    FRotator Facing;
    Player->GetPlayerViewPoint(Viewer, Facing);
    for (int32 I = Cars.Num() - 1; I >= 0; --I)
    {
        FCar& Car = Cars[I];
        AWheeledVehiclePawn* Pawn = Car.Pawn.Get();
        if (!Pawn || !Lanes.IsValidIndex(Car.Lane)) { Cars.RemoveAtSwap(I); continue; }
        const float Away = FVector::Dist2D(Pawn->GetActorLocation(), Viewer);
        // Gone too far, or at a dead end out of the near ring: away.
        if (Away > DespawnCm || (Car.bStuckAtEnd && Away > SpawnMinCm)) { Pawn->Destroy(); Cars.RemoveAtSwap(I); continue; }
        const bool bNear = Away < PhysicsCm;
        if (bNear != Car.bPhysics) SetPhysics(Car, Pawn, bNear);
        if (Car.bPhysics) Drive(Car, Pawn); else Glide(Car, Pawn, DeltaSeconds);
    }
    for (int32 I = Parked.Num() - 1; I >= 0; --I)
    {
        AWheeledVehiclePawn* Pawn = Parked[I].Get();
        if (!Pawn) { Parked.RemoveAtSwap(I); continue; }
        if (FVector::Dist2D(Pawn->GetActorLocation(), Viewer) > DespawnCm) { Pawn->Destroy(); Parked.RemoveAtSwap(I); }
    }
    SpawnClock -= DeltaSeconds;
    if (SpawnClock <= 0.f)
    {
        SpawnClock = .5f;
        if (Cars.Num() < MaxCars) TrySpawn(Viewer);
        LetGoOfKinds(GetWorld()->GetTimeSeconds());
    }
}
