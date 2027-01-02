#include "KerbsideMoves.h"
#include "KerbsideBlowTime.h"

#include "Camera/CameraActor.h"
#include "Camera/CameraComponent.h"
#include "Components/CapsuleComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/SkeletalMesh.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GameFramework/PlayerController.h"
#include "KerbsideGaitAnim.h"
#include "KerbsideGapLog.h"
#include "KerbsideGlass.h"
#include "KerbsideJson.h"
#include "KerbsideLiveCity.h"
#include "KerbsidePlay.h"
#include "KerbsideWorldActors.h"
#include "Misc/CommandLine.h"
#include "Misc/FileHelper.h"
#include "Misc/PackageName.h"
#include "Misc/Parse.h"
#include "ReferenceSkeleton.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"
#include "UObject/StrongObjectPtr.h"

using namespace KerbsideJson;

namespace
{
    const TCHAR* const BookAt = TEXT("/Game/KerbsideRuntime/Moves/Book");
    /** About the upright, to the left. */
    FQuat Round(float Radians) { return FQuat(0.0, FMath::Sin(Radians * .5), 0.0, FMath::Cos(Radians * .5)); }
    /** The page's axes (x left, y up, z ahead, metres) seen in Unreal's mirror (y and z change places). */
    FQuat ToUnreal(const FQuat& Q) { return FQuat(-Q.X, -Q.Z, -Q.Y, Q.W); }
    FVector ToUnreal(const FVector& V) { return FVector(V.X, V.Z, V.Y) * 100.0; }

    /** Where on a body a blow goes (tools/moves/touch.py SPOT): the joint, from it to inside the body, and the way out to its skin. */
    struct FSpot { int32 Joint; FVector In, Out; };
    const FSpot& SpotAt(int32 Which)
    {
        using M = FKerbsideMoves;
        static const FSpot All[FKerbsideGirth::Fore] = {
            { M::Head, FVector(0, .05, 0), FVector(0, 0, 1) }, { M::Head, FVector(0, -.015, 0), FVector(0, 0, 1) }, { M::Head, FVector(0, .03, .05), FVector(1, 0, 0) }, { M::Head, FVector(0, .03, .05), FVector(-1, 0, 0) },
            { M::Head, FVector(0, .04, 0), FVector(0, 0, -1) }, { M::Spine2, FVector(0, .03, 0), FVector(0, 0, 1) }, { M::Spine2, FVector(.1, .03, 0), FVector(0, 0, 1) }, { M::Spine1, FVector(0, -.03, 0), FVector(0, 0, 1) },
            { M::Spine1, FVector(0, .02, .02), FVector(1, 0, 0) }, { M::Spine1, FVector(0, .02, .02), FVector(-1, 0, 0) }, { M::Spine2, FVector(0, .02, 0), FVector(0, 0, -1) }, { M::Spine2, FVector(.1, .02, 0), FVector(0, 0, -1) } };
        return All[Which];
    }
    int32 SpotFor(FName Zone, bool bBehind, bool bTheirLeft, bool bBoth)
    {
        using G = FKerbsideGirth;
        static const FName Head(TEXT("head")), Side(TEXT("side")), Chin(TEXT("chin")), Chest(TEXT("chest")), Ribs(TEXT("ribs"));
        if (bBehind) return Zone == Head || Zone == Side || Zone == Chin ? G::Nape : bBoth ? G::Blade : G::Back;
        if (Zone == Side) return bTheirLeft ? G::SideL : G::SideR;
        if (Zone == Ribs) return bTheirLeft ? G::RibsL : G::RibsR;
        if (bBoth) return G::Breast;
        return Zone == Head ? G::Head : Zone == Chin ? G::Chin : Zone == Chest ? G::Chest : G::Belly;
    }
    /** ``Side``: -1 for the same place on the other half of the body. */
    FVector OnBody(const FKerbsidePose& P, const FKerbsideGirth& Girth, int32 Which, double Side = 1.0, double More = 0.0)
    {
        const FSpot& S = SpotAt(Which);
        return P.At[S.Joint] + P.Q[S.Joint].RotateVector(FVector(S.In.X * Side, S.In.Y, S.In.Z) + S.Out * (Girth.M[Which] + More));
    }
    /** How far into the captured move a body is, ``T`` seconds from its beginning (Drive's own share, as the engine rounds it). */
    float Into(const FKerbsideMovePair& Pair, float T) { return FMath::SmoothStep(0.f, 1.f, FMath::Clamp((T - FMath::Max(0.f, Pair.At)) / (Pair.At < 0.f ? .1f : .08f), 0.f, 1.f)); }
    FVector TipOf(int32 Limb, float Tool)
    {
        using M = FKerbsideMoves;
        if (Limb == M::LeftHand) return FVector(.088 + Tool, 0, 0);
        if (Limb == M::RightHand) return FVector(-.088 - Tool, 0, 0);
        return FVector(0, -.045, .13);
    }
    /** Stood straight (the back and the head are all that is asked of it), for a body whose bones are not to be gone by. */
    FKerbsideTurns Upright(const FKerbsideMoves& Book)
    {
        FKerbsideTurns T; for (FQuat& Q : T.Q) Q = FQuat::Identity;
        T.Hips = FVector(0, 1.0 + Book.Ankle, 0);
        return T;
    }
    /** The furthest an arm is brought out of its captured way to its mark (m). */
    constexpr float ReachMostM = .5f;
    /** Further to the side of where it landed than this, a blow goes past the body (m). */
    constexpr float BesideM = .16f;
    float Smooth(float A, float B, float X) { return FMath::SmoothStep(A, B, X); }
    const TCHAR* EndWord(EKerbsideEnd End)
    {
        switch (End)
        {
            case EKerbsideEnd::Hard: case EKerbsideEnd::Behind: return TEXT("hard");
            case EKerbsideEnd::Fall: return TEXT("fall");
            case EKerbsideEnd::Block: return TEXT("block");
            case EKerbsideEnd::Dodge: return TEXT("dodge");
            case EKerbsideEnd::Miss: return TEXT("miss");
            default: return TEXT("hit");
        }
    }
}

// ---- the book --------------------------------------------------------------------------------------

const int32 FKerbsideMoves::Parent[Joints] = { -1, 0, 1, 2, 3, 0, 5, 6, 7, 0, 9, 10, 11, 12, 11, 14, 15, 16, 11, 18, 19, 20 };
const TCHAR* const FKerbsideMoves::Names[Joints] = { TEXT("Hips"), TEXT("LeftUpLeg"), TEXT("LeftLeg"), TEXT("LeftFoot"), TEXT("LeftToeBase"), TEXT("RightUpLeg"), TEXT("RightLeg"), TEXT("RightFoot"), TEXT("RightToeBase"), TEXT("Spine"), TEXT("Spine1"), TEXT("Spine2"),
    TEXT("Neck"), TEXT("Head"), TEXT("LeftShoulder"), TEXT("LeftArm"), TEXT("LeftForeArm"), TEXT("LeftHand"), TEXT("RightShoulder"), TEXT("RightArm"), TEXT("RightForeArm"), TEXT("RightHand") };

int32 FKerbsideMoves::JointOf(FName Name)
{
    static const TMap<FName, int32> Of = [] { TMap<FName, int32> M; for (int32 J = 0; J < Joints; ++J) M.Add(FName(Names[J]), J); return M; }();
    const int32* J = Of.Find(Name);
    return J ? *J : INDEX_NONE;
}

int32 UKerbsideMoveBook::ReadFile(const FString& File)
{
    TArray<uint8> Read;
    FKerbsideMoves Book;
    if (!FFileHelper::LoadFileToArray(Read, *File) || !FKerbsideMoves::Read(Read, Book)) return 0;
    Bytes = MoveTemp(Read);
    MarkPackageDirty();
    return Book.Moves.Num();
}

bool FKerbsideMoves::Read(TConstArrayView<uint8> Bytes, FKerbsideMoves& Out)
{
    // (moves.bin: "KBMV", version, how long the words are, how many pictures; the words, JSON; then the pictures.)
    if (Bytes.Num() < 16 || FMemory::Memcmp(Bytes.GetData(), "KBMV", 4) != 0) return false;
    uint32 Head[3]; FMemory::Memcpy(Head, Bytes.GetData() + 4, 12);
    if (Head[0] != 1 || Head[1] > static_cast<uint32>(Bytes.Num() - 16) || static_cast<uint64>(Head[2]) * Stride != static_cast<uint64>(Bytes.Num() - 16 - Head[1])) return false;
    const FUTF8ToTCHAR Words(reinterpret_cast<const ANSICHAR*>(Bytes.GetData() + 16), Head[1]);
    TSharedPtr<FJsonObject> Root;
    if (!FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(FString(Words.Length(), Words.Get())), Root) || !Root.IsValid()) return false;
    Out = FKerbsideMoves();
    Out.Ankle = Float(Root, TEXT("ankle"), .09f);
    const auto Three = [](const TArray<TSharedPtr<FJsonValue>>& A) { return A.Num() >= 3 ? FVector(A[0]->AsNumber(), A[1]->AsNumber(), A[2]->AsNumber()) : FVector::ZeroVector; };
    for (const TSharedPtr<FJsonObject>& O : Objects(Root, TEXT("moves")))
    {
        FKerbsideMove& M = Out.Moves.AddDefaulted_GetRef();
        M.Id = FName(*Str(O, TEXT("id"))); M.With = FName(*Str(O, TEXT("with"))); M.Group = FName(*Str(O, TEXT("group"))); M.On = FName(*Str(O, TEXT("on")));
        M.From = static_cast<int32>(Num(O, TEXT("from"))); M.Frames = static_cast<int32>(Num(O, TEXT("frames")));
        if (M.Frames < 2 || M.From < 0 || M.From + M.Frames > static_cast<int32>(Head[2])) return false;
        M.Seconds = (M.Frames - 1) / 30.f; M.Early = Float(O, TEXT("early")); M.Tool = Float(O, TEXT("tool"));
        M.bLoop = Flag(O, TEXT("loop")); M.bHold = Flag(O, TEXT("hold")); M.bBoth = Flag(O, TEXT("both"));
        M.bLies = HasNum(O, TEXT("lies")); M.Lies = Float(O, TEXT("lies"));
        M.Goes = Three(*Arr(O, TEXT("goes"))); if (const auto& G = *Arr(O, TEXT("goes")); G.Num() > 3) M.GoesYaw = static_cast<float>(G[3]->AsNumber());
        if (const auto& Q = *Arr(O, TEXT("jump")); Q.Num() > 2) { M.JumpOff = static_cast<float>(Q[0]->AsNumber()); M.JumpTop = static_cast<float>(Q[1]->AsNumber()); M.JumpDown = static_cast<float>(Q[2]->AsNumber()); }
        if (const TSharedPtr<FJsonObject> H = Obj(O, TEXT("hit")); H.IsValid()) { M.HitAt = Float(H, TEXT("t")); M.Limb = FName(*Str(H, TEXT("limb"))); M.Zone = FName(*Str(H, TEXT("zone"))); M.HitPlace = Three(*Arr(H, TEXT("at"))); }
        if (const TSharedPtr<FJsonObject> W = Obj(O, TEXT("meet")); W.IsValid())
        {
            if (const auto& At = *Arr(W, TEXT("at")); At.Num() > 1) M.MeetAt = FVector2D(At[0]->AsNumber(), At[1]->AsNumber());
            M.MeetYaw = Float(W, TEXT("yaw"));
            if (const TSharedPtr<FJsonObject> G = Obj(W, TEXT("grip")); G.IsValid()) { M.GripAt = Float(G, TEXT("t")); M.GripHand = FName(*Str(G, TEXT("hand"))); M.GripOn = FName(*Str(G, TEXT("on"))); M.GripAlong = Float(G, TEXT("along"), .5f); }
        }
    }
    Out.Name();
    static const TMap<FString, EKerbsideEnd> Ends = { { TEXT("hit"), EKerbsideEnd::Hit }, { TEXT("hard"), EKerbsideEnd::Hard }, { TEXT("fall"), EKerbsideEnd::Fall }, { TEXT("behind"), EKerbsideEnd::Behind }, { TEXT("block"), EKerbsideEnd::Block }, { TEXT("dodge"), EKerbsideEnd::Dodge }, { TEXT("cuff"), EKerbsideEnd::Cuff } };
    for (const TSharedPtr<FJsonObject>& O : Objects(Root, TEXT("pairs")))
    {
        FKerbsideMovePair P;
        P.A = Out.IndexOf(FName(*Str(O, TEXT("a")))); P.B = Out.IndexOf(FName(*Str(O, TEXT("b"))));
        const EKerbsideEnd* End = Ends.Find(Str(O, TEXT("end")));
        if (P.A == INDEX_NONE || P.B == INDEX_NONE || !End) continue;
        P.End = *End; P.Zone = FName(*Str(O, TEXT("zone"))); P.Apart = Float(O, TEXT("apart"), 1.f); P.Aside = Float(O, TEXT("aside")); P.High = Float(O, TEXT("high")); P.At = Float(O, TEXT("b_at")); P.Turn = Float(O, TEXT("turn"), 180.f);
        Out.Pairs.Add(P);
    }
    if (const TSharedPtr<FJsonObject> G = Obj(Root, TEXT("girth")); G.IsValid())
        for (const auto& P : G->Values)
        {
            const TArray<TSharedPtr<FJsonValue>>* M = nullptr;
            if (!P.Value.IsValid() || !P.Value->TryGetArray(M) || M->Num() != FKerbsideGirth::Num) continue;
            FKerbsideGirth& Of = Out.Girths.Add(FString(P.Key));
            for (int32 I = 0; I < FKerbsideGirth::Num; ++I) Of.M[I] = FMath::Clamp(static_cast<float>((*M)[I]->AsNumber()), .03f, .4f);
        }
    if (const TSharedPtr<FJsonObject> U = Obj(Root, TEXT("under")); U.IsValid()) for (const auto& P : U->Values) if (P.Value.IsValid() && P.Value->Type == EJson::Number) Out.Unders.Add(FString(P.Key), static_cast<float>(P.Value->AsNumber()));
    Out.Frames.Append(Bytes.GetData() + 16 + Head[1], Head[2] * Stride);
    return Out.Moves.Num() > 0;
}

FKerbsideGirth FKerbsideMoves::GirthOf(const USkeletalMesh* Mesh) const
{
    if (!Mesh) return FKerbsideGirth();
    // (Dressed anew, the body under it is "female_01__body": as thick as in what they came in.)
    FString Name = Mesh->GetName(), Rest;
    if (Name.Split(TEXT("__"), &Rest, nullptr)) Name = Rest;
    const FKerbsideGirth* G = Girths.Find(Name);
    return G ? *G : FKerbsideGirth();
}

float FKerbsideMoves::UnderOf(const USkeletalMesh* Mesh) const
{
    FString Name = Mesh ? Mesh->GetName() : FString(), Rest;
    if (Name.Split(TEXT("__"), &Rest, nullptr)) Name = Rest;
    const float* U = Unders.Find(Name);
    return U ? *U : .16f;
}

const FKerbsideMoves* FKerbsideMoves::Get()
{
    // (Read by the game's thread before any body asks for it: UKerbsideMoves::Initialize.)
    static TUniquePtr<FKerbsideMoves> Book;
    static bool bLooked = false;
    if (bLooked || !IsInGameThread()) return Book.Get();
    bLooked = true;
    TUniquePtr<FKerbsideMoves> Made = MakeUnique<FKerbsideMoves>();
    TArray<uint8> Bytes; FString File;
    bool bRead = false;
    if (FParse::Value(FCommandLine::Get(), TEXT("KerbsideMoves="), File)) bRead = FFileHelper::LoadFileToArray(Bytes, *File) && Read(Bytes, *Made);
    else if (FPackageName::DoesPackageExist(BookAt))
        if (const UKerbsideMoveBook* Asset = LoadObject<UKerbsideMoveBook>(nullptr, *FString::Printf(TEXT("%s.Book"), BookAt))) bRead = Read(Asset->Bytes, *Made);
    if (bRead) { Book = MoveTemp(Made); UE_LOG(LogTemp, Display, TEXT("Kerbside moves: %d moves, %d pairs"), Book->Moves.Num(), Book->Pairs.Num()); }
    else UE_LOG(LogTemp, Warning, TEXT("Kerbside moves: no library of moves (tools/unreal/moves_setup.py brings it in): blows are the old ones"));
    return Book.Get();
}

void FKerbsideMoves::Sample(const FKerbsideMove& Move, float T, FKerbsideTurns& Out, FKerbsideWent* Went) const
{
    float F = FMath::Max(0.f, T) * 30.f;
    if (Move.bLoop) F = FMath::Fmod(F, static_cast<float>(Move.Frames)); else F = FMath::Min(F, static_cast<float>(Move.Frames - 1));
    const int32 A = FMath::FloorToInt32(F), B = Move.bLoop ? (A + 1) % Move.Frames : FMath::Min(A + 1, Move.Frames - 1);
    const float K = F - A;
    const uint8* PA = Frames.GetData() + static_cast<int64>(Move.From + A) * Stride;
    const uint8* PB = Frames.GetData() + static_cast<int64>(Move.From + B) * Stride;
    float VA[7], VB[7]; FMemory::Memcpy(VA, PA, 28); FMemory::Memcpy(VB, PB, 28);
    const auto Mix = [&](int32 I) { return static_cast<double>(FMath::Lerp(VA[I], VB[I], K)); };
    Out.Hips = FVector(Mix(0), Mix(1), Mix(2));
    if (Went) { Went->At = FVector(Mix(3), Mix(4), Mix(5)); Went->Turn = static_cast<float>(Mix(6)); }
    for (int32 J = 0; J < Joints; ++J)
    {
        int16 QA[4], QB[4]; FMemory::Memcpy(QA, PA + 28 + J * 8, 8); FMemory::Memcpy(QB, PB + 28 + J * 8, 8);
        Out.Q[J] = FQuat::FastLerp(FQuat(QA[0], QA[1], QA[2], QA[3]) * (1.0 / 32767.0), FQuat(QB[0], QB[1], QB[2], QB[3]) * (1.0 / 32767.0), K).GetNormalized();
    }
}

FKerbsideTurns FKerbsideTurns::Mixed(const FKerbsideTurns& A, const FKerbsideTurns& B, float K)
{
    FKerbsideTurns Out;
    Out.Hips = FMath::Lerp(A.Hips, B.Hips, static_cast<double>(K));
    for (int32 J = 0; J < 22; ++J) Out.Q[J] = FQuat::Slerp(A.Q[J], B.Q[J], K);
    return Out;
}

FKerbsideTurns FKerbsideTurns::Turned(float Degrees) const
{
    if (FMath::IsNearlyZero(Degrees)) return *this;
    const FQuat R = Round(FMath::DegreesToRadians(Degrees));
    FKerbsideTurns Out;
    Out.Hips = R.RotateVector(Hips);
    for (int32 J = 0; J < 22; ++J) Out.Q[J] = R * Q[J];
    return Out;
}

// ---- a body that wears them --------------------------------------------------------------------------

TSharedPtr<const FKerbsideWear, ESPMode::ThreadSafe> FKerbsideWear::For(const USkeletalMesh* Mesh)
{
    static TMap<FObjectKey, TSharedPtr<const FKerbsideWear, ESPMode::ThreadSafe>> Made;
    if (!Mesh) return nullptr;
    if (const auto* Had = Made.Find(FObjectKey(Mesh))) return *Had;
    return Made.Add(FObjectKey(Mesh), Make(Mesh->GetRefSkeleton()));
}

TSharedPtr<const FKerbsideWear, ESPMode::ThreadSafe> FKerbsideWear::Make(const FReferenceSkeleton& Ref)
{
    const TArray<FTransform>& Local = Ref.GetRefBonePose();
    const int32 N = Local.Num();
    TArray<FString> Plain; Plain.SetNum(N);
    TMap<FString, int32> At;
    for (int32 B = 0; B < N; ++B)
    {
        FString S = Ref.GetBoneName(B).ToString().ToLower();
        if (S.RemoveFromStart(TEXT("mixamorig"))) while (S.Len() && (S[0] == TEXT(':') || S[0] == TEXT('_'))) S.RightChopInline(1);
        Plain[B] = S; if (!At.Contains(S)) At.Add(S, B);
    }
    for (const TCHAR* Needs : FKerbsideMoves::Names) if (!At.Contains(FString(Needs).ToLower())) return nullptr;
    // As bound, in the page's axes and facing ahead.
    TArray<FQuat> Q0; TArray<FVector> P0; Q0.SetNum(N); P0.SetNum(N);
    {
        TArray<FTransform> Whole; Whole.SetNum(N);
        for (int32 B = 0; B < N; ++B) { const int32 Up = Ref.GetParentIndex(B); Whole[B] = Up == INDEX_NONE ? Local[B] : Local[B] * Whole[Up]; const FQuat Q = Whole[B].GetRotation().GetNormalized(); const FVector P = Whole[B].GetLocation() / 100.0; Q0[B] = FQuat(-Q.X, -Q.Z, -Q.Y, Q.W); P0[B] = FVector(P.X, P.Z, P.Y); }
    }
    TSharedRef<FKerbsideWear, ESPMode::ThreadSafe> Out = MakeShared<FKerbsideWear, ESPMode::ThreadSafe>();
    const FVector Across = P0[At[TEXT("leftupleg")]] - P0[At[TEXT("rightupleg")]];
    Out->Face = FMath::Atan2(-Across.Z, Across.X);
    const FQuat Ahead = Round(-Out->Face);
    for (int32 B = 0; B < N; ++B) { Q0[B] = Ahead * Q0[B]; P0[B] = Ahead.RotateVector(P0[B]); }
    // The T-pose: each bone carried by its parent's turn, then the limbs laid along their axes, the hands by their knuckles
    // (docs/city/hoops/wear.mjs; the parents come first in Unreal's own order).
    TArray<FQuat> D; TArray<FVector> P; D.Init(FQuat::Identity, N); P = P0;
    static const TMap<FString, TPair<FString, FVector>> Aim = {
        { TEXT("leftupleg"), { TEXT("leftleg"), FVector(0, -1, 0) } }, { TEXT("leftleg"), { TEXT("leftfoot"), FVector(0, -1, 0) } }, { TEXT("rightupleg"), { TEXT("rightleg"), FVector(0, -1, 0) } }, { TEXT("rightleg"), { TEXT("rightfoot"), FVector(0, -1, 0) } },
        { TEXT("leftarm"), { TEXT("leftforearm"), FVector(1, 0, 0) } }, { TEXT("leftforearm"), { TEXT("lefthand"), FVector(1, 0, 0) } }, { TEXT("rightarm"), { TEXT("rightforearm"), FVector(-1, 0, 0) } }, { TEXT("rightforearm"), { TEXT("righthand"), FVector(-1, 0, 0) } } };
    for (int32 B = 0; B < N; ++B)
    {
        const int32 Up = Ref.GetParentIndex(B);
        if (Up != INDEX_NONE) { D[B] = D[Up]; P[B] = P[Up] + D[Up].RotateVector(P0[B] - P0[Up]); }
        const auto Way = [&](int32 To) { return D[B].RotateVector(P0[To] - P0[B]).GetSafeNormal(); };
        if (const TPair<FString, FVector>* A = Aim.Find(Plain[B])) D[B] = FQuat::FindBetweenNormals(Way(At[A->Key]), A->Value) * D[B];
        else if (Plain[B] == TEXT("lefthand") || Plain[B] == TEXT("righthand"))
        {
            const int32 *M = At.Find(Plain[B] + TEXT("middle1")), *I = At.Find(Plain[B] + TEXT("index1")), *L = At.Find(Plain[B] + TEXT("pinky1"));
            if (M && I && L)
            {
                D[B] = FQuat::FindBetweenNormals(Way(*M), FVector(Plain[B] == TEXT("lefthand") ? 1 : -1, 0, 0)) * D[B];
                const FVector Row = D[B].RotateVector(P0[*I] - P0[B]) - D[B].RotateVector(P0[*L] - P0[B]);
                const double A2 = FMath::Atan2(Row.Y, Row.Z);
                D[B] = FQuat(FMath::Sin(A2 * .5), 0, 0, FMath::Cos(A2 * .5)) * D[B];
            }
        }
        else if (Plain[B] == TEXT("leftfoot") || Plain[B] == TEXT("rightfoot"))
        {
            // (The sole as flat as it was bound, turned to point ahead.)
            const FVector Toe = P0[At[Plain[B].Replace(TEXT("foot"), TEXT("toebase"))]] - P0[B];
            D[B] = Round(static_cast<float>(-FMath::Atan2(Toe.X, Toe.Z)));
        }
    }
    int32 Bone[22];
    for (int32 J = 0; J < 22; ++J) Bone[J] = At[FString(FKerbsideMoves::Names[J]).ToLower()];
    Out->Bones.SetNum(N);
    static const TCHAR* const Fingers[5] = { TEXT("index"), TEXT("middle"), TEXT("ring"), TEXT("pinky"), TEXT("thumb") };
    for (int32 B = 0; B < N; ++B)
    {
        FBone& O = Out->Bones[B];
        O.Ref = D[B] * Q0[B];
        for (int32 J = 0; J < 22; ++J) if (Bone[J] == B) O.Joint = O.Under = static_cast<int8>(J);
        for (int32 S = 0; S < 2; ++S) for (int32 F = 0; F < 5; ++F) for (int32 K = 1; K <= 3; ++K)
            if (Plain[B] == FString::Printf(TEXT("%shand%s%d"), S ? TEXT("left") : TEXT("right"), Fingers[F], K))
            { O.Under = static_cast<int8>(S ? FKerbsideMoves::LeftHand : FKerbsideMoves::RightHand); O.Knuckle = static_cast<int8>(K); O.Finger = static_cast<int8>(F % 4); O.bThumb = F == 4; O.bLeft = S != 0; }
    }
    for (int32 J = 0; J < 22; ++J) Out->Offsets[J] = FKerbsideMoves::Parent[J] < 0 ? FVector::ZeroVector : P[Bone[J]] - P[Bone[FKerbsideMoves::Parent[J]]];
    for (int32 J = 0; J < 22; ++J) Out->BoneOf[J] = Bone[J];
    Out->HipsBone = Bone[0];
    Out->Ankle = static_cast<float>(P0[Bone[FKerbsideMoves::LeftFoot]].Y);
    Out->Leg = static_cast<float>(Out->Offsets[FKerbsideMoves::LeftLeg].Size() + Out->Offsets[FKerbsideMoves::LeftFoot].Size());
    Out->Tall = static_cast<float>(P0[Bone[FKerbsideMoves::Head]].Y + .215);
    return Out->Leg > .2f ? TSharedPtr<const FKerbsideWear, ESPMode::ThreadSafe>(Out) : nullptr;
}

void FKerbsideWear::Places(const FKerbsideMoves& Book, const FKerbsideTurns& Pose, FVector (&Out)[22]) const
{
    Out[0] = FVector(Pose.Hips.X, Pose.Hips.Y - Book.Ankle, Pose.Hips.Z) * Leg + FVector(0, Ankle, 0);
    for (int32 J = 1; J < 22; ++J) { const int32 Up = FKerbsideMoves::Parent[J]; Out[J] = Out[Up] + Pose.Q[Up].RotateVector(Offsets[J]); }
}

void FKerbsideWear::Pose(const FKerbsideMoves& Book, const FKerbsideTurns& Turns, FKerbsidePose& Out) const
{
    Places(Book, Turns, Out.At);
    for (int32 J = 0; J < 22; ++J) Out.Q[J] = Turns.Q[J];
}

bool FKerbsideWear::Stood(const USkeletalMeshComponent* Body, FKerbsidePose& Out) const
{
    if (!Body) return false;
    const TArray<FTransform>& Now = Body->GetComponentSpaceTransforms();
    if (Now.Num() < Bones.Num()) return false;
    const FQuat Back = Round(-Face);
    for (int32 J = 0; J < 22; ++J)
    {
        const FTransform& T = Now[BoneOf[J]]; const FVector P = T.GetLocation() / 100.0;
        // (The mirror undoes itself: TurnOf and HipsAt, backwards.)
        Out.At[J] = Back.RotateVector(FVector(P.X, P.Z, P.Y));
        Out.Q[J] = (Back * ToUnreal(T.GetRotation()) * Bones[BoneOf[J]].Ref.Inverse()).GetNormalized();
    }
    return !Out.At[FKerbsideMoves::Head].Equals(Out.At[FKerbsideMoves::Hips], .05);
}

FVector FKerbsideWear::HipsAt(const FKerbsideMoves& Book, const FKerbsideTurns& Pose) const
{
    return ToUnreal(Round(Face).RotateVector(FVector(Pose.Hips.X, Pose.Hips.Y - Book.Ankle, Pose.Hips.Z) * Leg + FVector(0, Ankle, 0)));
}

bool FKerbsideWear::TurnOf(int32 Bone, const FKerbsideTurns& Pose, float Curl, FQuat& Out) const
{
    if (!Bones.IsValidIndex(Bone) || Bones[Bone].Under < 0) return false;
    const FBone& B = Bones[Bone];
    FQuat Q = Pose.Q[B.Under];
    if (B.Knuckle > 0)
    {
        // (A knuckle more than the ones beyond it; the little finger a touch more than the first.)
        static constexpr float Bends[3] = { .95f, 1.15f, .8f };
        const float S = B.bLeft ? -1.f : 1.f;
        for (int32 K = 0; K < B.Knuckle; ++K)
        {
            const float A = B.bThumb ? (K == 0 ? .15f : .3f) * Curl : Curl * (Bends[K] + B.Finger * .06f);
            Q = Q * (B.bThumb ? Round(-A * S) : FQuat(0, 0, FMath::Sin(A * S * .5f), FMath::Cos(A * .5f)));
        }
    }
    Out = ToUnreal(Round(Face) * Q * B.Ref);
    return true;
}

void FKerbsideWear::Reach(const FKerbsideMoves& Book, FKerbsideTurns& Pose, int32 Limb, const FVector& Tip, const FVector& Want, float Share, float MostM) const
{
    const int32 Low = FKerbsideMoves::Parent[Limb], High = FKerbsideMoves::Parent[Low];
    FVector At[22]; Places(Book, Pose, At);
    const FVector Off = (Want - At[Limb] - Pose.Q[Limb].RotateVector(Tip)).GetClampedToMaxSize(MostM) * Share;
    const FVector A = At[High], B = At[Low], C = At[Limb], To = C + Off;
    const double L1 = (B - A).Size(), L2 = (C - B).Size();
    const FVector Dir = (To - A).GetSafeNormal();
    if (Dir.IsNearlyZero() || L1 < .01 || L2 < .01) return;
    const double Far = FMath::Clamp((To - A).Size(), FMath::Abs(L1 - L2) + .01, L1 + L2 - .002);
    // (The elbow, or the knee, stays on the side it was bent to.)
    FVector Pole = (B - A) - Dir * ((B - A) | Dir);
    if (!Pole.Normalize(1e-6)) { Pole = FVector(0, 0, 1) - Dir * Dir.Z; if (!Pole.Normalize(1e-6)) return; }
    const double Cos = FMath::Clamp((L1 * L1 + Far * Far - L2 * L2) / (2.0 * L1 * Far), -1.0, 1.0);
    const FVector Joint = A + Dir * (L1 * Cos) + Pole * (L1 * FMath::Sqrt(1.0 - Cos * Cos)), End = A + Dir * Far;
    Pose.Q[High] = FQuat::FindBetweenNormals((B - A).GetSafeNormal(), (Joint - A).GetSafeNormal()) * Pose.Q[High];
    Pose.Q[Low] = FQuat::FindBetweenNormals((C - B).GetSafeNormal(), (End - Joint).GetSafeNormal()) * Pose.Q[Low];
}

FVector FKerbsideWear::FromBody(const FVector& V) const { return Round(-Face).RotateVector(FVector(V.X, V.Z, V.Y) / 100.0); }
FVector FKerbsideWear::ToBody(const FVector& V) const { return ToUnreal(Round(Face).RotateVector(V)); }

float FKerbsideWear::Hold(const FKerbsideMoves& Book, FKerbsideTurns& Pose, TConstArrayView<FKerbsideTouch> Held) const
{
    using M = FKerbsideMoves;
    //: How much of the bow each joint of the back has: the head stays up and looks ahead.
    static constexpr float Bows[M::Joints] = { .3f, 0, 0, 0, 0, 0, 0, 0, 0, .55f, .8f, 1.f, .6f, .2f, 1.f, 1.f, 1.f, 1.f, 1.f, 1.f, 1.f, 1.f };
    const auto Bowed = [&](float A)
    {
        FKerbsideTurns T = Pose;
        for (int32 J = 0; J < M::Joints; ++J) if (Bows[J] > 0.f) T.Q[J] = FQuat(FVector(1, 0, 0), A * Bows[J]) * T.Q[J];
        for (const FKerbsideTouch& H : Held) T.Q[H.Limb] = FQuat::Slerp(Pose.Q[H.Limb], H.Turn, H.Share);
        return T;
    };
    // How far a limb is from being long enough, with a little of it left bent.
    const auto Short = [&](const FKerbsideTurns& T, const FKerbsideTouch& H, double Of)
    {
        FVector At[22]; Places(Book, T, At);
        const int32 Low = M::Parent[H.Limb], High = M::Parent[Low];
        return FVector::Dist(H.Want - T.Q[H.Limb].RotateVector(H.Tip), At[High]) - Of * (Offsets[Low].Size() + Offsets[H.Limb].Size());
    };
    const auto Arms = [&](float A)
    {
        double Most = -1.0; const FKerbsideTurns T = Bowed(A);
        for (const FKerbsideTouch& H : Held) if (H.Limb == M::LeftHand || H.Limb == M::RightHand) Most = FMath::Max(Most, Short(T, H, .94) * H.Share);
        return Most;
    };
    float Least = 0.f, Bow = 0.f;
    if (Arms(0.f) > 0.0)
    {
        Bow = 1.6f;
        for (int32 I = 0; I < 12; ++I) { const float Mid = (Least + Bow) * .5f; if (Arms(Mid) > 0.0) Least = Mid; else Bow = Mid; }
    }
    // (Taking hold: so much of the bow as of the way there.)
    float Taken = 0.f; for (const FKerbsideTouch& H : Held) Taken = FMath::Max(Taken, H.Share);
    Bow *= Taken;
    Pose = Bowed(Bow);
    for (const FKerbsideTouch& H : Held)
    {
        if (H.Limb == M::LeftFoot || H.Limb == M::RightFoot)
        {
            const FQuat Level = Pose.Q[H.Limb];
            for (float Down = .05f; Down < .7f && Short(Pose, H, .985) > 0.0; Down += .05f) Pose.Q[H.Limb] = FQuat(FVector(1, 0, 0), Down * H.Share) * Level;
        }
        Reach(Book, Pose, H.Limb, H.Tip, H.Want, H.Share, 3.f);
    }
    return Bow;
}

void FKerbsideWear::Grasp(const FKerbsideMoves& Book, FKerbsideTurns& Pose, int32 Limb, const FVector& Want, float Share) const
{
    const int32 Low = FKerbsideMoves::Parent[Limb], High = FKerbsideMoves::Parent[Low];
    FVector At[22]; Places(Book, Pose, At);
    const double L1 = Offsets[Low].Size(), L2 = Offsets[Limb].Size() + PalmM, Out = Limb == FKerbsideMoves::LeftHand ? 1.0 : -1.0;
    const FVector A = At[High], Dir = (Want - A).GetSafeNormal();
    if (Dir.IsNearlyZero() || L1 < .01) return;
    const double Far = FMath::Clamp((Want - A).Size(), FMath::Abs(L1 - L2) + .01, L1 + L2 - .002);
    FVector Pole(Out, .2, .2); Pole -= Dir * (Pole | Dir);
    if (!Pole.Normalize(1e-6)) return;
    const double Cos = FMath::Clamp((L1 * L1 + Far * Far - L2 * L2) / (2.0 * L1 * Far), -1.0, 1.0);
    const FVector Joint = A + Dir * (L1 * Cos) + Pole * (L1 * FMath::Sqrt(1.0 - Cos * Cos)), End = A + Dir * Far, Along(Out, 0, 0);
    const auto Laid = [&](const FQuat& Q, const FVector& Way) { return FQuat::Slerp(Q, FQuat::FindBetweenNormals(Q.RotateVector(Along), Way.GetSafeNormal()) * Q, Share); };
    Pose.Q[High] = Laid(Pose.Q[High], Joint - A);
    Pose.Q[Low] = Laid(Pose.Q[Low], End - Joint);
    Pose.Q[Limb] = FQuat::Slerp(Pose.Q[Limb], Pose.Q[Low], Share);
}

// ---- which blow, and where they stand -------------------------------------------------------------------

float UKerbsideMoves::LiftFor(const FKerbsideMoves& Book, const FKerbsideMovePair& Pair, float SizeA, float SizeB)
{
    const double Y = Book.Moves[Pair.A].HitPlace.Y;
    return static_cast<float>((Y + Pair.High) * SizeB - Y * SizeA);
}

int32 UKerbsideMoves::Choose(const FKerbsideMoves& Book, const FKerbsideStand& Stand, EKerbsideEnd End, TConstArrayView<FName> Recent, FRandomStream& Dice, FName Only)
{
    static const FName Shove(TEXT("Shove")), Shove2(TEXT("ShoveOff")), Tool(TEXT("ToolSwing"));
    const FName Must = !Only.IsNone() ? Only : Stand.bTool ? Tool : Stand.bShoveOnly ? Shove : NAME_None;
    int32 Best = INDEX_NONE; float Least = MAX_flt;
    for (int32 I = 0; I < Book.Pairs.Num(); ++I)
    {
        const FKerbsideMovePair& P = Book.Pairs[I];
        const FKerbsideMove& A = Book.Moves[P.A];
        if (P.End != End || Stand.Not.Contains(I) || (Must.IsNone() ? A.Id == Tool : A.Id != Must && !(Must == Shove && A.Id == Shove2))) continue;
        const float Apart = P.Apart * (.7f * Stand.SizeA + .3f * Stand.SizeB), Step = Stand.ApartM - Apart, Lift = FMath::Abs(LiftFor(Book, P, Stand.SizeA, Stand.SizeB));
        // (Too far to step to, or too high to reach; or with a wall where the other has to go.)
        if (Step > StepMostM || Step < -.6f || (Must.IsNone() && Lift > .3f)) continue;
        if (-Book.Moves[P.B].Goes.Z * Stand.SizeB > Stand.RoomM) continue;
        float Cost = Step > 0.f ? Step * .7f : -Step * 1.4f;
        Cost += FMath::Max(0.f, Lift - .12f) * 1.6f + Dice.GetFraction() * .5f;
        for (int32 R = 0; R < Recent.Num(); ++R) if (Recent[Recent.Num() - 1 - R] == A.Id) { if (R == 0 && Must.IsNone()) Cost += 100.f; else Cost += .6f / (R + 1); break; }
        if (Cost < Least) { Least = Cost; Best = I; }
    }
    return Best;
}

EKerbsideEnd UKerbsideMoves::EndFor(float Roll, float Block, float Dodge, float Edge, bool bSeen)
{
    // Who does not see it coming can do nothing about it.
    if (!bSeen) return EKerbsideEnd::Behind;
    if (Roll < Block) return EKerbsideEnd::Block;
    if (Roll < Block + Dodge) return EKerbsideEnd::Dodge;
    // Of those that land: one in twenty floors them, more for the far stronger, and one in four sends them back.
    const float Left = (Roll - Block - Dodge) / FMath::Max(.01f, 1.f - Block - Dodge);
    const float Falls = FMath::Clamp(.05f + .22f * Edge, .01f, .2f), Hard = FMath::Clamp(.24f + .3f * Edge, .08f, .45f);
    return Left < Falls ? EKerbsideEnd::Fall : Left < Falls + Hard ? EKerbsideEnd::Hard : EKerbsideEnd::Hit;
}

int32 UKerbsideMoves::Marks(const FKerbsideMoves& Book, const FKerbsideMovePair& Pair, const FFighter& B, float T, float High, FVector (&Out)[2], float More)
{
    const FKerbsideMove &MA = Book.Moves[Pair.A], &MB = Book.Moves[Pair.B];
    const float K = Into(Pair, T);
    FKerbsideTurns Turns; FKerbsidePose Is;
    Book.Sample(MB, FMath::Max(0.f, -Pair.At) + FMath::Max(0.f, T - FMath::Max(0.f, Pair.At)), Turns);
    B.Wear->Pose(Book, Turns, Is);
    if (Pair.End == EKerbsideEnd::Dodge)
    {
        const int32 Was = SpotFor(Pair.Zone, false, !FKerbsideMoves::IsLeft(MA.Limb), false);
        Out[0] = Out[1] = OnBody(B.Stand, B.Girth, Was, 1.0, .08);
        return 1;
    }
    if (Pair.End == EKerbsideEnd::Block)
    {
        // On the arm that is put up, wherever along it the fist comes by: a small one lower down on a tall one's arm.
        const int32 Fore = MB.Limb == FName(TEXT("LeftForeArm")) ? FKerbsideMoves::LeftForeArm : FKerbsideMoves::RightForeArm;
        const auto Arm = [Fore, High, More, &B](const FKerbsidePose& P)
        {
            const FVector Long = P.At[Fore + 1] - P.At[Fore], Along = Long.GetSafeNormal(), Off = FVector(0, 0, 1) - Along * Along.Z;
            const double U = FMath::Abs(Long.Y) < .04 ? .55 : FMath::Clamp((High - P.At[Fore].Y) / Long.Y, .15, .95);
            return P.At[Fore] + Long * U + Off / FMath::Max(.2, Off.Size()) * (B.Girth.M[FKerbsideGirth::Fore] + More);
        };
        Out[0] = Out[1] = FMath::Lerp(Arm(B.Stand), Arm(Is), static_cast<double>(K));
        return 1;
    }
    // (Face to face a left hand comes from their right.)
    // (Whoever is struck is still standing as they stood when it comes: half a breath into what it does to them, no more.)
    const bool bBehind = Pair.End == EKerbsideEnd::Behind;
    const int32 Which = SpotFor(Pair.Zone, bBehind, !FKerbsideMoves::IsLeft(MA.Limb), MA.bBoth);
    // (The right hand on their left as they face it, on their right from behind.)
    const double Side = (FKerbsideMoves::IsLeft(MA.Limb) ? -1.0 : 1.0) * (bBehind ? -1.0 : 1.0);
    for (int32 I = 0; I < (MA.bBoth ? 2 : 1); ++I) { const double S = MA.bBoth ? (I ? -Side : Side) : 1.0; Out[I] = FMath::Lerp(OnBody(B.Stand, B.Girth, Which, S, More), OnBody(Is, B.Girth, Which, S, More), static_cast<double>(K)); }
    return MA.bBoth ? 2 : 1;
}

UKerbsideMoves::FFit UKerbsideMoves::Fit(const FKerbsideMoves& Book, const FKerbsideMovePair& Pair, const FFighter& A, const FFighter& B)
{
    const FKerbsideMove &MA = Book.Moves[Pair.A], &MB = Book.Moves[Pair.B];
    const int32 Hand = FKerbsideMoves::JointOf(MA.Limb);
    if (Hand == INDEX_NONE || MA.HitAt < 0.f) return { Pair.Apart, Pair.Aside };
    const int32 Low = FKerbsideMoves::Parent[Hand], High = FKerbsideMoves::Parent[Low];
    // The striker as the blow lands, and what of them gets there.
    FKerbsideTurns Turns, Ours; FKerbsideWent Went, First, Gone; FKerbsidePose P;
    Book.Sample(MA, MA.HitAt, Ours, &Gone); A.Wear->Pose(Book, Ours, P);
    const FQuat Turned = Round(Gone.Turn); const FVector Way = FVector(Gone.At.X, 0, Gone.At.Z) * A.Wear->Leg;
    const auto Out = [&](const FVector& V) { return (Turned.RotateVector(V) + Way) * A.Scale; };
    FVector Tip = Out(P.At[Hand] + P.Q[Hand].RotateVector(TipOf(Hand, MA.Tool)));
    const double Tall = Tip.Y;
    if (MA.bBoth) { const int32 Other = Hand == FKerbsideMoves::RightHand ? FKerbsideMoves::LeftHand : FKerbsideMoves::RightHand; Tip = (Tip + Out(P.At[Other] + P.Q[Other].RotateVector(TipOf(Other, MA.Tool)))) * .5; }
    const FVector Wrist = Out(P.At[Hand]), Top = Out(P.At[High]);
    // The struck one, and how far they have been carried by then.
    FVector On[2]; const int32 N = Marks(Book, Pair, B, MA.HitAt, static_cast<float>(Tall / B.Scale), On);
    if (Pair.End != EKerbsideEnd::Dodge)
    {
        const float Begins = FMath::Max(0.f, Pair.At), In = FMath::Max(0.f, -Pair.At);
        Book.Sample(MB, In, Turns, &First); Book.Sample(MB, In + FMath::Max(0.f, MA.HitAt - Begins), Turns, &Went);
        const FVector D = Went.At - First.At;
        for (int32 I = 0; I < N; ++I) On[I] = Round(Went.Turn - First.Turn).RotateVector(On[I]) + FVector(D.X, 0, D.Z) * B.Wear->Leg;
    }
    const FVector Want = (N > 1 ? (On[0] + On[1]) * .5 : On[0]) * B.Scale;
    // Higher or lower than it was captured: the arm has so much less left to go ahead with, and they stand so much nearer.
    const double Long = (A.Wear->Offsets[Low].Size() + A.Wear->Offsets[Hand].Size()) * A.Scale * .985, Side = Wrist.X - Top.X, Up = Wrist.Y + Want.Y - Tip.Y - Top.Y;
    const double Most = Top.Z + FMath::Sqrt(FMath::Max(.04, Long * Long - Side * Side - Up * Up)), Ahead = Tip.Z - FMath::Max(0.0, Wrist.Z - Most);
    const FQuat Facing = Round(FMath::DegreesToRadians(Pair.Turn));
    const FVector S = Facing.RotateVector(FVector(Want.X, 0, Want.Z));
    FFit Fits{ static_cast<float>(Ahead - S.Z), static_cast<float>(Tip.X - S.X), 0.f, static_cast<float>(Tall / B.Scale) };
    // What the arm at its longest still leaves.
    for (int32 I = 0; I < N; ++I)
    {
        const int32 Limb = I == 0 ? Hand : Hand == FKerbsideMoves::RightHand ? FKerbsideMoves::LeftHand : FKerbsideMoves::RightHand;
        const FVector Point = TipOf(Limb, MA.Tool), To = Turned.UnrotateVector((Facing.RotateVector(On[I] * B.Scale) + FVector(Fits.Aside, 0, Fits.Apart)) / A.Scale - Way);
        A.Wear->Reach(Book, Ours, Limb, Point, To, 1.f, ReachMostM); A.Wear->Pose(Book, Ours, P);
        Fits.Miss = FMath::Max(Fits.Miss, static_cast<float>(FVector::Dist(P.At[Limb] + P.Q[Limb].RotateVector(Point), To)) * A.Scale);
    }
    return Fits;
}

namespace
{
    /** An officer's own front from the head down, and how thick a hand is between two people (m): tools/moves/touch.py Cuff. */
    TArray<FVector, TInlineAllocator<8>> FrontOf(const FKerbsidePose& P, const FKerbsideGirth& G)
    {
        using S = FKerbsideGirth;
        return { OnBody(P, G, S::Head), OnBody(P, G, S::Chin), OnBody(P, G, S::Chest), OnBody(P, G, S::Breast), OnBody(P, G, S::Breast, -1.0), OnBody(P, G, S::Belly), P.At[0] + P.Q[0].RotateVector(FVector(0, 0, G.M[S::Belly])) };
    }
    constexpr double CuffRoom = .19, CuffClear = .08, CuffLift = .34, CuffDown = .22, CuffWide = .06, CuffBent = .93;
}

UKerbsideMoves::FFit UKerbsideMoves::Behind(const FKerbsideMoves& Book, const FKerbsideMovePair& Pair, const FFighter& A, const FFighter& B)
{
    using S = FKerbsideGirth;
    double Apart = 0.0;
    for (const float T : { .5f, 1.2f, 1.9f, 2.6f })
    {
        FKerbsideTurns Turns; FKerbsidePose PA, PB;
        Book.Sample(Book.Moves[Pair.A], T, Turns); A.Wear->Pose(Book, Turns, PA);
        Book.Sample(Book.Moves[Pair.B], T, Turns); B.Wear->Pose(Book, Turns, PB);
        const FVector Backs[] = { OnBody(PB, B.Girth, S::Nape), OnBody(PB, B.Girth, S::Back), OnBody(PB, B.Girth, S::Blade), OnBody(PB, B.Girth, S::Blade, -1.0), PB.At[0] + PB.Q[0].RotateVector(FVector(0, 0, -B.Girth.M[S::Back] - .04)) };
        const FVector Hands[] = { PB.At[FKerbsideMoves::LeftHand] - FVector(0, 0, .06), PB.At[FKerbsideMoves::RightHand] - FVector(0, 0, .06) };
        for (const FVector& F : FrontOf(PA, A.Girth))
        {
            const auto Off = [&](const FVector& On, double Room) { if (FMath::Abs(F.Y * A.Scale - On.Y * B.Scale) < .32) Apart = FMath::Max(Apart, F.Z * A.Scale - On.Z * B.Scale + Room); };
            for (const FVector& On : Backs) Off(On, CuffRoom);
            for (const FVector& On : Hands) Off(On, .05);
        }
    }
    const float Size = .5f * (A.Wear->Tall * A.Scale + B.Wear->Tall * B.Scale) / 1.75f;
    return { static_cast<float>(Apart > 0.0 ? Apart : Pair.Apart * Size), Pair.Aside * Size };
}

void UKerbsideMoves::Hold(const FKerbsideMoves& Book, const FKerbsideMovePair& Pair, const FFighter& A, const FFighter& B, const FFit& Set, float T, FVector (&Wrists)[2], FVector (&Palms)[2])
{
    using M = FKerbsideMoves;
    FKerbsideTurns Turns, Theirs; FKerbsidePose PA, PB;
    Book.Sample(Book.Moves[Pair.A], T, Turns); A.Wear->Pose(Book, Turns, PA);
    Book.Sample(Book.Moves[Pair.B], T, Theirs); B.Wear->Pose(Book, Theirs, PB);
    // (No nearer to the officer's own front than their hands are thick.)
    double Clear = 0.0; const auto Front = FrontOf(PA, A.Girth); for (int32 I = 2; I < Front.Num(); ++I) Clear = FMath::Max(Clear, Front[I].Z * A.Scale + CuffClear);
    for (int32 I = 0; I < 2; ++I)
    {
        const int32 Hand = I ? M::RightHand : M::LeftHand, Low = M::Parent[Hand], High = M::Parent[Low];
        const FVector Top = PA.At[High] * A.Scale, Is = PB.At[Hand], In(Set.Aside, 0, Set.Apart);
        const double Up = FMath::Clamp((PA.At[High].Y - CuffDown) * A.Scale / B.Scale - Is.Y, 0.0, CuffLift), Long = (A.Wear->Offsets[Low].Size() + A.Wear->Offsets[Hand].Size() + FKerbsideWear::PalmM) * A.Scale * CuffBent;
        for (int32 K = 0; K < 9; ++K)
        {
            Wrists[I] = Is + FVector(I ? -CuffWide : CuffWide, Up, -.04 - .025 * K);
            const FVector On = (Wrists[I] - FVector(0, 0, .03)) * B.Scale + In;
            if (FVector::Dist(On, Top) <= Long || On.Z - .025 * B.Scale < Clear) break;
        }
        // (As far as their own arm goes there.)
        B.Wear->Reach(Book, Theirs, Hand, FVector::ZeroVector, Wrists[I], 1.f, ReachMostM);
        FVector At[22]; B.Wear->Places(Book, Theirs, At);
        Palms[I] = ((At[Hand] - FVector(0, 0, .03)) * B.Scale + In) / A.Scale;
    }
}

UKerbsideMoves::FPlaces UKerbsideMoves::PlacesFor(float Apart, float Aside, float Turn, const FVector2D& A, float YawA, const FVector2D& B, float YawB)
{
    FPlaces Out;
    const FVector2D To = B - A;
    const float Way = To.SizeSquared() > 1.0 ? static_cast<float>(FMath::RadiansToDegrees(FMath::Atan2(To.Y, To.X))) : YawA;
    Out.YawA = FRotator::NormalizeAxis(Way + FMath::RadiansToDegrees(FMath::Atan2(Aside, Apart)));
    Out.YawB = FRotator::NormalizeAxis(Out.YawA + Turn);
    const double R = FMath::DegreesToRadians(Out.YawA);
    const FVector2D Ahead(FMath::Cos(R), FMath::Sin(R)), Left(FMath::Sin(R), -FMath::Cos(R));
    // Most of the way is A's to go; B gives a quarter of it.
    const FVector2D Off = B - (Ahead * Apart + Left * Aside) * 100.0 - A;
    Out.A = A + Off * .75; Out.B = B - Off * .25;
    const float TurnA = FMath::Abs(FMath::FindDeltaAngleDegrees(YawA, Out.YawA)), TurnB = FMath::Abs(FMath::FindDeltaAngleDegrees(YawB, Out.YawB));
    Out.Seconds = FMath::Clamp(FMath::Max3(static_cast<float>(Off.Size() * .75) / 420.f, TurnA / 800.f, TurnB / 600.f), .04f, StepMostS);
    return Out;
}

// ---- who is where --------------------------------------------------------------------------------------

UKerbsideMoves* UKerbsideMoves::In(const UWorld* World) { return World ? World->GetSubsystem<UKerbsideMoves>() : nullptr; }

void UKerbsideMoves::Initialize(FSubsystemCollectionBase& Collection)
{
    Super::Initialize(Collection);
    UWorld* World = GetWorld();
    if (!World || !World->IsGameWorld()) return;
    FKerbsideMoves::Get();
    Dice.Initialize(static_cast<int32>(FPlatformTime::Cycles()));
    Each = FWorldDelegates::OnWorldPreActorTick.AddWeakLambda(this, [this](UWorld* W, ELevelTick, float Dt) { if (W == GetWorld() && !W->IsPaused()) Step(Dt); });
}

void UKerbsideMoves::Deinitialize()
{
    FWorldDelegates::OnWorldPreActorTick.Remove(Each);
    Acting.Reset(); Bouts.Reset();
    Super::Deinitialize();
}

double UKerbsideMoves::Clock() const { return GetWorld()->GetTimeSeconds() - Stood; }

UKerbsideGaitAnim* UKerbsideMoves::GaitOf(const AActor* Who)
{
    const ACharacter* C = Cast<ACharacter>(Who);
    return C && C->GetMesh() ? Cast<UKerbsideGaitAnim>(C->GetMesh()->GetAnimInstance()) : nullptr;
}

UKerbsideMoves::FActing* UKerbsideMoves::ActingOf(const AActor* Who) { return Who ? Acting.FindByPredicate([Who](const FActing& P) { return P.Who.Get() == Who; }) : nullptr; }
const UKerbsideMoves::FActing* UKerbsideMoves::ActingOf(const AActor* Who) const { return Who ? Acting.FindByPredicate([Who](const FActing& P) { return P.Who.Get() == Who; }) : nullptr; }
bool UKerbsideMoves::IsActing(const AActor* Who) const { const FActing* P = ActingOf(Who); return P && !P->bRides; }
float UKerbsideMoves::FActing::Into(double When) const { return FKerbsideBlowTime::At(In, static_cast<float>(FMath::Max(0.0, When - Begins)), Rate, RateTo); }

AActor* UKerbsideMoves::BodyOf(const FString& Person) const
{
    const TActorIterator<AKerbsideLiveCity> City(GetWorld());
    return City && !Person.IsEmpty() ? City->BodyOf(Person) : nullptr;
}

FString UKerbsideMoves::PersonOf(const AActor* Who) const
{
    const TActorIterator<AKerbsideLiveCity> City(GetWorld());
    return City ? City->PersonIn(Who) : FString();
}

float UKerbsideMoves::SizeOf(const AActor* Who) const
{
    UKerbsideGaitAnim* Gait = GaitOf(Who);
    return Gait && Gait->CanWear() ? Gait->Wear->Tall * static_cast<float>(Gait->GetSkelMeshComponent()->GetComponentScale().Z) / 1.75f : 1.f;
}

UKerbsideMoves::FFighter UKerbsideMoves::FighterOf(const AActor* Who) const
{
    const FKerbsideMoves* Book = FKerbsideMoves::Get();
    const UKerbsideGaitAnim* Gait = GaitOf(Who);
    const USkeletalMeshComponent* Body = Gait->GetSkelMeshComponent();
    FFighter F; F.Wear = Gait->Wear.Get(); F.Scale = static_cast<float>(Body->GetComponentScale().Z); F.Girth = Book->GirthOf(Body->GetSkeletalMeshAsset());
    // (Bent by the last blow, they are upright again by the time this one comes; as it comes the bones are read once more.)
    if (ActingOf(Who) || !Gait->Wear->Stood(Body, F.Stand)) Gait->Wear->Pose(*Book, Upright(*Book), F.Stand);
    return F;
}

bool UKerbsideMoves::RoomFor(const FString& Person, const FVector2D& From, FVector2D& Middle, float& Room) const
{
    if (Bouts.IsEmpty()) return false;
    const double Now = Clock();
    for (const FBout& B : Bouts)
    {
        // (Of one who lies there it is let go of: who comes to see to them has to get to them.)
        if (!B.bTwo && Now > B.Lands + 2.0) continue;
        const FActing *A = ActingOf(B.A.Get()), *O = ActingOf(B.B.Get());
        if (!A || !O || A->Bout != B.Number || O->Bout != B.Number || A->Person == Person || O->Person == Person) continue;
        Middle = (A->Now + O->Now) * .5; Room = RoomCm + static_cast<float>((A->Now - O->Now).Size() * .5);
        if (FVector2D::DistSquared(From, Middle) < FMath::Square(static_cast<double>(Room) + 150.0)) return true;
    }
    return false;
}

FVector2D UKerbsideMoves::KeepOff(const FVector2D& From, const FVector2D& To, const FVector2D& Middle, float Room, float Dt)
{
    const FVector2D Out = From - Middle; const double D = Out.Size();
    if (D < Room - 1.0) return From + (D > 1.0 ? Out / D : FVector2D(1.0, 0.0)) * FMath::Min(Room - D, 150.0 * Dt);
    return AKerbsideLiveCity::StepRound(From, To, Middle, Room);
}

FVector UKerbsideMoves::WorldOf(const FActing& P, const FVector& Place) const { return Placed(P, P.Now, P.NowYaw, Place); }

FVector UKerbsideMoves::Placed(const FActing& P, const FVector2D& At, float Yaw, const FVector& Place) const
{
    const USkeletalMeshComponent* Body = P.Body.Get();
    const double R = FMath::DegreesToRadians(Yaw), S = Body ? Body->GetComponentScale().Z * 100.0 : 100.0, Z = Body ? Body->GetComponentLocation().Z : 0.0;
    return FVector(At.X + (FMath::Cos(R) * Place.Z + FMath::Sin(R) * Place.X) * S, At.Y + (FMath::Sin(R) * Place.Z - FMath::Cos(R) * Place.X) * S, Z + Place.Y * S);
}

FVector UKerbsideMoves::InBody(const FActing& P, const FVector& World) const
{
    const USkeletalMeshComponent* Body = P.Body.Get();
    const double R = FMath::DegreesToRadians(P.NowYaw), S = Body ? Body->GetComponentScale().Z * 100.0 : 100.0, Z = Body ? Body->GetComponentLocation().Z : 0.0;
    const double X = World.X - P.Now.X, Y = World.Y - P.Now.Y;
    return FVector((FMath::Sin(R) * X - FMath::Cos(R) * Y) / S, (World.Z - Z) / S, (FMath::Cos(R) * X + FMath::Sin(R) * Y) / S);
}

float UKerbsideMoves::RoomBehind(const AActor* From, const AActor* Who, float FarCm) const
{
    const FVector At = Who->GetActorLocation(), Way = (At - From->GetActorLocation()).GetSafeNormal2D();
    FHitResult Hit; FCollisionQueryParams Not(SCENE_QUERY_STAT(KerbsideMoves), false, From); Not.AddIgnoredActor(Who);
    return GetWorld()->SweepSingleByObjectType(Hit, At, At + Way * FarCm, FQuat::Identity, FCollisionObjectQueryParams(ECC_WorldStatic), FCollisionShape::MakeSphere(24.f), Not) ? static_cast<float>(Hit.Distance) : FarCm;
}

AActor* UKerbsideMoves::InFront(const AKerbsideWalker* You, bool bTool) const
{
    const TActorIterator<AKerbsideLiveCity> City(GetWorld());
    if (!City) return nullptr;
    const FVector At = You->GetActorLocation(), Way = You->GetActorForwardVector();
    AActor* Best = nullptr; double Least = 1e9;
    for (const TPair<FString, FVector>& P : City->PeopleNear(At, 250.f))
    {
        AActor* Who = City->BodyOf(P.Key);
        const FNear* N = Near.Find(P.Key);
        if (!Who || (N && N->bChild) || FMath::Abs(P.Value.Z + 88.0 - At.Z) > 90.0) continue;
        if (const FActing* On = ActingOf(Who); On && (On->bFallen || On->bGotUp)) continue;
        const FVector To = Who->GetActorLocation() - At;
        const double Far = To.Size2D(), Ahead = Far > 1.0 ? (To.GetSafeNormal2D() | Way) : 1.0;
        if (Ahead < .5 || Far * (1.6 - .6 * Ahead) >= Least) continue;
        FHitResult Hit; FCollisionQueryParams Not(SCENE_QUERY_STAT(KerbsideMoves), false, You); Not.AddIgnoredActor(Who);
        if (GetWorld()->LineTraceSingleByObjectType(Hit, At + FVector(0, 0, 25), Who->GetActorLocation() + FVector(0, 0, 25), FCollisionObjectQueryParams(ECC_WorldStatic), Not)) continue;
        Least = Far * (1.6 - .6 * Ahead); Best = Who;
    }
    return Best;
}

// ---- begun, gone through, over ------------------------------------------------------------------------------

UKerbsideMoves::FActing* UKerbsideMoves::Begin(AActor* Who, const FKerbsideMove* Move, const FVector2D& At, float Yaw, double Begins, float In)
{
    UKerbsideGaitAnim* Gait = GaitOf(Who);
    if (!Move || !Gait || !Gait->CanWear()) return nullptr;
    const double Now = Clock();
    FActing* P = ActingOf(Who);
    const bool bWas = P != nullptr;
    if (!P) P = &Acting.AddDefaulted_GetRef();
    const FVector Here = Who->GetActorLocation();
    P->Who = Who; P->Body = Gait->GetSkelMeshComponent(); P->Wear = Gait->Wear; P->Move = Move;
    P->bYou = Who->IsA<AKerbsideWalker>(); P->Person = P->bYou ? FString() : PersonOf(Who);
    P->From = P->Now = FVector2D(Here); P->FromYaw = P->NowYaw = static_cast<float>(Who->GetActorRotation().Yaw);
    P->At = At; P->Yaw = Yaw; P->Set = Now; P->There = P->Begins = Begins; P->In = In; P->Ends = Begins + (Move->bLoop ? 1e9 : Move->Seconds - In);
    P->Bout = INDEX_NONE; P->bA = P->bBegun = P->bLetGo = P->bFallen = P->bGotUp = false; P->Fade = .2f;
    P->Thrown = FVector2D::ZeroVector; P->ThrownFor = P->Spun = P->InFor = 0.f;
    P->Free = P->Takes = 0.0; P->Rate = 1.f; P->RateTo = 0.f; P->bRides = false;
    P->bRises = FMath::Abs(Move->Goes.Y) > .12; P->Z = static_cast<float>(Here.Z);
    Gait->bLed = true;
    if (!bWas) { Gait->Move = nullptr; Gait->MoveShare = 0.f; }
    if (AKerbsideWalker* You = Cast<AKerbsideWalker>(Who))
    {
        You->Carry(false);
        You->GetCharacterMovement()->StopMovementImmediately();
        if (P->bRises) You->GetCharacterMovement()->SetMovementMode(MOVE_Flying);
        You->ShowMove(static_cast<float>(FMath::Min(P->Ends - Now, 6.0)));
    }
    return P;
}

bool UKerbsideMoves::Play(AActor* Who, FName Id)
{
    const FKerbsideMoves* Book = FKerbsideMoves::Get();
    const FKerbsideMove* Move = Book ? Book->Find(Id) : nullptr;
    return Move && Begin(Who, Move, FVector2D(Who->GetActorLocation()), static_cast<float>(Who->GetActorRotation().Yaw), Clock(), 0.f) != nullptr;
}

bool UKerbsideMoves::PlayTwo(AActor* A, AActor* B, FName Id, bool bCut)
{
    const FKerbsideMoves* Book = FKerbsideMoves::Get();
    if (!Book || !A || !B || !GaitOf(A) || !GaitOf(B) || !GaitOf(A)->CanWear() || !GaitOf(B)->CanWear()) return false;
    const FKerbsideMove *MA = Book->Find(FName(*(Id.ToString() + TEXT(".A")))), *MB = Book->Find(FName(*(Id.ToString() + TEXT(".B"))));
    FKerbsideMovePair Cuff; bool bCuff = false;
    for (const FKerbsideMovePair& P : Book->Pairs) if (P.End == EKerbsideEnd::Cuff && Book->Moves[P.A].Id == Id) { Cuff = P; bCuff = true; MA = &Book->Moves[P.A]; MB = &Book->Moves[P.B]; }
    if (!MA || !MB) return false;
    const double Now = Clock();
    const FVector2D AtB(B->GetActorLocation());
    const float YawB = static_cast<float>(B->GetActorRotation().Yaw), Size = .5f * (SizeOf(A) + SizeOf(B));
    // (B is so far ahead of A and to A's left, and turned so far to the left of A's way.)
    const FFighter Ours = FighterOf(A), Theirs = FighterOf(B); FFit Set;
    if (bCuff) Set = Behind(*Book, Cuff, Ours, Theirs);
    const FVector2D Gap = bCuff ? FVector2D(Set.Aside, Set.Apart) : MA->MeetAt * Size;
    const float YawA = FRotator::NormalizeAxis(YawB + (bCuff ? Cuff.Turn : MA->MeetYaw));
    const double R = FMath::DegreesToRadians(YawA);
    const FVector2D AtA = AtB - (FVector2D(FMath::Cos(R), FMath::Sin(R)) * Gap.Y + FVector2D(FMath::Sin(R), -FMath::Cos(R)) * Gap.X) * 100.0;
    const float Off = static_cast<float>(FVector2D::Distance(AtA, FVector2D(A->GetActorLocation())));
    const double Begins = bCut ? Now : Now + FMath::Clamp(FMath::Max(Off / 260.f, FMath::Abs(FMath::FindDeltaAngleDegrees(static_cast<float>(A->GetActorRotation().Yaw), YawA)) / 360.f), .08f, .9f);
    if (!Begin(A, MA, AtA, YawA, Begins, 0.f) || !Begin(B, MB, AtB, YawB, Begins, 0.f)) return false;
    FBout& Bout = Bouts.AddDefaulted_GetRef();
    Bout.Number = ++Numbers; Bout.A = A; Bout.B = B; Bout.Blow = MA; Bout.bTwo = true; Bout.bTold = true; Bout.Lands = Begins; Bout.Mine = Ours; Bout.Other = Theirs; Bout.Set = Set; if (bCuff) Bout.Pair = Cuff;
    FActing *PA = ActingOf(A), *PB = ActingOf(B);
    PA->Bout = PB->Bout = Bout.Number; PA->bA = true;
    if (bCut) for (FActing* P : { PA, PB }) { P->From = P->Now = P->At; P->FromYaw = P->NowYaw = P->Yaw; }
    return true;
}

FName UKerbsideMoves::FallFor(float Facing, float Way, float& OutYaw)
{
    // Struck from behind they crumple forwards; from before, on to the back; from a side, turned round to it and down.
    const float Off = FMath::Abs(FMath::FindDeltaAngleDegrees(Facing, Way));
    OutYaw = Off < 70.f ? Way : FRotator::NormalizeAxis(Way + 180.f);
    return Off < 70.f ? FName(TEXT("FallDown")) : Off < 130.f ? FName(TEXT("FallBackTurn")) : FName(TEXT("FallBack"));
}

bool UKerbsideMoves::Knock(AActor* Who, float Way, const FVector2D& To)
{
    const FKerbsideMoves* Book = FKerbsideMoves::Get();
    UKerbsideGaitAnim* Gait = GaitOf(Who);
    if (!Book || !Gait || !Gait->CanWear()) return false;
    static const FName Group(TEXT("fall"));
    // (Down already, or on the way there from a blow that ends so.)
    if (const FActing* P = ActingOf(Who); P && (P->bFallen || P->Move->Group == Group)) return false;
    const float Facing = static_cast<float>(Who->GetActorRotation().Yaw); float Yaw = 0.f;
    const FName Id = FallFor(Facing, Way, Yaw);
    const FKerbsideMove* Move = Book->Find(Id) ? Book->Find(Id) : Book->Find(TEXT("FallBack"));
    if (!Move) return false;
    // How far the captured body's hips went of themselves; the rest is what they are thrown.
    FKerbsideTurns End; FKerbsideWent First, Last;
    Book->Sample(*Move, 0.f, End, &First); Book->Sample(*Move, Move->Seconds, End, &Last);
    const double S = Gait->Wear->Leg * Gait->GetSkelMeshComponent()->GetComponentScale().Z * 100.0, R = FMath::DegreesToRadians(Yaw);
    const FVector D = Last.At - First.At + End.Hips;
    const FVector2D At(Who->GetActorLocation()), Goes = FVector2D(FMath::Cos(R) * D.Z + FMath::Sin(R) * D.X, FMath::Sin(R) * D.Z - FMath::Cos(R) * D.X) * S;
    FVector2D More = To - At - Goes;
    // Never drawn back towards what struck them; and not into a wall.
    const FVector2D Along(FMath::Cos(FMath::DegreesToRadians(Way)), FMath::Sin(FMath::DegreesToRadians(Way)));
    if ((More | Along) < 0.0) More -= Along * (More | Along);
    if (const double Far = More.Size(); Far > 1.0)
    {
        FHitResult Hit; FCollisionQueryParams Not(SCENE_QUERY_STAT(KerbsideMoves), false, Who); const FVector From = Who->GetActorLocation(), Out(More / Far, 0.0);
        if (GetWorld()->SweepSingleByObjectType(Hit, From, From + Out * (Far + 40.0), FQuat::Identity, FCollisionObjectQueryParams(ECC_WorldStatic), FCollisionShape::MakeSphere(24.f), Not)) More = More.GetSafeNormal() * FMath::Clamp(Hit.Distance - 40.0, 0.0, Far);
    }
    FActing* P = Begin(Who, Move, At, Yaw, Clock(), 0.f);
    if (!P) return false;
    P->Thrown = More; P->ThrownFor = FMath::Clamp(static_cast<float>(More.Size()) / 550.f, .4f, 1.2f);
    P->Spun = FMath::FindDeltaAngleDegrees(Facing, Yaw); P->InFor = .16f; P->NowYaw = Facing;
    UE_LOG(LogTemp, Display, TEXT("Kerbside knocked: %s %s, struck the way %.0f facing %.0f, thrown %.0f cm in %.2f s"), P->bYou ? TEXT("you") : *P->Person, *Move->Id.ToString(), Way, Facing, More.Size(), P->ThrownFor);
    return true;
}

void UKerbsideMoves::Stop(const AActor* Who, float Fade)
{
    if (FActing* P = ActingOf(Who)) { P->Fade = FMath::Max(.02f, Fade); P->Ends = FMath::Min(P->Ends, Clock() + P->Fade); P->bLetGo = true; P->bFallen = false; }
}

bool UKerbsideMoves::HoldsKeys(const AActor* Who, bool bMoves)
{
    FActing* P = ActingOf(Who);
    if (!P) return false;
    const double Now = Clock();
    // A blow that has landed, or one you took: the legs are yours from here, and the arms finish what they began (the owner, 2 January 2027:
    // "one natural movement, then your control comes back immediately").
    if (bMoves && !P->bRides && P->IsFree(Now)) P->bRides = true;
    if (P->bRides) return false;
    // A key down where the move may be left: it is let go of, and the body is yours as soon as that is seen.
    if (bMoves && !P->bLetGo && !P->Move->bLoop && !P->Move->bHold && P->Move->Early > 0.f && Now > P->Ends - P->Move->Early) Stop(Who, .16f);
    return true;
}

void UKerbsideMoves::GiveWay(const AActor* Who)
{
    FActing* P = ActingOf(Who);
    if (!P || !P->IsFree(Clock())) return;
    // (The arms go over from where they are into what comes next: no cut.)
    if (UKerbsideGaitAnim* Gait = GaitOf(Who)) { Gait->bLed = false; Gait->Touch = FKerbsideTouch(); }
    Acting.RemoveAt(static_cast<int32>(P - Acting.GetData()));
}

bool UKerbsideMoves::Leads(const FString& Person, FName Act, float Lift, const FVector2D& Sent, FVector2D& At, float& Yaw)
{
    FActing* P = Acting.FindByPredicate([&Person](const FActing& Q) { return !Q.bYou && Q.Person == Person; });
    if (!P) return false;
    At = P->Now; Yaw = P->NowYaw;
    // (Over it, and off: whoever runs from you runs now, not when the last of it has been played.)
    if (!P->bLetGo && P->IsFree(Clock()) && FVector2D::DistSquared(Sent, P->Now) > FMath::Square(45.0)) Stop(P->Who.Get(), .25f);
    if (P->bFallen)
    {
        // Down till the city has them up: on the ground as they fell, and off it on the crew's stretcher.
        static const FName Lies(TEXT("LieHurt")), Falls(TEXT("Fall"));
        const double Now = Clock();
        if (Lift > 5.f) Stop(P->Who.Get(), .3f);
        else if (Act != Lies && Act != Falls && Now > P->Ends + 1.2) Rise(*P, Now);
    }
    return true;
}

void UKerbsideMoves::Rise(FActing& P, double Now)
{
    const FKerbsideMoves* Book = FKerbsideMoves::Get();
    AActor* Who = P.Who.Get();
    UKerbsideGaitAnim* Gait = GaitOf(Who);
    if (!Book || !Gait) { P.bFallen = false; P.Ends = Now; return; }
    const FKerbsideMove* Up = nullptr;
    static const FName Group(TEXT("up"));
    for (const FKerbsideMove& M : Book->Moves) if (M.Group == Group && (!Up || M.On == P.Move->On)) { Up = &M; if (M.On == P.Move->On) break; }
    if (!Up) { P.bFallen = false; P.Ends = Now; return; }
    // Lying as the fall left them: the head the same way, the hips in the same place, whichever way each was captured.
    FKerbsideTurns End, First;
    Book->Sample(*P.Move, P.Move->Seconds, End); Book->Sample(*Up, 0.f, First);
    const float Turn = FMath::FindDeltaAngleDegrees(Up->Lies, P.Move->Lies), Yaw = FRotator::NormalizeAxis(P.NowYaw - Turn);
    const double S = P.Wear->Leg * Gait->GetSkelMeshComponent()->GetComponentScale().Z * 100.0;
    const auto Out = [S](const FVector& Hips, float Degrees) { const double R = FMath::DegreesToRadians(Degrees); return FVector2D(FMath::Cos(R) * Hips.Z + FMath::Sin(R) * Hips.X, FMath::Sin(R) * Hips.Z - FMath::Cos(R) * Hips.X) * S; };
    const FVector2D At = P.Now + Out(End.Hips, P.NowYaw) - Out(First.Hips, Yaw);
    Gait->MoveTurned = Turn; Gait->bMoveJoined = true;
    if (FActing* Q = Begin(Who, Up, At, Yaw, Now, 0.f)) { Q->From = Q->Now = At; Q->FromYaw = Q->NowYaw = Yaw; Q->bGotUp = true; }
}

void UKerbsideMoves::Finish(FActing& P)
{
    AActor* Who = P.Who.Get();
    if (UKerbsideGaitAnim* Gait = GaitOf(Who)) { Gait->bLed = false; Gait->Touch = FKerbsideTouch(); if (P.bLetGo || !P.Move->bHold) Gait->MoveShare = FMath::Min(Gait->MoveShare, .02f); }
    if (AKerbsideWalker* You = Cast<AKerbsideWalker>(Who); You && P.bRises) You->GetCharacterMovement()->SetMovementMode(MOVE_Falling);
}

void UKerbsideMoves::Drive(FActing& P, double Now, float Dt)
{
    const FKerbsideMoves* Book = FKerbsideMoves::Get();
    AActor* Who = P.Who.Get();
    UKerbsideGaitAnim* Gait = GaitOf(Who);
    const FVector2D Was = P.Now; const float WasYaw = P.NowYaw;
    AKerbsideWalker* Own = Cast<AKerbsideWalker>(Who);
    // What takes more than your arms has you from when it lands, and not before.
    const bool bTaken = P.bRides && P.Takes > 0.0 && Now >= P.Takes;
    if (P.bRides && Own && (Own->IsSat() || Own->IsHidden() || Own->IsCarried() || Own->IsFlying() || (Gait->Move && Gait->Move != P.Move && P.bBegun))) { P.bLetGo = true; P.Ends = Now; return; }
    // (Put somewhere else by other hands in the middle of it -- the hospital, home, a courtroom: let go of, not dragged back.)
    if (P.bYou && P.bBegun && !P.bRides && Scene.Step == 0 && FVector2D::Distance(FVector2D(Who->GetActorLocation()), Was) > 120.0) { P.bLetGo = true; P.bFallen = false; P.Ends = Now; return; }
    const double S = P.Wear->Leg * Gait->GetSkelMeshComponent()->GetComponentScale().Z * 100.0;
    if (P.bRides && !bTaken) { P.Now = P.From = P.At = FVector2D(Who->GetActorLocation()); P.NowYaw = P.FromYaw = static_cast<float>(Who->GetActorRotation().Yaw); }
    // The small steps to where it begins, on their own feet.
    else if (Now < P.There)
    {
        const float K = Smooth(0.f, 1.f, static_cast<float>((Now - P.Set) / FMath::Max(.001, P.There - P.Set)));
        P.Now = FMath::Lerp(P.From, P.At, static_cast<double>(K));
        P.NowYaw = FRotator::NormalizeAxis(P.FromYaw + FMath::FindDeltaAngleDegrees(P.FromYaw, P.Yaw) * K);
    }
    else { P.Now = P.At; P.NowYaw = P.Yaw; }
    const FVector2D Base = P.Now; const float BaseYaw = P.NowYaw;
    float T = P.In, Rise = 0.f;
    if (Now >= P.Begins && P.bRides && !bTaken) T = P.Into(Now);
    else if (Now >= P.Begins)
    {
        // As far as the captured body had gone by now: its feet are where theirs were, and nothing slides.
        // (The steps up to the other go on under it: one movement, not one after the other.)
        T = P.Into(Now);
        FKerbsideTurns Pose; FKerbsideWent Start, Went;
        Book->Sample(*P.Move, P.In, Pose, &Start); Book->Sample(*P.Move, T, Pose, &Went);
        const FVector D = Went.At - Start.At; const double R = FMath::DegreesToRadians(P.Yaw);
        const FVector2D Gone = FVector2D(FMath::Cos(R) * D.Z + FMath::Sin(R) * D.X, FMath::Sin(R) * D.Z - FMath::Cos(R) * D.X) * S;
        if (bTaken)
        {
            // From where you are and as you are turned, into where it has you.
            P.bRides = false; P.Takes = 0.0; P.From = P.At = FVector2D(Who->GetActorLocation()) - Gone; P.FromYaw = static_cast<float>(Who->GetActorRotation().Yaw); P.Set = Now; P.There = Now + .14;
            P.Now = P.At + Gone; P.NowYaw = P.FromYaw;
        }
        else P.Now = Base + Gone;
        P.NowYaw = FRotator::NormalizeAxis((bTaken ? P.FromYaw : BaseYaw) - FMath::RadiansToDegrees(Went.Turn - Start.Turn));
        Rise = static_cast<float>(D.Y * S);
        if (P.ThrownFor > 0.f)
        {
            // (Off at once, and slower as they come to lie.)
            const double Left = 1.0 - FMath::Clamp((Now - P.Begins) / P.ThrownFor, 0.0, 1.0);
            P.Now += P.Thrown * (1.0 - Left * Left);
            P.NowYaw = FRotator::NormalizeAxis(P.NowYaw - P.Spun * (1.f - Smooth(0.f, .4f, static_cast<float>(Now - P.Begins))));
        }
    }
    // The striker's guard is up as they step in; whoever is hit is hit at once.
    const double Early = P.bA ? .15 : .0;
    const float InFor = P.InFor > 0.f ? P.InFor : P.bA ? .15f : P.In > 0.f ? .1f : .08f;
    float Share = FMath::Clamp(static_cast<float>(Now - FMath::Max(P.Begins - Early, P.Set)) / InFor, 0.f, 1.f);
    if (P.bLetGo || !P.Move->bHold) Share = FMath::Min(Share, FMath::Clamp(static_cast<float>(P.Ends - Now) / P.Fade, 0.f, 1.f));
    else if (Now > P.Ends && !P.bFallen) { static const FName Fall(TEXT("fall")); P.bFallen = P.Move->Group == Fall; }
    // Whose the legs are: the walk's while they step up to the other, and again as soon as the keys are yours.
    const float Legs = P.bRides || (Now < P.There && FVector2D::DistSquared(P.From, P.At) > FMath::Square(static_cast<double>(FKerbsideBlowTime::WalkedCm))) ? 0.f : 1.f;
    Gait->LegShare = FMath::FInterpConstantTo(Gait->LegShare, Legs, Dt, 9.f); Gait->LegsToldAt = GFrameCounter;
    if (Now >= P.Begins - Early && (Gait->Move != P.Move || !P.bBegun))
    {
        // (The same again is begun again.)
        if (Gait->Move == P.Move) Gait->Move = nullptr;
        Gait->MixFor = P.bGotUp ? .35f : P.bA || P.InFor > 0.f ? .16f : .09f; Gait->SetMove(P.Move, T, FMath::Max(Share, Gait->MoveShare)); P.bBegun = true;
    }
    else if (P.bBegun) { Gait->MoveTime = T; Gait->MoveShare = Now < P.Ends - P.Fade || (P.Move->bHold && !P.bLetGo) ? FMath::Max(Share, Gait->MoveShare) : Share; }
    // (Out of one and not yet in the next: the last goes on to its end meanwhile.)
    else if (Gait->Move) Gait->MoveTime += Dt;
    // The body put there.
    if (P.bRides) return;
    if (AKerbsideWalker* You = Own)
    {
        FVector To(P.Now, P.bRises ? P.Z + Rise : You->GetActorLocation().Z);
        You->GetCharacterMovement()->Velocity = FVector(0.0, 0.0, P.bRises ? 0.0 : You->GetCharacterMovement()->Velocity.Z);
        // (Into nothing solid: a wall stops the feet as it would have stopped theirs. A move that goes up is let through what it climbs.)
        for (const FBout& B : Bouts) if (B.Number == P.Bout) for (AActor* O : { B.A.Get(), B.B.Get() }) if (O && O != Who) You->GetCapsuleComponent()->IgnoreActorWhenMoving(O, true);
        if (P.bRises || Scene.Step > 0) You->SetActorLocation(To, false);
        else if (FVector2D::DistSquared(FVector2D(You->GetActorLocation()), P.Now) > .0025)
        {
            // (Over the lip of a kerb as a foot would be: along a little higher up, and down again.)
            const double Z = You->GetActorLocation().Z;
            You->SetActorLocation(You->GetActorLocation() + FVector(0, 0, 24), true); You->SetActorLocation(FVector(P.Now, You->GetActorLocation().Z), true); You->SetActorLocation(FVector(FVector2D(You->GetActorLocation()), Z - 4.0), true);
        }
        if (!P.bRises) { const FVector2D Got(You->GetActorLocation()); if (!Got.Equals(P.Now, .5)) { P.At += Got - P.Now; if (Now < P.There) P.From += Got - P.Now; P.Now = Got; } }
        You->FaceNow(P.NowYaw);
    }
    const float Speed = Dt > 0.f ? static_cast<float>((P.Now - Was).Size()) / Dt : 0.f;
    Gait->Speed = Now < P.There ? Speed : 0.f;
    Gait->Turning = Dt > 0.f && Now < P.There ? FMath::FindDeltaAngleDegrees(WasYaw, P.NowYaw) / Dt : 0.f;
}

void UKerbsideMoves::Touches(double Now)
{
    const FKerbsideMoves* Book = FKerbsideMoves::Get();
    for (FBout& B : Bouts)
    {
        FActing *A = ActingOf(B.A.Get()), *O = ActingOf(B.B.Get());
        if (!A || !O || A->Bout != B.Number || O->Bout != B.Number) continue;
        UKerbsideGaitAnim* Gait = GaitOf(B.A.Get());
        if (!Gait) continue;
        FKerbsideTouch Touch;
        if (B.bTwo && B.Pair.End == EKerbsideEnd::Cuff)
        {
            // The officer's hands at your wrists, and the wrists where those hands get to.
            const float T = static_cast<float>(FMath::Max(0.0, Now - A->Begins));
            FVector Wrists[2], Palms[2]; Hold(*Book, B.Pair, B.Mine, B.Other, B.Set, T, Wrists, Palms);
            Touch.Limb = FKerbsideMoves::LeftHand; Touch.bBoth = Touch.bGrasp = true; Touch.Want = Palms[0]; Touch.WantOther = Palms[1]; Touch.Share = Smooth(.1f, .5f, T);
            Gait->Touch = Touch;
            if (UKerbsideGaitAnim* Theirs = GaitOf(B.B.Get())) { FKerbsideTouch Up; Up.Limb = FKerbsideMoves::LeftHand; Up.bBoth = true; Up.Want = Wrists[0]; Up.WantOther = Wrists[1]; Up.Share = 1.f; Up.MostM = ReachMostM; Theirs->Touch = Up; }
            continue;
        }
        if (B.bTwo)
        {
            FKerbsideTurns Pose; FVector At[22];
            Book->Sample(*O->Move, O->Into(Now), Pose);
            O->Wear->Places(*Book, Pose, At);
            // Two who were captured holding on: the hand kept on the arm it held, whatever the size of the two.
            if (B.Blow->GripAt < 0.f) continue;
            const int32 On = FKerbsideMoves::JointOf(B.Blow->GripOn), Limb = FKerbsideMoves::JointOf(B.Blow->GripHand);
            if (On == INDEX_NONE || Limb == INDEX_NONE || On + 1 >= FKerbsideMoves::Joints) continue;
            const float T = static_cast<float>(Now - A->Begins);
            Touch.Limb = Limb; Touch.Tip = TipOf(Limb, -.02f);
            Touch.Want = InBody(*A, WorldOf(*O, FMath::Lerp(At[On], At[On + 1], static_cast<double>(B.Blow->GripAlong))));
            Touch.Share = Smooth(B.Blow->GripAt - .25f, B.Blow->GripAt, T) * (1.f - Smooth(B.Blow->Seconds - .35f, B.Blow->Seconds - .05f, T));
            Gait->Touch = Touch;
            continue;
        }
        Touch.Limb = FKerbsideMoves::JointOf(B.Blow->Limb);
        if (Touch.Limb == INDEX_NONE) continue;
        // (Walked out of: it goes where it was thrown.)
        if (B.Pair.End == EKerbsideEnd::Miss) { Gait->Touch = FKerbsideTouch(); continue; }
        // So far into the blow, by the moment it lands: quicker up to there, as captured from there on.
        const auto Into = [&B, A](double At) { return At >= B.Lands ? B.Blow->HitAt + static_cast<float>(At - B.Lands) : A->Into(At); };
        // As they stand, read off their bones, till what was captured has them.
        if (!O->bBegun && Now < B.Lands) O->Wear->Stood(O->Body.Get(), B.Other.Stand);
        if (!B.bMarked)
        {
            FVector On[2]; const int32 N = Marks(*Book, B.Pair, B.Other, Into(FMath::Min(Now, B.Lands)), B.High, On);
            const bool bWas = B.Pair.End == EKerbsideEnd::Dodge;
            for (int32 I = 0; I < 2; ++I) B.Mark[I] = bWas ? Placed(*O, O->At, O->Yaw, On[0]) : WorldOf(*O, On[FMath::Min(I, N - 1)]);
            // (From the moment it lands the head goes, and the fist does not go after it.)
            B.bMarked = Now >= B.Lands;
        }
        Touch.Tip = TipOf(Touch.Limb, B.Blow->Tool); Touch.Want = InBody(*A, B.Mark[0]); Touch.bBoth = B.Blow->bBoth && B.Pair.End != EKerbsideEnd::Block && B.Pair.End != EKerbsideEnd::Dodge; Touch.WantOther = InBody(*A, B.Mark[1]); Touch.MostM = ReachMostM;
        Touch.Share = Smooth(-.17f, -.01f, static_cast<float>(Now - B.Lands)) * (1.f - Smooth(.05f, .2f, static_cast<float>(Now - B.Lands)));
        if (const float After = static_cast<float>(Now - B.Lands); After > 0.f && After < .4f && B.Pair.End != EKerbsideEnd::Dodge)
        {
            // It has landed: it goes on from there as it was captured, but along the skin, not through it.
            FKerbsideTurns Pose; FKerbsidePose Is; Book->Sample(*A->Move, Into(Now), Pose); A->Wear->Pose(*Book, Pose, Is);
            FVector On[2], Out[2]; const float T = Into(Now);
            const int32 N = Marks(*Book, B.Pair, B.Other, T, B.High, On); Marks(*Book, B.Pair, B.Other, T, B.High, Out, .1f);
            const auto Along = [&](int32 I, int32 Limb, const FVector& Tip, const FVector& Landed)
            {
                const FVector Goes = Is.At[Limb] + Is.Q[Limb].RotateVector(Tip), Skin = InBody(*A, WorldOf(*O, On[I])), Away = (InBody(*A, WorldOf(*O, Out[I])) - Skin).GetSafeNormal();
                const FVector At = FMath::Lerp(Landed, Goes, static_cast<double>(Smooth(.05f, .2f, After))), Off = At - Skin; const double Deep = -(Off | Away);
                // (Further to the side it goes past the body, not into it.)
                return Deep > 0.0 && (Off + Away * Deep).Size() < BesideM ? At + Away * Deep : At;
            };
            Touch.Share = 1.f; Touch.Want = Along(0, Touch.Limb, Touch.Tip, Touch.Want);
            if (Touch.bBoth && N > 1) Touch.WantOther = Along(1, Touch.Limb == FKerbsideMoves::RightHand ? FKerbsideMoves::LeftHand : FKerbsideMoves::RightHand, FVector(-Touch.Tip.X, Touch.Tip.Y, Touch.Tip.Z), Touch.WantOther);
        }
        Gait->Touch = Touch;
    }
}

void UKerbsideMoves::Step(float Dt)
{
    if (!FKerbsideMoves::Get()) return;
    // (A picture of the moment it lands: everything in a move stands still for so long.)
    if (StandFor > 0.f && Clock() >= StandAt) { Stood += Dt; StandFor -= Dt; Dt = 0.f; }
    const double Now = Clock();
    if (Foes.Num()) ComeAtYou(Now);
    if (Scene.Step > 0) RunScene(Now, Dt);
    // A blow asked for while the last was still being thrown.
    if (PressedAt > Now - .6)
        if (AKerbsideWalker* You = Cast<AKerbsideWalker>(GetWorld()->GetFirstPlayerController() ? GetWorld()->GetFirstPlayerController()->GetPawn() : nullptr); You && (!ActingOf(You) || ActingOf(You)->IsFree(Now))) { PressedAt = -10.0; Strike(You, bPressedTool); }
    if (!Acting.Num()) return;
    for (int32 I = Acting.Num() - 1; I >= 0; --I)
    {
        FActing& P = Acting[I];
        const AActor* Who = P.Who.Get();
        if (!Who || !GaitOf(Who) || !P.Wear.IsValid() || (P.bYou && Who->IsHidden()) || (!P.bYou && !P.Person.Equals(PersonOf(Who)))) { if (Who) Finish(P); Acting.RemoveAt(I); continue; }
        Drive(P, Now, Dt);
        if (P.bFallen && P.bYou && Now > P.Ends + .8 && Scene.Step == 0) { Rise(P, Now); continue; }
        if (Now >= P.Ends && (P.bLetGo || !P.Move->bHold)) { Finish(P); Acting.RemoveAt(I); }
    }
    Touches(Now);
    if (FKerbsideGapLog::On())
    {
        const auto Once = [this](int32 Bit, const TCHAR* What) { if (!(GapSaid & Bit)) { GapSaid |= Bit; FKerbsideGapLog::Tell(What); } };
        const AKerbsideWalker* You = Cast<AKerbsideWalker>(GetWorld()->GetFirstPlayerController() ? GetWorld()->GetFirstPlayerController()->GetPawn() : nullptr);
        if (const FActing* P = You ? ActingOf(You) : nullptr)
        {
            if (Now >= P->Begins) Once(1, TEXT("your arm is on its way"));
            if (P->IsFree(Now)) { Once(8, TEXT("the keys are yours again")); if (You->GetVelocity().Size2D() > 60.0) Once(16, TEXT("you walk")); }
        }
        for (const FBout& B : Bouts) if (B.bYours && B.Number == Numbers)
        {
            if (const FActing* O = ActingOf(B.B.Get()); O && O->Bout == B.Number && O->bBegun) Once(2, TEXT("the other reacts"));
            if (Now >= B.Lands) Once(4, TEXT("it lands"));
        }
    }
    for (int32 I = Bouts.Num() - 1; I >= 0; --I)
    {
        FBout& B = Bouts[I];
        // Said a moment before it lands: the sound of it is back from the city by then.
        if (!B.bTold) Follow(B, Now);
        if (!B.bTold && Now >= B.Lands - .12) { B.bTold = true; Tell(B); }
        const FActing *A = ActingOf(B.A.Get()), *O = ActingOf(B.B.Get());
        if ((!A || A->Bout != B.Number) && (!O || O->Bout != B.Number) && B.bTold)
        {
            if (ACharacter* You = Cast<AKerbsideWalker>(B.bYours ? B.A.Get() : B.B.Get())) if (AActor* Them = B.bYours ? B.B.Get() : B.A.Get()) You->GetCapsuleComponent()->IgnoreActorWhenMoving(Them, false);
            Bouts.RemoveAt(I);
        }
    }
}

// ---- a fight -------------------------------------------------------------------------------------------------

bool UKerbsideMoves::Strike(AKerbsideWalker* You, bool bTool)
{
    UKerbsideGaitAnim* Gait = GaitOf(You);
    if (!FKerbsideMoves::Get() || !Gait || !Gait->CanWear()) return false;
    const double Now = Clock();
    if (FActing* P = ActingOf(You))
    {
        // In the middle of something: kept for when it is over, or thrown now if this one may be left.
        if (P->bFallen || P->bGotUp || Scene.Step > 0) return true;
        // (At once from the moment it landed: blows that follow one another, not a wait for the arm to come all the way back.)
        if (!P->IsFree(Now) && !(P->bA && P->Move->Early > 0.f && Now > P->Ends - P->Move->Early)) { PressedAt = Now; bPressedTool = bTool; return true; }
    }
    if (You->GetCharacterMovement()->IsFalling()) return true;
    FKerbsideGapLog::Key(TEXT("a blow")); GapSaid = 0;
    AActor* Them = InFront(You, bTool);
    if (!Them || !Fight(You, Them, true, bTool, false)) Air(You, bTool);
    return true;
}

void UKerbsideMoves::Air(AKerbsideWalker* You, bool bTool)
{
    const FKerbsideMoves* Book = FKerbsideMoves::Get();
    static const FName Blow(TEXT("blow")), Tool(TEXT("ToolSwing")), Shove(TEXT("Shove")), Shove2(TEXT("ShoveOff"));
    TArray<const FKerbsideMove*> Any;
    for (const FKerbsideMove& M : Book->Moves) if (M.Group == Blow && (M.Id == Tool) == bTool && M.Id != Shove && M.Id != Shove2 && (bTool || !Recent.Contains(M.Id)) && M.HitAt < .55f) Any.Add(&M);
    if (Any.Num())
    {
        const FKerbsideMove* M = Any[Dice.RandHelper(Any.Num())];
        static const FName Left(TEXT("LeftFoot")), Right(TEXT("RightFoot"));
        const FKerbsideBlowTime When = FKerbsideBlowTime::Air(M->HitAt, M->Limb == Left || M->Limb == Right);
        const FVector Going = You->GetVelocity(); const double Now = Clock();
        if (FActing* P = Begin(You, M, FVector2D(You->GetActorLocation()), static_cast<float>(You->GetActorRotation().Yaw), Now + When.Begins, 0.f))
        {
            // (A fist at nobody is thrown over whatever the legs do: walking, it goes on walking.)
            P->bA = true; P->Rate = When.Rate; P->RateTo = M->HitAt; P->Free = Now + FMath::Max(.001f, When.Free); P->Ends = P->Begins + FKerbsideBlowTime::Long(0.f, M->Seconds, When.Rate, M->HitAt);
            if (When.Free <= 0.f && Going.SizeSquared2D() > 400.0) { P->bRides = true; You->GetCharacterMovement()->Velocity = Going; }
        }
        Recent.Add(M->Id); while (Recent.Num() > 6) Recent.RemoveAt(0);
    }
    if (AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld())) Play->Act(TEXT("punch"), TEXT("\"air\":true"));
}

bool UKerbsideMoves::Fight(AActor* A, AActor* B, bool bYours, bool bTool, bool bPush)
{
    const FKerbsideMoves* Book = FKerbsideMoves::Get();
    UKerbsideGaitAnim *GA = GaitOf(A), *GB = GaitOf(B);
    if (!Book || !GA || !GB || !GA->CanWear() || !GB->CanWear()) return false;
    if (const FActing* P = ActingOf(B); P && (P->bFallen || P->bGotUp)) return false;
    const double Now = Clock();
    const FVector2D AtA(A->GetActorLocation()), AtB(B->GetActorLocation()), To = AtB - AtA;
    const float YawA = static_cast<float>(A->GetActorRotation().Yaw), YawB = static_cast<float>(B->GetActorRotation().Yaw), Back = static_cast<float>(FMath::RadiansToDegrees(FMath::Atan2(-To.Y, -To.X)));
    FKerbsideStand Stand;
    Stand.ApartM = static_cast<float>(To.Size()) / 100.f; Stand.AwayDeg = FMath::Abs(FMath::FindDeltaAngleDegrees(YawB, Back));
    Stand.SizeA = SizeOf(A); Stand.SizeB = SizeOf(B); Stand.RoomM = RoomBehind(A, B, 260.f) / 100.f; Stand.bTool = bTool; Stand.bShoveOnly = bPush;
    const FNear* Them = Near.Find(PersonOf(bYours ? B : A));
    const float Strength = Them ? Them->Strength : 50.f, Edge = FMath::Clamp((bYours ? 50.f - Strength : Strength - 50.f) / 50.f, -1.f, 1.f);
    // (One still reeling from the last does not get an arm up.)
    const bool bBusy = ActingOf(B) && !ActingOf(B)->IsFree(Now);
    const float Block = bBusy ? 0.f : bYours ? (Them ? Them->Block : .1f) : .17f, Dodge = bBusy ? 0.f : bYours ? (Them ? Them->Dodge : .08f) : .13f;
    EKerbsideEnd End = EndFor(Dice.GetFraction(), Block, Dodge, Edge, Stand.AwayDeg < 110.f);
    if (bAsked) End = AskedEnd;
    // The two bodies: how the one is made, how the other stands just now, and how thick they are.
    const FFighter Ours = FighterOf(A), Theirs = FighterOf(B);
    // A blow that this arm gets to this body with; the next best where it does not.
    FFit Set; int32 Which = INDEX_NONE;
    const auto Pick = [&](EKerbsideEnd As, FName Only)
    {
        for (int32 Try = 0; Try < 12; ++Try)
        {
            const int32 I = Choose(*Book, Stand, As, Recent, Dice, Only);
            if (I == INDEX_NONE) return false;
            Set = Fit(*Book, Book->Pairs[I], Ours, Theirs);
            if (Set.Miss <= MissMostM) { Which = I; End = As; return true; }
            Stand.Not.Add(I);
        }
        return false;
    };
    if (!Pick(End, bAsked ? AskedMove : NAME_None)) for (const EKerbsideEnd Other : { EKerbsideEnd::Hit, EKerbsideEnd::Hard, EKerbsideEnd::Behind }) if (End != Other && Pick(Other, NAME_None)) break;
    if (Which == INDEX_NONE) return false;
    const FKerbsideMovePair& Pair = Book->Pairs[Which];
    const FKerbsideMove &MA = Book->Moves[Pair.A], &MB = Book->Moves[Pair.B];
    const FPlaces Go = PlacesFor(Set.Apart, Set.Aside, Pair.Turn, AtA, YawA, AtB, YawB);
    static const FName LeftFoot(TEXT("LeftFoot")), RightFoot(TEXT("RightFoot"));
    const FKerbsideBlowTime When = FKerbsideBlowTime::Of(MA.HitAt, Pair.At, Go.Seconds, MA.Limb == LeftFoot || MA.Limb == RightFoot);
    const double Begins = Now + When.Begins;
    // (Whoever is struck while they wind up does not strike: what they had begun is over, and nobody is told of it.)
    for (FBout& Old : Bouts) if (!Old.bTwo && !Old.bTold && (Old.A == B || Old.A == A)) Old.bTold = true;
    const FVector Going = B->GetVelocity();
    if (!Begin(A, &MA, Go.A, Go.YawA, Begins, 0.f) || !Begin(B, &MB, Go.B, Go.YawB, Now + When.OtherBegins, When.OtherIn)) return false;
    FBout& Bout = Bouts.AddDefaulted_GetRef();
    Bout.Number = ++Numbers; Bout.A = A; Bout.B = B; Bout.Pair = Pair; Bout.Blow = &MA; Bout.Lands = Now + When.Lands; Bout.FromAt = Go.A; Bout.ToAt = Go.B; Bout.bYours = bYours; Bout.Other = Theirs; Bout.High = Set.High;
    FActing *PA = ActingOf(A), *PB = ActingOf(B);
    PA->Bout = PB->Bout = Bout.Number; PA->bA = true; PA->There = PB->There = Now + When.There;
    PA->Rate = When.Rate; PA->RateTo = MA.HitAt; PA->Ends = PA->Begins + FKerbsideBlowTime::Long(0.f, MA.Seconds, When.Rate, MA.HitAt);
    PA->Free = bYours ? Now + When.Free : Bout.Lands + .3;
    // Over it by then, and free to hit back, to run, to walk on. Not one who goes down.
    const auto Over = [End](bool bYou) -> float
    {
        using E = FKerbsideBlowTime::EEnd;
        const E Was = End == EKerbsideEnd::Block ? E::Block : End == EKerbsideEnd::Dodge ? E::Dodge : End == EKerbsideEnd::Behind ? E::Behind : End == EKerbsideEnd::Hard ? E::Hard : E::Hit;
        return FKerbsideBlowTime::OverIt(Was, bYou);
    };
    if (End != EKerbsideEnd::Fall) PB->Free = !bYours && FKerbsideBlowTime::LeavesLegs(End == EKerbsideEnd::Hard ? FKerbsideBlowTime::EEnd::Hard : End == EKerbsideEnd::Dodge ? FKerbsideBlowTime::EEnd::Dodge : FKerbsideBlowTime::EEnd::Hit) ? Now + .001 : Bout.Lands + Over(!bYours);
    if (!bYours)
    {
        // Somebody coming at you takes no key from you: you walk, and what they land is seen on you as you go; sent back or down, it has you as it lands.
        // (Standing still, all of you takes it, as it was captured, till you touch a key.)
        PB->bRides = Going.SizeSquared2D() > 1600.0;
        if (End == EKerbsideEnd::Hard || End == EKerbsideEnd::Fall || End == EKerbsideEnd::Dodge) PB->Takes = Bout.Lands;
        if (AKerbsideWalker* Struck = Cast<AKerbsideWalker>(B)) Struck->GetCharacterMovement()->Velocity = Going;
    }
    // The first of theirs comes as soon as they are over yours, not when your arm is back at your side.
    if (bYours) for (FFoe& F : Foes) if (F.Id == PB->Person) F.Next = FMath::Min(F.Next, FMath::Max(Now, PB->Free) + .05 + .2 * Dice.GetFraction());
    Recent.Add(MA.Id); while (Recent.Num() > 6) Recent.RemoveAt(0);
    UE_LOG(LogTemp, Display, TEXT("Kerbside blow: %s %s -> %s (%s), %.2f m apart, %.0f degrees away, steps %.0f cm in %.2f s to %.2f m, begins %.2f, lands %.2f, keys back %.2f, the other begins %.2f s on"), bYours ? TEXT("you") : TEXT("they"), *MA.Id.ToString(), *MB.Id.ToString(), EndWord(End), Stand.ApartM, Stand.AwayDeg, FVector2D::Distance(AtA, Go.A), Go.Seconds, Set.Apart, When.Begins, When.Lands, When.Free, When.OtherBegins);
    return true;
}

void UKerbsideMoves::Follow(FBout& B, double Now)
{
    // Only one who comes at you, for it is only you who walk while they wind up.
    FActing *A = ActingOf(B.A.Get()), *O = ActingOf(B.B.Get());
    if (B.bYours || B.bTwo || !A || !O || A->Bout != B.Number || O->Bout != B.Number || !O->bRides) return;
    const FVector2D Off = O->Now - B.ToAt;
    A->At = B.FromAt + Off.GetClampedToMaxSize(FollowCm);
    if (Now < B.Lands - .12 || Off.Size() <= FollowCm) return;
    // Out of their reach: they hit nothing, and you nothing felt.
    B.Pair.End = EKerbsideEnd::Miss;
    O->bLetGo = true; O->Takes = 0.0; O->Ends = Now;
}

void UKerbsideMoves::Tell(const FBout& Bout)
{
    AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    const FActing* Them = ActingOf(Bout.bYours ? Bout.B.Get() : Bout.A.Get());
    if (!Play || !Them || Them->Person.IsEmpty()) return;
    // Where they will be when it is over.
    const double R = FMath::DegreesToRadians(Them->Yaw), S = (Them->Body.IsValid() ? Them->Body->GetComponentScale().Z : 1.0) * 100.0;
    const FVector& G = Them->Move->Goes;
    const FVector2D At = Them->At + FVector2D(FMath::Cos(R) * G.Z + FMath::Sin(R) * G.X, FMath::Sin(R) * G.Z - FMath::Cos(R) * G.X) * S;
    Play->Act(TEXT("blow"), FString::Printf(TEXT("\"who\":%s,\"by\":%s,\"end\":%s,\"zone\":%s,\"move\":%s,\"ue\":{\"x\":%.1f,\"y\":%.1f}"), *Quoted(Them->Person), Bout.bYours ? TEXT("\"you\"") : TEXT("\"them\""), *Quoted(EndWord(Bout.Pair.End)), *Quoted(Bout.Pair.Zone.ToString()), *Quoted(Bout.Blow->Id.ToString()), At.X, At.Y));
}

void UKerbsideMoves::Read(const TSharedPtr<FJsonObject>& Fight_)
{
    const APlayerController* PC = GetWorld()->GetFirstPlayerController();
    AKerbsideWalker* You = Cast<AKerbsideWalker>(PC ? PC->GetPawn() : nullptr);
    AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    if (!Fight_.IsValid() || !FKerbsideMoves::Get()) return;
    // (Said once, so that the city leaves the blows to us from the first.)
    if (!bSaid && You && Play && GaitOf(You) && GaitOf(You)->CanWear()) { bSaid = true; Play->Act(TEXT("scene"), TEXT("\"on\":false")); }
    Near.Reset();
    for (const TSharedPtr<FJsonObject>& O : Objects(Fight_, TEXT("near"))) Near.Add(Str(O, TEXT("id")), { Float(O, TEXT("block")), Float(O, TEXT("dodge")), Float(O, TEXT("strength"), 50.f), Flag(O, TEXT("child")) });
    const double Now = Clock();
    TArray<FFoe> Had = MoveTemp(Foes); Foes.Reset();
    for (const TSharedPtr<FJsonObject>& O : Objects(Fight_, TEXT("foes")))
    {
        FFoe F; F.Id = Str(O, TEXT("id")); F.bPush = Str(O, TEXT("does")) == TEXT("push"); F.Next = Now + .05 + .2 * Dice.GetFraction();
        if (const FFoe* W = Had.FindByPredicate([&F](const FFoe& Q) { return Q.Id == F.Id; })) F.Next = W->Next;
        else if (const AActor* Body = BodyOf(F.Id)) if (const FActing* P = ActingOf(Body); P && P->Free > 0.0) F.Next = FMath::Max(Now, P->Free) + .05 + .2 * Dice.GetFraction();
        Foes.Add(F);
    }
    // "Attack", picked in a talk.
    if (const TSharedPtr<FJsonObject> Asked = Obj(Fight_, TEXT("strike")); Asked.IsValid() && You)
        if (const int32 N = static_cast<int32>(Num(Asked, TEXT("n"))); N != AskedLast) { AskedLast = N; if (AActor* Them = BodyOf(Str(Asked, TEXT("id"))); Them && !ActingOf(You)) Fight(You, Them, true, false, false); }
    // A car of the city's has run into you: off your feet, or, from one that had all but stopped, a stumble.
    if (const TSharedPtr<FJsonObject> Hit = Obj(Fight_, TEXT("knocked")); Hit.IsValid() && You)
        if (const int32 N = static_cast<int32>(Num(Hit, TEXT("n"))); N != KnockedLast)
        {
            KnockedLast = N;
            const float Way = Float(Hit, TEXT("way")), Speed = Float(Hit, TEXT("speed")), Far = FMath::Min(500.f, 60.f + 40.f * Speed), Facing = static_cast<float>(You->GetActorRotation().Yaw);
            if (!You->IsHidden() && !You->IsSat() && !You->IsFlying() && !You->IsCarried() && !You->IsHeldFast() && Scene.Step == 0)
            {
                if (Speed >= 2.5f) Knock(You, Way, FVector2D(You->GetActorLocation()) + FVector2D(FMath::Cos(FMath::DegreesToRadians(Way)), FMath::Sin(FMath::DegreesToRadians(Way))) * Far);
                else if (!ActingOf(You)) this->Play(You, FMath::Abs(FMath::FindDeltaAngleDegrees(Facing, Way)) > 90.f ? FName(TEXT("ShovedBack")) : FName(TEXT("HitFromBehind")));
            }
        }
    const TSharedPtr<FJsonObject> Down = Obj(Fight_, TEXT("takedown"));
    if (!Down.IsValid()) { if (Scene.Step > 0 && !Scene.bOnlyShown) EndScene(); return; }
    if (const int32 N = static_cast<int32>(Num(Down, TEXT("n"))); N != SceneDone && Scene.Step == 0 && You)
    {
        AActor* Officer = BodyOf(Str(Down, TEXT("id")));
        if (!Officer) return;      // (not drawn yet: with the next)
        SceneDone = N;
        Scene = FScene(); Scene.Number = N; Scene.Officer = Str(Down, TEXT("id")); Scene.Step = 1; Scene.Since = Now;
        if (!PlayTwo(Officer, You, TEXT("PullElbow"), true)) { Scene.Step = 0; return; }
        if (Play) Play->Act(TEXT("scene"), TEXT("\"on\":true"));
        Shot(1);
    }
}

void UKerbsideMoves::ComeAtYou(double Now)
{
    const APlayerController* PC = GetWorld()->GetFirstPlayerController();
    AKerbsideWalker* You = Cast<AKerbsideWalker>(PC ? PC->GetPawn() : nullptr);
    const AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    if (!You || You->IsHidden() || You->IsSat() || You->IsFlying() || You->IsCarried() || Scene.Step > 0 || (Play && Play->IsHeld()) || (ActingOf(You) && !ActingOf(You)->IsFree(Now)) || You->GetCharacterMovement()->IsFalling()) return;
    // (One at a time: whoever is next waits till this one has landed.)
    for (const FBout& B : Bouts) if (!B.bYours && !B.bTwo && Now < B.Lands + .1) return;
    if (const UKerbsideGlass* Glass = GetWorld()->GetSubsystem<UKerbsideGlass>(); Glass && Glass->IsClimbing()) return;
    for (FFoe& F : Foes)
    {
        AActor* Them = Now >= F.Next ? BodyOf(F.Id) : nullptr;
        if (!Them || (ActingOf(Them) && !ActingOf(Them)->IsFree(Now)) || FVector::Dist2D(Them->GetActorLocation(), You->GetActorLocation()) > 215.0 || FMath::Abs(Them->GetActorLocation().Z - You->GetActorLocation().Z) > 90.0) continue;
        F.Next = Now + .9 + .9 * Dice.GetFraction();
        if (Fight(Them, You, false, false, F.bPush)) return;
    }
}

// ---- taken down ------------------------------------------------------------------------------------------------

void UKerbsideMoves::Shot(int32 Which)
{
    APlayerController* PC = GetWorld()->GetFirstPlayerController();
    AActor *Officer = BodyOf(Scene.Officer), *You = PC ? PC->GetPawn() : nullptr;
    if (!PC || !Officer || !You) return;
    const FActing *PO = ActingOf(Officer), *PY = ActingOf(You);
    const FVector2D A = PO ? PO->Now : FVector2D(Officer->GetActorLocation()), B = PY ? PY->Now : FVector2D(You->GetActorLocation());
    const double Feet = You->GetActorLocation().Z - 88.0;
    Scene.Look = FVector((A + B) * .5, Feet + (Which == 1 ? 112.0 : 118.0));
    // The side with the most room of a few good ones: first across the two of them, then on the hands behind your back.
    const FVector2D Line = (B - A).GetSafeNormal();
    const float Along = static_cast<float>(FMath::RadiansToDegrees(FMath::Atan2(Line.Y, Line.X))), Far = Which == 1 ? 330.f : 215.f;
    static constexpr float First[6] = { 75.f, -75.f, 50.f, -50.f, 110.f, -110.f }, Second[6] = { 118.f, -118.f, 142.f, -142.f, 90.f, -90.f };
    float Best = -1e6f;
    FCollisionQueryParams Not(SCENE_QUERY_STAT(KerbsideMoves), false, Officer); Not.AddIgnoredActor(You);
    for (int32 I = 0; I < 6; ++I)
    {
        const FVector Way = FRotator(Which == 1 ? 9.f : 6.f, Along + (Which == 1 ? First[I] : Second[I]), 0.f).Vector();
        FHitResult Hit;
        const float Room = GetWorld()->SweepSingleByChannel(Hit, Scene.Look, Scene.Look + Way * Far, FQuat::Identity, ECC_Visibility, FCollisionShape::MakeSphere(14.f), Not) ? static_cast<float>(Hit.Distance) : Far;
        // (Somebody on the way there counts for as much as a wall a step nearer: the free side is taken, if there is one.)
        const FVector Eye = Scene.Look + Way * FMath::Max(90.f, Room - 6.f);
        const float Worth = Room - 70.f * InTheWay(Eye, Scene.Look).Num();
        if (Worth > Best + 25.f) { Best = Worth; Scene.Eye = Eye; }
    }
    if (!Scene.Camera.IsValid())
    {
        FActorSpawnParameters How; How.ObjectFlags |= RF_Transient; How.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AlwaysSpawn;
        Scene.Camera = GetWorld()->SpawnActor<ACameraActor>(Scene.Eye, FRotator::ZeroRotator, How);
        if (Scene.Camera.IsValid()) { Scene.Camera->GetCameraComponent()->bConstrainAspectRatio = false; Scene.Camera->GetCameraComponent()->SetFieldOfView(52.f); }
    }
    if (Scene.Camera.IsValid()) { Scene.Camera->SetActorLocationAndRotation(Scene.Eye, (Scene.Look - Scene.Eye).Rotation()); PC->SetViewTarget(Scene.Camera.Get()); }
    ClearView();
}

TArray<TPair<FString, AActor*>> UKerbsideMoves::InTheWay(const FVector& Eye, const FVector& Look) const
{
    TArray<TPair<FString, AActor*>> Out;
    const TActorIterator<AKerbsideLiveCity> City(GetWorld());
    if (!City) return Out;
    const FVector2D E(Eye), Way = FVector2D(Look) - E; const double Long = FMath::Max(1.0, Way.Size());
    for (const TPair<FString, FVector>& P : City->PeopleNear(Eye, static_cast<float>(Long) + 60.f))
    {
        if (P.Key == Scene.Officer || FMath::Abs(P.Value.Z + 88.0 - Look.Z) > 160.0) continue;
        // (So wide a body, and more the nearer it is to the lens; not who stands behind the two.)
        const FVector2D To = FVector2D(P.Value) - E; const double Along = (To | Way) / Long, Aside = FMath::Abs(To.X * Way.Y - To.Y * Way.X) / Long;
        if (Along > -30.0 && Along < Long - 20.0 && Aside < 35.0 + FMath::Max(0.0, Along) * .35) if (AActor* Body = City->BodyOf(P.Key)) Out.Emplace(P.Key, Body);
    }
    return Out;
}

void UKerbsideMoves::ClearView()
{
    const TArray<TPair<FString, AActor*>> Now = IsShot() ? InTheWay(Scene.Eye, Scene.Look) : TArray<TPair<FString, AActor*>>();
    for (int32 I = Scene.Hidden.Num() - 1; I >= 0; --I)
    {
        const TPair<FString, TWeakObjectPtr<AActor>>& H = Scene.Hidden[I];
        if (Now.ContainsByPredicate([&H](const TPair<FString, AActor*>& N) { return N.Key == H.Key && N.Value == H.Value.Get(); })) continue;
        // (Given to somebody else meanwhile, or to nobody: the city's own to show or not.)
        if (AActor* Body = H.Value.Get(); Body && PersonOf(Body) == H.Key) Body->SetActorHiddenInGame(false);
        Scene.Hidden.RemoveAt(I);
    }
    for (const TPair<FString, AActor*>& N : Now)
        if (!Scene.Hidden.ContainsByPredicate([&N](const TPair<FString, TWeakObjectPtr<AActor>>& H) { return H.Key == N.Key; })) { N.Value->SetActorHiddenInGame(true); Scene.Hidden.Emplace(N.Key, N.Value); }
}

void UKerbsideMoves::RunScene(double Now, float Dt)
{
    APlayerController* PC = GetWorld()->GetFirstPlayerController();
    AActor *Officer = BodyOf(Scene.Officer), *You = PC ? PC->GetPawn() : nullptr;
    AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    if (!PC || !You || !Officer) { EndScene(); return; }
    const double T = Now - Scene.Since;
    const bool bSkip = Scene.Step < 3 && T > .3 && (PC->WasInputKeyJustPressed(EKeys::E) || PC->WasInputKeyJustPressed(EKeys::Enter) || PC->WasInputKeyJustPressed(EKeys::SpaceBar) || PC->WasInputKeyJustPressed(EKeys::LeftMouseButton));
    if (Scene.Step == 1 && (T > 2.55 || bSkip))
    {
        // The next shot: an officer behind you, your wrists together.
        Scene.Step = bSkip ? 3 : 2; Scene.Since = Now;
        PlayTwo(Officer, You, TEXT("CuffOn"), true); Shot(2);
        if (bSkip && Play) Play->Act(TEXT("scene"), TEXT("\"on\":false"));
        return;
    }
    if (Scene.Step == 2 && (T > 2.5 || bSkip)) { Scene.Step = 3; Scene.Since = Now; if (Play) Play->Act(TEXT("scene"), TEXT("\"on\":false")); }
    // (Then the city's word for it is up, and the picture stays till it has gone dark.)
    if (Scene.Step == 3 && T > (Scene.bOnlyShown ? 1.5 : 14.0)) { EndScene(); return; }
    if (Scene.Camera.IsValid())
    {
        if (const FActing *PO = ActingOf(Officer), *PY = ActingOf(You); PO && PY && Scene.Step == 1) Scene.Look = FMath::VInterpTo(Scene.Look, FVector((PO->Now + PY->Now) * .5, Scene.Look.Z), Dt, 3.f);
        Scene.Eye += (Scene.Look - Scene.Eye).GetSafeNormal() * (Dt * 7.f);
        Scene.Camera->SetActorLocationAndRotation(Scene.Eye, (Scene.Look - Scene.Eye).Rotation());
    }
    ClearView();
}

void UKerbsideMoves::EndScene()
{
    APlayerController* PC = GetWorld()->GetFirstPlayerController();
    AActor* You = PC ? PC->GetPawn() : nullptr;
    if (PC && You && Scene.Camera.IsValid()) PC->SetViewTarget(You);
    // (Broken off in the middle: the city is not kept waiting for the rest of it.)
    if (AKerbsidePlay* Play = Scene.Step < 3 && !Scene.bOnlyShown ? AKerbsidePlay::In(GetWorld()) : nullptr) Play->Act(TEXT("scene"), TEXT("\"on\":false"));
    if (Scene.Camera.IsValid()) Scene.Camera->Destroy();
    Scene.Step = 0; ClearView();
    Stop(You, .1f); Stop(BodyOf(Scene.Officer), .25f);
    Scene = FScene();
}

#if !UE_BUILD_SHIPPING
void UKerbsideMoves::ShowOff(const FString& What, const FString& End, FName Only, float Stands)
{
    const APlayerController* PC = GetWorld()->GetFirstPlayerController();
    AKerbsideWalker* You = Cast<AKerbsideWalker>(PC ? PC->GetPawn() : nullptr);
    const TActorIterator<AKerbsideLiveCity> City(GetWorld());
    if (!You || !City) return;
    // Whoever is nearest of those there are, from as far as 80 m: brought here, nobody new. (Not one who is still down.)
    FString Id; AActor* Them = nullptr; double Least = 8000.0;
    for (const TPair<FString, FVector>& P : City->PeopleNear(You->GetActorLocation(), 8000.f))
    {
        AActor* Body = City->BodyOf(P.Key); const FActing* On = ActingOf(Body);
        if (!Body || Body->IsHidden() || !GaitOf(Body) || !GaitOf(Body)->CanWear() || (On && (On->bFallen || On->bGotUp))) continue;
        if (const double Far = FVector::Dist2D(Body->GetActorLocation(), You->GetActorLocation()); Far < Least) { Least = Far; Them = Body; Id = P.Key; }
    }
    if (!Them) { UE_LOG(LogTemp, Warning, TEXT("Kerbside show %s: nobody within 80 m who can"), *What); return; }
    if (What == TEXT("down"))
    {
        Scene = FScene(); Scene.bOnlyShown = true; Scene.Officer = Id; Scene.Step = 1; Scene.Since = Clock();
        const bool bBegun = PlayTwo(Them, You, TEXT("PullElbow"), true);
        if (bBegun) Shot(1); else Scene = FScene();
        UE_LOG(LogTemp, Display, TEXT("Kerbside show down: %s, by %s from %.0f cm"), bBegun ? TEXT("begun") : TEXT("not begun"), *Id, Least);
        return;
    }
    if (What == TEXT("knock") || What == TEXT("knocked"))
    {
        // As if by a car from the front, the back or a side: of whoever is nearest, brought 3 m before you, or of you.
        AActor* Who = What == TEXT("knock") ? Them : static_cast<AActor*>(You);
        const FVector Ahead = You->GetActorForwardVector();
        if (Who == Them) Them->SetActorLocationAndRotation(You->GetActorLocation() + Ahead * 300.0, FRotator(0.f, static_cast<float>(Ahead.Rotation().Yaw) + 180.f, 0.f), false, nullptr, ETeleportType::TeleportPhysics);
        const float Way = static_cast<float>(Who->GetActorRotation().Yaw) + (End == TEXT("behind") ? 0.f : End == TEXT("side") ? 90.f : 180.f);
        if (!Knock(Who, Way, FVector2D(Who->GetActorLocation() + FRotator(0.f, Way, 0.f).Vector() * 200.0))) UE_LOG(LogTemp, Warning, TEXT("Kerbside show %s: not begun"), *What);
        return;
    }
    // Where there is room for the two of them, the way you look first; they a step off, facing you, or their back to you.
    const FVector At = You->GetActorLocation(); FVector Way = You->GetActorForwardVector(); float Most = -1.f;
    for (int32 I = 0; I < 8 && Most < 330.f; ++I)
    {
        const FVector Try = You->GetActorForwardVector().RotateAngleAxis(I * 45.f, FVector::UpVector); FHitResult Hit;
        FCollisionQueryParams Not(SCENE_QUERY_STAT(KerbsideMoves), false, You); Not.AddIgnoredActor(Them);
        const float Room = GetWorld()->SweepSingleByObjectType(Hit, At, At + Try * 340.0, FQuat::Identity, FCollisionObjectQueryParams(ECC_WorldStatic), FCollisionShape::MakeSphere(30.f), Not) ? static_cast<float>(Hit.Distance) : 340.f;
        if (Room > Most) { Most = Room; Way = Try; }
    }
    You->FaceNow(static_cast<float>(Way.Rotation().Yaw));
    Them->SetActorLocationAndRotation(At + Way * 130.0, FRotator(0.f, static_cast<float>(Way.Rotation().Yaw) + (End == TEXT("behind") ? 0.f : 180.f), 0.f), false, nullptr, ETeleportType::TeleportPhysics);
    static const TMap<FString, EKerbsideEnd> Ends = { { TEXT("hit"), EKerbsideEnd::Hit }, { TEXT("hard"), EKerbsideEnd::Hard }, { TEXT("fall"), EKerbsideEnd::Fall }, { TEXT("behind"), EKerbsideEnd::Behind }, { TEXT("block"), EKerbsideEnd::Block }, { TEXT("dodge"), EKerbsideEnd::Dodge } };
    const EKerbsideEnd* As = Ends.Find(End);
    bAsked = true; AskedEnd = As ? *As : EKerbsideEnd::Hit; AskedMove = Only;
    const bool bDone = What == TEXT("they") ? Fight(Them, You, false, false, false) : Fight(You, Them, true, false, false);
    bAsked = false;
    if (!bDone) { UE_LOG(LogTemp, Warning, TEXT("Kerbside show %s %s: nothing fits"), *What, *End); return; }
    // ("real": the city is told of it, and does about it what it does. The others it never hears of.)
    if (What != TEXT("real")) Bouts.Last().bTold = true;
    StandAt = Bouts.Last().Lands; StandFor = Stands;
    UE_LOG(LogTemp, Display, TEXT("Kerbside show %s %s: %s from %.0f cm, room %.0f cm, stands %.1f s as it lands"), *What, *End, *Id, Least, Most, Stands);
}

static FAutoConsoleCommandWithWorldAndArgs ShowBlow(TEXT("Kerbside.Blow"), TEXT("Kerbside.Blow <you|they|real|down|knock|knocked> [hit|hard|fall|behind|block|dodge|side] [move or -] [s]: for pictures, a blow that ends so, stood still so long as it lands; real: the city is told; down: a take-down. With whoever is nearest, brought here"),
    FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
    {
        if (UKerbsideMoves* Moves = UKerbsideMoves::In(World); Moves && Args.Num())
            Moves->ShowOff(Args[0].ToLower(), Args.Num() > 1 ? Args[1].ToLower() : TEXT("hit"), Args.Num() > 2 && Args[2] != TEXT("-") ? FName(*Args[2]) : NAME_None, Args.Num() > 3 ? FCString::Atof(*Args[3]) : 0.f);
    }));
#endif
