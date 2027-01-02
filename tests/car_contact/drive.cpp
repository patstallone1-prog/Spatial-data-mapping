// A car driven into another with the foot down all the way, tick by tick, and how far the two are in each other at the end of every one.
// The law is the game's own file; the pedals are the game's own text (pedals.inc, cut out of KerbsidePlay.cpp by the test).
//   drive <law: now | before | 1.3.0>   ->  one line a case: kind way mph fps mine theirs | deepest cm, went through, shoved cm, how much faster the faster is .3 s after than before (cm/s), met
#include "KerbsideCarContact.h"
#include "KerbsideCarDrive.h"
#include <cstdio>
#include <cstring>
#include <deque>
struct FKerbsidePedals { float Gas = 0.f, Brake = 0.f, Stood = 0.f; };
struct AKerbsideCar { static constexpr float ReverseCm = 420.f; static void Pedals(FKerbsidePedals&, float&, float, float, bool, float, float, const FKerbsideCarDrive&); };
#include "pedals.inc"

using C = FKerbsideContact; using B2 = FKerbsideBody2D;
static FVector2D Turned(const FVector2D& V, double A) { const double c = std::cos(A), s = std::sin(A); return { V.X * c - V.Y * s, V.X * s + V.Y * c }; }
static FVector2D Aside(const FVector2D& V) { return { -V.Y, V.X }; }
//: The least they would have to part by, by plain geometry: not asked of the law itself.
static double Overlap(const B2& A, const B2& B)
{
    double Deep = 1e9;
    for (const FVector2D& W : { A.Ahead, Aside(A.Ahead), B.Ahead, Aside(B.Ahead) })
    {
        const auto R = [&](const B2& Q) { return Q.HalfLong * std::fabs(FVector2D::DotProduct(Q.Ahead, W)) + Q.HalfWide * std::fabs(FVector2D::DotProduct(Aside(Q.Ahead), W)); };
        Deep = std::min(Deep, R(A) + R(B) - std::fabs(FVector2D::DotProduct(A.At - B.At, W)));
    }
    return std::max(0.0, Deep);
}

//: Yours, and one you left: what AKerbsideCar::Tick does between its pedals and its wheels.
struct Car
{
    B2 Body; float Speed = 0.f; FVector2D Knocked; double Spin = 0.0; FKerbsidePedals Foot; FKerbsideCarDrive Does;
    void Struck(const B2& A) { Speed = float(FVector2D::DotProduct(A.Velocity, Body.Ahead)); Knocked = A.Velocity - Body.Ahead * Speed; Spin = FMath::Clamp(A.Spin, -3.2, 3.2); }
    B2 Lies() const { B2 O = Body; O.Velocity = Body.Ahead * Speed + Knocked; O.Spin = Spin; return O; }
    void Plan(bool bGas, double Dt, FVector2D& At, FVector2D& Ahead)
    {
        AKerbsideCar::Pedals(Foot, Speed, bGas ? 1.f : 0.f, 0.f, !bGas, 0.f, float(Dt), Does);
        Ahead = Turned(Body.Ahead, Spin * Dt);
        if (const double K = Knocked.Size(); K > 0.0) Knocked *= FMath::Max(0.0, K - 780.0 * Dt) / K;
        Spin = FMath::Sign(Spin) * FMath::Max(0.0, FMath::Abs(Spin) - 4.5 * Dt);
        At = Body.At - Body.Ahead * (Body.HalfLong * .6) + Ahead * (Body.HalfLong * .6) + (Ahead * Speed + Knocked) * Dt;
    }
};
//: One of the city's: where the helper has it (and had it a moment ago, which is what is drawn), and Unreal's own count of it once it is pushed.
struct Agent
{
    B2 Theirs, Drawn; FKerbsideLoose Loose; std::deque<std::pair<double, B2>> Sent, Told;
    // (The law before: gone from so, at so many cm/s, for .9 s; and the helper's path from where it stood.)
    double HitAt = -9.0, PathAt = -9.0; FVector2D HitFrom, HitV, PathFrom, PathV, Stood; bool bStruck = false;
};
static FVector2D Slid(const FVector2D& From, const FVector2D& V, double T) { const double F = V.Size(), L = std::min(T, F / 620.0); return F > 1.0 ? From + V / F * (F * L - 310.0 * L * L) : From; }

int main(int argc, char** argv)
{
    const std::string Law = argc > 1 ? argv[1] : "now"; const bool bNow = Law == "now", bOld = Law == "1.3.0";
    const double Late = .25, Post = .04;
    if (Law == "wedged")
    {
        // Parked with no room, a hand's breadth into the one before and the one behind: a second of gas, a second of reverse.
        TArray<B2> Others; B2 A, B, M; A.At = { 452.0, 20.0 }; B.At = { -452.0, -20.0 }; Others.Add(A); Others.Add(B); double First = 0.0, Deepest = 0.0, Far = 0.0;
        for (int i = 0; i < 120; ++i)
        {
            M.Velocity += FVector2D(i < 60 ? 6.0 : -6.0, 0.0); TArray<FKerbsideMet> Met; C::Go(M, M.Ahead, M.Velocity / 60.0, 1.0 / 60.0, Others, Met);
            const double In = std::max(Overlap(M, Others[0]), Overlap(M, Others[1])); if (!i) First = In; Deepest = std::max(Deepest, In); Far = std::max(Far, M.At.Size()); for (B2& O : Others) { O.At += O.Velocity / 60.0; C::Slow(O, 1.0 / 60.0); }
        }
        std::printf("wedged %.2f %.2f %.2f\n", First, Deepest, Far); return 0;
    }
    for (const char* Kind : { "parked", "standing", "moving", "left" }) for (const char* Way : { "front", "rear", "side", "corner", "theyhit" })
    {
        if (!std::strcmp(Way, "theyhit") && std::strcmp(Kind, "moving")) continue;
        for (const int Mph : { 15, 30, 60 }) for (const int Fps : { 20, 30, 60 }) for (const double Mine : { 1100.0, 1500.0, 2900.0 }) for (const double Weight : { 1000.0, 1500.0, 2600.0 })
        {
            const double Dt = 1.0 / Fps, V = Mph * 44.704; const bool bLeft = !std::strcmp(Kind, "left"), bMoves = !std::strcmp(Kind, "moving"), bThey = !std::strcmp(Way, "theyhit"), bSide = !std::strcmp(Way, "side"), bFront = !std::strcmp(Way, "front"), bCorner = !std::strcmp(Way, "corner");
            Car Me; Me.Body.Kg = Mine; Me.Body.HalfWide = 84.0; Me.Does.TopCm = float(std::max(2000.0, V)); Me.Does.PowerCm = 600000.f; Me.Does.Kg = float(Mine); Me.Foot.Gas = 1.f; Me.Speed = bThey ? 0.f : float(V);
            Agent It; B2& T = It.Theirs; T.Kg = Weight; T.HalfWide = 84.0; const double U = bMoves ? (bThey ? V : bFront ? V : V * .4) : 0.0;
            // Yours stands at nought facing along X. Theirs: nose to nose, ahead of you, or across, met .6 s from now.
            const double T0 = .6;
            if (bThey) { T.Ahead = { 0.0, -1.0 }; T.At = { 20.0, 330.0 + U * T0 }; }
            else if (bSide) { T.Ahead = { 0.0, 1.0 }; T.At = { 330.0 + V * T0, 30.0 - U * T0 }; }
            else if (bCorner) { T.Ahead = Turned({ 1.0, 0.0 }, .35); T.At = { 480.0 + V * T0 - U * T0, 110.0 }; }
            else { T.Ahead = { bFront ? -1.0 : 1.0, 0.0 }; T.At = { 480.0 + V * T0 + (bFront ? U : -U) * T0, 45.0 }; }
            T.Velocity = T.Ahead * U; It.Drawn = T; It.Stood = T.At; for (double t = -1.0; t < 0.0; t += Dt) { B2 P = T; P.At = T.At + T.Velocity * t; It.Sent.push_back({ t, P }); }
            Car Left; Left.Body = T; Left.Does.Kg = float(Weight);
            const FVector2D From = T.At; double Deepest = 0.0, Fastest = 0.0, Was = std::max(V, U), MetAt = -9.0; bool bThrough = false, bMet = false; double FirstMet = 0.0; FVector2D FirstAt;
            for (double Now = 0.0; Now < 6.0; Now += Dt)
            {
                // ---- the helper, and the city as it is drawn
                if (!bLeft)
                {
                    while (!It.Told.empty() && It.Told.front().first <= Now) { const B2 R = It.Told.front().second; It.Told.pop_front(); T.At = R.At; T.Ahead = R.Ahead; T.Velocity = FVector2D(); }
                    T.At += T.Velocity * Dt; B2 P = T; if (!bNow && It.bStruck) P.At = Slid(It.PathFrom, It.PathV, Now - It.PathAt);
                    It.Sent.push_back({ Now, P }); B2 S = P; for (const auto& Q : It.Sent) if (Q.first <= Now - Late) S = Q.second; while (It.Sent.size() > 200) It.Sent.pop_front();
                    if (bNow)
                    {
                        if (It.Loose.bOn && !C::Keeps(It.Loose, S.At, S.Ahead, S.Velocity.Size() > 60.0, Now)) It.Loose.bOn = false;
                        if (It.Loose.bOn)
                        {
                            B2& L = It.Loose.Body;
                            if (L.Velocity.Size() > 1.0 || std::fabs(L.Spin) > .02) { It.Loose.MovedAt = Now; TArray<B2> Others; B2 Mine_ = Me.Lies(); Mine_.bFixed = true; Others.Add(Mine_); TArray<FKerbsideMet> Met; const FVector2D Step = L.Velocity * Dt; C::Go(L, Turned(L.Ahead, L.Spin * Dt), Step, Dt, Others, Met); C::Slow(L, Dt); }
                            if (Now - It.Loose.ToldAt > .2) { It.Loose.ToldAt = Now; It.Told.push_back({ Now + Post, L }); }
                            S = L;
                        }
                    }
                    else if (!bOld) if (const double Since = Now - It.HitAt; Since < .9) { const double k = FMath::Clamp((Since / .9 - .3) / .7, 0.0, 1.0), K = k * k * (3.0 - 2.0 * k); S.At = Slid(It.HitFrom, It.HitV, Since) * (1.0 - K) + S.At * K; }
                    It.Drawn = S;
                }
                // ---- you
                FVector2D At, Ahead; Me.Plan(!bThey, Dt, At, Ahead);
                B2 Them = bLeft ? Left.Lies() : It.Drawn;
                if (bNow)
                {
                    B2 M = Me.Lies(); M.Velocity = Ahead * Me.Speed + Me.Knocked; TArray<B2> Others; Others.Add(Them); TArray<FKerbsideMet> Met; C::Go(M, Ahead, At - Me.Body.At, Dt, Others, Met);
                    Me.Body.At = M.At; Me.Body.Ahead = M.Ahead; if (Met.Num()) { Me.Struck(M); if (Met[0].Closing > 60.0) Me.Foot.Gas *= .3f; bMet = true; }
                    if (Others[0].bPushed && Met.Num()) { if (bLeft) Left.Struck(Others[0]); else { It.Loose.bOn = true; It.Loose.Body = Others[0]; It.Loose.MovedAt = Now; } }
                    if (!bLeft && C::Give(Me.Body, Others[0])) It.Drawn.At = Others[0].At;
                }
                else
                {
                    // (The engine's sweep: stopped where it first touches; begun in it and going further in, let go of.)
                    FVector2D Out; double Deep = 0.0, Closing = 0.0; const FVector2D Step = At - Me.Body.At; B2 M = Me.Lies(); const FVector2D Before = M.At; bool bHit = false;
                    if (C::Within(M, Them, Out, Deep) && FVector2D::DotProduct(Step, Out) < 0.0) { M.At = At; M.Ahead = Ahead; }
                    else { M.Ahead = Ahead; const int N = std::max(1, int(Step.Size() / 2.0)); const bool bIn = C::Within(M, Them, Out, Deep); for (int i = 1; i <= N; ++i) { B2 X = M; X.At = Before + Step * (double(i) / N); if (!bIn && C::Within(X, Them, Out, Deep)) { bHit = true; break; } M.At = X.At; } }
                    Me.Body.At = M.At; Me.Body.Ahead = M.Ahead;
                    if (bHit)
                    {
                        bMet = true; if (bOld) { Me.Speed *= std::fabs(FVector2D::DotProduct(Out, Ahead)) > .5 ? -.12f : .7f; Me.Foot.Gas *= .3f; }
                        else { B2 A = Me.Lies(), B = Them; if (Now - It.HitAt < .9) B.Velocity = FVector2D(); const bool bSame = Now - MetAt < .5; if (C::Blow(A, B, C::Between(M, Them), Out, Closing) && !(bSame && Closing < 350.0)) { Me.Struck(A); Me.Foot.Gas *= .3f; MetAt = Now; if (Closing > 60.0) { if (bLeft) Left.Struck(B); else { It.HitAt = Now; It.HitFrom = It.Drawn.At; It.HitV = B.Velocity; It.bStruck = true; It.PathFrom = T.At; It.PathV = B.Velocity; It.PathAt = Now + Post; T.Velocity = FVector2D(); } } } }
                    }
                }
                // ---- one you left
                if (bLeft && (std::fabs(Left.Speed) > 0.f || Left.Knocked.Size() > 1.0 || std::fabs(Left.Spin) > .02))
                {
                    FVector2D LAt, LAhead; Left.Plan(false, Dt, LAt, LAhead);
                    if (bNow) { B2 M = Left.Lies(); M.Velocity = LAhead * Left.Speed + Left.Knocked; TArray<B2> Others; B2 Y = Me.Lies(); Y.bFixed = true; Others.Add(Y); TArray<FKerbsideMet> Met; C::Go(M, LAhead, LAt - Left.Body.At, Dt, Others, Met); Left.Body.At = M.At; Left.Body.Ahead = M.Ahead; if (Met.Num()) Left.Struck(M); }
                    else { Left.Body.At = LAt; Left.Body.Ahead = LAhead; }
                }
                const B2 End = bLeft ? Left.Lies() : It.Drawn; const double In = Overlap(Me.Body, End); Deepest = std::max(Deepest, In);
                if (In > 30.0) bThrough = true;
                if (bMet) { if (FirstAt.Size() == 0.0) { FirstAt = End.At; FirstMet = Now; } if (Now - FirstMet < .3) Fastest = std::max(Fastest, std::max(Me.Lies().Velocity.Size(), (bLeft ? End.Velocity : It.Loose.Body.Velocity).Size())); }
            }
            const B2 End = bLeft ? Left.Lies() : It.Drawn;
            std::printf("%s %s %d %d %.0f %.0f %.1f %d %.0f %.0f %d\n", Kind, Way, Mph, Fps, Mine, Weight, Deepest, bThrough, bMet ? (End.At - FirstAt).Size() : -1.0, Fastest - Was, bMet);
        }
    }
}
