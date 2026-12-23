#include "KerbsideGaitAnim.h"

#include "Animation/AnimSequence.h"
#include "Animation/AnimationPoseData.h"
#include "Animation/AnimNodeBase.h"
#include "AnimationRuntime.h"
#include "Engine/SkeletalMesh.h"
#include "Misc/PackageName.h"

FKerbsideGaitClips FKerbsideGaitClips::Beside(const USkeletalMesh* Mesh)
{
    FKerbsideGaitClips Found;
    if (!Mesh) return Found;
    auto Clip = [Mesh](const TCHAR* Name) -> UAnimSequence*
    {
        FString Folder = FPackageName::GetLongPackagePath(Mesh->GetPackage()->GetName());
        for (int32 Up = 0; Up < 4 && Folder.Len() > 6; ++Up)
        {
            const FString Path = FString::Printf(TEXT("%s/%s"), *Folder, Name);
            if (FPackageName::DoesPackageExist(Path))
            {
                UAnimSequence* Sequence = Cast<UAnimSequence>(FSoftObjectPath(FString::Printf(TEXT("%s.%s"), *Path, Name)).TryLoad());
                // (A clip made for another skeleton cannot pose this body: better none than a T.)
                return Sequence && Sequence->GetSkeleton() == Mesh->GetSkeleton() ? Sequence : nullptr;
            }
            Folder = FPackageName::GetLongPackagePath(Folder);
        }
        return nullptr;
    };
    Found.Idle = Clip(TEXT("Idle"));
    Found.Walk = Clip(TEXT("Walk"));
    Found.Run = Clip(TEXT("Run"));
    Found.TurnLeft = Clip(TEXT("TurnLeft"));
    Found.TurnRight = Clip(TEXT("TurnRight"));
    return Found;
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
}

void FKerbsideGaitProxy::Update(float DeltaSeconds)
{
    if (!Walk) return;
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
    auto Finish = [&]()
    {
        const UAnimSequence* Round = bTurnRight ? TurnRight : TurnLeft;
        if (!Round || TurnShown < .001f) return true;
        FPoseContext Other(Output);
        Sample(Round, FMath::Fmod(double(TurnTime), double(FMath::Max(.1f, Round->GetPlayLength()))), Other);
        FAnimationPoseData Into(Output);
        FAnimationRuntime::BlendTwoPosesTogetherInPlace(Into, FAnimationPoseData(Other), 1.f - FMath::SmoothStep(0.f, 1.f, TurnShown));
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
