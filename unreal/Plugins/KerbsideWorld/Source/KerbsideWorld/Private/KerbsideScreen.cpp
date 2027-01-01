#include "Containers/Ticker.h"
#include "Engine/Engine.h"
#include "Engine/GameViewportClient.h"
#include "Framework/Application/SlateApplication.h"
#include "Misc/DelayedAutoRegister.h"
#include "RHIResources.h"
#include "RHICommandList.h"
#include "Rendering/SlateRenderer.h"
#include "RenderingThread.h"
#include "Widgets/SWindow.h"

#if PLATFORM_MAC && !WITH_EDITOR
#include <CoreGraphics/CoreGraphics.h>

/**
 * With the Mac's screen asleep nobody collects the pictures handed to it, and macOS 15 keeps every one: 3.5 MB each, 36 a second (1.3.0, seen 1 January: 8 GB to 18 in
 * 75 seconds, and the Mac full). So while every screen sleeps none is handed over. The city goes on; the first picture after it is the newest.
 */
namespace
{
    std::atomic<bool> bAsleep{ false };

    class FAwakeOnly final : public FRHICustomPresent
    {
    public:
        virtual void OnBackBufferResize() override {}
        virtual bool NeedsNativePresent() override { return !bAsleep; }
        virtual bool Present(FRHIViewport*, IRHICommandContext&, int32&) override { return !bAsleep; }
    };

    bool EveryScreenSleeps()
    {
        CGDirectDisplayID Screens[16];
        uint32_t Many = 0;
        if (CGGetOnlineDisplayList(16, Screens, &Many) != kCGErrorSuccess || Many == 0) return false;
        for (uint32_t I = 0; I < Many; ++I) if (!CGDisplayIsAsleep(Screens[I])) return false;
        return true;
    }

    FDelayedAutoRegisterHelper Begin(EDelayedRegisterRunPhase::EndOfEngineInit, []
    {
        FTSTicker::GetCoreTicker().AddTicker(TEXT("KerbsideScreen"), .5f, [Mine = TRefCountPtr<FAwakeOnly>(new FAwakeOnly())](float)
        {
            const bool bNow = EveryScreenSleeps();
            if (bNow != bAsleep.exchange(bNow)) UE_LOG(LogTemp, Display, TEXT("Kerbside screen: %s"), bNow ? TEXT("asleep, no pictures handed over") : TEXT("awake"));
            // (Asked each time: a new window size or full screen may bring a new one. One that somebody else set is left alone.)
            if (const TSharedPtr<SWindow> Window = GEngine && GEngine->GameViewport ? GEngine->GameViewport->GetWindow() : nullptr; Window && FSlateApplication::IsInitialized())
                if (FRHIViewport* Shown = static_cast<FRHIViewport*>(FSlateApplication::Get().GetRenderer()->GetViewportResource(*Window)); Shown && !Shown->GetCustomPresent())
                {
                    ENQUEUE_RENDER_COMMAND(KerbsideScreen)([To = TRefCountPtr<FRHIViewport>(Shown), Mine](FRHICommandListImmediate& List)
                    {
                        List.EnqueueLambda(TEXT("KerbsideScreen"), [To, Mine](FRHICommandListImmediate&) { To->SetCustomPresent(Mine.GetReference()); });
                    });
                }
            return true;
        });
    });
}
#endif
