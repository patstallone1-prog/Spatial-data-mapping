#include "KerbsideMapPicture.h"

#include "GlobalRenderResources.h"
#include "KerbsidePen.h"
#include "KerbsidePlay.h"

void KerbsideMapPicture::Strip(TArray<FCanvasUVTri>& Out, const FVector2D& From, const FVector2D& To, double Half, const FLinearColor& Colour)
{
    const FVector2D Way = To - From;
    const double Long = Way.Size();
    if (Long < .01) return;
    const FVector2D Along = Way / Long, Side(-Along.Y, Along.X), A = From - Along * Half, B = To + Along * Half;
    // Across it: nothing, all of it, all of it, nothing.
    const double In = FMath::Max(.1, Half - .5), Across[4] = { -In - 1.0, -In, In, In + 1.0 };
    FLinearColor Clear = Colour; Clear.A = 0.f;
    const auto Corner = [&](const FVector2D& End, int32 K) { return End + Side * Across[K]; };
    for (int32 K = 0; K < 3; ++K)
    {
        const FLinearColor& L = K == 0 ? Clear : Colour; const FLinearColor& R = K == 2 ? Clear : Colour;
        FCanvasUVTri One, Two;
        One.V0_UV = One.V1_UV = One.V2_UV = Two.V0_UV = Two.V1_UV = Two.V2_UV = FVector2D::ZeroVector;
        One.V0_Pos = Corner(A, K); One.V1_Pos = Corner(B, K); One.V2_Pos = Corner(B, K + 1);
        One.V0_Color = L; One.V1_Color = L; One.V2_Color = R;
        Two.V0_Pos = Corner(A, K); Two.V1_Pos = Corner(B, K + 1); Two.V2_Pos = Corner(A, K + 1);
        Two.V0_Color = L; Two.V1_Color = R; Two.V2_Color = R;
        Out.Add(One); Out.Add(Two);
    }
}

namespace
{
    /** One run of it, cut at the map's edge. */
    void Run(TArray<FCanvasUVTri>& Out, const KerbsidePen::FPen& P, const KerbsideMapPicture::FView& View, FVector2D A, FVector2D B, float Wide, const FLinearColor& Colour)
    {
        A -= View.Me; B -= View.Me;
        if (AKerbsidePlay::CutToBox(A, B, View.HalfCm())) KerbsideMapPicture::Strip(Out, P.At + (View.Mid + A * View.Scale) * P.U, P.At + (View.Mid + B * View.Scale) * P.U, Wide * P.U * .5, Colour);
    }
}

void KerbsideMapPicture::Streets(TArray<FCanvasUVTri>& Out, const KerbsidePen::FPen& P, const FView& View, TConstArrayView<FKerbsideMapLine> Lines, const FLook& Look)
{
    for (int32 Pass = 0; Pass < 2; ++Pass)
        for (const FKerbsideMapLine& Q : Lines) if (Q.bMain == (Pass == 1)) Run(Out, P, View, Q.A, Q.B, Q.bMain ? Look.MainWide : Look.MinorWide, Q.bMain ? Look.Main : Look.Minor);
}

void KerbsideMapPicture::Route(TArray<FCanvasUVTri>& Out, const KerbsidePen::FPen& P, const FView& View, TConstArrayView<FVector2D> Points, int32 From, bool bFromYou, const FLook& Look)
{
    From = FMath::Clamp(From, 0, FMath::Max(0, Points.Num() - 1));
    if (bFromYou && Points.Num()) Run(Out, P, View, View.Me, Points[From], Look.RouteWide, Look.Route);
    for (int32 I = From + 1; I < Points.Num(); ++I) Run(Out, P, View, Points[I - 1], Points[I], Look.RouteWide, Look.Route);
}

void KerbsideMapPicture::Fill(const KerbsidePen::FPen& P, const TArray<FCanvasUVTri>& Tris)
{
    if (!Tris.Num() || !GWhiteTexture) return;
    FCanvasTriangleItem Item(Tris, GWhiteTexture);
    Item.BlendMode = SE_BLEND_Translucent;
    P.Canvas->DrawItem(Item);
}

TArray<FVector2D> KerbsideMapPicture::Round(const FVector2D& Centre, double Radius, const FBox2D& Within)
{
    TArray<FVector2D> Points;
    const int32 Many = FMath::Clamp(FMath::RoundToInt32(Radius * .5), 24, 72);
    for (int32 I = 0; I < Many; ++I) { const double A = I * UE_DOUBLE_TWO_PI / Many; Points.Add(Centre + FVector2D(FMath::Cos(A), FMath::Sin(A)) * Radius); }
    // One edge after the other: what is past it goes, and a point comes where the line crosses.
    for (int32 Edge = 0; Edge < 4 && Points.Num(); ++Edge)
    {
        const auto In = [&](const FVector2D& P) { return Edge == 0 ? P.X - Within.Min.X : Edge == 1 ? Within.Max.X - P.X : Edge == 2 ? P.Y - Within.Min.Y : Within.Max.Y - P.Y; };
        const TArray<FVector2D> Was = MoveTemp(Points);
        Points.Reset();
        for (int32 I = 0; I < Was.Num(); ++I)
        {
            const FVector2D &A = Was[I], &B = Was[(I + 1) % Was.Num()];
            const double Da = In(A), Db = In(B);
            if (Da >= 0.0) Points.Add(A);
            if ((Da >= 0.0) != (Db >= 0.0)) Points.Add(FMath::Lerp(A, B, Da / (Da - Db)));
        }
    }
    return Points;
}

bool KerbsideMapPicture::Hold(FVector2D& Off, const FVector2D& Half)
{
    const double Over = FMath::Max(FMath::Abs(Off.X) / FMath::Max(1.0, Half.X), FMath::Abs(Off.Y) / FMath::Max(1.0, Half.Y));
    if (Over <= 1.0) return false;
    Off /= Over;
    return true;
}

void KerbsideMapPicture::Spread(TArray<FStuck>& Stuck, double Gap, const FBox2D& Within)
{
    for (int32 I = 1; I < Stuck.Num(); ++I)
        for (int32 Try = 0; Try < 4; ++Try)
        {
            const FStuck* On = nullptr;
            for (int32 K = 0; K < I && !On; ++K) if (FVector2D::Distance(Stuck[K].At, Stuck[I].At) < Gap - .5) On = &Stuck[K];
            if (!On) break;
            FVector2D Way = Stuck[I].At - On->At;
            if (Way.SizeSquared() < .01) Way = FVector2D(1.0, 0.0);
            // Straight away from it; at the edge, along the edge to the side with room.
            FVector2D Next = On->At + Way.GetSafeNormal() * Gap;
            if (!Within.IsInsideOrOn(Next))   // (one held at the edge is on it)
            {
                const bool bUpright = Next.X < Within.Min.X || Next.X > Within.Max.X;
                const double Sign = bUpright ? (On->At.Y + Gap <= Within.Max.Y && Way.Y >= 0.0) || On->At.Y - Gap < Within.Min.Y ? 1.0 : -1.0 : (On->At.X + Gap <= Within.Max.X && Way.X >= 0.0) || On->At.X - Gap < Within.Min.X ? 1.0 : -1.0;
                Next = On->At + (bUpright ? FVector2D(0.0, Gap * Sign) : FVector2D(Gap * Sign, 0.0));
            }
            Stuck[I].At = FVector2D(FMath::Clamp(Next.X, Within.Min.X, Within.Max.X), FMath::Clamp(Next.Y, Within.Min.Y, Within.Max.Y));
        }
}

void KerbsideMapPicture::Pin(const KerbsidePen::FPen& P, const FStuck& S, float Size, const FLinearColor& Ring)
{
    P.Disc(S.At.X, S.At.Y, Size, Ring); P.Disc(S.At.X, S.At.Y, Size - 2.f, S.Pin->Tint);
    const float Picture = Size * 1.08f;
    P.Draw(S.Pin->Icon, S.At.X - Picture * .5f, S.At.Y - Picture * .5f, Picture, FLinearColor::White);
}

void KerbsideMapPicture::Names(const KerbsidePen::FPen& P, const FView& View, TConstArrayView<FStuck> Stuck, float Size, const FLinearColor& Paper, const FLinearColor& Ink, bool bRound, TFunctionRef<bool(const FBox2D&)> Taken)
{
    TArray<FBox2D> Written;
    const FBox2D Map = View.Box();
    const float High = Size * 1.33f;
    for (const FStuck& Q : Stuck)
    {
        const float W = P.Wide(Q.Pin->Name, Size, true);
        const FVector2D Beside(19.0, -High * .5);
        const FVector2D Where[4] = { Q.At + Beside, Q.At + FVector2D(-19.0 - W, Beside.Y), Q.At + FVector2D(-W * .5, 18.0), Q.At + FVector2D(-W * .5, -18.0 - High) };
        for (int32 I = 0; I < (bRound ? 4 : 2); ++I)
        {
            FVector2D T = Where[I];
            // (Under or over its pin it may stand a little aside, to be on the map whole.)
            if (I > 1) T.X = FMath::Clamp(T.X, FMath::Min(Q.At.X, Map.Min.X + 6.0), FMath::Max(Q.At.X - W, Map.Max.X - 6.0 - W));
            const FBox2D Label(T - FVector2D(4.0, 1.0), T + FVector2D(W + 4.0, High + 1.0));
            if (Label.Min.X < Map.Min.X + 2.0 || Label.Max.X > Map.Max.X - 2.0 || Label.Min.Y < Map.Min.Y || Label.Max.Y > Map.Max.Y || Label.ExpandBy(8.0).IsInside(View.Mid) || Taken(Label)
                || Written.ContainsByPredicate([&](const FBox2D& O) { return O.Intersect(Label); })
                || Stuck.ContainsByPredicate([&](const FStuck& O) { return &O != &Q && Label.ExpandBy(12.0).IsInside(O.At); })) continue;
            Written.Add(Label);
            P.Round(Label.Min.X, Label.Min.Y, W + 8.f, High + 2.f, 6.f, Paper); P.Say(Q.Pin->Name, T.X, T.Y, Size, Ink, true);
            break;
        }
    }
}
