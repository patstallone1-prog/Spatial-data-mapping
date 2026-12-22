#include "KerbsideShore.h"

#include "Components/InstancedStaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "UObject/ConstructorHelpers.h"

AKerbsideShore::AKerbsideShore()
{
    PrimaryActorTick.bCanEverTick = false;
    Walls = CreateDefaultSubobject<UInstancedStaticMeshComponent>(TEXT("Walls"));
    RootComponent = Walls;
    Walls->SetMobility(EComponentMobility::Static);
    Walls->SetCollisionProfileName(TEXT("BlockAll"));
    // Unreal's 1 m cube, scaled to each block.
    static ConstructorHelpers::FObjectFinder<UStaticMesh> Cube(TEXT("/Engine/BasicShapes/Cube.Cube"));
    if (Cube.Succeeded()) Walls->SetStaticMesh(Cube.Object);
}

int32 AKerbsideShore::AddWall(const TArray<FVector>& Points, float BottomZ, float Thickness)
{
    int32 Laid = 0;
    for (int32 i = 0; i + 1 < Points.Num(); ++i)
    {
        const FVector A = Points[i], B = Points[i + 1];
        FVector2D Along(B.X - A.X, B.Y - A.Y);
        const float Length = Along.Size();
        if (Length < 1.f) continue;
        Along /= Length;
        // The land is on the right of the way along, as water_outlines.mjs walks the shore (its
        // x east / z south are Unreal's X / Y): (along.y, -along.x).
        const FVector2D Land(Along.Y, -Along.X);
        const float Top = FMath::Max(A.Z, B.Z);
        const float Height = FMath::Max(Top - BottomZ, 20.f);
        // Each block a little longer than its stretch, so the joins at a bend close.
        const FVector Centre((A.X + B.X) * .5f + Land.X * Thickness * .5f, (A.Y + B.Y) * .5f + Land.Y * Thickness * .5f, BottomZ + Height * .5f);
        const FRotator Turn(0.f, FMath::RadiansToDegrees(FMath::Atan2(Along.Y, Along.X)), 0.f);
        Walls->AddInstance(FTransform(Turn, Centre, FVector((Length + Thickness * .6f) / 100.f, Thickness / 100.f, Height / 100.f)), /*bWorldSpace=*/true);
        ++Laid;
    }
    return Laid;
}

void AKerbsideShore::SetStone(UMaterialInterface* Material)
{
    if (Material) Walls->SetMaterial(0, Material);
}
