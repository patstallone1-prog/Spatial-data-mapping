#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "KerbsideStreetLines.generated.h"

class UMaterialInterface;
class USplineComponent;
class UStaticMesh;
class UStaticMeshComponent;

/** One line painted on a street: where it runs, and the pieces of it that carry no paint. */
USTRUCT(BlueprintType)
struct KERBSIDEWORLD_API FKerbsideStreetLine
{
    GENERATED_BODY()

    /** Points along the line, in the actor's space (cm). */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside") TArray<FVector> Points;
    /** The line is split after each of these points: no paint until the next one. */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside") TArray<int32> Gaps;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside") float WidthCm = 10.f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside") FLinearColor Colour = FLinearColor::White;
};

/**
 * A tile's painted street lines, laid along splines. Each line is one spline, split where its
 * strokes start and end; the strokes are cut as ribbons that follow the curve and are baked into
 * one static mesh, which draws into the ground's virtual texture: paint in the road's surface,
 * not a strip of its own on top. The splines cost nothing in the game; in the editor ShowSplines
 * puts them on the actor to be moved, and Bake lays the paint again.
 */
UCLASS()
class KERBSIDEWORLD_API AKerbsideStreetLines : public AActor
{
    GENERATED_BODY()

public:
    AKerbsideStreetLines();

    UPROPERTY(EditAnywhere, Category="Kerbside") TArray<FKerbsideStreetLine> Lines;
    UPROPERTY(VisibleAnywhere, Category="Kerbside") TObjectPtr<UStaticMeshComponent> Paint;

    /** Points in world cm. */
    UFUNCTION(BlueprintCallable, Category="Kerbside")
    void AddLine(const TArray<FVector>& Points, const TArray<int32>& Gaps, float WidthCm, FLinearColor Colour);

    /** Lay every line's paint into a static mesh asset at PackagePath (or the one already there); returns its triangles. */
    UFUNCTION(BlueprintCallable, Category="Kerbside")
    int32 BakeTo(const FString& PackagePath, UMaterialInterface* Material);

    UFUNCTION(CallInEditor, Category="Kerbside") void ShowSplines();
    UFUNCTION(CallInEditor, Category="Kerbside") void Bake();

    /** The line as a spline: straight where it is straight, its bends rounded within BendCm of each. PointAt gives each of the line's points its index on the spline. */
    static void LaySpline(const FKerbsideStreetLine& Line, USplineComponent& Spline, TArray<int32>* PointAt = nullptr);
    /** The distances along the spline each stroke runs between. */
    static TArray<FVector2D> SplitStrokes(const FKerbsideStreetLine& Line, const USplineComponent& Spline, const TArray<int32>& PointAt);
};
