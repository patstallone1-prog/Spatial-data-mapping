// For the picture tour only: a crash set up and looked at as it happens (docs/220-cars.md, "As it happens").
//
//   Kerbside.Ram <model> <mph> [none | wall | <model>] [meters ahead] [turned, degrees]   you, in a car there and already going, at what stands ahead
//   Kerbside.RamReal <mph> [wall]                                                        the same with two of the city's own: a parked car near you, taken as a
//                                                                                         thief does, into another one where it stands, or a wall; each is used once
//   Kerbside.Ram off                                                                      out of it, on foot, all of it gone
//   Kerbside.BlowShots <folder> <name> [blows]                                            at each of so many blows from now on (one) time all but stands still,
//                                                                                         and pictures are taken 0, 50, 100, 200 and 400 ms after it
//   Kerbside.RamView <yaw> <pitch> <cm> | off                                             seen from there round the car's nose, and not as you see it
//
// The cars of Kerbside.Ram are examples: the helper does not know them, so what is seen on them is what Unreal works out by itself. Those of
// Kerbside.RamReal are in its books, and what comes of it is as well.
#include "CoreMinimal.h"

#if !UE_BUILD_SHIPPING
#include "Camera/CameraActor.h"
#include "Components/BoxComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Containers/Ticker.h"
#include "Engine/StaticMesh.h"
#include "Engine/StaticMeshActor.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/PlayerController.h"
#include "HAL/IConsoleManager.h"
#include "HAL/PlatformTime.h"
#include "KerbsideCarContact.h"
#include "KerbsideJson.h"
#include "KerbsideLiveCity.h"
#include "KerbsidePlay.h"
#include "KerbsideWorldActors.h"
#include "Kismet/GameplayStatics.h"
#include "Misc/Paths.h"
#include "UnrealClient.h"

namespace
{
constexpr double At[] = { 0.0, .05, .1, .2, .4 };
struct FRam
{
    TWeakObjectPtr<AKerbsideWalker> OnFoot; TWeakObjectPtr<AKerbsideCar> Car; TArray<TWeakObjectPtr<AActor>> Ahead; TWeakObjectPtr<ACameraActor> Eye;
    TSet<FString> Used; bool bReal = false;
    FVector View = FVector::ZeroVector; FString Folder, Name; int32 Blow = 0, Most = 1, Shot = UE_ARRAY_COUNT(At); double BlowAt = 0.0, Real = 0.0; FTSTicker::FDelegateHandle Ticks;
} Ram;

void Look(UWorld* World)
{
    APlayerController* PC = World->GetFirstPlayerController();
    AKerbsideCar* Car = Ram.Car.Get();
    if (!PC || !Car) return;
    if (Ram.View.Z <= 0.0) { if (Ram.Eye.IsValid()) { Ram.Eye->Destroy(); PC->SetViewTarget(Car); } return; }
    if (!Ram.Eye.IsValid())
    {
        FActorSpawnParameters Params; Params.ObjectFlags |= RF_Transient;
        Ram.Eye = World->SpawnActor<ACameraActor>(ACameraActor::StaticClass(), Car->GetActorTransform(), Params);
        if (!Ram.Eye.IsValid()) return;
        PC->SetViewTarget(Ram.Eye.Get());
    }
    const FVector To = Car->GetActorLocation() + Car->GetActorForwardVector() * 150.0;
    const FRotator Way(Ram.View.Y, Car->GetActorRotation().Yaw + Ram.View.X, 0.0);
    Ram.Eye->SetActorLocationAndRotation(To - Way.Vector() * Ram.View.Z, Way);
}

bool Tick(float, TWeakObjectPtr<UWorld> In)
{
    UWorld* World = In.Get();
    if (!World) { Ram.Ticks.Reset(); return false; }
    Look(World);
    if (Ram.Shot >= UE_ARRAY_COUNT(At)) return true;
    if (World->GetTimeSeconds() - Ram.BlowAt >= At[Ram.Shot] - .002)
    {
        FScreenshotRequest::RequestScreenshot(FPaths::Combine(Ram.Folder, FString::Printf(TEXT("%s-blow%d-%03d.png"), *Ram.Name, Ram.Blow, FMath::RoundToInt32(At[Ram.Shot] * 1000.0))), false, false);
        ++Ram.Shot;
    }
    // (However slow a picture is to take: twenty seconds, and time goes on.)
    if (Ram.Shot >= UE_ARRAY_COUNT(At) || FPlatformTime::Seconds() - Ram.Real > 20.0) { Ram.Shot = UE_ARRAY_COUNT(At); UGameplayStatics::SetGlobalTimeDilation(World, 1.f); }
    return true;
}

void Off(UWorld* World)
{
    AKerbsideCar::OnBlow = nullptr; Ram.Folder.Reset(); Ram.Shot = UE_ARRAY_COUNT(At); Ram.View = FVector::ZeroVector;
    UGameplayStatics::SetGlobalTimeDilation(World, 1.f);
    if (Ram.Ticks.IsValid()) { FTSTicker::RemoveTicker(Ram.Ticks); Ram.Ticks.Reset(); }
    APlayerController* PC = World->GetFirstPlayerController();
    if (PC && Ram.OnFoot.IsValid() && Ram.Car.IsValid()) { PC->Possess(Ram.OnFoot.Get()); Ram.OnFoot->Away(false); }
    if (Ram.bReal) for (const TActorIterator<AKerbsideLiveCity> City(World); City; ) { City->Ask(TEXT("{\"act\":\"out\"}"), [](const TSharedPtr<FJsonObject>&) {}); break; }
    Ram.bReal = false;
    if (Ram.Eye.IsValid()) Ram.Eye->Destroy();
    if (Ram.Car.IsValid()) Ram.Car->Destroy();
    for (const TWeakObjectPtr<AActor>& A : Ram.Ahead) if (A.IsValid()) A->Destroy();
    Ram.Ahead.Reset();
}

AKerbsideCar* Stand(UWorld* World, AKerbsideLiveCity* City, const FString& Model, const FLinearColor& Paint, const FVector& Where, float Yaw, const TCHAR* Which)
{
    AKerbsideLiveCity::FTaken Of;
    if (!City->ExampleOf(FName(*Model), Paint, Of)) return nullptr;
    FActorSpawnParameters Params; Params.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AlwaysSpawn; Params.ObjectFlags |= RF_Transient;
    float Z = static_cast<float>(Where.Z); AKerbsideLiveCity::FindGround(World, Where + FVector(0.0, 0.0, 300.0), 1500.f, Z);
    AKerbsideCar* Car = World->SpawnActor<AKerbsideCar>(AKerbsideCar::StaticClass(), FTransform(FRotator(0.f, Yaw, 0.f), FVector(Where.X, Where.Y, Z + 100.0)), Params);
    if (Car) { Of.Id += Which; Car->Id = Of.Id; Car->Wear(Of, City->PlayMaterial.LoadSynchronous()); }
    return Car;
}

void Wall(UWorld* World, const FVector& Where, float Yaw)
{
    FActorSpawnParameters Params; Params.ObjectFlags |= RF_Transient; Params.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AlwaysSpawn;
    AStaticMeshActor* Made = World->SpawnActor<AStaticMeshActor>(AStaticMeshActor::StaticClass(), FTransform(FRotator(0.f, Yaw, 0.f), Where), Params);
    if (!Made) return;
    Made->SetMobility(EComponentMobility::Movable);
    UStaticMeshComponent* Block = Made->GetStaticMeshComponent();
    Block->SetStaticMesh(LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Cube.Cube"))); Block->SetCollisionProfileName(TEXT("BlockAll"));
    Made->SetActorScale3D(FVector(.4, 6.0, 3.0)); Ram.Ahead.Add(Made);
}

void Start(const TArray<FString>& Args, UWorld* World)
{
    APlayerController* PC = World ? World->GetFirstPlayerController() : nullptr;
    if (!PC || !Args.Num()) return;
    Off(World);
    AKerbsidePlay* Play = AKerbsidePlay::In(World); AKerbsideLiveCity* City = Play ? Play->City.Get() : nullptr;
    AKerbsideWalker* Walker = Cast<AKerbsideWalker>(PC->GetPawn());
    if (Args.Num() < 2 || !City || !Walker) return;
    const float Yaw = static_cast<float>(Walker->GetActorRotation().Yaw); const FVector Here = Walker->GetActorLocation(), Way = FRotator(0.f, Yaw, 0.f).Vector();
    AKerbsideCar* Car = Stand(World, City, Args[0], FLinearColor(.03f, .09f, .28f), Here, Yaw, TEXT(":ram"));
    if (!Car) { UE_LOG(LogTemp, Warning, TEXT("Kerbside ram: no such car, %s"), *Args[0]); return; }
    Ram.OnFoot = Walker; Ram.Car = Car;
    const FString What = Args.Num() > 2 ? Args[2] : TEXT("none"); const double M = Args.Num() > 3 ? FCString::Atod(*Args[3]) : 20.0; const float Turned = Args.Num() > 4 ? FCString::Atof(*Args[4]) : 0.f;
    if (What == TEXT("wall")) Wall(World, Here + Way * M * 100.0, Yaw + Turned);
    else if (What != TEXT("none")) Ram.Ahead.Add(Stand(World, City, What, FLinearColor(.45f, .36f, .22f), Here + Way * M * 100.0, Yaw + Turned, TEXT(":stood")));
    Walker->Away(true); PC->Possess(Car);
    FKerbsideBody2D Goes = Car->Lies(); Goes.Velocity = Goes.Ahead * FCString::Atod(*Args[1]) * 44.704; Goes.Spin = 0.0; Car->Struck(Goes);
    Ram.Ticks = FTSTicker::GetCoreTicker().AddTicker(FTickerDelegate::CreateStatic(&Tick, TWeakObjectPtr<UWorld>(World)));
}

/** A parked car of the city's near a place, that has not been in one of these yet. (A street may go up or down from there. The
 *  further out, the more ways are looked: twelve only stepped over most of the cars 30 m away.) */
bool Parked(AKerbsideLiveCity* City, const FVector& Near, AKerbsideLiveCity::FTaken& Out)
{
    for (float Away = 0.f; Away <= 7000.f; Away += 400.f) for (int32 Side = 0, Sides = FMath::Max(1, FMath::CeilToInt(Away / 90.f)); Side < Sides; ++Side) for (const float Up : { 0.f, 300.f, -300.f })
    {
        AKerbsideLiveCity::FTaken One;
        if (!City->NearestVehicle(Near + FRotator(0.f, Side * 360.f / Sides, 0.f).Vector() * Away + FVector(0.0, 0.0, Up), 400.f, One) || One.bBus || Ram.Used.Contains(One.Id)) continue;
        Out = One; Ram.Used.Add(One.Id); return true;
    }
    return false;
}

void Real(const TArray<FString>& Args, UWorld* World)
{
    APlayerController* PC = World ? World->GetFirstPlayerController() : nullptr;
    if (!PC || !Args.Num()) return;
    Off(World);
    AKerbsidePlay* Play = AKerbsidePlay::In(World); AKerbsideLiveCity* City = Play ? Play->City.Get() : nullptr;
    AKerbsideWalker* Walker = Cast<AKerbsideWalker>(PC->GetPawn());
    AKerbsideLiveCity::FTaken Mine, Theirs;
    const bool bWall = Args.Num() > 1 && Args[1] == TEXT("wall");
    if (!City || !Walker || !Parked(City, Walker->GetActorLocation(), Mine) || (!bWall && !Parked(City, Walker->GetActorLocation(), Theirs))) { UE_LOG(LogTemp, Warning, TEXT("Kerbside ram: no two parked cars near")); return; }
    // (From the road, at its side: whoever is parked behind it is not in the way. They stand with the curb at their right.)
    const FRotator Lies(0.f, bWall ? Walker->GetActorRotation().Yaw : Theirs.Yaw, 0.f); FVector From = Walker->GetActorLocation(), To = From + Lies.Vector() * 1200.0;
    if (!bWall) { To = Theirs.At; From = To - Lies.Vector() * 900.0 - FRotationMatrix(Lies).GetUnitAxis(EAxis::Y) * 650.0; }
    else Wall(World, To, static_cast<float>(Lies.Yaw));
    FActorSpawnParameters Params; Params.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AlwaysSpawn; Params.ObjectFlags |= RF_Transient;
    float Z = static_cast<float>(From.Z); AKerbsideLiveCity::FindGround(World, From + FVector(0.0, 0.0, 300.0), 1500.f, Z);
    AKerbsideCar* Car = World->SpawnActor<AKerbsideCar>(AKerbsideCar::StaticClass(), FTransform(FRotator(0.f, (To - From).GetSafeNormal2D().Rotation().Yaw, 0.f), FVector(From.X, From.Y, Z + 100.0)), Params);
    if (!Car) return;
    Car->Id = Mine.Id; Car->Wear(Mine, City->PlayMaterial.LoadSynchronous()); City->Take(Mine.Id);
    Ram.OnFoot = Walker; Ram.Car = Car; Ram.bReal = true;
    Walker->Away(true); PC->Possess(Car);
    City->Ask(FString::Printf(TEXT("{\"act\":\"car\",\"id\":%s}"), *KerbsideJson::Quoted(Mine.Id)), [](const TSharedPtr<FJsonObject>&) {});
    UE_LOG(LogTemp, Display, TEXT("Kerbside ram: %s (%s) into %s (%s)"), *Mine.Id, *Mine.Plate, bWall ? TEXT("wall") : *Theirs.Id, *Theirs.Plate);
    FKerbsideBody2D Goes = Car->Lies(); Goes.Velocity = Goes.Ahead * FCString::Atod(*Args[0]) * 44.704; Goes.Spin = 0.0; Car->Struck(Goes);
    Ram.Ticks = FTSTicker::GetCoreTicker().AddTicker(FTickerDelegate::CreateStatic(&Tick, TWeakObjectPtr<UWorld>(World)));
}

void Shots(const TArray<FString>& Args, UWorld* World)
{
    if (!World || Args.Num() < 2) return;
    Ram.Folder = Args[0]; Ram.Name = Args[1]; Ram.Blow = 0; Ram.Most = Args.Num() > 2 ? FMath::Clamp(FCString::Atoi(*Args[2]), 1, 4) : 1;
    AKerbsideCar::OnBlow = [](AKerbsideCar* Car)
    {
        if (Car != Ram.Car.Get() || Ram.Blow >= Ram.Most || Ram.Shot < UE_ARRAY_COUNT(At)) return;
        ++Ram.Blow; Ram.Shot = 0; Ram.BlowAt = Car->GetWorld()->GetTimeSeconds(); Ram.Real = FPlatformTime::Seconds();
        UGameplayStatics::SetGlobalTimeDilation(Car->GetWorld(), .05f);
    };
}

FAutoConsoleCommandWithWorldAndArgs RamCommand(TEXT("Kerbside.Ram"), TEXT("a crash set up (pictures only)"), FConsoleCommandWithWorldAndArgsDelegate::CreateStatic(&Start));
FAutoConsoleCommandWithWorldAndArgs RealCommand(TEXT("Kerbside.RamReal"), TEXT("a crash of two of the city's cars (pictures only)"), FConsoleCommandWithWorldAndArgsDelegate::CreateStatic(&Real));
FAutoConsoleCommandWithWorldAndArgs ShotsCommand(TEXT("Kerbside.BlowShots"), TEXT("pictures 0 to 400 ms after a blow (pictures only)"), FConsoleCommandWithWorldAndArgsDelegate::CreateStatic(&Shots));
FAutoConsoleCommandWithWorldAndArgs ViewCommand(TEXT("Kerbside.RamView"), TEXT("the crash seen from there (pictures only)"), FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld*)
{
    Ram.View = Args.Num() < 3 ? FVector::ZeroVector : FVector(FCString::Atod(*Args[0]), FCString::Atod(*Args[1]), FCString::Atod(*Args[2]));
}));
}
#endif
