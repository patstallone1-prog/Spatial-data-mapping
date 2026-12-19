#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "KerbsideCrowdActors.generated.h"

/** One lane line from the exporter's lanes.json (tools/unreal/crowd_setup.py traces it onto the ground). */
USTRUCT(BlueprintType)
struct KERBSIDECROWD_API FKerbsideLane
{
    GENERATED_BODY()
    /** World cm, on the imported ground. */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Crowd") TArray<FVector> Points;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Crowd") float WidthCm = 350.f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Crowd") int32 Lanes = 1;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Crowd") bool bOneWay = false;
    /** vehicle, pedestrian or cycle: the ZoneGraph tag its lanes carry. */
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Crowd") FName Use = "pedestrian";
};

/**
 * The city's lanes as ZoneGraph shapes, one spline shape per street, sidewalk, path, crossing
 * and cycleway, with a lane profile for its use and width (registered in the project's ZoneGraph
 * settings as KerbsideVehicle<N>/KerbsideOneWay<N>/KerbsidePedestrian/KerbsideCycle, tagged
 * Vehicle, Pedestrian or Cycle). The editor builds ZoneGraph data from them; Mass crowds and
 * traffic move along it (their spawners and StateTree behaviour are authored in the editor).
 */
UCLASS(Blueprintable)
class KERBSIDECROWD_API AKerbsideLaneNetwork : public AActor
{
    GENERATED_BODY()
public:
    AKerbsideLaneNetwork();
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category="Kerbside|Crowd") TArray<TObjectPtr<class UZoneShapeComponent>> Shapes;
    /** Editor import: replaces every shape. Returns how many were made. */
    UFUNCTION(BlueprintCallable, Category="Kerbside|Crowd") int32 BuildLanes(const TArray<FKerbsideLane>& Lanes);
    /** The lane profile name for a lane (KerbsideCrowdTests and crowd_setup.py read the same rule). */
    UFUNCTION(BlueprintPure, Category="Kerbside|Crowd") static FName ProfileName(const FKerbsideLane& Lane);
};

/**
 * Places a person can use -- benches, shelters, cafe tables, play equipment -- as Smart Objects
 * (the catalogue's interactions: sit, shelter, wait, read, use, play), one component per place
 * with the definition for its use. A StateTree's "find smart object" then sends people to sit
 * on real benches and wait under real shelters.
 */
UCLASS(Blueprintable)
class KERBSIDECROWD_API AKerbsideSpots : public AActor
{
    GENERATED_BODY()
public:
    AKerbsideSpots();
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category="Kerbside|Crowd") TArray<TObjectPtr<class USmartObjectComponent>> Spots;
    UFUNCTION(BlueprintCallable, Category="Kerbside|Crowd") int32 PlaceSpots(const TArray<FTransform>& At, class USmartObjectDefinition* Definition);
};
