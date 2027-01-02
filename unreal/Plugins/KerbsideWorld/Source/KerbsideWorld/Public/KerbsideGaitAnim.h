#pragma once

#include "CoreMinimal.h"
#include "Animation/AnimInstance.h"
#include "Animation/AnimInstanceProxy.h"
#include "KerbsideClimbFit.h"
#include "KerbsideLimbs.h"
#include "KerbsideMoves.h"
#include "KerbsideSeat.h"
#include "KerbsideGaitAnim.generated.h"

class UAnimSequence;
class USkeletalMesh;

/** A body's own clips (people_setup.py puts Idle, Walk and Run beside each of the app's people). */
USTRUCT(BlueprintType)
struct FKerbsideGaitClips
{
    GENERATED_BODY()
    UPROPERTY(BlueprintReadOnly, Category="Kerbside|Gait") TObjectPtr<UAnimSequence> Idle = nullptr;
    UPROPERTY(BlueprintReadOnly, Category="Kerbside|Gait") TObjectPtr<UAnimSequence> Walk = nullptr;
    UPROPERTY(BlueprintReadOnly, Category="Kerbside|Gait") TObjectPtr<UAnimSequence> Run = nullptr;
    /** Stepping round on the spot, to the left and the right (the page's TurnLeft and TurnRight,
     *  the body's own turn taken out: whoever wears it does the turning). May be missing. */
    UPROPERTY(BlueprintReadOnly, Category="Kerbside|Gait") TObjectPtr<UAnimSequence> TurnLeft = nullptr;
    UPROPERTY(BlueprintReadOnly, Category="Kerbside|Gait") TObjectPtr<UAnimSequence> TurnRight = nullptr;
    bool IsValid() const { return Walk != nullptr; }
    /** The clips beside ``Mesh`` (its folder, or those above it: Folders). */
    static FKerbsideGaitClips Beside(const USkeletalMesh* Mesh);
    /** The folders a body's clips are looked for in, its own first: an outfit's lie with its person, five up. */
    static TArray<FString> Folders(const FString& Package);
    /** One clip beside ``Mesh`` by its name, or null. */
    static UAnimSequence* Clip(const USkeletalMesh* Mesh, const TCHAR* Name);
};

/** What the gait is made of at a moment: the shares of idle, walk and run (they sum to one). */
struct FKerbsideGaitWeights
{
    float Idle = 1.f, Walk = 0.f, Run = 0.f;
};

/**
 * A held pose without its trembling. The standing clips are generated ones, and shake: a head goes back on itself 11 to 18 times a
 * second, 1 to 5 mm a frame, where a captured one (SeatIdle, Crouch) does so by a tenth of that (31 December 2026, measured on the
 * people's own files). Each bone follows the clip through two easings, one after the other, which leaves the breath and the
 * shift of weight and nothing quicker.
 */
struct KERBSIDEWORLD_API FKerbsideQuietPose
{
    /** How fast it follows (1/s): standing, and in what is done standing still. */
    static constexpr float Standing = 3.f, Doing = 8.f;
    TArray<FTransform> Near, Shown;
    const void* Of = nullptr;
    float Since = 0.f;
    /** ``Pose`` of clip ``From`` made steady; from its own first pose on, for a new clip. */
    void Through(FCompactPose& Pose, const void* From, float Rate);
    /** One bone's step. Pure. */
    static void Step(FTransform& Near, FTransform& Shown, const FTransform& Now, float Share);
};

/** Evaluates the three clips and blends them, off the game thread. */
struct FKerbsideGaitProxy : public FAnimInstanceProxy
{
    FKerbsideGaitProxy() = default;
    explicit FKerbsideGaitProxy(UAnimInstance* Instance) : FAnimInstanceProxy(Instance) {}
    virtual void PreUpdate(UAnimInstance* Instance, float DeltaSeconds) override;
    virtual void Update(float DeltaSeconds) override;
    virtual bool Evaluate(FPoseContext& Output) override;

private:
    const UAnimSequence* Idle = nullptr;
    const UAnimSequence* Walk = nullptr;
    const UAnimSequence* Run = nullptr;
    const UAnimSequence* TurnLeft = nullptr;
    const UAnimSequence* TurnRight = nullptr;
    /** What they are doing over the gait, and what they did before it, while it is let go of. */
    const UAnimSequence* Act = nullptr;
    const UAnimSequence* ActAsked = nullptr;
    int32 ActNumber = 0;
    float ActTime = 0.f, ActFrom = 0.f, ActShown = 0.f, ActRate = 1.f, Mouth = 0.f;
    /** Whether what they do is the arms' alone, and how much of the legs is the walk's under it. */
    bool bActArms = false, bArmsAsked = false; float ActWalks = 0.f;
    bool bActOnce = false, bActHolds = false, bOnceAsked = false, bHoldsAsked = false;
    float Turning = 0.f, TurnShown = 0.f, TurnTime = 0.f;
    bool bTurnRight = false;
    float Speed = 0.f, Shown = 0.f, IdleTime = 0.f, Stride = 0.f;
    /** A move of the library over all of it (KerbsideMoves.h): the pose, how much of it is shown, and the one it came out of. */
    TSharedPtr<const FKerbsideWear, ESPMode::ThreadSafe> Wear;
    const FKerbsideMove* Move = nullptr;
    FKerbsideTurns Pose, Was;
    FKerbsideTouch Touch;
    TArray<FKerbsideTouch, TInlineAllocator<4>> Holds;
    FKerbsideSeatWarp Seat;
    FKerbsideClimbFit Climb;
    float LegShare = 1.f;
    float MoveTime = 0.f, MoveShare = 0.f, Mix = 1.f, MixFor = .16f, Curl = .3f;
    int32 MoveNumber = 0;
    bool bPosed = false;
    void WearMove(FPoseContext& Output);
    FKerbsideQuietPose StillIdle, StillAct;
    bool bTrembles = false, bTremblesAsked = false;
    /** The arms as they hang at one moment of the walk: the upper arm's turn in the body's own space, elbow and wrist in their parents'. */
    FQuat Hung[2][3];
    const UAnimSequence* HungOf = nullptr;
    void HangArms(FPoseContext& Output, float Share, float Walking);
    float Hang = 7.f, HungAt = -1.f;      // (degrees; and what Hung was made for)
    FKerbsideLimbs Limbs;
    FKerbsideLimbs::FBones LimbBones;
};

/**
 * The gait of one of the app's own bodies: idle, walk and run blended by how fast the body really
 * goes, the walk and the run in step with each other, each stride as long as the body's own. A
 * pooled person of the city and the player both wear it. (They had been single clips played one at
 * a time: each change of pace snapped to a new clip's first frame, and a body too slow for the
 * cut-off slid along in its idle.)
 */
UCLASS(Transient, NotBlueprintable)
class KERBSIDEWORLD_API UKerbsideGaitAnim : public UAnimInstance
{
    GENERATED_BODY()
public:
    UPROPERTY(Transient) FKerbsideGaitClips Clips;
    /** Speed over the ground, cm/s, and the body's scale (a taller person's stride is longer). */
    float Speed = 0.f, BodyScale = 1.f;
    /** How fast the body is turning, degrees a second (to the right positive): on the spot, it
     *  steps round on its feet. It used to spin on its heels like a figure on a turntable. */
    float Turning = 0.f;
    /** Where in the idle this body starts, seconds: so a crowd does not breathe as one. */
    float Start = 0.f;
    /** How open the mouth is, 0-1 (the recorded line's own, docs/163): turns the jaw's bone. */
    float Mouth = 0.f;

    /** What they are doing instead of walking or standing: one of build_crowd_outfits.mjs ACTS, or none.
     *  Asked for again it goes on; a blow, a fall or a punch is played through once. */
    void Do(FName Act);
    /** ``Act`` once from its start, whatever is asked for meanwhile. */
    void Once(FName Act);
    /** What is just begun is over in ``Seconds``, as far as a move can be hurried or slowed and still be one (0.6 to 2 times). */
    void PlayIn(float Seconds);
    float ActRate = 1.f;
    /** Whether this body has a clip of that name. */
    bool Has(FName Act);
    /** Hands and feet held to real things over the clip (a fence's top, a bicycle's grips); none, unless somebody asks. */
    FKerbsideLimbs Limbs;
    /** Played through once and not round again; and of those, held at its end (a fall). */
    static bool PlaysOnce(FName Act, bool& bHolds);
    /** Of those, what only the arms do: with a key held the legs walk on under it, and it takes no key from you. Pure. */
    static bool LeavesLegs(FName Act);
    /** How far in a captured move is begun (s). Pure. */
    static float StartsAt(FName Act);

    /** The paces the clips were made at, cm/s for a body at its own size (module 22 of the page). */
    static constexpr float WalkPace = 140.f, RunPace = 360.f;
    static FKerbsideGaitWeights WeightsFor(float SpeedCm);
    /** How much of the step turn to show (0-1): turning, and going too slowly to be walking a curve. */
    static float StepTurnFor(float SpeedCm, float TurningDegrees);
    /** The pace shown after ``Dt`` more of going at ``Asked``: in step with it, and stood still at once when it is over. Pure. */
    static float PaceAfter(float Shown, float Asked, float Dt);
    /** What is done standing, sitting or lying still, whose clip trembles (FKerbsideQuietPose). Pure. */
    static bool Trembles(FName Act);
    /** The arms hang as at this moment of the walk (a share of the stride), so much further out than there (degrees), and in the walk
     *  itself so much: clear of the clothes. (Standing, 158 of 208 hands were over 2 cm in their trousers or skirts; docs/199 has the
     *  rest.) */
    static constexpr float HangAt = .6f, HangOut = 7.f, WalkOut = 7.f;
    /** This body's own HangOut: yours wears closer trousers, and may have its hands nearer. */
    float Hang = HangOut;
    /** The page plays its step turns this much faster than they were made (module 26 WALK_TURN_MOVE_SPEED). */
    static constexpr float StepTurnRate = 1.5f;
    /** How far a mouth wide open turns the jaw (radians; npc-figures.mjs, the other way round in Unreal's axes). */
    static constexpr float JawOpen = -.15f;

    /** A move of the library, shown over everything else (KerbsideMoves.cpp keeps its time; one that is only held, HoldMove does). */
    const FKerbsideMove* Move = nullptr;
    float MoveTime = 0.f, MoveShare = 0.f, MixFor = .16f;
    /** The pose it comes out of is seen from a body turned so far to the left since, its hips over the new one's. */
    float MoveTurned = 0.f;
    /** How much of the legs is the move's (1), or the walk's under it (0). */
    float LegShare = 1.f;
    uint64 LegsToldAt = 0;
    bool bMoveJoined = false;
    int32 MoveNumber = 0;
    FKerbsideTouch Touch;
    /** The seat a move of sitting is made to fit (KerbsideSeat.h). */
    FKerbsideSeatWarp Seat;
    /** The fence a captured climb is made to fit (KerbsideClimbFit.h). */
    FKerbsideClimbFit Climb;
    /** What the hands and feet hold on to for as long as it is so (a bicycle's grips and pedals): FKerbsideWear::Hold. */
    TArray<FKerbsideTouch, TInlineAllocator<4>> Holds;
    TSharedPtr<const FKerbsideWear, ESPMode::ThreadSafe> Wear;
    const USkeletalMesh* WornBy = nullptr;
    /** The body made ready for the library, once; false for one that cannot wear it. */
    bool CanWear();
    void SetMove(const FKerbsideMove* To, float Time, float Share);
    /** One of the library asked for by Do(): kept going here, on the spot. */
    void HoldMove(float DeltaSeconds);
    const FKerbsideMove* Held = nullptr;
    bool bLed = false;
    /** On a flight of steps (KerbsideStairWalk.h): the move is the stair's stride, and the legs go by it, not by the clock. */
    bool bStairs = false;

    UPROPERTY(Transient) TMap<FName, TObjectPtr<UAnimSequence>> Acts;
    UPROPERTY(Transient) TObjectPtr<UAnimSequence> Doing = nullptr;
    FName DoingName;
    int32 DoingNumber = 0;
    double OnceUntil = 0.0;

protected:
    virtual FAnimInstanceProxy* CreateAnimInstanceProxy() override { return new FKerbsideGaitProxy(this); }
};
