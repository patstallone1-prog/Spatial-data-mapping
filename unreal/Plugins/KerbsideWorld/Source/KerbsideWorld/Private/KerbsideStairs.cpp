// What a flight of steps does to the walker, one line a step, and what stops them on it. (The owner, 2 January 2027: stairs cannot be
// walked normally. The plans' steps are the drawn mesh itself, 17 to 18 cm high: nothing outside the engine says what is in the way.)
#include "CoreMinimal.h"

#include "Components/CapsuleComponent.h"
#include "Engine/World.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GameFramework/PlayerController.h"
#include "HAL/IConsoleManager.h"
#include "KerbsideWorldActors.h"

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
