#include "KerbsideWaterWaves.h"

#include "GerstnerWaterWaves.h"
#include "WaterBodyActor.h"

float UKerbsideWaterWaves::SetChop(AWaterBody* Body, int32 NumWaves, int32 Seed, float Randomness,
                                   float MinWavelength, float MaxWavelength, float WavelengthFalloff,
                                   float MinAmplitude, float MaxAmplitude, float AmplitudeFalloff,
                                   float WindAngleDeg, float DirectionAngularSpreadDeg,
                                   float SmallWaveSteepness, float LargeWaveSteepness, float SteepnessFalloff)
{
    if (!Body) return 0.f;
    UGerstnerWaterWaves* Waves = NewObject<UGerstnerWaterWaves>(Body, NAME_None, RF_Transactional);
    UGerstnerWaterWaveGeneratorSimple* Gen = NewObject<UGerstnerWaterWaveGeneratorSimple>(Waves, NAME_None, RF_Transactional);
    Gen->NumWaves = FMath::Clamp(NumWaves, 1, 128);
    Gen->Seed = Seed;
    Gen->Randomness = Randomness;
    Gen->MinWavelength = MinWavelength;
    Gen->MaxWavelength = MaxWavelength;
    Gen->WavelengthFalloff = WavelengthFalloff;
    Gen->MinAmplitude = MinAmplitude;
    Gen->MaxAmplitude = MaxAmplitude;
    Gen->AmplitudeFalloff = AmplitudeFalloff;
    Gen->WindAngleDeg = WindAngleDeg;
    Gen->DirectionAngularSpreadDeg = DirectionAngularSpreadDeg;
    Gen->SmallWaveSteepness = SmallWaveSteepness;
    Gen->LargeWaveSteepness = LargeWaveSteepness;
    Gen->SteepnessFalloff = SteepnessFalloff;
    Waves->GerstnerWaveGenerator = Gen;
    Waves->RecomputeWaves(/*bAllowBPScript=*/false);
    Body->Modify();
    Body->SetWaterWaves(Waves);
    return Waves->GetMaxWaveHeight();
}
