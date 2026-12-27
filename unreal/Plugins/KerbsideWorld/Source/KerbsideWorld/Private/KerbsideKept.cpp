// Two commands for measuring, not for playing (docs/184):
//   KerbsidePaint 0|1   the ground's two paint textures taken out of the city and put back, to see what they cost in one run
//   KerbsideKept [gc]   what is held in memory, by kind and by how far off its part of the city is; with gc, after clearing it
#include "CoreMinimal.h"

#if !UE_BUILD_SHIPPING
#include "Animation/AnimSequence.h"
#include "Components/RuntimeVirtualTextureComponent.h"
#include "Containers/Ticker.h"
#include "Engine/Engine.h"
#include "Engine/Level.h"
#include "Engine/SkeletalMesh.h"
#include "Engine/StaticMesh.h"
#include "Engine/Texture.h"
#include "Engine/World.h"
#include "GameFramework/Pawn.h"
#include "GameFramework/PlayerController.h"
#include "HAL/IConsoleManager.h"
#include "HAL/PlatformMemory.h"
#include "RHIStats.h"
#include "Sound/SoundWave.h"
#include "UObject/UObjectIterator.h"

namespace
{
/** What an asset is of, by where it is kept. */
const TCHAR* KindOf(const FString& Path)
{
    const auto Has = [&Path](const TCHAR* Part) { return Path.Contains(Part); };
    if (Has(TEXT("_HL_")) || Has(TEXT("HLOD"))) return TEXT("far copies");
    if (Has(TEXT("/FarCity/"))) return TEXT("far city");
    if (Has(TEXT("_rooms/")) || Has(TEXT("_rooms_"))) return TEXT("rooms");
    if (Has(TEXT("/Doors"))) return TEXT("doors");
    if (Has(TEXT("/Tiles/"))) return TEXT("tiles");
    if (Has(TEXT("/People")) || Has(TEXT("/Humanoit")) || Has(TEXT("/Crowd")) || Has(TEXT("/Characters")) || Has(TEXT("/Mannequins"))) return TEXT("people");
    if (Has(TEXT("/Vehicle")) || Has(TEXT("/Cars"))) return TEXT("cars");
    if (Has(TEXT("/Engine")) || Has(TEXT("/Script"))) return TEXT("engine");
    return TEXT("else");
}

/** How many metres from ``At`` the tile an asset belongs to is (its path has tile_<x>_<y>), or -1. */
double TileOff(const FString& Path, const FVector2D& At)
{
    const int32 From = Path.Find(TEXT("tile_"));
    TArray<FString> Parts;
    if (From == INDEX_NONE || Path.Mid(From + 5, 12).ParseIntoArray(Parts, TEXT("_"), false) < 2) return -1.0;
    const FVector2D Low(FCString::Atoi(*Parts[0]) * 25000.0, FCString::Atoi(*Parts[1]) * 25000.0);
    return FMath::Max(FMath::Max3(Low.X - At.X, At.X - Low.X - 25000.0, 0.0), FMath::Max3(Low.Y - At.Y, At.Y - Low.Y - 25000.0, 0.0)) / 100.0;
}

void Kept(UWorld* World, const TCHAR* When)
{
    const APlayerController* Player = World->GetFirstPlayerController();
    const FVector2D At = Player && Player->GetPawn() ? FVector2D(Player->GetPawn()->GetActorLocation()) : FVector2D::ZeroVector;
    struct FSum { int32 N = 0; double Mb = 0.0; int32 FarN = 0; double FarMb = 0.0; };
    TMap<FString, FSum> By;
    const auto Take = [&](UObject* Of, const TCHAR* Class)
    {
        if (Of->HasAnyFlags(RF_ClassDefaultObject)) return;
        const FString Path = Of->GetPathName();
        const double Mb = Of->GetResourceSizeBytes(EResourceSizeMode::EstimatedTotal) / 1048576.0;
        FSum& S = By.FindOrAdd(FString::Printf(TEXT("%s, %s"), KindOf(Path), Class));
        ++S.N; S.Mb += Mb;
        if (TileOff(Path, At) > 500.0) { ++S.FarN; S.FarMb += Mb; }
    };
    for (TObjectIterator<UStaticMesh> It; It; ++It) Take(*It, TEXT("meshes"));
    for (TObjectIterator<UTexture> It; It; ++It) Take(*It, TEXT("textures"));
    for (TObjectIterator<USkeletalMesh> It; It; ++It) Take(*It, TEXT("bodies"));
    for (TObjectIterator<UAnimSequence> It; It; ++It) Take(*It, TEXT("moves"));
    for (TObjectIterator<USoundWave> It; It; ++It) Take(*It, TEXT("sounds"));
    int32 Levels = 0, Shown = 0;
    for (TObjectIterator<ULevel> It; It; ++It) if (!It->HasAnyFlags(RF_ClassDefaultObject)) { ++Levels; Shown += It->bIsVisible ? 1 : 0; }
    FTextureMemoryStats Pictures; RHIGetTextureMemoryStats(Pictures);
    const FPlatformMemoryStats Memory = FPlatformMemory::GetStats();
    UE_LOG(LogTemp, Display, TEXT("Kerbside kept, %s: %.0f MB used, %.0f MB free; %d cells in memory, %d in the city; %d objects; graphics %.0f MB of pictures"), When,
           Memory.UsedPhysical / 1048576.0, Memory.AvailablePhysical / 1048576.0, Levels, Shown, GUObjectArray.GetObjectArrayNumMinusAvailable(), (Pictures.StreamingMemorySize + Pictures.NonStreamingMemorySize) / 1048576.0);
    By.ValueSort([](const FSum& A, const FSum& B) { return A.Mb > B.Mb; });
    for (const TPair<FString, FSum>& P : By)
        if (P.Value.Mb >= 5.0) UE_LOG(LogTemp, Display, TEXT("Kerbside kept, %s:   %-24s %6d, %7.0f MB; of tiles over 500 m off %d, %.0f MB"), When, *P.Key, P.Value.N, P.Value.Mb, P.Value.FarN, P.Value.FarMb);
}

FAutoConsoleCommandWithWorldAndArgs KeptCommand(TEXT("KerbsideKept"), TEXT("KerbsideKept [gc]: what is held in memory, by kind; with gc, before and after clearing it."),
    FConsoleCommandWithWorldAndArgsDelegate::CreateStatic([](const TArray<FString>& Args, UWorld* World)
    {
        if (!World) return;
        Kept(World, TEXT("as it is"));
        if (!Args.Num()) return;
        // (Between two frames: a level may not be cleared while the world is at work. And told a little later.)
        if (GEngine) GEngine->ForceGarbageCollection(true);
        FTSTicker::GetCoreTicker().AddTicker(FTickerDelegate::CreateLambda([Weak = TWeakObjectPtr<UWorld>(World)](float) { if (Weak.IsValid()) Kept(Weak.Get(), TEXT("cleared")); return false; }), 4.f);
    }));

FAutoConsoleCommandWithWorldAndArgs PaintCommand(TEXT("KerbsidePaint"), TEXT("KerbsidePaint <0|1>: the ground's paint textures out of the city, or back."),
    FConsoleCommandWithWorldAndArgsDelegate::CreateStatic([](const TArray<FString>& Args, UWorld* World)
    {
        const bool bOn = !Args.Num() || FCString::Atoi(*Args[0]) != 0;
        int32 N = 0;
        for (TObjectIterator<URuntimeVirtualTextureComponent> It; It; ++It)
        {
            if (It->GetWorld() != World || It->HasAnyFlags(RF_ClassDefaultObject) || It->IsRegistered() == bOn) continue;
            if (bOn) It->RegisterComponent(); else It->UnregisterComponent();
            ++N;
        }
        UE_LOG(LogTemp, Display, TEXT("Kerbside paint: %d textures %s"), N, bOn ? TEXT("in") : TEXT("out"));
    }));
}
#endif
