#pragma once

#include "CoreMinimal.h"
#include "Subsystems/WorldSubsystem.h"
#include "KerbsideFramePace.generated.h"

/** The frame times the pace is judged by, a few seconds at a time. */
struct FKerbsidePaceWindow
{
    float Seconds = 0.f;
    int32 Frames = 0;
    void Add(float DeltaSeconds) { Seconds += DeltaSeconds; ++Frames; }
    float MeanMs() const { return Frames ? 1000.f * Seconds / Frames : 0.f; }
};

/**
 * Keeps the city moving on the machine it is on. Unreal starts every project at its finest
 * settings, and on a laptop's graphics this city then drew seven or eight frames a second, each
 * press of a key answered a long moment late. Here the detail of the light, the shadows and the
 * picture's own resolution step down (never the city's textures or what is in it) until frames
 * come at the pace asked, and back up where there is room to spare. The step found is kept for the
 * next time. ``-KerbsideQuality=<0..5>`` holds one (0 the finest); KerbsideQuality in the console.
 */
UCLASS(Config=Game)
class KERBSIDEWORLD_API UKerbsideFramePace : public UTickableWorldSubsystem
{
    GENERATED_BODY()

public:
    static constexpr int32 Steps = 6;

    /** Frames a second to keep. */
    UPROPERTY(Config) float WantedFps = 30.f;
    /** No faster than this, so a machine with room to spare is not kept hot for nothing. */
    UPROPERTY(Config) float FastestFps = 60.f;
    /** The step to start at. */
    UPROPERTY(Config) int32 Step = 2;

    /** The step to be at next: finer, coarser or the same. SinceChange: seconds at this one; Floor: the finest step found too slow here, or -1. */
    static int32 NextStep(int32 Now, float MeanMs, float WantedMs, float SinceChange, int32 Floor);
    void Hold(int32 At);

    virtual bool ShouldCreateSubsystem(UObject* Outer) const override;
    virtual void OnWorldBeginPlay(UWorld& World) override;
    virtual void Tick(float DeltaTime) override;
    virtual TStatId GetStatId() const override;

private:
    void Apply(int32 At);

    FKerbsidePaceWindow Window;
    float Settling = 0.f;
    float SinceChange = 0.f;
    int32 TooSlow = INDEX_NONE;
    int32 Hitches = 0;
    bool bHeld = false;
};
