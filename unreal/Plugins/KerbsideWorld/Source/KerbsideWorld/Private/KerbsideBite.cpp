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
