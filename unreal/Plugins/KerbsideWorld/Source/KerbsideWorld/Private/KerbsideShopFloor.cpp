#include "KerbsideShopFloor.h"

#include "Camera/CameraActor.h"
#include "Camera/CameraComponent.h"
#include "Components/InstancedStaticMeshComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Components/SphereComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/Canvas.h"
#include "Engine/Engine.h"
#include "Engine/Font.h"
#include "Engine/StaticMesh.h"
#include "Engine/Texture2D.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/Character.h"
#include "GameFramework/PlayerController.h"
#include "HAL/IConsoleManager.h"
#include "HttpModule.h"
#include "Interfaces/IHttpRequest.h"
#include "Interfaces/IHttpResponse.h"
#include "KerbsideArms.h"
#include "KerbsideDoors.h"
#include "KerbsideJson.h"
#include "KerbsideLiveCity.h"
#include "KerbsidePlay.h"
#include "KerbsideWork.h"
#include "KerbsideWorldActors.h"
#include "Misc/PackageName.h"
#include "PhysicsEngine/BodySetup.h"
#include "PhysicsEngine/PhysicsConstraintComponent.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"

using namespace KerbsideJson;

namespace
{
    const TCHAR* GoodsFolder = TEXT("/Game/KerbsideRuntime/Goods");
    const TCHAR* GarmentsFolder = TEXT("/Game/KerbsideRuntime/Garments");
    const TCHAR* BagMesh = TEXT("/Game/KerbsideRuntime/Bags/leather.leather");
    //: Out of the rooms this long is out of the shop (s): the doorway's own sill is no room's floor.
    constexpr float OutSeconds = .8f;
    constexpr double RefusedSeconds = 4.0;
    const FLinearColor Ink(.02f, .05f, .1f, .82f), Blue(.05f, .22f, .62f, .95f), Soft(.8f, .84f, .9f, 1.f);

    //: The sidecar's names are its own list; nothing else is looked for.
    bool Plain(const FString& Name)
    {
        for (const TCHAR C : Name) if (!(FChar::IsAlnum(C) || C == TEXT('_') || C == TEXT('-'))) return false;
        return !Name.IsEmpty();
    }
    FString AssetIn(const TCHAR* Folder, const FString& Name)
    {
        const FString Own = Name.Replace(TEXT("-"), TEXT("_"));
        return FString::Printf(TEXT("%s/%s.%s"), Folder, *Own, *Own);
    }
    /** Something for physics and the camera to meet: a box about the mesh, its lowest ``Share`` of the height, where it has none. */
    void BoxAbout(UStaticMesh* Mesh, double Share)
    {
        if (!Mesh->GetBodySetup()) Mesh->CreateBodySetup();
        UBodySetup* Shape = Mesh->GetBodySetup();
        if (!Shape || Shape->AggGeom.GetElementCount()) return;
        const FBox Box = Mesh->GetBoundingBox();
        FKBoxElem Whole(Box.GetSize().X, Box.GetSize().Y, Box.GetSize().Z * Share);
        Whole.Center = FVector(Box.GetCenter().X, Box.GetCenter().Y, Box.Min.Z + Box.GetSize().Z * Share * .5);
        Shape->AggGeom.BoxElems.Add(Whole);
        Shape->InvalidatePhysicsData();
        Shape->CreatePhysicsMeshes();
    }
    //: For a tour, to find where a strap lies best (Kerbside.Strap); nought: as Seat says.
    FVector GTrySeat = FVector::ZeroVector;
    AKerbsideLiveCity* CityIn(const UWorld* World)
    {
        const TActorIterator<AKerbsideLiveCity> It(World);
        return It ? *It : nullptr;
    }
}

UKerbsideShopFloor* UKerbsideShopFloor::In(const UWorld* World) { return World ? World->GetSubsystem<UKerbsideShopFloor>() : nullptr; }
TStatId UKerbsideShopFloor::GetStatId() const { RETURN_QUICK_DECLARE_CYCLE_STAT(UKerbsideShopFloor, STATGROUP_Tickables); }
void UKerbsideShopFloor::Deinitialize() { Clear(); Super::Deinitialize(); }

// ---- the city, asked ------------------------------------------------------------------------------

void UKerbsideShopFloor::Ask(const FString& Body, TFunction<void(const TSharedPtr<FJsonObject>&)> Then)
{
    const AKerbsideLiveCity* City = CityIn(GetWorld());
    if (!City) return;
    const TSharedRef<IHttpRequest, ESPMode::ThreadSafe> Request = FHttpModule::Get().CreateRequest();
    Request->SetURL(City->SidecarUrl + (Body.IsEmpty() ? TEXT("/shop?frame=ue") : TEXT("/command")));
    Request->SetVerb(Body.IsEmpty() ? TEXT("GET") : TEXT("POST"));
    Request->SetHeader(TEXT("Content-Type"), TEXT("application/json"));
    if (!Body.IsEmpty()) Request->SetContentAsString(Body);
    Request->SetTimeout(8.f);
    TWeakObjectPtr<UKerbsideShopFloor> Self(this);
    Request->OnProcessRequestComplete().BindLambda([Self, Then](FHttpRequestPtr, FHttpResponsePtr Response, bool bDone)
    {
        if (!Self.IsValid()) return;
        TSharedPtr<FJsonObject> Told;
        if (bDone && Response.IsValid() && Response->GetResponseCode() == 200)
            FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Response->GetContentAsString()), Told);
        Then(Told);
    });
    Request->ProcessRequest();
}

void UKerbsideShopFloor::ComeAndGo(float Dt)
{
    const UKerbsideDoorways* Doors = GetWorld()->GetSubsystem<UKerbsideDoorways>();
    const APlayerController* PC = GetWorld()->GetFirstPlayerController();
    const ACharacter* Me = PC ? Cast<ACharacter>(PC->GetPawn()) : nullptr;
    if (!Doors || !Me || bAsking) return;
    OutFor = Doors->IsIndoors() ? 0.f : OutFor + Dt;
    if (OutFor > OutSeconds)
    {
        Refused.Reset();
        if (Number) { Number = 0; bAsking = true; Clear(); Ask(TEXT("{\"act\":\"shop_out\"}"), [this](const TSharedPtr<FJsonObject>&) { bAsking = false; }); }
        return;
    }
    if (Number || OutFor > 0.f) return;
    // Indoors: the shops whose doors you may have come in by, the nearest first, till the city says yes.
    const FVector Feet = Me->GetActorLocation() - FVector(0.0, 0.0, Me->GetSimpleCollisionHalfHeight());
    TArray<UKerbsideDoorways::FShopDoor> Near;
    Doors->ShopsRound(Feet, Near);
    for (const UKerbsideDoorways::FShopDoor& D : Near)
    {
        const FString Key = FString::Printf(TEXT("%s@%d,%d"), *D.Building, FMath::RoundToInt(D.At.X), FMath::RoundToInt(D.At.Y));
        if (const double* Again = Refused.Find(Key); Again && FPlatformTime::Seconds() < *Again) continue;
        FString Lamps;
        for (const FVector& L : D.Lamps) Lamps += FString::Printf(TEXT("%s[%.1f,%.1f]"), Lamps.IsEmpty() ? TEXT("") : TEXT(","), L.X, L.Y);
        bAsking = true;
        Ask(FString::Printf(TEXT("{\"act\":\"shop_in\",\"id\":%s,\"doorUe\":{\"x\":%.1f,\"y\":%.1f,\"z\":%.1f,\"nx\":%.5f,\"ny\":%.5f},\"meUe\":[%.1f,%.1f],\"lampsUe\":[%s]}"),
            *Quoted(D.Building), D.At.X, D.At.Y, D.FloorZ, D.Into.X, D.Into.Y, Feet.X, Feet.Y, *Lamps), [this, Key](const TSharedPtr<FJsonObject>& Told)
        {
            bAsking = false;
            if (Told.IsValid() && Flag(Told, TEXT("ok"))) { Number = static_cast<int32>(Num(Told, TEXT("n"))); Fetch(); }
            // (No answer at all is the city still starting: asked again.)
            else if (Told.IsValid()) Refused.Add(Key, FPlatformTime::Seconds() + RefusedSeconds);
        });
        return;
    }
}

void UKerbsideShopFloor::Fetch()
{
    if (bFetching) return;
    bFetching = true;
    Ask(FString(), [this](const TSharedPtr<FJsonObject>& Told) { bFetching = false; if (Told.IsValid() && Number) Lay(Told); });
}

// ---- what stands on the shelves -------------------------------------------------------------------

FTransform UKerbsideShopFloor::Stands(const FGood& Good) const
{
    const AKerbsideLiveCity* City = CityIn(GetWorld());
    return FTransform(FRotator(0.f, Good.Yaw + (City ? City->ImportYaw : 0.f), 0.f), Good.At, FVector(Products[Good.Product].Scale));
}

void UKerbsideShopFloor::Clear()
{
    for (const TSharedPtr<FStreamableHandle>& H : Loading) if (H.IsValid()) H->CancelHandle();
    Loading.Reset(); Shown.Reset(); Products.Reset(); Goods.Reset(); Gone.Reset(); Middles.Reset(); Radii.Reset(); Pictures.Reset();
    if (Shelves) Shelves->Destroy();
    Shelves = nullptr; Drawn = 0; Looked = INDEX_NONE;
}

void UKerbsideShopFloor::Lay(const TSharedPtr<FJsonObject>& Told)
{
    const TSet<int32> Taken = Gone;
    Clear();
    // (The models of the shop you were last in are held till now: back in at its door, they are there.)
    const TArray<TObjectPtr<UStaticMesh>> Last = MoveTemp(Kept);
    Kept.Reset();
    Drawn = static_cast<int32>(Num(Told, TEXT("n")));
    for (const auto& O : Objects(Told, TEXT("items")))
        Products.Add({ Str(O, TEXT("sku")), Str(O, TEXT("name")), Str(O, TEXT("price")), Str(O, TEXT("effect")), Str(O, TEXT("model")), !Str(O, TEXT("wear")).IsEmpty(), Float(O, TEXT("scale"), 1.f) });
    const TArray<TSharedPtr<FJsonValue>>& L = *Arr(Told, TEXT("goods"));
    for (int32 I = 0; I + 4 < L.Num(); I += 5)
    {
        FGood G;
        G.Product = static_cast<int32>(L[I]->AsNumber());
        G.At = FVector(L[I + 1]->AsNumber(), L[I + 2]->AsNumber(), L[I + 3]->AsNumber());
        G.Yaw = static_cast<float>(L[I + 4]->AsNumber());
        if (!Products.IsValidIndex(G.Product)) return Clear();
        Goods.Add(G); Middles.Add(G.At); Radii.Add(0.f);
    }
    Gone = Taken;
    Shelves = GetWorld()->SpawnActor<AActor>();
    USceneComponent* Root = NewObject<USceneComponent>(Shelves);
    Shelves->SetRootComponent(Root); Root->RegisterComponent();
    Shown.SetNum(Products.Num());
    LaidAt = FPlatformTime::Seconds();
    TWeakObjectPtr<UKerbsideShopFloor> Self(this);
    const int32 For = Drawn;
    for (int32 P = 0; P < Products.Num(); ++P)
    {
        if (!Plain(Products[P].Model)) continue;
        const FSoftObjectPath Path(AssetIn(Products[P].bWorn ? *FString::Printf(TEXT("%s/Hung"), GarmentsFolder) : GoodsFolder, Products[P].Model));
        if (!FPackageName::DoesPackageExist(Path.GetLongPackageName())) { UE_LOG(LogTemp, Warning, TEXT("Kerbside shop: no model for %s"), *Products[P].Model); continue; }
        Loading.Add(Streamable.RequestAsyncLoad(Path, FStreamableDelegate::CreateLambda([Self, P, Path, For]()
        {
            if (UKerbsideShopFloor* S = Self.Get(); S && S->Drawn == For) S->Dress(P, Cast<UStaticMesh>(Path.ResolveObject()));
        }), FStreamableManager::AsyncLoadHighPriority));   // (before the tiles far down the street: behind 2,000 of them it was 25 s)
    }
    UE_LOG(LogTemp, Display, TEXT("Kerbside shop: %s, %d goods of %d kinds"), *Str(Told, TEXT("name")), Goods.Num(), Products.Num());
}

void UKerbsideShopFloor::Dress(int32 Product, UStaticMesh* Mesh)
{
    if (!Mesh || !Shelves || !Shown.IsValidIndex(Product) || Shown[Product]) return;
    UInstancedStaticMeshComponent* Set = NewObject<UInstancedStaticMeshComponent>(Shelves);
    Set->SetStaticMesh(Mesh);
    Set->SetCollisionEnabled(ECollisionEnabled::NoCollision);
    if (Products[Product].bWorn)
    {
        // (The camera comes in before a rail of clothes, as before a wall: never inside a sweater. You walk by them.)
        BoxAbout(Mesh, 1.0);
        Set->SetCollisionEnabled(ECollisionEnabled::QueryOnly);
        Set->SetCollisionResponseToAllChannels(ECR_Ignore);
        Set->SetCollisionResponseToChannel(ECC_Camera, ECR_Block);
    }
    Set->SetCanEverAffectNavigation(false);
    Set->SetupAttachment(Shelves->GetRootComponent());
    Set->RegisterComponent();
    Shown[Product] = Set;
    Kept.AddUnique(Mesh);
    const FBoxSphereBounds Bounds = Mesh->GetBounds();
    for (int32 I = 0; I < Goods.Num(); ++I)
    {
        FGood& G = Goods[I];
        if (G.Product != Product) continue;
        const FTransform At = Stands(G);
        G.Instance = Set->AddInstance(At, true);
        Middles[I] = At.TransformPosition(Bounds.Origin);
        Radii[I] = FMath::Clamp(static_cast<float>(Bounds.SphereRadius) * Products[Product].Scale * .8f, 5.f, 45.f);
        if (Gone.Contains(I)) Show(I, false);
    }
    int32 Bare = 0;
    for (const auto& Laid : Shown) Bare += Laid ? 0 : 1;
    if (!Bare) UE_LOG(LogTemp, Display, TEXT("Kerbside shop: all of it on the shelves after %.1f s"), FPlatformTime::Seconds() - LaidAt);
}

void UKerbsideShopFloor::Show(int32 Good, bool bThere)
{
    if (!Goods.IsValidIndex(Good) || Goods[Good].Instance == INDEX_NONE) return;
    FTransform At = Stands(Goods[Good]);
    if (!bThere) At.SetScale3D(FVector::ZeroVector);
    Shown[Goods[Good].Product]->UpdateInstanceTransform(Goods[Good].Instance, At, true, true, true);
}

void UKerbsideShopFloor::Read(const TSharedPtr<FJsonObject>& Told)
{
    if (!Told.IsValid()) return;
    const TSharedPtr<FJsonObject> Shop = Obj(Told, TEXT("shop")), Bag = Obj(Told, TEXT("bag")), Card = Obj(Shop, TEXT("card")), Till = Obj(Shop, TEXT("checkout"));
    bBag = Bag.IsValid(); BagFill = Float(Bag, TEXT("fill"));
    Warn = Str(Told, TEXT("warn"));
    Outfit.Reset();
    if (const TSharedPtr<FJsonObject> On = Obj(Told, TEXT("worn")))
        for (const auto& P : On->Values) if (P.Value.IsValid() && P.Value->Type == EJson::Object) Outfit.Add(FName(*FString(P.Key)), Str(P.Value->AsObject(), TEXT("id")));
    Closet.Reset();
    if (UKerbsideDoorways* Doors = GetWorld()->GetSubsystem<UKerbsideDoorways>())
    {
        Doors->ShopsShut.Reset();
        for (const auto& O : Objects(Told, TEXT("shut"))) Doors->ShopsShut.Add(Str(O, TEXT("id")), Str(O, TEXT("text")));
    }
    Slip.Reset();
    if (const TSharedPtr<FJsonObject> R = Obj(Told, TEXT("receipt")))
    {
        Slip.Add({ Str(R, TEXT("shop")), FString() });
        for (const auto& O : Objects(R, TEXT("lines"))) Slip.Add({ Str(O, TEXT("text")), Str(O, TEXT("price")) });
        Slip.Add({ TEXT("Tax"), Str(R, TEXT("tax")) });
        Slip.Add({ TEXT("Paid, ") + Str(R, TEXT("by")), Str(R, TEXT("total")) });
        Slip.Add({ TEXT("Left on it"), Str(R, TEXT("left")) });
    }
    for (const auto& O : Objects(Told, TEXT("closet"))) Closet.Emplace(Str(O, TEXT("id")), Str(O, TEXT("name")));
    const int32 N = static_cast<int32>(Num(Shop, TEXT("n")));
    if (Shop.IsValid() && N == Drawn)
    {
        TSet<int32> Now;
        for (const TSharedPtr<FJsonValue>& V : *Arr(Shop, TEXT("gone"))) Now.Add(static_cast<int32>(V->AsNumber()));
        for (const int32 I : Now) if (!Gone.Contains(I)) Show(I, false);
        for (const int32 I : Gone) if (!Now.Contains(I)) Show(I, true);
        Gone = MoveTemp(Now);
    }
    const bool bHad = bCheckout || !CardSku.IsEmpty();
    CardSku = Str(Card, TEXT("sku")); CardName = Str(Card, TEXT("name")); CardPrice = Str(Card, TEXT("price"));
    CardGood = Card.IsValid() ? static_cast<int32>(Num(Card, TEXT("good"), -1.0)) : INDEX_NONE;
    bCheckout = Till.IsValid(); bConfirm = Flag(Till, TEXT("confirm"));
    PayWord = Str(Till, TEXT("pay")); Total = Str(Till, TEXT("total")); Tax = Str(Till, TEXT("tax"));
    Bill.Reset();
    for (const auto& O : Objects(Till, TEXT("lines"))) Bill.Add({ Str(O, TEXT("text")), Str(O, TEXT("price")) });
    // Something to press: the mouse is let go of, once, as it is for the phone; and it is back to looking round when that is answered.
    const bool bNow = bCheckout || !CardSku.IsEmpty();
    AKerbsideHUD* Hud = AKerbsideHUD::Of(GetWorld()->GetFirstPlayerController());
    if (Hud && bNow && !bHad && !Hud->IsMouseFree()) { Hud->FreeMouse(false); bFreed = true; }
    else if (!bNow && bFreed) { if (Hud && Hud->IsMouseFree()) Hud->CaptureMouse(); bFreed = false; }
}

// ---- what you point at ------------------------------------------------------------------------------

int32 UKerbsideShopFloor::Pointed(const TArray<FVector>& Middles, const TArray<float>& Radii, const TSet<int32>& Without, const FVector& Eye, const FVector& Way, const FVector& Me, float Reach)
{
    int32 Best = INDEX_NONE;
    double Nearest = UE_DOUBLE_BIG_NUMBER;
    for (int32 I = 0; I < Middles.Num(); ++I)
    {
        if (Radii[I] <= 0.f || Without.Contains(I) || FVector::DistSquared(Middles[I], Me) > Reach * Reach) continue;
        const FVector To = Middles[I] - Eye;
        const double Along = To | Way;
        if (Along <= 0.0) continue;
        const double Off = FMath::Sqrt(FMath::Max(0.0, To.SizeSquared() - Along * Along));
        // (The one the look goes through first; of two as near, the one it is truer to.)
        if (Off < Radii[I] && Along + Off * 2.0 < Nearest) { Nearest = Along + Off * 2.0; Best = I; }
    }
    return Best;
}

bool UKerbsideShopFloor::Beside(int32 Good, FVector& OutFeet, float& OutYaw) const
{
    const APlayerController* PC = GetWorld()->GetFirstPlayerController();
    const ACharacter* Me = PC ? Cast<ACharacter>(PC->GetPawn()) : nullptr;
    if (!Me || !Middles.IsValidIndex(Good)) return false;
    const FVector Here = Me->GetActorLocation();
    const float Half = Me->GetSimpleCollisionHalfHeight();
    FCollisionQueryParams Not(NAME_None, false, Me);
    double Best = UE_DOUBLE_BIG_NUMBER;
    for (const float Away : { 95.f, 125.f })
        for (int32 K = 0; K < 16; ++K)
        {
            FVector At = Middles[Good] + FRotator(0.f, K * 22.5f, 0.f).Vector() * Away;
            At.Z = Here.Z + 4.0;
            const double Far = FVector::DistSquared2D(At, Here);
            if (Far >= Best || GetWorld()->OverlapBlockingTestByChannel(At, FQuat::Identity, ECC_Pawn, FCollisionShape::MakeCapsule(Me->GetSimpleCollisionRadius(), Half - 2.f), Not)) continue;
            // (Not from behind the wall it hangs on.)
            FHitResult Hit;
            if (GetWorld()->LineTraceSingleByChannel(Hit, At, FVector(Here.X, Here.Y, At.Z + 60.0), ECC_Pawn, Not) && Hit.Distance < 5.f) continue;
            Best = Far; OutFeet = At - FVector(0.0, 0.0, Half); OutYaw = static_cast<float>((Middles[Good] - At).Rotation().Yaw);
        }
    return Best < UE_DOUBLE_BIG_NUMBER;
}

int32 UKerbsideShopFloor::GoodOf(const FString& Sku) const
{
    const APlayerController* PC = GetWorld()->GetFirstPlayerController();
    const FVector Me = PC && PC->GetPawn() ? PC->GetPawn()->GetActorLocation() : FVector::ZeroVector;
    int32 Best = INDEX_NONE;
    for (int32 I = 0; I < Goods.Num(); ++I)
        if (!Gone.Contains(I) && (Products[Goods[I].Product].Sku == Sku || (Sku == TEXT("*worn") && Products[Goods[I].Product].bWorn) || (Sku == TEXT("*") && !Products[Goods[I].Product].bWorn))
            && (Best == INDEX_NONE || FVector::DistSquared(Goods[I].At, Me) < FVector::DistSquared(Goods[Best].At, Me))) Best = I;
    return Best;
}

bool UKerbsideShopFloor::TakePointed()
{
    AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    if (!Play || Looked == INDEX_NONE) return false;
    Play->Act(TEXT("shop_take"), FString::Printf(TEXT("\"good\":%d"), Looked));
    return true;
}

void UKerbsideShopFloor::Tick(float Dt)
{
    Super::Tick(Dt);
    if (!GetWorld()->IsGameWorld()) return;
    if ((SinceLook += Dt) > .25f) { ComeAndGo(SinceLook); SinceLook = 0.f; }
    APlayerController* PC = GetWorld()->GetFirstPlayerController();
    ACharacter* Me = PC ? Cast<ACharacter>(PC->GetPawn()) : nullptr;
    const AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    const AKerbsideHUD* Hud = AKerbsideHUD::Of(PC);
    Looked = INDEX_NONE;
    if (Me && Drawn && CardSku.IsEmpty() && !(Play && (Play->IsHeld() || Play->IsPhoneOut())))
    {
        FVector Eye, Way; FRotator Seen;
        PC->GetPlayerViewPoint(Eye, Seen);
        Way = Seen.Vector();
        if ((FaceFor -= Dt) > 0.f && Middles.IsValidIndex(FaceGood)) PC->SetControlRotation(PC->GetControlRotation() + ((Middles[FaceGood] - Eye).Rotation() - Seen).GetNormalized() * .3f);
        if (Hud && Hud->IsMouseFree()) PC->DeprojectMousePositionToWorld(Eye, Way);
        Looked = Pointed(Middles, Radii, Gone, Eye, Way, Me->GetActorLocation() + FVector(0.0, 0.0, 20.0), ReachCm);
        // (Aiming, the button is the trigger's.)
        if (const UKerbsideArms* Arms = GetWorld()->GetSubsystem<UKerbsideArms>(); Arms && Arms->IsAiming()) Looked = INDEX_NONE;
        if (Looked != INDEX_NONE && Hud && !Hud->IsMouseFree() && PC->WasInputKeyJustPressed(EKeys::LeftMouseButton)) TakePointed();
    }
    // Your bag: hung anew when you change bodies.
    if (Me && Wearer.Get() != Me) { Mine = FKerbsideBagOn(); Wearer = Me; }
    if (Me && Outfit.Num()) Worn.Dress(Me, Outfit);
    if (Me)
    {
        const FString* Top = Outfit.Find(TEXT("dress"));
        if (!Top || Top->IsEmpty()) Top = Outfit.Find(TEXT("top"));
        const USkeletalMesh* Body = Me->GetMesh()->GetSkeletalMeshAsset();
        const FString Path = Body ? Body->GetPathName() : FString();
        FString Person = FKerbsideWorn::PersonOf(Path), Rest;
        if (Person.IsEmpty() && Path.Split(TEXT("/Garments/On/"), nullptr, &Rest)) Rest.Split(TEXT("/"), &Person, nullptr);
        Hang(Mine, Me->GetMesh(), bBag && !Me->IsHidden(), BagFill, GTrySeat.IsZero() ? Seat(IsThick(Person, Top ? *Top : FString())) : GTrySeat);
    }
}

// ---- the bag ----------------------------------------------------------------------------------------

void UKerbsideShopFloor::Hang(FKerbsideBagOn& On, USkeletalMeshComponent* Body, bool bOn, float Fill, const FVector& At)
{
    if (!Body) return;
    if (!bOn)
    {
        if (On.Bag && On.Bag->IsVisible()) { On.Bag->SetVisibility(false); On.Bag->SetSimulatePhysics(false); }
        On.Fill = -1.f;
        return;
    }
    const auto Bone = [Body](const TCHAR* End)
    {
        for (int32 B = 0; B < Body->GetNumBones(); ++B) if (Body->GetBoneName(B).ToString().EndsWith(End)) return Body->GetBoneName(B);
        return FName();
    };
    if (!On.Bag)
    {
        UStaticMesh* Mesh = LoadObject<UStaticMesh>(nullptr, BagMesh);
        const FName Arm = Bone(TEXT("LeftArm")), Neck = Bone(TEXT("Neck")), Chest = Bone(TEXT("Spine2"));
        if (!Mesh || Arm.IsNone() || Neck.IsNone() || Chest.IsNone()) return;
        // Something for physics to swing: a box about the bag itself, the lower half (the rest is strap).
        BoxAbout(Mesh, .45);
        AActor* Of = Body->GetOwner();
        On.Held = NewObject<USphereComponent>(Of);
        On.Held->InitSphereRadius(1.5f);
        On.Held->SetupAttachment(Body, Chest);   // (not the arm: the bag would be waved about with it)
        On.Held->SetUsingAbsoluteRotation(true);   // (nor turned with the chest, which twists at every step)
        On.Held->SetCollisionEnabled(ECollisionEnabled::QueryAndPhysics);
        On.Held->SetCollisionResponseToAllChannels(ECR_Ignore);
        On.Held->SetCanEverAffectNavigation(false);
        On.Held->RegisterComponent();
        On.Bag = NewObject<UStaticMeshComponent>(Of);
        On.Bag->SetStaticMesh(Mesh);
        On.Bag->SetCollisionEnabled(ECollisionEnabled::QueryAndPhysics);
        On.Bag->SetCollisionObjectType(ECC_PhysicsBody);
        On.Bag->SetCollisionResponseToAllChannels(ECR_Ignore);
        On.Bag->SetCanEverAffectNavigation(false);
        On.Bag->RegisterComponent();
        On.Strap = NewObject<UPhysicsConstraintComponent>(Of);
        On.Strap->SetupAttachment(On.Held);
        On.Strap->SetDisableCollision(true);
        On.Strap->SetLinearXLimit(LCM_Locked, 0.f); On.Strap->SetLinearYLimit(LCM_Locked, 0.f); On.Strap->SetLinearZLimit(LCM_Locked, 0.f);
        // (Its frame has X down and Z ahead: forward and back it swings, about Y, the second; towards you, about
        // Z, it cannot, much, for you are there; nor does it spin.)
        On.Strap->SetAngularSwing1Limit(ACM_Limited, 3.f); On.Strap->SetAngularSwing2Limit(ACM_Limited, 16.f); On.Strap->SetAngularTwistLimit(ACM_Limited, 10.f);
        On.Strap->RegisterComponent();
    }
    if (!On.Seat.Equals(At, .001))
    {
        // On top of the shoulder, by the arm: where a strap lies on what they have on.
        const FVector A = Body->GetSocketLocation(Bone(TEXT("LeftArm"))), N = Body->GetSocketLocation(Bone(TEXT("Neck")));
        On.Held->SetWorldLocation(A + (A - N).GetSafeNormal2D() * At.Y + FVector(0.0, 0.0, At.X));
        if (On.Bag->IsSimulatingPhysics()) On.Bag->SetSimulatePhysics(false);
        On.Seat = At;
    }
    const FQuat Facing = FRotator(0.f, Body->GetOwner()->GetActorRotation().Yaw, 0.f).Quaternion();
    On.Held->SetWorldRotation(Facing);
    // (Not drawn when the body it hangs on is not: through your own eyes the strap hung across the view.)
    if (On.Bag->bOwnerNoSee != Body->bOwnerNoSee) On.Bag->SetOwnerNoSee(Body->bOwnerNoSee);
    const FVector Top = On.Held->GetComponentLocation();
    // Put where it hangs: at first, when it is shown again, and after a jump no swing could follow.
    if (!On.Bag->IsVisible() || !On.Bag->IsSimulatingPhysics() || FVector::DistSquared(Top, On.Was) > FMath::Square(150.0))
    {
        On.Bag->SetVisibility(true);
        On.Strap->BreakConstraint();
        const AKerbsideLiveCity* City = CityIn(Body->GetWorld());
        // (The hip holds it out from under the shoulder, and it lies behind the arm: it swings about that.)
        const FVector Down = Facing.RotateVector(Hangs(At.Z));
        const FQuat Way = FRotationMatrix::MakeFromZX(-Down, Facing.GetForwardVector()).ToQuat();
        On.Bag->SetWorldLocationAndRotation(Top, Way * FRotator(0.f, City ? City->ImportYaw : 0.f, 0.f).Quaternion(), false, nullptr, ETeleportType::ResetPhysics);
        On.Bag->SetSimulatePhysics(true);
        On.Bag->SetAngularDamping(1.6f); On.Bag->SetLinearDamping(.15f);
        On.Strap->SetWorldLocationAndRotation(Top, FRotationMatrix::MakeFromXZ(Down, Facing.GetForwardVector()).ToQuat());
        On.Strap->SetConstrainedComponents(On.Held, NAME_None, On.Bag, NAME_None);
        On.Fill = -1.f;
    }
    On.Was = Top;
    if (!FMath::IsNearlyEqual(Fill, On.Fill, .01f)) { On.Bag->SetMassOverrideInKg(NAME_None, BagKg(Fill), true); On.Fill = Fill; }
}

void UKerbsideShopFloor::HangOn(int32 Slot, USkeletalMeshComponent* Body, float Fill)
{
    if (Slot < 0 || (Fill < 0.f && !Theirs.IsValidIndex(Slot))) return;
    if (Theirs.Num() <= Slot) Theirs.SetNum(Slot + 1);
    // (The live city let its people go and made new ones: theirs are gone with them.)
    if (Theirs[Slot].Bag && (!IsValid(Theirs[Slot].Bag) || (Body && Theirs[Slot].Bag->GetOwner() != Body->GetOwner()))) Theirs[Slot] = FKerbsideBagOn();
    if (Fill < 0.f) { Hang(Theirs[Slot], Body, false, 0.f, FVector::ZeroVector); return; }
    const USkeletalMesh* Mesh = Body ? Body->GetSkeletalMeshAsset() : nullptr;
    Hang(Theirs[Slot], Body, true, Fill, Seat(IsThick(Mesh ? FKerbsideWorn::PersonOf(Mesh->GetPathName()) : FString(), FString())));
}

// ---- on the screen ------------------------------------------------------------------------------------

UTexture2D* UKerbsideShopFloor::Picture(const FString& Sku)
{
    if (const TObjectPtr<UTexture2D>* Had = Pictures.Find(Sku)) return *Had;
    const FSoftObjectPath Path(AssetIn(*FString::Printf(TEXT("%s/Cards"), GarmentsFolder), Sku));
    UTexture2D* Found = Plain(Sku) && FPackageName::DoesPackageExist(Path.GetLongPackageName()) ? Cast<UTexture2D>(Path.TryLoad()) : nullptr;
    Pictures.Add(Sku, Found);
    return Found;
}

void UKerbsideShopFloor::DrawOn(AKerbsideHUD* Hud, UCanvas* Canvas)
{
    UFont* Font = GEngine ? GEngine->GetMediumFont() : nullptr;
    if (!Hud || !Canvas || !Font) return;
    const float W = Canvas->ClipX, H = Canvas->ClipY;
    const auto Wide = [&](const FString& T, float S) { float X = 0.f, Y = 0.f; Hud->GetTextSize(T, X, Y, Font, S); return FVector2D(X, Y); };
    const auto Button = [&](const FString& Word, const FString& Act, const FBox2D& At, bool bMain)
    {
        Hud->AddButton(At, Act, Act);
        const FVector2D Size = Wide(Word, 1.15f), C = At.GetCenter();
        Hud->DrawRect(Hud->Over(At) ? FLinearColor(.12f, .36f, .85f, 1.f) : bMain ? Blue : FLinearColor(.16f, .19f, .25f, .95f), At.Min.X, At.Min.Y, At.GetSize().X, At.GetSize().Y);
        Hud->DrawText(Word, FLinearColor::White, C.X - Size.X * .5f, C.Y - Size.Y * .5f, Font, 1.15f);
    };
    if (!Warn.IsEmpty())
    {
        // (Quiet, along the bottom, on two lines if it needs them.)
        FString A = Warn, B;
        if (Wide(A, 1.f).X > W * .8f && Warn.Split(TEXT(". "), &A, &B)) A += TEXT(".");
        float Y = H - 72.f;
        for (const FString& Line : { A, B })
        {
            if (Line.IsEmpty()) continue;
            const FVector2D S = Wide(Line, 1.f);
            Hud->DrawRect(FLinearColor(0.f, 0.f, 0.f, .5f), (W - S.X) * .5f - 12.f, Y - 4.f, S.X + 24.f, S.Y + 8.f);
            Hud->DrawText(Line, Soft, (W - S.X) * .5f, Y, Font, 1.f);
            Y += S.Y + 8.f;
        }
    }
    if (Hud->IsMouseFree() && CardSku.IsEmpty())
    {
        // (What of yours can go back on: a row of buttons over the line, the pointer out. In the street, only what you came in.)
        float X = 24.f, Y = H - 126.f;
        for (int32 I = 0; I < FMath::Min(4, Closet.Num()); ++I)
        {
            if (!Drawn && Closet[I].Key != TEXT("own")) continue;
            const FString Word = TEXT("Put on: ") + Closet[I].Value;
            const FBox2D At(FVector2D(X, Y), FVector2D(X + Wide(Word, 1.f).X + 28.f, Y + 36.f));
            Hud->AddButton(At, TEXT("wear"), Closet[I].Key);
            Hud->DrawRect(Hud->Over(At) ? Blue : Ink, At.Min.X, At.Min.Y, At.GetSize().X, At.GetSize().Y);
            Hud->DrawText(Word, FLinearColor::White, X + 14.f, Y + 9.f, Font, 1.f);
            X = At.Max.X + 10.f;
        }
    }
    if (Slip.Num() && !bCheckout && CardSku.IsEmpty())
    {
        // The receipt, where the list was.
        const float Row = 24.f, PanelW = 340.f, High = 28.f + Row * Slip.Num(), X = W - PanelW - 40.f;
        float Y = FMath::Max(20.f, (H - High) * .5f);
        Hud->DrawRect(FLinearColor(.95f, .95f, .94f, 1.f), X, Y, PanelW, High);
        Y += 14.f;
        for (const FLine& L : Slip)
        {
            const FLinearColor Print(.05f, .06f, .08f);
            Hud->DrawText(L.Text, Print, X + 16.f, Y, Font, 1.f);
            Hud->DrawText(L.Price, Print, X + PanelW - 16.f - Wide(L.Price, 1.f).X, Y, Font, 1.f);
            Y += Row;
        }
    }
    if (!Drawn) return;
    if (!CardSku.IsEmpty())
    {
        // The piece's picture above it, and the two words under the picture; kept on the screen.
        const FVector At = Middles.IsValidIndex(CardGood) ? Hud->Project(Middles[CardGood]) : FVector::ZeroVector;
        const float X = FMath::Clamp(At.Z > 0.0 ? static_cast<float>(At.X) - CardWide * .5f : (W - CardWide) * .5f, 16.f, W - CardWide - 16.f);
        const float Y = FMath::Clamp(At.Z > 0.0 ? static_cast<float>(At.Y) - CardHigh - 130.f : H * .25f, 16.f, H - CardHigh - 120.f);
        Hud->AddButton(FBox2D(FVector2D(X - 8.f, Y - 8.f), FVector2D(X + CardWide + 8.f, Y + CardHigh + 86.f)), FString(), FString());
        Hud->DrawRect(FLinearColor(.95f, .95f, .94f, 1.f), X - 8.f, Y - 8.f, CardWide + 16.f, CardHigh + 94.f);
        UTexture2D* Seen = Picture(CardSku);
#if WITH_EDITOR
        // (Still being made ready, in the editor's own build: the card stays plain, for the engine puts a chequered square there.)
        if (Seen && Seen->IsDefaultTexture()) Seen = nullptr;
#endif
        if (Seen) Hud->DrawTexture(Seen, X, Y, CardWide, CardHigh, 0.f, 0.f, 1.f, 1.f, FLinearColor::White, BLEND_Opaque);
        Hud->DrawText(CardName, FLinearColor(.05f, .06f, .08f), X + 4.f, Y + CardHigh + 8.f, Font, 1.1f);
        Hud->DrawText(CardPrice, FLinearColor(.05f, .06f, .08f), X + CardWide - 4.f - Wide(CardPrice, 1.1f).X, Y + CardHigh + 8.f, Font, 1.1f);
        const float Half = CardWide * .5f, Low = Y + CardHigh + 38.f;
        Button(TEXT("Try on"), TEXT("shop_try"), FBox2D(FVector2D(X, Low), FVector2D(X + Half - 4.f, Low + 38.f)), true);
        Button(TEXT("Never mind"), TEXT("shop_never"), FBox2D(FVector2D(X + Half + 4.f, Low), FVector2D(X + CardWide, Low + 38.f)), false);
        return;
    }
    if (bCheckout)
    {
        // The list, and one button; then Confirm.
        const float Row = 26.f, PanelW = 380.f, High = 24.f + Row * (Bill.Num() + 2) + 64.f, X = W - PanelW - 40.f;
        float Y = FMath::Max(20.f, (H - High) * .5f);
        Hud->AddButton(FBox2D(FVector2D(X, Y), FVector2D(X + PanelW, Y + High)), FString(), FString());
        Hud->DrawRect(Ink, X, Y, PanelW, High);
        Y += 14.f;
        const auto Line = [&](const FString& Left, const FString& Right, const FLinearColor& Colour)
        {
            Hud->DrawText(Left, Colour, X + 18.f, Y, Font, 1.05f);
            Hud->DrawText(Right, Colour, X + PanelW - 18.f - Wide(Right, 1.05f).X, Y, Font, 1.05f);
            Y += Row;
        };
        for (const FLine& L : Bill) Line(L.Text, L.Price, FLinearColor::White);
        Line(TEXT("Tax"), Tax, Soft);
        Line(TEXT("Total"), Total, FLinearColor::White);
        Y += 6.f;
        const FBox2D At(FVector2D(X + 18.f, Y), FVector2D(X + PanelW - 18.f, Y + 42.f));
        if (bConfirm) Button(TEXT("Confirm"), TEXT("shop_confirm"), At, true); else Button(PayWord, TEXT("shop_pay"), At, true);
    }
    if (Looked == INDEX_NONE || !Goods.IsValidIndex(Looked) || UKerbsideWork::UnderWay(GetWorld())) return;
    const FProduct& P = Products[Goods[Looked].Product];
    const FVector At = Hud->Project(Middles[Looked] + FVector(0.0, 0.0, Radii[Looked]));
    if (At.Z <= 0.0) return;
    const FString Second = P.Effect.IsEmpty() ? P.Price : P.Price + TEXT("   ") + P.Effect;
    const FVector2D A = Wide(P.Name, 1.15f), B = Wide(Second, 1.f);
    const float Across = FMath::Max(A.X, B.X) + 24.f, High = A.Y + B.Y + 18.f;
    const float X = FMath::Clamp(static_cast<float>(At.X) - Across * .5f, 8.f, W - Across - 8.f), Y = FMath::Clamp(static_cast<float>(At.Y) - High - 12.f, 8.f, H - High - 8.f);
    if (Hud->IsMouseFree())
    {
        // (With the pointer out, the thing itself is what is clicked.)
        const FVector C = Hud->Project(Middles[Looked]);
        const double R = FMath::Max(14.0, FMath::Abs(C.Y - At.Y));
        Hud->AddButton(FBox2D(FVector2D(C.X - R, C.Y - R), FVector2D(C.X + R, C.Y + R)), TEXT("shop_take"), FString::FromInt(Looked));
    }
    Hud->DrawRect(Ink, X, Y, Across, High);
    Hud->DrawText(P.Name, FLinearColor::White, X + 12.f, Y + 7.f, Font, 1.15f);
    Hud->DrawText(Second, P.Effect.IsEmpty() ? Soft : FLinearColor(.62f, .92f, .66f), X + 12.f, Y + A.Y + 10.f, Font, 1.f);
}

// ---- for a tour (AKerbsideWalker::TakeTour), where no one is at the mouse -----------------------------

static FAutoConsoleCommandWithWorldAndArgs GKerbsideTake(TEXT("Kerbside.Take"), TEXT("Take the nearest good of a product (* any on a shelf, *worn any garment), as a click on it does"), FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
{
    const UKerbsideShopFloor* Floor = UKerbsideShopFloor::In(World);
    AKerbsidePlay* Play = AKerbsidePlay::In(World);
    const int32 Good = Floor && Args.Num() ? Floor->GoodOf(Args[0]) : INDEX_NONE;
    UE_LOG(LogTemp, Display, TEXT("Kerbside take: %s is good %d of %d shown"), Args.Num() ? *Args[0] : TEXT("?"), Good, Floor ? Floor->GoodsShown() : 0);
    if (Play && Good != INDEX_NONE) Play->Act(TEXT("shop_take"), FString::Printf(TEXT("\"good\":%d"), Good));
}));
static FAutoConsoleCommandWithWorldAndArgs GKerbsideBeside(TEXT("Kerbside.Beside"), TEXT("Stand by the nearest good of a product (as Kerbside.Take), looking at it"), FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
{
    const UKerbsideShopFloor* Floor = UKerbsideShopFloor::In(World);
    AKerbsideWalker* Me = World && World->GetFirstPlayerController() ? Cast<AKerbsideWalker>(World->GetFirstPlayerController()->GetPawn()) : nullptr;
    FVector Feet; float Yaw = 0.f;
    const bool bCan = Floor && Me && Args.Num() && Floor->Beside(Floor->GoodOf(Args[0]), Feet, Yaw);
    UE_LOG(LogTemp, Display, TEXT("Kerbside beside: %s, %s"), Args.Num() ? *Args[0] : TEXT("?"), bCan ? *Feet.ToCompactString() : TEXT("nowhere"));
    if (bCan) Me->StandIn(Feet, Yaw);
}));
static FAutoConsoleCommandWithWorldAndArgs GKerbsideInside(TEXT("Kerbside.Inside"), TEXT("Stand on this floor at x y (cm), facing yaw"), FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
{
    AKerbsideWalker* Me = World && World->GetFirstPlayerController() ? Cast<AKerbsideWalker>(World->GetFirstPlayerController()->GetPawn()) : nullptr;
    if (Me && Args.Num() > 2) Me->StandIn(FVector(FCString::Atod(*Args[0]), FCString::Atod(*Args[1]), Me->GetActorLocation().Z - Me->GetSimpleCollisionHalfHeight() + 4.0), FCString::Atof(*Args[2]));
}));
static FAutoConsoleCommandWithWorldAndArgs GKerbsideFace(TEXT("Kerbside.Face"), TEXT("Bring the view to the nearest good of a product (as Kerbside.Take), for some seconds"), FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
{
    if (UKerbsideShopFloor* Floor = UKerbsideShopFloor::In(World); Floor && Args.Num()) Floor->Face(Floor->GoodOf(Args[0]), Args.Num() > 1 ? FCString::Atof(*Args[1]) : 3.f);
}));
static FAutoConsoleCommandWithWorldAndArgs GKerbsideShopAct(TEXT("Kerbside.Shop"), TEXT("What a shop's button does: shop_try, shop_never, shop_pay, shop_confirm, wear <id>, shop_back <id>"), FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
{
    if (AKerbsidePlay* Play = AKerbsidePlay::In(World); Play && Args.Num()) Play->Act(Args[0], Args.Num() > 1 ? FString::Printf(TEXT("\"id\":%s"), *Quoted(Args[1])) : FString());
}));
static FAutoConsoleCommandWithWorldAndArgs GKerbsidePose(TEXT("Kerbside.Pose"), TEXT("Dressed with no shop to do it: how full a bag (-1 for none), then place=piece..."), FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
{
    TMap<FName, FString> Pieces = { { TEXT("top"), TEXT("own_top") }, { TEXT("bottom"), TEXT("own_bottom") }, { TEXT("feet"), TEXT("own_shoes") } };
    for (int32 I = 1; I < Args.Num(); ++I)
    {
        FString Place, Piece;
        if (!Args[I].Split(TEXT("="), &Place, &Piece)) continue;
        if (Piece.IsEmpty()) Pieces.Remove(FName(*Place)); else Pieces.Add(FName(*Place), Piece);
    }
    if (UKerbsideShopFloor* Floor = UKerbsideShopFloor::In(World); Floor && Args.Num()) Floor->Pose(Pieces, FCString::Atof(*Args[0]));
}));
static FAutoConsoleCommandWithWorldAndArgs GKerbsideStrap(TEXT("Kerbside.Strap"), TEXT("Your bag held so far up and out (cm) from the shoulder, with that lean; nothing: as it is"), FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld*)
{
    GTrySeat = Args.Num() > 2 ? FVector(FCString::Atod(*Args[0]), FCString::Atod(*Args[1]), FCString::Atod(*Args[2])) : FVector::ZeroVector;
}));
static FAutoConsoleCommandWithWorldAndArgs GKerbsideFrom(TEXT("Kerbside.From"), TEXT("Seen from beside you, going with you: degrees round from ahead, cm away, cm above your middle, how wide it sees (50); nothing: as the game shows you"), FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
{
    static TWeakObjectPtr<ACameraActor> Eye;
    APlayerController* PC = World ? World->GetFirstPlayerController() : nullptr;
    APawn* Me = PC ? PC->GetPawn() : nullptr;
    if (!Me) return;
    if (Eye.IsValid()) Eye->Destroy();
    if (Args.Num() < 2) { PC->SetViewTarget(Me); return; }
    const FRotator Round(0.f, FCString::Atof(*Args[0]), 0.f);
    const FVector At = Round.Vector() * FCString::Atof(*Args[1]) + FVector(0.0, 0.0, Args.Num() > 2 ? FCString::Atof(*Args[2]) : 20.0);
    Eye = World->SpawnActor<ACameraActor>();
    Eye->GetRootComponent()->SetMobility(EComponentMobility::Movable);
    Eye->AttachToActor(Me, FAttachmentTransformRules::KeepRelativeTransform);
    Eye->SetActorRelativeLocation(At);
    Eye->SetActorRelativeRotation((FVector(0.0, 0.0, 5.0) - At).Rotation());
    Eye->GetCameraComponent()->bConstrainAspectRatio = false;
    Eye->GetCameraComponent()->SetFieldOfView(Args.Num() > 3 ? FMath::Clamp(FCString::Atof(*Args[3]), 20.f, 100.f) : 50.f);
    PC->SetViewTarget(Eye.Get());
}));
