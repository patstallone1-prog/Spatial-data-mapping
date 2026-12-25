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
     *  frame (cm). ``bCount``: only counted. Of a mesh that is nothing else, one speck is left, in the middle
     *  of the first box, for a mesh cannot be empty. */
    UFUNCTION(BlueprintCallable, Category="Kerbside|Import")
    static int32 TakeOut(UStaticMesh* Mesh, const TArray<FVector>& Middles, const TArray<FVector>& Halves, const TArray<float>& Turns, bool bCount = false);

    /** Whether a point is in such a box. Pure. */
    static bool Holds(const FVector& Middle, const FVector& Half, float Turn, const FVector& Point);
};
