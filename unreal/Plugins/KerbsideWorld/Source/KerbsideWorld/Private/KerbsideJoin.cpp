#include "KerbsideJoin.h"

#include "Components/InstancedStaticMeshComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "Materials/MaterialInterface.h"
#include "PhysicsEngine/BodySetup.h"
#include "PhysicalMaterials/PhysicalMaterial.h"
#if WITH_EDITOR
#include "MeshDescription.h"
#include "StaticMeshAttributes.h"
#include "StaticMeshCompiler.h"
#include "StaticMeshOperations.h"
#include "UObject/Package.h"
#endif

#if WITH_EDITOR
namespace
{
/** Which slot of its model a part of the geometry wears. */
int32 SlotOf(const UStaticMesh* Mesh, const FMeshDescription& From, FPolygonGroupID Part)
{
    const FName Name = FStaticMeshConstAttributes(From).GetPolygonGroupMaterialSlotNames()[Part];
    const int32 Slot = Mesh->GetStaticMaterials().IndexOfByPredicate([Name](const FStaticMaterial& S) { return S.ImportedMaterialSlotName == Name; });
    return Slot != INDEX_NONE ? Slot : FMath::Min(Part.GetValue(), Mesh->GetStaticMaterials().Num() - 1);
}

template <typename T>
FString Told(const T& Value)
{
    FString Out;
    T::StaticStruct()->ExportText(Out, &Value, nullptr, nullptr, PPF_None, nullptr);
    return Out;
}
}
#endif

FString UKerbsideJoinLibrary::Settings(UStaticMeshComponent* Piece)
{
#if WITH_EDITOR
    UStaticMesh* Mesh = Piece ? Piece->GetStaticMesh() : nullptr;
    if (!Mesh || Piece->IsA<UInstancedStaticMeshComponent>() || Mesh->GetNumSourceModels() != 1 || !Mesh->GetMeshDescription(0)) return FString();
    for (int32 I = 0; I < Mesh->GetStaticMaterials().Num(); ++I)
    {
        // (What one sees through is drawn from the back to the front, each piece in its turn: joined, that order is lost.)
        const UMaterialInterface* Material = Piece->GetMaterial(I);
        if (!Material || IsTranslucentBlendMode(Material->GetBlendMode())) return FString();
    }
    FMeshBuildSettings Build = Mesh->GetSourceModel(0).BuildSettings;
    Build.DistanceFieldResolutionScale = 1.f;   // (some rooms have a light shape and some none; the joined have none)
    const FStaticMeshConstAttributes Of(*Mesh->GetMeshDescription(0));
    const UBodySetup* Body = Mesh->GetBodySetup();
    const FTransform Place = Piece->GetComponentTransform();
    return FString::Printf(TEXT("at %s|%s %d|shadow %d decals %d fields %d bounce %d|drawn to %.0f|on %s|channels %d%d%d|depth %d|moves %d seen %d|data %d|uvs %d|body %d|%s|%s"),
        *Place.ToHumanReadableString(), *Piece->GetCollisionProfileName().ToString(), int32(Piece->GetCollisionEnabled()), int32(Piece->CastShadow), int32(Piece->bReceivesDecals),
        int32(Piece->bAffectDistanceFieldLighting), int32(Piece->bAffectDynamicIndirectLighting), Piece->LDMaxDrawDistance,
        Piece->BodyInstance.GetSimplePhysicalMaterial() ? *Piece->BodyInstance.GetSimplePhysicalMaterial()->GetPathName() : TEXT("-"),
        int32(Piece->LightingChannels.bChannel0), int32(Piece->LightingChannels.bChannel1), int32(Piece->LightingChannels.bChannel2),
        int32(Piece->bRenderCustomDepth), int32(Piece->Mobility), int32(Piece->IsVisible()), Piece->GetCustomPrimitiveData().Data.Num(),
        Of.GetVertexInstanceUVs().GetNumChannels(), Body ? int32(Body->CollisionTraceFlag) : -1, *Told(Mesh->GetNaniteSettings()), *Told(Build));
#else
    return FString();
#endif
}

FString UKerbsideJoinLibrary::Describe(const TArray<UStaticMeshComponent*>& Pieces)
{
#if WITH_EDITOR
    TMap<FString, TPair<int32, double>> Worn;
    FBox Box(ForceInit);
    int32 Met = 0, Drawn = 0;
    for (const UStaticMeshComponent* Piece : Pieces)
    {
        UStaticMesh* Mesh = Piece ? Piece->GetStaticMesh() : nullptr;
        const FMeshDescription* From = Mesh ? Mesh->GetMeshDescription(0) : nullptr;
        if (!From) return FString();
        const TVertexAttributesConstRef<FVector3f> Points = FStaticMeshConstAttributes(*From).GetVertexPositions();
        for (const FPolygonGroupID Part : From->PolygonGroups().GetElementIDs())
        {
            const UMaterialInterface* Material = Piece->GetMaterial(SlotOf(Mesh, *From, Part));
            TPair<int32, double>& Of = Worn.FindOrAdd(Material ? Material->GetPathName() : TEXT("none"), {0, 0.0});
            for (const FTriangleID Triangle : From->GetPolygonGroupTriangles(Part))
            {
                const TArrayView<const FVertexID> At = From->GetTriangleVertices(Triangle);
                const FVector A(Points[At[0]]), B(Points[At[1]]), C(Points[At[2]]);
                Box += A; Box += B; Box += C;
                Of.Key += 1;
                Of.Value += .5 * FVector::CrossProduct(B - A, C - A).Size();
            }
        }
        Drawn += Mesh->GetNumNaniteTriangles();
        if (Piece->GetCollisionEnabled() != ECollisionEnabled::NoCollision) Met += Mesh->GetNumTriangles(0);
    }
    Worn.KeySort(TLess<FString>());
    FString Out;
    for (const TPair<FString, TPair<int32, double>>& Of : Worn) Out += FString::Printf(TEXT("%s\"%s\":[%d,%.1f]"), Out.IsEmpty() ? TEXT("") : TEXT(","), *Of.Key, Of.Value.Key, Of.Value.Value);
    return FString::Printf(TEXT("{\"materials\":{%s},\"box\":[%.3f,%.3f,%.3f,%.3f,%.3f,%.3f],\"met\":%d,\"drawn\":%d}"), *Out,
        Box.Min.X, Box.Min.Y, Box.Min.Z, Box.Max.X, Box.Max.Y, Box.Max.Z, Met, Drawn);
#else
    return FString();
#endif
}

UStaticMesh* UKerbsideJoinLibrary::Join(const TArray<UStaticMeshComponent*>& Pieces, const FString& PackageName)
{
#if WITH_EDITOR
    if (Pieces.Num() < 2 || PackageName.IsEmpty() || FindPackage(nullptr, *PackageName)) return nullptr;
    const FString Same = Settings(Pieces[0]);
    TArray<const FMeshDescription*> From;
    TMap<const FMeshDescription*, const UStaticMeshComponent*> PieceOf;
    for (UStaticMeshComponent* Piece : Pieces)
    {
        if (Same.IsEmpty() || Settings(Piece) != Same) return nullptr;
        const FMeshDescription* One = Piece->GetStaticMesh()->GetMeshDescription(0);
        // (The same model standing twice would be the same corners twice: in one frame that is one on the other.)
        if (PieceOf.Contains(One)) return nullptr;
        From.Add(One);
        PieceOf.Add(One, Piece);
    }

    TArray<FStaticMaterial> Slots;
    TArray<FMeshSectionInfo> Infos;
    TMap<const UMaterialInterface*, FPolygonGroupID> Groups;
    FMeshDescription Joined;
    FStaticMeshAttributes(Joined).Register();
    FStaticMeshOperations::FAppendSettings How;
    for (bool& bChannel : How.bMergeUVChannels) bChannel = true;
    How.PolygonGroupsDelegate = FAppendPolygonGroupsDelegate::CreateLambda([&](const FMeshDescription& Source, FMeshDescription& Target, PolygonGroupMap& Remap)
    {
        const UStaticMeshComponent* Piece = PieceOf.FindChecked(&Source);
        const UStaticMesh* Mesh = Piece->GetStaticMesh();
        for (const FPolygonGroupID Part : Source.PolygonGroups().GetElementIDs())
        {
            const int32 Slot = SlotOf(Mesh, Source, Part);
            UMaterialInterface* Material = Piece->GetMaterial(Slot);
            const FPolygonGroupID* Known = Groups.Find(Material);
            if (!Known)
            {
                FStaticMaterial Made = Mesh->GetStaticMaterials()[Slot];
                const FString Base = Made.MaterialSlotName.ToString();
                FString Name = Base;
                for (int32 N = 2; Slots.ContainsByPredicate([&Name](const FStaticMaterial& S) { return S.MaterialSlotName == *Name; }); ++N) Name = FString::Printf(TEXT("%s_j%d"), *Base, N);
                Made.MaterialInterface = Material;
                Made.MaterialSlotName = Made.ImportedMaterialSlotName = *Name;
                const FPolygonGroupID Group = Target.CreatePolygonGroup();
                FStaticMeshAttributes(Target).GetPolygonGroupMaterialSlotNames()[Group] = *Name;
                Slots.Add(Made);
                Infos.Add(Mesh->GetSectionInfoMap().Get(0, Slot));
                Known = &Groups.Add(Material, Group);
            }
            Remap.Add(Part, *Known);
        }
    });
    FStaticMeshOperations::AppendMeshDescriptions(From, Joined, How);
    if (Slots.Num() > MostMaterials) return nullptr;

    // (A copy of the first piece's model: whatever else is set on it stays set.)
    UPackage* Package = CreatePackage(*PackageName);
    UStaticMesh* Mesh = Cast<UStaticMesh>(StaticDuplicateObject(Pieces[0]->GetStaticMesh(), Package, *FPackageName::GetShortName(PackageName), RF_Public | RF_Standalone));
    if (!Mesh) return nullptr;
    Mesh->SetAssetImportData(nullptr);
    Mesh->SetStaticMaterials(Slots);
    Mesh->GetSectionInfoMap().Clear();
    Mesh->GetOriginalSectionInfoMap().Clear();
    for (int32 I = 0; I < Slots.Num(); ++I)
    {
        FMeshSectionInfo Info = Infos[I];
        Info.MaterialIndex = I;
        Mesh->GetSectionInfoMap().Set(0, I, Info);
        Mesh->GetOriginalSectionInfoMap().Set(0, I, Info);
    }
    Mesh->GetSourceModel(0).BuildSettings.DistanceFieldResolutionScale = 0.f;
    Mesh->bGenerateMeshDistanceField = false;
    Mesh->CreateMeshDescription(0, MoveTemp(Joined));
    Mesh->CommitMeshDescription(0);
    Mesh->Build(true);
    TArray<UStaticMesh*> Pending = { Mesh };
    FStaticMeshCompilingManager::Get().FinishCompilation(Pending);
    Package->MarkPackageDirty();
    return Mesh;
#else
    return nullptr;
#endif
}
