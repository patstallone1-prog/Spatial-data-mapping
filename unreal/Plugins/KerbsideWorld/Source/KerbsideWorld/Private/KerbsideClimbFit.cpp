#include "KerbsideClimbFit.h"

#include "KerbsideClimb.h"
#include "KerbsideMoves.h"

// (A name of its own: the engine may compile several of these files as one.)
namespace KerbsideClimbRule
{
    using M = FKerbsideMoves;
    // (tools/moves/climb.py has the same numbers and says what each is; tests/test_body_moves.py holds the two together.)
    constexpr float PALM = .068f, UNDER = .048f, APART = .21f, SOLE = .022f, TOE = .25f, HEEL = .08f, LEG = .12f, KNEE = .135f, CLEAR = .035f, GAP = .02f, FOOT = .058f, FACE = .08f, GRIPS = .34f;
    constexpr float SINK = .22f, HANGS = .40f, FOLD = .30f, RAISE = .18f, LIFT = .45f, NEARS = .10f, RUNG = .34f, STEPS = .4f;
    constexpr int32 GOES = 7;
    constexpr float PASSED[2][5] = { { .66f, .35f, .68f, .90f, 1.10f }, { .44f, 1.10f, 1.43f, 1.95f, 2.15f } };
    constexpr float SINKS_VAULT[4] = { .16f, .36f, .44f, .60f }, SINKS_CLIMB[4] = { .80f, 1.00f, 9.f, 10.f };
    constexpr float CROSS_VAULT[2][4] = { { .30f, .46f, .66f, .76f }, { .26f, .46f, .62f, .72f } }, CROSS_STEP[2][4] = { { .45f, .65f, .85f, 1.05f }, { .80f, 1.15f, 1.90f, 2.10f } };

    double Smooth(double A, double B, double X) { const double K = FMath::Clamp((X - A) / (B - A), 0.0, 1.0); return K * K * (3.0 - 2.0 * K); }
    double Window(const float (&W)[4], double T) { return Smooth(W[0], W[1], T) * (1.0 - Smooth(W[2], W[3], T)); }

    struct FLimb { int32 Foot, UpLeg, Knee, Hand, Arm; double Side; };
    constexpr FLimb Limbs[2] = { { M::LeftFoot, M::LeftUpLeg, M::LeftUpLeg + 1, M::LeftHand, M::LeftHand - 2, 1.0 }, { M::RightFoot, M::RightUpLeg, M::RightUpLeg + 1, M::RightHand, M::RightHand - 2, -1.0 } };

    /** The knee turned about the line from hip to ankle, as little as it takes, till it is no further ahead than ``Limit`` (``Sign`` 1; -1: no less far). */
    void KneeBeside(const M& Book, const FKerbsideWear& Wear, FKerbsideTurns& Pose, const FLimb& L, double Limit, double Sign)
    {
        FVector P[22]; Wear.Places(Book, Pose, P);
        const FVector A = P[L.UpLeg], B = P[L.Knee], C = P[L.Foot], D = (C - A).GetSafeNormal();
        const FVector Mid = A + D * ((B - A) | D);
        FVector U = B - Mid; const double R = U.Size();
        if ((B.Z - Limit) * Sign <= 0.0 || R < .01) return;
        U /= R;
        const FVector V = D ^ U;
        const double Amp = FMath::Sqrt(U.Z * U.Z + V.Z * V.Z), Phase = FMath::Atan2(V.Z, U.Z), Turn = FMath::Acos(FMath::Clamp((Limit - Mid.Z) / R / FMath::Max(Amp, 1e-6), -1.0, 1.0));
        const double One = FMath::UnwindRadians(Phase + Turn), Two = FMath::UnwindRadians(Phase - Turn), Th = FMath::Clamp(FMath::Abs(One) <= FMath::Abs(Two) ? One : Two, -1.75, 1.75);
        const FVector K = Mid + (U * FMath::Cos(Th) + V * FMath::Sin(Th)) * R;
        Pose.Q[L.UpLeg] = FQuat::FindBetweenNormals((B - A).GetSafeNormal(), (K - A).GetSafeNormal()) * Pose.Q[L.UpLeg];
        Pose.Q[L.Knee] = FQuat::FindBetweenNormals((C - B).GetSafeNormal(), (C - K).GetSafeNormal()) * Pose.Q[L.Knee];
    }

    /** How much higher the shin and how much higher the knee would have to be to clear it: a round leg, so that it comes and goes softly. */
    void Lacks(const FVector& Hip, const FVector& Knee, const FVector& Ankle, const FQuat& F, double Low, double Th, double& OutFoot, double& OutBody)
    {
        OutFoot = OutBody = 0.0;
        for (int32 K = 0; K < 13; ++K)
        {
            const double U = K / 6.0 - 1.0;          // -1 the hip, 0 the knee, 1 the ankle
            const FVector Q = U > 0.0 ? Knee + (Ankle - Knee) * U : Knee + (Knee - Hip) * U;
            const double D = FMath::Max3(-Q.Z, Q.Z - Th, 0.0);
            if (D >= LEG + NEARS) continue;
            const double Need = (FMath::Sqrt(FMath::Max(0.0, double(LEG) * LEG - D * D)) + GAP - Q.Y) * (1.0 - Smooth(LEG * .7, LEG + NEARS, D)), Shin = Smooth(.15, .55, U);
            OutFoot = FMath::Max(OutFoot, Need * Shin / FMath::Max(U, .5)); OutBody = FMath::Max(OutBody, Need * (1.0 - Shin));
        }
        for (const FVector2D& S : { FVector2D(TOE, 0.0), FVector2D(TOE * .6, .03), FVector2D(0.0, 0.0), FVector2D(-HEEL, 0.0) })
        {
            const FVector Q = Ankle + F.RotateVector(FVector(0.0, S.Y - Low, S.X));
            const double D = FMath::Max3(-Q.Z, Q.Z - Th, 0.0);
            if (D < FOOT + NEARS) OutFoot = FMath::Max(OutFoot, (FMath::Sqrt(FMath::Max(0.0, double(FOOT) * FOOT - D * D)) + GAP - Q.Y) * (1.0 - Smooth(FOOT, FOOT + NEARS, D)));
        }
    }

    void FitTo(const FKerbsideClimbFit& Fit, const FKerbsideMoves& Book, const FKerbsideWear& Wear, FKerbsideTurns& Pose, double T)
    {
        using EWay = FKerbsideClimbFit::EWay;
        const EWay Way = Fit.Way; const double Ahead = Fit.Ahead, Up = Fit.Up, Rise = Fit.Rise, Hold = Fit.Hold, Hands = Fit.Hands, Soles = Fit.Soles;
        const double Th = Fit.Thick, Leg = FMath::Max(.1f, Wear.Leg);
        const FVector On(0.0, Up, Ahead);
        // Everything from the edge: its top at 0, its face at 0, its far side at Th.
        FVector P[22];
        const auto Look = [&]() { Wear.Places(Book, Pose, P); for (FVector& V : P) V += On; };
        const auto Raise = [&](double By) { Pose.Hips.Y += By / Leg; };
        Look();
        const double Long = Wear.Offsets[M::Parent[M::LeftHand]].Size() + Wear.Offsets[M::LeftHand].Size();
        FVector Wrist[2];
        for (int32 S = 0; S < 2; ++S)
            Wrist[S] = FVector(Limbs[S].Side * APART, Hold + UNDER, Hold < -.02 ? -.06 : Th / 2.0 - PALM * .6);
        double Sunk = 0.0;
        if (Way != EWay::Step)
        {
            // The shoulders no further from it than the arms are long: in the captures the body flew higher over it, and hung lower.
            const double K = Way == EWay::Vault ? Window(SINKS_VAULT, T) : Window(SINKS_CLIMB, T);
            for (int32 S = 0; S < 2; ++S)
            {
                const FVector A = P[Limbs[S].Arm];
                const double Flat = FMath::Min(FMath::Square(A.Z - Wrist[S].Z) + FMath::Square(A.X - Wrist[S].X), FMath::Square(Long * .8)), Room = FMath::Sqrt(FMath::Max(1e-4, FMath::Square(Long * .985) - Flat));
                Sunk = FMath::Max(Sunk, FMath::Clamp(A.Y - Wrist[S].Y - Room, 0.0, double(SINK)) * K);
                if (Way == EWay::Climb && K <= 0.0) Sunk = FMath::Min(Sunk, -FMath::Clamp(Wrist[S].Y - Room - A.Y, 0.0, double(HANGS)) * Hands);
            }
            Raise(-Sunk); Look();
        }
        FVector Ankles[2]; bool bNear[2]; double Over[2];
        for (int32 S = 0; S < 2; ++S)
        {
            const FLimb& L = Limbs[S];
            FVector A = P[L.Foot]; const FVector Hip = P[L.UpLeg]; const FQuat F = Pose.Q[L.Foot];
            // (The feet stay as high as they were: the knees are drawn up for it, as far as they fold.)
            A.Y = FMath::Max(A.Y, FMath::Min(A.Y + FMath::Max(Sunk, 0.0), Hip.Y - FMath::Sqrt(FMath::Max(0.0, FMath::Square(FOLD * Leg) - FMath::Square(A.Z - Hip.Z)))));
            if (Way == EWay::Step)
            {
                const double Stood = Up + Wear.Ankle + (Fit.bOnSoles ? 0.f : SOLE), More = FMath::Clamp(Rise + CLEAR - PASSED[S][0] * Leg, -.3, .25);
                A.Y = FMath::Max(Stood, A.Y + More * Smooth(PASSED[S][1], PASSED[S][2], T) * (1.0 - Smooth(PASSED[S][3], PASSED[S][4], T)));
            }
            if (Soles > .001)
            {
                const double U = (Up + Rise) / RUNG + (S == 0 ? .5 : 0.0), N = FMath::FloorToDouble(U), Step = FMath::Clamp((U - N - (1.0 - STEPS)) / STEPS, 0.0, 1.0);
                const double Rung = (N + Step * Step * (3.0 - 2.0 * Step) + (S == 0 ? .35 : .85)) * RUNG - Rise;
                A = FMath::Lerp(A, FVector(L.Side * .14, FMath::Min(Rung, -.12), A.Z), Soles);
            }
            // No part of the foot in it below its top: on whichever side of it the ankle is, till this leg goes over.
            const FVector Toe = F.RotateVector(FVector(0, 0, TOE)), Heel = F.RotateVector(FVector(0, 0, -HEEL));
            Over[S] = Way == EWay::Vault ? Window(CROSS_VAULT[S], T) : Way == EWay::Step ? Window(CROSS_STEP[S], T) : 0.0;
            const double In = (1.0 - Smooth(-.06, CLEAR, A.Y - Wear.Ankle + FMath::Min3(Toe.Y, Heel.Y, 0.0))) * (1.0 - Over[S]);
            bNear[S] = A.Z < Th / 2.0;
            if (bNear[S]) A.Z += FMath::Min(0.0, -3.0 * GAP - FMath::Max3(Toe.Z, double(LEG), Heel.Z) - A.Z) * In;
            else A.Z += FMath::Max(0.0, Th + GAP + FMath::Max3(-Heel.Z, -Toe.Z, double(LEG)) - A.Z) * In;
            Ankles[S] = A;
        }
        // The legs, and what they lack over it made up: the shin by its foot, the knee by the body; all of it only while they cross.
        const FKerbsideTurns Before = Pose;
        double Raised = 0.0, Lift[2] = { 0.0, 0.0 };
        for (int32 Go = 0; ; ++Go)
        {
            Pose = Before; Raise(Raised);
            for (int32 S = 0; S < 2; ++S)
            {
                const FLimb& L = Limbs[S];
                Wear.Reach(Book, Pose, L.Foot, FVector::ZeroVector, Ankles[S] + FVector(0.0, Lift[S], 0.0) - On, 1.f, 3.f);
                Look();
                const FVector Knee = P[L.Knee]; const double K = (1.0 - Smooth(-.08, .02, Knee.Y)) * (1.0 - Over[S]);
                if (K > 0.0) KneeBeside(Book, Wear, Pose, L, FMath::Lerp(Knee.Z, bNear[S] ? -double(KNEE) : Th + KNEE, K) - On.Z, bNear[S] ? 1.0 : -1.0);
            }
            if (Go == GOES - 1 || (Over[0] <= 0.0 && Over[1] <= 0.0)) break;
            Look();
            double Body = 0.0;
            for (int32 S = 0; S < 2; ++S)
            {
                double Foot = 0.0, More = 0.0; const double O = FMath::Max(Over[S], .01);
                Lacks(P[Limbs[S].UpLeg], P[Limbs[S].Knee], P[Limbs[S].Foot], Before.Q[Limbs[S].Foot], Wear.Ankle, Th, Foot, More);
                Lift[S] = Over[S] * FMath::Min(double(LIFT), Lift[S] / O + Foot);
                Body = FMath::Max(Body, Over[S] * FMath::Min(double(RAISE), Raised / O + More));
            }
            Raised = Body;
        }
        const bool bBefore = Way == EWay::Climb || (Way == EWay::Vault && T < GRIPS);
        if (Hands <= .001 && !bBefore) return;
        Look();
        for (int32 S = 0; S < 2; ++S)
        {
            // Flat on its top, the fingers over it; let go of when the arm is no longer long enough.
            const double Share = Hands * (1.0 - Smooth(Long - .012, Long + .25, (Wrist[S] - P[Limbs[S].Arm]).Size())), Q = Limbs[S].Side;
            if (Share <= .001 && !bBefore) continue;
            FVector At = FMath::Lerp(P[Limbs[S].Hand], Wrist[S], Share);
            double Beside = 0.0;
            if (bBefore)
            {
                // Up before its face and then over its top, never through it: the fingers up till they are there.
                const double Top = Smooth(-.06, UNDER - .01, At.Y - Wrist[S].Y + UNDER);
                Beside = (1.0 - Top) * Smooth(-.32, -.16, At.Z);
                At.Z = FMath::Min(At.Z, -FACE + (Wrist[S].Z + FACE) * Top);
            }
            Wear.Reach(Book, Pose, Limbs[S].Hand, FVector::ZeroVector, At - On, 1.f, 3.f);
            const FQuat Flat = FQuat(FVector(1, 0, 0), FMath::DegreesToRadians(14.0 - 94.0 * Beside)) * FQuat(FMatrix(FVector(0, 0, Q), FVector(0, 1, 0), FVector(-Q, 0, 0), FVector::ZeroVector));
            Pose.Q[Limbs[S].Hand] = FQuat::Slerp(Pose.Q[Limbs[S].Hand], Flat, FMath::Max(Share, Beside)).GetNormalized();
        }
    }
}
FKerbsideClimbFit FKerbsideClimbFit::For(const FKerbsideLedge& L, const FKerbsideClimbPose& P, double UnitCm)
{
    FKerbsideClimbFit F;
    // (What is thick is climbed on to, by KerbsideLimbs.h; a car's doors stand out before its roof.)
    if (!P.Move || L.Thick >= UKerbsideClimb::StandCm || L.Back > 0.f || UnitCm < 1.0) return F;
    const FStringView Name(P.Move);
    F.Way = Name == TEXTVIEW("StepOver") ? EWay::Step : Name == TEXTVIEW("FenceVault") ? EWay::Vault : Name == TEXTVIEW("FenceClimb") ? EWay::Climb : EWay::None;
    F.Ahead = static_cast<float>(((FVector2D(P.Feet) - FVector2D(L.Edge)) | -L.Out) / UnitCm);
    F.Up = static_cast<float>((P.Feet.Z - L.Edge.Z) / UnitCm);
    F.Rise = static_cast<float>((L.Edge.Z - L.Feet.Z) / UnitCm);
    F.Thick = static_cast<float>(L.Thick / UnitCm);
    // (Wire is held as high as the arms go, not at a top that is further.)
    if (L.bWire) F.Hold = static_cast<float>(FMath::Min(0.0, P.Feet.Z + 185.0 - L.Edge.Z) / UnitCm);
    F.Hands = P.Hands; F.Soles = P.Soles;
    return F;
}

void FKerbsideClimbFit::Apply(const FKerbsideMoves& Book, const FKerbsideWear& Wear, FKerbsideTurns& Pose, float Seconds) const
{
    if (IsOn()) KerbsideClimbRule::FitTo(*this, Book, Wear, Pose, Seconds);
}
