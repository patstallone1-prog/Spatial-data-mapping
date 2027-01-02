#pragma once

#include "CoreMinimal.h"

class AKerbsideWalker;
class UKerbsideGaitAnim;
struct FKerbsideMove;

/**
 * A jump with its beginning (docs/213-body.md): Space bends the knees in the same frame and slows you, the push comes as they
 * straighten, and the flight and the landing are the rest of the same captured move: JumpStand off both feet, JumpLeft and
 * JumpRight out of a run. The flight's pose goes by how fast you rise or fall, so that it fits a hop and a drop from a roof.
 */
struct KERBSIDEWORLD_API FKerbsideJump
{
    enum class EStep : uint8 { None, Bends, Flies, Lands };

    /** Space. False: this body has no such move, or it is no time for one: jump as before. */
    bool Press(AKerbsideWalker* Me);
    /** Before the walking itself. True: the way and the pace are the jump's in this frame, and the keys wait. */
    bool Step(AKerbsideWalker* Me, float Dt);
    /** Let go of at once, whatever it is in (taken hold of, sat down, put elsewhere). */
    void Drop(AKerbsideWalker* Me);
    bool IsOn() const { return Now != EStep::None; }
    /** Still on the ground: a second Space does nothing. */
    bool Bends() const { return Now == EStep::Bends; }
    /** Nobody gets faster in the air than they left the ground (cm/s); 0: no jump. */
    float PaceMost() const { return Now == EStep::Flies ? FMath::Max(Left, FloatCm) : 0.f; }

    // ---- pure, for the tests ------------------------------------------------------------------------------
    /** How long the knees take before you are off (s), standing and out of a run. */
    static constexpr float StandS = .27f, RunS = .17f;
    /** What is left of your pace as you leave the ground, and from what pace on it is a leap off one foot (cm/s). */
    static constexpr float Keeps = .75f, RunsFrom = 120.f;
    /** What somebody who jumped on the spot can still drift by (cm/s). */
    static constexpr float FloatCm = 120.f;
    static float BendFor(float Pace) { return Pace >= RunsFrom ? RunS : StandS; }
    /** The pace ``T`` seconds into it, from ``Pace``. ``Kept``: what is left at the push (more, practiced: KerbsideAble.h). */
    static float PaceAt(float Pace, float T, float Kept = Keeps);
    /** Where in the captured move the body is: ``T`` s into the bend; in the air, rising at ``Rise`` of what it left with (-1 as it comes down where it left). */
    static float BendAt(const FKerbsideMove& Move, float T, float Takes);
    static float FlightAt(const FKerbsideMove& Move, float Rise);

private:
    EStep Now = EStep::None;
    const FKerbsideMove* Move = nullptr;
    FVector2D Way = FVector2D::ZeroVector;
    float For = 0.f, Pace = 0.f, Left = 0.f, At = 0.f, Eyes = 0.f, Dips = 0.f;
    /** The foot they push off with, and where on the ground it stands. */
    int32 Foot = INDEX_NONE;
    FVector Stands = FVector::ZeroVector;
    bool bStood = false;
};
