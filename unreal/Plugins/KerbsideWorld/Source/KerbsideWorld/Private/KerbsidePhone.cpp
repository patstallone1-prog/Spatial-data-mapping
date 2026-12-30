// The mouse pointer, what it can press, and the phone (docs/167-unreal-systems.md): the page's phone
// (docs/city/phone.mjs) drawn on the HUD from what server/live/phone.mjs says is on its screen.
#include "KerbsideChoices.h"
#include "KerbsideHoops.h"
#include "KerbsidePlay.h"

#include "CanvasItem.h"
#include "Engine/Canvas.h"
#include "Engine/Engine.h"
#include "Engine/Font.h"
#include "Engine/World.h"
#include "Fonts/FontMeasure.h"
#include "Framework/Application/SlateApplication.h"
#include "GameFramework/Pawn.h"
#include "GameFramework/PlayerController.h"
#include "HAL/IConsoleManager.h"
#include "KerbsideJson.h"
#include "KerbsideLiveCity.h"
#include "KerbsideWorldActors.h"
#include "Rendering/SlateRenderer.h"

using namespace KerbsideJson;

namespace
{
    //: The page's phone: nine by nineteen and a half, as tall as the window lets it be.
    constexpr float PhoneAspect = 9.f / 19.5f, PhoneMargin = 18.f, PhoneUnits = 390.f;
    //: Someone this near can be clicked on to talk (server/live/play.mjs speakTo), cm.
    constexpr float TalkCm = 440.f;

    FLinearColor Hex(uint32 Rgb, float Alpha = 1.f)
    {
        FLinearColor C = FLinearColor::FromSRGBColor(FColor((Rgb >> 16) & 255, (Rgb >> 8) & 255, Rgb & 255));
        C.A = Alpha;
        return C;
    }

    /** What the phone is drawn with: every length in its own units, 390 across. */
    struct FPen
    {
        UCanvas* Canvas;
        FVector2D At;      // the phone's corner on the screen
        float U;           // pixels a unit

        FSlateFontInfo Font(float Size, bool bBold) const { return FSlateFontInfo(GEngine->GetMediumFont(), FMath::Max(5.f, Size * U * .75f), bBold ? FName(TEXT("Bold")) : FName(TEXT("Regular"))); }
        float Wide(const FString& Text, float Size, bool bBold = false) const
        {
            return FSlateApplication::IsInitialized() && FSlateApplication::Get().GetRenderer() ? FSlateApplication::Get().GetRenderer()->GetFontMeasureService()->Measure(Text, Font(Size, bBold)).X / U : Text.Len() * Size * .5f;
        }
        void Say(const FString& Text, float X, float Y, float Size, const FLinearColor& Colour, bool bBold = false) const
        {
            FCanvasTextItem Item(At + FVector2D(X, Y) * U, FText::FromString(Text), Font(Size, bBold), Colour);
            Item.BlendMode = SE_BLEND_Translucent;
            Canvas->DrawItem(Item);
        }
        void Middle(const FString& Text, float X, float Y, float Size, const FLinearColor& Colour, bool bBold = false) const { Say(Text, X - Wide(Text, Size, bBold) * .5f, Y, Size, Colour, bBold); }
        void Right(const FString& Text, float X, float Y, float Size, const FLinearColor& Colour, bool bBold = false) const { Say(Text, X - Wide(Text, Size, bBold), Y, Size, Colour, bBold); }
        void Box(float X, float Y, float W, float H, const FLinearColor& Colour) const
        {
            FCanvasTileItem Item(At + FVector2D(X, Y) * U, FVector2D(W, H) * U, Colour);
            Item.BlendMode = SE_BLEND_Translucent;
            Canvas->DrawItem(Item);
        }
        void Disc(float X, float Y, float R, const FLinearColor& Colour) const
        {
            FCanvasNGonItem Item(At + FVector2D(X, Y) * U, FVector2D(R * U, R * U), 28, Colour);
            Item.BlendMode = SE_BLEND_Translucent;
            Canvas->DrawItem(Item);
        }
        /** (Whole colours only: its pieces lie over each other.) */
        void Round(float X, float Y, float W, float H, float R, const FLinearColor& Colour) const
        {
            R = FMath::Min3(R, W * .5f, H * .5f);
            Box(X + R, Y, W - 2.f * R, H, Colour);
            Box(X, Y + R, R, H - 2.f * R, Colour); Box(X + W - R, Y + R, R, H - 2.f * R, Colour);
            Disc(X + R, Y + R, R, Colour); Disc(X + W - R, Y + R, R, Colour); Disc(X + R, Y + H - R, R, Colour); Disc(X + W - R, Y + H - R, R, Colour);
        }
        void Line(float AX, float AY, float BX, float BY, float Thick, const FLinearColor& Colour) const
        {
            FCanvasLineItem Item(At + FVector2D(AX, AY) * U, At + FVector2D(BX, BY) * U);
            Item.LineThickness = FMath::Max(1.f, Thick * U); Item.SetColor(Colour);
            Canvas->DrawItem(Item);
        }
        FBox2D Area(float X, float Y, float W, float H) const { return FBox2D(At + FVector2D(X, Y) * U, At + FVector2D(X + W, Y + H) * U); }
        TArray<FString> Fit(const FString& Text, float Size, float Most, int32 LinesMost, bool bBold = false) const
        {
            TArray<FString> Words, Lines; Text.ParseIntoArray(Words, TEXT(" "));
            FString Line;
            for (const FString& Word : Words)
            {
                const FString Next = Line.IsEmpty() ? Word : Line + TEXT(" ") + Word;
                if (!Line.IsEmpty() && Wide(Next, Size, bBold) > Most) { Lines.Add(Line); Line = Word; } else Line = Next;
            }
            if (!Line.IsEmpty()) Lines.Add(Line);
            if (Lines.Num() > LinesMost) { Lines.SetNum(LinesMost); Lines.Last() += TEXT("..."); }
            return Lines;
        }
    };

    /** An app's picture, white on its colour (the page's GLYPH, drawn simply). */
    void Glyph(const FPen& P, const FString& App, float X, float Y, float S)
    {
        const FLinearColor White = FLinearColor::White;
        const float C = S / 64.f;
        const auto L = [&](float A, float B, float D, float E, float T, const FLinearColor& K) { P.Line(X + A * C, Y + B * C, X + D * C, Y + E * C, T * C, K); };
        if (App == TEXT("messages")) { P.Round(X + 8 * C, Y + 14 * C, 48 * C, 32 * C, 9 * C, White); L(20, 44, 18, 56, 6, White); L(18, 56, 30, 45, 5, White); }
        else if (App == TEXT("maps"))
        {
            P.Round(X + 9 * C, Y + 13 * C, 46 * C, 38 * C, 4 * C, White); L(24, 13, 24, 51, 2.5f, Hex(0x2f8be0)); L(41, 13, 41, 51, 2.5f, Hex(0x2f8be0));
            P.Disc(X + 32 * C, Y + 28 * C, 8 * C, Hex(0xff453a)); L(32, 32, 32, 43, 5, Hex(0xff453a)); P.Disc(X + 32 * C, Y + 28 * C, 3 * C, White);
        }
        else if (App == TEXT("shop")) { P.Round(X + 14 * C, Y + 24 * C, 36 * C, 29 * C, 4 * C, White); L(24, 26, 24, 17, 4, White); L(24, 15, 40, 15, 4, White); L(40, 17, 40, 26, 4, White); L(25, 38, 31, 44, 4, Hex(0xf26b1d)); L(31, 44, 41, 33, 4, Hex(0xf26b1d)); }
        else if (App == TEXT("finances")) { L(10, 46, 22, 33, 5, Hex(0x30d158)); L(22, 33, 31, 40, 5, Hex(0x30d158)); L(31, 40, 48, 21, 5, Hex(0x30d158)); L(10, 53, 54, 53, 3, White); }
        else if (App == TEXT("car") || App == TEXT("cab"))
        {
            P.Round(X + 17 * C, Y + 16 * C, 30 * C, 20 * C, 8 * C, White); P.Round(X + 8 * C, Y + 28 * C, 48 * C, 17 * C, 6 * C, White);
            const FLinearColor Back = Hex(App == TEXT("car") ? 0xc8452f : 0xe0a21c); P.Box(X + 22 * C, Y + 21 * C, 8.5f * C, 8 * C, Back); P.Box(X + 33.5f * C, Y + 21 * C, 8.5f * C, 8 * C, Back);
            for (const float W : { 19.f, 45.f }) { P.Disc(X + W * C, Y + 46 * C, 6.5f * C, White); P.Disc(X + W * C, Y + 46 * C, 3 * C, Back); }
            if (App == TEXT("cab")) P.Box(X + 26 * C, Y + 10 * C, 12 * C, 5 * C, White);
        }
        else if (App == TEXT("bag")) { L(24, 26, 24, 17, 4, White); L(24, 16, 40, 16, 4, White); L(40, 17, 40, 26, 4, White); P.Round(X + 13 * C, Y + 24 * C, 38 * C, 30 * C, 5 * C, White); }
        else if (App == TEXT("work")) { L(25, 23, 25, 15, 4, White); L(24, 15, 40, 15, 4, White); L(39, 15, 39, 23, 4, White); P.Round(X + 9 * C, Y + 22 * C, 46 * C, 30 * C, 5 * C, White); L(9, 36, 55, 36, 2.5f, Hex(0x2f7fd0)); }
        else if (App == TEXT("law")) { L(32, 13, 32, 50, 4, White); L(22, 52, 42, 52, 4, White); L(13, 19, 51, 19, 4, White); for (const float W : { 15.f, 49.f }) { L(W, 19, W - 7, 35, 2.5f, White); L(W, 19, W + 7, 35, 2.5f, White); L(W - 8, 36, W + 8, 36, 5, White); } }
        else if (App == TEXT("home")) { P.Box(X + 16 * C, Y + 29 * C, 32 * C, 23 * C, White); for (int32 I = 0; I < 16; ++I) { const float H = 22.f * I / 16.f; P.Box(X + (32.f - H) * C, Y + (13.f + I) * C, H * 2.f * C, 1.6f * C, White); } P.Box(X + 28 * C, Y + 39 * C, 8 * C, 13 * C, Hex(0x3f9a5d)); }
        else if (App.Len() <= 2) P.Middle(App, X + 32 * C, Y + 16 * C, 25 * C, White, true);   // (nobody with a picture of their own: their letters)
        else { for (int32 I = 0; I < 8; ++I) { const float A = I * UE_PI / 4.f; L(32 + FMath::Cos(A) * 12, 32 + FMath::Sin(A) * 12, 32 + FMath::Cos(A) * 23, 32 + FMath::Sin(A) * 23, 7, White); } P.Disc(X + 32 * C, Y + 32 * C, 15 * C, White); P.Disc(X + 32 * C, Y + 32 * C, 7 * C, Hex(0x9aa0a8)); }
    }
    uint32 TintOf(const FString& App)
    {
        // (Whose a message is, too: play-talk.mjs iconOf.)
        if (App == TEXT("car")) return 0xc8452f;
        if (App == TEXT("bag")) return 0x8a5bc7;
        if (App == TEXT("work")) return 0x2f7fd0;
        if (App == TEXT("law")) return 0x3a4a63;
        if (App == TEXT("cab")) return 0xe0a21c;
        if (App == TEXT("home")) return 0x3f9a5d;
        return App == TEXT("messages") ? 0x30c954 : App == TEXT("maps") ? 0x4aa5ec : App == TEXT("shop") ? 0xf88835 : App == TEXT("finances") ? 0x24282e : 0x9aa0a8;
    }
}

// ---- the pointer ---------------------------------------------------------------------------------

AKerbsideHUD* AKerbsideHUD::Of(const APlayerController* Player) { return Player ? Cast<AKerbsideHUD>(Player->GetHUD()) : nullptr; }

void AKerbsideHUD::FreeMouse(bool bSay)
{
    APlayerController* Player = GetOwningPlayerController();
    if (!Player) return;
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
    bMouseFree = false;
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

bool AKerbsideHUD::Over(const FBox2D& At) const { return bMouseFree && At.IsInside(Pointer); }

void AKerbsideHUD::ReadPointer()
{
    APlayerController* Player = GetOwningPlayerController();
    int32 W = 0, H = 0;
    float X = 0.f, Y = 0.f;
    if (!Player || !Canvas || bPointerSet || !Player->GetMousePosition(X, Y)) return;
    Player->GetViewportSize(W, H);
    if (W > 0 && H > 0) Pointer = FVector2D(X * Canvas->ClipX / W, Y * Canvas->ClipY / H);
}

void AKerbsideHUD::Click()
{
    if (!bMouseFree) return;
    AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    const FButton* On = ButtonAt(Buttons, Pointer);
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
    if (On->Act.IsEmpty() || !Play) return;   // (the phone's own glass, between its buttons)
    Play->Pressed(On->Act, On->Id);
}

void AKerbsideHUD::Tick(float DeltaSeconds)
{
    Super::Tick(DeltaSeconds);
    const APlayerController* Player = GetOwningPlayerController();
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
    else if (Player->WasInputKeyJustPressed(EKeys::LeftMouseButton)) Click();
}

// ---- the phone -----------------------------------------------------------------------------------

void AKerbsidePlay::PutPhone(bool bOut)
{
    if (!City) return;
    const double Now = GetWorld()->GetRealTimeSeconds();
    if (bOut && !bCityHeard)
    {
        Notes.Emplace(-1, FNote{ TEXT("Your phone has no signal yet: the city is still starting."), Now });
        return;
    }
    if (!bOut) Phone = FPhone();   // (away at once; what is still on its way from the city is not shown: ReadPhone)
    PhoneTold = Now; bPhoneOut = bOut; PhoneScroll = 0.f; PhoneKey.Reset();
    Act(TEXT("phone"), bOut ? TEXT("\"open\":true") : TEXT("\"open\":false"));
    if (AKerbsideHUD* Hud = AKerbsideHUD::Of(GetWorld()->GetFirstPlayerController())) { if (bOut) Hud->FreeMouse(); }
}

void AKerbsidePlay::Pressed(const FString& What, const FString& Id)
{
    PressedId = Id; PressedAt = GetWorld()->GetRealTimeSeconds();
    if (What == TEXT("press") && (Id == TEXT("shut") || (Id == TEXT("home") && Phone.Page == TEXT("home"))))
    {
        PutPhone(false);
        if (AKerbsideHUD* Hud = AKerbsideHUD::Of(GetWorld()->GetFirstPlayerController())) Hud->CaptureMouse();
        return;
    }
    if (What == TEXT("pick"))
    {
        const int32 Spoken = SayMine(Id);      // (in your own voice, now: the city hears that it has been said)
        // Picked: off the screen now, not when the city has answered.
        PickedFrom.Reset(); for (const FHint& H : Hints) PickedFrom.Add(H.Id);
        PickedAt = PressedAt; Hints.Reset();
        if (Spoken) { Act(What, FString::Printf(TEXT("\"id\":%s,\"said\":%d"), *Quoted(Id), Spoken)); return; }
    }
    Act(What, FString::Printf(TEXT("\"id\":%s"), *Quoted(Id)));
}

void AKerbsidePlay::ReadPhone(const TSharedPtr<FJsonObject>& Told)
{
    const bool bThere = Told.IsValid() && !Str(Told, TEXT("page")).IsEmpty();
    // (A snapshot made before the city heard it was taken out, or put away, says the old thing.)
    if (bThere != bPhoneOut) { if (GetWorld()->GetRealTimeSeconds() - PhoneTold < 1.5) return; bPhoneOut = bThere; }
    if (!bThere) { Phone = FPhone(); return; }
    FPhone Next;
    Next.Page = Str(Told, TEXT("page")); Next.Title = Str(Told, TEXT("title")); Next.Time = Str(Told, TEXT("time")); Next.Date = Str(Told, TEXT("date"));
    Next.bBack = Flag(Told, TEXT("back")); Next.bChat = Flag(Told, TEXT("chat"));
    if (const TSharedPtr<FJsonObject> Card = Obj(Told, TEXT("card"))) { Next.CardSmall = Str(Card, TEXT("small")); Next.CardBig = Str(Card, TEXT("big")); Next.CardSub = Str(Card, TEXT("sub")); }
    for (const auto& O : Objects(Told, TEXT("chips"))) Next.Chips.Add({ Str(O, TEXT("id")), Str(O, TEXT("word")), Flag(O, TEXT("on")), false });
    for (const auto& O : Objects(Told, TEXT("buttons"))) Next.Buttons.Add({ Str(O, TEXT("id")), Str(O, TEXT("word")), Flag(O, TEXT("primary")), Flag(O, TEXT("off")) });
    for (const auto& O : Objects(Told, TEXT("apps"))) Next.Apps.Add({ Str(O, TEXT("id")), Str(O, TEXT("name")), static_cast<int32>(Num(O, TEXT("badge"))) });
    for (const auto& O : Objects(Told, TEXT("rows"))) Next.Rows.Add({ Str(O, TEXT("id")), Str(O, TEXT("text")), Str(O, TEXT("sub")), Str(O, TEXT("value")), Str(O, TEXT("tone")), Flag(O, TEXT("strong")), Flag(O, TEXT("me")), Flag(O, TEXT("head")), Str(O, TEXT("icon")) });
    if (const TSharedPtr<FJsonObject> Map = Obj(Told, TEXT("map")))
    {
        Next.bMap = true;
        Next.Reach = FMath::Max(2000.0, Num(Map, TEXT("reach"), Next.Reach));
        const TArray<TSharedPtr<FJsonValue>>& L = *Arr(Map, TEXT("lines"));
        for (int32 I = 0; I + 4 < L.Num(); I += 5) Next.Lines.Add({ FVector2D(L[I]->AsNumber(), L[I + 1]->AsNumber()), FVector2D(L[I + 2]->AsNumber(), L[I + 3]->AsNumber()), L[I + 4]->AsNumber() > .5 });
        const TArray<TSharedPtr<FJsonValue>>& R = *Arr(Map, TEXT("route"));
        for (int32 I = 0; I + 1 < R.Num(); I += 2) Next.Route.Add(FVector2D(R[I]->AsNumber(), R[I + 1]->AsNumber()));
        for (const auto& O : Objects(Map, TEXT("pins"))) Next.Pins.Add({ FVector2D(Num(O, TEXT("x")), Num(O, TEXT("y"))), Str(O, TEXT("name")), Str(O, TEXT("kind")), Str(O, TEXT("id")) });
    }
    // Another screen starts at its top.
    FString Key = Next.Page + Next.Title + Next.CardSmall;
    for (const FPhoneButton& C : Next.Chips) if (C.bOn) Key += C.Id;
    if (Key != PhoneKey) { PhoneKey = Key; PhoneScroll = 0.f; }
    Phone = MoveTemp(Next);
}

bool AKerbsidePlay::ScrollPhone(float By)
{
    if (!IsPhoneOut()) return false;
    PhoneScroll = FMath::Max(0.f, PhoneScroll + By);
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
void AKerbsidePlay::DrawMail(UCanvas* Canvas) const
{
    if (Mail.Number < 0) return;
    const float U = FMath::Clamp(Canvas->ClipY / 900.f, .7f, 1.6f), Wide = 372.f, In = FMath::Clamp(static_cast<float>(GetWorld()->GetRealTimeSeconds() - Mail.At) / .25f, 0.f, 1.f);
    const FPen P{ Canvas, FVector2D(Canvas->ClipX - (Wide + 24.f) * U * In, 78.f), U };
    const TArray<FString> Lines = P.Fit(Mail.Text, 15.f, Wide - 88.f, 2);
    const float High = 62.f + Lines.Num() * 20.f;
    P.Round(0.f, 0.f, Wide, High, 18.f, Hex(0x1c1f26));
    P.Round(14.f, 14.f, 46.f, 46.f, 13.f, Hex(TintOf(Mail.Icon)));
    Glyph(P, Mail.Icon, 20.f, 20.f, 34.f);
    P.Say(Mail.Name, 74.f, 11.f, 16.f, FLinearColor::White, true);
    float Y = 34.f;
    for (const FString& Line : Lines) { P.Say(Line, 74.f, Y, 15.f, Hex(0xd4d7de)); Y += 20.f; }
    P.Say(Mail.bAnswer ? TEXT("T: answer on your phone") : TEXT("T: read it on your phone"), 74.f, Y + 3.f, 12.5f, Hex(0x8fb8ff));
}

void AKerbsidePlay::DrawPhone(AKerbsideHUD* Hud, UCanvas* Canvas)
{
    const float W = Canvas->ClipX, H = Canvas->ClipY, High = FMath::Max(260.f, H - PhoneMargin * 2.f), Wide = High * PhoneAspect;
    const FPen P{ Canvas, FVector2D((W - Wide) * .5f, (H - High) * .5f), Wide / PhoneUnits };
    const float Tall = PhoneUnits / PhoneAspect, Edge = 11.f, L = Edge + 16.f, R = PhoneUnits - Edge - 16.f, Broad = R - L;
    const FLinearColor White = Hex(0xf5f5f7), Grey = Hex(0x9c9ca3), Card = Hex(0x1c1c1e), Lit = Hex(0x34343a), Blue = Hex(0x0a84ff), Green = Hex(0x30d158), Red = Hex(0xff453a), Rule = Hex(0x2f2f33);
    const double Now = GetWorld()->GetRealTimeSeconds();
    const auto Held = [&](const FString& Id) { return Id == PressedId && Now - PressedAt < .25; };
    const auto Press = [&](const FBox2D& At, const FString& Id) { if (!Id.IsEmpty()) Hud->AddButton(At, TEXT("press"), Id); };
    // Its glass: a click on it is not a click on the street.
    P.Round(-3.f, -3.f, PhoneUnits + 6.f, Tall + 6.f, 57.f, Hex(0x3a3d44));
    P.Round(0.f, 0.f, PhoneUnits, Tall, 54.f, Hex(0x0c0d10));
    const bool bHome = Phone.Page == TEXT("home");
    P.Round(Edge, Edge, PhoneUnits - 2.f * Edge, Tall - 2.f * Edge, 44.f, bHome ? Hex(0x1b2640) : FLinearColor::Black);
    Hud->AddButton(P.Area(0.f, 0.f, PhoneUnits, Tall), FString(), FString());
    const float Foot = Tall - Edge - 34.f;

    if (bHome)
    {
        P.Middle(Phone.Time, PhoneUnits * .5f, 88.f, 74.f, White);
        P.Middle(Phone.Date, PhoneUnits * .5f, 178.f, 16.f, White);
        float Y = 222.f;
        for (const FPhoneRow& Row : Phone.Rows)
        {
            const FBox2D At = P.Area(L, Y, Broad, 66.f);
            P.Round(L, Y, Broad, 66.f, 20.f, Hud->Over(At) || Held(Row.Id) ? Hex(0x43537a) : Hex(0x33415f));
            P.Say(Row.Text, L + 16.f, Y + 12.f, 18.f, White, true); P.Say(Row.Sub, L + 16.f, Y + 38.f, 14.f, Hex(0xc4cbdb)); P.Right(Row.Value, R - 16.f, Y + 24.f, 15.f, Hex(0xdfe4ee));
            Press(At, Row.Id); Y += 78.f;
        }
        Y = FMath::Max(Y + 22.f, 420.f);
        for (int32 I = 0; I < Phone.Apps.Num(); ++I)
        {
            const FPhoneApp& App = Phone.Apps[I];
            const FString Name = App.Id.RightChop(4);
            const float X = L + Broad * ((I % 3) * 2 + 1) / 6.f, Top = Y + (I / 3) * 124.f, S = 74.f;
            const FBox2D At = P.Area(X - 52.f, Top - 8.f, 104.f, 116.f);
            const float Grow = Hud->Over(At) || Held(App.Id) ? 4.f : 0.f;
            P.Round(X - S * .5f - Grow, Top - Grow, S + 2.f * Grow, S + 2.f * Grow, 18.f, Hex(TintOf(Name)));
            Glyph(P, Name, X - 25.f, Top + 12.f, 50.f);
            P.Middle(App.Name, X, Top + 82.f, 14.f, White);
            if (App.Badge > 0) { P.Disc(X + S * .5f - 3.f, Top + 3.f, 13.f, Red); P.Middle(FString::FromInt(FMath::Min(99, App.Badge)), X + S * .5f - 3.f, Top - 7.f, 14.f, FLinearColor::White, true); }
            Press(At, App.Id);
        }
    }
    else
    {
        // How the rows lie: chips and a card at the head, the map under them, then the rows, then the buttons.
        float Top = 104.f;
        const float ChipY = Top; float ChipX = L, ChipRows = Phone.Chips.Num() ? 1.f : 0.f;
        TArray<FVector4f> ChipAt;
        for (const FPhoneButton& C : Phone.Chips)
        {
            const float Need = P.Wide(C.Word, 14.f, true) + 26.f;
            if (ChipX + Need > R && ChipX > L) { ChipX = L; ChipRows += 1.f; }
            ChipAt.Add(FVector4f(ChipX, ChipY + (ChipRows - 1.f) * 42.f, Need, 34.f)); ChipX += Need + 8.f;
        }
        Top += ChipRows * 42.f + (ChipRows > 0.f ? 4.f : 0.f);
        const float Side = Phone.bMap ? FMath::Min(Broad, 330.f) : 0.f, MapTop = Top;
        if (Phone.bMap) Top += Side + 12.f;
        TArray<TArray<FString>> Words; float ButtonsHigh = 0.f;
        for (const FPhoneButton& B : Phone.Buttons) { Words.Add(P.Fit(B.Word, 16.f, Broad - 28.f, 2, true)); ButtonsHigh += 24.f + Words.Last().Num() * 21.f + 8.f; }
        const float Low = Foot - ButtonsHigh;

        // ---- the rows, moved by the scroll; what sticks out over the head and the foot is covered after
        const float CardHigh = Phone.CardBig.IsEmpty() ? 0.f : 128.f;
        struct FLaid { TArray<FString> Text, Sub; float High; };
        TArray<FLaid> Laid; float All = CardHigh;
        for (const FPhoneRow& Row : Phone.Rows)
        {
            FLaid Q;
            const float ValueWide = Row.Value.IsEmpty() ? 0.f : FMath::Min(Broad * .5f, P.Wide(Row.Value, 16.f) + 14.f), Most = Phone.bChat ? Broad * .72f : Broad - 28.f - ValueWide - (Row.Icon.IsEmpty() ? 0.f : 52.f);
            Q.Text = P.Fit(Row.Text, 16.f, Most, Phone.bChat ? 12 : 2, Row.bStrong); if (!Row.Sub.IsEmpty()) Q.Sub = P.Fit(Row.Sub, 13.5f, Most, 2);
            Q.High = Row.bHead ? 42.f : Phone.bChat ? Q.Text.Num() * 21.f + 26.f : FMath::Max(50.f, 22.f + Q.Text.Num() * 21.f + Q.Sub.Num() * 18.f);
            All += Q.High; Laid.Add(MoveTemp(Q));
        }
        const float Room = Low - Top, Most = FMath::Max(0.f, All + 12.f - Room);
        PhoneScroll = FMath::Clamp(PhoneScroll, 0.f, Most);
        float Y = Top - (Phone.bChat ? Most - PhoneScroll : PhoneScroll);   // (a conversation opens at its end)
        // Nothing is drawn past the rows' own room: a long row half scrolled off lay over the phone's edge.
        const auto Slab = [&](float X, float SY, float SW, float SH, float SR, const FLinearColor& Colour)
        {
            const float A = FMath::Max(SY, Top), B = FMath::Min(SY + SH, Low);
            if (B - A < 1.f) return;
            const float Turn = FMath::Min3(SR, (B - A) * .5f, SW * .5f);
            if (Turn > 0.f) P.Round(X, A, SW, B - A, Turn, Colour); else P.Box(X, A, SW, B - A, Colour);
            if (Turn > 0.f && A > SY) P.Box(X, A, SW, Turn, Colour);
            if (Turn > 0.f && B < SY + SH) P.Box(X, B - Turn, SW, Turn, Colour);
        };
        const auto Seen = [&](float LineY, float LineHigh) { return LineY >= Top - 1.f && LineY + LineHigh <= Low + 3.f; };
        if (CardHigh > 0.f)
        {
            if (Y + CardHigh > Top) { Slab(L, Y, Broad, CardHigh - 14.f, 18.f, Hex(0x155bc4)); if (Seen(Y + 16.f, 18.f)) P.Say(Phone.CardSmall, L + 18.f, Y + 16.f, 15.f, Hex(0xdbe7ff)); if (Seen(Y + 38.f, 38.f)) P.Say(Phone.CardBig, L + 18.f, Y + 38.f, 32.f, FLinearColor::White, true); if (Seen(Y + 82.f, 18.f)) P.Say(Phone.CardSub, L + 18.f, Y + 84.f, 14.f, Hex(0xdbe7ff)); }
            Y += CardHigh;
        }
        for (int32 I = 0; I < Phone.Rows.Num(); ++I)
        {
            const FPhoneRow& Row = Phone.Rows[I]; const FLaid& Q = Laid[I];
            const float At = Y; Y += Q.High;
            if (At + Q.High <= Top || At >= Low) continue;
            if (Row.bHead) { if (Seen(At + 20.f, 15.f)) P.Say(Row.Text.ToUpper(), L + 12.f, At + 20.f, 12.5f, Grey, true); continue; }
            if (Phone.bChat)
            {
                float Need = 0.f; for (const FString& Line : Q.Text) Need = FMath::Max(Need, P.Wide(Line, 16.f));
                const float X = Row.bMe ? R - Need - 28.f : L;
                Slab(X, At + 4.f, Need + 28.f, Q.High - 8.f, 17.f, Row.bMe ? Blue : Hex(0x2c2c2e));
                for (int32 K = 0; K < Q.Text.Num(); ++K) if (Seen(At + 12.f + K * 21.f, 19.f)) P.Say(Q.Text[K], X + 14.f, At + 12.f + K * 21.f, 16.f, White);
                continue;
            }
            // A run of rows is one card, its corners round at the ends.
            const bool bFirst = I == 0 || Phone.Rows[I - 1].bHead, bLast = I + 1 == Phone.Rows.Num() || Phone.Rows[I + 1].bHead;
            const FBox2D Whole = P.Area(L, FMath::Max(At, Top), Broad, FMath::Min(At + Q.High, Low) - FMath::Max(At, Top));
            const FLinearColor Back = !Row.Id.IsEmpty() && (Hud->Over(Whole) || Held(Row.Id)) ? Lit : Card;
            if (bFirst || bLast) { Slab(L, At, Broad, Q.High, 14.f, Back); if (!bFirst) Slab(L, At, Broad, 16.f, 0.f, Back); if (!bLast) Slab(L, At + Q.High - 16.f, Broad, 16.f, 0.f, Back); }
            else Slab(L, At, Broad, Q.High, 0.f, Back);
            if (!bFirst && At >= Top) P.Box(L + 14.f, At, Broad - 14.f, 1.f, Rule);
            const float Deep = Q.Text.Num() * 21.f + Q.Sub.Num() * 18.f; float Line = At + (Q.High - Deep) * .5f - 1.f;
            const FLinearColor Tone = Row.Tone == TEXT("good") ? Green : Row.Tone == TEXT("bad") ? Red : Grey;
            const float In = L + 14.f + (Row.Icon.IsEmpty() ? 0.f : 52.f);
            if (const float Pic = At + (Q.High - 40.f) * .5f; !Row.Icon.IsEmpty() && Seen(Pic, 40.f)) { P.Round(L + 12.f, Pic, 40.f, 40.f, 12.f, Hex(TintOf(Row.Icon))); Glyph(P, Row.Icon, L + 17.f, Pic + 5.f, 30.f); }
            for (const FString& T : Q.Text) { if (Seen(Line, 19.f)) P.Say(T, In, Line, 16.f, White, Row.bStrong); Line += 21.f; }
            for (const FString& T : Q.Sub) { if (Seen(Line, 16.f)) P.Say(T, In, Line, 13.5f, Grey); Line += 18.f; }
            if (!Row.Value.IsEmpty() && Seen(At + Q.High * .5f - 11.f, 19.f)) P.Right(Row.Value, R - 14.f, At + Q.High * .5f - 11.f, 16.f, Tone);
            Press(Whole, Row.Id);
        }
        P.Box(Edge, 60.f, PhoneUnits - 2.f * Edge, Top - 60.f, FLinearColor::Black);
        P.Box(Edge, Low, PhoneUnits - 2.f * Edge, Tall - Edge - 44.f - Low, FLinearColor::Black);
        if (Most > 1.f)   // how far down it is
        {
            const float Bar = FMath::Max(30.f, Room * Room / (All + 12.f)), Share = (Phone.bChat ? Most - PhoneScroll : PhoneScroll) / Most;
            P.Round(R + 5.f, Top + (Room - Bar) * Share, 4.f, Bar, 2.f, Hex(0x5a5a5f));
        }

        // ---- the head
        if (Phone.bBack)
        {
            const FBox2D At = P.Area(Edge + 4.f, 58.f, 62.f, 42.f);
            const FLinearColor Colour = Hud->Over(At) ? Hex(0x6ab4ff) : Blue;
            P.Line(L + 13.f, 69.f, L + 4.f, 79.f, 3.f, Colour); P.Line(L + 4.f, 79.f, L + 13.f, 89.f, 3.f, Colour);
            Press(At, TEXT("back"));
        }
        const TArray<FString> Title = P.Fit(Phone.Title, 18.f, Broad - 96.f, 1, true);
        if (Title.Num()) P.Middle(Title[0], PhoneUnits * .5f, 67.f, 18.f, White, true);
        for (int32 I = 0; I < Phone.Chips.Num(); ++I)
        {
            const FPhoneButton& C = Phone.Chips[I]; const FVector4f& A = ChipAt[I];
            const FBox2D At = P.Area(A.X, A.Y, A.Z, A.W);
            P.Round(A.X, A.Y, A.Z, A.W, 17.f, C.bOn ? White : Hud->Over(At) || Held(C.Id) ? Lit : Card);
            P.Say(C.Word, A.X + 13.f, A.Y + 7.f, 14.f, C.bOn ? FLinearColor::Black : White, true);
            Press(At, C.Id);
        }

        // ---- the map: north up, you in the middle, the streets as the cars have them
        const APawn* Pawn = GetWorld()->GetFirstPlayerController() ? GetWorld()->GetFirstPlayerController()->GetPawn() : nullptr;
        if (Phone.bMap && Pawn)
        {
            const float X0 = L + (Broad - Side) * .5f, Scale = Side * .5f / Phone.Reach;
            const FVector2D Me(Pawn->GetActorLocation()), Mid(X0 + Side * .5f, MapTop + Side * .5f);
            P.Box(X0, MapTop, Side, Side, Hex(0x26303a));
            const float Minor = FMath::Clamp(1100.f * Scale, 1.5f, 6.f);
            for (int32 Pass = 0; Pass < 2; ++Pass) for (const FPhoneLine& Q : Phone.Lines)
            {
                if (Q.bMain != (Pass == 1)) continue;
                FVector2D A = Q.A - Me, B = Q.B - Me;
                if (CutToSquare(A, B, Phone.Reach)) P.Line(Mid.X + A.X * Scale, Mid.Y + A.Y * Scale, Mid.X + B.X * Scale, Mid.Y + B.Y * Scale, Q.bMain ? Minor * 1.7f : Minor, Q.bMain ? Hex(0x8b97a5) : Hex(0x57626f));
            }
            for (int32 I = 1; I < Phone.Route.Num(); ++I)
            {
                FVector2D A = Phone.Route[I - 1] - Me, B = Phone.Route[I] - Me;
                if (CutToSquare(A, B, Phone.Reach)) P.Line(Mid.X + A.X * Scale, Mid.Y + A.Y * Scale, Mid.X + B.X * Scale, Mid.Y + B.Y * Scale, 5.f, Blue);
            }
            TArray<FVector2D> Written;
            for (const FPhonePin& Pin : Phone.Pins)
            {
                // (Off the map: at its edge, the way to go.)
                FVector2D At = Pin.At - Me;
                const double Far = FMath::Max(FMath::Abs(At.X), FMath::Abs(At.Y)) / (Phone.Reach * .96);
                if (Far > 1.0 && Pin.Kind == TEXT("shop")) continue;
                if (Far > 1.0) At /= Far;
                const FVector2D S = Mid + At * Scale;
                P.Disc(S.X, S.Y, 8.f, FLinearColor::White);
                P.Disc(S.X, S.Y, 6.f, Pin.Kind == TEXT("home") ? Blue : Pin.Kind == TEXT("todo") ? Red : Hex(0xf88835));
                Press(P.Area(S.X - 12.f, S.Y - 12.f, 24.f, 24.f), TEXT("to|") + Pin.Id);
                // A name where there is room for one.
                const float TextW = P.Wide(Pin.Name, 12.f, true);
                const FVector2D T(FMath::Clamp<double>(S.X + 11.f, X0, FMath::Max(X0, X0 + Side - TextW - 3.f)), FMath::Clamp<double>(S.Y - 8.f, MapTop, MapTop + Side - 17.f));
                if (Written.ContainsByPredicate([&](const FVector2D& O) { return FMath::Abs(O.Y - T.Y) < 16.f && FMath::Abs(O.X - T.X) < 120.f; })) continue;
                Written.Add(T); P.Say(Pin.Name, T.X, T.Y, 12.f, White, true);
            }
            // You, and the way you face.
            const FVector2D Way(Pawn->GetActorForwardVector());
            P.Line(Mid.X, Mid.Y, Mid.X + Way.X * 17.f, Mid.Y + Way.Y * 17.f, 4.f, Hex(0x6ab4ff));
            P.Disc(Mid.X, Mid.Y, 8.f, FLinearColor::White); P.Disc(Mid.X, Mid.Y, 6.f, Hex(0x2f8bff));
        }

        // ---- what can be answered or bought, at the foot
        float By = Low;
        for (int32 I = 0; I < Phone.Buttons.Num(); ++I)
        {
            const FPhoneButton& B = Phone.Buttons[I]; const float Deep = 24.f + Words[I].Num() * 21.f;
            const FBox2D At = P.Area(L, By, Broad, Deep);
            P.Round(L, By, Broad, Deep, 13.f, B.bOff ? Hex(0x222226) : B.bOn ? (Hud->Over(At) || Held(B.Id) ? Hex(0x3b9cff) : Blue) : Hud->Over(At) || Held(B.Id) ? Lit : Hex(0x2c2c2e));
            for (int32 K = 0; K < Words[I].Num(); ++K) P.Middle(Words[I][K], PhoneUnits * .5f, By + 11.f + K * 21.f, 16.f, B.bOff ? Grey : White, true);
            if (!B.bOff) Press(At, B.Id);
            By += Deep + 8.f;
        }
    }
    // The bar at its head and the one at its foot: that one closes the app, and from the home screen puts it away.
    P.Say(Phone.Time, Edge + 34.f, 27.f, 15.f, White, true);
    P.Round(PhoneUnits * .5f - 58.f, 20.f, 116.f, 31.f, 15.5f, FLinearColor::Black);
    for (int32 I = 0; I < 4; ++I) P.Box(R - 54.f + I * 6.f, 40.f - 3.f * (I + 1), 4.f, 3.f * (I + 1), White);
    P.Round(R - 24.f, 29.f, 24.f, 12.f, 3.f, White);
    const FBox2D Bar = P.Area(PhoneUnits * .25f, Tall - Edge - 32.f, PhoneUnits * .5f, 32.f);
    const float Half = Hud->Over(Bar) ? 78.f : 68.f;
    P.Round(PhoneUnits * .5f - Half, Tall - Edge - 17.f, Half * 2.f, 5.f, 2.5f, Hud->Over(Bar) ? FLinearColor::White : Hex(0xbfbfc4));
    Press(Bar, TEXT("home"));
}

// ---- someone in the street, clicked on -------------------------------------------------------------

void AKerbsidePlay::OfferPeople(AKerbsideHUD* Hud) const
{
    if (!City || !Hud->IsMouseFree() || IsPhoneOut() || IsAway() || bHeld || !MomentKind.IsEmpty()) return;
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
static FAutoConsoleCommandWithWorldAndArgs GKerbsideClick(TEXT("Kerbside.Click"), TEXT("Click at a share of the screen (x y), as the mouse does; or on the button of an id"), FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
{
    if (AKerbsideHUD* Hud = AKerbsideHUD::Of(World ? World->GetFirstPlayerController() : nullptr)) Hud->ClickOn(Args);
}));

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
