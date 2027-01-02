#pragma once

#include "CoreMinimal.h"
#include "Subsystems/WorldSubsystem.h"
#include "KerbsideVault.generated.h"

class AKerbsideHUD;
class FJsonObject;
class UCanvas;
class UStaticMeshComponent;
class UTexture2D;
struct FKerbsideDoorLeaf;

/** One thing you own, as it is shown in the window. */
struct FKerbsideThing
{
    FString Id, Name, Info, Icon;
    FLinearColor Tint = FLinearColor::Gray;
    int32 N = 0;
    bool bReal = false, bHand = false;
    bool IsThere() const { return !Id.IsEmpty(); }
};

/**
 * Your inventory and your vault (the owner, 2 January 2027; docs/222-inventory-and-vault.md, server/live/vault.mjs). One window:
 * eight places for real things, which Q takes out in their order, and, at the vault, all that you left at home beside them;
 * dragged across, or sent over with a click. The vault itself is a door in an odd corner of your own home, the same leaf as your
 * front door, black behind: it opens with the window and shuts with it. Where it may stand the city says (the plan's own spot for it);
 * here it is seen that there is a wall, and a floor before it.
 */
UCLASS()
class KERBSIDEWORLD_API UKerbsideVault : public UTickableWorldSubsystem
{
    GENERATED_BODY()
public:
    static UKerbsideVault* In(const UWorld* World);
    virtual void Tick(float DeltaTime) override;
    virtual void Deinitialize() override;
    virtual TStatId GetStatId() const override;

    /** The snapshot's ``play.things`` ({n, vault} while the window is up) and ``play.vault`` ({building, v, spots, open}). */
    void Read(const TSharedPtr<FJsonObject>& Things, const TSharedPtr<FJsonObject>& Vault);
    bool IsOpen() const;
    void DrawOn(AKerbsideHUD* Hud, UCanvas* Canvas);
    /** The button went down on one of its zones (Zone below), or on its own ground. */
    void Pressed(const FString& What);
    bool KeyDown(const struct FKeyEvent& Event);
    void Scroll(float By);

    /** What a drag from one zone to another asks of the city, or a click (``To`` the same): the act and its fields, or an empty act for
     *  nothing. Zones: "p3" a place, "k1" one of the other things on you, "s7" one in the vault, "K" and "S" the ground of those two. Pure. */
    static FString AskFor(const FString& From, const FString& To, bool bVault, const TArray<FKerbsideThing>& Places, const TArray<FKerbsideThing>& Pockets, const TArray<FKerbsideThing>& Stored, FString& OutFields);
    /** Whether what was met, so far off (cm; below 0 for nothing), is one flat wall about where it should be; ``OutFace`` how far off it is. Pure. */
    static bool IsWall(const TArray<double>& Far, double Want, double& OutFace);
    /** A leaf like ``Of`` (a front door's, ``Into`` its house) hung on a wall's face at ``At``, the wall behind it, ``Out`` the way out of it. Pure. */
    static FKerbsideDoorLeaf LeafOn(const FKerbsideDoorLeaf& Of, const FVector2D& Into, const FVector& At, const FVector2D& Out, float WideCm);

private:
    struct FSpot { FVector2D At, Out; float Rise = 0.f, Wide = 100.f; };
    void Ask(const FString& Act, const FString& Fields = FString());
    void Take(const TSharedPtr<FJsonObject>& Told);
    void WantPictures();
    void Leave();
    void Drop();
    void Say(const FString& What);
    void LetGo();
    void TryDoor();
    bool Hang(const FSpot& On, float Floor);
    void TakeDoor();
    void TellDoor(bool bFound, const FVector& At, const FVector2D& Out);

    // The window.
    TArray<FKerbsideThing> Places, Pockets, Stored;
    TArray<TPair<FBox2D, FString>> Zones;
    TSharedPtr<class IInputProcessor> Typist;
    FString Title, Line, Empty, Said, Grabbed;
    FVector2D GrabbedAt = FVector2D::ZeroVector, Finger = FVector2D::ZeroVector;
    int32 Number = 0, Asked = 0, InHand = INDEX_NONE;
    float At = 0.f, To = 0.f, Long = 0.f, Seen = 1.f;
    double SaidAt = -100.0, AgainAt = -100.0, CameAt = -100.0;
    bool bVault = false, bLeft = false, bTold = false, bFreed = false;
    TSet<FString> Wanted;
    UPROPERTY(Transient) TMap<FString, TObjectPtr<UTexture2D>> Cards;

    // The door.
    FString Building;
    int32 Version = -1, Misses = 0;
    TArray<FSpot> Spots;
    TWeakObjectPtr<AActor> Keeper;
    UPROPERTY(Transient) TArray<TObjectPtr<UStaticMeshComponent>> Leaves;
    TSharedPtr<FKerbsideDoorLeaf> Leaf;
    FVector2D LeafInto = FVector2D::ZeroVector;
    float LeafYaw = 0.f, Angle = 0.f, SinceTry = 0.f;
    bool bDoorOpen = false, bDone = false;
};
