#include "KerbsideStreaming.h"

#include "AI/NavigationSystemConfig.h"
#include "Engine/World.h"
#include "GameFramework/WorldSettings.h"
#include "UObject/UnrealType.h"
#include "WorldPartition/HLOD/HLODLayer.h"
#include "WorldPartition/RuntimeHashSet/RuntimePartition.h"
#include "WorldPartition/RuntimeHashSet/WorldPartitionRuntimeHashSet.h"
#include "WorldPartition/WorldPartition.h"

#if WITH_EDITOR
namespace
{
/** A property's value by its name: these settings have no functions of their own, only the editor's panel. */
template <typename T> T* Setting(UObject* Of, const TCHAR* Name)
{
    FProperty* Property = Of ? Of->GetClass()->FindPropertyByName(Name) : nullptr;
    return Property && Property->GetElementSize() == sizeof(T) ? Property->ContainerPtrToValuePtr<T>(Of) : nullptr;
}

TArray<FRuntimePartitionDesc>* PartitionsOf(UWorld* World)
{
    UWorldPartition* Partition = World ? World->GetWorldPartition() : nullptr;
    return Partition ? Setting<TArray<FRuntimePartitionDesc>>(Partition->RuntimeHash, TEXT("RuntimePartitions")) : nullptr;
}
}
#endif

bool UKerbsideStreamingLibrary::SetUpCity(UWorld* World, int32 CellCm, int32 RangeCm, const TArray<UHLODLayer*>& FarLayers)
{
#if WITH_EDITOR
    TArray<FRuntimePartitionDesc>* Partitions = PartitionsOf(World);
    if (!Partitions || Partitions->Num() < 1 || FarLayers.Contains(nullptr)) return false;
    FRuntimePartitionDesc& City = (*Partitions)[0];
    uint32* Cell = Setting<uint32>(City.MainLayer, TEXT("CellSize"));
    // (The engine keeps this class to itself: asked for by name.)
    UClass* Persistent = FindObject<UClass>(nullptr, TEXT("/Script/Engine.RuntimePartitionPersistent"));
    if (!Cell || !Persistent) return false;
    UWorldPartition* Partition = World->GetWorldPartition();
    Partition->Modify(); Partition->RuntimeHash->Modify(); City.MainLayer->Modify();
    *Cell = uint32(CellCm);
    City.MainLayer->LoadingRange = RangeCm;
    City.MainLayer->bBlockOnSlowStreaming = false;
    // One stand-in setup, always loaded, of exactly these layers.
    City.HLODSetups.Reset();
    FRuntimePartitionHLODSetup& Far = City.HLODSetups.AddDefaulted_GetRef();
    Far.PartitionLayer = NewObject<URuntimePartition>(Partition->RuntimeHash, Persistent);
    Far.PartitionLayer->LoadingRange = 0;
    Far.PartitionLayer->Name = NAME_None;
    Far.PartitionLayer->bClientOnlyVisible = true;
    Far.bIsSpatiallyLoaded = false;
    for (UHLODLayer* Layer : FarLayers) Far.HLODLayers.Add(Layer);
    Partition->SetDefaultHLODLayer(nullptr);
    AWorldSettings* Settings = World->GetWorldSettings();
    if (TObjectPtr<UNavigationSystemConfig>* Navigation = Setting<TObjectPtr<UNavigationSystemConfig>>(Settings, TEXT("NavigationSystemConfig")))
    {
        Settings->Modify();
        // (With none at all, the engine gives the map its own again as it is read: its own "none".)
        *Navigation = NewObject<UNullNavSysConfig>(Settings, NAME_None, RF_Transactional);
    }
    World->MarkPackageDirty();
    return true;
#else
    return false;
#endif
}

bool UKerbsideStreamingLibrary::SetUpRing(UWorld* World, FName Name, int32 CellCm, int32 RangeCm)
{
#if WITH_EDITOR
    TArray<FRuntimePartitionDesc>* Partitions = PartitionsOf(World);
    if (!Partitions || Partitions->Num() < 1 || Name.IsNone() || CellCm <= 0 || RangeCm <= 0 || (*Partitions)[0].Name == Name || !(*Partitions)[0].MainLayer) return false;
    UWorldPartition* Partition = World->GetWorldPartition();
    Partition->Modify(); Partition->RuntimeHash->Modify();
    FRuntimePartitionDesc* Ring = Partitions->FindByPredicate([Name](const FRuntimePartitionDesc& Desc) { return Desc.Name == Name; });
    if (!Ring)
    {
        // The city's own kind of squares (same class, same corner), with no stand-in: what is in it is near detail only.
        URuntimePartition* Squares = DuplicateObject<URuntimePartition>((*Partitions)[0].MainLayer, Partition->RuntimeHash);
        Ring = &Partitions->AddDefaulted_GetRef();
        Ring->Name = Name;
        Ring->MainLayer = Squares;
        Ring->MainLayer->Name = Name;
    }
    uint32* Cell = Setting<uint32>(Ring->MainLayer, TEXT("CellSize"));
    if (!Cell) return false;
    Ring->MainLayer->Modify();
    *Cell = uint32(CellCm);
    Ring->MainLayer->LoadingRange = RangeCm;
    Ring->MainLayer->bBlockOnSlowStreaming = false;
    World->MarkPackageDirty();
    return true;
#else
    return false;
#endif
}

FString UKerbsideStreamingLibrary::DescribeCity(UWorld* World)
{
#if WITH_EDITOR
    const TArray<FRuntimePartitionDesc>* Partitions = PartitionsOf(World);
    if (!Partitions || Partitions->Num() == 0) return FString();
    const FRuntimePartitionDesc& City = (*Partitions)[0];
    const uint32* Cell = Setting<uint32>(City.MainLayer, TEXT("CellSize"));
    int32 Always = 0, Other = 0;
    for (const FRuntimePartitionHLODSetup& Setup : City.HLODSetups) (Setup.bIsSpatiallyLoaded ? Other : Always) += Setup.HLODLayers.Num();
    FString Rings;
    for (int32 I = 1; I < Partitions->Num(); ++I)
    {
        const uint32* Its = Setting<uint32>((*Partitions)[I].MainLayer, TEXT("CellSize"));
        Rings += FString::Printf(TEXT(" ring %s %u %d"), *(*Partitions)[I].Name.ToString(), Its ? *Its : 0u, (*Partitions)[I].MainLayer ? (*Partitions)[I].MainLayer->LoadingRange : 0);
    }
    return FString::Printf(TEXT("cell %u range %d far %d other %d default %d navigation %d"), Cell ? *Cell : 0u,
        City.MainLayer ? City.MainLayer->LoadingRange : 0, Always, Other, World->GetWorldPartition()->GetDefaultHLODLayer() ? 1 : 0,
        World->GetWorldSettings()->IsNavigationSystemEnabled() ? 1 : 0) + Rings;
#else
    return FString();
#endif
}
