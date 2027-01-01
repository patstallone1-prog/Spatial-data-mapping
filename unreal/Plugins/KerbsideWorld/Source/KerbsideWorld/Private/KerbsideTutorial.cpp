#include "KerbsideTutorial.h"

#include "Components/BoxComponent.h"
#include "Components/CapsuleComponent.h"
#include "Components/InstancedStaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "GameFramework/Pawn.h"
#include "GameFramework/PlayerController.h"
#include "HAL/IConsoleManager.h"
#include "KerbsideChoices.h"
#include "KerbsideHomeEditor.h"
#include "KerbsideJson.h"
#include "KerbsidePen.h"
#include "KerbsidePlay.h"
#include "KerbsideWorldActors.h"
#include "Misc/PackageName.h"

namespace
{
    constexpr float OverGround = 1.6f;      // (cm: over the walk's own roughness)
    constexpr float DashLong = 34.f, DashWide = 15.f;

    FAutoConsoleCommandWithWorldAndArgs TutorialCommand(
        TEXT("Kerbside.Tutorial"),
        TEXT("Kerbside.Tutorial [go|sit|told|offer|done]: the first minutes of a new player again, from that part of them (go)."),
        FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
        {
            if (UKerbsideTutorial* First = UKerbsideTutorial::In(World)) First->Again(Args.Num() ? Args[0] : FString(TEXT("go")));
        }));

    /** The ground under a place, no more than a step over or under ``Near``: a stair is followed, a roof or a room under it is not taken. */
    bool GroundBy(const UWorld* World, const FVector2D& At, double Near, double Over, double Under, float& OutZ, FVector* OutNormal = nullptr)
    {
        FHitResult Hit;
        FCollisionQueryParams Params(SCENE_QUERY_STAT(KerbsideTutorial), false);
        if (const APlayerController* PC = World->GetFirstPlayerController()) Params.AddIgnoredActor(PC->GetPawn());
        if (!World->LineTraceSingleByChannel(Hit, FVector(At, Near + Over), FVector(At, Near - Under), ECC_Visibility, Params)) return false;
        if (Hit.bStartPenetrating || Hit.ImpactNormal.Z < .5f) return false;
        OutZ = static_cast<float>(Hit.ImpactPoint.Z);
        if (OutNormal) *OutNormal = Hit.ImpactNormal;
        return true;
    }
}

UKerbsideTutorial* UKerbsideTutorial::In(const UWorld* World) { return World ? World->GetSubsystem<UKerbsideTutorial>() : nullptr; }
TStatId UKerbsideTutorial::GetStatId() const { RETURN_QUICK_DECLARE_CYCLE_STAT(UKerbsideTutorial, STATGROUP_Tickables); }
void UKerbsideTutorial::Deinitialize() { Line = nullptr; Planks.Reset(); Super::Deinitialize(); }

TArray<FVector2D> UKerbsideTutorial::Along(const TArray<FVector2D>& Way, double Step)
{
    TArray<FVector2D> Out;
    for (int32 I = 0; I + 1 < Way.Num(); ++I)
    {
        const double Long = FVector2D::Distance(Way[I], Way[I + 1]);
        const int32 N = FMath::Max(1, FMath::RoundToInt32(Long / FMath::Max(Step, 1.0)));
        for (int32 K = I ? 1 : 0; K <= N; ++K) Out.Add(FMath::Lerp(Way[I], Way[I + 1], static_cast<double>(K) / N));
    }
    return Out;
}

int32 UKerbsideTutorial::Ahead(const TArray<FVector2D>& Points, const FVector2D& At)
{
    int32 Best = 0;
    double Near = TNumericLimits<double>::Max();
    for (int32 I = 0; I < Points.Num(); ++I) if (const double D = FVector2D::DistSquared(Points[I], At); D < Near) { Near = D; Best = I; }
    return Near < FMath::Square(250.0) ? FMath::Min(Best + 2, Points.Num()) : Best;
}

void UKerbsideTutorial::Again(const FString& Stage)
{
    AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    if (!Play) return;
    TakePlanks(true); Way.Reset(); Points.Reset(); Heights.Reset();
    Play->Act(TEXT("tutorial"), FString::Printf(TEXT("\"stage\":%s"), *KerbsideJson::Quoted(Stage)));
    bPutMe = Stage == TEXT("go");
    if (!bPutMe && Stage != TEXT("done")) if (UKerbsideHomeEditor* Home = UKerbsideHomeEditor::In(GetWorld())) Home->StandInside();
}

void UKerbsideTutorial::Read(const TSharedPtr<FJsonObject>& Told)
{
    using namespace KerbsideJson;
    TArray<FVector2D> Now;
    for (const TSharedPtr<FJsonValue>& V : *Arr(Told, TEXT("line")))
        if (V.IsValid() && V->Type == EJson::Array && V->AsArray().Num() == 2) Now.Emplace(V->AsArray()[0]->AsNumber(), V->AsArray()[1]->AsNumber());
    bool bSame = Now.Num() == Way.Num();
    for (int32 I = 0; bSame && I < Now.Num(); ++I) bSame = Now[I].Equals(Way[I], 1.0);
    if (!bSame) { Way = MoveTemp(Now); Points = Along(Way, StepCm); Heights.Init(UE_BIG_NUMBER, Points.Num()); Laid = -1; }
    Hint = Str(Told, TEXT("hint"));
    if (const TArray<TSharedPtr<FJsonValue>>& From = *Arr(Told, TEXT("start")); bPutMe && From.Num() == 3 && Str(Told, TEXT("stage")) == TEXT("go"))
    {
        bPutMe = false;
        const APlayerController* PC = GetWorld()->GetFirstPlayerController();
        if (AKerbsideWalker* Me = PC ? Cast<AKerbsideWalker>(PC->GetPawn()) : nullptr) Me->StandAt(FVector2D(From[0]->AsNumber(), From[1]->AsNumber()), static_cast<float>(From[2]->AsNumber()), true);
    }
    const TSharedPtr<FJsonObject> Wood = Obj(Told, TEXT("planks"));
    bPlanks = Wood.IsValid();
    if (bPlanks) { PlanksAt = FVector2D(Num(Wood, TEXT("x")), Num(Wood, TEXT("y"))); PlanksYaw = Float(Wood, TEXT("yaw")); }
    bHeard |= Told.IsValid();
}

AActor* UKerbsideTutorial::Holder()
{
    if (!Keeper.IsValid())
    {
        FActorSpawnParameters Params; Params.ObjectFlags |= RF_Transient;
        AActor* A = GetWorld()->SpawnActor<AActor>(AActor::StaticClass(), FTransform::Identity, Params);
        if (!A) return nullptr;
        USceneComponent* Root = NewObject<USceneComponent>(A, TEXT("Root"));
        A->SetRootComponent(Root); Root->RegisterComponent();
        Keeper = A;
    }
    return Keeper.Get();
}

bool UKerbsideTutorial::LayLine(const FVector& Feet)
{
    if (Points.Num() < 2) { if (Line) Line->SetVisibility(false); return false; }
    AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    if (!Line)
    {
        AActor* A = Holder();
        UStaticMesh* Flat = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Plane.Plane"));
        if (!A || !Flat || !Play || !Play->BoxMaterial) return false;
        Line = NewObject<UInstancedStaticMeshComponent>(A);
        Line->SetMobility(EComponentMobility::Movable); Line->SetupAttachment(A->GetRootComponent());
        Line->SetStaticMesh(Flat); Line->SetMaterial(0, Play->BoxMaterial);
        Line->SetCollisionEnabled(ECollisionEnabled::NoCollision); Line->SetCastShadow(false); Line->SetReceivesDecals(false);
        // (The gold of the arrow at a job, and lit a little of its own, so that it is seen at night.)
        Line->SetCustomPrimitiveDataVector3(0, FVector(1.0, .58, .06)); Line->SetCustomPrimitiveDataFloat(3, .5f);
        Line->RegisterComponent();
    }
    // The ground under each point, from where one stands outwards: from the one before it, a step up or down.
    const int32 From = Ahead(Points, FVector2D(Feet));
    bool bNew = false;
    double Near = Feet.Z;
    for (int32 I = FMath::Max(0, From - 2); I < Points.Num(); ++I)
    {
        if (Heights[I] < UE_BIG_NUMBER) { Near = Heights[I]; continue; }
        float Z = 0.f;
        if (!GroundBy(GetWorld(), Points[I], Near, 75.0, 160.0, Z)) continue;
        Heights[I] = Z; Near = Z; bNew = true;
    }
    if (!bNew && Laid == From) return true;
    Laid = From;
    TArray<FTransform> At;
    for (int32 I = From; I + 1 < Points.Num(); I += 2)
    {
        if (Heights[I] >= UE_BIG_NUMBER || Heights[I + 1] >= UE_BIG_NUMBER) continue;
        // (A dash over the edge of a step would hang in the air: that one lies on the tread it begins on.)
        const float Rise = Heights[I + 1] - Heights[I];
        const FVector2D Dir = (Points[I + 1] - Points[I]).GetSafeNormal();
        const bool bStep = FMath::Abs(Rise) > 7.f;
        const FVector Along3 = FVector(Dir, bStep ? 0.0 : Rise / FVector2D::Distance(Points[I], Points[I + 1])).GetSafeNormal();
        const float Long = bStep ? DashLong * .5f : DashLong;
        const FVector Mid = FVector(Points[I], Heights[I]) + Along3 * (bStep ? 0.0 : StepCm * .5) + FVector(0.0, 0.0, OverGround);
        At.Emplace(FRotationMatrix::MakeFromXY(Along3, FVector(-Dir.Y, Dir.X, 0.0)).ToQuat(), Mid, FVector(Long / 100.f, DashWide / 100.f, 1.f));
    }
    Line->ClearInstances();
    if (At.Num()) Line->AddInstances(At, false, true);
    Line->SetVisibility(At.Num() > 0);
    return true;
}

void UKerbsideTutorial::PutPlanks(const FVector& Feet)
{
    if (bPlanksPut || FVector2D::Distance(PlanksAt, FVector2D(Feet)) > 4000.0) return;
    float Z = 0.f;
    FVector Up = FVector::UpVector;
    if (!GroundBy(GetWorld(), PlanksAt, Feet.Z, 250.0, 400.0, Z, &Up)) return;
    AActor* A = Holder();
    if (!A) return;
    TArray<UStaticMesh*> Boards;
    for (int32 I = 0; I < 4; ++I)
    {
        const FString Name = FString::Printf(TEXT("SM_plank_%d"), I), Package = TEXT("/Game/KerbsideRuntime/Crime/") + Name;
        if (UStaticMesh* Board = FPackageName::DoesPackageExist(Package) ? LoadObject<UStaticMesh>(nullptr, *(Package + TEXT(".") + Name)) : nullptr) Boards.Add(Board);
    }
    bPlanksPut = true;
    if (!Boards.Num()) { UE_LOG(LogTemp, Warning, TEXT("Kerbside tutorial: no planks in the game, the way is clear")); return; }
    // Across the way, as they were left by whoever tore them out: three and four to a layer, no two quite level or square,
    // and a couple slid off the heap.
    const FQuat Ground = FQuat::FindBetweenNormals(FVector::UpVector, Up) * FRotator(0.f, PlanksYaw + 90.f, 0.f).Quaternion();
    const FTransform Place(Ground, FVector(PlanksAt, Z));
    FRandomStream Pick(20270101);
    double High = 0.0, WideAll = 0.0;
    const auto Lay = [&](const FVector& At, float Turn, float Tip, float Roll, float Long)
    {
        UStaticMesh* Board = Boards[Pick.RandHelper(Boards.Num())];
        const FBoxSphereBounds B = Board->GetBounds();
        const FVector Size = B.BoxExtent * 2.0;
        const bool bCross = Size.Y > Size.X;
        const double By = Long / FMath::Max(1.0, FMath::Max(Size.X, Size.Y));
        const FVector Scale = bCross ? FVector(1.0, By, 1.0) : FVector(By, 1.0, 1.0);
        UStaticMeshComponent* C = NewObject<UStaticMeshComponent>(A);
        C->SetMobility(EComponentMobility::Movable); C->SetupAttachment(A->GetRootComponent());
        C->SetStaticMesh(Board); C->SetCollisionEnabled(ECollisionEnabled::NoCollision);
        C->RegisterComponent();
        const FRotator Way3(Tip, Turn + (bCross ? -90.f : 0.f), Roll);
        const FVector Own = Way3.RotateVector(B.Origin * Scale);
        C->SetWorldTransform(FTransform(Way3, At - Own, Scale) * Place);
        Planks.Add(C);
    };
    const FVector Some = Boards[0]->GetBounds().BoxExtent * 2.0;
    const double Thick = FMath::Clamp(Some.Z, 1.5, 6.0), Broad = FMath::Clamp(FMath::Min(Some.X, Some.Y), 8.0, 24.0);
    const int32 Layers = FMath::Clamp(FMath::RoundToInt32(24.0 / Thick), 3, 8);
    for (int32 L = 0; L < Layers; ++L)
    {
        const int32 N = L == Layers - 1 ? 2 : L % 2 ? 3 : 4;
        for (int32 I = 0; I < N; ++I)
            Lay(FVector(Pick.FRandRange(-9.f, 9.f), (I - (N - 1) * .5) * (Broad + 1.2) + Pick.FRandRange(-1.5f, 1.5f), Thick * (L + .5) + .3), Pick.FRandRange(-5.f, 5.f), Pick.FRandRange(-.7f, .7f), Pick.FRandRange(-.8f, .8f), Pick.FRandRange(120.f, 155.f));
        WideAll = FMath::Max(WideAll, N * (Broad + 1.2)); High = Thick * (L + 1);
    }
    Lay(FVector(22.0, WideAll * .5 + 9.0, High * .42), 14.f, 2.f, 38.f, 118.f);
    Lay(FVector(-15.0, -WideAll * .5 - 15.0, Thick * .6), -23.f, 0.f, 0.f, 92.f);
    UE_LOG(LogTemp, Display, TEXT("Kerbside tutorial: planks %.0f cm high, %.0f deep"), High, WideAll);
    // (What is jumped over: it is not stepped up on, and goes no further than the wood does.)
    UBoxComponent* Solid = NewObject<UBoxComponent>(A);
    Solid->SetMobility(EComponentMobility::Movable); Solid->SetupAttachment(A->GetRootComponent());
    Solid->SetBoxExtent(FVector(66.0, WideAll * .5, High * .5));
    Solid->SetCollisionEnabled(ECollisionEnabled::QueryOnly); Solid->SetCollisionObjectType(ECC_WorldDynamic);
    Solid->SetCollisionResponseToAllChannels(ECR_Ignore); Solid->SetCollisionResponseToChannel(ECC_Pawn, ECR_Block);
    Solid->CanCharacterStepUpOn = ECB_No; Solid->SetCanEverAffectNavigation(false);
    Solid->RegisterComponent();
    Solid->SetWorldTransform(FTransform(FQuat::Identity, FVector(0.0, 0.0, High * .5)) * Place);
    Planks.Add(Solid);
}

void UKerbsideTutorial::TakePlanks(bool bNow)
{
    // Only while nobody looks: not one of them drawn for the last second.
    if (!bNow) for (const TObjectPtr<UPrimitiveComponent>& P : Planks) if (P && P->IsA<UStaticMeshComponent>() && GetWorld()->GetTimeSeconds() - P->GetLastRenderTimeOnScreen() < 1.f) return;
    for (const TObjectPtr<UPrimitiveComponent>& P : Planks) if (P) P->DestroyComponent();
    Planks.Reset(); bPlanksPut = false;
}

void UKerbsideTutorial::Tick(float Dt)
{
    Super::Tick(Dt);
    HintFor = Hint == HintWas ? HintFor + Dt : 0.f; HintWas = Hint;
    if (!bHeard || (Since += Dt) < .2f) return;
    Since = 0.f;
    const APlayerController* PC = GetWorld()->GetFirstPlayerController();
    const APawn* Me = PC ? PC->GetPawn() : nullptr;
    if (!Me) return;
    const FVector Feet = Me->GetActorLocation() - FVector(0.0, 0.0, Me->GetSimpleCollisionHalfHeight());
    LayLine(Feet);
    if (bPlanks) PutPlanks(Feet); else if (bPlanksPut) TakePlanks(false);
}

void UKerbsideTutorial::DrawOn(AKerbsideHUD* Hud, UCanvas* Canvas)
{
    AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    if (Hint.IsEmpty() || !Hud || !Canvas || !Play || Play->IsPhoneOut() || Play->IsCard() || UKerbsideChoices::Top(GetWorld()) < UE_BIG_NUMBER) return;
    using namespace KerbsidePen;
    const float U = Canvas->ClipY / 900.f;
    const FPen P{ Canvas, FVector2D(Canvas->ClipX * .5, FMath::RoundToDouble(96.0 * U)), U, [Play](const FString& Picture, int32 Pixels) { return Play->Picture(Picture, Pixels); } };
    const float In = FMath::Clamp(HintFor * 4.f, 0.f, 1.f), Wide = P.Wide(Hint, 24.f, true) + 52.f;
    P.Round(-Wide * .5f, 0.f, Wide, 54.f, 16.f, FLinearColor(.015f, .017f, .022f, .8f * In));
    P.Middle(Hint, 0.f, 12.f, 24.f, FLinearColor(1.f, 1.f, 1.f, In), true);
}
