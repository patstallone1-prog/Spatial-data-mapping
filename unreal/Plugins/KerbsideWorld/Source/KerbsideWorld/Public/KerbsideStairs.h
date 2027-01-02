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
    /** What is a riser, how far apart two of them are to be one flight, and the paces on it: a tread a step, or two of them running up. */
    static constexpr float LeastRiser = 8.f, MostRiser = 46.f, LeastTread = 20.f, MostTread = 64.f, WalkCm = 80.f, RunCm = 150.f, RunDownCm = 115.f;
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

    /** The flight in the ground (``GroundAt``: its height, cm, so far along the way), if there is one: two risers the same way a tread
     *  apart; once on it, one will do. */
    template <class FGround> static bool Read(FGround&& GroundAt, bool bOn, FFlight& Out)
    {
        Out = FFlight();
        float Ground[Num]; for (int I = 0; I < Num; ++I) Ground[I] = GroundAt(OffsetOf(I));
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
        // (Read every so much, an edge is off by half of that: looked for closer.)
        for (int I = 0; I < Out.Num; ++I)
        {
            float A = Out.At[I] - EveryCm, B = Out.At[I] + EveryCm; const float Mid = (Out.Z[I] + Out.Z[I + 1]) * .5f;
            for (int K = 0; K < 5; ++K) { const float M = (A + B) * .5f; if ((GroundAt(M) > Mid) == bUp) B = M; else A = M; }
            Out.At[I] = (A + B) * .5f;
        }
        if (Out.Num > 1) Out.Tread = (Out.At[Out.Num - 1] - Out.At[0]) / (Out.Num - 1);
        // (It is about to be stepped on, or still is.)
        return Out.At[0] < (bOn ? 1.6f : 1.f) * std::fmin(Out.Tread, 32.f) && Out.At[Out.Num - 1] > -1.2f * std::fmin(Out.Tread, 32.f);
    }

    /** When each foot comes down and goes up again in a captured stride (shares of it; left, right), and how far ahead of the hips it lands. */
    struct FClip { float Down[2], Up[2], AheadCm; int Treads; };
    static const FClip& ClipOf(bool bUp, bool bRuns)
    {
        // (Measured on the library's own loops: tests/test_stairs.py holds them to it.)
        static const FClip Climbs = { { .89f, .38f }, { .53f, .09f }, 11.f, 1 }, Goes = { { .29f, .78f }, { .80f, .49f }, 15.f, 1 }, Leaps = { { .81f, .31f }, { .42f, .98f }, 22.f, 2 }, Drops = { { .29f, .78f }, { .80f, .49f }, 17.f, 1 };
        return bUp ? (bRuns ? Leaps : Climbs) : bRuns ? Drops : Goes;
    }
    static float Wrap(float K) { return K - std::floor(K); }

    /** One foot: where its sole's middle is (along, height), and how much it stands (1) or is in the air (0). */
    struct FFoot { float At = 0.f, Z = 0.f, FromAt = 0.f, FromZ = 0.f, Stands = 1.f; bool bDown = true; int Level = 0, Goal = 0; };
    FFoot Feet[2];
    float Phase = 0.f, BodyZ = 0.f;
    bool bOn = false, bTwos = false, bWentUp = true;

    void Leave() { bOn = false; }

    /** The flight as it has been read all the while one has been on it: an edge read anew is off by a couple of centimetres, and not the
     *  same way each time. */
    FFlight Kept;
    void Follow(const FFlight& Now, float By)
    {
        const FFlight Was = Kept; Kept = Now;
        if (!bOn || Was.bUp != Now.bUp) return;
        float Shift = 0.f; int Met = 0;
        for (int I = 0; I < Now.Num; ++I)
            for (int K = 0; K < Was.Num; ++K)
                if (const float Off = Was.At[K] - By - Now.At[I]; std::fabs(Off) < LeastTread * .5f) { Shift += Off; ++Met; break; }
        if (!Met) return;
        // (All together, as one flight: the treads stay alike.)
        Shift = Shift / Met * .94f;
        for (int I = 0; I < Now.Num; ++I) Kept.At[I] += Shift;
        Kept.Tread = Was.Tread + (Now.Tread - Was.Tread) * .06f;
    }

    /** On by ``By`` cm along the way, over the flight as read from there, walking or running. */
    void Step(const FFlight& Read, float By, bool bRuns)
    {
        Follow(Read, By);
        const FFlight& Flight = Kept;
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
                    const float Then = Wrap(Next.Up[F] + In * Wrap(Next.Down[F] - Next.Up[F]));
                    // (The other stands in both: nobody has two feet in the air on a stair.)
                    if (In < .6f && Wrap(Then - Next.Up[1 - F]) >= Wrap(Next.Down[1 - F] - Next.Up[1 - F])) { Phase = Then; bTwos = bRuns; break; }
                }
        }
        const FClip& C = ClipOf(Flight.bUp, bTwos);
        // (Two treads at a stride are too far where they are broad: a park's.)
        const int Treads = C.Treads > 1 && Flight.Tread > 29.f ? 1 : C.Treads;
        const float Stride = 2.f * Treads * Flight.Tread;
        float Rate = 1.f;
        for (int F = 0; F < 2; ++F)
        {
            const FFoot& Other = Feet[1 - F]; int& Goal = Feet[F].Goal;
            const float Left = Wrap(C.Down[F] - Phase), In = Wrap(Phase - C.Up[F]), Air = Wrap(C.Down[F] - C.Up[F]);
            if (In > Air) continue;
            // The tread it comes down on: so many on from the other foot's, if that is about where the stride ends; on a landing, where it falls.
            const int At = Flight.LevelAt(Other.At), Lands = Flight.LevelAt(Left * Stride + C.AheadCm);
            Goal = Lands < At ? At : Lands > At + Treads ? At + Treads : Lands;
            if (Goal == At && At < Flight.Num && At > 0) Goal = At + 1;
            if (Goal > Flight.Num) Goal = Flight.Num;
            // And the stride a little quicker or slower, so that it is there when the body is.
            const float Want = (PlaceOn(Flight, Goal, Left * Stride + C.AheadCm) - C.AheadCm) / Stride;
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
                if (!X.bDown) { X.At = PlaceOn(Flight, X.Goal, X.At); X.Level = Flight.LevelAt(X.At); X.Z = Flight.Z[X.Level]; X.bDown = true; }
                X.FromAt = X.At; X.FromZ = X.Z; X.Stands = 1.f;      // (stood: it stays where it is)
                continue;
            }
            if (X.bDown)
            {
                X.bDown = false; X.FromAt = X.At; X.FromZ = X.Z;
                const int At = Flight.LevelAt(Feet[1 - F].At) + Treads; X.Goal = At < Flight.Num ? At : Flight.Num;
            }
            const float U = In / Air, K = U * U * (3.f - 2.f * U), To = PlaceOn(Flight, X.Goal, (1.f - U) * Air * Stride + C.AheadCm), ToZ = Flight.Z[X.Goal];
            X.At = X.FromAt + (To - X.FromAt) * K;
            // Up first and then on, up a flight; on first and then down, down it; and over every edge between.
            const float V = Flight.bUp ? Ease(U / .6f) : Ease((U - .4f) / .6f);
            X.Z = X.FromZ + (ToZ - X.FromZ) * V + 5.f * std::sin(3.14159265f * U);
            const float Over = HighestUnder(Flight, X.At) + 1.5f * std::sin(3.14159265f * U);
            if (X.Z < Over) X.Z = Over;
            const float Edge = U < .12f ? 1.f - U / .12f : U > .88f ? (U - .88f) / .12f : 0.f;
            X.Stands = Edge;
        }
        // (Evenly, whatever is read anew of the flight: never faster than its own slope asks.)
        const float Line = Flight.Line(0.f);
        if (bNew) BodyZ = Line;
        else
        {
            const float Rise = Flight.Num > 1 ? std::fabs(Flight.Z[Flight.Num] - Flight.Z[0]) / Flight.Num : std::fabs(Flight.Z[1] - Flight.Z[0]), Most = 1.25f * Rise / Flight.Tread * std::fabs(By) + .2f;
            BodyZ += Line - BodyZ > Most ? Most : Line - BodyZ < -Most ? -Most : Line - BodyZ;
        }
    }

    /** Half a sole (cm). */
    static constexpr float HalfSole = 12.f;
    static float Ease(float U) { U = U < 0.f ? 0.f : U > 1.f ? 1.f : U; return U * U * (3.f - 2.f * U); }
    /** Where on a level a sole comes down that would be at ``S``: on a tread its middle, the whole of it on a landing. */
    static float PlaceOn(const FFlight& Flight, int Level, float S)
    {
        if (Flight.Num == 0) return S;
        if (Level <= 0) return S < Flight.At[0] - HalfSole - 1.5f ? S : Flight.At[0] - HalfSole - 1.5f;
        if (Level >= Flight.Num) return S > Flight.At[Flight.Num - 1] + HalfSole + 1.5f ? S : Flight.At[Flight.Num - 1] + HalfSole + 1.5f;
        return Flight.Middle(Level);
    }
    static float HighestUnder(const FFlight& Flight, float S)
    {
        float Most = Flight.Z[Flight.LevelAt(S)];
        const float Half = std::fmin(HalfSole + 1.f, Flight.Tread * .5f - .8f);
        for (const float E : { S - Half, S + Half }) { const float Z = Flight.Z[Flight.LevelAt(E)]; if (Z > Most) Most = Z; }
        return Most;
    }
};
