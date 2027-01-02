#pragma once

#include "CoreMinimal.h"

/**
 * What was held of the break-in bar, as it counts: a press or a letting go within ``Grace`` of a stripe's edge, early or late, was on it (the
 * helper's own law, docs/city/break-in.mjs corrected; one test drives both, tests/test_unreal_break_in.py). How a place of the bar counts is settled
 * once the line is ``Grace`` past it, by what the key has done till then. So the bar is filled that far behind the line, in the colors it keeps.
 * Pure: no engine, no world. All in shares of the bar.
 */
struct FKerbsideBreakInBar
{
    static TArray<FVector2D> Corrected(const TArray<FVector2D>& Stripes, const TArray<FVector2D>& Holds, double Grace)
    {
        const auto Near = [&](double At, bool bEnd, double After)
        {
            double To = At, Off = Grace;
            for (const FVector2D& S : Stripes)
                if (const double Edge = bEnd ? S.Y : S.X; Edge > After && FMath::Abs(Edge - At) <= Off) { Off = FMath::Abs(Edge - At); To = Edge; }
            return To;
        };
        TArray<FVector2D> Out;
        for (int32 I = 0; I < Holds.Num(); ++I)
        {
            // (One press more than there are stripes: from then on it is tapping, and stays where it was.)
            const FVector2D& H = Holds[I]; const bool bTaps = I > Stripes.Num();
            const double From = bTaps ? H.X : Near(H.X, false, -1.0), To = bTaps ? H.Y : Near(H.Y, true, From);
            if (To <= From) continue;
            if (Out.Num() && From <= Out[Out.Num() - 1].Y) Out[Out.Num() - 1].Y = FMath::Max(Out[Out.Num() - 1].Y, To);
            else Out.Add(FVector2D(From, To));
        }
        return Out;
    }
    /** How it goes, with the bar settled as far as ``Upto``: X, how much of all the white has been held; Y, how much of all the black is not red (1
     *  till some is). With all of it settled: what the helper marks it by. */
    static FVector2D Shares(const TArray<FVector2D>& Stripes, const TArray<FVector2D>& Corrected, double Upto)
    {
        double White = 0.0, Green = 0.0, Held = 0.0;
        for (const FVector2D& S : Stripes)
        {
            White += S.Y - S.X;
            for (const FVector2D& H : Corrected) Green += FMath::Max(0.0, FMath::Min(FMath::Min(S.Y, H.Y), Upto) - FMath::Max(S.X, H.X));
        }
        for (const FVector2D& H : Corrected) Held += FMath::Max(0.0, FMath::Min(H.Y, Upto) - H.X);
        return FVector2D(White > 0.0 ? Green / White : 0.0, White < 1.0 ? 1.0 - (Held - Green) / (1.0 - White) : 1.0);
    }
};
