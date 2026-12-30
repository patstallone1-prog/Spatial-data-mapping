#include "KerbsideDaylight.h"

namespace
{
    struct FLookKey { float U, Sun, Kelvin, Fill, Exposure; float Haze[3]; };
    // docs/day-look.mjs KEYS.
    constexpr FLookKey Keys[] = {
        {0.00f, 1.55f, 3300.f, 0.80f, 1.28f, {0.78f, 0.66f, 0.58f}},
        {0.10f, 2.05f, 4300.f, 0.86f, 1.12f, {0.70f, 0.69f, 0.70f}},
        {0.20f, 2.35f, 5200.f, 0.85f, 1.00f, {0.62f, 0.69f, 0.77f}},
        {0.40f, 2.55f, 5800.f, 0.80f, 0.95f, {0.60f, 0.69f, 0.79f}},
        {0.52f, 2.55f, 5700.f, 0.79f, 0.95f, {0.61f, 0.69f, 0.78f}},
        {0.65f, 2.45f, 5100.f, 0.79f, 0.97f, {0.65f, 0.69f, 0.75f}},
        {0.78f, 2.30f, 4300.f, 0.82f, 1.00f, {0.71f, 0.68f, 0.68f}},
        {0.90f, 2.05f, 3500.f, 0.86f, 1.18f, {0.78f, 0.65f, 0.57f}},
        {1.00f, 1.55f, 2700.f, 0.80f, 1.36f, {0.80f, 0.56f, 0.47f}},
    };

    constexpr double DaySeconds = 86400.0, Rad = UE_DOUBLE_PI / 180.0;
    // 2026-11-14T08:00:00Z, and the game's first noon there (docs/city/rules.json clock).
    constexpr double Epoch = 1794643200.0;
    constexpr double FirstNoon = 1794614400.0 + 43200.0 - FKerbsideGameClock::Longitude / 15.0 * 3600.0;
}

FKerbsideDayLook FKerbsideDayLook::At(float U)
{
    U = FMath::Clamp(U, 0.f, 1.f);
    int32 I = 0;
    while (I < int32(UE_ARRAY_COUNT(Keys)) - 2 && U >= Keys[I + 1].U) ++I;
    const FLookKey& A = Keys[I];
    const FLookKey& B = Keys[I + 1];
    const float T = FMath::SmoothStep(A.U, B.U, U);
    FKerbsideDayLook Out;
    Out.Sun = FMath::Lerp(A.Sun, B.Sun, T);
    Out.Kelvin = FMath::Lerp(A.Kelvin, B.Kelvin, T);
    Out.Fill = FMath::Lerp(A.Fill, B.Fill, T);
    Out.Exposure = FMath::Lerp(A.Exposure, B.Exposure, T);
    Out.Haze = FLinearColor(FMath::Lerp(A.Haze[0], B.Haze[0], T), FMath::Lerp(A.Haze[1], B.Haze[1], T), FMath::Lerp(A.Haze[2], B.Haze[2], T));
    return Out;
}

// After suncalc 1.9 (BSD-2-Clause, V. Agafonkin), as docs/city/clock.mjs has it.
void FKerbsideGameClock::SunTimes(double Seconds, double& Rise, double& Set)
{
    constexpr double J1970 = 2440588.0, J2000 = 2451545.0, J0 = 0.0009, Obliquity = Rad * 23.4397;
    const double Lw = Rad * -Longitude, Phi = Rad * Latitude;
    const double D = Seconds / DaySeconds - 0.5 + J1970 - J2000;
    const double N = FMath::FloorToDouble(D - J0 - Lw / (2.0 * UE_DOUBLE_PI) + 0.5);
    const double Ds = J0 + Lw / (2.0 * UE_DOUBLE_PI) + N;
    const double M = Rad * (357.5291 + 0.98560028 * Ds);
    const double L = M + Rad * (1.9148 * FMath::Sin(M) + 0.02 * FMath::Sin(2.0 * M) + 0.0003 * FMath::Sin(3.0 * M)) + Rad * 102.9372 + UE_DOUBLE_PI;
    const double Dec = FMath::Asin(FMath::Sin(Obliquity) * FMath::Sin(L));
    auto Transit = [M, L](double At) { return 2451545.0 + At + 0.0053 * FMath::Sin(M) - 0.0069 * FMath::Sin(2.0 * L); };
    const double Noon = Transit(Ds);
    const double CosW = (FMath::Sin(-0.833 * Rad) - FMath::Sin(Phi) * FMath::Sin(Dec)) / (FMath::Cos(Phi) * FMath::Cos(Dec));
    const double W = FMath::Acos(FMath::Clamp(CosW, -1.0, 1.0));
    const double Down = Transit(J0 + (W + Lw) / (2.0 * UE_DOUBLE_PI) + N);
    auto Unix = [](double J) { return (J + 0.5 - J1970) * DaySeconds; };
    Rise = Unix(Noon - (Down - Noon));
    Set = Unix(Down);
}

static double GClockShift = 0.0;     // (the game's own thread alone)
void FKerbsideGameClock::SetShift(double Seconds) { GClockShift = Seconds; }

double FKerbsideGameClock::Game(double RealSeconds)
{
    RealSeconds -= GClockShift;
    constexpr double DayReal = DayMinutes * 60.0, NightReal = NightMinutes * 60.0, Cycle = DayReal + NightReal;
    const double K = FMath::FloorToDouble((RealSeconds - Epoch) / Cycle), Into = RealSeconds - Epoch - K * Cycle;
    double Rise, Set, NextRise, NextSet;
    SunTimes(FirstNoon + K * DaySeconds, Rise, Set);
    if (Into < DayReal) return Rise + Into / DayReal * (Set - Rise);
    SunTimes(FirstNoon + (K + 1.0) * DaySeconds, NextRise, NextSet);
    return Set + (Into - DayReal) / NightReal * (NextRise - Set);
}

int32 FKerbsideGameClock::PacificHours(const FDateTime& UTC)
{
    // Daylight time from the second Sunday of March to the first of November, at two in the morning.
    auto Sunday = [&UTC](int32 Month, int32 Nth) { const FDateTime First(UTC.GetYear(), Month, 1);
        return First + FTimespan::FromDays((6 - int32(First.GetDayOfWeek())) % 7 + 7 * (Nth - 1)); };
    return UTC >= Sunday(3, 2) + FTimespan::FromHours(10) && UTC < Sunday(11, 1) + FTimespan::FromHours(9) ? -7 : -8;
}

float FKerbsideGameClock::Daylight(double GameSeconds)
{
    // The sun's day, from the middle of one night to the middle of the next.
    const double Off = Longitude / 15.0 * 3600.0;
    const double Noon = FMath::FloorToDouble((GameSeconds + Off) / DaySeconds) * DaySeconds + 43200.0 - Off;
    double Rise, Set;
    SunTimes(Noon, Rise, Set);
    return static_cast<float>(FMath::Clamp((GameSeconds - Rise) / FMath::Max(1.0, Set - Rise), 0.0, 1.0));
}
