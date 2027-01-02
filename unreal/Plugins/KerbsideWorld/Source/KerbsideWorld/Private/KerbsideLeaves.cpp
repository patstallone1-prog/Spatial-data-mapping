#include "KerbsideLeaves.h"

#include "KerbsideGrove.h"

#include "Components/InstancedStaticMeshComponent.h"
#include "Components/SceneComponent.h"
#include "Engine/CollisionProfile.h"
#include "Engine/StaticMesh.h"

#if WITH_EDITOR
#include "Algo/Reverse.h"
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

#if WITH_EDITOR
namespace
{
    /** A corner of what is left of a triangle: where, and how much of each of the triangle's own corners is in it. */
    struct FCutCorner { FVector Place; FVector Share; };
    using FCutPiece = TArray<FCutCorner, TInlineAllocator<8>>;

    double AreaOf(const FCutPiece& Piece)
    {
        double Twice = 0;
        for (int32 i = 1; i + 1 < Piece.Num(); ++i)
        {
            const FVector A = Piece[i].Place - Piece[0].Place, B = Piece[i + 1].Place - Piece[0].Place;
            Twice += A.X * B.Y - A.Y * B.X;
        }
        return FMath::Abs(Twice) / 2;
    }

    /** A piece parted by the line A-B: what lies left of it, and what lies right. */
    void Part(const FCutPiece& Piece, const FVector2D& A, const FVector2D& B, FCutPiece& Left, FCutPiece& Right)
    {
        const FVector2D Along = (B - A).GetSafeNormal();
        const auto Side = [&](const FCutCorner& C) { return Along.X * (C.Place.Y - A.Y) - Along.Y * (C.Place.X - A.X); };
        for (int32 i = 0; i < Piece.Num(); ++i)
        {
            const FCutCorner &P = Piece[i], &Q = Piece[(i + 1) % Piece.Num()];
            const double S = Side(P), T = Side(Q);
            if (S >= 0) Left.Add(P);
            if (S <= 0) Right.Add(P);
            if ((S > 0 && T < 0) || (S < 0 && T > 0))
            {
                // (From the same end whichever triangle asks, so that two neighbors get the very same corner.)
                const bool bFrom = P.Place.X != Q.Place.X ? P.Place.X < Q.Place.X : P.Place.Y < Q.Place.Y;
                const double F = bFrom ? S / (S - T) : T / (T - S);
                const FCutCorner &From = bFrom ? P : Q, &To = bFrom ? Q : P;
                const FCutCorner At{FMath::Lerp(From.Place, To.Place, F), FMath::Lerp(From.Share, To.Share, F)};
                Left.Add(At);
                Right.Add(At);
            }
        }
    }
}
#endif

int32 UKerbsideMends::CutWithin(UStaticMesh* Mesh, const TArray<FVector2D>& Corners, const TArray<int32>& Counts, const TArray<FVector2D>& Heights, bool bLook)
{
#if WITH_EDITOR
    FMeshDescription* Shape = Mesh ? Mesh->GetMeshDescription(0) : nullptr;
    if (!Shape || Counts.Num() != Heights.Num()) return -1;
    struct FOutline { TArray<FVector2D> Round; FBox2D Box; FVector2D Height; };
    TArray<FOutline> Outlines;
    int32 Next = 0;
    for (int32 i = 0; i < Counts.Num(); ++i)
    {
        if (Counts[i] < 3 || Next + Counts[i] > Corners.Num()) return -1;
        FOutline& Of = Outlines.AddDefaulted_GetRef();
        Of.Round.Append(&Corners[Next], Counts[i]);
        Next += Counts[i];
        double Twice = 0;
        for (int32 k = 0; k < Of.Round.Num(); ++k) Twice += FVector2D::CrossProduct(Of.Round[k], Of.Round[(k + 1) % Of.Round.Num()]);
        if (Twice < 0) Algo::Reverse(Of.Round);                     // (the inside is left of every side)
        Of.Box = FBox2D(Of.Round);
        Of.Height = Heights[i];
    }
    FStaticMeshAttributes Attributes(*Shape);
    TVertexAttributesRef<FVector3f> Places = Attributes.GetVertexPositions();
    struct FLeft { FTriangleID Triangle; TArray<FCutPiece> Pieces; };
    TArray<FLeft> Changed;
    TSet<int32> Met;
    constexpr double Least = .05;                                    // (cm2: less is a sliver nobody sees)
    for (const FTriangleID Triangle : Shape->Triangles().GetElementIDs())
    {
        const TArrayView<const FVertexID> Ends = Shape->GetTriangleVertices(Triangle);
        FCutPiece Whole;
        FBox Box(ForceInit);
        for (int32 k = 0; k < 3; ++k)
        {
            const FVector Place(Places[Ends[k]]);
            Whole.Add({Place, FVector(k == 0, k == 1, k == 2)});
            Box += Place;
        }
        TArray<FCutPiece> Pieces = {Whole};
        bool bCut = false;
        for (int32 i = 0; i < Outlines.Num(); ++i)
        {
            const FOutline& Of = Outlines[i];
            if (Box.Min.X > Of.Box.Max.X || Box.Max.X < Of.Box.Min.X || Box.Min.Y > Of.Box.Max.Y || Box.Max.Y < Of.Box.Min.Y || Box.Max.Z < Of.Height.X || Box.Min.Z > Of.Height.Y) continue;
            TArray<FCutPiece> Kept;
            for (const FCutPiece& Piece : Pieces)
            {
                TArray<FCutPiece> Outside;
                FCutPiece Rest = Piece;
                for (int32 k = 0; k < Of.Round.Num() && Rest.Num() >= 3; ++k)
                {
                    FCutPiece In, Out;
                    Part(Rest, Of.Round[k], Of.Round[(k + 1) % Of.Round.Num()], In, Out);
                    if (Out.Num() >= 3 && AreaOf(Out) > 1e-4) Outside.Add(Out);
                    Rest = In;
                }
                if (Rest.Num() < 3 || AreaOf(Rest) < Least) { Kept.Add(Piece); continue; }      // (only touched: left whole)
                Kept.Append(Outside);
                Met.Add(i);
                bCut = true;
            }
            Pieces = MoveTemp(Kept);
        }
        if (bCut) Changed.Add({Triangle, MoveTemp(Pieces)});
    }
    if (bLook || Changed.IsEmpty()) return Met.Num();

    TVertexInstanceAttributesRef<FVector3f> Normals = Attributes.GetVertexInstanceNormals(), Tangents = Attributes.GetVertexInstanceTangents();
    TVertexInstanceAttributesRef<float> Signs = Attributes.GetVertexInstanceBinormalSigns();
    TVertexInstanceAttributesRef<FVector4f> Colors = Attributes.GetVertexInstanceColors();
    TVertexInstanceAttributesRef<FVector2f> UVs = Attributes.GetVertexInstanceUVs();
    TMap<FIntVector, FVertexID> Made;                                // (one corner for all that meet there)
    TArray<FTriangleID> Gone;
    for (const FLeft& Of : Changed)
    {
        const TArrayView<const FVertexInstanceID> Had = Shape->GetTriangleVertexInstances(Of.Triangle);
        const FVertexInstanceID Old[3] = {Had[0], Had[1], Had[2]};
        const FPolygonGroupID Group = Shape->GetTrianglePolygonGroup(Of.Triangle);
        for (const FCutPiece& Piece : Of.Pieces)
        {
            TArray<FVertexInstanceID> Here;
            TArray<FVertexID> At;
            for (const FCutCorner& Corner : Piece)
            {
                FVertexID Vertex;
                int32 Own = INDEX_NONE;
                for (int32 k = 0; k < 3; ++k) if (Corner.Share[k] == 1.) Own = k;
                if (Own != INDEX_NONE) Vertex = Shape->GetVertexInstanceVertex(Old[Own]);
                else
                {
                    const FIntVector Key(FMath::RoundToInt32(Corner.Place.X * 50), FMath::RoundToInt32(Corner.Place.Y * 50), FMath::RoundToInt32(Corner.Place.Z * 50));
                    if (const FVertexID* Known = Made.Find(Key)) Vertex = *Known;
                    else { Vertex = Shape->CreateVertex(); Places[Vertex] = FVector3f(Corner.Place); Made.Add(Key, Vertex); }
                }
                if (At.Contains(Vertex)) continue;
                At.Add(Vertex);
                const FVertexInstanceID New = Shape->CreateVertexInstance(Vertex);
                const FVector3f W(Corner.Share);
                Normals[New] = (Normals[Old[0]] * W.X + Normals[Old[1]] * W.Y + Normals[Old[2]] * W.Z).GetSafeNormal();
                Tangents[New] = (Tangents[Old[0]] * W.X + Tangents[Old[1]] * W.Y + Tangents[Old[2]] * W.Z).GetSafeNormal();
                Signs[New] = Signs[Old[0]];
                Colors[New] = Colors[Old[0]] * W.X + Colors[Old[1]] * W.Y + Colors[Old[2]] * W.Z;
                for (int32 Channel = 0; Channel < UVs.GetNumChannels(); ++Channel)
                    UVs.Set(New, Channel, UVs.Get(Old[0], Channel) * W.X + UVs.Get(Old[1], Channel) * W.Y + UVs.Get(Old[2], Channel) * W.Z);
                Here.Add(New);
            }
            for (int32 k = 1; k + 1 < Here.Num(); ++k)
            {
                const FVertexInstanceID Three[3] = {Here[0], Here[k], Here[k + 1]};
                Shape->CreateTriangle(Group, Three);
            }
        }
        Gone.Add(Of.Triangle);
    }
    Shape->DeleteTriangles(Gone);
    FElementIDRemappings Remapped;
    Shape->Compact(Remapped);
    Settle(Mesh);
    return Met.Num();
#else
    return -1;
#endif
}

int32 UKerbsideMends::RestandTrees(AActor* Grove, const TArray<FVector>& At, const TArray<UStaticMesh*>& From, const TArray<FTransform>& To, const TArray<UStaticMesh*>& Into, const TArray<FString>& Forms, bool bLook)
{
#if WITH_EDITOR
    const int32 Asked = At.Num();
    if (!Grove || From.Num() != Asked || To.Num() != Asked || Into.Num() != Asked || Forms.Num() != Asked) return -1;
    AKerbsideGrove* Named = Cast<AKerbsideGrove>(Grove);
    struct FTree { FTransform Place; TArray<float> Data; FKerbsideTreeName Name; };
    struct FShape { UInstancedStaticMeshComponent* Trees = nullptr; UStaticMesh* Mesh = nullptr; UInstancedStaticMeshComponent* Like = nullptr; TArray<FTree> Rows; bool bChanged = false; };
    TArray<FShape> Shapes;
    TArray<UInstancedStaticMeshComponent*> Parts;
    if (Named) for (UInstancedStaticMeshComponent* Part : Named->Shapes) { if (Part) Parts.Add(Part); }
    else Grove->GetComponents(Parts);
    int32 Row = 0;
    for (UInstancedStaticMeshComponent* Part : Parts)
    {
        FShape& Shape = Shapes.AddDefaulted_GetRef();
        Shape.Trees = Shape.Like = Part;
        Shape.Mesh = Part->GetStaticMesh();
        const int32 Floats = Part->NumCustomDataFloats;
        for (int32 i = 0; i < Part->GetInstanceCount(); ++i, ++Row)
        {
            FTree& Tree = Shape.Rows.AddDefaulted_GetRef();
            Part->GetInstanceTransform(i, Tree.Place, true);
            if (Part->PerInstanceSMCustomData.Num() >= (i + 1) * Floats) Tree.Data.Append(Part->PerInstanceSMCustomData.GetData() + i * Floats, Floats);
            if (Named && Named->TreeNames.IsValidIndex(Row)) Tree.Name = Named->TreeNames[Row];
        }
    }
    if (Named && Named->TreeNames.Num() != Row) return -1;
    int32 Found = 0;
    for (int32 k = 0; k < Asked; ++k)
    {
        if (!From[k] || !Into[k]) return -1;
        int32 InShape = INDEX_NONE, InRow = INDEX_NONE;
        double Best = 3.0 * 3.0;
        for (int32 s = 0; s < Shapes.Num(); ++s)
        {
            if (Shapes[s].Mesh != From[k]) continue;
            for (int32 i = 0; i < Shapes[s].Rows.Num(); ++i)
                if (const double Far = FVector::DistSquaredXY(Shapes[s].Rows[i].Place.GetLocation(), At[k]); Far <= Best) { Best = Far; InShape = s; InRow = i; }
        }
        if (InShape == INDEX_NONE) continue;
        ++Found;
        if (bLook) continue;
        FTree Tree = Shapes[InShape].Rows[InRow];
        // (As high as it stood: the plan knows its foot only as well as the survey does.)
        Tree.Place = FTransform(To[k].GetRotation(), FVector(To[k].GetLocation().X, To[k].GetLocation().Y, Tree.Place.GetLocation().Z), To[k].GetScale3D());
        Shapes[InShape].bChanged = true;
        if (Into[k] == From[k]) { Shapes[InShape].Rows[InRow] = MoveTemp(Tree); continue; }
        if (int32 Comma; !Forms[k].IsEmpty() && Tree.Name.Quixel.FindLastChar(TEXT(','), Comma)) Tree.Name.Quixel = Tree.Name.Quixel.Left(Comma) + TEXT(", ") + Forms[k];
        UInstancedStaticMeshComponent* Like = Shapes[InShape].Like;
        Shapes[InShape].Rows.RemoveAt(InRow);
        int32 Other = Shapes.IndexOfByPredicate([&](const FShape& S) { return S.Mesh == Into[k]; });
        if (Other == INDEX_NONE) { Other = Shapes.AddDefaulted(); Shapes[Other].Mesh = Into[k]; Shapes[Other].Like = Like; }
        Shapes[Other].Rows.Add(MoveTemp(Tree));
        Shapes[Other].bChanged = true;
    }
    if (bLook || !Found) return Found;
    Grove->Modify();
    for (FShape& Shape : Shapes)
    {
        if (!Shape.bChanged) continue;
        if (!Shape.Trees)
        {
            Shape.Trees = NewObject<UInstancedStaticMeshComponent>(Grove, Shape.Like->GetClass(), MakeUniqueObjectName(Grove, Shape.Like->GetClass(), Shape.Mesh->GetFName()), RF_Transactional, Shape.Like);
            Shape.Trees->ClearInstances();
            Shape.Trees->SetStaticMesh(Shape.Mesh);
            Shape.Trees->EmptyOverrideMaterials();                    // (each shape wears its own bark and leaf)
            Shape.Trees->SetupAttachment(Grove->GetRootComponent());
            Grove->AddInstanceComponent(Shape.Trees);
            Shape.Trees->RegisterComponent();
            if (Named) Named->Shapes.Add(Shape.Trees);
        }
        Shape.Trees->Modify();
        Shape.Trees->ClearInstances();
        TArray<FTransform> Places;
        for (const FTree& Tree : Shape.Rows) Places.Add(Tree.Place);
        if (Places.Num()) Shape.Trees->AddInstances(Places, false, true);
        for (int32 i = 0; i < Shape.Rows.Num(); ++i)
            for (int32 f = 0; f < Shape.Rows[i].Data.Num() && f < Shape.Trees->NumCustomDataFloats; ++f) Shape.Trees->SetCustomDataValue(i, f, Shape.Rows[i].Data[f]);
        Shape.Trees->MarkRenderStateDirty();
    }
    if (Named)
    {
        Named->TreeNames.Reset();                                    // (the names are in the order of the shapes and their trees)
        for (const FShape& Shape : Shapes) for (const FTree& Tree : Shape.Rows) Named->TreeNames.Add(Tree.Name);
    }
    Grove->MarkPackageDirty();
    return Found;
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
