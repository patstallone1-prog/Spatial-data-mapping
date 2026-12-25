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
#if WITH_EDITOR
    FMeshDescription* Of = Mesh ? Mesh->GetMeshDescription(0) : nullptr;
    if (!Of || Middles.Num() != Halves.Num() || Middles.Num() != Turns.Num()) return 0;
    const TVertexAttributesRef<FVector3f> Points = FStaticMeshAttributes(*Of).GetVertexPositions();
    TArray<FTriangleID> Out;
    for (const FTriangleID T : Of->Triangles().GetElementIDs())
    {
        const TArrayView<const FVertexID> Corners = Of->GetTriangleVertices(T);
        for (int32 B = 0; B < Middles.Num(); ++B)
            if (Holds(Middles[B], Halves[B], Turns[B], FVector(Points[Corners[0]])) && Holds(Middles[B], Halves[B], Turns[B], FVector(Points[Corners[1]])) && Holds(Middles[B], Halves[B], Turns[B], FVector(Points[Corners[2]])))
            {
                Out.Add(T);
                break;
            }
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
