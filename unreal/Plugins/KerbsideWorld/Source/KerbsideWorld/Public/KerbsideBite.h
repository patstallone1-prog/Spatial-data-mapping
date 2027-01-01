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
    /** Which way out of the hand (the world's) what is eaten goes in this move, to come to the mouth with that end: false for a cup, or
     *  for any other move, which hold it as the hand does. The same all the move long: nothing turns in the fingers. */
    static bool WayOut(const UKerbsideGaitAnim* Gait, const USkeletalMeshComponent* Body, FVector& Out);
    /** A thing of that size turned so that its long side goes ``Out`` and its flat side is against the palm (``Flat``, across it). One that
     *  stands nearly as tall as it is long goes out with its top: a sandwich's corner. Pure. */
    static FQuat Turned(const FVector& Size, const FVector& Out, const FVector& Flat);
    static int32 LongAxis(const FVector& Size) { const int32 L = Size.X > Size.Y ? 0 : 1; return Size.Z >= Size[L] * .6 ? 2 : L; }
    static double Long(const FVector& Size) { return Size[LongAxis(Size)]; }
    /** The hand of ``Body`` told where to be for it: the thing is drawn at ``Thing``, ``Box`` its own. Every frame it is held. */
    static void Bring(UKerbsideGaitAnim* Gait, const USkeletalMeshComponent* Body, const FVector& Hand, const FTransform& Thing, const FBox& Box, const FVector& Up);
};
