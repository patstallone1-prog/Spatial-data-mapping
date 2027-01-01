#include "KerbsideHoops.h"

#include "Common/UdpSocketBuilder.h"
#include "Components/CapsuleComponent.h"
#include "Components/InstancedStaticMeshComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/Canvas.h"
#include "Engine/Engine.h"
#include "Engine/SkeletalMesh.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/PlayerController.h"
#include "GameFramework/SpringArmComponent.h"
#include "Camera/CameraActor.h"
#include "Camera/CameraComponent.h"
#include "HAL/IConsoleManager.h"
#include "Components/DecalComponent.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "HttpModule.h"
#include "Interfaces/IHttpRequest.h"
#include "Interfaces/IHttpResponse.h"
#include "KerbsideJson.h"
#include "KerbsidePlay.h"
#include "KerbsideWorldActors.h"
#include "Kismet/GameplayStatics.h"
#include "Misc/PackageName.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"
#include "SocketSubsystem.h"
#include "Sockets.h"
#include "Sound/SoundAttenuation.h"
#include "Sound/SoundWave.h"

using namespace KerbsideJson;

namespace
{
    constexpr uint32 SayHello = 0x3148424b, SaySite = 0x3153424b;
    /** A court is stood up this near, and its people asked for (the sidecar plays those within 170 m). */
    constexpr double StandCm = 26000.0, PlayCm = 19000.0;
    /** The floor over the old pad and its lines, and the ground the game is played on (cm). */
    constexpr float RimCm = 304.8f;
    const TCHAR* Folder = TEXT("/Game/KerbsideRuntime/Hoops");
    // hoops-host.mjs KINDS.
    const TCHAR* Kinds[] = { TEXT("ground"), TEXT("board"), TEXT("rim"), TEXT("net"), TEXT("pole"), TEXT("fence"), TEXT("catch"), TEXT("steal"), TEXT("block"), TEXT("body") };

#if !UE_BUILD_SHIPPING
    // "Kerbside.HoopsKeys wa_": keys held for the picture tour, which has nobody at them: w a s d, > to sprint, q to shoot, _ to jump; e x f pressed once; j to join the game you stand at.
    TAutoConsoleVariable<FString> HoopsKeys(TEXT("Kerbside.HoopsKeys"), TEXT(""), TEXT("keys held in a game of basketball (pictures only)"));
    // "Kerbside.HoopsLook 0 260 95 100 30": a camera before the first player (of those drawn), so far off, so high, aimed so high, so far round. -1: whoever has the ball.
    TAutoConsoleVariable<FString> HoopsLook(TEXT("Kerbside.HoopsLook"), TEXT(""), TEXT("a camera on one basketball player (pictures only)"));
    // 1 a team mate has the ball, 2 you have it, 3 somebody shoots in front of you, 4 the same and you go up for it (hoops-host.mjs scene).
    TAutoConsoleVariable<int32> HoopsScene(TEXT("Kerbside.HoopsScene"), 0, TEXT("a moment of basketball set up for a picture (pictures only)"));
#endif

    template <class T> T* Asset(const TCHAR* Name)
    {
        const FString Path = FString::Printf(TEXT("%s/%s"), Folder, Name);
        return FPackageName::DoesPackageExist(Path) ? LoadObject<T>(nullptr, *FString::Printf(TEXT("%s.%s"), *Path, Name)) : nullptr;
    }
}

/** A packet, read from its start: past its end everything is nought, and bGood false. */
struct AKerbsideHoops::FRead
{
    const uint8* Data; int32 Size, At = 0; bool bGood = true;
    template <class T> T Take() { T V{}; if (At + static_cast<int32>(sizeof(T)) > Size) { bGood = false; return V; } FMemory::Memcpy(&V, Data + At, sizeof(T)); At += sizeof(T); return V; }
    FVector Place() { const float X = Take<float>(), Y = Take<float>(), Z = Take<float>(); return FVector(X, Y, Z); }
};

// ---- a body's pose -------------------------------------------------------------------------------

void FKerbsideHoopsProxy::PreUpdate(UAnimInstance* Instance, float DeltaSeconds)
{
    FAnimInstanceProxy::PreUpdate(Instance, DeltaSeconds);
    const UKerbsideHoopsAnim* Hoops = CastChecked<UKerbsideHoopsAnim>(Instance);
    Bones = Hoops->Bones; Turns = Hoops->Turns; HipsAt = Hoops->HipsAt;
}

bool FKerbsideHoopsProxy::Evaluate(FPoseContext& Output)
{
    Output.ResetToRefPose();
    if (!Bones.IsValid() || Turns.Num() != Bones->Told) return true;
    const FBoneContainer& All = Output.Pose.GetBoneContainer();
    // Each bone's turn is told in the body's own frame: down the tree, the part of it its parent has not done.
    TArray<FTransform, TInlineAllocator<128>> Whole; Whole.SetNum(Output.Pose.GetNumBones());
    for (const FCompactPoseBoneIndex B : Output.Pose.ForEachBoneIndex())
    {
        const FCompactPoseBoneIndex Up = Output.Pose.GetParentBoneIndex(B);
        const FTransform Over = Up.IsValid() ? Whole[Up.GetInt()] : FTransform::Identity;
        const int32 Bone = All.MakeMeshPoseIndex(B).GetInt(), Told = Bones->Of.IsValidIndex(Bone) ? Bones->Of[Bone] : INDEX_NONE;
        if (Told != INDEX_NONE)
        {
            Output.Pose[B].SetRotation((Over.GetRotation().Inverse() * FQuat(Turns[Told])).GetNormalized());
            if (Bone == Bones->Hips) Output.Pose[B].SetTranslation(Over.InverseTransformPosition(HipsAt));
        }
        Whole[B.GetInt()] = Output.Pose[B] * Over;
    }
    return true;
}

FString AKerbsideHoops::BodyJson(const FString& Name, const USkeletalMesh* Mesh, bool bFemale, int32 Ways, int32 Shoes, float Scale)
{
    const FReferenceSkeleton& Ref = Mesh->GetRefSkeleton();
    const TArray<FTransform>& Local = Ref.GetRefBonePose();
    TArray<FTransform> Whole; Whole.SetNum(Local.Num());
    FString Out = FString::Printf(TEXT("{\"name\":%s,\"female\":%s,\"sole\":%.3f,\"ways\":%d,\"shoes\":%d,\"k\":%.5f,\"bones\":["), *Quoted(Name), bFemale ? TEXT("true") : TEXT("false"), AKerbsideWalker::SoleCm(Mesh), FMath::Max(1, Ways), FMath::Max(1, Shoes), Scale);
    for (int32 B = 0; B < Local.Num(); ++B)
    {
        const int32 Up = Ref.GetParentIndex(B);
        Whole[B] = Up == INDEX_NONE ? Local[B] : Local[B] * Whole[Up];
        const FQuat Q = Whole[B].GetRotation(); const FVector P = Whole[B].GetLocation();
        Out += FString::Printf(TEXT("%s[%s,%d,%.6f,%.6f,%.6f,%.6f,%.4f,%.4f,%.4f]"), B ? TEXT(",") : TEXT(""), *Quoted(Ref.GetBoneName(B).ToString()), Up, Q.X, Q.Y, Q.Z, Q.W, P.X, P.Y, P.Z);
    }
    return Out + TEXT("]}");
}

void AKerbsideHoops::Pose(USkeletalMeshComponent* Body, const TSharedPtr<const FKerbsideHoopsBones, ESPMode::ThreadSafe>& Bones, const FVector& Hips, const TArray<FQuat4f>& Turns)
{
    if (UKerbsideHoopsAnim* Anim = Cast<UKerbsideHoopsAnim>(Body->GetAnimInstance())) { Anim->Bones = Bones; Anim->HipsAt = Hips; Anim->Turns = Turns; }
}

// ---- a net ---------------------------------------------------------------------------------------

void FKerbsideNet::Make()
{
    constexpr float R = .2286f, Long = .42f;
    At.Reset(); Cords.Reset();
    for (int32 D = 0; D < Down; ++D) for (int32 K = 0; K < Round; ++K)
    {
        const float F = static_cast<float>(D) / (Down - 1), A = (K + (D % 2) * .5f) / Round * 2.f * UE_PI, W = R * (1.f - F * .44f + (D == Down - 1 ? .03f : 0.f));
        At.Add(FVector3f(FMath::Cos(A) * W, FMath::Sin(A) * W, -.01f - F * Long));
    }
    Home = At; Going.Init(FVector3f::ZeroVector, At.Num());
    for (int32 D = 0; D < Down - 1; ++D) for (int32 K = 0; K < Round; ++K)
    {
        const int32 A = D * Round + K, M = D % 2 ? 1 : -1;
        Cords.Add(FIntPoint(A, A + Round)); Cords.Add(FIntPoint(A, (D + 1) * Round + (K + M + Round) % Round));
    }
}

bool FKerbsideNet::Step(float Dt, const FVector3f& Ball)
{
    const bool bNear = FVector2f(Ball.X, Ball.Y).Size() < .7f && Ball.Z < .3f && Ball.Z > -.82f;
    Still = bNear ? 0.f : Still + Dt;
    if (Still > 2.f) return false;
    const int32 N = FMath::Clamp(FMath::RoundToInt(Dt * 120.f), 1, 4);
    const float D = FMath::Min(Dt, .05f) / N;
    for (int32 S = 0; S < N; ++S) for (int32 I = Round; I < At.Num(); ++I)      // (the top row is tied to the ring)
    {
        const float R = static_cast<float>(I / Round) / (Down - 1);
        Going[I] += ((Home[I] - At[I]) * (150.f - 95.f * R) - Going[I] * 5.5f) * D;
        if (bNear)
        {
            const FVector3f Off = At[I] - Ball; const float L = Off.Size(), In = .1325f - L;
            if (In > 0.f && L > 1e-5f)
            {
                const FVector3f Way = Off / L;
                At[I] += FVector3f(Way.X, Way.Y, Way.Z * .5f) * In;
                Going[I] += FVector3f(Way.X * 26.f, Way.Y * 26.f, -14.f) * In;
            }
        }
        At[I] += Going[I] * D;
    }
    return true;
}

// ---- the city's courts ---------------------------------------------------------------------------

AKerbsideHoops::AKerbsideHoops()
{
    PrimaryActorTick.bCanEverTick = true;
    PrimaryActorTick.TickGroup = TG_PrePhysics;
    SetRootComponent(CreateDefaultSubobject<USceneComponent>(TEXT("Root")));
    Placement = CreateDefaultSubobject<USoundAttenuation>(TEXT("Placement"));
    Placement->Attenuation.bAttenuate = true;
    Placement->Attenuation.bSpatialize = true;
    Placement->Attenuation.DistanceAlgorithm = EAttenuationDistanceModel::NaturalSound;
    Placement->Attenuation.AttenuationShapeExtents = FVector(350.f, 0.f, 0.f);
    Placement->Attenuation.FalloffDistance = 6000.f;
    // (A number no earlier run of the game has reached: the sidecar passes over what is older than it has had.)
    First = Ask.Number = static_cast<uint32>(FPlatformTime::Seconds() * 1000.0);
}

AKerbsideHoops* AKerbsideHoops::In(const UWorld* World)
{
    if (!World) return nullptr;
    const TActorIterator<AKerbsideHoops> It(World);
    return It ? *It : nullptr;
}

void AKerbsideHoops::AskCourts()
{
    AskedAt = GetWorld()->GetRealTimeSeconds();
    TWeakObjectPtr<AKerbsideHoops> Self(this);
    TSharedRef<IHttpRequest, ESPMode::ThreadSafe> Request = FHttpModule::Get().CreateRequest();
    Request->SetURL(City->SidecarUrl / TEXT("hoops"));
    Request->SetVerb(TEXT("GET"));
    Request->OnProcessRequestComplete().BindLambda([Self](FHttpRequestPtr, FHttpResponsePtr Answer, bool bOk)
    {
        if (AKerbsideHoops* H = Self.Get(); H && bOk && Answer.IsValid() && Answer->GetResponseCode() == 200) H->ReadCourts(Answer->GetContentAsString());
    });
    Request->ProcessRequest();
}

void AKerbsideHoops::ReadCourts(const FString& Body)
{
    TSharedPtr<FJsonObject> Doc;
    if (!FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Body), Doc) || !Flag(Doc, TEXT("ok"))) return;
    Port = static_cast<int32>(Num(Doc, TEXT("port")));
    HeardAt = GetWorld()->GetRealTimeSeconds(); bAsked = Port > 0;
    if (Courts.Num()) return;     // (asked again for its port alone)
    for (const TSharedPtr<FJsonObject>& O : Objects(Doc, TEXT("courts")))
    {
        FCourt& C = Courts.AddDefaulted_GetRef();
        C.At = FVector2D(Num(O, TEXT("x")), Num(O, TEXT("y"))); C.Yaw = Float(O, TEXT("yaw"));
        C.Long = Float(O, TEXT("l")); C.Wide = Float(O, TEXT("w")); C.Run = Float(O, TEXT("run")); C.Arc = Float(O, TEXT("arc"));
        for (const TSharedPtr<FJsonObject>& H : Objects(O, TEXT("hoops")))
        {
            FHoop& Hoop = C.Hoops.AddDefaulted_GetRef();
            Hoop.X = Float(H, TEXT("lx")); Hoop.bBack = Hoop.X < 0.f; Hoop.Net.Make(); C.Foul = FMath::Abs(Float(H, TEXT("ft")));
        }
    }
    UE_LOG(LogTemp, Display, TEXT("Kerbside basketball: %d courts, %d players dressed for it, port %d"), Courts.Num(), Players.Num(), Port);
}

/** How the ground lies under a court: the plane nearest to it, over the whole pad. True if that is not as it was. */
bool AKerbsideHoops::Lie(FCourt& Court) const
{
    TArray<FVector, TInlineAllocator<35>> Points;
    const FRotator Turn(0.f, Court.Yaw, 0.f);
    for (int32 I = -3; I <= 3; ++I) for (int32 J = -2; J <= 2; ++J)
    {
        const FVector P = Turn.RotateVector(FVector(I / 3.f * Court.Long * .5f, J / 2.f * Court.Wide * .5f, 0.f));
        float Z = 0.f;
        if (AKerbsideLiveCity::FindGround(GetWorld(), FVector(Court.At, 40000.f) + P, 80000.f, Z)) Points.Emplace(P.X, P.Y, Z);
    }
    if (Points.Num() < 20) return false;      // (the street is not all in yet)
    double Z = 0.0; FVector2D Lean = FVector2D::ZeroVector; float Rough = 0.f;
    for (int32 Go = 0; Go < 3; ++Go)
    {
        FVector Mean = FVector::ZeroVector;
        for (const FVector& P : Points) Mean += P / Points.Num();
        double XX = 0.0, XY = 0.0, YY = 0.0, XZ = 0.0, YZ = 0.0;
        for (const FVector& P : Points) { const FVector D = P - Mean; XX += D.X * D.X; XY += D.X * D.Y; YY += D.Y * D.Y; XZ += D.X * D.Z; YZ += D.Y * D.Z; }
        const double Det = XX * YY - XY * XY;
        if (Det < 1.0) return false;
        Lean = FVector2D((XZ * YY - YZ * XY) / Det, (YZ * XX - XZ * XY) / Det).GetClampedToMaxSize(.08);
        Z = Mean.Z - Lean.X * Mean.X - Lean.Y * Mean.Y; Rough = 0.f;
        const auto Off = [&](const FVector& P) { return FMath::Abs(P.Z - Z - Lean.X * P.X - Lean.Y * P.Y); };
        for (const FVector& P : Points) Rough = FMath::Max(Rough, static_cast<float>(Off(P)));
        // (Something stood on it, or a hole by it, is not how it lies.)
        const int32 Had = Points.Num();
        if (Rough > 15.f) Points.RemoveAll([&](const FVector& P) { return Off(P) > FMath::Max(10.f, Rough * .6f); });
        if (Points.Num() == Had || Points.Num() < 16) break;
    }
    const bool bSame = Court.bGround && FMath::Abs(Z - Court.Z) < 1.0 && FVector2D::Distance(Lean, Court.Lean) * Court.Long < 2.0;
    if (bSame) return false;
    UE_LOG(LogTemp, Display, TEXT("Kerbside basketball: a court at %.0f %.0f, its ground at %.1f, climbing %.1f and %.1f cm in ten metres, %.1f off that at worst"), Court.At.X, Court.At.Y, Z, Lean.X * 1000.0, Lean.Y * 1000.0, Rough);
    Court.Z = static_cast<float>(Z); Court.Lean = Lean; Court.Rough = Rough; Court.bGround = true;
    return true;
}

void AKerbsideHoops::StandUp(FCourt& Court)
{
    const double Now = GetWorld()->GetRealTimeSeconds();
    if (Now >= Court.TraceAt && Mine == INDEX_NONE)
    {
        // Asked again now and then, since a street comes in by degrees; and put up afresh where it lies otherwise.
        if (Lie(Court) && Court.bUp) TakeDown(Court);
        Court.TraceAt = Now + (Court.bGround ? 6.0 : 1.0);
    }
    if (Court.bUp || !Court.bGround) return;
    Court.bUp = true;
    USceneComponent* Root = NewObject<USceneComponent>(this);
    Root->SetupAttachment(GetRootComponent()); Root->RegisterComponent();
    Root->SetWorldLocationAndRotation(FVector(Court.At, Court.Z), FRotator(0.f, Court.Yaw, 0.f));
    Court.Root = Root; Court.Parts.Add(Root);
    const auto Part = [&](UStaticMesh* Mesh, UMaterialInterface* Material, const FTransform& At, bool bShadow) -> UStaticMeshComponent*
    {
        if (!Mesh) return nullptr;
        UStaticMeshComponent* C = NewObject<UStaticMeshComponent>(this);
        C->SetupAttachment(Root); C->SetStaticMesh(Mesh); if (Material) C->SetMaterial(0, Material);
        C->SetCollisionEnabled(ECollisionEnabled::NoCollision); C->SetCastShadow(bShadow); C->SetReceivesDecals(false); C->SetRelativeTransform(At); C->RegisterComponent();
        Court.Parts.Add(C); return C;
    };
    if (UMaterialInterface* Floor = Asset<UMaterialInterface>(TEXT("M_HoopsCourt")))
    {
        // Painted on the ground that is there (hoops_setup.py COURT_HLSL, in metres), not laid over it: a flat sheet went
        // under wherever the pad climbed. No deeper than the pad is rough, so that nobody's feet are painted.
        const float A = FMath::DegreesToRadians(Court.Yaw);
        UMaterialInstanceDynamic* Paint = UMaterialInstanceDynamic::Create(Floor, this);
        Paint->SetVectorParameterValue(TEXT("At"), FLinearColor(Court.At.X / 100.0, Court.At.Y / 100.0, FMath::Cos(A), FMath::Sin(A)));
        Paint->SetVectorParameterValue(TEXT("Half"), FLinearColor(Court.Long / 200.f, Court.Wide / 200.f, Court.Arc / 100.f, Court.Hoops.Num() > 1 ? 1.f : 0.f));
        Paint->SetVectorParameterValue(TEXT("Ends"), FLinearColor(Court.Hoops.Num() ? FMath::Abs(Court.Hoops[0].X) / 100.f : 0.f, Court.Foul / 100.f, 0.f, 0.f));
        UDecalComponent* C = NewObject<UDecalComponent>(this);
        C->SetupAttachment(Root); C->SetUsingAbsoluteLocation(true); C->SetUsingAbsoluteRotation(true);
        C->DecalSize = FVector(FMath::Clamp(Court.Rough + 5.f, 8.f, 30.f), Court.Long * .5f + Court.Run, Court.Wide * .5f + Court.Run);
        C->SetDecalMaterial(Paint); C->SetFadeScreenSize(.002f); C->SetSortOrder(-1); C->RegisterComponent();   // (the rain wets it after)
        const FVector Up = FVector(-Court.Lean.X, -Court.Lean.Y, 1.0).GetSafeNormal();
        C->SetWorldLocationAndRotation(Court.Over(FVector::ZeroVector), FRotationMatrix::MakeFromXY(-Up, FVector(FMath::Cos(A), FMath::Sin(A), 0.f)).ToQuat());
        Court.Parts.Add(C);
    }
    UStaticMesh* Basket = Asset<UStaticMesh>(TEXT("SM_Basket"));
    UMaterialInterface* Steel = Asset<UMaterialInterface>(TEXT("M_HoopsSteel"));
    UStaticMesh* Cord = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Cylinder.Cylinder"));
    for (FHoop& Hoop : Court.Hoops)
    {
        const FVector Foot = Root->GetComponentTransform().InverseTransformPosition(Court.Over(FRotator(0.f, Court.Yaw, 0.f).RotateVector(FVector(Hoop.X, 0.f, 0.f))));
        if (UStaticMeshComponent* C = Part(Basket, Steel, FTransform(FRotator(0.f, (Hoop.bBack ? 180.f : 0.f) + City->ImportYaw, 0.f), Foot), true))
        {
            // The post and the board are there to walk into.
            C->SetCollisionProfileName(TEXT("BlockAll")); C->SetCollisionResponseToChannel(ECC_Camera, ECR_Ignore);
        }
        UInstancedStaticMeshComponent* Net = NewObject<UInstancedStaticMeshComponent>(this);
        Net->SetupAttachment(Root); Net->SetStaticMesh(Cord); if (UMaterialInterface* M = Asset<UMaterialInterface>(TEXT("M_HoopsCord"))) Net->SetMaterial(0, M);
        Net->SetCollisionEnabled(ECollisionEnabled::NoCollision); Net->SetRelativeLocation(Foot + FVector(0.f, 0.f, RimCm)); Net->SetCullDistances(6000, 9000); Net->RegisterComponent();
        Hoop.Net.Still = 0.f;
        Court.Nets.Add(Net); Court.Parts.Add(Net);
    }
    Court.Ball = Part(Asset<UStaticMesh>(TEXT("SM_Ball")), Asset<UMaterialInterface>(TEXT("M_HoopsBall")), FTransform(FVector(0.f, 0.f, 12.f)), true);
    if (Court.Ball.IsValid()) Court.Ball->SetVisibility(false);
}

void AKerbsideHoops::TakeDown(FCourt& Court)
{
    for (const TWeakObjectPtr<UActorComponent>& Part : Court.Parts) if (Part.IsValid()) Part->DestroyComponent();
    Court.Parts.Reset(); Court.Nets.Reset(); Court.Ball.Reset(); Court.Root.Reset(); Court.bUp = false; Court.TraceAt = 0.0; Court.Here = 0;
}

// ---- who plays -----------------------------------------------------------------------------------

void AKerbsideHoops::LoadPlayers()
{
    if (Loading.IsValid() || bLoaded) return;
    TArray<FSoftObjectPath> Paths;
    for (const FKerbsideHoopsPlayer& P : Players) if (FPackageName::DoesPackageExist(P.Mesh.GetLongPackageName())) Paths.Add(P.Mesh);
    if (Paths.IsEmpty()) { bLoaded = true; return; }
    TWeakObjectPtr<AKerbsideHoops> Self(this);
    Loading = Streamable.RequestAsyncLoad(Paths, [Self]()
    {
        AKerbsideHoops* H = Self.Get();
        if (!H) return;
        H->Bodies.Reset();
        for (const FKerbsideHoopsPlayer& P : H->Players) H->Bodies.Add(Cast<USkeletalMesh>(P.Mesh.ResolveObject()));
        H->bLoaded = true;
    });
}

void AKerbsideHoops::PostBody(const FString& Json, int32 Which)
{
    ++Posting; PostedAt = GetWorld()->GetRealTimeSeconds();
    TWeakObjectPtr<AKerbsideHoops> Self(this);
    TSharedRef<IHttpRequest, ESPMode::ThreadSafe> Request = FHttpModule::Get().CreateRequest();
    Request->SetURL(City->SidecarUrl / TEXT("hoops"));
    Request->SetVerb(TEXT("POST"));
    Request->SetHeader(TEXT("Content-Type"), TEXT("application/json"));
    Request->SetContentAsString(Json);
    Request->OnProcessRequestComplete().BindLambda([Self, Which](FHttpRequestPtr, FHttpResponsePtr Answer, bool bOk)
    {
        AKerbsideHoops* H = Self.Get();
        if (!H) return;
        --H->Posting;
        TSharedPtr<FJsonObject> Doc;
        if (!bOk || !Answer.IsValid() || !FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Answer->GetContentAsString()), Doc)) return;
        const USkeletalMesh* Mesh = Which == INDEX_NONE ? H->MyMesh.Get() : H->Bodies.IsValidIndex(Which) ? H->Bodies[Which].Get() : nullptr;
        if (!Flag(Doc, TEXT("ok")) || !Mesh) { UE_LOG(LogTemp, Warning, TEXT("Kerbside basketball: %s cannot play: %s"), Mesh ? *Mesh->GetName() : TEXT("nobody"), *Str(Doc, TEXT("error"))); return; }
        TSharedRef<FKerbsideHoopsBones, ESPMode::ThreadSafe> Bones = MakeShared<FKerbsideHoopsBones, ESPMode::ThreadSafe>();
        Bones->Of.Init(INDEX_NONE, Mesh->GetRefSkeleton().GetNum()); Bones->Hips = static_cast<int32>(Num(Doc, TEXT("hips")));
        for (const TSharedPtr<FJsonValue>& V : *Arr(Doc, TEXT("moved"))) { const int32 B = static_cast<int32>(V->AsNumber()); if (Bones->Of.IsValidIndex(B)) Bones->Of[B] = Bones->Told; ++Bones->Told; }
        if (Which == INDEX_NONE) { H->MyBones = Bones; H->bYouKnown = true; return; }
        const int32 Index = static_cast<int32>(Num(Doc, TEXT("index")));
        H->BodyOf.Add(Index, Which); H->BonesOf.Add(Index, Bones);
    });
    Request->ProcessRequest();
}

void AKerbsideHoops::PostBodies()
{
    // One after another, so each has its number before the next is told.
    BodyOf.Reset(); BonesOf.Reset();
    for (int32 I = 0; I < Bodies.Num(); ++I)
        if (Bodies[I]) PostBody(BodyJson(Players[I].Person, Bodies[I], Players[I].bFemale, Players[I].Ways.Num(), Players[I].Shoes.Num(), 1.f), I);
}

void AKerbsideHoops::Dress(USkeletalMeshComponent* Body, const FKerbsideHoopsPlayer& Of, uint32 Number, int32 Way, int32 Shoe) const
{
    // (people_setup.py: 0 top, 4 legs, 8 socks; 12 hair and 16 skin times this; hoops_setup.py: 20, 24, 28 the shoe's colours, 32 its sole.)
    const auto Set = [Body](int32 At, const FLinearColor& C) { Body->SetCustomPrimitiveDataVector4(At, FVector4(C.R, C.G, C.B, 1.f)); };
    if (Of.Ways.Num()) { const FKerbsideWay& W = Of.Ways[Way % Of.Ways.Num()]; Set(0, W.Top); Set(4, W.Bottom); Set(8, W.Under); }
    if (Of.Shoes.Num()) { const FKerbsideShoeWay& S = Of.Shoes[Shoe % Of.Shoes.Num()]; Set(20, S.First); Set(24, S.Second); Set(28, S.Third); Set(32, S.Sole); }
    static const float Shade[] = { 1.f, .93f, 1.05f, .97f };
    const float H = Shade[(Number >> 3) % 4], K = Shade[(Number >> 6) % 4];
    Set(12, FLinearColor(H, H, H)); Set(16, FLinearColor(K, K * .995f, K * .985f));
}

// ---- asked and answered --------------------------------------------------------------------------

void AKerbsideHoops::Pack(const FAsk& A, uint8 (&Out)[AskBytes])
{
    FMemory::Memzero(Out);
    const auto Put = [&Out](int32 At, const auto& V) { FMemory::Memcpy(Out + At, &V, sizeof(V)); };
    Put(0, SayHello); Put(4, A.Number); Put(8, A.Dt); Put(12, static_cast<double>(A.At.X)); Put(20, static_cast<double>(A.At.Y)); Put(28, static_cast<float>(A.At.Z));
    Put(32, A.Yaw); Put(36, A.View); Put(40, A.Ahead); Put(44, A.Right); Put(48, A.Want);
    Out[50] = (A.bSprint ? 1 : 0) | (A.bShoot ? 2 : 0) | (A.bFree ? 4 : 0) | (A.bLeave ? 8 : 0) | (A.bJump ? 32 : 0);
    Out[51] = A.Pass; Out[52] = A.Fake; Out[53] = A.Change; Out[54] = A.Scene;
}

bool AKerbsideHoops::Join()
{
    if (Mine != INDEX_NONE) return true;      // (Enter is nothing in a game)
    if (Near == INDEX_NONE || !bYouKnown) return false;
    bJoin = true;
    return true;
}

void AKerbsideHoops::Send(float Dt)
{
    const APlayerController* PC = GetWorld()->GetFirstPlayerController();
    AKerbsideWalker* Who = PC ? Cast<AKerbsideWalker>(PC->GetPawn()) : nullptr;
    const AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    const bool bTaken = !Who || (Play && (Play->IsTaken() || Play->IsAway() || Play->IsPhoneOut())) || Who->IsFlying() || Who->IsHidden();
    ++Ask.Number; Ask.Dt = Dt; Ask.bFree = !bTaken && bYouKnown; Ask.Want = bJoin ? Near : -1; bJoin = false;
#if !UE_BUILD_SHIPPING
    if (int32 J; Mine == INDEX_NONE && HoopsKeys.GetValueOnGameThread().FindChar(TEXT('j'), J)) Ask.Want = Near;
    Ask.Scene = static_cast<uint8>(FMath::Clamp(HoopsScene.GetValueOnGameThread(), 0, 4));
#endif
    Ask.bLeave = bLeave || (Mine != INDEX_NONE && bTaken); bLeave = false;
    Ask.Ahead = Ask.Right = 0.f; Ask.bSprint = Ask.bShoot = Ask.bJump = false;
    if (Who) { Ask.At = Who->GetActorLocation(); Ask.Yaw = Who->GetActorRotation().Yaw; }
    if (PC) Ask.View = FRotator::NormalizeAxis(PC->GetControlRotation().Yaw);
    if (Mine != INDEX_NONE && PC && !(AKerbsideHUD::Of(PC) && AKerbsideHUD::Of(PC)->IsMouseFree()))
    {
        const auto Down = [PC](const FKey& K) { return PC->IsInputKeyDown(K) ? 1.f : 0.f; };
        Ask.Ahead = Down(EKeys::W) - Down(EKeys::S); Ask.Right = Down(EKeys::D) - Down(EKeys::A);
        Ask.bSprint = PC->IsInputKeyDown(EKeys::LeftShift) || PC->IsInputKeyDown(EKeys::RightShift);
        // (Q shoots; Space goes up, with the ball in hand a shot too: hoops/game.mjs play.)
        Ask.bShoot = PC->IsInputKeyDown(EKeys::Q); Ask.bJump = PC->IsInputKeyDown(EKeys::SpaceBar);
        if (PC->WasInputKeyJustPressed(EKeys::E)) ++Ask.Pass;
        if (PC->WasInputKeyJustPressed(EKeys::X)) ++Ask.Change;
        if (PC->WasInputKeyJustPressed(EKeys::F)) ++Ask.Fake;
#if !UE_BUILD_SHIPPING
        static FString Was;
        const FString Led = HoopsKeys.GetValueOnGameThread();
        const auto Has = [](const FString& In, TCHAR K) { int32 At; return In.FindChar(K, At); };
        Ask.Ahead += Has(Led, TEXT('w')) - Has(Led, TEXT('s')); Ask.Right += Has(Led, TEXT('d')) - Has(Led, TEXT('a'));
        Ask.bSprint |= Has(Led, TEXT('>')); Ask.bShoot |= Has(Led, TEXT('q')); Ask.bJump |= Has(Led, TEXT('_'));
        const auto Tapped = [&](TCHAR K) { return static_cast<uint8>(Has(Led, K) && !Has(Was, K)); };
        Ask.Pass += Tapped(TEXT('e')); Ask.Change += Tapped(TEXT('x')); Ask.Fake += Tapped(TEXT('f'));
        Was = Led;
#endif
    }
    uint8 Out[AskBytes]; Pack(Ask, Out);
    if (!Socket)
    {
        Socket = FUdpSocketBuilder(TEXT("KerbsideHoops")).AsNonBlocking().BoundToAddress(FIPv4Address::InternalLoopback).BoundToPort(0).WithReceiveBufferSize(1 << 20).Build();
        if (!Socket) return;
    }
    int32 Sent = 0;
    Socket->SendTo(Out, AskBytes, Sent, *FIPv4Endpoint(FIPv4Address::InternalLoopback, static_cast<uint16>(Port)).ToInternetAddr());
}

void AKerbsideHoops::Listen()
{
    if (!Socket) return;
    static uint8 Bytes[16384];
    uint32 Waiting = 0; int32 Size = 0;
    TArray<TArray<uint8>, TInlineAllocator<4>> Last; TArray<int32, TInlineAllocator<4>> Of;
    for (int32 N = 0; N < 64 && Socket->HasPendingData(Waiting); ++N)
    {
        if (!Socket->Recv(Bytes, sizeof(Bytes), Size) || Size < 12) continue;
        uint32 What = 0, Number = 0; FMemory::Memcpy(&What, Bytes, 4); FMemory::Memcpy(&Number, Bytes + 4, 4);
        if (static_cast<int32>(Number - First) < 0) continue;       // (an answer to who was here before)
        FRead In{ Bytes, Size, 8 };
        if (What == SayHello) ReadHello(In);
        // (Every court's: what was heard is in each, and a frame that was slow has two.)
        else if (What == SaySite) ReadCourt(In, LastDt);
    }
}

void AKerbsideHoops::ReadHello(FRead& In)
{
    HeardAt = GetWorld()->GetRealTimeSeconds(); bHeard = true;
    const int32 On = In.Take<int16>(); Near = In.Take<int16>(); bNearBusy = In.Take<uint8>() != 0; HeardBodies = In.Take<uint8>();
    if (!In.Take<uint8>()) bYouKnown = false;
    const uint8 Joined = In.Take<uint8>();
    Told.Mine = In.Take<uint8>(); Told.Theirs = In.Take<uint8>(); Told.Flags = In.Take<uint8>(); Told.Zone = In.Take<uint8>();
    Told.At = In.Take<float>(); Told.Mid = In.Take<float>(); Told.Green = In.Take<float>(); Told.Yellow = In.Take<float>(); Told.Look = In.Take<float>(); Told.Tip = In.Take<uint8>();
    if (Told.Flags & 16) { Told.BarAt = HeardAt; Told.WasMid = Told.Mid; Told.WasGreen = Told.Green; Told.WasYellow = Told.Yellow; Told.WasAt = FMath::Min(1.f, Told.At); }
    const bool bNew = Joined != Joins; Joins = Joined;
    if (On == Mine && !(bNew && On != INDEX_NONE)) return;
    if (On == INDEX_NONE || !Courts.IsValidIndex(On)) { Mine = INDEX_NONE; PlayOff(); return; }
    Mine = On; PlayOn();
}

void AKerbsideHoops::PlayOn()
{
    APlayerController* PC = GetWorld()->GetFirstPlayerController();
    AKerbsideWalker* Who = PC ? Cast<AKerbsideWalker>(PC->GetPawn()) : nullptr;
    if (!Who || !MyBones.IsValid()) { Mine = INDEX_NONE; bLeave = true; return; }
    Walker = Who;
    UE_LOG(LogTemp, Display, TEXT("Kerbside basketball: you are playing"));
    Who->PlayBall(true, UKerbsideHoopsAnim::StaticClass());
    // (The body is put in its place first, then its bones: one before the other was a frame's slide of the feet.)
    Who->GetMesh()->AddTickPrerequisiteActor(this);
    PC->SetControlRotation(FRotator(-7.f, Told.Look, 0.f));
}

void AKerbsideHoops::PlayOff()
{
    for (UStaticMeshComponent* R : Rings) if (R) R->SetVisibility(false);
    if (Dots) Dots->SetVisibility(false);
    AKerbsideWalker* Who = Walker.Get(); Walker.Reset();
    if (!Who) return;
    Who->GetMesh()->RemoveTickPrerequisiteActor(this);
    Who->PlayBall(false, nullptr);
}

void AKerbsideHoops::Sound(int32 Kind, float Speed, const FVector& At)
{
    if (Kind < 0 || Kind >= UE_ARRAY_COUNT(Kinds)) return;
    const APlayerController* PC = GetWorld()->GetFirstPlayerController();
    if (!PC || !PC->PlayerCameraManager || FVector::Dist(PC->PlayerCameraManager->GetCameraLocation(), At) > 6200.0) return;
    const FString Name = FString::Printf(TEXT("hoops_%s_%d"), Kinds[Kind], FMath::RandRange(1, 3));
    TObjectPtr<USoundWave>* Wave = Waves.Find(Name);
    if (!Wave) Wave = &Waves.Add(Name, Asset<USoundWave>(*Name));
    if (*Wave) UGameplayStatics::PlaySoundAtLocation(this, *Wave, At, FMath::Min(1.f, .25f + Speed / 9.f), FMath::FRandRange(.96f, 1.04f), 0.f, Placement);
}

void AKerbsideHoops::ReadCourt(FRead& In, float Dt)
{
    const int32 I = In.Take<uint16>();
    if (!Courts.IsValidIndex(I)) return;
    FCourt& C = Courts[I];
    const int32 People = In.Take<uint8>(), Points = In.Take<uint8>(), Heard = In.Take<uint8>(), Line = In.Take<uint8>(); In.Take<uint8>(); C.Here = In.Take<uint8>();
    C.BallAt = In.Place();
    const float QX = In.Take<float>(), QY = In.Take<float>(), QZ = In.Take<float>(), QW = In.Take<float>();
    if (C.Ball.IsValid() && In.bGood)
    {
        C.Ball->SetWorldLocationAndRotation(C.Over(C.BallAt), FQuat(QX, QY, QZ, QW).GetNormalized() * FRotator(0.f, City->ImportYaw, 0.f).Quaternion());
        C.Ball->SetVisibility(true);
    }
    TArray<FVector, TInlineAllocator<16>> Way;
    for (int32 P = 0; P < Points; ++P) Way.Add(C.Over(In.Place()));
    for (int32 E = 0; E < Heard; ++E) { const int32 Kind = In.Take<uint8>(); const float Speed = In.Take<uint8>() / 12.f; const FVector At = In.Place(); if (In.bGood) Sound(Kind, Speed, C.Over(At)); }
    if (I == Mine)
    {
        RingsUsed = 0;
        // The way the ball would go: dots, and a ring where it ends.
        if (!Dots)
        {
            Dots = NewObject<UInstancedStaticMeshComponent>(this); Dots->SetupAttachment(GetRootComponent());
            Dots->SetStaticMesh(LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Sphere.Sphere"))); if (UMaterialInterface* M = Asset<UMaterialInterface>(TEXT("M_HoopsAim"))) Dots->SetMaterial(0, M);
            Dots->SetCollisionEnabled(ECollisionEnabled::NoCollision); Dots->SetCastShadow(false); Dots->SetUsingAbsoluteLocation(true); Dots->SetUsingAbsoluteRotation(true); Dots->RegisterComponent();
            for (int32 N = 0; N < 26; ++N) Dots->AddInstance(FTransform::Identity, true);
        }
        Dots->SetVisibility(Way.Num() > 1);
        if (Way.Num() > 1)
        {
            const FLinearColor Ink = Line == 1 ? FLinearColor(.21f, .66f, 1.f) : Line == 2 ? FLinearColor::White : FLinearColor(1.f, .48f, .16f);
            Dots->SetCustomPrimitiveDataVector4(0, FVector4(Ink.R, Ink.G, Ink.B, .8f));
            TArray<FTransform> To;
            for (int32 N = 0; N < 26; ++N)
            {
                const float U = (N + .6f) / 26.f, X = U * (Way.Num() - 1), Size = .105f * (.55f + .75f * (1.f - FMath::Abs(U - .5f)));
                const int32 A = FMath::Min(Way.Num() - 2, FMath::FloorToInt(X));
                To.Add(FTransform(FQuat::Identity, FMath::Lerp(Way[A], Way[A + 1], X - A), FVector(Size)));
            }
            Dots->BatchUpdateInstancesTransforms(0, To, true, true, true);
        }
    }
    TArray<FQuat4f> Turns;
    for (int32 P = 0; P < People && In.bGood; ++P)
    {
        const uint32 Number = In.Take<uint16>(); const int32 Body = In.Take<uint8>(), Wear = In.Take<uint8>(), Shoe = In.Take<uint8>(), Flags = In.Take<uint8>(), Count = In.Take<uint16>();
        const FVector At = C.Over(In.Place()); const float Yaw = In.Take<float>(), Scale = In.Take<float>(); const FVector Hips = In.Place();
        Turns.Reset(Count);
        for (int32 B = 0; B < Count; ++B) { const int16 X = In.Take<int16>(), Y = In.Take<int16>(), Z = In.Take<int16>(), W = In.Take<int16>(); Turns.Add(FQuat4f(X, Y, Z, W).GetNormalized()); }
        if (!In.bGood) break;
        if (Flags & 2)
        {
            // Whose side: a ring on the ground under each team mate, brighter under the one a pass would go to.
            if (!Rings.IsValidIndex(RingsUsed))
            {
                UStaticMeshComponent* R = NewObject<UStaticMeshComponent>(this); R->SetupAttachment(GetRootComponent()); R->SetStaticMesh(LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Plane.Plane")));
                if (UMaterialInterface* M = Asset<UMaterialInterface>(TEXT("M_HoopsRing"))) R->SetMaterial(0, M);
                R->SetCollisionEnabled(ECollisionEnabled::NoCollision); R->SetCastShadow(false); R->SetWorldScale3D(FVector(.86f)); R->RegisterComponent(); Rings.Add(R);
            }
            UStaticMeshComponent* R = Rings[RingsUsed++];
            R->SetWorldLocation(At + FVector(0.0, 0.0, 1.2)); R->SetCustomPrimitiveDataVector4(0, FVector4(.21f, .66f, 1.f, Flags & 4 ? .95f : .4f)); R->SetVisibility(true);
        }
        if (Body == 255)
        {
            AKerbsideWalker* Who = Walker.Get();
            if (!Who || I != Mine) continue;
            Who->StandAtBall(At, Yaw, Scale);
            if (MyBones.IsValid() && MyBones->Told == Count) Pose(Who->GetMesh(), MyBones, Hips, Turns);
            continue;
        }
        const int32* Which = BodyOf.Find(Body); const auto* Bones = BonesOf.Find(Body);
        if (!Which || !Bones || !Bodies.IsValidIndex(*Which) || !Bodies[*Which] || (*Bones)->Told != Count) continue;
        const uint32 Key = (static_cast<uint32>(I) << 24) | (static_cast<uint32>(Body) << 16) | Number;
        FPlayer* D = Drawn.FindByPredicate([Key](const FPlayer& F) { return F.Key == Key; });
        if (!D)
        {
            USkeletalMeshComponent* Mesh = NewObject<USkeletalMeshComponent>(this);
            Mesh->SetupAttachment(GetRootComponent()); Mesh->SetSkeletalMeshAsset(Bodies[*Which]);
            Mesh->SetAnimInstanceClass(UKerbsideHoopsAnim::StaticClass()); Mesh->VisibilityBasedAnimTickOption = EVisibilityBasedAnimTickOption::OnlyTickPoseWhenRendered;
            Mesh->SetCollisionEnabled(ECollisionEnabled::NoCollision); Mesh->SetReceivesDecals(false); Mesh->SetBoundsScale(1.6f); Mesh->LDMaxDrawDistance = 12000.f;
            Mesh->AddTickPrerequisiteActor(this); Mesh->RegisterComponent();
            Dress(Mesh, Players[*Which], Number, Wear, Shoe);
            // Somebody to walk round, for you who are not playing.
            UCapsuleComponent* Round = NewObject<UCapsuleComponent>(this);
            Round->SetupAttachment(GetRootComponent()); Round->InitCapsuleSize(24.f, 88.f); Round->SetCollisionEnabled(ECollisionEnabled::QueryOnly); Round->SetCollisionResponseToAllChannels(ECR_Ignore); Round->SetCollisionResponseToChannel(ECC_Pawn, ECR_Block); Round->SetCanEverAffectNavigation(false); Round->RegisterComponent();
            D = &Drawn.AddDefaulted_GetRef(); D->Key = Key; D->Body = Body; D->Mesh = Mesh; D->Round = Round;
        }
        D->bSeen = true;
        if (!D->Mesh.IsValid()) continue;
        D->Mesh->SetWorldTransform(FTransform(FRotator(0.f, Yaw, 0.f), At, FVector(Scale)));
        if (D->Round.IsValid()) D->Round->SetWorldLocation(At + FVector(0.0, 0.0, 90.0));
        Pose(D->Mesh.Get(), *Bones, Hips, Turns);
    }
    if (I == Mine) for (int32 R = RingsUsed; R < Rings.Num(); ++R) Rings[R]->SetVisibility(false);
}

// ---- each frame ----------------------------------------------------------------------------------

void AKerbsideHoops::Tick(float DeltaSeconds)
{
    Super::Tick(DeltaSeconds);
    LastDt = DeltaSeconds;
    const double Now = GetWorld()->GetRealTimeSeconds();
    const APlayerController* PC = GetWorld()->GetFirstPlayerController();
    const APawn* Pawn = PC ? PC->GetPawn() : nullptr;
    if (!City || !City->bConnected || !Pawn) { if (Mine != INDEX_NONE) { Mine = INDEX_NONE; bLeave = true; PlayOff(); } return; }
    if (!bAsked) { if (Now - AskedAt > 3.0) AskCourts(); return; }
    const FVector2D Me(Pawn->GetActorLocation());
    double Nearest = 1e12;
    for (FCourt& C : Courts)
    {
        const double D = FVector2D::Distance(C.At, Me); Nearest = FMath::Min(Nearest, D);
        if (D < StandCm) StandUp(C); else if (C.bUp && D > StandCm + 4000.0) TakeDown(C);
    }
    if (Nearest > PlayCm + 3000.0)
    {
        for (FPlayer& D : Drawn) { if (D.Mesh.IsValid()) D.Mesh->DestroyComponent(); if (D.Round.IsValid()) D.Round->DestroyComponent(); }
        Drawn.Reset(); Near = INDEX_NONE; HeardAt = Now;
        // (Their bodies are let go of too: some hundreds of megabytes of clothes for a court out of sight.)
        if (bLoaded && Nearest > PlayCm + 20000.0) { Bodies.Reset(); BodyOf.Reset(); BonesOf.Reset(); Loading.Reset(); bLoaded = false; HeardBodies = -1; }
        return;
    }
    LoadPlayers();
    // The body you wear, told once, and again when it is another.
    if (const AKerbsideWalker* Who = Cast<AKerbsideWalker>(Pawn); Who && Mine == INDEX_NONE && Who->GetMesh()->GetSkeletalMeshAsset() && (MyMesh != Who->GetMesh()->GetSkeletalMeshAsset() || (!bYouKnown && bHeard && Now - PostedAt > 4.0)))
    {
        MyMesh = Who->GetMesh()->GetSkeletalMeshAsset(); bYouKnown = false;
        // (The court is painted on what is there: not on your feet, nor on a MetaHuman's, which are an actor of their own.)
        Who->ForEachComponent<USkeletalMeshComponent>(true, [](USkeletalMeshComponent* M) { M->SetReceivesDecals(false); });
        PostBody(BodyJson(TEXT("you"), MyMesh.Get(), false, 1, 1, Who->GetMesh()->GetRelativeScale3D().Z), INDEX_NONE);
    }
    // Everybody else's: when they have come in, and again if the sidecar has been started afresh.
    if (bLoaded && Bodies.Num() && Posting == 0 && Now - PostedAt > 1.0 && (BodyOf.IsEmpty() || (bHeard && HeardBodies < BodyOf.Num()))) PostBodies();
    for (FPlayer& D : Drawn) D.bSeen = false;
    const double Was = HeardAt;
    Listen();
    // (Somebody not in this frame's answer has gone; with no answer this frame, all are as they were.)
    if (HeardAt != Was)
        for (int32 N = Drawn.Num() - 1; N >= 0; --N) if (!Drawn[N].bSeen)
        {
            if (Drawn[N].Mesh.IsValid()) Drawn[N].Mesh->DestroyComponent();
            if (Drawn[N].Round.IsValid()) Drawn[N].Round->DestroyComponent();
            Drawn.RemoveAtSwap(N);
        }
#if !UE_BUILD_SHIPPING
    static TWeakObjectPtr<ACameraActor> Lens;
    TArray<FString> Said; HoopsLook.GetValueOnGameThread().ParseIntoArrayWS(Said);
    APlayerController* Eyes = GetWorld()->GetFirstPlayerController();
    if (Said.Num() >= 5 && Drawn.Num())
    {
        int32 Who = FCString::Atoi(*Said[0]); double Least = 1e12;
        if (Who < 0)
            for (int32 N = 0; N < Drawn.Num(); ++N)
                if (const FCourt& C = Courts[Drawn[N].Key >> 24]; Drawn[N].Mesh.IsValid())
                    if (const double D = FVector::Dist2D(Drawn[N].Mesh->GetComponentLocation(), C.Over(C.BallAt)); D < Least) { Least = D; Who = N; }
        if (const USkeletalMeshComponent* M = Drawn[FMath::Max(0, Who) % Drawn.Num()].Mesh.Get())
        {
            if (!Lens.IsValid()) Lens = GetWorld()->SpawnActor<ACameraActor>();
            const FVector Feet = M->GetComponentLocation(), Way = (M->GetComponentRotation() + FRotator(0.f, 90.f + FCString::Atof(*Said[4]), 0.f)).Vector();
            const FVector At = Feet + Way * FCString::Atof(*Said[1]) + FVector(0.0, 0.0, FCString::Atof(*Said[2]));
            Lens->SetActorLocationAndRotation(At, (Feet + FVector(0.0, 0.0, FCString::Atof(*Said[3])) - At).Rotation());
            Lens->GetCameraComponent()->SetFieldOfView(45.f); Lens->GetCameraComponent()->SetConstraintAspectRatio(false);
            if (Eyes->GetViewTarget() != Lens.Get()) Eyes->SetViewTarget(Lens.Get());
        }
    }
    else if (Lens.IsValid() && Eyes->GetViewTarget() == Lens.Get()) Eyes->SetViewTarget(Eyes->GetPawn());
#endif
    if (Now - HeardAt > 2.5) { HeardAt = Now; bAsked = false; if (Mine != INDEX_NONE) { Mine = INDEX_NONE; bLeave = true; PlayOff(); } return; }    // (it has stopped: its port again)
    for (FCourt& C : Courts)
    {
        if (!C.bUp || FVector2D::Distance(C.At, Me) > 7000.0) continue;
        const FVector Local = FRotator(0.f, C.Yaw, 0.f).UnrotateVector(C.BallAt);
        for (int32 H = 0; H < C.Hoops.Num() && H < C.Nets.Num(); ++H)
        {
            FHoop& Hoop = C.Hoops[H];
            if (!C.Nets[H].IsValid() || !Hoop.Net.Step(DeltaSeconds, FVector3f((Local.X - Hoop.X) / 100.f, Local.Y / 100.f, (Local.Z - RimCm) / 100.f))) continue;
            TArray<FTransform> To; To.Reserve(Hoop.Net.Cords.Num());
            for (const FIntPoint& Cord : Hoop.Net.Cords)
            {
                const FVector A(Hoop.Net.At[Cord.X] * 100.f), B(Hoop.Net.At[Cord.Y] * 100.f); const double L = (B - A).Size();
                To.Add(FTransform(FQuat::FindBetweenVectors(FVector::UpVector, B - A), (A + B) * .5, FVector(.0084, .0084, L / 100.0)));
            }
            if (C.Nets[H]->GetInstanceCount() != To.Num()) { C.Nets[H]->ClearInstances(); C.Nets[H]->AddInstances(To, false); } else C.Nets[H]->BatchUpdateInstancesTransforms(0, To, false, true, true);
        }
    }
    Send(DeltaSeconds);
}

void AKerbsideHoops::EndPlay(const EEndPlayReason::Type Reason)
{
    if (Socket)
    {
        if (Mine != INDEX_NONE) { bLeave = true; Send(0.f); }
        Socket->Close(); ISocketSubsystem::Get(PLATFORM_SOCKETSUBSYSTEM)->DestroySocket(Socket); Socket = nullptr;
    }
    Super::EndPlay(Reason);
}

// ---- on the screen -------------------------------------------------------------------------------

FLinearColor AKerbsideHoops::BarAt(float At, float Mid, float Green, float Yellow)
{
    static const FLinearColor Red(.76f, .042f, .027f), Amber(.92f, .57f, .042f), Good(.048f, .58f, .107f);
    const float Off = FMath::Abs(At - Mid) - Green;
    if (Off <= 0.f) return Good;
    const float K = Yellow > 0.f ? Off / Yellow : 9.f;
    return K >= 1.f ? Red : K < .45f ? FMath::Lerp(Good, Amber, K / .45f) : FMath::Lerp(Amber, Red, (K - .45f) / .55f);
}

AKerbsideHoops::FView AKerbsideHoops::ViewIn(const FVector2D& P, const FVector2D& Half, float Yaw, float Pitch, float Arm, float Dt)
{
    // Behind your shoulder, five metres back. With less room than that to the fence behind you it is drawn in, never past the
    // wire: closer, a little higher, further to the side and wider. Drawn in at once, let out again slowly.
    const float A = FMath::DegreesToRadians(Yaw), C = FMath::Cos(A), S = FMath::Sin(A), Cp = FMath::Max(.3f, FMath::Cos(FMath::DegreesToRadians(Pitch))), Sp = FMath::Sin(FMath::DegreesToRadians(Pitch));
    const auto Room = [&](double X, double Y, double Dx, double Dy, double Keep)
    {
        const double Tx = FMath::Abs(Dx) < 1e-4 ? 1e6 : ((Dx > 0 ? 1 : -1) * (Half.X - Keep) - X) / Dx, Ty = FMath::Abs(Dy) < 1e-4 ? 1e6 : ((Dy > 0 ? 1 : -1) * (Half.Y - Keep) - Y) / Dy;
        return static_cast<float>(FMath::Max(0.0, FMath::Min(Tx, Ty)));
    };
    const auto Shape = [](float Back) { const float K = FMath::SmoothStep(80.f, 320.f, Back); return FView{ Back, FMath::Lerp(62.f, 45.f, K), FMath::Lerp(66.f, 38.f, K), FMath::Lerp(104.f, 80.f, K) }; };
    FView V = Shape(FMath::FInterpTo(Arm, 500.f, Dt, 4.f));
    V.Side = FMath::Min(V.Side, Room(P.X, P.Y, -S, C, 40.0));
    const float Back = Room(P.X - S * V.Side, P.Y + C * V.Side, -C, -S, 30.0), Most = FMath::Clamp((Back - V.Up * Sp) / Cp, 0.f, 500.f);
    if (V.Arm > Most) { const float Side = V.Side; V = Shape(Most); V.Side = FMath::Min(Side, V.Side); }
    return V;
}

void AKerbsideHoops::LookOn(USpringArmComponent& Boom, UCameraComponent& Lens, float Dt) const
{
    if (!Courts.IsValidIndex(Mine)) return;
    const FCourt& C = Courts[Mine]; const FRotator Turn(0.f, C.Yaw, 0.f), Way = Lens.GetComponentRotation();
    const FVector P = Turn.UnrotateVector(Boom.GetComponentLocation() + Boom.TargetOffset - FVector(C.At, 0.0));
    const FView V = ViewIn(FVector2D(P), FVector2D(C.Long * .5f + C.Run, C.Wide * .5f + C.Run), Way.Yaw - C.Yaw, FRotator::NormalizeAxis(Way.Pitch), Boom.TargetArmLength, Dt);
    Boom.TargetArmLength = V.Arm; Boom.SocketOffset = FVector(0.f, V.Side, V.Up); Lens.SetFieldOfView(V.Lens);
}

void AKerbsideHoops::DrawOn(AKerbsideHUD* Hud, UCanvas* Canvas) const
{
    UFont* Font = GEngine ? GEngine->GetMediumFont() : nullptr;
    const float W = Canvas->ClipX, H = Canvas->ClipY, S = FMath::Clamp(H / 900.f, .8f, 2.2f);
    const auto Said = [&](const FString& Text, float X, float Y, float Scale, const FLinearColor& Ink, float Middle)
    {
        float Wide = 0.f, High = 0.f; Hud->GetTextSize(Text, Wide, High, Font, Scale * S);
        Hud->DrawRect(FLinearColor(.003f, .004f, .007f, .68f), X - Wide * Middle - 10.f * S, Y - 5.f * S, Wide + 20.f * S, High + 10.f * S);
        Hud->DrawText(Text, Ink, X - Wide * Middle, Y, Font, Scale * S);
    };
    if (Mine == INDEX_NONE)
    {
        const AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
        if (Near != INDEX_NONE && bYouKnown && !(Play && Play->IsPhoneOut())) Said(bNearBusy ? TEXT("Press Enter to play") : TEXT("Walk to the ball to play"), W * .5f, H - 190.f * S, 1.1f, FLinearColor::White, .5f);
        return;
    }
    const bool bAlone = Told.Flags & 1, bOver = Told.Flags & 2, bBall = Told.Flags & 4;
    Said((bAlone ? FString::FromInt(Told.Mine) : FString::Printf(TEXT("You %d  -  %d Them"), Told.Mine, Told.Theirs)) + (bOver ? (Told.Mine > Told.Theirs ? TEXT("     You win") : TEXT("     They win")) : TEXT("")), W * .5f, 18.f * S, 1.45f, FLinearColor::White, .5f);
    Said(bBall ? TEXT("WASD move    Q shoot    E pass    X change hands    F fake    SHIFT sprint    ESC leave")
               : TEXT("WASD move    SPACE jump, block, rebound    X steal    E ask for the ball    SHIFT sprint    ESC leave"), W * .5f, H - 56.f * S, .9f, FLinearColor(.9f, .9f, .9f), .5f);
    // What one key would do just now, large (hoops/game.mjs TIPS): the owner played a whole game without finding how to shoot.
    static const TCHAR* const Tips[] = { TEXT(""), TEXT("Q    hold to shoot, let go in the green"), TEXT("E    ask for the ball"), TEXT("X    steal"), TEXT("SPACE    jump and block"), TEXT("SPACE    jump for the rebound"), TEXT("    take it back behind the three-point line, then shoot") };
    if (Told.Tip > 0 && Told.Tip < UE_ARRAY_COUNT(Tips))
    {
        // (The key in a yellow box, then what it does: at the size of the row of keys nobody saw it.)
        FString Key, Does; FString(Tips[Told.Tip]).Split(TEXT("    "), &Key, &Does);
        UFont* Big = GEngine ? GEngine->GetLargeFont() : Font;
        float Kw = 0.f, Kh = 0.f, Dw = 0.f, Dh = 0.f; Hud->GetTextSize(Does, Dw, Dh, Big, 1.f); const float Z = 30.f * S / FMath::Max(1.f, Dh);
        Hud->GetTextSize(Key, Kw, Kh, Big, Z); Hud->GetTextSize(Does, Dw, Dh, Big, Z); Kh = FMath::Max(Kh, Dh);
        const float Pad = 14.f * S, Box = Key.IsEmpty() ? 0.f : FMath::Max(Kw + 2.f * Pad, Kh + 2.f * Pad),   // (no key to press: no box)
                     All = Box + Dw + 3.f * Pad, Left = (W - All) * .5f, Top = H - 78.f * S - Kh - 2.f * Pad;
        Hud->DrawRect(FLinearColor(.003f, .004f, .007f, .74f), Left, Top, All, Kh + 2.f * Pad);
        Hud->DrawRect(FLinearColor(.93f, .58f, .04f), Left, Top, Box, Kh + 2.f * Pad);
        Hud->DrawText(Key, FLinearColor(.007f, .008f, .012f), Left + (Box - Kw) * .5f, Top + Pad, Big, Z);
        Hud->DrawText(Does, FLinearColor::White, Left + Box + Pad, Top + Pad, Big, Z);
    }
    // The bar: beside you while you hold the shot, and for a moment after it is let go.
    const double Now = GetWorld()->GetRealTimeSeconds();
    const bool bBar = Now - Told.BarAt < .7, bHolding = Told.Flags & 8;
    const float X = W * .5f + 118.f * S, Top = H * .5f - 125.f * S, Tall = 200.f * S, Wide = 17.f * S;
    if (bBar || bHolding)
    {
        Hud->DrawRect(FLinearColor(0.f, 0.f, 0.f, .8f), X - 3.f * S, Top - 3.f * S, Wide + 6.f * S, Tall + 6.f * S);
        const float Up = bBar ? Told.WasAt : 0.f;
        if (bBar) for (int32 I = 0; I < 64; ++I)
        {
            const float A = (I + .5f) / 64.f; FLinearColor C = BarAt(A, Told.WasMid, Told.WasGreen, Told.WasYellow);
            if (A > Up) C *= .42f; C.A = 1.f;
            Hud->DrawRect(C, X, Top + Tall * (1.f - (I + 1) / 64.f), Wide, Tall / 64.f + .6f);
        }
        Hud->DrawRect(FLinearColor::White, X - 2.f * S, Top + Tall * (1.f - Up) - 2.f * S, Wide + 4.f * S, 4.f * S);
    }
    if (Told.Flags & 32)
    {
        const TCHAR* Contest = Told.Flags & 128 ? TEXT(", contested") : TEXT("");
        const FString Text = Told.Zone == 2 ? FString::Printf(TEXT("Perfect%s"), Contest) : FString::Printf(TEXT("%s%s%s"), Told.Flags & 64 ? TEXT("Early") : TEXT("Late"), Told.Zone == 1 ? TEXT(", close") : TEXT(""), Contest);
        Said(Text, X + 34.f * S, Top, 1.05f, Told.Zone == 2 ? FLinearColor(.21f, .77f, .32f) : Told.Zone == 1 ? FLinearColor(.93f, .68f, .17f) : FLinearColor(.89f, .29f, .25f), 0.f);
    }
}
