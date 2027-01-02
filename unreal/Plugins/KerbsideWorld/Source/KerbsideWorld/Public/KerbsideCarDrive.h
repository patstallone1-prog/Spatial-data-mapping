#pragma once

#include "CoreMinimal.h"
#include "KerbsideCarCrush.h"

/** What one car of the city's table does (docs/city/rules.json vehicles.cars, docs/city/cars.mjs drivenBy, docs/220-cars.md), in cm, s
 *  and kg. As it stands here it is everybody's: a family car's, for a car the helper has no row for. */
struct FKerbsideCarDrive
{
    FString Name;
    /** The most it does, its pull from a stand (cm/s2), and what is left of that at speed: its power for its weight (cm2/s3). */
    float TopCm = 2000.f, PushCm = 340.f, PowerCm = 340000.f;
    /** What its tires hold, braking and round a bend (cm/s2). */
    float BrakeCm = 830.f, GripCm = 850.f;
    /** How far its front wheels turn (rad), and how quickly (1: everybody's). */
    float Lock = .6f, Wheel = 1.f;
    /** How much of its pull is its back wheels' (0: front wheels, 1: back), how much of its weight is on the front ones, and how high that
     *  weight is (cm): which end lets go first, and when (KerbsideCarHandling.h). */
    float Back = 0.f, Nose = .58f, HighCm = 54.f;
    float Kg = 1500.f;
    int32 Mph = 45;
    /** Its body, as a crash has it. */
    FKerbsideCarShell Shell;
};
