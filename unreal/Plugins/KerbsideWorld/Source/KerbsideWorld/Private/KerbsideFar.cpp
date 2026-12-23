#include "KerbsideFar.h"

#include "Components/InstancedStaticMeshComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "Engine/Texture2D.h"
#include "MaterialShared.h"
#include "Materials/MaterialInterface.h"
#include "PhysicsEngine/BodySetup.h"
#if WITH_EDITOR
#include "ImageCore.h"
#include "MeshDescription.h"
#include "StaticMeshAttributes.h"
#endif

const TCHAR* UKerbsideFarBuilder::MaterialPath = TEXT("/Game/KerbsideRuntime/HLOD/M_KerbsideFar.M_KerbsideFar");
const FLinearColor UKerbsideFarBuilder::Pane(.028f, .036f, .044f, 0.f);

UKerbsideFarBuilder::UKerbsideFarBuilder(const FObjectInitializer& Initializer)
    : Super(Initializer)
{
}

bool UKerbsideFarBuilder::TooFine(const FString& Surface)
{
    return Surface.StartsWith(TEXT("window_frame")) || Surface.StartsWith(TEXT("detail"));
}

float UKerbsideFarBuilder::TrimFor(const FBox& Bounds, double SurfaceCm2)
{
    // (As the Nanite builder reads it: hundredths of the side of a square of the mesh's surface.)
    const FVector Size = Bounds.GetSize();
    const double Box = 2.0 * (Size.X * Size.Y + Size.Y * Size.Z + Size.Z * Size.X);
    const double Side = FMath::Sqrt(FMath::Max(1.0, FMath::Min(2.0 * SurfaceCm2, Box)));
    return float(FinestCm / (.01 * Side));
}

#if WITH_EDITOR
namespace
{
/** A picture's mean colour, as light; its alpha, how much of it is there. */
FLinearColor MeanOf(UTexture* Texture)
{
    static TMap<TWeakObjectPtr<UTexture>, FLinearColor> Known;
    if (!Texture) return FLinearColor::White;
    if (const FLinearColor* Found = Known.Find(Texture)) return *Found;
    FLinearColor Mean = FLinearColor::White;
    FImage Picture;
    if (Texture->Source.IsValid() && Texture->Source.GetMipImage(Picture, 0)) Mean = FImageCore::ComputeImageLinearAverage(Picture);
    Known.Add(Texture, Mean);
    return Mean;
}

/** What a surface's drawn colour is its corners' colour times of; false: not one of the city's skins. */
bool MeanOf(UMaterialInterface* Material, FLinearColor& Out)
{
    FLinearColor Tint;
    if (!Material || !Material->GetVectorParameterValue(FHashedMaterialParameterInfo(TEXT("Tint")), Tint)) return false;
    UTexture* Picture = nullptr;
    Material->GetTextureParameterValue(FHashedMaterialParameterInfo(TEXT("Picture")), Picture);
    Out = Tint * MeanOf(Picture);
    return true;
}
}

TArray<UActorComponent*> UKerbsideFarBuilder::Build(const FHLODBuildContext& Context, const TArray<UActorComponent*>& Sources) const
{
    FMeshDescription Far;
    FStaticMeshAttributes To(Far);
    To.Register();
    TVertexAttributesRef<FVector3f> ToPoints = To.GetVertexPositions();
    TVertexInstanceAttributesRef<FVector3f> ToNormals = To.GetVertexInstanceNormals();
    TVertexInstanceAttributesRef<FVector4f> ToColours = To.GetVertexInstanceColors();
    TVertexInstanceAttributesRef<FVector2f> ToUVs = To.GetVertexInstanceUVs();
    constexpr int32 Channels = 2;
    ToUVs.SetNumChannels(Channels);

    UMaterialInterface* Own = KeepsMaterials() ? nullptr : LoadObject<UMaterialInterface>(nullptr, MaterialPath);
    TMap<UMaterialInterface*, FPolygonGroupID> Groups;
    TArray<UMaterialInterface*> Worn;
    const auto GroupOf = [&](UMaterialInterface* Material)
    {
        if (const FPolygonGroupID* Found = Groups.Find(Material)) return *Found;
        const FPolygonGroupID Group = Far.CreatePolygonGroup();
        To.GetPolygonGroupMaterialSlotNames()[Group] = *FString::Printf(TEXT("Far%d"), Worn.Num());
        Worn.Add(Material);
        Groups.Add(Material, Group);
        return Group;
    };

    const FVector Middle = Context.WorldPosition;
    FBox Bounds(ForceInit);
    double Surface = 0.0;
    for (UStaticMeshComponent* Component : FilterComponents<UStaticMeshComponent>(Sources))
    {
        UStaticMesh* Mesh = Component->GetStaticMesh();
        // (Copies of a model have a stand-in of their own kind: the trees' layer.)
        if (!Mesh || Component->IsA<UInstancedStaticMeshComponent>()) continue;
        const FMeshDescription* From = Mesh->GetMeshDescription(0);
        if (!From) continue;
        const FStaticMeshConstAttributes Of(*From);
        const TVertexAttributesConstRef<FVector3f> Points = Of.GetVertexPositions();
        const TVertexInstanceAttributesConstRef<FVector3f> Normals = Of.GetVertexInstanceNormals();
        const TVertexInstanceAttributesConstRef<FVector4f> Colours = Of.GetVertexInstanceColors();
        const TVertexInstanceAttributesConstRef<FVector2f> UVs = Of.GetVertexInstanceUVs();
        const TPolygonGroupAttributesConstRef<FName> Slots = Of.GetPolygonGroupMaterialSlotNames();
        const FTransform Place = Component->GetComponentTransform();
        const bool bFlipped = Place.GetDeterminant() < 0.0;
        TMap<FVertexID, FVertexID> Moved;
        for (const FPolygonGroupID Part : From->PolygonGroups().GetElementIDs())
        {
            if (!From->GetNumPolygonGroupPolygons(Part)) continue;
            int32 Slot = Mesh->GetStaticMaterials().IndexOfByPredicate([&](const FStaticMaterial& S) { return S.ImportedMaterialSlotName == Slots[Part]; });
            if (Slot == INDEX_NONE) Slot = FMath::Min(Part.GetValue(), Mesh->GetStaticMaterials().Num() - 1);
            if (Slot < 0 || TooFine(Mesh->GetStaticMaterials()[Slot].MaterialSlotName.ToString())) continue;
            UMaterialInterface* Material = Component->GetMaterial(Slot);
            const bool bGlass = Material && IsTranslucentBlendMode(Material->GetBlendMode());
            FLinearColor Mean = FLinearColor::White;
            const bool bOwn = Own && (bGlass || MeanOf(Material, Mean));
            // (The ground's few see-through parts are paint and stains: near by only.)
            if (bGlass && !bOwn) continue;
            const FPolygonGroupID Group = GroupOf(bOwn ? Own : Material);
            for (const FTriangleID Triangle : From->GetPolygonGroupTriangles(Part))
            {
                const TArrayView<const FVertexInstanceID> Corners = From->GetTriangleVertexInstances(Triangle);
                FVertexInstanceID New[3];
                FVertexID At[3];
                FVector Where[3];
                for (int32 I = 0; I < 3; ++I)
                {
                    const FVertexInstanceID Corner = Corners[bFlipped ? 2 - I : I];
                    const FVertexID Vertex = From->GetVertexInstanceVertex(Corner);
                    Where[I] = Place.TransformPosition(FVector(Points[Vertex])) - Middle;
                    if (const FVertexID* Found = Moved.Find(Vertex)) At[I] = *Found;
                    else
                    {
                        At[I] = Far.CreateVertex();
                        ToPoints[At[I]] = FVector3f(Where[I]);
                        Moved.Add(Vertex, At[I]);
                        Bounds += Where[I];
                    }
                    New[I] = Far.CreateVertexInstance(At[I]);
                    ToNormals[New[I]] = FVector3f(Place.TransformVectorNoScale(FVector(Normals[Corner])));
                    FVector4f Colour = Colours[Corner];
                    if (bOwn && bGlass) Colour = FVector4f(Pane);
                    else if (bOwn)
                    {
                        // (The mesh build keeps a corner's colour through the screen's curve, and the skin's
                        // picture and paint are multiplied into what is kept.)
                        const FLinearColor Kept = FLinearColor(FLinearColor(Colour).ToFColor(true).ReinterpretAsLinear()) * Mean;
                        const FLinearColor Said = FLinearColor::FromSRGBColor(Kept.ToFColor(false));
                        Colour = FVector4f(Said.R, Said.G, Said.B, 1.f);
                    }
                    ToColours[New[I]] = Colour;
                    for (int32 C = 0; C < Channels; ++C) ToUVs.Set(New[I], C, C < UVs.GetNumChannels() ? UVs.Get(Corner, C) : FVector2f::ZeroVector);
                }
                if (At[0] == At[1] || At[1] == At[2] || At[2] == At[0]) continue;
                Surface += .5 * FVector::CrossProduct(Where[1] - Where[0], Where[2] - Where[0]).Size();
                Far.CreateTriangle(Group, New);
            }
        }
    }
    if (!Far.Triangles().Num()) return {};
    const int32 Before = Far.Triangles().Num();

    UStaticMesh* Mesh = NewObject<UStaticMesh>(Context.AssetsOuter, *Context.AssetsBaseName, Context.AssetsObjectFlags);
    for (int32 I = 0; I < Worn.Num(); ++I)
    {
        const FName Name(*FString::Printf(TEXT("Far%d"), I));
        Mesh->GetStaticMaterials().Add(FStaticMaterial(Worn[I], Name, Name));
    }
    Mesh->SetNumSourceModels(1);
    FMeshBuildSettings& Settings = Mesh->GetSourceModel(0).BuildSettings;
    Settings.bRecomputeNormals = false;
    Settings.bRecomputeTangents = true;
    Settings.bGenerateLightmapUVs = false;
    Settings.bUseFullPrecisionUVs = false;
    Settings.DistanceFieldResolutionScale = 0.f;
    Mesh->bGenerateMeshDistanceField = false;
    FMeshNaniteSettings Nanite = Mesh->GetNaniteSettings();
    Nanite.bEnabled = true;
    Nanite.TrimRelativeError = TrimFor(Bounds, Surface);
    Nanite.GenerateFallback = ENaniteGenerateFallback::Enabled;
    Nanite.FallbackTarget = ENaniteFallbackTarget::PercentTriangles;
    Nanite.FallbackPercentTriangles = .02f;
    Mesh->SetNaniteSettings(Nanite);
    Mesh->MarkAsNotHavingNavigationData();
    Mesh->CreateMeshDescription(0, MoveTemp(Far));
    Mesh->CommitMeshDescription(0);
    Mesh->Build(true);
    if (!Mesh->GetBodySetup()) Mesh->CreateBodySetup();
    if (UBodySetup* Body = Mesh->GetBodySetup())
    {
        Body->bNeverNeedsCookedCollisionData = true;
        Body->DefaultInstance.SetCollisionProfileName(TEXT("NoCollision"));
        Body->InvalidatePhysicsData();
    }
    UE_LOG(LogHLODBuilder, Display, TEXT("Kerbside far: %s, %d triangles of %d, %d materials, detail under %.0f cm left out"),
        *Context.AssetsBaseName, Mesh->GetNumNaniteTriangles(), Before, Worn.Num(), FinestCm);

    UStaticMeshComponent* Component = NewObject<UStaticMeshComponent>();
    Component->SetStaticMesh(Mesh);
    Component->SetWorldLocation(Middle);
    Component->SetCollisionProfileName(TEXT("NoCollision"));
    return { Component };
}
#endif
