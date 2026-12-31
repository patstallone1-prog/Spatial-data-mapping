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

/** What one frame that took too long was doing, as far as the engine can say. */
struct FKerbsideStop
{
    float Ms = 0.f, GameMs = 0.f, RenderMs = 0.f, RhiMs = 0.f, GpuMs = 0.f, GcMs = 0.f;
    int32 Loading = 0;          // packages still being read
    int32 TilesIn = 0;          // tiles put into the world in that frame
    int32 TilesOut = 0;         // and taken out
    int32 Shaders = 0;          // pipelines being made
    /** The likeliest cause, in a word or two. Pure. */
    FString Cause() const;
};

/**
 * Keeps the city moving on the machine it is on. Unreal starts every project at its finest
 * settings, and on a laptop's graphics this city then drew seven or eight frames a second, each
 * press of a key answered a long moment late. Here the detail of the light, the shadows and the
 * picture's own resolution step down (never the city's textures or what is in it) until frames
 * come at the pace asked, and back up where there is room to spare. The step found is kept for the
 * next time. ``-KerbsideQuality=<0..5>`` holds one (0 the finest); KerbsideQuality in the console.
 *
 * It also writes down every frame that stopped (longer than StopMs): how long each part of the
 * engine took and what was going on -- tiles coming in, memory cleared, shaders made -- as a log
 * line and a bookmark in an Unreal Insights trace. KerbsideStops in the console sums them up;
 * tools/unreal/freezes.py runs a walk with a trace and says what every stop was, function by
 * function.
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
    /** A frame longer than this (ms) is a stop, and is written down. */
    UPROPERTY(Config) float StopMs = 80.f;
    /** The step to start at. */
    UPROPERTY(Config) int32 Step = 2;

    /** The step to be at next: finer, coarser or the same. SinceChange: seconds at this one; Floor: the finest step found too slow here, or -1. */
    static int32 NextStep(int32 Now, float MeanMs, float WantedMs, float SinceChange, int32 Floor);
    /** Whether the engine's fine bounced light is on at a step (not at the last two): a room lit by it needs its own there. Pure. */
    static bool FineLight(int32 At);
    void Hold(int32 At);

    virtual bool ShouldCreateSubsystem(UObject* Outer) const override;
    virtual void OnWorldBeginPlay(UWorld& World) override;
    virtual void Deinitialize() override;
    virtual void Tick(float DeltaTime) override;
    /** The stops so far by cause: how many, and how long in all. */
    FString StopsSoFar() const;
    virtual TStatId GetStatId() const override;

private:
    void Apply(int32 At);

    FKerbsidePaceWindow Window;
    float Settling = 0.f;
    float SinceChange = 0.f;
    int32 TooSlow = INDEX_NONE;
    int32 Hitches = 0;

    /** No clearing of memory while a mesh's light shape is being built (the editor's own work): clearing would wait for it. */
    void ClearWhenQuiet(float DeltaTime);
    float BuildingFor = 0.f;
    bool bClearingHeld = false;

    void NoteFrame(float Seconds);
    struct FCauseCount { int32 Times = 0; float Ms = 0.f, Worst = 0.f; };
    TMap<FString, FCauseCount> Stops;
    double GcFrom = 0.0;
    float GcMs = 0.f, Played = 0.f;
    int32 TilesIn = 0, TilesOut = 0;
    FDelegateHandle GcBefore, GcAfter, TileIn, TileOut;
    /** Memory no longer used, given back at quiet moments. */
    TSharedPtr<struct FKerbsideTrim> Trim;
    bool bHeld = false;
};
