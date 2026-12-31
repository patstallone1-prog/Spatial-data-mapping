#pragma once

#include "CoreMinimal.h"
#include "Subsystems/WorldSubsystem.h"
#include "KerbsideSmall.generated.h"

/**
 * A test that needs one corner of the city loads one corner: ``-KerbsideSmall=<metres>`` (docs/202-small-tests.md).
 *
 * Squares are read only so far from wherever the player is (a tour's stop), rooms by the same share of their own ring; nothing
 * is made ready ahead; the far stand-ins are never read and the far city is taken out; people have bodies no further off than
 * that, and fewer of them. A tour begins as soon as all of it is in, not after its fixed minute. For looking at one thing or
 * trying a rule; never for judging loading, memory, or how fast the city runs.
 *
 * In every run, small or not, the log says once how long the start took and what the game held by then ("Kerbside start:").
 */
UCLASS()
class KERBSIDEWORLD_API UKerbsideSmall : public UTickableWorldSubsystem
{
    GENERATED_BODY()

public:
    /** How far, in metres; 0: the whole city. Never under LeastMetres: the ground under a camera behind the player. */
    static float Metres();
    static float MetresFrom(const TCHAR* CommandLine);
    /** That distance as a share of the squares' own range: never more than all of it. Pure. */
    static float ShareOf(float Metres, float RangeMetres);
    /** Of ``Most`` people, how many for a ring of so many metres where ``Whole`` is the usual one: at least a few. Pure. */
    static int32 PeopleFor(int32 Most, float Metres, float Whole);
    /** Seconds a tour waits before its first stop: ``Usual``, and in a small test only till the city is in. */
    static float TourAfter(float Usual);

    static constexpr float LeastMetres = 40.f, RangeMetres = 200.f, SmallTourAfter = 6.f;

    virtual void Initialize(FSubsystemCollectionBase& Collection) override;
    virtual void Deinitialize() override;
    virtual void OnWorldBeginPlay(UWorld& World) override;
    virtual void Tick(float DeltaTime) override;
    virtual TStatId GetStatId() const override;

protected:
    virtual bool DoesSupportWorldType(EWorldType::Type Type) const override { return Type == EWorldType::Game; }

private:
    void Shrink(class APlayerController& Player) const;
    FDelegateHandle Joined;
    bool bTold = false;
    float InFor = 0.f;
};
