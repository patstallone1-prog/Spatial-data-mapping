#include "KerbsideGlass.h"

#include "Camera/PlayerCameraManager.h"
#include "Components/BoxComponent.h"
#include "Components/CapsuleComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/Canvas.h"
#include "Engine/Engine.h"
#include "Engine/Font.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GameFramework/PlayerController.h"
#include "KerbsideArms.h"
#include "KerbsideChoices.h"
#include "KerbsideCrime.h"
#include "KerbsideDoors.h"
#include "KerbsideJson.h"
#include "KerbsideLiveCity.h"
#include "KerbsidePlay.h"
#include "KerbsideShopFloor.h"
#include "KerbsideWork.h"
#include "KerbsideWorldActors.h"
#include "Kismet/KismetMaterialLibrary.h"
#include "Materials/MaterialParameterCollection.h"
#include "Misc/PackageName.h"

using namespace KerbsideJson;

namespace
{
    const TCHAR* ModelFolder = TEXT("/Game/KerbsideRuntime/Crime");
    //: The fractured panes as modelled (fracture_glass.py PANES), cm.
    const FVector2D HomeCm(100.0, 140.0), WideCm(140.0, 120.0), ShopCm(220.0, 220.0), DiceCm(90.0, 60.0);
    //: Pieces fall for this long before they are only looked at (s); going over a sill takes this (s).
    constexpr float FallS = 5.f, ClimbS = 1.15f, ChargeS = 1.2f;
    /** Let go sooner than this (s), Q was tapped. */
    constexpr float TapS = .2f;
    /** How long a falling piece takes to be out of the pane it was in (s). */
    constexpr float MeetS = .22f;
    //: How near a loose thing is picked up, and a hole climbed, from (cm).
    constexpr float PickCm = 250.f, ClimbCm = 150.f;

    FVector PlaceOf(const TSharedPtr<FJsonObject>& O) { return FVector(Num(O, TEXT("x")), Num(O, TEXT("y")), Num(O, TEXT("z"))); }
}

// ---- where things go --------------------------------------------------------------------------------

FVector UKerbsideGlass::On(const FPane& Pane, float U, float V, float Out)
{
    const float A = FMath::DegreesToRadians(Pane.Yaw);
    const FVector N(FMath::Cos(A), FMath::Sin(A), 0.0), Along(-N.Y, N.X, 0.0);
    return Pane.At + Along * U + N * Out + FVector(0.0, 0.0, V);
}

bool UKerbsideGlass::Falls(const FVector2D& Piece, const FPane& Pane)
{
    if (Pane.Ragged <= 0.f) return true;
    return Pane.bHole && Piece.X > Pane.Hole.X && Piece.X < Pane.Hole.Y && Piece.Y > Pane.Hole.Z && Piece.Y < Pane.Hole.W;
}

FTransform UKerbsideGlass::PaneFrame(const FPane& Pane, const FVector2D& ModelCm, float ImportYaw)
{
    // (The import turns a model about the upright; its width lies along whichever axis that leaves it on.)
    const double Wide = Pane.W / ModelCm.X, High = Pane.H / ModelCm.Y;
    const bool bCross = FMath::Abs(FMath::Abs(FRotator::NormalizeAxis(ImportYaw)) - 90.f) < 1.f;
    return FTransform(FRotator(0.f, Pane.Yaw + 90.f + ImportYaw, 0.f), Pane.At, bCross ? FVector(1.0, Wide, High) : FVector(Wide, 1.0, High));
}

TArray<float> UKerbsideGlass::BoardRows(float HighCm, float BoardCm)
{
    const int32 N = FMath::Max(1, FMath::CeilToInt32(HighCm / (BoardCm * 1.22f)));
    TArray<float> Out;
    for (int32 I = 0; I < N; ++I) Out.Add((I + .5f) * HighCm / N - HighCm * .5f);
    return Out;
}

float UKerbsideGlass::ImportYaw() const
{
    const AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    return Play && Play->City ? Play->City->ImportYaw : 0.f;
}

// ---- the models -------------------------------------------------------------------------------------

static UStaticMesh* LoadModel(const FString& Name)
{
    const FString Package = FString(ModelFolder) / Name;
    return FPackageName::DoesPackageExist(Package) ? LoadObject<UStaticMesh>(nullptr, *(Package + TEXT(".") + Name)) : nullptr;
}

UStaticMesh* UKerbsideGlass::ModelOf(const FString& Item)
{
    if (const TObjectPtr<UStaticMesh>* Had = Models.Find(Item)) return *Had;
    return Models.Add(Item, LoadModel(TEXT("SM_") + Item));
}

UStaticMesh* UKerbsideGlass::GoodsModel(const FString& Asset)
{
    if (const TObjectPtr<UStaticMesh>* Had = Models.Find(Asset)) return *Had;
    const FString Own = Asset.Replace(TEXT("-"), TEXT("_")), Package = TEXT("/Game/KerbsideRuntime/Goods/") + Own;
    return Models.Add(Asset, FPackageName::DoesPackageExist(Package) ? LoadObject<UStaticMesh>(nullptr, *(Package + TEXT(".") + Own)) : nullptr);
}

TArray<UStaticMesh*> UKerbsideGlass::Pieces(const FString& Of)
{
    TArray<UStaticMesh*> Out;
    for (int32 I = 0; I < 200; ++I)
    {
        UStaticMesh* Mesh = ModelOf(FString::Printf(TEXT("%s_%02d"), *Of, I));
        if (!Mesh) break;
        Out.Add(Mesh);
    }
    return Out;
}

AActor* UKerbsideGlass::Holder()
{
    if (!Keeper.IsValid())
    {
        FActorSpawnParameters Params; Params.ObjectFlags |= RF_Transient;
        AActor* A = GetWorld()->SpawnActor<AActor>(AActor::StaticClass(), FTransform::Identity, Params);
        if (!A) return nullptr;
        A->SetRootComponent(NewObject<USceneComponent>(A, TEXT("Root")));
        A->GetRootComponent()->RegisterComponent();
        Keeper = A;
    }
    return Keeper.Get();
}

UStaticMeshComponent* UKerbsideGlass::Part(AActor* On, UStaticMesh* Mesh, const FTransform& At, bool bBody)
{
    if (!On || !Mesh) return nullptr;
    UStaticMeshComponent* C = NewObject<UStaticMeshComponent>(On);
    C->SetStaticMesh(Mesh);
    C->SetMobility(EComponentMobility::Movable);
    C->SetWorldTransform(At);
    // (Nobody trips on a shard, and none stops a camera: it meets the ground and the walls alone.)
    C->SetCollisionObjectType(ECC_PhysicsBody);
    C->SetCollisionResponseToAllChannels(ECR_Ignore);
    C->SetCollisionResponseToChannel(ECC_WorldStatic, ECR_Block);
    C->SetCollisionEnabled(bBody ? ECollisionEnabled::PhysicsOnly : ECollisionEnabled::NoCollision);
    C->SetUseCCD(bBody);
    C->RegisterComponent();
    if (bBody) C->SetSimulatePhysics(true);
    return C;
}

// ---- a pane -----------------------------------------------------------------------------------------

void UKerbsideGlass::Boards(AActor* A, const FPane& P, int32 Most)
{
    const float Turn = ImportYaw();
    FRandomStream Pick(GetTypeHash(P.Id));
    int32 Row = 0;
    for (const float V : BoardRows(P.H, 17.f))
    {
        if (Row >= Most) return;
        UStaticMesh* Board = ModelOf(FString::Printf(TEXT("plank_%d"), (Row++ + Pick.RandHelper(4)) % 4));
        if (!Board) continue;
        // Across it and a hand past each side, as somebody nails them: none quite level.
        const FVector Size = Board->GetBounds().BoxExtent * 2.0;
        const double Long = FMath::Max(Size.X, Size.Y), By = (P.W + 24.0) / FMath::Max(Long, 1.0);
        const bool bCross = Size.Y > Size.X;
        const FRotator Way(Pick.FRandRange(-2.f, 2.f) * (bCross ? 0.f : 1.f), P.Yaw + 90.f + Turn, Pick.FRandRange(-2.f, 2.f) * (bCross ? 1.f : 0.f));
        Part(A, Board, FTransform(Way, On(P, 0.f, V, 3.f + (Row % 2) * .8f), bCross ? FVector(1.0, By, 1.0) : FVector(By, 1.0, 1.0)), false);
    }
}

AActor* UKerbsideGlass::BoardsUpTo(const FString& Id, int32 N)
{
    const FBroken* B = Broken.Find(Id);
    if (!B) return nullptr;
    FActorSpawnParameters Params; Params.ObjectFlags |= RF_Transient;
    AActor* A = GetWorld()->SpawnActor<AActor>(AActor::StaticClass(), FTransform(B->Pane.At), Params);
    if (!A) return nullptr;
    A->SetRootComponent(NewObject<USceneComponent>(A, TEXT("Root")));
    A->GetRootComponent()->RegisterComponent();
    Boards(A, B->Pane, N);
    return A;
}

void UKerbsideGlass::Show(FBroken& B)
{
    const FPane& P = B.Pane;
    if (B.Shown == P.State && FMath::IsNearlyEqual(B.ShownRagged, P.Ragged) && !P.bFresh) return;
    const bool bSame = B.Shown == P.State && FMath::IsNearlyEqual(B.ShownRagged, P.Ragged);
    if (bSame && B.FellAt > 0.0) return;
    const bool bWas = B.Actor.IsValid();
    // What was in the frame is taken down for what is there now; what has fallen lies on.
    TArray<TWeakObjectPtr<UStaticMeshComponent>> Fell = MoveTemp(B.Loose);
    if (AActor* Had = B.Actor.Get())
    {
        TInlineComponentArray<UStaticMeshComponent*> Parts(Had);
        for (UStaticMeshComponent* C : Parts) if (!Fell.Contains(C) || P.State == TEXT("boarded")) C->DestroyComponent();
    }
    else
    {
        FActorSpawnParameters Params; Params.ObjectFlags |= RF_Transient;
        AActor* A = GetWorld()->SpawnActor<AActor>(AActor::StaticClass(), FTransform(P.At), Params);
        if (!A) return;
        A->SetRootComponent(NewObject<USceneComponent>(A, TEXT("Root")));
        A->GetRootComponent()->RegisterComponent();
        B.Actor = A;
    }
    AActor* A = B.Actor.Get();
    if (P.State != TEXT("boarded")) for (const auto& C : Fell) if (C.IsValid()) B.Loose.Add(C);
    B.Shown = P.State; B.ShownRagged = P.Ragged;
    const float Turn = ImportYaw();
    if (P.State == TEXT("boarded")) B.Down.Reset();
    if (P.State == TEXT("boarded"))
    {
        Boards(A, P, MAX_int32);
        return;
    }
    const bool bDoor = P.Kind == TEXT("door"), bShop = P.Kind == TEXT("shop"), bWide = !bDoor && !bShop && P.W > P.H;
    const FVector2D Model = bDoor ? DiceCm : bShop ? ShopCm : bWide ? WideCm : HomeCm;
    const TArray<UStaticMesh*> All = Pieces(bDoor ? TEXT("glass_dice") : bShop ? TEXT("glass_shop") : bWide ? TEXT("glass_home_wide") : TEXT("glass_home"));
    const FTransform Frame = PaneFrame(P, Model, Turn);
    const FVector In = On(P, 0.f, 0.f, -1.f) - P.At, Along = On(P, 1.f, 0.f) - P.At;
    FRandomStream Pick(GetTypeHash(P.Id));
    const bool bAll = P.State == TEXT("crazed");
    for (UStaticMesh* Mesh : All)
    {
        const FVector Mid = Frame.TransformPosition(Mesh->GetBounds().Origin) - P.At;
        const bool bFall = !bAll && Falls(FVector2D(FVector::DotProduct(Mid, Along), Mid.Z), P);
        if (!bFall) { Part(A, Mesh, Frame, false); continue; }
        // (Knocked out before, they are lying there already; the rest go now.)
        if (B.Down.Contains(Mesh->GetFName())) continue;
        B.Down.Add(Mesh->GetFName());
        if (P.bFresh || bWas)
        {
            if (UStaticMeshComponent* C = Part(A, Mesh, Frame, true))
            {
                // (It starts in the window's own glass, which is solid: it goes through that before it meets anything. One by the floor has no room to.)
                if (!P.bHasFloor || C->Bounds.Origin.Z - C->Bounds.BoxExtent.Z > P.FloorZ + 30.f) C->SetCollisionResponseToChannel(ECC_WorldStatic, ECR_Ignore);
                C->SetPhysicsLinearVelocity(In * Pick.FRandRange(110.f, 280.f) + Along * Pick.FRandRange(-60.f, 60.f) + FVector(0.0, 0.0, Pick.FRandRange(-20.f, 70.f)));
                C->SetPhysicsAngularVelocityInDegrees(Pick.VRand() * Pick.FRandRange(60.f, 420.f));
                B.Loose.Add(C);
            }
        }
        else if (P.bHasFloor)
        {
            // Broken before you came: lying inside, flat, where such pieces end.
            FTransform Lies(FRotator(90.f, Pick.FRandRange(0.f, 360.f), 0.f), FVector::ZeroVector, Frame.GetScale3D());
            const FVector To = P.At + In * Pick.FRandRange(20.f, 130.f) + Along * Pick.FRandRange(-.5f, .5f) * P.W;
            Lies.SetLocation(FVector(To.X, To.Y, P.FloorZ + .6) - Lies.TransformVector(Mesh->GetBounds().Origin));
            B.Loose.Add(Part(A, Mesh, Lies, false));
        }
    }
    if (P.bFresh || bWas) { B.FellAt = GetWorld()->GetTimeSeconds(); B.bMet = false; }
}

void UKerbsideGlass::Settle(FBroken& B)
{
    const double Since = GetWorld()->GetTimeSeconds() - B.FellAt;
    if (B.FellAt > 0.0 && !B.bMet && Since > MeetS)
    {
        B.bMet = true;
        for (const auto& C : B.Loose) if (C.IsValid()) C->SetCollisionResponseToChannel(ECC_WorldStatic, ECR_Block);
    }
    if (B.FellAt <= 0.0 || Since < FallS) return;
    B.FellAt = 0.0;
    for (const auto& C : B.Loose) if (C.IsValid()) { C->SetSimulatePhysics(false); C->SetCollisionEnabled(ECollisionEnabled::NoCollision); }
}

void UKerbsideGlass::WriteHoles()
{
    // The nearest broken panes to the view are cut out of the tiles' glass; the rest are too far to tell.
    static const FString Name = FString(ModelFolder) / TEXT("MPC_KerbsideHoles");
    if (!FPackageName::DoesPackageExist(Name)) return;
    UMaterialParameterCollection* Set = LoadObject<UMaterialParameterCollection>(nullptr, *(Name + TEXT(".MPC_KerbsideHoles")));
    if (!Set) return;
    TArray<const FPane*> Near;
    for (const TPair<FString, FBroken>& B : Broken) Near.Add(&B.Value.Pane);
    const FVector2D Here = HolesAt;
    Near.Sort([Here](const FPane& X, const FPane& Y) { return FVector2D::DistSquared(FVector2D(X.At), Here) < FVector2D::DistSquared(FVector2D(Y.At), Here); });
    for (int32 I = 0; I < HolesMost; ++I)
    {
        const FPane* P = Near.IsValidIndex(I) ? Near[I] : nullptr;
        const float A = P ? FMath::DegreesToRadians(P->Yaw) : 0.f;
        // (A hair over its size, so that no sliver of the old pane is left at the edge.)
        UKismetMaterialLibrary::SetVectorParameterValue(GetWorld(), Set, FName(*FString::Printf(TEXT("H%dA"), I)), P ? FLinearColor(P->At.X, P->At.Y, P->At.Z, P->W * .5f + .6f) : FLinearColor(0.f, 0.f, -1e6f, 0.f));
        UKismetMaterialLibrary::SetVectorParameterValue(GetWorld(), Set, FName(*FString::Printf(TEXT("H%dB"), I)), P ? FLinearColor(FMath::Cos(A), FMath::Sin(A), P->H * .5f + .6f, 1.f) : FLinearColor(1.f, 0.f, 0.f, 0.f));
    }
}

bool UKerbsideGlass::CameraSees(const FPane& P) const
{
    APlayerController* PC = GetWorld()->GetFirstPlayerController();
    if (!PC || !PC->PlayerCameraManager) return true;
    const FVector Eye = PC->PlayerCameraManager->GetCameraLocation();
    int32 Wide = 0, High = 0; PC->GetViewportSize(Wide, High);
    const float U = P.W * .5f, V = P.H * .5f;
    FCollisionQueryParams Query(FName(TEXT("KerbsidePaneSeen")), true, PC->GetPawn());
    for (const FVector2f& At : { FVector2f(0.f, 0.f), FVector2f(-U, -V), FVector2f(U, -V), FVector2f(-U, V), FVector2f(U, V), FVector2f(0.f, V), FVector2f(0.f, -V) })
    {
        const FVector To = On(P, At.X * .94f, At.Y * .94f, 6.f);
        FVector2D Screen;
        if (!PC->ProjectWorldLocationToScreen(To, Screen) || Screen.X < -40.0 || Screen.Y < -40.0 || Screen.X > Wide + 40.0 || Screen.Y > High + 40.0) continue;
        FHitResult Hit;
        const FVector Side = On(P, At.X * .94f, At.Y * .94f, FVector::DotProduct(Eye - P.At, On(P, 0.f, 0.f, 1.f) - P.At) > 0.0 ? 6.f : -6.f);
        if (!GetWorld()->LineTraceSingleByChannel(Hit, Eye, Side, ECC_Visibility, Query)) return true;
    }
    return false;
}

// ---- what the city says -----------------------------------------------------------------------------

void UKerbsideGlass::Read(const TSharedPtr<FJsonObject>& Crime)
{
    if (!Crime.IsValid()) return;
    const double Now = GetWorld()->GetTimeSeconds();
    TSet<FString> Told;
    const auto PaneOf = [](const TSharedPtr<FJsonObject>& O)
    {
        FPane P;
        P.Id = Str(O, TEXT("id")); P.State = Str(O, TEXT("state")); P.Kind = Str(O, TEXT("kind")); P.Next = Str(O, TEXT("next"));
        P.At = PlaceOf(O); P.W = Float(O, TEXT("w")); P.H = Float(O, TEXT("h")); P.Yaw = Float(O, TEXT("yaw")); P.Ragged = Float(O, TEXT("ragged"));
        P.SillCm = Float(O, TEXT("sill"), 200.f); P.bHasFloor = HasNum(O, TEXT("floor")); P.FloorZ = Float(O, TEXT("floor"));
        P.bWay = Flag(O, TEXT("way")); P.bFresh = Flag(O, TEXT("fresh"));
        if (const auto* H = Arr(O, TEXT("hole")); H->Num() == 4) { P.bHole = true; P.Hole = FVector4((*H)[0]->AsNumber(), (*H)[1]->AsNumber(), (*H)[2]->AsNumber(), (*H)[3]->AsNumber()); }
        return P;
    };
    for (const auto& O : Objects(Crime, TEXT("glass")))
    {
        FPane P = PaneOf(O);
        if (P.Id.IsEmpty()) continue;
        Told.Add(P.Id);
        FBroken& B = Broken.FindOrAdd(P.Id);
        if (B.Shown != P.State) bHolesDirty = true;
        B.Pane = MoveTemp(P);
        Show(B);
    }
    for (auto It = Broken.CreateIterator(); It; ++It) if (!Told.Contains(It.Key()))
    {
        if (AActor* A = It.Value().Actor.Get()) A->Destroy();
        It.RemoveCurrent(); bHolesDirty = true;
    }
    Low.Reset();
    for (const auto& O : Objects(Crime, TEXT("low"))) Low.Add(PaneOf(O));
    Hand = Str(Crime, TEXT("hand")); HandGoods = Str(Crime, TEXT("hand_model")); HandScale = Float(Crime, TEXT("hand_scale"), 1.f);
    for (TPair<FString, FLying>& L : Lying) L.Value.bSeen = false;
    for (const auto& O : Objects(Crime, TEXT("loose")))
    {
        FLying& L = Lying.FindOrAdd(Str(O, TEXT("id")));
        L.bSeen = true; L.Item = Str(O, TEXT("item"));
        if (!L.bStood) L.At = PlaceOf(O);
    }
    for (auto It = Lying.CreateIterator(); It; ++It) if (!It.Value().bSeen) { if (It.Value().Part.IsValid()) It.Value().Part->DestroyComponent(); It.RemoveCurrent(); }
    for (const auto& O : Objects(Crime, TEXT("throws")))
    {
        const int32 N = static_cast<int32>(Num(O, TEXT("n")));
        if (Flown.Contains(N)) continue;
        Flown.Add(N);
        FThrown T;
        T.From = PlaceOf(Obj(O, TEXT("from"))); T.Speed = PlaceOf(Obj(O, TEXT("v"))); T.Seconds = Float(O, TEXT("s")); T.At = Now;
        T.bThrough = Str(O, TEXT("hit")) == TEXT("glass");
        // (One flown before this world was looked at is where it landed: ``loose``.)
        T.Part = Part(Holder(), ModelOf(Str(O, TEXT("item"))), FTransform(T.From), false);
        if (T.Part.IsValid()) Thrown.Add(N, T);
    }
}

// ---- each frame ---------------------------------------------------------------------------------------

void UKerbsideGlass::Fence()
{
    AActor* A = Holder();
    if (!A) return;
    const UKerbsideDoorways* Doorways = GetWorld()->GetSubsystem<UKerbsideDoorways>();
    int32 Used = 0;
    const auto Stand = [&](const FPane& P)
    {
        if (Doorways && Doorways->DoorNear(FVector2D(P.At), P.W * .5f + 40.f)) return;
        if (!Fences.IsValidIndex(Used)) Fences.Add(nullptr);
        if (!Fences[Used].IsValid())
        {
            UBoxComponent* Box = NewObject<UBoxComponent>(A);
            Box->SetCollisionProfileName(TEXT("InvisibleWallDynamic"));
            Box->SetCanEverAffectNavigation(false);
            Box->RegisterComponent();
            Fences[Used] = Box;
        }
        UBoxComponent* Box = Fences[Used++].Get();
        Box->SetWorldLocationAndRotation(P.At, FRotator(0.f, P.Yaw, 0.f));
        Box->SetBoxExtent(FVector(4.0, P.W * .5f, P.H * .5f));
        Box->SetCollisionEnabled(ECollisionEnabled::QueryAndPhysics);
    };
    for (const FPane& P : Low) Stand(P);
    for (; Used < Fences.Num(); ++Used) if (Fences[Used].IsValid()) Fences[Used]->SetCollisionEnabled(ECollisionEnabled::NoCollision);
}

void UKerbsideGlass::Carry(AKerbsideWalker* Who)
{
    USkeletalMeshComponent* Body = Who ? Who->GetMesh() : nullptr;
    if (HandShown != Hand || (HandPart.IsValid() && HandPart->GetOwner() != Who))
    {
        if (HandPart.IsValid()) HandPart->DestroyComponent();
        HandPart.Reset(); HandShown = Hand;
        if (Body && !Hand.IsEmpty()) HandPart = Part(Who, HandGoods.IsEmpty() ? ModelOf(Hand) : GoodsModel(HandGoods), Who->GetActorTransform(), false);
    }
    if (HandPart.IsValid() && Hand == TEXT("pistol")) { UKerbsideArms::InHand(Body, HandPart.Get(), ImportYaw()); return; }
    FVector Along, Palm, At;
    if (HandPart.IsValid() && Body && AKerbsideLiveCity::HandOf(Body, At, Along, Palm))
        if (const UStaticMesh* Mesh = HandPart->GetStaticMesh())
        {
            const FBoxSphereBounds B = Mesh->GetBounds();
            const double S = HandGoods.IsEmpty() ? 1.0 : HandScale;
            FTransform Lies = Held(B.Origin * S, B.BoxExtent * S, At, Along, Palm);
            Lies.SetScale3D(FVector(S));
            HandPart->SetWorldTransform(Lies);
        }
}

FTransform UKerbsideGlass::Held(const FVector& Middle, const FVector& Half, const FVector& Hand, const FVector& Along, const FVector& Palm)
{
    // Its length through the fist, out past the thumb and a little down the fingers, as a tool is carried; what is widest
    // of the rest (a hammer's head) the way the knuckles go. (It lay along the palm's own normal, from its end: through the hip.)
    int32 Long = 0; for (int32 I = 1; I < 3; ++I) if (Half[I] > Half[Long]) Long = I;
    int32 Wide = (Long + 1) % 3; if (Half[(Long + 2) % 3] > Half[Wide]) Wide = (Long + 2) % 3;
    const int32 Thin = 3 - Long - Wide;
    const FVector Thumb = (Palm ^ Along).GetSafeNormal();
    FVector Way[3];
    Way[Long] = (Thumb * .82 + Along * .57).GetSafeNormal();
    Way[Wide] = (Along - (Along | Way[Long]) * Way[Long]).GetSafeNormal();
    Way[Thin] = Way[(Thin + 1) % 3] ^ Way[(Thin + 2) % 3];
    const FQuat Turn = FMatrix(FPlane(Way[0], 0.0), FPlane(Way[1], 0.0), FPlane(Way[2], 0.0), FPlane(0.0, 0.0, 0.0, 1.0)).ToQuat();
    // Taken a quarter up from its end where it is a tool with a handle, else by its middle.
    FVector Grip = Middle; if (Half[Long] > 16.0) Grip[Long] -= Half[Long] * .5;
    return FTransform(Turn, Hand + Along * 8.5 + Palm * (2.2 + FMath::Min(Half[Thin], 4.0)) - Turn.RotateVector(Grip));
}

bool UKerbsideGlass::LyingNear(const AKerbsideWalker* Who, FVector& OutAt) const
{
    if (!Who || !Hand.IsEmpty()) return false;
    double Near = PickCm;
    const FVector Feet = Who->GetActorLocation() - FVector(0.0, 0.0, 90.0);
    for (const TPair<FString, FLying>& L : Lying)
        if (const double D = FVector::Dist(L.Value.At, Feet); L.Value.Part.IsValid() && D < Near) { Near = D; OutAt = L.Value.At; }
    return Near < PickCm;
}

bool UKerbsideGlass::PickUp()
{
    // (The click is for what the dot is on: a door, a seat, somebody.)
    if (const UKerbsideChoices* Choices = UKerbsideChoices::In(GetWorld()); Choices && Choices->TakesClick()) return false;
    const APlayerController* PC = GetWorld()->GetFirstPlayerController();
    const APawn* Who = PC ? PC->GetPawn() : nullptr;
    AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    if (!Who || !Play || !Hand.IsEmpty()) return false;
    const FString* Best = nullptr; double Near = PickCm;
    const FVector Feet = Who->GetActorLocation() - FVector(0.0, 0.0, 90.0);
    for (const TPair<FString, FLying>& L : Lying)
        if (const double D = FVector::Dist(L.Value.At, Feet); L.Value.Part.IsValid() && D < Near) { Near = D; Best = &L.Key; }
    if (!Best) return false;
    if (AKerbsideWalker* Me = Cast<AKerbsideWalker>(PC->GetPawn())) Me->PlayAct(TEXT("PickUpFloor"));
    Play->Act(TEXT("pick_up"), FString::Printf(TEXT("\"id\":%s"), *Quoted(*Best)));
    return true;
}

bool UKerbsideGlass::CanClear(const AKerbsideWalker* Who) const
{
    if (!Who || Hand.IsEmpty()) return false;
    for (const TPair<FString, FBroken>& B : Broken)
        if (B.Value.Pane.State == TEXT("broken") && B.Value.Pane.Ragged > 0.f && FVector::Dist2D(B.Value.Pane.At, Who->GetActorLocation()) < ClimbCm + 40.f) return true;
    return false;
}

void UKerbsideGlass::Keys(float Dt)
{
    APlayerController* PC = GetWorld()->GetFirstPlayerController();
    AKerbsideWalker* Who = PC ? Cast<AKerbsideWalker>(PC->GetPawn()) : nullptr;
    AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    const UKerbsideChoices* Choices = UKerbsideChoices::In(GetWorld());
    if (!Who || !Play || Play->IsHeld() || Play->IsPhoneOut() || IsClimbing() || UKerbsideChoices::Takes(GetWorld(), EKeys::Q)) { Charge = -1.f; return; }
    const UKerbsideArms* Arms = GetWorld()->GetSubsystem<UKerbsideArms>();
    if (Arms && Arms->IsAiming()) { Charge = -1.f; return; }
    // (Pointing at something on a shop's shelf, the button takes that.)
    const UKerbsideShopFloor* Shop = UKerbsideShopFloor::In(GetWorld());
    if (const AKerbsideHUD* Hud = AKerbsideHUD::Of(PC); Hud && Hud->Tapped() && !(Shop && Shop->IsPointing()) && !(Choices && Choices->IsOpen())) PickUp();
    // R: what is left in the frame knocked out, with a tool.
    // (Not when the key has something else to do here: one press, one thing.)
    if (PC->WasInputKeyJustPressed(EKeys::R) && !Hand.IsEmpty() && !(Arms && Arms->HasPrompt()))
        for (const TPair<FString, FBroken>& B : Broken)
            if (B.Value.Pane.State == TEXT("broken") && B.Value.Pane.Ragged > 0.f && FVector::Dist2D(B.Value.Pane.At, Who->GetActorLocation()) < ClimbCm + 40.f)
            {
                Who->PlayAct(TEXT("SwingHeld"));
                Play->Act(TEXT("glass"), FString::Printf(TEXT("\"do\":\"clear\",\"id\":%s"), *Quoted(B.Key)));
                break;
            }
    // Q: tapped, the next weapon out of your pockets (then none); held to put more into it, let go to throw where you look.
    if (PC->WasInputKeyJustPressed(EKeys::Q)) Charge = 0.f;
    if (Charge >= 0.f && PC->IsInputKeyDown(EKeys::Q)) Charge = FMath::Min(1.f, Charge + Dt / ChargeS);
    else if (Charge >= 0.f && (Hand.IsEmpty() || Charge * ChargeS < TapS)) { Charge = -1.f; Play->Act(TEXT("draw"), FString()); }
    else if (Charge >= 0.f)
    {
        const FRotator View = PC->GetControlRotation();
        const FVector Way = FRotator(0.f, View.Yaw, 0.f).Vector();
        // (As the page has a heading: ahead is (-sin, -cos). What you look at is told: the arc is the sidecar's.)
        const FVector Eye = PC->PlayerCameraManager->GetCameraLocation();
        FHitResult Hit; FCollisionQueryParams Query(FName(TEXT("KerbsideThrow")), true, Who);
        FVector To = Eye + View.Vector() * 2500.0;
        if (GetWorld()->LineTraceSingleByChannel(Hit, Eye + View.Vector() * 60.0, To, ECC_Visibility, Query)) To = Hit.ImpactPoint;
        Who->PlayAct(TEXT("Throw"));
        Play->Act(TEXT("throw"), FString::Printf(TEXT("\"charge\":%.2f,\"aim\":[%.0f,%.0f,%.0f],\"yaw\":%.4f"), Charge, To.X, To.Y, To.Z, FMath::Atan2(-Way.X, -Way.Y)));
        Charge = -1.f;
    }
}

bool UKerbsideGlass::Climb(AKerbsideWalker* Who)
{
    AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    if (!Who || !Play || IsClimbing() || Play->IsHeld()) return false;
    const FVector Here = Who->GetActorLocation(), Ahead = Who->GetActorForwardVector();
    const FPane* Best = nullptr; double Near = ClimbCm;
    for (const TPair<FString, FBroken>& B : Broken)
    {
        const FPane& P = B.Value.Pane;
        if (P.State != TEXT("broken") || FVector::DotProduct((P.At - Here).GetSafeNormal2D(), Ahead) < .5) continue;
        if (const double D = FVector::Dist2D(P.At, Here); D < Near) { Near = D; Best = &P; }
    }
    if (!Best) return false;
    const FVector N = On(*Best, 0.f, 0.f, 1.f) - Best->At;
    const bool bOutside = FVector::DotProduct(Here - Best->At, N) > 0.0;
    const float Mid = Best->bHole ? (Best->Hole.X + Best->Hole.Y) * .5f : 0.f, Foot = Best->bHole ? Best->Hole.Z : -Best->H * .5f, Half = Who->GetCapsuleComponent()->GetScaledCapsuleHalfHeight();
    Play->Act(TEXT("glass"), FString::Printf(TEXT("\"do\":\"through\",\"id\":%s,\"speed\":%.2f"), *Quoted(Best->Id), Who->GetVelocity().Size2D() / 100.0));
    if (!Best->bWay) return true;   // (why not is said)
    FVector To = On(*Best, Mid, 0.f, bOutside ? -85.f : 85.f);
    float Z = 0.f;
    if (!AKerbsideLiveCity::FindGround(GetWorld(), FVector(To.X, To.Y, Best->At.Z), 400.f, Z)) { if (!bOutside || !Best->bHasFloor) return true; Z = Best->FloorZ; }
    To.Z = Z + Half + 2.f;
    Going = Who; GoFrom = Here; GoTo = To; GoOver = On(*Best, Mid, Foot + Half * .72f); GoYaw = FMath::RadiansToDegrees(FMath::Atan2(To.Y - Here.Y, To.X - Here.X)); GoAt = GetWorld()->GetTimeSeconds();
    Who->GetCharacterMovement()->StopMovementImmediately();
    Who->GetCharacterMovement()->DisableMovement();
    Who->SetActorEnableCollision(false);
    Who->PlayAct(TEXT("Vault"));
    return true;
}

void UKerbsideGlass::Tick(float Dt)
{
    Super::Tick(Dt);
    APlayerController* PC = GetWorld()->GetFirstPlayerController();
    if (!PC || !PC->GetPawn()) return;
    const double Now = GetWorld()->GetTimeSeconds();
    AKerbsideWalker* Who = Cast<AKerbsideWalker>(PC->GetPawn());
    if (AKerbsideWalker* Goes = Going.Get())
    {
        // Carried over the sill while the captured vault plays: up to it, across it, and down.
        const float K = FMath::Clamp(static_cast<float>(Now - GoAt) / ClimbS, 0.f, 1.f), E = K * K * (3.f - 2.f * K);
        const FVector A = FMath::Lerp(GoFrom, GoOver, FMath::Min(1.f, E * 2.f)), B = FMath::Lerp(GoOver, GoTo, FMath::Max(0.f, E * 2.f - 1.f));
        Goes->SetActorLocation(E < .5f ? A : B, false, nullptr, ETeleportType::TeleportPhysics);
        Goes->FaceNow(GoYaw);
        if (K >= 1.f)
        {
            Goes->SetActorEnableCollision(true);
            Goes->GetCharacterMovement()->SetMovementMode(MOVE_Walking);
            Going.Reset();
        }
    }
    Keys(Dt);
    Carry(Who);
    for (TPair<FString, FBroken>& B : Broken) Settle(B.Value);
    // Things lying about are stood on the ground once there is some under them.
    for (TPair<FString, FLying>& L : Lying) if (!L.Value.bStood)
    {
        float Z = 0.f;
        UStaticMesh* Mesh = ModelOf(L.Value.Item);
        if (!Mesh || !AKerbsideLiveCity::FindGround(GetWorld(), L.Value.At + FVector(0.0, 0.0, L.Value.At.Z == 0.0 ? 20000.0 : 60.0), L.Value.At.Z == 0.0 ? 40000.f : 300.f, Z)) continue;
        L.Value.At.Z = Z; L.Value.bStood = true;
        const FBoxSphereBounds Size = Mesh->GetBounds();
        L.Value.Part = Part(Holder(), Mesh, FTransform(FRotator(0.f, GetTypeHash(L.Key) % 360, 0.f), FVector(L.Value.At.X, L.Value.At.Y, Z - Size.Origin.Z + Size.BoxExtent.Z)), false);
    }
    for (auto It = Thrown.CreateIterator(); It; ++It)
    {
        FThrown& T = It.Value();
        UStaticMeshComponent* C = T.Part.Get();
        const float Age = static_cast<float>(Now - T.At);
        if (!C || Age > T.Seconds + 3.f) { if (C) C->DestroyComponent(); It.RemoveCurrent(); continue; }
        if (Age < T.Seconds) { C->SetWorldLocationAndRotation(ArcAt(T.From, T.Speed, Age), FRotator(Age * 420.f, 0.f, Age * 160.f)); continue; }
        // Where it struck: a body from there on, a good part of its speed spent on what it met.
        if (!T.bLanded)
        {
            T.bLanded = true;
            C->SetCollisionEnabled(ECollisionEnabled::PhysicsOnly); C->SetSimulatePhysics(true);
            const FVector V = T.Speed - FVector(0.0, 0.0, 981.0 * T.Seconds);
            C->SetPhysicsLinearVelocity(V * (T.bThrough ? .45 : -.12));
        }
    }
    if ((SinceFence += Dt) > .25f) { SinceFence = 0.f; Fence(); }
    const FVector2D Eye(PC->PlayerCameraManager ? PC->PlayerCameraManager->GetCameraLocation() : PC->GetPawn()->GetActorLocation());
    if (bHolesDirty || (Broken.Num() > HolesMost && FVector2D::Distance(Eye, HolesAt) > 1000.0)) { HolesAt = Eye; bHolesDirty = false; WriteHoles(); }
    if ((SinceLook += Dt) < .5f) return;
    SinceLook = 0.f;
    // Out of the camera's sight for a second: said, and what is due then is done.
    AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    for (TPair<FString, FBroken>& Pair : Broken)
    {
        FBroken& B = Pair.Value;
        if (CameraSees(B.Pane)) { B.UnseenAt = -1.0; continue; }
        if (B.UnseenAt < 0.0) B.UnseenAt = Now;
        if (!Play || Now - B.UnseenAt < 1.0 || Now - B.ToldAt < 4.0) continue;
        if (!B.Pane.Next.IsEmpty()) { B.ToldAt = Now; Play->Act(TEXT("glass"), FString::Printf(TEXT("\"do\":\"turn\",\"id\":%s,\"to\":%s"), *Quoted(Pair.Key), *Quoted(B.Pane.Next))); }
        else if (!B.Pane.bToldUnseen && B.ToldAt < 0.0) { B.ToldAt = Now; Play->Act(TEXT("glass"), FString::Printf(TEXT("\"do\":\"unseen\",\"id\":%s"), *Quoted(Pair.Key))); }
    }
}

TStatId UKerbsideGlass::GetStatId() const { RETURN_QUICK_DECLARE_CYCLE_STAT(UKerbsideGlass, STATGROUP_Tickables); }

void UKerbsideGlass::DrawOn(AKerbsideHUD* Hud, UCanvas* Canvas) const
{
    const APlayerController* PC = GetWorld()->GetFirstPlayerController();
    const AKerbsideWalker* Who = PC ? Cast<AKerbsideWalker>(PC->GetPawn()) : nullptr;
    if (!Hud || !Canvas || !Who || IsClimbing()) return;
    UFont* Font = GEngine ? GEngine->GetMediumFont() : nullptr;
    const float W = Canvas->ClipX, H = Canvas->ClipY;
    const auto Say = [&](const FString& Text)
    {
        float Wide = 0.f, High = 0.f; Hud->GetTextSize(Text, Wide, High, Font, 1.1f);
        const float X = AKerbsidePlay::FootX(GetWorld(), W, Wide + 24.f, H * .77f + High + 5.f);
        Hud->DrawRect(FLinearColor(0.f, 0.f, 0.f, .5f), X, H * .77f - 5.f, Wide + 24.f, High + 10.f);
        Hud->DrawText(Text, FLinearColor::White, X + 12.f, H * .77f, Font, 1.1f);
    };
    if (Charge >= 0.f)
    {
        const float Wide = 160.f, X = (W - Wide) * .5f, Y = H * .56f;
        Hud->DrawRect(FLinearColor(0.f, 0.f, 0.f, .55f), X - 3.f, Y - 3.f, Wide + 6.f, 14.f);
        Hud->DrawRect(FLinearColor(1.f, .72f, .1f), X, Y, Wide * Charge, 8.f);
        return;
    }
    // (Not over the bar of the boarding up of it.)
    if (UKerbsideWork::UnderWay(GetWorld())) return;
    for (const TPair<FString, FBroken>& B : Broken)
        if (B.Value.Pane.State == TEXT("broken") && FVector::Dist2D(B.Value.Pane.At, Who->GetActorLocation()) < ClimbCm && B.Value.Pane.bWay)
            return Say(B.Value.Pane.Ragged > 0.f ? TEXT("Space: climb through (the glass cuts)") : TEXT("Space: climb through"));
    if (Hand.IsEmpty())
    {
        const FVector Feet = Who->GetActorLocation() - FVector(0.0, 0.0, 90.0);
        for (const TPair<FString, FLying>& L : Lying) if (L.Value.Part.IsValid() && FVector::Dist(L.Value.At, Feet) < PickCm) return Say(FString::Printf(TEXT("Click: pick up the %s"), *L.Value.Item.Replace(TEXT("_"), TEXT(" "))));
    }
}
