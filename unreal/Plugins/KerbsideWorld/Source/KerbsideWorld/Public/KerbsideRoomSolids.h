#pragma once

#include "CoreMinimal.h"
#include "Components/PrimitiveComponent.h"
#include "GameFramework/Actor.h"
#include "KerbsideRoomSolids.generated.h"

class AKerbsideDoors;
class UBodySetup;

/**
 * What stands in one building's rooms, as boxes whoever walks is stopped by (tools/unreal/room_solids.mjs). Nothing of it is
 * drawn, and only walkers meet it: what is looked at, aimed at or let fall goes on to the furniture itself.
 */
UCLASS()
class KERBSIDEWORLD_API UKerbsideSolidsComponent : public UPrimitiveComponent
{
    GENERATED_BODY()
public:
    UKerbsideSolidsComponent(const FObjectInitializer& ObjectInitializer);

    /** Six numbers a box: its middle and its whole size, cm; all turned by Yaw. */
    UPROPERTY(VisibleAnywhere, Category="Kerbside|Rooms") TArray<float> Boxes;
    UPROPERTY(VisibleAnywhere, Category="Kerbside|Rooms") float Yaw = 0.f;

    virtual UBodySetup* GetBodySetup() override;
    virtual FBoxSphereBounds CalcBounds(const FTransform& LocalToWorld) const override;

private:
    /** Made from the boxes when it is first asked for, never saved. */
    UPROPERTY(Transient, DuplicateTransient) TObjectPtr<UBodySetup> Body;
};

/** A tile's rooms' furniture as boxes, a component a building. */
UCLASS()
class KERBSIDEWORLD_API AKerbsideRoomSolids : public AActor
{
    GENERATED_BODY()
public:
    AKerbsideRoomSolids();

    UPROPERTY(VisibleAnywhere, Category="Kerbside|Rooms") TArray<TObjectPtr<UKerbsideSolidsComponent>> Buildings;

    /** One building's: six numbers a box, as UKerbsideSolidsComponent has them. Returns how many boxes. */
    UFUNCTION(BlueprintCallable, Category="Kerbside|Rooms") int32 AddBuilding(const TArray<float>& Boxes, float YawDegrees);

    /** A hung door judged again: the one of Doors within 20 cm of At given its state and ramp. Whether there was one, and it changed. */
    UFUNCTION(BlueprintCallable, Category="Kerbside|Rooms") static bool JudgeDoor(AKerbsideDoors* Doors, FVector At, FName State, FVector Ramp, bool& bChanged);
};
