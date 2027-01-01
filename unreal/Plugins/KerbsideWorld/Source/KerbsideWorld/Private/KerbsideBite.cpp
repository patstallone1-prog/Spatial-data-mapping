#include "KerbsideBite.h"

#include "Components/SkeletalMeshComponent.h"
#include "KerbsideGaitAnim.h"
#include "KerbsideMoves.h"

// (Measured on the city's people: the lips 11 to 12.5 cm ahead of the head's joint and 1 to 2 under it.)
const FVector FKerbsideBite::Mouth(0.0, -.016, .116);

namespace KerbsideBiteRule
{
    /** When the hand is up there in the capture (tools/moves/build.py says it), and how long before and after the arm is helped. */
    struct FWhen { const TCHAR* Move; float From, There, Till, Gone; bool bCup; };
    constexpr FWhen Whens[] = {
        { TEXT("EatStand"), 1.72f, 2.10f, 2.40f, 2.66f, false },
        { TEXT("SitEat"), .55f, 1.17f, 1.73f, 2.15f, false },
        { TEXT("DrinkStand"), .55f, 1.00f, 1.90f, 2.25f, true },
        { TEXT("SitDrink"), .15f, .50f, 1.95f, 2.30f, true },
    };
    const FWhen* Of(FName Move) { for (const FWhen& W : Whens) if (Move == FName(W.Move)) return &W; return nullptr; }
}

float FKerbsideBite::ShareAt(FName Move, float T)
{
    const KerbsideBiteRule::FWhen* W = KerbsideBiteRule::Of(Move);
    return W ? FMath::SmoothStep(W->From, W->There, T) * (1.f - FMath::SmoothStep(W->Till, W->Gone, T)) : 0.f;
}

FVector FKerbsideBite::Edge(const FVector& ToMouth, const FQuat& Thing, const FVector& Half, const FVector& Up, bool bCup)
{
    if (bCup) return Up * Half.Z * .96 + (ToMouth - Up * (ToMouth | Up)).GetSafeNormal() * FMath::Min(Half.X, Half.Y) * .8;
    // (As far as a round thing of that size goes: a box's corners are mostly air. And a little of it in the mouth.)
    const FVector D = ToMouth.GetSafeNormal();
    return D * FMath::Max(.5, (Thing.UnrotateVector(D) * Half).Size() - 1.2);
}

FQuat FKerbsideBite::Turned(const FVector& Size, const FVector& Out, const FVector& Flat)
{
    const int32 A = LongAxis(Size), B = (A + 1) % 3, C = (A + 2) % 3, Thin = Size[B] < Size[C] ? B : C;
    FVector Axis[3]; Axis[A] = Out.GetSafeNormal();
    Axis[Thin] = (Flat - Axis[A] * (Flat | Axis[A])).GetSafeNormal();
    if (Axis[Thin].IsNearlyZero()) Axis[Thin] = FVector::CrossProduct(Axis[A], FMath::Abs(Axis[A].Z) < .9 ? FVector::UpVector : FVector::ForwardVector).GetSafeNormal();
    // (The third one so that they stay a turn and no mirror.)
    if (Thin == B) Axis[C] = Axis[A] ^ Axis[B]; else Axis[B] = Axis[C] ^ Axis[A];
    return FMatrix(Axis[0], Axis[1], Axis[2], FVector::ZeroVector).ToQuat();
}

bool FKerbsideBite::WayOut(const UKerbsideGaitAnim* Gait, const USkeletalMeshComponent* Body, FVector& Out)
{
    const KerbsideBiteRule::FWhen* When = Gait && Gait->Move ? KerbsideBiteRule::Of(Gait->Move->Id) : nullptr;
    const FKerbsideMoves* Book = When && !When->bCup && Gait->Wear.IsValid() ? FKerbsideMoves::Get() : nullptr;
    FKerbsidePose Now;
    if (!Book || !Gait->Wear->Stood(Body, Now)) return false;
    // (From the fingers to the mouth when the hand is up there, as the hand is turned then.)
    FKerbsideTurns Then; FVector At[22];
    Book->Sample(*Gait->Move, (When->There + When->Till) * .5f, Then); Gait->Wear->Places(*Book, Then, At);
    const FQuat Hand = Then.Q[FKerbsideMoves::RightHand];
    const FVector To = At[FKerbsideMoves::Head] + Then.Q[FKerbsideMoves::Head].RotateVector(Mouth) - At[FKerbsideMoves::RightHand] - Hand.RotateVector(FVector(-.09, 0.0, 0.0));
    if (To.SizeSquared() < 1e-4) return false;
    const FVector In = Now.Q[FKerbsideMoves::RightHand].RotateVector(Hand.UnrotateVector(To.GetSafeNormal()));
    Out = Body->GetComponentTransform().TransformVectorNoScale(Gait->Wear->ToBody(In)).GetSafeNormal();
    return true;
}

void FKerbsideBite::Bring(UKerbsideGaitAnim* Gait, const USkeletalMeshComponent* Body, const FVector& Hand, const FTransform& Thing, const FBox& Box, const FVector& Up)
{
    const KerbsideBiteRule::FWhen* When = Gait && Gait->Move ? KerbsideBiteRule::Of(Gait->Move->Id) : nullptr;
    FKerbsidePose Now;
    if (!When || !Gait->Wear.IsValid() || !Gait->Wear->Stood(Body, Now)) return;
    const FTransform& In = Body->GetComponentTransform();
    const auto Place = [&](const FVector& W) { return Gait->Wear->FromBody(In.InverseTransformPosition(W)); };
    FKerbsideTouch Touch; Touch.Limb = FKerbsideMoves::RightHand; Touch.Share = ShareAt(Gait->Move->Id, Gait->MoveTime);
    Touch.Want = Now.At[FKerbsideMoves::Head] + Now.Q[FKerbsideMoves::Head].RotateVector(Mouth);
    const FVector Lips = In.TransformPosition(Gait->Wear->ToBody(Touch.Want)), Middle = Thing.TransformPosition(Box.GetCenter());
    const FVector On = Middle + Edge(Lips - Middle, Thing.GetRotation(), Box.GetExtent() * Thing.GetScale3D().GetAbs(), Up, When->bCup);
    // (As the hand has hold of it, wherever the hand is: nothing of this depends on where it was put the frame before.)
    Touch.Tip = Now.Q[FKerbsideMoves::RightHand].UnrotateVector(Place(On) - Place(Hand));
    Gait->Touch = Touch;
    // The mouth opens for it as it comes, and closes on it.
    Gait->Mouth = When->bCup ? .25f * Touch.Share : .75f * Touch.Share * (1.f - FMath::SmoothStep(When->There + .05f, When->There + .25f, Gait->MoveTime));
#if !UE_BUILD_SHIPPING
    if (Touch.Share > .99f) UE_LOG(LogTemp, Verbose, TEXT("Kerbside bite: %s %.2f s, %.1f cm from the lips"), *Gait->Move->Id.ToString(), Gait->MoveTime, FVector::Distance(On, Lips));
#endif
}
