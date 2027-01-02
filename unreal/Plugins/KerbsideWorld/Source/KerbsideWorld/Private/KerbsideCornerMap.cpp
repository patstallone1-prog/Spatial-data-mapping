#include "KerbsideCornerMap.h"

#include "Engine/Canvas.h"
#include "Engine/World.h"
#include "GameFramework/Pawn.h"
#include "GameFramework/PlayerController.h"
#include "GlobalRenderResources.h"
#include "InputCoreTypes.h"
#include "KerbsideJson.h"
#include "KerbsideLiveCity.h"
#include "KerbsidePen.h"
#include "KerbsidePlay.h"
#include "KerbsideWorldActors.h"
#include "Misc/ConfigCacheIni.h"

using namespace KerbsideJson;
using KerbsidePen::FPen;
using KerbsidePen::Hex;

/** Where it lies: the pen's units from the panel's upper left corner. */
struct FKerbsideCornerPlace { const FPen& P; FVector2D Mid, Half; };

namespace
{
    //: How far the panel stands from the screen's edges, how thick its rim is, and how high the bars' row under the map (units).
    constexpr float Edge = 20.f, Rim = 4.f, BarsHigh = 30.f, LineHigh = 26.f;
    //: A place is held so far inside the map's edge, and two are never nearer each other (units).
    constexpr double PinIn = 19.0, PinGap = 27.0;
    //: The corner to pull by.
    constexpr float GripWide = 26.f;
    const uint32 Ground = 0x171c23, SmallStreet = 0x525c69, MainStreet = 0xa9b2bd, WayBlue = 0x3d8bff;
    //: Its size, kept for the next time (Saved/Config).
    const TCHAR* Section = TEXT("Kerbside.CornerMap");
}

#if !UE_BUILD_SHIPPING
// "Kerbside.MapSize 2": the map pulled so large, for pictures (0: as it was pulled); not kept.
static TAutoConsoleVariable<float> PicturedSize(TEXT("Kerbside.MapSize"), 0.f, TEXT("The corner map pulled so large, 1 to 2 (pictures only)"));
#endif

FKerbsideCornerMap::FKerbsideCornerMap(AKerbsidePlay& In) : Play(In)
{
    float Kept = 1.f;
    if (GConfig && GConfig->GetFloat(Section, TEXT("Size"), Kept, GGameUserSettingsIni)) Size = FMath::Clamp(Kept, 1.f, Grows);
}

float FKerbsideCornerMap::SizeFor(const FVector2D& Corner, const FVector2D& Standard, float Largest)
{
    return FMath::Clamp(static_cast<float>(FVector2D::DotProduct(Corner, Standard) / FMath::Max(1.0, Standard.SizeSquared())), 1.f, FMath::Max(1.f, Largest));
}

float FKerbsideCornerMap::LargestOn(const FVector2D& Screen, float U)
{
    const double Wide = (Screen.X * .47 - (Edge + 2.f * Rim) * U) / (WideUnits * U), High = (Screen.Y * .72 - (Edge + BarsHigh + 2.f * Rim) * U) / (HighUnits * U);
    return FMath::Clamp(static_cast<float>(FMath::Min(Wide, High)), 1.f, Grows);
}

// ---- what the city says ---------------------------------------------------------------------------

void FKerbsideCornerMap::Read(const TSharedPtr<FJsonObject>& Told)
{
    bThere = Told.IsValid();
    const double Now = Play.GetWorld()->GetRealTimeSeconds();
    ReadPolice(Told, Now);
    if (!bThere) return;
    HalfCm = FMath::Max(2000.f, Float(Told, TEXT("half"), HalfCm));
    ToldN = static_cast<int32>(Num(Told, TEXT("n"))); From = static_cast<int32>(Num(Told, TEXT("from")));
    // (Just clicked: what is chosen is what you clicked, not what a snapshot from before it says.)
    if (bClicked && Now - ClickedAt > 2.0) bClicked = false;
    if (bClicked || Now - AnsweredAt < .25) return;
    ToldR = static_cast<int32>(Num(Told, TEXT("r")));
    Lock = Str(Told, TEXT("lock")); Left = Str(Told, TEXT("left")); LockName.Reset();
    Marks.Reset();
    for (const auto& O : Objects(Told, TEXT("marks")))
    {
        FKerbsideMapPin Pin{ FVector2D(Num(O, TEXT("x")), Num(O, TEXT("y"))), Str(O, TEXT("name")), Str(O, TEXT("id")), Str(O, TEXT("icon")), FLinearColor::Gray, Flag(O, TEXT("on")) };
        Paint(Str(O, TEXT("tint")), Pin.Tint);
        if (Pin.bOn) LockName = Pin.Name;
        Marks.Add(MoveTemp(Pin));
    }
}

void FKerbsideCornerMap::ReadPolice(const TSharedPtr<FJsonObject>& Told, double Now)
{
    // (As long as one snapshot is after the other: there when the next one comes.)
    if (ToldAt > 0.0 && Now > ToldAt) Every = FMath::Clamp(FMath::Lerp(Every, Now - ToldAt, .2), .08, .8);
    ToldAt = Now;
    TMap<FString, FCop> Is;
    for (const auto& O : Objects(Told, TEXT("cops")))
    {
        const FString Id = Str(O, TEXT("id")); const FVector2D To(Num(O, TEXT("x")), Num(O, TEXT("y")));
        const FCop* Was = Cops.Find(Id);
        FVector2D Begin = Was ? Was->Now(Now, Every) : To;
        // (So far in one snapshot is no driving: it is there now.)
        if (FVector2D::Distance(Begin, To) > 6000.0) Begin = To;
        Is.Add(Id, { Begin, To, Now, Flag(O, TEXT("car")) });
    }
    Cops = MoveTemp(Is);
    const TSharedPtr<FJsonObject> Area = Told.IsValid() ? Obj(Told, TEXT("search")) : nullptr;
    const bool bWas = Search.bOn && Search.Seen > .05f;
    Search.bOn = Area.IsValid();
    if (!Search.bOn) return;
    Search.To = FVector2D(Num(Area, TEXT("x")), Num(Area, TEXT("y"))); Search.ToR = Num(Area, TEXT("r"));
    if (!bWas) { Search.At = Search.To; Search.R = Search.ToR; }
}

void FKerbsideCornerMap::DrawSearch(UCanvas* Canvas, const FKerbsideCornerPlace& At, const KerbsideMapPicture::FView& View)
{
    const float Dt = Play.GetWorld()->GetDeltaSeconds();
    Search.Seen = FMath::FInterpConstantTo(Search.Seen, Search.bOn ? 1.f : 0.f, Dt, 2.5f);
    if (Search.Seen <= 0.f || !GWhiteTexture) return;
    Search.At = FMath::Vector2DInterpTo(Search.At, Search.To, Dt, 4.f); Search.R = FMath::FInterpTo(Search.R, Search.ToR, static_cast<double>(Dt), 4.0);
    const FBox2D Map = View.Box();
    const TArray<FVector2D> Ring = KerbsideMapPicture::Round(View.Put(Search.At), Search.R * View.Scale, Map);
    if (Ring.Num() < 3) return;
    const FPen& P = At.P;
    const FLinearColor Shade = Hex(0x3f6dff, .24f * Search.Seen), Line = Hex(0x8fb0ff, .85f * Search.Seen);
    TArray<FCanvasUVTri> Tris;
    for (int32 I = 1; I + 1 < Ring.Num(); ++I)
    {
        FCanvasUVTri T; T.V0_Pos = P.At + Ring[0] * P.U; T.V1_Pos = P.At + Ring[I] * P.U; T.V2_Pos = P.At + Ring[I + 1] * P.U;
        T.V0_Color = T.V1_Color = T.V2_Color = Shade; Tris.Add(T);
    }
    FCanvasTriangleItem Item(FCanvasUVTri(), GWhiteTexture); Item.TriangleList = MoveTemp(Tris); Item.BlendMode = SE_BLEND_Translucent; Canvas->DrawItem(Item);
    // Its own line, not the map's edge where it goes on past that.
    const auto OnRim = [&](const FVector2D& A, const FVector2D& B) { return (FMath::Abs(A.X - B.X) < .01 && (FMath::Abs(A.X - Map.Min.X) < .01 || FMath::Abs(A.X - Map.Max.X) < .01)) || (FMath::Abs(A.Y - B.Y) < .01 && (FMath::Abs(A.Y - Map.Min.Y) < .01 || FMath::Abs(A.Y - Map.Max.Y) < .01)); };
    for (int32 I = 0; I < Ring.Num(); ++I) if (const FVector2D &A = Ring[I], &B = Ring[(I + 1) % Ring.Num()]; !OnRim(A, B)) P.Line(A.X, A.Y, B.X, B.Y, 1.8f, Line);
}

void FKerbsideCornerMap::DrawCops(const FKerbsideCornerPlace& At, const KerbsideMapPicture::FView& View, UCanvas* Canvas)
{
    if (!Cops.Num()) return;
    const double Now = Play.GetWorld()->GetRealTimeSeconds();
    const FPen& P = At.P;
    const FLinearColor Blue = Hex(0x2f6bff), Red = Hex(0xff3b30);
    int32 Nth = 0;
    for (const TPair<FString, FCop>& One : Cops)
    {
        // Two lamps in turn, twice a second, as on the roof of a patrol car; each car in its own time.
        const double Turn = FMath::Frac(Now * 1.9 + (Nth++) * .37);
        const bool bBlue = Turn < .5; const float Glow = 1.f - FMath::Abs(static_cast<float>(FMath::Frac(Turn * 2.0)) * 2.f - 1.f);
        const FVector2D Where = One.Value.Now(Now, Every);
        FVector2D Off = (Where - View.Me) * View.Scale;
        const bool bOff = KerbsideMapPicture::Hold(Off, FVector2D(View.Half.X - 9.0, Off.Y > 0.0 ? View.Half.Y - 9.0 - LineHigh : View.Half.Y - 9.0));
        const FVector2D S = View.Mid + Off;
        const FLinearColor Colour = bBlue ? Blue : Red;
        const float Big = One.Value.bCar ? 6.6f : 5.6f;
        P.Disc(S.X, S.Y, Big + 2.f + 5.5f * Glow, Colour.CopyWithNewOpacity(.38f));
        P.Disc(S.X, S.Y, Big + 1.8f, FLinearColor::White);
        P.Disc(S.X, S.Y, Big, Colour);
        if (bOff && GWhiteTexture)
        {
            // Off the map: a point on its rim, the way they are.
            const FVector2D To = (Where - View.Me).GetSafeNormal(), Side(-To.Y, To.X), C = P.At + S * P.U;
            FCanvasTriangleItem Item(C + To * (Big + 8.0) * P.U, C + (To * (Big + 1.0) + Side * 5.5) * P.U, C + (To * (Big + 1.0) - Side * 5.5) * P.U, GWhiteTexture);
            Item.SetColor(FLinearColor::White); Item.BlendMode = SE_BLEND_Translucent; Canvas->DrawItem(Item);
        }
    }
}

void FKerbsideCornerMap::Ask(const FString& Press)
{
    if (!Play.City) return;
    bAsking = true; AskedAt = Play.GetWorld()->GetRealTimeSeconds(); SizeAsked = Size;
    TWeakObjectPtr<AKerbsidePlay> Self(&Play);
    const bool bPress = !Press.IsEmpty();
    Play.City->Ask(FString::Printf(TEXT("{\"act\":\"map\",\"have\":%d,\"size\":%.2f%s}"), N, Size, bPress ? *(TEXT(",\"press\":") + Quoted(Press)) : TEXT("")), [Self, bPress](const TSharedPtr<FJsonObject>& Told)
    {
        AKerbsidePlay* Owner = Self.Get();
        FKerbsideCornerMap* Map = Owner ? Owner->Corner.Get() : nullptr;
        if (!Map) return;
        Map->bAsking = false;
        if (bPress) { Map->bClicked = false; Map->AnsweredAt = Owner->GetWorld()->GetRealTimeSeconds(); }
        Map->Take(Obj(Told, TEXT("map")));
    });
}

void FKerbsideCornerMap::Take(const TSharedPtr<FJsonObject>& Told)
{
    if (!Told.IsValid()) return;
    // (Whole numbers, tenths of a metre: ten of them a metre, and so ten centimetres each.)
    N = static_cast<int32>(Num(Told, TEXT("n"))); R = ToldR = static_cast<int32>(Num(Told, TEXT("r")));
    if (Told->HasField(TEXT("lines")))
    {
        const FVector2D Middle(Num(Told, TEXT("x")), Num(Told, TEXT("y")));
        const TArray<TSharedPtr<FJsonValue>>& L = *Arr(Told, TEXT("lines"));
        Lines.Reset(L.Num() / 5);
        for (int32 I = 0; I + 4 < L.Num(); I += 5) Lines.Add({ Middle + FVector2D(L[I]->AsNumber(), L[I + 1]->AsNumber()) * 10.0, Middle + FVector2D(L[I + 2]->AsNumber(), L[I + 3]->AsNumber()) * 10.0, L[I + 4]->AsNumber() > .5 });
    }
    const TArray<TSharedPtr<FJsonValue>>& W = *Arr(Told, TEXT("route"));
    Way.Reset(W.Num() / 2);
    for (int32 I = 0; I + 1 < W.Num(); I += 2) Way.Add(FVector2D(W[I]->AsNumber(), W[I + 1]->AsNumber()) * 10.0);
    From = 0; Laid = FLaid();
}

// ---- the mouse on it -------------------------------------------------------------------------------

void FKerbsideCornerMap::Pressed(AKerbsideHUD* Hud, const FString& Id)
{
    if (Id == TEXT("pull"))
    {
        // (Held where it was taken, not with the pointer jumped to its very corner.)
        bPulling = true; Grip = Hud->PointerAt() - (Foot + FVector2D(Standard.X, -Standard.Y) * Pulled);
        return;
    }
    // Seen at once; the way comes with the city's answer.
    Lock = Lock == Id ? FString() : Id; LockName.Reset(); Left.Reset(); Way.Reset(); Laid = FLaid();
    for (FKerbsideMapPin& Pin : Marks) { Pin.bOn = Pin.Id == Lock; if (Pin.bOn) LockName = Pin.Name; }
    bClicked = true; ClickedAt = Play.GetWorld()->GetRealTimeSeconds();
    Ask(Id);
}

void FKerbsideCornerMap::Pull(AKerbsideHUD* Hud, float Largest)
{
    const APlayerController* PC = Hud->GetOwningPlayerController();
    if (PC && Hud->IsMouseFree() && PC->IsInputKeyDown(EKeys::LeftMouseButton))
    {
        const FVector2D Corner = Hud->PointerAt() - Grip - Foot;
        Size = SizeFor(FVector2D(Corner.X, -Corner.Y), Standard, Largest);
        return;
    }
    bPulling = false;
    if (GConfig) { GConfig->SetFloat(Section, TEXT("Size"), Size, GGameUserSettingsIni); GConfig->Flush(false, GGameUserSettingsIni); }
}

// ---- the picture -----------------------------------------------------------------------------------

void FKerbsideCornerMap::DrawOn(AKerbsideHUD* Hud, UCanvas* Canvas, bool bMap, float Largest, float Health, float Stamina, float Energy, bool bSpent, bool bLow)
{
    const UWorld* World = Play.GetWorld();
    const APlayerController* PC = World->GetFirstPlayerController();
    const APawn* Pawn = PC ? PC->GetPawn() : nullptr;
    const float U = FMath::Clamp(Canvas->ClipY / 900.f, .8f, 2.4f);
    const int32 Bars = (Health >= 0.f) + (Stamina >= 0.f) + (Energy >= 0.f); const bool bBars = Bars > 0;
    bShown = bMap && bThere && Pawn;
    if (!bShown) bPulling = false;
    Reach = FVector2D::ZeroVector;
    if (!bShown && !bBars) return;

    Largest = FMath::Min(Largest, LargestOn(FVector2D(Canvas->ClipX, Canvas->ClipY), U));
    Standard = FVector2D(WideUnits, HighUnits) * U;
    if (bShown && bPulling) Pull(Hud, Largest);
#if !UE_BUILD_SHIPPING
    if (const float Told = PicturedSize.GetValueOnGameThread(); Told >= 1.f) Size = FMath::Min(Told, Grows);
#endif
    Pulled = bShown ? FMath::Min(Size, Largest) : 1.f;
    const float Low = bBars ? BarsHigh : Rim, MapWide = WideUnits * Pulled, MapHigh = bShown ? HighUnits * Pulled : 0.f, Wide = MapWide + 2.f * Rim, High = (bShown ? MapHigh + Rim : 0.f) + Low;
    // (On whole pixels: its thin lines stay thin.)
    const FPen P{ Canvas, FVector2D(FMath::RoundToDouble(Edge * U), FMath::RoundToDouble(Canvas->ClipY - (Edge + High) * U)), U, [this](const FString& Name, int32 Pixels) { return Play.Picture(Name, Pixels); } };
    Whole = P.Area(0.f, 0.f, Wide, High); Reach = FVector2D(Whole.Max.X, Canvas->ClipY - Whole.Min.Y);
    Foot = P.At + FVector2D(Rim, Rim + MapHigh) * U;
    P.Round(0.f, 0.f, Wide, High, 9.f, Hex(0x0b0e12, bShown ? .78f : .5f));
    if (bShown) DrawMap(Hud, Canvas, Pawn, FKerbsideCornerPlace{ P, FVector2D(Rim + MapWide * .5f, Rim + MapHigh * .5f), FVector2D(MapWide, MapHigh) * .5f });

    // Three side by side under it, and never more: your health, green; your breath, blue; the day's energy, yellow. Each red when it is low.
    if (!bBars) return;
    const float Y = High - Low * .5f, Each = (Wide - 2.f * Rim - 12.f - 12.f * (Bars - 1)) / Bars;
    float X = Rim + 6.f;
    const auto Bar = [&](const TCHAR* Icon, float Share, const FLinearColor& Colour)
    {
        P.Draw(Icon, X, Y - 8.f, 16.f, Colour);
        P.Round(X + 22.f, Y - 5.f, Each - 22.f, 10.f, 5.f, FLinearColor(1.f, 1.f, 1.f, .16f));
        const float Full = (Each - 22.f) * FMath::Clamp(Share, 0.f, 1.f);
        if (Full > 1.f) P.Round(X + 22.f, Y - 5.f, FMath::Max(Full, 6.f), 10.f, 5.f, Colour);
        X += Each + 12.f;
    };
    const FLinearColor Red(.85f, .16f, .14f, .95f);
    if (Health >= 0.f) Bar(TEXT("health"), Health / 100.f, Health > 35.f ? FLinearColor(.27f, .72f, .36f, .95f) : Red);
    if (Stamina >= 0.f) Bar(TEXT("breath"), Stamina / 100.f, bSpent && !bLow ? Red : FLinearColor(.18f, .52f, .92f, .95f));
    if (Energy >= 0.f) Bar(TEXT("energy"), Energy / 100.f, bLow ? Red : FLinearColor(.93f, .72f, .16f, .95f));
}

void FKerbsideCornerMap::DrawMap(AKerbsideHUD* Hud, UCanvas* Canvas, const APawn* Pawn, const FKerbsideCornerPlace& At)
{
    using namespace KerbsideMapPicture;
    const FPen& P = At.P;
    const UWorld* World = Play.GetWorld();
    const double Now = World->GetRealTimeSeconds();
    // The streets or the way are other ones, or it has been pulled larger than they were told for: asked for, once.
    if ((ToldN != N || ToldR != R || FMath::Abs(Size - SizeAsked) > .02f) && Now - AskedAt > (bAsking ? 3.0 : .25)) Ask(FString());

    // Into a car it shows more of the city, out of it less: there in half a second, not at once.
    Half = FMath::Abs(Half - HalfCm) < 20.f ? HalfCm : FMath::FInterpTo(Half, HalfCm, World->GetDeltaSeconds(), 6.f);
    FView View;
    View.Mid = At.Mid; View.Half = At.Half; View.Me = FVector2D(Pawn->GetActorLocation()); View.Scale = WideUnits * .5 / Half;
    P.Box(At.Mid.X - At.Half.X, At.Mid.Y - At.Half.Y, At.Half.X * 2.f, At.Half.Y * 2.f, Hex(Ground, .9f));
    const bool bSame = Laid.N == N && Laid.R == R && Laid.From == From && Laid.U == P.U && Laid.Scale == View.Scale && Laid.Half == View.Half && Laid.Mid == P.At + View.Mid && FVector2D::Distance(Laid.Me, View.Me) * View.Scale * P.U < .3;
    if (!bSame)
    {
        Laid = { View.Me, P.At + View.Mid, View.Half, View.Scale, P.U, N, R, From };
        FLook Look; Look.Minor = Hex(SmallStreet); Look.Main = Hex(MainStreet); Look.Route = Hex(WayBlue);
        Look.MinorWide = FMath::Clamp(static_cast<float>(900.0 * View.Scale), 2.f, 6.f); Look.MainWide = Look.MinorWide * 1.6f; Look.RouteWide = 5.5f;
        TArray<FCanvasUVTri> Tris;
        KerbsideMapPicture::Streets(Tris, P, View, Lines, Look);
        if (!Lock.IsEmpty()) Route(Tris, P, View, Way, From, true, Look);
        if (!Tris.Num() || !GWhiteTexture) Streets.Reset();
        else { Streets = MakeUnique<FCanvasTriangleItem>(FCanvasUVTri(), GWhiteTexture); Streets->TriangleList = MoveTemp(Tris); Streets->BlendMode = SE_BLEND_Translucent; }
    }
    if (Streets) Canvas->DrawItem(*Streets);
    DrawSearch(Canvas, At, View);
    // (What a street's thickness has put over the edge.)
    const FBox2D Map = View.Box(); const float Wd = At.Half.X * 2.f, Hi = At.Half.Y * 2.f;
    const FLinearColor Frame = Hex(0x0b0e12);
    P.Box(Map.Min.X - Rim, Map.Min.Y - Rim + 3.f, Rim, Hi + Rim - 3.f, Frame); P.Box(Map.Max.X, Map.Min.Y - Rim + 3.f, Rim, Hi + Rim - 3.f, Frame);
    P.Box(Map.Min.X - Rim + 3.f, Map.Min.Y - Rim, Wd + 2.f * Rim - 6.f, Rim, Frame); P.Box(Map.Min.X, Map.Max.Y, Wd, Rim, Frame);

    // (Its own ground takes a click, between the places: the mouse stays out.)
    Hud->AddButton(Whole, FString(), FString());
    const FBox2D Corner = P.Area(Map.Max.X - GripWide, Map.Min.Y - Rim, GripWide + Rim, GripWide + Rim);

    // The line at its foot: where the way goes and how far that is; and what the mouse does.
    const bool bFree = Hud->IsMouseFree();
    const float LineY = Map.Max.Y - LineHigh, Size15 = 15.f;
    P.Box(Map.Min.X, LineY, Wd, LineHigh, Hex(0x0b0e12, .82f));
    FString How = Lock.IsEmpty() ? (bFree ? TEXT("Click a place for the way there") : TEXT("Hold click: pick a place")) : bFree ? TEXT("Click it again to stop") : TEXT("Hold click: change");
    if (!Lock.IsEmpty())
    {
        const FString Far = Left.IsEmpty() ? FString() : TEXT("  ") + Left;
        const float FarWide = P.Wide(Far, Size15, true);
        if (Wd < 420.f && bFree) How = TEXT("Click: stop");
        FString Name = LockName;
        const float Room = Wd - 16.f - FarWide - P.Wide(How, 14.f) - 14.f;
        if (P.Wide(Name, Size15, true) > Room) { while (Name.Len() > 6 && P.Wide(Name + TEXT("..."), Size15, true) > Room) Name.LeftChopInline(1); Name = Name.TrimEnd() + TEXT("..."); }
        P.Say(Name, Map.Min.X + 8.f, LineY + 3.f, Size15, FLinearColor::White, true);
        P.Say(Far, Map.Min.X + 8.f + P.Wide(Name, Size15, true), LineY + 3.f, Size15, Hex(0x9cc4ff), true);
        P.Right(How, Map.Max.X - 8.f, LineY + 4.f, 14.f, Hex(0xc3cad3));
    }
    else P.Say(How, Map.Min.X + 8.f, LineY + 4.f, 14.f, Hex(0xc3cad3));

    // The places: off the map at its edge, on the side they are. The chosen one is stuck first, so that the others make way for it.
    const FBox2D Room(Map.Min + FVector2D(PinIn, PinIn), Map.Max - FVector2D(PinIn, PinIn + LineHigh));
    // (And before that you: a place you stand at is beside the arrow, not over it.)
    TArray<FStuck> Stuck; Stuck.Add({ View.Mid });
    for (int32 Pass = 0; Pass < 2; ++Pass) for (const FKerbsideMapPin& One : Marks)
    {
        if (One.bOn != (Pass == 0)) continue;
        // (You are in the middle of the map, which is not the middle of the room there is for them: held on each side as far as it goes.)
        FVector2D Off = (One.At - View.Me) * View.Scale;
        const FVector2D Side(View.Half.X - PinIn, Off.Y > 0.0 ? View.Half.Y - PinIn - LineHigh : View.Half.Y - PinIn);
        const bool bOff = Hold(Off, Side);
        FVector2D S = View.Mid + Off;
        // (Not under the corner that is pulled.)
        if (S.X > Map.Max.X - GripWide - 14.f && S.Y < Map.Min.Y + GripWide + 14.f) S.Y = Map.Min.Y + GripWide + 14.f;
        Stuck.Add({ S, &One, bOff });
    }
    Spread(Stuck, PinGap, Room);
    Stuck.RemoveAt(0);
    // You, an arrow the way you face.
    {
        const FVector2D Ahead = FVector2D(Pawn->GetActorForwardVector()).GetSafeNormal(), Side(-Ahead.Y, Ahead.X), Me = P.At + View.Mid * P.U;
        const auto Arrow = [&](double Big, const FLinearColor& Colour)
        {
            const FVector2D Tip = Me + Ahead * (12.0 + Big) * P.U, Tail = Me - Ahead * (4.0 + Big * .4) * P.U, L = Me - (Ahead * (9.0 + Big) + Side * (8.5 + Big)) * P.U, Rt = Me - (Ahead * (9.0 + Big) - Side * (8.5 + Big)) * P.U;
            for (const FVector2D& Wing : { L, Rt }) { FCanvasTriangleItem Item(Tip, Wing, Tail, GWhiteTexture); Item.SetColor(Colour); Item.BlendMode = SE_BLEND_Translucent; Canvas->DrawItem(Item); }
        };
        if (GWhiteTexture) { Arrow(2.6, FLinearColor::White); Arrow(0.0, Hex(0x1f6fe5)); }
    }
    for (int32 I = Stuck.Num() - 1; I >= 0; --I)
    {
        const FStuck& S = Stuck[I];
        const FBox2D Press = P.Area(S.At.X - 18.f, S.At.Y - 18.f, 36.f, 36.f);
        const bool bOver = Hud->Over(Press) && !bPulling;
        if (S.bOff && GWhiteTexture)
        {
            // Off the map: a point on its rim, the way to it.
            const FVector2D To = (S.Pin->At - View.Me).GetSafeNormal(), Side(-To.Y, To.X), C = P.At + S.At * P.U;
            FCanvasTriangleItem Item(C + To * 19.5 * P.U, C + (To * 10.0 + Side * 7.5) * P.U, C + (To * 10.0 - Side * 7.5) * P.U, GWhiteTexture);
            Item.SetColor(S.Pin->bOn ? Hex(WayBlue) : FLinearColor::White); Item.BlendMode = SE_BLEND_Translucent; Canvas->DrawItem(Item);
        }
        if (S.Pin->bOn) P.Disc(S.At.X, S.At.Y, bOver ? 18.f : 16.5f, Hex(WayBlue));
        KerbsideMapPicture::Pin(P, S, bOver ? 15.f : 13.f, FLinearColor::White);
        if (!bPulling) Hud->AddButton(Press, TEXT("map"), S.Pin->Id);
    }
    Names(P, View, Stuck, 14.f, Hex(0x0b0e12, .8f), FLinearColor::White, true, [&](const FBox2D& Label) { return Label.Max.Y > LineY || (Label.Max.X > Map.Max.X - GripWide && Label.Min.Y < Map.Min.Y + GripWide); });

    // The police after you, over everything: they are what matters then.
    DrawCops(At, View, Canvas);

    // The corner to pull: three strokes across it, plain once the mouse can take them.
    const bool bHot = bPulling || Hud->Over(Corner);
    if (bHot) P.Box(Map.Max.X - GripWide, Map.Min.Y, GripWide, GripWide, Hex(WayBlue, .55f));
    for (int32 I = 0; I < 3; ++I) { const float D = 7.f + I * 5.f; P.Line(Map.Max.X - 4.f - D, Map.Min.Y + 4.f, Map.Max.X - 4.f, Map.Min.Y + 4.f + D, 1.6f, FLinearColor(1.f, 1.f, 1.f, bHot ? 1.f : bFree ? .8f : .35f)); }
    if (bFree) Hud->AddButton(Corner, TEXT("map"), TEXT("pull"));
}
