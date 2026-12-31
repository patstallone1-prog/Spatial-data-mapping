#include "KerbsideGrass.h"
#include "Camera/PlayerCameraManager.h"
#include "Components/InstancedStaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "GameFramework/PlayerController.h"
#include "HAL/IConsoleManager.h"
#include "Misc/FileHelper.h"

namespace
{
    constexpr double SodCm = 50.;
    //: How far the eye goes before a level is laid again (cm), and so how far past its own ring each
    //: level is laid: between two layings no sod in its ring is missing. (Where two levels both hold
    //: a sod, the same blades stand in the same places.)
    constexpr double StepCm[AKerbsideGrassField::LevelCount] = {60., 80., 120., 200., 300., 400.};
    //: Added to each step for every cm/s: a car at 31 m/s goes half a metre a frame, and its six levels came due two and a
    //: half times a frame with one laid. Every ring stood metres behind it, and the grass came up beside the bonnet.
    constexpr double StepPerSpeed = .07;
    //: A level is laid this much of its step ahead of the eye, and again when the eye is that far from its middle: most of its
    //: way it is ahead of the eye, never behind it.
    constexpr double LaidAhead = .6, DueAt = .75;
    //: At most so many levels a frame, and more than one only for those that would otherwise come too late.
    constexpr int32 MostAFrame = 3;

    struct FSod { int16 I, J; float Y; uint16 Mask; int8 Dx, Dz; uint8 Cover, Len; int8 Hue; uint8 Spare; };
    static_assert(sizeof(FSod) == AKerbsideGrassField::SodBytes, "a packed sod is sixteen bytes");

    float FullnessNow()
    {
        static const IConsoleVariable* Foliage = IConsoleManager::Get().FindConsoleVariable(TEXT("sg.FoliageQuality"));
        static constexpr float At[] = {.35f, .6f, .85f, 1.f};
        return At[FMath::Clamp(Foliage ? Foliage->GetInt() : 3, 0, 3)];
    }
}

AKerbsideGrassField::AKerbsideGrassField()
{
    PrimaryActorTick.bCanEverTick = true;
    RootComponent = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));
    for (int32 K = 0; K < LevelCount; ++K)
    {
        UInstancedStaticMeshComponent* L = CreateDefaultSubobject<UInstancedStaticMeshComponent>(*FString::Printf(TEXT("Sods%d"), K));
        L->SetupAttachment(RootComponent);
        L->SetMobility(EComponentMobility::Movable);
        L->SetCollisionEnabled(ECollisionEnabled::NoCollision);
        L->SetGenerateOverlapEvents(false);
        L->SetCanEverAffectNavigation(false);
        L->SetCastShadow(false);
        L->bAffectDistanceFieldLighting = false;
        L->bAffectDynamicIndirectLighting = false;
        L->bEvaluateWorldPositionOffset = true;
        L->SetNumCustomDataFloats(SodFloats);
        Levels.Add(L);
    }
}

int32 AKerbsideGrassField::PlantSods(const TArray<UStaticMesh*>& Meshes, const TArray<float>& ReachesCm, UMaterialInterface* Material, const FString& File)
{
    TArray<uint8> Read;
    if (Meshes.Num() != LevelCount || ReachesCm.Num() != LevelCount || !FFileHelper::LoadFileToArray(Read, *File) || Read.Num() % SodBytes) return 0;
    Modify();
    Packed = MoveTemp(Read);
    Reaches = ReachesCm;
    for (int32 K = 0; K < LevelCount; ++K)
    {
        Levels[K]->SetStaticMesh(Meshes[K]);
        if (Material) Levels[K]->SetMaterial(0, Material);
    }
    return Held();
}

FBox AKerbsideGrassField::SodBounds() const
{
    FBox Box(ForceInit);
    const FSod* Sods = reinterpret_cast<const FSod*>(Packed.GetData());
    for (int32 K = 0; K < Held(); ++K) Box += FVector(Sods[K].I * SodCm, Sods[K].J * SodCm, Sods[K].Y * 100.);
    return Box;
}

#if WITH_EDITOR
void AKerbsideGrassField::GetStreamingBounds(FBox& OutRuntimeBounds, FBox& OutEditorBounds) const
{
    if (!Held()) { Super::GetStreamingBounds(OutRuntimeBounds, OutEditorBounds); return; }
    OutRuntimeBounds = OutEditorBounds = SodBounds();
}
#endif

void AKerbsideGrassField::BeginPlay()
{
    Super::BeginPlay();
    // What stands behind a house or a hedge is not drawn: instances are tested against last frame's
    // depth on the GPU. Off by default in the engine for anything but Nanite.
    if (IConsoleVariable* Hidden = IConsoleManager::Get().FindConsoleVariable(TEXT("r.InstanceCulling.OcclusionCull")))
        if (!Hidden->GetInt()) Hidden->Set(1, ECVF_SetByCode);
    Index();
}

void AKerbsideGrassField::Index()
{
    Rows.Reset();
    Bounds = FBox(ForceInit);
    const FSod* Sods = reinterpret_cast<const FSod*>(Packed.GetData());
    const int32 N = Held();
    for (int32 K = 0; K < N; ++K)
    {
        const FSod& S = Sods[K];
        FRow* Row = Rows.Find(S.J);
        if (!Row) { Row = &Rows.Add(S.J); Row->First = K; }
        Row->End = K + 1;
        Bounds += FVector(S.I * SodCm, S.J * SodCm, S.Y * 100.);
    }
    for (FVector& At : Seen) At = FVector(1e12);
}

int32 AKerbsideGrassField::Standing() const
{
    int32 N = 0;
    for (const UInstancedStaticMeshComponent* L : Levels) if (L) N += L->GetInstanceCount();
    return N;
}

void AKerbsideGrassField::Clear()
{
    for (int32 K = 0; K < LevelCount; ++K)
    {
        if (Levels[K] && Levels[K]->GetInstanceCount()) Levels[K]->ClearInstances();
        Seen[K] = FVector(1e12);
    }
    bStanding = false;
}

double AKerbsideGrassField::StepAt(int32 Level, double Speed)
{
    return StepCm[Level] + FMath::Clamp(Speed, 0., 4000.) * StepPerSpeed;
}

int32 AKerbsideGrassField::Due(const FVector& Eye, const FVector (&Laid)[6], double Speed, double& Ratio)
{
    static_assert(LevelCount == 6, "a place laid for every level");
    int32 Found = INDEX_NONE;
    Ratio = DueAt;
    for (int32 Level = 0; Level < LevelCount; ++Level)
    {
        const double Gone = FVector::Dist(Eye, Laid[Level]) / StepAt(Level, Speed);
        if (Gone > Ratio) { Ratio = Gone; Found = Level; }
    }
    return Found;
}

void AKerbsideGrassField::Fill(int32 Level, const FVector& Eye, double Step)
{
    UInstancedStaticMeshComponent* L = Levels[Level];
    if (!L || !L->GetStaticMesh()) return;
    const FSod* Sods = reinterpret_cast<const FSod*>(Packed.GetData());
    const double Out = Reaches[Level] + Step, In = Level ? FMath::Max(0., Reaches[Level - 1] - Step) : 0.;
    TArray<FTransform> At;
    TArray<float> Said;
    const int32 J0 = FMath::FloorToInt32((Eye.Y - Out) / SodCm), J1 = FMath::FloorToInt32((Eye.Y + Out) / SodCm);
    for (int32 J = J0; J <= J1; ++J)
    {
        const FRow* Row = Rows.Find(J);
        if (!Row) continue;
        const double Dy = (J + .5) * SodCm - Eye.Y, Half = FMath::Sqrt(FMath::Max(0., Out * Out - Dy * Dy));
        const int32 I0 = FMath::FloorToInt32((Eye.X - Half) / SodCm), I1 = FMath::FloorToInt32((Eye.X + Half) / SodCm);
        // The first sod of the row at or past I0 (a row runs west to east).
        int32 Lo = Row->First, Hi = Row->End;
        while (Lo < Hi) { const int32 Mid = (Lo + Hi) / 2; if (Sods[Mid].I < I0) Lo = Mid + 1; else Hi = Mid; }
        for (int32 K = Lo; K < Row->End && Sods[K].I <= I1; ++K)
        {
            const FSod& S = Sods[K];
            const FVector Corner(S.I * SodCm, J * SodCm, S.Y * 100.);
            const double D = FVector::Dist(Corner + FVector(SodCm / 2, SodCm / 2, 0.), Eye);
            if (D > Out || D < In) continue;
            At.Emplace(Corner);
            Said.Append({float(S.Mask), S.Cover / 255.f * Fullness, S.Len / 100.f, S.Dx / 64.f, S.Dz / 64.f, S.Hue / 100.f});
        }
    }
    L->ClearInstances();
    if (At.IsEmpty()) return;
    L->AddInstances(At, false, true, false);
    L->SetCustomData(0, At.Num() - 1, Said, true);
    bStanding = true;
}

void AKerbsideGrassField::Tick(float DeltaSeconds)
{
    Super::Tick(DeltaSeconds);
    const APlayerController* Player = GetWorld()->GetFirstPlayerController();
    if (!Player || !Player->PlayerCameraManager || Rows.IsEmpty() || Reaches.Num() != LevelCount) return;
    const FVector Eye = Player->PlayerCameraManager->GetCameraLocation();
    const double Away = FMath::Sqrt(Bounds.ComputeSquaredDistanceToPoint(Eye));
    // (Smoothed over a tenth of a second; a jump is not a way gone.)
    const FVector Gone = Eye - LastEye;
    LastEye = Eye;
    if (Gone.SizeSquared() < FMath::Square(2000.) && DeltaSeconds > 0.f) Way = FMath::Lerp(Way, Gone / DeltaSeconds, FMath::Min(1., DeltaSeconds * 10.));
    else Way = FVector::ZeroVector;
    const double Speed = Way.Size();
    if (Away > Reaches.Last() + 2. * StepAt(LevelCount - 1, Speed))
    {
        if (bStanding) Clear();
        // (Looked at again by the time a fast car could have reached it.)
        SetActorTickInterval(FMath::Clamp(float(Away - Reaches.Last()) / 5000.f, .1f, 2.f));
        return;
    }
    SetActorTickInterval(0.f);
    const float Now = FullnessNow();
    if (Now != Fullness) { Fullness = Now; for (FVector& At : Seen) At = FVector(1e12); }
    // One level a frame, so that no frame carries them all, but for those already past their step.
    for (int32 K = 0; K < MostAFrame; ++K)
    {
        double Ratio = 0.;
        const int32 Level = Due(Eye, Seen, Speed, Ratio);
        if (Level == INDEX_NONE || (K && (Ratio < 1. || !bStanding))) break;
        const double Step = StepAt(Level, Speed);
        Seen[Level] = Eye + Way.GetClampedToMaxSize(1.) * FMath::Min(Speed * .15, Step * LaidAhead);
        Fill(Level, Seen[Level], Step);
    }
}
