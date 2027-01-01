#pragma once

#include "CoreMinimal.h"

class FKerbsideMoves;
class FKerbsideWear;
struct FKerbsideTurns;
struct FKerbsideLedge;
struct FKerbsideClimbPose;

/**
 * A captured climb made to fit this fence on this body (docs/211-body.md). The captures went over one fence of one height; how the
 * body goes up and over (KerbsideClimb.cpp) is measured from the edge, and here the limbs are: the palms flat on its own top for as
 * long as the arms reach, the shoulders brought near enough for that, every foot and shin beside the fence till it crosses and then
 * as high over the top as it takes and no higher. The move stays the captured one: arms and legs are only bent further or less.
 * tools/moves/climb.py has the same rule and measures it on the city's people, fence by fence (tests/test_body_moves.py).
 */
struct KERBSIDEWORLD_API FKerbsideClimbFit
{
    enum class EWay : uint8 { None, Step, Vault, Climb };
    EWay Way = EWay::None;
    /** The body ahead of the edge and over it, the fence's height over the feet it began from, its thickness, and where the hands are held
     *  over its top (0, or lower: wire is held as high as the arms go). In the body's own size (m). */
    float Ahead = 0.f, Up = 0.f, Rise = 1.f, Thick = .04f, Hold = 0.f;
    /** How much the hands hold and the feet are on its face. */
    float Hands = 0.f, Soles = 0.f;
    /** As FKerbsideSeatWarp's. */
    bool bOnSoles = false;

    bool IsOn() const { return Way != EWay::None; }
    /** ``UnitCm``: a metre of the body's own, as big as it is drawn. None for a moment that is no captured climb over something thin. */
    static FKerbsideClimbFit For(const FKerbsideLedge& Ledge, const FKerbsideClimbPose& Pose, double UnitCm);
    void Apply(const FKerbsideMoves& Book, const FKerbsideWear& Wear, FKerbsideTurns& Pose, float Seconds) const;
};
