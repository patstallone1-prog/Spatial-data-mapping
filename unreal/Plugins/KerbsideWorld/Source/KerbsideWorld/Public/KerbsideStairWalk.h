#pragma once

#include "CoreMinimal.h"
#include "KerbsideStairs.h"

class AKerbsideWalker;
class UKerbsideGaitAnim;
struct FHitResult;

/**
 * You on a flight of steps (docs/232-body.md): what is under the way you go is read, and where it is a flight the body goes along the
 * line of its treads in the captured stride, each foot on its own tread (FKerbsideStairs). The engine still carries the walker up
 * step by step as before; this is what is seen of it, and the pace. Anything else that takes the body ends it at once.
 */
struct KERBSIDEWORLD_API FKerbsideStairWalk
{
    /** After the frame's walk. ``Foot``: the walker's sole as the engine has it (cm). Returns how far the body is let down for it, blended
     *  over ``SetDown`` by how much one is on the flight. */
    float Step(AKerbsideWalker* Who, float Foot, float SetDown, bool bMay, bool bRuns, float Dt);
    /** The feet on their treads, the body being where it is drawn by now. */
    void Hold(AKerbsideWalker* Who) const;
    /** The most one goes on it (cm/s), or 0: as fast as ever. */
    float PaceMost(bool bRuns) const { return Share > .05f ? (Legs.bWentUp ? (bRuns ? FKerbsideStairs::RunCm : FKerbsideStairs::WalkCm) : bRuns ? FKerbsideStairs::RunDownCm : FKerbsideStairs::WalkCm) : 0.f; }
    bool IsOn() const { return Share > 0.f; }
    /** The height of the ground a body is stood on at ``At``, looked for about ``FootZ``, or so far down that it is no step. */
    static float GroundAt(const UWorld* World, const AActor* Who, const FVector2D& At, float FootZ, float Far);
    FKerbsideStairs Legs;
    float Share = 0.f;
private:
    FVector2D Was = FVector2D::ZeroVector, Way = FVector2D(1.0, 0.0);
    bool bShown = false, bEases = false;
    /** How high the body was last drawn, and how steep the flight is. */
    float DrawnZ = 0.f, Slope = .6f;
    float Evenly(float Foot, float SetDown, float Went, float Dt);
    void Let(UKerbsideGaitAnim* Gait);
};
