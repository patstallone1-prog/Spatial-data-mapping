#include "KerbsideDoors.h"
#include "KerbsideRoomSolids.h"
#include "KerbsideChoices.h"
#include "KerbsideCrime.h"
#include "KerbsideWork.h"

#include "KerbsideHomeLamps.h"
#include "Camera/PlayerCameraManager.h"
#include "Components/BoxComponent.h"
#include "Components/InstancedStaticMeshComponent.h"
#include "Components/PointLightComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "GameFramework/Character.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GameFramework/PlayerController.h"
#include "PhysicsEngine/BodySetup.h"

namespace
{
    const FName RoomsTag(TEXT("kerbside.rooms"));
    FVector2D Way(float YawDegrees)
    {
        const float A = FMath::DegreesToRadians(YawDegrees);
        return FVector2D(FMath::Cos(A), FMath::Sin(A));
    }
}

AKerbsideDoors::AKerbsideDoors()
{
    RootComponent = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));
    RootComponent->SetMobility(EComponentMobility::Static);
    PrimaryActorTick.bCanEverTick = false;
}

bool AKerbsideDoors::BoxLeaf(UStaticMesh* Mesh)
{
    if (!Mesh) return false;
    Mesh->CreateBodySetup();
    UBodySetup* Body = Mesh->GetBodySetup();
    if (!Body) return false;
    // Not thinner than a door: a gate of bars, a sheet of glass and its handle are one box.
    const FBox Bounds = Mesh->GetBoundingBox();
    const FVector Size = Bounds.GetSize();
    FKBoxElem Box(FMath::Max(4.0, Size.X), FMath::Max(4.0, Size.Y), FMath::Max(4.0, Size.Z));
    Box.Center = Bounds.GetCenter();
    Body->AggGeom.EmptyElements();
    Body->AggGeom.BoxElems.Add(Box);
    Body->CollisionTraceFlag = CTF_UseSimpleAsComplex;
    Body->DefaultInstance.SetCollisionProfileName(TEXT("BlockAll"));
#if WITH_EDITOR
    Body->InvalidatePhysicsData();
    Body->CreatePhysicsMeshes();
    Mesh->MarkPackageDirty();
#endif
    return true;
}

int32 AKerbsideDoors::AddLeafMesh(UStaticMesh* Mesh)
{
    if (!Mesh) return INDEX_NONE;
    UInstancedStaticMeshComponent* Leaves = NewObject<UInstancedStaticMeshComponent>(this, NAME_None, RF_Transactional);
    Leaves->SetupAttachment(RootComponent);
    Leaves->SetMobility(EComponentMobility::Static);
    Leaves->SetStaticMesh(Mesh);
    Leaves->SetCollisionProfileName(TEXT("BlockAll"));
    Leaves->SetGenerateOverlapEvents(false);
    Leaves->CanCharacterStepUpOn = ECB_No;
    AddInstanceComponent(Leaves);
    Leaves->RegisterComponent();
    return Shut.Add(Leaves);
}

int32 AKerbsideDoors::AddDoor(FKerbsideDoor Door)
{
    for (FKerbsideDoorLeaf& Leaf : Door.Leaves)
    {
        Leaf.Instances.Reset();
        const FTransform At = LeafAt(Leaf, Door.Into, 0.f, ImportYaw);
        for (const int32 Part : Leaf.Parts)
            Leaf.Instances.Add(Shut.IsValidIndex(Part) && Shut[Part] ? Shut[Part]->AddInstance(At, true) : INDEX_NONE);
    }
    return Doors.Add(MoveTemp(Door));
}

FTransform AKerbsideDoors::LeafAt(const FKerbsideDoorLeaf& Leaf, const FVector2D& Into, float AngleDegrees, float ImportYaw)
{
    FVector At = Leaf.Hinge;
    float Yaw = Leaf.Yaw;
    if (Leaf.bSliding)
    {
        // Along the front, behind the glass beside it (module 24 swingFrontLeaf).
        const float Slid = FMath::Clamp(FMath::Abs(AngleDegrees) / 80.f, 0.f, 1.f);
        At += FVector(-Way(Leaf.Yaw) * Slid * FMath::Max(0.f, Leaf.WidthCm - 10.f) + Into * FMath::Min(1.f, Slid * 6.f) * 7.0, 0.0);
    }
    else Yaw += Leaf.Swing * AngleDegrees;
    // (Its mesh is as wide along whichever of its own axes the import laid the leaf.)
    const bool bAlongX = FMath::Abs(FMath::Cos(FMath::DegreesToRadians(ImportYaw))) > .5f;
    return FTransform(FRotator(0.f, Yaw + ImportYaw, 0.f), At, FVector(bAlongX ? Leaf.Scale : 1.f, bAlongX ? 1.f : Leaf.Scale, 1.f));
}

FTransform AKerbsideDoors::RampAt(const FKerbsideDoor& Door, FVector& OutHalf)
{
    const FVector Into(Door.Into, 0.0);
    const FVector From = FVector(FVector2D(Door.At), Door.Ramp.Y) - Into * Door.Ramp.X, To = FVector(FVector2D(Door.At), Door.Ramp.Z) + Into * 12.0;
    const FRotator Lies = (To - From).Rotation();
    OutHalf = FVector((To - From).Size() * .5, Door.WidthCm * .5 + 20.0, 5.0);
    return FTransform(Lies, (From + To) * .5 - Lies.Quaternion().GetUpVector() * OutHalf.Z);
}

int32 AKerbsideDoors::Nearest(const TArray<FKerbsideDoor>& Doors, const FVector& Feet, float ReachCm, float& OutCm)
{
    int32 Best = INDEX_NONE;
    OutCm = ReachCm;
    for (int32 I = 0; I < Doors.Num(); ++I)
    {
        // About its height: not the door of the flat over it, or of the house down the hill.
        if (FMath::Abs(Doors[I].At.Z - Feet.Z) > 160.0) continue;
        const float Cm = FVector::Dist2D(Doors[I].At, Feet);
        if (Cm < OutCm) { OutCm = Cm; Best = I; }
    }
    return Best;
}

void AKerbsideDoors::ShowShut(int32 Index, bool bShown)
{
    if (!Doors.IsValidIndex(Index)) return;
    for (const FKerbsideDoorLeaf& Leaf : Doors[Index].Leaves)
    {
        FTransform At = LeafAt(Leaf, Doors[Index].Into, 0.f, ImportYaw);
        // (Shrunk to nothing at its hinge, not removed: the others keep their numbers.)
        if (!bShown) At.SetScale3D(FVector(.001));
        for (int32 P = 0; P < Leaf.Parts.Num(); ++P)
            if (Shut.IsValidIndex(Leaf.Parts[P]) && Shut[Leaf.Parts[P]] && Leaf.Instances.IsValidIndex(P) && Leaf.Instances[P] != INDEX_NONE)
                Shut[Leaf.Parts[P]]->UpdateInstanceTransform(Leaf.Instances[P], At, true, true, true);
    }
}

void AKerbsideDoors::BeginPlay()
{
    Super::BeginPlay();
    if (UKerbsideDoorways* Doorways = GetWorld()->GetSubsystem<UKerbsideDoorways>()) Doorways->Know(this);
}

void AKerbsideDoors::EndPlay(const EEndPlayReason::Type Reason)
{
    if (UWorld* World = GetWorld())
        if (UKerbsideDoorways* Doorways = World->GetSubsystem<UKerbsideDoorways>()) Doorways->Forget(this);
    Super::EndPlay(Reason);
}

FString UKerbsideDoorways::LineFor(const FKerbsideDoor& Door, bool bOpen, bool bInside, bool bWaiting, const FString& Shut)
{
    if (Door.IsGate()) return bOpen ? TEXT("Enter — close the gate") : TEXT("Enter — open the gate");
    if (Door.State == FName(TEXT("no_rooms"))) return TEXT("Locked: nobody is in");
    if (Door.State == FName(TEXT("shell"))) return TEXT("Guests and staff only");
    if (!Door.Opens()) return TEXT("No house interior");
    if (!Shut.IsEmpty() && !bInside && !bOpen) return TEXT("Shut: ") + Shut;
    if (bWaiting) return TEXT("Its rooms are on their way");
    if (bInside) return bOpen ? TEXT("Enter — close the door") : TEXT("Enter — go out");
    if (bOpen) return TEXT("Enter — close the door");
    return Door.Kind == FName(TEXT("shop")) ? TEXT("Enter — go into the shop") : TEXT("Enter — go in");
}

float UKerbsideDoorways::Turn(float Angle, bool bOpen, float Dt, float Open, float PerSecond)
{
    return FMath::Clamp(Angle + (bOpen ? 1.f : -1.f) * PerSecond * Dt, 0.f, Open);
}

float UKerbsideDoorways::SideFor(const FKerbsideDoor& Door, const FVector2D& From)
{
    return FVector2D::DotProduct(From - FVector2D(Door.At), Door.Into) > 0.0 ? -1.f : 1.f;
}

float UKerbsideDoorways::LeafCm(const FKerbsideDoorLeaf& Leaf, float AngleDegrees, const FVector2D& At)
{
    const FVector2D From = At - FVector2D(Leaf.Hinge), Along = Way(Leaf.bSliding ? Leaf.Yaw : Leaf.Yaw + Leaf.Swing * AngleDegrees);
    return (From - Along * FMath::Clamp(FVector2D::DotProduct(From, Along), 0.0, static_cast<double>(Leaf.WidthCm))).Size();
}

void UKerbsideDoorways::Forget(AKerbsideDoors* Tile)
{
    Tiles.Remove(Tile);
    Moving.RemoveAll([Tile](const FMoving& M) { return M.Tile.Get() == Tile || !M.Tile.IsValid(); });
}

UKerbsideDoorways::FMoving* UKerbsideDoorways::Find(const AKerbsideDoors* Tile, int32 Door)
{
    return Moving.FindByPredicate([=](const FMoving& M) { return M.Tile.Get() == Tile && M.Door == Door; });
}

bool UKerbsideDoorways::RoomIn(const FKerbsideDoor& Door) const
{
    // A floor of its rooms a step inside the door: never opened on to nothing.
    if (Door.IsGate()) return true;
    const FCollisionQueryParams Params(SCENE_QUERY_STAT(KerbsideRoomIn), true);
    for (const float In : { 60.f, 110.f })
    {
        const FVector2D At = FVector2D(Door.At) + Door.Into * In;
        TArray<FHitResult> Hits;
        GetWorld()->LineTraceMultiByObjectType(Hits, FVector(At, Door.FloorZ + 60.f), FVector(At, Door.FloorZ - 45.f), FCollisionObjectQueryParams(ECC_WorldStatic), Params);
        for (const FHitResult& Hit : Hits) if (Hit.GetActor() && Hit.GetActor()->ActorHasTag(RoomsTag)) return true;
    }
    return false;
}

void UKerbsideDoorways::Hang(FMoving& M)
{
    AKerbsideDoors* Tile = M.Tile.Get();
    Tile->ShowShut(M.Door, false);
    for (const FKerbsideDoorLeaf& Leaf : Tile->Doors[M.Door].Leaves)
        for (const int32 Part : Leaf.Parts)
        {
            const UInstancedStaticMeshComponent* Like = Tile->Shut.IsValidIndex(Part) ? Tile->Shut[Part].Get() : nullptr;
            if (!Like) { M.Leaves.Add(nullptr); continue; }
            UStaticMeshComponent* Hung = NewObject<UStaticMeshComponent>(Tile, NAME_None, RF_Transient);
            Hung->SetMobility(EComponentMobility::Movable);
            Hung->SetStaticMesh(Like->GetStaticMesh());
            for (int32 I = 0; I < Like->GetNumMaterials(); ++I) Hung->SetMaterial(I, Like->GetMaterial(I));
            // Nothing is stopped by a door that is open: not you, nor anyone going in with you.
            Hung->SetCollisionEnabled(ECollisionEnabled::NoCollision);
            Hung->SetWorldTransform(AKerbsideDoors::LeafAt(Leaf, Tile->Doors[M.Door].Into, M.Angle * M.Side, Tile->ImportYaw));
            Hung->RegisterComponent();
            M.Leaves.Add(Hung);
        }
    if (const FKerbsideDoor& Door = Tile->Doors[M.Door]; Door.Ramp.X > 0.0)
    {
        FVector Half;
        const FTransform At = AKerbsideDoors::RampAt(Door, Half);
        UBoxComponent* Ramp = NewObject<UBoxComponent>(Tile, NAME_None, RF_Transient);
        Ramp->SetMobility(EComponentMobility::Movable);
        Ramp->SetBoxExtent(Half, false);
        Ramp->SetWorldTransform(At);
        Ramp->SetCollisionEnabled(ECollisionEnabled::QueryAndPhysics);
        Ramp->SetCollisionResponseToAllChannels(ECR_Ignore);
        Ramp->SetCollisionResponseToChannel(ECC_Pawn, ECR_Block);
        Ramp->RegisterComponent();
        M.Ramp = Ramp;
    }
}

void UKerbsideDoorways::PutBack(FMoving& M)
{
    for (const TWeakObjectPtr<UStaticMeshComponent>& Leaf : M.Leaves) if (Leaf.IsValid()) Leaf->DestroyComponent();
    M.Leaves.Reset();
    if (M.Ramp.IsValid()) M.Ramp->DestroyComponent();
    if (AKerbsideDoors* Tile = M.Tile.Get()) Tile->ShowShut(M.Door, true);
}

bool UKerbsideDoorways::DoorNear(const FVector2D& At, float Cm) const
{
    for (const TWeakObjectPtr<AKerbsideDoors>& Tile : Tiles) if (Tile.IsValid()) for (const FKerbsideDoor& Door : Tile->Doors) if (FVector2D::DistSquared(FVector2D(Door.At), At) < Cm * Cm) return true;
    return false;
}

bool UKerbsideDoorways::AsksFirst(const FKerbsideDoor& Door) const
{
    const UKerbsideCrime* Crime = GetWorld()->GetSubsystem<UKerbsideCrime>();
    if (!Crime || bIndoors) return false;
    if (Crime->IsLocked(Door, ShopsShut.Contains(Door.Building.ToString()))) return true;
    return !Door.Opens() && Door.Kind == FName(TEXT("home")) && Crime->IsHeard() && !Crime->IsLetIn(Door);
}

/** Where you work: in as a customer, or to work (server/live/asks.mjs workDoor). */
bool UKerbsideDoorways::AsksWork(const FKerbsideDoor& Door) const
{
    const UKerbsideWork* Work = GetWorld()->GetSubsystem<UKerbsideWork>();
    return Work && !bIndoors && Door.Opens() && Door.Kind == FName(TEXT("shop")) && Work->IsEmployedAt(Door.Building.ToString());
}

const FKerbsideDoor* UKerbsideDoorways::NearestDoor(bool& bOpen, bool& bLocked) const
{
    bOpen = bLocked = false;
    const AKerbsideDoors* Tile = NearTile.Get();
    if (!bAtDoor || !Tile || !Tile->Doors.IsValidIndex(NearDoor)) return nullptr;
    const FMoving* M = Moving.FindByPredicate([&](const FMoving& Q) { return Q.Tile.Get() == Tile && Q.Door == NearDoor; });
    bOpen = M && M->bOpen;
    bLocked = !M && AsksFirst(Tile->Doors[NearDoor]);
    return &Tile->Doors[NearDoor];
}

bool UKerbsideDoorways::HomeRound(const FVector& Feet, FKerbsideDoor& Out) const
{
    double Best = FMath::Square(1400.0);
    bool bFound = false;
    for (const TWeakObjectPtr<AKerbsideDoors>& Known : Tiles)
        if (const AKerbsideDoors* Tile = Known.Get())
            for (const FKerbsideDoor& D : Tile->Doors)
            {
                // (In at it, and on its own floor: upstairs and down are found from there.)
                const FVector2D To = FVector2D(Feet) - FVector2D(D.At);
                if (D.Kind != FName(TEXT("home")) || !D.Opens() || FMath::Abs(D.FloorZ - Feet.Z) > 90.0 || (To | D.Into) < -40.0 || To.SizeSquared() >= Best) continue;
                Best = To.SizeSquared(); Out = D; bFound = true;
            }
    return bFound;
}

bool UKerbsideDoorways::Use(bool bAnswered)
{
    AKerbsideDoors* Tile = NearTile.Get();
    if (!bAtDoor || !Tile || !Tile->Doors.IsValidIndex(NearDoor)) return false;
    const FKerbsideDoor& Door = Tile->Doors[NearDoor];
    SinceLook = 1.f;
    // Somebody else's, from the street: you are asked what you want to do about it (it went straight to the break-in, unasked: the
    // play test of 29 December 2026). From inside it only opens.
    // (A shop only while it is shut: opening-hours.mjs has every one open round the clock, till that is turned off.)
    if (UKerbsideChoices* Choices = UKerbsideChoices::In(GetWorld()); Choices && !Find(Tile, NearDoor) && (AsksFirst(Door) || (!bAnswered && AsksWork(Door)))) { Choices->AskDoor(Door); return true; }
    if (!Door.Opens()) return true;                 // (its line says why)
    // Away from whoever opens it: into the house from the street, out over the step from inside. (It only ever
    // turned in, and swept through you on your way out: the owner, 28 December 2026.)
    const APawn* Asker = GetWorld()->GetFirstPlayerController() ? GetWorld()->GetFirstPlayerController()->GetPawn() : nullptr;
    const float Side = Asker ? SideFor(Door, FVector2D(Asker->GetActorLocation())) : 1.f;
    if (FMoving* M = Find(Tile, NearDoor)) { M->bOpen = !M->bOpen; M->Alone = 0.f; if (M->Angle < 2.f) M->Side = Side; return true; }
    FMoving New;
    New.Tile = Tile; New.Door = NearDoor; New.Side = Side;
    Moving.Add(MoveTemp(New));
    return true;
}

bool UKerbsideDoorways::IsOfRooms(const AActor* Under)
{
    // (By what it is, not by who made it: your own home's furniture belongs to the home editor's plain actor.)
    return Under && (Under->ActorHasTag(RoomsTag) || Under->FindComponentByClass<UKerbsideSolidsComponent>());
}

void UKerbsideDoorways::Tick(float Dt)
{
    Super::Tick(Dt);
    const APlayerController* Player = GetWorld()->GetFirstPlayerController();
    const ACharacter* Walker = Player ? Cast<ACharacter>(Player->GetPawn()) : nullptr;
    if (!Walker) { bAtDoor = bIndoors = false; Said.Reset(); return; }
    const FVector Feet = Walker->GetActorLocation() - FVector(0.0, 0.0, Walker->GetSimpleCollisionHalfHeight());
    const FVector2D Here(Feet);
    for (int32 I = Moving.Num() - 1; I >= 0; --I)
    {
        FMoving& M = Moving[I];
        AKerbsideDoors* Tile = M.Tile.Get();
        if (!Tile || !Tile->Doors.IsValidIndex(M.Door)) { Moving.RemoveAtSwap(I); continue; }
        const FKerbsideDoor& Door = Tile->Doors[M.Door];
        const float Away = FVector::Dist2D(Door.At, Feet);
        if (M.Leaves.IsEmpty())
        {
            // Asked for: opened as soon as there is a room to walk into, and not if you walk off.
            if (!RoomIn(Door)) { if ((M.Waited += Dt) > 20.f || Away > 600.f) Moving.RemoveAtSwap(I); continue; }
            Hang(M);
        }
        M.Alone = M.bOpen && Away > 260.f ? M.Alone + Dt : 0.f;
        if (M.bOpen && ShutsItself(Away, M.Alone)) M.bOpen = false;
        const float Next = Turn(M.Angle, M.bOpen, Dt, OpenDegrees, DegreesPerSecond);
        // It stops against anyone in its way, and is no wall again on someone in the doorway.
        bool bMeets = false;
        if (!M.bOpen) for (const FKerbsideDoorLeaf& Leaf : Door.Leaves) bMeets |= LeafCm(Leaf, Leaf.bSliding ? 0.f : Next * M.Side, Here) < 46.f;
        if (!bMeets && !FMath::IsNearlyEqual(Next, M.Angle))
        {
            M.Angle = Next;
            int32 K = 0;
            for (const FKerbsideDoorLeaf& Leaf : Door.Leaves)
                for (int32 P = 0; P < Leaf.Parts.Num(); ++P, ++K)
                    if (M.Leaves.IsValidIndex(K) && M.Leaves[K].IsValid()) M.Leaves[K]->SetWorldTransform(AKerbsideDoors::LeafAt(Leaf, Door.Into, M.Angle * M.Side, Tile->ImportYaw));
        }
        // Not across the view: a leaf the camera is up against is not drawn (module 24 clearLeafFromView).
        if (Player->PlayerCameraManager)
        {
            const FVector Eye = Player->PlayerCameraManager->GetCameraLocation();
            int32 K = 0;
            for (const FKerbsideDoorLeaf& Leaf : Door.Leaves)
            {
                const bool bClear = LeafCm(Leaf, M.Angle * M.Side, FVector2D(Eye)) > 35.f;
                for (int32 P = 0; P < Leaf.Parts.Num(); ++P, ++K) if (M.Leaves.IsValidIndex(K) && M.Leaves[K].IsValid()) M.Leaves[K]->SetVisibility(bClear);
            }
        }
        if (!M.bOpen && M.Angle <= 0.f) { PutBack(M); Moving.RemoveAtSwap(I); }
    }
    if ((SinceLook += Dt) < .2f) { Lamp(Feet, Dt); return; }
    SinceLook = 0.f;
    bAtDoor = false;
    float Best = ReachCm;
    for (const TWeakObjectPtr<AKerbsideDoors>& Known : Tiles)
        if (AKerbsideDoors* Tile = Known.Get())
        {
            float Cm = 0.f;
            const int32 At = AKerbsideDoors::Nearest(Tile->Doors, Feet, Best, Cm);
            if (At != INDEX_NONE) { Best = NearCm = Cm; NearTile = Tile; NearDoor = At; bAtDoor = true; }
        }
    const FHitResult& Floor = Walker->GetCharacterMovement()->CurrentFloor.HitResult;
    if (Floor.GetActor()) bIndoors = IsOfRooms(Floor.GetActor());
    Said.Reset();
    if (bAtDoor)
    {
        const FKerbsideDoor& Door = NearTile->Doors[NearDoor];
        const FMoving* M = Find(NearTile.Get(), NearDoor);
        Said = LineFor(Door, M && M->bOpen && !M->Leaves.IsEmpty(), FVector2D::DotProduct(Here - FVector2D(Door.At), Door.Into) > 0.0, M && M->Leaves.IsEmpty(), Door.Kind == FName(TEXT("shop")) ? ShopsShut.FindRef(Door.Building.ToString()) : FString());
        if (const UKerbsideCrime* Crime = GetWorld()->GetSubsystem<UKerbsideCrime>(); Crime && !M && !bIndoors)
        {
            // (A shop you have let yourself into is a door like any other; shut, it says when it opens.)
            const FString Shut = Door.Kind == FName(TEXT("shop")) ? ShopsShut.FindRef(Door.Building.ToString()) : FString();
            if (Crime->IsPlayers(Door)) Said = TEXT("Another player lives here. Only while the door is open");
            else if (Crime->IsLocked(Door, !Shut.IsEmpty())) Said = Crime->IsBusy() ? FString() : Shut.IsEmpty() ? FString(TEXT("Locked. Enter: ring, break in or leave it")) : FString::Printf(TEXT("Shut: %s. Enter to choose what to do"), *Shut);
            else if (AsksFirst(Door)) Said = TEXT("Locked. Enter to ring the bell");
            else if (!Shut.IsEmpty()) Said = LineFor(Door, false, false, false, FString());
        }
    }
    // (Nor is a door offered while your hands are at work.)
    if (UKerbsideWork::UnderWay(GetWorld())) Said.Reset();
    Lamp(Feet, Dt);
}

void UKerbsideDoorways::ShopsRound(const FVector& Feet, TArray<FShopDoor>& Out) const
{
    for (const TWeakObjectPtr<AKerbsideDoors>& Known : Tiles)
        if (const AKerbsideDoors* Tile = Known.Get())
            for (const FKerbsideDoor& D : Tile->Doors)
            {
                // (A shop's room is at most 20 m deep and 22 m wide behind its door: tools/unreal/shop_rooms.mjs.)
                const FVector2D To = FVector2D(Feet) - FVector2D(D.At);
                const double In = To | D.Into, Across = FMath::Abs(To | FVector2D(-D.Into.Y, D.Into.X));
                if (D.Kind != FName(TEXT("shop")) || !D.Opens() || FMath::Abs(D.FloorZ - Feet.Z) > 90.0 || In < -40.0 || In > 2050.0 || Across > 1700.0) continue;
                FShopDoor S{ D.Building.ToString(), D.At, D.Into, D.FloorZ, {} };
                for (const FVector& L : Tile->Lights) if (FVector::DistSquared2D(L, D.At) < FMath::Square(1200.0) && L.Z > D.FloorZ + 180.0 && L.Z < D.FloorZ + 700.0) S.Lamps.Add(L);   // (a shop's ceiling is anything up to two storeys)
                Out.Add(MoveTemp(S));
            }
    Out.Sort([&Feet](const FShopDoor& A, const FShopDoor& B) { return FVector::DistSquared2D(A.At, Feet) < FVector::DistSquared2D(B.At, Feet); });
}

void UKerbsideDoorways::Lamp(const FVector& Feet, float Dt)
{
    // One lamp, in the room you are in: at the light nearest you of the storey you are on.
    FVector To = FVector::ZeroVector;
    double Best = FMath::Square(900.0);
    // (A home with lamps of its own lights itself: KerbsideHomeLamps.cpp.)
    const bool bLamp = bIndoors && !UKerbsideHomeLamps::Lights(GetWorld(), Feet + FVector(0.0, 0.0, 60.0));
    if (bLamp)
        for (const TWeakObjectPtr<AKerbsideDoors>& Known : Tiles)
            if (const AKerbsideDoors* Tile = Known.Get())
                for (const FVector& At : Tile->Lights)
                {
                    const double Over = At.Z - Feet.Z, D = FVector::DistSquared2D(At, Feet);
                    if (Over > 120.0 && Over < 420.0 && D < Best) { Best = D; To = At; }
                }
    const bool bLit = bLamp && !To.IsZero();
    if (bLit && !RoomLamp)
    {
        LampActor = GetWorld()->SpawnActor<AActor>();
        RoomLamp = NewObject<UPointLightComponent>(LampActor);
        LampActor->SetRootComponent(RoomLamp);
        RoomLamp->SetMobility(EComponentMobility::Movable);
        RoomLamp->SetIntensityUnits(ELightUnits::Candelas);
        RoomLamp->SetLightColor(FLinearColor(1.f, .8f, .56f));
        RoomLamp->SetAttenuationRadius(900.f);
        RoomLamp->SetSourceRadius(12.f);
        RoomLamp->SetCastShadows(false);
        RoomLamp->SetIntensity(0.f);
        RoomLamp->RegisterComponent();
    }
    if (!RoomLamp) return;
    if (bLit)
    {
        // As bright as the eye is set for: by day a lamp has to be seen beside the window.
        const FVector At = To - FVector(0.0, 0.0, 20.0);
        RoomLamp->SetWorldLocation(RoomLamp->Intensity > 1.f ? FMath::VInterpTo(RoomLamp->GetComponentLocation(), At, Dt, 6.f) : At);
    }
    RoomLamp->SetIntensity(FMath::FInterpTo(RoomLamp->Intensity, bLit ? 90.f : 0.f, Dt, 5.f));
    RoomLamp->SetVisibility(RoomLamp->Intensity > .5f);
}

TStatId UKerbsideDoorways::GetStatId() const
{
    RETURN_QUICK_DECLARE_CYCLE_STAT(UKerbsideDoorways, STATGROUP_Tickables);
}
