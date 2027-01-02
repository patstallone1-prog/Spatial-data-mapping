// Run and jump at a fence (the owner, 2 January 2027: "i jumped through a fence when i jumped and ran through instead of climbing up onto it";
// docs/232-body.md): every kind, height, pace, slant and run-up, the real body in the real physics. Over it with a hand on it, every time.
#if WITH_DEV_AUTOMATION_TESTS
#include "KerbsideClimb.h"

#include "Components/BoxComponent.h"
#include "Components/CapsuleComponent.h"
#include "Engine/Engine.h"
#include "Engine/World.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GameFramework/WorldSettings.h"
#include "KerbsideWorldActors.h"
#include "Misc/AutomationTest.h"

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideFenceRunTest, "Kerbside.World.FenceRun", EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)
bool FKerbsideFenceRunTest::RunTest(const FString& Parameters)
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
    constexpr double Lane = 1400.0, Wide = 420.0;
    const TCHAR* Kinds[] = { TEXT("a net"), TEXT("boards"), TEXT("rails"), TEXT("pales"), TEXT("a wall") };
    const double Thick[] = { 1.0, 4.0, 6.0, 4.0, 20.0 }, Heights[] = { 40.0, 60.0, 80.0, 100.0, 120.0, 180.0 };
    int32 L = 0;
    for (int32 K = 0; K < UE_ARRAY_COUNT(Kinds); ++K)
        for (const double High : Heights)
        {
            const double Y = Lane * L++, T = Thick[K];
            Box(FVector(-1200, Y - Lane * .5, -20), FVector(1200, Y + Lane * .5, 0));
            if (K == 2) for (double Z = High; Z > 12.0; Z -= 24.0) Box(FVector(0, Y - Wide, Z - 9.0), FVector(T, Y + Wide, Z));
            else if (K == 3) for (double Along = -Wide; Along < Wide; Along += 13.0) Box(FVector(0, Y + Along, 0), FVector(T, Y + Along + 9.0, High));
            else Box(FVector(0, Y - Wide, 0), FVector(T, Y + Wide, High));
        }
    AKerbsideWalker* Walker = World->SpawnActor<AKerbsideWalker>(FVector(-600, 0, 90), FRotator::ZeroRotator);
    World->InitializeActorsForPlay(FURL());
    World->BeginPlay();
    World->GetWorldSettings()->NotifyBeginPlay();
    World->GetWorldSettings()->NotifyMatchStarted();
    UCharacterMovementComponent* Move = Walker->GetCharacterMovement();
    UKerbsideClimb* Climbs = World->GetSubsystem<UKerbsideClimb>();
    if (!TestNotNull(TEXT("Who climbs"), Climbs)) return false;
    Move->bRunPhysicsWithNoController = true;
    Walker->SetActorTickEnabled(false);
    const float Half = Walker->GetCapsuleComponent()->GetScaledCapsuleHalfHeight();
    int32 Runs = 0, ByHand = 0, Clear = 0, Through = 0, Stopped = 0, Stood = 0;
    L = 0;
    for (int32 K = 0; K < UE_ARRAY_COUNT(Kinds); ++K)
        for (const double High : Heights)
        {
            const double Y = Lane * L++;
            for (const float Pace : { AKerbsideWalker::WalkCmPerSecond, 520.f }) for (const float Slant : { 0.f, 40.f }) for (const double From : { 90.0, 170.0, 260.0, 350.0 })
            {
                const FVector Way = FRotator(0.f, Slant, 0.f).Vector();
                const FVector Start = FVector(0.0, Y, Half + 3.0) - Way * (From / Way.X);
                Walker->SetActorLocationAndRotation(Start, FRotator(0.f, Slant, 0.f), false, nullptr, ETeleportType::TeleportPhysics);
                Move->SetMovementMode(MOVE_Walking); Move->MaxWalkSpeed = Pace; Move->Velocity = Way * Pace;
                // Space, as AKerbsideWalker::JumpUp and KerbsideJump.h have it: the knees first, and off.
                float Bends = Climbs->Jumped(Walker) ? 0.f : .17f; bool bHand = Walker->IsCarried(), bOver = false, bRound = false; double Deep = 0.0;
                for (int32 Frames = 0; Frames < 480; ++Frames)
                {
                    if (!Walker->IsCarried()) Walker->AddMovementInput(Way, 1.f, true);
                    ++GFrameCounter; World->Tick(LEVELTICK_All, 1.f / 60.f);
                    Climbs->Seek(Walker, 1.f / 60.f);
                    const bool bHeld = Walker->IsCarried(); bHand |= bHeld;
                    if (bHeld) Bends = 0.f;
                    if (Bends > 0.f && (Bends -= 1.f / 60.f) <= 0.f) { Move->Velocity *= .75f; Walker->Jump(); Climbs->WantHold(); }
                    const FVector At = Walker->GetActorLocation(); const double Feet = At.Z - Half - 2.0;
                    // (In the fence: whoever is held by it may have their legs folded beside them, KerbsideWorldTests.cpp; a body in the air has them straight down.)
                    // (Within its length: one who slides along it and round its end has gone round it.)
                    bRound |= FMath::Abs(At.Y - Y) > Wide - 30.0 && At.X > -30.0;
                    if (!bRound && At.X > -8.0 && At.X < Thick[K] + 8.0) Deep = FMath::Max(Deep, High - Feet - (bHeld ? 45.0 : 4.0));
                    if (At.X > Thick[K] + 24.0 && !bHeld && Move->IsMovingOnGround()) { bOver = true; break; }
                }
                Walker->StopJumping();
                ++Runs; ByHand += bHand; Clear += bOver && !bHand; Stood += !bOver;
                const FString What = FString::Printf(TEXT("%s of %.0f cm, at %.0f cm/s, %.0f degrees aslant, from %.0f cm"), Kinds[K], High, Pace, Slant, From);
                if (Deep > 0.0) { ++Through; AddError(FString::Printf(TEXT("Through %s: %.0f cm too low"), *What, Deep)); }
                // (From three and a half metres off it is fair to come down before it and stand there; through it or round it never is.)
                if (From < 300.0 ? !bOver || bRound : bRound) { ++Stopped; AddError(FString::Printf(TEXT("Not over %s: %s %s, held %d"), *What, bRound ? TEXT("round its end, at") : TEXT("at"), *(Walker->GetActorLocation() - FVector(0.0, Y, Half)).ToCompactString(), Walker->IsCarried())); }
                Walker->Carry(false); Climbs->Forget();
            }
        }
    AddInfo(FString::Printf(TEXT("%d runs at a fence: %d with a hand on it, %d cleared in the jump, %d through it, %d stood before it at the end"), Runs, ByHand, Clear, Through, Stood));
    World->EndPlay(EEndPlayReason::Quit);
    GEngine->DestroyWorldContext(World);
    World->DestroyWorld(false);
    return true;
}
#endif
