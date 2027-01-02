#pragma once

#include "CoreMinimal.h"
#include "Kismet/BlueprintFunctionLibrary.h"
#include "KerbsideMeshCuts.generated.h"

class UStaticMesh;

/** What an import needs done to a mesh that is in already, and Python has no way to (tools/unreal/shop_stand_ins.py). In the editor alone. */
UCLASS()
class KERBSIDEWORLD_API UKerbsideMeshCuts : public UBlueprintFunctionLibrary
{
    GENERATED_BODY()
public:
    /** Every triangle of ``Mesh`` that lies whole in one of the upright boxes taken out, all else as it was and built
     *  again: how many. A box: its middle, half its size, and how far its X is turned (degrees), in the mesh's own
     *  frame (cm). ``bCount``: only counted. Of a mesh that is nothing else, one speck is left, for a mesh cannot be empty. */
    UFUNCTION(BlueprintCallable, Category="Kerbside|Import")
    static int32 TakeOut(UStaticMesh* Mesh, const TArray<FVector>& Middles, const TArray<FVector>& Halves, const TArray<float>& Turns, bool bCount = false);

    /** TakeOut's work, for any choice of triangles by their three corners (KerbsideHomeCuts.cpp); ``Slots``: only those of these material slots. */
    static int32 TakeWhere(UStaticMesh* Mesh, TFunctionRef<bool(const FVector&, const FVector&, const FVector&)> Goes, bool bCount, const TSet<FName>* Slots = nullptr);

    /** The separate solids of ``Mesh`` between ``Least`` and ``Most`` high and no wider than a metre: the corners of each
     *  (a corner's copies as one), one solid after another, and how many each has. */
    UFUNCTION(BlueprintCallable, Category="Kerbside|Import")
    static void Solids(UStaticMesh* Mesh, float Least, float Most, TArray<FVector>& OutCorners, TArray<int32>& OutCounts);

    /** The level sheets of ``Mesh`` of ``LeastM2`` or more (floors, ceilings: triangles all at one height that share corners):
     *  each one's square metres, height (cm), whether nothing level in the mesh lies over it, its colour, and the middle of its outline's box. */
    UFUNCTION(BlueprintCallable, Category="Kerbside|Import")
    static void Levels(UStaticMesh* Mesh, float LeastM2, TArray<float>& OutM2, TArray<float>& OutHeights, TArray<bool>& OutTop, TArray<FLinearColor>& OutColours, TArray<FVector2D>& OutMiddles);

    /** Those of them (by their numbers in ``Levels`` with the same ``LeastM2``) each let down by its ``Cm`` with every corner that stands where one of its own does (a slab's sides), and the mesh built again: how many corners moved. */
    UFUNCTION(BlueprintCallable, Category="Kerbside|Import")
    static int32 LetDown(UStaticMesh* Mesh, float LeastM2, const TArray<int32>& Which, const TArray<float>& Cm);

    /** What building ``Mesh`` again must leave alone, in words: its slots in order with their materials, and its distance field's settings. */
    UFUNCTION(BlueprintCallable, Category="Kerbside|Import")
    static FString MadeOf(const UStaticMesh* Mesh);

    /** A model of the wires over the street (three-sided tubes, ``RadiusCm`` from the middle to a corner) told, in its first uv, which way each
     *  corner lies from its wire's middle (folded: ``Unfolded``), and its bounds let out for corners up to ``WidestCm`` away: how many triangles,
     *  -1 where one is no side of such a tube (nothing changed). Not ``bWrite``: only looked at. ``OutOffCm``: how far off the furthest is of what it is told. */
    UFUNCTION(BlueprintCallable, Category="Kerbside|Import")
    static int32 WireSpokes(UStaticMesh* Mesh, float RadiusCm, float WidestCm, bool bWrite, float& OutOffCm);

    /** One triangle of such a tube, with the side of it that is out (1 or -1 by its winding): each corner's way from the middle, the middle at the
     *  end its short edge is at, and its face's way out. False where it is none. A triangle is enough: tubes are cut in two between squares. Pure. */
    static bool Spokes(const FVector3f (&Corner)[3], float RadiusCm, float Side, FVector3f (&OutWay)[3], FVector3f& OutMiddle, FVector3f& OutFace);

    /** A way (of length 1) as two numbers from 0 to 1, an octahedron laid flat, and back. Pure. */
    static FVector2f Folded(const FVector3f& Way);
    static FVector3f Unfolded(const FVector2f& Flat);

    /** Whether a point is in such a box. Pure. */
    static bool Holds(const FVector& Middle, const FVector& Half, float Turn, const FVector& Point);
};
