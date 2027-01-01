#include "KerbsideMenu.h"

#include "Dom/JsonObject.h"
#include "EngineUtils.h"
#include "Framework/Application/IInputProcessor.h"
#include "Framework/Application/SlateApplication.h"
#include "GameFramework/PlayerController.h"
#include "KerbsideJson.h"
#include "KerbsideLiveCity.h"
#include "KerbsidePen.h"
#include "KerbsidePlay.h"
#include "KerbsideWorldActors.h"

using namespace KerbsideJson;

namespace KerbsideMenuLook
{
    /** The menu's own keys while it is up; those you walk with go by it, and walking off puts it away. */
    class FMenuTypist : public IInputProcessor
    {
    public:
        explicit FMenuTypist(UKerbsideMenu* In) : Menu(In) {}
        virtual void Tick(const float, FSlateApplication&, TSharedRef<ICursor>) override {}
        virtual bool HandleKeyDownEvent(FSlateApplication&, const FKeyEvent& Key) override { return Menu.IsValid() && Menu->KeyDown(Key); }
        virtual bool HandleMouseWheelOrGestureEvent(FSlateApplication&, const FPointerEvent& Wheel, const FPointerEvent*) override
        {
            if (!Menu.IsValid() || !Menu->IsOpen() || Wheel.GetWheelDelta() == 0.f) return false;
            Menu->Scroll(-Wheel.GetWheelDelta() * 84.f);
            return true;
        }
        virtual const TCHAR* GetDebugName() const override { return TEXT("KerbsideMenu"); }
    private:
        TWeakObjectPtr<UKerbsideMenu> Menu;
    };

    //: In units of a screen 760 high: the panel, its list, its side with the sum; a thing's row, a heading.
    constexpr float WideU = 980.f, HighU = 700.f, TopU = 84.f, SideU = 292.f, PadU = 26.f, RowU = 58.f, HeadU = 42.f;
    //: The page's three: a sit-down menu's black card, a counter's board, a shop's catalogue (shop-window.mjs).
    struct FPaint { FLinearColor Ground, Head, Ink, Soft, Row, Over, Gold, OnGold, Button; };
    FPaint PaintOf(const FString& Look)
    {
        using KerbsidePen::Hex;
        if (Look == TEXT("fine")) return { Hex(0x0b0b0b, .97f), Hex(0x0b0b0b, 0.f), Hex(0xefe8da), Hex(0xa59b88), Hex(0x0b0b0b, 0.f), Hex(0x1d1a12), Hex(0xcbb682), Hex(0x0b0b0b), Hex(0x2c2822) };
        if (Look == TEXT("board")) return { Hex(0x1f2a24, .98f), Hex(0x1f2a24, 0.f), Hex(0xfbfaf5), Hex(0x9fb3a8), Hex(0x1f2a24, 0.f), Hex(0x2a3832), Hex(0xf4c84a), Hex(0x1f2a24), Hex(0x35473f) };
        return { Hex(0xffffff, .98f), Hex(0x131921), Hex(0x0f1111), Hex(0x565959), Hex(0xffffff, 0.f), Hex(0xf1f3f3), Hex(0xffa41c), Hex(0x0f1111), Hex(0xe3e6e6) };
    }
}

using namespace KerbsideMenuLook;

UKerbsideMenu* UKerbsideMenu::In(const UWorld* World) { return World ? World->GetSubsystem<UKerbsideMenu>() : nullptr; }
TStatId UKerbsideMenu::GetStatId() const { RETURN_QUICK_DECLARE_CYCLE_STAT(UKerbsideMenu, STATGROUP_Tickables); }
void UKerbsideMenu::Deinitialize() { Drop(); Super::Deinitialize(); }

TArray<float> UKerbsideMenu::Rows(const TArray<int32>& Among, bool bHeads, float Row, float Head, float& OutLong)
{
    TArray<float> Out;
    OutLong = 0.f;
    for (int32 I = 0; I < Among.Num(); ++I)
    {
        if (bHeads && (I == 0 || Among[I] != Among[I - 1])) OutLong += Head;
        Out.Add(OutLong);
        OutLong += Row;
    }
    return Out;
}

// ---- what the city says ------------------------------------------------------------------------------

void UKerbsideMenu::Read(const TSharedPtr<FJsonObject>& Menu)
{
    const int32 N = static_cast<int32>(Num(Menu, TEXT("n")));
    if (N == Number) return;
    Number = N; bLeft = bTold = bPaying = false; Said.Reset();
    if (N <= 0) { Drop(); return; }
    At = To = 0.f; On = INDEX_NONE; AgainAt = GetWorld()->GetRealTimeSeconds();
    Ask(TEXT("menu_list"));
}

void UKerbsideMenu::Ask(const FString& Act, const FString& Fields)
{
    const TActorIterator<AKerbsideLiveCity> City(GetWorld());
    if (!City) return;
    const int32 N = ++Asked, Of = Number;
    const TWeakObjectPtr<UKerbsideMenu> Me(this);
    City->Ask(FString::Printf(TEXT("{\"act\":%s%s%s}"), *Quoted(Act), Fields.IsEmpty() ? TEXT("") : TEXT(","), *Fields), [Me, N, Of, Act](const TSharedPtr<FJsonObject>& Told)
    {
        UKerbsideMenu* M = Me.Get();
        if (!M || M->Number != Of || M->bLeft) return;
        const bool bPay = Act == TEXT("menu_pay");
        if (bPay) M->bPaying = false;
        if (!Told.IsValid()) { M->Said = TEXT("That did not go through."); M->SaidAt = M->GetWorld()->GetRealTimeSeconds(); return; }
        if (const FString Why = Str(Told, TEXT("error")); !Why.IsEmpty()) { M->Said = Why; M->SaidAt = M->GetWorld()->GetRealTimeSeconds(); }
        if (Told->HasField(TEXT("items"))) { if (N == M->Asked || !M->bTold) M->Take(Told); }
        else if (N == M->Asked && Told->HasField(TEXT("sum"))) M->TakeSum(Obj(Told, TEXT("sum")));   // (pressed again since: that one's sum is the one)
        if ((bPay || Act == TEXT("menu_do")) && Flag(Told, TEXT("ok"))) { M->bLeft = true; M->AgainAt = M->GetWorld()->GetRealTimeSeconds(); M->Drop(); }
    });
}

void UKerbsideMenu::TakeSum(const TSharedPtr<FJsonObject>& Sum)
{
    Chosen = static_cast<int32>(Num(Sum, TEXT("count")));
    Price = Str(Sum, TEXT("price")); Tax = Str(Sum, TEXT("tax")); Total = Str(Sum, TEXT("total"));
    Pay = Str(Sum, TEXT("pay")); By = Str(Sum, TEXT("by")); Off = Str(Sum, TEXT("off"));
}

void UKerbsideMenu::Take(const TSharedPtr<FJsonObject>& Told)
{
    Title = Str(Told, TEXT("title")); Look = Str(Told, TEXT("look"));
    Sections.Reset(); Lines.Reset(); Wares.Reset(); Bag.Reset(); More.Reset();
    for (const TSharedPtr<FJsonValue>& V : *Arr(Told, TEXT("sections"))) if (V.IsValid() && V->Type == EJson::String) Sections.Add(V->AsString());
    for (const TSharedPtr<FJsonValue>& V : *Arr(Told, TEXT("lines"))) if (V.IsValid() && V->Type == EJson::String) Lines.Add(V->AsString());
    for (const auto& O : Objects(Told, TEXT("items")))
        Wares.Add({ Str(O, TEXT("id")), Str(O, TEXT("name")), Str(O, TEXT("info")), Str(O, TEXT("price")), Str(O, TEXT("off")), static_cast<int32>(Num(O, TEXT("s"))), static_cast<int32>(Num(O, TEXT("n"))), static_cast<int32>(Num(O, TEXT("most"))) });
    for (const auto& O : Objects(Told, TEXT("bag"))) Bag.Add({ Str(O, TEXT("id")), Str(O, TEXT("name")), Str(O, TEXT("price")), static_cast<int32>(Num(O, TEXT("n"))) });
    for (const auto& O : Objects(Told, TEXT("more"))) More.Emplace(Str(O, TEXT("id")), Str(O, TEXT("word")));
    TakeSum(Obj(Told, TEXT("sum")));
    if (bTold) return;
    bTold = true;
    if (FSlateApplication::IsInitialized() && !Typist.IsValid()) { Typist = MakeShared<FMenuTypist>(this); FSlateApplication::Get().RegisterInputPreProcessor(Typist); }
    if (AKerbsideHUD* Hud = AKerbsideHUD::Of(GetWorld()->GetFirstPlayerController())) { bFreed = true; Hud->FreeMouse(false); }
}

/** Off the screen: the keys are the street's again, and the mouse looks round. */
void UKerbsideMenu::Drop()
{
    if (Typist.IsValid() && FSlateApplication::IsInitialized()) FSlateApplication::Get().UnregisterInputPreProcessor(Typist);
    Typist.Reset();
    if (!bFreed) return;
    bFreed = false;
    const UWorld* World = GetWorld();
    const AKerbsidePlay* Play = World ? AKerbsidePlay::In(World) : nullptr;
    if (AKerbsideHUD* Hud = World && !(Play && Play->IsPhoneOut()) ? AKerbsideHUD::Of(World->GetFirstPlayerController()) : nullptr) Hud->CaptureMouse();
}

void UKerbsideMenu::Leave()
{
    if (bPaying) return;
    Ask(TEXT("menu_close"));
    bLeft = true; AgainAt = GetWorld()->GetRealTimeSeconds(); Drop();
}

void UKerbsideMenu::Tick(float Dt)
{
    Super::Tick(Dt);
    At = FMath::FInterpTo(At, To, Dt, 16.f);
    // (Nothing heard of a payment for so long: it may be tried again, and the city takes it once.)
    if (bPaying && GetWorld()->GetRealTimeSeconds() - PaidAt > 12.0) bPaying = false;
    // (A list that did not come is asked for again; a way out that was not heard is said again.)
    if (Number <= 0 || (bTold && !bLeft) || GetWorld()->GetRealTimeSeconds() - AgainAt < 2.5) return;
    AgainAt = GetWorld()->GetRealTimeSeconds();
    Ask(bLeft ? TEXT("menu_close") : TEXT("menu_list"));
}

// ---- what you do --------------------------------------------------------------------------------------

void UKerbsideMenu::Change(int32 Index, int32 More_)
{
    if (!Wares.IsValidIndex(Index) || bPaying) return;
    FKerbsideWare& W = Wares[Index];
    if (!W.Off.IsEmpty()) { Said = W.Off; SaidAt = GetWorld()->GetRealTimeSeconds(); return; }
    const int32 N = Count(W.N, More_, W.Most);
    if (N == W.N) return;
    W.N = N; Said.Reset();
    Ask(TEXT("menu_set"), FString::Printf(TEXT("\"id\":%s,\"n\":%d"), *Quoted(W.Id), N));
}

void UKerbsideMenu::Scroll(float More_) { To = FMath::Clamp(To + More_, 0.f, FMath::Max(0.f, Long - Seen)); }

void UKerbsideMenu::Pressed(const FString& What)
{
    if (!IsOpen() || What.IsEmpty() || bPaying) return;
    const auto Named = [this](const FString& Id) { return Wares.IndexOfByPredicate([&](const FKerbsideWare& W) { return W.Id == Id; }); };
    if (What == TEXT("close")) Leave();
    else if (What == TEXT("pay"))
    {
        if (!Off.IsEmpty()) { Said = Off; SaidAt = GetWorld()->GetRealTimeSeconds(); return; }
        bPaying = true; PaidAt = GetWorld()->GetRealTimeSeconds(); Said.Reset();
        Ask(TEXT("menu_pay"));
    }
    else if (What == TEXT("clear")) Ask(TEXT("menu_clear"));
    else if (What.StartsWith(TEXT("+"))) { On = Named(What.Mid(1)); Change(On, 1); }
    else if (What.StartsWith(TEXT("-"))) { On = Named(What.Mid(1)); Change(On, -1); }
    else if (What.StartsWith(TEXT("back:"))) Ask(TEXT("menu_back"), FString::Printf(TEXT("\"id\":%s"), *Quoted(What.Mid(5))));
    else if (What.StartsWith(TEXT("do:"))) Ask(TEXT("menu_do"), FString::Printf(TEXT("\"id\":%s"), *Quoted(What.Mid(3))));
    else if (What.StartsWith(TEXT("go:")))
    {
        const int32 S = FCString::Atoi(*What.Mid(3));
        TArray<int32> Of; for (const FKerbsideWare& W : Wares) Of.Add(W.Section);
        float All = 0.f; const TArray<float> Y = Rows(Of, Sections.Num() > 0, RowU, HeadU, All);
        if (const int32 I = Of.IndexOfByKey(S); I != INDEX_NONE) { To = 0.f; Scroll(Y[I] - HeadU); }
    }
}

bool UKerbsideMenu::KeyDown(const FKeyEvent& Event)
{
    if (!IsOpen()) return false;
    const FKey Key = Event.GetKey();
    if (Event.IsCommandDown() || Event.IsControlDown() || Event.IsAltDown() || Key.IsModifierKey() || Key.IsMouseButton()) return false;
    if (Key == EKeys::W || Key == EKeys::A || Key == EKeys::S || Key == EKeys::D) return false;
    const auto Go = [this](int32 Down)
    {
        if (Wares.IsEmpty()) return;
        On = On == INDEX_NONE ? 0 : FMath::Clamp(On + Down, 0, Wares.Num() - 1);
        TArray<int32> Of; for (const FKerbsideWare& W : Wares) Of.Add(W.Section);
        float All = 0.f; const float Y = Rows(Of, Sections.Num() > 0, RowU, HeadU, All)[On];
        if (Y - HeadU < To) { To = 0.f; Scroll(Y - HeadU); } else if (Y + RowU > To + Seen) { To = 0.f; Scroll(Y + RowU - Seen); }
    };
    if (Key == EKeys::Escape) Leave();
    else if (Key == EKeys::Down) Go(1);
    else if (Key == EKeys::Up) Go(-1);
    else if (Key == EKeys::Right) Change(On, 1);
    else if (Key == EKeys::Left) Change(On, -1);
    else if (Key == EKeys::PageDown) Scroll(Seen * .9f);
    else if (Key == EKeys::PageUp) Scroll(-Seen * .9f);
    else if (Key == EKeys::Enter && !Event.IsRepeat()) Pressed(TEXT("pay"));
    return true;
}

// ---- on the screen -----------------------------------------------------------------------------------

void UKerbsideMenu::DrawOn(AKerbsideHUD* Hud, UCanvas* Canvas)
{
    if (!IsOpen() || !Hud || !Canvas) return;
    using namespace KerbsidePen;
    AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    const TCHAR* Act = TEXT("menu");
    const float U = FMath::Min(Canvas->ClipY / 760.f, Canvas->ClipX / (WideU + 40.f));
    const FPen P{ Canvas, FVector2D(FMath::RoundToDouble((Canvas->ClipX - WideU * U) * .5), FMath::RoundToDouble((Canvas->ClipY - HighU * U) * .5)), U,
        [Play](const FString& Picture, int32 Pixels) { return Play ? Play->Picture(Picture, Pixels) : nullptr; } };
    const FPaint C = PaintOf(Look);
    const bool bShop = Look == TEXT("shop"), bHeads = Sections.Num() > 0;
    const FLinearColor TitleInk = bShop ? FLinearColor::White : C.Ink, TitleSoft = bShop ? Hex(0xcccccc) : C.Soft;
    P.Round(0.f, 0.f, WideU, HighU, 16.f, C.Ground);
    Hud->AddButton(P.Area(0.f, 0.f, WideU, HighU), Act, FString());
    if (bShop) P.Round(0.f, 0.f, WideU, TopU, 16.f, C.Head, true, false);

    // The list first: what of it runs over its frame is covered by what is drawn after it.
    const float ListX = PadU, ListW = WideU - SideU - PadU * 2.f, ListY = TopU + (bHeads ? 44.f : 8.f), Foot = HighU - 22.f;
    Seen = Foot - ListY;
    TArray<int32> Of; for (const FKerbsideWare& W : Wares) Of.Add(W.Section);
    const TArray<float> Y = Rows(Of, bHeads, RowU, HeadU, Long);
    To = FMath::Clamp(To, 0.f, FMath::Max(0.f, Long - Seen));
    int32 Here = 0;
    for (int32 I = 0; I < Wares.Num(); ++I)
    {
        const FKerbsideWare& W = Wares[I];
        const float Top = ListY + Y[I] - At;
        if (Y[I] - HeadU <= At + 4.f) Here = W.Section;
        if (bHeads && (I == 0 || Of[I] != Of[I - 1]) && Top - HeadU >= ListY - 2.f && Top <= Foot && Sections.IsValidIndex(W.Section))
        {
            P.Say(Sections[W.Section], ListX + 4.f, Top - 30.f, 18.f, bShop ? C.Ink : C.Gold, true);
            P.Box(ListX, Top - 4.f, ListW, 1.f, C.Button);
        }
        if (Top < ListY - 2.f || Top + RowU > Foot + 2.f) continue;   // (a row is whole or not there)
        const FBox2D Whole = P.Area(ListX, Top, ListW, RowU - 4.f);
        const bool bCan = W.Off.IsEmpty(), bOver = Hud->Over(Whole) || I == On;
        if (bOver || W.N > 0) P.Round(ListX, Top, ListW, RowU - 4.f, 8.f, C.Over);
        const FLinearColor Ink = bCan ? C.Ink : C.Soft;
        const FString& Under = bCan ? W.Info : W.Off;
        const float NameW = ListW - 250.f;
        const TArray<FString> Name = P.Fit(W.Name, 18.f, NameW, 1, true), Info = Under.IsEmpty() ? TArray<FString>() : P.Fit(Under, 13.f, NameW, 1);
        if (Name.Num()) P.Say(Name[0], ListX + 12.f, Top + (Info.Num() ? 7.f : 16.f), 18.f, Ink, true);
        if (Info.Num()) P.Say(Info[0], ListX + 12.f, Top + 31.f, 13.f, C.Soft);
        P.Right(W.Price, ListX + ListW - 126.f, Top + 15.f, 18.f, Look == TEXT("board") ? C.Gold : Ink, true);
        if (!bCan) continue;
        // (The row adds one; the two at its end are one less and one more.)
        Hud->AddButton(Whole, Act, TEXT("+") + W.Id);
        const auto Key = [&](const TCHAR* Word, float X, const FString& Id, bool bOn)
        {
            const FBox2D K = P.Area(X, Top + 11.f, 32.f, 32.f);
            P.Round(X, Top + 11.f, 32.f, 32.f, 16.f, bOn && Hud->Over(K) ? C.Gold : C.Button);
            P.Middle(Word, X + 16.f, Top + 14.f, 19.f, bOn ? (Hud->Over(K) ? C.OnGold : C.Ink) : C.Soft, true);
            Hud->AddButton(K, Act, bOn ? Id : FString());
        };
        Key(TEXT("-"), ListX + ListW - 112.f, TEXT("-") + W.Id, W.N > 0);
        P.Middle(FString::FromInt(W.N), ListX + ListW - 60.f, Top + 15.f, 18.f, W.N > 0 ? C.Ink : C.Soft, true);
        Key(TEXT("+"), ListX + ListW - 40.f, TEXT("+") + W.Id, W.N < W.Most);
    }
    if (Wares.IsEmpty()) P.Say(TEXT("Nobody is here to sell you more. What is in your bag can be paid."), ListX + 4.f, ListY + 14.f, 15.f, C.Soft);
    if (Long > Seen)
    {
        const float H = FMath::Max(36.f, Seen * Seen / Long);
        P.Round(ListX + ListW + 8.f, ListY + (Seen - H) * (At / FMath::Max(1.f, Long - Seen)), 4.f, H, 2.f, C.Soft.CopyWithNewOpacity(.6f));
    }

    // Whose it is, and the sections, each a way to its place in the list.
    if (const TArray<FString> Head = P.Fit(Title, 28.f, WideU - 120.f, 1, true); Head.Num()) P.Say(Head[0], PadU, Lines.Num() ? 16.f : 25.f, 28.f, TitleInk, true);
    if (Lines.Num()) if (const TArray<FString> Word = P.Fit(Lines[0], 15.f, WideU - 120.f, 1); Word.Num()) P.Say(Word[0], PadU, 53.f, 15.f, TitleSoft);
    {
        const FBox2D K = P.Area(WideU - 50.f, 20.f, 32.f, 32.f);
        P.Round(WideU - 50.f, 20.f, 32.f, 32.f, 16.f, FLinearColor(.5f, .5f, .5f, Hud->Over(K) ? .45f : .2f));
        P.Middle(TEXT("x"), WideU - 34.f, 22.f, 19.f, TitleInk, true);
        Hud->AddButton(K, Act, TEXT("close"));
    }
    if (bHeads)
    {
        // (As many as there is room for, from the one you are in back to the first that fits with it.)
        TArray<float> Widths; for (const FString& S : Sections) Widths.Add(P.Wide(S, 14.f, true) + 22.f);
        int32 First = 0;
        const auto Sum = [&](int32 From, int32 Upto) { float W = 0.f; for (int32 I = From; I <= Upto; ++I) W += Widths[I] + 4.f; return W; };
        while (First < Here && Sum(First, FMath::Min(Here + 1, Sections.Num() - 1)) > ListW) ++First;
        float X = ListX;
        for (int32 I = First; I < Sections.Num() && X + Widths[I] <= ListX + ListW; X += Widths[I] + 4.f, ++I)
        {
            const FBox2D K = P.Area(X, TopU + 8.f, Widths[I], 28.f);
            const bool bIn = I == Here;
            P.Round(X, TopU + 8.f, Widths[I], 28.f, 14.f, bIn ? C.Gold : Hud->Over(K) ? C.Over : C.Button);
            P.Middle(Sections[I], X + Widths[I] * .5f, TopU + 13.f, 14.f, bIn ? C.OnGold : C.Ink, true);
            Hud->AddButton(K, Act, FString::Printf(TEXT("go:%d"), I));
        }
    }

    // What you have chosen, what was in your bag, and what it comes to.
    const float SX = WideU - SideU, SW = SideU - PadU;
    P.Round(SX, TopU + 8.f, SW, HighU - TopU - 30.f, 10.f, bShop ? Hex(0xf7f8f8) : FLinearColor(1.f, 1.f, 1.f, .045f));
    float SY = TopU + 20.f;
    const float PayY = HighU - 82.f - (More.Num() ? 42.f : 0.f), SumY = PayY - 108.f;
    struct FLine { FString Name, Price, Less; int32 N; };
    TArray<FLine> Got;
    for (const FKerbsideInBag& B : Bag) Got.Add({ B.Name, B.Price, TEXT("back:") + B.Id, B.N });
    for (const FKerbsideWare& W : Wares) if (W.N > 0) Got.Add({ W.Name, FString(), TEXT("-") + W.Id, W.N });
    P.Say(bShop ? TEXT("Your basket") : TEXT("Your order"), SX + 16.f, SY, 17.f, C.Ink, true);
    if (Got.Num())
    {
        const FBox2D K = P.Area(SX + SW - 62.f, SY - 2.f, 50.f, 24.f);
        if (Got.Num() > Bag.Num()) { P.Right(TEXT("Clear"), SX + SW - 16.f, SY + 1.f, 14.f, Hud->Over(K) ? C.Ink : C.Soft); Hud->AddButton(K, Act, TEXT("clear")); }
    }
    SY += 32.f;
    const int32 Fits = FMath::Max(1, FMath::FloorToInt((SumY - SY - 8.f) / 28.f)), Shown = Got.Num() > Fits ? Fits - 1 : Got.Num();
    // (The last chosen are the ones to be seen: what was first is told in a line.)
    for (int32 I = Got.Num() - Shown; I < Got.Num(); ++I, SY += 28.f)
    {
        const FLine& G = Got[I];
        const TArray<FString> Name = P.Fit(FString::Printf(TEXT("%d  %s"), G.N, *G.Name), 14.f, SW - 62.f - (G.Price.IsEmpty() ? 0.f : P.Wide(G.Price, 14.f) + 8.f), 1);
        if (Name.Num()) P.Say(Name[0], SX + 16.f, SY + 3.f, 14.f, C.Ink);
        if (!G.Price.IsEmpty()) P.Right(G.Price, SX + SW - 42.f, SY + 3.f, 14.f, C.Ink);
        const FBox2D K = P.Area(SX + SW - 36.f, SY, 24.f, 24.f);
        P.Round(SX + SW - 36.f, SY, 24.f, 24.f, 12.f, Hud->Over(K) ? C.Gold : C.Button);
        P.Middle(TEXT("-"), SX + SW - 24.f, SY + 1.f, 15.f, Hud->Over(K) ? C.OnGold : C.Ink, true);
        Hud->AddButton(K, Act, G.Less);
    }
    if (Got.Num() > Shown) P.Say(FString::Printf(TEXT("and %d more"), Got.Num() - Shown), SX + 16.f, SY + 3.f, 14.f, C.Soft);
    const auto Row = [&](const TCHAR* Word, const FString& Value, float AtY, float Size, bool bBold) { P.Say(Word, SX + 16.f, AtY, Size, bBold ? C.Ink : C.Soft, bBold); P.Right(Value, SX + SW - 16.f, AtY, Size, bBold ? C.Ink : C.Soft, bBold); };
    P.Box(SX + 16.f, SumY - 4.f, SW - 32.f, 1.f, C.Button);
    Row(TEXT("Before tax"), Price, SumY + 4.f, 14.f, false);
    Row(TEXT("Tax"), Tax, SumY + 24.f, 14.f, false);
    Row(TEXT("Total"), Total, SumY + 46.f, 19.f, true);
    const bool bSays = !Said.IsEmpty() && GetWorld()->GetRealTimeSeconds() - SaidAt < 6.0;
    const FString Note = bSays ? Said : Chosen > 0 ? (Off.IsEmpty() ? By : Off) : FString();
    if (!Note.IsEmpty()) { float NY = SumY + 72.f; for (const FString& L : P.Fit(Note, 12.5f, SW - 32.f, 2)) { P.Say(L, SX + 16.f, NY, 12.5f, bSays || !Off.IsEmpty() ? (bShop ? Hex(0xb12704) : Hex(0xff9d86)) : C.Soft); NY += 16.f; } }
    {
        const bool bOn = Off.IsEmpty() && !bPaying;
        const FBox2D K = P.Area(SX + 14.f, PayY, SW - 28.f, 46.f);
        P.Round(SX + 14.f, PayY, SW - 28.f, 46.f, 12.f, bOn ? (Hud->Over(K) ? FMath::Lerp(C.Gold, FLinearColor::White, .22f) : C.Gold) : C.Button);
        P.Middle(bPaying ? FString(TEXT("Paying")) : Chosen > 0 ? Pay : FString(TEXT("Pay")), SX + SW * .5f, PayY + 11.f, 19.f, bOn ? C.OnGold : C.Soft, true);
        Hud->AddButton(K, Act, TEXT("pay"));
    }
    if (More.Num())
    {
        const float W = (SW - 28.f - 6.f * (More.Num() - 1)) / More.Num();
        for (int32 I = 0; I < More.Num(); ++I)
        {
            const float X = SX + 14.f + I * (W + 6.f);
            const FBox2D K = P.Area(X, PayY + 54.f, W, 30.f);
            P.Round(X, PayY + 54.f, W, 30.f, 9.f, Hud->Over(K) ? C.Gold : C.Button);
            if (const TArray<FString> Word = P.Fit(More[I].Value, 12.5f, W - 8.f, 1); Word.Num()) P.Middle(Word[0], X + W * .5f, PayY + 60.f, 12.5f, Hud->Over(K) ? C.OnGold : C.Ink);
            Hud->AddButton(K, Act, TEXT("do:") + More[I].Key);
        }
    }
}
