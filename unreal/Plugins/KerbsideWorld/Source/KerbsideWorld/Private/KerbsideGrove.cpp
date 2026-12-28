#include "KerbsideGrove.h"

#include "Components/InstancedStaticMeshComponent.h"
#include "Components/SceneComponent.h"
#include "Engine/StaticMesh.h"

AKerbsideGrove::AKerbsideGrove()
{
    RootComponent = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));
    RootComponent->SetMobility(EComponentMobility::Static);
    PrimaryActorTick.bCanEverTick = false;
}

int32 AKerbsideGrove::Plant(UStaticMesh* Shape, const TArray<FTransform>& At, const TArray<FLinearColor>& Tints, const TArray<FKerbsideTreeName>& Names, float SwayWithinCm)
{
    if (!Shape || At.IsEmpty() || Tints.Num() != At.Num() || Names.Num() != At.Num()) return 0;
    for (const UInstancedStaticMeshComponent* Had : Shapes) if (Had && Had->GetStaticMesh() == Shape) return 0;   // (a shape is planted once)
    UInstancedStaticMeshComponent* Trees = NewObject<UInstancedStaticMeshComponent>(this, MakeUniqueObjectName(this, UInstancedStaticMeshComponent::StaticClass(), Shape->GetFName()), RF_Transactional);
    Trees->SetMobility(EComponentMobility::Static);
    Trees->SetupAttachment(RootComponent);
    Trees->SetStaticMesh(Shape);
    Trees->SetCastShadow(true);
    Trees->SetCollisionProfileName(TEXT("BlockAll"));
    Trees->SetCanEverAffectNavigation(false);
    Trees->bEvaluateWorldPositionOffset = true;
    Trees->WorldPositionOffsetDisableDistance = FMath::Max(0, FMath::RoundToInt32(SwayWithinCm));
    Trees->NumCustomDataFloats = 3;
    AddInstanceComponent(Trees);
    Trees->RegisterComponent();
    Trees->AddInstances(At, false, true);
    for (int32 i = 0; i < Tints.Num(); ++i)
    {
        Trees->SetCustomDataValue(i, 0, Tints[i].R);
        Trees->SetCustomDataValue(i, 1, Tints[i].G);
        Trees->SetCustomDataValue(i, 2, Tints[i].B);
    }
    Trees->MarkRenderStateDirty();
    Shapes.Add(Trees);
    TreeNames.Append(Names);
    MarkPackageDirty();
    return Trees->GetInstanceCount();
}

int32 AKerbsideGrove::Standing() const
{
    int32 Count = 0;
    for (const UInstancedStaticMeshComponent* Trees : Shapes) if (Trees) Count += Trees->GetInstanceCount();
    return Count;
}

bool AKerbsideGrove::NameNear(const FVector& Place, float ReachCm, FKerbsideTreeName& Out) const
{
    double Best = double(ReachCm) * ReachCm;
    int32 Row = 0, Found = INDEX_NONE;
    for (const UInstancedStaticMeshComponent* Trees : Shapes)
    {
        if (!Trees) continue;
        for (int32 i = 0; i < Trees->GetInstanceCount(); ++i, ++Row)
        {
            FTransform At;
            if (!Trees->GetInstanceTransform(i, At, true)) continue;
            const double Far = FVector::DistSquaredXY(At.GetLocation(), Place);
            if (Far <= Best) { Best = Far; Found = Row; }
        }
    }
    if (!TreeNames.IsValidIndex(Found)) return false;
    Out = TreeNames[Found];
    return true;
}
