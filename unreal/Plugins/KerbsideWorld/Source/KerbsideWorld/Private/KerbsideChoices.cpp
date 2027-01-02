#include "KerbsideChoices.h"

#include "CanvasItem.h"
#include "Components/CapsuleComponent.h"
#include "Components/PrimitiveComponent.h"
#include "Engine/Canvas.h"
#include "Engine/Engine.h"
#include "Engine/Font.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "Fonts/FontMeasure.h"
#include "Framework/Application/SlateApplication.h"
#include "GameFramework/PlayerController.h"
#include "KerbsideArms.h"
#include "KerbsideBike.h"
#include "KerbsideClimb.h"
#include "KerbsideCrime.h"
#include "KerbsideDoors.h"
#include "KerbsideGapLog.h"
#include "KerbsideGlass.h"
#include "KerbsideHoops.h"
#include "KerbsideJson.h"
#include "KerbsideLiveCity.h"
#include "KerbsideMoves.h"
#include "KerbsidePlay.h"
#include "KerbsideShopFloor.h"
#include "KerbsideWork.h"
#include "KerbsideWorldActors.h"
#include "Rendering/SlateRenderer.h"

using namespace KerbsideJson;

namespace KerbsideAsking
{
    //: So long after an answer the panel waits for what comes of it, and so long after it went before the mouse goes back to looking (s).
    constexpr double WaitsS = 1.6, GraceS = .35, GuardS = .3, FadeS = .35;
    //: So near somebody you face (cm), slower than this (cm/s), for so long (s), and what you could say to them comes up; turned away from them
    //: for so long it goes, and does not come again till you have looked elsewhere that long.
    constexpr float FaceCm = 230.f, FaceSlow = 190.f;
    constexpr double FaceS = .35, AwayS = .9;
    constexpr float MostUnits = 620.f, Pad = 16.f, KeyWide = 40.f, RowTall = 54.f, RowShort = 38.f, Gap = 5.f, FootUnits = 22.f, SpeakCm = 380.f;
    const FName Good(TEXT("good")), Use(TEXT("use")), Door(TEXT("door")), Car(TEXT("car")), Bike(TEXT("bike")), Person(TEXT("person")), Loose(TEXT("loose")), Bench(TEXT("bench"));
    const FLinearColor Ground(.008f, .016f, .034f, .95f), Row(.045f, .07f, .12f, 1.f), Hot(.03f, .17f, .6f, 1.f), Dim(.02f, .028f, .045f, 1.f), Gold(1.f, .72f, .2f, 1.f), Grey(.5f, .54f, .6f, 1.f), Pale(.72f, .78f, .88f, 1.f);

    //: Letters of any size (as KerbsidePhone.cpp has them): ``Size`` in pixels.
    FSlateFontInfo Font(float Size, bool bBold) { return FSlateFontInfo(GEngine->GetMediumFont(), FMath::Max(6.f, Size * .75f), bBold ? FName(TEXT("Bold")) : FName(TEXT("Regular"))); }
    float Wide(const FString& Text, float Size, bool bBold = false)
    {
        return FSlateApplication::IsInitialized() && FSlateApplication::Get().GetRenderer() ? FSlateApplication::Get().GetRenderer()->GetFontMeasureService()->Measure(Text, Font(Size, bBold)).X : Text.Len() * Size * .5f;
    }
    void Say(UCanvas* Canvas, const FString& Text, float X, float Y, float Size, const FLinearColor& Colour, bool bBold = false)
    {
        FCanvasTextItem Item(FVector2D(X, Y), FText::FromString(Text), Font(Size, bBold), Colour);
        Item.BlendMode = SE_BLEND_Translucent;
        Canvas->DrawItem(Item);
    }
    void Box(UCanvas* Canvas, const FBox2D& At, const FLinearColor& Colour)
    {
        FCanvasTileItem Item(At.Min, At.GetSize(), Colour);
        Item.BlendMode = SE_BLEND_Translucent;
        Canvas->DrawItem(Item);
    }
    void Disc(UCanvas* Canvas, const FVector2D& At, float R, const FLinearColor& Colour)
    {
        FCanvasNGonItem Item(At, FVector2D(R, R), 24, Colour);
        Item.BlendMode = SE_BLEND_Translucent;
        Canvas->DrawItem(Item);
    }
    void Ring(UCanvas* Canvas, const FVector2D& At, float R, float Thick, const FLinearColor& Colour)
    {
        for (int32 I = 0; I < 28; ++I)
        {
            const float A = I * UE_TWO_PI / 28.f, B = (I + 1) * UE_TWO_PI / 28.f;
            FCanvasLineItem Item(At + FVector2D(FMath::Cos(A), FMath::Sin(A)) * R, At + FVector2D(FMath::Cos(B), FMath::Sin(B)) * R);
            Item.LineThickness = Thick; Item.SetColor(Colour);
            Canvas->DrawItem(Item);
        }
    }
    TArray<FString> Fit(const FString& Text, float Size, float Most, bool bBold = false)
    {
        TArray<FString> Words, Out; Text.ParseIntoArray(Words, TEXT(" "));
        FString Line;
        for (const FString& Word : Words)
        {
            const FString Longer = Line.IsEmpty() ? Word : Line + TEXT(" ") + Word;
            if (!Line.IsEmpty() && Wide(Longer, Size, bBold) > Most) { Out.Add(Line); Line = Word; } else Line = Longer;
        }
        if (!Line.IsEmpty()) Out.Add(Line);
        return Out;
    }
}

UKerbsideChoices* UKerbsideChoices::In(const UWorld* World) { return World ? World->GetSubsystem<UKerbsideChoices>() : nullptr; }
TStatId UKerbsideChoices::GetStatId() const { RETURN_QUICK_DECLARE_CYCLE_STAT(UKerbsideChoices, STATGROUP_Tickables); }

// ---- pure -------------------------------------------------------------------------------------------

int32 UKerbsideChoices::Aimed(const TArray<FKerbsideTarget>& Among, const FVector& Eye, const FVector& Way, const FVector& Me, double& OutFar)
{
    int32 Best = INDEX_NONE;
    OutFar = UE_DOUBLE_BIG_NUMBER;
    const FVector End = Eye + Way * 3000.0;
    for (int32 I = 0; I < Among.Num(); ++I)
    {
        const FKerbsideTarget& T = Among[I];
        double Far = UE_DOUBLE_BIG_NUMBER;
        if (T.Box.IsValid)
        {
            FVector Hit, Side; float When = 0.f;
            const FVector A = T.Lies.InverseTransformPosition(Eye), B = T.Lies.InverseTransformPosition(End);
            if (!T.Box.IsInside(A) && !FMath::LineExtentBoxIntersection(T.Box, A, B, FVector::ZeroVector, Hit, Side, When)) continue;
            Far = When * 3000.0;
        }
        else
        {
            const FVector Up(0.0, 0.0, FMath::Max(.5f, T.Half));
            FVector P, Q;
            FMath::SegmentDistToSegmentSafe(Eye, End, T.At - Up, T.At + Up, P, Q);
            const double Off = FVector::Dist(P, Q);
            if (Off >= T.Radius || FVector::DistSquared(Q, Me) > FMath::Square(static_cast<double>(T.Reach))) continue;
            Far = FVector::Dist(Eye, P) + Off * 2.0;
        }
        if (Far < OutFar) { OutFar = Far; Best = I; }
    }
    return Best;
}

int32 UKerbsideChoices::Next(const TArray<bool>& Can, int32 At, int32 By)
{
    const int32 All = Can.Num() + 1;
    int32 I = At < 0 ? (By > 0 ? -1 : All) : At;
    for (int32 Tries = 0; Tries < All; ++Tries)
    {
        I = (I + By + All) % All;
        if (I == Can.Num() || Can[I]) return I;
    }
    return Can.Num();
}

TArray<FBox2D> UKerbsideChoices::Layout(const FVector2D& Screen, float Wide, float Head, const TArray<float>& Rows, float Left, float Foot, FBox2D& OutPanel)
{
    float High = Head;
    for (const float R : Rows) High += R;
    // (In the middle, unless the map in the corner reaches so far: then beside that, and never off the other side.)
    const FVector2D Min(FMath::Max(0.0, FMath::Max((Screen.X - Wide) * .5, FMath::Min<double>(Left, Screen.X - Wide - 10.0))), FMath::Max(0.0, Screen.Y - Foot - High));
    OutPanel = FBox2D(Min, Min + FVector2D(Wide, High));
    TArray<FBox2D> Out;
    double Y = Min.Y + Head;
    for (const float R : Rows) { Out.Emplace(FVector2D(Min.X, Y), FVector2D(Min.X + Wide, Y + R)); Y += R; }
    return Out;
}

bool UKerbsideChoices::BenchSeat(const TArray<FVector>& Tops, const FVector2D& LookedAt, const FVector2D& Me, FVector2D& OutSeat, float& OutYaw)
{
    const auto IsSeat = [](const FVector& T) { return T.Z > 30.0 && T.Z < 60.0; };
    const FVector* First = nullptr;
    for (const FVector& T : Tops) if (IsSeat(T) && (!First || FVector2D::DistSquared(FVector2D(T), LookedAt) < FVector2D::DistSquared(FVector2D(*First), LookedAt))) First = &T;
    if (!First) return false;
    FVector2D Sum = FVector2D::ZeroVector; int32 N = 0;
    for (const FVector& T : Tops) if (IsSeat(T) && FVector2D::DistSquared(FVector2D(T), FVector2D(*First)) < FMath::Square(32.0)) { Sum += FVector2D(T); ++N; }
    if (N < 3) return false;
    OutSeat = Sum / N;
    // Its back is behind you, across the way the seat goes. (The nearest point that was high was taken for the back: at the end of a bench
    // that is its arm, and on one that stands askew to the net any of them. You sat down a third of a turn off it, 1 January 2027.)
    double XX = 0.0, XY = 0.0, YY = 0.0; FVector2D Mid = FVector2D::ZeroVector; N = 0;
    const auto Near = [&OutSeat](const FVector& T) { return FVector2D::DistSquared(FVector2D(T), OutSeat) < FMath::Square(60.0); };
    for (const FVector& T : Tops) if (IsSeat(T) && Near(T)) { Mid += FVector2D(T); ++N; }
    Mid /= FMath::Max(1, N);
    for (const FVector& T : Tops) if (IsSeat(T) && Near(T)) { const FVector2D D = FVector2D(T) - Mid; XX += D.X * D.X; XY += D.X * D.Y; YY += D.Y * D.Y; }
    const double Half = (XX + YY) * .5, Off = FMath::Sqrt(FMath::Square((XX - YY) * .5) + XY * XY), Way = .5 * FMath::Atan2(2.0 * XY, XX - YY);
    const bool bLong = Half + Off > (Half - Off) * 2.2;
    const FVector2D Along(FMath::Cos(Way), FMath::Sin(Way)), Across(-Along.Y, Along.X);
    const FVector* Back = nullptr; double Sides = 0.0; int32 High = 0;
    for (const FVector& T : Tops) if (T.Z >= 62.0 && T.Z < 125.0)
    {
        const FVector2D D = FVector2D(T) - Mid;
        if (!Back || FVector2D::DistSquared(FVector2D(T), OutSeat) < FVector2D::DistSquared(FVector2D(*Back), OutSeat)) Back = &T;
        // (Within the seat's own depth it is an arm.)
        if (bLong && FMath::Abs(D | Across) > 14.0 && FMath::Abs(D | Across) < 60.0 && FMath::Abs(D | Along) < 50.0) { Sides += FMath::Sign(D | Across); ++High; }
    }
    FVector2D Faces;
    if (bLong)
    {
        Faces = Across * (High >= 3 && FMath::Abs(Sides) > High * .3 ? (Sides > 0.0 ? -1.0 : 1.0) : ((Me - OutSeat) | Across) >= 0.0 ? 1.0 : -1.0);
        // Off its arm by half your breadth.
        for (const FVector& T : Tops) if (T.Z >= 62.0 && T.Z < 125.0)
        {
            const FVector2D D = FVector2D(T) - OutSeat; const double A = D | Along;
            if (FMath::Abs((FVector2D(T) - Mid) | Across) < 14.0 && FMath::Abs(A) < 30.0) OutSeat -= Along * (A >= 0.0 ? 30.0 - A : -30.0 - A);
        }
    }
    else Faces = Back && FVector2D::Distance(FVector2D(*Back), OutSeat) < 60.0 ? OutSeat - FVector2D(*Back) : Me - OutSeat;
    if (Faces.IsNearlyZero()) return false;
    OutYaw = static_cast<float>(FMath::RadiansToDegrees(FMath::Atan2(Faces.Y, Faces.X)));
    return true;
}

void UKerbsideChoices::BenchShape(const TArray<FVector>& Tops, float Yaw, FVector2D& InOutSeat, float& OutHigh, float& OutFront)
{
    const FVector2D F(FMath::Cos(FMath::DegreesToRadians(Yaw)), FMath::Sin(FMath::DegreesToRadians(Yaw))), R(-F.Y, F.X);
    TArray<double> High; double Edge = -1e9, Back = -1e9;
    for (const FVector& T : Tops)
    {
        const FVector2D D = FVector2D(T) - InOutSeat; const double Along = D | F;
        if (FMath::Abs(D | R) > 22.0 || FMath::Abs(Along) > 60.0) continue;
        if (T.Z > 30.0 && T.Z < 60.0) { High.Add(T.Z); Edge = FMath::Max(Edge, Along); }
        else if (T.Z >= 62.0 && T.Z < 125.0 && Along < 0.0) Back = FMath::Max(Back, Along);
    }
    OutHigh = 45.f; OutFront = 20.f;
    if (High.IsEmpty()) return;
    High.Sort(); OutHigh = static_cast<float>(High[High.Num() / 2]);
    // (The net is ten centimetres wide: the edge is half a mesh beyond the last of it, and the back as much before its first.)
    Edge += 5.0;
    const double Hips = FMath::Min(Edge - 16.0, FMath::Max(Back > -1e8 ? Back + 5.0 + 16.5 : -1e9, Edge - 28.0));
    InOutSeat += F * Hips; OutFront = static_cast<float>(Edge - Hips);
}

// ---- what is asked ------------------------------------------------------------------------------------

void UKerbsideChoices::Read(const TSharedPtr<FJsonObject>& Choice, const TSharedPtr<FJsonObject>& Asks)
{
    const double Now = GetWorld()->GetRealTimeSeconds();
    AKerbsideHUD* Hud = AKerbsideHUD::Of(GetWorld()->GetFirstPlayerController());
    const int32 N = static_cast<int32>(Num(Choice, TEXT("n")));
    if (N <= 0) { if (Number > 0) { if (!bLeft) FadedAt = Now; Number = 0; bLeft = false; Lit.Reset(); GoneAt = Now; } }
    else
    {
        if (N != Number)
        {
            bStreet = Str(Choice, TEXT("id")) == TEXT("person"); AwayFor = 0.0;
            Number = N; bLeft = false; On = INDEX_NONE; Lit.Reset(); OpenedAt = Now; GoneAt = -1.0;
            // (The click that brought it up is not its answer. The mouse goes on looking round: you can see and walk while it is up.)
            GuardTill = Now + (Hud && Hud->IsMouseFree() ? .1 : KerbsideAsking::GuardS);
        }
        Title = Str(Choice, TEXT("title")); WayOut = Str(Choice, TEXT("leave"));
        if (WayOut.IsEmpty()) WayOut = TEXT("Never mind");
        Lines.Reset(); Answers.Reset();
        for (const TSharedPtr<FJsonValue>& V : *Arr(Choice, TEXT("lines"))) if (V.IsValid() && V->Type == EJson::String) Lines.Add(V->AsString());
        for (const auto& O : Objects(Choice, TEXT("options"))) if (Answers.Num() < 6) Answers.Add({ Str(O, TEXT("id")), Str(O, TEXT("word")), Str(O, TEXT("sub")), Str(O, TEXT("off")) });
        if (On > Answers.Num()) On = INDEX_NONE;
        // (An answer nothing came of, and a way out that was not heard.)
        if (!Lit.IsEmpty() && Now - ChosenAt > KerbsideAsking::WaitsS) Lit.Reset();
        if (bLeft && Now - LeftAt > 2.0) { LeftAt = Now; if (AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld())) Play->Act(TEXT("choose"), FString::Printf(TEXT("\"n\":%d,\"id\":\"leave\""), Number)); }
    }
    Uses.Reset(); Clerk.Reset();
    for (const auto& O : Objects(Asks, TEXT("uses")))
    {
        FKerbsideTarget T;
        T.Kind = KerbsideAsking::Use; T.Id = Str(O, TEXT("id")); T.Name = Str(O, TEXT("name")); T.Does = Str(O, TEXT("does"));
        const FString Kind = Str(O, TEXT("kind"));
        const double Floor = HasNum(O, TEXT("z")) ? Num(O, TEXT("z")) : 0.0;
        T.At = FVector(Num(O, TEXT("x")), Num(O, TEXT("y")), Floor + Num(O, TEXT("up")));
        T.Radius = Float(O, TEXT("r"), 30.f);
        // (Somebody stands: from their knees to their head. Over a counter they are further off than an arm.)
        if (Kind == TEXT("clerk")) { T.Half = 55.f; T.At.Z -= 25.0; T.Reach = 340.f; Clerk = Str(O, TEXT("who")); }
        Uses.Add(MoveTemp(T));
    }
    const TSharedPtr<FJsonObject> In = Obj(Asks, TEXT("basket"));
    Basket = static_cast<int32>(Num(In, TEXT("n"))); BasketTotal = Str(In, TEXT("total"));
    const TSharedPtr<FJsonObject> Sit = Obj(Asks, TEXT("sit"));
    SitNumber = static_cast<int32>(Num(Sit, TEXT("n")));
    if (SitNumber <= 0 && !bSitting) SatNumber = 0;   // (the city may have been started afresh, and counts from one again)
    if (SitNumber > 0)
    {
        SitId = Str(Sit, TEXT("id"));
        SitFeet = FVector(Num(Sit, TEXT("x")), Num(Sit, TEXT("y")), Num(Sit, TEXT("z")));
        SitYaw = Float(Sit, TEXT("yaw")); SitHigh = Float(Sit, TEXT("h"), 45.f); SitFront = Float(Sit, TEXT("front"), 20.f);
        SitKind = FName(*Str(Sit, TEXT("kind"))); bSitTable = Flag(Sit, TEXT("table"));
    }
}

bool UKerbsideChoices::TakesArrows(const UWorld* World)
{
    const UKerbsideChoices* C = In(World);
    return C && C->IsOpen();
}

bool UKerbsideChoices::IsItsOwn(const FKey& Key, bool bOnTheStreet, bool bChosen)
{
    if (!bOnTheStreet) return Key != EKeys::W && Key != EKeys::A && Key != EKeys::S && Key != EKeys::D;
    if (Key == EKeys::Enter) return bChosen;
    static const FKey Own[] = { EKeys::One, EKeys::Two, EKeys::Three, EKeys::Four, EKeys::Five, EKeys::Six, EKeys::Up, EKeys::Down, EKeys::Left, EKeys::Right, EKeys::LeftMouseButton, EKeys::Escape };
    for (const FKey& K : Own) if (K == Key) return true;
    return false;
}

bool UKerbsideChoices::Takes(const UWorld* World, const FKey& Key)
{
    const UKerbsideChoices* C = In(World);
    return C && C->IsOpen() && IsItsOwn(Key, C->bStreet, C->On != INDEX_NONE);
}

void UKerbsideChoices::PutAway(const UWorld* World)
{
    if (UKerbsideChoices* C = In(World); C && C->IsOpen() && C->bStreet) C->Leave();
}

void UKerbsideChoices::Choose(const FString& Id)
{
    const double Now = GetWorld()->GetRealTimeSeconds();
    if (!IsOpen() || !Lit.IsEmpty() || Now < GuardTill) return;
    if (Id == TEXT("leave")) { Leave(); return; }
    const FKerbsideAnswer* A = Answers.FindByPredicate([&Id](const FKerbsideAnswer& Q) { return Q.Id == Id; });
    AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    if (!A || !Play) return;
    if (!A->Off.IsEmpty()) return;   // (it says why under it)
    // Lit at once; the panel goes when the city has done it.
    Lit = Id; ChosenAt = Now;
    FKerbsideGapLog::Key(TEXT("a choice"));
    Play->Act(TEXT("choose"), FString::Printf(TEXT("\"n\":%d,\"id\":%s"), Number, *Quoted(Id)));
}

void UKerbsideChoices::Leave()
{
    if (!IsOpen()) return;
    bLeft = true; LeftAt = FadedAt = GetWorld()->GetRealTimeSeconds(); GoneAt = LeftAt - KerbsideAsking::GraceS;
    if (AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld())) Play->Act(TEXT("choose"), FString::Printf(TEXT("\"n\":%d,\"id\":\"leave\""), Number));
}

void UKerbsideChoices::GiveBackMouse()
{
    // (Not between one question and the next: the pointer would jump back to the middle each time.)
    if (IsOpen() || !bFreed || GetWorld()->GetRealTimeSeconds() - GoneAt < KerbsideAsking::GraceS) return;
    bFreed = false;
    const AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    if (AKerbsideHUD* Hud = AKerbsideHUD::Of(GetWorld()->GetFirstPlayerController()); Hud && Hud->IsMouseFree() && !(Play && Play->IsPhoneOut())) Hud->CaptureMouse();
}

void UKerbsideChoices::Keys()
{
    const APlayerController* PC = GetWorld()->GetFirstPlayerController();
    if (!PC || !IsOpen()) return;
    if (const UKerbsideMoves* Moves = UKerbsideMoves::In(GetWorld()); Moves && Moves->IsShot()) return;   // (not seen just now: not answered)
    static const FKey Numbers[6] = { EKeys::One, EKeys::Two, EKeys::Three, EKeys::Four, EKeys::Five, EKeys::Six };
    for (int32 I = 0; I < Answers.Num() && I < 6; ++I) if (PC->WasInputKeyJustPressed(Numbers[I])) { const FString Id = Answers[I].Id; Choose(Id); return; }
    TArray<bool> Can;
    for (const FKerbsideAnswer& A : Answers) Can.Add(A.Off.IsEmpty());
    if (PC->WasInputKeyJustPressed(EKeys::Down)) On = Next(Can, On, 1);
    if (PC->WasInputKeyJustPressed(EKeys::Up)) On = Next(Can, On, -1);
    // (With none chosen Enter is nothing: the second of two quick presses at a door does not break into it.)
    if (PC->WasInputKeyJustPressed(EKeys::Enter) && On != INDEX_NONE) { const FString Id = Answers.IsValidIndex(On) ? Answers[On].Id : FString(TEXT("leave")); Choose(Id); return; }
    // The mouse, while it looks round: a click on what the wheel has come to. (Held, it is the pointer: AKerbsideHUD::HoldPointer.)
    // (Walking is no answer: walked far enough off, the city puts it away, choices.mjs.)
    AKerbsideHUD* Hud = AKerbsideHUD::Of(PC);
    if (Hud && Hud->Tapped() && On != INDEX_NONE && GetWorld()->GetRealTimeSeconds() >= GuardTill) { const FString Id = Answers.IsValidIndex(On) ? Answers[On].Id : FString(TEXT("leave")); Choose(Id); }
}

bool UKerbsideChoices::Wheel(const UWorld* World, int32 By)
{
    UKerbsideChoices* C = In(World);
    if (!C || !C->IsOpen()) return false;
    TArray<bool> Can;
    for (const FKerbsideAnswer& A : C->Answers) Can.Add(A.Off.IsEmpty());
    C->On = Next(Can, C->On, By);
    return true;
}

float UKerbsideChoices::Top(const UWorld* World) { const UKerbsideChoices* C = In(World); return C && C->IsOpen() ? C->PanelTop : UE_BIG_NUMBER; }

void UKerbsideChoices::AskDoor(const FKerbsideDoor& Door)
{
    if (AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld()); Play && !IsOpen())
        Play->Act(TEXT("ask_door"), FString::Printf(TEXT("\"id\":%s,\"building\":%s,\"kind\":%s,\"state\":%s,\"ue\":{\"x\":%.1f,\"y\":%.1f}"),
            *Quoted(UKerbsideCrime::DoorId(Door)), *Quoted(Door.Building.ToString()), *Quoted(Door.Kind.ToString()), *Quoted(Door.State.ToString()), Door.At.X, Door.At.Y));
}

void UKerbsideChoices::AskCar(const FString& Id, const FVector& At)
{
    if (AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld()); Play && !IsOpen()) Play->Act(TEXT("ask_car"), FString::Printf(TEXT("\"id\":%s,\"ue\":{\"x\":%.1f,\"y\":%.1f}"), *Quoted(Id), At.X, At.Y));
}

// ---- what is pointed at --------------------------------------------------------------------------------

void UKerbsideChoices::Gather(AKerbsideWalker* Me)
{
    using namespace KerbsideAsking;
    Around.Reset();
    const FVector Here = Me->GetActorLocation();
    if (const UKerbsideDoorways* Doorways = GetWorld()->GetSubsystem<UKerbsideDoorways>())
    {
        bool bOpen = false, bLocked = false;
        if (const FKerbsideDoor* D = Doorways->NearestDoor(bOpen, bLocked))
        {
            FKerbsideTarget T;
            const bool bShop = D->Kind == FName(TEXT("shop"));
            T.Kind = Door; T.Name = D->IsGate() ? TEXT("Gate") : bShop ? TEXT("Shop door") : TEXT("Front door");
            T.Does = bOpen ? TEXT("Close it") : bLocked ? (bShop ? TEXT("Shut: see what you can do") : TEXT("See what you can do")) : D->IsGate() ? TEXT("Open it") : Doorways->IsIndoors() ? TEXT("Go out") : TEXT("Go in");
            T.At = D->At + FVector(0.0, 0.0, 110.0); T.Radius = FMath::Clamp(D->WidthCm * .5f, 45.f, 95.f); T.Half = 60.f; T.Reach = 320.f;
            if (bOpen || bLocked || D->Opens()) Around.Add(MoveTemp(T));
        }
    }
    AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    if (FKerbsideTarget T; !Me->IsSat() && Play && Play->CarNear(T)) { T.Kind = Car; Around.Add(MoveTemp(T)); }
    if (const UKerbsideBike* Bikes = GetWorld()->GetSubsystem<UKerbsideBike>()) if (FKerbsideTarget T; !Me->IsSat() && Bikes->BikeNear(T)) { T.Kind = Bike; Around.Add(MoveTemp(T)); }
    if (const TActorIterator<AKerbsideLiveCity> City(GetWorld()); City)
        for (const TPair<FString, FVector>& P : City->PeopleNear(Here, SpeakCm))
        {
            if (P.Key == Clerk) continue;
            FKerbsideTarget T;
            T.Kind = Person; T.Id = P.Key; T.Does = TEXT("Talk"); T.At = P.Value + FVector(0.0, 0.0, 105.0); T.Half = 65.f; T.Radius = 32.f; T.Reach = SpeakCm;
            Around.Add(MoveTemp(T));
        }
    if (const UKerbsideGlass* Glass = GetWorld()->GetSubsystem<UKerbsideGlass>())
        if (FKerbsideTarget T; Glass->LyingNear(Me, T.At)) { T.Kind = Loose; T.Radius = 45.f; T.Reach = 400.f; Around.Add(MoveTemp(T)); }
}

void UKerbsideChoices::FindBench(AKerbsideWalker* Me, const FVector& Eye, const FVector& Way)
{
    Bench = FKerbsideTarget();
    if (Me->IsSat()) return;
    static const FName Tag(TEXT("kerbside.archetype:furniture.bench"));
    FHitResult Hit;
    const FCollisionQueryParams Params(SCENE_QUERY_STAT(KerbsideBench), true, Me);
    if (!GetWorld()->LineTraceSingleByChannel(Hit, Eye, Eye + Way * 900.0, ECC_Visibility, Params) || !Hit.GetActor() || !Hit.GetActor()->ActorHasTag(Tag)) return;
    if (FVector::DistSquared(Hit.ImpactPoint, Me->GetActorLocation()) > FMath::Square(240.0)) return;
    UPrimitiveComponent* Body = Hit.GetComponent();
    if (!Body) return;
    // What of it lies under a net of points about the look: a seat, and the back over it. (Models know nothing of their seats.)
    const double Foot = Me->GetActorLocation().Z - Me->GetCapsuleComponent()->GetScaledCapsuleHalfHeight();
    TArray<FVector> Tops;
    for (int32 I = -6; I <= 6; ++I)
        for (int32 K = -6; K <= 6; ++K)
        {
            const FVector2D At = FVector2D(Hit.ImpactPoint) + FVector2D(I, K) * 10.0;
            if (FHitResult Top; Body->LineTraceComponent(Top, FVector(At, Foot + 130.0), FVector(At, Foot + 20.0), Params)) Tops.Emplace(At, Top.ImpactPoint.Z - Foot);
        }
    FVector2D Seat;
    if (!BenchSeat(Tops, FVector2D(Hit.ImpactPoint), FVector2D(Me->GetActorLocation()), Seat, BenchYaw)) return;
    BenchShape(Tops, BenchYaw, Seat, BenchHigh, BenchFront);
    BenchFeet = FVector(Seat, Foot);
    Bench.Kind = KerbsideAsking::Bench; Bench.Name = TEXT("Bench"); Bench.Does = TEXT("Sit down"); Bench.At = Hit.ImpactPoint;
}

bool UKerbsideChoices::Do(const FKerbsideTarget& What)
{
    using namespace KerbsideAsking;
    AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    if (!Play || !What.IsThere()) return false;
    PressedAt = GetWorld()->GetRealTimeSeconds();
    if (What.Kind == Good) { UKerbsideShopFloor* Shop = UKerbsideShopFloor::In(GetWorld()); return Shop && Shop->TakePointed(); }
    if (What.Kind == Use) Play->Act(TEXT("use"), FString::Printf(TEXT("\"id\":%s"), *Quoted(What.Id)));
    else if (What.Kind == Person) Play->Act(TEXT("ask_person"), FString::Printf(TEXT("\"id\":%s"), *Quoted(What.Id)));
    else if (What.Kind == KerbsideAsking::Bench) Play->Act(TEXT("sit_at"), FString::Printf(TEXT("\"name\":\"Bench\",\"h\":%.2f,\"ue\":{\"x\":%.1f,\"y\":%.1f}"), BenchHigh / 100.f, BenchFeet.X, BenchFeet.Y));
    else if (What.Kind == Car) return Play->Use(220.f);
    else if (What.Kind == Bike) { UKerbsideBike* Bikes = GetWorld()->GetSubsystem<UKerbsideBike>(); return Bikes && Bikes->Use(); }
    else if (What.Kind == Door) { UKerbsideDoorways* Doorways = GetWorld()->GetSubsystem<UKerbsideDoorways>(); return Doorways && Doorways->Use(); }
    else if (What.Kind == Loose) { UKerbsideGlass* Glass = GetWorld()->GetSubsystem<UKerbsideGlass>(); return Glass && Glass->PickUp(); }
    return true;
}

bool UKerbsideChoices::Press() { const FKerbsideTarget What = Aim; return !IsOpen() && Do(What); }
bool UKerbsideChoices::UseAimed() { const FKerbsideTarget What = Aim; return (What.Kind == KerbsideAsking::Use || What.Kind == KerbsideAsking::Bench) && Do(What); }

bool UKerbsideChoices::UseNearest()
{
    const APlayerController* PC = GetWorld()->GetFirstPlayerController();
    const APawn* Me = PC ? PC->GetPawn() : nullptr;
    AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    if (!Me || !Play) return false;
    const FKerbsideTarget* Best = nullptr;
    double Near = 0.0;
    for (const FKerbsideTarget& T : Uses)
    {
        const bool bServes = T.Id == TEXT("clerk") || T.Id == TEXT("till") || T.Id == TEXT("drawer") || T.Id == TEXT("meal");
        const double D = bServes ? 0.0 : FVector::Dist2D(T.At, Me->GetActorLocation());
        if ((bServes || D < 140.0) && (!Best || D < Near)) { Best = &T; Near = D; }
    }
    // (Nothing of a place's: somebody you face, if there is one. The city knows.)
    if (!Best) { Play->Act(TEXT("ask_person")); return true; }
    const FKerbsideTarget What = *Best;
    return Do(What);
}

void UKerbsideChoices::SitOrStand(AKerbsideWalker* Me)
{
    AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    if (!Play) return;
    // Up, by a move key: the city is told (it stops your rest, and gives you your food to go).
    if (bSitting && !Me->IsSat()) {
        bSitting = false;
        // (Not sat down after all: why is the city's to say.)
        const FString Why = Me->Seats().TakeWhy();
        Play->Act(TEXT("stand"), Why.IsEmpty() ? FString() : FString::Printf(TEXT("\"why\":%s"), *Quoted(Why)));
    }
    if (SitNumber > 0 && SitNumber != SatNumber)
    {
        SatNumber = SitNumber; bSitting = true;
        const bool bBench = SitId == TEXT("bench");
        static const FName BenchKind(TEXT("bench"));
        FKerbsideSeatPlace Where;
        Where.At = bBench ? BenchFeet : SitFeet; Where.Yaw = bBench ? BenchYaw : SitYaw;
        Where.HighCm = bBench ? BenchHigh : SitHigh; Where.FrontCm = bBench ? BenchFront : SitFront;
        Where.Kind = bBench ? BenchKind : SitKind; Where.bTable = !bBench && bSitTable; Where.bMust = SitId == TEXT("court");
        Me->SitOnSeat(Where);
    }
    else if (SitNumber <= 0 && bSitting && SatNumber > 0) { bSitting = false; Me->StandUp(); }
}

void UKerbsideChoices::Tick(float Dt)
{
    Super::Tick(Dt);
    if (!GetWorld()->IsGameWorld()) return;
    using namespace KerbsideAsking;
    APlayerController* PC = GetWorld()->GetFirstPlayerController();
    AKerbsideWalker* Me = PC ? Cast<AKerbsideWalker>(PC->GetPawn()) : nullptr;
    AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    AKerbsideHUD* Hud = AKerbsideHUD::Of(PC);
    Keys();
    GiveBackMouse();
    Aim = FKerbsideTarget(); bDot = false;
    if (!Me || !Play || !Hud) return;
    LookAway(PC, Me, Dt);
    SitOrStand(Me);
    const UKerbsideDoorways* Doorways = GetWorld()->GetSubsystem<UKerbsideDoorways>();
    const bool bIn = Doorways && Doorways->IsIndoors();
    // In at a home's door: the city looks up where its chairs are.
    if ((SinceHome += Dt) > .5f)
    {
        SinceHome = 0.f;
        const FVector Feet = Me->GetActorLocation() - FVector(0.0, 0.0, Me->GetCapsuleComponent()->GetScaledCapsuleHalfHeight());
        FKerbsideDoor D;
        const double Now = GetWorld()->GetRealTimeSeconds();
        if (const double* Told = bIn && Doorways->HomeRound(Feet, D) ? HomesTold.Find(D.Building.ToString()) : nullptr; !D.Building.IsNone() && (!Told || Now - *Told > 60.0))
        {
            HomesTold.Add(D.Building.ToString(), Now);
            Play->Act(TEXT("home_in"), FString::Printf(TEXT("\"id\":%s,\"doorUe\":{\"x\":%.1f,\"y\":%.1f,\"z\":%.1f,\"nx\":%.5f,\"ny\":%.5f}"), *Quoted(D.Building.ToString()), D.At.X, D.At.Y, D.FloorZ, D.Into.X, D.Into.Y));
        }
    }
    const UKerbsideArms* Arms = GetWorld()->GetSubsystem<UKerbsideArms>();
    const UKerbsideCrime* Crime = GetWorld()->GetSubsystem<UKerbsideCrime>();
    const UKerbsideGlass* Glass = GetWorld()->GetSubsystem<UKerbsideGlass>();
    const AKerbsideHoops* Hoops = AKerbsideHoops::In(GetWorld());
    // (The button is the trigger's, the ball's or the job's just now.)
    if (IsOpen() || Play->IsHeld() || Play->IsPhoneOut() || Play->IsInCourt() || Me->IsFlying() || (Arms && Arms->IsAiming()) || (Crime && Crime->IsBusy()) || (Glass && Glass->IsClimbing()) || UKerbsideClimb::IsUp(GetWorld()) || UKerbsideBike::IsRiding(GetWorld())
        || (Hoops && Hoops->IsPlaying()) || UKerbsideWork::UnderWay(GetWorld())) return;
    FVector Eye, Way; FRotator Seen;
    PC->GetPlayerViewPoint(Eye, Seen);
    Way = Seen.Vector();
    if (Hud->IsMouseFree()) Hud->Ray(Eye, Way);
    const FVector Middle = Me->GetActorLocation() + FVector(0.0, 0.0, 20.0);
    // (Seen from behind, the look starts at you: a chair between the view and your back is not what you point at.)
    Eye += Way * FMath::Max(0.0, ((Middle - Eye) | Way) - 30.0);
    if ((SinceGather += Dt) > .12f) { SinceGather = 0.f; Gather(Me); FindBench(Me, Eye, Way); }
    double Far = 0.0, Other = 0.0;
    int32 I = Aimed(Uses, Eye, Way, Middle, Far);
    if (I != INDEX_NONE) Aim = Uses[I];
    if (I = Aimed(Around, Eye, Way, Middle, Other); I != INDEX_NONE && Other < Far) { Aim = Around[I]; Far = Other; }
    if (Bench.IsThere() && FVector::Dist(Eye, Bench.At) < Far) Aim = Bench;
    // What is on a shelf is small and in front: it goes before a door or a clerk past it.
    if (const UKerbsideShopFloor* Shop = UKerbsideShopFloor::In(GetWorld()); Shop && Shop->IsPointing()) { Aim = FKerbsideTarget(); Aim.Kind = Good; Aim.Does = TEXT("Take it"); }
    bDot = bIn || Aim.IsThere();
    // (What lies loose is picked up by its own: UKerbsideGlass.)
    Face(Me, Dt);
    if (Aim.IsThere() && Aim.Kind != Loose && Hud->Tapped())
        if (const UKerbsideMoves* Moves = UKerbsideMoves::In(GetWorld()); !Moves || !Moves->IsShot()) Press();
}

void UKerbsideChoices::Face(const AKerbsideWalker* Me, float Dt)
{
    using namespace KerbsideAsking;
    AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    const AKerbsideHUD* Hud = AKerbsideHUD::Of(GetWorld()->GetFirstPlayerController());
    const double Now = GetWorld()->GetRealTimeSeconds();
    const FString Who = Aim.Kind == Person ? Aim.Id : FString();
    if (!Faced.IsEmpty() && Who != Faced) { if ((Elsewhere += Dt) > AwayS) Faced.Reset(); } else Elsewhere = 0.0;
    const bool bClose = !Who.IsEmpty() && Who != Faced && !Me->IsSat() && Hud && !Hud->IsMouseFree() && !Play->IsTalk() && Me->GetVelocity().Size2D() < FaceSlow
        && FVector::Dist2D(Aim.At, Me->GetActorLocation()) < FaceCm;
    FacedFor = bClose && Who == Facing ? FacedFor + Dt : 0.0;
    Facing = bClose ? Who : FString();
    if (FacedFor < FaceS) return;
    // (Once for each time you come to face them. The city shows nothing for somebody who has nothing to say: ``auto``.)
    Faced = Who; FacedFor = 0.0; AskedAt = Now;
    Play->Act(TEXT("ask_person"), FString::Printf(TEXT("\"id\":%s,\"auto\":true"), *Quoted(Who)));
}

void UKerbsideChoices::LookAway(const APlayerController* PC, const AKerbsideWalker* Me, float Dt)
{
    using namespace KerbsideAsking;
    if (!IsOpen() || !bStreet || Faced.IsEmpty()) { AwayFor = 0.0; return; }
    const AKerbsideHUD* Hud = AKerbsideHUD::Of(PC);
    FVector At = FVector::ZeroVector;
    bool bThere = false;
    if (const TActorIterator<AKerbsideLiveCity> City(GetWorld()); City) for (const TPair<FString, FVector>& P : City->PeopleNear(Me->GetActorLocation(), SpeakCm * 1.4f)) if (P.Key == Faced) { At = P.Value; bThere = true; }
    const FVector2D To = FVector2D(At - Me->GetActorLocation()).GetSafeNormal(), Look = FVector2D(PC->GetControlRotation().Vector()).GetSafeNormal();
    const bool bFacing = bThere && ((To | Look) > .5 || (Hud && Hud->IsMouseFree()));
    AwayFor = bFacing ? 0.0 : AwayFor + Dt;
    if (AwayFor > AwayS) Leave();
}

// ---- drawn ----------------------------------------------------------------------------------------------

void UKerbsideChoices::DrawOn(AKerbsideHUD* Hud, UCanvas* Canvas)
{
    if (!Hud || !Canvas || !GEngine) return;
    using namespace KerbsideAsking;
    const float U = FMath::Clamp(Canvas->ClipY / 900.f, .8f, 2.f);
    if (Basket > 0)
    {
        // What you carry and have not paid for: one line under the clock.
        const FString Text = FString::Printf(TEXT("Basket: %d %s   %s"), Basket, Basket == 1 ? TEXT("thing") : TEXT("things"), *BasketTotal), How = TEXT("Pay at the till");
        const float W = FMath::Max(Wide(Text, 19.f * U, true), Wide(How, 15.f * U)), X = Canvas->ClipX - W - 50.f, Y = 74.f;
        Box(Canvas, FBox2D(FVector2D(X - 14.f, Y), FVector2D(X + W + 14.f, Y + 56.f * U)), FLinearColor(0.f, 0.f, 0.f, .55f));
        Say(Canvas, Text, X, Y + 6.f * U, 19.f * U, FLinearColor::White, true);
        Say(Canvas, How, X, Y + 31.f * U, 15.f * U, Gold);
    }
    if (IsOpen() || GetWorld()->GetRealTimeSeconds() - FadedAt < FadeS) DrawAsk(Hud, Canvas);
    if (!IsOpen() || Hud->IsHeldOut()) DrawDot(Hud, Canvas);
}

float UKerbsideChoices::DrawLines(AKerbsideHUD* Hud, UCanvas* Canvas, const TArray<FString>& Heads, const TArray<FKerbsideAskLine>& Rows, float Alpha)
{
    using namespace KerbsideAsking;
    // (The owner, 1 January 2027: "black text on white background, free lines of text, no borders or descriptors, just the action
    // name and before it in a light red and slightly bigger font the associated number".) Each line its own strip of white, no wider than its words.
    const float Left = AKerbsidePlay::FootLeft(Hud->GetWorld()), Foot = FootUnits;
    float U = FMath::Clamp(Canvas->ClipY / 900.f, .85f, 2.f);
    struct FStrip { FString Key, Word, Small; const FKerbsideAskLine* Row; float Size, High, Wide; bool bHead; };
    TArray<FStrip> Strips;
    float Room = 0.f, High = 0.f;
    for (int32 Try = 0; Try < 2; ++Try)
    {
        const float Most = FMath::Min(MostUnits * U, Canvas->ClipX - Left - 24.f);
        Strips.Reset(); Room = High = 0.f;
        for (int32 I = 0; I < Heads.Num(); ++I) for (const FString& L : Fit(Heads[I], (I ? 18.f : 22.f) * U, Most, I == 0)) Strips.Add({ FString(), L, FString(), nullptr, I ? 18.f : 22.f, I ? 27.f : 32.f, 0.f, I == 0 });
        for (const FKerbsideAskLine& R : Rows)
        {
            FStrip S{ R.Key + TEXT(":"), R.Word, R.Small, &R, 22.f, 34.f, 0.f, false };
            const float Words = Wide(S.Key, 26.f * U, true) + 8.f * U + Wide(S.Word, 22.f * U);
            const bool bUnder = !S.Small.IsEmpty() && Words + 16.f * U + Wide(S.Small, 16.f * U) > Most;
            TArray<FString> Under; if (bUnder) { Under = Fit(S.Small, 16.f * U, Most); S.Small.Reset(); }
            Strips.Add(S);
            for (const FString& L : Under) Strips.Add({ FString(), L, FString(), nullptr, 16.f, 25.f, 0.f, false });
        }
        for (FStrip& S : Strips)
        {
            S.Wide = Wide(S.Word, S.Size * U, S.bHead) + (S.Key.IsEmpty() ? 0.f : Wide(S.Key, 26.f * U, true) + 8.f * U) + (S.Small.IsEmpty() ? 0.f : 16.f * U + Wide(S.Small, 16.f * U)) + 18.f * U;
            Room = FMath::Max(Room, S.Wide); High += (S.High + 3.f) * U;
        }
        if (High <= Canvas->ClipY - 2.f * Foot * U) break;
        U *= (Canvas->ClipY - 2.f * Foot * U) / High;
    }
    TArray<float> Tall; for (const FStrip& S : Strips) Tall.Add((S.High + 3.f) * U);
    FBox2D Panel;
    const TArray<FBox2D> Places = Layout(FVector2D(Canvas->ClipX, Canvas->ClipY), Room, 0.f, Tall, Left, Foot * U, Panel);
    const float X = Panel.Min.X;
    for (int32 I = 0; I < Strips.Num(); ++I)
    {
        const FStrip& S = Strips[I];
        const float Y = Places[I].Min.Y;
        const FBox2D At(FVector2D(X, Y), FVector2D(X + S.Wide, Y + S.High * U));
        const bool bCan = !S.Row || S.Row->bCan, bHot = S.Row && bCan && (S.Row->bLit || Hud->Over(At));
        if (S.Row && !S.Row->Act.IsEmpty() && Alpha > .5f) Hud->AddButton(At, S.Row->Act, S.Row->Id);
        Box(Canvas, At, bHot ? FLinearColor(1.f, .76f, .72f, .97f * Alpha) : FLinearColor(1.f, 1.f, 1.f, (bCan ? .93f : .7f) * Alpha));
        float In = X + 9.f * U;
        if (!S.Key.IsEmpty()) { Say(Canvas, S.Key, In, Y + 1.f * U, 26.f * U, bCan ? FLinearColor(.88f, .12f, .11f, Alpha) : FLinearColor(.4f, .4f, .4f, Alpha), true); In += Wide(S.Key, 26.f * U, true) + 8.f * U; }
        Say(Canvas, S.Word, In, Y + (S.High - S.Size * 1.28f) * .5f * U, S.Size * U, bCan ? FLinearColor(0.f, 0.f, 0.f, Alpha) : FLinearColor(.25f, .25f, .25f, Alpha), S.bHead);
        if (!S.Small.IsEmpty()) Say(Canvas, S.Small, In + Wide(S.Word, S.Size * U, S.bHead) + 16.f * U, Y + 8.f * U, 16.f * U, FLinearColor(.12f, .12f, .12f, Alpha));
    }
    return Panel.Min.Y;
}

void UKerbsideChoices::DrawAsk(AKerbsideHUD* Hud, UCanvas* Canvas)
{
    using namespace KerbsideAsking;
    // At the foot of the screen, in the middle, as wide as its longest words and no wider, nothing of the street darkened. What you could
    // say to somebody is only that, and comes and goes softly; what is asked elsewhere says what it is about and the way out of it.
    const double Now = GetWorld()->GetRealTimeSeconds();
    const bool bOpen = IsOpen();
    const float Alpha = bOpen ? FMath::Clamp(static_cast<float>((Now - OpenedAt) / FadeS), 0.f, 1.f) : 1.f - FMath::Clamp(static_cast<float>((Now - FadedAt) / FadeS), 0.f, 1.f);
    if (Alpha <= 0.f) return;
    TArray<FString> Heads;
    if (!bStreet) { Heads.Add(Title); Heads.Append(Lines); }
    TArray<FKerbsideAskLine> Rows;
    for (int32 I = 0; I < Answers.Num(); ++I)
    {
        const FKerbsideAnswer& A = Answers[I];
        if (bStreet && !A.Off.IsEmpty()) continue;   // (its number stays its own)
        Rows.Add({ FString::FromInt(I + 1), A.Word, bStreet ? FString() : A.Off.IsEmpty() ? A.Sub : A.Off, bOpen ? TEXT("choose") : TEXT(""), A.Id, A.Off.IsEmpty(), Lit == A.Id || (Lit.IsEmpty() && On == I) });
    }
    if (!bStreet) Rows.Add({ TEXT("Esc"), WayOut, FString(), bOpen ? TEXT("choose") : TEXT(""), TEXT("leave"), true, On == Answers.Num() });
    const float Top = DrawLines(Hud, Canvas, Heads, Rows, Alpha);
    if (bOpen) PanelTop = Top;
}

void UKerbsideChoices::DrawDot(AKerbsideHUD* Hud, UCanvas* Canvas)
{
    using namespace KerbsideAsking;
    if (!bDot) return;
    const float U = FMath::Clamp(Canvas->ClipY / 900.f, .8f, 2.f);
    const FVector2D C = Hud->IsMouseFree() ? Hud->PointerAt() + FVector2D(0.0, 14.0 * U) : FVector2D(Canvas->ClipX, Canvas->ClipY) * .5;
    // White in the middle of black: seen on a white wall and in a dark room.
    if (!Hud->IsMouseFree())
    {
        if (Aim.IsThere())
        {
            const float R = (GetWorld()->GetRealTimeSeconds() - PressedAt < .15 ? 7.f : 11.f) * U;
            Ring(Canvas, C, R, 4.5f * U, FLinearColor(0.f, 0.f, 0.f, .7f)); Ring(Canvas, C, R, 2.f * U, Gold);
        }
        Disc(Canvas, C, 4.f * U, FLinearColor(0.f, 0.f, 0.f, .75f)); Disc(Canvas, C, 2.4f * U, FLinearColor::White);
    }
    if (Hud->IsMouseFree()) if (const AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld()); Play && Play->IsOnMap(Hud->PointerAt())) return;   // (the map's, not the street behind it)
    if (!Aim.IsThere() || Aim.Kind == Loose) return;   // (what lies about says it itself: UKerbsideGlass)
    // (Somebody close in front of you: what you could say comes up by itself.)
    if (const APawn* Me = Hud->GetOwningPawn(); Aim.Kind == Person && !Hud->IsMouseFree() && Aim.Id != Faced && Me && FVector::Dist2D(Aim.At, Me->GetActorLocation()) < FaceCm) return;
    const FString Does = (Hud->IsHeldOut() ? TEXT("Let go: ") : TEXT("Click: ")) + Aim.Does;
    const float A = Aim.Name.IsEmpty() ? 0.f : Wide(Aim.Name, 18.f * U, true), B = Wide(Does, 17.f * U), W = FMath::Max(A, B), Y = C.Y + 22.f * U, High = (Aim.Name.IsEmpty() ? 32.f : 56.f) * U;
    Box(Canvas, FBox2D(FVector2D(C.X - W * .5f - 12.f * U, Y), FVector2D(C.X + W * .5f + 12.f * U, Y + High)), FLinearColor(0.f, 0.f, 0.f, .6f));
    if (!Aim.Name.IsEmpty()) Say(Canvas, Aim.Name, C.X - A * .5f, Y + 5.f * U, 18.f * U, FLinearColor::White, true);
    Say(Canvas, Does, C.X - B * .5f, Y + (Aim.Name.IsEmpty() ? 5.f : 29.f) * U, 17.f * U, Gold);
}
