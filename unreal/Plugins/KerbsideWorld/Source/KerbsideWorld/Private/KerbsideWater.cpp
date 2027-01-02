#include "KerbsideWater.h"
#include "KerbsideLiveCity.h"
#include "KerbsideWorldActors.h"

#include "Components/CapsuleComponent.h"
#include "Engine/World.h"
#include "GameFramework/Character.h"
#include "GameFramework/PhysicsVolume.h"

TArray<TWeakObjectPtr<AKerbsideWaterLevels>> AKerbsideWaterLevels::Live;

AKerbsideWaterLevels::AKerbsideWaterLevels()
{
    PrimaryActorTick.bCanEverTick = false;
    RootComponent = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));
}

void AKerbsideWaterLevels::AddBody(const TArray<FVector2D>& Outline, float SurfaceZ, FName Kind)
{
    FKerbsideWaterBody& Body = Bodies.AddDefaulted_GetRef();
    Body.Outline = Outline;
    Body.SurfaceZ = SurfaceZ;
    Body.Kind = Kind;
    Body.Bounds = FBox2D(Outline);
}

void AKerbsideWaterLevels::Prepare()
{
    for (FKerbsideWaterBody& Body : Bodies)
        Body.Bounds = Body.Outline.Num() ? FBox2D(Body.Outline) : FBox2D(ForceInit);
}

void AKerbsideWaterLevels::BeginPlay()
{
    Super::BeginPlay();
    Prepare();
    Live.Add(this);
}

void AKerbsideWaterLevels::EndPlay(const EEndPlayReason::Type Reason)
{
    Live.RemoveAll([this](const TWeakObjectPtr<AKerbsideWaterLevels>& P) { return !P.IsValid() || P.Get() == this; });
    Super::EndPlay(Reason);
}

bool AKerbsideWaterLevels::Inside(const TArray<FVector2D>& Outline, const FVector2D& P)
{
    bool bIn = false;
    for (int32 I = 0, J = Outline.Num() - 1; I < Outline.Num(); J = I++)
    {
        const FVector2D& A = Outline[I];
        const FVector2D& B = Outline[J];
        if ((A.Y > P.Y) != (B.Y > P.Y) && P.X < (B.X - A.X) * (P.Y - A.Y) / (B.Y - A.Y) + A.X)
            bIn = !bIn;
    }
    return bIn;
}

float AKerbsideWaterLevels::Immersion(float SurfaceZ, float BottomZ, float TopZ)
{
    const float Height = FMath::Max(TopZ - BottomZ, 1.f);
    return FMath::Clamp((SurfaceZ - BottomZ) / Height, 0.f, 1.f);
}

bool AKerbsideWaterLevels::SurfaceAt(const UWorld* World, const FVector2D& Point, float& OutSurfaceZ)
{
    bool bFound = false;
    for (const TWeakObjectPtr<AKerbsideWaterLevels>& Levels : Live)
    {
        if (!Levels.IsValid() || Levels->GetWorld() != World)
            continue;
        for (const FKerbsideWaterBody& Body : Levels->Bodies)
        {
            if (!Body.Bounds.bIsValid || !Body.Bounds.IsInside(Point) || !Inside(Body.Outline, Point))
                continue;
            // A pond above the sea in the same place (a lagoon by the bay): the higher surface.
            OutSurfaceZ = bFound ? FMath::Max(OutSurfaceZ, Body.SurfaceZ) : Body.SurfaceZ;
            bFound = true;
        }
    }
    return bFound;
}

UKerbsideMovement::UKerbsideMovement()
{
    // (UE 5.8: CanEverSwim() reads the nav agent's bCanSwim; the old bCanEverSwim flag is gone.)
    NavAgentProps.bCanSwim = true;
    // A person swimming: about 1.5 m/s at most, floating with the head just out (buoyancy a
    // little over 1 holds the body about nine-tenths under), the water slowing every stroke.
    MaxSwimSpeed = 150.f;
    Buoyancy = 1.1f;
    BrakingDecelerationSwimming = 300.f;
}

float UKerbsideMovement::KerbsideImmersion() const
{
    const ACharacter* Owner = CharacterOwner;
    if (!Owner || !GetWorld())
        return 0.f;
    const FVector At = Owner->GetActorLocation();
    float Surface = 0.f;
    if (!AKerbsideWaterLevels::SurfaceAt(GetWorld(), FVector2D(At.X, At.Y), Surface))
        return 0.f;
    const float Half = Owner->GetCapsuleComponent()->GetScaledCapsuleHalfHeight();
    return AKerbsideWaterLevels::Immersion(Surface, At.Z - Half, At.Z + Half);
}

float UKerbsideMovement::ImmersionDepth() const
{
    return bInKerbsideWater ? KerbsideImmersion() : Super::ImmersionDepth();
}

bool UKerbsideMovement::IsGroundLedge(const UWorld* World, const AActor* Who, const FHitResult& Hit, const FVector& Way, double FeetZ)
{
    if (!World || !AKerbsideLiveCity::IsGround(Hit.GetActor())) return false;
    const FVector Past = Hit.ImpactPoint + Way.GetSafeNormal2D() * 8.0;
    FCollisionQueryParams Params(SCENE_QUERY_STAT(KerbsideGroundLedge), false, Who);
    FHitResult On;
    // (The first thing that stops a body there is the ground itself: no wall, no planter, no fence on its edge.)
    return World->LineTraceSingleByChannel(On, FVector(Past.X, Past.Y, FeetZ + GroundStepCm + 2.0), FVector(Past.X, Past.Y, FeetZ + 2.0), ECC_Pawn, Params)
        && !On.bStartPenetrating && On.ImpactNormal.Z > .7071 && On.ImpactPoint.Z - FeetZ <= GroundStepCm && AKerbsideLiveCity::IsGround(On.GetActor());
}

bool UKerbsideMovement::IsWalkable(const FHitResult& Hit) const
{
    return Super::IsWalkable(Hit) || (CharacterOwner && IsTreadEdge(GetWorld(), CharacterOwner, Hit));
}

bool UKerbsideMovement::IsTreadEdge(const UWorld* World, const AActor* Who, const FHitResult& Hit)
{
    if (!World || !Hit.IsValidBlockingHit() || Hit.ImpactPoint.Z > Hit.Location.Z - 40.0) return false;
    const FVector In = (Hit.ImpactPoint - Hit.Location).GetSafeNormal2D();
    if (In.IsNearlyZero()) return false;
    FCollisionQueryParams Params(SCENE_QUERY_STAT(KerbsideTreadEdge), false, Who);
    double Top = 0.0;
    // (Just past the edge, and deep enough to put a foot on: no rail, no skirting. A tread's board is up to three centimetres thick.)
    for (const double Past : { 1.5, 9.0 })
    {
        const FVector At = Hit.ImpactPoint + In * Past; FHitResult On;
        if (!World->LineTraceSingleByChannel(On, At + FVector(0, 0, 5), At - FVector(0, 0, 1.5), ECC_Pawn, Params) || On.bStartPenetrating || On.ImpactNormal.Z < .9) return false;
        if (Past > 2.0 && FMath::Abs(On.ImpactPoint.Z - Top) > 1.0) return false;
        Top = On.ImpactPoint.Z;
    }
    return true;
}

bool UKerbsideMovement::StepUp(const FVector& GravDir, const FVector& Delta, const FHitResult& Hit, FStepDownResult* OutStepDownResult)
{
    if (Super::StepUp(GravDir, Delta, Hit, OutStepDownResult)) return true;
    if (!CharacterOwner || !UpdatedComponent || !IsMovingOnGround()
        || !IsGroundLedge(GetWorld(), CharacterOwner, Hit, Delta, UpdatedComponent->GetComponentLocation().Z - CharacterOwner->GetCapsuleComponent()->GetScaledCapsuleHalfHeight())) return false;
    TGuardValue<float> Higher(MaxStepHeight, GroundStepCm);
    return Super::StepUp(GravDir, Delta, Hit, OutStepDownResult);
}

void UKerbsideMovement::TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction)
{
    if (UpdatedComponent && GetWorld() && GetWorld()->IsGameWorld())
    {
        const float Depth = KerbsideImmersion();
        if (!bInKerbsideWater && Depth >= SwimFromDepth)
        {
            if (!WaterVolume)
            {
                FActorSpawnParameters Spawn;
                Spawn.ObjectFlags |= RF_Transient;
                WaterVolume = GetWorld()->SpawnActor<APhysicsVolume>(APhysicsVolume::StaticClass(), FTransform::Identity, Spawn);
                if (WaterVolume)
                {
                    WaterVolume->bWaterVolume = true;
                    WaterVolume->FluidFriction = 0.3f;
                    WaterVolume->TerminalVelocity = 400.f;
                }
            }
            if (WaterVolume)
            {
                bInKerbsideWater = true;
                // The volume is the walker's own while it swims: nothing it overlaps replaces it.
                UpdatedComponent->SetShouldUpdatePhysicsVolume(false);
                UpdatedComponent->SetPhysicsVolume(WaterVolume, true);
            }
        }
        else if (bInKerbsideWater && Depth < LeaveAtDepth)
        {
            bInKerbsideWater = false;
            UpdatedComponent->SetShouldUpdatePhysicsVolume(true);
            UpdatedComponent->UpdatePhysicsVolume(true);
        }
    }
    Super::TickComponent(DeltaTime, TickType, ThisTickFunction);
    if (AKerbsideWalker* Walker = Cast<AKerbsideWalker>(CharacterOwner); Walker && GetWorld() && GetWorld()->IsGameWorld()) Walker->SetOnGround(DeltaTime);
}
