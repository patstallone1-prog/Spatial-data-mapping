#include "KerbsideSteady.h"

#include "Camera/PlayerCameraManager.h"
#include "Components/PrimitiveComponent.h"
#include "Engine/GameViewportClient.h"
#include "Engine/Level.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/PlayerController.h"
#include "HAL/IConsoleManager.h"
#include "ImageUtils.h"
#include "Misc/CommandLine.h"
#include "Misc/FileHelper.h"
#include "Misc/Parse.h"
#include "Misc/Paths.h"
#include "Tickable.h"
#include "UnrealClient.h"

namespace
{
    TAutoConsoleVariable<int32> CVarSteady(TEXT("kerbside.Steady"), FKerbsideSteady::Usual,
        TEXT("What keeps the picture still while you move: 1 clouds, 2 thin lines held at 30 frames a second, 4 no shadows of wires, 8 thin things by depth (to try). 0: the engine's own."));

    struct FSteadySetting { const TCHAR* Name; int32 Bit; float Wanted; };
    constexpr FSteadySetting SteadySettings[] = {
        {TEXT("r.VolumetricRenderTarget.Mode"), FKerbsideSteady::Clouds, 2.f},
        {TEXT("r.TSR.ShadingRejection.Flickering.AdjustToFrameRate"), FKerbsideSteady::Lines, 0.f},
        // (What passes by faster than this is not held, or it would smear. Counted in frames now too: as it was at 30 a second.)
        {TEXT("r.TSR.ShadingRejection.Flickering.MaxParallaxVelocity"), FKerbsideSteady::Lines, 20.f},
        {TEXT("r.TSR.ThinGeometryDetection"), FKerbsideSteady::Thin, 1.f},
    };
    TMap<FString, float> SteadyWas;   // (the engine's own, before the first change)

    void ShadeWire(const AActor& Actor, bool bShadow)
    {
        static const FName Tag(TEXT("kerbside.archetype:furniture.overhead_wire"));
        if (!Actor.ActorHasTag(Tag)) return;
        Actor.ForEachComponent<UPrimitiveComponent>(false, [bShadow](UPrimitiveComponent* Part) { if (Part->CastShadow != bShadow) Part->SetCastShadow(bShadow); });
    }
    void ShadeWires(UWorld& World) { for (TActorIterator<AActor> It(&World); It; ++It) ShadeWire(**It, !(FKerbsideSteady::Now() & FKerbsideSteady::WireShadows)); }
}

int32 FKerbsideSteady::Now() { return CVarSteady.GetValueOnGameThread(); }

void FKerbsideSteady::Apply(int32 Bits)
{
    for (const FSteadySetting& Setting : SteadySettings)
    {
        IConsoleVariable* Variable = IConsoleManager::Get().FindConsoleVariable(Setting.Name);
        if (!Variable) { UE_LOG(LogTemp, Warning, TEXT("Kerbside steady: this engine has no %s"), Setting.Name); continue; }
        const float Own = SteadyWas.FindOrAdd(Setting.Name, Variable->GetFloat()), Wanted = Bits & Setting.Bit ? Setting.Wanted : Own;
        if (Variable->GetFloat() != Wanted) Variable->SetWithCurrentPriority(*FString::SanitizeFloat(Wanted, 0));
    }
}

void FKerbsideSteady::Begin(UWorld& World)
{
    Apply(Now());
    ShadeWires(World);
    const TWeakObjectPtr<UWorld> In(&World);
    CVarSteady->SetOnChangedCallback(FConsoleVariableDelegate::CreateLambda([In](IConsoleVariable* Variable)
    {
        Apply(Variable->GetInt());
        if (UWorld* Of = In.Get()) ShadeWires(*Of);
        UE_LOG(LogTemp, Display, TEXT("Kerbside steady: %d"), Variable->GetInt());
    }));
}

void FKerbsideSteady::Square(const ULevel& Level)
{
    if (Now() & WireShadows) for (const AActor* Actor : Level.Actors) if (Actor) ShadeWire(*Actor, false);
}

float FKerbsideSteady::HoldOn(float Share, float Fps, bool bInFrames)
{
    // (It forgets a twentieth a frame, so it has counted 20 x the share by then, and wants as many as a line that turns round
    //  once in Period frames would come to.)
    const float Period = 2.f / (bInFrames ? 1.f : FMath::Max(1.f, 60.f / FMath::Max(1.f, Fps)));
    return FMath::Clamp(20.f * FMath::Clamp(Share, 0.f, 1.f) * (1.f - FMath::Pow(.95f, Period)) - .5f, 0.f, 1.f);
}

#if !UE_BUILD_SHIPPING
namespace
{
/** So many frames one after the other, for measuring what flickers: kept in memory while they come (a file each would be a stop
 *  each) and written into -KerbsideShots at the end. */
class FKerbsideBurst : public FTickableGameObject
{
public:
    FKerbsideBurst(UWorld* InWorld, const FString& InName, int32 InWant, float InAfter, float InEvery) : World(InWorld), Name(InName), Want(InWant), After(InAfter), Every(InEvery) {}
    virtual ~FKerbsideBurst() override { if (Got.IsValid()) UGameViewportClient::OnScreenshotCaptured().Remove(Got); }
    virtual TStatId GetStatId() const override { RETURN_QUICK_DECLARE_CYCLE_STAT(FKerbsideBurst, STATGROUP_Tickables); }
    virtual bool IsTickable() const override { return World.IsValid() && !bDone; }
    virtual UWorld* GetTickableGameObjectWorld() const override { return World.Get(); }
    virtual void Tick(float Dt) override
    {
        if ((After -= Dt) > 0.f) return;
        if (Every > 0.f && Frames.Num() < Want) After = FMath::Max(After + Every, 0.f);
        if (!Got.IsValid()) Got = UGameViewportClient::OnScreenshotCaptured().AddLambda([this](int32 W, int32 H, const TArray<FColor>& Pixels) { if (Frames.Num() < Want) { Size = FIntPoint(W, H); Frames.Add(Pixels); } });
        const APlayerController* Player = World->GetFirstPlayerController();
        if (Player && Player->PlayerCameraManager && Frames.Num() < Want)
        {
            const FVector At = Player->PlayerCameraManager->GetCameraLocation(); const FRotator Look = Player->PlayerCameraManager->GetCameraRotation();
            Said += FString::Printf(TEXT("%d %.4f %.1f %.1f %.1f %.3f %.3f\n"), Frames.Num(), Dt, At.X, At.Y, At.Z, Look.Pitch, Look.Yaw);
        }
        if (Frames.Num() < Want) { FScreenshotRequest::RequestScreenshot(Name, false, false); return; }
        UGameViewportClient::OnScreenshotCaptured().Remove(Got); Got.Reset(); bDone = true;
        FString Folder; FParse::Value(FCommandLine::Get(), TEXT("KerbsideShots="), Folder);
        for (int32 I = 0; I < Frames.Num(); ++I)
        {
            for (FColor& Pixel : Frames[I]) Pixel.A = 255;
            FImageUtils::SaveImageByExtension(*FPaths::Combine(Folder, FString::Printf(TEXT("%s-%02d.png"), *Name, I)), FImageView(Frames[I].GetData(), Size.X, Size.Y));
        }
        FFileHelper::SaveStringToFile(Said, *FPaths::Combine(Folder, Name + TEXT("-camera.txt")));
        UE_LOG(LogTemp, Display, TEXT("Kerbside burst: %s, %d frames of %d x %d, steady %d"), *Name, Frames.Num(), Size.X, Size.Y, FKerbsideSteady::Now());
        Frames.Empty();
    }
private:
    TWeakObjectPtr<UWorld> World; FString Name, Said; int32 Want; float After, Every; bool bDone = false;
    TArray<TArray<FColor>> Frames; FIntPoint Size = FIntPoint::ZeroValue; FDelegateHandle Got;
};
TUniquePtr<FKerbsideBurst> SteadyBurst;
FAutoConsoleCommandWithWorldAndArgs BurstCommand(TEXT("Kerbside.Burst"), TEXT("Kerbside.Burst <name> [frames, 12] [seconds from now] [seconds between]: so many frames in a row, as pictures (measuring only)"),
    FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
    {
        if (World && Args.Num()) SteadyBurst = MakeUnique<FKerbsideBurst>(World, FPaths::MakeValidFileName(Args[0]), FMath::Clamp(Args.Num() > 1 ? FCString::Atoi(*Args[1]) : 12, 3, 24), Args.Num() > 2 ? FCString::Atof(*Args[2]) : 0.f, Args.Num() > 3 ? FCString::Atof(*Args[3]) : 0.f);
    }));
}
#endif
