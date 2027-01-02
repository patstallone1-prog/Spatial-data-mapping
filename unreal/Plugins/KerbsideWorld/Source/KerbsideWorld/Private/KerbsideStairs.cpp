#include "KerbsideStairs.h"

// Walking on steps: the walker's side of it (KerbsideStairWalk.h; the rule itself is KerbsideStairs.h), and a log of what a flight does to
// the walker, one line a step, and what stops them on it. (The owner, 2 January 2027: stairs cannot be walked normally.)
#include "KerbsideStairWalk.h"

#include "Components/CapsuleComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/World.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GameFramework/PlayerController.h"
#include "HAL/IConsoleManager.h"
#include "KerbsideGaitAnim.h"
#include "KerbsideMoves.h"
#include "KerbsideWorldActors.h"

namespace
{
    const FName StairGroup(TEXT("stairs"));
    bool IsOurs(const FKerbsideMove* Move) { return Move && Move->Group == StairGroup; }
}

float FKerbsideStairWalk::GroundAt(const UWorld* World, const AActor* Who, const FVector2D& At, float FootZ, float Far)
{
    // (As far up as a flight of 45 degrees would be by there, and no further: over that is the flight above.)
    const float Reach = 30.f + FMath::Abs(Far);
    FCollisionQueryParams Params(SCENE_QUERY_STAT(KerbsideStairs), false, Who);
    FHitResult Hit;
    return World->LineTraceSingleByChannel(Hit, FVector(At, FootZ + Reach), FVector(At, FootZ - Reach), ECC_Pawn, Params) && Hit.ImpactNormal.Z > .7f ? static_cast<float>(Hit.ImpactPoint.Z) : FootZ - 1000.f;
}

void FKerbsideStairWalk::Let(UKerbsideGaitAnim* Gait)
{
    Legs.Leave(); Share = 0.f;
    if (bShown && Gait && IsOurs(Gait->Move)) { Gait->bStairs = false; Gait->Holds.Reset(); }
    else if (Gait) Gait->bStairs = false;
    bShown = false;
}

float FKerbsideStairWalk::Step(AKerbsideWalker* Who, float Foot, float SetDown, bool bMay, bool bRuns, float Dt)
{
    UKerbsideGaitAnim* Gait = Cast<UKerbsideGaitAnim>(Who->GetMesh()->GetAnimInstance());
    const FVector2D Here(Who->GetActorLocation());
    const FVector2D Went = Here - Was; Was = Here;
    // (Whoever else has the body now has it: a blow, a climb, a seat.)
    if (!Gait || Gait->bLed || !bMay || Went.Size() > 120.0 || (Gait->Move && !IsOurs(Gait->Move) && Gait->MoveShare > .05f)) { if (IsOn() || bShown) Let(Gait); bEases = false; DrawnZ = Foot + SetDown; return SetDown; }
    const float Speed = static_cast<float>(Who->GetVelocity().Size2D());
    if (Speed > 20.f) Way = FVector2D(Who->GetVelocity()).GetSafeNormal();
    const UWorld* World = Who->GetWorld();
    const auto Ground = [&](float S) { return GroundAt(World, Who, Here + Way * S, Foot, S); };
    bool bFlight = false; FKerbsideStairs::FFlight Flight;
    if (Speed > 20.f)
    {
        // (On the level, which is nearly always, three looks say so.)
        const auto Steps = [&] { const float Z = Ground(0.f); return FMath::IsWithin(FMath::Abs(Ground(26.f) - Z), 7.f, 60.f) || FMath::IsWithin(FMath::Abs(Ground(-26.f) - Z), 7.f, 60.f); };
        bFlight = (Legs.bOn || Steps()) && FKerbsideStairs::Read(Ground, Legs.bOn, Flight);
    }
    if (bFlight && Flight.Num > 0) Slope = FMath::Clamp(static_cast<float>(FMath::Abs(Flight.Z[Flight.Num] - Flight.Z[0])) / Flight.Num / FMath::Max(10.f, Flight.Tread), .2f, 1.2f);
    if (bFlight) Legs.Step(Flight, static_cast<float>(FMath::Max(0.0, FVector2D::DotProduct(Went, Way))), bRuns && Speed > 95.f);
    Share = FMath::FInterpConstantTo(Share, bFlight ? 1.f : 0.f, Dt, 6.f);
    const FKerbsideMoves* Book = FKerbsideMoves::Get();
    static const FName Up(TEXT("StairsUp")), Down(TEXT("StairsDown")), Leap(TEXT("StairsLeap"));
    const FKerbsideMove* Move = Book && Gait->CanWear() ? Book->Find(!Legs.bWentUp ? Down : Legs.bTwos ? Leap : Up) : nullptr;
    if (Share <= 0.f) { Let(Gait); return Evenly(Foot, SetDown, static_cast<float>(Went.Size()), Dt); }
    if (Move)
    {
        if (Gait->Move != Move) { Gait->SetMove(Move, 0.f, Gait->Move ? Gait->MoveShare : 0.f); Gait->MixFor = .2f; }
        Gait->bStairs = bShown = true;
        Gait->SetMove(Move, Legs.Phase * Move->Seconds, Share);
    }
    bEases = true;
    return Evenly(Foot, FMath::Lerp(SetDown, FMath::Clamp(Legs.BodyZ - Foot, -30.f, 30.f), FMath::SmoothStep(0.f, 1.f, Share)), static_cast<float>(Went.Size()), Dt);
}

float FKerbsideStairWalk::Evenly(float Foot, float SetDown, float Went, float Dt)
{
    // (Measured in the engine, 2 January: on the first step what was left of its height and the slope came in one frame, twice what the
    // slope asks. The body, and the view that hangs on it, never rise or sink faster than the flight itself; what is left is made up softly.)
    const float To = Foot + SetDown, Left = To - DrawnZ;
    if (!bEases || FMath::Abs(Left) > 35.f) { bEases = false; DrawnZ = To; return SetDown; }
    const float Most = 1.2f * Slope * Went + .2f + FMath::Abs(Left) * 3.f * Dt;
    DrawnZ += FMath::Clamp(Left, -Most, Most);
    if (Share <= 0.f && FMath::Abs(To - DrawnZ) < .05f) bEases = false;
    return DrawnZ - Foot;
}

void FKerbsideStairWalk::Hold(AKerbsideWalker* Who) const
{
    USkeletalMeshComponent* Body = Who->GetMesh();
    UKerbsideGaitAnim* Gait = bShown ? Cast<UKerbsideGaitAnim>(Body->GetAnimInstance()) : nullptr;
    const FKerbsideMoves* Book = FKerbsideMoves::Get();
    if (!Gait || !Book || !IsOurs(Gait->Move) || !Gait->Wear.IsValid()) return;
    using M = FKerbsideMoves;
    FKerbsideTurns Pose; Book->Sample(*Gait->Move, Gait->MoveTime, Pose);
    const FTransform Is = Body->GetComponentTransform();
    const FVector2D Here(Who->GetActorLocation()), Side(-Way.Y, Way.X);      // (Unreal's right)
    Gait->Holds.Reset();
    for (int32 F = 0; F < 2; ++F)
    {
        const FKerbsideStairs::FFoot& X = Legs.Feet[F];
        FKerbsideTouch& Sole = Gait->Holds.AddDefaulted_GetRef();
        Sole.Limb = F ? M::RightFoot : M::LeftFoot; Sole.Share = Share;
        // The middle of the sole: under the ankle, and half way from the heel to the toes' ends.
        Sole.Tip = FVector(0.0, -Gait->Wear->Ankle, .055);
        Sole.Want = Gait->Wear->FromBody(Is.InverseTransformPosition(FVector(Here + Way * X.At + Side * (F ? 8.0 : -8.0), X.Z)));
        // Flat on its tread; in the air as it was captured.
        Sole.Turn = FQuat::Slerp(Pose.Q[Sole.Limb], FQuat::Identity, X.Stands);
    }
}

#if !UE_BUILD_SHIPPING
namespace
{
    struct FStairLog { FVector At = FVector::ZeroVector; double Since = 0.0, Until = 0.0, StuckAt = 0.0; float Floor = 0.f; int32 Steps = 0, Stops = 0; bool bOn = false; };
    FStairLog StairLog;
    FDelegateHandle StairEach;

    /** What a hit is: the thing, its mesh, how high over the feet it is met, and which way its face looks. */
    FString Told(const FHitResult& Hit, double Feet)
    {
        return FString::Printf(TEXT("%s / %s, %.1f cm over the feet, face %.2f %.2f %.2f%s"), *GetNameSafe(Hit.GetActor()), *GetNameSafe(Hit.GetComponent()), Hit.ImpactPoint.Z - Feet, Hit.ImpactNormal.X, Hit.ImpactNormal.Y, Hit.ImpactNormal.Z,
            Hit.bStartPenetrating ? TEXT(", already in it") : TEXT(""));
    }

    void EachFrame(UWorld* World, ELevelTick, float)
    {
        const APlayerController* PC = World && World->IsGameWorld() ? World->GetFirstPlayerController() : nullptr;
        const AKerbsideWalker* Me = PC ? Cast<AKerbsideWalker>(PC->GetPawn()) : nullptr;
        if (!Me) return;
        const double Now = World->GetTimeSeconds();
        if (Now > StairLog.Until)
        {
            UE_LOG(LogTemp, Display, TEXT("Kerbside stairs: over, %d steps, stopped %d times"), StairLog.Steps, StairLog.Stops);
            FWorldDelegates::OnWorldPostActorTick.Remove(StairEach); StairEach.Reset(); return;
        }
        const UCharacterMovementComponent* Move = Me->GetCharacterMovement();
        const float Half = Me->GetCapsuleComponent()->GetScaledCapsuleHalfHeight(), Wide = Me->GetCapsuleComponent()->GetScaledCapsuleRadius();
        const FVector At = Me->GetActorLocation(); const double Feet = At.Z - Half;
        const FHitResult& On = Move->CurrentFloor.HitResult;
        if (!StairLog.bOn) { StairLog.bOn = true; StairLog.At = At; StairLog.Since = Now; StairLog.Floor = static_cast<float>(Feet); }
        if (Move->IsMovingOnGround() && FMath::Abs(Feet - StairLog.Floor) > 3.0)
        {
            ++StairLog.Steps;
            UE_LOG(LogTemp, Display, TEXT("Kerbside stairs: step %d, %+.1f cm at %.0f %.0f %.1f, %.0f cm/s, on %s"), StairLog.Steps, Feet - StairLog.Floor, At.X, At.Y, Feet, Me->GetVelocity().Size2D(), *GetNameSafe(On.GetComponent()));
            StairLog.Floor = static_cast<float>(Feet);
        }
        // Going somewhere and not getting there for a third of a second: what is before them, as they stand and as a step up would have them.
        const FVector Way = Move->GetCurrentAcceleration().GetSafeNormal2D();
        if (FVector::Dist2D(At, StairLog.At) > 6.0 || Way.IsNearlyZero()) { StairLog.At = At; StairLog.Since = Now; return; }
        if (Now - StairLog.Since < .33 || Now - StairLog.StuckAt < .5) return;
        StairLog.StuckAt = Now; ++StairLog.Stops;
        FCollisionQueryParams Not(SCENE_QUERY_STAT(KerbsideStairs), false, Me);
        const FCollisionShape Body = FCollisionShape::MakeCapsule(Wide, Half);
        FHitResult Hit; const bool bAhead = World->SweepSingleByChannel(Hit, At, At + Way * 20.0, FQuat::Identity, ECC_Pawn, Body, Not);
        FHitResult Over; const FVector Up(0.0, 0.0, Move->MaxStepHeight); const bool bOver = World->SweepSingleByChannel(Over, At, At + Up, FQuat::Identity, ECC_Pawn, Body, Not);
        FHitResult Past; const bool bPast = World->SweepSingleByChannel(Past, At + Up, At + Up + Way * 20.0, FQuat::Identity, ECC_Pawn, Body, Not);
        // (And what the step down onto it would meet: by the engine's own rule, and by ours.)
        FHitResult Down; const bool bDown = World->SweepSingleByChannel(Down, At + Up + Way * 2.0, At + Way * 2.0 - FVector(0, 0, 4), FQuat::Identity, ECC_Pawn, Body, Not);
        UE_LOG(LogTemp, Display, TEXT("Kerbside stairs: down onto %s, the engine %s, we %s"), bDown ? *Told(Down, Feet) : TEXT("nothing"),
            bDown && Move->UCharacterMovementComponent::IsWalkable(Down) ? TEXT("would stand") : TEXT("would not"), bDown && Move->IsWalkable(Down) ? TEXT("would stand") : TEXT("would not"));
        UE_LOG(LogTemp, Display, TEXT("Kerbside stairs: STOPPED at %.0f %.0f %.1f, mode %d, floor %s %.1f cm off, may step %.0f cm. Ahead: %s. Over you: %s. A step up and ahead: %s"), At.X, At.Y, Feet, static_cast<int32>(Move->MovementMode), *GetNameSafe(On.GetComponent()),
            Move->CurrentFloor.FloorDist, Move->MaxStepHeight, bAhead ? *Told(Hit, Feet) : TEXT("nothing"), bOver ? *Told(Over, Feet) : TEXT("nothing"), bPast ? *Told(Past, Feet) : TEXT("nothing"));
    }
}

static FAutoConsoleCommandWithWorldAndArgs LogStairs(TEXT("Kerbside.StairLog"), TEXT("Kerbside.StairLog [seconds]: each step you go up or down, a line in the log, and where you go and do not get on, what is in the way (60)"),
    FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
    {
        if (!World) return;
        StairLog = FStairLog(); StairLog.Until = World->GetTimeSeconds() + (Args.Num() ? FMath::Clamp(FCString::Atof(*Args[0]), 1.f, 600.f) : 60.f);
        if (!StairEach.IsValid()) StairEach = FWorldDelegates::OnWorldPostActorTick.AddStatic(&EachFrame);
        UE_LOG(LogTemp, Display, TEXT("Kerbside stairs: listening"));
    }));
#endif
