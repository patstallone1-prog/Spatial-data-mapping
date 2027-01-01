#pragma once

#include "CoreMinimal.h"
#include "KerbsideSeat.h"

class UKerbsideGaitAnim;
class USkeletalMeshComponent;

/** Somebody of the city's who sits, sits down or gets up, where it says on what: the captured moves for it, made to fit its height
 *  (KerbsideSeat.h; server/live/play-court.mjs courtSeat). Their own are for a seat of 45 cm: on a court's chair of 52 they sat 7 cm
 *  in its cushion. */
struct KERBSIDEWORLD_API FKerbsideNpcSeat
{
    /** What they do, shown (UKerbsideGaitAnim::Do); how far back of the feet's point the body is to be for it (cm). */
    static float Show(UKerbsideGaitAnim* Gait, const USkeletalMeshComponent* Body, FName Act, FName Kind, float HighCm);
    /** The part of sitting ``Act`` is, and the move that is shown for it. Pure. */
    static FKerbsideSeatWarp::EPart PartOf(FName Act, FName Kind, FName& OutMove);
    /** The city has the feet of who sits this far before the seat's middle (sim.mjs SIT_BACK_M). */
    static constexpr float FeetCm = 26.f;
};
