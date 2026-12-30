#include "KerbsideWaterWaves.h"

#include "GerstnerWaterWaves.h"
#include "WaterBodyActor.h"
#include "WaterBodyOceanComponent.h"
#include "WaterZoneActor.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/StaticMesh.h"

#if WITH_EDITOR
#include "StaticMeshAttributes.h"
#include "StaticMeshCompiler.h"
#endif

float UKerbsideWaterWaves::SetChop(AWaterBody* Body, int32 NumWaves, int32 Seed, float Randomness,
                                   float MinWavelength, float MaxWavelength, float WavelengthFalloff,
                                   float MinAmplitude, float MaxAmplitude, float AmplitudeFalloff,
                                   float WindAngleDeg, float DirectionAngularSpreadDeg,
                                   float SmallWaveSteepness, float LargeWaveSteepness, float SteepnessFalloff)
{
    if (!Body) return 0.f;
    UGerstnerWaterWaves* Waves = NewObject<UGerstnerWaterWaves>(Body, NAME_None, RF_Transactional);
    UGerstnerWaterWaveGeneratorSimple* Gen = NewObject<UGerstnerWaterWaveGeneratorSimple>(Waves, NAME_None, RF_Transactional);
    Gen->NumWaves = FMath::Clamp(NumWaves, 1, 128);
    Gen->Seed = Seed;
    Gen->Randomness = Randomness;
    Gen->MinWavelength = MinWavelength;
    Gen->MaxWavelength = MaxWavelength;
    Gen->WavelengthFalloff = WavelengthFalloff;
    Gen->MinAmplitude = MinAmplitude;
    Gen->MaxAmplitude = MaxAmplitude;
    Gen->AmplitudeFalloff = AmplitudeFalloff;
    Gen->WindAngleDeg = WindAngleDeg;
    Gen->DirectionAngularSpreadDeg = DirectionAngularSpreadDeg;
    Gen->SmallWaveSteepness = SmallWaveSteepness;
    Gen->LargeWaveSteepness = LargeWaveSteepness;
    Gen->SteepnessFalloff = SteepnessFalloff;
    Waves->GerstnerWaveGenerator = Gen;
    Waves->RecomputeWaves(/*bAllowBPScript=*/false);
    Body->Modify();
    Body->SetWaterWaves(Waves);
    return Waves->GetMaxWaveHeight();
}

bool UKerbsideWaterWaves::SpreadBay(AWaterBody* Body, FVector2D Size)
{
#if WITH_EDITOR
    UWaterBodyOceanComponent* Ocean = Body ? Cast<UWaterBodyOceanComponent>(Body->GetWaterBodyComponent()) : nullptr;
    if (!Ocean || Size.X <= 0. || Size.Y <= 0.) return false;
    Ocean->Modify();
    Ocean->SetCollisionExtents(FVector(Size.X / 2., Size.Y / 2., Ocean->GetCollisionExtents().Z));
    // (Twice: the ocean's shape is laid about its zone's place as saved, and that is saved only after the shape is made.
    // Laid once, it stood about the world's middle, and the bay ended in a straight line at x = -2,050 m.)
    Ocean->SetOceanExtent(Size);
    Ocean->SetOceanExtent(Size);
    Body->MarkPackageDirty();
    UStaticMesh* Shape = nullptr;
    TInlineComponentArray<UStaticMeshComponent*> Parts(Body);
    for (UStaticMeshComponent* Part : Parts)
        if (Part && Part->GetName() == TEXT("WaterInfoMeshComponent")) Shape = Part->GetStaticMesh();
    const AWaterZone* Zone = Ocean->GetWaterZone();
    if (!Shape || !Zone) return false;
    TArray<UStaticMesh*> Pending = {Shape};
    FStaticMeshCompilingManager::Get().FinishCompilation(Pending);
    const FBox Laid = Shape->GetBoundingBox();
    const FVector2D Off = FVector2D(Laid.GetCenter() + Ocean->GetComponentLocation() - Zone->GetActorLocation());
    const FVector2D Wide = FVector2D(Laid.GetSize());
    UE_LOG(LogTemp, Display, TEXT("Kerbside bay: laid %.0f x %.0f m, %.0f, %.0f m off its zone's middle"), Wide.X / 100., Wide.Y / 100., Off.X / 100., Off.Y / 100.);
    return Off.Size() < 500. && FMath::Abs(Wide.X - Size.X) < 500. && FMath::Abs(Wide.Y - Size.Y) < 500.;
#else
    return false;
#endif
}

bool UKerbsideWaterWaves::DrawIn(AWaterBody* Body, AWaterZone* Zone)
{
    UWaterBodyComponent* Water = Body ? Body->GetWaterBodyComponent() : nullptr;
    if (!Water || !Zone) return false;
    Water->Modify();
    Water->SetWaterZoneOverride(Zone);
    Body->MarkPackageDirty();
    return Water->GetWaterZone() == Zone;
}

int32 UKerbsideWaterWaves::SinkWaterGround(UStaticMesh* Mesh, float DownCm, float ShoreCm)
{
#if WITH_EDITOR
    FMeshDescription* Shape = Mesh ? Mesh->GetMeshDescription(0) : nullptr;
    if (!Shape) return -1;
    FStaticMeshAttributes Attributes(*Shape);
    TVertexAttributesRef<FVector3f> Places = Attributes.GetVertexPositions();
    TVertexInstanceAttributesRef<FVector4f> Colours = Attributes.GetVertexInstanceColors();
    int32 Sunk = 0;
    for (const FVertexID Vertex : Shape->Vertices().GetElementIDs())
    {
        if (Places[Vertex].Z > ShoreCm) continue;
        bool bBlue = false;
        for (const FVertexInstanceID Corner : Shape->GetVertexVertexInstanceIDs(Vertex))
        {
            const FVector4f C = Colours[Corner];
            if (C.Z > C.X * 1.25f && C.Z >= C.Y * .98f) { bBlue = true; Colours[Corner] = FVector4f(C.Y * .8f, C.Y * .8f, C.Y * .55f, C.W); }
        }
        if (!bBlue) continue;
        Places[Vertex].Z -= DownCm;
        ++Sunk;
    }
    if (!Sunk) return 0;
    Mesh->Modify();
    Mesh->CommitMeshDescription(0);
    Mesh->PostEditChange();
    TArray<UStaticMesh*> Pending = {Mesh};
    FStaticMeshCompilingManager::Get().FinishCompilation(Pending);
    Mesh->MarkPackageDirty();
    return Sunk;
#else
    return -1;
#endif
}

int32 UKerbsideWaterWaves::LiftDeck(UStaticMesh* Mesh, float LeastCm)
{
#if WITH_EDITOR
    FMeshDescription* Shape = Mesh ? Mesh->GetMeshDescription(0) : nullptr;
    if (!Shape) return -1;
    FStaticMeshAttributes Attributes(*Shape);
    TVertexAttributesRef<FVector3f> Places = Attributes.GetVertexPositions();
    int32 Lifted = 0;
    for (const FVertexID Vertex : Shape->Vertices().GetElementIDs())
        if (Places[Vertex].Z < LeastCm) { Places[Vertex].Z = LeastCm; ++Lifted; }
    if (!Lifted) return 0;
    Mesh->Modify();
    Mesh->CommitMeshDescription(0);
    Mesh->PostEditChange();
    TArray<UStaticMesh*> Pending = {Mesh};
    FStaticMeshCompilingManager::Get().FinishCompilation(Pending);
    Mesh->MarkPackageDirty();
    return Lifted;
#else
    return -1;
#endif
}
