#include "KerbsideTrim.h"
#include "KerbsideMetal.h"
#include "KerbsidePlay.h"

#include "Async/Async.h"
#include "Engine/Engine.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/Pawn.h"
#include "GameFramework/PlayerController.h"
#include "HAL/FileManager.h"
#include "HAL/PlatformMemory.h"
#include "HAL/UnrealMemory.h"
#include "Misc/App.h"
#include "Misc/CommandLine.h"
#include "Misc/FileHelper.h"
#include "Misc/Parse.h"
#include "Misc/Paths.h"
#include "UObject/UObjectGlobals.h"
#include <atomic>

namespace
{
/** Faster than a walk (cm/s): driving, running, a bus. */
constexpr float Walking = 200.f;
/** The spare pages are given back beside the game; how it went, for the line. */
std::atomic<bool> bSpareRuns{false};
std::atomic<float> SpareMs{0.f}, SpareMB{0.f};
}

const TCHAR* FKerbsideTrim::Due(const FKerbsideMoment& M)
{
    if (M.Calm < CalmSeconds) return nullptr;
    if (M.bAway && !M.bAwayDone) return TEXT("away");
    if (M.SinceTrim < EverySeconds) return nullptr;
    if (M.bPhone) return TEXT("phone");
    return M.bGone ? TEXT("squares gone") : nullptr;
}

float FKerbsideTrim::FootprintMB()
{
    // (On a Mac this is phys_footprint: what the Mac counts as the game's, in memory or swapped out.)
    return float(FPlatformMemory::GetStats().UsedPhysical / 1048576.0);
}

void FKerbsideTrim::Begin()
{
    bOff = FParse::Param(FCommandLine::Get(), TEXT("KerbsideNoTrim"));
    bWrite = FParse::Param(FCommandLine::Get(), TEXT("KerbsideMemory"));
    if (!bWrite) return;
    File = FPaths::Combine(FPaths::ProjectSavedDir(), TEXT("Logs"), TEXT("KerbsideMemory.csv"));
    FFileHelper::SaveStringToFile(TEXT("time,seconds,what,before_mb,footprint_mb,metal_mb,blocks_made,block_mb,frames,over_100_ms,longest_ms,fastest_kmh,steps\n"), *File);
}

void FKerbsideTrim::Write(const TCHAR* What, float Was, const FString& Did) const
{
    const float Is = FootprintMB();
    UE_LOG(LogTemp, Display, TEXT("Kerbside memory: %s, %.0f -> %.0f MB (graphics %.0f MB)%s"), What, Was, Is, KerbsideMetal::HeldMB(), *Did);
    if (!bWrite) return;
    FFileHelper::SaveStringToFile(FString::Printf(TEXT("%s,%.0f,%s,%.0f,%.0f,%.0f,%d,%d,%d,%d,%.0f,%.0f,%s\n"), *FDateTime::Now().ToString(TEXT("%H:%M:%S")),
        FApp::GetCurrentTime() - From, What, Was, Is, KerbsideMetal::HeldMB(), KerbsideMetal::BlocksMade(), KerbsideMetal::BlockMB(), Frames.Count, Frames.Over100, Frames.LongestMs, Frames.FastestCm * .036f, *Did),
        *File, FFileHelper::EEncodingOptions::AutoDetect, &IFileManager::Get(), FILEWRITE_Append);
}

void FKerbsideTrim::Tick(UWorld& World, float Seconds, int32 Tiles, int32 Left)
{
    if (bFirst) { bFirst = false; From = FApp::GetCurrentTime(); }
    const APlayerController* Player = World.GetFirstPlayerController();
    const APawn* Pawn = Player ? Player->GetPawn() : nullptr;
    const FVector At = Pawn ? Pawn->GetActorLocation() : Last;
    const double Gone = FVector::Dist(At, Last);
    const bool bFast = Seconds > 0.f && Gone > Walking * Seconds;
    Last = At;
    if (bWrite)
    {
        // By the clock: the engine tells no frame longer than .4 s. (A jump across the city is no speed.)
        const double Clock = FPlatformTime::Seconds();
        const float Took = FrameAt > 0.0 ? float(Clock - FrameAt) : 0.f;
        FrameAt = Clock;
        ++Frames.Count;
        Frames.Over100 += Took > .1f;
        Frames.LongestMs = FMath::Max(Frames.LongestMs, Took * 1000.f);
        if (Took > 0.f && Gone < 2000.0) Frames.FastestCm = FMath::Max(Frames.FastestCm, float(Gone / Took));
        if ((SinceLine += Took) >= (Frames.FastestCm > 800.f ? 5.f : 30.f)) { SinceLine = 0.f; Write(TEXT("line"), FootprintMB(), FString()); Frames = FFrames(); }
    }
    if (bOff) return;
    Now.bGone |= Left > 0;
    Now.SinceTrim += Seconds;
    Now.Calm = Tiles > 0 || bFast || IsAsyncLoading() ? 0.f : Now.Calm + Seconds;
    Now.bAway = !FApp::HasFocus();
    if (!Now.bAway) Now.bAwayDone = false;
    const TActorIterator<AKerbsidePlay> Play(&World);
    const bool bPhone = Play && Play->IsPhoneOut();
    Now.bPhone |= bPhone && !bPhoneWas;
    bPhoneWas = bPhone;
    // Begun, and then the player drove off or a square came: the rest waits for the next calm.
    if (Step < Done) { if (Now.Calm > 0.f && (Wait -= Seconds) <= 0.f) Run(); return; }
    Why = Due(Now);
    if (!Why) return;
    Before = FootprintMB();
    Steps.Reset();
    Step = Clear;
    Wait = 0.f;
}

void FKerbsideTrim::Run()
{
    const uint8 This = Step++;
    Wait = .25f;
    if (bTooLong[This] && !Now.bAway) return;
    const double Began = FPlatformTime::Seconds();
    switch (This)
    {
    case Clear:
        // The engine clears up by itself after squares have gone, in slices. All at once holds the picture: only with nobody looking.
        // And once only: were the player to go on with the window behind another (a photo run does), every square left would have to be read again on the way back.
        if (!Now.bAway || Now.bAwayDone || !GEngine) return;
        GEngine->ForceGarbageCollection(true);
        Steps += TEXT(" cleared;");
        Wait = 1.f;     // (done by the engine in the next frame; what was drawn with goes a few after)
        return;
    case Allocator:
        // The engine does this itself after a clear-up, but before the drawing threads have let go of what they had.
        FMemory::Trim(true);
        Steps += FString::Printf(TEXT(" allocator %.1f ms;"), (FPlatformTime::Seconds() - Began) * 1000.0);
        break;
    case Spare:
        if (bSpareRuns.exchange(true)) return;
        AsyncTask(ENamedThreads::AnyBackgroundThreadNormalTask, []
        {
            const double Start = FPlatformTime::Seconds();
            SpareMB = float(KerbsideMetal::GiveBackSpare() / 1048576.0);
            SpareMs = float((FPlatformTime::Seconds() - Start) * 1000.0);
            bSpareRuns = false;
        });
        Wait = 1.f;     // (so that the line has it)
        break;
    case Say:
        if (!bSpareRuns) Steps += FString::Printf(TEXT(" spare pages %.1f MB, %.1f ms beside the game"), SpareMB.load(), SpareMs.load());
        Write(Why, Before, Steps);
        Now.SinceTrim = 0.f;
        Now.bGone = Now.bPhone = false;
        Now.bAwayDone = Now.bAway;
        return;         // (the line itself is not judged: it is written for whoever measures)
    default: return;
    }
    bTooLong[This] |= (FPlatformTime::Seconds() - Began) * 1000.0 > MostMs;
}
