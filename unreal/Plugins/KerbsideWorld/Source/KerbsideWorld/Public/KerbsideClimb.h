#pragma once

#include "CoreMinimal.h"
#include "Subsystems/WorldSubsystem.h"
#include "KerbsideClimb.generated.h"

class AKerbsideWalker;

/** What is in front of you, as it was measured there: a fence, a wall, a bin, a car (UKerbsideClimb::Look). All in cm. */
struct FKerbsideLedge
{
    /** On its face, at its top; and out of the face, towards you. */
    FVector Edge = FVector::ZeroVector;
    FVector2D Out = FVector2D(-1.0, 0.0);
    /** Your feet, how high its top is over them, and how thick it is there. */
    FVector Feet = FVector::ZeroVector;
    float Rise = 0.f, Thick = 0.f;
    /** How far its face stands out before that edge: a car's doors before its roof. */
    float Back = 0.f;
    /** Room for you on its top, and where; and beyond it, and where the ground is there. */
    bool bOnTop = false, bBeyond = false, bWire = false;
    /** Found out of a jump: ``Feet`` are in the air. */
    bool bAir = false;
    FVector Top = FVector::ZeroVector, Beyond = FVector::ZeroVector;
    /** Why there is nothing to climb, for the log. */
    const TCHAR* Not = nullptr;
    /** Whose face it is. */
    TWeakObjectPtr<const AActor> Of;
};

/** What will be done about it. */
enum class EKerbsideClimb : uint8 { None, Over, Up };

/** Where you are so far into it. */
struct FKerbsideClimbPose
{
    FVector Feet = FVector::ZeroVector;
    float Yaw = 0.f;
    /** 0 reaching, 1 up (or over in one), 2 down the far side, 3 falling the rest. */
    int32 Phase = 0;
    /** How much the hands are on the top and the feet on the face. */
    float Hands = 0.f, Soles = 0.f;
    /** The captured move this is the way of, and how far into it (s): body and pose are of one moment. Null: any that suits. */
    const TCHAR* Move = nullptr;
    float MoveAt = 0.f;
    bool bDone = false;
};

/**
 * Climbing (the owner, 30 December 2026: "the player isn't climbing"). Jump towards a fence, a wall, a bin or a car: its face
 * is found and its top measured, by what stops a walker and nothing else, and you go over it or on to it: hands on its own top,
 * feet on its own face, the body never through it. The web game's rules (docs/131-jump-stand-climb-stack.md, docs/city/
 * climb-route.mjs, stand-on.mjs): a top as thick as a foot is stood on, a thinner one gone over; what is higher than you can
 * catch is not begun, but for wire, which is held anywhere; and nowhere is landed where there is no room or no ground, or
 * whence it could not be climbed again. Both hands need hold of it at a shoulder's width: no post, pipe, strip or corner. A running jump that comes to a fence takes hold of it then.
 */
UCLASS()
class KERBSIDEWORLD_API UKerbsideClimb : public UTickableWorldSubsystem
{
    GENERATED_BODY()
public:
    virtual void Initialize(FSubsystemCollectionBase& Collection) override;
    virtual void Deinitialize() override;
    virtual void Tick(float DeltaTime) override;
    virtual TStatId GetStatId() const override;

    static bool IsUp(const UWorld* World);
    /** Space: begun, if there is something to climb. If not, the jump is yours, and what it brings you to in the air is taken hold of. */
    bool Jumped(AKerbsideWalker* Who);
    /** Each frame after that, for as long as it is wanted: taken hold of, as soon as it is in reach. */
    void Seek(AKerbsideWalker* Who, float Dt);
    /** Let go of, whatever it was. */
    void Forget() { WantFor = 0.f; End(false); }

    /** What is within ``ReachCm`` of the walker, on the way it goes or faces. */
    static bool Look(const AKerbsideWalker* Who, float ReachCm, FKerbsideLedge& Out, bool bAir = false);
    /** The same from anywhere: feet there, facing ``Ahead``. */
    static bool LookFrom(const AKerbsideWalker* Who, const FVector& Feet, const FVector2D& Ahead, float ReachCm, FKerbsideLedge& Out, bool bAir = false);
    /** What is done about it: None where it is too high, or there is nowhere to come down. Pure. */
    static EKerbsideClimb Decide(const FKerbsideLedge& Ledge, float MoreCm = 0.f);   // (``MoreCm``: higher than everybody, once you have learned to)
    /** Where you are ``Seconds`` into it. Pure. */
    static FKerbsideClimbPose At(const FKerbsideLedge& Ledge, EKerbsideClimb How, float Seconds);
    /** How high the hips were over the edge in that move just then (cm, somebody of 1.75 m), for the tests. */
    static float HipsOver(const TCHAR* Move, float Seconds);
    /** How far a top can be over the feet: caught by a standing jump (a reach of 2.17 m and half a metre), or climbed by its wire. */
    static float Highest(bool bWire) { return bWire ? 420.f : 262.f; }

    /** Lower than this is stepped or hopped on to; so thick is stood on (the page's STAND thin_m). */
    static constexpr float LeastCm = 32.f, StandCm = 22.f;
    /** In the air: a thin one is gone over by a hand on it, however near its top the feet are; lower, they are clear of it. */
    static constexpr float AirLeastCm = 3.f;
    /** One this low is gone over in one go, a hand on it. */
    static constexpr float VaultCm = 118.f;
    /** One this low is stepped over, a leg at a time: as high as somebody small still lifts a knee over (docs/213-body.md). */
    static constexpr float StepCm = 44.f;
    /** And from one this high nobody drops: the far side is hung on, and climbed down. */
    static constexpr float DropCm = 270.f;
    /** Hung by the hands, the feet are so far under them. */
    static constexpr float HangCm = 205.f;
    /** Either hand holds so far from the middle, and is so broad to either side of that; and so far you step aside for both to have hold. */
    static constexpr float HandsCm = 24.f, HandCm = 5.f, SideCm = 12.f;

private:
    /** On with it, before anyone's own tick: the body is moved and its pose made in the same frame. */
    void Step(float DeltaTime);
    FDelegateHandle Each;
    void Begin(AKerbsideWalker* Who, const FKerbsideLedge& Ledge, EKerbsideClimb How);
    void End(bool bLand);
    void Show(AKerbsideWalker* Who, const FKerbsideClimbPose& Pose, float DeltaTime);

    TWeakObjectPtr<AKerbsideWalker> Who;
    FKerbsideLedge Ledge;
    EKerbsideClimb How = EKerbsideClimb::None;
    float For = 0.f, WantFor = 0.f;
public:
    /** Off the ground now: what is there is taken hold of (KerbsideJump.h, whose knees bend between Space and this). */
    void WantHold() { WantFor = 1.2f; }
private:
    int32 Phase = INDEX_NONE;
    /** The move's own time is given it from here (UKerbsideGaitAnim::bLed). */
    bool bLeads = false;
};
