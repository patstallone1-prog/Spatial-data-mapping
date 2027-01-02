#pragma once

#include <cmath>
#include <initializer_list>

/**
 * Walking on a flight of steps (docs/232-body.md): the captured stride (the library's StairsUp, StairsDown, StairsLeap) with each foot
 * set on a real tread. Knows nothing of the engine: how high the ground is along the way goes in, where the feet and the body are comes
 * out, in centimetres along the way from where the walker is now. tests/test_stairs.py walks it up and down flights of every kind.
 */
struct FKerbsideStairs
{
    /** The ground is read from so far behind to so far ahead, every so much. */
    static constexpr int Num = 49;
    static constexpr float BehindCm = 88.f, EveryCm = 4.f;
    /** What is a riser, how far apart two of them are to be one flight, and the paces on it: a tread a step, or two of them running. */
    static constexpr float LeastRiser = 8.f, MostRiser = 46.f, LeastTread = 20.f, MostTread = 64.f, WalkCm = 80.f, RunCm = 150.f;
    static float OffsetOf(int I) { return I * EveryCm - BehindCm; }

    /** The steps about the walker: Num risers, At along the way, and the levels between them (Z[I] before At[I]). */
    struct FFlight
    {
        int Num = 0;
        float At[16] = {}, Z[17] = {}, Tread = 28.f;
        bool bUp = true;
        int LevelAt(float S) const { int I = 0; while (I < Num && S >= At[I]) ++I; return I; }
        /** The middle of a level, half a tread on to a landing. */
        float Middle(int I) const { return Num == 0 ? 0.f : I <= 0 ? At[0] - Tread * .5f : I >= Num ? At[Num - 1] + Tread * .5f : (At[I - 1] + At[I]) * .5f; }
        /** The line through the middles of the treads, level on the landings: what the body goes along. */
        float Line(float S) const
        {
            if (Num == 0) return Z[0];
            if (S <= At[0] - Tread * .5f) return Z[0];
            for (int I = 0; I <= Num; ++I)
            {
                const float A = I == 0 ? At[0] - Tread * .5f : At[I - 1], B = I == Num ? At[Num - 1] + Tread * .5f : At[I];
                const float Low = I == 0 ? Z[0] : (Z[I - 1] + Z[I]) * .5f, High = I == Num ? Z[Num] : (Z[I] + Z[I + 1]) * .5f;
                if (S <= B) return Low + (High - Low) * (B > A ? (S - A) / (B - A) : 1.f);
            }
            return Z[Num];
        }
    };

    /** The flight in ``Ground`` (heights, cm), if there is one: two risers the same way a tread apart; once on it, one will do. */
    static bool Read(const float (&Ground)[Num], bool bOn, FFlight& Out)
    {
        Out = FFlight();
        int Ups = 0, Downs = 0;
        float At[16], Low[16], High[16]; int N = 0;
        for (int I = 1; I < Num && N < 16; ++I)
        {
            // (A riser may lean or be met between two readings: what two readings together climb.)
            float By = Ground[I] - Ground[I - 1]; float Where = OffsetOf(I) - EveryCm * .5f; int To = I;
            if (std::fabs(By) < 2.5f) continue;
            if (I + 1 < Num && std::fabs(Ground[I + 1] - Ground[I]) >= 2.5f && (Ground[I + 1] > Ground[I]) == (By > 0.f)) { By = Ground[I + 1] - Ground[I - 1]; Where += EveryCm * .5f; To = I + 1; }
            if (std::fabs(By) < LeastRiser || std::fabs(By) > MostRiser) continue;
            At[N] = Where; Low[N] = Ground[I - 1]; High[N] = Ground[To]; ++N; (By > 0.f ? Ups : Downs)++; I = To;
        }
        if (!N) return false;
        const bool bUp = Ups >= Downs;
        float Sum = 0.f; int Gaps = 0;
        for (int I = 0; I < N; ++I)
        {
            if ((High[I] > Low[I]) != bUp) { if (Out.Num) break; continue; }
            if (Out.Num)
            {
                const float Gap = At[I] - Out.At[Out.Num - 1];
                // (A landing: the flight this side of it, or the one beyond, whichever one is on.)
                if (Gap < LeastTread) continue;
                if (Gap > MostTread) { if (At[I] > 24.f) break; Out.Num = 0; Sum = 0.f; Gaps = 0; }
                else { Sum += Gap; ++Gaps; }
            }
            if (!Out.Num) Out.Z[0] = Low[I];
            Out.At[Out.Num] = At[I]; Out.Z[++Out.Num] = High[I];
        }
        if (Out.Num < (bOn ? 1 : 2)) return false;
        Out.bUp = bUp;
        if (Gaps) Out.Tread = Sum / Gaps;
        // (It is about to be stepped on, or still is.)
        return Out.At[0] < Out.Tread * 1.6f && Out.At[Out.Num - 1] > -Out.Tread * 1.6f;
    }

    /** When each foot comes down and goes up again in a captured stride (shares of it; left, right), and how far ahead of the hips it lands. */
    struct FClip { float Down[2], Up[2], AheadCm; int Treads; };
    static const FClip& ClipOf(bool bUp, bool bRuns)
    {
        // (Measured on the library's own loops: tests/test_stairs.py holds them to it.)
        static const FClip Climbs = { { .91f, .42f }, { .50f, .06f }, 11.f, 1 }, Goes = { { .32f, .85f }, { .72f, .46f }, 15.f, 1 }, Leaps = { { .83f, .34f }, { .42f, .90f }, 22.f, 2 }, Drops = { { .32f, .85f }, { .72f, .46f }, 20.f, 2 };
        return bUp ? (bRuns ? Leaps : Climbs) : bRuns ? Drops : Goes;
    }
    static float Wrap(float K) { return K - std::floor(K); }

    /** One foot: where its sole's middle is (along, height), and how much it stands (1) or is in the air (0). */
    struct FFoot { float At = 0.f, Z = 0.f, FromAt = 0.f, FromZ = 0.f, Stands = 1.f; bool bDown = true; int Level = 0; };
    FFoot Feet[2];
    float Phase = 0.f, BodyZ = 0.f;
    bool bOn = false, bTwos = false, bWentUp = true;

    void Leave() { bOn = false; }

    /** On by ``By`` cm along the way, over ``Flight``, walking or running. */
    void Step(const FFlight& Flight, float By, bool bRuns)
    {
        const bool bNew = !bOn || bWentUp != Flight.bUp;
        bWentUp = Flight.bUp;
        if (bNew)
        {
            // Both feet where they are, by what they stand on; the far one goes first.
            bOn = true; bTwos = bRuns;
            const FClip& C = ClipOf(Flight.bUp, bTwos);
            Phase = C.Up[0];
            for (int F = 0; F < 2; ++F)
            {
                FFoot& X = Feet[F]; X = FFoot();
                X.Level = Flight.LevelAt(0.f); X.At = Flight.Num && X.Level > 0 && X.Level < Flight.Num ? Flight.Middle(X.Level) : F ? 8.f : -8.f;
                X.Level = Flight.LevelAt(X.At); X.Z = Flight.Z[X.Level]; X.FromAt = X.At; X.FromZ = X.Z;
            }
            By = 0.f;
        }
        for (FFoot& X : Feet) { X.At -= By; X.FromAt -= By; }
        // (From one tread a step to two and back where both clips have the same foot in the air.)
        if (bRuns != bTwos)
        {
            const FClip& Was = ClipOf(Flight.bUp, bTwos); const FClip& Next = ClipOf(Flight.bUp, bRuns);
            for (int F = 0; F < 2; ++F)
                if (Feet[1 - F].bDown && !Feet[F].bDown)
                {
                    const float In = Wrap(Phase - Was.Up[F]) / Wrap(Was.Down[F] - Was.Up[F]);
                    if (In < .5f) { Phase = Wrap(Next.Up[F] + In * Wrap(Next.Down[F] - Next.Up[F])); bTwos = bRuns; break; }
                }
        }
        const FClip& C = ClipOf(Flight.bUp, bTwos);
        const float Stride = 2.f * C.Treads * Flight.Tread;
        float Rate = 1.f;
        int Goal[2] = { Feet[0].Level, Feet[1].Level };
        for (int F = 0; F < 2; ++F)
        {
            const FFoot& Other = Feet[1 - F];
            const float Left = Wrap(C.Down[F] - Phase), In = Wrap(Phase - C.Up[F]), Air = Wrap(C.Down[F] - C.Up[F]);
            if (In > Air) continue;
            // The tread it comes down on: so many on from the other foot's, if that is about where the stride ends; on a landing, where it falls.
            const int At = Flight.LevelAt(Other.At), Lands = Flight.LevelAt(Left * Stride + C.AheadCm);
            Goal[F] = Lands < At ? At : Lands > At + C.Treads ? At + C.Treads : Lands;
            if (Goal[F] == At && At < Flight.Num && At > 0) Goal[F] = At + 1;
            if (Goal[F] > Flight.Num) Goal[F] = Flight.Num;
            // And the stride a little quicker or slower, so that it is there when the body is.
            const float Want = (PlaceOn(Flight, Goal[F], Left * Stride + C.AheadCm) - C.AheadCm) / Stride;
            if (Left > .04f) Rate = Want > .01f ? Left / Want : 1.6f;
        }
        Rate = Rate < .7f ? .7f : Rate > 1.6f ? 1.6f : Rate;
        Phase = Wrap(Phase + By / Stride * Rate);
        for (int F = 0; F < 2; ++F)
        {
            FFoot& X = Feet[F];
            const float In = Wrap(Phase - C.Up[F]), Air = Wrap(C.Down[F] - C.Up[F]);
            if (In >= Air)
            {
                if (!X.bDown) { X.At = PlaceOn(Flight, Goal[F], X.At); X.Level = Flight.LevelAt(X.At); X.Z = Flight.Z[X.Level]; X.bDown = true; }
                X.Level = Flight.LevelAt(X.At); X.Z = Flight.Z[X.Level]; X.FromAt = X.At; X.FromZ = X.Z; X.Stands = 1.f;
                continue;
            }
            if (X.bDown) { X.bDown = false; X.FromAt = X.At; X.FromZ = X.Z; }
            const float U = In / Air, K = U * U * (3.f - 2.f * U), To = PlaceOn(Flight, Goal[F], (1.f - U) * Air * Stride + C.AheadCm), ToZ = Flight.Z[Goal[F]];
            X.At = X.FromAt + (To - X.FromAt) * K;
            // Up first and then on, up a flight; on first and then down, down it; and over every edge between.
            const float V = Flight.bUp ? Ease(U / .6f) : Ease((U - .4f) / .6f);
            X.Z = X.FromZ + (ToZ - X.FromZ) * V + 5.f * std::sin(3.14159265f * U);
            const float Over = HighestUnder(Flight, X.At) + 1.5f * std::sin(3.14159265f * U);
            if (X.Z < Over) X.Z = Over;
            const float Edge = U < .12f ? 1.f - U / .12f : U > .88f ? (U - .88f) / .12f : 0.f;
            X.Stands = Edge;
        }
        BodyZ = Flight.Line(0.f);
    }

    /** Half a sole (cm). */
    static constexpr float HalfSole = 12.f;
    static float Ease(float U) { U = U < 0.f ? 0.f : U > 1.f ? 1.f : U; return U * U * (3.f - 2.f * U); }
    /** Where on a level a sole comes down that would be at ``S``: on a tread its middle, the whole of it on a landing. */
    static float PlaceOn(const FFlight& Flight, int Level, float S)
    {
        if (Flight.Num == 0) return S;
        if (Level <= 0) return S < Flight.At[0] - HalfSole - 1.f ? S : Flight.At[0] - HalfSole - 1.f;
        if (Level >= Flight.Num) return S > Flight.At[Flight.Num - 1] + HalfSole + 1.f ? S : Flight.At[Flight.Num - 1] + HalfSole + 1.f;
        return Flight.Middle(Level);
    }
    static float HighestUnder(const FFlight& Flight, float S)
    {
        float Most = Flight.Z[Flight.LevelAt(S)];
        for (const float E : { S - HalfSole, S + HalfSole }) { const float Z = Flight.Z[Flight.LevelAt(E)]; if (Z > Most) Most = Z; }
        return Most;
    }
};
