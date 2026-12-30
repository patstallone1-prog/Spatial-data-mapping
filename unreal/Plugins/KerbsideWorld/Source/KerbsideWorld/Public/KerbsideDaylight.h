#pragma once

#include "CoreMinimal.h"

/**
 * How the daylight looks through the day, and the clock that turns it: docs/day-look.mjs and
 * docs/city/clock.mjs in C++, the same numbers (tests/test_unreal_daylight.py holds them equal).
 * The sun keeps its real path over San Francisco; the clock runs so that a day passes in 72 real
 * minutes, two thirds of it light. The look says what the light is like at each part of that:
 * morning a fifth, late morning a fifth, afternoon a quarter, evening a bit over a third.
 */
struct KERBSIDEWORLD_API FKerbsideDayLook
{
    float Sun = 2.5f;          // the sun's strength against the sky's fill (the app's units)
    float Kelvin = 5600.f;     // its colour, before the air
    float Fill = .77f;         // the sky's light in the shade
    float Exposure = .95f;
    FLinearColor Haze = FLinearColor(.6f, .69f, .79f);

    /** The look at U through the daylight: 0 sunrise, 1 sunset. */
    static FKerbsideDayLook At(float U);
};

/** The game's clock: the same day and hour as every browser of the city has at this moment. */
struct KERBSIDEWORLD_API FKerbsideGameClock
{
    static constexpr double DayMinutes = 48.0, NightMinutes = 24.0;
    static constexpr double Latitude = 37.8, Longitude = -122.43;

    /** Sunrise and sunset (UTC, seconds since 1970) of the day holding Seconds. */
    static void SunTimes(double Seconds, double& Rise, double& Set);
    /** The game's time (UTC, seconds since 1970) at real time RealSeconds. */
    static double Game(double RealSeconds);
    /** So many real seconds later than the rules' own beginning did this player's days begin (the helper's clock: ``shift_s``;
     *  a packed game's first morning). The sky goes by it as the helper does, or it is noon out there at ten at night. */
    static void SetShift(double Seconds);
    /** San Francisco's hours from UTC on a date: worked out here, not asked of Unreal's language data
     *  (in the game that gave nothing back, and the sky stood still at the hour it was saved with). */
    static int32 PacificHours(const FDateTime& UTC);
    /** How far through its daylight a game time is: 0 at sunrise, 1 at sunset, held there by night. */
    static float Daylight(double GameSeconds);
};
