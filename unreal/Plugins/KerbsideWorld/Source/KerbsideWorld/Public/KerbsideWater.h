#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "KerbsideWater.generated.h"

/**
 * One body of water the export traced (tools/unreal/water_outlines.mjs): the bay's shore or a
 * pond's, and its still surface. Unreal's Water plugin draws the water, its waves and the view
 * under it (water_setup.py); this is where the walker swims, which needs no plugin.
 */
USTRUCT(BlueprintType)
struct KERBSIDEWORLD_API FKerbsideWaterBody
{
    GENERATED_BODY()
    /** The shore, world X/Y in centimetres, counter-clockwise. */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Water") TArray<FVector2D> Outline;
    /** The still surface, world Z in centimetres. */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Water") float SurfaceZ = 0.f;
    /** "ocean" or "lake". */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Water") FName Kind = TEXT("lake");
    FBox2D Bounds = FBox2D(ForceInit);
};

/** The city's water bodies; any number per world (one per import). */
UCLASS()
class KERBSIDEWORLD_API AKerbsideWaterLevels : public AActor
{
    GENERATED_BODY()
public:
    AKerbsideWaterLevels();
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Water") TArray<FKerbsideWaterBody> Bodies;
    UFUNCTION(BlueprintCallable, Category="Kerbside|Water")
    void AddBody(const TArray<FVector2D>& Outline, float SurfaceZ, FName Kind);
    /** The still surface over Point in any Kerbside water of World; false on land. */
    static bool SurfaceAt(const UWorld* World, const FVector2D& Point, float& OutSurfaceZ);
    /** Even-odd test: whether P is inside the closed Outline. */
    static bool Inside(const TArray<FVector2D>& Outline, const FVector2D& P);
    /** How much of a body standing from BottomZ to TopZ is under SurfaceZ: 0 dry, 1 under. */
    static float Immersion(float SurfaceZ, float BottomZ, float TopZ);
    virtual void BeginPlay() override;
    virtual void EndPlay(const EEndPlayReason::Type Reason) override;
private:
    void Prepare();
    static TArray<TWeakObjectPtr<AKerbsideWaterLevels>> Live;
};

/**
 * The walker's movement: Unreal's own swimming wherever the body is deep enough in Kerbside water.
 * Past SwimFromDepth the walker gets a water physics volume and CharacterMovement swims (its
 * buoyancy, fluid friction and swim speed); back under LeaveAtDepth -- the shallows, the slip --
 * the volume goes and it walks out. Looking down while swimming dives (AKerbsideWalker).
 */
UCLASS()
class KERBSIDEWORLD_API UKerbsideMovement : public UCharacterMovementComponent
{
    GENERATED_BODY()
public:
    UKerbsideMovement();
    /** Swim once this much of the body is under water (wading in the shallows stays walking). */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Water") float SwimFromDepth = 0.55f;
    /** Stop swimming when less than this is under (a step out onto the beach or a slip). */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Water") float LeaveAtDepth = 0.3f;
    /** How much of the body is under Kerbside water now, 0..1. */
    UFUNCTION(BlueprintCallable, Category="Kerbside|Water") float KerbsideImmersion() const;
    virtual float ImmersionDepth() const override;
    /** Ground is stepped up onto this high (cm); everything else as high as a kerb (MaxStepHeight). One sheet of ground
        ends over another, or over the bare terrain some 41 cm under it, and that edge has no side to be seen: you walked on the spot against nothing. */
    static constexpr float GroundStepCm = 46.f;
    virtual bool StepUp(const FVector& GravDir, const FVector& Delta, const FHitResult& Hit, FStepDownResult* OutStepDownResult = nullptr) override;
    /** A tread's edge is as good as the tread. On a box the engine is told the face that looks up; on a triangle mesh, which every home's stair
        is, the first triangle it met, the riser or the tread's underside: it took the edge for a wall, and nobody got up a stair (2 January 2027). */
    virtual bool IsWalkable(const FHitResult& Hit) const override;
    /** Whether what was hit there, under the middle of the body, is the edge of something level, a hand's breadth deep. */
    static bool IsTreadEdge(const UWorld* World, const AActor* Who, const FHitResult& Hit);
    /** Whether what stops feet at FeetZ is ground, with ground to stand on past its edge no higher than GroundStepCm. */
    static bool IsGroundLedge(const UWorld* World, const AActor* Who, const FHitResult& Hit, const FVector& Way, double FeetZ);
    virtual void TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction) override;
private:
    UPROPERTY(Transient) TObjectPtr<class APhysicsVolume> WaterVolume;
    bool bInKerbsideWater = false;
};
