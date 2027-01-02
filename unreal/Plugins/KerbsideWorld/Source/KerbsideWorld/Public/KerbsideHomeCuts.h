#pragma once

#include "CoreMinimal.h"
#include "Kismet/BlueprintFunctionLibrary.h"
#include "KerbsideHomeCuts.generated.h"

class UStaticMesh;

/** The rooms as they were, taken out of the city's models where a home has new ones (tools/unreal/old_rooms.py, docs/230-homes.md). In the editor alone. */
UCLASS()
class KERBSIDEWORLD_API UKerbsideHomeCuts : public UBlueprintFunctionLibrary
{
    GENERATED_BODY()
public:
    /** Every triangle of ``Mesh`` taken out that lies whole within one of the outlines, no further than ``OverCm`` outside it, its middle in it,
     *  between its ``Lows`` and ``Highs``: how many. ``Corners``: the outlines one after another, ``Counts`` how many corners each has, in the
     *  mesh's own frame (cm). ``bCount``: only counted. */
    UFUNCTION(BlueprintCallable, Category="Kerbside|Import")
    static int32 TakeRooms(UStaticMesh* Mesh, const TArray<FVector2D>& Corners, const TArray<int32>& Counts, const TArray<float>& Lows, const TArray<float>& Highs, float OverCm, bool bCount = false);

    /** TakeRooms, of some material slots alone (by the number each has on the mesh): the blinds and curtains painted into a facade. */
    UFUNCTION(BlueprintCallable, Category="Kerbside|Import")
    static int32 TakeSlots(UStaticMesh* Mesh, const TArray<int32>& Slots, const TArray<FVector2D>& Corners, const TArray<int32>& Counts, const TArray<float>& Lows, const TArray<float>& Highs, float OverCm, bool bCount = false);

    /** How many triangles of ``Mesh`` have a corner well within an outline (2 cm) and are not taken by TakeRooms: what would be left standing in a new home. */
    UFUNCTION(BlueprintCallable, Category="Kerbside|Import")
    static int32 Across(UStaticMesh* Mesh, const TArray<FVector2D>& Corners, const TArray<int32>& Counts, const TArray<float>& Lows, const TArray<float>& Highs, float OverCm);

    /** How far a point is from an outline's edge, inside it above zero. Pure. */
    static double Within(TConstArrayView<FVector2D> Outline, const FVector2D& Point);
};
