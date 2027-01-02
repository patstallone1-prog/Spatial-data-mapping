#pragma once

#include "CoreMinimal.h"

/** A car's body as a crash has it (docs/city/car-crash.mjs bodyFor), in metres and kg. Sent with the city's table of cars. */
struct FKerbsideCarShell
{
    /** Over its mirrors; the hubs of its front and rear wheels along it, a tire's radius, and how far out its doors are. */
    double Wide = 0.0, High = 1.46, Long = 4.86, ZFront = -1.48, ZRear = 1.34, Tire = .3, Skin = .9;
    /** How hard each end and side is to push in: kN, and kN for each metre, on every metre of width. */
    double Front[2] = { 52.0, 310.0 }, Rear[2] = { 55.0, 280.0 }, Side[2] = { 28.0, 200.0 };
    double Bumper = .5, Edge = .75, Kg = 1500.0;
    bool IsSet() const { return Wide > 0.0; }
};

/** One thing a blow or a shot left (docs/city/car-dents.mjs): 'd' pushed in, 's' scraped, 'h' shot through, and its numbers as they are there. */
struct FKerbsideMark { char Kind = 'd'; double V[10] = {}; };

/** All that is on a car, as far as it is drawn: its marks, its panes (windscreen, rear, left, right: 1 gone) and how scraped each end and side is. */
struct FKerbsideHarm { TArray<FKerbsideMark> Marks; double Glass[4] = {}, Scrapes[4] = {}; };

/** What one blow does to one car. */
struct FKerbsideLanded { int32 Zone = 0, Pane = -1; double Level = 0.0, Depth = 0.0; bool bScratched = false; TArray<FKerbsideMark> Marks; };

/** Two things meeting, in metres from above: where, the way the first is pushed (a unit), how fast they came together, and the first along the other. */
struct FKerbsideMeeting
{
    FVector2D At = FVector2D::ZeroVector, Way = FVector2D::ZeroVector, Slip = FVector2D::ZeroVector;
    double Up = .55, Hard = 0.0;
    FVector2D MyAt = FVector2D::ZeroVector, MyAhead = FVector2D(1.0, 0.0), TheirAt = FVector2D::ZeroVector, TheirAhead = FVector2D(1.0, 0.0);
    /** A pole; else, with no other car, a wall. */
    bool bPost = false;
};

/**
 * What a crash does to the two bodies, worked out where it is felt, in that tick (docs/220-cars.md, "As it happens"): the helper's own law
 * (docs/city/car-crash.mjs, car-dents.mjs, crash.mjs) over again, so that the metal goes in while the cars still press on each other and not
 * when the helper has answered. What it answers then is the same: one test puts the same crashes to both (tests/test_unreal_car_crush.py).
 * Pure: no engine, no world.
 */
struct KERBSIDEWORLD_API FKerbsideCarCrush
{
    static constexpr int32 NX = 12, NY = 8, NZ = 24, Wide = NX * NZ, High = NY + 1;
    /** What the blow does to ``Mine`` and, with ``Theirs`` given, to the other car. False: too slight to leave anything. */
    static bool Meet(const FKerbsideMeeting& M, const FKerbsideCarShell& Mine, const FKerbsideCarShell* Theirs, FKerbsideLanded& OnMine, FKerbsideLanded& OnTheirs);
    /** ``Was`` with the blow put to it, ``Grown`` of it (0..1): the metal goes in by that much of its depth, glass goes half way, a scrape is as long as that. */
    static FKerbsideHarm Add(const FKerbsideHarm& Was, const FKerbsideLanded& Blow, const FKerbsideCarShell& Shell, double Grown = 1.0);
    /** As the drawing reads it: Wide x High places of four. */
    static void Row(const FKerbsideHarm& Harm, const FKerbsideCarShell& Shell, TArray<float>& Out);
    /** How long the metal takes to go in (s): as long as it takes to come so far at that speed, slowing, and never so short that nobody sees it. */
    static double Takes(double DepthM, double ClosingMs);
    /** How far in it is, ``Since`` the blow: quick at first and to a stop. */
    static double Share(double Since, double TakesS);
};
