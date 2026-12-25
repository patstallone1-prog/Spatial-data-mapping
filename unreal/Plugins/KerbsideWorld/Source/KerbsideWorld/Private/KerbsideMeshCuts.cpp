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
        const FTriangleID Kept = Out.Pop();
        const TArrayView<const FVertexID> Corners = Of->GetTriangleVertices(Kept);
        // (A tenth of a millimetre, in the middle of the first box, where it is known again.)
        const FVector3f At(Middles[0]);
        const FVertexID First = Corners[0], Second = Corners[1], Third = Corners[2];
        Points[First] = At; Points[Second] = At + FVector3f(.01f, 0.f, 0.f); Points[Third] = At + FVector3f(0.f, .01f, 0.f);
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
