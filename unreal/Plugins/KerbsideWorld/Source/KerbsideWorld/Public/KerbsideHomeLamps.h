#pragma once

#include "CoreMinimal.h"
#include "Subsystems/WorldSubsystem.h"
#include "KerbsideHomeLamps.generated.h"

class UPointLightComponent;

/** One lit room's lamp: where, how far it reaches (cm), how late it burns (0 almost every evening, 1 and more never), and whose it is. */
struct FKerbsideHomeLamp { FVector At; float Reach = 400.f; float Burns = 1.f; int32 Home = INDEX_NONE; int32 Index = 0; };

/**
 * The lamps of the new homes (docs/230-homes.md). A few lights for all of them: in the home you are in, the rooms round you; of an
 * evening, rooms of the homes you pass, more at nine than at midnight. A light comes up and goes out slowly, and from nothing where
 * it is furthest, so that none is seen to start. Only those of the home you are in cast shadows (soft ones): walls stop them.
 */
UCLASS()
class KERBSIDEWORLD_API UKerbsideHomeLamps : public UTickableWorldSubsystem
{
    GENERATED_BODY()
public:
    static constexpr int32 Most = 10, MostOwn = 6;
    /** From how far before a home its light knows its walls, and from how far it forgets them. */
    static constexpr double ShadeCm = 1800.0, UnshadeCm = 2600.0;
    static constexpr double FarCm = 5500.0, FullCm = 3800.0, RoomsCm = 900.0;
    virtual void Tick(float Dt) override;
    virtual TStatId GetStatId() const override;

    /** Whether a point is in a home that has these lamps: the one lamp that went with you (UKerbsideDoorways) stays out of it. */
    static bool Lights(const UWorld* World, const FVector& Point);
    /** The share of homes' rooms that are lit at an hour, 0 to 24. Pure. */
    static float ShareLit(float Hour);
    /** How much of its light one seen from the street gives, by how far it is. Pure. */
    static float FromAfar(double Cm);
    /** Which lamps burn: first those of the home you are in, on your storey and near; then, in the dark, those of other homes. At most ``Most``, the nearest. Pure. */
    static TArray<int32> Burning(const TArray<FKerbsideHomeLamp>& Lamps, const FVector& Feet, int32 InHome, float Share, float Night);

private:
    struct FLight { TWeakObjectPtr<UPointLightComponent> Component; int32 Home = INDEX_NONE, Index = 0; float Now = 0.f, Goal = 0.f; };
    TArray<FLight> All;
    TWeakObjectPtr<AActor> Keeper;
    TWeakObjectPtr<class UPostProcessComponent> Room;
    bool bInside = false;
    float Within = 0.f;
    AActor* Keep();
    /** The eye in a home's rooms: brighter and warmer than the street's. */
    void Eye(float Dt, bool bIn, float Night);
    /** Walls, floors and ceilings that only the indirect light sees: of the home you are in or before, one home at a time. */
    void Shade(int32 Home);
    TArray<TWeakObjectPtr<class UInstancedStaticMeshComponent>> Shading;
    int32 Shaded = INDEX_NONE;
    float NightNow = 0.f;
    TWeakObjectPtr<class AKerbsideStreetLights> Street;
    TWeakObjectPtr<class AKerbsideCelestialSky> Sky;
    float Until = 0.f;
};
