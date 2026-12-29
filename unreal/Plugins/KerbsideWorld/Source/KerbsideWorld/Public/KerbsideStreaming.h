#pragma once

#include "CoreMinimal.h"
#include "Kismet/BlueprintFunctionLibrary.h"
#include "KerbsideStreaming.generated.h"

/** The city map's two levels of detail (tools/unreal/streaming_setup.py, docs/157-even-frames.md):
 *  in full round the player, and one stand-in of the rest that is always there. Editor only. */
UCLASS()
class KERBSIDEWORLD_API UKerbsideStreamingLibrary : public UBlueprintFunctionLibrary
{
    GENERATED_BODY()
public:
    /**
     * Squares of CellCm, read in when they come within RangeCm of the player; FarLayers are the only
     * stand-ins there are, never read in or out. Unreal's own settings for a new map know none of the
     * city's layers, and what a map does not know is dropped at the build: every wall, chair and
     * cup went into the new map's own layer instead, a second whole city beside the first.
     * Also no navigation system: people and cars are told where to go by the live city, and
     * Unreal's kept a copy of every wall in the city for paths nobody asked for.
     */
    UFUNCTION(BlueprintCallable, Category="Kerbside")
    static bool SetUpCity(class UWorld* World, int32 CellCm, int32 RangeCm, const TArray<class UHLODLayer*>& FarLayers);
    /**
     * A ring of its own for what is drawn only close by (rooms behind windows): squares of CellCm, read in within RangeCm.
     * An actor goes in it by its runtime grid (Name). Made after SetUpCity; made again, it only gets the new sizes.
     */
    UFUNCTION(BlueprintCallable, Category="Kerbside")
    static bool SetUpRing(class UWorld* World, FName Name, int32 CellCm, int32 RangeCm);
    /** What is set, for the import's report: "cell 12500 range 20000 far 3 other 0 default 0 navigation 0", then " ring Rooms 6250 14000" for each. */
    UFUNCTION(BlueprintCallable, Category="Kerbside")
    static FString DescribeCity(class UWorld* World);
};
