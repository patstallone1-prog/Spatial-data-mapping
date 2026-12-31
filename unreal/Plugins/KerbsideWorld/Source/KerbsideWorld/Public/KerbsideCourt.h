#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "KerbsideDoors.h"
#include "KerbsideCourt.generated.h"

class AKerbsideHUD;
class FJsonObject;
class UPointLightComponent;
class USpotLightComponent;
class UStaticMesh;
class UStaticMeshComponent;

/** One way through in the courthouse: a door of one leaf or two, or the low gate in the bar. */
USTRUCT()
struct FKerbsideCourtDoor
{
    GENERATED_BODY()
    /** Where it is and what hangs in it, as a street door is told (KerbsideDoors.h). */
    UPROPERTY() FKerbsideDoor Door;
    UPROPERTY() TArray<TObjectPtr<UStaticMeshComponent>> Drawn;
    float ScaleZ = 1.f, Angle = 0.f, Side = 1.f, Alone = 0.f;
    bool bGate = false, bOpen = false;
};

/**
 * The courthouse, stood up under the city for as long as you are in it (docs/201-court.md). The sidecar says where it
 * is, where its doors and its lamps are, and which chair is yours (server/live/play-court.mjs); this hangs the doors,
 * opens them for you (Enter) and for whoever else walks up to one, shows the way to your chair, and sits you in it.
 * When the hearing begins, and what comes of it, is the city's own business.
 */
UCLASS(NotPlaceable, Transient)
class KERBSIDEWORLD_API AKerbsideCourthouse : public AActor
{
    GENERATED_BODY()
public:
    AKerbsideCourthouse();

    /** Put up once, from the first word of it. */
    void Build(const TSharedPtr<FJsonObject>& Court, float ImportYaw);
    /** What changes while you are in it: the chair that waits for you, and whether one does. */
    void Read(const TSharedPtr<FJsonObject>& Court);
    /** Enter: into your chair, if you are by it; else the door by you, open or shut. */
    void Use();
    /** What Enter does here, or nothing. */
    FString Line() const;
    /** Your chair still waits for you: where it is. */
    bool ChairWaits(FVector& Out) const { Out = Chair; return bChair; }
    virtual void Tick(float DeltaSeconds) override;

    /** How the leaves of a doorway hang: ``Middle`` at the floor, its length along y (``bAcross``) or x. Pure. */
    static TArray<FKerbsideDoorLeaf> LeavesFor(const FVector& Middle, bool bAcross, float WideCm, int32 Leaves);
    /** Which door Enter is for: the nearest to ``Feet`` in reach that is no gate (it opens by itself), or -1. Pure. */
    static int32 DoorAt(const TArray<FKerbsideCourtDoor>& Doors, const FVector& Feet, float ReachCm);

    /** How much of the soft light belongs to a pace step: all of it without the fine bounced light (UKerbsideFramePace,
     *  4 and 5), SoftLeast at the others: the bounced light is gone for a while there too, after every change. Pure. */
    static float SoftFor(int32 Step);
    /** How much there is next: from one to the other in SoftSeconds, too slowly to be seen as a jump. Pure. */
    static float SoftNext(float Now, int32 Step, float Dt);
    static constexpr float SoftLeast = .7f, SoftSeconds = 3.f;

    /** From here your chair can be sat in, and a door is reached (cm). */
    static constexpr float SitCm = 170.f, DoorCm = 230.f;

private:
    UPROPERTY() TArray<FKerbsideCourtDoor> Doors;
    UPROPERTY() TObjectPtr<USpotLightComponent> Beam;
    /** The room's soft light, without shadows, and what each gives in full (lux). */
    UPROPERTY() TArray<TObjectPtr<UPointLightComponent>> Fills;
    TArray<float> FillLux;
    float Soft = 1.f;
    FVector Chair = FVector::ZeroVector;
    float Yaw = 0.f, Glow = 0.f, AskedAt = -10.f;
    bool bChair = false;

    void Hang(FKerbsideCourtDoor& D) const;
    int32 PaceStep() const;
    void ShowSoft();
    const APawn* You() const;
};
