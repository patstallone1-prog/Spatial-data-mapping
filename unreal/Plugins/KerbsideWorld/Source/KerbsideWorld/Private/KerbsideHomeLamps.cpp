#include "KerbsideHomeLamps.h"

#include "Components/InstancedStaticMeshComponent.h"
#include "Components/PointLightComponent.h"
#include "Components/PostProcessComponent.h"
#include "EngineUtils.h"
#include "GameFramework/Character.h"
#include "GameFramework/PlayerController.h"
#include "Engine/StaticMesh.h"
#include "HAL/IConsoleManager.h"
#include "KerbsideCelestialSky.h"
#include "KerbsideHomes.h"
#include "KerbsideLiveCity.h"
#include "KerbsidePlay.h"
#include "KerbsideWorldActors.h"
#include "Materials/MaterialInstanceDynamic.h"

static TAutoConsoleVariable<float> LampCandela(TEXT("Kerbside.HomeLamps"), 55.f, TEXT("How bright a lamp in the new homes is, in candela; 0: none burns"));

static TAutoConsoleVariable<float> RoomBias(TEXT("Kerbside.HomeBias"), 1.15f, TEXT("How much brighter than middle gray the eye sets a room in a home, in stops"));
static TAutoConsoleVariable<float> RoomFloor(TEXT("Kerbside.HomeFloor"), 3.f, TEXT("The darkest light the eye sets itself to in a home (EV100); the street's own is 9 by day"));
static TAutoConsoleVariable<float> RoomWhite(TEXT("Kerbside.HomeWhite"), 9000.f, TEXT("What light is white in a home, in kelvin: more is warmer"));
static TAutoConsoleVariable<float> RoomWindows(TEXT("Kerbside.HomeWindows"), .7f, TEXT("How much of a window's glare is kept in a home: 1 all"));

static TAutoConsoleVariable<int32> RoomShadows(TEXT("Kerbside.HomeShadows"), 1, TEXT("Whether the lamps of the home you are in cast shadows: 0 no, and then they shine through walls"));
static TAutoConsoleVariable<int32> RoomShade(TEXT("Kerbside.HomeShade"), 1, TEXT("Whether the indirect light knows the walls of the home you are in: 0 no"));

TStatId UKerbsideHomeLamps::GetStatId() const { RETURN_QUICK_DECLARE_CYCLE_STAT(UKerbsideHomeLamps, STATGROUP_Tickables); }

bool UKerbsideHomeLamps::Lights(const UWorld* World, const FVector& Point)
{
    const UKerbsideHomes* Homes = UKerbsideHomes::In(World);
    return Homes && Homes->HomeAt(Point) != INDEX_NONE;
}

float UKerbsideHomeLamps::ShareLit(float Hour)
{
    // (hour, share): up at six, out by day, all home at nine, few after midnight.
    static const FVector2f At[] = {{0.f, .16f}, {2.f, .05f}, {5.f, .05f}, {7.f, .3f}, {9.f, .12f}, {16.f, .12f}, {18.f, .4f}, {20.f, .55f}, {22.f, .45f}, {24.f, .16f}};
    const float H = FMath::Fmod(FMath::Fmod(Hour, 24.f) + 24.f, 24.f);
    for (int32 I = 1; I < UE_ARRAY_COUNT(At); ++I)
        if (H <= At[I].X) return FMath::Lerp(At[I - 1].Y, At[I].Y, (H - At[I - 1].X) / (At[I].X - At[I - 1].X));
    return At[0].Y;
}

float UKerbsideHomeLamps::FromAfar(double Cm) { return static_cast<float>(1.0 - FMath::SmoothStep(FullCm, FarCm, Cm)); }

TArray<int32> UKerbsideHomeLamps::Burning(const TArray<FKerbsideHomeLamp>& Lamps, const FVector& Feet, int32 InHome, float Share, float Night)
{
    TArray<TPair<double, int32>> In;
    for (int32 I = 0; I < Lamps.Num(); ++I)
    {
        const FKerbsideHomeLamp& L = Lamps[I];
        const double Cm = FVector::Dist2D(L.At, Feet), Over = L.At.Z - Feet.Z;
        if (L.Home == InHome) { if (Over > 100.0 && Over < 400.0 && Cm < RoomsCm) In.Emplace(Cm, I); }
        else if (Night > .05f && L.Burns < Share && FVector::Dist(L.At, Feet) < FarCm) In.Emplace(FarCm + FVector::Dist(L.At, Feet), I);
    }
    In.Sort([](const TPair<double, int32>& A, const TPair<double, int32>& B) { return A.Key < B.Key; });
    TArray<int32> Out;
    int32 Own = 0;
    for (const TPair<double, int32>& One : In)
    {
        const bool bOwn = Lamps[One.Value].Home == InHome;
        if (Out.Num() >= Most || (bOwn && Own >= MostOwn)) continue;
        Own += bOwn; Out.Add(One.Value);
    }
    return Out;
}

AActor* UKerbsideHomeLamps::Keep()
{
    if (!Keeper.IsValid()) { AActor* A = GetWorld()->SpawnActor<AActor>(); USceneComponent* Root = NewObject<USceneComponent>(A); A->SetRootComponent(Root); Root->RegisterComponent(); Keeper = A; }
    return Keeper.Get();
}

// A camera's own measure makes every picture a middle gray: a white room came out as gray as the street (mean 105 of 255, where the
// page's rooms have 160), and blue, for most of its light by day is the sky's. Indoors the eye is set brighter and warmer.
void UKerbsideHomeLamps::Eye(float Dt, bool bIn, float Night)
{
    const float Next = FMath::FInterpConstantTo(Within, bIn ? 1.f : 0.f, Dt, 1.6f);
    if (!Room.IsValid())
    {
        if (!bIn) return;
        UPostProcessComponent* C = NewObject<UPostProcessComponent>(Keep());
        C->bUnbound = true; C->Priority = 20.f; C->BlendWeight = 0.f;
        C->SetupAttachment(Keeper->GetRootComponent()); C->RegisterComponent();
        Room = C;
    }
    Within = Next;
    FPostProcessSettings& Post = Room->Settings;
    Post.bOverride_AutoExposureBias = Post.bOverride_AutoExposureMinBrightness = Post.bOverride_WhiteTemp = Post.bOverride_LocalExposureHighlightContrastScale = true;
    Post.AutoExposureBias = RoomBias.GetValueOnGameThread(); Post.AutoExposureMinBrightness = RoomFloor.GetValueOnGameThread();
    Post.WhiteTemp = FMath::Lerp(RoomWhite.GetValueOnGameThread(), 6500.f, Night);  // (by its lamps a room is warm enough)
    Post.LocalExposureHighlightContrastScale = RoomWindows.GetValueOnGameThread();
    Room->BlendWeight = FMath::SmoothStep(0.f, 1.f, Within); Room->bEnabled = Within > 0.f;
}

// Lumen without ray tracing in hardware sees distance fields alone, and a home's own model has none: to the light there was no house,
// and the sky's blue (by dusk its purple) stood in every room. One cube, drawn by nobody, gives it the walls for next to nothing.
void UKerbsideHomeLamps::Shade(int32 Home)
{
    if (Home == Shaded) return;
    TArray<FTransform> Boxes[2];
    const UKerbsideHomes* Homes = UKerbsideHomes::In(GetWorld());
    if (Home != INDEX_NONE && (!Homes || !Homes->ShadesOf(Home, Boxes[0], Boxes[1]))) return;
    Shaded = Home;
    if (Shading.Num() == 0 || !Shading[0].IsValid())
    {
        if (Home == INDEX_NONE) return;
        Shading.Reset();
        UStaticMesh* Cube = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Cube.Cube"));
        UMaterialInterface* Paint = LoadObject<UMaterialInterface>(nullptr, TEXT("/Engine/BasicShapes/BasicShapeMaterial.BasicShapeMaterial"));
        for (const FLinearColor& Tone : { FLinearColor(.72f, .69f, .64f), FLinearColor(.33f, .24f, .16f) })
        {
            UInstancedStaticMeshComponent* C = NewObject<UInstancedStaticMeshComponent>(Keep());
            C->SetMobility(EComponentMobility::Movable); C->SetStaticMesh(Cube);
            UMaterialInstanceDynamic* Look = UMaterialInstanceDynamic::Create(Paint, C);
            Look->SetVectorParameterValue(TEXT("Color"), Tone); C->SetMaterial(0, Look);
            C->SetCollisionEnabled(ECollisionEnabled::NoCollision); C->SetCanEverAffectNavigation(false); C->SetCastShadow(false);
            C->SetHiddenInGame(true); C->SetAffectIndirectLightingWhileHidden(true); C->SetAffectDynamicIndirectLighting(true); C->SetAffectDistanceFieldLighting(true);
            C->SetupAttachment(Keeper->GetRootComponent()); C->RegisterComponent();
            Shading.Add(C);
        }
    }
    for (int32 I = 0; I < 2; ++I)
        if (UInstancedStaticMeshComponent* C = Shading.IsValidIndex(I) ? Shading[I].Get() : nullptr) { C->ClearInstances(); if (Boxes[I].Num()) C->AddInstances(Boxes[I], false, true, false); }
}

void UKerbsideHomeLamps::Tick(float Dt)
{
    const UKerbsideHomes* Homes = UKerbsideHomes::In(GetWorld());
    const APlayerController* Player = GetWorld()->GetFirstPlayerController();
    if (!Homes || !Player || !GetWorld()->IsGameWorld()) return;
    if ((Until -= Dt) <= 0.f)
    {
        Until = .3f;
        if (!Street.IsValid()) if (TActorIterator<AKerbsideStreetLights> It(GetWorld()); It) Street = *It;
        FVector Feet; FRotator Look;
        Player->GetPlayerViewPoint(Feet, Look);
        Feet.Z -= 165.0;
        if (const ACharacter* Walker = Cast<ACharacter>(Player->GetPawn())) Feet = Walker->GetActorLocation() - FVector(0.0, 0.0, Walker->GetSimpleCollisionHalfHeight());
        const float Sun = Street.IsValid() ? Street->SunElevationDegrees() : 45.f, Night = AKerbsideStreetLights::NightFor(Sun, -4.f, 4.f), Bright = FMath::Max(0.f, LampCandela.GetValueOnGameThread());
        // The city's clock, or the hour the sky is held at (pictures).
        float Hour = 20.f;
        if (const AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld()); Play && Play->City) Hour = Play->City->GameHour;
        if (!Sky.IsValid()) if (TActorIterator<AKerbsideCelestialSky> It(GetWorld()); It) Sky = *It;
        if (Sky.IsValid() && Sky->HeldHour >= 0.f) Hour = Sky->HeldHour;
        TArray<FKerbsideHomeLamp> Lamps;
        Homes->LampsRound(Feet, FarCm, Lamps);
        const int32 Here = Homes->HomeAt(Feet + FVector(0.0, 0.0, 60.0));
        bInside = Here != INDEX_NONE; NightNow = Night;
        double Cm = 0.0;
        const int32 Next = Here != INDEX_NONE ? Here : Homes->Nearest(Feet, Cm);
        if (RoomShade.GetValueOnGameThread() == 0 || Next == INDEX_NONE || Cm > UnshadeCm) Shade(INDEX_NONE);
        else if (Cm < ShadeCm) Shade(Next);
        const TArray<int32> Burn = Bright > 0.f ? Burning(Lamps, Feet, Here, ShareLit(Hour), Night) : TArray<int32>();
        for (FLight& L : All) L.Goal = 0.f;
        for (const int32 I : Burn)
        {
            const FKerbsideHomeLamp& Lamp = Lamps[I];
            FLight* One = All.FindByPredicate([&Lamp](const FLight& L) { return L.Home == Lamp.Home && L.Index == Lamp.Index; });
            if (!One) One = All.FindByPredicate([](const FLight& L) { return L.Goal <= 0.f && L.Now <= .5f; });
            if (!One && All.Num() < Most * 2)
            {
                UPointLightComponent* C = NewObject<UPointLightComponent>(Keep());
                C->SetMobility(EComponentMobility::Movable);
                C->SetIntensityUnits(ELightUnits::Candelas);
                C->SetLightColor(FLinearColor(1.f, .87f, .72f));
                C->SetSourceRadius(14.f); C->SetSoftSourceRadius(30.f);
                C->SetSpecularScale(.35f);
                C->SetCastShadows(false);
                C->SetIntensity(0.f);
                C->SetupAttachment(Keeper->GetRootComponent()); C->RegisterComponent();
                One = &All.AddDefaulted_GetRef(); One->Component = C;
            }
            if (!One || !One->Component.IsValid()) continue;
            if (One->Home != Lamp.Home || One->Index != Lamp.Index)
            {
                One->Home = Lamp.Home; One->Index = Lamp.Index; One->Now = 0.f;
                One->Component->SetWorldLocation(Lamp.At);
            }
            // (In the home you are in a lamp reaches through the open ways, and the walls stop it: without a shadow it lit a circle in the next
            // room and left the far end of its own dark. In the homes you pass it stays within its room, and costs no shadow.)
            const bool bOwn = Lamp.Home == Here;
            One->Component->SetAttenuationRadius(bOwn ? FMath::Clamp(Lamp.Reach * 2.f, 700.f, 1100.f) : Lamp.Reach);
            One->Component->SetCastShadows(bOwn && RoomShadows.GetValueOnGameThread() != 0);
            // (By day a lamp is seen beside the window, if at all: the eye is set for the light outside.)
            One->Goal = Bright * (Lamp.Home == Here ? FMath::Lerp(1.6f, 1.f, Night) : Night * FromAfar(FVector::Dist(Lamp.At, Feet)));
        }
    }
    Eye(Dt, bInside, NightNow);
    for (FLight& L : All)
        if (UPointLightComponent* C = L.Component.Get())
        {
            const float Next = FMath::FInterpTo(L.Now, L.Goal, Dt, 3.f);
            if (FMath::IsNearlyEqual(Next, L.Now, .01f) && C->IsVisible() == (Next > .5f)) { L.Now = Next; continue; }
            L.Now = Next;
            C->SetIntensity(Next);
            C->SetVisibility(Next > .5f);
        }
}
