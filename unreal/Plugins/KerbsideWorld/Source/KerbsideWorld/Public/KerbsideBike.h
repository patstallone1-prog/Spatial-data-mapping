#pragma once

#include "CoreMinimal.h"
#include "KerbsideLiveCity.h"
#include "KerbsideMoves.h"
#include "Subsystems/WorldSubsystem.h"
#include "KerbsideBike.generated.h"

class AKerbsideWalker;
class FJsonObject;
class UStaticMeshComponent;
struct FKerbsideTarget;

/**
 * Bicycles (the owner, 30 December 2026: "let people steal bikes"). Enter or a click beside one asks the city what can be done
 * about it (server/live/bikes.mjs, play-crime.mjs "cycle"); once it is yours to take you sit on it, W and S go and brake, A and
 * D steer, Enter gets off, and it stays standing where you left it. The body is the walker's own, in a captured seat, its hands
 * on the grips and its feet on the pedals as they go round (KerbsideLimbs.h). How it goes is the page's (docs/133, docs/134).
 */
UCLASS()
class KERBSIDEWORLD_API UKerbsideBike : public UTickableWorldSubsystem
{
    GENERATED_BODY()
public:
    virtual void Initialize(FSubsystemCollectionBase& Collection) override;
    virtual void Deinitialize() override;
    virtual void Tick(float) override {}
    virtual TStatId GetStatId() const override;

    static bool IsRiding(const UWorld* World);
    /** play.bike of the city's snapshot: {id}, or none; none, once it had you on one, is off it. */
    void Read(const TSharedPtr<FJsonObject>& Said);
    /** The one there is to take beside you. */
    bool BikeNear(FKerbsideTarget& Out) const;
    /** Off it, or what there is to do about the one beside you. By Enter (``bEnter``): only where it is nearer than a car or a door. */
    bool Use(bool bEnter = false);
    /** On to it: it is yours to take. */
    void Ride(const FString& Id);

    /** How fast it goes a moment later (cm/s): pedalled, braked, or left to roll; no faster than ``Top``. Pure. */
    static float NextSpeed(float Speed, float Go, float Brake, float Top, float Dt);
    /** How fast it comes round (radians a second), the bars full over: quick at a crawl, wide at speed. Pure. */
    static float TurnRate(float Speed);
    /** Where a pedal is, in the bicycle's own space (ahead, right, up; cm), the crank ``Turned`` (radians). Pure. */
    static FVector PedalAt(bool bRight, float Turned);
    /** What a rider holds on to: palms on the grips, the balls of the feet on the pedals (``Stood``: so much of the left foot is on the street),
     *  each place in the bicycle's own space brought to the body's by ``ToBody``. ``Share`` of the way there. Pure. */
    static void HoldsOf(const FKerbsideWear& Wear, float Turned, float Stood, float Share, TFunctionRef<FVector(const FVector&)> ToBody, TArray<FKerbsideTouch, TInlineAllocator<4>>& Out);
    /** Where the hips are over it (ahead, right, up; cm): on the saddle, or slid off its nose to the street. Pure. */
    static FVector HipsOver(float Stood);

    //: As fast as it goes on a road and on a pavement (cm/s).
    static constexpr float RoadCm = 800.f, WalkCm = 500.f;

private:
    /** Before anyone's own tick: the rider's feet and the pedals are of one moment (as UKerbsideMoves::Step). */
    void Step(float DeltaTime);
    void LetGo(AKerbsideWalker* Who);
    void GetOff(bool bTell);
    void Pose(AKerbsideWalker* Who, float Dt);
    void Drop();

    UPROPERTY(Transient) TObjectPtr<AActor> Frame;
    UPROPERTY(Transient) TArray<TObjectPtr<UStaticMeshComponent>> Parts;
    UPROPERTY(Transient) TObjectPtr<AActor> Left;
    TArray<FKerbsideWheel> Wheels;
    FTransform Stands;
    TWeakObjectPtr<AKerbsideWalker> Rider;
    FString On, LeftId;
    TSet<FString> Had;
    FVector From = FVector::ZeroVector;
    float Speed = 0.f, Yaw = 0.f, Steer = 0.f, Lean = 0.f, Pitch = 0.f, Rolled = 0.f, Pedalled = 0.f, Foot = 1.f, For = 0.f, LeftFor = 0.f;
    FDelegateHandle Each;
    bool bTold = false, bWantsOff = false;
};
