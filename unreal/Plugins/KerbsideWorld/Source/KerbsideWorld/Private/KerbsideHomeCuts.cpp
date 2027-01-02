#include "KerbsideHomeCuts.h"

#include "Engine/StaticMesh.h"
#include "KerbsideMeshCuts.h"

double UKerbsideHomeCuts::Within(TConstArrayView<FVector2D> Outline, const FVector2D& Point)
{
    bool bIn = false; double Near = TNumericLimits<double>::Max();
    for (int32 I = 0, J = Outline.Num() - 1; I < Outline.Num(); J = I++)
    {
        const FVector2D &A = Outline[J], &B = Outline[I];
        if ((A.Y > Point.Y) != (B.Y > Point.Y) && Point.X < (B.X - A.X) * (Point.Y - A.Y) / (B.Y - A.Y) + A.X) bIn = !bIn;
        Near = FMath::Min(Near, FVector2D::DistSquared(Point, FMath::ClosestPointOnSegment2D(Point, A, B)));
    }
    return (bIn ? 1. : -1.) * FMath::Sqrt(Near);
}

namespace
{
    struct FOutline { TConstArrayView<FVector2D> Corners; FBox Box = FBox(ForceInit); };

    TArray<FOutline> OutlinesOf(const TArray<FVector2D>& Corners, const TArray<int32>& Counts, const TArray<float>& Lows, const TArray<float>& Highs, float OverCm)
    {
        TArray<FOutline> Out;
        int32 At = 0;
        if (Counts.Num() != Lows.Num() || Counts.Num() != Highs.Num()) return Out;
        for (int32 I = 0; I < Counts.Num(); ++I)
        {
            if (Counts[I] < 3 || At + Counts[I] > Corners.Num()) return {};
            FOutline& One = Out.AddDefaulted_GetRef();
            One.Corners = MakeArrayView(Corners).Slice(At, Counts[I]); At += Counts[I];
            for (const FVector2D& P : One.Corners) { One.Box += FVector(P.X - OverCm, P.Y - OverCm, Lows[I]); One.Box += FVector(P.X + OverCm, P.Y + OverCm, Highs[I]); }
        }
        return Out;
    }

    bool Goes(const TArray<FOutline>& All, float OverCm, const FVector& P, const FVector& Q, const FVector& R)
    {
        for (const FOutline& One : All)
        {
            if (!One.Box.IsInsideOrOn(P) || !One.Box.IsInsideOrOn(Q) || !One.Box.IsInsideOrOn(R)) continue;
            const auto In = [&](const FVector& V) { return UKerbsideHomeCuts::Within(One.Corners, FVector2D(V)); };
            // (The middle, well in: a neighbor's wall lies on the edge two homes share.)
            if (In(P) >= -OverCm && In(Q) >= -OverCm && In(R) >= -OverCm && In((P + Q + R) / 3.) > OverCm) return true;
        }
        return false;
    }
}

int32 UKerbsideHomeCuts::TakeRooms(UStaticMesh* Mesh, const TArray<FVector2D>& Corners, const TArray<int32>& Counts, const TArray<float>& Lows, const TArray<float>& Highs, float OverCm, bool bCount)
{
    const TArray<FOutline> All = OutlinesOf(Corners, Counts, Lows, Highs, OverCm);
    return All.IsEmpty() ? 0 : UKerbsideMeshCuts::TakeWhere(Mesh, [&](const FVector& P, const FVector& Q, const FVector& R) { return Goes(All, OverCm, P, Q, R); }, bCount);
}

int32 UKerbsideHomeCuts::TakeSlots(UStaticMesh* Mesh, const TArray<int32>& Slots, const TArray<FVector2D>& Corners, const TArray<int32>& Counts, const TArray<float>& Lows, const TArray<float>& Highs, float OverCm, bool bCount)
{
    const TArray<FOutline> All = OutlinesOf(Corners, Counts, Lows, Highs, OverCm);
    TSet<FName> Names;
    if (Mesh) for (const int32 I : Slots) if (Mesh->GetStaticMaterials().IsValidIndex(I)) Names.Add(Mesh->GetStaticMaterials()[I].ImportedMaterialSlotName);
    return All.IsEmpty() || Names.IsEmpty() ? 0 : UKerbsideMeshCuts::TakeWhere(Mesh, [&](const FVector& P, const FVector& Q, const FVector& R) { return Goes(All, OverCm, P, Q, R); }, bCount, &Names);
}

int32 UKerbsideHomeCuts::Across(UStaticMesh* Mesh, const TArray<FVector2D>& Corners, const TArray<int32>& Counts, const TArray<float>& Lows, const TArray<float>& Highs, float OverCm)
{
    const TArray<FOutline> All = OutlinesOf(Corners, Counts, Lows, Highs, OverCm);
    return All.IsEmpty() ? 0 : UKerbsideMeshCuts::TakeWhere(Mesh, [&](const FVector& P, const FVector& Q, const FVector& R)
    {
        if (Goes(All, OverCm, P, Q, R)) return false;
        for (const FOutline& One : All)
            for (const FVector& V : {P, Q, R})
                if (One.Box.IsInsideOrOn(V) && UKerbsideHomeCuts::Within(One.Corners, FVector2D(V)) > 2.) return true;
        return false;
    }, true);
}
