#include "KerbsideJump.h"

#include "Camera/CameraComponent.h"
#include "Components/CapsuleComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/World.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "KerbsideAble.h"
#include "KerbsideClimb.h"
#include "KerbsideGaitAnim.h"
#include "KerbsideMoves.h"
#include "KerbsideWorldActors.h"

float FKerbsideJump::PaceAt(float Pace, float T, float Kept)
{
    return Pace * FMath::Lerp(1.f, Kept, FMath::SmoothStep(0.f, 1.f, T / FMath::Max(.01f, BendFor(Pace))));
}

float FKerbsideJump::BendAt(const FKerbsideMove& Move, float T, float Takes) { return Move.JumpOff * FMath::Clamp(T / FMath::Max(.01f, Takes), 0.f, 1.f); }

float FKerbsideJump::FlightAt(const FKerbsideMove& Move, float Rise)
{
    // (A long fall: nearly down, the legs under them, till the ground is there.)
    return Rise >= 0.f ? FMath::Lerp(Move.JumpTop, Move.JumpOff, FMath::Min(1.f, Rise)) : FMath::Lerp(Move.JumpTop, Move.JumpDown, .96f * FMath::Min(1.f, -Rise));
}

bool FKerbsideJump::Press(AKerbsideWalker* Me)
{
    if (Now == EStep::Bends) return true;
    UKerbsideGaitAnim* Gait = Cast<UKerbsideGaitAnim>(Me->GetMesh()->GetAnimInstance());
    const FKerbsideMoves* Book = FKerbsideMoves::Get();
    UCharacterMovementComponent* Body = Me->GetCharacterMovement();
    if (!Gait || !Book || Gait->bLed || !Body->IsMovingOnGround() || !Gait->CanWear()) { if (Now == EStep::Flies) return true; if (Now != EStep::Lands || !Body->IsMovingOnGround()) return false; }
    const FVector2D V(Me->GetVelocity());
    const float Was = static_cast<float>(V.Size());
    // Off the foot that is ahead: it is the one that comes down next.
    FKerbsidePose Stood;
    bool bLeft = true;
    if (Was >= RunsFrom && Gait->Wear->Stood(Me->GetMesh(), Stood)) bLeft = Stood.At[FKerbsideMoves::LeftFoot].Z >= Stood.At[FKerbsideMoves::RightFoot].Z;
    const FKerbsideMove* With = Book->Find(Was < RunsFrom ? FName(TEXT("JumpStand")) : bLeft ? FName(TEXT("JumpLeft")) : FName(TEXT("JumpRight")));
    if (!With || With->JumpOff <= 0.f) { Drop(Me); return false; }
    if (Now == EStep::None) Eyes = static_cast<float>(Me->Camera->GetRelativeLocation().Z);
    Now = EStep::Bends; Move = With; For = 0.f; At = 0.f; Pace = Was; bStood = false;
    Foot = Was < RunsFrom ? INDEX_NONE : bLeft ? FKerbsideMoves::LeftFoot : FKerbsideMoves::RightFoot;
    Way = Was > 1.f ? V / Was : FVector2D(Me->GetActorForwardVector());
    Gait->bLed = true;
    if (Gait->Move == With) Gait->Move = nullptr;
    Gait->MixFor = .08f;
    Gait->SetMove(With, 0.f, FMath::Max(.25f, Gait->MoveShare));
    return true;
}

void FKerbsideJump::Drop(AKerbsideWalker* Me)
{
    if (Now == EStep::None) return;
    Now = EStep::None;
    if (Dips != 0.f) { Dips = 0.f; Me->Camera->SetRelativeLocation(FVector(0.0, 0.0, Eyes)); }
    // (What is left of the move goes out over the walk: UKerbsideGaitAnim::HoldMove.)
    if (UKerbsideGaitAnim* Gait = Cast<UKerbsideGaitAnim>(Me->GetMesh()->GetAnimInstance()); Gait && Gait->Move == Move) { Gait->bLed = false; Gait->Touch = FKerbsideTouch(); }
    Move = nullptr;
}

bool FKerbsideJump::Step(AKerbsideWalker* Me, float Dt)
{
    if (Now == EStep::None) return false;
    UKerbsideGaitAnim* Gait = Cast<UKerbsideGaitAnim>(Me->GetMesh()->GetAnimInstance());
    UCharacterMovementComponent* Body = Me->GetCharacterMovement();
    const FKerbsideMoves* Book = FKerbsideMoves::Get();
    // (Somebody else has the body, or its move: theirs.)
    if (!Gait || !Book || Gait->Move != Move || Me->IsCarried() || Me->IsHeldFast() || Me->IsSat() || Me->IsFlying() || Me->IsWaiting() || Body->IsSwimming()) { Drop(Me); return false; }
    Gait->MoveShare = FMath::Min(1.f, Gait->MoveShare + Dt * 14.f);
    For += Dt;
    const float High = FMath::Max(1.f, Body->JumpZVelocity);
    float Dip = 0.f;
    if (Now == EStep::Bends)
    {
        // (Off an edge with the knees bent: that is a fall.)
        if (!Body->IsMovingOnGround()) { Now = EStep::Flies; Left = static_cast<float>(Me->GetVelocity().Size2D()); Gait->Touch = FKerbsideTouch(); return false; }
        const float Takes = BendFor(Pace), Goes = Pace > 20.f ? PaceAt(Pace, For, UKerbsideAble::Of(Me->GetWorld()).Keeps) : 0.f;
        At = BendAt(*Move, For, Takes);
        Gait->MoveTime = At;
        // Straight on, slower and slower; whether the key is still held or not.
        Body->MaxWalkSpeed = FMath::Max(1.f, Goes);
        Body->Velocity = FVector(Way * Goes, Body->Velocity.Z);
        if (Goes > 0.f) Me->AddMovementInput(FVector(Way, 0.0), 1.f);
        // The foot they push off with stays where it came down.
        if (Foot != INDEX_NONE && Gait->Wear.IsValid())
        {
            FKerbsideTurns Pose; Book->Sample(*Move, At, Pose);
            FVector P[22]; Gait->Wear->Places(*Book, Pose, P);
            const FTransform& On = Me->GetMesh()->GetComponentTransform();
            if (!bStood)
            {
                bStood = true;
                const FQuat Faces = Me->GetActorQuat();
                const double S = Gait->Wear->Leg > 0.f ? On.GetScale3D().Z * 100.0 : 100.0;
                Stands = On.GetLocation() + Faces.RotateVector(FVector(P[Foot].Z, -P[Foot].X, 0.0)) * S;
            }
            FVector Want = Gait->Wear->FromBody(On.InverseTransformPosition(Stands));
            Want.Y = P[Foot].Y;
            Gait->Touch = FKerbsideTouch();
            Gait->Touch.Limb = Foot; Gait->Touch.Want = Want; Gait->Touch.MostM = .35f;
            Gait->Touch.Share = 1.f - FMath::SmoothStep(.8f, 1.f, For / Takes);
        }
        Dip = FMath::Sin(UE_PI * FMath::Clamp(For / Takes, 0.f, 1.f)) * (Foot == INDEX_NONE ? 12.f : 6.f);
        if (For >= Takes)
        {
            Now = EStep::Flies; For = 0.f; Left = Goes;
            Gait->Touch = FKerbsideTouch();
            Me->Jump();
            // (Whatever it brings you to in the air is taken hold of, as it was when you left at once.)
            if (UKerbsideClimb* Climbs = Me->GetWorld()->GetSubsystem<UKerbsideClimb>()) Climbs->WantHold();
        }
    }
    else if (Now == EStep::Flies)
    {
        // (The engine leaves the ground in its own next step.)
        if (Body->IsFalling())
        {
            At = FMath::Max(At, FlightAt(*Move, static_cast<float>(Body->Velocity.Z) / High));
            Gait->MoveTime = At;
        }
        else if (For > .1f) { Now = EStep::Lands; For = 0.f; At = Move->JumpDown; }
    }
    if (Now == EStep::Lands)
    {
        At += Dt * 1.1f;
        Gait->MoveTime = At;
        Dip = FMath::Sin(UE_PI * FMath::Clamp(For / .3f, 0.f, 1.f)) * 7.f;
        // On at once for whoever goes on; into the knees and up for whoever stands.
        const bool bGoes = Body->Velocity.Size2D() > 60.f || !Me->KeysHeld().IsNearlyZero();
        if (!Body->IsMovingOnGround() || At > Move->Seconds - .2f || (bGoes && For > (Foot == INDEX_NONE ? .1f : .12f))) { Drop(Me); return false; }
    }
    Dips = Dip;
    Me->Camera->SetRelativeLocation(FVector(0.0, 0.0, Eyes - Dips));
    return Now == EStep::Bends;
}
