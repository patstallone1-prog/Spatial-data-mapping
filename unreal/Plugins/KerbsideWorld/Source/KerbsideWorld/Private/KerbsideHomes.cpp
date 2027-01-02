// The homes' rooms put up near whoever looks (docs/230-homes.md): KerbsideHomes.h.
#include "KerbsideHomes.h"

#include "Components/InstancedStaticMeshComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Dom/JsonObject.h"
#include "Engine/AssetManager.h"
#include "Engine/StaticMesh.h"
#include "Engine/Texture.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/PlayerController.h"
#include "HAL/IConsoleManager.h"
#include "KerbsideHomeCuts.h"
#include "KerbsideHomeLamps.h"
#include "KerbsideRoomSolids.h"
#include "KerbsideWorldActors.h"
#include "Materials/MaterialInterface.h"
#include "Misc/PackageName.h"
#include "Misc/Paths.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"

namespace
{
    //: What a model holds in memory, its pictures too, MB; each thing once.
    double Held(const UStaticMesh* Mesh, TSet<const UObject*>& Had)
    {
        if (!Mesh || Had.Contains(Mesh)) return 0.0;
        Had.Add(Mesh);
        double Bytes = static_cast<double>(const_cast<UStaticMesh*>(Mesh)->GetResourceSizeBytes(EResourceSizeMode::EstimatedTotal));
        for (const FStaticMaterial& Slot : Mesh->GetStaticMaterials())
        {
            TArray<UTexture*> Pictures;
            if (Slot.MaterialInterface) Slot.MaterialInterface->GetUsedTextures(Pictures);
            for (UTexture* Picture : Pictures)
                if (Picture && !Had.Contains(Picture)) { Had.Add(Picture); Bytes += static_cast<double>(Picture->GetResourceSizeBytes(EResourceSizeMode::EstimatedTotal)); }
        }
        return Bytes / 1048576.0;
    }

    const TCHAR* ListPath = TEXT("/Game/KerbsideRuntime/Homes/HomeList");
    const FName RoomTag(TEXT("kerbside.rooms"));

    TArray<double> NumbersOf(const TSharedPtr<FJsonValue>& V)
    {
        TArray<double> Out;
        if (const TArray<TSharedPtr<FJsonValue>>* A = nullptr; V.IsValid() && V->TryGetArray(A))
            for (const TSharedPtr<FJsonValue>& One : *A) Out.Add(One->AsNumber());
        return Out;
    }
    const TArray<TSharedPtr<FJsonValue>>& ArrayOf(const TSharedPtr<FJsonObject>& O, const TCHAR* Key)
    {
        static const TArray<TSharedPtr<FJsonValue>> None;
        const TArray<TSharedPtr<FJsonValue>>* A = nullptr;
        return O.IsValid() && O->TryGetArrayField(Key, A) ? *A : None;
    }
}

static TAutoConsoleVariable<int32> HomesOn(TEXT("Kerbside.Homes"), 1, TEXT("The new homes' rooms: 1 up near you, 0 none (the map's own come back)"));
static FAutoConsoleCommandWithWorld HomesTold(TEXT("Kerbside.HomesTold"), TEXT("Says what is up of the new homes"), FConsoleCommandWithWorldDelegate::CreateStatic([](UWorld* World)
{
    if (const UKerbsideHomes* Homes = UKerbsideHomes::In(World)) UE_LOG(LogTemp, Warning, TEXT("Kerbside homes: %s"), *Homes->Told());
}));

//: For pictures and the walk test: put on your feet in a room.
static FAutoConsoleCommandWithWorldAndArgs StandIn(TEXT("Kerbside.StandIn"), TEXT("x y z yaw: stands you there, on the floor of a room (pictures only)"), FConsoleCommandWithWorldAndArgsDelegate::CreateStatic([](const TArray<FString>& Args, UWorld* World)
{
    const APlayerController* Player = World ? World->GetFirstPlayerController() : nullptr;
    if (AKerbsideWalker* Walker = Player ? Cast<AKerbsideWalker>(Player->GetPawn()) : nullptr; Walker && Args.Num() > 3)
        Walker->StandIn(FVector(FCString::Atod(*Args[0]), FCString::Atod(*Args[1]), FCString::Atod(*Args[2])), FCString::Atof(*Args[3]));
}));

// ---- what is known of one ------------------------------------------------------------------------

FTransform UKerbsideHomeRooms::Stands(const FVector& Where, float Yaw, bool bMirrored, float ImportYaw)
{
    // The plans are drawn x east, y north: a piece stands in the city as in a mirror, its own y turned over. The importer's turn is
    // taken back first, and the mirror with it.
    const bool bCross = FMath::Abs(FMath::Abs(FRotator::NormalizeAxis(ImportYaw)) - 90.f) < 1.f;
    const FVector Scale = !bMirrored ? FVector::OneVector : bCross ? FVector(-1.0, 1.0, 1.0) : FVector(1.0, -1.0, 1.0);
    return FTransform(FRotator(0.f, Yaw + (bMirrored ? ImportYaw : -ImportYaw), 0.f), Where, Scale);
}

bool UKerbsideHomeRooms::ReadFile(const FString& Json, const FString& Folder, float InImportYaw)
{
    TSharedPtr<FJsonObject> O;
    if (!FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Json), O) || !O.IsValid() || O->GetStringField(TEXT("schema")) != TEXT("kerbside.home-rooms/1")) return false;
    const auto MeshAt = [&Folder](const FString& Name) { return TSoftObjectPtr<UStaticMesh>(FSoftObjectPath(Folder / Name + TEXT(".") + FPaths::GetCleanFilename(Name))); };
    const TArray<double> Origin = NumbersOf(O->TryGetField(TEXT("at")));
    if (Origin.Num() != 3) return false;
    Home = O->GetStringField(TEXT("id")); At = FVector(Origin[0], Origin[1], Origin[2]); High = O->GetNumberField(TEXT("high")); ImportYaw = InImportYaw;
    Shell = MeshAt(O->GetStringField(TEXT("shell"))); Hold = MeshAt(O->GetStringField(TEXT("hold")));
    Foot.Reset(); Models.Reset(); Drawn.Reset(); Pieces.Reset(); Lamps.Reset(); LampLight.Reset(); BoxYaws.Reset(); BoxCounts.Reset(); Boxes.Reset(); Shades.Reset();
    for (const TSharedPtr<FJsonValue>& V : ArrayOf(O, TEXT("shades"))) if (const TArray<double> N = NumbersOf(V); N.Num() == ShadeNumbers) for (const double One : N) Shades.Add(static_cast<float>(One));
    for (const TSharedPtr<FJsonValue>& V : ArrayOf(O, TEXT("foot"))) if (const TArray<double> N = NumbersOf(V); N.Num() == 2) Foot.Add(FVector2D(N[0], N[1]));
    for (const TSharedPtr<FJsonValue>& V : ArrayOf(O, TEXT("models"))) { const TSharedPtr<FJsonObject> M = V->AsObject(); Models.Add(MeshAt(M->GetStringField(TEXT("mesh")))); Drawn.Add(M->GetNumberField(TEXT("drawn_cm"))); }
    for (const TSharedPtr<FJsonValue>& V : ArrayOf(O, TEXT("pieces")))
    {
        const TArray<double> N = NumbersOf(V);
        if (N.Num() != PieceNumbers || !Models.IsValidIndex(static_cast<int32>(N[0]))) return false;
        for (const double One : N) Pieces.Add(static_cast<float>(One));
    }
    for (const TSharedPtr<FJsonValue>& V : ArrayOf(O, TEXT("lamps"))) if (const TArray<double> N = NumbersOf(V); N.Num() == 5) LampLight.Emplace(static_cast<float>(N[3]), static_cast<float>(N[4])), Lamps.Add(FVector(N[0], N[1], N[2]));
    for (const TSharedPtr<FJsonValue>& V : ArrayOf(O, TEXT("boxes")))
        if (const TArray<TSharedPtr<FJsonValue>>& Pair = V->AsArray(); Pair.Num() == 2)
        {
            const TArray<double> N = NumbersOf(Pair[1]);
            BoxYaws.Add(static_cast<float>(Pair[0]->AsNumber())); BoxCounts.Add(N.Num() / 6);
            for (int32 I = 0; I < N.Num() / 6 * 6; ++I) Boxes.Add(static_cast<float>(N[I]));
        }
    MarkPackageDirty();
    return Foot.Num() >= 3;
}

bool UKerbsideHomeRooms::WithoutDistanceField(UStaticMesh* Mesh)
{
#if WITH_EDITOR
    if (!Mesh) return false;
    for (int32 I = 0; I < Mesh->GetNumSourceModels(); ++I) Mesh->GetSourceModel(I).BuildSettings.DistanceFieldResolutionScale = 0.f;
    Mesh->bGenerateMeshDistanceField = false;
    Mesh->MarkPackageDirty();
    return true;
#else
    return false;
#endif
}

void UKerbsideHomeList::Put(UKerbsideHomeRooms* Rooms)
{
    if (!Rooms) return;
    FKerbsideHomeAt* One = Homes.FindByPredicate([Rooms](const FKerbsideHomeAt& H) { return H.Home == Rooms->Home; });
    if (!One) One = &Homes.AddDefaulted_GetRef();
    One->Home = Rooms->Home; One->Rooms = Rooms; One->Box = FBox(ForceInit);
    for (const FVector2D& P : Rooms->Foot) { One->Box += Rooms->At + FVector(P, 0.0); One->Box += Rooms->At + FVector(P, Rooms->High); }
    MarkPackageDirty();
}

// ---- up and down ---------------------------------------------------------------------------------

UKerbsideHomes* UKerbsideHomes::In(const UWorld* World) { return World ? World->GetSubsystem<UKerbsideHomes>() : nullptr; }
TStatId UKerbsideHomes::GetStatId() const { RETURN_QUICK_DECLARE_CYCLE_STAT(UKerbsideHomes, STATGROUP_Tickables); }

void UKerbsideHomes::AddReferencedObjects(UObject* InThis, FReferenceCollector& Collector)
{
    UKerbsideHomes* This = CastChecked<UKerbsideHomes>(InThis);
    for (TPair<int32, FUp>& H : This->Up) { Collector.AddReferencedObject(H.Value.Rooms, This); for (TObjectPtr<UPrimitiveComponent>& C : H.Value.Own) Collector.AddReferencedObject(C, This); }
    for (TPair<FSoftObjectPath, FShared>& S : This->Shared) Collector.AddReferencedObject(S.Value.Component, This);
    Super::AddReferencedObjects(InThis, Collector);
}

void UKerbsideHomes::OnWorldBeginPlay(UWorld& World)
{
    Super::OnWorldBeginPlay(World);
    if (!World.IsGameWorld() || !FPackageName::DoesPackageExist(ListPath)) return;
    Coming = UAssetManager::GetStreamableManager().RequestAsyncLoad(FSoftObjectPath(FString(ListPath) + TEXT(".HomeList")), FStreamableDelegate::CreateWeakLambda(this, [this]
    {
        if (Coming) List = Cast<UKerbsideHomeList>(Coming->GetLoadedAsset());
        UE_LOG(LogTemp, Log, TEXT("Kerbside homes: %d known"), List ? List->Homes.Num() : 0);
    }));
}

void UKerbsideHomes::Deinitialize()
{
    for (TPair<int32, FUp>& H : Up) if (H.Value.Loading) H.Value.Loading->CancelHandle();
    Up.Empty(); Shared.Empty(); Coming.Reset(); List = nullptr;
    Super::Deinitialize();
}

TArray<int32> UKerbsideHomes::Wanted(const TArray<FBox>& Boxes, const TArray<bool>& IsUp, const FVector& Eye)
{
    TArray<TPair<double, int32>> In;
    for (int32 I = 0; I < Boxes.Num(); ++I)
        if (const double D = FMath::Sqrt(Boxes[I].ComputeSquaredDistanceToPoint(Eye)); D < (IsUp[I] ? FarCm : NearCm)) In.Emplace(D, I);
    In.Sort([](const TPair<double, int32>& A, const TPair<double, int32>& B) { return A.Key < B.Key; });
    TArray<int32> Out;
    for (const TPair<double, int32>& One : In) Out.Add(One.Value);
    return Out;
}

AActor* UKerbsideHomes::Holder()
{
    if (!Keeper.IsValid())
    {
        FActorSpawnParameters Params; Params.ObjectFlags |= RF_Transient;
        AActor* A = GetWorld()->SpawnActor<AActor>(AActor::StaticClass(), FTransform::Identity, Params);
        if (!A) return nullptr;
        USceneComponent* Root = NewObject<USceneComponent>(A, TEXT("Root"));
        A->SetRootComponent(Root); Root->RegisterComponent();
        // (A floor of these is a room's floor to all who look for one: AKerbsideLiveCity::FindRoomFloor.)
        A->Tags.Add(RoomTag);
        Keeper = A;
    }
    return Keeper.Get();
}

void UKerbsideHomes::Bring(int32 Which)
{
    FUp& Home = Up.Add(Which);
    Home.Asked = FPlatformTime::Seconds();
    // First its list, then all that is on it; both off the game's own thread.
    Home.Loading = UAssetManager::GetStreamableManager().RequestAsyncLoad(List->Homes[Which].Rooms.ToSoftObjectPath(), FStreamableDelegate::CreateWeakLambda(this, [this, Which]
    {
        FUp* H = Up.Find(Which);
        if (!H) return;
        H->Rooms = List->Homes[Which].Rooms.Get();
        if (!H->Rooms) return;
        TArray<FSoftObjectPath> Want{ H->Rooms->Shell.ToSoftObjectPath(), H->Rooms->Hold.ToSoftObjectPath() };
        for (const TSoftObjectPtr<UStaticMesh>& M : H->Rooms->Models) Want.Add(M.ToSoftObjectPath());
        Fill(*H);
        H->Loading = UAssetManager::GetStreamableManager().RequestAsyncLoad(Want, FStreamableDelegate::CreateWeakLambda(this, [this, Which] { if (FUp* Here = Up.Find(Which)) Here->bReady = true; }));
    }));
}

void UKerbsideHomes::Fill(FUp& Home)
{
    Home.Waiting.Reset();
    const UKerbsideHomeRooms& R = *Home.Rooms;
    for (int32 I = 0; I + UKerbsideHomeRooms::PieceNumbers <= R.Pieces.Num(); I += UKerbsideHomeRooms::PieceNumbers)
    {
        const float* P = &R.Pieces[I];
        Home.Waiting.FindOrAdd(static_cast<int32>(P[0])).Add(UKerbsideHomeRooms::Stands(R.At + FVector(P[1], P[2], P[3]), P[4], P[5] > .5f, R.ImportYaw));
    }
}

void UKerbsideHomes::Strip(FUp& Home)
{
    for (const TPair<FSoftObjectPath, TArray<FPrimitiveInstanceId>>& S : Home.Standing)
        if (FShared* Had = Shared.Find(S.Key))
        {
            if (Had->Component) Had->Component->RemoveInstancesById(S.Value);
            if ((Had->Used -= S.Value.Num()) <= 0) { if (Had->Component) Had->Component->DestroyComponent(); Shared.Remove(S.Key); }
        }
    Home.Standing.Reset(); Home.Waiting.Reset();
    Home.Own.RemoveAll([](const TObjectPtr<UPrimitiveComponent>& C) { if (!C || !C->IsA<UKerbsideSolidsComponent>()) return false; C->DestroyComponent(); return true; });
}

void UKerbsideHomes::SetBare(const FString& Home)
{
    if (Home == Bare) return;
    const FString Was = Bare;
    Bare = Home;
    for (TPair<int32, FUp>& H : Up)
    {
        if (!H.Value.Rooms || H.Value.Step < 2) continue;      // (not yet so far: Put looks for itself)
        if (H.Value.Rooms->Home == Bare) Strip(H.Value);
        else if (H.Value.Rooms->Home == Was) { Fill(H.Value); H.Value.Step = 2; H.Value.Asked = FPlatformTime::Seconds(); }
    }
}

FString UKerbsideHomes::NameOf(int32 Which) const { const FUp* H = Up.Find(Which); return H && H->Rooms ? H->Rooms->Home : FString(); }

bool UKerbsideHomes::Has(const FString& Home, float* OutImportYaw) const
{
    for (const TPair<int32, FUp>& H : Up)
        if (H.Value.Rooms && H.Value.Step > 0 && H.Value.Rooms->Home == Home) { if (OutImportYaw) *OutImportYaw = H.Value.Rooms->ImportYaw; return true; }
    return false;
}

int32 UKerbsideHomes::WallsOf(const UPrimitiveComponent* C)
{
    const UStaticMeshComponent* M = Cast<UStaticMeshComponent>(C);
    const FString Name = M && M->GetStaticMesh() ? M->GetStaticMesh()->GetName() : FString();
    return !Name.StartsWith(TEXT("SM_home_")) ? 0 : Name.EndsWith(TEXT("_hold")) ? 2 : 1;
}

bool UKerbsideHomes::Put(FUp& Home)
{
    AActor* A = Holder();
    const UKerbsideHomeRooms& R = *Home.Rooms;
    if (!A) return true;
    const auto Add = [&Home, A](UPrimitiveComponent* C, const FTransform& To) { C->SetMobility(EComponentMobility::Movable); C->SetAffectDistanceFieldLighting(false); C->SetupAttachment(A->GetRootComponent()); C->SetRelativeTransform(To); C->RegisterComponent(); Home.Own.Add(C); };
    // One thing a call: the shell, what holds you up, the furniture's boxes, then a model's pieces.
    if (Home.Step < 2)
    {
        const bool bHold = Home.Step == 0;   // (what holds you up before what you see)
        if (UStaticMesh* Mesh = (bHold ? R.Hold : R.Shell).Get())
        {
            UStaticMeshComponent* C = NewObject<UStaticMeshComponent>(A);
            C->SetStaticMesh(Mesh); C->SetCullDistance(DrawnCm);
            if (bHold) { C->SetHiddenInGame(true); C->SetCollisionProfileName(TEXT("BlockAll")); C->SetCastShadow(false); }
            else C->SetCollisionEnabled(ECollisionEnabled::NoCollision);
            Add(C, FTransform(FRotator(0.f, -R.ImportYaw, 0.f), R.At));
        }
        ++Home.Step;
        return false;
    }
    if (R.Home == Bare) { Home.Waiting.Reset(); return true; }
    if (const int32 Set = Home.Step - 2; Set < R.BoxYaws.Num())
    {
        int32 From = 0;
        for (int32 I = 0; I < Set; ++I) From += R.BoxCounts[I] * 6;
        UKerbsideSolidsComponent* C = NewObject<UKerbsideSolidsComponent>(A);
        C->Boxes.Append(&R.Boxes[From], R.BoxCounts[Set] * 6); C->Yaw = R.BoxYaws[Set];
        Add(C, FTransform(R.At));
        ++Home.Step;
        return false;
    }
    TMap<int32, TArray<FTransform>>::TIterator It(Home.Waiting);
    if (!It) return true;
    {
        UStaticMesh* Mesh = R.Models[It.Key()].Get();
        if (Mesh)
        {
            const FSoftObjectPath Path = R.Models[It.Key()].ToSoftObjectPath();
            FShared& S = Shared.FindOrAdd(Path);
            if (!S.Component)
            {
                S.Component = NewObject<UInstancedStaticMeshComponent>(A);
                S.Component->SetMobility(EComponentMobility::Movable);
                S.Component->SetStaticMesh(Mesh); S.Component->SetCollisionEnabled(ECollisionEnabled::NoCollision); S.Component->SetCanEverAffectNavigation(false); S.Component->SetAffectDistanceFieldLighting(false);
                S.Component->SetCullDistances(0, FMath::RoundToInt(R.Drawn[It.Key()]));
                // (Small things' shadows are not worth their cost.)
                S.Component->SetCastShadow(Mesh->GetBounds().SphereRadius > 22.0);
                S.Component->SetupAttachment(A->GetRootComponent()); S.Component->RegisterComponent();
            }
            Home.Standing.FindOrAdd(Path) = S.Component->AddInstancesById(It.Value(), true);
            S.Used += It.Value().Num();
        }
        It.RemoveCurrent();
    }
    return Home.Waiting.Num() == 0;
}

void UKerbsideHomes::Take(int32 Which)
{
    FUp Home;
    if (!Up.RemoveAndCopyValue(Which, Home)) return;
    if (Home.Loading) Home.Loading->CancelHandle();
    Strip(Home);
    for (UPrimitiveComponent* C : Home.Own) if (C) C->DestroyComponent();
}

void UKerbsideHomes::Clear()
{
    const bool bOn = HomesOn.GetValueOnGameThread() > 0;
    TArray<TPair<FBox, const UKerbsideHomeRooms*>> Here;
    if (bOn) for (const TPair<int32, FUp>& H : Up) if (H.Value.Rooms && H.Value.Step > 0) Here.Emplace(List->Homes[H.Key].Box, H.Value.Rooms);
    if (!bOn)
    {
        for (const TPair<TWeakObjectPtr<UPrimitiveComponent>, TEnumAsByte<ECollisionEnabled::Type>>& C : Cleared)
            if (UPrimitiveComponent* Had = C.Key.Get()) { Had->SetHiddenInGame(false); Had->SetCollisionEnabled(C.Value); }
        Cleared.Reset();
        return;
    }
    for (TActorIterator<AActor> It(GetWorld()); It; ++It)
    {
        if (*It == Keeper.Get() || It->ActorHasTag(TEXT("kerbside.own"))) continue;      // (nor what the home editor draws)
        const AKerbsideRoomSolids* Solids = Cast<AKerbsideRoomSolids>(*It);
        if (!Solids && !It->ActorHasTag(RoomTag)) continue;
        It->ForEachComponent<UPrimitiveComponent>(false, [&](UPrimitiveComponent* C)
        {
            if (Cleared.Contains(C)) return;
            const FBox B = C->Bounds.GetBox();
            // (The map's rooms are one model for a block: until the map is made without them, the neighbors' go too. Boxes are one component a building.)
            const bool bOver = Here.ContainsByPredicate([&](const TPair<FBox, const UKerbsideHomeRooms*>& H) { return Solids ? H.Key.IsInsideXY(B.GetCenter()) : H.Key.IntersectXY(B); });
            if (!bOver) return;
            Cleared.Add(C, C->GetCollisionEnabled());
            C->SetHiddenInGame(true); C->SetCollisionEnabled(ECollisionEnabled::NoCollision);
        });
    }
}

void UKerbsideHomes::Tick(float Dt)
{
    if (!List || !List->Homes.Num()) return;
    const APlayerController* Player = GetWorld()->GetFirstPlayerController();
    if (!Player) return;
    if ((Until -= Dt) <= 0.f)
    {
        Until = .25f;
        FVector Eye; FRotator Look;
        Player->GetPlayerViewPoint(Eye, Look);
        TArray<FBox> Boxes; TArray<bool> IsUp;
        for (int32 I = 0; I < List->Homes.Num(); ++I) { Boxes.Add(List->Homes[I].Box); IsUp.Add(Up.Contains(I)); }
        const TArray<int32> Want = HomesOn.GetValueOnGameThread() > 0 ? Wanted(Boxes, IsUp, Eye) : TArray<int32>();
        TArray<int32> Gone;
        for (const TPair<int32, FUp>& H : Up) if (!Want.Contains(H.Key)) Gone.Add(H.Key);
        for (const int32 One : Gone) Take(One);
        int32 Coming2 = 0;
        for (const TPair<int32, FUp>& H : Up) Coming2 += H.Value.bReady ? 0 : 1;
        for (const int32 One : Want) if (!Up.Contains(One) && Coming2 < 3) { Bring(One); ++Coming2; }
    }
    if ((ClearIn -= Dt) <= 0.f) { ClearIn = 1.f; if (Up.Num() || Cleared.Num()) Clear(); }
    const double From = FPlatformTime::Seconds();
    for (TPair<int32, FUp>& H : Up)
    {
        if (!H.Value.bReady || !H.Value.Rooms) continue;
        while (H.Value.Asked > 0.0)
        {
            if (Put(H.Value)) { UE_LOG(LogTemp, Log, TEXT("Kerbside homes: %s stands, %.1f s after it was asked for"), *H.Value.Rooms->Home, FPlatformTime::Seconds() - H.Value.Asked); H.Value.Asked = 0.0; }
            if ((FPlatformTime::Seconds() - From) * 1000.0 > BudgetMs) break;
        }
        if ((FPlatformTime::Seconds() - From) * 1000.0 > BudgetMs) break;
    }
    Worst = FMath::Max(Worst, (FPlatformTime::Seconds() - From) * 1000.0);
}

int32 UKerbsideHomes::Nearest(const FVector& Point, double& OutCm) const
{
    int32 Best = INDEX_NONE; OutCm = UE_BIG_NUMBER;
    if (List)
        for (const TPair<int32, FUp>& H : Up)
            if (H.Value.Rooms && H.Value.Step > 0)
                if (const double Cm = FMath::Sqrt(List->Homes[H.Key].Box.ComputeSquaredDistanceToPoint(Point)); Cm < OutCm) { OutCm = Cm; Best = H.Key; }
    return Best;
}

bool UKerbsideHomes::ShadesOf(int32 Which, TArray<FTransform>& Walls, TArray<FTransform>& Floors) const
{
    const FUp* H = Up.Find(Which);
    const UKerbsideHomeRooms* R = H && H->Step > 0 ? H->Rooms.Get() : nullptr;
    if (!R) return false;
    for (int32 I = 0; I + UKerbsideHomeRooms::ShadeNumbers <= R->Shades.Num(); I += UKerbsideHomeRooms::ShadeNumbers)
    {
        const float* N = &R->Shades[I];
        (N[7] > .5f ? Floors : Walls).Emplace(FRotator(0.0, N[6], 0.0), R->At + FVector(N[0], N[1], N[2]), FVector(N[3], N[4], N[5]) / 100.0); // (the engine's cube is a meter)
    }
    return true;
}

void UKerbsideHomes::LampsRound(const FVector& Eye, double Cm, TArray<FKerbsideHomeLamp>& Out) const
{
    for (const TPair<int32, FUp>& H : Up)
    {
        const UKerbsideHomeRooms* R = H.Value.Rooms;
        if (!R || H.Value.Step == 0 || List->Homes[H.Key].Box.ComputeSquaredDistanceToPoint(Eye) > Cm * Cm) continue;
        for (int32 I = 0; I < FMath::Min(R->Lamps.Num(), R->LampLight.Num()); ++I)
            Out.Add({ R->At + R->Lamps[I], R->LampLight[I].X, R->LampLight[I].Y, H.Key, I });
    }
}

int32 UKerbsideHomes::HomeAt(const FVector& Point) const
{
    for (const TPair<int32, FUp>& H : Up)
        if (const UKerbsideHomeRooms* R = H.Value.Rooms; R && H.Value.Step > 0 && List->Homes[H.Key].Box.ExpandBy(40.0).IsInsideOrOn(Point) && UKerbsideHomeCuts::Within(R->Foot, FVector2D(Point - R->At)) > 0.0) return H.Key;
    return INDEX_NONE;
}

FString UKerbsideHomes::Told() const
{
    int32 Standing = 0, Pieces = 0;
    for (const TPair<int32, FUp>& H : Up) Standing += H.Value.bReady && H.Value.Asked <= 0.0 ? 1 : 0;
    for (const TPair<FSoftObjectPath, FShared>& S : Shared) Pieces += S.Value.Used;
    // (What they hold: the furniture all homes share, and the homes' own walls.)
    TSet<const UObject*> Had;
    double Furniture = 0.0, Walls = 0.0;
    for (const TPair<FSoftObjectPath, FShared>& S : Shared) Furniture += S.Value.Component ? Held(S.Value.Component->GetStaticMesh(), Had) : 0.0;
    for (const TPair<int32, FUp>& H : Up) for (const UPrimitiveComponent* C : H.Value.Own) if (const UStaticMeshComponent* M = Cast<UStaticMeshComponent>(C)) Walls += Held(M->GetStaticMesh(), Had);
    return FString::Printf(TEXT("shared furniture %.0f MB, own walls %.0f MB; "), Furniture, Walls) + FString::Printf(TEXT("%d known, %d standing, %d on the way, %d pieces of %d models, %.2f ms at most in a frame, %d of the map's put out of sight"), List ? List->Homes.Num() : 0, Standing, Up.Num() - Standing, Pieces, Shared.Num(), Worst, Cleared.Num());
}
