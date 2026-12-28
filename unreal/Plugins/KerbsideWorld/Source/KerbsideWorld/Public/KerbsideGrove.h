#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "KerbsideGrove.generated.h"

class UInstancedStaticMeshComponent;
class UStaticMesh;

/** One street tree: what the city has it down as, and what it is drawn as (docs/189-megascans-trees.md). */
USTRUCT(BlueprintType)
struct KERBSIDEWORLD_API FKerbsideTreeName
{
    GENERATED_BODY()
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Trees") FString Species;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Trees") FString Quixel;
};

/**
 * The street trees of one square of the city (tools/unreal/quixel_trees.py). The city's four thousand trees
 * are 84 shapes placed many times: a component a shape, an instance a tree, its leaves' own tint in the
 * instance. Before, every tree was baked into its square's own models and shared nothing with its neighbour.
 */
UCLASS(Blueprintable)
class KERBSIDEWORLD_API AKerbsideGrove : public AActor
{
    GENERATED_BODY()
public:
    AKerbsideGrove();

    /** Trees of one shape: where each stands, its leaves' tint, its name; returns how many stand of it. */
    UFUNCTION(BlueprintCallable, Category="Kerbside|Trees")
    int32 Plant(UStaticMesh* Shape, const TArray<FTransform>& At, const TArray<FLinearColor>& Tints, const TArray<FKerbsideTreeName>& Names, float SwayWithinCm);

    UFUNCTION(BlueprintPure, Category="Kerbside|Trees") int32 Standing() const;
    /** The name of the tree nearest a place, within ``ReachCm`` over the ground; false where none is. */
    UFUNCTION(BlueprintPure, Category="Kerbside|Trees") bool NameNear(const FVector& Place, float ReachCm, FKerbsideTreeName& Out) const;

    UPROPERTY(VisibleAnywhere, Category="Kerbside|Trees") TArray<TObjectPtr<UInstancedStaticMeshComponent>> Shapes;
    /** In the order of the shapes, and in each shape of its instances. */
    UPROPERTY(VisibleAnywhere, Category="Kerbside|Trees") TArray<FKerbsideTreeName> TreeNames;
};
