#pragma once

#include "CoreMinimal.h"
#include "Camera/CameraComponent.h"
#include "Engine/EngineTypes.h"
#include "Subsystems/WorldSubsystem.h"
#include "KerbsideHomeEditor.generated.h"

class AKerbsideHUD;
class FJsonObject;
class UCanvas;
class UMaterialInstanceDynamic;
class UMaterialInterface;
class UPrimitiveComponent;
class UStaticMesh;
class UStaticMeshComponent;
class UTexture2D;

/**
 * A camera that looks straight down through a lens moved to the side, as a camera for buildings has it: what it sees it sees slantwise, and the
 * plane it cuts the house open at stays level all the same. Nothing over that plane is seen: the floors and the roof over the one looked at.
 */
UCLASS()
class KERBSIDEWORLD_API UKerbsideCutCamera : public UCameraComponent
{
    GENERATED_BODY()
public:
    virtual void GetCameraView(float DeltaTime, FMinimalViewInfo& DesiredView) override { Super::GetCameraView(DeltaTime, DesiredView); DesiredView.PerspectiveNearClipPlane = CutCm; DesiredView.OffCenterProjectionOffset = Shift; }
    float CutCm = 10.f;
    /** How far the lens is moved, in halves of the picture. */
    FVector2D Shift = FVector2D::ZeroVector;
};

/**
 * Your own home, changed: what stands in it, seen slantwise from above (docs/217-home-editor.md). The city says what there is and
 * what may stand where (server/live/home-editor.mjs); here it is drawn and pointed at.
 *
 * A home's rooms are in the map joined with its neighbours' into one model a block. So in your own home what stands in the rooms is left out of that model
 * (its material draws nothing in the boxes told of: tools/unreal/home_pieces_setup.py) and stands there as pieces of its own, whenever
 * you are about and not only in here: what you changed is what you walk in on.
 *
 * The view: from 62 degrees over the floor, cut open under the ceiling, the walls towards you left out (the rooms' masters do it,
 * M_KerbsideHome3). First the whole floor; a room picked, that room in its colours and those round it gray, with ten things that go in
 * it, every kind there is and a field to search in.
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
    /** The code (Kerbside.EditHome): the home you stand in or before, whoever lives there. */
    void Any();
    /** (For a look at it: you, a step inside your own door.) False while the door is not here. */
    bool StandInside();

    /** An eye over the floor; ``Middle`` is where on the screen the place right under it would be, far off the picture as it is seen slantwise. */
    struct FView { FVector Eye = FVector::ZeroVector; double Yaw = 0.0, Focal = 1.0; FVector2D Middle = FVector2D::ZeroVector; };
    /** How far to the side the eye is, for each metre it is over the floor: 51 degrees over it. */
    static constexpr double Slant = .81;
    /** The view that has ``Points`` in ``Free``, as large as they go in, looked at along ``Up`` from over ``Ground``. Pure. */
    static FView Fit(const TArray<FVector>& Points, const FVector2D& Up, const FBox2D& Free, double Focal, double Ground);
    /** The height at which what is under a point of the screen first meets an upright block (its four corners, from ``Low`` to ``High``), or less than ``Low``. Pure. */
    static double Meets(const FView& View, const FVector2D& At, const TArray<FVector2D>& Ring, double Low, double High);
    /** The outline round some points. Pure. */
    static TArray<FVector2D> Round(TArray<FVector2D> Points);
    /** Where on the screen a place in the world is, and the place at a height under a point of the screen. Pure. */
    static FVector2D ToScreen(const FView& View, const FVector& At);
    static FVector2D ToWorld(const FView& View, const FVector2D& At, double Z);
    /** The rooms' floor: the door's as the export has it, or what was met there if that is the rooms' own and close to it. Pure. */
    static double RoomFloor(double Door, double Met, bool bRooms);
    static bool InRing(const TArray<FVector2D>& Ring, const FVector2D& At);
    /**
     * A side of a room as the picture has it: ``Keep`` 1 its wall stands whole (it is behind the room in hand), 0 it ends low, -1 it ends
     * low and what is a step from it does not (stairs). ``bFar``: it is behind the room in hand, whole or not.
     */
    struct FSide { FVector2D A, B, In; bool bOwn = false, bFar = false; int32 Keep = 0; };
    static TArray<FSide> Sides(const TArray<FVector2D>& Ring, const FVector2D& Up, bool bOwn, bool bAlone, bool bHole = false, bool bStairs = false);
    /** Whether a room lies all inside another: a toilet in the corner of an office, drawn round without leaving it out. Pure. */
    static bool IsWithin(const TArray<FVector2D>& Ring, const TArray<FVector2D>& Other);
    /** Whether the wall ``At`` is in, or hangs on, stands whole. Pure; the masters do as much for the wall itself (surfaces_setup.py HOME_HLSL). */
    static bool IsWhole(const TArray<FSide>& Sides, const FVector2D& At, bool bFarIsEnough = false);
    /** The stretches of a level line at ``Y`` that lie in ``Ring``, from left to right. Pure. */
    static void Across(const TArray<FVector2D>& Ring, double Y, TArray<double, TInlineAllocator<16>>& Out);
    /** How a piece stands whose model the import turned by ``ImportYaw`` about the upright. Pure. */
    static FTransform Stand(const FVector& At, float Yaw, const FVector& Scale, float ImportYaw);

private:
    struct FRoom { FString Id, Name; TArray<FVector2D> Ring; bool bCan = true; FVector2D From = FVector2D(0.0, -1.0); };
    /** A piece of wall: its two ends, along its middle; half its thickness; whether it is a doorway, with wall over it only. */
    struct FWall { FVector2D A, B; double Half = 5.0; bool bWay = false; };
    struct FFloor { int32 Level = 0; double Z = 0.0, High = 300.0; TArray<FRoom> Rooms; TArray<FWall> Walls; FVector2D From = FVector2D(0.0, -1.0); };
    struct FItem { FString Id, Name, Kind, On; FVector At = FVector::ZeroVector; double W = 0.0, D = 0.0, H = 0.0; float Yaw = 0.f; bool bMove = false, bSwap = false, bSize = false; TArray<FVector2D> Ring() const; };
    struct FOffer { FString Id, Name; TObjectPtr<UTexture2D> Picture; double W = 0.0, D = 0.0, H = 0.0; };
    struct FPiece { FString Id, Mesh; FVector At; float Yaw; FVector Scale; FString Room, On; double High = 0.0; };

    void Ask(const FString& Op, const FString& Fields, TFunction<void(const TSharedPtr<FJsonObject>&)> Then);
    void Do(const FString& Op, const FString& Fields);
    void Enter(const FString& Room);
    void Offer(const FString& Fields);
    void Tell(const FString& Words);
    void Pick(const FString& Id);
    const FFloor* Here() const { return Floors.IsValidIndex(Floor) ? &Floors[Floor] : nullptr; }
    const FRoom* Room() const;
    const FRoom* RoomAt(const FVector2D& At) const;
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
    /** The picture's own look: what is gray, what is left out, what is not drawn at all. With the editor shut, all as it is. */
    void Dress();
    void Hide();
    /** The editor's own light in place of the city's, and back. */
    void Light(bool bOn);
    /** The low walls as solid blocks, and what closes the whole ones at their top. */
    void Build();
    /** Whether a piece is to be seen where it is: what hangs is, on the walls behind the room in hand; the others are seen from another side. */
    bool Hangs(const FString& On, const FVector2D& At) const;
    void Dressed(class UMaterialInstanceDynamic* Own, int32 Walls) const;
    /** To the room before or after, or the one over or under this. */
    void Step(int32 Rooms, int32 Levels);
    FVector2D Along() const;
    const FItem* Under(const FVector2D& At, double& OutZ) const;
    bool Blocks(TArray<UStaticMeshComponent*>& Out, bool bWalls) const;
    static UStaticMesh* ModelOf(const FString& Name);
    /** Where a piece's model is: the kit's with the editor, the new homes' with them. */
    static FString PackageOf(const FString& Name);
    AActor* Holder();
    /** The picture on a card (the city sends it, a JPEG), made once. */
    UTexture2D* CardOf(const FString& Mesh, const FString& Jpeg);

    TSharedPtr<class IInputProcessor> Typist;
    FString Building, RoomId, PickedId, Typed, Said, KindOn;
    FVector DoorAt = FVector::ZeroVector;
    FVector2D DoorIn = FVector2D::ZeroVector;
    double FloorZ = 0.0;
    int32 Floor = 0, Turns = 0, Sought = 0, KindPage = 0, Version = 0, Drawn = 0, Asked = -1, Wanted = 0;
    float WantFor = 0.f, SaidFor = 0.f, SinceLook = 1.f, UpFor = 0.f;
    bool bUp = false, bOpening = false, bFloorKnown = false, bDoorTold = false, bFetching = false, bReplacing = false, bEditing = false, bBusy = false, bWholeHome = false, bMasked = false, bDressed = false;
    TArray<FFloor> Floors;
    TArray<FItem> Items;
    TArray<FOffer> Offers;
    TArray<TPair<FString, FString>> Kinds;

    /** Being dragged: 1 moved, 2 turned, 3 to 6 stretched by a corner. */
    int32 Dragging = 0;
    FVector2D DragFrom = FVector2D::ZeroVector, DragTo = FVector2D::ZeroVector;
    FItem Ghost;
    double GrabZ = 0.0;
    bool bDragged = false;

    FView View;
    FVector2D ScreenSize = FVector2D(1600.0, 900.0);
    TWeakObjectPtr<AActor> Eye, ViewBefore;
    TWeakObjectPtr<class APawn> Hidden;
    UPROPERTY(Transient) TObjectPtr<UKerbsideCutCamera> Camera;
    UPROPERTY(Transient) TArray<TObjectPtr<class UDirectionalLightComponent>> Lamps;
    UPROPERTY(Transient) TObjectPtr<class UTextureCube> Even;
    UPROPERTY(Transient) TArray<TObjectPtr<UStaticMeshComponent>> Blocked;      // (the low walls)
    /** The city's lights as they were: which channels each shone on, and the sky's own. */
    TMap<TWeakObjectPtr<class ULightComponent>, uint8> Shone;
    TArray<TWeakObjectPtr<class USkyLightComponent>> Skies;
    /** Whether the haze, the sky and the clouds are left out of the picture, and which were in it. */
    bool bNoAir = false;
    uint8 Air = 0;
    TMap<TWeakObjectPtr<UPrimitiveComponent>, float> Drawing;     // (how far each was drawn, before)

    TWeakObjectPtr<AActor> Keeper;
    TArray<FPiece> Pieces;
    TArray<float> Cuts;
    TArray<TPair<float, TArray<float>>> Solids;     // (boxes by how they are turned)
    TArray<FVector2D> Foot;
    TSharedPtr<struct FStreamableHandle> Coming;
    UPROPERTY(Transient) TArray<TObjectPtr<UPrimitiveComponent>> Parts;
    UPROPERTY(Transient) TObjectPtr<UTexture2D> Boxes;
    /** The sides of the floor's rooms, for the masters (HomeSides), and the plain gray of what is out of reach. */
    UPROPERTY(Transient) TObjectPtr<UTexture2D> SidesMap;
    UPROPERTY(Transient) TObjectPtr<UMaterialInterface> Gray;
    UPROPERTY(Transient) TObjectPtr<UMaterialInstanceDynamic> Dull;      // (that gray, on the pieces of the other rooms)
    UPROPERTY(Transient) TObjectPtr<UStaticMeshComponent> Plate;
    TArray<FSide> Seen;
    FString DressedAs;
    float SinceHide = 1.f;
    /** (A material of its own had each of these slots, or none: the mesh's. What was there is held in Were.) */
    struct FMasked { bool bWalls = false; TWeakObjectPtr<UStaticMeshComponent> Component; TArray<TPair<int32, TWeakObjectPtr<UMaterialInterface>>> Slots; };
    /** What of the home a model of the map is: 0 what stands in it, 1 its walls and floors, 2 the house's own shell. */
    static int32 WallsOf(const FMasked& M);
    UPROPERTY(Transient) TArray<TObjectPtr<UMaterialInterface>> Were;
    TArray<FMasked> Masked;
    TWeakObjectPtr<UPrimitiveComponent> SolidsOff;

    UPROPERTY(Transient) TMap<FString, TObjectPtr<UTexture2D>> Cards;
};
