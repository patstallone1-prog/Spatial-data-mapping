#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "KerbsideShore.generated.h"

class UInstancedStaticMeshComponent;

/**
 * What stands where the land meets the water (water.json "shore", water_outlines.mjs shoreRuns):
 * the seawall -- a stone face from the ground's edge down into the water, one block a stretch,
 * each as tall as the land behind it. (Sand needs nothing here: a beach is ground, to the water.)
 */
UCLASS()
class KERBSIDEWORLD_API AKerbsideShore : public AActor
{
    GENERATED_BODY()
public:
    AKerbsideShore();

    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category="Kerbside|Shore")
    TObjectPtr<UInstancedStaticMeshComponent> Walls;

    /** A wall along Points (world cm: X, Y, and Z its top), its water face on the line, going
     *  Thickness into the land and down to BottomZ. Returns the blocks laid. */
    UFUNCTION(BlueprintCallable, Category="Kerbside|Shore")
    int32 AddWall(const TArray<FVector>& Points, float BottomZ, float Thickness = 70.f);

    /** The wall's stone. */
    UFUNCTION(BlueprintCallable, Category="Kerbside|Shore")
    void SetStone(UMaterialInterface* Material);
};
