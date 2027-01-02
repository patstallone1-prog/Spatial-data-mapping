#include "KerbsideCarCrush.h"

#include <algorithm>
#include <cmath>

namespace
{
    // (The helper's numbers: car-dents.mjs DENTS, car-crash.mjs CRUSH.)
    constexpr double Margin = .06, EndM = .95, EndShare = .2, SideM = .32, TopM = .22, ReachM = .22, Reach = 1.9, BesideM = .1, Beside = .4, AboveM = .16, Again = .35, ClearM = .03;
    constexpr double Comes = .12, PaneM = .08, ScreenM = .4, RearPaneM = .22, ScrapeMs = .7, TouchMs = .8;
    constexpr int32 MostDents = 12, MostScrapes = 10, MostHoles = 24, Head = 3;
    constexpr double Pi = 3.14159265358979323846;
    double In(double V, double A, double B) { return V < A ? A : V > B ? B : V; }
    double Mm(double V) { return std::floor(V * 1000.0 + .5) / 1000.0; }
    double Len(double X, double Y, double Z) { return std::sqrt(X * X + Y * Y + Z * Z); }
    double Deepest(const double* N, const FKerbsideCarShell& S) { return std::fabs(N[1]) > .7 ? TopM : std::fabs(N[2]) >= std::fabs(N[0]) ? std::min(EndM, EndShare * S.Long) : SideM; }
    int32 ZoneOf(double X, double Z) { return std::fabs(Z) >= std::fabs(X) ? (Z > 0.0 ? 0 : 1) : X > 0.0 ? 2 : 3; }
    const double* Stiff(const FKerbsideCarShell& S, int32 Zone) { return Zone == 0 ? S.Front : Zone == 1 ? S.Rear : S.Side; }
    int32 MostOf(char Kind) { return Kind == 'd' ? MostDents : Kind == 's' ? MostScrapes : MostHoles; }
    FVector2D Right(const FVector2D& Ahead) { return FVector2D(-Ahead.Y, Ahead.X); }
    //: A way in the world as the car has it: to its right, and to its rear.
    void IntoCar(const FVector2D& Ahead, const FVector2D& V, double& X, double& Z) { X = FVector2D::DotProduct(V, Right(Ahead)); Z = -FVector2D::DotProduct(V, Ahead); }

    struct FBy { double Half = 0.0, Lo = 0.0, Hi = 9.0; };
    FBy MetBy(const FKerbsideCarShell& S, int32 Zone) { return { Zone < 2 ? S.Skin : std::min(2.0, S.Long * .42), std::max(.15, S.Bumper - .3), std::max(S.Bumper + .3, S.Edge + .08) }; }

    void CrushOf(const FKerbsideCarShell& A, int32 ZA, const FKerbsideCarShell* B, int32 ZB, double Joules, double Across, double& OutA, double& OutB)
    {
        const double Kn = Joules / 1000.0;
        const auto One = [&](const FKerbsideCarShell* S, int32 Zone, double F, double& Spent)
        {
            if (!S) { Spent = 0.0; return 0.0; }
            const double* K = Stiff(*S, Zone); const double C = std::max(0.0, (F / Across - K[0]) / K[1]);
            Spent = Across * (K[0] * C + K[1] * C * C / 2.0); return C;
        };
        const auto Both = [&](double F) { double P, Q; One(&A, ZA, F, P); One(B, ZB, F, Q); return P + Q; };
        double Lo = 0.0, Hi = 50.0; while (Both(Hi) < Kn && Hi < 1e6) Hi *= 2.0;
        for (int32 I = 0; I < 40; ++I) { const double M = (Lo + Hi) / 2.0; if (Both(M) < Kn) Lo = M; else Hi = M; }
        double Spent; OutA = One(&A, ZA, Hi, Spent); OutB = One(B, ZB, Hi, Spent);
    }

    bool Clean(FKerbsideMark& M, const FKerbsideCarShell& S)
    {
        const double Half = S.Long / 2.0; double* V = M.V;
        const auto Place = [&](int32 I) { V[I] = Mm(In(V[I], -S.Skin, S.Skin)); V[I + 1] = Mm(In(V[I + 1], 0.0, S.High)); V[I + 2] = Mm(In(V[I + 2], -Half, Half)); };
        const auto Way = [&](int32 I) { for (int32 C = 0; C < 3; ++C) V[I + C] = In(V[I + C], -1.0, 1.0); const double N = Len(V[I], V[I + 1], V[I + 2]); if (N <= .1) return false; for (int32 C = 0; C < 3; ++C) V[I + C] = Mm(V[I + C] / N); return true; };
        if (M.Kind == 'd')
        {
            if (!Way(3)) return false;
            const double Depth = In(V[6], 0.0, Deepest(V + 3, S)); if (Depth < .004) return false;
            Place(0); V[6] = Mm(Depth); V[7] = Mm(In(V[7], 0.0, 6.0)); V[8] = Mm(In(V[8], 0.0, S.High)); V[9] = Mm(In(V[9], 0.0, 9.0)); return true;
        }
        if (M.Kind == 's') { Place(0); Place(3); V[6] = Mm(In(V[6], .01, .3)); V[7] = Mm(In(V[7], 0.0, 1.0)); return Len(V[0] - V[3], V[1] - V[4], V[2] - V[5]) > .02; }
        Place(0); return Way(3);
    }

    double Apart(const FKerbsideMark& A, const FKerbsideMark& B) { return Len(A.V[0] - B.V[0], A.V[1] - B.V[1], A.V[2] - B.V[2]); }
    double Alike(const FKerbsideMark& A, const FKerbsideMark& B) { return A.Kind != 'd' ? 1.0 : A.V[3] * B.V[3] + A.V[4] * B.V[4] + A.V[5] * B.V[5]; }
    FKerbsideMark Join(const FKerbsideMark& A, const FKerbsideMark& B, const FKerbsideCarShell& S)
    {
        if (A.Kind == 'd')
        {
            const FKerbsideMark& P = A.V[6] >= B.V[6] ? A : B; const FKerbsideMark& Q = A.V[6] >= B.V[6] ? B : A; FKerbsideMark Out = P;
            Out.V[6] = Mm(std::min(Deepest(P.V + 3, S), P.V[6] + Q.V[6] * Again)); Out.V[7] = P.V[7] == 0.0 || Q.V[7] == 0.0 ? 0.0 : Mm(std::max(P.V[7], Q.V[7]));
            Out.V[8] = std::min(P.V[8], Q.V[8]); Out.V[9] = std::max(P.V[9], Q.V[9]); return Out;
        }
        if (A.Kind == 's')
        {
            const double* Ends[4] = { A.V, A.V + 3, B.V, B.V + 3 }; int32 I0 = 0, J0 = 1; double Far = -1.0;
            for (int32 I = 0; I < 4; ++I) for (int32 J = I + 1; J < 4; ++J) if (const double D = Len(Ends[I][0] - Ends[J][0], Ends[I][1] - Ends[J][1], Ends[I][2] - Ends[J][2]); D > Far) { Far = D; I0 = I; J0 = J; }
            FKerbsideMark Out; Out.Kind = 's'; for (int32 C = 0; C < 3; ++C) { Out.V[C] = Ends[I0][C]; Out.V[3 + C] = Ends[J0][C]; }
            Out.V[6] = std::max(A.V[6], B.V[6]); Out.V[7] = std::max(A.V[7], B.V[7]); return Out;
        }
        return A;
    }
    void AddMark(TArray<FKerbsideMark>& Out, FKerbsideMark M, const FKerbsideCarShell& S)
    {
        if (!Clean(M, S)) return;
        int32 Near = -1;
        if (M.Kind == 'd') for (int32 I = 0; I < Out.Num() && Near < 0; ++I) if (Out[I].Kind == 'd' && Apart(Out[I], M) < .25 && Alike(Out[I], M) > .8) Near = I;
        if (Near >= 0) Out[Near] = Join(Out[Near], M, S); else Out.Add(M);
        int32 Same = 0; for (const FKerbsideMark& Q : Out) Same += Q.Kind == M.Kind;
        if (Same <= MostOf(M.Kind)) return;
        int32 I0 = -1, J0 = -1; double D = 1e18;
        for (int32 I = 0; I < Out.Num(); ++I) if (Out[I].Kind == M.Kind) for (int32 J = I + 1; J < Out.Num(); ++J) if (Out[J].Kind == M.Kind)
            if (const double E = Apart(Out[I], Out[J]) + (Alike(Out[I], Out[J]) > .5 ? 0.0 : 50.0); E < D) { D = E; I0 = I; J0 = J; }
        Out[I0] = Join(Out[I0], Out[J0], S); Out.RemoveAt(J0);
    }

    FKerbsideLanded BlowOn(const FVector2D& Stands, const FVector2D& Ahead, const FKerbsideCarShell& S, const FKerbsideMeeting& M, const FVector2D& Way, double Crush, const FBy& By, const FVector2D& Slip)
    {
        double PX, PZ, NX, NZ; IntoCar(Ahead, M.At - Stands, PX, PZ); IntoCar(Ahead, Way, NX, NZ);
        FKerbsideLanded Out; Out.Zone = ZoneOf(NX, NZ);
        const bool bEnd = Out.Zone < 2; const double N[3] = { NX, 0.0, NZ }, Most = Deepest(N, S), Depth = std::min(Crush, Most);
        const double X = In(PX, -S.Skin, S.Skin), Z = In(PZ, -S.Long / 2.0, S.Long / 2.0), Y = In(M.Up, .25, S.High * .7);
        if (Depth >= .006) Out.Marks.Add({ 'd', { X, Y, Z, NX, 0.0, NZ, Depth, By.Half, By.Lo, By.Hi } });
        const double Fast = Slip.Size(); Out.bScratched = Fast > ScrapeMs || M.Hard > TouchMs;
        if (Fast > ScrapeMs)
        {
            double SX, SZ; IntoCar(Ahead, Slip, SX, SZ); const double Long = std::min(3.0, .2 + Fast * .22);
            const double EX = bEnd ? In(X + (SX < 0.0 ? -1.0 : 1.0) * Long, -S.Skin * .95, S.Skin * .95) : X, EZ = bEnd ? Z : In(Z + (SZ < 0.0 ? -1.0 : 1.0) * Long, -S.Long / 2.0 + .15, S.Long / 2.0 - .15);
            Out.Marks.Add({ 's', { X, Y, Z, EX, Y + .03, EZ, In(.035 + M.Hard * .012, .035, .12), In(.2 + M.Hard * .09, 0.0, 1.0) } });
        }
        else if (Out.bScratched)
        {
            const double Half = .1 + std::min(.5, M.Hard * .05);
            if (bEnd) Out.Marks.Add({ 's', { X - Half, Y, Z, X + Half, Y + .02, Z, .05, .3 } }); else Out.Marks.Add({ 's', { X, Y, Z - Half, X, Y + .02, Z + Half, .05, .3 } });
        }
        Out.Pane = Out.Zone == 0 ? (Depth >= ScreenM ? 0 : -1) : Out.Zone == 1 ? (Depth >= RearPaneM ? 1 : -1) : Depth >= PaneM * 1.6 ? Out.Zone : -1;
        Out.Level = In(Depth / Most, 0.0, 1.0); Out.Depth = Depth;
        TArray<FKerbsideMark> Kept; for (FKerbsideMark Q : Out.Marks) if (Clean(Q, S)) Kept.Add(Q);
        Out.Marks = Kept; return Out;
    }

    struct FGrid
    {
        double Lo[3], Step[3];
        explicit FGrid(const FKerbsideCarShell& S)
        {
            Lo[0] = -S.Wide / 2.0 - Margin; Lo[1] = -Margin; Lo[2] = -S.Long / 2.0 - Margin;
            Step[0] = (S.Wide + 2.0 * Margin) / (FKerbsideCarCrush::NX - 1); Step[1] = (S.High + 2.0 * Margin) / (FKerbsideCarCrush::NY - 1); Step[2] = (S.Long + 2.0 * Margin) / (FKerbsideCarCrush::NZ - 1);
        }
    };
    template <class T> void Each(const T& Do) { int32 O = 0; for (int32 K = 0; K < FKerbsideCarCrush::NZ; ++K) for (int32 J = 0; J < FKerbsideCarCrush::NY; ++J) for (int32 I = 0; I < FKerbsideCarCrush::NX; ++I, O += 4) Do(I, J, K, O); }
    double Gauss(double Past, double S) { return Past <= 0.0 ? 1.0 : std::exp(-(Past * Past) / (S * S)); }

    //: The tires and the people inside stay where they are.
    void HoldBack(TArray<float>& F, const FKerbsideCarShell& S, const FGrid& G)
    {
        const double R = S.Tire, Inner = S.Skin - .26, Over = 2.0 * R + .05, CabX = S.Skin - .16, Z0 = std::max(S.ZFront + R + .15, -S.Long / 2.0 + .25), Z1 = std::min(S.ZRear + .1, S.Long / 2.0 - .3), Y0 = .25, Y1 = S.High - .14;
        Each([&](int32 I, int32 J, int32 K, int32 O)
        {
            const double X = G.Lo[0] + I * G.Step[0], Y = G.Lo[1] + J * G.Step[1], Z = G.Lo[2] + K * G.Step[2]; float* P = &F[O];
            if (std::fabs(X) > Inner - G.Step[0] * .5 && Y < Over + G.Step[1] * .5) for (const double At : { S.ZFront, S.ZRear })
            {
                if (Z <= At - R * .5) P[2] = static_cast<float>(std::min<double>(P[2], std::max(0.0, At - R - ClearM - Z)));
                if (Z >= At + R * .5) P[2] = static_cast<float>(std::max<double>(P[2], std::min(0.0, At + R + ClearM - Z)));
                if (std::fabs(Z - At) < R + G.Step[2] * .6)
                {
                    P[0] = static_cast<float>(In(P[0], X > 0.0 ? -.035 : -9.0, X > 0.0 ? 9.0 : .035)); P[1] = static_cast<float>(std::max<double>(P[1], Y > R ? -.03 : 0.0));
                    if (std::fabs(Z - At) < R * .5) P[2] = static_cast<float>(P[2] * .1);
                }
            }
            if (Z + P[2] > Z0 && Z <= Z0) P[2] = static_cast<float>(std::min<double>(P[2], Z0 - Z + .05));
            if (Z + P[2] < Z1 && Z >= Z1) P[2] = static_cast<float>(std::max<double>(P[2], Z1 - Z - .05));
            if (Z > Z0 && Z < Z1)
            {
                P[2] = static_cast<float>(P[2] * .25);
                if (const double Deep = std::min({ CabX - std::fabs(X), Y - Y0, Y1 - Y }); Deep > 0.0) { const double Q = std::exp(-Deep * 9.0); for (int32 C = 0; C < 3; ++C) P[C] = static_cast<float>(P[C] * Q); }
            }
            P[1] = static_cast<float>(std::max<double>(P[1], std::min(0.0, .08 - Y)));
        });
    }

    bool Field(const TArray<FKerbsideMark>& Marks, const FKerbsideCarShell& S, TArray<float>& Out)
    {
        constexpr int32 NX = FKerbsideCarCrush::NX, NY = FKerbsideCarCrush::NY, NZ = FKerbsideCarCrush::NZ;
        bool bAny = false; for (const FKerbsideMark& M : Marks) bAny |= M.Kind == 'd';
        Out.Reset(); if (!bAny) return false;
        for (int32 I = 0; I < NX * NY * NZ * 4; ++I) Out.Add(0.f);
        const FGrid G(S);
        for (const FKerbsideMark& M : Marks)
        {
            if (M.Kind != 'd') continue;
            const double* V = M.V; const double* N = V + 3; const double Depth = V[6], Half = V[7], Low = V[8], High = V[9];
            const double Far = ReachM + Reach * Depth, By = BesideM + Beside * Depth, Above = AboveM + .5 * Depth, Al0 = std::hypot(-N[2], N[0]), Al = Al0 > 0.0 ? Al0 : 1.0, Most = Deepest(N, S);
            Each([&](int32 I, int32 J, int32 K, int32 O)
            {
                const double Y = G.Lo[1] + J * G.Step[1], DX = G.Lo[0] + I * G.Step[0] - V[0], DY = Y - V[1], DZ = G.Lo[2] + K * G.Step[2] - V[2];
                const double Along = std::max(0.0, DX * N[0] + DY * N[1] + DZ * N[2]), T = 1.0 - Along / Far; if (T <= 0.0) return;
                const double Push = Depth * T * T * (1.5 - .5 * T), U = std::fabs(DX * -N[2] + DZ * N[0]) / Al;
                const double Wide = std::fabs(N[1]) > .7 ? Gauss(std::hypot(DX, DZ) - Half, By + .15) : (Half > 0.0 ? Gauss(U - Half, By) : 1.0) * (Half > 0.0 || High < S.High ? Gauss(std::max(Y - High, Low - Y), Above) : 1.0);
                const double Goes = Push * Wide; if (Goes < 1e-4) return;
                float* P = &Out[O];
                const double Was = P[0] * N[0] + P[1] * N[1] + P[2] * N[2], To = Was > 0.0 ? std::max(Was, Goes) + Again * std::min(Was, Goes) : Goes, More = std::min(To, Most) - std::max(0.0, Was);
                if (More > 0.0) for (int32 C = 0; C < 3; ++C) P[C] = static_cast<float>(P[C] + N[C] * More);
                if (std::fabs(N[2]) > .6 && Depth > .1) { const double Tall = In((Y / S.High - .32) / .2, 0.0, 1.0), Fold = std::sin(Pi * In((1.0 - Along / Far) * 1.1, 0.0, 1.0)) * Depth * .3 * Wide * Tall; P[1] = static_cast<float>(std::max<double>(P[1], Fold)); }
            });
        }
        const int32 By[3] = { 4, 4 * NX, 4 * NX * NY }, N[3] = { NX, NY, NZ };
        HoldBack(Out, S, G);
        {
            const TArray<float> Was = Out;
            Each([&](int32 I, int32 J, int32 K, int32 O)
            {
                const int32 Q[3] = { I, J, K };
                for (int32 C = 0; C < 3; ++C)
                {
                    double Sum = Was[O + C] * 6.0, W = 6.0;
                    for (int32 A = 0; A < 3; ++A) { if (Q[A] > 0) { Sum += Was[O - By[A] + C]; W += 1.0; } if (Q[A] < N[A] - 1) { Sum += Was[O + By[A] + C]; W += 1.0; } }
                    Out[O + C] = static_cast<float>(Sum / W);
                }
            });
        }
        HoldBack(Out, S, G);
        Each([&](int32 I, int32 J, int32 K, int32 O)
        {
            const int32 Q[3] = { I, J, K }; double Most = 0.0;
            for (int32 A = 0; A < 3; ++A)
            {
                const int32 Up = Q[A] < N[A] - 1 ? By[A] : 0, Down = Q[A] > 0 ? By[A] : 0; const double D = static_cast<double>((Up + Down) / By[A]) * G.Step[A]; double Sq = 0.0;
                for (int32 C = 0; C < 3; ++C) { const double E = (C == A ? 1.0 : 0.0) + (static_cast<double>(Out[O + Up + C]) - static_cast<double>(Out[O - Down + C])) / D; Sq += E * E; }
                Most = std::max(Most, 1.0 - std::sqrt(Sq));
            }
            Out[O + 3] = static_cast<float>(std::min(.9, Most));
        });
        return true;
    }
}

bool FKerbsideCarCrush::Meet(const FKerbsideMeeting& M, const FKerbsideCarShell& Mine, const FKerbsideCarShell* Theirs, FKerbsideLanded& OnMine, FKerbsideLanded& OnTheirs)
{
    if (M.Hard < TouchMs && M.Slip.Size() < 1.5) return false;
    double X, Z; IntoCar(M.MyAhead, M.Way, X, Z);
    const int32 ZA = ZoneOf(X, Z); const double Lost = .5 * M.Hard * M.Hard * (1.0 - Comes * Comes); double DeepA, DeepB;
    if (Theirs)
    {
        IntoCar(M.TheirAhead, -M.Way, X, Z);
        const int32 ZB = ZoneOf(X, Z); const FBy A = MetBy(Mine, ZA), B = MetBy(*Theirs, ZB);
        CrushOf(Mine, ZA, Theirs, ZB, Lost * (Mine.Kg * Theirs->Kg) / (Mine.Kg + Theirs->Kg), std::min(2.0 * A.Half, 2.0 * B.Half), DeepA, DeepB);
        OnMine = BlowOn(M.MyAt, M.MyAhead, Mine, M, M.Way, DeepA, B, -M.Slip);
        OnTheirs = BlowOn(M.TheirAt, M.TheirAhead, *Theirs, M, -M.Way, DeepB, A, M.Slip);
        return true;
    }
    CrushOf(Mine, ZA, nullptr, 0, Lost * Mine.Kg, M.bPost ? .55 : 2.0 * MetBy(Mine, ZA).Half, DeepA, DeepB);
    OnMine = BlowOn(M.MyAt, M.MyAhead, Mine, M, M.Way, DeepA, FBy{ M.bPost ? .1 : 0.0, 0.0, 9.0 }, -M.Slip);
    return true;
}

FKerbsideHarm FKerbsideCarCrush::Add(const FKerbsideHarm& Was, const FKerbsideLanded& Blow, const FKerbsideCarShell& Shell, double Grown)
{
    FKerbsideHarm Out = Was; const double G = In(Grown, 0.0, 1.0);
    if (Blow.bScratched || Blow.Level > 0.0) Out.Scrapes[Blow.Zone] = In(Out.Scrapes[Blow.Zone] + (Blow.Level < .04 ? .3 : .45) * G, 0.0, 1.0);
    if (Blow.Pane >= 0 && G >= .5) Out.Glass[Blow.Pane] = 1.0;
    for (FKerbsideMark M : Blow.Marks)
    {
        if (G < 1.0) { if (M.Kind == 'd') M.V[6] *= G; else if (M.Kind == 's') for (int32 C = 0; C < 3; ++C) M.V[3 + C] = M.V[C] + (M.V[3 + C] - M.V[C]) * G; }
        AddMark(Out.Marks, M, Shell);
    }
    return Out;
}

void FKerbsideCarCrush::Row(const FKerbsideHarm& Harm, const FKerbsideCarShell& S, TArray<float>& Out)
{
    TArray<float> F; const bool bBent = Field(Harm.Marks, S, F);
    Out.Reset(); for (int32 I = 0; I < Wide * High * 4; ++I) Out.Add(0.f);
    if (bBent) Each([&](int32 I, int32 J, int32 K, int32 O) { for (int32 C = 0; C < 4; ++C) Out[(J * Wide + K * NX + I) * 4 + C] = F[O + C]; });
    const int32 Line = NY * Wide * 4; int32 At = Head, Shown = 0; double Dent = 0.0, Scratch = 0.0;
    const auto Put = [&](int32 I, double A, double B, double C, double D) { Out[Line + I * 4] = static_cast<float>(A); Out[Line + I * 4 + 1] = static_cast<float>(B); Out[Line + I * 4 + 2] = static_cast<float>(C); Out[Line + I * 4 + 3] = static_cast<float>(D); };
    for (const FKerbsideMark& M : Harm.Marks)
    {
        const double* V = M.V;
        if (M.Kind == 'd') { Dent = std::max(Dent, V[6]); continue; }
        if (M.Kind == 's') { Put(At, V[0], V[1], V[2], 1.0 + V[7] * .5); Put(At + 1, V[3], V[4], V[5], V[6]); } else { Put(At, V[0], V[1], V[2], 0.0); Put(At + 1, V[3], V[4], V[5], 0.0); }
        At += 2; ++Shown;
    }
    for (const double Q : Harm.Scrapes) Scratch = std::max(Scratch, Q);
    Put(0, S.Wide / 2.0, S.High, S.Long / 2.0, Shown); Put(1, Harm.Glass[0], Harm.Glass[1], Harm.Glass[2], Harm.Glass[3]); Put(2, Scratch, Dent, 0.0, 0.0);
}

double FKerbsideCarCrush::Takes(double DepthM, double ClosingMs) { return In(2.0 * DepthM / std::max(1.0, ClosingMs), .1, .28); }
double FKerbsideCarCrush::Share(double Since, double TakesS) { const double K = 1.0 - In(Since / std::max(.001, TakesS), 0.0, 1.0); return 1.0 - K * K; }
