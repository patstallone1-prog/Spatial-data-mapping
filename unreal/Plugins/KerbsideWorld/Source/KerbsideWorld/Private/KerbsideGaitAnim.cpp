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
    if (Doing) { ++DoingNumber; OnceUntil = GetWorld() ? GetWorld()->GetTimeSeconds() + Doing->GetPlayLength() - StartsAt(Act) : 0.0; }
}

void UKerbsideGaitAnim::PlayIn(float Seconds)
{
    if (!Doing || Seconds <= 0.f) return;
    const float Long = Doing->GetPlayLength() - StartsAt(DoingName);
    ActRate = FMath::Clamp(Long / Seconds, .6f, 2.f);
    if (OnceUntil > 0.0 && GetWorld()) OnceUntil = GetWorld()->GetTimeSeconds() + Long / ActRate;
}

bool UKerbsideGaitAnim::Has(FName Act)
{
    const TObjectPtr<UAnimSequence>* Had = Acts.Find(Act);
    if (!Had) { const USkeletalMeshComponent* Body = GetSkelMeshComponent(); Had = &Acts.Add(Act, FKerbsideGaitClips::Clip(Body ? Body->GetSkeletalMeshAsset() : nullptr, *Act.ToString())); }
    return *Had != nullptr;
}

void UKerbsideGaitAnim::Do(FName Act)
{
    if (GetWorld() && GetWorld()->GetTimeSeconds() < OnceUntil) return;
    if (Act == DoingName) return;
    DoingName = Act; ActRate = 1.f;
    Doing = nullptr;
    if (Act.IsNone()) return;
    const TObjectPtr<UAnimSequence>* Had = Acts.Find(Act);
    if (!Had)
    {
        const USkeletalMeshComponent* Body = GetSkelMeshComponent();
        Had = &Acts.Add(Act, FKerbsideGaitClips::Clip(Body ? Body->GetSkeletalMeshAsset() : nullptr, *Act.ToString()));
    }
    Doing = *Had;
    if (Doing) ++DoingNumber;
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

void FKerbsideGaitProxy::PreUpdate(UAnimInstance* Instance, float DeltaSeconds)
{
    FAnimInstanceProxy::PreUpdate(Instance, DeltaSeconds);
    const UKerbsideGaitAnim* Gait = CastChecked<UKerbsideGaitAnim>(Instance);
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
    if (Limbs.IsAny()) LimbBones.Find(Gait->GetSkelMeshComponent());
    ActAsked = Gait->Doing;
    if (ActNumber != Gait->DoingNumber && ActAsked) { ActNumber = Gait->DoingNumber; if (Act == ActAsked) ActTime = UKerbsideGaitAnim::StartsAt(Gait->DoingName); }
    bOnceAsked = UKerbsideGaitAnim::PlaysOnce(Gait->DoingName, bHoldsAsked);
    ActFrom = UKerbsideGaitAnim::StartsAt(Gait->DoingName);
    ActRate = Gait->ActRate;
}

void FKerbsideGaitProxy::Update(float DeltaSeconds)
{
    if (!Walk) return;
    // What they are doing comes in over the gait, and goes; from one to another by way of standing,
    // unless the first has hardly begun (or it is a blow, which waits for nothing).
    if (Act != ActAsked && (ActShown < .15f || !Act || (ActAsked && bOnceAsked))) { Act = ActAsked; bActOnce = bOnceAsked; bActHolds = bHoldsAsked; ActTime = ActFrom; }
    const bool bOver = Act && bActOnce && !bActHolds && ActTime > Act->GetPlayLength() - .18f;
    ActShown = FMath::FInterpConstantTo(ActShown, Act && Act == ActAsked && !bOver ? 1.f : 0.f, DeltaSeconds, bActOnce ? 9.f : 5.f);
    ActTime += DeltaSeconds * ActRate;
    // Turning on the spot: the step turn comes in quickly and goes as the feet come together. A
    // body without one steps the walk in place, at the pace the turn asks of its feet.
    const float Turn = UKerbsideGaitAnim::StepTurnFor(Speed, Turning);
    const bool bClips = TurnLeft && TurnRight;
    if (Turn > .05f && bTurnRight != (Turning > 0.f) && TurnShown < .35f) { bTurnRight = Turning > 0.f; TurnTime = 0.f; }
    const float Way = bTurnRight == (Turning > 0.f) ? Turn : 0.f;
    TurnShown = FMath::FInterpConstantTo(TurnShown, bClips ? Way : 0.f, DeltaSeconds, Way > TurnShown ? 8.f : 5.f);
    if (TurnShown > 0.f) TurnTime += DeltaSeconds * UKerbsideGaitAnim::StepTurnRate; else TurnTime = 0.f;
    const float Asked = bClips ? Speed : FMath::Max(Speed, Turn * FMath::Min(90.f, FMath::DegreesToRadians(FMath::Abs(Turning)) * 25.f));
    // The pace shown follows the real one in about a sixth of a second: a start or a stop is a step
    // taken, not a cut.
    Shown = FMath::FInterpTo(Shown, Asked, DeltaSeconds, 9.f);
    IdleTime += DeltaSeconds;
    const FKerbsideGaitWeights W = UKerbsideGaitAnim::WeightsFor(Shown);
    // One stride for both, as a share of a clip: what the ground passing under the feet asks.
    const float WalkRate = Shown / UKerbsideGaitAnim::WalkPace / FMath::Max(.1f, Walk->GetPlayLength());
    const float RunRate = Shown / UKerbsideGaitAnim::RunPace / FMath::Max(.1f, Run->GetPlayLength());
    const float Running = W.Walk + W.Run > KINDA_SMALL_NUMBER ? W.Run / (W.Walk + W.Run) : 0.f;
    Stride = FMath::Frac(Stride + DeltaSeconds * FMath::Clamp(FMath::Lerp(WalkRate, RunRate, Running), 0.f, 3.f));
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
    auto Over = [&](const UAnimSequence* Clip, double Time, float Share)
    {
        FPoseContext Other(Output);
        Sample(Clip, Time, Other);
        FAnimationPoseData Into(Output);
        FAnimationRuntime::BlendTwoPosesTogetherInPlace(Into, FAnimationPoseData(Other), 1.f - FMath::SmoothStep(0.f, 1.f, Share));
    };
    auto Finish = [&]()
    {
        const UAnimSequence* Round = bTurnRight ? TurnRight : TurnLeft;
        if (Round && TurnShown > .001f) Over(Round, FMath::Fmod(double(TurnTime), double(FMath::Max(.1f, Round->GetPlayLength()))), TurnShown);
        // (And what they are doing over all of it.)
        if (Act && ActShown > .001f)
        {
            const double Long = FMath::Max(.1f, Act->GetPlayLength());
            Over(Act, bActOnce ? FMath::Min(double(ActTime), Long - .001) : FMath::Fmod(double(ActTime), Long), ActShown);
        }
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
    if (W.Idle > .999f) { Sample(Idle, IdleAt, Output); return Finish(); }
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
        Sample(Idle, IdleAt, Other);
        FAnimationPoseData Into(Output);
        FAnimationRuntime::BlendTwoPosesTogetherInPlace(Into, FAnimationPoseData(Other), 1.f - W.Idle);
    }
    return Finish();
}
