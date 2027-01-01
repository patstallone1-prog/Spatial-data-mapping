#pragma once

#include "CoreMinimal.h"
#include "Subsystems/WorldSubsystem.h"
#include "KerbsideArms.generated.h"

class AKerbsideHUD;
class FJsonObject;
class UCanvas;

/**
 * Robbing, the pistol and being chased, as the player sees them (docs/174-crime-in-unreal.md). The sidecar
 * says what `R` does just now, whether a weapon is in the hand, and how the chase stands
 * (server/live/play-robbery.mjs); this shows the words, sends the key, and aims: the right button
 * raises the pistol, the left fires it, only while the mouse looks about. The moves are captured ones
 * (Aim, Shoot, Reload: tools/unreal/pistol_moves.py), the pistol an imported model.
 */
UCLASS()
class KERBSIDEWORLD_API UKerbsideArms : public UTickableWorldSubsystem
{
    GENERATED_BODY()
public:
    virtual void Tick(float DeltaTime) override;
    virtual TStatId GetStatId() const override;

    /** The snapshot's ``play.crime``. */
    void Read(const TSharedPtr<FJsonObject>& Crime);
    void DrawOn(AKerbsideHUD* Hud, UCanvas* Canvas) const;
    bool IsAiming() const { return bAiming; }
    bool HasPistol() const { return Rounds >= 0; }

    /** The way to a place looked at from the shoulder: the page's heading (X, radians) and how far up (Y). Pure. */
    static FVector2D WayTo(const FVector& From, const FVector& To);
    /** The pistol put in a body's right hand, its barrel the way the hand points; ``ImportYaw`` as every imported model has it. */
    static void InHand(const class USkeletalMeshComponent* Body, class USceneComponent* Pistol, float ImportYaw);
    /** The pistol's own turn, its barrel along ``Barrel`` and its sights towards ``Hint``. Pure. */
    static FQuat Turned(const FVector& Barrel, const FVector& Palm, const FVector& Hint, float ImportYaw);
    /** What R does right here, as it is said ("Hold R: Sweep the pavement"), or nothing. */
    FString Line() const;
    /** The words of it: a prompt's own first, then the glass in a frame, then an empty pistol. Pure. */
    static FString LineFor(const FString& Word, const FString& Needs, const FString& How, bool bClears, bool bEmpty);
    bool HasPrompt() const { return !PromptId.IsEmpty(); }
    /** Seconds as they are read: 4:05. Pure. */
    static FString Clock(int32 Seconds);

private:
    FString PromptId, PromptWord, PromptNeeds, PromptHow, PromptModel;
    bool bPromptDrink = false;
    int32 Rounds = -1, Cars = 0, LeftS = -1;
    bool bAiming = false, bSeen = false, bChased = false;
    double FiredAt = -10.0, LoadedAt = -10.0, AskedAt = -10.0;
};
