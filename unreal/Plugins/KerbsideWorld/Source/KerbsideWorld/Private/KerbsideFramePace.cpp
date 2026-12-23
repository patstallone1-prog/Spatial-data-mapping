#include "KerbsideFramePace.h"

#include "Engine/World.h"
#include "HAL/IConsoleManager.h"
#include "Misc/App.h"
#include "Misc/CommandLine.h"
#include "Misc/ConfigCacheIni.h"
#include "Misc/Parse.h"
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

bool UKerbsideFramePace::ShouldCreateSubsystem(UObject* Outer) const
{
    const UWorld* World = Cast<UWorld>(Outer);
    return Super::ShouldCreateSubsystem(Outer) && World && World->IsGameWorld() && !IsRunningCommandlet();
}

void UKerbsideFramePace::OnWorldBeginPlay(UWorld& World)
{
    Super::OnWorldBeginPlay(World);
    int32 Asked = INDEX_NONE;
    if (FParse::Value(FCommandLine::Get(), TEXT("KerbsideQuality="), Asked)) Hold(Asked);
    else Apply(FMath::Clamp(Step, 0, Steps - 1));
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
    Scalability::SetQualityLevels(Levels);
    Window = {};
    Settling = 0.f;
    SinceChange = 0.f;
    UE_LOG(LogTemp, Display, TEXT("Kerbside pace: step %d (picture %.0f%%, light %d, shadows %d)"), At, To.Resolution, To.Light, To.Shadow);
}

void UKerbsideFramePace::Tick(float DeltaTime)
{
    Super::Tick(DeltaTime);
    // (The world's own delta is capped and scaled: the time a frame really took.)
    const float Took = static_cast<float>(FApp::GetDeltaTime());
    SinceChange += Took;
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
