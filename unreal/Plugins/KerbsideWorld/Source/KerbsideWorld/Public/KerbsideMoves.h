#pragma once

#include "CoreMinimal.h"
#include "Engine/DataAsset.h"
#include "Subsystems/WorldSubsystem.h"
#include "KerbsideMoves.generated.h"

class AKerbsideLiveCity;
class AKerbsideWalker;
class FJsonObject;
class UKerbsideGaitAnim;
class USkeletalMesh;
class USkeletalMeshComponent;

/** The library of captured moves as it lies in the project: tools/moves/build.py's moves.bin, brought in whole by
 *  tools/unreal/moves_setup.py. One for every body: what is stored is how each joint is turned, not a clip for one skeleton. */
UCLASS(BlueprintType)
class KERBSIDEWORLD_API UKerbsideMoveBook : public UDataAsset
{
    GENERATED_BODY()
public:
    UPROPERTY() TArray<uint8> Bytes;
    /** Read from a file; how many moves are in it, 0 if it is none. */
    UFUNCTION(BlueprintCallable, Category="Kerbside|Moves") int32 ReadFile(const FString& File);
};

/** How a blow ends for whoever it is thrown at. */
enum class EKerbsideEnd : uint8 { Hit, Hard, Fall, Behind, Block, Dodge, Miss, Cuff };

/** One captured move (docs/199-fight.md; places in metres for a body 1.75 m tall: x to its left, y up, z ahead). */
struct FKerbsideMove
{
    FName Id, With, Group, Limb, Zone;
    int32 From = 0, Frames = 0;
    float Seconds = 0.f, Early = 0.f, HitAt = -1.f, Tool = 0.f, Lies = 0.f, MeetYaw = 0.f, GripAt = -1.f, GripAlong = .5f, GoesYaw = 0.f;
    /** A jump: when it leaves the ground, is at its highest, and is down (s). */
    float JumpOff = 0.f, JumpTop = 0.f, JumpDown = 0.f;
    bool bLoop = false, bHold = false, bBoth = false, bLies = false;
    FVector HitPlace = FVector::ZeroVector, Goes = FVector::ZeroVector;
    FVector2D MeetAt = FVector2D::ZeroVector;
    FName GripHand, GripOn, On;
};

/** A blow and one thing it brings: how the two stand (m, for two of 1.75 m) and when the other's part begins. */
struct FKerbsideMovePair
{
    int32 A = INDEX_NONE, B = INDEX_NONE;
    EKerbsideEnd End = EKerbsideEnd::Hit;
    FName Zone;
    float Apart = 1.f, Aside = 0.f, High = 0.f, At = 0.f, Turn = 180.f;
};

/** A pose: the hips' place (in legs) and each of the 22 joints' turn from the captures' T-pose. */
struct FKerbsideTurns
{
    FVector Hips = FVector::ZeroVector;
    FQuat Q[22];
    /** From one to another. */
    static FKerbsideTurns Mixed(const FKerbsideTurns& A, const FKerbsideTurns& B, float K);
    /** Seen by a body turned ``Degrees`` (to its left) from the one it is a pose of. */
    FKerbsideTurns Turned(float Degrees) const;
};

/** A body as it is: its 22 joints' places (m in its own size: left, up, ahead of where it stands) and turns from the captures' T-pose. */
struct FKerbsidePose { FVector At[22]; FQuat Q[22]; };

/** From the middle of a body out to its skin or its clothes at the places where it is struck (m): tools/moves/touch.py --girth. */
struct FKerbsideGirth
{
    enum ESpot : int32 { Head, Chin, SideL, SideR, Nape, Chest, Breast, Belly, RibsL, RibsR, Back, Blade, Fore, Num };
    float M[Num] = { .128f, .128f, .075f, .075f, .083f, .135f, .145f, .135f, .145f, .145f, .125f, .13f, .045f };
};

/** The way over the ground up to a moment of a move: to the left, up, ahead (legs), and the turn to the left (radians). */
struct FKerbsideWent { FVector At = FVector::ZeroVector; float Turn = 0.f; };

/** The moves, read. */
class KERBSIDEWORLD_API FKerbsideMoves
{
public:
    static constexpr int32 Joints = 22;
    enum EJoint : int32 { Hips, LeftUpLeg, LeftLeg, LeftFoot, LeftToe, RightUpLeg, RightLeg, RightFoot, RightToe, Spine, Spine1, Spine2, Neck, Head, LeftShoulder, LeftArm, LeftForeArm, LeftHand, RightShoulder, RightArm, RightForeArm, RightHand };
    static const int32 Parent[Joints];
    static const TCHAR* const Names[Joints];
    static int32 JointOf(FName Name);
    static bool IsLeft(FName Limb) { const int32 J = JointOf(Limb); return J == LeftHand || J == LeftFoot; }
    /** The project's own (or -KerbsideMoves=<moves.bin>), read once; null where there is none. Game thread. */
    static const FKerbsideMoves* Get();
    static bool Read(TConstArrayView<uint8> Bytes, FKerbsideMoves& Out);
    const FKerbsideMove* Find(FName Id) const { const int32* I = ByName.Find(Id); return I ? &Moves[*I] : nullptr; }
    int32 IndexOf(FName Id) const { const int32* I = ByName.Find(Id); return I ? *I : INDEX_NONE; }
    /** The pose and the way gone at ``T`` seconds of a move. Any thread. */
    void Sample(const FKerbsideMove& Move, float T, FKerbsideTurns& Out, FKerbsideWent* Went = nullptr) const;
    TArray<FKerbsideMove> Moves;
    TArray<FKerbsideMovePair> Pairs;
    /** How thick each of the city's people is, by the name of their mesh; one nobody measured is as thick as most. */
    FKerbsideGirth GirthOf(const class USkeletalMesh* Mesh) const;
    TMap<FString, FKerbsideGirth> Girths;
    /** From what somebody sits on up to the middle of their hips (m, their own size): touch.py --under. */
    float UnderOf(const class USkeletalMesh* Mesh) const;
    TMap<FString, float> Unders;
    /** The height of the captures' ankle, in legs. */
    float Ankle = .09f;
    void Name() { ByName.Reset(); for (int32 I = 0; I < Moves.Num(); ++I) ByName.Add(Moves[I].Id, I); }
private:
    TMap<FName, int32> ByName;
    TArray<uint8> Frames;
    static constexpr int32 Stride = 7 * 4 + Joints * 4 * 2;
};

/** What a hand or a foot is to meet just now, in the body's own space (m). */
struct FKerbsideTouch { int32 Limb = INDEX_NONE; FVector Tip = FVector::ZeroVector, Want = FVector::ZeroVector, WantOther = FVector::ZeroVector; float Share = 0.f, MostM = .3f; bool bBoth = false, bGrasp = false;
    /** For one that is held on to (FKerbsideWear::Hold): how the hand or the foot is turned there. */
    FQuat Turn = FQuat::Identity; };

/** A body made ready to wear any of them: its bones stood in the captures' T-pose once (docs/city/hoops/wear.mjs, in Unreal's axes). */
class KERBSIDEWORLD_API FKerbsideWear
{
public:
    /** Null for a body without the app's bones (a MetaHuman). Game thread; kept for as long as the game runs. */
    static TSharedPtr<const FKerbsideWear, ESPMode::ThreadSafe> For(const USkeletalMesh* Mesh);
    static TSharedPtr<const FKerbsideWear, ESPMode::ThreadSafe> Make(const struct FReferenceSkeleton& Ref);
    /** Where the joints are for a pose (m in the body's own size, from the ground under where it stands: left, up, ahead). */
    void Places(const FKerbsideMoves& Book, const FKerbsideTurns& Pose, FVector (&Out)[22]) const;
    /** A bone's turn in the body's own space for a pose, ``Curl`` the fingers of its hand closed so far; false: a bone that is let be. */
    bool TurnOf(int32 Bone, const FKerbsideTurns& Pose, float Curl, FQuat& Out) const;
    FVector HipsAt(const FKerbsideMoves& Book, const FKerbsideTurns& Pose) const;
    /** The same with the turns, and the pose a body is really in just now, read off its bones. */
    void Pose(const FKerbsideMoves& Book, const FKerbsideTurns& Turns, FKerbsidePose& Out) const;
    bool Stood(const class USkeletalMeshComponent* Body, FKerbsidePose& Out) const;
    /** The joint before the hand or the foot bent, and the one before that turned, for the tip of ``Limb`` to be at ``Want``. */
    void Reach(const FKerbsideMoves& Book, FKerbsideTurns& Pose, int32 Limb, const FVector& Tip, const FVector& Want, float Share, float MostM = .3f) const;
    /** Hands and feet that hold on to something, each by Reach: the back bowed forward first as far as the arms need to get there, and
     *  the toes let down where a leg is too short. Returns how far it is bowed (radians). */
    float Hold(const FKerbsideMoves& Book, FKerbsideTurns& Pose, TConstArrayView<FKerbsideTouch> Held) const;
    /** A place in the body's component (cm) as the moves have it (m: left, up, ahead). */
    FVector FromBody(const FVector& Component) const;
    FVector ToBody(const FVector& Place) const;
    /** A whole arm to a hold, the wrist straight: the middle of the palm at ``Want``, the elbow out to its side, clear of their own clothes. */
    void Grasp(const FKerbsideMoves& Book, FKerbsideTurns& Pose, int32 Limb, const FVector& Want, float Share) const;
    static constexpr float PalmM = .068f;
    float Leg = .86f, Ankle = .08f, Tall = 1.75f;
    int32 HipsBone = INDEX_NONE;
    FVector Offsets[22];
    int32 BoneOf[22];
private:
    struct FBone { int8 Joint = -1, Under = -1, Knuckle = 0, Finger = 0; bool bThumb = false, bLeft = false; FQuat Ref = FQuat::Identity; };
    TArray<FBone> Bones;
    float Face = 0.f;
};


/** How two people stand, for choosing a blow by. */
struct FKerbsideStand
{
    float ApartM = 1.f;
    /** How far the other is turned away from looking at them (degrees, 0-180). */
    float AwayDeg = 0.f;
    float SizeA = 1.f, SizeB = 1.f;
    /** How far there is behind the other before a wall (m). */
    float RoomM = 10.f;
    bool bTool = false, bShoveOnly = false;
    /** Pairs already tried for these two and found out of the arm's reach. */
    TArray<int32> Not;
};

/** Everybody who is in a captured move just now (docs/199-fight.md). */
UCLASS()
class KERBSIDEWORLD_API UKerbsideMoves : public UWorldSubsystem
{
    GENERATED_BODY()
public:
    static UKerbsideMoves* In(const UWorld* World);
    virtual void Initialize(FSubsystemCollectionBase& Collection) override;
    virtual void Deinitialize() override;
    /** Before anyone's own tick: a body and the pose it is in are of one and the same moment, or its feet tremble. */
    void Step(float DeltaSeconds);

    // ---- for everyone ---------------------------------------------------------------------------------
    /** One move of the library by whoever, once from its start (a loop, or one that is held: till Stop). The body goes where
     *  the captured one went. False where there is no such move, or the body cannot wear it. */
    bool Play(AActor* Who, FName Id);
    /** Two people captured together, ``B`` where they stand and ``A`` beside them as they were. ``bCut``: put there at once (behind a cut of the camera). */
    bool PlayTwo(AActor* A, AActor* B, FName Id, bool bCut = false);
    /** Knocked off their feet by what came the way ``Way`` (degrees): down by a captured fall out of the pose they are in, carried to ``To``
     *  (where the hips come to lie; no further than there is room), held there, and up again by a captured way up: you a moment after, someone
     *  of the city when the city has them up (Leads). False: they are down already, or the body has no moves. */
    bool Knock(AActor* Who, float Way, const FVector2D& To);
    /** Which fall, for one who faces ``Facing``, and the way its captured body faced for it to go the way of the blow. Pure. */
    static FName FallFor(float Facing, float Way, float& OutYaw);
    void Stop(const AActor* Who, float Fade = .2f);
    bool IsActing(const AActor* Who) const;
    /** Whether the keys are to be let be: in a move that has not got to where it may be left. ``bMoves``: a key is down, and where it may, it ends. */
    bool HoldsKeys(const AActor* Who, bool bMoves);
    /** A move whose body is its own again is let go of, for something else that takes it (a jump). */
    void GiveWay(const AActor* Who);

    // ---- a fight ----------------------------------------------------------------------------------------
    /** X: a blow at whoever is in front, or at the air. False where the body has no moves: it is struck as it was before. */
    bool Strike(AKerbsideWalker* You, bool bTool);
    /** What the city says of the people about (play.fight). */
    void Read(const TSharedPtr<FJsonObject>& Fight);
    /** Someone of the city in a move: where they are, instead of where the city has them. False: they are not. */
    /** ``Sent``: where the city has them. Once they are over what struck them and it has them elsewhere, they are its again. */
    bool Leads(const FString& Person, FName Act, float Lift, const FVector2D& Sent, FVector2D& At, float& Yaw);
    /** Someone in a move is drawn to its end, though the city has just let go of them. */
    bool Keeps(const FString& Person) const { return Acting.ContainsByPredicate([&Person](const FActing& P) { return !P.bYou && !P.bFallen && P.Person == Person; }); }
    /** Room is kept round two who fight, or one who is taken down: the middle of them, and how far from it whoever is not one of them stays (cm). */
    bool RoomFor(const FString& Person, const FVector2D& From, FVector2D& Middle, float& Room) const;
    /** A step of someone who is to stay so far off: round it, or, too near already, out of it at a walk. */
    static FVector2D KeepOff(const FVector2D& From, const FVector2D& To, const FVector2D& Middle, float Room, float Dt);
    /** The camera is on it, not on what you see: nothing is written over the picture, and no answer is taken. */
    bool IsShot() const { return Scene.Step == 1 || Scene.Step == 2; }
    /** You are shown being taken down. */
    bool IsScene() const { return Scene.Step > 0; }
#if !UE_BUILD_SHIPPING
    /** For pictures: a blow of yours, or of whoever is nearest ("they"), that ends as said; or a take-down by them ("down"). */
    void ShowOff(const FString& What, const FString& End, FName Only, float Stands);
#endif

    // ---- pure, for the tests ------------------------------------------------------------------------------
    /** The pair for how they stand and how it is to end: the one with the least to step, not one of the last few. */
    static int32 Choose(const FKerbsideMoves& Book, const FKerbsideStand& Stand, EKerbsideEnd End, TConstArrayView<FName> Recent, FRandomStream& Dice, FName Only = NAME_None);
    /** How a blow is to end: ``Block`` and ``Dodge`` as the city has them, ``Edge`` who is the stronger (-1 to 1, + the striker). */
    static EKerbsideEnd EndFor(float Roll, float Block, float Dodge, float Edge, bool bSeen);
    /** Where A and B stand for a pair, from where they are: B stays (or gives a step), A comes. Yaws in Unreal's degrees. */
    struct FPlaces { FVector2D A, B; float YawA = 0.f, YawB = 0.f, Seconds = 0.f; };
    static FPlaces PlacesFor(float Apart, float Aside, float Turn, const FVector2D& A, float YawA, const FVector2D& B, float YawB);
    /** One of the two of a blow: their body, how big it is drawn, how thick it is, and how they stand before it. */
    struct FFighter { const FKerbsideWear* Wear = nullptr; float Scale = 1.f; FKerbsideGirth Girth; FKerbsidePose Stand; };
    /** Where on B a blow lands ``T`` seconds into it, in B's own size and from where B is then: on the skin or the clothes of the body
     *  (``High``: how high the blow comes, in B's own size) as it is drawn at that moment (still standing, or so far into the captured one). Two for a push with both hands: under the
     *  striking hand, and under the other. One that is slipped: a hand's breadth before where they were. ``More``: so far out from the skin. */
    static int32 Marks(const FKerbsideMoves& Book, const FKerbsideMovePair& Pair, const FFighter& B, float T, float High, FVector (&Out)[2], float More = 0.f);
    /** How far ahead of A and to A's left B has to begin (m) for this arm to come to this body as the blow lands, and how much the arm
     *  at its longest still leaves (more than MissMostM: another blow is chosen); ``High``: how high it comes, in B's own size. */
    struct FFit { float Apart = 1.f, Aside = 0.f, Miss = 0.f, High = 1.2f; };
    static constexpr float MissMostM = .04f;
    /** An officer behind somebody (a pair that ends "cuff"): how far, so that nothing but the hands touches. */
    static FFit Behind(const FKerbsideMoves& Book, const FKerbsideMovePair& Pair, const FFighter& A, const FFighter& B);
    /** And their hands ``T`` seconds in: B's wrists, brought up and back to where A's arms get to (in B's own size), and A's palms on them (in A's). */
    static void Hold(const FKerbsideMoves& Book, const FKerbsideMovePair& Pair, const FFighter& A, const FFighter& B, const FFit& Set, float T, FVector (&Wrists)[2], FVector (&Palms)[2]);
    static FFit Fit(const FKerbsideMoves& Book, const FKerbsideMovePair& Pair, const FFighter& A, const FFighter& B);
    /** How high the strike has to be lifted for the other's height (m). */
    static float LiftFor(const FKerbsideMoves& Book, const FKerbsideMovePair& Pair, float SizeA, float SizeB);
    /** The furthest anybody steps up for a blow, how long they may take over it. */
    static constexpr float StepMostM = 1.25f, StepMostS = .3f;
    /** Nobody else comes nearer to two who fight than this (cm). */
    static constexpr float RoomCm = 150.f;

private:
    struct FActing
    {
        TWeakObjectPtr<AActor> Who;
        TWeakObjectPtr<USkeletalMeshComponent> Body;
        TSharedPtr<const FKerbsideWear, ESPMode::ThreadSafe> Wear;
        /** One of the city's, by their id; empty: you. */
        FString Person;
        const FKerbsideMove* Move = nullptr;
        /** Where the move begins, and the small steps there from where they were. */
        FVector2D At = FVector2D::ZeroVector, From = FVector2D::ZeroVector, Now = FVector2D::ZeroVector;
        float Yaw = 0.f, FromYaw = 0.f, NowYaw = 0.f, Z = 0.f;
        /** When they set off, when they are there, when the move begins and how far in (world seconds). */
        double Set = 0.0, There = 0.0, Begins = 0.0, Ends = 0.0;
        float In = 0.f;
        int32 Bout = INDEX_NONE;
        bool bA = false, bBegun = false, bLetGo = false, bRises = false, bFallen = false, bYou = false, bGotUp = false;
        float Fade = .2f;
        /** Thrown (Knock): so much further than the captured body went, in so long; turned so far from the fall's own way as it began, and how
         *  long the pose they were in takes to go over into it. */
        FVector2D Thrown = FVector2D::ZeroVector;
        float ThrownFor = 0.f, Spun = 0.f, InFor = 0.f;
        /** From when on whoever it is may do something else (0: not before its end), from when on a move has you that left you your legs till
         *  then, and how much quicker it is played up to where (KerbsideBlowTime.h). */
        double Free = 0.0, Takes = 0.0;
        float Rate = 1.f, RateTo = 0.f;
        /** It is only shown: the body goes where its keys have it, the legs are the walk's, and the arms finish what they began. */
        bool bRides = false;
        float Into(double When) const;
        bool IsFree(double When) const { return bRides || (Takes > 0.0 && When < Takes) || (Free > 0.0 && When >= Free && !bFallen && !bGotUp); }
    };
    struct FBout
    {
        int32 Number = 0;
        TWeakObjectPtr<AActor> A, B;
        FKerbsideMovePair Pair;
        const FKerbsideMove* Blow = nullptr;
        double Lands = 0.0;
        bool bTold = false, bYours = false, bTwo = false;
        /** The one it is thrown at, as they stood till it came. */
        FFighter Other, Mine;
        FFit Set;
        /** How high it comes, in their own size. */
        float High = 0.f;
        /** What it lands on, kept from then on. */
        FVector Mark[2] = { FVector::ZeroVector, FVector::ZeroVector };
        bool bMarked = false;
        /** Where it was to be thrown from, and where the other was to stand: whoever walks off is gone after, so far. */
        FVector2D FromAt = FVector2D::ZeroVector, ToAt = FVector2D::ZeroVector;
    };
    struct FNear { float Block = 0.f, Dodge = 0.f, Strength = 50.f; bool bChild = false; };
    struct FFoe { FString Id; bool bPush = false; double Next = 0.0; };
    struct FScene
    {
        int32 Step = 0, Number = 0;
        double Since = 0.0;
        /** Shown for a picture: the city knows nothing of it. */
        bool bOnlyShown = false;
        FString Officer;
        TWeakObjectPtr<class ACameraActor> Camera;
        FVector Look = FVector::ZeroVector, Eye = FVector::ZeroVector;
        /** Who stood between the camera and the two of you, not drawn for as long as they do. */
        TArray<TPair<FString, TWeakObjectPtr<AActor>>> Hidden;
    };

    FActing* ActingOf(const AActor* Who);
    const FActing* ActingOf(const AActor* Who) const;
    FActing* Begin(AActor* Who, const FKerbsideMove* Move, const FVector2D& At, float Yaw, double Begins, float In);
    bool Fight(AActor* A, AActor* B, bool bYours, bool bTool, bool bPush);
    /** At the air: what is there to be hit is the city's to find (play-blows.mjs). */
    void Air(AKerbsideWalker* You, bool bTool);
    void Drive(FActing& P, double Now, float Dt);
    /** One who is struck at somebody who walks off: after them, or past them. */
    void Follow(FBout& Bout, double Now);
    /** The furthest a blow goes after one who walks out of it (cm). */
    static constexpr double FollowCm = 60.0;
    void Touches(double Now);
    void Finish(FActing& P);
    void ComeAtYou(double Now);
    void Tell(const FBout& Bout);
    void RunScene(double Now, float Dt);
    void Shot(int32 Which);
    /** Who else stands on the way from the camera to what it looks at. */
    TArray<TPair<FString, AActor*>> InTheWay(const FVector& Eye, const FVector& Look) const;
    void ClearView();
    /** A body for Fit and Behind, as it stands now. */
    FFighter FighterOf(const AActor* Who) const;
    void EndScene();
    /** Held at the end of a fall: up again. */
    void Rise(FActing& P, double Now);
    /** Whoever is in front of you to be struck, or null. */
    AActor* InFront(const AKerbsideWalker* You, bool bTool) const;
    AActor* BodyOf(const FString& Person) const;
    FString PersonOf(const AActor* Who) const;
    float SizeOf(const AActor* Who) const;
    FVector WorldOf(const FActing& P, const FVector& Place) const;
    FVector Placed(const FActing& P, const FVector2D& At, float Yaw, const FVector& Place) const;
    FVector InBody(const FActing& P, const FVector& World) const;
    float RoomBehind(const AActor* From, const AActor* Who, float FarCm) const;
    static UKerbsideGaitAnim* GaitOf(const AActor* Who);

    FDelegateHandle Each;
    TArray<FActing> Acting;
    TArray<FBout> Bouts;
    TMap<FString, FNear> Near;
    TArray<FFoe> Foes;
    TArray<FName> Recent;
    FScene Scene;
    /** What of this blow the log has been told (KerbsideGapLog.h). */
    int32 GapSaid = 0;
    int32 Numbers = 0, AskedLast = 0, SceneDone = 0, KnockedLast = 0;
    double PressedAt = -10.0;
    bool bPressedTool = false;
    FRandomStream Dice{ 71 };
    /** The moves' own time: the world's, less what they were stood still for a picture. */
    double Clock() const;
    double Stood = 0.0, StandAt = 0.0;
    float StandFor = 0.f;
    bool bSaid = false, bAsked = false;
    /** What a picture asks for (ShowOff). */
    EKerbsideEnd AskedEnd = EKerbsideEnd::Hit;
    FName AskedMove;
};
