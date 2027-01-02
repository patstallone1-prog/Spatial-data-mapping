#include "KerbsideGaitAnim.h"

#include "Animation/AnimSequence.h"
#include "Animation/AnimationPoseData.h"
#include "Animation/AnimNodeBase.h"
#include "AnimationRuntime.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/SkeletalMesh.h"
#include "Engine/World.h"
#include "Misc/PackageName.h"

TArray<FString> FKerbsideGaitClips::Folders(const FString& Package)
{
    // (Six: an outfit of someone's is five folders under them, People/male_01/looks/male_01_2/male_01_2/SkeletalMeshes.
    // With four, every outfit was found to have no clips, and everyone went out in what they came in.)
    TArray<FString> Out;
    FString Folder = FPackageName::GetLongPackagePath(Package);
    for (int32 Up = 0; Up < 6 && Folder.Len() > 6; ++Up)
    {
        Out.Add(Folder);
        Folder = FPackageName::GetLongPackagePath(Folder);
    }
    return Out;
}

UAnimSequence* FKerbsideGaitClips::Clip(const USkeletalMesh* Mesh, const TCHAR* Name)
{
    if (!Mesh) return nullptr;
    for (const FString& Folder : Folders(Mesh->GetPackage()->GetName()))
    {
        const FString Path = FString::Printf(TEXT("%s/%s"), *Folder, Name);
        if (FPackageName::DoesPackageExist(Path))
        {
            UAnimSequence* Sequence = Cast<UAnimSequence>(FSoftObjectPath(FString::Printf(TEXT("%s.%s"), *Path, Name)).TryLoad());
            // (A clip made for another skeleton cannot pose this body: better none than a T.)
            return Sequence && Sequence->GetSkeleton() == Mesh->GetSkeleton() ? Sequence : nullptr;
        }
    }
    return nullptr;
}

FKerbsideGaitClips FKerbsideGaitClips::Beside(const USkeletalMesh* Mesh)
{
    FKerbsideGaitClips Found;
    if (!Mesh) return Found;
    Found.Idle = Clip(Mesh, TEXT("Idle"));
    Found.Walk = Clip(Mesh, TEXT("Walk"));
    Found.Run = Clip(Mesh, TEXT("Run"));
    Found.TurnLeft = Clip(Mesh, TEXT("TurnLeft"));
    Found.TurnRight = Clip(Mesh, TEXT("TurnRight"));
    return Found;
}

bool UKerbsideGaitAnim::PlaysOnce(FName Act, bool& bHolds)
{
    static const FName Fall(TEXT("Fall")), Head(TEXT("HitHead")), Chest(TEXT("HitChest")), Cross(TEXT("PunchCross")), Up(TEXT("GetUp")), Vault(TEXT("Vault")), Throw(TEXT("Throw")), Lift(TEXT("PickUpFloor")), Swing(TEXT("SwingHeld")), Shot(TEXT("Shoot")), Load(TEXT("Reload")), Give(TEXT("HandOver")), Cast(TEXT("Cast")), Box(TEXT("LiftBox")), Down(TEXT("SetDown")), Reach(TEXT("ReachUp")), Shelf(TEXT("PutOnShelf"));
    // (Climbing: KerbsideClimb.cpp. A hang and a catch are kept up till the body goes on.)
    static const TSet<FName> Climbs = { TEXT("ClimbUp"), TEXT("ClimbDown"), TEXT("StepOver"), TEXT("FenceVault"), TEXT("FenceClimb"), TEXT("FenceUp"), TEXT("WallPullUp"), TEXT("Land") }, Held = { TEXT("JumpCatch") };
    if (Climbs.Contains(Act) || Held.Contains(Act)) { bHolds = Held.Contains(Act); return true; }
    bHolds = Act == Fall;
    return bHolds || Act == Head || Act == Chest || Act == Cross || Act == Up || Act == Vault || Act == Throw || Act == Lift || Act == Swing || Act == Shot || Act == Load || Act == Give || Act == Cast || Act == Box || Act == Down || Act == Reach || Act == Shelf;
}

bool UKerbsideGaitAnim::LeavesLegs(FName Act)
{
    static const TSet<FName> Arms = { TEXT("PunchJab"), TEXT("PunchHook"), TEXT("PunchCross"), TEXT("SwingHeld"), TEXT("Throw"), TEXT("HandOver"), TEXT("ReachUp"), TEXT("PutOnShelf") };
    return Arms.Contains(Act);
}

float UKerbsideGaitAnim::StartsAt(FName Act)
{
    // (It was captured taking the box from over the head: from where it is carried, on.)
    return Act == FName(TEXT("SetDown")) ? 1.05f : 0.f;
}

void UKerbsideGaitAnim::Once(FName Act)
{
    OnceUntil = 0.0;
    DoingName = NAME_None;
    Do(Act);
    // (One of the library's, on the spot: whoever asked carries the body, up a fence.)
    if (Held) { Move = nullptr; OnceUntil = GetWorld() ? GetWorld()->GetTimeSeconds() + (Held->bHold ? 0.0 : Held->Seconds) : 0.0; }
    if (Doing) { ++DoingNumber; OnceUntil = GetWorld() ? GetWorld()->GetTimeSeconds() + Doing->GetPlayLength() - StartsAt(Act) : 0.0; }
}

void UKerbsideGaitAnim::PlayIn(float Seconds)
{
    if ((!Doing && !Held) || Seconds <= 0.f) return;
    const float Long = Doing ? static_cast<float>(Doing->GetPlayLength()) - StartsAt(DoingName) : Held->Seconds;
    ActRate = FMath::Clamp(Long / Seconds, .6f, 2.f);
    if (OnceUntil > 0.0 && GetWorld()) OnceUntil = GetWorld()->GetTimeSeconds() + Long / ActRate;
}

bool UKerbsideGaitAnim::Has(FName Act)
{
    const TObjectPtr<UAnimSequence>* Had = Acts.Find(Act);
    if (!Had) { const USkeletalMeshComponent* Body = GetSkelMeshComponent(); Had = &Acts.Add(Act, FKerbsideGaitClips::Clip(Body ? Body->GetSkeletalMeshAsset() : nullptr, *Act.ToString())); }
    if (*Had) return true;
    const FKerbsideMoves* Book = FKerbsideMoves::Get();
    return Book && Book->Find(Act) && CanWear();
}

void UKerbsideGaitAnim::Do(FName Act)
{
    if (GetWorld() && GetWorld()->GetTimeSeconds() < OnceUntil) return;
    if (Act == DoingName) return;
    DoingName = Act; ActRate = 1.f;
    Doing = nullptr;
    Held = nullptr;
    if (Act.IsNone()) return;
    const TObjectPtr<UAnimSequence>* Had = Acts.Find(Act);
    if (!Had)
    {
        const USkeletalMeshComponent* Body = GetSkelMeshComponent();
        Had = &Acts.Add(Act, FKerbsideGaitClips::Clip(Body ? Body->GetSkeletalMeshAsset() : nullptr, *Act.ToString()));
    }
    Doing = *Had;
    if (Doing) ++DoingNumber;
    // (No clip of their own by that name: one of the library's, which every body can wear.)
    else if (const FKerbsideMoves* Book = FKerbsideMoves::Get()) Held = CanWear() ? Book->Find(Act) : nullptr;
}

bool UKerbsideGaitAnim::CanWear()
{
    const USkeletalMeshComponent* Body = GetSkelMeshComponent();
    const USkeletalMesh* Mesh = Body ? Body->GetSkeletalMeshAsset() : nullptr;
    if (Mesh != WornBy) { WornBy = Mesh; Wear = Mesh ? FKerbsideWear::For(Mesh) : nullptr; }
    return Wear.IsValid();
}

void UKerbsideGaitAnim::SetMove(const FKerbsideMove* To, float Time, float Share)
{
    if (!Move) LegShare = 1.f;
    if (To && To != Move) { ++MoveNumber; Touch = FKerbsideTouch(); Holds.Reset(); }
    Move = To; MoveTime = Time; MoveShare = Share;
}

void UKerbsideGaitAnim::HoldMove(float DeltaSeconds)
{
    if (bLed || bStairs) return;
    // (Told when they walk off: the legs are the gait's then.)
    const bool bOn = Held && (Speed < 30.f || (GetWorld() && GetWorld()->GetTimeSeconds() < OnceUntil));
    if (bOn && Move != Held) { SetMove(Held, 0.f, MoveShare); MixFor = .2f; }
    else if (Move) MoveTime += DeltaSeconds * (Move == Held ? ActRate : 1.f);
    MoveShare = FMath::FInterpConstantTo(MoveShare, bOn && (Held->bLoop || Held->bHold || MoveTime < Held->Seconds - .2f) ? 1.f : 0.f, DeltaSeconds, 5.f);
    if (!bOn && MoveShare <= 0.f) { Move = nullptr; Holds.Reset(); }
}

FKerbsideGaitWeights UKerbsideGaitAnim::WeightsFor(float SpeedCm)
{
    FKerbsideGaitWeights W;
    // Standing below a shuffle, all walk by half a metre a second; into the run between a brisk
    // walk (2.2 m/s) and a jog (3 m/s).
    const float Going = FMath::SmoothStep(8.f, 50.f, SpeedCm);
    const float Running = FMath::SmoothStep(220.f, 300.f, SpeedCm);
    W.Idle = 1.f - Going;
    W.Run = Going * Running;
    W.Walk = Going - W.Run;
    return W;
}

float UKerbsideGaitAnim::StepTurnFor(float SpeedCm, float TurningDegrees)
{
    return FMath::SmoothStep(20.f, 60.f, FMath::Abs(TurningDegrees)) * (1.f - FMath::SmoothStep(60.f, 110.f, SpeedCm));
}

float UKerbsideGaitAnim::PaceAfter(float Shown, float Asked, float Dt)
{
    // The pace shown follows the real one in about a sixth of a second: a start is a step taken, not a cut. Stood still, twice as
    // quick: the walk went on in place for nearly half a second after the key was let go (the owner, 31 December 2026).
    const bool bStops = Asked < 20.f && Asked < Shown;
    const float Now = FMath::FInterpTo(Shown, Asked, Dt, bStops ? 18.f : 9.f);
    return bStops ? FMath::FInterpConstantTo(Now, Asked, Dt, 120.f) : Now;
}

bool UKerbsideGaitAnim::Trembles(FName Act)
{
    static const TSet<FName> Still = { TEXT("Sit"), TEXT("Drive"), TEXT("Talk"), TEXT("FoldArms"), TEXT("LeanWall"), TEXT("Browse"), TEXT("HandsUp"), TEXT("Cuffed"), TEXT("WallSpread"), TEXT("Kneel"), TEXT("CPR"), TEXT("LieHurt") };
    return Still.Contains(Act);
}

void FKerbsideQuietPose::Step(FTransform& Near, FTransform& Shown, const FTransform& Now, float Share)
{
    Near.SetRotation(FQuat::FastLerp(Near.GetRotation(), Now.GetRotation(), Share).GetNormalized());
    Near.SetTranslation(FMath::Lerp(Near.GetTranslation(), Now.GetTranslation(), static_cast<double>(Share)));
    Shown.SetRotation(FQuat::FastLerp(Shown.GetRotation(), Near.GetRotation(), Share).GetNormalized());
    Shown.SetTranslation(FMath::Lerp(Shown.GetTranslation(), Near.GetTranslation(), static_cast<double>(Share)));
}

void FKerbsideQuietPose::Through(FCompactPose& Pose, const void* From, float Rate)
{
    const int32 N = Pose.GetNumBones();
    const float Share = 1.f - FMath::Exp(-Rate * Since);
    Since = 0.f;
    if (Of != From || Shown.Num() != N)
    {
        Of = From; Near.SetNum(N);
        for (const FCompactPoseBoneIndex B : Pose.ForEachBoneIndex()) Near[B.GetInt()] = Pose[B];
        Shown = Near;
        return;
    }
    for (const FCompactPoseBoneIndex B : Pose.ForEachBoneIndex())
    {
        Step(Near[B.GetInt()], Shown[B.GetInt()], Pose[B], Share);
        Pose[B].SetRotation(Shown[B.GetInt()].GetRotation()); Pose[B].SetTranslation(Shown[B.GetInt()].GetTranslation());
    }
}

void FKerbsideGaitProxy::HangArms(FPoseContext& Output, float Share, float Walking)
{
    if (Share <= .001f && Walking <= .001f) return;
    const FBoneContainer& All = Output.Pose.GetBoneContainer();
    const auto Index = [&All](FName Bone)
    {
        const int32 Mesh = Bone.IsNone() ? INDEX_NONE : All.GetPoseBoneIndexForBoneName(Bone);
        return Mesh == INDEX_NONE ? FCompactPoseBoneIndex(INDEX_NONE) : All.MakeCompactPoseIndex(FMeshPoseBoneIndex(Mesh));
    };
    FCompactPoseBoneIndex Arm[2][3] = { { FCompactPoseBoneIndex(INDEX_NONE), FCompactPoseBoneIndex(INDEX_NONE), FCompactPoseBoneIndex(INDEX_NONE) }, { FCompactPoseBoneIndex(INDEX_NONE), FCompactPoseBoneIndex(INDEX_NONE), FCompactPoseBoneIndex(INDEX_NONE) } };
    for (int32 S = 0; S < 2; ++S)
    {
        Arm[S][0] = Index(LimbBones.Upper[S]); Arm[S][1] = Index(LimbBones.Lower[S]); Arm[S][2] = Index(LimbBones.End[S]);
        // (A MetaHuman has bones of its own, and hands of its own.)
        for (const FCompactPoseBoneIndex& B : Arm[S]) if (B.GetInt() == INDEX_NONE) return;
    }
    // Away from the body: the way from down to that side.
    const auto Away = [](FCSPose<FCompactPose>& Whole, const FCompactPoseBoneIndex& Mine, const FCompactPoseBoneIndex& Other)
    {
        const FVector Side = (Whole.GetComponentSpaceTransform(Mine).GetLocation() - Whole.GetComponentSpaceTransform(Other).GetLocation()).GetSafeNormal2D();
        return FVector::CrossProduct(-FVector::UpVector, Side).GetSafeNormal();
    };
    if (HungOf != Walk || HungAt != Hang)
    {
        HungOf = Walk; HungAt = Hang;
        FPoseContext As(Output);
        FAnimationPoseData From(As);
        Walk->GetAnimationPose(From, FAnimExtractContext(double(UKerbsideGaitAnim::HangAt * Walk->GetPlayLength()), false, {}, true));
        FCSPose<FCompactPose> Whole; Whole.InitPose(As.Pose);
        for (int32 S = 0; S < 2; ++S)
        {
            Hung[S][0] = FQuat(Away(Whole, Arm[S][0], Arm[1 - S][0]), FMath::DegreesToRadians(Hang)) * Whole.GetComponentSpaceTransform(Arm[S][0]).GetRotation();
            for (int32 J = 1; J < 3; ++J) Hung[S][J] = As.Pose[Arm[S][J]].GetRotation();
        }
    }
    FCSPose<FCompactPose> Whole; Whole.InitPose(Output.Pose);
    for (int32 S = 0; S < 2; ++S)
    {
        const FQuat Up = Whole.GetComponentSpaceTransform(Output.Pose.GetParentBoneIndex(Arm[S][0])).GetRotation();
        const FQuat Out = FQuat(Away(Whole, Arm[S][0], Arm[1 - S][0]), FMath::DegreesToRadians(UKerbsideGaitAnim::WalkOut * Walking)) * Whole.GetComponentSpaceTransform(Arm[S][0]).GetRotation();
        Output.Pose[Arm[S][0]].SetRotation((Up.Inverse() * FQuat::Slerp(Out, Hung[S][0], Share)).GetNormalized());
        for (int32 J = 1; J < 3; ++J) Output.Pose[Arm[S][J]].SetRotation(FQuat::Slerp(Output.Pose[Arm[S][J]].GetRotation(), Hung[S][J], Share).GetNormalized());
    }
}

void FKerbsideGaitProxy::PreUpdate(UAnimInstance* Instance, float DeltaSeconds)
{
    FAnimInstanceProxy::PreUpdate(Instance, DeltaSeconds);
    UKerbsideGaitAnim* Gait = CastChecked<UKerbsideGaitAnim>(Instance);
    Gait->HoldMove(DeltaSeconds);
    if (MoveNumber != Gait->MoveNumber && Gait->Move)
    {
        // Out of the pose that was shown into the new one: from where that was, seen by the body as it stands now.
        MoveNumber = Gait->MoveNumber;
        if (bPosed && MoveShare > .02f) { Was = Pose.Turned(-Gait->MoveTurned); Mix = 0.f; MixFor = FMath::Max(.01f, Gait->MixFor); } else Mix = 1.f;
        if (Gait->bMoveJoined && Mix < 1.f)
            if (const FKerbsideMoves* Book = FKerbsideMoves::Get()) { FKerbsideTurns First; Book->Sample(*Gait->Move, Gait->MoveTime, First); Was.Hips.X = First.Hips.X; Was.Hips.Z = First.Hips.Z; }
        Gait->MoveTurned = 0.f; Gait->bMoveJoined = false;
    }
    Hang = Gait->Hang; if (GFrameCounter > Gait->LegsToldAt + 1) Gait->LegShare = FMath::FInterpConstantTo(Gait->LegShare, 1.f, DeltaSeconds, 9.f); LegShare = Gait->LegShare;
    Wear = Gait->Wear; Move = Gait->Move; MoveTime = Gait->MoveTime; MoveShare = Gait->Wear.IsValid() && Gait->Move ? Gait->MoveShare : 0.f; Touch = Gait->Touch; Holds = Gait->Holds; Seat = Gait->Seat; Climb = Gait->Climb;
    if (Walk != Gait->Clips.Walk) { IdleTime = Gait->Start; Stride = FMath::Frac(Gait->Start); }
    Idle = Gait->Clips.Idle ? Gait->Clips.Idle.Get() : Gait->Clips.Walk.Get();
    Walk = Gait->Clips.Walk;
    Run = Gait->Clips.Run ? Gait->Clips.Run.Get() : Gait->Clips.Walk.Get();
    Speed = Gait->Speed / FMath::Max(.1f, Gait->BodyScale);
    TurnLeft = Gait->Clips.TurnLeft;
    TurnRight = Gait->Clips.TurnRight;
    Turning = Gait->Turning;
    Mouth = Gait->Mouth;
    Limbs = Gait->Limbs;
    LimbBones.Find(Gait->GetSkelMeshComponent());
    ActAsked = Gait->Doing;
    if (ActNumber != Gait->DoingNumber && ActAsked) { ActNumber = Gait->DoingNumber; if (Act == ActAsked) ActTime = UKerbsideGaitAnim::StartsAt(Gait->DoingName); }
    bOnceAsked = UKerbsideGaitAnim::PlaysOnce(Gait->DoingName, bHoldsAsked);
    bArmsAsked = UKerbsideGaitAnim::LeavesLegs(Gait->DoingName);
    bTremblesAsked = UKerbsideGaitAnim::Trembles(Gait->DoingName);
    ActFrom = UKerbsideGaitAnim::StartsAt(Gait->DoingName);
    ActRate = Gait->ActRate;
}

void FKerbsideGaitProxy::Update(float DeltaSeconds)
{
    if (!Walk) return;
    // What they are doing comes in over the gait, and goes; from one to another by way of standing,
    // unless the first has hardly begun (or it is a blow, which waits for nothing).
    if (Act != ActAsked && (ActShown < .15f || !Act || (ActAsked && bOnceAsked))) { Act = ActAsked; bActOnce = bOnceAsked; bActHolds = bHoldsAsked; bActArms = bArmsAsked; bTrembles = bTremblesAsked; ActTime = ActFrom; StillAct.Of = nullptr; }
    const bool bOver = Act && bActOnce && !bActHolds && ActTime > Act->GetPlayLength() - .18f;
    ActShown = FMath::FInterpConstantTo(ActShown, Act && Act == ActAsked && !bOver ? 1.f : 0.f, DeltaSeconds, bActOnce ? 9.f : 5.f);
    ActTime += DeltaSeconds * ActRate;
    ActWalks = FMath::FInterpConstantTo(ActWalks, bActArms && Speed > 30.f ? 1.f : 0.f, DeltaSeconds, 8.f);
    // Turning on the spot: the step turn comes in quickly and goes as the feet come together. A
    // body without one steps the walk in place, at the pace the turn asks of its feet.
    const float Turn = UKerbsideGaitAnim::StepTurnFor(Speed, Turning);
    const bool bClips = TurnLeft && TurnRight;
    if (Turn > .05f && bTurnRight != (Turning > 0.f) && TurnShown < .35f) { bTurnRight = Turning > 0.f; TurnTime = 0.f; }
    const float Way = bTurnRight == (Turning > 0.f) ? Turn : 0.f;
    TurnShown = FMath::FInterpConstantTo(TurnShown, bClips ? Way : 0.f, DeltaSeconds, Way > TurnShown ? 8.f : 5.f);
    if (TurnShown > 0.f) TurnTime += DeltaSeconds * UKerbsideGaitAnim::StepTurnRate; else TurnTime = 0.f;
    const float Asked = bClips ? Speed : FMath::Max(Speed, Turn * FMath::Min(90.f, FMath::DegreesToRadians(FMath::Abs(Turning)) * 25.f));
    Shown = UKerbsideGaitAnim::PaceAfter(Shown, Asked, DeltaSeconds);
    IdleTime += DeltaSeconds; StillIdle.Since += DeltaSeconds; StillAct.Since += DeltaSeconds;
    Mix = FMath::Min(1.f, Mix + DeltaSeconds / FMath::Max(.01f, MixFor));
    const FKerbsideGaitWeights W = UKerbsideGaitAnim::WeightsFor(Shown);
    // One stride for both, as a share of a clip: what the ground passing under the feet asks.
    const float WalkRate = Shown / UKerbsideGaitAnim::WalkPace / FMath::Max(.1f, Walk->GetPlayLength());
    const float RunRate = Shown / UKerbsideGaitAnim::RunPace / FMath::Max(.1f, Run->GetPlayLength());
    const float Running = W.Walk + W.Run > KINDA_SMALL_NUMBER ? W.Run / (W.Walk + W.Run) : 0.f;
    Stride = FMath::Frac(Stride + DeltaSeconds * FMath::Clamp(FMath::Lerp(WalkRate, RunRate, Running), 0.f, 3.f));
}

void FKerbsideGaitProxy::WearMove(FPoseContext& Output)
{
    bPosed = false;
    const FKerbsideMoves* Book = MoveShare > .001f && Move && Wear.IsValid() ? FKerbsideMoves::Get() : nullptr;
    if (!Book) return;
    static const FName Blow(TEXT("blow")), Guard(TEXT("guard")), Block(TEXT("block")), Dodge(TEXT("dodge")), Stairs(TEXT("stairs"));
    const float Closed = Move->Group == Blow || Move->Group == Guard || Move->Group == Dodge ? (Move->bBoth ? .1f : .95f) : Move->Group == Block ? .8f : Holds.Num() && Move->Group != Stairs ? .85f : .3f;
    Curl = Mix < 1.f ? FMath::Lerp(Curl, Closed, Mix) : Closed;
    Book->Sample(*Move, MoveTime, Pose);
    if (Mix < 1.f) Pose = FKerbsideTurns::Mixed(Was, Pose, FMath::SmoothStep(0.f, 1.f, Mix));
    bPosed = true;
    FKerbsideTurns Shown_ = Pose;
    if (Seat.IsOn()) Seat.Apply(*Book, *Wear, Shown_, MoveTime);
    if (Climb.IsOn()) Climb.Apply(*Book, *Wear, Shown_, MoveTime);
    if (Touch.Limb != INDEX_NONE && Touch.Share > .001f)
    {
        if (Touch.bGrasp) { Wear->Grasp(*Book, Shown_, FKerbsideMoves::LeftHand, Touch.Want, Touch.Share); Wear->Grasp(*Book, Shown_, FKerbsideMoves::RightHand, Touch.WantOther, Touch.Share); }
        else Wear->Reach(*Book, Shown_, Touch.Limb, Touch.Tip, Touch.Want, Touch.Share, Touch.MostM);
        // (The other hand of a push, on what is in front of it.)
        if (Touch.bBoth && !Touch.bGrasp) Wear->Reach(*Book, Shown_, Touch.Limb == FKerbsideMoves::RightHand ? FKerbsideMoves::LeftHand : FKerbsideMoves::RightHand, FVector(-Touch.Tip.X, Touch.Tip.Y, Touch.Tip.Z), Touch.WantOther, Touch.Share, Touch.MostM);
    }
    if (Holds.Num()) Wear->Hold(*Book, Shown_, Holds);
    // Down the bones: of each turn, the part its parent has not done.
    FPoseContext Other(Output);
    Other.Pose = Output.Pose;
    const FBoneContainer& All = Other.Pose.GetBoneContainer();
    TArray<FTransform, TInlineAllocator<128>> Whole, Walks; Whole.SetNum(Other.Pose.GetNumBones());
    // Where the legs are the walk's: from the hips down all of it, the back going over from the one into the other, the arms the move's.
    const bool bWalks = LegShare < .999f;
    if (bWalks) Walks.SetNum(Whole.Num());
    const auto Kept = [this](int32 Bone) -> float
    {
        static constexpr float Of[FKerbsideMoves::Joints] = { 0, 0, 0, 0, 0, 0, 0, 0, 0, .35f, .7f, 1.f, .8f, .6f, 1.f, 1.f, 1.f, 1.f, 1.f, 1.f, 1.f, 1.f };
        for (int32 J = 0; J < FKerbsideMoves::Joints; ++J) if (Wear->BoneOf[J] == Bone) return FMath::Lerp(Of[J], 1.f, LegShare);
        return 1.f;
    };
    for (const FCompactPoseBoneIndex B : Other.Pose.ForEachBoneIndex())
    {
        const FCompactPoseBoneIndex Up = Other.Pose.GetParentBoneIndex(B);
        const FTransform Over = Up.IsValid() ? Whole[Up.GetInt()] : FTransform::Identity;
        const int32 Bone = All.MakeMeshPoseIndex(B).GetInt();
        FQuat Turn;
        if (bWalks) Walks[B.GetInt()] = Output.Pose[B] * (Up.IsValid() ? Walks[Up.GetInt()] : FTransform::Identity);
        if (Wear->TurnOf(Bone, Shown_, Curl, Turn))
        {
            const float K = bWalks ? Kept(Bone) : 1.f;
            if (K < 1.f) Turn = FQuat::Slerp(Walks[B.GetInt()].GetRotation(), Turn, K).GetNormalized();
            Other.Pose[B].SetRotation((Over.GetRotation().Inverse() * Turn).GetNormalized());
            if (Bone == Wear->HipsBone) Other.Pose[B].SetTranslation(Over.InverseTransformPosition(bWalks ? FMath::Lerp(Walks[B.GetInt()].GetTranslation(), Wear->HipsAt(*Book, Shown_), static_cast<double>(LegShare)) : Wear->HipsAt(*Book, Shown_)));
        }
        Whole[B.GetInt()] = Other.Pose[B] * Over;
    }
    FAnimationPoseData Into(Output);
    FAnimationRuntime::BlendTwoPosesTogetherInPlace(Into, FAnimationPoseData(Other), 1.f - FMath::SmoothStep(0.f, 1.f, MoveShare));
}

bool FKerbsideGaitProxy::Evaluate(FPoseContext& Output)
{
    if (!Walk) { Output.ResetToRefPose(); return true; }
    auto Sample = [](const UAnimSequence* Clip, double Time, FPoseContext& Into)
    {
        FAnimationPoseData Pose(Into);
        Clip->GetAnimationPose(Pose, FAnimExtractContext(Time, false, {}, true));
    };
    const FKerbsideGaitWeights W = UKerbsideGaitAnim::WeightsFor(Shown);
    const double IdleAt = FMath::Fmod(double(IdleTime), double(FMath::Max(.1f, Idle->GetPlayLength())));
    // The step turn over whatever is under it.
    auto Over = [&](const UAnimSequence* Clip, double Time, float Share, bool bSteady)
    {
        FPoseContext Other(Output);
        Sample(Clip, Time, Other);
        if (bSteady) StillAct.Through(Other.Pose, Clip, FKerbsideQuietPose::Doing);
        // (The arms' alone, on the move: from the hips down it is the walk's.)
        if (Clip == Act && ActWalks > .001f && Wear.IsValid())
            for (int32 J = FKerbsideMoves::Hips; J <= FKerbsideMoves::Spine; ++J)
                if (const int32 Bone = Wear->BoneOf[J]; Bone != INDEX_NONE)
                    if (const FCompactPoseBoneIndex B = Output.Pose.GetBoneContainer().MakeCompactPoseIndex(FMeshPoseBoneIndex(Bone)); B.GetInt() != INDEX_NONE) Other.Pose[B].BlendWith(Output.Pose[B], ActWalks);
        FAnimationPoseData Into(Output);
        FAnimationRuntime::BlendTwoPosesTogetherInPlace(Into, FAnimationPoseData(Other), 1.f - FMath::SmoothStep(0.f, 1.f, Share));
    };
    auto Finish = [&]()
    {
        const UAnimSequence* Round = bTurnRight ? TurnRight : TurnLeft;
        if (Round && TurnShown > .001f) Over(Round, FMath::Fmod(double(TurnTime), double(FMath::Max(.1f, Round->GetPlayLength()))), TurnShown, false);
        // The hands by the sides, whoever's they are and whatever they wear, standing and stepping round; and clear of it, walking.
        if (!(Act && ActShown > .999f) && MoveShare < .999f)
        {
            const float Still = FMath::Max(W.Idle, FMath::SmoothStep(0.f, 1.f, TurnShown));
            HangArms(Output, Still, W.Walk * (1.f - Still));
        }
        // (And what they are doing over all of it.)
        if (Act && ActShown > .001f)
        {
            const double Long = FMath::Max(.1f, Act->GetPlayLength());
            Over(Act, bActOnce ? FMath::Min(double(ActTime), Long - .001) : FMath::Fmod(double(ActTime), Long), ActShown, bTrembles && !bActOnce);
        }
        WearMove(Output);
        if (Limbs.IsAny()) Limbs.Apply(Output.Pose, LimbBones);
        // Their mouth: the jaw's bone turned down about its hinge (its x runs across the face), as far
        // as the page's head shader opens it.
        if (Mouth > .01f)
        {
            const FBoneContainer& Bones = Output.Pose.GetBoneContainer();
            const int32 Mesh = Bones.GetPoseBoneIndexForBoneName(TEXT("Jaw"));
            const FCompactPoseBoneIndex Jaw = Mesh == INDEX_NONE ? FCompactPoseBoneIndex(INDEX_NONE) : Bones.MakeCompactPoseIndex(FMeshPoseBoneIndex(Mesh));
            if (Jaw.GetInt() != INDEX_NONE) Output.Pose[Jaw].SetRotation(Output.Pose[Jaw].GetRotation() * FQuat(FVector::XAxisVector, UKerbsideGaitAnim::JawOpen * FMath::Min(1.f, Mouth)));
        }
        return true;
    };
    // (Someone with no standing clip stands in their walk's: that is no trembling.)
    auto Stand = [&](FPoseContext& Into) { Sample(Idle, IdleAt, Into); if (Idle != Walk) StillIdle.Through(Into.Pose, Idle, FKerbsideQuietPose::Standing); };
    if (W.Idle > .999f) { Stand(Output); return Finish(); }
    // The walk and the run first, then the idle under them; a clip with no share is not read.
    const float Running = W.Run / FMath::Max(KINDA_SMALL_NUMBER, W.Walk + W.Run);
    if (Running < .999f) Sample(Walk, Stride * Walk->GetPlayLength(), Output);
    else Sample(Run, Stride * Run->GetPlayLength(), Output);
    if (Running > .001f && Running < .999f)
    {
        FPoseContext Other(Output);
        Sample(Run, Stride * Run->GetPlayLength(), Other);
        FAnimationPoseData Into(Output);
        FAnimationRuntime::BlendTwoPosesTogetherInPlace(Into, FAnimationPoseData(Other), 1.f - Running);
    }
    if (W.Idle > .001f)
    {
        FPoseContext Other(Output);
        Stand(Other);
        FAnimationPoseData Into(Output);
        FAnimationRuntime::BlendTwoPosesTogetherInPlace(Into, FAnimationPoseData(Other), 1.f - W.Idle);
    }
    return Finish();
}
