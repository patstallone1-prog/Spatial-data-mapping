#include "KerbsideSeat.h"

#include "Camera/CameraComponent.h"
#include "CollisionQueryParams.h"
#include "CollisionShape.h"
#include "Components/CapsuleComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/World.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GameFramework/Controller.h"
#include "KerbsideGaitAnim.h"
#include "KerbsideLiveCity.h"
#include "KerbsidePlay.h"
#include "KerbsideWorldActors.h"

namespace
{
    using M = FKerbsideMoves;
    using EPart = FKerbsideSeatWarp::EPart;
    // (tools/moves/sit.py has the same, tests/test_body_moves.py holds the two together.)
    constexpr float DROP = .0581f, SOLE = .022f, TOE = .13f, PALM = .068f, HAND_ON = .17f, HAND_OFF = .26f;
    constexpr float RUNG_DOWN0 = .45f, RUNG_DOWN1 = .1f, RUNG_SITS1 = .35f, RUNG_UPR1 = .25f, RUNG_UPL0 = .1f, RUNG_UPL1 = .4f;
    // (Where you stand before a seat is looked at this far ahead of the calves' place, and no wider: nearer or wider, every seat
    // stood in its own way, "Something is in the way", 1 January 2027.)
    constexpr double BodyCm = 15.0, AheadCm = 14.0, RoomCm = 14.0, PersonCm = 48.0, SeatedCm = 45.0;
    static_assert(RoomCm <= AheadCm && BodyCm <= AheadCm + 1.0, "a seat would be in its own way");

    float SeatSmooth(float A, float B, float X) { const float K = FMath::Clamp((X - A) / (B - A), 0.f, 1.f); return K * K * (3.f - 2.f * K); }
    /** A way in the moves' frame (to the left, ahead) from a body that faces ``Yaw``, in the world's. */
    FVector2D Turned(const FVector& V, float Yaw) { const double R = FMath::DegreesToRadians(Yaw); return FVector2D(FMath::Cos(R) * V.Z + FMath::Sin(R) * V.X, FMath::Sin(R) * V.Z - FMath::Cos(R) * V.X); }
    FVector2D Facing(float Yaw) { const double R = FMath::DegreesToRadians(Yaw); return FVector2D(FMath::Cos(R), FMath::Sin(R)); }
}

// ---- a captured move on this seat -------------------------------------------------------------------------

FKerbsideSeatWarp FKerbsideSeatWarp::For(const FKerbsideMoves& Book, const FKerbsideWear& Wear, const FKerbsideMove& Move, EPart Part, float High, float Under, float SoleM)
{
    FKerbsideSeatWarp W;
    // (The body is drawn standing on its soles, its own zero as much over the floor as they are thick: a seat is that much lower to it.)
    W.bOnSoles = SoleM > 0.f;
    W.Part = Part; W.High = High - SoleM; W.Under = FMath::Clamp(Under, UnderLeast, UnderMost); W.Seconds = Move.Seconds; W.bRung = High > RungFrom;
    FKerbsideTurns A, B; FVector PA[22], PB[22];
    Book.Sample(Move, 0.f, A); Book.Sample(Move, Move.bLoop ? 0.f : Move.Seconds, B);
    Wear.Places(Book, A, PA); Wear.Places(Book, B, PB);
    const bool bDown = Part == EPart::Down;
    const FVector* Stood = bDown ? PA : PB; const FVector* Sat = bDown ? PB : PA;
    W.HipsStood = static_cast<float>(Stood[0].Y); W.HipsSat = static_cast<float>(Sat[0].Y);
    const int32 Feet[2] = { M::LeftFoot, M::RightFoot };
    for (int32 S = 0; S < 2; ++S) { W.AnkleStood[S] = static_cast<float>(Stood[Feet[S]].Y); W.AnkleSat[S] = static_cast<float>(Sat[Feet[S]].Y); }
    return W;
}

void FKerbsideSeatWarp::Apply(const FKerbsideMoves& Book, const FKerbsideWear& Wear, FKerbsideTurns& Pose, float T) const
{
    if (!IsOn()) return;
    FVector P[22]; Wear.Places(Book, Pose, P);
    // (The library sets the hips by the length of the legs alone; whose thighs begin higher on them stood that much off the ground.)
    const double Own = -Wear.Offsets[M::LeftUpLeg].Y - DROP * Wear.Leg;
    const double Share = Part == EPart::Sits ? 1.0 : FMath::Clamp((HipsStood - P[0].Y) / FMath::Max(.01f, HipsStood - HipsSat), 0.0, 1.0);
    // (Sat is sat, whichever of the sat moves it is: no step from one into the next.)
    const double To = High + Under - ((Part == EPart::Sits ? P[0].Y : static_cast<double>(HipsSat)) + Own);
    // How much of each foot is up on the rung.
    float Up[2] = { 0.f, 0.f };
    if (bRung && Part == EPart::Down) Up[0] = SeatSmooth(Seconds - RUNG_DOWN0, Seconds - RUNG_DOWN1, T);
    else if (bRung && Part == EPart::Sits) { Up[0] = 1.f; Up[1] = SeatSmooth(0.f, RUNG_SITS1, Sat); }
    else if (bRung) { Up[0] = 1.f - SeatSmooth(RUNG_UPL0, RUNG_UPL1, T); Up[1] = 1.f - SeatSmooth(0.f, RUNG_UPR1, T); }
    const int32 Feet[2] = { M::LeftFoot, M::RightFoot }, Hands[2] = { M::LeftHand, M::RightHand };
    FVector Stands[2];
    for (int32 S = 0; S < 2; ++S)
    {
        const FVector& A = P[Feet[S]];
        // The soles on the floor: as far over it as they were lifted in the capture over where they stood, and no lower; on the ball of
        // the foot the heel is up, the ankle as much higher as the toes reach down.
        const double Floor = FMath::Lerp(static_cast<double>(AnkleStood[S]), static_cast<double>(AnkleSat[S]), Share);
        const double Rise = Part == EPart::Sits ? 0.0 : FMath::Max(0.0, A.Y - Floor), Toes = -Pose.Q[Feet[S]].RotateVector(FVector(0, 0, 1)).Y * TOE;
        const double Ground = Wear.Ankle + (bOnSoles ? 0.f : SOLE) + FMath::Max(Rise, Toes), Rung = Wear.Ankle + (bOnSoles ? 0.f : SOLE) + FMath::Max(To, static_cast<double>(RungLeast));
        Stands[S] = FVector(A.X, FMath::Lerp(Ground, Rung, static_cast<double>(Up[S])), A.Z);
    }
    // The hands that lie on a thigh.
    struct { int32 Thigh = M::LeftUpLeg; FVector Lies = FVector::ZeroVector; float On = 0.f; } Lie[2];
    for (int32 S = 0; S < 2; ++S)
    {
        const FVector Palm = P[Hands[S]] + Pose.Q[Hands[S]].RotateVector(FVector(S == 0 ? PALM : -PALM, 0, 0));
        double Near = 1e9;
        for (const int32 Thigh : { int32(M::LeftUpLeg), int32(M::RightUpLeg) })
            if (const double D = FMath::PointDistToSegment(Palm, P[Thigh], P[Thigh + 1]); D < Near) { Near = D; Lie[S].Thigh = Thigh; }
        Lie[S].Lies = Pose.Q[Lie[S].Thigh].UnrotateVector(Palm - P[Lie[S].Thigh]);
        Lie[S].On = 1.f - SeatSmooth(HAND_ON, HAND_OFF, static_cast<float>(Near));
    }
    Pose.Hips.Y += (Own + To * Share) / FMath::Max(.1f, Wear.Leg);
    for (int32 S = 0; S < 2; ++S) Wear.Reach(Book, Pose, Feet[S], FVector::ZeroVector, Stands[S], 1.f, 3.f);
    for (int32 S = 0; S < 2; ++S) if (Lie[S].On > .001f)
    {
        Wear.Places(Book, Pose, P);
        Wear.Reach(Book, Pose, Hands[S], FVector(S == 0 ? PALM : -PALM, 0, 0), P[Lie[S].Thigh] + Pose.Q[Lie[S].Thigh].RotateVector(Lie[S].Lies), Lie[S].On, .4f);
    }
}

// ---- pure ------------------------------------------------------------------------------------------------

FName FKerbsideSeating::MoveFor(const FKerbsideSeatPlace& Seat, EWay Way, EPart Part)
{
    static const FName Sofa(TEXT("sofa")), Bench(TEXT("bench")), Stool(TEXT("stool"));
    const TCHAR* End = Part == EPart::Down ? TEXT("Down") : Part == EPart::Sits ? TEXT("Sits") : TEXT("Up");
    // (Two ways on to an upright chair: the same chair always has the same.)
    const bool bSecond = (FMath::FloorToInt64(Seat.At.X / 7.0) + FMath::FloorToInt64(Seat.At.Y / 7.0)) & 1;
    const TCHAR* Kind = Way == EWay::Right ? TEXT("Right") : Way == EWay::Left ? TEXT("Left") : Seat.Kind == Sofa ? TEXT("Sofa") : Seat.Kind == Bench ? TEXT("Bench") : Seat.Kind == Stool ? TEXT("Stool") : bSecond ? TEXT("Chair2") : TEXT("Chair");
    return FName(*FString::Printf(TEXT("Seat%s%s"), Kind, End));
}

FKerbsideSeating::FStart FKerbsideSeating::StartFor(const FKerbsideMoves& Book, const FKerbsideMove& Down, const FKerbsideSeatPlace& Seat, double UnitCm)
{
    FKerbsideTurns Pose; FKerbsideWent Went;
    Book.Sample(Down, Down.Seconds, Pose, &Went);
    FStart Out;
    // (A turn of the move's is to the left; Unreal's yaw grows to the right.)
    Out.Yaw = FRotator::NormalizeAxis(Seat.Yaw + FMath::RadiansToDegrees(Went.Turn));
    Out.At = FVector2D(Seat.At) - (Turned(Went.At, Out.Yaw) + Turned(FVector(Pose.Hips.X, 0, Pose.Hips.Z), Seat.Yaw)) * UnitCm;
    return Out;
}

FKerbsideSeating::FStart FKerbsideSeating::EndFor(const FKerbsideMoves& Book, const FKerbsideMove& Up, const FKerbsideSeatPlace& Seat, double UnitCm)
{
    FKerbsideTurns Pose; FKerbsideWent Went;
    Book.Sample(Up, Up.Seconds, Pose, &Went);
    return { FVector2D(Seat.At) + Turned(Went.At, Seat.Yaw) * UnitCm, static_cast<float>(FRotator::NormalizeAxis(Seat.Yaw - FMath::RadiansToDegrees(Went.Turn))) };
}

TArray<FKerbsideSeating::EWay, TInlineAllocator<3>> FKerbsideSeating::WaysFor(bool bTable, EWay Came)
{
    const EWay Side = Came == EWay::Left ? EWay::Left : EWay::Right, Other = Side == EWay::Left ? EWay::Right : EWay::Left;
    if (bTable) return { Side, Other };
    if (Came != EWay::Front) return { Side, EWay::Front, Other };
    return { EWay::Front, Side, Other };
}

TArray<TArray<FVector2D, TInlineAllocator<3>>, TInlineAllocator<6>> FKerbsideSeating::RoundFor(const FKerbsideSeatPlace& Seat, const FVector2D& To)
{
    const FVector2D H(Seat.At), F = Facing(Seat.Yaw), R(-F.Y, F.X);
    const double Ahead = Seat.FrontCm + 32.0;
    TArray<TArray<FVector2D, TInlineAllocator<3>>, TInlineAllocator<6>> Out;
    Out.Add({ To });
    // (Round a bench or a sofa from behind, past its end: it is as long as three.)
    static const FName Sofa(TEXT("sofa")), Bench(TEXT("bench"));
    const bool bLong = Seat.Kind == Sofa || Seat.Kind == Bench;
    for (const double Aside : { 72.0, 125.0, 175.0 }) for (const double S : { 1.0, -1.0 })
    {
        if (Aside > 72.0 && !bLong) break;
        const FVector2D Side = H + R * S * Aside, Before = Side + F * Ahead, Behind = Side - F * 45.0;
        Out.Add({ Before, To });
        Out.Add({ Behind, Before, To });
        Out.Add({ Behind, To });
    }
    return Out;
}

// ---- who and what is in the way ----------------------------------------------------------------------------

bool FKerbsideSeating::IsClear(AKerbsideWalker* Me, const FVector2D& A, const FVector2D& B, float Radius) const
{
    FCollisionQueryParams Params(SCENE_QUERY_STAT(KerbsideSeat), false, Me);
    for (const TWeakObjectPtr<AActor>& F : Folk) if (F.IsValid()) Params.AddIgnoredActor(F.Get());
    const UWorld* World = Me->GetWorld();
    // The body over a low table, and the shins before it, which are thinner: between a sofa and its table there is room for legs and for
    // nothing else ("Something is in the way", with the table 44 cm off, 1 January 2027).
    for (const bool bShins : { false, true })
    {
        const FCollisionShape Shape = bShins ? FCollisionShape::MakeCapsule(Radius - 4.f, 13.f) : FCollisionShape::MakeCapsule(Radius, 52.f);
        const double Z = FloorZ + (bShins ? 38.0 : 103.0);
        if (A.Equals(B, .5))
        {
            if (World->OverlapBlockingTestByChannel(FVector(B, Z), FQuat::Identity, ECC_Pawn, Shape, Params)) return false;
            continue;
        }
        TArray<FHitResult> Hits;
        World->SweepMultiByChannel(Hits, FVector(A, Z), FVector(B, Z), FQuat::Identity, ECC_Pawn, Shape, Params);
        // (What they stand against already does not hold them: they walk away from it.)
        const FHitResult* In = Hits.FindByPredicate([](const FHitResult& H) { return H.bBlockingHit && !H.bStartPenetrating; });
#if !UE_BUILD_SHIPPING
        if (In) UE_LOG(LogTemp, Verbose, TEXT("Kerbside seat: from %.0f, %.0f to %.0f, %.0f: %s at %s"), A.X, A.Y, B.X, B.Y, *GetNameSafe(In->GetComponent()), *In->ImpactPoint.ToCompactString());
#endif
        if (In) return false;
    }
    return true;
}

FKerbsideSeating::EFound FKerbsideSeating::LookAt(AKerbsideWalker* Me, const FStart& To, bool bWalks)
{
    const AKerbsidePlay* Play = AKerbsidePlay::In(Me->GetWorld());
    const AKerbsideLiveCity* City = Play ? Play->City.Get() : nullptr;
    const FVector2D Feet = To.At + Facing(To.Yaw) * AheadCm, On(Seat.At), Here(Me->GetActorLocation());
    EFound Found = EFound::Free;
    Folk.Reset();
    if (City) for (const TPair<FString, FVector>& P : City->PeopleNear(FVector(Seat.At), 420.f))
    {
        if (FMath::Abs(P.Value.Z - FloorZ) > 150.0) continue;
        if (AActor* Body = City->BodyOf(P.Key)) Folk.Add(Body);
        const FVector2D Who(P.Value);
        const bool bOn = bWalks && FVector2D::Distance(Who, On) < SeatedCm, bFeet = FVector2D::Distance(Who, Feet) < PersonCm;
        if (!bOn && !bFeet) continue;
        if (City->CanStepAside(P.Key)) { Movers.Add(P.Key); if (Found == EFound::Free) Found = EFound::Person; }
        else return bOn ? EFound::Taken : EFound::Thing;
    }
    if (!IsClear(Me, Feet, Feet, static_cast<float>(RoomCm))) return EFound::Thing;
    if (Found != EFound::Free || !bWalks) return Found;
    // The small steps there: straight, or round a corner of the seat, whichever is shorter and free.
    double Best = 480.0;
    Path.Reset();
    for (const auto& Round : RoundFor(Seat, To.At))
    {
        double Long = 0.0; FVector2D Was = Here; bool bFree = true;
        for (const FVector2D& P : Round) Long += FVector2D::Distance(Was, P), Was = P;
        if (Long >= Best) continue;
        Was = Here;
        // (The last of them to where the body is free to stand, which was looked at: the place itself is with the calves at the seat's
        // edge. Looked for there, a sofa was in the way of itself: "You cannot get to that seat", 1 January 2027.)
        for (int32 I = 0; I < Round.Num() && bFree; ++I)
        {
            const FVector2D P = I + 1 < Round.Num() ? Round[I] : Feet;
            bFree = IsClear(Me, Was, P, static_cast<float>(BodyCm)); Was = P;
        }
        if (bFree) { Best = Long; Path.Reset(); Path.Append(Round); }
    }
    return Path.IsEmpty() ? EFound::Reach : EFound::Free;
}

bool FKerbsideSeating::RoomFor(const FString& Person, FVector2D& Middle, float& Room) const
{
    if (Now == EStep::None || Now == EStep::Sits || Movers.IsEmpty() || !Movers.Contains(Person)) return false;
    Middle = (FVector2D(Seat.At) + Start.At) * .5; Room = 95.f;
    return true;
}

void FKerbsideSeating::Refuse(AKerbsideWalker* Me, const TCHAR* Because)
{
    UE_LOG(LogTemp, Display, TEXT("Kerbside seat: not sat down (%s), from %.0f, %.0f on to %.0f, %.0f"), Because, At.X, At.Y, Seat.At.X, Seat.At.Y);
    Why = Because; Drop(Me);
}

// ---- sitting down ------------------------------------------------------------------------------------------

bool FKerbsideSeating::Sit(AKerbsideWalker* Me, const FKerbsideSeatPlace& Where)
{
    UKerbsideGaitAnim* Gait = Cast<UKerbsideGaitAnim>(Me->GetMesh()->GetAnimInstance());
    const FKerbsideMoves* Book = FKerbsideMoves::Get();
    if (!Gait || !Book || !Gait->CanWear() || !Book->Find(MoveFor(Where, EWay::Front, EPart::Down)) || !Book->Find(TEXT("SeatRightDown"))) return false;
    if (Now != EStep::None) Drop(Me);
    Seat = Where; Now = EStep::Asks; Why.Reset(); Movers.Reset(); Path.Reset(); Move = Extra = nullptr; Warp = FKerbsideSeatWarp();
    For = Waited = 0.f; Since = 1.f; bKeysUp = bUp = bReady = false; EyesGo = EyesAhead = 0.f;
    Eyes = static_cast<float>(Me->Camera->GetRelativeLocation().Z);
    Unit = Gait->Wear->Leg * Me->GetMesh()->GetComponentScale().Z * 100.f;
    Under = Book->UnderOf(Me->GetMesh()->GetSkeletalMeshAsset());
    At = FVector2D(Me->GetActorLocation()); Yaw = static_cast<float>(Me->GetActorRotation().Yaw);
    FloorZ = static_cast<float>(Me->GetActorLocation().Z) - Me->GetCapsuleComponent()->GetScaledCapsuleHalfHeight() - 2.f;
    // (The side you come from, if it is to be from a side.)
    const FVector2D F = Facing(Seat.Yaw), D = At - FVector2D(Seat.At);
    Way = Seat.bTable ? ((D | FVector2D(-F.Y, F.X)) >= 0.0 ? EWay::Right : EWay::Left) : EWay::Front;
    return true;
}

void FKerbsideSeating::Choose(AKerbsideWalker* Me, float Dt)
{
    Waited += Dt;
    if ((Since += Dt) < .15f) return;
    Since = 0.f;
    const FKerbsideMoves* Book = FKerbsideMoves::Get();
    Movers.Reset();
    EFound Worst = EFound::Free; bool bWait = false;
    for (const EWay W : WaysFor(Seat.bTable, Way))
    {
        const FKerbsideMove* Down = Book->Find(MoveFor(Seat, W, EPart::Down));
        if (!Down) continue;
        const FStart To = StartFor(*Book, *Down, Seat, Unit);
        const EFound Found = LookAt(Me, To, true);
        if (Found == EFound::Free) { Way = W; Start = To; From = At; Now = EStep::Comes; For = 0.f; return; }
        if (Found == EFound::Taken && !Seat.bMust) { Refuse(Me, TEXT("taken")); return; }
        if (Found == EFound::Person) { bWait = true; Start = To; }
        if (Worst == EFound::Free || Found == EFound::Person) Worst = Found;
    }
    if (bWait && Waited < WaitsS) return;
    if (const FKerbsideMove* Down = Seat.bMust ? Book->Find(MoveFor(Seat, Way, EPart::Down)) : nullptr)
    {
        Start = StartFor(*Book, *Down, Seat, Unit); Path.Reset(); Path.Add(Start.At); From = At; Now = EStep::Comes; For = 0.f;
        return;
    }
    Refuse(Me, Worst == EFound::Person ? TEXT("person") : Worst == EFound::Reach ? TEXT("reach") : TEXT("thing"));
}

void FKerbsideSeating::Begin(AKerbsideWalker* Me, UKerbsideGaitAnim* Gait, EPart Part, float MixFor)
{
    const FKerbsideMoves* Book = FKerbsideMoves::Get();
    Move = Book->Find(MoveFor(Seat, Way, Part)); Extra = nullptr;
    if (!Move) { Drop(Me); return; }
    For = 0.f;
    const float Scale = FMath::Max(.1f, static_cast<float>(Me->GetMesh()->GetComponentScale().Z));
    Warp = FKerbsideSeatWarp::For(*Book, *Gait->Wear, *Move, Part, Seat.HighCm / 100.f / Scale, Under, AKerbsideWalker::SoleCm(Me->GetMesh()->GetSkeletalMeshAsset()) / 100.f);
    if (Part == EPart::Down)
    {
        FKerbsideTurns Pose; FVector P[22];
        Book->Sample(*Move, 0.f, Pose); Warp.Apply(*Book, *Gait->Wear, Pose, 0.f); Gait->Wear->Places(*Book, Pose, P);
        HeadStood = static_cast<float>(P[M::Head].Y); HeadAhead = static_cast<float>(P[M::Head].Z);
    }
    Gait->bLed = true;
    Gait->Once(NAME_None); Gait->Held = nullptr;
    if (Gait->Move == Move) Gait->Move = nullptr;
    Gait->MixFor = MixFor;
    Gait->Seat = Warp;
    Gait->SetMove(Move, 0.f, Part == EPart::Down ? FMath::Max(.05f, Gait->MoveShare) : 1.f);
}

void FKerbsideSeating::Put(AKerbsideWalker* Me, const FVector2D& To, float Yaw_, float Dt)
{
    const float By = FMath::FindDeltaAngleDegrees(Yaw, Yaw_);
    At = To; Yaw = FRotator::NormalizeAxis(Yaw_);
    Me->SetActorLocation(FVector(At, FloorZ + Me->GetCapsuleComponent()->GetScaledCapsuleHalfHeight() + 2.0), false, nullptr, ETeleportType::TeleportPhysics);
    Me->FaceNow(Yaw);
    // (Through your eyes you turn with the body, and come to look the way the seat does.)
    if (AController* Looks = Me->GetController(); Looks && Me->IsFirstPerson() && Now != EStep::Sits)
    {
        FRotator View = Looks->GetControlRotation();
        View.Yaw += By + FMath::FindDeltaAngleDegrees(static_cast<float>(View.Yaw) + By, Yaw) * FMath::Min(1.f, Dt * 3.f);
        View.Pitch = FMath::FInterpTo(FRotator::NormalizeAxis(View.Pitch), -6.f, Dt, 3.f);
        Looks->SetControlRotation(View);
    }
}

void FKerbsideSeating::See(AKerbsideWalker* Me, UKerbsideGaitAnim* Gait, float Dt)
{
    // The eyes go where the head goes.
    float Down = 0.f, Ahead = 0.f;
    if (Move && Gait->Move)
    {
        const FKerbsideMoves* Book = FKerbsideMoves::Get();
        FKerbsideTurns Pose; FVector P[22];
        Book->Sample(*Gait->Move, Gait->MoveTime, Pose); Gait->Seat.Apply(*Book, *Gait->Wear, Pose, Gait->MoveTime); Gait->Wear->Places(*Book, Pose, P);
        const float Cm = static_cast<float>(Me->GetMesh()->GetComponentScale().Z) * 100.f * Gait->MoveShare;
        Down = (HeadStood - static_cast<float>(P[M::Head].Y)) * Cm; Ahead = FMath::Clamp((static_cast<float>(P[M::Head].Z) - HeadAhead) * .6f * Cm, -10.f, 24.f);
    }
    EyesGo = FMath::FInterpTo(EyesGo, Down, Dt, 14.f); EyesAhead = FMath::FInterpTo(EyesAhead, Ahead, Dt, 14.f);
    Me->Camera->SetRelativeLocation(FVector(EyesAhead, 0.0, Eyes - EyesGo));
}

bool FKerbsideSeating::Step(AKerbsideWalker* Me, float Dt, bool bKeys)
{
    UKerbsideGaitAnim* Gait = Cast<UKerbsideGaitAnim>(Me->GetMesh()->GetAnimInstance());
    const FKerbsideMoves* Book = FKerbsideMoves::Get();
    if (Now == EStep::None || !Gait || !Book || !Gait->CanWear()) { Drop(Me); return false; }
    // (The key you walked up with is no wish to get up.)
    if (!bKeys) bKeysUp = true;
    const bool bWish = bKeys && bKeysUp;
    // On the last steps they come to stand as the captured way down begins: it came in over a stride half done, and both feet slid
    // 45 cm in a tenth of a second (1 January 2027).
    const auto Ready = [&](double Left, float Off)
    {
        const float Want = FMath::Min(1.f - static_cast<float>(Left) / ReadyCm, 1.f - FMath::Abs(Off) / 60.f);
        if (Want <= 0.f) return;
        if (!bReady) { const float Was = For; Begin(Me, Gait, EPart::Down, .16f); if (Now == EStep::None) return; For = Was; bReady = true; }
        Gait->MoveTime = 0.f;
        Gait->MoveShare = FMath::Max(Gait->MoveShare, FMath::Min(Gait->MoveShare + Dt * 5.f, SeatSmooth(0.f, 1.f, Want)));
    };
    Gait->Speed = Gait->Turning = 0.f;
    For += Dt;
    if (Now == EStep::Asks || Now == EStep::Comes || Now == EStep::Turns)
    {
        if (bWish || bUp) { Drop(Me); return false; }
        if (Now == EStep::Asks) Choose(Me, Dt);
        if (Now == EStep::None) return false;
    }
    if (Now == EStep::Comes)
    {
        if (!bReady && Move && Gait->Move == Move) Gait->MoveShare = FMath::Max(0.f, Gait->MoveShare - Dt * 5.f);
        // Each on their own feet, at a walk; the last of it turned to where it is sat down from.
        double Left = 0.0; FVector2D Was = At;
        for (const FVector2D& P : Path) Left += FVector2D::Distance(Was, P), Was = P;
        // (Turned toward it first: nobody walks sideways or backward to a chair they could turn to.)
        const float Away = Left > 50.0 && !Path.IsEmpty() ? FMath::Abs(FMath::FindDeltaAngleDegrees(Yaw, static_cast<float>(FMath::RadiansToDegrees(FMath::Atan2(Path[0].Y - At.Y, Path[0].X - At.X))))) : 0.f;
        double Go = FMath::Min<double>(StepCm, 60.0 + Left * 2.5) * FMath::Min(1.f, For * 6.f) * (1.f - .8f * SeatSmooth(35.f, 110.f, Away)) * Dt;
        FVector2D To = At; const double Gone = Go;
        while (!Path.IsEmpty() && Go > 0.0)
        {
            const double D = FVector2D::Distance(To, Path[0]);
            if (D <= Go) { To = Path[0]; Go -= D; Path.RemoveAt(0); } else { To += (Path[0] - To) / D * Go; Go = 0.0; }
        }
        const FVector2D By = To - At;
        const float Want = Left > 50.0 && By.Size() > .01 ? static_cast<float>(FMath::RadiansToDegrees(FMath::Atan2(By.Y, By.X))) : Start.Yaw;
        const float Turn = FMath::Clamp(FMath::FindDeltaAngleDegrees(Yaw, Want), -330.f * Dt, 330.f * Dt);
        if (float Z = 0.f; AKerbsideLiveCity::FindGround(Me->GetWorld(), FVector(To, FloorZ + 60.0), 160.f, Z) && FMath::Abs(Z - FloorZ) < 30.f) FloorZ = FMath::FInterpTo(FloorZ, Z, Dt, 14.f);
        Put(Me, To, Yaw + Turn, Dt);
        Gait->Speed = Dt > 0.f ? static_cast<float>(FMath::Min(Gone, By.Size())) / Dt : 0.f; Gait->Turning = Dt > 0.f ? Turn / Dt : 0.f;
        Ready(FMath::Max(0.0, Left - Gone), FMath::FindDeltaAngleDegrees(Yaw, Start.Yaw));
        if (Now == EStep::None) return false;
        if (Path.IsEmpty()) { Now = EStep::Turns; For = 0.f; }
    }
    else if (Now == EStep::Turns)
    {
        const float Off = FMath::FindDeltaAngleDegrees(Yaw, Start.Yaw), Turn = FMath::Clamp(Off, -300.f * Dt, 300.f * Dt);
        Put(Me, At, Yaw + Turn, Dt);
        Gait->Turning = Dt > 0.f ? Turn / Dt : 0.f;
        Ready(0.0, Off - Turn);
        if (Now == EStep::None) return false;
        // (Somebody came in between meanwhile: asked again.)
        if (FMath::Abs(Off - Turn) < 2.f && Gait->MoveShare > .9f)
        {
            const EFound Found = LookAt(Me, Start, true);
            if (Seat.bMust || Found == EFound::Free || Found == EFound::Reach) { Now = EStep::Down; For = 0.f; }
            else if (Found == EFound::Taken) Refuse(Me, TEXT("taken"));
            else { Now = EStep::Asks; bReady = false; Waited = FMath::Max(Waited, WaitsS * .4f); }
        }
    }
    else if (Now == EStep::Down || Now == EStep::Up)
    {
        const float T = FMath::Min(For, Move->Seconds);
        FKerbsideTurns Pose; FKerbsideWent Went;
        Book->Sample(*Move, T, Pose, &Went);
        const FVector2D Base = Now == EStep::Down ? Start.At : FVector2D(Seat.At);
        const float Faces = Now == EStep::Down ? Start.Yaw : Seat.Yaw;
        Put(Me, Base + Turned(Went.At, Faces) * Unit, Faces - FMath::RadiansToDegrees(Went.Turn), Dt);
        Gait->MoveTime = T; Gait->MoveShare = FMath::Min(1.f, Gait->MoveShare + Dt * 7.f);
        if (T >= Move->Seconds - .001f)
        {
            if (Now == EStep::Down) { Now = EStep::Sits; From = At; Movers.Reset(); Begin(Me, Gait, EPart::Sits, .3f); }
            else
            {
                // A step clear of the seat, if there is room for one.
                Now = EStep::Clears; For = 0.f; From = At;
                const FVector2D F = Facing(Yaw);
                const double Out = (At - FVector2D(Seat.At)) | F, Need = (Way == EWay::Front ? Seat.FrontCm : 31.0) + Me->GetCapsuleComponent()->GetScaledCapsuleRadius() + 6.0 - Out;
                Clear = At + F * FMath::Clamp(Need, 0.0, 45.0);
                if (Need < 2.0 || !IsClear(Me, At + F * AheadCm, Clear + F * 8.0, static_cast<float>(BodyCm))) Clear = At;
            }
        }
    }
    else if (Now == EStep::Sits)
    {
        // (The hips over the seat's own middle: what was left of that in the pose they came down in goes as the one runs into the other.)
        Put(Me, FMath::Lerp(From, FVector2D(Seat.At), static_cast<double>(SeatSmooth(0.f, .3f, For))), Seat.Yaw, Dt);
        Gait->MoveShare = 1.f; Gait->MoveTime += Dt;
        Gait->Seat.Sat = For;
        if (Extra && Gait->MoveTime > Extra->Seconds - .3f)
        {
            // (Eaten: sat as before.)
            const float Sat = For; Begin(Me, Gait, EPart::Sits, .3f);
            if (Now == EStep::None) return false;
            For = Sat; Gait->Seat.Sat = Sat;
        }
        if ((bWish && For > .3f) || bUp) { Now = EStep::AsksUp; Waited = 0.f; Since = 1.f; }
    }
    else if (Now == EStep::AsksUp) { Gait->MoveTime += Dt; Rise(Me, Dt); }
    else if (Now == EStep::Clears)
    {
        const double Long = FVector2D::Distance(From, Clear), Takes = FMath::Max(.12, Long / 120.0), K = FMath::Min(1.0, For / Takes);
        const FVector2D To = FMath::Lerp(From, Clear, K);
        Gait->Speed = Dt > 0.f ? static_cast<float>((To - At).Size()) / Dt : 0.f;
        Gait->MoveShare = FMath::Max(0.f, 1.f - static_cast<float>(K)); 
        Put(Me, To, Yaw, Dt);
        if (K >= 1.0) { Drop(Me); return false; }
    }
    if (Now == EStep::None) return false;
    See(Me, Gait, Dt);
    return true;
}

// ---- getting up ----------------------------------------------------------------------------------------------

void FKerbsideSeating::GetUp() { if (Now != EStep::None) bUp = true; }

void FKerbsideSeating::Rise(AKerbsideWalker* Me, float Dt)
{
    Waited += Dt;
    if ((Since += Dt) < .15f) return;
    Since = 0.f;
    const FKerbsideMoves* Book = FKerbsideMoves::Get();
    UKerbsideGaitAnim* Gait = Cast<UKerbsideGaitAnim>(Me->GetMesh()->GetAnimInstance());
    const auto Ways = WaysFor(Seat.bTable, Way);
    Movers.Reset();
    bool bWait = false;
    for (const EWay W : Ways)
    {
        const FKerbsideMove* Up = Book->Find(MoveFor(Seat, W, EPart::Up));
        if (!Up) continue;
        const FStart To = EndFor(*Book, *Up, Seat, Unit);
        const EFound Found = LookAt(Me, To, false);
        if (Found == EFound::Free) { Way = W; Now = EStep::Up; Begin(Me, Gait, EPart::Up, .2f); return; }
        if (Found == EFound::Person) { bWait = true; Start = To; }
    }
    if (bWait && Waited < WaitsUpS) return;
    // (No side is free: nobody is kept in a chair for it. Up the way they came.)
    Now = EStep::Up; Way = Ways[0]; Begin(Me, Gait, EPart::Up, .2f);
}

bool FKerbsideSeating::Does(AKerbsideWalker* Me, FName Act)
{
    UKerbsideGaitAnim* Gait = Cast<UKerbsideGaitAnim>(Me->GetMesh()->GetAnimInstance());
    const FKerbsideMoves* Book = FKerbsideMoves::Get();
    static const FName Eats(TEXT("eat")), StandEat(TEXT("EatStand")), StandDrink(TEXT("DrinkStand"));
    const FKerbsideMove* With = Book ? Book->Find(Act == StandEat ? FName(TEXT("SitEat")) : Act == StandDrink ? FName(TEXT("SitDrink")) : Act) : nullptr;
    if (!Gait || !With || With->Group != Eats || Now == EStep::None) return false;
    // (On the way down or up: not now, and nothing else takes the body for it either.)
    if (Now != EStep::Sits) return true;
    const float Scale = FMath::Max(.1f, static_cast<float>(Me->GetMesh()->GetComponentScale().Z));
    Extra = With;
    Gait->Seat = FKerbsideSeatWarp::For(*Book, *Gait->Wear, *With, EPart::Sits, Seat.HighCm / 100.f / Scale, Under, AKerbsideWalker::SoleCm(Me->GetMesh()->GetSkeletalMeshAsset()) / 100.f);
    Gait->Seat.Sat = For;
    if (Gait->Move == With) Gait->Move = nullptr;
    Gait->MixFor = .25f; Gait->SetMove(With, 0.f, 1.f);
    return true;
}

void FKerbsideSeating::Drop(AKerbsideWalker* Me)
{
    if (Now == EStep::None) return;
    // (Out of the seat at once: where the way down to it began, which was free.)
    const bool bOn = Now == EStep::Down || Now == EStep::Sits || Now == EStep::AsksUp || (Now == EStep::Up && Move && For < Move->Seconds * .7f);
    if (bOn) { Now = EStep::Comes; Put(Me, Start.At, Yaw, 0.f); }
    Now = EStep::None; Movers.Reset(); Folk.Reset(); Path.Reset(); bUp = false; Extra = nullptr;
    Me->Camera->SetRelativeLocation(FVector(0.0, 0.0, Eyes));
    if (UKerbsideGaitAnim* Gait = Cast<UKerbsideGaitAnim>(Me->GetMesh()->GetAnimInstance()))
    {
        if (Move) { Gait->bLed = false; Gait->MoveShare = bOn ? 0.f : FMath::Min(Gait->MoveShare, .9f); }
        Gait->Seat = FKerbsideSeatWarp();
    }
    Move = nullptr;
}
