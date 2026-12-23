#include "KerbsideStreetLines.h"

#include "Components/SplineComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "Materials/MaterialInterface.h"
#if WITH_EDITOR
#include "AssetRegistry/AssetRegistryModule.h"
#include "MeshDescription.h"
#include "Misc/PackageName.h"
#include "StaticMeshAttributes.h"
#include "UObject/Package.h"
#endif

namespace
{
    /** A bend is rounded over this much of the line either side of it, and a straight stays one. */
    constexpr double BendCm = 300.0;
    /** A ribbon's pieces: never longer than this, shorter where it turns. */
    constexpr double PieceCm = 400.0;
    constexpr double StepCm = 40.0;
    const double TurnCos = FMath::Cos(FMath::DegreesToRadians(0.6));
}

AKerbsideStreetLines::AKerbsideStreetLines()
{
    PrimaryActorTick.bCanEverTick = false;
    Paint = CreateDefaultSubobject<UStaticMeshComponent>(TEXT("Paint"));
    SetRootComponent(Paint);
    Paint->SetMobility(EComponentMobility::Static);
    Paint->SetCollisionEnabled(ECollisionEnabled::NoCollision);
    Paint->SetCastShadow(false);
    Paint->SetCanEverAffectNavigation(false);
    Paint->bAffectDistanceFieldLighting = false;
    Paint->bAffectDynamicIndirectLighting = false;
}

void AKerbsideStreetLines::AddLine(const TArray<FVector>& Points, const TArray<int32>& Gaps, float WidthCm, FLinearColor Colour)
{
    if (Points.Num() < 2 || WidthCm <= 0.f) return;
    FKerbsideStreetLine& Line = Lines.AddDefaulted_GetRef();
    const FVector Origin = GetActorLocation();
    Line.Points.Reserve(Points.Num());
    for (const FVector& Point : Points) Line.Points.Add(Point - Origin);
    Line.Gaps = Gaps;
    Line.WidthCm = WidthCm;
    Line.Colour = Colour;
}

void AKerbsideStreetLines::LaySpline(const FKerbsideStreetLine& Line, USplineComponent& Spline, TArray<int32>* PointAt)
{
    // Points either side of each bend hold the straights straight: a curve through the ends of a
    // long straight and a bend would lean the whole of it.
    TArray<FVector> Laid;
    TArray<int32> At;
    for (int32 i = 0; i < Line.Points.Num(); ++i)
    {
        const FVector& Here = Line.Points[i];
        if (i > 0)
        {
            const FVector& Before = Line.Points[i - 1];
            const double Length = FVector::Dist(Before, Here);
            if (Length > BendCm * 2.5)
            {
                const FVector Ahead = (Here - Before) / Length;
                Laid.Add(Before + Ahead * BendCm);
                Laid.Add(Here - Ahead * BendCm);
            }
        }
        At.Add(Laid.Add(Here));
    }
    Spline.SetClosedLoop(false, false);
    Spline.SetSplinePoints(Laid, ESplineCoordinateSpace::Local, false);
    for (int32 i = 0; i < Laid.Num(); ++i)
    {
        const FVector In = i > 0 ? Laid[i] - Laid[i - 1] : Laid[1] - Laid[0];
        const FVector Out = i + 1 < Laid.Num() ? Laid[i + 1] - Laid[i] : In;
        // A corner (a gore's nose) stays one: only a line's own bends are rounded.
        const FVector InDir = In.GetSafeNormal(), OutDir = Out.GetSafeNormal();
        const bool bCorner = (InDir | OutDir) < 0.82;
        const FVector Ahead = (InDir + OutDir).GetSafeNormal();
        Spline.SetTangentsAtSplinePoint(i, (bCorner ? InDir : Ahead) * In.Size(), (bCorner ? OutDir : Ahead) * Out.Size(),
            ESplineCoordinateSpace::Local, false);
    }
    Spline.UpdateSpline();
    if (PointAt) *PointAt = MoveTemp(At);
}

TArray<FVector2D> AKerbsideStreetLines::SplitStrokes(const FKerbsideStreetLine& Line, const USplineComponent& Spline, const TArray<int32>& PointAt)
{
    TArray<FVector2D> Strokes;
    TArray<int32> Splits = Line.Gaps;
    Splits.Sort();
    int32 From = 0;
    auto Take = [&](int32 To)
    {
        if (To <= From || !PointAt.IsValidIndex(To)) return;
        const double A = Spline.GetDistanceAlongSplineAtSplinePoint(PointAt[From]);
        const double B = Spline.GetDistanceAlongSplineAtSplinePoint(PointAt[To]);
        if (B - A > 1.0) Strokes.Emplace(A, B);
    };
    for (const int32 Split : Splits)
    {
        Take(Split);
        From = Split + 1;
    }
    Take(Line.Points.Num() - 1);
    return Strokes;
}

void AKerbsideStreetLines::ShowSplines()
{
#if WITH_EDITOR
    Modify();
    TArray<USplineComponent*> Shown;
    GetComponents(Shown);
    for (USplineComponent* Spline : Shown) Spline->DestroyComponent();
    for (const FKerbsideStreetLine& Line : Lines)
    {
        USplineComponent* Spline = NewObject<USplineComponent>(this, NAME_None, RF_Transactional | RF_Transient);
        Spline->SetupAttachment(Paint);
        LaySpline(Line, *Spline);
        AddInstanceComponent(Spline);
        Spline->RegisterComponent();
    }
#endif
}

void AKerbsideStreetLines::Bake()
{
#if WITH_EDITOR
    const UStaticMesh* Mesh = Paint->GetStaticMesh();
    if (Mesh) BakeTo(Mesh->GetPackage()->GetName(), Paint->GetMaterial(0));
#endif
}

int32 AKerbsideStreetLines::BakeTo(const FString& PackagePath, UMaterialInterface* Material)
{
#if WITH_EDITOR
    FMeshDescription Description;
    FStaticMeshAttributes Attributes(Description);
    Attributes.Register();
    TVertexAttributesRef<FVector3f> Positions = Attributes.GetVertexPositions();
    TVertexInstanceAttributesRef<FVector3f> Normals = Attributes.GetVertexInstanceNormals();
    TVertexInstanceAttributesRef<FVector3f> Tangents = Attributes.GetVertexInstanceTangents();
    TVertexInstanceAttributesRef<float> Signs = Attributes.GetVertexInstanceBinormalSigns();
    TVertexInstanceAttributesRef<FVector2f> UVs = Attributes.GetVertexInstanceUVs();
    TVertexInstanceAttributesRef<FVector4f> Colours = Attributes.GetVertexInstanceColors();
    UVs.SetNumChannels(1);
    const FName Slot(TEXT("marking"));
    const FPolygonGroupID Group = Description.CreatePolygonGroup();
    Attributes.GetPolygonGroupMaterialSlotNames()[Group] = Slot;

    int32 Triangles = 0;
    // Lines moved by hand (ShowSplines) are laid where they were left.
    TArray<USplineComponent*> Shown;
    GetComponents(Shown);
    const bool bMoved = Shown.Num() == Lines.Num();
    USplineComponent* Scratch = NewObject<USplineComponent>(GetTransientPackage());
    for (int32 LineIndex = 0; LineIndex < Lines.Num(); ++LineIndex)
    {
        const FKerbsideStreetLine& Line = Lines[LineIndex];
        if (Line.Points.Num() < 2) continue;
        TArray<int32> PointAt;
        LaySpline(Line, *Scratch, &PointAt);
        const USplineComponent* Spline = bMoved && Shown[LineIndex]->GetNumberOfSplinePoints() == Scratch->GetNumberOfSplinePoints() ? Shown[LineIndex] : Scratch;
        for (const FVector2D& Stroke : SplitStrokes(Line, *Spline, PointAt))
        {
            FVertexInstanceID Last[2];
            bool bStarted = false;
            FVector LastDirection = FVector::ZeroVector;
            double LastAt = Stroke.X;
            const int32 Steps = FMath::Max(1, FMath::CeilToInt((Stroke.Y - Stroke.X) / StepCm));
            for (int32 Step = 0; Step <= Steps; ++Step)
            {
                const double Along = FMath::Lerp(Stroke.X, Stroke.Y, double(Step) / Steps);
                // Read a little inside the stroke's ends, where a split's own turn is not its line's.
                const double Read = FMath::Clamp(Along, Stroke.X + 0.5, Stroke.Y - 0.5);
                const FVector Direction = Spline->GetDirectionAtDistanceAlongSpline(Read, ESplineCoordinateSpace::Local).GetSafeNormal2D();
                const bool bTurned = (Direction | LastDirection) < TurnCos;
                if (Step > 0 && Step < Steps && !bTurned && Along - LastAt < PieceCm) continue;
                const FVector Place = Spline->GetLocationAtDistanceAlongSpline(Along, ESplineCoordinateSpace::Local);
                const FVector Right(-Direction.Y, Direction.X, 0.0);
                FVertexInstanceID Now[2];
                for (int32 Side = 0; Side < 2; ++Side)
                {
                    const FVertexID Vertex = Description.CreateVertex();
                    Positions[Vertex] = FVector3f(Place + Right * (Side ? 0.5 : -0.5) * Line.WidthCm);
                    Now[Side] = Description.CreateVertexInstance(Vertex);
                    Normals[Now[Side]] = FVector3f::ZAxisVector;
                    Tangents[Now[Side]] = FVector3f(Direction);
                    Signs[Now[Side]] = 1.f;
                    UVs.Set(Now[Side], 0, FVector2f(float((Along - Stroke.X) / 100.0), float(Side)));
                    Colours[Now[Side]] = FVector4f(Line.Colour.R, Line.Colour.G, Line.Colour.B, 1.f);
                }
                if (bStarted)
                {
                    Description.CreateTriangle(Group, {Last[0], Last[1], Now[0]});
                    Description.CreateTriangle(Group, {Last[1], Now[1], Now[0]});
                    Triangles += 2;
                }
                Last[0] = Now[0];
                Last[1] = Now[1];
                bStarted = true;
                LastDirection = Direction;
                LastAt = Along;
            }
        }
    }
    if (!Triangles) return 0;

    UPackage* Package = CreatePackage(*PackagePath);
    Package->FullyLoad();
    const FString Name = FPackageName::GetLongPackageAssetName(PackagePath);
    UStaticMesh* Mesh = FindObject<UStaticMesh>(Package, *Name);
    const bool bNew = !Mesh;
    if (bNew) Mesh = NewObject<UStaticMesh>(Package, *Name, RF_Public | RF_Standalone);
    Mesh->PreEditChange(nullptr);
    Mesh->GetStaticMaterials().Reset();
    Mesh->GetStaticMaterials().Add(FStaticMaterial(Material, Slot, Slot));
    Mesh->SetNumSourceModels(1);
    FMeshBuildSettings& Settings = Mesh->GetSourceModel(0).BuildSettings;
    Settings.bRecomputeNormals = false;
    Settings.bRecomputeTangents = false;
    Settings.bGenerateLightmapUVs = false;
    Settings.bUseFullPrecisionUVs = true;
    Mesh->bGenerateMeshDistanceField = false;
    Mesh->CreateMeshDescription(0, MoveTemp(Description));
    Mesh->CommitMeshDescription(0);
    Mesh->Build(true);
    Mesh->PostEditChange();
    Package->MarkPackageDirty();
    if (bNew) FAssetRegistryModule::AssetCreated(Mesh);
    Paint->SetStaticMesh(Mesh);
    if (Material) Paint->SetMaterial(0, Material);
    MarkPackageDirty();
    return Triangles;
#else
    return 0;
#endif
}
