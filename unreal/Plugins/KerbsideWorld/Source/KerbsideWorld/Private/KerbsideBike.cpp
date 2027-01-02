#include "KerbsideBike.h"

#include "Components/CapsuleComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Dom/JsonObject.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/PlayerController.h"
#include "KerbsideAble.h"
#include "KerbsideChoices.h"
#include "KerbsideDoors.h"
#include "KerbsideGaitAnim.h"
#include "KerbsidePlay.h"
#include "KerbsideWorldActors.h"

namespace
{
    //: The page's bicycle (BIKE, docs/133), ahead, right, up (cm): its saddle, its grips, its crank and how long that is.
    //: (The grips in the middle of their rubber, three fingers in from their ends.)
    const FVector Saddle(-17.8, 0.0, 88.0), Grip(24.3, 33.5, 101.2), Crank(-18.2, 14.0, 32.7);
    //: Half as thick as a grip and a pedal are.
    constexpr float GripHalf = 1.7f, PedalHalf = .9f;
    const FName Seat(TEXT("SitStill"));
    constexpr float CrankCm = 16.3f, NearCm = 190.f, MountS = .55f, CrankRadius = 60.f;

    AKerbsideLiveCity* CityOf(const UWorld* World)
    {
        const TActorIterator<AKerbsideLiveCity> It(World);
        return It ? *It : nullptr;
    }
    AKerbsideWalker* Me(const UWorld* World)
    {
        const APlayerController* PC = World ? World->GetFirstPlayerController() : nullptr;
        return PC ? Cast<AKerbsideWalker>(PC->GetPawn()) : nullptr;
    }
    //: The road, by what the ground is called; anything else is ridden as a pavement.
    bool OnRoad(const UWorld* World, const FVector& At)
    {
        FHitResult Hit;
        FCollisionQueryParams Params(SCENE_QUERY_STAT(KerbsideBike), false);
        static const FName Road(TEXT("kerbside.archetype:ground.road"));
        return World->LineTraceSingleByChannel(Hit, At + FVector(0.0, 0.0, 30.0), At - FVector(0.0, 0.0, 60.0), ECC_Visibility, Params) && Hit.GetActor() && Hit.GetActor()->ActorHasTag(Road);
    }
}

bool UKerbsideBike::IsRiding(const UWorld* World)
{
    const UKerbsideBike* B = World ? World->GetSubsystem<UKerbsideBike>() : nullptr;
    return B && !B->On.IsEmpty();
}
TStatId UKerbsideBike::GetStatId() const { RETURN_QUICK_DECLARE_CYCLE_STAT(UKerbsideBike, STATGROUP_Tickables); }

float UKerbsideBike::NextSpeed(float Speed, float Go, float Brake, float Top, float Dt)
{
    if (Brake > 0.f) return Speed > 0.f ? FMath::Max(0.f, Speed - (Speed > 100.f ? 500.f : 200.f) * Brake * Dt) : FMath::Max(-110.f, Speed - 150.f * Brake * Dt);   // (stood: walked back with the feet)
    if (Speed < 0.f) return FMath::Min(0.f, Speed + (Go > 0.f ? 400.f : 200.f) * Dt);
    // (Come off the road on to a pavement faster than one rides there: slower by and by, not at once.)
    if (Speed > Top) return FMath::Max(Top, Speed - 160.f * Dt);
    if (Go > 0.f) return FMath::Min(Top, Speed + 170.f * Go * Dt);
    return FMath::Max(0.f, Speed - 35.f * Dt);
}

float UKerbsideBike::TurnRate(float Speed)
{
    const float V = FMath::Abs(Speed) / 100.f;
    // (Stood still it does not turn on the spot.)
    return FMath::Min(2.4f, .7f + 3.f / (1.f + V)) * FMath::Clamp(V / .8f, 0.f, 1.f);
}

FVector UKerbsideBike::PedalAt(bool bRight, float Turned)
{
    // (Forward over the top: from behind it comes up, from in front it goes down.)
    const float Back = bRight ? -CrankCm : CrankCm;
    return FVector(Crank.X - Back * FMath::Cos(Turned), bRight ? Crank.Y : -Crank.Y, Crank.Z + Back * FMath::Sin(Turned));
}

void UKerbsideBike::Read(const TSharedPtr<FJsonObject>& Said)
{
    if (On.IsEmpty()) return;
    FString Id;
    if (Said.IsValid()) Said->TryGetStringField(TEXT("id"), Id);
    if (Id == On) bTold = true;
    // Off it, by the city's word (taken hold of, brought to court), or it never said yes.
    else if (bTold || For > 4.f) GetOff(false);
}

bool UKerbsideBike::BikeNear(FKerbsideTarget& Out) const
{
    const AKerbsideWalker* Who = Me(GetWorld());
    const AKerbsideLiveCity* City = CityOf(GetWorld());
    AKerbsideLiveCity::FTaken Found;
    if (!Who || !City || !On.IsEmpty() || Who->IsCarried() || !City->NearestBike(Who->GetActorLocation(), NearCm, Found)) return false;
    Out.Id = Found.Id; Out.Name = TEXT("Bicycle"); Out.Does = Had.Contains(Found.Id) ? TEXT("Get on") : TEXT("See what you can do");
    Out.Box = Found.Box; Out.Lies = FTransform(FRotator(0.f, Found.Yaw + Found.Turn, 0.f), Found.At);
    Out.At = Found.At + FVector(0.0, 0.0, 60.0); Out.Radius = 60.f; Out.Reach = NearCm + 60.f;
    return Out.Box.IsValid != 0;
}

bool UKerbsideBike::Use(bool bEnter)
{
    if (!On.IsEmpty()) { bWantsOff = true; return true; }
    const AKerbsideWalker* Who = Me(GetWorld());
    AKerbsideLiveCity* City = CityOf(GetWorld());
    AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    AKerbsideLiveCity::FTaken Found, Vehicle;
    if (!Who || !City || !Play || Play->IsHeld() || Who->IsCarried() || !City->NearestBike(Who->GetActorLocation(), NearCm, Found)) return false;
    if (bEnter)
    {
        const double Away = FVector::Dist2D(Who->GetActorLocation(), Found.At) - 25.0;
        const UKerbsideDoorways* Doorways = GetWorld()->GetSubsystem<UKerbsideDoorways>();
        const float Door = Doorways ? Doorways->DoorCm() : -1.f;
        if ((Door >= 0.f && Door < Away) || City->NearestVehicle(Who->GetActorLocation(), FMath::Max(1.f, static_cast<float>(Away)), Vehicle)) return false;
    }
    if (Had.Contains(Found.Id)) Ride(Found.Id);
    else Play->Act(TEXT("ask_bike"), FString::Printf(TEXT("\"id\":\"%s\""), *Found.Id.ReplaceCharWithEscapedChar()));
    return true;
}

void UKerbsideBike::Ride(const FString& Id)
{
    AKerbsideWalker* Who = Me(GetWorld());
    AKerbsideLiveCity* City = CityOf(GetWorld());
    AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    AKerbsideLiveCity::FTaken Found;
    if (!On.IsEmpty() || !Who || !City || !Play || Who->IsCarried() || Who->IsHeldFast() || !City->NearestBike(Who->GetActorLocation(), 400.f, Found, Id)) return;
    // (The one left a moment ago, sat on again.)
    if (LeftId == Id) Drop();
    Frame = GetWorld()->SpawnActor<AActor>();
    if (!Frame) return;
    USceneComponent* Root = NewObject<USceneComponent>(Frame);
    Frame->SetRootComponent(Root); Root->SetMobility(EComponentMobility::Movable); Root->RegisterComponent();
    Stands = FTransform(FRotator(0.f, Found.Turn, 0.f));
    Wheels = Found.Wheels; Parts.Reset();
    for (UStaticMesh* Mesh : Found.Meshes)
    {
        UStaticMeshComponent* Part = NewObject<UStaticMeshComponent>(Frame);
        Part->SetMobility(EComponentMobility::Movable);
        Part->SetupAttachment(Root);
        Part->SetStaticMesh(Mesh);
        Part->SetRelativeTransform(Stands);
        Part->SetCollisionEnabled(ECollisionEnabled::NoCollision);
        Part->SetCustomPrimitiveDataVector3(0, FVector(Found.Paint.R, Found.Paint.G, Found.Paint.B));
        Part->RegisterComponent();
        Parts.Add(Part);
    }
    Yaw = Found.Yaw; Speed = Steer = Lean = Pitch = Rolled = Pedalled = For = 0.f; Foot = 1.f;
    bTold = bWantsOff = false;
    Frame->SetActorLocationAndRotation(Found.At, FRotator(0.f, Yaw, 0.f));
    On = Id; Had.Add(Id); Rider = Who;
    From = Who->GetActorLocation();
    City->Take(Id);
    Who->Carry(true);
    Play->Act(TEXT("bike"), FString::Printf(TEXT("\"id\":\"%s\""), *Id.ReplaceCharWithEscapedChar()));
}

void UKerbsideBike::Drop()
{
    if (Left) Left->Destroy();
    Left = nullptr; LeftId.Reset(); LeftFor = 0.f;
}

void UKerbsideBike::GetOff(bool bTell)
{
    AKerbsideWalker* Who = Rider.Get();
    AKerbsideLiveCity* City = CityOf(GetWorld());
    LetGo(Who);
    if (Who && Who->IsCarried() && Frame)
    {
        // Beside it: on its left, where one gets off, else wherever there is room.
        const FVector At = Frame->GetActorLocation();
        const FRotator Facing(0.f, Yaw, 0.f);
        const float Half = Who->GetCapsuleComponent()->GetScaledCapsuleHalfHeight();
        FCollisionQueryParams Params(SCENE_QUERY_STAT(KerbsideBikeOff), false, Who);
        FVector Stand = At;
        for (const FVector& Side : { FVector(0.0, -62.0, 0.0), FVector(0.0, 62.0, 0.0), FVector(-120.0, 0.0, 0.0), FVector(120.0, 0.0, 0.0) })
        {
            FVector P = At + Facing.RotateVector(Side); float Z = 0.f;
            if (!AKerbsideLiveCity::FindGround(GetWorld(), P + FVector(0.0, 0.0, 70.0), 170.f, Z)) continue;
            P.Z = Z;
            if (GetWorld()->OverlapBlockingTestByChannel(P + FVector(0.0, 0.0, Half + 8.0), FQuat::Identity, ECC_Pawn, FCollisionShape::MakeCapsule(24.f, Half - 4.f), Params)) continue;
            Stand = P; break;
        }
        Who->CarryTo(Stand, Yaw);
        Who->Carry(false);
    }
    if (bTell)
        if (AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld()); Play && Frame)
            Play->Act(TEXT("bike_off"), FString::Printf(TEXT("\"ue\":{\"x\":%.1f,\"y\":%.1f},\"yaw\":%.2f"), Frame->GetActorLocation().X, Frame->GetActorLocation().Y, Yaw));
    // It stands there; this one is put away when the city's own is drawn in its place.
    if (City) City->GiveBack(On);
    Drop();
    Left = Frame; LeftId = On; Frame = nullptr; Parts.Reset();
    if (Left) Left->SetActorRotation(FRotator(Pitch, Yaw, 0.f));
    On.Reset(); Rider.Reset(); Speed = 0.f;
}

FVector UKerbsideBike::HipsOver(float Stood) { return Saddle + FMath::Lerp(FVector(0.0, 0.0, 9.0), FVector(9.0, -5.0, 4.0), static_cast<double>(Stood)); }

void UKerbsideBike::HoldsOf(const FKerbsideWear& Wear, float Turned, float Stood, float Share, TFunctionRef<FVector(const FVector&)> ToBody, TArray<FKerbsideTouch, TInlineAllocator<4>>& Out)
{
    using M = FKerbsideMoves;
    Out.Reset();
    // (The moves' axes: left, up, ahead, in metres.)
    const FQuat Down(FVector(1, 0, 0), .3f);
    for (int32 S = 0; S < 2; ++S)
    {
        const bool bRight = S == 1; const double Side = bRight ? 1.0 : -1.0;
        FKerbsideTouch& Hand = Out.AddDefaulted_GetRef();
        // The palm, where the bar lies in it, on top of the grip; the fingers ahead over it and a little down.
        Hand.Limb = bRight ? M::RightHand : M::LeftHand; Hand.Tip = FVector(-.078 * Side, -.016, 0.0); Hand.Share = Share;
        Hand.Want = ToBody(FVector(Grip.X - .4, Grip.Y * Side, Grip.Z + GripHalf));
        Hand.Turn = Down * FQuat(FVector(0, 1, 0), static_cast<float>(UE_HALF_PI * Side));
        FKerbsideTouch& Ball = Out.AddDefaulted_GetRef();
        // The ball of the foot on the pedal, by where these toes begin and how high this ankle is.
        Ball.Limb = bRight ? M::RightFoot : M::LeftFoot; Ball.Share = Share;
        Ball.Tip = FVector(0.0, -Wear.Ankle, Wear.Offsets[Ball.Limb + 1].Z - .01);
        const FVector Pedal = PedalAt(bRight, Turned) + FVector(0.0, 0.0, PedalHalf);
        Ball.Want = ToBody(bRight ? Pedal : FMath::Lerp(Pedal, FVector(4.0, -27.0, 0.0), static_cast<double>(Stood)));
    }
}

void UKerbsideBike::LetGo(AKerbsideWalker* Who)
{
    UKerbsideGaitAnim* Gait = Who ? Cast<UKerbsideGaitAnim>(Who->GetMesh()->GetAnimInstance()) : nullptr;
    // (It fades from there, the hands where they were. Not where somebody else has the body by now: a blow, an officer.)
    if (Gait && Gait->Move && Gait->Move->Id == Seat) Gait->bLed = false;
}

void UKerbsideBike::Pose(AKerbsideWalker* Who, float Dt)
{
    USkeletalMeshComponent* Body = Who->GetMesh();
    UKerbsideGaitAnim* Gait = Body ? Cast<UKerbsideGaitAnim>(Body->GetAnimInstance()) : nullptr;
    if (!Gait) return;
    const float K = FMath::SmoothStep(0.f, 1.f, For / MountS);
    Foot = FMath::FInterpTo(Foot, FMath::Abs(Speed) < 25.f ? 1.f : 0.f, Dt, 7.f);
    const FKerbsideMoves* Book = Gait->CanWear() ? FKerbsideMoves::Get() : nullptr;
    if (const FKerbsideMove* Sits = Book ? Book->Find(Seat) : nullptr)
    {
        // A captured seat, and from there every limb brought to this bicycle the way a fist is brought to a chin (FKerbsideWear::Reach).
        // (The arms were too short for the seat as it was: the hands hung a hand's breadth over and behind the grips.)
        const FTransform Bike = Frame->GetActorTransform(), Was = Who->GetActorTransform();
        const float T = FMath::Fmod(For, FMath::Max(.1f, Sits->Seconds));
        if (Gait->Move != Sits) { Gait->Once(NAME_None); Gait->MixFor = .35f; }
        Gait->bLed = true; Gait->Limbs.Clear();
        Gait->SetMove(Sits, T, FMath::Max(K, Gait->MoveShare));
        FKerbsideTurns Sat_; Book->Sample(*Sits, T, Sat_);
        const FTransform Mesh = Body->GetRelativeTransform();
        const FVector Hip = Mesh.TransformPosition(Gait->Wear->HipsAt(*Book, Sat_)) * Was.GetScale3D();
        const FVector Over = Bike.TransformPosition(HipsOver(Foot)) - FRotator(0.f, Yaw, 0.f).RotateVector(Hip);
        const float Tall = Who->GetCapsuleComponent()->GetScaledCapsuleHalfHeight();
        Who->CarryTo(FMath::Lerp(From, Over, static_cast<double>(K)) - FVector(0.0, 0.0, Tall + 2.0), FMath::Lerp(Yaw + FMath::FindDeltaAngleDegrees(Yaw, static_cast<float>(Was.Rotator().Yaw)), Yaw, K), Speed);
        const FTransform Now = Body->GetComponentTransform();
        HoldsOf(*Gait->Wear, Pedalled, Foot, K, [&](const FVector& P) { return Gait->Wear->FromBody(Now.InverseTransformPosition(Bike.TransformPosition(P))); }, Gait->Holds);
        return;
    }
    static const FName Rides[] = { TEXT("Cycle"), TEXT("Drive"), TEXT("Sit") };
    if (Gait->DoingName.IsNone()) for (const FName& R : Rides) if (Gait->Has(R)) { Who->HoldAct(R); break; }
    const FTransform Is = Frame->GetActorTransform();
    // The hips over the saddle, whatever seat was captured: from where they are on the body now.
    FKerbsideLimbs::FBones Bones; Bones.Find(Body);
    const FTransform Was = Who->GetActorTransform();
    const FVector Hips = Bones.Hips.IsNone() ? FVector(0.0, 0.0, -40.0) : Was.InverseTransformPosition(Body->GetBoneLocation(Bones.Hips));
    const FVector Sat = Is.TransformPosition(Saddle + FVector(0.0, 0.0, 9.0)) - FRotator(0.f, Yaw, 0.f).RotateVector(Hips * Was.GetScale3D());
    const float Half = Who->GetCapsuleComponent()->GetScaledCapsuleHalfHeight();
    Who->CarryTo(FMath::Lerp(From, Sat, static_cast<double>(K)) - FVector(0.0, 0.0, Half + 2.0), FMath::Lerp(Yaw + FMath::FindDeltaAngleDegrees(Yaw, static_cast<float>(Was.Rotator().Yaw)), Yaw, K), Speed);
    Gait->Limbs.Clear();
    // Leant to the bars, the more so the harder it goes; at a stand one foot is on the street.
    Gait->Limbs.Lean = K * (.32f + .12f * FMath::Clamp(Speed / RoadCm, 0.f, 1.f));
    for (int32 S = 0; S < 2; ++S)
    {
        const bool bRight = S == 1; const double Side = bRight ? 1.0 : -1.0;
        Gait->Limbs.Want(Body, bRight ? FKerbsideLimbs::RightHand : FKerbsideLimbs::LeftHand, Is.TransformPosition(FVector(Grip.X - 5.0, Grip.Y * Side, Grip.Z + 5.0)), K);
        const bool bDown = !bRight && FMath::Abs(Speed) < 25.f;
        const FVector Sole = bDown ? FVector(-6.0, -30.0, 9.0) : PedalAt(bRight, Pedalled) + FVector(-7.0, 0.0, 9.0);
        Gait->Limbs.Want(Body, bRight ? FKerbsideLimbs::RightFoot : FKerbsideLimbs::LeftFoot, Is.TransformPosition(Sole), K);
    }
}

void UKerbsideBike::Initialize(FSubsystemCollectionBase& Collection)
{
    Super::Initialize(Collection);
    Each = FWorldDelegates::OnWorldPreActorTick.AddWeakLambda(this, [this](UWorld* W, ELevelTick, float Dt) { if (W == GetWorld() && W->IsGameWorld() && !W->IsPaused()) Step(Dt); });
}

void UKerbsideBike::Deinitialize()
{
    FWorldDelegates::OnWorldPreActorTick.Remove(Each);
    Super::Deinitialize();
}

void UKerbsideBike::Step(float DeltaTime)
{
    const UWorld* World = GetWorld();
    if (Left)
    {
        LeftFor += DeltaTime;
        FVector At; FRotator Facing; float Goes = 0.f;
        const AKerbsideLiveCity* City = CityOf(World);
        if (LeftFor > 3.f || (LeftFor > .1f && City && City->WhereIs(LeftId, At, Facing, Goes))) Drop();
    }
    if (On.IsEmpty()) return;
    AKerbsideWalker* Who = Rider.Get();
    // (Put somewhere else, or in somebody's hands: it stays where it was.)
    if (!Who || !Who->IsCarried() || !Frame) { GetOff(true); return; }
    const float Dt = FMath::Min(DeltaTime, .05f);
    For += Dt;
    if (For < MountS) { Pose(Who, Dt); return; }

    const APlayerController* PC = Cast<APlayerController>(Who->GetController());
    const AKerbsidePlay* Play = AKerbsidePlay::In(World);
    const FKerbsideFactors& Able = UKerbsideAble::Of(World);
    const FVector2D Keys = Who->KeysHeld();
    float Turn = static_cast<float>(Keys.Y);
    if (PC && !UKerbsideChoices::TakesArrows(World) && !(Play && Play->IsPhoneOut())) Turn += (PC->IsInputKeyDown(EKeys::Right) ? 1.f : 0.f) - (PC->IsInputKeyDown(EKeys::Left) ? 1.f : 0.f);
    float Go = FMath::Max(0.f, static_cast<float>(Keys.X)), Brake = FMath::Max(0.f, static_cast<float>(-Keys.X));
    const FVector At = Frame->GetActorLocation();
    const FVector2D Ahead(FRotator(0.f, Yaw, 0.f).Vector());
    // Off it when it has all but stopped.
    if (bWantsOff) { Go = 0.f; Brake = 1.f; if (FMath::Abs(Speed) < 60.f) { GetOff(true); return; } }
    // Short of the end of the map, and of ground that is still being read.
    const float Way = Speed < -5.f || (Speed < 5.f && Brake > 0.f) ? -1.f : 1.f, StopCm = 120.f + Speed * Speed / 900.f;
    bool bHeld = false;
    if (const TActorIterator<AKerbsideWorldEdge> Edge(World); Edge && Edge->Tiles.Num() && !Edge->Holds(FVector2D(At) + Ahead * Way * StopCm)) { bHeld = true; if (FMath::Abs(Speed) < 60.f && (Go > 0.f || Brake > 0.f)) Edge->Say(); }
    if (!bHeld && AKerbsideWalker::IsComingAhead(World, At, Ahead * Way, StopCm)) bHeld = true;
    if (bHeld) { Speed = FMath::Sign(Speed) * FMath::Max(0.f, FMath::Abs(Speed) - 600.f * Dt); }
    else Speed = NextSpeed(Speed, Go, Brake * Able.BikeBrake, (OnRoad(World, At) ? RoadCm : WalkCm * Able.Rough) * Able.Bike, Dt);

    Steer = FMath::FInterpTo(Steer, FMath::Clamp(Turn, -1.f, 1.f), Dt, 7.f);
    const float Rate = TurnRate(Speed) * Able.BikeTurn * Steer * (Speed < 0.f ? -1.f : 1.f);
    const float NewYaw = Yaw + FMath::RadiansToDegrees(Rate) * Dt;
    const FVector2D NewAhead(FRotator(0.f, NewYaw, 0.f).Vector());
    const FVector2D To = FVector2D(At) + NewAhead * Speed * Dt;
    // What it comes against: over a kerb's height at the rider, and at the front wheel (behind it, going back).
    FCollisionQueryParams Params(SCENE_QUERY_STAT(KerbsideBike), false, Who);
    FHitResult Hit; bool bStruck = false;
    const auto Struck = [&](const FVector& A, const FVector& B, const FCollisionShape& Shape) { return !A.Equals(B, .01) && World->SweepSingleByChannel(Hit, A, B, FQuat::Identity, ECC_Pawn, Shape, Params) && !Hit.bStartPenetrating; };
    bStruck = Struck(At + FVector(0.0, 0.0, 98.0), FVector(To, At.Z + 98.0), FCollisionShape::MakeCapsule(24.f, 60.f))
        || Struck(FVector(FVector2D(At) + Ahead * Way * 68.0, At.Z + 62.0), FVector(To + NewAhead * Way * 68.0, At.Z + 62.0), FCollisionShape::MakeSphere(22.f));
    FVector Next = At;
    float F = 0.f, B = 0.f;
    // On its two wheels; never off a height, nor up on to one it could not roll over.
    const auto Under = [&](const FVector2D& P, float& Z) { return AKerbsideLiveCity::FindGround(World, FVector(P, At.Z + 60.0), 150.f, Z) && FMath::Abs(Z - At.Z) < 55.f; };
    if (!bStruck && Under(To + NewAhead * 52.0, F) && Under(To - NewAhead * 52.0, B))
    {
        const float Lies = FMath::Clamp(FMath::RadiansToDegrees(FMath::Atan2(F - B, 104.f)), -24.f, 24.f);
        Pitch = FMath::FInterpTo(Pitch, Lies, Dt, 12.f);
        Next = FVector(To, AKerbsideLiveCity::OnWheels(static_cast<float>(At.Z), (F + B) * .5f, (F - B) / 104.f, Speed * Dt, Dt, 16.f));
        if (AController* C = Who->GetController()) C->SetControlRotation(C->GetControlRotation() + FRotator(0.f, NewYaw - Yaw, 0.f));   // (the look comes round with it)
        Yaw = FRotator::NormalizeAxis(NewYaw);
    }
    else Speed *= FMath::Abs(Speed) > 60.f ? .2f : 0.f;
    const float Went = static_cast<float>(FVector2D(Next - At) | FVector2D(FRotator(0.f, Yaw, 0.f).Vector()));
    Rolled += Went;
    if (Go > 0.f && Speed > 5.f) for (const FKerbsideWheel& W : Wheels) if (W.Radius > CrankRadius) { Pedalled = FMath::Fmod(Pedalled + Went / W.Radius, UE_TWO_PI); break; }
    Lean = FMath::FInterpTo(Lean, FMath::Clamp(FMath::RadiansToDegrees(FMath::Atan(Speed * Rate / 981.f)), -20.f, 20.f), Dt, 8.f);
    Frame->SetActorLocationAndRotation(Next, FRotator(Pitch, Yaw, Lean));
    for (int32 I = 0; I < Wheels.Num() && I < Parts.Num(); ++I)
        if (const FKerbsideWheel& W = Wheels[I]; W.Radius > 0.f && Parts[I])
            Parts[I]->SetRelativeTransform(AKerbsideLiveCity::WheelTurn(W, W.Radius > CrankRadius ? Pedalled : FMath::Fmod(Rolled / W.Radius, UE_TWO_PI), Steer * FMath::GetMappedRangeValueClamped(FVector2f(0.f, 500.f), FVector2f(.5f, .08f), FMath::Abs(Speed))) * Stands);
    Pose(Who, Dt);
}
