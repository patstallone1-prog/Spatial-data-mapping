#pragma once

#include "CoreMinimal.h"
#include "KerbsideCarDrive.h"

/** The player's feet in a car: how far each pedal is down (0..1), and how long it has stood (s). */
struct FKerbsidePedals { float Gas = 0.f, Brake = 0.f, Stood = 0.f; };

/** What is done to a car in a tick: the pedals, the wheel (-1..1, right positive) and the hand brake. */
struct FKerbsideHands
{
    float Forward = 0.f, Back = 0.f, Steer = 0.f;
    bool bHandbrake = false;
    /** Held by something other than you (the map's edge, nobody in it): every wheel braked, and it still steers. */
    bool bHold = false;
    /** A bent car's pull to one side, as so much of the wheel. */
    float Pull = 0.f;
};

/** How a car goes (cm, s, rad; its own frame: ahead and to the right). */
struct FKerbsideCarGoing
{
    float Speed = 0.f, Slide = 0.f, Turn = 0.f;
    /** The steering wheel (-1..1), and the front wheels (rad). */
    float Wheel = 0.f, Front = 0.f;
    FKerbsidePedals Foot;
    /** How hard it is pushed ahead and to the right (cm/s2): what its weight leans by. */
    float Ahead = 0.f, Aside = 0.f;
    /** How far past their hold its front and its back tires are (0: they hold, 1: they slide). */
    float SkidFront = 0.f, SkidBack = 0.f;
};

/**
 * How a car steers, grips and slides (docs/220-cars.md, "On its tires"): two axles, each holding as its tires do -- more the further they are
 * turned out of the way they go, up to a point, and less past it. What an axle can hold is its share of the weight, which moves back on
 * the gas and forward on the brake; what it uses to push or brake it has not got for the bend. So the front runs wide or the back comes round by
 * what the car is and what you do with it, and steering the other way catches it. Pure: no engine, no world; the test drives this very file
 * (tests/test_unreal_car_handling.py).
 */
struct KERBSIDEWORLD_API FKerbsideCarHandling
{
    /** Backwards 15 km/h, all of them. */
    static constexpr float ReverseCm = 420.f;
    /** How far a tire may point away from where it goes before it lets go (rad): front and back. */
    static constexpr float PeakFront = .125f, PeakBack = .115f;
    /** How much of a slide the front wheels follow by themselves, as they do with your hands off the wheel: with the back wheels rolling, and with them locked. */
    static constexpr float Catch = .72f, CatchHand = .25f;

    /** What an axle holds (0..1) ``Slip`` times as far round as where it holds most. Pure, as all of them. */
    static float Bite(float Slip);
    /** What holding forward, back, both or neither does to the pedals in ``Dt``, and which way it is to go (-1, 0, 1). */
    static float Feet(FKerbsidePedals& P, float Speed, float Forward, float Back, float Dt);
    /** The wheel a moment later, turned towards ``Steer`` by the hands, or back to the middle by itself. */
    static float NextWheel(float Wheel, float Steer, float Speed, float Dt, const FKerbsideCarDrive& D = FKerbsideCarDrive());
    /** The tightest bend there is at a speed (1/cm): its lock at a crawl, and what its tires hold past that. */
    static float Bend(float Speed, float WheelbaseCm, const FKerbsideCarDrive& D = FKerbsideCarDrive());
    /** A tick of it. Where it goes: its speed and slide, turned with it, times ``Dt``. */
    static void Step(FKerbsideCarGoing& Is, const FKerbsideHands& Do, float WheelbaseCm, float Dt, const FKerbsideCarDrive& D = FKerbsideCarDrive());
};
