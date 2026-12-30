#pragma once

#include "CoreMinimal.h"
#include "Kismet/BlueprintFunctionLibrary.h"
#include "KerbsideWaterWaves.generated.h"

class AWaterBody;
class AWaterZone;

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
     *  in Unreal an ocean's spline is an island. (Left alone it is 512 m about the zone's middle.)
     *  After DrawIn; false if the water does not lie over its zone. */
    UFUNCTION(BlueprintCallable, Category="Kerbside|Water")
    static bool SpreadBay(AWaterBody* Body, FVector2D Size);

    /** The zone that draws a water body, set by name; false if the body is not in it afterwards. (Left to look, a body
     *  laid where a zone was just taken up stays tied to that one, and nothing draws it.) */
    UFUNCTION(BlueprintCallable, Category="Kerbside|Water")
    static bool DrawIn(AWaterBody* Body, AWaterZone* Zone);

    /** A tile's ground, painted blue where the map has water and lying two centimetres under the sea,
     *  let down there by DownCm to a sea bed the colour of wet sand (tools/unreal/seabed.mjs does the
     *  same to a new export). Returns the corners let down; 0: no water in it, or done before. */
    UFUNCTION(BlueprintCallable, Category="Kerbside|Water")
    static int32 SinkWaterGround(class UStaticMesh* Mesh, float DownCm = 300.f, float ShoreCm = 60.f);

    /** A pier's deck, a quay's or a dock's, that dips under the sea where the ground it was draped on does:
     *  what of it lies lower than LeastCm is brought up to it. Returns the corners brought up; -1: no shape. */
    UFUNCTION(BlueprintCallable, Category="Kerbside|Water")
    static int32 LiftDeck(class UStaticMesh* Mesh, float LeastCm = 50.f);
};
