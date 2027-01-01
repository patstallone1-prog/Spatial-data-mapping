#include "KerbsideLimbs.h"

#include "BonePose.h"
#include "Components/SkeletalMeshComponent.h"

void FKerbsideLimbs::Want(const USkeletalMeshComponent* Body, int32 Limb, const FVector& World, float HowMuch)
{
    if (!Body || Limb < 0 || Limb >= Count) return;
    At[Limb] = Body->GetComponentTransform().InverseTransformPosition(World);
    Share[Limb] = FMath::Clamp(HowMuch, 0.f, 1.f);
}

void FKerbsideLimbs::FBones::Find(const USkeletalMeshComponent* Body)
{
    const void* Mesh = Body ? Body->GetSkeletalMeshAsset() : nullptr;
    if (Of == Mesh) return;
    *this = FBones(); Of = Mesh;
    if (!Mesh) return;
    static const TCHAR* Ends[Count][3] = { { TEXT("LeftArm"), TEXT("LeftForeArm"), TEXT("LeftHand") }, { TEXT("RightArm"), TEXT("RightForeArm"), TEXT("RightHand") },
        { TEXT("LeftUpLeg"), TEXT("LeftLeg"), TEXT("LeftFoot") }, { TEXT("RightUpLeg"), TEXT("RightLeg"), TEXT("RightFoot") } };
    for (int32 B = 0; B < Body->GetNumBones(); ++B)
    {
        const FName Bone = Body->GetBoneName(B); const FString Name = Bone.ToString();
        for (int32 L = 0; L < Count; ++L)
        {
            if (Name.EndsWith(Ends[L][0])) Upper[L] = Bone;
            else if (Name.EndsWith(Ends[L][1])) Lower[L] = Bone;
            else if (Name.EndsWith(Ends[L][2])) End[L] = Bone;
        }
        if (Name.EndsWith(TEXT("Hips"))) Hips = Bone; else if (Name.EndsWith(TEXT("Spine"))) Spine = Bone;
    }
}

void FKerbsideLimbs::Bend(const FVector& A, const FVector& B, const FVector& C, const FVector& To, const FVector& Side, FVector& OutB, FVector& OutC)
{
    const double Upper = FVector::Dist(A, B), Lower = FVector::Dist(B, C);
    const FVector Was = (C - A).GetSafeNormal(), Way = (To - A).GetSafeNormal(UE_SMALL_NUMBER, Was);
    const double Far = FMath::Clamp(FVector::Dist(A, To), FMath::Abs(Upper - Lower) + .5, FMath::Max(Upper + Lower - .3, .6));
    FVector Out = (B - A) - ((B - A) | Was) * Was;
    if (Out.SizeSquared() < 1.0) Out = Side - (Side | Was) * Was;
    Out = FQuat::FindBetweenNormals(Was, Way).RotateVector(Out);
    Out = (Out - (Out | Way) * Way).GetSafeNormal();
    const double Along = (Upper * Upper + Far * Far - Lower * Lower) / (2.0 * Far), Off = FMath::Sqrt(FMath::Max(0.0, Upper * Upper - Along * Along));
    OutB = A + Way * Along + Out * Off;
    OutC = A + Way * Far;
}

void FKerbsideLimbs::Apply(FCompactPose& Pose, const FBones& Bones) const
{
    const FBoneContainer& All = Pose.GetBoneContainer();
    const auto Index = [&All](FName Bone)
    {
        const int32 Mesh = Bone.IsNone() ? INDEX_NONE : All.GetPoseBoneIndexForBoneName(Bone);
        return Mesh == INDEX_NONE ? FCompactPoseBoneIndex(INDEX_NONE) : All.MakeCompactPoseIndex(FMeshPoseBoneIndex(Mesh));
    };
    if (FMath::Abs(Lean) > .001f)
        if (const FCompactPoseBoneIndex Spine = Index(Bones.Spine); Spine.GetInt() != INDEX_NONE)
        {
            // About the line across the shoulders, whichever way the body's own axes lie.
            FCSPose<FCompactPose> Whole; Whole.InitPose(Pose);
            const FCompactPoseBoneIndex L = Index(Bones.Upper[LeftHand]), R = Index(Bones.Upper[RightHand]);
            if (L.GetInt() != INDEX_NONE && R.GetInt() != INDEX_NONE)
            {
                const FVector Across = (Whole.GetComponentSpaceTransform(R).GetLocation() - Whole.GetComponentSpaceTransform(L).GetLocation()).GetSafeNormal();
                FTransform T = Whole.GetComponentSpaceTransform(Spine);
                T.SetRotation(FQuat(Across, Lean) * T.GetRotation());
                Whole.LocalBlendCSBoneTransforms(TArray<FBoneTransform>{ FBoneTransform(Spine, T) }, 1.f);
                FCSPose<FCompactPose>::ConvertComponentPosesToLocalPoses(MoveTemp(Whole), Pose);
            }
        }
    for (int32 L = 0; L < Count; ++L)
    {
        if (!Moves(L)) continue;
        const FCompactPoseBoneIndex U = Index(Bones.Upper[L]), M = Index(Bones.Lower[L]), E = Index(Bones.End[L]);
        if (U.GetInt() == INDEX_NONE || M.GetInt() == INDEX_NONE || E.GetInt() == INDEX_NONE) continue;
        FCSPose<FCompactPose> Whole; Whole.InitPose(Pose);
        FTransform TU = Whole.GetComponentSpaceTransform(U), TM = Whole.GetComponentSpaceTransform(M), TE = Whole.GetComponentSpaceTransform(E);
        const FVector A = TU.GetLocation(), B = TM.GetLocation(), C = TE.GetLocation(), To = FMath::Lerp(C + Shift[L], At[L], static_cast<double>(Share[L]));
        FVector NewB, NewC;
        // (A straight arm bends down and out, a straight leg at the knee, forward: the app's bodies face +Y in their own space.)
        Bend(A, B, C, To, L < LeftFoot ? FVector(0.0, -.4, -1.0) : FVector(0.0, 1.0, .1), NewB, NewC);
        const FQuat First = FQuat::FindBetweenVectors(B - A, NewB - A), Second = FQuat::FindBetweenVectors(C - B, NewC - NewB);
        TU.SetRotation(First * TU.GetRotation()); TM.SetLocation(NewB); TM.SetRotation(Second * TM.GetRotation());
        // (The hand goes with its arm; a foot stays as level as it was.)
        TE.SetLocation(NewC); if (L < LeftFoot) TE.SetRotation(Second * TE.GetRotation());
        Whole.LocalBlendCSBoneTransforms(TArray<FBoneTransform>{ FBoneTransform(U, TU), FBoneTransform(M, TM), FBoneTransform(E, TE) }, 1.f);
        FCSPose<FCompactPose>::ConvertComponentPosesToLocalPoses(MoveTemp(Whole), Pose);
    }
}
