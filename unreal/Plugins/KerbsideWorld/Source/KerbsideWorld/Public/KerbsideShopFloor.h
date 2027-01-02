#pragma once

#include "CoreMinimal.h"
#include "Engine/StreamableManager.h"
#include "KerbsideWorn.h"
#include "Subsystems/WorldSubsystem.h"
#include "KerbsideShopFloor.generated.h"

class AKerbsideHUD;
class FJsonObject;
class UCanvas;
class UInstancedStaticMeshComponent;
class UPhysicsConstraintComponent;
class USkeletalMeshComponent;
class USphereComponent;
class UStaticMesh;
class UStaticMeshComponent;
class UTexture2D;

/** A bag hung on somebody: the strap's top held at their shoulder, the bag itself Unreal's own physics,
 *  so it swings as they walk and hangs heavier as it fills. */
USTRUCT()
struct FKerbsideBagOn
{
    GENERATED_BODY()
    UPROPERTY() TObjectPtr<USphereComponent> Held = nullptr;
    UPROPERTY() TObjectPtr<UStaticMeshComponent> Bag = nullptr;
    UPROPERTY() TObjectPtr<UPhysicsConstraintComponent> Strap = nullptr;
    float Fill = -1.f;
    FVector Was = FVector::ZeroVector;
    /** Where on the shoulder it is held (UKerbsideShopFloor::Seat). */
    FVector Seat = FVector::ZeroVector;
};

/**
 * The shop you are in (docs/173-shopping-in-unreal.md). The city's rules run it (server/live/
 * shop-room.mjs): in at a shop's door, the sidecar is told which, and gives back what stands on its
 * shelves; those are drawn here, an instanced mesh a product, for that shop alone, and let go of on the
 * way out. What you look at within reach is named, with its price and what it does; a click takes
 * it, or for something worn asks whether to try it on. At a till, the list and one button.
 */
UCLASS()
class KERBSIDEWORLD_API UKerbsideShopFloor : public UTickableWorldSubsystem
{
    GENERATED_BODY()
public:
    static UKerbsideShopFloor* In(const UWorld* World);
    /** A thing on a shelf is being looked at: the button takes it. */
    bool IsPointing() const { return Looked != INDEX_NONE; }
    virtual void Tick(float DeltaTime) override;
    virtual TStatId GetStatId() const override;
    virtual void Deinitialize() override;

    /** The snapshot's ``play.shopping``. */
    void Read(const TSharedPtr<FJsonObject>& Told);
    void DrawOn(AKerbsideHUD* Hud, UCanvas* Canvas);
    /** What is pointed at taken, or asked about; false with nothing in reach. */
    bool TakePointed();
    /** The good a tour names, by its product: the nearest one left. */
    int32 GoodOf(const FString& Sku) const;
    /** For a tour with no city to say so: what is worn (place -> piece), and how full a bag is carried (below 0: none). */
    void Pose(const TMap<FName, FString>& Pieces, float Fill) { Outfit = Pieces; bBag = Fill >= 0.f; BagFill = FMath::Max(0.f, Fill); }
    /** For a tour: look at good ``Good`` for ``Seconds``, as the mouse would bring the view to it. */
    void Face(int32 Good, float Seconds) { FaceGood = Good; FaceFor = Seconds; }
    /** For a tour: a clear place to stand within reach of good ``Good``, the nearest to you; false with none. */
    bool Beside(int32 Good, FVector& OutFeet, float& OutYaw) const;
    int32 GoodsShown() const { return Goods.Num() - Gone.Num(); }

    /** Which of ``Middles`` (each ``Radii`` big) the look from ``Eye`` along ``Way`` falls on first, no
     *  further than ``Reach`` from ``Me``; -1 for none. Pure. */
    static int32 Pointed(const TArray<FVector>& Middles, const TArray<float>& Radii, const TSet<int32>& Without, const FVector& Eye, const FVector& Way, const FVector& Me, float Reach);
    /** What a bag weighs, so full (kg). Pure. */
    static float BagKg(float Fill) { return .7f + 6.f * FMath::Clamp(Fill, 0.f, 1.f); }
    /** Which way it hangs from the left shoulder of somebody facing +X: out past the hip by ``Lean`` and a little behind. Pure. */
    static FVector Hangs(double Lean = .14) { return FVector(-.17, -Lean, -1.0).GetSafeNormal(); }
    /** Where a strap lies: up from the shoulder's joint and out from the neck (cm), and its lean; higher and further out over a sweater. Pure. */
    static FVector Seat(bool bThick) { return bThick ? FVector(9.0, 2.0, .22) : FVector(6.0, -3.0, .14); }
    /** Whether somebody's own clothes, or ``Top`` tried on over them, are thick. Pure. */
    static bool IsThick(const FString& Person, const FString& Top) { return Top == TEXT("sweater") || ((Top.IsEmpty() || Top == TEXT("own_top")) && Person == TEXT("female_02")); }
    /** A bag on ``Body``, or none (``bOn`` false), as full as ``Fill``, held at ``At`` (Seat). */
    static void Hang(FKerbsideBagOn& On, USkeletalMeshComponent* Body, bool bOn, float Fill, const FVector& At);
    /** The same for somebody in the street, by the live city's slot for them (no bag: ``Fill`` below 0). */
    void HangOn(int32 Slot, USkeletalMeshComponent* Body, float Fill);

    /** An arm's length, from the middle of you (cm). */
    static constexpr float ReachCm = 190.f;
    /** The card over a piece of clothing: its picture (the owner's three inches by two). */
    static constexpr float CardWide = 288.f, CardHigh = 192.f;

private:
    struct FProduct { FString Sku, Name, Price, Effect, Model; bool bWorn = false; float Scale = 1.f; };
    struct FGood { int32 Product = 0; FVector At = FVector::ZeroVector; float Yaw = 0.f; int32 Instance = INDEX_NONE; };
    struct FLine { FString Text, Price; };

    TArray<FProduct> Products;
    TArray<FGood> Goods;
    TSet<int32> Gone;
    TArray<FLine> Slip;             // the receipt, for some seconds after paying: its rows, top to bottom
    double LaidAt = 0.0;
    int32 FaceGood = INDEX_NONE;
    float FaceFor = 0.f;
    TArray<FVector> Middles;
    TArray<float> Radii;
    UPROPERTY() TObjectPtr<AActor> Shelves;
    UPROPERTY() TArray<TObjectPtr<UInstancedStaticMeshComponent>> Shown;
    UPROPERTY() TArray<TObjectPtr<UStaticMesh>> Kept;
    TArray<TSharedPtr<FStreamableHandle>> Loading;
    FStreamableManager Streamable;

    /** The shop the city has you in (its number there), the one drawn, and what has been asked. */
    int32 Number = 0, Drawn = 0;
    bool bAsking = false, bFetching = false;
    float OutFor = 0.f, SinceLook = 0.f;
    /** The doors the city said no to, and when to ask again: it may only not have heard yet that you walked in. */
    TMap<FString, double> Refused;

    int32 Looked = INDEX_NONE;
    FString CardSku, CardName, CardPrice, Warn, PayWord, Total, Tax;
    int32 CardGood = INDEX_NONE;
    bool bCheckout = false, bConfirm = false, bFreed = false;
    TArray<FLine> Bill;
    UPROPERTY() TMap<FString, TObjectPtr<UTexture2D>> Pictures;

    bool bBag = false;
    float BagFill = 0.f;
    UPROPERTY() FKerbsideWorn Worn;
    TMap<FName, FString> Outfit;
    TArray<TPair<FString, FString>> Closet;   // (what of yours can be put back on: its id, its name)
    UPROPERTY() FKerbsideBagOn Mine;
    UPROPERTY() TArray<FKerbsideBagOn> Theirs;
    TWeakObjectPtr<AActor> Wearer;

    void ComeAndGo(float Dt);
    void Ask(const FString& Body, TFunction<void(const TSharedPtr<FJsonObject>&)> Then);
    void Fetch();
    void Lay(const TSharedPtr<FJsonObject>& Told);
    void Dress(int32 Product, UStaticMesh* Mesh);
    void Show(int32 Good, bool bThere);
    void Clear();
    FTransform Stands(const FGood& Good) const;
    UTexture2D* Picture(const FString& Sku);
    friend class UKerbsideVault;   // (a garment's picture on its tile)
};
