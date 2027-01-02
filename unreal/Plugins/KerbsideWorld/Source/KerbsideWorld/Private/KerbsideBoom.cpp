#include "KerbsideBoom.h"

#include "CollisionQueryParams.h"
#include "Engine/World.h"

FVector UKerbsideBoom::BlendLocations(const FVector& Desired, const FVector& Hit, bool bHit, float)
{
    const FVector From = GetComponentLocation() + TargetOffset;
    FVector At = Under(From, bHit ? Hit : Desired, Top);
    FCollisionQueryParams Params(SCENE_QUERY_STAT(KerbsideBoom), false, GetOwner());
    // (From the camera back to you, and on from each thing met: the last is the nearest to you. A few: a storey, its floor, the roof.)
    for (int32 I = 0; I < 6; ++I)
    {
        const FVector Way = From - At;
        const double Long = Way.Size();
        if (Long < 20.0) break;
        FHitResult Back;
        if (!GetWorld()->LineTraceSingleByChannel(Back, At, From, ProbeChannel, Params)) break;
        // (Begun inside something: the engine's own look has been there.)
        if (Back.bStartPenetrating) { Params.AddIgnoredComponent(Back.GetComponent()); continue; }
        // As far before it as the arm keeps from any wall, along the way.
        const double Steep = FMath::Max(.25, FMath::Abs(Back.ImpactNormal | (Way / Long)));
        At = Back.ImpactPoint + Way / Long * FMath::Min(ProbeSize / Steep, FVector::Dist(Back.ImpactPoint, From));
    }
    return At;
}
