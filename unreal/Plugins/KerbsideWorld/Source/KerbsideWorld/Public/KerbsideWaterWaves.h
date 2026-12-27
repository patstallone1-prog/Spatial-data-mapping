#pragma once

#include "CoreMinimal.h"
#include "Kismet/BlueprintFunctionLibrary.h"
#include "KerbsideWaterWaves.generated.h"

class AWaterBody;

/** The bay's waves, set from the import script (water_setup.py): the engine keeps a wave set's
 *  generator out of reach of Python, so the chop is made here, on the body itself. */
UCLASS()
class KERBSIDEWORLD_API UKerbsideWaterWaves : public UBlueprintFunctionLibrary
{
    GENERATED_BODY()

public:
    /** Gerstner waves on `Body` from the simple generator's ranges (centimetres, degrees). Returns
     *  the highest a wave reaches (cm), 0 if nothing was set. */
    UFUNCTION(BlueprintCallable, Category="Kerbside|Water")
    static float SetChop(AWaterBody* Body, int32 NumWaves, int32 Seed, float Randomness,
                         float MinWavelength, float MaxWavelength, float WavelengthFalloff,
                         float MinAmplitude, float MaxAmplitude, float AmplitudeFalloff,
                         float WindAngleDeg, float DirectionAngularSpreadDeg,
                         float SmallWaveSteepness, float LargeWaveSteepness, float SteepnessFalloff);

    /** An ocean body drawn over Size (cm), about where it stands, everywhere but inside its spline:
     *  in Unreal an ocean's spline is an island. (Left alone it is 512 m about the zone's middle.) */
    UFUNCTION(BlueprintCallable, Category="Kerbside|Water")
    static bool SpreadBay(AWaterBody* Body, FVector2D Size);
};
