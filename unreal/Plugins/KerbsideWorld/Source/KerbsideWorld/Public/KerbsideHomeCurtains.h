#pragma once

#include "CoreMinimal.h"
#include "Engine/DataAsset.h"
#include "Subsystems/WorldSubsystem.h"
#include "KerbsideHomeCurtains.generated.h"

class UInstancedStaticMeshComponent;
class UMaterialInterface;
class UStaticMesh;
struct FStreamableHandle;

USTRUCT()
struct FKerbsideHomeHangs
{
    GENERATED_BODY()
    UPROPERTY(VisibleAnywhere, Category="Kerbside|Homes") FString Home;
    UPROPERTY(VisibleAnywhere, Category="Kerbside|Homes") FVector At = FVector::ZeroVector;
    UPROPERTY(VisibleAnywhere, Category="Kerbside|Homes") FBox Box = FBox(ForceInit);
    /** Nine numbers a piece (tools/interiors/home_curtains.mjs): where its foot's middle is, its turn, its width, depth and height, which length, which cloth. */
    UPROPERTY(VisibleAnywhere, Category="Kerbside|Homes") TArray<float> Hangs;
};

/** What hangs in the windows of every home: small, held for as long as the city is. */
UCLASS(BlueprintType)
class KERBSIDEWORLD_API UKerbsideHomeCurtainList : public UDataAsset
{
    GENERATED_BODY()
public:
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Homes") TArray<TSoftObjectPtr<UStaticMesh>> Units;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Homes") TArray<TSoftObjectPtr<UMaterialInterface>> Cloths;
    /** How the importer turned the models, degrees. */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Homes") float ImportYaw = 0.f;
    UPROPERTY(VisibleAnywhere, Category="Kerbside|Homes") TArray<FKerbsideHomeHangs> Homes;

    static constexpr int32 Numbers = 9;
    /** A home's curtains put in, or what was known of them replaced. False where a number names no length or cloth there is. */
    UFUNCTION(BlueprintCallable, Category="Kerbside|Homes") bool Put(const FString& Home, const FVector& At, const TArray<float>& Hangs);
    /** One piece in the world. Pure. */
    static FTransform Stands(const FVector& At, TConstArrayView<float> N, float ImportYaw);
};

/**
 * The curtains of the homes' windows, near and far: always there, whether a home's rooms stand or not, so that nothing changes in a window as
 * one comes nearer (docs/230-homes.md). A few shared lengths, each one instanced component a cloth.
 */
UCLASS()
class KERBSIDEWORLD_API UKerbsideHomeCurtains : public UTickableWorldSubsystem
{
    GENERATED_BODY()
public:
    /** From how far they hang, and from how far they are taken down: further than a window is more than a few pixels. */
    static constexpr double HangCm = 60000.0, DropCm = 70000.0;
    static constexpr int32 HomesAFrame = 3;
    virtual void OnWorldBeginPlay(UWorld& World) override;
    virtual void Tick(float Dt) override;
    virtual TStatId GetStatId() const override;
    virtual void Deinitialize() override;
    FString Told() const;

private:
    void Hang(int32 Which);
    void Drop(int32 Which);
    UPROPERTY() TObjectPtr<UKerbsideHomeCurtainList> List;
    UPROPERTY() TArray<TObjectPtr<UInstancedStaticMeshComponent>> Parts;
    TSharedPtr<FStreamableHandle> Coming;
    TMap<int32, TArray<TPair<int32, TArray<FPrimitiveInstanceId>>>> Up;
    TWeakObjectPtr<AActor> Keeper;
    TArray<int32> Todo;
    bool bReady = false;
    float Until = 0.f;
};
