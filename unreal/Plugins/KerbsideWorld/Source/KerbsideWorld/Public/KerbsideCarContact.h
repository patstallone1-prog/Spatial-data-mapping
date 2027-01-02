#pragma once

#include "CoreMinimal.h"

/** One car as a blow sees it, from above (cm, cm/s, rad/s, kg). */
struct FKerbsideBody2D
{
    FVector2D At = FVector2D::ZeroVector, Ahead = FVector2D(1.0, 0.0), Velocity = FVector2D::ZeroVector;
    double Spin = 0.0, Kg = 1500.0, HalfLong = 230.0, HalfWide = 92.0;
    /** A wall, a pole: it does not give. */
    bool bFixed = false;
    /** It was pushed hard enough to slide: its velocity and spin are its own from here on. */
    bool bPushed = false;
};

/** One car met in a step: how fast they came together and slid along each other, where, and the way the first was pushed. */
struct FKerbsideMet
{
    int32 Other = 0;
    FVector2D Where = FVector2D::ZeroVector, Into = FVector2D::ZeroVector, Slip = FVector2D::ZeroVector;
    double Closing = 0.0;
};

/** A car of the city that was pushed: where it is, by Unreal's own count, till the helper has it there too. */
struct FKerbsideLoose
{
    bool bOn = false;
    FKerbsideBody2D Body;
    double MovedAt = 0.0, ToldAt = -1e9;
};

/**
 * Cars do not go into each other (docs/220-cars.md, "Cars are solid"). All of them are boxes seen from above, and this is the only thing that
 * keeps them apart: the engine's own sweeps are for walls, poles and the street. They knew no weights, and let go of whatever a car already
 * stood in, so that with your foot down you drove through the car you had just hit (1 January 2027). Pure: no engine, no world. The test drives
 * it tick by tick (tests/test_unreal_car_contact.py), built from this very file.
 */
struct KERBSIDEWORLD_API FKerbsideContact
{
    /** So far they may stand in each other (cm): bumpers that touch. A box is a model's, over its mirrors: its doors are ``Mirror`` further in. */
    static constexpr double Let = 3.0, Mirror = 9.0;
    /** A standing car's tires hold it against so much (cm/s2, rad/s2), and slow it by that once it slides. */
    static constexpr double Grip = 620.0, Turns = 4.5;
    /** How much of a blow comes back, and how hard the two rub. */
    static constexpr double Gives = .12, Drags = .35;

    /** The velocities and spins of both the moment after, from one push at ``Where``, ``Into``: the way A is pushed (a unit). False: they are
     *  parting already. ``OutClosing``: how fast they came together along that way. */
    static bool Blow(FKerbsideBody2D& A, FKerbsideBody2D& B, const FVector2D& Where, const FVector2D& Into, double& OutClosing);
    /** Whether they stand in each other: ``Out``, the way for A to be clear of B (a unit), and how far. The way it came in by, where it came in
     *  just now; else the shortest. */
    static bool Within(const FKerbsideBody2D& A, const FKerbsideBody2D& B, FVector2D& Out, double& Deep);
    /** The middle of what of them is in each other. */
    static FVector2D Between(const FKerbsideBody2D& A, const FKerbsideBody2D& B);
    /** ``Me`` goes on by ``Step`` (its own speed for ``Dt`` and what turning about its back wheels adds), now facing ``Ahead``, through none of
     *  ``Others``: each it meets is struck by its weight, and it stands clear of it (between two with no room
     *  for it, they of it). Every one struck is in ``Met`` once, at its hardest. */
    static void Go(FKerbsideBody2D& Me, const FVector2D& Ahead, const FVector2D& Step, double Dt, TArray<FKerbsideBody2D>& Others, TArray<FKerbsideMet>& Met);
    /** A wall had ``Me`` stand still in them: they are the ones to stand clear. True for each that was moved. */
    static bool Give(const FKerbsideBody2D& Me, FKerbsideBody2D& Other);
    /** A pushed car on its tires, ``Dt`` later: slower. Where it goes is Go's. */
    static void Slow(FKerbsideBody2D& Body, double Dt);
    /** Whether a pushed car is still Unreal's to place: it slides, or the helper has it elsewhere (which it is told of till it has). One that is
     *  driven off is the helper's again after three seconds; one that stands never leaps back to where it was. */
    static bool Keeps(const FKerbsideLoose& Loose, const FVector2D& Theirs, const FVector2D& TheirAhead, bool bDrivenOff, double Now);
};
