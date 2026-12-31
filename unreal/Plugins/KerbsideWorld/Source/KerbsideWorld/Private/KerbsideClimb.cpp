#include "KerbsideClimb.h"

#include "Components/CapsuleComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/Character.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GameFramework/PlayerController.h"
#include "KerbsideGaitAnim.h"
#include "KerbsideGlass.h"
#include "KerbsidePlay.h"
#include "KerbsideWork.h"
#include "KerbsideWorldActors.h"

namespace
{
    //: How long each part takes (s): up to it, up a metre of it, a leg over, down a metre of it; and how near its face the body's middle is (cm).
    constexpr float ReachS = .28f, PerMetreS = .52f, OverS = .62f, DownS = .42f, VaultS = 1.1f, Off = 31.f, FallCm = 981.f;
    //: The capsule looked with: a little less than the walker's own, so that what it stands against does not stop it.
    constexpr float Wide = 21.f, Half = 84.f;

    //: The first of these the body has.
    FName First(UKerbsideGaitAnim* Gait, std::initializer_list<const TCHAR*> Names)
    {
        for (const TCHAR* N : Names) if (const FName Name(N); Gait->Has(Name)) return Name;
        return NAME_None;
    }
    float Ease(float K) { K = FMath::Clamp(K, 0.f, 1.f); return K * K * (3.f - 2.f * K); }
    float UpS(const FKerbsideLedge& L) { return FMath::Max(.35f, L.Rise / 100.f * PerMetreS); }
    //: Down the far side the hands stay on the top as far as they reach; what is left is dropped.
    float HungFeet(const FKerbsideLedge& L) { return FMath::Max(L.Beyond.Z, L.bWire ? L.Beyond.Z : L.Edge.Z - UKerbsideClimb::HangCm); }
    float LowerS(const FKerbsideLedge& L) { return FMath::Max(.3f, static_cast<float>(L.Edge.Z - HungFeet(L)) / 100.f * DownS); }
}

bool UKerbsideClimb::IsUp(const UWorld* World)
{
    const UKerbsideClimb* C = World ? World->GetSubsystem<UKerbsideClimb>() : nullptr;
    return C && C->How != EKerbsideClimb::None;
}
TStatId UKerbsideClimb::GetStatId() const { RETURN_QUICK_DECLARE_CYCLE_STAT(UKerbsideClimb, STATGROUP_Tickables); }

// ---- what is there ----------------------------------------------------------------------------------

bool UKerbsideClimb::Look(const AKerbsideWalker* Who, float ReachCm, FKerbsideLedge& Out)
{
    if (!Who) return false;
    const FVector Feet = Who->GetActorLocation() - FVector(0.0, 0.0, Who->GetCapsuleComponent()->GetScaledCapsuleHalfHeight() + 2.0);
    const FVector2D Goes(Who->GetVelocity()), Ahead = Goes.Size() > 60.0 ? Goes.GetSafeNormal() : FVector2D(Who->GetActorForwardVector()).GetSafeNormal();
    return LookFrom(Who, Feet, Ahead, ReachCm, Out);
}

bool UKerbsideClimb::LookFrom(const AKerbsideWalker* Who, const FVector& Feet, const FVector2D& Ahead, float ReachCm, FKerbsideLedge& Out)
{
    const UWorld* World = Who ? Who->GetWorld() : nullptr;
    if (!World) return false;
    FCollisionQueryParams Params(SCENE_QUERY_STAT(KerbsideClimb), false, Who);
    // Only what stands still: nobody climbs somebody.
    const auto Sweep = [&](FHitResult& Hit, const FVector& From, const FVector& To, const FCollisionShape& Shape)
    {
        FCollisionQueryParams Now = Params;
        for (int32 Tries = 0; Tries < 4; ++Tries)
        {
            if (!World->SweepSingleByChannel(Hit, From, To, FQuat::Identity, ECC_Pawn, Shape, Now)) return false;
            if (!Hit.GetActor() || !Hit.GetActor()->IsA<APawn>()) return true;
            Now.AddIgnoredActor(Hit.GetActor());
        }
        return false;
    };
    const auto Free = [&](const FVector& Middle) { FHitResult Hit; return !Sweep(Hit, Middle, Middle + FVector(0.0, 0.0, .5), FCollisionShape::MakeCapsule(Wide, Half)); };

    // Its face: the nearest upright thing on the way, at the shins to the chest, a little to either side as well (a gap between two pales).
    FHitResult Face; double Near = UE_BIG_NUMBER;
    for (const float Turn : { 0.f, 13.f, -13.f, 26.f, -26.f })
    {
        const FVector Way(Ahead.GetRotated(Turn), 0.0);
        for (const float Up : { 26.f, 50.f, 78.f, 108.f, 140.f })
        {
            FHitResult Hit;
            const FVector From = Feet + FVector(0.0, 0.0, Up);
            if (!Sweep(Hit, From, From + Way * (ReachCm + 24.f), FCollisionShape::MakeSphere(5.f)) || Hit.bStartPenetrating) continue;
            if (FMath::Abs(Hit.ImpactNormal.Z) > .6 || FVector2D(Hit.ImpactNormal).GetSafeNormal().Dot(Ahead) > -.4) continue;
            if (const double D = Hit.Distance + FMath::Abs(Turn) * .8; D < Near) { Near = D; Face = Hit; }
        }
        if (Near < UE_BIG_NUMBER && Turn == 0.f) break;
    }
    if (Near >= UE_BIG_NUMBER) return false;
    static const FName Leaves(TEXT("kerbside.traversal:pass_through"));
    if (const AActor* Of = Face.GetActor(); Of && Of->ActorHasTag(Leaves)) return false;

    Out = FKerbsideLedge();
    Out.Feet = Feet; Out.Of = Face.GetActor();
    Out.Out = FVector2D(Face.ImpactNormal).GetSafeNormal();
    if (const AActor* Of = Face.GetActor()) for (const FName& Tag : Of->Tags) if (const FString Name = Tag.ToString(); Name.StartsWith(TEXT("kerbside.archetype:")) && (Name.Contains(TEXT("chainlink")) || Name.Contains(TEXT("fence_net")))) Out.bWire = true;
    // (The way its face runs, by where it is a hand to either side: a pale's own corner points anywhere.)
    {
        const FVector2D Side(-Ahead.Y, Ahead.X); FVector2D Two[2]; bool bBoth = true;
        for (int32 S = 0; S < 2 && bBoth; ++S)
        {
            FHitResult Hit; const FVector From = FVector(FVector2D(Feet) + Side * (S ? 18.0 : -18.0), Face.ImpactPoint.Z);
            bBoth = Sweep(Hit, From, From + FVector(Ahead, 0.0) * (ReachCm + 60.f), FCollisionShape::MakeSphere(7.f)) && !Hit.bStartPenetrating;
            Two[S] = FVector2D(Hit.ImpactPoint);
        }
        if (bBoth && FVector2D::Distance(Two[0], Two[1]) > 14.0 && FMath::Abs((Two[1] - Two[0]) | Ahead) < 34.0)
        {
            const FVector2D Runs = (Two[1] - Two[0]).GetSafeNormal(); FVector2D N(-Runs.Y, Runs.X);
            Out.Out = (N | Ahead) > 0.0 ? -N : N;
        }
    }
    const FVector In(-Out.Out, 0.0);
    const float Most = Highest(Out.bWire);

    // Its top: let down on to it from over the highest that can be climbed, just past the face.
    float Top = -UE_BIG_NUMBER; FVector2D On(Face.ImpactPoint);
    for (const float Past : { 2.f, 6.f, 11.f })
    {
        const FVector P = FVector(FVector2D(Face.ImpactPoint), 0.0) + In * Past;
        FHitResult Hit;
        if (!Sweep(Hit, FVector(P.X, P.Y, Feet.Z + Most + 24.0), FVector(P.X, P.Y, Feet.Z + 16.0), FCollisionShape::MakeSphere(4.f))) continue;
        if (Hit.bStartPenetrating) return false;                  // (higher than that)
        if (Hit.ImpactPoint.Z > Top) Top = Hit.ImpactPoint.Z;
    }
    Out.Rise = Top - Feet.Z;
    if (Out.Rise < LeastCm || Out.Rise > Most) return false;
    Out.Edge = FVector(On, Top);

    // Nothing over you on the way up, nor over it on the way across (a wall's window sill is no top: the wall goes on).
    const FVector Stand = FVector(On, 0.0) - In * Off;
    FHitResult Hit;
    if (Sweep(Hit, FVector(Stand.X, Stand.Y, Feet.Z + 60.0), FVector(Stand.X, Stand.Y, Top + 60.0), FCollisionShape::MakeSphere(17.f))) return false;
    // (A post's cap stands a hand over the rail, and is no wall.)
    if (Sweep(Hit, FVector(Stand.X, Stand.Y, Top + 36.0), FVector(FVector2D(FVector(On, 0.0) + In * 34.0), Top + 36.0), FCollisionShape::MakeSphere(16.f))) return false;

    // How thick it is there, looked for from above; and room to stand on it.
    Out.Thick = 4.f;
    for (float Past = 8.f; Past <= 150.f; Past += 7.f)
    {
        const FVector P = FVector(On, 0.0) + In * Past;
        if (!Sweep(Hit, FVector(P.X, P.Y, Top + 22.0), FVector(P.X, P.Y, Top - 16.0), FCollisionShape::MakeSphere(3.f)) || Hit.ImpactNormal.Z < .6) break;
        Out.Thick = Past + 3.f;
    }
    if (Out.Thick >= StandCm)
    {
        const FVector P = FVector(On, 0.0) + In * FMath::Clamp(Out.Thick * .5f, 11.f, 30.f);
        // (On its own height there: a car's bonnet is no table.)
        if (Sweep(Hit, FVector(P.X, P.Y, Top + 30.0), FVector(P.X, P.Y, Top - 20.0), FCollisionShape::MakeSphere(6.f)) && !Hit.bStartPenetrating && Free(FVector(P.X, P.Y, Hit.ImpactPoint.Z + Half + 6.0)))
        {
            Out.bOnTop = true; Out.Top = FVector(P.X, P.Y, Hit.ImpactPoint.Z);
        }
    }

    // And past it: ground to stand on, with room for you, that is not off the end of the map.
    const TActorIterator<AKerbsideWorldEdge> Edge(World);
    for (const float More : { Off, Off + 14.f, Off + 30.f })
    {
        const FVector P = FVector(On, 0.0) + In * (Out.Thick + More);
        if (Edge && Edge->Tiles.Num() && !Edge->Holds(FVector2D(P))) break;
        if (Sweep(Hit, FVector(P.X, P.Y, Top + 30.0), FVector(P.X, P.Y, Top + 28.0), FCollisionShape::MakeSphere(17.f))) continue;
        if (!Sweep(Hit, FVector(P.X, P.Y, Top + 28.0), FVector(P.X, P.Y, Top - Most - 60.0), FCollisionShape::MakeSphere(12.f)) || Hit.ImpactNormal.Z < .7) continue;
        if (!Free(FVector(P.X, P.Y, Hit.ImpactPoint.Z + Half + 8.0))) continue;
        Out.bBeyond = true; Out.Beyond = FVector(P.X, P.Y, Hit.ImpactPoint.Z);
        break;
    }
    return true;
}

EKerbsideClimb UKerbsideClimb::Decide(const FKerbsideLedge& L)
{
    const float Most = Highest(L.bWire);
    if (L.Rise < LeastCm || L.Rise > Most) return EKerbsideClimb::None;
    if (L.bOnTop && L.Thick >= StandCm) return EKerbsideClimb::Up;
    // (Not down where it could not be climbed out of again: the same fence, from its other side.)
    if (L.bBeyond && L.Edge.Z - L.Beyond.Z <= Most) return EKerbsideClimb::Over;
    return EKerbsideClimb::None;
}

FKerbsideClimbPose UKerbsideClimb::At(const FKerbsideLedge& L, EKerbsideClimb How, float T)
{
    FKerbsideClimbPose P;
    const FVector Out(L.Out, 0.0), Foot(L.Edge.X, L.Edge.Y, L.Feet.Z), Close = Foot + Out * Off;
    const float In = static_cast<float>(FMath::RadiansToDegrees(FMath::Atan2(-L.Out.Y, -L.Out.X))), Top = static_cast<float>(L.Edge.Z);
    P.Yaw = In;
    if (How == EKerbsideClimb::None) { P.Feet = L.Feet; P.bDone = true; return P; }
    // Up to it, hands on it; to one higher than you reach, off the ground as far as that takes.
    const float Hang = FMath::Max(L.Feet.Z, Top - HangCm);
    if (T < ReachS)
    {
        const float K = Ease(T / ReachS);
        P.Feet = FMath::Lerp(L.Feet, FVector(Close.X, Close.Y, L.bWire ? L.Feet.Z : Hang), static_cast<double>(K)); P.Hands = K;
        return P;
    }
    T -= ReachS;
    const FVector Hung(Close.X, Close.Y, L.bWire ? L.Feet.Z : Hang);
    if (How == EKerbsideClimb::Over && L.Rise <= VaultCm && L.Edge.Z - L.Beyond.Z <= VaultCm + 60.f)
    {
        // A low one in one go: a hand on it, the legs over, down on the other side.
        const float K = FMath::Clamp(T / VaultS, 0.f, 1.f);
        P.Phase = 1; P.Hands = K < .6f ? 1.f : FMath::Clamp(1.f - (K - .6f) * 5.f, 0.f, 1.f);
        // (Risen before the face is reached, and not come down till the far one is passed.)
        const float Over = Ease(FMath::Clamp((K - .22f) / .5f, 0.f, 1.f)), Up = Ease(K / .34f), Down = Ease((K - .6f) / .4f), High = Top - 12.f;
        P.Feet = FMath::Lerp(FVector(Close.X, Close.Y, 0.0), FVector(L.Beyond.X, L.Beyond.Y, 0.0), static_cast<double>(Over));
        P.Feet.Z = K < .6f ? FMath::Lerp<double>(Hung.Z, High, Up) : FMath::Lerp<double>(High, L.Beyond.Z, Down);
        P.bDone = K >= 1.f;
        return P;
    }
    // Up it: the feet to its top, on its face as they come.
    const float Rises = UpS(L), Over = How == EKerbsideClimb::Up ? OverS * .7f : OverS;
    const FVector Peak = How == EKerbsideClimb::Up ? L.Top : FVector(L.Edge.X, L.Edge.Y, Top) - Out * (L.Thick * .5f);
    if (T < Rises)
    {
        const float K = Ease(T / Rises);
        P.Phase = 1; P.Hands = 1.f; P.Soles = FMath::Min(1.f, FMath::Min(K, 1.f - K) * 6.f);
        P.Feet = FVector(Close.X, Close.Y, FMath::Lerp<double>(Hung.Z, Top - 14.f, K));
        return P;
    }
    T -= Rises;
    if (How == EKerbsideClimb::Up)
    {
        const float K = Ease(T / Over);
        P.Phase = 1; P.Hands = 1.f - K;
        P.Feet = FMath::Lerp(FVector(Close.X, Close.Y, Top - 14.f), Peak + FVector(0.0, 0.0, 1.0), static_cast<double>(K));
        P.Feet.Z = FMath::Max(P.Feet.Z, K > .25f ? L.Top.Z : P.Feet.Z);
        P.bDone = T >= Over;
        return P;
    }
    const FVector Far(L.Beyond.X, L.Beyond.Y, 0.0);
    if (T < Over)
    {
        // A leg over, and round to face it from the other side: the feet no lower than its top till they are past it.
        const float K = Ease(T / Over);
        P.Phase = 1; P.Hands = 1.f;
        P.Feet = FMath::Lerp(FVector(Close.X, Close.Y, 0.0), Far, static_cast<double>(K));
        P.Feet.Z = Top - 14.f + 18.f * FMath::Sin(K * UE_PI);
        P.Yaw = In + 180.f * K;
        return P;
    }
    T -= Over;
    P.Yaw = In + 180.f;
    const float Low = HungFeet(L), Lower = LowerS(L);
    if (T < Lower)
    {
        const float K = Ease(T / Lower);
        P.Phase = 2; P.Hands = 1.f; P.Soles = FMath::Min(1.f, FMath::Min(K, 1.f - K) * 6.f);
        P.Feet = FVector(Far.X, Far.Y, FMath::Lerp<double>(Top - 14.f, Low, K));
        return P;
    }
    T -= Lower;
    P.Phase = 3;
    P.Feet = FVector(Far.X, Far.Y, FMath::Max<double>(L.Beyond.Z, Low - .5f * FallCm * T * T));
    P.bDone = P.Feet.Z <= L.Beyond.Z + .01;
    return P;
}

// ---- done ----------------------------------------------------------------------------------------------

bool UKerbsideClimb::Jumped(AKerbsideWalker* By)
{
    if (!By || How != EKerbsideClimb::None || By->IsCarried()) return How != EKerbsideClimb::None;
    const AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    const UKerbsideGlass* Glass = GetWorld()->GetSubsystem<UKerbsideGlass>();
    if ((Play && (Play->IsHeld() || Play->IsPhoneOut())) || (Glass && Glass->IsClimbing()) || UKerbsideWork::UnderWay(GetWorld())) return false;
    if (By->GetCharacterMovement()->IsSwimming()) return false;
    FKerbsideLedge Found;
    // (As far as the page's reach, standing; running, as much further as the jump carries before its hands are up.)
    const float Speed = By->GetVelocity().Size2D();
    if (Look(By, 78.f + Speed * .22f, Found))
        if (const EKerbsideClimb What = Decide(Found); What != EKerbsideClimb::None) { Begin(By, Found, What); return true; }
    WantFor = .9f;
    return false;
}

void UKerbsideClimb::Begin(AKerbsideWalker* By, const FKerbsideLedge& Found, EKerbsideClimb What)
{
    Who = By; Ledge = Found; How = What; For = WantFor = 0.f; Phase = INDEX_NONE;
    UE_LOG(LogTemp, Display, TEXT("Kerbside climb: %s, %.0f cm up, %.0f thick, at %s"), What == EKerbsideClimb::Up ? TEXT("on to it") : TEXT("over it"), Found.Rise, Found.Thick, *Found.Edge.ToCompactString());
    By->Carry(true);
}

void UKerbsideClimb::End(bool bLand)
{
    AKerbsideWalker* Goes = Who.Get();
    How = EKerbsideClimb::None; Who.Reset(); Phase = INDEX_NONE;
    if (!Goes) return;
    Goes->Carry(false);
    if (UKerbsideGaitAnim* Gait = Cast<UKerbsideGaitAnim>(Goes->GetMesh()->GetAnimInstance()); Gait && bLand && Gait->Has(TEXT("Land"))) Goes->PlayAct(TEXT("Land"));
}

void UKerbsideClimb::Show(AKerbsideWalker* Goes, const FKerbsideClimbPose& Pose)
{
    UKerbsideGaitAnim* Gait = Cast<UKerbsideGaitAnim>(Goes->GetMesh()->GetAnimInstance());
    if (!Gait) return;
    Gait->Speed = Gait->Turning = 0.f;
    if (Pose.Phase != Phase)
    {
        // The captured moves, the nearest there are (docs/200-play.md has the ones asked for).
        Phase = Pose.Phase;
        const bool bLow = How == EKerbsideClimb::Over && Ledge.Rise <= VaultCm;
        const FName Act = Phase == 0 ? (bLow ? NAME_None : First(Gait, { TEXT("JumpCatch"), TEXT("ReachUp") })) : Phase == 1 ? (bLow ? (Ledge.Rise < 75.f ? First(Gait, { TEXT("StepOver"), TEXT("Vault") }) : First(Gait, { TEXT("FenceVault"), TEXT("Vault") })) : Ledge.bWire ? First(Gait, { TEXT("FenceClimb"), TEXT("FenceUp"), TEXT("ClimbUp"), TEXT("Vault") })
            : Ledge.Rise > 170.f ? First(Gait, { TEXT("WallPullUp"), TEXT("ClimbUp"), TEXT("Vault") }) : First(Gait, { TEXT("ClimbUp"), TEXT("Vault") })) : Phase == 2 ? First(Gait, { TEXT("ClimbDown"), TEXT("ReachUp") }) : NAME_None;
        if (!Act.IsNone()) Goes->PlayAct(Act); else if (Phase > 0) Goes->HoldAct(NAME_None);
        // (As long as this part of the climb is: the fence is its own height, and the captured one was another.)
        const float Takes = Phase == 1 ? (bLow ? VaultS : UpS(Ledge) + OverS) : Phase == 2 ? LowerS(Ledge) : 0.f;
        if (!Act.IsNone() && Gait->Doing && Takes > 0.f) Gait->PlayIn(Takes);
    }
    // Hands on its own top, a shoulder's width apart; feet on its own face, one after the other up the rungs of it.
    Gait->Limbs.Clear();
    const bool bFar = Pose.Phase >= 2 || (Pose.Phase == 1 && FMath::Abs(FMath::FindDeltaAngleDegrees(Pose.Yaw, static_cast<float>(FMath::RadiansToDegrees(FMath::Atan2(-Ledge.Out.Y, -Ledge.Out.X))))) > 90.f);
    const FVector Out(bFar ? -Ledge.Out : Ledge.Out, 0.0), Right = FRotator(0.f, Pose.Yaw, 0.f).RotateVector(FVector::RightVector);
    const FVector Line = Ledge.Edge - FVector(Ledge.Out, 0.0) * FMath::Min(Ledge.Thick * .5f, 9.f);
    // (Wire is held as high as the arms go, not at a top that is further.)
    const double High = FMath::Min(Line.Z, Pose.Feet.Z + (Ledge.bWire ? 185.0 : 1000.0));
    for (int32 S = 0; S < 2; ++S)
    {
        const double Side = S == 0 ? -1.0 : 1.0;
        const FVector Wrist = FVector(Line.X, Line.Y, High + 3.0) + Right * Side * 21.0 + (High < Line.Z ? Out * (Ledge.Thick * .5 + 3.0) : FVector::ZeroVector);
        Gait->Limbs.Want(Goes->GetMesh(), S == 0 ? FKerbsideLimbs::LeftHand : FKerbsideLimbs::RightHand, Wrist, Pose.Hands);
        if (Pose.Soles > 0.f)
        {
            const double Step = 34.0, Rung = (FMath::FloorToDouble((Pose.Feet.Z - Ledge.Feet.Z) / Step + (S == 0 ? .5 : 0.0)) + (S == 0 ? .5 : 1.0)) * Step;
            const FVector Ankle = FVector(FVector2D(bFar ? Ledge.Edge - Out * -Ledge.Thick : Ledge.Edge), FMath::Min(Ledge.Feet.Z + Rung, Ledge.Edge.Z - 12.0)) + Out * 11.0 + Right * Side * 13.0;
            Gait->Limbs.Want(Goes->GetMesh(), S == 0 ? FKerbsideLimbs::LeftFoot : FKerbsideLimbs::RightFoot, Ankle, Pose.Soles);
        }
    }
}

void UKerbsideClimb::Tick(float Dt)
{
    Super::Tick(Dt);
    if (!GetWorld()->IsGameWorld()) return;
    if (How == EKerbsideClimb::None)
    {
        if (WantFor <= 0.f) return;
        // In the air after a jump at it: whatever that brings you to is taken hold of, for as long as you are going at it.
        WantFor -= Dt;
        const APlayerController* PC = GetWorld()->GetFirstPlayerController();
        AKerbsideWalker* By = PC ? Cast<AKerbsideWalker>(PC->GetPawn()) : nullptr;
        if (!By || By->IsCarried() || By->IsHeldFast() || By->IsSat() || By->IsFlying()) { WantFor = 0.f; return; }
        if (!By->GetCharacterMovement()->IsFalling()) { if (WantFor < .7f) WantFor = 0.f; return; }
        FKerbsideLedge Found;
        if ((By->GetVelocity().Size2D() > 60.f || !By->KeysHeld().IsNearlyZero()) && Look(By, 52.f, Found))
            if (const EKerbsideClimb What = Decide(Found); What != EKerbsideClimb::None) Begin(By, Found, What);
        return;
    }
    AKerbsideWalker* Goes = Who.Get();
    // (Taken hold of, or put somewhere else: it is over.)
    if (!Goes || !Goes->IsCarried()) { How = EKerbsideClimb::None; Who.Reset(); return; }
    For += FMath::Min(Dt, .1f);
    const FKerbsideClimbPose Pose = At(Ledge, How, For);
    Goes->CarryTo(Pose.Feet, Pose.Yaw);
    Show(Goes, Pose);
    if (Pose.bDone) End(true);
}
