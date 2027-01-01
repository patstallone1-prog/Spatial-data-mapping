#include "KerbsideWho.h"

#include "Dom/JsonObject.h"
#include "EngineUtils.h"
#include "Framework/Application/IInputProcessor.h"
#include "Framework/Application/SlateApplication.h"
#include "GameFramework/PlayerController.h"
#include "GameFramework/SpringArmComponent.h"
#include "HAL/PlatformProcess.h"
#include "KerbsideJson.h"
#include "KerbsideLiveCity.h"
#include "KerbsidePen.h"
#include "KerbsidePlay.h"
#include "KerbsideWorldActors.h"
#include "Misc/CommandLine.h"
#include "Misc/FileHelper.h"
#include "Misc/Parse.h"
#include "Misc/Paths.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"
#include "UnrealClient.h"

namespace
{
    /** All keys are the panel's while it is up: nobody walks, opens a phone or strikes with the letters of a name. */
    class FNameTypist : public IInputProcessor
    {
    public:
        explicit FNameTypist(UKerbsideWho* In) : Who(In) {}
        virtual void Tick(const float, FSlateApplication&, TSharedRef<ICursor>) override {}
        virtual bool HandleKeyDownEvent(FSlateApplication&, const FKeyEvent& Key) override { return Who.IsValid() && Who->KeyDown(Key); }
        virtual const TCHAR* GetDebugName() const override { return TEXT("KerbsideWho"); }
    private:
        TWeakObjectPtr<UKerbsideWho> Who;
    };
    constexpr float ArmCm = 235.f;      // (head to shoes, with the panel beside)
}

UKerbsideWho* UKerbsideWho::In(const UWorld* World) { return World ? World->GetSubsystem<UKerbsideWho>() : nullptr; }
TStatId UKerbsideWho::GetStatId() const { RETURN_QUICK_DECLARE_CYCLE_STAT(UKerbsideWho, STATGROUP_Tickables); }
void UKerbsideWho::Deinitialize() { DropTypist(); Super::Deinitialize(); }

FString UKerbsideWho::NameFrom(const FString& In)
{
    TArray<FString> Words;
    In.TrimStartAndEnd().ParseIntoArrayWS(Words);
    const FString Out = FString::Join(Words, TEXT(" ")).Left(NameMost).TrimEnd();
    return Out.Len() >= NameLeast ? Out : FString();
}

int32 UKerbsideWho::NextLook(const TArray<bool>& Can, int32 At, int32 By)
{
    const int32 N = Can.Num(), Step = By < 0 ? -1 : 1;
    for (int32 I = 1; I <= N; ++I)
        if (const int32 Next = ((FMath::Max(At, Step > 0 ? -1 : 0) + Step * I) % N + N) % N; Can[Next]) return Next;
    return INDEX_NONE;
}

FString UKerbsideWho::Written(const FString& InLook, const FString& InName)
{
    return FString::Printf(TEXT("{\"v\":1,\"look\":%s,\"name\":%s}\n"), *KerbsideJson::Quoted(InLook), *KerbsideJson::Quoted(InName));
}

bool UKerbsideWho::Read(const FString& Text, FString& OutLook, FString& OutName)
{
    TSharedPtr<FJsonObject> Kept;
    if (!FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Text), Kept) || !Kept.IsValid()) return false;
    return Kept->TryGetStringField(TEXT("look"), OutLook) && Kept->TryGetStringField(TEXT("name"), OutName) && !OutLook.IsEmpty() && !NameFrom(OutName).IsEmpty();
}

FString UKerbsideWho::KeptFile()
{
    FString Asked;
    if (FParse::Value(FCommandLine::Get(), TEXT("KerbsideWho="), Asked) && !Asked.IsEmpty()) return Asked;
    // (Beside the life it belongs to, the helper's own folder: server/live/packed.mjs keptIn.)
    // (Not UserSettingsDir: in the packed game that is Application Support/Epic.)
    return FPlatformProperties::RequiresCookedData() ? FPaths::Combine(FPlatformProcess::UserHomeDir(), TEXT("Library/Application Support/Kerbside/player.json"))
        : FPaths::Combine(FPaths::ProjectSavedDir(), TEXT("player.json"));
}

TArray<bool> UKerbsideWho::Looks() const
{
    TArray<bool> Can;
    if (Who.IsValid()) for (const FSoftObjectPath& Body : Who->Roster) Can.Add(AKerbsideWalker::HasMoves(Body));
    return Can;
}

bool UKerbsideWho::Begin(AKerbsideWalker* Me, bool bMayAsk)
{
    Who = Me;
    if (!Me) return false;
    FString Text, Kept;
    if (bMayAsk) FParse::Value(FCommandLine::Get(), TEXT("KerbsideWhoShots="), ShotsTo);
    if (FFileHelper::LoadFileToString(Text, *KeptFile()) && Read(Text, Kept, Name))
    {
        Name = NameFrom(Name);
        for (int32 I = 0; I < Me->Roster.Num(); ++I)
            if (Me->Roster[I].GetAssetName() == Kept && Me->WearCharacter(I))
            {
                Look = I;
                UE_LOG(LogTemp, Display, TEXT("Kerbside who: %s as kept in %s"), *Kept, *KeptFile());
                return true;
            }
        UE_LOG(LogTemp, Warning, TEXT("Kerbside who: no body called %s is here any more, asked again"), *Kept);
        Typed = Name;
    }
    if (!bMayAsk) return false;
    const TArray<bool> Can = Looks();
    for (int32 I = 0; I < Can.Num() && Look == INDEX_NONE; ++I) if (Can[I] && Me->WearCharacter(I)) Look = I;
    if (Look == INDEX_NONE) return false;
    bAsking = true; bPlaced = false;
    if (FSlateApplication::IsInitialized()) { Typist = MakeShared<FNameTypist>(this); FSlateApplication::Get().RegisterInputPreProcessor(Typist); }
    UE_LOG(LogTemp, Display, TEXT("Kerbside who: asked, %d looks"), Can.FilterByPredicate([](bool b) { return b; }).Num());
    return true;
}

void UKerbsideWho::DropTypist()
{
    if (Typist.IsValid() && FSlateApplication::IsInitialized()) FSlateApplication::Get().UnregisterInputPreProcessor(Typist);
    Typist.Reset();
}

void UKerbsideWho::Wear(int32 By)
{
    if (!Who.IsValid()) return;
    const TArray<bool> Can = Looks();
    int32 At = Look;
    for (int32 Tries = 0; Tries < Can.Num(); ++Tries)
    {
        At = NextLook(Can, At, By);
        if (At == INDEX_NONE || At == Look) return;
        if (Who->WearCharacter(At)) { Look = At; return; }
    }
}

bool UKerbsideWho::KeyDown(const FKeyEvent& Event)
{
    if (!bAsking) return false;
    const FKey Key = Event.GetKey();
    if (Event.IsCommandDown() || Event.IsControlDown() || Event.IsAltDown() || Key.IsModifierKey() || Key.IsMouseButton()) return false;
    if (Key == EKeys::Left) Wear(-1);
    else if (Key == EKeys::Right) Wear(1);
    else if (Key == EKeys::Enter) Done();
    else AKerbsidePlay::TypeKey(Typed, Key, Event.GetCharacter(), Event.IsShiftDown() || Typed.IsEmpty() || Typed.EndsWith(TEXT(" ")), NameMost);
    return true;
}

void UKerbsideWho::Pressed(const FString& What)
{
    if (!bAsking) return;
    if (What == TEXT("before")) Wear(-1);
    else if (What == TEXT("after")) Wear(1);
    else if (What == TEXT("begin")) Done();
}

void UKerbsideWho::Done()
{
    const FString Now = NameFrom(Typed);
    if (Now.IsEmpty() || !Who.IsValid() || !Who->Roster.IsValidIndex(Look) || Who->IsWaiting()) return;
    Name = Now; bAsking = false; bTold = false;
    DropTypist();
    const FString File = KeptFile();
    IFileManager::Get().MakeDirectory(*FPaths::GetPath(File), true);
    // (Letters as they are in any language: with no mark at its head, which the game's helper would trip over.)
    if (!FFileHelper::SaveStringToFile(Written(Who->Roster[Look].GetAssetName(), Name), *File, FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM))
        UE_LOG(LogTemp, Warning, TEXT("Kerbside who: %s could not be written, asked again next time"), *File);
    if (bPlaced && Who->Boom) { Who->Boom->TargetArmLength = ArmBefore; Who->Boom->SocketOffset = SideBefore; }
    if (APlayerController* Player = Cast<APlayerController>(Who->GetController()))
    {
        Player->SetControlRotation(FRotator(-10.f, Who->GetActorRotation().Yaw, 0.f));
        if (AKerbsideHUD* Hud = AKerbsideHUD::Of(Player)) Hud->CaptureMouse();
    }
    UE_LOG(LogTemp, Display, TEXT("Kerbside who: %s, kept"), *Who->CharacterName);
}

void UKerbsideWho::Tick(float Dt)
{
    Super::Tick(Dt);
    if (!ShotsTo.IsEmpty()) Try(Dt);
    if (!Who.IsValid()) { if (bAsking) { bAsking = false; DropTypist(); } return; }
    if (bAsking)
    {
        APlayerController* Player = Cast<APlayerController>(Who->GetController());
        if (!Player || !Who->Boom) return;
        if (!bPlaced)
        {
            bPlaced = true; ArmBefore = Who->Boom->TargetArmLength; SideBefore = Who->Boom->SocketOffset;
            if (AKerbsideHUD* Hud = AKerbsideHUD::Of(Player)) Hud->FreeMouse(false);
        }
        // Before you, at the height of the chest; you stand to the left of the panel.
        Who->Boom->TargetArmLength = ArmCm; Who->Boom->SocketOffset = FVector(0.0, 62.0, -18.0);
        Player->SetControlRotation(FRotator(-4.f, Who->GetActorRotation().Yaw + 180.f, 0.f));
        return;
    }
    if (bTold || Name.IsEmpty() || (Told += Dt) < 1.f) return;
    Told = 0.f;
    const TActorIterator<AKerbsideLiveCity> City(GetWorld());
    if (!City || !City->bConnected) return;
    const TWeakObjectPtr<UKerbsideWho> Me(this);
    City->Ask(FString::Printf(TEXT("{\"op\":\"who\",\"name\":%s}"), *KerbsideJson::Quoted(Name)), [Me](const TSharedPtr<FJsonObject>& Said)
    {
        bool bOk = false;
        if (Me.IsValid() && Said.IsValid() && Said->TryGetBoolField(TEXT("ok"), bOk) && bOk) Me->bTold = true;
    });
}

void UKerbsideWho::Try(float Dt)
{
    if (!Who.IsValid() || (Tried == 0 && Who->IsWaiting())) return;
    // (Seconds from when the street is in: for its pieces and the light to settle, then one step after another.)
    constexpr float At[] = { 12.f, 14.f, 20.f, 22.f, 30.f, 33.f };
    Trying += FMath::Min(Dt, .2f);
    // (Not asked, for it was kept: the second start. One picture, once the city has been told the name.)
    if (!bAsking && Tried == 0)
    {
        if (Trying < 12.f || !bTold) return;
        Tried = 5; FScreenshotRequest::RequestScreenshot(FPaths::Combine(ShotsTo, TEXT("who_again.png")), true, false);
        return;
    }
    if (Tried >= UE_ARRAY_COUNT(At) || Trying < At[Tried]) return;
    const auto Shot = [this](const TCHAR* Called) { FScreenshotRequest::RequestScreenshot(FPaths::Combine(ShotsTo, Called), true, false); };
    switch (Tried++)
    {
    case 0: Shot(TEXT("who_asked.png")); break;
    case 1: Wear(1); Wear(1); Typed = TEXT("Robin"); break;
    case 2: Shot(TEXT("who_chosen.png")); break;
    case 3: Done(); break;
    case 4: Shot(TEXT("who_begun.png")); break;
    default: UE_LOG(LogTemp, Display, TEXT("Kerbside who: tried, %s"), bAsking ? TEXT("still asking") : TEXT("begun")); FPlatformMisc::RequestExit(false);
    }
}

void UKerbsideWho::DrawOn(AKerbsideHUD* Hud, UCanvas* Canvas)
{
    if (!bAsking || !Who.IsValid() || !Hud || !Canvas) return;
    using namespace KerbsidePen;
    AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    const float U = Canvas->ClipY / 900.f, Wide = 430.f, High = 372.f;
    const FPen P{ Canvas, FVector2D(FMath::RoundToDouble(FMath::Min(Canvas->ClipX * .56, Canvas->ClipX - (Wide + 30.0) * U)), FMath::RoundToDouble((Canvas->ClipY - High * U) * .5)), U,
        [Play](const FString& Picture, int32 Pixels) { return Play ? Play->Picture(Picture, Pixels) : nullptr; } };
    const FLinearColor White(1.f, 1.f, 1.f, 1.f), Soft(1.f, 1.f, 1.f, .62f), Field(1.f, 1.f, 1.f, .12f), Blue = Hex(0x2f7cf6);
    P.Round(0.f, 0.f, Wide, High, 20.f, FLinearColor(.015f, .017f, .022f, .84f));
    P.Say(TEXT("Who are you?"), 26.f, 22.f, 27.f, White, true);
    P.Say(TEXT("Asked once. This is you from now on."), 26.f, 60.f, 15.f, Soft);
    const auto Key = [&](const TCHAR* Word, float X, float Y, float W, float H, const TCHAR* Id, bool bOn, const FLinearColor& Tint)
    {
        const FBox2D At = P.Area(X, Y, W, H);
        P.Round(X, Y, W, H, 12.f, bOn ? (Hud->Over(At) ? FMath::Lerp(Tint, White, .18f) : Tint) : FLinearColor(1.f, 1.f, 1.f, .07f));
        P.Middle(Word, X + W * .5f, Y + H * .5f - 12.f, 19.f, bOn ? White : Soft, true);
        if (bOn) Hud->AddButton(At, TEXT("who"), Id);
    };
    // The looks: which of how many, among those there are.
    const TArray<bool> Can = Looks();
    int32 Of = 0, Nth = 0;
    for (int32 I = 0; I < Can.Num(); ++I) if (Can[I]) { ++Of; if (I <= Look) Nth = Of; }
    P.Say(TEXT("Look"), 26.f, 100.f, 15.f, Soft);
    Key(TEXT("<"), 26.f, 122.f, 54.f, 48.f, TEXT("before"), Of > 1, Field);
    P.Middle(FString::Printf(TEXT("%d of %d"), Nth, Of), Wide * .5f, 135.f, 20.f, White, true);
    Key(TEXT(">"), Wide - 80.f, 122.f, 54.f, 48.f, TEXT("after"), Of > 1, Field);
    // The name, its end blinking.
    P.Say(TEXT("Name"), 26.f, 188.f, 15.f, Soft);
    P.Round(26.f, 210.f, Wide - 52.f, 50.f, 12.f, Field);
    const bool bBlink = FMath::Fmod(GetWorld()->GetRealTimeSeconds(), 1.0) < .55;
    if (Typed.IsEmpty()) P.Say(TEXT("Type your name"), 44.f, 223.f, 20.f, FLinearColor(1.f, 1.f, 1.f, .4f));
    else P.Say(Typed, 42.f, 223.f, 20.f, White, true);
    if (bBlink) P.Box(43.f + (Typed.IsEmpty() ? -4.f : P.Wide(Typed, 20.f, true)), 221.f, 2.f, 28.f, White);
    const bool bReady = !NameFrom(Typed).IsEmpty() && !Who->IsWaiting();
    Key(Who->IsWaiting() ? TEXT("The street is coming in") : TEXT("Begin"), 26.f, 280.f, Wide - 52.f, 50.f, TEXT("begin"), bReady, Blue);
    P.Middle(TEXT("Arrows: look     letters: name     Enter: begin"), Wide * .5f, 341.f, 13.f, Soft);
}
