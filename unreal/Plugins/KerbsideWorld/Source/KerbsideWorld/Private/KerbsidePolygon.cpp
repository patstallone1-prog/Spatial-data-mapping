#include "KerbsidePolygon.h"

#include "CanvasItem.h"
#include "CanvasTypes.h"
#include "KerbsideMapPicture.h"
#include "KerbsidePen.h"

using namespace KerbsidePen;

FVector2D KerbsidePolygon::Way(int32 I, int32 N)
{
    const double A = UE_DOUBLE_TWO_PI * I / FMath::Max(1, N);
    return FVector2D(FMath::Sin(A), -FMath::Cos(A));
}

float KerbsidePolygon::Along(float Value, float Most) { return .16f + .84f * FMath::Clamp(Value / FMath::Max(1.f, Most), 0.f, 1.f); }

double KerbsidePolygon::Apart(const FBox2D& Box, const FVector2D& Mid, double Radius, int32 N)
{
    // (Two convex shapes: nearest at a corner of the one and a side of the other.)
    const FVector2D C[4] = { Box.Min, FVector2D(Box.Max.X, Box.Min.Y), Box.Max, FVector2D(Box.Min.X, Box.Max.Y) };
    const auto ToLine = [](const FVector2D& P, const FVector2D& A, const FVector2D& B) { const FVector2D D = B - A; const double T = FMath::Clamp(((P - A) | D) / FMath::Max(1e-9, D.SizeSquared()), 0.0, 1.0); return FVector2D::Distance(P, A + D * T); };
    double Least = UE_DOUBLE_BIG_NUMBER;
    bool bMidIn = Box.IsInside(Mid);
    TArray<FVector2D, TInlineAllocator<12>> Ring; for (int32 I = 0; I < N; ++I) Ring.Add(Mid + Way(I, N) * Radius);
    for (int32 K = 0; K < 4; ++K)
    {
        bool bIn = true;
        for (int32 I = 0; I < N; ++I)
        {
            const FVector2D &A = Ring[I], &B = Ring[(I + 1) % N];
            Least = FMath::Min3(Least, ToLine(C[K], A, B), ToLine(A, C[K], C[(K + 1) % 4]));
            bIn &= ((B.X - A.X) * (C[K].Y - A.Y) - (B.Y - A.Y) * (C[K].X - A.X)) >= 0.0;   // (by the clock, y down: the inside is on the right)
            bMidIn |= Box.IsInside(A);
        }
        if (bIn) return 0.0;
    }
    return bMidIn ? 0.0 : Least;
}

KerbsidePolygon::FLaid KerbsidePolygon::Lay(TConstArrayView<FKerbsideAxis> Axes, float Wide, TFunctionRef<float(const FString&)> Measure)
{
    constexpr double Side = 6.0, Gap = 7.0, Between = 5.0, Largest = 112.0, Least = 52.0;
    const int32 N = Axes.Num();
    FLaid Out;
    if (N < 3) return Out;
    for (const FKerbsideAxis& A : Axes)
    {
        FCalled Q; Q.Lines.Add(A.Name);
        // Two words are two lines: what stands beside the figure takes its room from it.
        if (FString L, R; Measure(A.Name) > 84.f && A.Name.Split(TEXT(" "), &L, &R)) Q.Lines = { L, R };
        for (const FString& Line : Q.Lines) Q.Size.X = FMath::Max(Q.Size.X, static_cast<double>(Measure(Line)));
        Q.Size.X += 10.0;                                    // (a little round it, for what it stands on when it is the one)
        Q.Size.Y = (Q.Lines.Num() + 1) * LineHigh + 6.0;     // (the value under the name)
        Out.Names.Add(MoveTemp(Q));
    }
    TArray<FBox2D> Best; double Radius = Least;
    for (double R = Largest; R >= Least && !Best.Num(); R -= 2.0)
    {
        TArray<FBox2D> Put; TArray<int32, TInlineAllocator<12>> Turned; Turned.SetNumZeroed(N);
        for (int32 I = 0; I < N; ++I)
        {
            const FVector2D D = Way(I, N), End = D * R, Half = Out.Names[I].Size * .5;
            FBox2D Found(ForceInit); double Near = UE_DOUBLE_BIG_NUMBER;
            // (On the left as on the right: the names opposite each other stand alike where they can.)
            const bool bLeft = I * 2 > N; const int32 Like = bLeft ? Turned[N - I] : 0;
            // Round its own end: straight out from it first, and then as little aside as will do.
            for (int32 K = 0; K < 24; ++K)
            {
                const double A = UE_DOUBLE_TWO_PI * ((K + 1) / 2 * ((K % 2 == 1) != bLeft ? 1 : -1)) / 24.0 * .5;
                const FVector2D E(D.X * FMath::Cos(A) - D.Y * FMath::Sin(A), D.X * FMath::Sin(A) + D.Y * FMath::Cos(A));
                // (Out to where the box's own side is clear of the end.)
                const double Square = FMath::Max(FMath::Abs(E.X), FMath::Abs(E.Y));
                FVector2D C = End + FVector2D(E.X / Square * (Half.X + Gap), E.Y / Square * (Half.Y + Gap));
                C.X = FMath::Clamp(C.X, -Wide * .5 + Side + Half.X, Wide * .5 - Side - Half.X);
                const FBox2D Box(C - Half, C + Half);
                if (Apart(Box, FVector2D::ZeroVector, R, N) < Gap - 1.0 || Put.ContainsByPredicate([&](const FBox2D& O) { return O.ExpandBy(Between).Intersect(Box); })) continue;
                // It is nearer to its own end than any other name's end is.
                bool bOwn = true;
                const auto To = [&](const FVector2D& P) { return FVector2D::Distance(P, FVector2D(FMath::Clamp(P.X, Box.Min.X, Box.Max.X), FMath::Clamp(P.Y, Box.Min.Y, Box.Max.Y))); };
                const double Mine = To(End);
                for (int32 J = 0; J < N && bOwn; ++J) bOwn = J == I || To(Way(J, N) * R) > Mine * 1.5;
                if (const double Far = Mine + FMath::Abs(K - Like) * 1.5; bOwn && Far < Near) { Near = Far; Found = Box; Turned[I] = K; }
            }
            if (!Found.bIsValid || Near > 40.0) { Put.Reset(); break; }
            Put.Add(Found);
        }
        if (Put.Num() == N) { Best = MoveTemp(Put); Radius = R; }
    }
    if (!Best.Num()) for (int32 I = 0; I < N; ++I) { const FVector2D D = Way(I, N), Half = Out.Names[I].Size * .5; FVector2D C = D * (Radius + Gap) + D * Half; C.X = FMath::Clamp(C.X, -Wide * .5 + Side + Half.X, Wide * .5 - Side - Half.X); Best.Add(FBox2D(C - Half, C + Half)); }
    double Top = -Radius, Foot = Radius;
    for (const FBox2D& B : Best) { Top = FMath::Min(Top, B.Min.Y); Foot = FMath::Max(Foot, B.Max.Y); }
    Out.Mid = FVector2D(Wide * .5, -Top); Out.Radius = static_cast<float>(Radius); Out.High = static_cast<float>(Foot - Top);
    for (int32 I = 0; I < N; ++I) Out.Names[I].At = FBox2D(Best[I].Min + Out.Mid, Best[I].Max + Out.Mid);
    return Out;
}

void KerbsidePolygon::Cut(TArray<FCanvasUVTri>& Tris, double Low, double High)
{
    struct FCorner { FVector2D P; FLinearColor C; };
    TArray<FCanvasUVTri> Out; Out.Reserve(Tris.Num());
    for (const FCanvasUVTri& T : Tris)
    {
        const double Top = FMath::Min3(T.V0_Pos.Y, T.V1_Pos.Y, T.V2_Pos.Y), Foot = FMath::Max3(T.V0_Pos.Y, T.V1_Pos.Y, T.V2_Pos.Y);
        if (Foot <= Low || Top >= High) continue;
        if (Top >= Low && Foot <= High) { Out.Add(T); continue; }
        TArray<FCorner, TInlineAllocator<8>> In{ { T.V0_Pos, T.V0_Color }, { T.V1_Pos, T.V1_Color }, { T.V2_Pos, T.V2_Color } };
        for (int32 Edge = 0; Edge < 2; ++Edge)
        {
            const double Y = Edge ? High : Low;
            const auto Kept = [&](const FCorner& Q) { return Edge ? Q.P.Y <= Y : Q.P.Y >= Y; };
            TArray<FCorner, TInlineAllocator<8>> Left;
            for (int32 I = 0; I < In.Num(); ++I)
            {
                const FCorner &A = In[I], &B = In[(I + 1) % In.Num()];
                if (Kept(A)) Left.Add(A);
                if (Kept(A) != Kept(B)) { const double K = (Y - A.P.Y) / (B.P.Y - A.P.Y); Left.Add({ FMath::Lerp(A.P, B.P, K), FMath::Lerp(A.C, B.C, static_cast<float>(K)) }); }
            }
            In = MoveTemp(Left);
        }
        for (int32 I = 1; I + 1 < In.Num(); ++I)
        {
            FCanvasUVTri Q = T;
            Q.V0_Pos = In[0].P; Q.V0_Color = In[0].C; Q.V1_Pos = In[I].P; Q.V1_Color = In[I].C; Q.V2_Pos = In[I + 1].P; Q.V2_Color = In[I + 1].C;
            Out.Add(Q);
        }
    }
    Tris = MoveTemp(Out);
}

namespace
{
    void Tri(TArray<FCanvasUVTri>& Out, const FVector2D& A, const FVector2D& B, const FVector2D& C, const FLinearColor& CA, const FLinearColor& CB, const FLinearColor& CC)
    {
        FCanvasUVTri T; T.V0_UV = T.V1_UV = T.V2_UV = FVector2D::ZeroVector;
        T.V0_Pos = A; T.V1_Pos = B; T.V2_Pos = C; T.V0_Color = CA; T.V1_Color = CB; T.V2_Color = CC;
        Out.Add(T);
    }
    /** A disc with a soft edge (pixels). */
    void Disc(TArray<FCanvasUVTri>& Out, const FVector2D& Mid, double R, const FLinearColor& Colour)
    {
        constexpr int32 Sides = 28;
        FLinearColor Clear = Colour; Clear.A = 0.f;
        const double In = FMath::Max(.1, R - .5), Edge = In + 1.0;
        for (int32 I = 0; I < Sides; ++I)
        {
            const FVector2D A = KerbsidePolygon::Way(I, Sides), B = KerbsidePolygon::Way(I + 1, Sides);
            Tri(Out, Mid, Mid + A * In, Mid + B * In, Colour, Colour, Colour);
            Tri(Out, Mid + A * In, Mid + A * Edge, Mid + B * Edge, Colour, Clear, Clear);
            Tri(Out, Mid + A * In, Mid + B * Edge, Mid + B * In, Colour, Clear, Colour);
        }
    }
}

void KerbsidePolygon::Draw(const FPen& P, const FVector2D& Corner, const FLaid& Laid, TConstArrayView<FKerbsideAxis> Axes, float Most, const FLinearColor& Tint, float Grown, float From, float To, int32 Over)
{
    const int32 N = Axes.Num();
    if (N < 3 || Laid.Names.Num() != N) return;
    const FVector2D Mid = P.At + (Corner + Laid.Mid) * P.U;
    const double R = Laid.Radius * P.U;
    const auto Put = [&](int32 I, double Share) { return Mid + Way(I % N, N) * R * Share; };
    const auto Mixed = [&](float Share) { return FMath::Lerp(FLinearColor::White, Tint, Share); };
    TArray<FCanvasUVTri> Tris;
    // Its ground, and the four rings on it: at 25, 50, 75 and all of it. (Straight lines one soft pixel and a half thick.)
    const FLinearColor Ground = Mixed(.05f), Ring = Hex(0xd3d9e3), Outer = Hex(0xaab3c2), Axis = Hex(0xdde2ea);
    for (int32 I = 0; I < N; ++I) Tri(Tris, Mid, Put(I, 1.0), Put(I + 1, 1.0), Ground, Ground, Ground);
    for (int32 I = 0; I < N; ++I) KerbsideMapPicture::Strip(Tris, Mid, Put(I, 1.0), .6 * P.U, Axis);
    for (const float Share : { 0.f, .25f, .5f, .75f, 1.f }) for (int32 I = 0; I < N; ++I) KerbsideMapPicture::Strip(Tris, Put(I, Along(Share, 1.f)), Put(I + 1, Along(Share, 1.f)), (Share == 1.f ? .8 : .55) * P.U, Share == 1.f ? Outer : Ring);
    for (int32 I = 0; I < N; ++I) if (Axes[I].bOn || I == Over) KerbsideMapPicture::Strip(Tris, Mid, Put(I, 1.0), 1.2 * P.U, Axes[I].bOn ? Tint : Mixed(.5f));
    // What you are: filled, lighter in the middle, its outline, and a dot on each axis.
    const auto Dot = [&](int32 I) { return Put(I, FMath::Lerp(Along(0.f, 1.f), Along(Axes[I % N].Value, Most), Grown)); };
    FLinearColor Light = Tint, Full = Tint; Light.A = .16f; Full.A = .38f;
    for (int32 I = 0; I < N; ++I) Tri(Tris, Mid, Dot(I), Dot(I + 1), Light, Full, Full);
    for (int32 I = 0; I < N; ++I) KerbsideMapPicture::Strip(Tris, Dot(I), Dot(I + 1), 1.25 * P.U, Tint);
    for (int32 I = 0; I < N; ++I)
    {
        const bool bLarge = Axes[I].bOn || I == Over;
        Disc(Tris, Dot(I), (bLarge ? 7.0 : 4.6) * P.U, FLinearColor::White); Disc(Tris, Dot(I), (bLarge ? 5.2 : 3.2) * P.U, Tint);
    }
    Cut(Tris, P.At.Y + From * P.U, P.At.Y + To * P.U);
    KerbsideMapPicture::Fill(P, Tris);

    // The names, each with its value under it.
    for (int32 I = 0; I < N; ++I)
    {
        const FCalled& Q = Laid.Names[I];
        const float X = static_cast<float>(Corner.X + Q.At.GetCenter().X), Y = static_cast<float>(Corner.Y + Q.At.Min.Y), Wide = static_cast<float>(Q.Size.X), High = static_cast<float>(Q.Size.Y);
        if (Y < From || Y + High > To) continue;   // (whole or not at all)
        if (Axes[I].bOn || I == Over) P.Round(X - Wide * .5f, Y, Wide, High, 9.f, Mixed(Axes[I].bOn ? .18f : .09f));
        for (int32 K = 0; K < Q.Lines.Num(); ++K) P.Middle(Q.Lines[K], X, Y + 2.f + K * LineHigh, NameSize, Hex(0x14171d), true);
        P.Middle(FString::FromInt(FMath::FloorToInt32(Axes[I].Value + .001f)), X, Y + 2.f + Q.Lines.Num() * LineHigh, NameSize, FLinearColor(Tint.R * .72f, Tint.G * .72f, Tint.B * .72f, 1.f), true);
    }
}

TArray<FBox2D, TInlineAllocator<2>> KerbsidePolygon::Hits(const FLaid& Laid, int32 I, int32 N, float Value, float Most)
{
    const FVector2D Dot = Laid.Mid + Way(I, N) * Laid.Radius * Along(Value, Most), End = Laid.Mid + Way(I, N) * Laid.Radius;
    // (From half way out: nearer the middle they would lie over each other.)
    const FVector2D At = FVector2D::Distance(Dot, Laid.Mid) < Laid.Radius * .5 ? Laid.Mid + Way(I, N) * Laid.Radius * .62 : Dot;
    TArray<FBox2D, TInlineAllocator<2>> Out; Out.Add(Laid.Names[I].At.ExpandBy(4.0));
    Out.Add(FBox2D(FVector2D::Min(At, End), FVector2D::Max(At, End)).ExpandBy(9.0));
    return Out;
}
