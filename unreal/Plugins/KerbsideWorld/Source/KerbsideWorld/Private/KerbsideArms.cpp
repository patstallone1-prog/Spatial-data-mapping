#include "KerbsideArms.h"

#include "Camera/PlayerCameraManager.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/Canvas.h"
#include "Engine/Engine.h"
#include "Engine/Font.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/Character.h"
#include "GameFramework/PlayerController.h"
#include "KerbsideChoices.h"
#include "KerbsideCrime.h"
#include "KerbsideGlass.h"
#include "KerbsideJson.h"
#include "KerbsideLiveCity.h"
#include "KerbsidePlay.h"
#include "KerbsideVault.h"
#include "KerbsideWork.h"
#include "KerbsideWorldActors.h"
#include "HAL/IConsoleManager.h"
#include "HAL/PlatformTime.h"
#include "Input/Events.h"
#include "Misc/FileHelper.h"
#include "InputKeyEventArgs.h"
#include "TimerManager.h"

using namespace KerbsideJson;

namespace
{
    // (rules.json crime.arms.pistol: shot_ms, reload_s, range_m.)
    constexpr double ShotS = .33, LoadS = 2.1;
    constexpr float RangeCm = 6000.f, ShoulderCm = 60.f;
}

#if !UE_BUILD_SHIPPING
// "Kerbside.Press SpaceBar .4": a real key held so long (seconds), for the picture tour, which has no keyboard. ("Space" is taken for it too.)
static FAutoConsoleCommandWithWorldAndArgs PressCommand(TEXT("Kerbside.Press"), TEXT("Kerbside.Press <key> [seconds]: hold a key"),
    FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
    {
        APlayerController* PC = World ? World->GetFirstPlayerController() : nullptr;
        const FKey Key = !Args.Num() ? FKey() : Args[0].Equals(TEXT("Space"), ESearchCase::IgnoreCase) ? EKeys::SpaceBar : FKey(*Args[0]);
        // (Said aloud: a run of pictures went by with nothing pressed at all, 30 December 2026.)
        if (!PC || !Key.IsValid()) { UE_LOG(LogTemp, Warning, TEXT("Kerbside press: %s"), !PC ? TEXT("nobody is playing") : *FString::Printf(TEXT("there is no key called \"%s\""), Args.Num() ? *Args[0] : TEXT(""))); return; }
        // (As on the keyboard: while you type in the phone the key is its own and nobody else's.)
        if (AKerbsidePlay* Play = AKerbsidePlay::In(World); Play && Play->IsTyping() && Play->PhoneKeyDown(FKeyEvent(Key, FModifierKeysState(), 0, false, 0, 0))) return;
        if (UKerbsideVault* Vault = UKerbsideVault::In(World); Vault && Vault->KeyDown(FKeyEvent(Key, FModifierKeysState(), 0, false, 0, 0))) return;
        PC->InputKey(FInputKeyEventArgs::CreateSimulated(Key, IE_Pressed, 1.f));
        FTimerHandle Handle;
        World->GetTimerManager().SetTimer(Handle, FTimerDelegate::CreateWeakLambda(PC, [PC, Key] { PC->InputKey(FInputKeyEventArgs::CreateSimulated(Key, IE_Released, 0.f)); }), FMath::Max(.05f, Args.Num() > 1 ? FCString::Atof(*Args[1]) : .1f), false);
    }));
// "Kerbside.Watch 1": the view kept on the nearest officer, or patrol car, for pictures of a chase (0: let go).
static TAutoConsoleVariable<int32> WatchPolice(TEXT("Kerbside.Watch"), 0, TEXT("1: the view turns to the nearest police (pictures only)"));
// "Kerbside.StandBy <file>": stood where the file says ("n x y yaw pitch", Unreal's own), once for each new n: for pictures of
// somebody who does not stand still, led by a script that sees where they are.
static TAutoConsoleVariable<FString> StandFile(TEXT("Kerbside.StandBy"), TEXT(""), TEXT("a file with the place to stand (pictures only)"));
static void StandBy(AKerbsideWalker* Who, APlayerController* PC)
{
    static double ReadAt = 0.0; static FString Had;
    const FString File = StandFile.GetValueOnGameThread(); const double Now = FPlatformTime::Seconds();
    if (File.IsEmpty() || Now - ReadAt < .1) return;
    ReadAt = Now; FString Text; TArray<FString> Part;
    if (!FFileHelper::LoadFileToString(Text, *File) || Text.TrimStartAndEnd().ParseIntoArray(Part, TEXT(" ")) < 5 || Part[0] == Had) return;
    Had = Part[0]; const float Yaw = FCString::Atof(*Part[3]);
    Who->StandAt(FVector2D(FCString::Atod(*Part[1]), FCString::Atod(*Part[2])), Yaw, false);
    PC->SetControlRotation(FRotator(FCString::Atof(*Part[4]), Yaw, 0.f));
}
// "Kerbside.BesideSomeone [cm]": the walker stood in front of whoever is nearest, facing them.
static FAutoConsoleCommandWithWorldAndArgs BesideCommand(TEXT("Kerbside.BesideSomeone"), TEXT("Kerbside.BesideSomeone [cm]: stand by the nearest person"),
    FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
    {
        APlayerController* PC = World ? World->GetFirstPlayerController() : nullptr;
        AKerbsideWalker* Who = PC ? Cast<AKerbsideWalker>(PC->GetPawn()) : nullptr;
        const ACharacter* Best = nullptr; double Near = 1e12;
        if (Who) for (TActorIterator<ACharacter> It(World); It; ++It)
            if (*It != Who && !It->IsHidden()) if (const double D = FVector::DistSquared2D(It->GetActorLocation(), Who->GetActorLocation()); D < Near) { Near = D; Best = *It; }
        if (!Best) return;
        const float Cm = Args.Num() ? FCString::Atof(*Args[0]) : 170.f, Yaw = Best->GetActorRotation().Yaw;
        Who->StandAt(FVector2D(Best->GetActorLocation() + FRotator(0.f, Yaw, 0.f).Vector() * Cm), Yaw + 180.f, false);
        PC->SetControlRotation(FRotator(-6.f, Yaw + 180.f, 0.f));
        UE_LOG(LogTemp, Display, TEXT("Kerbside beside %s at %s"), *Best->GetName(), *Best->GetActorLocation().ToCompactString());
    }));
#endif

FVector2D UKerbsideArms::WayTo(const FVector& From, const FVector& To)
{
    const FVector D = To - From;
    return FVector2D(FMath::Atan2(-D.X, -D.Y), FMath::Atan2(D.Z, D.Size2D()));
}

FQuat UKerbsideArms::Turned(const FVector& Barrel, const FVector& Palm, const FVector& Hint, float ImportYaw)
{
    FVector Up = Barrel ^ Palm;
    if ((Up | Hint) < 0.0) Up = -Up;
    return FRotationMatrix::MakeFromXZ(Barrel, Up).ToQuat() * FRotator(0.f, ImportYaw, 0.f).Quaternion();
}

void UKerbsideArms::InHand(const USkeletalMeshComponent* Body, USceneComponent* Pistol, float ImportYaw)
{
    FVector At, Along, Palm;
    if (!Body || !Pistol || !AKerbsideLiveCity::HandOf(Body, At, Along, Palm)) return;
    // (The sights are up in an arm held out, and ahead in one hanging down.)
    const FVector Hint = FVector::UpVector + (Body->GetOwner() ? Body->GetOwner()->GetActorForwardVector() : FVector::ZeroVector) * .5;
    Pistol->SetWorldTransform(FTransform(Turned(Along, Palm, Hint, ImportYaw), At + Along * 7.0 + Palm * 2.5));
}

FString UKerbsideArms::Clock(int32 Seconds) { return FString::Printf(TEXT("%d:%02d"), Seconds / 60, Seconds % 60); }

void UKerbsideArms::Read(const TSharedPtr<FJsonObject>& Crime)
{
    PromptId.Reset(); PromptWord.Reset(); PromptNeeds.Reset(); PromptHow.Reset(); Rounds = -1; LeftS = -1; Cars = 0; bChased = false;
    if (!Crime.IsValid()) return;
    if (const auto P = Obj(Crime, TEXT("prompt")); P.IsValid()) { PromptId = Str(P, TEXT("id")); PromptWord = Str(P, TEXT("word")); PromptNeeds = Str(P, TEXT("needs")); PromptHow = Str(P, TEXT("how")); PromptModel = Str(P, TEXT("model")); bPromptDrink = Flag(P, TEXT("drink")); }
    if (const auto G = Obj(Crime, TEXT("gun")); G.IsValid()) Rounds = static_cast<int32>(Num(G, TEXT("rounds")));
    if (const auto C = Obj(Crime, TEXT("chase")); C.IsValid()) { bChased = true; LeftS = static_cast<int32>(Num(C, TEXT("left_s"))); Cars = static_cast<int32>(Num(C, TEXT("cars"))); bSeen = Flag(C, TEXT("seen")); }
}

void UKerbsideArms::Tick(float Dt)
{
    Super::Tick(Dt);
    APlayerController* PC = GetWorld()->GetFirstPlayerController();
    AKerbsideWalker* Who = PC ? Cast<AKerbsideWalker>(PC->GetPawn()) : nullptr;
    AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    const UKerbsideCrime* Crime = GetWorld()->GetSubsystem<UKerbsideCrime>();
    const UKerbsideGlass* Glass = GetWorld()->GetSubsystem<UKerbsideGlass>();
    const double Now = GetWorld()->GetTimeSeconds();
#if !UE_BUILD_SHIPPING
    if (PC && Who) StandBy(Who, PC);
    if (WatchPolice.GetValueOnGameThread() && PC && Who)
        if (const TActorIterator<AKerbsideLiveCity> City(GetWorld()); City)
            if (FVector At; City->PoliceNear(Who->GetActorLocation(), 15000.f, At))
            {
                // (From above the roofs of parked cars: one filled half the picture.)
                const FRotator Way = (At + FVector(0.0, 0.0, 90.0) - Who->GetActorLocation() - FVector(0.0, 0.0, 60.0)).Rotation();
                PC->SetControlRotation(FMath::RInterpTo(PC->GetControlRotation(), FRotator(FMath::Clamp(Way.Pitch - 15.0, -28.0, -12.0), Way.Yaw + 9.0, 0.0), Dt, 4.f));
            }
#endif
    const bool bWas = bAiming;
    bAiming = false;
    const bool bFree = PC && Play && !Play->IsHeld() && !Play->IsPhoneOut() && !(Crime && Crime->IsBusy()) && !(Glass && Glass->IsClimbing()) && !(Cast<AKerbsideWalker>(PC->GetPawn()) && Cast<AKerbsideWalker>(PC->GetPawn())->IsCarried()) && !UKerbsideChoices::Takes(GetWorld(), EKeys::R);   // (a pop-up has the keys to itself, but not one on the street)
    // R: what the words on the screen say. (At a broken frame it knocks the glass out: UKerbsideGlass.)
    if (bFree && PC->WasInputKeyJustPressed(EKeys::R) && Now - AskedAt > .6)
    {
        UKerbsideChoices::PutAway(GetWorld());
        if (!PromptId.IsEmpty())
        {
            AskedAt = Now; Play->Act(TEXT("r"));
            // A mouthful: the captured move at once, with the thing in the hand (server/live/play-eat.mjs).
            if (Who && PromptId.StartsWith(TEXT("eat:")))
            {
                Who->PlayAct(Who->IsSat() ? (bPromptDrink ? TEXT("SitDrink") : TEXT("SitEat")) : (bPromptDrink ? TEXT("DrinkStand") : TEXT("EatStand")));
                if (UKerbsideWork* Work = GetWorld()->GetSubsystem<UKerbsideWork>()) Work->Hold(PromptModel, 2.7);
            }
        }
        else if (Glass && Glass->CanClear(Who)) {}   // (UKerbsideGlass knocks the glass out)
        else if (Who && HasPistol() && Rounds < 15) { if (Now - LoadedAt > LoadS) { LoadedAt = Now; Who->PlayAct(TEXT("Reload")); Play->Act(TEXT("reload")); } }
        // Nothing here for it to do: the city says why, and where there is something.
        else if (Who && !UKerbsideWork::UnderWay(GetWorld())) { AskedAt = Now; Play->Act(TEXT("r")); }
    }
    if (bFree && Who && HasPistol() && !Who->IsMouseFree() && Now - LoadedAt > LoadS)
        bAiming = PC->IsInputKeyDown(EKeys::RightMouseButton);
    // (Asked for all the while: a shot and a reload play once and leave nothing held after them.)
    if (Who && (bAiming || bWas)) Who->HoldAct(bAiming ? FName(TEXT("Aim")) : NAME_None);
    if (!bAiming) return;
    UKerbsideChoices::PutAway(GetWorld());
    // Turned to where you look, all the while.
    Who->FaceNow(PC->GetControlRotation().Yaw);
    if (!PC->WasInputKeyJustPressed(EKeys::LeftMouseButton) || Now - FiredAt < ShotS || Rounds <= 0) return;
    FiredAt = Now;
    const FVector Eye = PC->PlayerCameraManager->GetCameraLocation(), Look = PC->PlayerCameraManager->GetCameraRotation().Vector(), Shoulder = Who->GetActorLocation() + FVector(0.0, 0.0, ShoulderCm);
    FCollisionQueryParams Query(FName(TEXT("KerbsideAim")), true, Who);
    FHitResult Hit;
    const FVector End = Eye + Look * RangeCm;
    const FVector To = GetWorld()->LineTraceSingleByChannel(Hit, Eye + Look * 60.0, End, ECC_Visibility, Query) ? FVector(Hit.ImpactPoint) : End;
    const FVector2D Way = WayTo(Shoulder, To);
    Who->PlayAct(TEXT("Shoot"));
    Play->Act(TEXT("shoot"), FString::Printf(TEXT("\"yaw\":%.4f,\"pitch\":%.4f"), Way.X, Way.Y));
}

TStatId UKerbsideArms::GetStatId() const { RETURN_QUICK_DECLARE_CYCLE_STAT(UKerbsideArms, STATGROUP_Tickables); }

FString UKerbsideArms::LineFor(const FString& Word, const FString& Needs, const FString& How, bool bClears, bool bEmpty)
{
    if (!Word.IsEmpty()) return !Needs.IsEmpty() ? FString::Printf(TEXT("%s, %s"), *Word, *Needs) : FString::Printf(TEXT("%s: %s"), How == TEXT("hold") ? TEXT("Hold R") : How == TEXT("tap") ? TEXT("Tap R") : TEXT("R"), *Word);
    return bClears ? FString(TEXT("R: knock out the glass")) : bEmpty ? FString(TEXT("R: reload")) : FString();
}

FString UKerbsideArms::Line() const
{
    const APlayerController* PC = GetWorld()->GetFirstPlayerController();
    const UKerbsideGlass* Glass = GetWorld()->GetSubsystem<UKerbsideGlass>();
    return LineFor(PromptWord, PromptNeeds, PromptHow, Glass && Glass->CanClear(PC ? Cast<AKerbsideWalker>(PC->GetPawn()) : nullptr), Rounds == 0);
}

void UKerbsideArms::DrawOn(AKerbsideHUD* Hud, UCanvas* Canvas) const
{
    if (!Hud || !Canvas) return;
    UFont* Font = GEngine ? GEngine->GetMediumFont() : nullptr;
    const float W = Canvas->ClipX, H = Canvas->ClipY;
    const auto Boxed = [&](const FString& Text, float Y, const FLinearColor& Back)
    {
        float Wide = 0.f, High = 0.f; Hud->GetTextSize(Text, Wide, High, Font, 1.1f);
        const float X = AKerbsidePlay::FootX(GetWorld(), W, Wide + 24.f, Y + High + 5.f);
        Hud->DrawRect(Back, X, Y - 5.f, Wide + 24.f, High + 10.f);
        Hud->DrawText(Text, FLinearColor::White, X + 12.f, Y, Font, 1.1f);
    };
    // Red while they have you in sight, dark while they look.
    // (The clock is till they give up as it stands: none while they see you.)
    if (bChased) Boxed(FString::Printf(TEXT("%s   %d cars%s"), bSeen ? TEXT("The police see you") : TEXT("The police are looking for you"), Cars, LeftS >= 0 ? *(TEXT("   ") + Clock(LeftS)) : TEXT("")), H * .07f, bSeen ? FLinearColor(.5f, .02f, .02f, .8f) : FLinearColor(0.f, 0.f, 0.f, .55f));
    // The one line of what R does right here, and whether it is held or tapped; none when it does nothing.
    if (!UKerbsideWork::UnderWay(GetWorld())) if (const FString Now = Line(); !Now.IsEmpty()) Boxed(Now, H * .72f, FLinearColor(0.f, 0.f, 0.f, .5f));
    if (!HasPistol()) return;
    if (bAiming)
    {
        const FLinearColor Ink(1.f, 1.f, 1.f, .85f);
        for (const float S : { -1.f, 1.f }) { Hud->DrawRect(Ink, W * .5f + S * 12.f - 4.f, H * .5f - 1.f, 8.f, 2.f); Hud->DrawRect(Ink, W * .5f - 1.f, H * .5f + S * 12.f - 4.f, 2.f, 8.f); }
    }
    // (Beside the map and your health, low on the left: in the middle it lay under what is said and what a door says.)
    const FString Left = Rounds > 0 ? FString::Printf(TEXT("%d rounds"), Rounds) : FString(TEXT("Empty"));
    const float Beside = AKerbsidePlay::FootLeft(GetWorld());
    float Wide = 0.f, High = 0.f; Hud->GetTextSize(Left, Wide, High, Font, 1.f);
    Hud->DrawRect(FLinearColor(0.f, 0.f, 0.f, .45f), Beside, H - 40.f - High * .5f - 5.f, Wide + 20.f, High + 10.f);
    Hud->DrawText(Left, FLinearColor::White, Beside + 10.f, H - 40.f - High * .5f, Font, 1.f);
}
