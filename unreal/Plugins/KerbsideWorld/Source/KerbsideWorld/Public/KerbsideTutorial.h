#pragma once

#include "CoreMinimal.h"
#include "Subsystems/WorldSubsystem.h"
#include "KerbsideTutorial.generated.h"

class AKerbsideHUD;
class FJsonObject;
class UCanvas;
class UInstancedStaticMeshComponent;

/**
 * A new player's first minutes, as they are seen (server/live/tutorial.mjs says what and when): a line laid on the ground from
 * where you stand to your own door and on to a chair, a few old planks across it, and what to do next, one thing at a time.
 * Nothing of it stops anybody: the line is only drawn, the planks can be walked round, and with nothing told it is all gone.
 *   Kerbside.Tutorial [go|sit|told|offer|done]   any part of it again
 */
UCLASS()
class KERBSIDEWORLD_API UKerbsideTutorial : public UTickableWorldSubsystem
{
    GENERATED_BODY()
public:
    static UKerbsideTutorial* In(const UWorld* World);
    virtual void Tick(float DeltaTime) override;
    virtual TStatId GetStatId() const override;
    virtual void Deinitialize() override;

    /** What the city tells of it (play.tutorial), or null. */
    void Read(const TSharedPtr<FJsonObject>& Told);
    /** What to do now, drawn with the way to skip it (KerbsidePlay.cpp), as every question of the street is. */
    const FString& Said() const { return Hint; }
    /** (For a look at it: from that part of it, with you where it is.) */
    void Again(const FString& Stage);

    /** Points ``Step`` apart along ``Way``, its corners among them. Pure. */
    static TArray<FVector2D> Along(const TArray<FVector2D>& Way, double Step);
    /** Which of ``Points`` is the first still ahead of somebody at ``At``: past the nearest one. Pure. */
    static int32 Ahead(const TArray<FVector2D>& Points, const FVector2D& At);

    static constexpr double StepCm = 25.0;

    /** Where the planks lie, and whether they do. */
    bool PlanksLie(FVector2D& OutAt) const { OutAt = PlanksAt; return bPlanksPut; }

private:
    bool LayLine(const FVector& Feet);
    void PutPlanks(const FVector& Feet);
    void TakePlanks(bool bNow);
    AActor* Holder();

    TArray<FVector2D> Way, Points;
    TArray<float> Heights;      // (of Points, where the ground was found: the rest are asked again as it comes in)
    FString Hint;
    FVector2D PlanksAt = FVector2D::ZeroVector;
    float PlanksYaw = 0.f, Since = 1.f;
    bool bPlanks = false, bPlanksPut = false, bHeard = false, bPutMe = false;
    int32 Laid = -1;
    TWeakObjectPtr<AActor> Keeper;
    UPROPERTY(Transient) TObjectPtr<UInstancedStaticMeshComponent> Line;
    UPROPERTY(Transient) TArray<TObjectPtr<UPrimitiveComponent>> Planks;
};
