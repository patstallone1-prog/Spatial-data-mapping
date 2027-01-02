#pragma once

#include "CoreMinimal.h"
#include "Subsystems/WorldSubsystem.h"
#include "KerbsideGlass.generated.h"

class AKerbsideHUD;
class AKerbsideWalker;
class FJsonObject;
class UBoxComponent;
class UCanvas;
class UStaticMesh;
class UStaticMeshComponent;

/**
 * Broken glass and what is thrown at it (docs/174-crime-in-unreal.md). The sidecar says which panes
 * something has happened to, what lies about and what was thrown (server/live/play-glass.mjs); this
 * shows it with imported models (tools/unreal/crime_setup.py, unreal/assets/crime):
 *
 *   the pane        is cut out of its tile's glass by its own rectangle (MPC_KerbsideHoles, read by the
 *                   glass material), and the same pane, fractured, is stood there: the pieces inside
 *                   the hole fall as bodies and then lie still, the others stay in the frame
 *   boards          are the pier's planks across it; then nothing: the tile's own glass again
 *   neither change  is made while the camera can see the pane: that is looked at here, and said
 *   going through   is Space at a hole you fit: over the sill on the captured vault
 *   the glass       of every low pane near you stops a body (a tile's glass has no collision)
 */
UCLASS()
class KERBSIDEWORLD_API UKerbsideGlass : public UTickableWorldSubsystem
{
    GENERATED_BODY()
public:
    virtual void Tick(float DeltaTime) override;
    virtual TStatId GetStatId() const override;

    /** The snapshot's ``play.crime``. */
    void Read(const TSharedPtr<FJsonObject>& Crime);
    void DrawOn(AKerbsideHUD* Hud, UCanvas* Canvas) const;
    /** Space: through the hole in front of the walker, where there is one. */
    bool Climb(AKerbsideWalker* Who);
    bool IsClimbing() const { return Going.IsValid(); }
    /** A left click while the mouse looks about: what lies in front of you picked up. */
    bool PickUp();
    /** Where the nearest thing PickUp would pick up lies; false with none, or your hand full. */
    bool LyingNear(const AKerbsideWalker* Who, FVector& OutAt) const;
    /** A broken frame within reach with glass still in it: R knocks it out. */
    bool CanClear(const AKerbsideWalker* Who) const;
    /** What is in the hand (an item's name), or nothing. */
    const FString& InHand() const { return Hand; }
    /** Something of the project's own models, by its item's name; null where there is none. */
    UStaticMesh* ModelOf(const FString& Item);
    /** The model on the shops' shelves by its name (``ph-handsaw_wood``), or null. */
    UStaticMesh* GoodsModel(const FString& Asset);

    /** The first ``N`` boards over a broken pane, as they are when it is boarded: an actor of their own (UKerbsideWork). */
    AActor* BoardsUpTo(const FString& Id, int32 N);

    struct FPane
    {
        FString Id, State, Kind, Next;
        FVector At = FVector::ZeroVector;
        float W = 0.f, H = 0.f, Yaw = 0.f, FloorZ = 0.f, SillCm = 0.f, Ragged = 0.f;
        FVector4 Hole = FVector4(0, 0, 0, 0);
        bool bHole = false, bWay = false, bFresh = false, bToldUnseen = false, bHasFloor = false;
    };
    /** Where a piece of the pane is, from its middle: along it (X) and up (Y), cm. Whether it is one that falls. Pure. */
    static bool Falls(const FVector2D& Piece, const FPane& Pane);
    /** A place on the pane, ``U`` along it and ``V`` up, ``Out`` cm in front. Pure. */
    static FVector On(const FPane& Pane, float U, float V, float Out = 0.f);
    /** How a mesh modelled along x is turned and sized to be the pane. Pure. */
    static FTransform PaneFrame(const FPane& Pane, const FVector2D& ModelCm, float ImportYaw);
    /** The boards over it: how high each one's middle is from the pane's. Pure. */
    static TArray<float> BoardRows(float HighCm, float BoardCm);
    /** Where a throw is after ``T`` seconds. Pure. */
    static FVector ArcAt(const FVector& From, const FVector& Speed, float T) { return From + Speed * T - FVector(0.0, 0.0, 490.5 * T * T); }

    /** Where a thing with these bounds (cm) is, held in a hand: its wrist, the way its fingers go, the way its palm faces. Pure. */
    static FTransform Held(const FVector& Middle, const FVector& Half, const FVector& Hand, const FVector& Along, const FVector& Palm);
    static constexpr int32 HolesMost = 8;

private:
    /** ``Down``: the pieces out of the frame already; ``bMet``: whether the last to go collide yet. */
    struct FBroken { FPane Pane; TSet<FName> Down; bool bMet = true; TWeakObjectPtr<AActor> Actor; TArray<TWeakObjectPtr<UStaticMeshComponent>> Loose; double FellAt = 0.0, UnseenAt = -1.0, ToldAt = -10.0; FString Shown; float ShownRagged = -1.f; };
    struct FThrown { TWeakObjectPtr<UStaticMeshComponent> Part; FVector From, Speed; double At = 0.0; float Seconds = 0.f; bool bThrough = false, bLanded = false; };
    struct FLying { FString Item; FVector At = FVector::ZeroVector; TWeakObjectPtr<UStaticMeshComponent> Part; bool bSeen = false, bStood = false; };

    void Show(FBroken& B);
    void Boards(AActor* A, const FPane& Pane, int32 Most);
    void Settle(FBroken& B);
    void WriteHoles();
    bool CameraSees(const FPane& Pane) const;
    void Fence();
    void Carry(AKerbsideWalker* Who);
    void Keys(float Dt);
    AActor* Holder();
    UStaticMeshComponent* Part(AActor* On, UStaticMesh* Mesh, const FTransform& At, bool bBody);
    TArray<UStaticMesh*> Pieces(const FString& Of);
    float ImportYaw() const;

    TMap<FString, FBroken> Broken;
    TArray<FPane> Low;
    TMap<FString, FLying> Lying;
    TMap<int32, FThrown> Thrown;
    TSet<int32> Flown;
    FString Hand, HandShown, HandGoods;   // (HandGoods: the shelves' model of what is in it, where it has none of its own)
    float HandScale = 1.f;
    TWeakObjectPtr<AActor> Keeper;
    TWeakObjectPtr<UStaticMeshComponent> HandPart;
    TArray<TWeakObjectPtr<UBoxComponent>> Fences;
    UPROPERTY(Transient) TMap<FString, TObjectPtr<UStaticMesh>> Models;
    TWeakObjectPtr<AKerbsideWalker> Going;
    FVector GoFrom = FVector::ZeroVector, GoOver = FVector::ZeroVector, GoTo = FVector::ZeroVector;
    float GoYaw = 0.f;
    double GoAt = 0.0;
    float Charge = -1.f, SinceLook = 0.f, SinceFence = 1.f;
    FVector2D HolesAt = FVector2D(1e9, 1e9);
    bool bHolesDirty = true;
};
