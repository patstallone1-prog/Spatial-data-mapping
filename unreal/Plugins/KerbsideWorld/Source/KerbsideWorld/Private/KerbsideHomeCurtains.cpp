#include "KerbsideHomeCurtains.h"

#include "Components/InstancedStaticMeshComponent.h"
#include "Engine/AssetManager.h"
#include "Engine/StaticMesh.h"
#include "Engine/StreamableManager.h"
#include "GameFramework/PlayerController.h"
#include "HAL/IConsoleManager.h"
#include "Materials/MaterialInterface.h"

static TAutoConsoleVariable<int32> CurtainsOn(TEXT("Kerbside.Curtains"), 1, TEXT("The curtains in the homes' windows: 0 none"));
static FAutoConsoleCommandWithWorld CurtainsTold(TEXT("Kerbside.CurtainsTold"), TEXT("Says what hangs"), FConsoleCommandWithWorldDelegate::CreateStatic([](UWorld* World)
{
    if (const UKerbsideHomeCurtains* C = World ? World->GetSubsystem<UKerbsideHomeCurtains>() : nullptr) UE_LOG(LogTemp, Warning, TEXT("Kerbside curtains: %s"), *C->Told());
}));

bool UKerbsideHomeCurtainList::Put(const FString& Home, const FVector& At, const TArray<float>& Hangs)
{
    if (Hangs.Num() % Numbers) return false;
    for (int32 I = 0; I < Hangs.Num(); I += Numbers)
        if (!Units.IsValidIndex(FMath::RoundToInt(Hangs[I + 7])) || !Cloths.IsValidIndex(FMath::RoundToInt(Hangs[I + 8]))) return false;
    FKerbsideHomeHangs* One = Homes.FindByPredicate([&Home](const FKerbsideHomeHangs& H) { return H.Home == Home; });
    if (!One) One = &Homes.AddDefaulted_GetRef();
    One->Home = Home; One->At = At; One->Hangs = Hangs; One->Box = FBox(ForceInit);
    for (int32 I = 0; I < Hangs.Num(); I += Numbers) One->Box += At + FVector(Hangs[I], Hangs[I + 1], Hangs[I + 2]);
    MarkPackageDirty();
    return true;
}

FTransform UKerbsideHomeCurtainList::Stands(const FVector& At, TConstArrayView<float> N, float ImportYaw)
{
    // (Its width lies along whichever axis the import leaves it on.)
    const bool bCross = FMath::Abs(FMath::Abs(FRotator::NormalizeAxis(ImportYaw)) - 90.f) < 1.f;
    const FVector Size = bCross ? FVector(N[5], N[4], N[6]) : FVector(N[4], N[5], N[6]);
    return FTransform(FRotator(0.f, N[3] - ImportYaw, 0.f), At + FVector(N[0], N[1], N[2]), Size / 100.0);
}

TStatId UKerbsideHomeCurtains::GetStatId() const { RETURN_QUICK_DECLARE_CYCLE_STAT(UKerbsideHomeCurtains, STATGROUP_Tickables); }

void UKerbsideHomeCurtains::OnWorldBeginPlay(UWorld& World)
{
    Super::OnWorldBeginPlay(World);
    if (!World.IsGameWorld()) return;
    const FSoftObjectPath Path(TEXT("/Game/KerbsideRuntime/Homes/CurtainList.CurtainList"));
    Coming = UAssetManager::GetStreamableManager().RequestAsyncLoad(Path, FStreamableDelegate::CreateWeakLambda(this, [this, Path]
    {
        List = Cast<UKerbsideHomeCurtainList>(Path.ResolveObject());
        if (!List) return;
        TArray<FSoftObjectPath> Want;
        for (const TSoftObjectPtr<UStaticMesh>& M : List->Units) Want.Add(M.ToSoftObjectPath());
        for (const TSoftObjectPtr<UMaterialInterface>& M : List->Cloths) Want.Add(M.ToSoftObjectPath());
        Coming = UAssetManager::GetStreamableManager().RequestAsyncLoad(Want, FStreamableDelegate::CreateWeakLambda(this, [this] { bReady = true; }));
    }));
}

void UKerbsideHomeCurtains::Hang(int32 Which)
{
    if (!Keeper.IsValid())
    {
        FActorSpawnParameters Params; Params.ObjectFlags |= RF_Transient;
        AActor* A = GetWorld()->SpawnActor<AActor>(AActor::StaticClass(), FTransform::Identity, Params);
        if (!A) return;
        USceneComponent* Root = NewObject<USceneComponent>(A, TEXT("Root"));
        A->SetRootComponent(Root); Root->RegisterComponent(); Keeper = A;
    }
    const FKerbsideHomeHangs& H = List->Homes[Which];
    TMap<int32, TArray<FTransform>> By;
    for (int32 I = 0; I + UKerbsideHomeCurtainList::Numbers <= H.Hangs.Num(); I += UKerbsideHomeCurtainList::Numbers)
    {
        const TConstArrayView<float> N(&H.Hangs[I], UKerbsideHomeCurtainList::Numbers);
        By.FindOrAdd(FMath::RoundToInt(N[7]) + List->Units.Num() * FMath::RoundToInt(N[8])).Add(UKerbsideHomeCurtainList::Stands(H.At, N, List->ImportYaw));
    }
    Parts.SetNum(List->Units.Num() * List->Cloths.Num());
    TArray<TPair<int32, TArray<FPrimitiveInstanceId>>>& Mine = Up.Add(Which);
    for (const TPair<int32, TArray<FTransform>>& One : By)
    {
        TObjectPtr<UInstancedStaticMeshComponent>& C = Parts[One.Key];
        if (!C)
        {
            UStaticMesh* Mesh = List->Units[One.Key % List->Units.Num()].Get();
            UMaterialInterface* Cloth = List->Cloths[One.Key / List->Units.Num()].Get();
            if (!Mesh) continue;
            C = NewObject<UInstancedStaticMeshComponent>(Keeper.Get());
            C->SetMobility(EComponentMobility::Movable); C->SetStaticMesh(Mesh); if (Cloth) C->SetMaterial(0, Cloth);
            C->SetCollisionEnabled(ECollisionEnabled::NoCollision); C->SetCanEverAffectNavigation(false); C->SetAffectDistanceFieldLighting(false);
            C->SetupAttachment(Keeper->GetRootComponent()); C->RegisterComponent();
        }
        Mine.Emplace(One.Key, C->AddInstancesById(One.Value, true));
    }
}

void UKerbsideHomeCurtains::Drop(int32 Which)
{
    TArray<TPair<int32, TArray<FPrimitiveInstanceId>>> Mine;
    if (!Up.RemoveAndCopyValue(Which, Mine)) return;
    for (const TPair<int32, TArray<FPrimitiveInstanceId>>& One : Mine) if (Parts.IsValidIndex(One.Key) && Parts[One.Key]) Parts[One.Key]->RemoveInstancesById(One.Value);
}

void UKerbsideHomeCurtains::Tick(float Dt)
{
    const APlayerController* Player = GetWorld()->GetFirstPlayerController();
    if (!bReady || !List || !Player) return;
    if ((Until -= Dt) <= 0.f)
    {
        Until = .5f;
        FVector Eye; FRotator Look;
        Player->GetPlayerViewPoint(Eye, Look);
        const bool bOn = CurtainsOn.GetValueOnGameThread() > 0;
        TArray<TPair<double, int32>> In;
        for (int32 I = 0; I < List->Homes.Num(); ++I)
        {
            const double Cm = List->Homes[I].Box.IsValid ? FMath::Sqrt(List->Homes[I].Box.ComputeSquaredDistanceToPoint(Eye)) : UE_BIG_NUMBER;
            if (Up.Contains(I)) { if (!bOn || Cm > DropCm) Drop(I); }
            else if (bOn && Cm < HangCm) In.Emplace(Cm, I);
        }
        In.Sort([](const TPair<double, int32>& A, const TPair<double, int32>& B) { return A.Key > B.Key; });
        Todo.Reset();
        for (const TPair<double, int32>& One : In) Todo.Add(One.Value);
    }
    for (int32 N = 0; N < HomesAFrame && Todo.Num(); ++N) Hang(Todo.Pop(EAllowShrinking::No)); // (the nearest first)
}

void UKerbsideHomeCurtains::Deinitialize()
{
    if (Coming) Coming->CancelHandle();
    Coming.Reset(); Up.Reset(); Parts.Reset(); Todo.Reset();
    Super::Deinitialize();
}

FString UKerbsideHomeCurtains::Told() const
{
    int32 Pieces = 0, Drawn = 0;
    for (const TObjectPtr<UInstancedStaticMeshComponent>& C : Parts) if (C) { ++Drawn; Pieces += C->GetInstanceCount(); }
    return FString::Printf(TEXT("%d homes known, %d hung, %d pieces of %d kinds%s"), List ? List->Homes.Num() : 0, Up.Num(), Pieces, Drawn, bReady ? TEXT("") : TEXT("; not loaded"));
}
