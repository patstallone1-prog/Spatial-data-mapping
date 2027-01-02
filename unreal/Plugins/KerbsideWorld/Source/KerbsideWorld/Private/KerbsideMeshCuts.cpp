#include "KerbsideMeshCuts.h"

#include "Engine/StaticMesh.h"
#if WITH_EDITOR
#include "MeshDescription.h"
#include "StaticMeshAttributes.h"
#endif

bool UKerbsideMeshCuts::Holds(const FVector& Middle, const FVector& Half, float Turn, const FVector& Point)
{
    const FVector In = FRotator(0.f, -Turn, 0.f).RotateVector(Point - Middle);
    return FMath::Abs(In.X) <= Half.X && FMath::Abs(In.Y) <= Half.Y && FMath::Abs(In.Z) <= Half.Z;
}

void UKerbsideMeshCuts::Solids(UStaticMesh* Mesh, float Least, float Most, TArray<FVector>& OutCorners, TArray<int32>& OutCounts)
{
    OutCorners.Reset(); OutCounts.Reset();
#if WITH_EDITOR
    const FMeshDescription* Of = Mesh ? Mesh->GetMeshDescription(0) : nullptr;
    if (!Of) return;
    const TVertexAttributesConstRef<FVector3f> Points = FStaticMeshConstAttributes(*Of).GetVertexPositions();
    // (Copies of a corner have the very same numbers: they were one in the file.)
    TMap<FVector3f, int32> Known;
    TArray<FVector3f> Corners;
    TArray<int32> Root;
    const auto One = [&](const FVertexID V)
    {
        if (const int32* Had = Known.Find(Points[V])) return *Had;
        const int32 N = Corners.Add(Points[V]);
        Root.Add(N); Known.Add(Points[V], N);
        return N;
    };
    const auto RootOf = [&Root](int32 N) { while (Root[N] != N) { Root[N] = Root[Root[N]]; N = Root[N]; } return N; };
    for (const FTriangleID T : Of->Triangles().GetElementIDs())
    {
        const TArrayView<const FVertexID> V = Of->GetTriangleVertices(T);
        const int32 A = One(V[0]), B = One(V[1]), C = One(V[2]);
        Root[RootOf(B)] = RootOf(A); Root[RootOf(C)] = RootOf(A);
    }
    TMap<int32, TArray<int32>> Parts;
    for (int32 N = 0; N < Corners.Num(); ++N) Parts.FindOrAdd(RootOf(N)).Add(N);
    for (const TPair<int32, TArray<int32>>& Part : Parts)
    {
        FBox3f Box(ForceInit);
        for (const int32 N : Part.Value) Box += Corners[N];
        const FVector3f Size = Box.GetSize();
        if (Size.Z < Least || Size.Z > Most || Size.X > 100.f || Size.Y > 100.f || Part.Value.Num() > 200) continue;
        for (const int32 N : Part.Value) OutCorners.Add(FVector(Corners[N]));
        OutCounts.Add(Part.Value.Num());
    }
#endif
}

int32 UKerbsideMeshCuts::TakeOut(UStaticMesh* Mesh, const TArray<FVector>& Middles, const TArray<FVector>& Halves, const TArray<float>& Turns, bool bCount)
{
    if (Middles.Num() != Halves.Num() || Middles.Num() != Turns.Num()) return 0;
    return TakeWhere(Mesh, [&](const FVector& P, const FVector& Q, const FVector& R)
    {
        for (int32 B = 0; B < Middles.Num(); ++B)
            if (Holds(Middles[B], Halves[B], Turns[B], P) && Holds(Middles[B], Halves[B], Turns[B], Q) && Holds(Middles[B], Halves[B], Turns[B], R)) return true;
        return false;
    }, bCount);
}

int32 UKerbsideMeshCuts::TakeWhere(UStaticMesh* Mesh, TFunctionRef<bool(const FVector&, const FVector&, const FVector&)> Goes, bool bCount, const TSet<FName>* Slots)
{
#if WITH_EDITOR
    FMeshDescription* Of = Mesh ? Mesh->GetMeshDescription(0) : nullptr;
    if (!Of) return 0;
    const TVertexAttributesRef<FVector3f> Points = FStaticMeshAttributes(*Of).GetVertexPositions();
    TArray<FTriangleID> Out;
    const TPolygonGroupAttributesConstRef<FName> Names = FStaticMeshConstAttributes(*Of).GetPolygonGroupMaterialSlotNames();
    for (const FTriangleID T : Of->Triangles().GetElementIDs())
    {
        if (Slots && !Slots->Contains(Names[Of->GetTrianglePolygonGroup(T)])) continue;
        const TArrayView<const FVertexID> Corners = Of->GetTriangleVertices(T);
        if (Goes(FVector(Points[Corners[0]]), FVector(Points[Corners[1]]), FVector(Points[Corners[2]]))) Out.Add(T);
    }
    const int32 Gone = Out.Num();
    if (bCount || !Gone) return Gone;
    Mesh->Modify();
    if (Gone == Of->Triangles().Num())
    {
        // (A tenth of a millimetre, on the corner it had.)
        const TArrayView<const FVertexID> Corners = Of->GetTriangleVertices(Out.Pop());
        const FVertexID First = Corners[0], Second = Corners[1], Third = Corners[2];
        const FVector3f At = Points[First];
        Points[Second] = At + FVector3f(.02f, 0.f, 0.f); Points[Third] = At + FVector3f(0.f, .02f, 0.f);
    }
    Of->DeleteTriangles(Out);
    FElementIDRemappings Moved;
    Of->Compact(Moved);
    Mesh->CommitMeshDescription(0);
    Mesh->Build(true);
    Mesh->PostEditChange();
    Mesh->MarkPackageDirty();
    return Gone;
#else
    return 0;
#endif
}

#if WITH_EDITOR
namespace
{
    struct FLevel { TArray<FTriangleID> Triangles; double Area = 0., Largest = 0.; FVector3f Inside; FBox2f Box = FBox2f(ForceInit); float Z = 0.f; FVector4f Colour; };

    /** A mesh's level sheets, the same ones in the same order each time it is asked, and every level triangle there is. */
    TArray<FLevel> LevelsOf(const FMeshDescription& Of, float LeastM2, TArray<FTriangleID>& Flat)
    {
        const FStaticMeshConstAttributes Has(Of);
        const TVertexAttributesConstRef<FVector3f> Points = Has.GetVertexPositions();
        const TVertexInstanceAttributesConstRef<FVector4f> Colours = Has.GetVertexInstanceColors();
        TMap<FIntVector4, int32> Known;
        TArray<int32> Root;
        const auto RootOf = [&Root](int32 N) { while (Root[N] != N) { Root[N] = Root[Root[N]]; N = Root[N]; } return N; };
        TArray<TPair<FTriangleID, int32>> Of1;
        for (const FTriangleID T : Of.Triangles().GetElementIDs())
        {
            const TArrayView<const FVertexID> V = Of.GetTriangleVertices(T);
            const FVector3f A = Points[V[0]], B = Points[V[1]], C = Points[V[2]];
            if (FMath::Max3(A.Z, B.Z, C.Z) - FMath::Min3(A.Z, B.Z, C.Z) > .1f) continue;
            const float Cross = (B.X - A.X) * (C.Y - A.Y) - (B.Y - A.Y) * (C.X - A.X);
            if (FMath::Abs(Cross) < .02f) continue;
            Flat.Add(T);
            int32 First = INDEX_NONE;
            for (const FVector3f& P : {A, B, C})
            {
                const FIntVector4 Key(FMath::RoundToInt(P.X * 2.f), FMath::RoundToInt(P.Y * 2.f), FMath::RoundToInt(P.Z * 2.f), Cross < 0.f ? 1 : 0);      // (its two faces are two sheets)
                int32* Had = Known.Find(Key);
                const int32 N = Had ? *Had : Root.Add(Root.Num());
                if (!Had) Known.Add(Key, N);
                if (First == INDEX_NONE) First = N; else Root[RootOf(N)] = RootOf(First);
            }
            Of1.Emplace(T, First);
        }
        TMap<int32, int32> Place;
        TArray<FLevel> All;
        for (const TPair<FTriangleID, int32>& One : Of1)
        {
            const int32 R = RootOf(One.Value);
            int32* At = Place.Find(R);
            FLevel& L = All[At ? *At : Place.Add(R, All.AddDefaulted())];
            const TArrayView<const FVertexID> V = Of.GetTriangleVertices(One.Key);
            const FVector3f A = Points[V[0]], B = Points[V[1]], C = Points[V[2]];
            const double Cross = (double(B.X) - A.X) * (double(C.Y) - A.Y) - (double(B.Y) - A.Y) * (double(C.X) - A.X), Area = FMath::Abs(Cross) / 2.;
            L.Triangles.Add(One.Key); L.Area += Area;
            for (const FVector3f& P : {A, B, C}) L.Box += FVector2f(P.X, P.Y);
            if (Area > L.Largest) { L.Largest = Area; L.Inside = (A + B + C) / 3.f; L.Z = A.Z; L.Colour = Colours[Of.GetTriangleVertexInstances(One.Key)[0]]; }
        }
        All.RemoveAll([LeastM2](const FLevel& L) { return L.Area < LeastM2 * 1.0e4; });
        return All;
    }
}
#endif

void UKerbsideMeshCuts::Levels(UStaticMesh* Mesh, float LeastM2, TArray<float>& OutM2, TArray<float>& OutHeights, TArray<bool>& OutTop, TArray<FLinearColor>& OutColours, TArray<FVector2D>& OutMiddles)
{
    OutM2.Reset(); OutHeights.Reset(); OutTop.Reset(); OutColours.Reset(); OutMiddles.Reset();
#if WITH_EDITOR
    const FMeshDescription* Of = Mesh ? Mesh->GetMeshDescription(0) : nullptr;
    if (!Of) return;
    TArray<FTriangleID> Flat;
    const TVertexAttributesConstRef<FVector3f> Points = FStaticMeshConstAttributes(*Of).GetVertexPositions();
    for (const FLevel& L : LevelsOf(*Of, LeastM2, Flat))
    {
        bool bTop = true;
        for (const FTriangleID T : Flat)
        {
            const TArrayView<const FVertexID> V = Of->GetTriangleVertices(T);
            const FVector3f A = Points[V[0]], B = Points[V[1]], C = Points[V[2]];
            if (A.Z <= L.Z + 1.f) continue;
            const auto Side = [&L](const FVector3f& P, const FVector3f& Q) { return (double(Q.X) - P.X) * (double(L.Inside.Y) - P.Y) - (double(Q.Y) - P.Y) * (double(L.Inside.X) - P.X); };
            const double S = Side(A, B), U = Side(B, C), W = Side(C, A);
            if ((S >= 0. && U >= 0. && W >= 0.) || (S <= 0. && U <= 0. && W <= 0.)) { bTop = false; break; }
        }
        OutM2.Add(float(L.Area / 1.0e4)); OutHeights.Add(L.Z); OutTop.Add(bTop); OutColours.Add(FLinearColor(L.Colour.X, L.Colour.Y, L.Colour.Z, L.Colour.W)); OutMiddles.Add(FVector2D(L.Box.GetCenter()));
    }
#endif
}

int32 UKerbsideMeshCuts::LetDown(UStaticMesh* Mesh, float LeastM2, const TArray<int32>& Which, const TArray<float>& Cm)
{
#if WITH_EDITOR
    FMeshDescription* Of = Mesh ? Mesh->GetMeshDescription(0) : nullptr;
    if (!Of || Which.IsEmpty() || Which.Num() != Cm.Num()) return 0;
    TArray<FTriangleID> Flat;
    const TArray<FLevel> All = LevelsOf(*Of, LeastM2, Flat);
    const TVertexAttributesRef<FVector3f> Points = FStaticMeshAttributes(*Of).GetVertexPositions();
    const auto KeyOf = [](const FVector3f& P) { return FIntVector(FMath::RoundToInt(P.X * 5.f), FMath::RoundToInt(P.Y * 5.f), FMath::RoundToInt(P.Z * 5.f)); };
    TMap<FIntVector, float> Places;
    for (int32 I = 0; I < Which.Num(); ++I)
        if (All.IsValidIndex(Which[I]))
            for (const FTriangleID T : All[Which[I]].Triangles)
                for (const FVertexID V : Of->GetTriangleVertices(T)) Places.Add(KeyOf(Points[V]), Cm[I]);
    TArray<TPair<FVertexID, float>> Corners;
    for (const FVertexID V : Of->Vertices().GetElementIDs())
        if (const float* Down = Places.Find(KeyOf(Points[V]))) Corners.Emplace(V, *Down);
    if (Corners.IsEmpty()) return 0;
    Mesh->Modify();
    for (const TPair<FVertexID, float>& One : Corners) Points[One.Key] = Points[One.Key] - FVector3f(0.f, 0.f, One.Value);
    Mesh->CommitMeshDescription(0);
    Mesh->Build(true);
    Mesh->PostEditChange();
    Mesh->MarkPackageDirty();
    return Corners.Num();
#else
    return 0;
#endif
}

FVector2f UKerbsideMeshCuts::Folded(const FVector3f& Way)
{
    const FVector3f N = Way / FMath::Max(FMath::Abs(Way.X) + FMath::Abs(Way.Y) + FMath::Abs(Way.Z), UE_SMALL_NUMBER);
    FVector2f F(N.X, N.Y);
    if (N.Z < 0.f) F = FVector2f((1.f - FMath::Abs(N.Y)) * (N.X < 0.f ? -1.f : 1.f), (1.f - FMath::Abs(N.X)) * (N.Y < 0.f ? -1.f : 1.f));
    return F * .5f + FVector2f(.5f, .5f);
}

FVector3f UKerbsideMeshCuts::Unfolded(const FVector2f& Flat)
{
    const FVector2f F = Flat * 2.f - FVector2f(1.f, 1.f);
    FVector3f D(F.X, F.Y, 1.f - FMath::Abs(F.X) - FMath::Abs(F.Y));
    if (D.Z < 0.f) { D.X = (1.f - FMath::Abs(F.Y)) * (F.X < 0.f ? -1.f : 1.f); D.Y = (1.f - FMath::Abs(F.X)) * (F.Y < 0.f ? -1.f : 1.f); }
    return D.GetSafeNormal();
}

bool UKerbsideMeshCuts::Spokes(const FVector3f (&Corner)[3], float RadiusCm, float Side, FVector3f (&OutWay)[3], FVector3f& OutMiddle, FVector3f& OutFace)
{
    // Half of an upright side: at its square corner an edge across the tube meets an edge along it.
    int32 At = 0; float Square = 2.f;
    for (int32 I = 0; I < 3; ++I)
    {
        const float Lean = FMath::Abs((Corner[(I + 1) % 3] - Corner[I]).GetSafeNormal() | (Corner[(I + 2) % 3] - Corner[I]).GetSafeNormal());
        if (Lean < Square) { Square = Lean; At = I; }
    }
    const int32 Next = (At + 1) % 3, Last = (At + 2) % 3;
    const FVector3f U = Corner[Next] - Corner[At], V = Corner[Last] - Corner[At];
    const float Wide = FMath::Sqrt(3.f) * RadiusCm;
    const bool bNext = FMath::Abs(U.Size() - Wide) <= FMath::Abs(V.Size() - Wide);
    const FVector3f Across = bNext ? U : V;
    if (Square > .1f || FMath::Abs(Across.Size() - Wide) > .1f * Wide) return false;
    OutFace = (U ^ V).GetSafeNormal() * Side;
    OutMiddle = Corner[At] + Across * .5f - OutFace * (RadiusCm * .5f);
    OutWay[At] = OutWay[bNext ? Last : Next] = (Corner[At] - OutMiddle).GetSafeNormal();
    OutWay[bNext ? Next : Last] = (Corner[At] + Across - OutMiddle).GetSafeNormal();
    return true;
}

int32 UKerbsideMeshCuts::WireSpokes(UStaticMesh* Mesh, float RadiusCm, float WidestCm, bool bWrite, float& OutOffCm)
{
    OutOffCm = 0.f;
#if WITH_EDITOR
    FMeshDescription* Of = Mesh ? Mesh->GetMeshDescription(0) : nullptr;
    if (!Of || Of->Triangles().Num() == 0) return -1;
    FStaticMeshAttributes Has(*Of);
    const TVertexAttributesRef<FVector3f> Points = Has.GetVertexPositions();
    struct FSide { FVector3f Way[3], Middle, Face; };
    // Which side of a triangle is out: the one on which the three faces of a tube have their middle in common.
    TArray<FSide> Sides[2]; int32 Agree[2] = {0, 0};
    for (int32 S = 0; S < 2; ++S)
    {
        for (const FTriangleID T : Of->Triangles().GetElementIDs())
        {
            const TArrayView<const FVertexID> V = Of->GetTriangleVertices(T);
            const FVector3f Corner[3] = {Points[V[0]], Points[V[1]], Points[V[2]]};
            FSide& One = Sides[S].AddDefaulted_GetRef();
            if (!Spokes(Corner, RadiusCm, S ? 1.f : -1.f, One.Way, One.Middle, One.Face)) return -1;
        }
        for (int32 I = 0; I < Sides[S].Num(); ++I) for (int32 J = I + 1; J < Sides[S].Num(); ++J)
            if (FVector3f::DistSquared(Sides[S][I].Middle, Sides[S][J].Middle) < .04f && (Sides[S][I].Face | Sides[S][J].Face) < 0.f) ++Agree[S];
    }
    const TArray<FSide>& Out = Sides[Agree[1] > Agree[0] ? 1 : 0];   // (-1 is the engine's own winding, where nothing tells)
    TVertexInstanceAttributesRef<FVector2f> Flat = Has.GetVertexInstanceUVs();
    if (bWrite)
    {
        Mesh->Modify();
        if (Flat.GetNumChannels() < 1) Flat.SetNumChannels(1);
        int32 N = 0;
        for (const FTriangleID T : Of->Triangles().GetElementIDs())
        {
            const TArrayView<const FVertexInstanceID> At = Of->GetTriangleVertexInstances(T);
            for (int32 I = 0; I < 3; ++I) Flat.Set(At[I], 0, Folded(Out[N].Way[I]));
            ++N;
        }
        const FVector More(FMath::Max(0.f, WidestCm - RadiusCm));
        Mesh->SetPositiveBoundsExtension(More); Mesh->SetNegativeBoundsExtension(More);
        Mesh->CommitMeshDescription(0);
        Mesh->Build(true);
        Mesh->CalculateExtendedBounds();
        Mesh->PostEditChange();
        Mesh->MarkPackageDirty();
        return N;
    }
    if (Flat.GetNumChannels() < 1 || Mesh->GetPositiveBoundsExtension().GetMin() < WidestCm - RadiusCm - .1f || Mesh->GetNegativeBoundsExtension().GetMin() < WidestCm - RadiusCm - .1f)
    {
        OutOffCm = WidestCm;
        return Out.Num();
    }
    int32 N = 0;
    for (const FTriangleID T : Of->Triangles().GetElementIDs())
    {
        const TArrayView<const FVertexInstanceID> At = Of->GetTriangleVertexInstances(T);
        for (int32 I = 0; I < 3; ++I) OutOffCm = FMath::Max(OutOffCm, float((Unfolded(Flat.Get(At[I], 0)) - Out[N].Way[I]).Size() * RadiusCm));
        ++N;
    }
    return N;
#else
    return -1;
#endif
}

FString UKerbsideMeshCuts::MadeOf(const UStaticMesh* Mesh)
{
    FString Said;
#if WITH_EDITOR
    if (!Mesh) return Said;
    for (const FStaticMaterial& Slot : Mesh->GetStaticMaterials())
        Said += FString::Printf(TEXT("%s=%s;"), *Slot.MaterialSlotName.ToString(), *GetPathNameSafe(Slot.MaterialInterface));
    for (int32 I = 0; I < Mesh->GetNumSourceModels(); ++I)
        Said += FString::Printf(TEXT("lod%d field %.3f;"), I, Mesh->GetSourceModel(I).BuildSettings.DistanceFieldResolutionScale);
    Said += FString::Printf(TEXT("field %d"), Mesh->bGenerateMeshDistanceField ? 1 : 0);
#endif
    return Said;
}
