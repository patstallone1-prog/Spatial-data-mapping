#include "KerbsideCrowdActors.h"
#include "Modules/ModuleManager.h"
#include "SmartObjectComponent.h"
#include "SmartObjectDefinition.h"
#include "ZoneGraphSettings.h"
#include "ZoneGraphTypes.h"
#include "ZoneShapeComponent.h"

IMPLEMENT_MODULE(FDefaultModuleImpl, KerbsideCrowd)

namespace
{
    // Tag bits the profiles carry; their names are set in the project's ZoneGraph settings.
    constexpr uint8 PedestrianBit = 1, VehicleBit = 2, CycleBit = 3;

    FZoneLaneProfile MakeProfile(const FKerbsideLane& Lane)
    {
        FZoneLaneProfile Profile;
        Profile.Name = AKerbsideLaneNetwork::ProfileName(Lane);
        // A stable id per name, so re-importing finds the same profile.
        Profile.ID = FGuid(GetTypeHash(Profile.Name.ToString()), 0x4b657262, 0x73696465, 1);
        const uint8 Bit = Lane.Use == "vehicle" ? VehicleBit : Lane.Use == "cycle" ? CycleBit : PedestrianBit;
        const int32 Count = Lane.Use == "vehicle" ? FMath::Clamp(Lane.Lanes, 1, 8) : 1;
        const float Width = Lane.WidthCm / Count;
        for (int32 i = 0; i < Count; ++i)
        {
            FZoneLaneDesc Desc;
            Desc.Width = Width;
            Desc.Tags = FZoneGraphTagMask(FZoneGraphTag(Bit));
            // Two-way streets: the left half runs back (as right-hand traffic does); walks run both ways.
            Desc.Direction = Lane.Use != "vehicle" ? EZoneLaneDirection::None
                : (Lane.bOneWay || i >= Count / 2) ? EZoneLaneDirection::Forward : EZoneLaneDirection::Backward;
            Profile.Lanes.Add(Desc);
        }
        return Profile;
    }

    FZoneLaneProfileRef EnsureProfile(const FKerbsideLane& Lane)
    {
        const FZoneLaneProfile Profile = MakeProfile(Lane);
#if WITH_EDITOR
        UZoneGraphSettings* Settings = GetMutableDefault<UZoneGraphSettings>();
        TArray<FZoneLaneProfile>& Profiles = Settings->GetMutableLaneProfiles();
        if (!Profiles.ContainsByPredicate([&](const FZoneLaneProfile& P) { return P.ID == Profile.ID; }))
        {
            Profiles.Add(Profile);
            Settings->TryUpdateDefaultConfigFile();
        }
#endif
        return FZoneLaneProfileRef(Profile);
    }
}

AKerbsideLaneNetwork::AKerbsideLaneNetwork()
{
    RootComponent = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));
    RootComponent->SetMobility(EComponentMobility::Static);
    PrimaryActorTick.bCanEverTick = false;
}

FName AKerbsideLaneNetwork::ProfileName(const FKerbsideLane& Lane)
{
    if (Lane.Use == "vehicle")
        return FName(*FString::Printf(TEXT("Kerbside%s%d"), Lane.bOneWay ? TEXT("OneWay") : TEXT("Vehicle"), FMath::Clamp(Lane.Lanes, 1, 8)));
    return Lane.Use == "cycle" ? FName("KerbsideCycle") : FName("KerbsidePedestrian");
}

int32 AKerbsideLaneNetwork::BuildLanes(const TArray<FKerbsideLane>& Lanes)
{
    for (UZoneShapeComponent* Old : Shapes) if (Old) Old->DestroyComponent();
    Shapes.Reset();
    for (const FKerbsideLane& Lane : Lanes)
    {
        if (Lane.Points.Num() < 2) continue;
        UZoneShapeComponent* Shape = NewObject<UZoneShapeComponent>(this, NAME_None, RF_Transactional);
        Shape->SetupAttachment(RootComponent);
        Shape->SetShapeType(FZoneShapeType::Spline);
        Shape->SetCommonLaneProfile(EnsureProfile(Lane));
        TArray<FZoneShapePoint>& Points = Shape->GetMutablePoints();
        Points.Reset();
        for (const FVector& At : Lane.Points)
        {
            FZoneShapePoint Point(At - GetActorLocation());
            Point.Type = FZoneShapePointType::AutoBezier;
            Points.Add(Point);
        }
        Shape->UpdateShape();
        AddInstanceComponent(Shape);
        Shape->RegisterComponent();
        Shapes.Add(Shape);
    }
    return Shapes.Num();
}

AKerbsideSpots::AKerbsideSpots()
{
    RootComponent = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));
    RootComponent->SetMobility(EComponentMobility::Static);
    PrimaryActorTick.bCanEverTick = false;
}

int32 AKerbsideSpots::PlaceSpots(const TArray<FTransform>& At, USmartObjectDefinition* Definition)
{
    if (!Definition) return 0;
    for (const FTransform& Where : At)
    {
        USmartObjectComponent* Spot = NewObject<USmartObjectComponent>(this, NAME_None, RF_Transactional);
        Spot->SetupAttachment(RootComponent);
        Spot->SetWorldTransform(Where);
        Spot->SetDefinition(Definition);
        AddInstanceComponent(Spot);
        Spot->RegisterComponent();
        Spots.Add(Spot);
    }
    return Spots.Num();
}
