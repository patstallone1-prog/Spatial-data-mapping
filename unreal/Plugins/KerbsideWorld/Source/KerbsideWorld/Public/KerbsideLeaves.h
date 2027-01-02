#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "Kismet/BlueprintFunctionLibrary.h"
#include "KerbsideLeaves.generated.h"

class UInstancedStaticMeshComponent;
class UStaticMesh;

/**
 * Fallen leaves of one piece of the city: a few small drifts of scanned leaves (tools/unreal/leaves_model.py), laid many
 * times under the trees and in the gutters. They stop nobody, throw no shadow of their own and are drawn only near by.
 */
UCLASS()
class KERBSIDEWORLD_API AKerbsideLeaves : public AActor
{
    GENERATED_BODY()

public:
    AKerbsideLeaves();

    /** One drift laid at every place, each in its own tint; how many lie. Each drift is laid once. */
    UFUNCTION(BlueprintCallable, Category = "Kerbside|Leaves")
    int32 Lay(UStaticMesh* Drift, const TArray<FTransform>& At, const TArray<FLinearColor>& Tints, float SeenWithinCm);

private:
    UPROPERTY()
    TArray<TObjectPtr<UInstancedStaticMeshComponent>> Drifts;
};

/** Small repairs to models that are in the finished map (tools/unreal/mend_streets.py), in the editor only. */
UCLASS()
class KERBSIDEWORLD_API UKerbsideMends : public UBlueprintFunctionLibrary
{
    GENERATED_BODY()

public:
    /**
     * Every corner of a model that is at one of the places (within NearCm) moved by what belongs to that place; how many
     * moved. -1: no such model. bLook: only counted. The model is not saved here.
     */
    UFUNCTION(BlueprintCallable, Category = "Kerbside|Mends")
    static int32 MoveCorners(UStaticMesh* Mesh, const TArray<FVector>& At, const TArray<FVector>& By, float NearCm = .1f, bool bLook = false);

    /**
     * All of a model that stands within one of the boxes (X0, Y0, X1, Y1 in cm) raised by what belongs to that box; in how
     * many of the boxes it has a corner. -1: no such model. bLook: only counted. The model is not saved here.
     */
    UFUNCTION(BlueprintCallable, Category = "Kerbside|Mends")
    static int32 RaiseWithin(UStaticMesh* Mesh, const TArray<FVector4>& Boxes, const TArray<float>& UpCm, bool bLook = false);

    /**
     * A model's triangles cut away within convex outlines seen from above: Corners holds them one after the other (X, Y in cm),
     * Counts how many corners each has, Heights between what heights (Low, High) each cuts. In how many outlines something was
     * cut. -1: no such model. bLook: only counted. The model is not saved here.
     */
    UFUNCTION(BlueprintCallable, Category = "Kerbside|Mends")
    static int32 CutWithin(UStaticMesh* Mesh, const TArray<FVector2D>& Corners, const TArray<int32>& Counts, const TArray<FVector2D>& Heights, bool bLook = false);

    /**
     * Trees of one grove, or of its far copy, stood otherwise: the one of this shape (From) within 3 cm of a place (At) goes to To
     * and is drawn as Into, its tint and its species with it; Forms is how the new shape is called (empty: as before). All in the
     * world's centimeters. How many were found. bLook: only counted.
     */
    UFUNCTION(BlueprintCallable, Category = "Kerbside|Mends")
    static int32 RestandTrees(AActor* Grove, const TArray<FVector>& At, const TArray<UStaticMesh*>& From, const TArray<FTransform>& To, const TArray<UStaticMesh*>& Into, const TArray<FString>& Forms, bool bLook = false);
};
