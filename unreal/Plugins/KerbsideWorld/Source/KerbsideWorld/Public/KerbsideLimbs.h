#pragma once

#include "CoreMinimal.h"

class USkeletalMeshComponent;
struct FCompactPose;

/**
 * Hands and feet put where a thing really is, over whatever captured move is playing: on the top of a fence of its own height
 * (KerbsideClimb.h), on a bicycle's grips and pedals (KerbsideBike.h). The move stays the captured one: only the arm or the leg
 * is bent, in the way it was bent already, till its hand or its foot is there; no further than it is long.
 */
struct KERBSIDEWORLD_API FKerbsideLimbs
{
    enum { LeftHand, RightHand, LeftFoot, RightFoot, Count };
    /** Where each wrist and ankle is wanted, in the body's own space, and how much of the way there (0: left as captured). */
    FVector At[Count] = { FVector::ZeroVector, FVector::ZeroVector, FVector::ZeroVector, FVector::ZeroVector };
    float Share[Count] = { 0.f, 0.f, 0.f, 0.f };
    /** The back leant forward from the hips (radians). */
    float Lean = 0.f;

    bool IsAny() const { return Share[0] > .001f || Share[1] > .001f || Share[2] > .001f || Share[3] > .001f || FMath::Abs(Lean) > .001f; }
    void Clear() { *this = FKerbsideLimbs(); }
    /** A limb wanted at a place in the world, by where the body is now. */
    void Want(const USkeletalMeshComponent* Body, int32 Limb, const FVector& World, float HowMuch);

    /** The app's bones, by the ends of their names (each body has them under a name of its own): found once a body. */
    struct FBones { FName Upper[Count], Lower[Count], End[Count], Hips, Spine; const void* Of = nullptr; void Find(const USkeletalMeshComponent* Body); };
    void Apply(FCompactPose& Pose, const FBones& Bones) const;

    /** Two bones from ``A`` by ``B`` to ``C`` bent so that the end is at ``To``, or as near as they reach: the new joint and end. The joint
     *  stays on the side it was; with a straight limb, on ``Side``. Pure. */
    static void Bend(const FVector& A, const FVector& B, const FVector& C, const FVector& To, const FVector& Side, FVector& OutB, FVector& OutC);
};
