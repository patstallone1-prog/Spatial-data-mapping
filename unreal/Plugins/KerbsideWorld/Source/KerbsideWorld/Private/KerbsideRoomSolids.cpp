#include "KerbsideRoomSolids.h"

#include "KerbsideDoors.h"
#include "PhysicsEngine/BodySetup.h"

UKerbsideSolidsComponent::UKerbsideSolidsComponent(const FObjectInitializer& ObjectInitializer)
    : Super(ObjectInitializer)
{
    PrimaryComponentTick.bCanEverTick = false;
    Mobility = EComponentMobility::Static;
    SetCollisionEnabled(ECollisionEnabled::QueryOnly);
    SetCollisionObjectType(ECC_WorldStatic);
    SetCollisionResponseToAllChannels(ECR_Ignore);
    SetCollisionResponseToChannel(ECC_Pawn, ECR_Block);
    SetGenerateOverlapEvents(false);
    SetCanEverAffectNavigation(false);
    CanCharacterStepUpOn = ECB_No;
    CastShadow = false;
}

UBodySetup* UKerbsideSolidsComponent::GetBodySetup()
{
    if (!Body && Boxes.Num() >= 6)
    {
        Body = NewObject<UBodySetup>(this, NAME_None, RF_Transient);
        Body->CollisionTraceFlag = CTF_UseSimpleAsComplex;
        Body->bNeverNeedsCookedCollisionData = true;
        Body->AggGeom.BoxElems.Reserve(Boxes.Num() / 6);
        for (int32 I = 0; I + 5 < Boxes.Num(); I += 6)
        {
            FKBoxElem Box(Boxes[I + 3], Boxes[I + 4], Boxes[I + 5]);
            Box.Center = FVector(Boxes[I], Boxes[I + 1], Boxes[I + 2]);
            Box.Rotation = FRotator(0.f, Yaw, 0.f);
            Body->AggGeom.BoxElems.Add(Box);
        }
    }
    return Body;
}

FBoxSphereBounds UKerbsideSolidsComponent::CalcBounds(const FTransform& LocalToWorld) const
{
    FBox All(ForceInit);
    for (int32 I = 0; I + 5 < Boxes.Num(); I += 6)
    {
        const double Round = FMath::Sqrt(FMath::Square(Boxes[I + 3]) + FMath::Square(Boxes[I + 4])) * .5;
        All += FBox::BuildAABB(FVector(Boxes[I], Boxes[I + 1], Boxes[I + 2]), FVector(Round, Round, Boxes[I + 5] * .5));
    }
    return All.IsValid ? FBoxSphereBounds(All).TransformBy(LocalToWorld) : FBoxSphereBounds(LocalToWorld.GetLocation(), FVector::ZeroVector, 0.f);
}

AKerbsideRoomSolids::AKerbsideRoomSolids()
{
    RootComponent = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));
    RootComponent->SetMobility(EComponentMobility::Static);
    PrimaryActorTick.bCanEverTick = false;
}

int32 AKerbsideRoomSolids::AddBuilding(const TArray<float>& Boxes, float YawDegrees)
{
    if (Boxes.Num() < 6 || Boxes.Num() % 6) return 0;
    UKerbsideSolidsComponent* One = NewObject<UKerbsideSolidsComponent>(this, NAME_None, RF_Transactional);
    One->Boxes = Boxes;
    One->Yaw = YawDegrees;
    One->SetupAttachment(RootComponent);
    AddInstanceComponent(One);
    One->RegisterComponent();
    Buildings.Add(One);
    return Boxes.Num() / 6;
}

bool AKerbsideRoomSolids::JudgeDoor(AKerbsideDoors* Doors, FVector At, FName State, FVector Ramp, bool& bChanged)
{
    bChanged = false;
    if (!Doors) return false;
    FKerbsideDoor* Found = nullptr;
    double Near = 20.0;
    for (FKerbsideDoor& One : Doors->Doors)
    {
        const double Off = FVector::Dist(One.At, At);
        if (Off < Near) { Near = Off; Found = &One; }
    }
    if (!Found) return false;
    if (Found->State != State || !Found->Ramp.Equals(Ramp, 1.0))
    {
        Doors->Modify();
        Found->State = State;
        Found->Ramp = Ramp;
        bChanged = true;
    }
    return true;
}
