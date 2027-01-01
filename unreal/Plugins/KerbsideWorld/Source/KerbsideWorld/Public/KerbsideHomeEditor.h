#pragma once

#include "CoreMinimal.h"
#include "Camera/CameraComponent.h"
#include "Engine/EngineTypes.h"
#include "Subsystems/WorldSubsystem.h"
#include "KerbsideHomeEditor.generated.h"

class AKerbsideHUD;
class FJsonObject;
class UCanvas;
class UMaterialInterface;
class UPrimitiveComponent;
class UStaticMesh;
class UStaticMeshComponent;
class UTexture2D;

/** A camera that sees nothing nearer than it is told: the floors over the one that is looked at are cut away. */
UCLASS()
class KERBSIDEWORLD_API UKerbsideCutCamera : public UCameraComponent
{
    GENERATED_BODY()
public:
    virtual void GetCameraView(float DeltaTime, FMinimalViewInfo& DesiredView) override { Super::GetCameraView(DeltaTime, DesiredView); DesiredView.PerspectiveNearClipPlane = CutCm; }
    float CutCm = 10.f;
};

/**
 * Your own home, changed: what stands in it, seen from straight above (docs/217-home-editor.md). The city says what there is and
 * what may stand where (server/live/home-editor.mjs); here it is drawn and pointed at.
 *
 * A home's rooms are in the map joined with its neighbours' into one model a block. So in your own home what stands in the rooms is left out of that model
 * (its material draws nothing in the boxes told of: tools/unreal/home_pieces_setup.py) and stands there as pieces of its own, whenever
 * you are about and not only in here: what you changed is what you walk in on.
 *
 * The view: a camera looking straight down whose near plane lies under the ceiling, which cuts floor after floor open. First the
 * whole floor; a room picked, that room alone, with ten things that go in it, every kind there is and a field to search in.
 *   Kerbside.HomeEditor [room <n>] | [floor <n>] | [pick <n>] | [offer <words>] | [light <lux>] | [close]
 */
UCLASS()
class KERBSIDEWORLD_API UKerbsideHomeEditor : public UTickableWorldSubsystem
{
    GENERATED_BODY()
public:
    static UKerbsideHomeEditor* In(const UWorld* World);
    virtual void Tick(float DeltaTime) override;
    virtual TStatId GetStatId() const override;
    virtual void Deinitialize() override;

    /** What the city tells of your home (play.rooms): which, how often it was changed, and whether it is to be opened. */
    void Read(const TSharedPtr<FJsonObject>& Told);
    bool IsUp() const { return bUp; }
    void Open();
    void Close();
    /** A step back: what is picked, then the room, then out. */
    void Back();
    void DrawOn(AKerbsideHUD* Hud, UCanvas* Canvas);
    /** The pointer pressed: on one of its buttons, or anywhere on the picture. */
    void Pressed(const FString& What, const FString& Id, const FVector2D& At);
    bool KeyDown(const struct FKeyEvent& Event);
    void Command(const TArray<FString>& Args);
    /** (For a look at it: you, a step inside your own door.) False while the door is not here. */
    bool StandInside();

    struct FView { FVector Eye = FVector::ZeroVector; double Yaw = 0.0, Focal = 1.0; FVector2D Middle = FVector2D::ZeroVector; };
    /** Where on the screen a place in the world is, and the place at a height under a point of the screen, seen from straight above. Pure. */
    static FVector2D ToScreen(const FView& View, const FVector& At);
    static FVector2D ToWorld(const FView& View, const FVector2D& At, double Z);
    /** The rooms' floor: the door's as the export has it, or what was met there if that is the rooms' own and close to it. Pure. */
    static double RoomFloor(double Door, double Met, bool bRooms);
    static bool InRing(const TArray<FVector2D>& Ring, const FVector2D& At);
    /** The stretches of a level line at ``Y`` that lie in ``Ring``, from left to right. Pure. */
    static void Across(const TArray<FVector2D>& Ring, double Y, TArray<double, TInlineAllocator<16>>& Out);
    /** How a piece stands whose model the import turned by ``ImportYaw`` about the upright. Pure. */
    static FTransform Stand(const FVector& At, float Yaw, const FVector& Scale, float ImportYaw);

private:
    struct FRoom { FString Id, Name; TArray<FVector2D> Ring; bool bCan = true; };
    struct FFloor { int32 Level = 0; double Z = 0.0, High = 300.0; TArray<FRoom> Rooms; };
    struct FItem { FString Id, Name, Kind, On; FVector At = FVector::ZeroVector; double W = 0.0, D = 0.0, H = 0.0; float Yaw = 0.f; bool bMove = false, bSwap = false, bSize = false; TArray<FVector2D> Ring() const; };
    struct FOffer { FString Id, Name; TObjectPtr<UTexture2D> Picture; double W = 0.0, D = 0.0, H = 0.0; };
    struct FPiece { FString Id, Mesh; FVector At; float Yaw; FVector Scale; };

    void Ask(const FString& Op, const FString& Fields, TFunction<void(const TSharedPtr<FJsonObject>&)> Then);
    void Do(const FString& Op, const FString& Fields);
    void Enter(const FString& Room);
    void Offer(const FString& Fields);
    void Tell(const FString& Words);
    void Pick(const FString& Id);
    const FFloor* Here() const { return Floors.IsValidIndex(Floor) ? &Floors[Floor] : nullptr; }
    const FRoom* Room() const;
    const FItem* Picked() const;
    /** The camera over what is looked at, moved there over a moment. */
    void Aim(float Dt, bool bNow);
    void Look(bool bOn);
    void Drag();
    double CutZ() const;

    // What was changed, in the world.
    void FindFloor();
    void Fetch();
    void Build(const TSharedPtr<FJsonObject>& Told);
    void Show();
    void Mask();
    void PutBack();
    bool Blocks(TArray<UStaticMeshComponent*>& Out) const;
    static UStaticMesh* ModelOf(const FString& Name);
    AActor* Holder();
    /** The ten, photographed from above in a row: a picture of each on its card. */
    /** The picture on a card (the city sends it, a JPEG), made once. */
    UTexture2D* CardOf(const FString& Mesh, const FString& Jpeg);

    TSharedPtr<class IInputProcessor> Typist;
    FString Building, RoomId, PickedId, Typed, Said, KindOn;
    FVector DoorAt = FVector::ZeroVector;
    FVector2D DoorIn = FVector2D::ZeroVector;
    double FloorZ = 0.0;
    int32 Floor = 0, KindPage = 0, Version = 0, Drawn = 0, Asked = -1, Wanted = 0;
    float SaidFor = 0.f, SinceLook = 1.f, UpFor = 0.f;
    bool bUp = false, bOpening = false, bFloorKnown = false, bDoorTold = false, bFetching = false, bReplacing = false, bEditing = false, bBusy = false, bMasked = false;
    TArray<FFloor> Floors;
    TArray<FItem> Items;
    TArray<FOffer> Offers;
    TArray<TPair<FString, FString>> Kinds;

    /** Being dragged: 1 moved, 2 turned, 3 to 6 stretched by a corner. */
    int32 Dragging = 0;
    FVector2D DragFrom = FVector2D::ZeroVector, DragTo = FVector2D::ZeroVector;
    FItem Ghost;
    bool bDragged = false;

    FView View;
    FVector2D ScreenSize = FVector2D(1600.0, 900.0);
    TWeakObjectPtr<AActor> Eye, ViewBefore;
    TWeakObjectPtr<class APawn> Hidden;
    UPROPERTY(Transient) TObjectPtr<UKerbsideCutCamera> Camera;
    UPROPERTY(Transient) TObjectPtr<class UDirectionalLightComponent> Lamp;
    TMap<TWeakObjectPtr<UPrimitiveComponent>, float> Drawing;     // (how far each was drawn, before)

    TWeakObjectPtr<AActor> Keeper;
    TArray<FPiece> Pieces;
    TArray<float> Cuts;
    TArray<TPair<float, TArray<float>>> Solids;     // (boxes by how they are turned)
    TArray<FVector2D> Foot;
    TSharedPtr<struct FStreamableHandle> Coming;
    UPROPERTY(Transient) TArray<TObjectPtr<UPrimitiveComponent>> Parts;
    UPROPERTY(Transient) TObjectPtr<UTexture2D> Boxes;
    /** (A material of its own had each of these slots, or none: the mesh's. What was there is held in Were.) */
    struct FMasked { TWeakObjectPtr<UStaticMeshComponent> Component; TArray<TPair<int32, TWeakObjectPtr<UMaterialInterface>>> Slots; };
    UPROPERTY(Transient) TArray<TObjectPtr<UMaterialInterface>> Were;
    TArray<FMasked> Masked;
    TWeakObjectPtr<UPrimitiveComponent> SolidsOff;

    UPROPERTY(Transient) TMap<FString, TObjectPtr<UTexture2D>> Cards;
};
