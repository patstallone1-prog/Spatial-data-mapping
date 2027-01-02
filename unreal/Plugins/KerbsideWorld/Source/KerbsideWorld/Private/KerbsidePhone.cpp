// The mouse pointer, what it can press, and the phone (docs/167-unreal-systems.md): the page's phone
// (docs/city/phone.mjs) drawn on the HUD from what server/live/phone.mjs says is on its screen.
#include "GameFramework/PlayerInput.h"
#include "KerbsideGapLog.h"
#include "KerbsideArms.h"
#include "KerbsideChoices.h"
#include "KerbsideCornerMap.h"
#include "KerbsideHoops.h"
#include "KerbsidePlay.h"

#include "CanvasItem.h"
#include "Engine/Canvas.h"
#include "Engine/Engine.h"
#include "Engine/Font.h"
#include "Engine/Texture2D.h"
#include "Engine/World.h"
#include "Fonts/FontMeasure.h"
#include "Framework/Application/IInputProcessor.h"
#include "Framework/Application/SlateApplication.h"
#include "GameFramework/Pawn.h"
#include "GameFramework/PlayerController.h"
#include "HAL/IConsoleManager.h"
#include "InputCoreTypes.h"
#include "KerbsideIcons.h"
#include "KerbsideJson.h"
#include "KerbsideLiveCity.h"
#include "KerbsideMapPicture.h"
#include "KerbsideKitchen.h"
#include "KerbsideMenu.h"
#include "KerbsideVault.h"
#include "KerbsidePen.h"
#include "KerbsidePolygon.h"
#include "KerbsideHomeEditor.h"
#include "KerbsideTutorial.h"
#include "KerbsideWho.h"
#include "KerbsideWorldActors.h"
#include "Components/AudioComponent.h"
#include "Rendering/SlateRenderer.h"
#include "Sound/SoundWave.h"

using namespace KerbsideJson;
using namespace KerbsidePen;

namespace
{
    //: Nine by seventeen, as tall as the window lets it be: shorter than the page's phone, and so wider, for its words to be read
    //: (418 pixels across in a window of 810, where it was 357).
    constexpr float PhoneAspect = 9.f / 17.f, PhoneMargin = 10.f, PhoneUnits = 390.f;
    //: A page comes in this long (s), and what came of a press stays so long and a little more for each letter.
    constexpr float SlideSeconds = .2f, ToastSeconds = 1.8f;
    //: A press is heard: a heel on tile, quick and faint, is the nearest the city has to a tap on glass (there is no such recording).
    const TCHAR* TapSound = TEXT("step_tile-1");
    //: Someone this near can be clicked on to talk (server/live/play.mjs speakTo), cm.
    constexpr float TalkCm = 440.f;

    //: What the phone is drawn in: dark words on a light page, one colour an app.
    const uint32 PhonePaper = 0xf1f3f8, PhoneInk = 0x14171d, PhoneSoft = 0x59616d, PhoneRule = 0xe2e6ed, PhoneShade = 0xcfd5df, PhoneGood = 0x14804a, PhoneBad = 0xc92a2a;
    FLinearColor Darker(const FLinearColor& C, float By) { return FLinearColor(C.R * By, C.G * By, C.B * By, C.A); }
    FLinearColor TintIn(const TSharedPtr<FJsonObject>& O, const TCHAR* Key = TEXT("tint")) { FLinearColor C = Hex(0x5b6472); Paint(Str(O, Key), C); return C; }
    //: Whose a message is (play-talk.mjs iconOf), as phone-parts.mjs TINT has them.
    uint32 TintOf(const FString& Icon)
    {
        return Icon == TEXT("car") ? 0x3b6fb5 : Icon == TEXT("bag") ? 0x8a5bc7 : Icon == TEXT("work") ? 0x5e5ce6 : Icon == TEXT("law") ? 0x7a4fd0 : Icon == TEXT("cab") ? 0xc98a00 : Icon == TEXT("home") ? 0xd6336c : 0x5b6472;
    }

    /** The keys, while the phone's search line is typed in: they are its own, and nobody walks. */
    class FTypist : public IInputProcessor
    {
    public:
        explicit FTypist(AKerbsidePlay* In) : Play(In) {}
        virtual void Tick(const float, FSlateApplication&, TSharedRef<ICursor>) override {}
        virtual bool HandleKeyDownEvent(FSlateApplication&, const FKeyEvent& Key) override { return Play.IsValid() && Play->PhoneKeyDown(Key); }
        virtual const TCHAR* GetDebugName() const override { return TEXT("KerbsidePhone"); }
    private:
        TWeakObjectPtr<AKerbsidePlay> Play;
    };
}

// ---- the pointer ---------------------------------------------------------------------------------

AKerbsideHUD* AKerbsideHUD::Of(const APlayerController* Player) { return Player ? Cast<AKerbsideHUD>(Player->GetHUD()) : nullptr; }

void AKerbsideHUD::FreeMouse(bool bSay)
{
    APlayerController* Player = GetOwningPlayerController();
    if (!Player) return;
    bHeldOut = false; DownAt = -1.0;
    bMouseFree = true; FreedAt = bSay ? GetWorld()->GetRealTimeSeconds() : -100.0;
    Player->SetShowMouseCursor(true);
    FInputModeGameAndUI Mode;
    Mode.SetHideCursorDuringCapture(false);
    Mode.SetLockMouseToViewportBehavior(EMouseLockMode::DoNotLock);
    Player->SetInputMode(Mode);
    int32 W = 0, H = 0;
    Player->GetViewportSize(W, H);
    if (W > 0 && H > 0) Player->SetMouseLocation(W / 2, H / 2);
}

void AKerbsideHUD::CaptureMouse()
{
    APlayerController* Player = GetOwningPlayerController();
    if (!Player) return;
    // (Held out it was never let go of: setting the mode again would drop the keys you walk by.)
    if (bHeldOut && !bMouseFree) { bHeldOut = false; return; }
    bMouseFree = bHeldOut = false;
    Player->SetShowMouseCursor(false);
    Player->SetInputMode(FInputModeGameOnly());
}

void AKerbsideHUD::AddButton(const FBox2D& At, const FString& Act, const FString& Id) { Buttons.Add({ At, Act, Id }); }

const AKerbsideHUD::FButton* AKerbsideHUD::ButtonAt(const TArray<FButton>& Among, const FVector2D& Where)
{
    // (The last drawn is on top.)
    for (int32 I = Among.Num() - 1; I >= 0; --I) if (Among[I].At.IsInside(Where)) return &Among[I];
    return nullptr;
}

bool AKerbsideHUD::Over(const FBox2D& At) const { return IsMouseFree() && At.IsInside(Pointer); }

bool AKerbsideHUD::Tapped() const { return TapFrame != 0 && TapFrame == GFrameCounter; }

bool AKerbsideHUD::Ray(FVector& Eye, FVector& Way) const
{
    const APlayerController* Player = GetOwningPlayerController();
    int32 W = 0, H = 0;
    if (!Player) return false;
    Player->GetViewportSize(W, H);
    return W > 0 && LastSize.X > 0.0 && Player->DeprojectScreenPositionToWorld(Pointer.X * W / LastSize.X, Pointer.Y * H / LastSize.Y, Eye, Way);
}

void AKerbsideHUD::HoldPointer(APlayerController* Player)
{
    const double Now = GetWorld()->GetRealTimeSeconds();
    const UKerbsideArms* Arms = GetWorld()->GetSubsystem<UKerbsideArms>();
    // (Aiming, the button is the trigger's and nothing else's.)
    if (bMouseFree || (Arms && Arms->IsAiming())) { DownAt = -1.0; bHeldOut = false; return; }
    if (Player->WasInputKeyJustPressed(EKeys::LeftMouseButton)) DownAt = Now;
    const bool bDown = Player->IsInputKeyDown(EKeys::LeftMouseButton) || Now < TourHoldTill;
    if (bDown && DownAt >= 0.0 && !bHeldOut && Now - DownAt >= HoldS && LastSize.X > 0.0) { bHeldOut = true; Pointer = LastSize * .5; bPointerSet = false; }
    if (bHeldOut && Player->PlayerInput)
    {
        int32 W = 0, H = 0; Player->GetViewportSize(W, H);
        const double K = H > 0 ? LastSize.Y / H : 1.0;
        Pointer.X = FMath::Clamp(Pointer.X + Player->PlayerInput->GetRawKeyValue(EKeys::MouseX) * K, 1.0, LastSize.X - 2.0);
        Pointer.Y = FMath::Clamp(Pointer.Y - Player->PlayerInput->GetRawKeyValue(EKeys::MouseY) * K, 1.0, LastSize.Y - 2.0);
    }
    if (bDown || DownAt < 0.0) return;
    // Let go of: what the pointer is on, or, held for no time, the dot's click. (Held and thought better of: nothing.)
    const double For = Now - DownAt;
    DownAt = -1.0;
    if (bHeldOut) { Click(); bHeldOut = false; }
    else if (For <= TapS) TapFrame = GFrameCounter;
}

void AKerbsideHUD::DrawPointer()
{
    if (!Canvas || bMouseFree) return;
    const double Now = GetWorld()->GetRealTimeSeconds();
    const float U = FMath::Clamp(Canvas->ClipY / 900.f, .8f, 2.f), Round = bHeldOut || DownAt < 0.0 ? 0.f : Held(Now - DownAt);
    // Filling round the middle while you hold.
    const FVector2D C(Canvas->ClipX * .5f, Canvas->ClipY * .5f);
    for (int32 I = 0, N = FMath::CeilToInt32(Round * 32.f); I < N; ++I)
    {
        const float A = -UE_HALF_PI + I * UE_TWO_PI / 32.f, B = -UE_HALF_PI + FMath::Min(I + 1.f, Round * 32.f) * UE_TWO_PI / 32.f;
        FCanvasLineItem Line(C + FVector2D(FMath::Cos(A), FMath::Sin(A)) * 15.f * U, C + FVector2D(FMath::Cos(B), FMath::Sin(B)) * 15.f * U);
        Line.LineThickness = 3.f * U; Line.SetColor(FLinearColor::White);
        Canvas->DrawItem(Line);
    }
    if (!bHeldOut) return;
    // The arrow every pointer is: white, edged in black.
    const auto Arrow = [&](float S, const FVector2D& Off, const FLinearColor& Colour)
    {
        const FVector2D P = Pointer + Off;
        const FVector2D Tip = P, Foot = P + FVector2D(0.0, 21.0 * S), Notch = P + FVector2D(5.0 * S, 16.5 * S), Wing = P + FVector2D(15.0 * S, 15.0 * S), ShaftA = P + FVector2D(8.5 * S, 24.0 * S), ShaftB = P + FVector2D(11.8 * S, 22.6 * S), Notch2 = P + FVector2D(8.3 * S, 15.0 * S);
        for (const TStaticArray<FVector2D, 3>& T : { TStaticArray<FVector2D, 3>{ Tip, Foot, Notch }, TStaticArray<FVector2D, 3>{ Tip, Notch, Wing }, TStaticArray<FVector2D, 3>{ Notch, ShaftA, ShaftB }, TStaticArray<FVector2D, 3>{ Notch, ShaftB, Notch2 } })
        {
            FCanvasTriangleItem Item(T[0], T[1], T[2], GWhiteTexture);
            Item.SetColor(Colour); Item.BlendMode = SE_BLEND_Translucent;
            Canvas->DrawItem(Item);
        }
    };
    for (const FVector2D& Off : { FVector2D(-1.6, 0.0), FVector2D(1.6, 0.0), FVector2D(0.0, -2.2), FVector2D(0.0, 1.8) }) Arrow(U, Off * U, FLinearColor(0.f, 0.f, 0.f, .9f));
    Arrow(U, FVector2D::ZeroVector, FLinearColor::White);
}

void AKerbsideHUD::ReadPointer()
{
    APlayerController* Player = GetOwningPlayerController();
    int32 W = 0, H = 0;
    float X = 0.f, Y = 0.f;
    if (!Player || !Canvas || bPointerSet || bHeldOut || !Player->GetMousePosition(X, Y)) return;
    Player->GetViewportSize(W, H);
    if (W > 0 && H > 0) Pointer = FVector2D(X * Canvas->ClipX / W, Y * Canvas->ClipY / H);
}

void AKerbsideHUD::Click()
{
    if (!IsMouseFree()) return;
    AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    const FButton* On = ButtonAt(Buttons, Pointer);
    if (UKerbsideWho* Who = UKerbsideWho::In(GetWorld()); Who && Who->IsAsking()) { if (On && On->Act == TEXT("who")) { const FString Id = On->Id; Who->Pressed(Id); } return; }
    if (UKerbsideKitchen* Kitchen = UKerbsideKitchen::In(GetWorld()); Kitchen && Kitchen->IsOpen() && !(Play && Play->IsCard())) { if (On && On->Act == TEXT("kitchen")) { const FString Id = On->Id; Kitchen->Pressed(Id); } return; }
    if (UKerbsideMenu* Menu = UKerbsideMenu::In(GetWorld()); Menu && Menu->IsOpen()) { if (On && On->Act == TEXT("menu")) { const FString Id = On->Id; Menu->Pressed(Id); } return; }
    if (UKerbsideVault* Vault = UKerbsideVault::In(GetWorld()); Vault && Vault->IsOpen()) { if (On && On->Act == TEXT("things")) { const FString Id = On->Id; Vault->Pressed(Id); } return; }
    if (UKerbsideHomeEditor* Home = UKerbsideHomeEditor::In(GetWorld()); Home && Home->IsUp()) { const FString Act = On ? On->Act : FString(), Id = On ? On->Id : FString(); Home->Pressed(Act, Id, Pointer); return; }
    UKerbsideChoices* Choices = UKerbsideChoices::In(GetWorld());
    if (On && Choices && On->Act == TEXT("choose")) { const FString Id = On->Id; Choices->Choose(Id); return; }
    if (!On)
    {
        // Something of the city's under the pointer: as the dot does it.
        if (Choices && Choices->Press()) return;
        // Anywhere else: back to looking round, the phone put away.
        if (Play && Play->IsPhoneOut()) Play->PutPhone(false);
        CaptureMouse();
        return;
    }
    if (On->Act.IsEmpty() || !Play) { if (Play) Play->EndTyping(); return; }   // (the phone's own glass, between its buttons)
    Play->Pressed(On->Act, On->Id);
}

void AKerbsideHUD::Tick(float DeltaSeconds)
{
    Super::Tick(DeltaSeconds);
    APlayerController* Player = GetOwningPlayerController();
    if (!Player) return;
    if (Player->WasInputKeyJustPressed(EKeys::Escape))
    {
        AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
        AKerbsideHoops* Hoops = AKerbsideHoops::In(GetWorld());
        if (UKerbsideChoices* Choices = UKerbsideChoices::In(GetWorld()); Choices && Choices->IsOpen()) Choices->Leave();
        else if (Hoops && Hoops->IsPlaying() && !bMouseFree) Hoops->Leave();     // (out of the game first: the pointer is the next)
        else if (Play && Play->IsPhoneOut()) { Play->PutPhone(false); CaptureMouse(); }
        else if (bMouseFree) CaptureMouse(); else FreeMouse();
    }
    else if (bMouseFree && Player->WasInputKeyJustPressed(EKeys::LeftMouseButton)) Click();
    else HoldPointer(Player);
}

// ---- the phone -----------------------------------------------------------------------------------

UTexture2D* AKerbsidePlay::Picture(const FString& Name, int32 Pixels)
{
    const FString Key = FString::Printf(TEXT("%s|%d"), *Name, Pixels);
    if (const TObjectPtr<UTexture2D>* Had = Pictures.Find(Key)) return *Had;
    // (A window pulled wider and narrower would leave one of every size behind.)
    if (Pictures.Num() > 600) Pictures.Reset();
    UTexture2D* Made = KerbsideIcons::Make(Name, Pixels);
    Pictures.Add(Key, Made);
    return Made;
}

void AKerbsidePlay::PutPhone(bool bOut)
{
    if (!City) return;
    const double Now = GetWorld()->GetRealTimeSeconds();
    if (bOut && !bCityHeard)
    {
        Notes.Emplace(-1, FNote{ TEXT("Your phone has no signal yet: the city is still starting."), Now });
        return;
    }
    EndTyping(false);
    Phone = FPhone(); Toast.Reset(); Scrolled.Reset();
    PhoneTold = Now; bPhoneOut = bOut; bWaiting = false; PhoneScroll = PhoneScrollTo = 0.f; PhoneKey.Reset();
    if (!bOut) { ++PressN; Act(TEXT("phone"), TEXT("\"open\":false")); return; }   // (away at once; what is still on its way from the city is not shown: ReadPhone)
    // In your hand at once, what is on it when the city has answered.
    Phone.Page = Phone.Key = PhoneKey = TEXT("home"); Phone.Colour = Hex(0x1b2640);
    Wave(TapSound);
    AskPhone(TEXT("phone"), TEXT("\"open\":true"));
    if (AKerbsideHUD* Hud = AKerbsideHUD::Of(GetWorld()->GetFirstPlayerController())) Hud->FreeMouse(false);
}

void AKerbsidePlay::Tap()
{
    if (UAudioComponent* C = PlayAt(Wave(TapSound), nullptr, .14f, 2.3f, false, GetActorLocation())) C->Play();
}

void AKerbsidePlay::SayOnPhone(const FString& Text, bool bGood) { Toast = Text; bToastGood = bGood; ToastAt = GetWorld()->GetRealTimeSeconds(); }

void AKerbsidePlay::AskPhone(const FString& What, const FString& Fields, bool bWait)
{
    if (!City) return;
    const int32 N = ++PressN;
    bWaiting = bWait; AskedAt = GetWorld()->GetRealTimeSeconds();
    TWeakObjectPtr<AKerbsidePlay> Self(this);
    City->Ask(FString::Printf(TEXT("{\"act\":%s,%s,\"n\":%d}"), *Quoted(What), *Fields, N), [Self, N](const TSharedPtr<FJsonObject>& Told)
    {
        AKerbsidePlay* Play = Self.Get();
        if (!Play || N != Play->PressN) return;   // (pressed again since: that one's answer is the one)
        Play->bWaiting = false;
        if (!Told.IsValid()) { Play->SayOnPhone(TEXT("No signal. Try again."), false); return; }
        if (Told->HasField(TEXT("phone"))) Play->ReadPhone(Obj(Told, TEXT("phone")), true);
        const FString Error = Str(Told, TEXT("error")), Done = Str(Told, TEXT("said"));
        if (!Error.IsEmpty()) Play->SayOnPhone(Error, false); else if (!Done.IsEmpty()) Play->SayOnPhone(Done, true);
    });
}

void AKerbsidePlay::Pressed(const FString& What, const FString& Id)
{
    // (The map in the corner: a place on it, or the corner it is pulled by.)
    if (What == TEXT("map"))
    {
        AKerbsideHUD* Hud = AKerbsideHUD::Of(GetWorld()->GetFirstPlayerController());
        if (Hud && Corner) { if (Id != TEXT("pull")) Tap(); Corner->Pressed(Hud, Id); }
        return;
    }
    const double Now = GetWorld()->GetRealTimeSeconds();
    if (What == TEXT("press"))
    {
        // (Twice on the same thing while the first is on its way: once is meant.)
        if (bWaiting && Id == PressedId && Now - AskedAt < 2.0) return;
        PressedId = Id; PressedAt = Now;
        Tap();
        if (Id == TEXT("you")) { if (UKerbsideWho* Who = UKerbsideWho::In(GetWorld())) { PutPhone(false); if (!Who->Edit()) PutPhone(true); } return; }
        if (Id == TEXT("shut") || (Id == TEXT("home") && Phone.Page == TEXT("home")))
        {
            PutPhone(false);
            if (AKerbsideHUD* Hud = AKerbsideHUD::Of(GetWorld()->GetFirstPlayerController())) Hud->CaptureMouse();
            return;
        }
        if (Id == TEXT("search")) { if (bTyping) return; BeginTyping(); } else EndTyping(false);
        AskPhone(What, FString::Printf(TEXT("\"id\":%s"), *Quoted(Id)));
        return;
    }
    PressedId = Id; PressedAt = Now;
    if (What == TEXT("pick"))
    {
        FKerbsideGapLog::Key(TEXT("a choice"));
        const int32 Spoken = SayMine(Id);      // (in your own voice, now: the city hears that it has been said)
        // Picked: off the screen now, not when the city has answered.
        PickedFrom.Reset(); for (const FHint& H : Hints) PickedFrom.Add(H.Id);
        PickedAt = PressedAt; Hints.Reset();
        if (Spoken) { Act(What, FString::Printf(TEXT("\"id\":%s,\"said\":%d"), *Quoted(Id), Spoken)); return; }
    }
    Act(What, FString::Printf(TEXT("\"id\":%s"), *Quoted(Id)));
}

// ---- typing on it: the keys go to the search line, and to nobody else (FTypist)

void AKerbsidePlay::BeginTyping()
{
    bTyping = true; Typed = Phone.SearchText;
    if (Typist.IsValid() || !FSlateApplication::IsInitialized()) return;
    Typist = MakeShared<FTypist>(this);
    FSlateApplication::Get().RegisterInputPreProcessor(Typist);
}

void AKerbsidePlay::EndTyping(bool bTell)
{
    if (!bTyping) return;
    bTyping = false;
    if (bTell && bPhoneOut) TellTyped(false);
}

void AKerbsidePlay::DropTypist()
{
    bTyping = false;
    if (Typist.IsValid() && FSlateApplication::IsInitialized()) FSlateApplication::Get().UnregisterInputPreProcessor(Typist);
    Typist.Reset();
}

void AKerbsidePlay::TellTyped(bool bOn) { AskPhone(TEXT("type"), FString::Printf(TEXT("\"text\":%s,\"on\":%s"), *Quoted(Typed), bOn ? TEXT("true") : TEXT("false")), false); }

bool AKerbsidePlay::TypeKey(FString& Text, const FKey& Key, uint32 Letter, bool bShift, int32 Most)
{
    if (Key == EKeys::BackSpace) { if (Text.IsEmpty()) return false; Text.LeftChopInline(1); return true; }
    const TCHAR C = Key == EKeys::SpaceBar ? TEXT(' ') : static_cast<TCHAR>(Letter);
    if (Text.Len() >= Most || !(FChar::IsAlnum(C) || C == TEXT(' ') || C == TEXT('\'') || C == TEXT('-') || C == TEXT('.') || C == TEXT('&'))) return false;
    if (C == TEXT(' ') && (Text.IsEmpty() || Text.EndsWith(TEXT(" ")))) return false;
    Text.AppendChar(bShift ? C : FChar::ToLower(C));
    return true;
}

void AKerbsidePlay::TypeWords(const FString& Text)
{
    if (!bPhoneOut || !Phone.bSearch) return;
    if (!bTyping) BeginTyping();
    Typed = Text.Left(40); TellTyped(true);
}

bool AKerbsidePlay::PhoneKeyDown(const FKeyEvent& Event)
{
    if (!bTyping || !bPhoneOut) return false;
    const FKey Key = Event.GetKey();
    if (Event.IsCommandDown() || Event.IsControlDown() || Event.IsAltDown() || Key.IsModifierKey() || Key.IsMouseButton()) return false;
    if (Key == EKeys::Escape) { EndTyping(); return true; }
    if (Key == EKeys::Enter)
    {
        // The first of what was found.
        const FPhoneRow* First = Phone.Rows.FindByPredicate([](const FPhoneRow& Row) { return !Row.Id.IsEmpty(); });
        if (First) { const FString Id = First->Id; Pressed(TEXT("press"), Id); }
        return true;
    }
    if (TypeKey(Typed, Key, Event.GetCharacter(), Event.IsShiftDown())) TellTyped(true);
    return true;
}

// ---- what the city says is on it

void AKerbsidePlay::ReadPhone(const TSharedPtr<FJsonObject>& Told, bool bAnswer, bool bElse)
{
    const double Now = GetWorld()->GetRealTimeSeconds();
    const bool bThere = Told.IsValid() && !Str(Told, TEXT("page")).IsEmpty();
    AKerbsideHUD* Hud = AKerbsideHUD::Of(GetWorld()->GetFirstPlayerController());
    if (!bAnswer)
    {
        // (A snapshot made before the city heard it was taken out, or put away, or pressed, says the old thing.)
        if (bThere != bPhoneOut && Now - PhoneTold < 1.5) return;
        if (bThere && bPhoneOut && !IsPageFor(static_cast<int32>(Num(Told, TEXT("n"))), PressN, Now - AskedAt)) return;
    }
    if (!bThere)
    {
        if (!bPhoneOut) return;
        // Put away by the city: you are shown the way, or something is asked in its place (bElse: that has the pointer).
        EndTyping(false); Phone = FPhone(); PhoneKey.Reset(); bPhoneOut = bWaiting = false; PhoneTold = Now;
        if (Hud && !bElse) Hud->CaptureMouse();
        return;
    }
    if (!bPhoneOut) { bPhoneOut = true; PhoneTold = Now; Wave(TapSound); if (Hud) Hud->FreeMouse(false); }   // (taken out by the city: phone.mjs openPhone)
    const int32 Version = static_cast<int32>(Num(Told, TEXT("v"), -1.0));
    if (Version == Phone.Version) { Phone.Time = Str(Told, TEXT("time")); return; }
    if (Flag(Told, TEXT("same")))
    {
        // It has changed, and we were not told how: asked for whole.
        if (!City || Now - AgainAt < 1.0) return;
        AgainAt = Now;
        TWeakObjectPtr<AKerbsidePlay> Self(this);
        City->Ask(TEXT("{\"act\":\"phone\",\"again\":true}"), [Self, N = PressN](const TSharedPtr<FJsonObject>& Whole) { if (AKerbsidePlay* Play = Self.Get(); Play && Whole.IsValid() && N == Play->PressN && Play->bPhoneOut && Obj(Whole, TEXT("phone")).IsValid()) Play->ReadPhone(Obj(Whole, TEXT("phone")), true); });
        return;
    }
    FPhone Next;
    Next.Version = Version; Next.Page = Str(Told, TEXT("page")); Next.Key = Str(Told, TEXT("key")); Next.Depth = static_cast<int32>(Num(Told, TEXT("depth")));
    Next.Title = Str(Told, TEXT("title")); Next.Time = Str(Told, TEXT("time")); Next.Date = Str(Told, TEXT("date")); Next.Colour = TintIn(Told, TEXT("colour"));
    Next.bBack = Flag(Told, TEXT("back")); Next.bChat = Flag(Told, TEXT("chat"));
    if (const TSharedPtr<FJsonObject> Card = Obj(Told, TEXT("card"))) { Next.CardSmall = Str(Card, TEXT("small")); Next.CardBig = Str(Card, TEXT("big")); Next.CardSub = Str(Card, TEXT("sub")); Next.CardIcon = Str(Card, TEXT("icon")); Next.CardTint = TintIn(Card); }
    if (const TSharedPtr<FJsonObject> Search = Obj(Told, TEXT("search"))) { Next.bSearch = true; Next.SearchHint = Str(Search, TEXT("hint")); Next.SearchText = Str(Search, TEXT("text")); Next.bSearchOn = Flag(Search, TEXT("on")); }
    for (const auto& O : Objects(Told, TEXT("chips"))) Next.Chips.Add({ Str(O, TEXT("id")), Str(O, TEXT("word")), Str(O, TEXT("icon")), TintIn(O), Flag(O, TEXT("on")), false });
    for (const auto& O : Objects(Told, TEXT("buttons"))) Next.Buttons.Add({ Str(O, TEXT("id")), Str(O, TEXT("word")), FString(), FLinearColor::Gray, Flag(O, TEXT("primary")), Flag(O, TEXT("off")) });
    for (const auto& O : Objects(Told, TEXT("apps"))) Next.Apps.Add({ Str(O, TEXT("id")), Str(O, TEXT("name")), Str(O, TEXT("icon")), TintIn(O), static_cast<int32>(Num(O, TEXT("badge"))) });
    if (Next.Apps.Num()) Next.Apps.Add({ TEXT("you"), TEXT("You"), TEXT("person"), KerbsidePen::Hex(0x3b8f6b), 0 });      // (how you look: KerbsideWho.h)
    for (const auto& O : Objects(Told, TEXT("rows")))
    {
        FPhoneRow& Row = Next.Rows.Add_GetRef({ Str(O, TEXT("id")), Str(O, TEXT("text")), Str(O, TEXT("sub")), Str(O, TEXT("value")), Str(O, TEXT("tone")), Str(O, TEXT("icon")), TintIn(O), Flag(O, TEXT("strong")), Flag(O, TEXT("me")), Flag(O, TEXT("head")), Flag(O, TEXT("note")), Flag(O, TEXT("more")), Flag(O, TEXT("pick")), Flag(O, TEXT("half")) });
        Row.Bar = Float(O, TEXT("bar"), -1.f);
        if (const TSharedPtr<FJsonObject> Figure = Obj(O, TEXT("figure")))
        {
            Row.Most = Float(Figure, TEXT("most"), 100.f);
            for (const auto& A : Objects(Figure, TEXT("axes"))) Row.Axes.Add({ Str(A, TEXT("id")), Str(A, TEXT("name")), Float(A, TEXT("value")), Flag(A, TEXT("on")) });
        }
    }
    if (const TSharedPtr<FJsonObject> Map = Obj(Told, TEXT("map")))
    {
        Next.bMap = true;
        Next.Reach = FMath::Max(2000.0, Num(Map, TEXT("reach"), Next.Reach));
        const TArray<TSharedPtr<FJsonValue>>& Streets = *Arr(Map, TEXT("lines"));
        for (int32 I = 0; I + 4 < Streets.Num(); I += 5) Next.Lines.Add({ FVector2D(Streets[I]->AsNumber(), Streets[I + 1]->AsNumber()), FVector2D(Streets[I + 2]->AsNumber(), Streets[I + 3]->AsNumber()), Streets[I + 4]->AsNumber() > .5 });
        const TArray<TSharedPtr<FJsonValue>>& Route = *Arr(Map, TEXT("route"));
        for (int32 I = 0; I + 1 < Route.Num(); I += 2) Next.Route.Add(FVector2D(Route[I]->AsNumber(), Route[I + 1]->AsNumber()));
        for (const auto& O : Objects(Map, TEXT("pins"))) Next.Pins.Add({ FVector2D(Num(O, TEXT("x")), Num(O, TEXT("y"))), Str(O, TEXT("name")), Str(O, TEXT("id")), Str(O, TEXT("icon")), TintIn(O) });
    }
    if (Next.Key != PhoneKey)
    {
        // Another page comes in from the side it lies on, at its top; one you go back to is where you left it.
        const bool bDeeper = Next.Depth >= Phone.Depth;
        Scrolled.Add(PhoneKey, PhoneScroll);
        PhoneScroll = PhoneScrollTo = bDeeper ? 0.f : Scrolled.FindRef(Next.Key);
        PhoneKey = Next.Key; SlideFrom = bDeeper ? 1.f : -1.f; SlidAt = Now;
    }
    if (bAnswer && bTyping && !Next.bSearchOn) EndTyping(false);
    Phone = MoveTemp(Next);
}

bool AKerbsidePlay::ScrollPhone(float By)
{
    if (!IsPhoneOut()) return false;
    PhoneScrollTo = FMath::Max(0.f, PhoneScrollTo + By);
    return true;
}

void AKerbsidePlay::ReadMail(const TSharedPtr<FJsonObject>& Told)
{
    if (!Told.IsValid()) { Mail = FMail(); return; }
    const int32 N = static_cast<int32>(Num(Told, TEXT("n")));
    if (N == Mail.Number) return;
    Mail = { N, Str(Told, TEXT("name")), Str(Told, TEXT("icon")), Str(Told, TEXT("text")), Flag(Told, TEXT("answer")), GetWorld()->GetRealTimeSeconds() };
}

/** Top right, under the clock: it slides in, and the phone (T) is where it is answered. */
void AKerbsidePlay::DrawMail(UCanvas* Canvas)
{
    if (Mail.Number < 0) return;
    const float U = FMath::Clamp(Canvas->ClipY / 900.f, .8f, 1.6f), Wide = 372.f, In = FMath::Clamp(static_cast<float>(GetWorld()->GetRealTimeSeconds() - Mail.At) / .25f, 0.f, 1.f);
    const FPen P{ Canvas, FVector2D(Canvas->ClipX - (Wide + 24.f) * U * In, 78.f), U, [this](const FString& Name, int32 Pixels) { return Picture(Name, Pixels); } };
    const TArray<FString> Lines = P.Fit(Mail.Text, 16.f, Wide - 90.f, 2);
    const float High = 66.f + Lines.Num() * 21.f;
    P.Round(0.f, 3.f, Wide, High, 18.f, Hex(0x000000, .3f));
    P.Round(0.f, 0.f, Wide, High, 18.f, FLinearColor::White);
    P.Tile(Mail.Icon, 14.f, 14.f, 48.f, Hex(TintOf(Mail.Icon)));
    P.Say(Mail.Name, 76.f, 11.f, 17.f, Hex(PhoneInk), true);
    float Y = 34.f;
    for (const FString& Line : Lines) { P.Say(Line, 76.f, Y, 16.f, Hex(PhoneInk)); Y += 21.f; }
    P.Say(Mail.bAnswer ? TEXT("T: answer on your phone") : TEXT("T: read it on your phone"), 76.f, Y + 3.f, 15.f, Hex(0x1f6fe5), true);
}

void AKerbsidePlay::DrawPhone(AKerbsideHUD* Hud, UCanvas* Canvas)
{
    const float W = Canvas->ClipX, H = Canvas->ClipY, High = FMath::Max(260.f, H - PhoneMargin * 2.f), Wide = High * PhoneAspect;
    const FPen P{ Canvas, FVector2D(FMath::RoundToDouble((W - Wide) * .5f), FMath::RoundToDouble((H - High) * .5f)), Wide / PhoneUnits, [this](const FString& Name, int32 Pixels) { return Picture(Name, Pixels); } };
    const float Tall = PhoneUnits / PhoneAspect, Edge = 10.f, L = 24.f, R = PhoneUnits - L, Broad = R - L, Inner = PhoneUnits - 2.f * Edge;
    const FLinearColor White = FLinearColor::White, Dark = Hex(PhoneInk), Quiet = Hex(PhoneSoft), Page = Hex(PhonePaper), App = Phone.Colour;
    const double Now = GetWorld()->GetRealTimeSeconds();
    // Down at once under the finger, and until the city has answered.
    const auto Held = [&](const FString& Id) { return !Id.IsEmpty() && Id == PressedId && (bWaiting || Now - PressedAt < .16); };
    const auto Busy = [&](const FString& Id) { return bWaiting && Id == PressedId && Now - PressedAt > .15; };
    const auto Press = [&](const FBox2D& At, const FString& Id) { if (!Id.IsEmpty()) Hud->AddButton(At, TEXT("press"), Id); };
    const auto Under = [&](const FLinearColor& Back, const FBox2D& At, const FString& Id, const FLinearColor& Tint) { return FMath::Lerp(Back, Tint, Held(Id) ? .28f : Hud->Over(At) ? .1f : 0.f); };
    const auto Dots = [&](float X, float Y, const FLinearColor& C) { for (int32 I = 0; I < 3; ++I) P.Disc(X + (I - 1) * 11.f, Y, 3.5f, FLinearColor(C.R, C.G, C.B, .35f + .65f * FMath::Max(0.f, FMath::Sin(static_cast<float>(FMath::Fmod(Now, 60.0)) * 9.f - I * .9f)))); };
    // Its glass: a click on it is not a click on the street.
    P.Round(-3.f, -3.f, PhoneUnits + 6.f, Tall + 6.f, 55.f, Hex(0x3a3d44));
    P.Round(0.f, 0.f, PhoneUnits, Tall, 52.f, Hex(0x0c0d10));
    const bool bHome = Phone.Page == TEXT("home");
    P.Round(Edge, Edge, Inner, Tall - 2.f * Edge, 42.f, bHome ? App : Page);
    Hud->AddButton(P.Area(0.f, 0.f, PhoneUnits, Tall), FString(), FString());
    const float Foot = Tall - Edge - 32.f, In = FMath::InterpEaseOut(0.f, 1.f, FMath::Clamp(static_cast<float>(Now - SlidAt) / SlideSeconds, 0.f, 1.f), 2.f), Aside = SlideFrom * 14.f * (1.f - In);
    float ToastLow = Foot - 6.f;

    if (bHome)
    {
        // The time, what matters now, and the apps.
        P.Say(Phone.Time, L + 2.f, 52.f, 44.f, White, true);
        P.Say(Phone.Date, L + 4.f, 105.f, 16.f, Hex(0xd5dcec));
        float Y = 138.f; int32 Halves = 0;
        for (const FPhoneRow& Row : Phone.Rows)
        {
            const bool bRight = Row.bHalf && Halves % 2 == 1;
            const float X = bRight ? L + Broad * .5f + 5.f : L, Wd = Row.bHalf ? Broad * .5f - 5.f : Broad, Hi = Row.bHalf ? 72.f : 80.f;
            const FBox2D At = P.Area(X, Y, Wd, Hi);
            const float Down = Held(Row.Id) ? 2.f : 0.f;
            P.Round(X, Y + 3.f, Wd, Hi, 18.f, Hex(0x0d1424));
            P.Round(X, Y + Down, Wd, Hi, 18.f, Under(White, At, Row.Id, Row.Tint));
            const float Size = Row.bHalf ? 40.f : 48.f, TextX = X + Size + (Row.bHalf ? 20.f : 26.f), TextW = Wd - (TextX - X) - (Row.bHalf ? 8.f : 32.f);
            P.Tile(Row.Icon, X + (Row.bHalf ? 10.f : 14.f), Y + Down + (Hi - Size) * .5f, Size, Row.Tint);
            const TArray<FString> Head = P.Fit(Row.Text, Row.bHalf ? 17.f : 18.f, TextW, 1, true), Sub = P.Fit(Row.Sub, 15.f, TextW, 1);
            if (Head.Num()) P.Say(Head[0], TextX, Y + Down + Hi * .5f - (Sub.Num() ? 22.f : 11.f), Row.bHalf ? 17.f : 18.f, Dark, true);
            if (Sub.Num()) P.Say(Sub[0], TextX, Y + Down + Hi * .5f + 2.f, 15.f, Quiet);
            if (Busy(Row.Id)) Dots(X + Wd - 24.f, Y + Hi * .5f, Row.Tint); else if (!Row.bHalf) P.Draw(TEXT("chevron"), X + Wd - 30.f, Y + Down + Hi * .5f - 10.f, 20.f, Hex(0x8a93a1));
            Press(At, Row.Id);
            if (Row.bHalf) { if (bRight) Y += Hi + 12.f; ++Halves; } else Y += Hi + 12.f;
        }
        Y = FMath::Max(Y + 10.f, 326.f);
        for (int32 I = 0; I < Phone.Apps.Num(); ++I)
        {
            const FPhoneApp& A = Phone.Apps[I];
            // (Four across and three down: eleven of them stand on it whole.)
            const float X = PhoneUnits * .5f + ((I % 4) - 1.5f) * 88.f, Top = Y + (I / 4) * 122.f, S = 64.f, Down = Held(A.Id) ? 3.f : 0.f;
            const FBox2D At = P.Area(X - 44.f, Top - 8.f, 88.f, 118.f);
            const FLinearColor Tint = Held(A.Id) ? Darker(A.Tint, .7f) : Hud->Over(At) ? FMath::Lerp(A.Tint, White, .16f) : A.Tint;
            P.Round(X - S * .5f, Top + 4.f, S, S, 20.f, Hex(0x0d1424));
            P.Round(X - S * .5f, Top + Down, S, S, 20.f, Tint);
            if (Busy(A.Id)) Dots(X, Top + S * .5f, White); else P.Draw(A.Icon, X - 19.f, Top + Down + 13.f, 38.f, White);
            const TArray<FString> AppName = P.Fit(A.Name, 15.f, 86.f, 2, true);
            for (int32 K = 0; K < AppName.Num(); ++K) P.Middle(AppName[K], X, Top + 71.f + K * 17.f, 15.f, White, true);
            if (A.Badge > 0) { P.Disc(X + S * .5f - 3.f, Top + 3.f, 14.f, App); P.Disc(X + S * .5f - 3.f, Top + 3.f, 12.f, Hex(0xe5322d)); P.Middle(FString::FromInt(FMath::Min(99, A.Badge)), X + S * .5f - 3.f, Top - 7.f, 15.f, White, true); }
            Press(At, A.Id);
        }
        if (!Phone.Apps.Num() && bWaiting) Dots(PhoneUnits * .5f, Tall * .5f, White);
    }
    else
    {
        // How it lies: the name and the search line in the app's colour, the chips and the map under them, the rows, the buttons.
        const float BandLow = Phone.bSearch ? 164.f : 108.f;
        float Top = BandLow + 10.f, ChipX = L, ChipY = Top;
        TArray<FVector4f> ChipAt;
        for (const FPhoneButton& C : Phone.Chips)
        {
            const float Need = P.Wide(C.Word, 16.f, true) + 30.f + (C.Icon.IsEmpty() ? 0.f : 26.f);
            if (ChipX + Need > R && ChipX > L) { ChipX = L; ChipY += 48.f; }
            ChipAt.Add(FVector4f(ChipX, ChipY, Need, 40.f)); ChipX += Need + 8.f;
        }
        if (ChipAt.Num()) Top = ChipY + 50.f;
        const float MapTop = Top, MapHigh = 212.f;
        if (Phone.bMap) Top += MapHigh + 8.f;
        TArray<TArray<FString>> Words; float ButtonsHigh = 0.f;
        for (const FPhoneButton& B : Phone.Buttons) { Words.Add(P.Fit(B.Word, 18.f, Broad - 28.f, 2, true)); ButtonsHigh += 30.f + Words.Last().Num() * 23.f + 9.f; }
        const float Low = Foot - ButtonsHigh - (Phone.Buttons.Num() ? 6.f : 0.f);
        ToastLow = Low - 8.f;

        // ---- the rows, moved by the scroll; what sticks out over the head is covered after, and none is drawn below the foot.
        // What can be pressed is a white card with an arrow; what is only read lies flat on the page.
        const auto IsCard = [&](int32 I) { return Phone.Rows.IsValidIndex(I) && !Phone.bChat && !Phone.Rows[I].Id.IsEmpty() && !Phone.Rows[I].bMore; };
        const float CardHigh = Phone.CardBig.IsEmpty() ? 0.f : 126.f;
        struct FLaid { TArray<FString> Text, Sub; float High; KerbsidePolygon::FLaid Figure; };
        TArray<FLaid> Laid; float All = CardHigh;
        for (int32 I = 0; I < Phone.Rows.Num(); ++I)
        {
            const FPhoneRow& Row = Phone.Rows[I]; FLaid Q;
            const bool bCard = IsCard(I);
            const float ValueWide = Row.Value.IsEmpty() ? 0.f : FMath::Min(Broad * .5f, P.Wide(Row.Value, 16.f, true) + 10.f), Text = Phone.bChat ? Broad * .76f : Broad - (bCard ? 26.f : 8.f) - ValueWide - (Row.Icon.IsEmpty() ? 0.f : 54.f) - (bCard ? 22.f : 0.f);
            Q.Text = P.Fit(Row.Text, Row.bHead || Row.bNote ? 16.f : 17.f, Text, Phone.bChat ? 14 : Row.bNote ? 4 : 2, bCard || Row.bHead); if (!Row.Sub.IsEmpty()) Q.Sub = P.Fit(Row.Sub, 15.f, Text, 3);
            const float Deep = Q.Text.Num() * 22.f + Q.Sub.Num() * 19.f;
            Q.High = Phone.bChat ? Q.Text.Num() * 23.f + 28.f : Row.bHead ? 44.f : Row.bNote ? Deep + 14.f : Row.bMore ? 58.f : bCard ? FMath::Max(64.f, Deep + 24.f) : FMath::Max(50.f, Deep + 16.f);
            if (Row.Bar >= 0.f) Q.High += 14.f;
            // (A figure is a card of its own: what it is called over it, if anything.)
            if (Row.Axes.Num() > 2)
            {
                Q.Figure = KerbsidePolygon::Lay(Row.Axes, Broad, [&](const FString& Word) { return P.Wide(Word, KerbsidePolygon::NameSize, true); });
                Q.High = (Row.Text.IsEmpty() ? 14.f : 62.f) + Q.Figure.High + 14.f + 12.f;
            }
            if (bCard && !IsCard(I + 1)) Q.High += 8.f;   // (room under the last of a card)
            All += Q.High; Laid.Add(MoveTemp(Q));
        }
        const float Room = Low - Top, Most = FMath::Max(0.f, All + 14.f - Room);
        PhoneScrollTo = FMath::Clamp(PhoneScrollTo, 0.f, Most);
        PhoneScroll = FMath::Clamp(FMath::FInterpTo(PhoneScroll, PhoneScrollTo, GetWorld()->GetDeltaSeconds(), 18.f), 0.f, Most);
        const float X0 = L + Aside, X1 = R + Aside;
        float Y = Top - (Phone.bChat ? Most - PhoneScroll : PhoneScroll);   // (a conversation opens at its end)
        const auto Slab = [&](float X, float SY, float SW, float SH, float SR, const FLinearColor& Colour, bool bUpper = true, bool bLower = true)
        {
            const float A = FMath::Max(SY, Top - 30.f), B = FMath::Min(SY + SH, Low);
            if (B - A < 1.f) return;
            P.Round(X, A, SW, B - A, SR, Colour, bUpper && A <= SY, bLower && B >= SY + SH);
        };
        const auto Seen = [&](float LineY, float LineHigh) { return LineY + LineHigh > Top && LineY + LineHigh <= Low + 3.f && LineY > Top - 60.f; };
        if (CardHigh > 0.f)
        {
            if (Y + CardHigh > Top)
            {
                Slab(X0, Y, Broad, CardHigh - 14.f, 20.f, Phone.CardTint);
                if (!Phone.CardIcon.IsEmpty() && Seen(Y + 30.f, 52.f)) P.Draw(Phone.CardIcon, X1 - 68.f, Y + 30.f, 52.f, FLinearColor(1.f, 1.f, 1.f, .3f));
                if (Seen(Y + 13.f, 20.f)) P.Say(Phone.CardSmall, X0 + 18.f, Y + 13.f, 16.f, White);
                float Size = 32.f; while (Size > 18.f && P.Wide(Phone.CardBig, Size, true) > Broad - 36.f) Size -= 2.f;
                if (Seen(Y + 35.f, 38.f)) P.Say(Phone.CardBig, X0 + 18.f, Y + 36.f + (32.f - Size) * .5f, Size, White, true);
                const TArray<FString> Sub = P.Fit(Phone.CardSub, 16.f, Broad - 36.f, 1);
                if (Sub.Num() && Seen(Y + 80.f, 20.f)) P.Say(Sub[0], X0 + 18.f, Y + 80.f, 16.f, White);
            }
            Y += CardHigh;
        }
        for (int32 I = 0; I < Phone.Rows.Num(); ++I)
        {
            const FPhoneRow& Row = Phone.Rows[I]; const FLaid& Q = Laid[I];
            const float At = Y; Y += Q.High;
            if (At + Q.High <= Top || At >= Low) continue;
            if (Phone.bChat)
            {
                float Need = 0.f; for (const FString& Line : Q.Text) Need = FMath::Max(Need, P.Wide(Line, 17.f));
                const float X = Row.bMe ? X1 - Need - 28.f : X0;
                Slab(X, At + 4.f, Need + 28.f, Q.High - 8.f, 18.f, Row.bMe ? App : White);
                for (int32 K = 0; K < Q.Text.Num(); ++K) if (Seen(At + 13.f + K * 23.f, 21.f)) P.Say(Q.Text[K], X + 14.f, At + 13.f + K * 23.f, 17.f, Row.bMe ? White : Dark);
                continue;
            }
            if (Row.Axes.Num() > 2)
            {
                Slab(X0, At + 3.f, Broad, Q.High - 12.f, 18.f, Hex(PhoneShade)); Slab(X0, At, Broad, Q.High - 12.f, 18.f, White);
                if (!Row.Text.IsEmpty()) { if (Seen(At + 12.f, 22.f)) P.Say(Row.Text, X0 + 16.f, At + 12.f, 18.f, Dark, true); if (Seen(At + 35.f, 18.f) && Q.Sub.Num()) P.Say(Q.Sub[0], X0 + 16.f, At + 35.f, 15.f, Quiet); }
                const FVector2D Lies(X0, At + (Row.Text.IsEmpty() ? 14.f : 62.f));
                int32 On = INDEX_NONE; const int32 N = Row.Axes.Num();
                for (int32 K = 0; K < N; ++K) for (const FBox2D& Hit : KerbsidePolygon::Hits(Q.Figure, K, N, Row.Axes[K].Value, Row.Most))
                {
                    const double A = FMath::Max(Lies.Y + Hit.Min.Y, static_cast<double>(Top)), B = FMath::Min(Lies.Y + Hit.Max.Y, static_cast<double>(Low));
                    if (B - A < 6.0) continue;
                    const FBox2D Where = P.Area(static_cast<float>(Lies.X + Hit.Min.X), static_cast<float>(A), static_cast<float>(Hit.GetSize().X), static_cast<float>(B - A));
                    if (Hud->Over(Where) || Held(Row.Axes[K].Id)) On = K;
                    Press(Where, Row.Axes[K].Id);
                }
                KerbsidePolygon::Draw(P, Lies, Q.Figure, Row.Axes, Row.Most, Row.Tint, In, Top - 30.f, Low, On);
                continue;
            }
            if (Row.bHead) { for (const FString& T : Q.Text) if (Seen(At + 17.f, 20.f)) { P.Say(T, X0 + 4.f, At + 17.f, 16.f, Quiet, true); break; } continue; }
            if (Row.bMore)
            {
                const FBox2D Whole = P.Area(L, FMath::Max(At + 4.f, Top), Broad, FMath::Min(At + 50.f, Low) - FMath::Max(At + 4.f, Top));
                Slab(X0, At + 4.f, Broad, 46.f, 14.f, Under(FMath::Lerp(White, App, .1f), Whole, Row.Id, App));
                if (Busy(Row.Id)) Dots(X0 + Broad * .5f, At + 27.f, App); else if (Seen(At + 16.f, 22.f)) P.Middle(Row.Text, X0 + Broad * .5f, At + 16.f, 17.f, App, true);
                Press(Whole, Row.Id);
                continue;
            }
            const bool bCard = IsCard(I), bFirst = !IsCard(I - 1), bLast = !IsCard(I + 1);
            const float Deep = Q.High - (bCard && bLast ? 8.f : 0.f), Mid = At + Deep * .5f, Off = bCard ? 13.f : 4.f;
            const FBox2D Whole = P.Area(L, FMath::Max(At, Top), Broad, FMath::Min(At + Deep, Low) - FMath::Max(At, Top));
            if (bCard)
            {
                if (bLast) Slab(X0, At + Deep - 22.f, Broad, 25.f, 18.f, Hex(PhoneShade), false, true);
                Slab(X0, At, Broad, Deep, 18.f, Under(White, Whole, Row.Id, App), bFirst, bLast);
                if (!bFirst && Seen(At, 1.f)) P.Box(X0 + 14.f, At, Broad - 28.f, 1.f, Hex(PhoneRule));
            }
            const FLinearColor Tone = Row.Tone == TEXT("good") ? Hex(PhoneGood) : Row.Tone == TEXT("bad") ? Hex(PhoneBad) : bCard ? Quiet : Dark;
            const float TextX = X0 + Off + (Row.Icon.IsEmpty() ? 0.f : 54.f), TextHigh = Q.Text.Num() * 22.f + Q.Sub.Num() * 19.f;
            if (!Row.Icon.IsEmpty() && Seen(Mid - 21.f, 42.f)) { if (bCard) P.Tile(Row.Icon, X0 + Off, Mid - 21.f, 42.f, Row.Tint); else P.Draw(Row.Icon, X0 + Off + 7.f, Mid - 14.f, 28.f, Row.Tint); }
            float Line = Mid - TextHigh * .5f - (Row.Bar >= 0.f ? 7.f : 1.f);
            for (const FString& T : Q.Text) { if (Seen(Line, 21.f)) P.Say(T, TextX, Line, Row.bNote ? 16.f : 17.f, Row.bNote ? Quiet : Dark, bCard); Line += 22.f; }
            for (const FString& T : Q.Sub) { if (Seen(Line, 18.f)) P.Say(T, TextX, Line, 15.f, Quiet); Line += 19.f; }
            if (Row.Bar >= 0.f)
            {
                const float BarY = At + Deep - 15.f, BarW = X1 - Off - TextX, Has = FMath::Max(BarW * FMath::Clamp(Row.Bar * In, 0.f, 1.f), 8.f);
                Slab(TextX, BarY, BarW, 8.f, 4.f, Hex(PhoneShade)); Slab(TextX, BarY, Has, 8.f, 4.f, Row.Tone == TEXT("bad") ? Hex(PhoneBad) : Row.Tint);
            }
            const float ValueX = X1 - Off - (Row.bPick ? 26.f : bCard ? 20.f : 0.f);
            if (!Row.Value.IsEmpty() && Seen(Mid - 11.f, 21.f)) P.Right(Row.Value, ValueX, Mid - 11.f, 16.f, Tone, true);
            if (bCard && Seen(Mid - 9.f, 18.f))
            {
                if (Busy(Row.Id)) Dots(X1 - 22.f, Mid, App);
                else if (Row.bPick) { P.Disc(X1 - 19.f, Mid, 9.f, Row.bStrong ? App : Hex(PhoneShade)); if (Row.bStrong) P.Draw(TEXT("tick"), X1 - 26.f, Mid - 7.f, 14.f, White); else P.Disc(X1 - 19.f, Mid, 7.f, White); }
                else P.Draw(TEXT("chevron"), X1 - 29.f, Mid - 9.f, 18.f, Hex(0x8a93a1));
            }
            Press(Whole, Row.Id);
        }
        // (A page comes in out of its own paper.)
        if (In < 1.f) P.Box(Edge, Top, Inner, Low - Top, FLinearColor(Page.R, Page.G, Page.B, 1.f - In));
        P.Box(Edge, BandLow - 6.f, Inner, Top - BandLow + 6.f, Page);
        if (Most > 1.f)   // how far down it is
        {
            const float Bar = FMath::Max(30.f, Room * Room / (All + 14.f)), Share = (Phone.bChat ? Most - PhoneScroll : PhoneScroll) / Most;
            P.Round(R + 6.f, Top + (Room - Bar) * Share, 5.f, Bar, 2.5f, Hex(0xaab2bf));
        }

        // ---- the head, in the app's own colour
        P.Round(Edge, Edge, Inner, BandLow - Edge, 42.f, App, true, false);
        float TitleX = L + 2.f;
        if (Phone.bBack)
        {
            const FBox2D At = P.Area(Edge, 50.f, 64.f, 56.f); const FString Id = TEXT("back");
            P.Disc(L + 18.f, 77.f, 20.f, FLinearColor(1.f, 1.f, 1.f, Held(Id) ? .5f : Hud->Over(At) ? .34f : .2f));
            P.Draw(TEXT("back"), L + 5.f, 65.f, 24.f, White);
            Press(At, Id); TitleX = L + 50.f;
        }
        const float TitleSize = P.Wide(Phone.Title, 28.f, true) <= R - TitleX ? 28.f : 22.f;
        const TArray<FString> Title = P.Fit(Phone.Title, TitleSize, R - TitleX, 1, true);
        if (Title.Num()) P.Say(Title[0], TitleX, 77.f - TitleSize * .62f, TitleSize, White, true);
        if (Phone.bSearch)
        {
            const FBox2D At = P.Area(L, 110.f, Broad, 44.f); const FString Shown = bTyping ? Typed : Phone.SearchText;
            P.Round(L, 110.f, Broad, 44.f, 14.f, Hud->Over(At) && !bTyping ? Hex(0xeef4ff) : White);
            P.Draw(TEXT("search"), L + 12.f, 120.f, 24.f, bTyping ? App : Quiet);
            // (The end of a long line, where you are writing.)
            FString Tail = Shown; while (Tail.Len() > 1 && P.Wide(Tail, 18.f) > Broad - 96.f) Tail.RightChopInline(1);
            if (Shown.IsEmpty()) P.Say(bTyping ? FString(TEXT("Type here")) : Phone.SearchHint, L + (bTyping ? 52.f : 46.f), 120.f, 17.f, Hex(0x737c89)); else P.Say(Tail, L + 46.f, 119.f, 18.f, Dark);
            if (bTyping && FMath::Fmod(Now, 1.0) < .55) P.Box(L + 47.f + (Shown.IsEmpty() ? 0.f : P.Wide(Tail, 18.f)), 119.f, 2.5f, 26.f, App);
            Press(At, TEXT("search"));
            if (bTyping || !Shown.IsEmpty()) { P.Draw(TEXT("cross"), R - 32.f, 122.f, 20.f, Quiet); Press(P.Area(R - 46.f, 110.f, 46.f, 44.f), TEXT("back")); }
        }
        for (int32 I = 0; I < Phone.Chips.Num(); ++I)
        {
            const FPhoneButton& C = Phone.Chips[I]; const FVector4f& A = ChipAt[I];
            const FBox2D At = P.Area(A.X, A.Y, A.Z, A.W); const float Down = Held(C.Id) ? 2.f : 0.f;
            P.Round(A.X, A.Y + 3.f, A.Z, A.W, 20.f, Hex(PhoneShade));
            P.Round(A.X, A.Y + Down, A.Z, A.W, 20.f, C.bOn ? App : Under(White, At, C.Id, App));
            if (!C.Icon.IsEmpty()) P.Draw(C.Icon, A.X + 12.f, A.Y + Down + 9.f, 22.f, C.bOn ? White : C.Tint);
            P.Say(C.Word, A.X + 15.f + (C.Icon.IsEmpty() ? 0.f : 24.f), A.Y + Down + 9.f, 16.f, C.bOn ? White : Dark, true);
            Press(At, C.Id);
        }

        // ---- the map: north up, you in the middle, the streets as the cars have them
        const APawn* Pawn = GetWorld()->GetFirstPlayerController() ? GetWorld()->GetFirstPlayerController()->GetPawn() : nullptr;
        if (Phone.bMap && Pawn)
        {
            using namespace KerbsideMapPicture;
            const float Scale = Broad * .5f / Phone.Reach;
            const FVector2D Me(Pawn->GetActorLocation()), Mid(L + Broad * .5f, MapTop + MapHigh * .5f), Half(Phone.Reach, Phone.Reach * MapHigh / Broad);
            FView View; View.Mid = Mid; View.Half = FVector2D(Broad, MapHigh) * .5; View.Me = Me; View.Scale = Scale;
            P.Round(L, MapTop, Broad, MapHigh, 14.f, Hex(0xdfe5dc));
            FLook Look; Look.Minor = White; Look.Main = Hex(0xffd36b); Look.Route = Hex(0x1f6fe5);
            Look.MinorWide = FMath::Clamp(1100.f * Scale, 1.5f, 7.f); Look.MainWide = Look.MinorWide * 1.7f;
            TArray<FCanvasUVTri> Tris;
            Streets(Tris, P, View, Phone.Lines, Look); Route(Tris, P, View, Phone.Route, 0, false, Look); Fill(P, Tris);
            // What is yours and who would take you on are pinned before the rest, and a shop has no pin where another stands already.
            TArray<FStuck> Stuck;
            for (int32 Pass = 0; Pass < 2; ++Pass) for (const FKerbsideMapPin& One : Phone.Pins)
            {
                if ((One.Icon == TEXT("place")) != (Pass == 1)) continue;
                // (Off the map: at its edge, the way to go.)
                FVector2D At = One.At - Me;
                const bool bOff = Hold(At, Half * .9);
                if (bOff && Pass == 1 && Phone.Pins.Num() > 1) continue;
                const FVector2D S = Mid + At * Scale;
                if (Pass == 1 && Stuck.ContainsByPredicate([&](const FStuck& O) { return FVector2D::Distance(O.At, S) < 28.0; })) continue;
                Stuck.Add({ S, &One, bOff });
            }
            for (int32 I = Stuck.Num() - 1; I >= 0; --I)
            {
                const FVector2D S = Stuck[I].At; const FString Id = TEXT("to|") + Stuck[I].Pin->Id;
                const FBox2D Whole = P.Area(S.X - 17.f, S.Y - 17.f, 34.f, 34.f);
                Pin(P, Stuck[I], Hud->Over(Whole) || Held(Id) ? 16.f : 13.f, White);
                Press(Whole, Id);
            }
            // (Clear of the two buttons at its right.)
            Names(P, View, Stuck, 15.f, FLinearColor(1.f, 1.f, 1.f, .85f), Dark, false, [&](const FBox2D& Label) { return Label.Min.Y < MapTop + 96.f && Label.Max.X > R - 52.f; });
            // You, and the way you face.
            const FVector2D Ahead(Pawn->GetActorForwardVector());
            P.Line(Mid.X, Mid.Y, Mid.X + Ahead.X * 19.f, Mid.Y + Ahead.Y * 19.f, 5.f, Hex(0x1f6fe5));
            P.Disc(Mid.X, Mid.Y, 10.f, White); P.Disc(Mid.X, Mid.Y, 7.f, Hex(0x1f6fe5));
            // Nearer, and further.
            for (int32 I = 0; I < 2; ++I)
            {
                const FString Id = I ? TEXT("zoom|1") : TEXT("zoom|-1"); const float ZY = MapTop + 8.f + I * 44.f; const FBox2D At = P.Area(R - 48.f, ZY - 2.f, 44.f, 44.f);
                P.Round(R - 46.f, ZY + 2.f, 38.f, 38.f, 11.f, Hex(0x000000, .22f)); P.Round(R - 46.f, ZY, 38.f, 38.f, 11.f, Under(White, At, Id, App)); P.Draw(I ? TEXT("minus") : TEXT("plus"), R - 38.f, ZY + 8.f, 22.f, Dark);
                Press(At, Id);
            }
        }

        // ---- what can be answered or bought, at the foot
        float By = Low + 6.f;
        for (int32 I = 0; I < Phone.Buttons.Num(); ++I)
        {
            const FPhoneButton& B = Phone.Buttons[I]; const float Deep = 27.f + Words[I].Num() * 23.f, Down = Held(B.Id) && !B.bOff ? 3.f : 0.f;
            const FBox2D At = P.Area(L, By, Broad, Deep + 3.f);
            const FLinearColor Back = B.bOff ? Hex(0xdde1e8) : B.bOn ? (Held(B.Id) ? Darker(App, .75f) : Hud->Over(At) ? FMath::Lerp(App, White, .14f) : App) : Under(White, At, B.Id, App);
            if (!B.bOff) P.Round(L, By + 3.f, Broad, Deep, 15.f, B.bOn ? Darker(App, .55f) : Hex(PhoneShade));   // (what can be pressed stands up a little, and goes down when it is)
            P.Round(L, By + Down, Broad, Deep, 15.f, Back);
            const FLinearColor Word = B.bOff ? Quiet : B.bOn ? White : App;
            if (Busy(B.Id)) Dots(PhoneUnits * .5f, By + Down + Deep * .5f, Word);
            else for (int32 K = 0; K < Words[I].Num(); ++K) P.Middle(Words[I][K], PhoneUnits * .5f, By + Down + 13.f + K * 23.f, 18.f, Word, true);
            if (!B.bOff) Press(At, B.Id);
            By += Deep + 12.f;
        }
    }
    // What came of it, with a tick or a cross; or what the city says meanwhile.
    FString Told = Now - ToastAt < ToastSeconds + Toast.Len() * .045 ? Toast : FString(); const bool bOwn = !Told.IsEmpty();
    if (!bOwn) for (const TPair<int32, FNote>& N : Notes) if (Now - N.Value.At < 5.0) Told = N.Value.Text;
    if (!Told.IsEmpty())
    {
        const TArray<FString> Lines = P.Fit(Told, 17.f, Broad - (bOwn ? 74.f : 32.f), 4, true); const float Deep = 24.f + Lines.Num() * 22.f, TY = ToastLow - Deep;
        P.Round(L, TY, Broad, Deep, 16.f, Hex(0x14171d, .96f));
        if (bOwn) { P.Disc(L + 28.f, TY + Deep * .5f, 14.f, bToastGood ? Hex(0x22a05a) : Hex(0xe5322d)); P.Draw(bToastGood ? TEXT("tick") : TEXT("cross"), L + 19.f, TY + Deep * .5f - 9.f, 18.f, White); }
        for (int32 K = 0; K < Lines.Num(); ++K) P.Say(Lines[K], L + (bOwn ? 54.f : 16.f), TY + 11.f + K * 22.f, 17.f, White, true);
        Hud->AddButton(P.Area(L, TY, Broad, Deep), FString(), FString());
    }
    // The bar at its head and the one at its foot: that one closes the app, and from the home screen puts it away.
    P.Say(Phone.Time, L + 8.f, 21.f, 16.f, White, true);
    P.Round(PhoneUnits * .5f - 50.f, 18.f, 100.f, 27.f, 13.5f, Hex(0x0c0d10));
    for (int32 I = 0; I < 4; ++I) P.Box(R - 56.f + I * 6.f, 37.f - 3.f * (I + 1), 4.f, 3.f * (I + 1), White);
    P.Round(R - 26.f, 25.f, 24.f, 12.f, 3.f, White);
    const FBox2D Bar = P.Area(PhoneUnits * .2f, Foot, PhoneUnits * .6f, 34.f);
    const float Half = Hud->Over(Bar) ? 78.f : 68.f;
    P.Round(PhoneUnits * .5f - Half, Tall - Edge - 15.f, Half * 2.f, 6.f, 3.f, bHome ? FLinearColor(1.f, 1.f, 1.f, Hud->Over(Bar) ? 1.f : .7f) : Hud->Over(Bar) ? Dark : Hex(0x7a828e));
    Press(Bar, TEXT("home"));
}

// ---- the way there, over the street ------------------------------------------------------------------

void AKerbsidePlay::ReadWay(const TSharedPtr<FJsonObject>& Told)
{
    if (!Told.IsValid()) { Way = FWay(); return; }
    Way = { Str(Told, TEXT("name")), Str(Told, TEXT("words")), Str(Told, TEXT("left")), Str(Told, TEXT("turn")), Str(Told, TEXT("icon")), FVector2D(Num(Told, TEXT("tx")), Num(Told, TEXT("ty"))), TintIn(Told) };
}

FVector2D AKerbsidePlay::HoldOnScreen(const FVector2D& At, bool bBehind, const FVector2D& Size, double Edge)
{
    const FVector2D Mid = Size * .5, Half(FMath::Max(1.0, Mid.X - Edge), FMath::Max(1.0, Mid.Y - Edge));
    FVector2D Off = At - Mid;
    if (bBehind) return Mid + FVector2D(Off.X < 0.0 ? -Half.X : Half.X, Half.Y * .3);
    const double Over = FMath::Max(FMath::Abs(Off.X) / Half.X, FMath::Abs(Off.Y) / Half.Y);
    return Over > 1.0 ? Mid + Off / Over : At;
}

/** The next turn at the head of the screen, and a pin where the place is: at the screen's side while you look elsewhere. */
void AKerbsidePlay::DrawWay(AKerbsideHUD* Hud, UCanvas* Canvas)
{
    const APlayerController* PC = GetWorld()->GetFirstPlayerController(); const APawn* Pawn = PC ? PC->GetPawn() : nullptr;
    if (Way.Name.IsEmpty() || !Pawn) return;
    const float U = FMath::Clamp(Canvas->ClipY / 900.f, .8f, 1.6f);
    const auto Pictured = [this](const FString& Name, int32 Pixels) { return Picture(Name, Pixels); };
    const FPen Flat{ Canvas, FVector2D::ZeroVector, U, Pictured };
    const float WordsWide = Flat.Wide(Way.Words, 18.f, true), Wide = 58.f + WordsWide + 18.f + Flat.Wide(Way.Left, 17.f, true) + 18.f;
    const FPen P{ Canvas, FVector2D((Canvas->ClipX - Wide * U) * .5f, 18.f), U, Pictured };
    P.Round(0.f, 0.f, Wide, 48.f, 16.f, Hex(0x14171d, .88f));
    P.Round(7.f, 7.f, 34.f, 34.f, 10.f, Way.Tint);
    P.Draw(Way.Turn == TEXT("left") || Way.Turn == TEXT("right") ? Way.Turn : Way.Turn == TEXT("back") ? FString(TEXT("around")) : FString(TEXT("on")), 12.f, 12.f, 24.f, FLinearColor::White);
    P.Say(Way.Words, 54.f, 12.f, 18.f, FLinearColor::White, true);
    P.Say(Way.Left, 54.f + WordsWide + 18.f, 13.f, 17.f, Hex(0xaecbff), true);
    FVector Eye; FRotator Facing; PC->GetPlayerViewPoint(Eye, Facing);
    const FVector Place(Way.To, Pawn->GetActorLocation().Z + 90.0), Local = Facing.UnrotateVector(Place - Eye);
    const double Metres = FVector2D::Distance(FVector2D(Pawn->GetActorLocation()), Way.To) / 100.0;
    if (Metres < 5.0) return;
    const FVector2D Size(Canvas->ClipX, Canvas->ClipY); const bool bBehind = Local.X < 50.0;
    const FVector Seen = bBehind ? FVector::ZeroVector : Hud->Project(Place);
    const FVector2D At = HoldOnScreen(bBehind ? Size * .5 + FVector2D(Local.Y, 0.0) : FVector2D(Seen), bBehind, Size, 90.0 * U);
    const FPen Pin{ Canvas, At, U, Pictured };
    Pin.Disc(0.f, 0.f, 21.f, FLinearColor::White); Pin.Disc(0.f, 0.f, 18.f, Way.Tint); Pin.Draw(Way.Icon, -11.f, -11.f, 22.f, FLinearColor::White);
    const FString Label = FString::Printf(TEXT("%s, %s"), *Way.Name, Metres < 1000.0 ? *FString::Printf(TEXT("%d m"), FMath::RoundToInt32(Metres)) : *FString::Printf(TEXT("%.1f km"), Metres / 1000.0));
    // (Whole on the screen, however near its side the pin is.)
    const float LabelW = Pin.Wide(Label, 16.f, true) + 16.f, LabelX = FMath::Clamp(static_cast<float>(-LabelW * .5f), static_cast<float>((8.0 - At.X) / U), static_cast<float>((Size.X - 8.0 - At.X) / U) - LabelW);
    Pin.Round(LabelX, 26.f, LabelW, 25.f, 8.f, Hex(0x14171d, .8f)); Pin.Say(Label, LabelX + 8.f, 28.f, 16.f, FLinearColor::White, true);
}

// ---- someone in the street, clicked on -------------------------------------------------------------

void AKerbsidePlay::OfferPeople(AKerbsideHUD* Hud) const
{
    if (!City || !Hud->IsMouseFree() || IsPhoneOut() || IsAway() || bHeld || IsInCourt() || !MomentKind.IsEmpty()) return;
    const APawn* Pawn = GetWorld()->GetFirstPlayerController() ? GetWorld()->GetFirstPlayerController()->GetPawn() : nullptr;
    if (!Pawn) return;
    UFont* Font = GEngine->GetMediumFont();
    for (const TPair<FString, FVector>& Who : City->PeopleNear(Pawn->GetActorLocation(), TalkCm))
    {
        const FVector Head = Hud->Project(Who.Value + FVector(0.0, 0.0, 185.0)), Feet = Hud->Project(Who.Value);
        if (Head.Z <= 0.0 || Feet.Z <= 0.0) continue;
        const double Half = FMath::Max(18.0, FMath::Abs(Feet.Y - Head.Y) * .2);
        const FBox2D At(FVector2D(Head.X - Half, FMath::Min(Head.Y, Feet.Y)), FVector2D(Head.X + Half, FMath::Max(Head.Y, Feet.Y)));
        Hud->AddButton(At, TEXT("ask_person"), Who.Key);
        if (!Hud->Over(At)) continue;
        float W = 0.f, H = 0.f; Hud->GetTextSize(TEXT("Talk"), W, H, Font, 1.15f);
        Hud->DrawRect(FLinearColor(.02f, .05f, .1f, .8f), Head.X - W * .5f - 10.f, Head.Y - H - 14.f, W + 20.f, H + 10.f);
        Hud->DrawText(TEXT("Talk"), FLinearColor::White, Head.X - W * .5f, Head.Y - H - 9.f, Font, 1.15f);
    }
}

// ---- for a tour (AKerbsideWalker::TakeTour), where no one is at the mouse ---------------------------

static FAutoConsoleCommandWithWorldAndArgs GKerbsidePhone(TEXT("Kerbside.Phone"), TEXT("Take the phone out (1) or put it away (0)"), FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
{
    if (AKerbsidePlay* Play = AKerbsidePlay::In(World)) Play->PutPhone(!Args.Num() || Args[0] != TEXT("0"));
}));
static FAutoConsoleCommandWithWorldAndArgs GKerbsidePhoneScroll(TEXT("Kerbside.PhoneScroll"), TEXT("Turn the wheel on the phone by so much of its height (down is more)"), FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
{
    if (AKerbsidePlay* Play = AKerbsidePlay::In(World); Play && Args.Num()) Play->ScrollPhone(FCString::Atof(*Args[0]));
}));
static FAutoConsoleCommandWithWorldAndArgs GKerbsideType(TEXT("Kerbside.Type"), TEXT("Type words into the phone's search line"), FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
{
    if (AKerbsidePlay* Play = AKerbsidePlay::In(World)) Play->TypeWords(FString::Join(Args, TEXT(" ")));
}));
static FAutoConsoleCommandWithWorldAndArgs GKerbsideClick(TEXT("Kerbside.Click"), TEXT("Click at a share of the screen (x y), as the mouse does; or on the button of an id"), FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
{
    if (AKerbsideHUD* Hud = AKerbsideHUD::Of(World ? World->GetFirstPlayerController() : nullptr)) Hud->ClickOn(Args);
}));

static FAutoConsoleCommandWithWorldAndArgs GKerbsideHoldClick(TEXT("Kerbside.HoldClick"), TEXT("Hold the button for [s] with the pointer at a share of the screen (x y), then let go"), FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
{
    if (AKerbsideHUD* Hud = AKerbsideHUD::Of(World ? World->GetFirstPlayerController() : nullptr); Hud && Args.Num() >= 3) Hud->HoldFor(FCString::Atod(*Args[0]), FVector2D(FCString::Atod(*Args[1]), FCString::Atod(*Args[2])));
}));

void AKerbsideHUD::HoldFor(double Seconds, const FVector2D& Share)
{
    const double Now = GetWorld()->GetRealTimeSeconds();
    TourHoldTill = Now + Seconds; DownAt = Now - HoldS; bHeldOut = true; bMouseFree = false; Pointer = LastSize * Share;
}

void AKerbsideHUD::ClickOn(const TArray<FString>& Where)
{
    if (!bMouseFree) FreeMouse();
    bPointerSet = true;
    if (Where.Num() == 1)
    {
        const FButton* Found = Buttons.FindByPredicate([&](const FButton& B) { return B.Id == Where[0]; });
        UE_LOG(LogTemp, Display, TEXT("Kerbside click: %s %s"), *Where[0], Found ? *Found->At.ToString() : TEXT("is not on the screen"));
        if (!Found) return;
        Pointer = Found->At.GetCenter();
    }
    else if (Where.Num() >= 2 && LastSize.X > 0.0) Pointer = LastSize * FVector2D(FCString::Atod(*Where[0]), FCString::Atod(*Where[1]));
    Click();
}
