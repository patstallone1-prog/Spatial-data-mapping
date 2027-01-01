#pragma once

#include "CoreMinimal.h"

class UKerbsideGaitAnim;
class USkeletalMeshComponent;

/** What is eaten or drunk, brought all the way to the mouth: the captured moves end a hand's breadth before it, each body and each
 *  thing at another one (docs/211-body.md). The arm alone is bent for it, and only while the capture has the hand up there. */
struct KERBSIDEWORLD_API FKerbsideBite
{
    /** How much of it at this moment of this move: nothing for any other. */
    static float ShareAt(FName Move, float Seconds);
    /** The mouth from the head's joint (m: left, up, ahead). */
    static const FVector Mouth;
    /** The place on the thing that meets it, seen from its middle (``Up`` its top's way): a cup's rim, or the side that is nearest. */
    static FVector Edge(const FVector& ToMouth, const FQuat& Thing, const FVector& Half, const FVector& Up, bool bCup);
    /** The hand of ``Body`` told where to be for it: the thing is drawn at ``Thing``, ``Box`` its own. Every frame it is held. */
    static void Bring(UKerbsideGaitAnim* Gait, const USkeletalMeshComponent* Body, const FVector& Hand, const FTransform& Thing, const FBox& Box, const FVector& Up);
};
