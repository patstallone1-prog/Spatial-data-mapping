#pragma once
#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "KerbsideGrass.generated.h"

class UInstancedStaticMeshComponent;
class UMaterialInterface;
class UStaticMesh;

/**
 * The grass on a tile's lawns, as the page grows it (docs/grass-strands.mjs, docs/159): half-metre
 * sods of curved blades, thick at the player's feet, fewer and wider with distance, gone by 28 m,
 * where the lawn's own picture -- always under them -- is all there is. Only the sods round the eye
 * are instances at all; of those the GPU draws the ones in view and not behind something. A tile
 * out of reach holds none. Never collides, casts no shadow. Inferred ground cover, not surveyed.
 */
UCLASS(Blueprintable)
class KERBSIDEWORLD_API AKerbsideGrassField : public AActor
{
    GENERATED_BODY()
public:
    AKerbsideGrassField();
    virtual void BeginPlay() override;
    virtual void Tick(float DeltaSeconds) override;

    /** A level's blades (the most first), how far each reaches (cm), and the tile's sods as the
     *  exporter packs them (tools/unreal/grass_sods.mjs, 16 bytes a sod). Returns the sods held. */
    UFUNCTION(BlueprintCallable, Category="Kerbside|Foliage")
    int32 PlantSods(const TArray<UStaticMesh*>& Meshes, const TArray<float>& ReachesCm, UMaterialInterface* Material, const FString& File);
    /** Sods standing now, for the checks. */
    UFUNCTION(BlueprintPure, Category="Kerbside|Foliage") int32 Standing() const;
    UFUNCTION(BlueprintPure, Category="Kerbside|Foliage") int32 Held() const { return Packed.Num() / SodBytes; }

#if WITH_EDITOR
    /** Where its sods are. Its sod meshes hold none until it plays, so it was taken to stand at the
     *  world's origin, was filed under the cell there, and never came in where its lawn is. */
    virtual void GetStreamingBounds(FBox& OutRuntimeBounds, FBox& OutEditorBounds) const override;
#endif
    /** The box round the sods it holds (cm), from the packed sods themselves. */
    FBox SodBounds() const;

    static constexpr int32 SodBytes = 16;
    static constexpr int32 LevelCount = 6;
    /** The floats the material reads for a sod: mask, cover, length, slope x, slope y, hue. */
    static constexpr int32 SodFloats = 6;

protected:
    UPROPERTY(VisibleAnywhere, Category="Kerbside|Foliage") TArray<TObjectPtr<UInstancedStaticMeshComponent>> Levels;
    UPROPERTY() TArray<float> Reaches;
    UPROPERTY() TArray<uint8> Packed;

private:
    void Index();
    void Fill(int32 Level, const FVector& Eye);
    void Clear();
    struct FRow { int32 First = 0; int32 End = 0; };
    TMap<int32, FRow> Rows;
    FBox Bounds = FBox(ForceInit);
    FVector Seen[LevelCount];
    float Fullness = 1.f;
    int32 Next = 0;
    bool bStanding = false;
};
