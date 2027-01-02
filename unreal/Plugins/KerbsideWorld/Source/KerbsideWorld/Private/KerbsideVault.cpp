#include "KerbsideVault.h"

#include "Components/InstancedStaticMeshComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Dom/JsonObject.h"
#include "Engine/StaticMesh.h"
#include "EngineUtils.h"
#include "Framework/Application/IInputProcessor.h"
#include "Framework/Application/SlateApplication.h"
#include "GameFramework/PlayerController.h"
#include "ImageUtils.h"
#include "KerbsideDoors.h"
#include "KerbsideJson.h"
#include "KerbsideLiveCity.h"
#include "KerbsidePen.h"
#include "KerbsidePlay.h"
#include "KerbsideShopFloor.h"
#include "KerbsideWorldActors.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Misc/Base64.h"

using namespace KerbsideJson;

namespace KerbsideVaultLook
{
    /** The window's own keys while it is up; those you walk with go by it, and walking off puts it away. */
    class FVaultTypist : public IInputProcessor
    {
    public:
        explicit FVaultTypist(UKerbsideVault* In) : Vault(In) {}
        virtual void Tick(const float, FSlateApplication&, TSharedRef<ICursor>) override {}
        virtual bool HandleKeyDownEvent(FSlateApplication&, const FKeyEvent& Key) override { return Vault.IsValid() && Vault->KeyDown(Key); }
        virtual bool HandleMouseWheelOrGestureEvent(FSlateApplication&, const FPointerEvent& Wheel, const FPointerEvent*) override
        {
            if (!Vault.IsValid() || !Vault->IsOpen() || Wheel.GetWheelDelta() == 0.f) return false;
            Vault->Scroll(-Wheel.GetWheelDelta() * 84.f);
            return true;
        }
        virtual const TCHAR* GetDebugName() const override { return TEXT("KerbsideVault"); }
    private:
        TWeakObjectPtr<UKerbsideVault> Vault;
    };

    //: In units of a screen 760 high. A tile is a picture with its name under it.
    constexpr float TileW = 112.f, TileH = 112.f, GapU = 10.f, PadU = 26.f, TopU = 88.f, FootU = 40.f, HeadU = 30.f;
    constexpr int32 Across = 4, StoredAcross = 5;
    constexpr float SideU = Across * TileW + (Across - 1) * GapU, StoredU = StoredAcross * TileW + (StoredAcross - 1) * GapU;
    //: The place's picture keeps its shape: 288 by 240 as it was taken.
    constexpr float PicH = 78.f, PicW = PicH * 1.2f;
    //: After the door has begun to open.
    constexpr double DoorFirstS = .3;
    //: How near home you are before its wall is looked at (cm), and how often without one it is given up.
    constexpr double NearCm = 2500.0;
    constexpr int32 MissesMost = 8;
    //: What shines by itself and is as dark as it is told (tools/unreal/play_setup.py ensure_court_lit).
    const TCHAR* DarkPath = TEXT("/Game/KerbsideRuntime/Court/M_CourtLit.M_CourtLit");

    FKerbsideThing ThingOf(const TSharedPtr<FJsonObject>& O)
    {
        FKerbsideThing T;
        if (!O.IsValid()) return T;
        T.Id = Str(O, TEXT("id")); T.Name = Str(O, TEXT("name")); T.Info = Str(O, TEXT("info")); T.Icon = Str(O, TEXT("icon"));
        T.Tint = FLinearColor::FromSRGBColor(FColor::FromHex(Str(O, TEXT("tint"))));
        T.N = static_cast<int32>(Num(O, TEXT("n"))); T.bReal = Flag(O, TEXT("real")); T.bHand = Flag(O, TEXT("hand"));
        return T;
    }
    const FKerbsideThing* Of(const TArray<FKerbsideThing>& Among, const FString& Zone)
    {
        const int32 I = Zone.Len() > 1 ? FCString::Atoi(*Zone.Mid(1)) : INDEX_NONE;
        return Among.IsValidIndex(I) && Among[I].IsThere() ? &Among[I] : nullptr;
    }
}

using namespace KerbsideVaultLook;

UKerbsideVault* UKerbsideVault::In(const UWorld* World) { return World ? World->GetSubsystem<UKerbsideVault>() : nullptr; }
TStatId UKerbsideVault::GetStatId() const { RETURN_QUICK_DECLARE_CYCLE_STAT(UKerbsideVault, STATGROUP_Tickables); }
void UKerbsideVault::Deinitialize() { Drop(); Super::Deinitialize(); }

bool UKerbsideVault::IsOpen() const { return Number > 0 && !bLeft && bTold && (!bVault || !Leaf.IsValid() || GetWorld()->GetRealTimeSeconds() - CameAt > DoorFirstS); }

// ---- what the city says -------------------------------------------------------------------------------

void UKerbsideVault::Read(const TSharedPtr<FJsonObject>& Things, const TSharedPtr<FJsonObject>& Vault)
{
    const int32 N = static_cast<int32>(Num(Things, TEXT("n")));
    if (N != Number)
    {
        Number = N; bLeft = bTold = false; Said.Reset(); Grabbed.Reset();
        if (N <= 0) Drop();
        else { bVault = Flag(Things, TEXT("vault")); At = To = 0.f; CameAt = AgainAt = GetWorld()->GetRealTimeSeconds(); Ask(TEXT("things_list")); }
    }
    bDoorOpen = Flag(Vault, TEXT("open")) && !bLeft;
    const FString Home = Str(Vault, TEXT("building"));
    const int32 V = Vault.IsValid() ? static_cast<int32>(Num(Vault, TEXT("v"))) : -1;
    if (Home == Building && V == Version) return;
    // Another home, or its rooms told for the first time: its door is looked for anew.
    TakeDoor();
    Building = Home; Version = V; Misses = 0; bDone = Home.IsEmpty(); Spots.Reset();
    for (const TSharedPtr<FJsonValue>& S : *Arr(Vault, TEXT("spots")))
    {
        const TArray<TSharedPtr<FJsonValue>>* A = nullptr;
        if (!S.IsValid() || !S->TryGetArray(A) || A->Num() < 6) continue;
        const auto Q = [A](int32 I) { return (*A)[I]->AsNumber(); };
        Spots.Add({ FVector2D(Q(0), Q(1)), FVector2D(Q(2), Q(3)).GetSafeNormal(), static_cast<float>(Q(4)), static_cast<float>(Q(5)) });
    }
}

void UKerbsideVault::Ask(const FString& Act, const FString& Fields)
{
    const TActorIterator<AKerbsideLiveCity> City(GetWorld());
    if (!City) return;
    const int32 N = ++Asked, Which = Number;
    const TWeakObjectPtr<UKerbsideVault> Me(this);
    City->Ask(FString::Printf(TEXT("{\"act\":%s%s%s}"), *Quoted(Act), Fields.IsEmpty() ? TEXT("") : TEXT(","), *Fields), [Me, N, Which](const TSharedPtr<FJsonObject>& Told)
    {
        UKerbsideVault* V = Me.Get();
        if (!V || V->Number != Which || V->bLeft) return;
        if (!Told.IsValid()) { V->Say(TEXT("That did not go through.")); return; }
        if (const FString Why = Str(Told, TEXT("error")); !Why.IsEmpty()) V->Say(Why);
        else if (const FString Done = Str(Told, TEXT("said")); !Done.IsEmpty()) V->Say(Done);
        if (Told->HasField(TEXT("places")) && (N == V->Asked || !V->bTold)) V->Take(Told);
    });
}

void UKerbsideVault::Say(const FString& What) { Said = What; SaidAt = GetWorld()->GetRealTimeSeconds(); }

void UKerbsideVault::Take(const TSharedPtr<FJsonObject>& Told)
{
    Title = Str(Told, TEXT("title")); Line = Str(Told, TEXT("line")); Empty = Str(Told, TEXT("empty"));
    InHand = HasNum(Told, TEXT("hand")) ? static_cast<int32>(Num(Told, TEXT("hand"))) : INDEX_NONE;
    Places.Reset(); Pockets.Reset(); Stored.Reset();
    // (A place with nothing in it is a null, and keeps its number.)
    for (const TSharedPtr<FJsonValue>& V : *Arr(Told, TEXT("places"))) Places.Add(ThingOf(V.IsValid() && V->Type == EJson::Object ? V->AsObject() : nullptr));
    for (const auto& O : Objects(Told, TEXT("pockets"))) Pockets.Add(ThingOf(O));
    for (const auto& O : Objects(Told, TEXT("stored"))) Stored.Add(ThingOf(O));
    WantPictures();
    if (bTold) return;
    bTold = true;
    if (FSlateApplication::IsInitialized() && !Typist.IsValid()) { Typist = MakeShared<FVaultTypist>(this); FSlateApplication::Get().RegisterInputPreProcessor(Typist); }
    if (AKerbsideHUD* Hud = AKerbsideHUD::Of(GetWorld()->GetFirstPlayerController())) { bFreed = true; Hud->FreeMouse(false); }
}

/** The pictures not seen yet, a handful at a time; each is asked for once, and a thing without one keeps its sign. */
void UKerbsideVault::WantPictures()
{
    TArray<FString> Ids;
    for (const TArray<FKerbsideThing>* Among : { &Places, &Pockets, &Stored })
        for (const FKerbsideThing& T : *Among) if (T.IsThere() && !Wanted.Contains(T.Id) && Ids.Num() < 24) { Wanted.Add(T.Id); Ids.Add(Quoted(T.Id)); }
    const TActorIterator<AKerbsideLiveCity> City(GetWorld());
    if (!Ids.Num() || !City) return;
    const TWeakObjectPtr<UKerbsideVault> Me(this);
    City->Ask(FString::Printf(TEXT("{\"act\":\"things_pics\",\"ids\":[%s]}"), *FString::Join(Ids, TEXT(","))), [Me](const TSharedPtr<FJsonObject>& Told)
    {
        UKerbsideVault* V = Me.Get();
        const TSharedPtr<FJsonObject> Pics = Obj(Told, TEXT("pics"));
        if (!V || !Pics.IsValid()) return;
        for (const auto& P : Pics->Values)
        {
            FString Jpeg; TArray<uint8> Bytes;
            if (!P.Value.IsValid() || !P.Value->TryGetString(Jpeg) || !FBase64::Decode(Jpeg, Bytes)) continue;
            if (UTexture2D* Made = FImageUtils::ImportBufferAsTexture2D(Bytes)) V->Cards.Add(FString(P.Key), Made);
        }
        V->WantPictures();
    });
}

/** Off the screen: the keys are the street's again, and the mouse looks round. */
void UKerbsideVault::Drop()
{
    if (Typist.IsValid() && FSlateApplication::IsInitialized()) FSlateApplication::Get().UnregisterInputPreProcessor(Typist);
    Typist.Reset(); Zones.Reset(); Grabbed.Reset();
    if (!bFreed) return;
    bFreed = false;
    const UWorld* World = GetWorld();
    const AKerbsidePlay* Play = World ? AKerbsidePlay::In(World) : nullptr;
    if (AKerbsideHUD* Hud = World && !(Play && Play->IsPhoneOut()) ? AKerbsideHUD::Of(World->GetFirstPlayerController()) : nullptr) Hud->CaptureMouse();
}

void UKerbsideVault::Leave()
{
    Ask(TEXT("things_close"));
    bLeft = true; bDoorOpen = false; AgainAt = GetWorld()->GetRealTimeSeconds(); Drop();
}

// ---- what you do ---------------------------------------------------------------------------------------

FString UKerbsideVault::AskFor(const FString& From, const FString& Onto, bool bAtVault, const TArray<FKerbsideThing>& Eight, const TArray<FKerbsideThing>& Else, const TArray<FKerbsideThing>& Kept, FString& OutFields)
{
    OutFields.Reset();
    if (From.Len() < 2) return FString();
    const TCHAR Kind = From[0], Goal = Onto.IsEmpty() ? TEXT('0') : Onto[0];
    const int32 I = FCString::Atoi(*From.Mid(1)), J = Onto.Len() > 1 ? FCString::Atoi(*Onto.Mid(1)) : INDEX_NONE;
    const bool bClick = From == Onto;
    if (Kind == TEXT('p') && Of(Eight, From))
    {
        if (!bClick && Goal == TEXT('p')) { OutFields = FString::Printf(TEXT("\"from\":%d,\"to\":%d"), I, J); return TEXT("things_move"); }
        if (bAtVault && (bClick || Goal == TEXT('S') || Goal == TEXT('s'))) { OutFields = FString::Printf(TEXT("\"at\":%d"), I); return TEXT("things_put"); }
        if (!bAtVault && bClick) { OutFields = FString::Printf(TEXT("\"at\":%d"), I); return TEXT("things_hold"); }
    }
    else if (const FKerbsideThing* T = Kind == TEXT('k') ? Of(Else, From) : nullptr)
    {
        // (All there is of it: nobody puts nails away one by one.)
        if (bAtVault && (bClick || Goal == TEXT('S') || Goal == TEXT('s'))) { OutFields = FString::Printf(TEXT("\"item\":%s,\"n\":%d"), *Quoted(T->Id), T->N); return TEXT("things_put"); }
    }
    else if (const FKerbsideThing* K = Kind == TEXT('s') ? Of(Kept, From) : nullptr)
    {
        if (!bAtVault || (!bClick && Goal != TEXT('p') && Goal != TEXT('k') && Goal != TEXT('K'))) return FString();
        OutFields = FString::Printf(TEXT("\"item\":%s,\"n\":1"), *Quoted(K->Id));
        if (Goal == TEXT('p') && K->bReal) OutFields += FString::Printf(TEXT(",\"at\":%d"), J);
        return TEXT("things_take");
    }
    return FString();
}

void UKerbsideVault::Scroll(float More) { To = FMath::Clamp(To + More, 0.f, FMath::Max(0.f, Long - Seen)); }

void UKerbsideVault::Pressed(const FString& What)
{
    if (!IsOpen() || What.IsEmpty()) return;
    if (What == TEXT("close")) { Leave(); return; }
    Grabbed = What; GrabbedAt = Finger;
}

/** The button let go: on another zone it was a drag, on the same one a click. */
void UKerbsideVault::LetGo()
{
    const FString From = Grabbed;
    Grabbed.Reset();
    FString Onto;
    for (const TPair<FBox2D, FString>& Z : Zones) if (Z.Key.IsInside(Finger)) Onto = Z.Value;   // (the last drawn is the one on top)
    // (A hand that shook a little has clicked.)
    if (FVector2D::Distance(Finger, GrabbedAt) < 6.0) Onto = From;
    FString Fields;
    if (const FString Act = AskFor(From, Onto, bVault, Places, Pockets, Stored, Fields); !Act.IsEmpty()) { Said.Reset(); Ask(Act, Fields); }
    else if (!bVault && From == Onto && From.StartsWith(TEXT("k"))) Say(TEXT("Food is eaten with R. This can be put away in your vault at home."));
}

bool UKerbsideVault::KeyDown(const FKeyEvent& Event)
{
    if (!IsOpen()) return false;
    const FKey Key = Event.GetKey();
    if (Event.IsCommandDown() || Event.IsControlDown() || Event.IsAltDown() || Key.IsModifierKey() || Key.IsMouseButton()) return false;
    if (Key == EKeys::W || Key == EKeys::A || Key == EKeys::S || Key == EKeys::D) return false;
    if (Key == EKeys::Escape || Key == EKeys::Enter) { if (!Event.IsRepeat()) Leave(); }
    else if (Key == EKeys::PageDown || Key == EKeys::Down) Scroll(Seen * .5f);
    else if (Key == EKeys::PageUp || Key == EKeys::Up) Scroll(-Seen * .5f);
    return true;
}

// ---- each frame ------------------------------------------------------------------------------------------

void UKerbsideVault::Tick(float Dt)
{
    Super::Tick(Dt);
    At = FMath::FInterpTo(At, To, Dt, 16.f);
    const double Now = GetWorld()->GetRealTimeSeconds();
    if (const APlayerController* PC = GetWorld()->GetFirstPlayerController(); PC && !Grabbed.IsEmpty() && !PC->IsInputKeyDown(EKeys::LeftMouseButton)) LetGo();
    // (A list that did not come is asked for again; a way out that was not heard is said again.)
    if (Number > 0 && (!bTold || bLeft) && Now - AgainAt > 2.5) { AgainAt = Now; Ask(bLeft ? TEXT("things_close") : TEXT("things_list")); }

    SinceTry += Dt;
    if (!bDone && SinceTry > 1.f) { SinceTry = 0.f; TryDoor(); }
    if (!Leaf.IsValid()) return;
    if (!Keeper.IsValid()) { TakeDoor(); bDone = false; return; }
    const float Next = UKerbsideDoorways::Turn(Angle, bDoorOpen, Dt, UKerbsideDoorways::OpenDegrees, UKerbsideDoorways::DegreesPerSecond);
    if (Next == Angle) return;
    Angle = Next;
    // (Out into the room: the other way from a front door's.)
    for (const TObjectPtr<UStaticMeshComponent>& C : Leaves) if (C) C->SetWorldTransform(AKerbsideDoors::LeafAt(*Leaf, LeafInto, -Angle, LeafYaw));
}

// ---- the door --------------------------------------------------------------------------------------------

bool UKerbsideVault::IsWall(const TArray<double>& Far, double Want, double& OutFace)
{
    double Least = UE_BIG_NUMBER, Most = -UE_BIG_NUMBER;
    for (const double D : Far) { if (D < 0.0) return false; Least = FMath::Min(Least, D); Most = FMath::Max(Most, D); }
    OutFace = Least;
    return Far.Num() > 0 && Most - Least < 5.0 && FMath::Abs(Least - Want) < 15.0;
}

FKerbsideDoorLeaf UKerbsideVault::LeafOn(const FKerbsideDoorLeaf& Like, const FVector2D& Into, const FVector& Foot, const FVector2D& Out, float WideCm)
{
    // The same hand as the door it is taken from, so that its outer face is the one that is seen: into the wall is into the house.
    const double T = FMath::DegreesToRadians(static_cast<double>(Like.Yaw));
    const FVector2D Along(FMath::Cos(T), FMath::Sin(T)), In = -Out;
    const double Hand = (FVector2D(-Along.Y, Along.X) | Into) < 0.0 ? -1.0 : 1.0;
    const FVector2D Way = FVector2D(In.Y, -In.X) * Hand;
    FKerbsideDoorLeaf L = Like;
    L.Instances.Reset(); L.bSliding = false;
    L.Hinge = Foot - FVector(Way * WideCm * .5, 0.0);
    L.Yaw = static_cast<float>(FMath::RadiansToDegrees(FMath::Atan2(Way.Y, Way.X)));
    L.Scale = Like.Scale * WideCm / FMath::Max(1.f, Like.WidthCm); L.WidthCm = WideCm;
    return L;
}

void UKerbsideVault::TakeDoor()
{
    if (AActor* A = Keeper.Get()) A->Destroy();
    Keeper.Reset(); Leaves.Reset(); Leaf.Reset(); Angle = 0.f;
}

void UKerbsideVault::TellDoor(bool bFound, const FVector& Foot, const FVector2D& Out)
{
    const TActorIterator<AKerbsideLiveCity> City(GetWorld());
    if (!City) return;
    City->Ask(bFound ? FString::Printf(TEXT("{\"act\":\"vault_door\",\"building\":%s,\"doorUe\":{\"x\":%.1f,\"y\":%.1f,\"z\":%.1f,\"nx\":%.5f,\"ny\":%.5f}}"), *Quoted(Building), Foot.X, Foot.Y, Foot.Z, Out.X, Out.Y)
        : FString::Printf(TEXT("{\"act\":\"vault_door\",\"building\":%s}"), *Quoted(Building)), [](const TSharedPtr<FJsonObject>&) {});
}

/** The first of the spots where there is a wall, its floor before it and nothing between; looked for when its rooms are in. */
void UKerbsideVault::TryDoor()
{
    const APlayerController* PC = GetWorld()->GetFirstPlayerController();
    const APawn* Me = PC ? PC->GetPawn() : nullptr;
    if (!Me || Building.IsEmpty()) return;
    const FKerbsideDoor* Front = nullptr;
    for (TActorIterator<AKerbsideDoors> It(GetWorld()); It && !Front; ++It)
        Front = It->Doors.FindByPredicate([this](const FKerbsideDoor& D) { return D.Building.ToString() == Building && !D.IsGate(); });
    if (!Front || FVector::Dist2D(Front->At, Me->GetActorLocation()) > NearCm) return;
    FCollisionQueryParams Params(SCENE_QUERY_STAT(KerbsideVault), true, Me);
    const FCollisionObjectQueryParams Still(ECC_WorldStatic);
    bool bRooms = false;
    for (const FSpot& S : Spots)
    {
        const double Z = Front->FloorZ + S.Rise;
        const FVector2D Side(-S.Out.Y, S.Out.X);
        FHitResult Hit;
        if (!GetWorld()->LineTraceSingleByObjectType(Hit, FVector(S.At + S.Out * 50.0, Z + 110.0), FVector(S.At + S.Out * 50.0, Z - 70.0), Still, Params) || !UKerbsideDoorways::IsOfRooms(Hit.GetActor())) continue;
        bRooms = true;
        const double Floor = Hit.ImpactPoint.Z;
        if (FMath::Abs(Floor - Z) > 45.0) continue;   // (something stands there, or it is another floor's)
        TArray<double> Far;
        constexpr double From = 75.0;
        for (const double Up : { 35.0, 110.0, 185.0 })
            for (const double U : { -.42, 0.0, .42 })
            {
                const FVector A(S.At + Side * S.Wide * U + S.Out * From, Floor + Up);
                Far.Add(GetWorld()->LineTraceSingleByObjectType(Hit, A, A - FVector(S.Out * (From + 25.0), 0.0), Still, Params) ? Hit.Distance : -1.0);
            }
        double Face = 0.0;
        if (!IsWall(Far, From, Face)) continue;
        FSpot On = S; On.At = S.At + S.Out * (From - Face);
        if (!Hang(On, static_cast<float>(Floor))) return;
        bDone = true;
        TellDoor(true, FVector(On.At, Floor), On.Out);
        UE_LOG(LogTemp, Display, TEXT("Kerbside vault: its door hung in %s, at %.0f %.0f %.0f"), *Building, On.At.X, On.At.Y, Floor);
        return;
    }
    // (Seen often enough, with its rooms there: no wall for it. The city has it opened from the phone then.)
    if ((bRooms || Spots.IsEmpty()) && ++Misses >= MissesMost) { bDone = true; TellDoor(false, FVector::ZeroVector, FVector2D::ZeroVector); UE_LOG(LogTemp, Warning, TEXT("Kerbside vault: no wall for its door in %s (%d spots)"), *Building, Spots.Num()); }
}

/** The leaf of your own front door on that wall, a plain frame round it and black behind. False while there is no leaf to take. */
bool UKerbsideVault::Hang(const FSpot& On, float Floor)
{
    const AKerbsideDoors* Tile = nullptr;
    const FKerbsideDoor* Like = nullptr;
    double Best = UE_BIG_NUMBER;
    for (TActorIterator<AKerbsideDoors> It(GetWorld()); It; ++It)
        for (const FKerbsideDoor& D : It->Doors)
        {
            if (D.Kind != FName(TEXT("home")) || !D.Leaves.Num() || D.Leaves[0].bSliding || !D.Leaves[0].Parts.Num()) continue;
            const double Far = D.Building.ToString() == Building ? -1.0 : FVector2D::DistSquared(FVector2D(D.At), On.At);
            if (Far < Best) { Best = Far; Like = &D; Tile = *It; }
        }
    AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    UStaticMesh* Cube = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Cube.Cube"));
    if (!Like || !Play || !Cube) return false;
    TakeDoor();
    FActorSpawnParameters How; How.ObjectFlags |= RF_Transient;
    AActor* A = GetWorld()->SpawnActor<AActor>(AActor::StaticClass(), FTransform::Identity, How);
    if (!A) return false;
    A->SetRootComponent(NewObject<USceneComponent>(A, TEXT("Root")));
    A->GetRootComponent()->RegisterComponent();
    Keeper = A;
    const auto Part = [A](UStaticMesh* Mesh, const FTransform& Lies)
    {
        UStaticMeshComponent* C = NewObject<UStaticMeshComponent>(A);
        C->SetMobility(EComponentMobility::Movable); C->SetStaticMesh(Mesh);
        C->SetCollisionEnabled(ECollisionEnabled::NoCollision); C->SetCanEverAffectNavigation(false); C->SetCullDistance(4000.f);
        C->RegisterComponent(); C->SetWorldTransform(Lies);
        return C;
    };
    constexpr float Frame = 7.f;
    const float Wide = FMath::Min(On.Wide, 100.f) - Frame * 2.f;
    LeafYaw = Tile->ImportYaw; LeafInto = -On.Out;
    Leaf = MakeShared<FKerbsideDoorLeaf>(LeafOn(Like->Leaves[0], Like->Into, FVector(On.At + On.Out * 4.0, Floor), On.Out, Wide));
    double High = 0.0;
    for (const int32 P : Leaf->Parts)
    {
        const UInstancedStaticMeshComponent* Shut = Tile->Shut.IsValidIndex(P) ? Tile->Shut[P].Get() : nullptr;
        if (!Shut || !Shut->GetStaticMesh()) continue;
        UStaticMeshComponent* C = Part(Shut->GetStaticMesh(), AKerbsideDoors::LeafAt(*Leaf, LeafInto, 0.f, LeafYaw));
        for (int32 M = 0; M < Shut->GetNumMaterials(); ++M) C->SetMaterial(M, Shut->GetMaterial(M));
        Leaves.Add(C);
        High = FMath::Max(High, Shut->GetStaticMesh()->GetBoundingBox().Max.Z);
    }
    High = FMath::Clamp(High, 190.0, 240.0);
    const FRotator Lies(0.f, static_cast<float>(FMath::RadiansToDegrees(FMath::Atan2(On.Out.Y, On.Out.X))), 0.f);   // (x out of the wall, y along it)
    const FVector Foot(On.At, Floor), Out(On.Out, 0.0), Side(-On.Out.Y, On.Out.X, 0.0);
    const auto Box = [&](double Along, double Up, double Deep, double Breadth, double Height, double Off) { return Part(Cube, FTransform(Lies, Foot + Side * Along + Out * (Off + Deep * .5) + FVector(0.0, 0.0, Up), FVector(Deep, Breadth, Height) / 100.0)); };
    UStaticMeshComponent* Behind = Box(0.0, High * .5, .6, Wide, High, .2);
    Behind->SetCastShadow(false);
    if (UMaterialInterface* Dark = LoadObject<UMaterialInterface>(nullptr, DarkPath))
    {
        UMaterialInstanceDynamic* Black = UMaterialInstanceDynamic::Create(Dark, A);
        Black->SetVectorParameterValue(TEXT("Tint"), FLinearColor::Black);
        Behind->SetMaterial(0, Black);
    }
    else if (Play->BoxMaterial) { Behind->SetMaterial(0, Play->BoxMaterial); Behind->SetCustomPrimitiveDataVector3(0, FVector::ZeroVector); }
    for (UStaticMeshComponent* C : { Box(-(Wide + Frame) * .5, High * .5, 8.0, Frame, High, 0.0), Box((Wide + Frame) * .5, High * .5, 8.0, Frame, High, 0.0), Box(0.0, High + Frame * .5, 8.0, Wide + Frame * 2.0, Frame, 0.0) })
        if (Play->BoxMaterial) { C->SetMaterial(0, Play->BoxMaterial); C->SetCustomPrimitiveDataVector3(0, FVector(.72, .7, .66)); C->SetCustomPrimitiveDataFloat(3, 0.f); }
    return true;
}

// ---- on the screen ----------------------------------------------------------------------------------------

void UKerbsideVault::DrawOn(AKerbsideHUD* Hud, UCanvas* Canvas)
{
    if (!IsOpen() || !Hud || !Canvas) return;
    using namespace KerbsidePen;
    AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    UKerbsideShopFloor* Shop = UKerbsideShopFloor::In(GetWorld());
    const TCHAR* Act = TEXT("things");
    const int32 RowsOn = FMath::Max(1, FMath::DivideAndRoundUp(Pockets.Num(), Across));
    const float WideU = PadU * 2.f + SideU + (bVault ? StoredU + PadU * 1.5f : 0.f), HighU = bVault ? 690.f : TopU + HeadU * 2.f + (TileH + GapU) * (2 + FMath::Min(RowsOn, 2)) + 18.f + FootU;
    const float U = FMath::Min(Canvas->ClipY / 760.f, Canvas->ClipX / (WideU + 40.f));
    const FPen P{ Canvas, FVector2D(FMath::RoundToDouble((Canvas->ClipX - WideU * U) * .5), FMath::RoundToDouble((Canvas->ClipY - HighU * U) * .5)), U,
        [Play](const FString& Picture, int32 Pixels) { return Play ? Play->Picture(Picture, Pixels) : nullptr; } };
    const FLinearColor Ground = Hex(0x14171c, .97f), Row = Hex(0x242932), Over = Hex(0x343b47), Ink = FLinearColor::White, Soft = Hex(0x9aa4b2), Gold = Hex(0xffc94a), Bare = Hex(0x1c2027);
    Finger = Hud->PointerAt(); Zones.Reset();
    P.Round(0.f, 0.f, WideU, HighU, 16.f, Ground);
    Hud->AddButton(P.Area(0.f, 0.f, WideU, HighU), Act, FString());

    const auto Zone = [&](const FBox2D& Box, const FString& Id) { Zones.Emplace(Box, Id); Hud->AddButton(Box, Act, Id); };
    const auto Tile = [&](const FKerbsideThing& T, const FString& Id, float X, float Y, bool bHere, bool bHeld)
    {
        const FBox2D Box = P.Area(X, Y, TileW, TileH);
        const bool bOver = Hud->Over(Box);
        if (bHeld) P.Round(X - 2.f, Y - 2.f, TileW + 4.f, TileH + 4.f, 11.f, Gold);
        P.Round(X, Y, TileW, TileH, 10.f, !T.IsThere() ? (bOver && !Grabbed.IsEmpty() ? Over : Bare) : bOver ? Over : Row);
        if (bHere) Zone(Box, Id);
        if (!T.IsThere() || Id == Grabbed) return;
        // (Clothes have theirs in the game, a little wider than the rest: the sides are cut.)
        const TObjectPtr<UTexture2D>* Had = Cards.Find(T.Id);
        UTexture2D* Card = Had ? Had->Get() : Shop && T.Icon == TEXT("clothes") ? Shop->Picture(T.Id) : nullptr;
        if (Card && Card->GetResource())
        {
            const double Cut = FMath::Max(0.0, (1.0 - 1.2 * Card->GetSizeY() / FMath::Max(1.0, static_cast<double>(Card->GetSizeX()))) * .5);
            FCanvasTileItem Item(P.At + FVector2D(X + (TileW - PicW) * .5f, Y + 6.f) * U, Card->GetResource(), FVector2D(PicW, PicH) * U, FVector2D(Cut, 0.0), FVector2D(1.0 - Cut, 1.0), FLinearColor::White);
            Item.BlendMode = SE_BLEND_Opaque; Canvas->DrawItem(Item);
        }
        else P.Tile(T.Icon, X + TileW * .5f - 26.f, Y + 18.f, 52.f, T.Tint);
        if (const TArray<FString> Name = P.Fit(T.Name, 12.5f, TileW - 8.f, 1); Name.Num())
        {
            FString Word = Name[0];
            while (Word.Len() > 4 && P.Wide(Word, 12.5f) > TileW - 8.f) Word = Word.LeftChop(Word.EndsWith(TEXT("...")) ? 4 : 1).TrimEnd() + TEXT("...");
            P.Middle(Word, X + TileW * .5f, Y + 89.f, 12.5f, Ink);
        }
        if (T.N > 1)
        {
            const FString Many = FString::Printf(TEXT("x%d"), T.N);
            const float W = P.Wide(Many, 12.5f, true) + 12.f;
            P.Round(X + TileW - W - 5.f, Y + 5.f, W, 20.f, 10.f, Hex(0x0b0d10, .85f));
            P.Middle(Many, X + TileW - 5.f - W * .5f, Y + 7.f, 12.5f, Ink, true);
        }
        if (T.Info.Contains(TEXT("stolen"))) { P.Round(X + 5.f, Y + 5.f, 46.f, 18.f, 9.f, Hex(0xb3261e)); P.Middle(TEXT("Stolen"), X + 28.f, Y + 7.f, 11.f, Ink, true); }
    };

    // All that is kept here, over a list that runs on; what of a row is past its frame is not drawn.
    float X = PadU;
    if (bVault)
    {
        const float ListY = TopU + HeadU, Foot = HighU - FootU;
        Seen = Foot - ListY;
        Long = FMath::DivideAndRoundUp(Stored.Num(), StoredAcross) * (TileH + GapU);
        To = FMath::Clamp(To, 0.f, FMath::Max(0.f, Long - Seen));
        P.Say(TEXT("In your vault"), X, TopU + 2.f, 15.f, Soft, true);
        Zone(P.Area(X - 6.f, ListY - 6.f, StoredU + 12.f, Seen + 12.f), TEXT("S"));
        P.Round(X - 6.f, ListY - 6.f, StoredU + 12.f, Seen + 12.f, 12.f, Hex(0x0e1013, .6f));
        for (int32 I = 0; I < Stored.Num(); ++I)
        {
            const float Y = ListY + (I / StoredAcross) * (TileH + GapU) - At;
            if (Y < ListY - 3.f || Y + TileH > Foot + 3.f) continue;
            Tile(Stored[I], FString::Printf(TEXT("s%d"), I), X + (I % StoredAcross) * (TileW + GapU), Y, true, false);
        }
        if (Stored.IsEmpty()) { float Y = ListY + Seen * .42f; for (const FString& L : P.Fit(Empty, 15.f, StoredU - 80.f, 3)) { P.Middle(L, X + StoredU * .5f, Y, 15.f, Soft); Y += 21.f; } }
        if (Long > Seen)
        {
            const float H = FMath::Max(36.f, Seen * Seen / Long);
            P.Round(X + StoredU + 10.f, ListY + (Seen - H) * (At / FMath::Max(1.f, Long - Seen)), 4.f, H, 2.f, Soft.CopyWithNewOpacity(.6f));
        }
        X += StoredU + PadU * 1.5f;
    }

    // The eight places.
    P.Say(TEXT("Your inventory"), X, TopU + 2.f, 15.f, Soft, true);
    float Y = TopU + HeadU;
    for (int32 I = 0; I < Places.Num(); ++I) Tile(Places[I], FString::Printf(TEXT("p%d"), I), X + (I % Across) * (TileW + GapU), Y + (I / Across) * (TileH + GapU), true, I == InHand);
    Y += 2.f * (TileH + GapU) + 10.f;

    // What else is on you, which takes none of them.
    const int32 Room = bVault ? FMath::FloorToInt((HighU - FootU - Y - HeadU + GapU) / (TileH + GapU)) : 2, Fits = Room * Across;
    P.Say(Pockets.Num() > Fits ? FString::Printf(TEXT("In your pockets, %d of %d kinds"), Fits, Pockets.Num()) : FString(TEXT("In your pockets")), X, Y + 2.f, 15.f, Soft, true);
    Y += HeadU;
    Zone(P.Area(X - 6.f, Y - 6.f, SideU + 12.f, HighU - FootU - Y + 6.f), TEXT("K"));
    for (int32 I = 0; I < FMath::Min(Fits, Pockets.Num()); ++I) Tile(Pockets[I], FString::Printf(TEXT("k%d"), I), X + (I % Across) * (TileW + GapU), Y + (I / Across) * (TileH + GapU), true, false);
    if (Pockets.IsEmpty()) P.Say(TEXT("Nothing. Food, clothes and small things go here."), X, Y + 8.f, 14.f, Soft);

    P.Say(Title, PadU, 20.f, 27.f, Ink, true);
    if (const TArray<FString> Word = P.Fit(Line, 14.f, WideU - PadU * 2.f - 40.f, 1); Word.Num()) P.Say(Word[0], PadU, 56.f, 14.f, Soft);
    {
        const FBox2D K = P.Area(WideU - 50.f, 20.f, 32.f, 32.f);
        P.Round(WideU - 50.f, 20.f, 32.f, 32.f, 16.f, Hud->Over(K) ? Over : Row);
        P.Middle(TEXT("x"), WideU - 34.f, 22.f, 19.f, Ink, true);
        Hud->AddButton(K, Act, TEXT("close"));
    }
    if (!Said.IsEmpty() && GetWorld()->GetRealTimeSeconds() - SaidAt < 6.0) { if (const TArray<FString> L = P.Fit(Said, 14.f, WideU - PadU * 2.f, 1); L.Num()) P.Say(L[0], PadU, HighU - 28.f, 14.f, Gold); }

    // What is being dragged goes with the pointer, over everything.
    const FKerbsideThing* T = Grabbed.StartsWith(TEXT("p")) ? Of(Places, Grabbed) : Grabbed.StartsWith(TEXT("k")) ? Of(Pockets, Grabbed) : Grabbed.StartsWith(TEXT("s")) ? Of(Stored, Grabbed) : nullptr;
    if (T) { const FString Was = Grabbed; Grabbed = TEXT("-"); const FVector2D G = (Finger - P.At) / U; Tile(*T, FString(), static_cast<float>(G.X) - TileW * .5f, static_cast<float>(G.Y) - TileH * .5f, false, true); Grabbed = Was; }
}
