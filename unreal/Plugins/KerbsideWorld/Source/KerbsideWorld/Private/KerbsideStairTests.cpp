// The real walker up and down real steps (docs/232-body.md): what nothing outside the engine can say. One flight of each kind, closed
// below and with a railing each side, at a walk, at a run and at the street's pace; every step is a line in the log (Kerbside.StairLog).
#if WITH_DEV_AUTOMATION_TESTS
#include "KerbsideWorldActors.h"

#include "Camera/CameraComponent.h"
#include "Camera/CameraTypes.h"
#include "Components/BoxComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/Engine.h"
#include "Engine/World.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GameFramework/WorldSettings.h"
#include "Misc/AutomationTest.h"

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideStairsTest, "Kerbside.World.Stairs", EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)
bool FKerbsideStairsTest::RunTest(const FString& Parameters)
{
    const UWorld::InitializationValues Init = UWorld::InitializationValues().AllowAudioPlayback(false).CreateNavigation(false).CreateAISystem(false)
        .RequiresHitProxies(false).CreatePhysicsScene(true).ShouldSimulatePhysics(true);
    UWorld* World = UWorld::CreateWorld(EWorldType::Game, false, NAME_None, nullptr, true, ERHIFeatureLevel::Num, &Init);
    if (!TestNotNull(TEXT("A world"), World)) return false;
    GEngine->CreateNewWorldContext(EWorldType::Game).SetCurrentWorld(World);
    const auto Box = [World](const FVector& Low, const FVector& High)
    {
        AActor* Actor = World->SpawnActor<AActor>();
        UBoxComponent* One = NewObject<UBoxComponent>(Actor);
        Actor->SetRootComponent(One);
        One->SetBoxExtent((High - Low) * .5);
        One->SetCollisionProfileName(TEXT("BlockAll"));
        One->RegisterComponent();
        Actor->SetActorLocation((Low + High) * .5);
    };
    struct FKind { const TCHAR* Name; double Riser, Tread; int32 Steps; };
    const FKind Kinds[] = { { TEXT("indoors, new"), 17.5, 28.0, 9 }, { TEXT("indoors, until now"), 17.3, 27.0, 10 }, { TEXT("front steps"), 18.0, 28.0, 4 }, { TEXT("a park's"), 17.0, 33.0, 14 }, { TEXT("the steepest"), 19.5, 25.4, 9 } };
    Box(FVector(-400, -500, -20), FVector(3000, 3500, 0));
    int32 K = 0;
    for (const FKind& Kind : Kinds)
    {
        const double Y = 600.0 * K++, First = 200.0, Top = First + Kind.Tread * (Kind.Steps - 1);
        for (int32 I = 0; I < Kind.Steps; ++I) Box(FVector(First + Kind.Tread * I, Y - 45, FMath::Max(0.0, Kind.Riser * (I + 1) - 30.0)), FVector(I + 1 == Kind.Steps ? Top + 400.0 : First + Kind.Tread * (I + 1), Y + 45, Kind.Riser * (I + 1)));
        for (const double Side : { -48.0, 48.0 }) Box(FVector(First, Y + Side - 2, 0), FVector(Top + 400, Y + Side + 2, Kind.Riser * Kind.Steps + 90));
    }
    AKerbsideWalker* Walker = World->SpawnActor<AKerbsideWalker>(FVector(0, 0, 90), FRotator::ZeroRotator);
    World->InitializeActorsForPlay(FURL());
    World->BeginPlay();
    World->GetWorldSettings()->NotifyBeginPlay();
    World->GetWorldSettings()->NotifyMatchStarted();
    UCharacterMovementComponent* Move = Walker->GetCharacterMovement();
    Move->bRunPhysicsWithNoController = true;
    // (Its own tick steers it by the keys there are not: here it is only carried.)
    Walker->SetActorTickEnabled(false);
    const auto Tick = [World] { ++GFrameCounter; World->Tick(LEVELTICK_All, 1.f / 60.f); };
    K = 0;
    for (const FKind& Kind : Kinds)
    {
        const double Y = 600.0 * K++, High = Kind.Riser * Kind.Steps, End = 200.0 + Kind.Tread * (Kind.Steps - 1) + 120.0;
        for (const float Pace : { 80.f, 150.f, 322.f })
            for (const bool bUp : { true, false })
            {
                Walker->SetActorLocation(FVector(bUp ? 60.0 : End, Y, (bUp ? 0.0 : High) + 90.0), false, nullptr, ETeleportType::TeleportPhysics);
                Move->StopMovementImmediately(); Move->SetMovementMode(MOVE_Walking); Move->MaxWalkSpeed = Pace;
                // What is seen of it: the body as it is drawn, the view from behind, and the view through the eyes.
                const auto Seen = [Walker](double (&Z)[3]) { FMinimalViewInfo Eyes; Walker->Camera->GetCameraView(1.f / 60.f, Eyes); Z[0] = Walker->GetMesh()->GetComponentLocation().Z; Z[1] = Walker->ShoulderCamera->GetComponentLocation().Z; Z[2] = Eyes.Location.Z; };
                double Was[3], Is[3], Jerks[3] = { 0.0, 0.0, 0.0 };
                for (int32 Settle = 0; Settle < 20; ++Settle) Tick();
                Seen(Was);
                int32 Frames = 0, Fell = 0, Worn = 0; double Stuck = 0.0, Most = 0.0, Last = Walker->GetActorLocation().X, LastZ = Walker->GetActorLocation().Z;
                for (; Frames < 900 && (bUp ? Walker->GetActorLocation().X < End : Walker->GetActorLocation().X > 60.0); ++Frames)
                {
                    Walker->AddMovementInput(bUp ? FVector::ForwardVector : FVector::BackwardVector, 1.f, true);
                    Tick();
                    const FVector At = Walker->GetActorLocation();
                    Seen(Is); for (int32 V = 0; V < 3; ++V) { Jerks[V] = FMath::Max(Jerks[V], FMath::Abs(Is[V] - Was[V])); Was[V] = Is[V]; }
                    if (!Move->IsMovingOnGround()) ++Fell;
                    if (Frames > 30 && FMath::Abs(At.X - Last) < Pace / 60.0 * .25) Stuck += 1.0;
                    if (Walker->OnStairs().IsOn()) ++Worn;
                    Most = FMath::Max(Most, FMath::Abs(At.Z - LastZ)); Last = At.X; LastZ = At.Z;
                }
                const double Feet = Walker->GetActorLocation().Z - 87.5;
                const FString What = FString::Printf(TEXT("%s, %s at %.0f cm/s"), Kind.Name, bUp ? TEXT("up") : TEXT("down"), Pace);
                AddInfo(FString::Printf(TEXT("%s: %.1f s, feet at %.0f of %.0f cm, %d frames in the air, %.0f frames stood still, most %.1f cm in a frame (the body %.1f, from behind %.1f, through the eyes %.1f), %d frames in the stair's stride"), *What, Frames / 60.f, Feet, bUp ? High : 0.0, Fell, Stuck, Most, Jerks[0], Jerks[1], Jerks[2], Worn));
                // (Along the slope, and no faster than it goes up at this pace.)
                const double Even = 1.4 * Kind.Riser / Kind.Tread * Pace / 60.0 + 1.0;
                TestTrue(*(What + TEXT(": the body goes up evenly")), Jerks[0] <= Even);
                TestTrue(*(What + TEXT(": and the view from behind")), Jerks[1] <= Even);
                TestTrue(*(What + TEXT(": and through the eyes")), Jerks[2] <= Even);
                TestTrue(*(What + TEXT(": gets there")), FMath::Abs(Feet - (bUp ? High : 0.0)) < 5.0 && Frames < 900);
                TestTrue(*(What + TEXT(": never in the air")), Fell == 0);
                TestTrue(*(What + TEXT(": never held up")), Stuck < 3.0);
            }
    }
    World->EndPlay(EEndPlayReason::Quit);
    GEngine->DestroyWorldContext(World);
    World->DestroyWorld(false);
    return true;
}
#endif
