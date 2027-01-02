#include "KerbsideCarContact.h"

namespace
{
    FVector2D Aside(const FVector2D& V) { return FVector2D(-V.Y, V.X); }
    double Cross(const FVector2D& P, const FVector2D& Q) { return P.X * Q.Y - P.Y * Q.X; }
    double Inertia(const FKerbsideBody2D& Q) { return Q.Kg * (FMath::Square(Q.HalfLong * 2.0) + FMath::Square(Q.HalfWide * 2.0)) / 12.0; }
    FVector2D Going(const FKerbsideBody2D& Q, const FVector2D& R) { return Q.Velocity + Aside(R) * Q.Spin; }
    double Reach(const FKerbsideBody2D& Q, const FVector2D& W) { return Q.HalfLong * FMath::Abs(FVector2D::DotProduct(Q.Ahead, W)) + Q.HalfWide * FMath::Abs(FVector2D::DotProduct(Aside(Q.Ahead), W)); }
}

bool FKerbsideContact::Blow(FKerbsideBody2D& A, FKerbsideBody2D& B, const FVector2D& Where, const FVector2D& Into, double& OutClosing)
{
    const FVector2D RA = Where - A.At, RB = Where - B.At, Along = Aside(Into), Together = Going(A, RA) - (B.bFixed ? B.Velocity : Going(B, RB));
    OutClosing = -FVector2D::DotProduct(Together, Into);
    if (OutClosing <= 0.0) return false;
    const auto Lets = [&](const FVector2D& W)
    {
        return 1.0 / A.Kg + FMath::Square(Cross(RA, W)) / Inertia(A) + (B.bFixed ? 0.0 : 1.0 / B.Kg + FMath::Square(Cross(RB, W)) / Inertia(B));
    };
    const double Push = (1.0 + Gives) * OutClosing / Lets(Into), Slide = FVector2D::DotProduct(Together, Along);
    // (Along the face: what stops them sliding on each other, if their friction can.)
    const double Drag = FMath::Clamp(-Slide / Lets(Along), -Drags * Push, Drags * Push);
    const FVector2D J = Into * Push + Along * Drag;
    A.Velocity += J / A.Kg; A.Spin += Cross(RA, J) / Inertia(A);
    if (!B.bFixed) { B.Velocity -= J / B.Kg; B.Spin -= Cross(RB, J) / Inertia(B); }
    return true;
}

bool FKerbsideContact::Within(const FKerbsideBody2D& A, const FKerbsideBody2D& B, FVector2D& Out, double& Deep)
{
    // (As deep as this after a tenth of a second at the speed they come together by: it came in by that face, however deep it is by now.)
    constexpr double JustNow = .1;
    const FVector2D Apart = A.At - B.At, Rel = A.Velocity - B.Velocity;
    double Soonest = JustNow, Came = 0.0; FVector2D By = FVector2D::ZeroVector;
    Deep = UE_BIG_NUMBER;
    for (const FVector2D& W : { A.Ahead, Aside(A.Ahead), B.Ahead, Aside(B.Ahead) })
    {
        const double Far = FVector2D::DotProduct(Apart, W), In = Reach(A, W) + Reach(B, W) - FMath::Abs(Far);
        if (In <= 0.0) return false;
        const FVector2D Away = Far < 0.0 ? -W : W;
        if (In < Deep) { Deep = In; Out = Away; }
        if (const double Nearing = -FVector2D::DotProduct(Rel, Away); Nearing > 1.0 && In / Nearing < Soonest) { Soonest = In / Nearing; Came = In; By = Away; }
    }
    if (Came > 0.0) { Deep = Came; Out = By; }
    return true;
}

FVector2D FKerbsideContact::Between(const FKerbsideBody2D& A, const FKerbsideBody2D& B)
{
    // A's four corners, cut by B's four sides one after the other.
    const FVector2D L = A.Ahead * A.HalfLong, W = Aside(A.Ahead) * A.HalfWide;
    TArray<FVector2D> P, Q;
    P.Add(A.At + L + W); P.Add(A.At - L + W); P.Add(A.At - L - W); P.Add(A.At + L - W);
    for (int32 Side = 0; Side < 4; ++Side)
    {
        const FVector2D N = (Side < 2 ? B.Ahead : Aside(B.Ahead)) * (Side % 2 ? -1.0 : 1.0);
        const double Far = Side < 2 ? B.HalfLong : B.HalfWide;
        Q.Reset();
        for (int32 I = 0; I < P.Num(); ++I)
        {
            const FVector2D& U = P[I]; const FVector2D& V = P[(I + 1) % P.Num()];
            const double DU = FVector2D::DotProduct(U - B.At, N) - Far, DV = FVector2D::DotProduct(V - B.At, N) - Far;
            if (DU <= 0.0) Q.Add(U);
            if ((DU < 0.0 && DV > 0.0) || (DU > 0.0 && DV < 0.0)) Q.Add(U + (V - U) * (DU / (DU - DV)));
        }
        P = Q;
        if (!P.Num()) return (A.At + B.At) * .5;
    }
    FVector2D Sum = FVector2D::ZeroVector;
    for (const FVector2D& U : P) Sum += U;
    return Sum / static_cast<double>(P.Num());
}

void FKerbsideContact::Go(FKerbsideBody2D& Me, const FVector2D& Ahead, const FVector2D& Step, double Dt, TArray<FKerbsideBody2D>& Others, TArray<FKerbsideMet>& Met)
{
    const FVector2D Swing = Step - Me.Velocity * Dt, Faced = Me.Ahead;
    // (A hand's breadth or two at a time: at 60 mph a tick is a meter and more.)
    const int32 Steps = FMath::Clamp(FMath::CeilToInt32(Step.Size() / 20.0), 1, 24);
    for (int32 S = 0; S < Steps; ++S)
    {
        const FVector2D Was = Me.At;
        Me.At += Swing / Steps + Me.Velocity * (Dt / Steps);
        if (!S) Me.Ahead = Ahead;
        bool bIn = false;
        for (int32 Round = 0; Round < 8; ++Round)
        {
            bIn = false;
            for (int32 I = 0; I < Others.Num(); ++I)
            {
                FKerbsideBody2D& It = Others[I];
                FVector2D Out; double Deep = 0.0, Closing = 0.0;
                if (!Within(Me, It, Out, Deep) || Deep <= Let) continue;
                bIn = true;
                const FVector2D Where = Between(Me, It), Rel = Me.Velocity - It.Velocity, Slip = Rel - Out * FVector2D::DotProduct(Rel, Out);
                FKerbsideBody2D After = It;
                if (Blow(Me, After, Where, Out, Closing))
                {
                    // (Less than its tires hold it against: leant on, it stays where it is, and that much of the push is the street's.)
                    const double Hold = Grip * Dt, Got = (After.Velocity - It.Velocity).Size() + FMath::Abs(After.Spin - It.Spin) * It.HalfLong * .5;
                    if (!It.bFixed && (It.bPushed || Got > Hold)) { It.Velocity = After.Velocity; It.Spin = After.Spin; It.bPushed = true; }
                    FKerbsideMet* M = Met.FindByPredicate([I](const FKerbsideMet& Q) { return Q.Other == I; });
                    if (!M) { M = &Met.AddDefaulted_GetRef(); M->Other = I; M->Closing = -1.0; }
                    if (Closing > M->Closing) { M->Closing = Closing; M->Where = Where; M->Into = Out; M->Slip = Slip; }
                }
                Me.At += Out * (Deep - Let * .5);
            }
            if (!bIn) break;
        }
        // (No room between them: it stays where it was, facing as it did, and they make room, or it was held there for good.)
        if (bIn)
        {
            Me.At = Was; if (!S) Me.Ahead = Faced; Me.Velocity = FVector2D::ZeroVector; Me.Spin = 0.0;
            for (int32 I = 0; I < Others.Num(); ++I)
                if (Give(Me, Others[I]))
                {
                    Others[I].bPushed = true;
                    if (!Met.FindByPredicate([I](const FKerbsideMet& Q) { return Q.Other == I; })) { FKerbsideMet& M = Met.AddDefaulted_GetRef(); M.Other = I; M.Where = Between(Me, Others[I]); }
                }
            break;
        }
    }
}

bool FKerbsideContact::Give(const FKerbsideBody2D& Me, FKerbsideBody2D& Other)
{
    FVector2D Out; double Deep = 0.0;
    if (Other.bFixed || !Within(Other, Me, Out, Deep) || Deep <= Let) return false;
    Other.At += Out * (Deep - Let * .5);
    return true;
}

void FKerbsideContact::Slow(FKerbsideBody2D& Body, double Dt)
{
    const double Fast = Body.Velocity.Size();
    Body.Velocity *= Fast > Grip * Dt ? 1.0 - Grip * Dt / Fast : 0.0;
    Body.Spin = FMath::Sign(Body.Spin) * FMath::Max(0.0, FMath::Abs(Body.Spin) - Turns * Dt);
}

bool FKerbsideContact::Keeps(const FKerbsideLoose& Loose, const FVector2D& Theirs, const FVector2D& TheirAhead, bool bDrivenOff, double Now)
{
    if (!Loose.bOn) return false;
    if (Loose.Body.Velocity.Size() > 1.0 || FMath::Abs(Loose.Body.Spin) > .02) return true;
    return (!bDrivenOff || Now - Loose.MovedAt < 3.0) && ((Theirs - Loose.Body.At).Size() > 8.0 || FVector2D::DotProduct(TheirAhead, Loose.Body.Ahead) < .9994);
}
