#include "KerbsideLeaves.h"

#include "Components/InstancedStaticMeshComponent.h"
#include "Components/SceneComponent.h"
#include "Engine/CollisionProfile.h"
#include "Engine/StaticMesh.h"

#if WITH_EDITOR
#include "MeshDescription.h"
#include "PhysicsEngine/BodySetup.h"
#include "StaticMeshAttributes.h"
#include "StaticMeshCompiler.h"
#endif

AKerbsideLeaves::AKerbsideLeaves()
{
    RootComponent = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));
    RootComponent->SetMobility(EComponentMobility::Static);
    PrimaryActorTick.bCanEverTick = false;
}

int32 AKerbsideLeaves::Lay(UStaticMesh* Drift, const TArray<FTransform>& At, const TArray<FLinearColor>& Tints, float SeenWithinCm)
{
    if (!Drift || At.IsEmpty() || Tints.Num() != At.Num()) return 0;
    for (const UInstancedStaticMeshComponent* Had : Drifts) if (Had && Had->GetStaticMesh() == Drift) return 0;
    UInstancedStaticMeshComponent* Lying = NewObject<UInstancedStaticMeshComponent>(this, MakeUniqueObjectName(this, UInstancedStaticMeshComponent::StaticClass(), Drift->GetFName()), RF_Transactional);
    Lying->SetMobility(EComponentMobility::Static);
    Lying->SetupAttachment(RootComponent);
    Lying->SetStaticMesh(Drift);
    Lying->SetCastShadow(false);
    Lying->SetCollisionProfileName(UCollisionProfile::NoCollision_ProfileName);
    Lying->SetCanEverAffectNavigation(false);
    Lying->bReceivesDecals = false;
    Lying->bEnableAutoLODGeneration = false;                 // (the far city has no leaves)
    Lying->NumCustomDataFloats = 3;
    const int32 Seen = FMath::Max(100, FMath::RoundToInt32(SeenWithinCm));
    Lying->SetCullDistances(Seen * 7 / 10, Seen);
    AddInstanceComponent(Lying);
    Lying->RegisterComponent();
    Lying->AddInstances(At, false, true);
    for (int32 i = 0; i < Tints.Num(); ++i)
    {
        Lying->SetCustomDataValue(i, 0, Tints[i].R);
        Lying->SetCustomDataValue(i, 1, Tints[i].G);
        Lying->SetCustomDataValue(i, 2, Tints[i].B);
    }
    Lying->MarkRenderStateDirty();
    Drifts.Add(Lying);
    MarkPackageDirty();
    return Lying->GetInstanceCount();
}

#if WITH_EDITOR
namespace
{
    void Settle(UStaticMesh* Mesh)
    {
        Mesh->Modify();
        Mesh->CommitMeshDescription(0);
        Mesh->PostEditChange();
        TArray<UStaticMesh*> Pending = {Mesh};
        FStaticMeshCompilingManager::Get().FinishCompilation(Pending);
        // (What is walked into is made of these same triangles: made anew, or one would bump into the pole where it stood.)
        if (UBodySetup* Body = Mesh->GetBodySetup()) { Body->InvalidatePhysicsData(); Body->CreatePhysicsMeshes(); }
        Mesh->MarkPackageDirty();
    }
}
#endif

int32 UKerbsideMends::RaiseWithin(UStaticMesh* Mesh, const TArray<FVector4>& Boxes, const TArray<float>& UpCm, bool bLook)
{
#if WITH_EDITOR
    FMeshDescription* Shape = Mesh ? Mesh->GetMeshDescription(0) : nullptr;
    if (!Shape || Boxes.Num() != UpCm.Num()) return -1;
    FStaticMeshAttributes Attributes(*Shape);
    TVertexAttributesRef<FVector3f> Places = Attributes.GetVertexPositions();
    TSet<int32> Met;
    for (const FVertexID Vertex : Shape->Vertices().GetElementIDs())
    {
        FVector3f& Place = Places[Vertex];
        for (int32 i = 0; i < Boxes.Num(); ++i)
        {
            const FVector4& In = Boxes[i];
            if (Place.X < In.X || Place.Y < In.Y || Place.X > In.Z || Place.Y > In.W) continue;
            Met.Add(i);
            if (!bLook) Place.Z += UpCm[i];
            break;
        }
    }
    if (!bLook && Met.Num()) Settle(Mesh);
    return Met.Num();
#else
    return -1;
#endif
}

int32 UKerbsideMends::MoveCorners(UStaticMesh* Mesh, const TArray<FVector>& At, const TArray<FVector>& By, float NearCm, bool bLook)
{
#if WITH_EDITOR
    FMeshDescription* Shape = Mesh ? Mesh->GetMeshDescription(0) : nullptr;
    if (!Shape || At.Num() != By.Num()) return -1;
    const double Side = FMath::Max(.5, 2.0 * NearCm), Near = double(NearCm) * NearCm;
    const auto FieldOf = [Side](const FVector& Place) { return FIntVector(FMath::FloorToInt32(Place.X / Side), FMath::FloorToInt32(Place.Y / Side), FMath::FloorToInt32(Place.Z / Side)); };
    TMultiMap<FIntVector, int32> Fields;
    Fields.Reserve(At.Num());
    for (int32 i = 0; i < At.Num(); ++i) Fields.Add(FieldOf(At[i]), i);
    FStaticMeshAttributes Attributes(*Shape);
    TVertexAttributesRef<FVector3f> Places = Attributes.GetVertexPositions();
    int32 Moved = 0;
    TArray<int32> Here;
    for (const FVertexID Vertex : Shape->Vertices().GetElementIDs())
    {
        const FVector Place(Places[Vertex]);
        const FIntVector Field = FieldOf(Place);
        int32 Best = INDEX_NONE;
        double Least = Near;
        for (int32 X = -1; X <= 1; ++X) for (int32 Y = -1; Y <= 1; ++Y) for (int32 Z = -1; Z <= 1; ++Z)
        {
            Here.Reset();
            Fields.MultiFind(Field + FIntVector(X, Y, Z), Here);
            for (const int32 i : Here)
                if (const double Far = FVector::DistSquared(At[i], Place); Far <= Least) { Least = Far; Best = i; }
        }
        if (Best == INDEX_NONE) continue;
        ++Moved;
        if (!bLook) Places[Vertex] = FVector3f(Place + By[Best]);
    }
    if (bLook || !Moved) return Moved;
    Settle(Mesh);
    return Moved;
#else
    return -1;
#endif
}
