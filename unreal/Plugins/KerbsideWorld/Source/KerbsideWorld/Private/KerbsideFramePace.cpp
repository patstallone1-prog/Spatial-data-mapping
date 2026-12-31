#include "KerbsideFramePace.h"
#include "KerbsideSteady.h"
#include "KerbsideTrim.h"

#include "DistanceFieldAtlas.h"
#include "Engine/World.h"
#include "HAL/IConsoleManager.h"
#include "Misc/App.h"
#include "Misc/CommandLine.h"
#include "Misc/ConfigCacheIni.h"
#include "Misc/Parse.h"
#include "PipelineStateCache.h"
#include "ProfilingDebugging/MiscTrace.h"
#include "RenderTimer.h"
#include "DynamicRHI.h"
#include "UObject/UObjectGlobals.h"
#include "RHIGlobals.h"
#include "RenderUtils.h"
#include "Scalability.h"

namespace
{
    struct FStep { float Resolution; int32 Light, Reflection, Shadow, Effects, Post, Foliage, Shading; };
    // The picture's resolution is what the engine's upscaler (TSR) draws from; the window's own
    // is always full. Light never falls below 1: 0 turns bounced light off, another city.
    constexpr FStep Ladder[UKerbsideFramePace::Steps] = {
        {100.f, 3, 3, 3, 3, 3, 3, 3},
        { 77.f, 3, 3, 3, 2, 3, 3, 3},
        { 67.f, 2, 2, 2, 2, 2, 3, 2},
        { 59.f, 2, 1, 2, 1, 2, 2, 2},
        { 50.f, 1, 1, 1, 1, 1, 2, 2},
        { 42.f, 1, 1, 1, 1, 1, 1, 1},
    };
    /** Loading, compiling and a dragged window are not the city's pace. */
    constexpr float HitchSeconds = .4f;
    constexpr float WindowSeconds = 4.f;
    constexpr float SettleSeconds = 3.f;
    constexpr float FinerAfterSeconds = 45.f;

    FAutoConsoleCommandWithWorldAndArgs QualityCommand(TEXT("KerbsideQuality"),
        TEXT("KerbsideQuality <0..5>: hold the city's drawing at one step (0 the finest); with none, find its own again."),
        FConsoleCommandWithWorldAndArgsDelegate::CreateStatic([](const TArray<FString>& Args, UWorld* World)
        {
            if (UKerbsideFramePace* Pace = World ? World->GetSubsystem<UKerbsideFramePace>() : nullptr)
                Pace->Hold(Args.Num() ? FCString::Atoi(*Args[0]) : INDEX_NONE);
        }));
    FAutoConsoleCommandWithWorldAndArgs StopsCommand(TEXT("KerbsideStops"),
        TEXT("KerbsideStops: the frames that stopped so far, by what they were doing."),
        FConsoleCommandWithWorldAndArgsDelegate::CreateStatic([](const TArray<FString>&, UWorld* World)
        {
            if (UKerbsideFramePace* Pace = World ? World->GetSubsystem<UKerbsideFramePace>() : nullptr)
                UE_LOG(LogTemp, Display, TEXT("%s"), *Pace->StopsSoFar());
        }));
}

FString FKerbsideStop::Cause() const
{
    // The part that took the frame first, then what that part was busy with.
    if (GcMs > Ms * .3f) return TEXT("clearing memory");
    const float Most = FMath::Max(FMath::Max(GameMs, RenderMs), FMath::Max(RhiMs, GpuMs));
    if (Shaders > 0 && (Most == RhiMs || Most == RenderMs || Most < Ms * .5f)) return TEXT("making shaders");
    if (Most < Ms * .5f) return TEXT("waiting on the machine");   // none of ours: the disk, memory, another program
    if (Most == GpuMs) return TEXT("drawing");
    if (Most == GameMs) return TilesIn > 0 ? TEXT("putting a tile in") : TilesOut > 0 ? TEXT("taking a tile out") : Loading > 0 ? TEXT("reading a tile") : TEXT("the game's own work");
    return TilesIn > 0 || Loading > 0 ? TEXT("sending a tile to the graphics") : TEXT("setting up the picture");
}

int32 UKerbsideFramePace::NextStep(int32 Now, float MeanMs, float WantedMs, float SinceChange, int32 Floor)
{
    if (MeanMs <= 0.f) return Now;
    if (MeanMs > WantedMs * 1.12f)
    {
        // Far too slow: two at once, so a slow machine is not kept waiting through each.
        return FMath::Min(Now + (MeanMs > WantedMs * 2.f ? 2 : 1), Steps - 1);
    }
    // Finer only with a good deal to spare, after a while, and never back to one found too slow.
    if (MeanMs < WantedMs * .6f && SinceChange > FinerAfterSeconds && Now > 0 && Now - 1 > Floor) return Now - 1;
    return Now;
}

bool UKerbsideFramePace::FineLight(int32 At) { return Ladder[FMath::Clamp(At, 0, Steps - 1)].Light >= 2; }

bool UKerbsideFramePace::ShouldCreateSubsystem(UObject* Outer) const
{
    const UWorld* World = Cast<UWorld>(Outer);
    return Super::ShouldCreateSubsystem(Outer) && World && World->IsGameWorld() && !IsRunningCommandlet();
}

void UKerbsideFramePace::OnWorldBeginPlay(UWorld& World)
{
    Super::OnWorldBeginPlay(World);
    int32 Asked = INDEX_NONE;
    Trim = MakeShared<FKerbsideTrim>();
    Trim->Begin();
    GcBefore = FCoreUObjectDelegates::GetPreGarbageCollectDelegate().AddWeakLambda(this, [this]() { GcFrom = FPlatformTime::Seconds(); });
    GcAfter = FCoreUObjectDelegates::GetPostGarbageCollect().AddWeakLambda(this, [this]() { GcMs += static_cast<float>((FPlatformTime::Seconds() - GcFrom) * 1000.0); });
    TileIn = FWorldDelegates::LevelAddedToWorld.AddWeakLambda(this, [this](ULevel* Level, UWorld* In) { if (In == GetWorld()) { ++TilesIn; if (Level) FKerbsideSteady::Square(*Level); } });
    TileOut = FWorldDelegates::LevelRemovedFromWorld.AddWeakLambda(this, [this](ULevel*, UWorld* In) { if (In == GetWorld()) ++TilesOut; });
    if (FParse::Value(FCommandLine::Get(), TEXT("KerbsideQuality="), Asked)) Hold(Asked);
    else Apply(FMath::Clamp(Step, 0, Steps - 1));
    FKerbsideSteady::Begin(World);
    UE_LOG(LogTemp, Display, TEXT("Kerbside pace: %s, Nanite %s"), *GRHIAdapterName, UseNanite(GMaxRHIShaderPlatform) ? TEXT("on") : TEXT("off"));
    if (IConsoleVariable* Fastest = IConsoleManager::Get().FindConsoleVariable(TEXT("t.MaxFPS")))
        if (Fastest->GetFloat() <= 0.f) Fastest->Set(FastestFps, ECVF_SetByGameSetting);
}

void UKerbsideFramePace::Hold(int32 At)
{
    bHeld = At >= 0;
    if (bHeld) Apply(FMath::Clamp(At, 0, Steps - 1));
    Window = {};
    Settling = 0.f;
}

void UKerbsideFramePace::Apply(int32 At)
{
    Step = At;
    const FStep& To = Ladder[At];
    Scalability::FQualityLevels Levels = Scalability::GetQualityLevels();
    Levels.ResolutionQuality = To.Resolution;
    Levels.GlobalIlluminationQuality = To.Light;
    Levels.ReflectionQuality = To.Reflection;
    Levels.ShadowQuality = To.Shadow;
    Levels.EffectsQuality = To.Effects;
    Levels.PostProcessQuality = To.Post;
    Levels.FoliageQuality = To.Foliage;
    Levels.ShadingQuality = To.Shading;
    // (Never above the third: past it the smoothing keeps the last picture at twice the width and
    // height, and the pictures' store is sized for a machine with memory of its own.)
    Levels.AntiAliasingQuality = FMath::Min(Levels.AntiAliasingQuality, 2);
    Levels.TextureQuality = FMath::Min(Levels.TextureQuality, 2);
    Scalability::SetQualityLevels(Levels);
    Window = {};
    Settling = 0.f;
    SinceChange = 0.f;
    UE_LOG(LogTemp, Display, TEXT("Kerbside pace: step %d (picture %.0f%%, light %d, shadows %d)"), At, To.Resolution, To.Light, To.Shadow);
}

void UKerbsideFramePace::Deinitialize()
{
    if (Stops.Num()) UE_LOG(LogTemp, Display, TEXT("%s"), *StopsSoFar());
    FCoreUObjectDelegates::GetPreGarbageCollectDelegate().Remove(GcBefore);
    FCoreUObjectDelegates::GetPostGarbageCollect().Remove(GcAfter);
    FWorldDelegates::LevelAddedToWorld.Remove(TileIn);
    FWorldDelegates::LevelRemovedFromWorld.Remove(TileOut);
    Super::Deinitialize();
}

void UKerbsideFramePace::NoteFrame(float Seconds)
{
    Played += Seconds;
    if (Seconds * 1000.f > StopMs)
    {
        FKerbsideStop Stop;
        Stop.Ms = Seconds * 1000.f;
        Stop.GameMs = FPlatformTime::ToMilliseconds(GGameThreadTime);
        Stop.RenderMs = FPlatformTime::ToMilliseconds(GRenderThreadTime);
        Stop.RhiMs = FPlatformTime::ToMilliseconds(GRHIThreadTime);
        Stop.GpuMs = FPlatformTime::ToMilliseconds(RHIGetGPUFrameCycles());
        Stop.GcMs = GcMs; Stop.TilesIn = TilesIn; Stop.TilesOut = TilesOut;
        Stop.Loading = IsAsyncLoading() ? GetNumAsyncPackages() : 0;
        Stop.Shaders = PipelineStateCache::GetNumActivePipelinePrecompileTasks();
        const FString Cause = Stop.Cause();
        FCauseCount& Count = Stops.FindOrAdd(Cause);
        ++Count.Times; Count.Ms += Stop.Ms; Count.Worst = FMath::Max(Count.Worst, Stop.Ms);
        TRACE_BOOKMARK(TEXT("Kerbside stop %.0f ms: %s"), Stop.Ms, *Cause);
        UE_LOG(LogTemp, Display, TEXT("Kerbside stop: %.0f ms at %.1f s, %s (game %.0f, render %.0f, rhi %.0f, gpu %.0f, memory %.0f ms; %d reading, %d tiles in, %d out, %d shaders)"),
               Stop.Ms, Played, *Cause, Stop.GameMs, Stop.RenderMs, Stop.RhiMs, Stop.GpuMs, Stop.GcMs, Stop.Loading, Stop.TilesIn, Stop.TilesOut, Stop.Shaders);
    }
    GcMs = 0.f; TilesIn = TilesOut = 0;
}

FString UKerbsideFramePace::StopsSoFar() const
{
    FString Out = FString::Printf(TEXT("Kerbside stops in %.0f s of play:"), Played);
    if (!Stops.Num()) return Out + TEXT(" none");
    TArray<FString> Causes;
    Stops.GetKeys(Causes);
    Causes.Sort([this](const FString& A, const FString& B) { return Stops[A].Ms > Stops[B].Ms; });
    for (const FString& Cause : Causes)
        Out += FString::Printf(TEXT(" %s %d times (%.0f ms in all, worst %.0f);"), *Cause, Stops[Cause].Times, Stops[Cause].Ms, Stops[Cause].Worst);
    return Out;
}

void UKerbsideFramePace::ClearWhenQuiet(float DeltaTime)
{
    // Memory is cleared of what was left behind while files are read (install_runtime.py turns that on). But in the
    // editor a mesh seen for the first time has its light shape built in the background, up to half a minute long, and
    // clearing waits for one it is to throw away: stops of 0.5 to 6.7 s (docs/184). So not while any is being built,
    // for three minutes at most: then memory matters more.
    static IConsoleVariable* Clearing = IConsoleManager::Get().FindConsoleVariable(TEXT("gc.PerformGCWhileAsyncLoading"));
    if (!Clearing || (!bClearingHeld && Clearing->GetInt() == 0)) return;
    const bool bBuilding = GDistanceFieldAsyncQueue && GDistanceFieldAsyncQueue->GetNumOutstandingTasks() > 0;
    BuildingFor = bBuilding ? BuildingFor + DeltaTime : 0.f;
    const bool bHold = bBuilding && BuildingFor < 180.f;
    if (bHold == bClearingHeld) return;
    bClearingHeld = bHold;
    Clearing->SetWithCurrentPriority(bHold ? 0 : 1);
}

void UKerbsideFramePace::Tick(float DeltaTime)
{
    Super::Tick(DeltaTime);
    ClearWhenQuiet(DeltaTime);
    // (The world's own delta is capped and scaled: the time a frame really took.)
    const float Took = static_cast<float>(FApp::GetDeltaTime());
    SinceChange += Took;
    if (Trim) Trim->Tick(*GetWorld(), Took, TilesIn + TilesOut, TilesOut);
    NoteFrame(Took);
    // A change needs a moment before its frames are its own.
    if (Took > HitchSeconds) { ++Hitches; return; }
    if ((Settling += Took) < SettleSeconds) return;
    Window.Add(Took);
    if (Window.Seconds < WindowSeconds) return;
    const float Mean = Window.MeanMs();
    Window = {};
    if (bHeld)
    {
        // Held at a step: what that step costs here, to choose by.
        UE_LOG(LogTemp, Display, TEXT("Kerbside pace: held at step %d, %.1f ms a frame, %d long stops so far"), Step, Mean, Hitches);
        return;
    }
    const int32 Next = NextStep(Step, Mean, 1000.f / FMath::Max(10.f, WantedFps), SinceChange, TooSlow);
    if (Next == Step) return;
    if (Next > Step) TooSlow = FMath::Max(TooSlow, Next - 1);
    UE_LOG(LogTemp, Display, TEXT("Kerbside pace: %.1f ms a frame at step %d"), Mean, Step);
    Apply(Next);
    // For the next time the city is opened, on this machine only (Saved/Config).
    SaveConfig(CPF_Config, *GGameIni);
}

TStatId UKerbsideFramePace::GetStatId() const
{
    RETURN_QUICK_DECLARE_CYCLE_STAT(UKerbsideFramePace, STATGROUP_Tickables);
}
