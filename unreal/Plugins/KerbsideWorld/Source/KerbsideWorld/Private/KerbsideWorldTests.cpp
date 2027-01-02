#if WITH_DEV_AUTOMATION_TESTS
#include "KerbsideCarMarks.h"
#include "KerbsideCarContact.h"
#include "Misc/Base64.h"
#include "Misc/AutomationTest.h"
#include "HAL/IConsoleManager.h"
#include "KerbsideSteady.h"
#include "KerbsideJoin.h"
#include "Dom/JsonObject.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"
#include "KerbsideMetal.h"
#include "KerbsideSmall.h"
#include "KerbsideTrim.h"
#include "KerbsideFar.h"
#include "KerbsideWorldActors.h"
#include "KerbsideVault.h"
#include "KerbsideMenu.h"
#include "KerbsidePerson.h"
#include "KerbsideWho.h"
#include "KerbsideBoom.h"
#include "KerbsideCelestialSky.h"
#include "KerbsideDaylight.h"
#include "KerbsideArms.h"
#include "KerbsideChoices.h"
#include "KerbsideGlass.h"
#include "KerbsideCornerMap.h"
#include "KerbsideClimb.h"
#include "KerbsideBreakInBar.h"
#include "KerbsideCrime.h"
#include "KerbsideBike.h"
#include "KerbsideMoves.h"
#include "KerbsideLimbs.h"
#include "KerbsideDoors.h"
#include "KerbsideFramePace.h"
#include "KerbsideLookAhead.h"
#include "KerbsideGaitAnim.h"
#include "KerbsideGrass.h"
#include "KerbsideHomeEditor.h"
#include "KerbsideTutorial.h"
#include "KerbsideHoops.h"
#include "KerbsideIcons.h"
#include "KerbsideLiveCity.h"
#include "KerbsideRoomSolids.h"
#include "KerbsidePlay.h"
#include "KerbsideMeshCuts.h"
#include "KerbsideShopFloor.h"
#include "KerbsideWork.h"
#include "KerbsideWorn.h"
#include "KerbsideStreetLines.h"
#include "KerbsidePhysicalMaterial.h"
#include "Camera/CameraComponent.h"
#include "InputCoreTypes.h"
#include "Components/CapsuleComponent.h"
#include "Components/DirectionalLightComponent.h"
#include "Components/SkyLightComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Components/SplineComponent.h"
#include "Components/BoxComponent.h"
#include "Components/InstancedStaticMeshComponent.h"
#include "Components/WindDirectionalSourceComponent.h"
#include "Engine/SkeletalMesh.h"
#include "Engine/StaticMesh.h"
#include "Engine/Engine.h"
#include "Engine/World.h"
#include "EngineGlobals.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GameFramework/WorldSettings.h"
#include "HAL/FileManager.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideWalkerDefaults, "Kerbside.World.WalkerDefaults",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)
bool FKerbsideWalkerDefaults::RunTest(const FString& Parameters)
{
    const AKerbsideWalker* Walker = GetDefault<AKerbsideWalker>();
    TestEqual(TEXT("A person's height, 1.75 m"), Walker->GetCapsuleComponent()->GetUnscaledCapsuleHalfHeight(), 87.5f);
    TestEqual(TEXT("The app's walking pace"), Walker->GetCharacterMovement()->MaxWalkSpeed, 322.f);
    { FString T, S; TestTrue(TEXT("The next tour is read"), AKerbsideWalker::ReadNext(TEXT("/a b/tour.txt\n/c d\n"), T, S) && T == TEXT("/a b/tour.txt") && S == TEXT("/c d")); TestFalse(TEXT("Half a request is waited for"), AKerbsideWalker::ReadNext(TEXT("/a b/tour.txt"), T, S)); }
    TestTrue(TEXT("Nobody runs indoors"), AKerbsideWalker::PaceFor(true, true) == AKerbsideWalker::WalkCmPerSecond && AKerbsideWalker::PaceFor(true, false) == AKerbsideWalker::SprintCmPerSecond);
    TestEqual(TEXT("Gravity enabled"), Walker->GetCharacterMovement()->GravityScale, 1.f);
    TestEqual(TEXT("Curb step limit"), Walker->GetCharacterMovement()->MaxStepHeight, 20.f);
    TestTrue(TEXT("Camera rotates independently of translation"), Walker->Camera->bUsePawnControlRotation);
    TestNotNull(TEXT("Over-the-shoulder view"), Walker->ShoulderCamera.Get());
    TestTrue(TEXT("Over the shoulder first, as the app"), Walker->ShoulderCamera->bAutoActivate);
    TestFalse(TEXT("So the body is seen"), Walker->GetMesh()->bOwnerNoSee);
    // The default character: by name, by index, else a roll; never out of the roster.
    const TArray<FString> Names = {TEXT("Alma"), TEXT("Bo"), TEXT("Celeste")};
    TestEqual(TEXT("Asked by name"), AKerbsideWalker::PickCharacter(Names, 3, TEXT("bo"), 7), 1);
    TestEqual(TEXT("Asked by index"), AKerbsideWalker::PickCharacter(Names, 3, TEXT("2"), 7), 2);
    TestEqual(TEXT("Random within roster"), AKerbsideWalker::PickCharacter(Names, 3, TEXT(""), 7), 1);
    TestEqual(TEXT("Negative roll still inside"), AKerbsideWalker::PickCharacter(Names, 3, TEXT("zed"), -4), 2);
    TestEqual(TEXT("Empty roster wears nothing"), AKerbsideWalker::PickCharacter(Names, 0, TEXT(""), 7), int32(INDEX_NONE));
    TestTrue(TEXT("The app's own people have the captured moves"), AKerbsideWalker::HasMoves(FSoftObjectPath(TEXT("/Game/KerbsideRuntime/People/female_01/female_01.female_01"))));
    TestFalse(TEXT("A MetaHuman has none"), AKerbsideWalker::HasMoves(FSoftObjectPath(TEXT("/Game/MetaHumans/Alma/BP_Alma.BP_Alma_C"))));
    TestEqual(TEXT("What R does, held"), UKerbsideArms::LineFor(TEXT("Sweep the pavement"), FString(), TEXT("hold"), true, true), FString(TEXT("Hold R: Sweep the pavement")));
    TestEqual(TEXT("What it needs"), UKerbsideArms::LineFor(TEXT("Pick up the litter"), TEXT("needs a trash bag"), TEXT("hold"), false, false), FString(TEXT("Pick up the litter, needs a trash bag")));
    TestEqual(TEXT("The glass before the pistol"), UKerbsideArms::LineFor(FString(), FString(), FString(), true, true), FString(TEXT("R: knock out the glass")));
    TestTrue(TEXT("Nothing when there is nothing"), UKerbsideArms::LineFor(FString(), FString(), FString(), false, false).IsEmpty());
    TestTrue(TEXT("The way to a job, turned for"), UKerbsideWork::TurnWord(10.f).IsEmpty() && UKerbsideWork::TurnWord(-90.f) == TEXT("to your left") && UKerbsideWork::TurnWord(90.f) == TEXT("to your right") && UKerbsideWork::TurnWord(540.f) == TEXT("behind you"));
    TestEqual(TEXT("Dry asphalt is normal grip"), AKerbsideWalker::GripFor(.7f), 1.f);
    TestTrue(TEXT("Wet paint grips less"), AKerbsideWalker::GripFor(.35f) < .6f);
    UKerbsidePhysicalMaterial* Paint = NewObject<UKerbsidePhysicalMaterial>();
    Paint->DryFriction = .55f; Paint->DryStaticFriction = .65f; Paint->WetFriction = .35f;
    Paint->ShowWetness(1.f);
    TestEqual(TEXT("Soaked paint has its wet friction"), Paint->Friction, .35f);
    Paint->ShowWetness(.5f);
    TestEqual(TEXT("Half wet is halfway"), Paint->Friction, .45f);
    TestEqual(TEXT("Game mode uses collision walker"), GetDefault<AKerbsideGameMode>()->DefaultPawnClass.Get(), AKerbsideWalker::StaticClass());
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideSkyDefaults, "Kerbside.World.SkyDefaults",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)
bool FKerbsideSkyDefaults::RunTest(const FString& Parameters)
{
    const AKerbsideSky* Sky = GetDefault<AKerbsideSky>();
    TestNotNull(TEXT("Physical atmosphere present"), Sky->Atmosphere.Get());
    TestTrue(TEXT("Sun drives atmosphere"), bool(Sky->Sun->bAtmosphereSunLight));
    TestEqual(TEXT("Dynamic sun"), Sky->Sun->Mobility.GetValue(), EComponentMobility::Movable);
    TestTrue(TEXT("Shadow casting enabled"), bool(Sky->Sun->CastShadows));
    TestTrue(TEXT("Realtime sky capture enabled"), bool(Sky->SkyLight->bRealTimeCapture));
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideCelestialDefaults, "Kerbside.World.CelestialDefaults",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)
bool FKerbsideCelestialDefaults::RunTest(const FString& Parameters)
{
    const AKerbsideCelestialSky* Sky = GetDefault<AKerbsideCelestialSky>();
    TestEqual(TEXT("SF latitude"), Sky->Latitude, 37.7749);
    TestEqual(TEXT("SF longitude"), Sky->Longitude, -122.4194);
    TestTrue(TEXT("Wall clock enabled"), Sky->bLiveClock);
    TestFalse(TEXT("No accelerated day cycle"), Sky->GetRunDayCycle());
    TestNotNull(TEXT("Epic atmosphere"), Sky->SkyAtmosphereComponent.Get());
    TestNotNull(TEXT("Epic volumetric clouds"), Sky->VolumetricCloudComponent.Get());
    TestNotNull(TEXT("Sun"), Sky->SunLightComponent.Get());
    TestNotNull(TEXT("Moon"), Sky->MoonLightComponent.Get());
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideWeatherLooks, "Kerbside.World.WeatherLooks",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)
bool FKerbsideWeatherLooks::RunTest(const FString& Parameters)
{
    // The sun comes through a partly cloudy sky, and not through an overcast one.
    {
        FKerbsideWeatherLook Partly, Cloudy;
        AKerbsideCelestialSky::LookFor("partly_cloudy", Partly); AKerbsideCelestialSky::LookFor("cloudy", Cloudy);
        TestTrue(TEXT("Sun on a partly cloudy day"), AKerbsideCelestialSky::CloudShade(Partly.CloudCoverage * Partly.CloudDensity) < .2f);
        TestTrue(TEXT("None on a cloudy one"), AKerbsideCelestialSky::CloudShade(Cloudy.CloudCoverage * Cloudy.CloudDensity) > .9f);
    }
    FKerbsideWeatherLook Sunny, Partly, Cloudy, Fog, Rain, None;
    TestTrue(TEXT("sunny"), AKerbsideCelestialSky::LookFor("sunny", Sunny));
    TestTrue(TEXT("partly_cloudy"), AKerbsideCelestialSky::LookFor("partly_cloudy", Partly));
    TestTrue(TEXT("cloudy"), AKerbsideCelestialSky::LookFor("cloudy", Cloudy));
    TestTrue(TEXT("fog"), AKerbsideCelestialSky::LookFor("fog", Fog));
    TestTrue(TEXT("rain"), AKerbsideCelestialSky::LookFor("rain", Rain));
    TestFalse(TEXT("Unknown weather refused"), AKerbsideCelestialSky::LookFor("hail", None));
    TestEqual(TEXT("Ten weathers to step through"), AKerbsideCelestialSky::WeatherNames().Num(), 10);
    for (const FName& Name : AKerbsideCelestialSky::WeatherNames())
    {
        FKerbsideWeatherLook Look;
        TestTrue(*FString::Printf(TEXT("%s is a weather"), *Name.ToString()), AKerbsideCelestialSky::LookFor(Name, Look));
    }
    FKerbsideWeatherLook High, Storm, Drizzle;
    AKerbsideCelestialSky::LookFor("high_cloud", High);
    AKerbsideCelestialSky::LookFor("storm", Storm);
    AKerbsideCelestialSky::LookFor("drizzle", Drizzle);
    TestTrue(TEXT("Cirrus is high, thin ice cloud only"), High.CloudBase > 1.f && High.CloudTypes.B == 1.f && High.CloudTypes.R == 0.f);
    TestTrue(TEXT("A storm is the rain deck, denser than rain"), Storm.CloudTypes.A == 1.f && Storm.CloudDensity > Rain.CloudDensity);
    TestTrue(TEXT("Drizzle rains lightly"), Drizzle.Rain > 0.f && Drizzle.Rain < Rain.Rain);
    TestTrue(TEXT("Cloud cover rises sunny < partly < cloudy"),
        Sunny.CloudCoverage < Partly.CloudCoverage && Partly.CloudCoverage < Cloudy.CloudCoverage);
    TestTrue(TEXT("Fog is the densest fog"), Fog.FogDensity > Rain.FogDensity && Fog.FogDensity > 10 * Sunny.FogDensity);
    TestTrue(TEXT("Only rain rains"), Rain.Rain > .9f && Sunny.Rain + Partly.Rain + Cloudy.Rain + Fog.Rain == 0.f);
    // Wetting and drying: rain soaks in SoakSeconds, the sun dries, fog only dampens.
    TestEqual(TEXT("Three minutes of rain soaks"), AKerbsideCelestialSky::NextWetness(0.f, 1.f, .02f, 180.f), 1.f);
    TestEqual(TEXT("Drizzle soaks a quarter as fast"), AKerbsideCelestialSky::NextWetness(0.f, .25f, .012f, 180.f), .25f);
    TestEqual(TEXT("Twenty minutes dries"), AKerbsideCelestialSky::NextWetness(1.f, 0.f, .002f, 1200.f), 0.f);
    TestEqual(TEXT("Fog leaves it damp, not dry"), AKerbsideCelestialSky::NextWetness(1.f, 0.f, .045f, 5000.f), .2f);
    TestTrue(TEXT("Fog dampens a dry street, slowly"), AKerbsideCelestialSky::NextWetness(0.f, 0.f, .045f, 60.f) > 0.f);
    const FKerbsideWeatherLook Half = FKerbsideWeatherLook::Lerp(Sunny, Rain, .5f);
    TestEqual(TEXT("Blends halfway"), Half.Rain, .5f);
    // A westerly blows toward the east (+X); a northerly toward the south (+Y in this frame).
    TestTrue(TEXT("Westerly blows east"), AKerbsideCelestialSky::WindVector(270.f).Equals(FVector(1, 0, 0), 1e-4));
    TestTrue(TEXT("Northerly blows south"), AKerbsideCelestialSky::WindVector(0.f).Equals(FVector(0, 1, 0), 1e-4));
    const AKerbsideCelestialSky* Sky = GetDefault<AKerbsideCelestialSky>();
    TestNotNull(TEXT("Rain streaks"), Sky->RainStreaks.Get());
    const UStaticMesh* Streak = Sky->RainStreaks ? Sky->RainStreaks->GetStaticMesh().Get() : nullptr;
    TestNotNull(TEXT("Rain streak mesh"), Streak);
    TestNotNull(TEXT("Wind source"), Sky->WindSource.Get());
    TestTrue(TEXT("Rain never collides"), Sky->RainStreaks && !Sky->RainStreaks->IsCollisionEnabled());
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideCollisionAcceptance, "Kerbside.World.CollisionAcceptance",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)
bool FKerbsideCollisionAcceptance::RunTest(const FString& Parameters)
{
    // An isolated physics world; never loads or modifies the user's open map.
    const UWorld::InitializationValues Init = UWorld::InitializationValues()
        .AllowAudioPlayback(false).CreateNavigation(false).CreateAISystem(false)
        .RequiresHitProxies(false).CreatePhysicsScene(true).ShouldSimulatePhysics(true);
    UWorld* World = UWorld::CreateWorld(EWorldType::Game, false, NAME_None, nullptr, true,
        ERHIFeatureLevel::Num, &Init);
    if (!TestNotNull(TEXT("Physics test world"), World)) return false;
    GEngine->CreateNewWorldContext(EWorldType::Game).SetCurrentWorld(World);
    auto Box = [World](FVector Location, FVector Extent)
    {
        AActor* Actor = World->SpawnActor<AActor>();
        UBoxComponent* Component = NewObject<UBoxComponent>(Actor);
        Actor->SetRootComponent(Component);
        Component->SetBoxExtent(Extent);
        Component->SetCollisionProfileName(TEXT("BlockAll"));
        Component->RegisterComponent();
        Actor->SetActorLocation(Location);
        return Component;
    };
    Box(FVector(0, 0, -10), FVector(1000, 1000, 10));
    Box(FVector(300, 0, 150), FVector(10, 1000, 150));
    AKerbsideWalker* Walker = World->SpawnActor<AKerbsideWalker>(FVector(0, 0, 300), FRotator::ZeroRotator);
    if (!TestNotNull(TEXT("Collision walker"), Walker))
    {
        GEngine->DestroyWorldContext(World);
        World->DestroyWorld(false);
        return false;
    }
    World->InitializeActorsForPlay(FURL());
    World->BeginPlay();
    // This fixture has no game instance/auth game mode to dispatch StartPlay for us.
    World->GetWorldSettings()->NotifyBeginPlay();
    World->GetWorldSettings()->NotifyMatchStarted();
    UCharacterMovementComponent* Movement = Walker->GetCharacterMovement();
    Movement->bRunPhysicsWithNoController = true;
    Movement->SetMovementMode(MOVE_Falling);
    auto Tick = [World]()
    {
        // TickTaskManager queues each component only once per engine frame. This
        // synchronous automation fixture must advance frames as well as world time.
        ++GFrameCounter;
        World->Tick(LEVELTICK_All, 1.f / 60.f);
    };
    for (int32 Step = 0; Step < 180; ++Step) Tick();
    AddInfo(FString::Printf(TEXT("Settled position %s; mode %d"), *Walker->GetActorLocation().ToString(), int32(Movement->MovementMode)));
    TestTrue(TEXT("Gravity settles capsule on floor"), Movement->IsMovingOnGround());
    TestTrue(TEXT("Feet meet floor without sinking or floating"),
        FMath::Abs(Walker->GetActorLocation().Z - 87.5f) < 3.f);
    const FVector BeforeLook = Walker->GetActorLocation();
    Walker->Camera->SetRelativeRotation(FRotator(-40, 75, 0));
    for (int32 Step = 0; Step < 30; ++Step) Tick();
    TestTrue(TEXT("Camera rotation leaves feet in place"),
        Walker->GetActorLocation().Equals(BeforeLook, .1f));
    // (With no player at the keys it goes at its slowest, about 24 cm a second: AKerbsideWalker::Steer.)
    for (int32 Step = 0; Step < 900; ++Step)
    {
        Walker->AddMovementInput(FVector::ForwardVector, 1.f, true);
        Tick();
    }
    TestTrue(TEXT("Walker actually moves toward wall"), Walker->GetActorLocation().X > 200.f);
    AddInfo(FString::Printf(TEXT("Wall contact position %s"), *Walker->GetActorLocation().ToString()));
    TestTrue(TEXT("Capsule cannot pass through wall"), Walker->GetActorLocation().X < 268.f);
    // Under the street and on what lies beneath it: found, and nothing but the street is.
    const FName Walked(TEXT("kerbside.traversal:walk_on"));
    auto Ground = [&](FVector At, FVector Extent) { UBoxComponent* B = Box(At, Extent); B->GetOwner()->Tags.Add(Walked); return B; };
    const FVector Feet(5000.0, 0.0, 0.0); float Z = 0.f;
    Ground(Feet - FVector(0.0, 0.0, 10.0), FVector(200, 200, 10));
    TestFalse(TEXT("On the street, nothing over you"), AKerbsideWalker::StreetOver(World, Feet, Z));
    UBoxComponent* Over = Box(Feet + FVector(0.0, 0.0, 145.0), FVector(200, 200, 5));
    TestFalse(TEXT("A car's roof is not climbed onto"), AKerbsideWalker::StreetOver(World, Feet, Z));
    Over->SetWorldLocation(Feet + FVector(0.0, 0.0, 75.0));
    TestFalse(TEXT("Nor a table"), AKerbsideWalker::StreetOver(World, Feet, Z));
    Over->GetOwner()->Tags.Add(TEXT("kerbside.rooms")); Over->SetWorldLocation(Feet + FVector(0.0, 0.0, 165.0));
    TestFalse(TEXT("Nor the floor of a room"), AKerbsideWalker::StreetOver(World, Feet, Z));
    UBoxComponent* High = Ground(Feet + FVector(0.0, 0.0, 295.0), FVector(200, 200, 5));
    TestFalse(TEXT("Nor a road that passes over, or an upper storey"), AKerbsideWalker::StreetOver(World, Feet, Z));
    High->SetWorldLocation(Feet + FVector(0.0, 0.0, 135.0));
    // People indoors: on the room's floor, not on the soil under it nor on the storey above; outside, on the street.
    const FVector2D House(9000.0, 0.0); const float Soil = 0.f; float Floor = -1.f;
    Ground(FVector(House, -10.0), FVector(400, 400, 10));
    auto Room = [&](double Top) { Box(FVector(House, Top - 5.0), FVector(200, 200, 5))->GetOwner()->Tags.Add(TEXT("kerbside.rooms")); };
    Room(45.0); Room(345.0);
    TestTrue(TEXT("A clerk stands on the shop's floor"), AKerbsideLiveCity::FindRoomFloor(World, House, &Soil, 0.f, Floor) && FMath::IsNearlyEqual(Floor, 45.f, 1.f));
    TestTrue(TEXT("Upstairs with you, on your storey"), AKerbsideLiveCity::FindRoomFloor(World, House, &Soil, 347.f, Floor) && FMath::IsNearlyEqual(Floor, 345.f, 1.f));
    TestTrue(TEXT("With no soil under the house, on your storey"), AKerbsideLiveCity::FindRoomFloor(World, House, nullptr, 44.f, Floor) && FMath::IsNearlyEqual(Floor, 45.f, 1.f));
    TestFalse(TEXT("Outside there is no floor"), AKerbsideLiveCity::FindRoomFloor(World, House + FVector2D(300.0, 0.0), &Soil, 0.f, Floor));
    // A counter in a turned shop: it stops a walker, and neither the eye nor what is over it.
    AKerbsideRoomSolids* Rooms = World->SpawnActor<AKerbsideRoomSolids>();
    TestEqual(TEXT("One box"), Rooms->AddBuilding({ 12000.f, 0.f, 50.f, 300.f, 60.f, 100.f }, 30.f), 1);
    const auto Stops = [&](double X, double Y, double Up, ECollisionChannel On)
    { return World->OverlapBlockingTestByChannel(FVector(12000.0 + X, Y, Up), FQuat::Identity, On, FCollisionShape::MakeCapsule(24.f, 87.5f)); };
    TestTrue(TEXT("A walker is stopped by a counter"), Stops(0.0, 0.0, 90.0, ECC_Pawn) && Stops(110.0, 64.0, 90.0, ECC_Pawn));
    TestFalse(TEXT("But not beside it"), Stops(110.0, -64.0, 90.0, ECC_Pawn));
    TestFalse(TEXT("Nor on the floor above"), Stops(0.0, 0.0, 400.0, ECC_Pawn));
    TestTrue(TEXT("Who stands against furniture is indoors, as on the floor"), UKerbsideDoorways::IsOfRooms(Rooms) && !UKerbsideDoorways::IsOfRooms(nullptr) && !UKerbsideDoorways::IsOfRooms(High->GetOwner()));
    // Put down on the soil beside your own table, to the knee in the floor: up through it, past the table's top; with no floor there, not on to the table.
    float Up = -1.f;
    Rooms->AddBuilding({ 9000.f, 0.f, 82.f, 120.f, 80.f, 74.f, 12000.f, 500.f, 50.f, 120.f, 80.f, 74.f }, 0.f);
    TestTrue(TEXT("In the floor under a table: up on to the floor"), AKerbsideWalker::FloorThrough(World, nullptr, FVector(House, 7.0), true, Up) && FMath::IsNearlyEqual(Up, 45.f, 1.f));
    // Your own home's furniture is the home editor's: the same boxes on a plain actor, in no list of the map's.
    AActor* Own = World->SpawnActor<AActor>(); Own->SetRootComponent(NewObject<USceneComponent>(Own)); Own->GetRootComponent()->RegisterComponent();
    for (const float Yaw : { 0.f, 30.f })
    {
        UKerbsideSolidsComponent* Table = NewObject<UKerbsideSolidsComponent>(Own);
        Table->Boxes = { 9000.f, 0.f, 82.f, 130.f, 90.f, 74.f }; Table->Yaw = Yaw; Table->SetupAttachment(Own->GetRootComponent()); Table->RegisterComponent();
    }
    TestTrue(TEXT("And in the floor of a home you furnished"), AKerbsideWalker::FloorThrough(World, nullptr, FVector(House, 7.0), true, Up) && FMath::IsNearlyEqual(Up, 45.f, 1.f));
    TestTrue(TEXT("Against that furniture you are indoors too"), UKerbsideDoorways::IsOfRooms(Own));
    TestFalse(TEXT("A table alone is no floor"), AKerbsideWalker::FloorThrough(World, nullptr, FVector(12000.0, 500.0, -25.0), false, Up));
    TestFalse(TEXT("It is not seen or aimed at"), Stops(0.0, 0.0, 90.0, ECC_Visibility) || Stops(0.0, 0.0, 90.0, ECC_Camera));
    TestTrue(TEXT("The street at your chest is"), AKerbsideWalker::StreetOver(World, Feet, Z) && FMath::IsNearlyEqual(Z, 140.f, 1.f));
    // Off the end of a lawn onto the bare terrain under it: up again, as nowhere else. A wall of that height is a wall, and so is higher ground.
    const auto WalksOnto = [&](double Y, double Top, bool bGround, bool bPlanter)
    {
        Ground(FVector(20000.0, Y, -10.0), FVector(400, 90, 10));
        UBoxComponent* Lawn = Box(FVector(20200.0, Y, Top - 2.0), FVector(100, 90, 2));
        if (bGround) Lawn->GetOwner()->Tags.Add(Walked);
        if (bPlanter) Box(FVector(20130.0, Y, Top + 30.0), FVector(30, 90, 30));
        Walker->SetActorLocation(FVector(20060.0, Y, 90.0), false, nullptr, ETeleportType::TeleportPhysics);
        Movement->StopMovementImmediately(); Movement->SetMovementMode(MOVE_Walking);
        for (int32 Step = 0; Step < 420; ++Step) { Walker->AddMovementInput(FVector::ForwardVector, 1.f, true); Tick(); }
        AddInfo(FString::Printf(TEXT("Ledge of %.0f cm: at %s"), Top, *Walker->GetActorLocation().ToString()));
        return Walker->GetActorLocation().Z > 87.0 + Top - 2.0;
    };
    TestTrue(TEXT("Up from the terrain onto a lawn 38 cm over it"), WalksOnto(0.0, 38.0, true, false));
    TestTrue(TEXT("Up a kerb"), WalksOnto(400.0, 15.0, false, false));
    TestFalse(TEXT("Not up a low wall"), WalksOnto(800.0, 38.0, false, false));
    TestFalse(TEXT("Nor onto ground half a metre up"), WalksOnto(1200.0, 55.0, true, false));
    TestFalse(TEXT("Nor onto a planter on the lawn's edge"), WalksOnto(1600.0, 38.0, true, true));
    World->EndPlay(EEndPlayReason::Quit);
    GEngine->DestroyWorldContext(World);
    World->DestroyWorld(false);
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideFramePaceTest, "Kerbside.World.FramePace",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)
bool FKerbsideFramePaceTest::RunTest(const FString& Parameters)
{
    const float Wanted = 1000.f / 30.f;
    TestEqual(TEXT("At its pace, left alone"), UKerbsideFramePace::NextStep(2, 30.f, Wanted, 100.f, INDEX_NONE), 2);
    TestEqual(TEXT("A little slow: one step"), UKerbsideFramePace::NextStep(2, 40.f, Wanted, 5.f, INDEX_NONE), 3);
    TestEqual(TEXT("Eight frames a second: two"), UKerbsideFramePace::NextStep(2, 125.f, Wanted, 5.f, INDEX_NONE), 4);
    TestEqual(TEXT("Never off the ladder"), UKerbsideFramePace::NextStep(5, 125.f, Wanted, 5.f, INDEX_NONE), 5);
    TestEqual(TEXT("Room to spare: finer, in time"), UKerbsideFramePace::NextStep(2, 12.f, Wanted, 60.f, INDEX_NONE), 1);
    TestEqual(TEXT("Not at once"), UKerbsideFramePace::NextStep(2, 12.f, Wanted, 5.f, INDEX_NONE), 2);
    TestEqual(TEXT("Not back to one found too slow"), UKerbsideFramePace::NextStep(2, 12.f, Wanted, 60.f, 1), 2);
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideGaitTest, "Kerbside.World.Gait",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)
bool FKerbsideGaitTest::RunTest(const FString& Parameters)
{
    const FKerbsideGaitWeights Still = UKerbsideGaitAnim::WeightsFor(0.f), Walking = UKerbsideGaitAnim::WeightsFor(140.f), Running = UKerbsideGaitAnim::WeightsFor(420.f);
    TestEqual(TEXT("Standing is all idle"), Still.Idle, 1.f);
    TestEqual(TEXT("A walk is all walk"), Walking.Walk, 1.f);
    TestEqual(TEXT("A run is all run"), Running.Run, 1.f);
    for (float Speed = 0.f; Speed < 600.f; Speed += 7.f)
    {
        const FKerbsideGaitWeights W = UKerbsideGaitAnim::WeightsFor(Speed);
        TestTrue(TEXT("Shares add up to one body"), FMath::IsNearlyEqual(W.Idle + W.Walk + W.Run, 1.f, .001f));
    }
    return true;
}

// Standing still, letting go of the key, and against a wall (the owner, 31 December 2026: "slight character shivering in the upper body",
// "hands sinking into their bodies", "an in-place walk after you let go of the control", "invisble walls that you wlak in place into").
IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideStandingTest, "Kerbside.World.Standing", EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)
bool FKerbsideStandingTest::RunTest(const FString& Parameters)
{
    constexpr float Dt = 1.f / 60.f;
    // Let go at a walk: stood in a tenth of a second, and the legs with it soon after (it was .27 s more).
    float Speed = AKerbsideWalker::WalkCmPerSecond, Shown = Speed; int32 Stood = -1, Quiet = -1;
    for (int32 F = 0; F < 120 && Quiet < 0; ++F)
    {
        Speed = FMath::Max(0.f, Speed - (1716.f + 16.f * Speed) * Dt); Shown = UKerbsideGaitAnim::PaceAfter(Shown, Speed, Dt);
        if (Speed <= 0.f && Stood < 0) Stood = F;
        // (Walk and run together: at 3.2 m/s the body is in its jog, and the walk's share alone is nought from the first frame.)
        if (const FKerbsideGaitWeights W = UKerbsideGaitAnim::WeightsFor(Shown); W.Walk + W.Run < .05f) Quiet = F;
    }
    TestTrue(TEXT("The legs stop when you do"), Stood >= 0 && Quiet >= 0 && (Quiet - Stood) * Dt < .14f);
    TestTrue(TEXT("A start is still a step taken"), UKerbsideGaitAnim::PaceAfter(0.f, 322.f, Dt) < 60.f);

    // How fast you really get on: as asked in the open; nought against a wall, whatever the movement says; nought where it only trembles.
    FVector2D At = FVector2D::ZeroVector, Way = FVector2D::ZeroVector, Me = FVector2D::ZeroVector; float Gets = 0.f;
    for (int32 F = 0; F < 60; ++F) { Me.X += 322.0 * Dt; Gets = AKerbsideWalker::GroundSpeed(At, Way, Me, 322.f, Dt); }
    TestTrue(TEXT("In the open, the pace asked for"), FMath::IsNearlyEqual(Gets, 322.f, 1.f));
    for (int32 F = 0; F < 24; ++F) Gets = AKerbsideWalker::GroundSpeed(At, Way, Me, 322.f, Dt);
    TestTrue(TEXT("Stopped by a wall, no walk"), UKerbsideGaitAnim::WeightsFor(Gets).Walk < .01f);
    for (int32 F = 0; F < 60; ++F) { Me.X += F % 2 ? 2.0 : -2.0; Gets = AKerbsideWalker::GroundSpeed(At, Way, Me, 177.f, Dt); }
    TestTrue(TEXT("Pushed to and fro in it, no walk either"), UKerbsideGaitAnim::WeightsFor(Gets).Walk < .01f);

    // A head that shakes eight times a second and leans over once in five: the shake is gone, the lean is not.
    FKerbsideQuietPose S; FTransform Near, Steady; double Shake = 0.0, Lean = 0.0, Was = 0.0; int32 Back = 0; double Went = 0.0;
    for (int32 F = 0; F < 1200; ++F)
    {
        const double T = F * Dt;
        FTransform Now(FRotator(0.0, 0.0, 0.0), FVector(3.0 * FMath::Sin(T * UE_TWO_PI * .2) + .3 * FMath::Sin(T * UE_TWO_PI * 8.0), 0.0, 0.0));
        if (!F) Near = Steady = Now;
        FKerbsideQuietPose::Step(Near, Steady, Now, 1.f - FMath::Exp(-FKerbsideQuietPose::Standing * Dt));
        const double X = Steady.GetTranslation().X, By = X - Was; Was = X;
        if (F > 300) { Lean = FMath::Max(Lean, FMath::Abs(X)); Back += By * Went < 0.0; Shake = FMath::Max(Shake, FMath::Abs(By)); }
        Went = By;
    }
    TestTrue(TEXT("It leans"), Lean > 2.0);
    TestTrue(TEXT("and does not shake"), Back <= 7 && Shake < .1);
    TestTrue(TEXT("Talking trembled; walking somebody off in cuffs does not stand still"), UKerbsideGaitAnim::Trembles(TEXT("Talk")) && !UKerbsideGaitAnim::Trembles(TEXT("CuffedWalk")) && !UKerbsideGaitAnim::Trembles(TEXT("PunchCross")));

    // And on one of the people themselves, where the project has them.
    for (const TCHAR* Who : { TEXT("male_03"), TEXT("female_05") })
    {
        USkeletalMesh* Mesh = LoadObject<USkeletalMesh>(nullptr, *FString::Printf(TEXT("/Game/KerbsideRuntime/People/%s/%s/SkeletalMeshes/%s.%s"), Who, Who, Who, Who), nullptr, LOAD_NoWarn | LOAD_Quiet);
        if (!Mesh) { AddInfo(FString::Printf(TEXT("%s is not in this project"), Who)); continue; }
        UWorld* World = UWorld::CreateWorld(EWorldType::Game, false);
        GEngine->CreateNewWorldContext(EWorldType::Game).SetCurrentWorld(World);
        AActor* Actor = World->SpawnActor<AActor>(); USkeletalMeshComponent* Body = NewObject<USkeletalMeshComponent>(Actor);
        Actor->SetRootComponent(Body); Body->SetSkeletalMeshAsset(Mesh); Body->SetAnimInstanceClass(UKerbsideGaitAnim::StaticClass()); Body->RegisterComponent();
        if (UKerbsideGaitAnim* Gait = Cast<UKerbsideGaitAnim>(Body->GetAnimInstance()))
        {
            Gait->Clips = FKerbsideGaitClips::Beside(Mesh);
            FName Head, Hand[2], Hips;
            for (int32 B = 0; B < Body->GetNumBones(); ++B)
            {
                const FName N = Body->GetBoneName(B); const FString Said = N.ToString();
                if (Said.EndsWith(TEXT("Head"))) Head = N; else if (Said.EndsWith(TEXT("LeftHand"))) Hand[0] = N; else if (Said.EndsWith(TEXT("RightHand"))) Hand[1] = N; else if (Said.EndsWith(TEXT("Hips"))) Hips = N;
            }
            const auto Where = [&](FName Bone) { return Body->GetSocketTransform(Bone, RTS_Component).GetLocation(); };
            FVector HeadWas = FVector::ZeroVector, By = FVector::ZeroVector; double Path = 0.0, Least = 1000.0; int32 Turns = 0, Frames = 0;
            for (int32 F = 0; F < 480; ++F)
            {
                Body->TickAnimation(Dt, false); Body->RefreshBoneTransforms();
                const FVector Is = Where(Head), Now = Is - HeadWas; HeadWas = Is;
                if (F > 180) { ++Frames; Path += Now.Size(); Turns += (Now | By) < 0.0; for (const FName& H : Hand) Least = FMath::Min(Least, FMath::Abs(Where(H).X - Where(Hips).X)); }
                By = Now;
            }
            AddInfo(FString::Printf(TEXT("%s: head %.2f mm a frame, back on itself %.1f times a second; hands no nearer the middle than %.1f cm"), Who, Path / Frames * 10.0, Turns / (Frames * Dt), Least));
            TestTrue(TEXT("Stood still, the head is still"), Path / Frames < .08 && Turns / (Frames * Dt) < 2.5f);
            TestTrue(TEXT("and the hands hang by the sides"), Least > 21.0);
        }
        GEngine->DestroyWorldContext(World); World->DestroyWorld(false);
    }
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideStreetLineSplit, "Kerbside.World.StreetLines",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)
bool FKerbsideStreetLineSplit::RunTest(const FString& Parameters)
{
    // A broken line of three strokes round a gentle bend, and a long straight before it.
    FKerbsideStreetLine Line;
    Line.Points = {{0, 0, 0}, {3000, 0, 0}, {3914, 0, 0}, {4219, 0, 0}, {5133, 60, 0}, {5437, 90, 0}};
    Line.Gaps = {1, 3};
    USplineComponent* Spline = NewObject<USplineComponent>();
    TArray<int32> PointAt;
    AKerbsideStreetLines::LaySpline(Line, *Spline, &PointAt);
    TestEqual(TEXT("Each point has its place"), PointAt.Num(), Line.Points.Num());
    const TArray<FVector2D> Strokes = AKerbsideStreetLines::SplitStrokes(Line, *Spline, PointAt);
    if (!TestEqual(TEXT("Split at its gaps"), Strokes.Num(), 3)) return false;
    TestTrue(TEXT("Each as long as it was painted"), FMath::IsNearlyEqual(Strokes[0].Y - Strokes[0].X, 3000.0, 2.0)
        && FMath::IsNearlyEqual(Strokes[1].Y - Strokes[1].X, 305.0, 2.0));
    TestTrue(TEXT("With road between"), Strokes[1].X - Strokes[0].Y > 900.0 && Strokes[2].X - Strokes[1].Y > 900.0);
    for (double Along = 0.0; Along <= 2600.0; Along += 100.0)
        TestTrue(TEXT("The straight stays straight"), FMath::Abs(Spline->GetLocationAtDistanceAlongSpline(Along, ESplineCoordinateSpace::Local).Y) < .5);
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideGameClockTest, "Kerbside.World.GameClock",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)
bool FKerbsideGameClockTest::RunTest(const FString& Parameters)
{
    // Real seconds and the game's, as docs/city/clock.mjs gives them.
    const double Known[][2] = {
        {1794643800.0, 1794675451.5},
        {1794645000.0, 1794690713.1},
        {1794646800.0, 1794729367.0},
        {1794703200.0, 1795861275.6},
    };
    for (const auto& Row : Known)
        TestTrue(TEXT("The app's time of day"), FMath::Abs(FKerbsideGameClock::Game(Row[0]) - Row[1]) < 2.0);
    // (Days that began 1,000 s later: the same time of day, 1,000 s later.)
    FKerbsideGameClock::SetShift(1000.0);
    TestTrue(TEXT("Begun later"), FMath::Abs(FKerbsideGameClock::Game(Known[0][0] + 1000.0) - Known[0][1]) < 2.0);
    FKerbsideGameClock::SetShift(0.0);
    // The day and the minute the clocks change, 2026: 8 March 10:00 UTC and 1 November 09:00 UTC.
    TestEqual(TEXT("Winter"), FKerbsideGameClock::PacificHours(FDateTime(2026, 12, 23, 9)), -8);
    TestEqual(TEXT("Before spring"), FKerbsideGameClock::PacificHours(FDateTime(2026, 3, 8, 9, 59)), -8);
    TestEqual(TEXT("Spring"), FKerbsideGameClock::PacificHours(FDateTime(2026, 3, 8, 10)), -7);
    TestEqual(TEXT("Before autumn"), FKerbsideGameClock::PacificHours(FDateTime(2026, 11, 1, 8, 59)), -7);
    TestEqual(TEXT("Autumn"), FKerbsideGameClock::PacificHours(FDateTime(2026, 11, 1, 9)), -8);
    TestTrue(TEXT("Two thirds of it is day"), FMath::IsNearlyEqual(FKerbsideGameClock::DayMinutes / FKerbsideGameClock::NightMinutes, 2.0));
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideDayLookTest, "Kerbside.World.DayLook",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)
bool FKerbsideDayLookTest::RunTest(const FString& Parameters)
{
    const FKerbsideDayLook Morning = FKerbsideDayLook::At(0.f), Noon = FKerbsideDayLook::At(.45f), Evening = FKerbsideDayLook::At(.95f);
    TestTrue(TEXT("Warm at either end of the day"), Morning.Kelvin < Noon.Kelvin - 1500.f && Evening.Kelvin < Morning.Kelvin);
    TestTrue(TEXT("The sun strongest in the middle"), Noon.Sun > Morning.Sun && Noon.Sun > Evening.Sun);
    float Last = Morning.Kelvin;
    for (float U = 0.f; U <= 1.f; U += .005f)
    {
        const float Now = FKerbsideDayLook::At(U).Kelvin;
        TestTrue(TEXT("Never a jump"), FMath::Abs(Now - Last) < 90.f);
        Last = Now;
    }
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideLookAheadTest, "Kerbside.World.LookAhead",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)
bool FKerbsideLookAheadTest::RunTest(const FString& Parameters)
{
    TestTrue(TEXT("Four seconds on at a walk"), UKerbsideLookAhead::Ahead(FVector::ZeroVector, FVector(400, 0, 900), 4.f, 16000.f).Equals(FVector(1600, 0, 0), 1.f));
    if (AKerbsideCar* Car = NewObject<AKerbsideCar>(GetTransientPackage(), NAME_None, RF_Transient))
    {
        Car->Body->ComponentVelocity = FVector(3000, 0, 0);
        TestTrue(TEXT("The car one drives is known to move"), UKerbsideLookAhead::Moving(*Car).Equals(FVector(3000, 0, 0), 1.f));
    }
    TestTrue(TEXT("No further than the furthest"), UKerbsideLookAhead::Ahead(FVector::ZeroVector, FVector(9000, 0, 0), 4.f, 16000.f).Equals(FVector(16000, 0, 0), 1.f));
    {
        using L = UKerbsideLookAhead;
        const FVector East(3000, 0, 0), North(0, 3000, 0);
        float G = 0.f;
        for (int32 I = 0; I < 100; ++I) G = L::Going(G, East, East, .1f, 8.f);
        TestEqual(TEXT("Going on counts up to its most"), G, 8.f);
        TestTrue(TEXT("Round a corner it begins again"), L::Going(G, East, North, .1f, 8.f) < .2f);
        TestTrue(TEXT("A slight bend keeps most of it"), L::Going(G, East, FVector(3000, 800, 0), .1f, 8.f) > 7.5f);
        TestTrue(TEXT("At a stand it goes"), L::Going(G, East, FVector::ZeroVector, 1.f, 8.f) < 5.1f);
        const L::FStrip Walk = L::Strip(400.f, 8.f, 4.f, 45000.f, 16000.f, 7000.f), Off = L::Strip(3100.f, 0.f, 4.f, 45000.f, 16000.f, 7000.f), On = L::Strip(3100.f, 8.f, 4.f, 45000.f, 16000.f, 7000.f);
        TestTrue(TEXT("On foot as wide as ever"), Walk.Narrow == 0.f && Walk.HalfCm == 16000.f && Walk.LeadCm == 4800.f);
        TestTrue(TEXT("A car just off, wide still"), Off.HalfCm == 16000.f && Off.LeadCm == 12400.f);
        TestTrue(TEXT("Kept up, three times as far and under half as wide"), On.HalfCm == 7000.f && On.LeadCm == 37200.f);
        // Read in time at the car's top speed: past where it must begin to brake, there are more than eight seconds of road.
        TestTrue(TEXT("Nobody outruns it"), (On.LeadCm - AKerbsideWorldEdge::StoppingCm(3100.f)) / 3100.f > 8.f);
        TArray<float> Along;
        L::Circles(Walk, Along);
        TestEqual(TEXT("One circle on foot"), Along.Num(), 1);
        L::Circles(On, Along);
        TestTrue(TEXT("A strip from the car to its far end"), Along.Num() > 4 && Along[0] == On.LeadCm && Along.Last() == 0.f);
        for (int32 I = 1; I < Along.Num(); ++I) TestTrue(TEXT("No gap in it"), Along[I - 1] - Along[I] <= On.HalfCm + 1.f);
    }
    TArray<UKerbsideLookAhead::FPlace> Places;
    for (float X = 0.f; X <= 30000.f; X += 1000.f) UKerbsideLookAhead::Remember(Places, FVector(X, 0, 0), 1.f, 6000.f, 90.f, 3);
    TestEqual(TEXT("The last three places"), Places.Num(), 3);
    TestTrue(TEXT("The nearest first"), Places[0].At.X > Places[1].At.X && Places[1].At.X > Places[2].At.X);
    for (int32 I = 0; I < 100; ++I) UKerbsideLookAhead::Remember(Places, Places[0].At, 1.f, 6000.f, 90.f, 3);
    TestEqual(TEXT("Those left are let go in time"), Places.Num(), 1);
    TestTrue(TEXT("Room on a machine half used"), UKerbsideLookAhead::HasSpare(5000.f, 8000.f, 16384.f, 1500.f, .7f, false));
    TestFalse(TEXT("None while the city is on the disk, whatever is free"), UKerbsideLookAhead::HasSpare(5000.f, 21000.f, 16384.f, 1500.f, .7f, true));
    TestFalse(TEXT("None with little free"), UKerbsideLookAhead::HasSpare(1200.f, 8000.f, 16384.f, 1500.f, .7f, true));
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideStopCause, "Kerbside.World.StopCause",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)
bool FKerbsideStopCause::RunTest(const FString& Parameters)
{
    FKerbsideStop Stop;
    Stop.Ms = 200.f; Stop.GameMs = 180.f; Stop.TilesIn = 1;
    TestEqual(TEXT("A tile"), Stop.Cause(), FString(TEXT("putting a tile in")));
    Stop.GcMs = 120.f;
    TestEqual(TEXT("Memory"), Stop.Cause(), FString(TEXT("clearing memory")));
    Stop = FKerbsideStop(); Stop.Ms = 200.f; Stop.GameMs = 10.f; Stop.GpuMs = 20.f;
    TestEqual(TEXT("Nothing of ours"), Stop.Cause(), FString(TEXT("waiting on the machine")));
    Stop.RhiMs = 150.f; Stop.Shaders = 4;
    TestEqual(TEXT("Shaders"), Stop.Cause(), FString(TEXT("making shaders")));
    return true;
}
IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideNobodyIntoYou, "Kerbside.World.NobodyIntoYou",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)
bool FKerbsideNobodyIntoYou::RunTest(const FString& Parameters)
{
    // Someone walking straight at you goes round, step by step, and gets past.
    const FVector2D You(0.0, 0.0);
    FVector2D At(-300.0, 4.0);
    double Nearest = 1e9, Furthest = 0.0;
    for (int32 I = 0; I < 400 && At.X < 200.0; ++I)
    {
        const FVector2D Way = (FVector2D(400.0, 4.0) - At).GetSafeNormal();
        const FVector2D Next = AKerbsideLiveCity::StepRound(At, At + Way * 4.0, You, 60.f);
        Furthest = FMath::Max(Furthest, (Next - At).Size());
        At = Next;
        Nearest = FMath::Min(Nearest, At.Size());
    }
    TestTrue(TEXT("Never into you"), Nearest >= 59.5);
    TestTrue(TEXT("Past you"), At.X >= 200.0);
    TestTrue(TEXT("At a walk, not a jump aside"), Furthest < 4.5);
    TestTrue(TEXT("Clear of you, straight on"), AKerbsideLiveCity::StepRound(FVector2D(200, 0), FVector2D(210, 0), You, 60.f).Equals(FVector2D(210, 0)));
    // A signal facing south (the page's yaw 0) is read by those driving north: bearing pi, the ninth of sixteen.
    FString Ways;
    for (int32 I = 0; I < 16; ++I) Ways += I == 8 ? TEXT("g") : TEXT("r");
    TestTrue(TEXT("Green to the traffic it faces"), AKerbsideLiveCity::LensLit(Ways, 0.f, 2));
    TestFalse(TEXT("Its red is out"), AKerbsideLiveCity::LensLit(Ways, 0.f, 0));
    TestTrue(TEXT("Red to the others"), AKerbsideLiveCity::LensLit(Ways, PI, 0));
    // Feet step round on the spot, and not on a curve at a walk.
    TestTrue(TEXT("A turn on the spot is stepped"), UKerbsideGaitAnim::StepTurnFor(0.f, 270.f) > .99f);
    TestEqual(TEXT("A curve is walked"), UKerbsideGaitAnim::StepTurnFor(400.f, 120.f), 0.f);
    TestEqual(TEXT("Standing is standing"), UKerbsideGaitAnim::StepTurnFor(0.f, 0.f), 0.f);
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideWorldEdgeWalls, "Kerbside.World.EdgeOfTheMap",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)
bool FKerbsideWorldEdgeWalls::RunTest(const FString& Parameters)
{
    // Three tiles in an L: walled all round, open between them.
    const TArray<FIntPoint> Tiles = { {-2, 0}, {-1, 0}, {-1, 1} };
    const TArray<FBox> Walls = AKerbsideWorldEdge::WallsFor(Tiles, 1000.f, 50.f);
    TestEqual(TEXT("A wall for every side with nothing beyond"), Walls.Num(), 8);
    auto Blocked = [&](FVector2D From, FVector2D To)
    {
        for (int32 I = 0; I <= 400; ++I) for (const FBox& W : Walls) if (W.IsInsideXY(FVector(FMath::Lerp(From, To, I / 400.0), 0.0))) return true;
        return false;
    };
    TestTrue(TEXT("West"), Blocked({-1500, 500}, {-2500, 500}));
    TestTrue(TEXT("South of the L's foot"), Blocked({-500, 1500}, {-500, 2500}));
    TestTrue(TEXT("South of its arm"), Blocked({-1500, 500}, {-1500, 1500}));
    TestFalse(TEXT("From tile to tile"), Blocked({-1500, 500}, {-500, 500}));
    TestFalse(TEXT("And round the corner"), Blocked({-500, 500}, {-500, 1500}));
    AKerbsideWorldEdge* Edge = NewObject<AKerbsideWorldEdge>();
    Edge->Tiles = Tiles; Edge->TileCm = 1000.f; Edge->InsideCm = 50.f;
    TestTrue(TEXT("Holds the middle"), Edge->Holds({-500, 1500}));
    TestFalse(TEXT("Not beyond"), Edge->Holds({-1500, 1500}));
    // The live city's cars are drawn on the last street up to its very end, and not past it.
    TestTrue(TEXT("Built up to the edge"), Edge->Built({-1990, 500}));
    TestFalse(TEXT("Nothing built past it"), Edge->Built({-2010, 500}));
    // Set down somewhere far: held until its ground is in, however slow the disk, and let go only where none is coming.
    TestTrue(TEXT("Held while its tile comes in"), AKerbsideWalker::KeepWaiting(0.f));
    TestFalse(TEXT("Not where nothing more is coming"), AKerbsideWalker::KeepWaiting(8.5f));
    // Kept in memory: where one began and the last two places one was at, not every step of a walk between them.
    TArray<FVector> Areas; FVector From(0, 0, 0);
    UKerbsideLookAhead::KeepAreas(Areas, From, FVector(0, 0, 0), FVector(100000, 0, 0));
    UKerbsideLookAhead::KeepAreas(Areas, From, FVector(100100, 0, 0), FVector(200000, 0, 0));
    UKerbsideLookAhead::KeepAreas(Areas, From, FVector(200100, 0, 0), FVector(300000, 0, 0));
    TestEqual(TEXT("The start and the last two"), Areas.Num(), 3);
    TestEqual(TEXT("The start stays"), Areas[0].X, 0.0);
    TestEqual(TEXT("The last place left comes next"), Areas[1].X, 200100.0);
    UKerbsideLookAhead::KeepAreas(Areas, From, FVector(300000, 0, 0), FVector(300100, 0, 0));
    TestEqual(TEXT("A step is no new place"), Areas[1].X, 200100.0);
    UKerbsideLookAhead::KeepAreas(Areas, From, FVector(300100, 0, 0), FVector(500, 0, 0));
    UKerbsideLookAhead::KeepAreas(Areas, From, FVector(500, 0, 0), FVector(90000, 0, 0));
    TestEqual(TEXT("Back at the start is the start, not a second of it"), Areas[1].X, 300100.0);
    TestTrue(TEXT("A running jump's length is looked over"), AKerbsideWalker::LookAheadCm(AKerbsideWalker::SprintCmPerSecond) > AKerbsideWalker::SprintCmPerSecond * 2.f * 315.f / 980.f + 60.f);
    TestFalse(TEXT("No city being read: nothing holds you"), AKerbsideWalker::IsComingAhead(nullptr, FVector::ZeroVector, FVector2D(1.0, 0.0), 500.f));
    int32 Code = 0;
    for (const int32 Arrow : {0, 0, 0, 1, 1, 2, 3, 2, 3}) Code = AKerbsideWalker::CodeNext(Code, Arrow);
    TestEqual(TEXT("The arrows' code, begun with one up too many"), Code, 8);
    TestEqual(TEXT("A wrong arrow begins it again"), AKerbsideWalker::CodeNext(4, 3), 0);
    TestTrue(TEXT("The street at your chest is a street you are under"), AKerbsideWalker::IsSunk(457.f, 597.f));
    TestFalse(TEXT("A kerb is not"), AKerbsideWalker::IsSunk(457.f, 480.f));
    TestFalse(TEXT("Nor a road that goes over you"), AKerbsideWalker::IsSunk(457.f, 900.f));
    // A car sees it in time to stop: at 50 km/h within the look ahead at a firm brake, and a crawl is near it.
    TestTrue(TEXT("Room to stop at 50 km/h"), AKerbsideWorldEdge::StoppingCm(1390.f) > 1390.f * 1390.f / 1200.f + 400.f);
    TestTrue(TEXT("Near at a crawl"), AKerbsideWorldEdge::StoppingCm(60.f) < 500.f);
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideFarShell, "Kerbside.World.FarShell",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)
bool FKerbsideFarShell::RunTest(const FString& Parameters)
{
    // A square of houses 125 m by 125 m by 15 m: what is left out is what a pixel at 200 m cannot show.
    const FBox Square(FVector::ZeroVector, FVector(12500.0, 12500.0, 1500.0));
    const float Trim = UKerbsideFarBuilder::TrimFor(Square, 1e12);
    TestNearlyEqual(TEXT("Twenty centimetres of it"), Trim * .01f * FMath::Sqrt(2.f * (12500.f * 12500.f + 2.f * 12500.f * 1500.f)), 20.f, .01f);
    TestTrue(TEXT("More of a smaller thing's size"), UKerbsideFarBuilder::TrimFor(Square, 1e6) > Trim);
    TestTrue(TEXT("No sashes"), UKerbsideFarBuilder::TooFine(TEXT("window_frame")));
    TestFalse(TEXT("But panes"), UKerbsideFarBuilder::TooFine(TEXT("window")));
    TestEqual(TEXT("A pane is marked for the night"), UKerbsideFarBuilder::Pane.A, 0.f);
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideDoorsOpen, "Kerbside.World.Doors",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)
bool FKerbsideDoorsOpen::RunTest(const FString& Parameters)
{
    // Hung whichever way round, a leaf turns into the house (tests/unreal_doors.test.mjs has the
    // exporter's half of it: its yaw and its swing).
    FKerbsideDoorLeaf Leaf;
    Leaf.Hinge = FVector(100.0, 200.0, 30.0); Leaf.Yaw = 90.f; Leaf.Swing = -1.f; Leaf.WidthCm = 90.f; Leaf.Scale = .9f;
    const FVector2D Into(1.0, 0.0);
    for (const float ImportYaw : { 0.f, 90.f, -90.f })
    {
        // The end of the leaf, as the import lays a glTF point a metre along x.
        const FVector End = FRotator(0.f, -ImportYaw, 0.f).RotateVector(FVector(100.0, 0.0, 0.0));
        TestTrue(TEXT("Shut, along the wall"), AKerbsideDoors::LeafAt(Leaf, Into, 0.f, ImportYaw).TransformPosition(End).Equals(FVector(100.0, 290.0, 30.0), .1));
        TestTrue(TEXT("Open, into the house"), AKerbsideDoors::LeafAt(Leaf, Into, 90.f, ImportYaw).TransformPosition(End).Equals(FVector(190.0, 200.0, 30.0), .1));
        TestTrue(TEXT("Opened from inside, out over the step"), AKerbsideDoors::LeafAt(Leaf, Into, -90.f, ImportYaw).TransformPosition(End).Equals(FVector(10.0, 200.0, 30.0), .1));
    }
    FKerbsideDoor Front; Front.At = FVector(100.0, 245.0, 30.0); Front.Into = Into;
    TestEqual(TEXT("From the street it turns in"), UKerbsideDoorways::SideFor(Front, FVector2D(20.0, 245.0)), 1.f);
    TestEqual(TEXT("From inside it turns out"), UKerbsideDoorways::SideFor(Front, FVector2D(180.0, 245.0)), -1.f);
    TestTrue(TEXT("Going out, it is never where you stand"), UKerbsideDoorways::LeafCm(Leaf, -90.f, FVector2D(160.0, 245.0)) > 60.f && UKerbsideDoorways::LeafCm(Leaf, 45.f, FVector2D(160.0, 245.0)) < 25.f);
    FKerbsideDoorLeaf Glass = Leaf;
    Glass.bSliding = true; Glass.Scale = 1.f;
    TestTrue(TEXT("A sliding leaf goes along the front"), AKerbsideDoors::LeafAt(Glass, Into, 85.f, 0.f).GetLocation().Equals(FVector(107.0, 120.0, 30.0), .1));
    TestTrue(TEXT("The same from inside"), AKerbsideDoors::LeafAt(Glass, Into, -85.f, 0.f).GetLocation().Equals(FVector(107.0, 120.0, 30.0), .1));

    // The way up to a floor over the pavement: from the ground a metre out to the floor inside.
    FKerbsideDoor Raised;
    Raised.At = FVector(100.0, 200.0, 0.0); Raised.Into = FVector2D(0.0, 1.0); Raised.WidthCm = 90.f; Raised.Ramp = FVector(95.0, -20.0, 40.0);
    FVector Half;
    const FTransform Lies = AKerbsideDoors::RampAt(Raised, Half);
    TestTrue(TEXT("The ramp starts on the ground"), Lies.TransformPosition(FVector(-Half.X, 0.0, Half.Z)).Equals(FVector(100.0, 105.0, -20.0), .1));
    TestTrue(TEXT("And ends on the floor"), Lies.TransformPosition(FVector(Half.X, 0.0, Half.Z)).Equals(FVector(100.0, 212.0, 40.0), .1));

    TArray<FKerbsideDoor> Doors;
    for (const FVector& At : { FVector(0, 0, 0), FVector(120, 0, 0), FVector(20, 0, 300) }) { FKerbsideDoor D; D.At = At; Doors.Add(D); }
    float Cm = 0.f;
    TestEqual(TEXT("The nearest"), AKerbsideDoors::Nearest(Doors, FVector(80, 0, 10), 250.f, Cm), 1);
    TestEqual(TEXT("And how far"), Cm, 40.f);
    TestEqual(TEXT("Not the one overhead"), AKerbsideDoors::Nearest(Doors, FVector(20, 0, 10), 250.f, Cm), 0);
    TestEqual(TEXT("None in reach"), AKerbsideDoors::Nearest(Doors, FVector(900, 0, 0), 250.f, Cm), int32(INDEX_NONE));

    float Angle = 0.f;
    for (int32 I = 0; I < 60; ++I) Angle = UKerbsideDoorways::Turn(Angle, true, 1.f / 60.f, UKerbsideDoorways::OpenDegrees, UKerbsideDoorways::DegreesPerSecond);
    TestEqual(TEXT("Open within a second, and no further"), Angle, UKerbsideDoorways::OpenDegrees);
    TestEqual(TEXT("Beside the shut leaf"), UKerbsideDoorways::LeafCm(Leaf, 0.f, FVector2D(130.0, 250.0)), 30.f, .1f);
    TestTrue(TEXT("Clear of it once it is open"), UKerbsideDoorways::LeafCm(Leaf, 90.f, FVector2D(130.0, 250.0)) > 45.f);
    TestTrue(TEXT("It shuts behind you"), UKerbsideDoorways::ShutsItself(400.f, 3.f));
    TestFalse(TEXT("Not on you"), UKerbsideDoorways::ShutsItself(100.f, 30.f));

    FKerbsideDoor Home; Home.Kind = TEXT("home"); Home.State = TEXT("opens");
    TestEqual(TEXT("A home"), UKerbsideDoorways::LineFor(Home, false, false, false), FString(TEXT("Enter — go in")));
    TestEqual(TEXT("A shop that is shut says when it opens"), UKerbsideDoorways::LineFor(Home, false, false, false, TEXT("opens 10:00")), FString(TEXT("Shut: opens 10:00")));
    TestEqual(TEXT("and lets you out"), UKerbsideDoorways::LineFor(Home, false, true, false, TEXT("opens 10:00")), FString(TEXT("Enter — go out")));
    TestEqual(TEXT("From inside"), UKerbsideDoorways::LineFor(Home, false, true, false), FString(TEXT("Enter — go out")));
    Home.State = TEXT("no_rooms");
    TestFalse(TEXT("Nothing behind it: it stays shut"), Home.Opens());
    TestEqual(TEXT("And says so"), UKerbsideDoorways::LineFor(Home, false, false, false), FString(TEXT("Locked: nobody is in")));
    Home.State = TEXT("shell");
    TestFalse(TEXT("A hotel's or an office's door stays shut"), Home.Opens());
    TestEqual(TEXT("and says who goes in"), UKerbsideDoorways::LineFor(Home, false, false, false), FString(TEXT("Guests and staff only")));
    Home.State = TEXT("at_grade");
    TestEqual(TEXT("Its floor a storey up"), UKerbsideDoorways::LineFor(Home, false, false, false), FString(TEXT("No house interior")));
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideTakenCar, "Kerbside.World.TakenCar",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)
bool FKerbsideTakenCar::RunTest(const FString& Parameters)
{
    // Forward is the gas pedal, back the brake (the owner, 31 December 2026). What is held for so long, and what comes of it; each car of the table by
    // its own figures, drifts and all, is tests/test_unreal_car_handling.py, which builds the same file.
    struct FDrive
    {
        FKerbsideCarGoing Is; FKerbsideCarDrive D; float Yaw = 0.f, Gone = 0.f;
        void Hold(float W, float S, float Steer, bool bHand, float Seconds)
        {
            FKerbsideHands Do; Do.Forward = W; Do.Back = S; Do.Steer = Steer; Do.bHandbrake = bHand;
            for (float T = 0.f; T < Seconds - .001f; T += .02f) { FKerbsideCarHandling::Step(Is, Do, 276.f, .02f, D); Yaw += FMath::RadiansToDegrees(Is.Turn) * .02f; Gone += Is.Speed * .02f; }
        }
    };
    constexpr float Fifty = 1389.f;
    { FDrive C; C.Hold(0.f, 0.f, 0.f, false, 2.f); TestEqual(TEXT("Left alone it stands"), C.Is.Speed, 0.f); }
    { FDrive C; C.Hold(1.f, 0.f, 0.f, false, 4.f); TestTrue(TEXT("Forward held: not at fifty km/h after four seconds"), C.Is.Speed < Fifty);
      C.Hold(1.f, 0.f, 0.f, false, 2.f); TestTrue(TEXT("but after six"), C.Is.Speed > Fifty);
      C.Hold(1.f, 0.f, 0.f, false, 60.f); TestTrue(TEXT("and no further than its top, a street's"), C.Is.Speed > 1900.f && C.Is.Speed <= FKerbsideCarDrive().TopCm); }
    { FDrive C; C.Is.Speed = Fifty; C.Hold(0.f, 1.f, 0.f, false, 2.f); TestEqual(TEXT("Back brakes it from fifty to a stand"), C.Is.Speed, 0.f);
      TestTrue(TEXT("within sixteen metres"), C.Gone < 1600.f); C.Hold(0.f, 1.f, 0.f, false, 2.f); TestTrue(TEXT("and held on after that, it backs away"), C.Is.Speed < -100.f);
      C.Hold(0.f, 1.f, 0.f, false, 20.f); TestTrue(TEXT("no faster than one backs"), C.Is.Speed >= -FKerbsideCarHandling::ReverseCm);
      C.Hold(1.f, 0.f, 0.f, false, 3.f); TestTrue(TEXT("Forward brakes that, and goes on"), C.Is.Speed > 200.f); }
    { FDrive C; C.Is.Speed = 833.f; C.Hold(1.f, 1.f, 0.f, false, 6.f); TestEqual(TEXT("Both at once: the brake has it, and it does not creep"), C.Is.Speed, 0.f); }
    { FDrive C; C.Is.Speed = 1800.f; C.Hold(0.f, 0.f, 1.f, true, .8f); TestTrue(TEXT("The hand brake in a bend lets its back go"), C.Is.SkidBack > .9f && C.Yaw > 45.f); }
    { FDrive C; C.Hold(0.f, 0.f, 1.f, false, 1.f); TestEqual(TEXT("It does not turn where it stands"), C.Yaw, 0.f); }
    { FDrive C; C.Is.Speed = Fifty; C.Hold(0.f, 0.f, 1.f, false, .1f); C.Hold(0.f, 0.f, 0.f, false, 1.5f); TestTrue(TEXT("A tap at fifty is a touch, not a swing"), C.Yaw > .1f && C.Yaw < 2.f); TestEqual(TEXT("and the wheel comes back to the middle"), C.Is.Wheel, 0.f); }
    // Looked at from over its roof: a little higher than it was behind a car, clearly higher behind what is tall.
    const FVector2D Sedan = AKerbsideCar::SeenFrom(243.f, 146.f), Van = AKerbsideCar::SeenFrom(309.f, 255.f), Box = AKerbsideCar::SeenFrom(355.f, 320.f);
    TestTrue(TEXT("A car from about three meters up"), Sedan.Y > 285.0 && Sedan.Y < 320.0);
    TestTrue(TEXT("a van and a truck from a meter and a half over their roofs"), Van.Y > 255.0 + 150.0 && Box.Y > 320.0 + 150.0 && Box.Y > Van.Y && Box.X > Van.X && Van.X > Sedan.X);
    // In the street (the owner, 31 December 2026): up and down the steepest hill at full speed, over a kerb, and with wheels over nothing.
    for (const float Slope : { .31f, -.31f })
        for (const float Dt : { .016f, .05f })
        {
            float Z = 0.f, Along = 0.f, Worst = 0.f;
            for (int32 I = 0; I < 200; ++I) { Along += 3100.f * Dt; Z = AKerbsideLiveCity::OnWheels(Z, Along * Slope, Slope, 3100.f * Dt, Dt, 14.f); Worst = FMath::Max(Worst, FMath::Abs(Along * Slope - Z)); }
            TestTrue(TEXT("On a hill it is neither in the street nor over it"), Worst < 1.f);
        }
    TestTrue(TEXT("On to a kerb no deeper than a tyre gives"), 15.f - AKerbsideLiveCity::OnWheels(0.f, 15.f, 0.f, 10.f, .016f, 14.f) <= AKerbsideLiveCity::SinkCm + .01f);
    float On[4];
    TestFalse(TEXT("Nothing under any wheel"), AKerbsideCar::StandOn({}, {}, {}, {}, 0.f, 0.f, On));
    TestTrue(TEXT("Its front wheels over a gap, it goes on up the hill"), AKerbsideCar::StandOn({}, 100.f, 120.f, 120.f, 40.f, 0.f, On) && FMath::IsNearlyEqual(On[0], 140.f));
    TestTrue(TEXT("its back ones"), AKerbsideCar::StandOn(140.f, {}, 120.f, 120.f, 40.f, 0.f, On) && FMath::IsNearlyEqual(On[1], 100.f));
    TestTrue(TEXT("one side"), AKerbsideCar::StandOn(140.f, 100.f, {}, 124.f, 40.f, 4.f, On) && FMath::IsNearlyEqual(On[2], 120.f));
    TestTrue(TEXT("on one wheel alone"), AKerbsideCar::StandOn({}, {}, 118.f, {}, 40.f, 4.f, On) && FMath::IsNearlyEqual((On[0] + On[1]) * .5f, 120.f));
    // The city, the load zone and the glass ask a pawn how fast it goes: a car has to say.
    AKerbsideCar* Car = NewObject<AKerbsideCar>(GetTransientPackage());
    TestEqual(TEXT("Standing, it says so"), Car->GetVelocity(), FVector::ZeroVector);
    Car->Body->ComponentVelocity = FVector(1200.f, -300.f, 0.f);
    TestEqual(TEXT("Going, it says how fast"), Car->GetVelocity(), FVector(1200.f, -300.f, 0.f));
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideCarBlows, "Kerbside.World.CarBlows",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)
bool FKerbsideCarBlows::RunTest(const FString& Parameters)
{
    // Two cars by their weights (docs/220-cars.md): what one loses the other has, and nothing comes back faster than it went in.
    const auto Of = [](double X, double Kg, double V) { FKerbsideBody2D B; B.At = FVector2D(X, 0.0); B.Kg = Kg; B.Velocity = FVector2D(V, 0.0); return B; };
    double Closing = 0.0;
    { FKerbsideBody2D A = Of(0.0, 1000.0, 1200.0), B = Of(460.0, 2000.0, 0.0);
      TestTrue(TEXT("Into the back of one standing"), FKerbsideContact::Blow(A, B, FVector2D(230.0, 0.0), FVector2D(-1.0, 0.0), Closing));
      TestTrue(TEXT("as fast as they came together"), FMath::IsNearlyEqual(Closing, 1200.0, .01));
      TestTrue(TEXT("nothing is lost of what they had between them"), FMath::IsNearlyEqual(A.Velocity.X * 1000.0 + B.Velocity.X * 2000.0, 1200000.0, 1.0));
      TestTrue(TEXT("the heavy one goes off slowly, the light one all but stops"), B.Velocity.X > 400.0 && B.Velocity.X < 480.0 && A.Velocity.X > 250.0 && A.Velocity.X < B.Velocity.X);
      TestTrue(TEXT("dead straight: neither turns"), FMath::Abs(A.Spin) + FMath::Abs(B.Spin) < 1e-6);
      TestFalse(TEXT("Parting, they are not struck again"), FKerbsideContact::Blow(A, B, FVector2D(230.0, 0.0), FVector2D(-1.0, 0.0), Closing)); }
    { FKerbsideBody2D A = Of(0.0, 1500.0, 1400.0), W = Of(330.0, 1.0, 0.0); W.bFixed = true;
      FKerbsideContact::Blow(A, W, FVector2D(230.0, 0.0), FVector2D(-1.0, 0.0), Closing);
      TestTrue(TEXT("Off a wall it comes back at a walk"), A.Velocity.X < 0.0 && A.Velocity.X > -200.0); }
    { FKerbsideBody2D A = Of(0.0, 1500.0, 1400.0), W = Of(330.0, 1.0, 0.0); W.bFixed = true;
      FKerbsideContact::Blow(A, W, FVector2D(230.0, 70.0), FVector2D(-1.0, 0.0), Closing);
      TestTrue(TEXT("A pole off its middle turns it round the pole"), A.Spin > .3 && A.Spin < 12.0 && A.Velocity.X > -200.0); }
    // The cars themselves, foot down into one standing and then into a wall: never further in than bumpers touch, and the other one goes ahead of it.
    for (const bool bWall : { false, true })
    {
        const UWorld::InitializationValues Init = UWorld::InitializationValues().AllowAudioPlayback(false).CreateNavigation(false).CreateAISystem(false).RequiresHitProxies(false).CreatePhysicsScene(true).ShouldSimulatePhysics(true);
        UWorld* World = UWorld::CreateWorld(EWorldType::Game, false, NAME_None, nullptr, true, ERHIFeatureLevel::Num, &Init);
        if (!TestNotNull(TEXT("A world"), World)) return false;
        GEngine->CreateNewWorldContext(EWorldType::Game).SetCurrentWorld(World);
        FActorSpawnParameters Params; Params.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AlwaysSpawn;
        AKerbsideCar* Mine = World->SpawnActor<AKerbsideCar>(AKerbsideCar::StaticClass(), FTransform(FVector(0.0, 0.0, 300.0)), Params);
        AActor* Other = nullptr; double Reach = 440.0;
        if (bWall)
        {
            Other = World->SpawnActor<AActor>(); UBoxComponent* Box = NewObject<UBoxComponent>(Other); Other->SetRootComponent(Box);
            Box->SetBoxExtent(FVector(20.0, 800.0, 400.0)); Box->SetCollisionProfileName(TEXT("BlockAll")); Box->RegisterComponent(); Other->SetActorLocation(FVector(600.0, 0.0, 300.0)); Reach = 240.0;
        }
        else Other = World->SpawnActor<AKerbsideCar>(AKerbsideCar::StaticClass(), FTransform(FVector(600.0, 30.0, 300.0)), Params);
        if (TestNotNull(TEXT("A car"), Mine) && TestNotNull(TEXT("and what it is driven into"), Other))
        {
            CastChecked<UBoxComponent>(Mine->GetRootComponent())->SetBoxExtent(FVector(220.0, 90.0, 50.0));
            FKerbsideBody2D Going = Mine->Lies(); double Nearest = UE_BIG_NUMBER;
            for (int32 I = 0; I < 90; ++I)
            {
                Going.Velocity = FVector2D(900.0, 0.0); Going.Ahead = Mine->Lies().Ahead; Going.Spin = 0.0; Mine->Struck(Going);   // (your foot down all the while)
                Mine->Tick(1.f / 60.f); if (AKerbsideCar* Car = Cast<AKerbsideCar>(Other)) Car->Tick(1.f / 60.f);
                Nearest = FMath::Min(Nearest, Other->GetActorLocation().X - Mine->GetActorLocation().X);
            }
            TestTrue(FString::Printf(TEXT("%s: never further in than bumpers touch (%.0f cm between their middles)"), bWall ? TEXT("A wall") : TEXT("A car"), Nearest), Nearest > Reach - FKerbsideContact::Let - 2.0 && Nearest < Reach + 60.0);
            if (!bWall) TestTrue(TEXT("It is pushed on ahead"), Other->GetActorLocation().X > 700.0);
            // A blow is on it in the tick it is felt, goes in, stays when nobody has answered yet, and is not for ever this one's word.
            if (UKerbsideCarMarks* Marks = bWall ? UKerbsideCarMarks::In(World) : nullptr)
            {
                FKerbsideCarShell Shell; Shell.Wide = 1.9;
                FKerbsideMeeting M; M.At = FVector2D(2.4, 0.0); M.Way = FVector2D(-1.0, 0.0); M.Hard = 15.0;
                FKerbsideLanded Mine2, Theirs;
                TestTrue(TEXT("Fifteen meters a second into a wall leaves something"), FKerbsideCarCrush::Meet(M, Shell, nullptr, Mine2, Theirs) && Mine2.Zone == 0 && Mine2.Depth > .2);
                TestTrue(TEXT("It is this car's first blow"), Marks->Blow(TEXT("t"), Shell, Mine2, M.Hard) == 1 && Marks->IsFresh(TEXT("t")));
                TestTrue(TEXT("not all of it at once"), Marks->HarmOf(TEXT("t")) && !Marks->HarmOf(TEXT("t"))->Marks.Num());
                World->TimeSeconds += .4; Marks->Grow();
                TestTrue(TEXT("but before half a second is over"), Marks->HarmOf(TEXT("t"))->Marks.Num() > 0 && Marks->IsFresh(TEXT("t")));
                World->TimeSeconds += 5.0;
                TestFalse(TEXT("and never confirmed it is not kept"), Marks->IsFresh(TEXT("t")));
            }
        }
        GEngine->DestroyWorldContext(World); World->DestroyWorld(false);
    }
    TArray<FFloat16> Row, Back;
    Row.SetNumZeroed(UKerbsideCarMarks::Wide * UKerbsideCarMarks::High * 4); Row[5] = FFloat16(.25f);
    TestTrue(TEXT("A car's line is read as it was sent"), UKerbsideCarMarks::ReadRow(FBase64::Encode(reinterpret_cast<const uint8*>(Row.GetData()), Row.Num() * sizeof(FFloat16)), Back) && Back.Num() == Row.Num() && Back[5].GetFloat() == .25f);
    TestFalse(TEXT("and half a line is none"), UKerbsideCarMarks::ReadRow(TEXT("AAAA"), Back));
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideSteadyPicture, "Kerbside.World.SteadyPicture",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)
bool FKerbsideSteadyPicture::RunTest(const FString& Parameters)
{
    const auto Is = [](const TCHAR* Name) { const IConsoleVariable* V = IConsoleManager::Get().FindConsoleVariable(Name); return V ? V->GetFloat() : -99.f; };
    const TCHAR* Clouds = TEXT("r.VolumetricRenderTarget.Mode"); const TCHAR* InTime = TEXT("r.TSR.ShadingRejection.Flickering.AdjustToFrameRate");
    const int32 Before = FKerbsideSteady::Now();
    FKerbsideSteady::Apply(0);
    const float Own = Is(Clouds), OwnTime = Is(InTime);
    FKerbsideSteady::Apply(FKerbsideSteady::Usual);
    TestEqual(TEXT("The clouds fill in every pixel of the sky"), Is(Clouds), 2.f);
    TestEqual(TEXT("A flicker is counted in frames"), Is(InTime), 0.f);
    TestTrue(TEXT("Thin things by depth only when asked for"), Is(TEXT("r.TSR.ThinGeometryDetection")) <= 0.f);
    FKerbsideSteady::Apply(0);
    TestEqual(TEXT("Switched off, the engine has its own back"), Is(Clouds), Own);
    TestEqual(TEXT("both of them"), Is(InTime), OwnTime);
    FKerbsideSteady::Apply(Before);
    // A wire that comes and goes in six frames of ten: held at sixty, let go at thirty and under, as the engine has it.
    TestTrue(TEXT("At sixty it was held"), FKerbsideSteady::HoldOn(.6f, 60.f, false) > .6f);
    TestTrue(TEXT("at thirty hardly"), FKerbsideSteady::HoldOn(.6f, 30.f, false) < .15f);
    TestTrue(TEXT("at twenty-five not at all"), FKerbsideSteady::HoldOn(.6f, 25.f, false) < .01f);
    TestTrue(TEXT("Now at any of them"), FKerbsideSteady::HoldOn(.6f, 25.f, true) > .6f);
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideGrassKeepsUp, "Kerbside.World.GrassKeepsUp",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)
bool FKerbsideGrassKeepsUp::RunTest(const FString& Parameters)
{
    // Walking, running and in a car at full speed, at 60 and at 30 frames a second: laid as Tick lays them, no level ever
    // stands further behind the eye than it was laid past its ring.
    for (const double Speed : {150., 600., 3100.}) for (const double Fps : {60., 30.})
    {
        FVector Laid[6], Eye = FVector::ZeroVector;
        for (FVector& At : Laid) At = Eye;
        double Worst = 0.; int32 Fills = 0, Frames = 0;
        for (; Frames < 600; ++Frames)
        {
            Eye.X += Speed / Fps;
            for (int32 K = 0; K < 3; ++K)
            {
                double Ratio = 0.;
                const int32 Level = AKerbsideGrassField::Due(Eye, Laid, Speed, Ratio);
                if (Level < 0 || (K && Ratio < 1.)) break;
                Laid[Level] = Eye + FVector(FMath::Min(Speed * .15, AKerbsideGrassField::StepAt(Level, Speed) * .6), 0., 0.);
                ++Fills;
            }
            for (int32 Level = 0; Level < 6; ++Level) Worst = FMath::Max(Worst, FVector::Dist(Eye, Laid[Level]) / AKerbsideGrassField::StepAt(Level, Speed));
        }
        TestTrue(FString::Printf(TEXT("At %.0f cm/s and %.0f frames no ring falls behind (%.2f of its step)"), Speed, Fps, Worst), Worst <= 1.);
        TestTrue(FString::Printf(TEXT("At %.0f cm/s and %.0f frames %.2f levels a frame"), Speed, Fps, double(Fills) / Frames), Fills <= Frames * 2);
    }
    TestEqual(TEXT("Standing still it is as it was"), AKerbsideGrassField::StepAt(0, 0.), 60.);
    return true;
}

#if WITH_EDITOR   // (where an actor streams is asked in the editor alone; the packed app is built from these files too)
IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideGrassPlace, "Kerbside.World.GrassPlace",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)
bool FKerbsideGrassPlace::RunTest(const FString& Parameters)
{
    // Two sods, 1.2 km west of the origin: the field streams where they are, not at the origin.
    TArray<uint8> Sods; Sods.SetNumZeroed(2 * AKerbsideGrassField::SodBytes);
    const int16 At[2][2] = {{-2400, -900}, {-2300, -890}};
    for (int32 K = 0; K < 2; ++K) FMemory::Memcpy(Sods.GetData() + K * AKerbsideGrassField::SodBytes, At[K], 4);
    const FString File = FPaths::CreateTempFilename(*FPaths::ProjectSavedDir(), TEXT("sods"));
    TestTrue(TEXT("Written"), FFileHelper::SaveArrayToFile(Sods, *File));
    AKerbsideGrassField* Field = NewObject<AKerbsideGrassField>(GetTransientPackage());
    UStaticMesh* Mesh = NewObject<UStaticMesh>(GetTransientPackage());
    TArray<UStaticMesh*> Meshes; Meshes.Init(Mesh, AKerbsideGrassField::LevelCount);
    TArray<float> Reaches; Reaches.Init(100.f, AKerbsideGrassField::LevelCount);
    TestEqual(TEXT("Both are held"), Field->PlantSods(Meshes, Reaches, nullptr, File), 2);
    FBox Runtime, Editor; Field->GetStreamingBounds(Runtime, Editor);
    TestEqual(TEXT("West edge"), Runtime.Min.X, -120000.0, 1.0);
    TestEqual(TEXT("East edge"), Runtime.Max.X, -115000.0, 1.0);
    IFileManager::Get().Delete(*File);
    return true;
}
#endif

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideHomeFromAboveTest, "Kerbside.Home.FromAbove", EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)
bool FKerbsideHomeFromAboveTest::RunTest(const FString&)
{
    UKerbsideHomeEditor::FView V;
    V.Eye = FVector(1000.0, -400.0, 2300.0); V.Yaw = -97.0; V.Focal = 2460.0; V.Middle = FVector2D(800.0, 450.0);
    const FVector At(1210.0, -520.0, 80.0);
    TestTrue(TEXT("Pointed at is where it is"), UKerbsideHomeEditor::ToWorld(V, UKerbsideHomeEditor::ToScreen(V, At), At.Z).Equals(FVector2D(At), .01));
    V.Yaw = -90.0;
    TestTrue(TEXT("East is right"), UKerbsideHomeEditor::ToScreen(V, FVector(1100.0, -400.0, 0.0)).X > 800.0);
    TestTrue(TEXT("North is up"), UKerbsideHomeEditor::ToScreen(V, FVector(1000.0, -500.0, 0.0)).Y < 450.0);
    const TArray<FVector2D> L = { { 0.0, 0.0 }, { 100.0, 0.0 }, { 100.0, 40.0 }, { 40.0, 40.0 }, { 40.0, 100.0 }, { 0.0, 100.0 } };
    TestEqual(TEXT("The rooms' own floor is taken"), UKerbsideHomeEditor::RoomFloor(992.5, 993.5, true), 993.5);
    TestEqual(TEXT("The ground under the house is not"), UKerbsideHomeEditor::RoomFloor(468.9, 440.2, false), 469.9);
    TestEqual(TEXT("Nor a table in the way"), UKerbsideHomeEditor::RoomFloor(468.9, 510.0, true), 469.9);
    // Slantwise: what is asked of the floor under the pointer is what is drawn there, all over the picture and at any height.
    {
        using FHome = UKerbsideHomeEditor;
        const FVector2D Up = FVector2D(.6, -.8), Right(-Up.Y, Up.X);
        const TArray<FVector2D> Room = { Up * 0.0, Right * 600.0, Right * 600.0 + Up * 400.0, Up * 400.0 };
        TArray<FVector> Points;
        for (const FVector2D& P : Room) { Points.Emplace(P, 1000.0); Points.Emplace(P, 1270.0); }
        const FBox2D Free(FVector2D(190.0, 118.0), FVector2D(1410.0, 562.0));
        const FHome::FView S = FHome::Fit(Points, Up, Free, 2462.0, 1000.0);
        FBox2D Got(ForceInit);
        for (const FVector& P : Points) Got += FHome::ToScreen(S, P);
        TestTrue(TEXT("The room is in the picture, and fills it"), Free.ExpandBy(1.0).IsInside(Got) && (Got.GetSize().X > Free.GetSize().X * .98 || Got.GetSize().Y > Free.GetSize().Y * .98));
        const FVector Mid((Right * 300.0 + Up * 200.0).X, (Right * 300.0 + Up * 200.0).Y, 1000.0);
        TestEqual(TEXT("From 51 degrees over the floor"), FMath::RadiansToDegrees(FMath::Atan2(S.Eye.Z - Mid.Z, FVector2D::Distance(FVector2D(S.Eye), FVector2D(Mid)))), 51.0, .1);
        TestTrue(TEXT("What is further off is higher in the picture, and what is high leans that way"), FHome::ToScreen(S, FVector(Up * 400.0, 1000.0)).Y < FHome::ToScreen(S, FVector(Up * 0.0, 1000.0)).Y && FHome::ToScreen(S, Mid + FVector(0.0, 0.0, 200.0)).Y < FHome::ToScreen(S, Mid).Y);
        // (The ray itself, from the eye through that point of the picture, and where it goes through the floor.)
        for (double X = 200.0; X < 1400.0; X += 150.0) for (double Y = 120.0; Y < 560.0; Y += 70.0)
        {
            const FVector2D On((X - S.Middle.X) / S.Focal, (Y - S.Middle.Y) / S.Focal);
            const FVector Ray(Right.X * On.X - Up.X * On.Y, Right.Y * On.X - Up.Y * On.Y, -1.0), Hit = S.Eye + Ray * (S.Eye.Z - 1000.0);
            if (!FHome::ToWorld(S, FVector2D(X, Y), 1000.0).Equals(FVector2D(Hit), .01)) { AddError(FString::Printf(TEXT("the floor under %.0f, %.0f is missed"), X, Y)); break; }
        }
        const TArray<FVector2D> Box = { FVector2D(Mid) - Right * 30.0 - Up * 30.0, FVector2D(Mid) + Right * 30.0 - Up * 30.0, FVector2D(Mid) + Right * 30.0 + Up * 30.0, FVector2D(Mid) - Right * 30.0 + Up * 30.0 };
        TestEqual(TEXT("Its top is met at its top"), FHome::Meets(S, FHome::ToScreen(S, Mid + FVector(0.0, 0.0, 180.0)), Box, 1000.0, 1180.0), 1180.0, .01);
        TestEqual(TEXT("Its front half way up"), FHome::Meets(S, FHome::ToScreen(S, FVector(FVector2D(Mid) - Up * 30.0, 1090.0)), Box, 1000.0, 1180.0), 1090.0, .01);
        TestTrue(TEXT("The floor before it is not it"), FHome::Meets(S, FHome::ToScreen(S, FVector(FVector2D(Mid) - Up * 45.0, 1000.0)), Box, 1000.0, 1180.0) < 1000.0);
        // The wall behind the room in hand stands whole, with what hangs on it; every other ends low, those of the next room too.
        TArray<FHome::FSide> Sides = FHome::Sides(Room, Up, true, true);
        TArray<FVector2D> Next = Room;
        for (FVector2D& P : Next) P += Up * 410.0;
        Sides.Append(FHome::Sides(Next, Up, false, true));
        TestTrue(TEXT("The eye stands on the near wall's side"), FVector2D::Distance(FVector2D(S.Eye), Right * 300.0) < FVector2D::Distance(FVector2D(S.Eye), Right * 300.0 + Up * 400.0));
        for (const FHome::FSide& One : FHome::Sides(Room, Up, true, true)) TestTrue(TEXT("A side faces into its room"), FHome::InRing(Room, (One.A + One.B) * .5 + One.In * 5.0));
        TestFalse(TEXT("The near wall ends low"), FHome::IsWhole(Sides, Right * 300.0 - Up * 5.0));
        TestTrue(TEXT("The far wall is whole"), FHome::IsWhole(Sides, Right * 300.0 + Up * 405.0) && FHome::IsWhole(Sides, Right * 300.0 + Up * 396.0));
        TestFalse(TEXT("A side wall ends low"), FHome::IsWhole(Sides, Right * 605.0 + Up * 200.0));
        TestFalse(TEXT("The next room's far wall ends low"), FHome::IsWhole(Sides, Right * 300.0 + Up * 812.0));
        TestFalse(TEXT("The whole floor: all of them end low"), FHome::IsWhole(FHome::Sides(Room, Up, true, false), Right * 300.0 + Up * 405.0));
        for (const FHome::FSide& One : FHome::Sides(Room, Up, false, true, false, true)) TestEqual(TEXT("Stairs are left beside their walls"), One.Keep, -1);
        // A toilet in the middle of an office: the wall of it that would hide the office behind ends low, yet what hangs there is shown; in
        // the toilet itself its far wall is whole.
        const TArray<FVector2D> Small = { Right * 200.0 + Up * 150.0, Right * 300.0 + Up * 150.0, Right * 300.0 + Up * 250.0, Right * 200.0 + Up * 250.0 };
        TestTrue(TEXT("One room in another"), FHome::IsWithin(Small, Room) && !FHome::IsWithin(Room, Small) && !FHome::IsWithin(Next, Room));
        TArray<FHome::FSide> Both = FHome::Sides(Room, Up, false, true);
        Both.Append(FHome::Sides(Small, Up, false, true, true)); Both.Append(FHome::Sides(Small, Up, true, true));
        TestTrue(TEXT("Its far wall is whole while it is in hand"), FHome::IsWhole(Both, Right * 250.0 + Up * 247.0));
        const TArray<FVector2D> Bent = { Up * 0.0, Right * 600.0, Right * 600.0 + Up * 600.0, Up * 600.0, Up * 400.0, Right * 400.0 + Up * 400.0, Right * 400.0 + Up * 150.0, Up * 150.0 };
        const TArray<FHome::FSide> Round = FHome::Sides(Bent, Up, true, true);
        TestFalse(TEXT("A room that goes round a stairwell is not hidden by it"), FHome::IsWhole(Round, Right * 200.0 + Up * 150.0));
        TestTrue(TEXT("What hangs there is to be got at"), FHome::IsWhole(Round, Right * 200.0 + Up * 150.0, true));
        TestTrue(TEXT("Its outer wall is whole"), FHome::IsWhole(Round, Right * 200.0 + Up * 600.0));
        TestEqual(TEXT("The outline round eight corners"), FHome::Round({ { 0, 0 }, { 4, 0 }, { 4, 4 }, { 0, 4 }, { 1, 1 }, { 2, 2 } }).Num(), 4);
    }
    TestTrue(TEXT("In its foot"), UKerbsideHomeEditor::InRing(L, FVector2D(80.0, 20.0)));
    TestFalse(TEXT("Not in its corner"), UKerbsideHomeEditor::InRing(L, FVector2D(80.0, 80.0)));
    TArray<double, TInlineAllocator<16>> X;
    UKerbsideHomeEditor::Across(L, 60.0, X);
    TestTrue(TEXT("Its stem is forty wide"), X.Num() == 2 && FMath::IsNearlyEqual(X[1] - X[0], 40.0));
    // A model the import turned a quarter round stands as one that it did not.
    const FVector Own(30.0, 10.0, 5.0), Scale(1.5, -.8, 2.0);
    const FVector Straight = UKerbsideHomeEditor::Stand(At, 33.f, Scale, 0.f).TransformPosition(Own), Turned = UKerbsideHomeEditor::Stand(At, 33.f, Scale, 90.f).TransformPosition(FRotator(0.f, -90.f, 0.f).RotateVector(Own));
    TestTrue(TEXT("Whichever way it came in"), Straight.Equals(Turned, .01));
    const TArray<FVector2D> Line = UKerbsideTutorial::Along({ { 0.0, 0.0 }, { 100.0, 0.0 }, { 100.0, 50.0 } }, 25.0);
    TestEqual(TEXT("A point every quarter metre, a corner once"), Line.Num(), 7);
    TestEqual(TEXT("What is behind is not drawn"), UKerbsideTutorial::Ahead(Line, FVector2D(52.0, 8.0)), 4);
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideWhoTest, "Kerbside.World.WhoYouAre",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)
bool FKerbsideWhoTest::RunTest(const FString& Parameters)
{
    using EKept = FKerbsidePerson::EKept;
    {
        const auto Open = [](float) { return false; };
        const FVector2D Here(100.0, 200.0);
        TestEqual(TEXT("Nothing in the way: as you stand"), UKerbsideWho::FreeYaw(Here, 30.f, 350.f, 60.f, {}, Open), 30.f);
        // A tree two metres ahead, its leaves a metre round: turned, and no further than it takes.
        const TArray<FVector> Tree = { FVector(100.0 + 200.0 * FMath::Cos(FMath::DegreesToRadians(30.0)), 200.0 + 200.0 * FMath::Sin(FMath::DegreesToRadians(30.0)), 100.0) };
        const float Way = UKerbsideWho::FreeYaw(Here, 30.f, 350.f, 60.f, Tree, Open), Round = FMath::Abs(FRotator::NormalizeAxis(Way - 30.f));
        TestTrue(TEXT("A tree in the way: turned past it"), Round >= 22.f && Round <= 90.f);
        // The same with leaves so wide that you stand in them yourself: still not through the stem.
        const float Under = FMath::Abs(FRotator::NormalizeAxis(UKerbsideWho::FreeYaw(Here, 30.f, 350.f, 60.f, { FVector(Tree[0].X, Tree[0].Y, 230.0) }, Open) - 30.f));
        TestTrue(TEXT("Under a tree: turned from it"), Under >= 67.f);
        TestTrue(TEXT("Not at a wall"), FMath::Abs(FRotator::NormalizeAxis(UKerbsideWho::FreeYaw(Here, 30.f, 350.f, 60.f, {}, [](float W) { return FMath::Abs(FRotator::NormalizeAxis(W - 30.f)) < 50.f; }) - 30.f)) >= 50.f);
        TestEqual(TEXT("Walls all round: as you stand"), UKerbsideWho::FreeYaw(Here, 30.f, 350.f, 60.f, {}, [](float) { return true; }), 30.f);
    }
    TestEqual(TEXT("A name without its blanks"), UKerbsideWho::NameFrom(TEXT("  Robin   Lee ")), FString(TEXT("Robin Lee")));
    TestTrue(TEXT("One letter is none"), UKerbsideWho::NameFrom(TEXT(" x ")).IsEmpty());
    TestTrue(TEXT("No longer than it may be"), UKerbsideWho::NameFrom(FString::ChrN(50, TEXT('a'))).Len() == UKerbsideWho::NameMost);
    // Kept and read again, with what this version does not know.
    FKerbsidePerson P, Q;
    TestTrue(TEXT("Read"), FKerbsidePerson::Read(TEXT("{\"v\":2,\"sex\":\"male\",\"name\":\"Zo\u00eb O'Neil\",\"skin\":\"#4a2c1c\",\"age\":61,\"shape\":{\"JawWidth\":0.4,\"Later\":-7},\"tattoo\":{\"arm\":3}}"), P) == EKept::Ours);
    P.Shape.Add(TEXT("NoseWidth"), -.25f);
    TestTrue(TEXT("Kept and read again"), FKerbsidePerson::Read(P.Written(), Q) == EKept::Ours);
    TestTrue(TEXT("the same person"), Q.bMale && Q.Name == P.Name && Q.Skin == TEXT("#4a2c1c") && Q.Age == 61.f && FMath::IsNearlyEqual(Q.Of(TEXT("JawWidth")), .4f, .001f) && FMath::IsNearlyEqual(Q.Of(TEXT("NoseWidth")), -.25f, .001f));
    TestEqual(TEXT("a slider no further than it goes"), Q.Of(TEXT("Later")), -1.f);
    TestTrue(TEXT("what is not known stays"), Q.Written().Contains(TEXT("\"tattoo\":{\"arm\":3}")));
    TestTrue(TEXT("1.2.0 finds a look and a name in it"), Q.Written().Contains(TEXT("\"look\":\"male_0")));
    // Each of the nine looks of 1.2.0 is somebody now, and nobody is asked again.
    TestEqual(TEXT("Nine looks"), FKerbsidePerson::Looks().Num(), 9);
    for (const FString& Look : FKerbsidePerson::Looks())
    {
        TestTrue(Look, FKerbsidePerson::Read(FString::Printf(TEXT("{\"v\":1,\"look\":\"%s\",\"name\":\"Robin\"}"), *Look), P) == EKept::Older);
        TestTrue(Look + TEXT(" keeps the name, the sex and a face"), P.Name == TEXT("Robin") && P.bMale == Look.StartsWith(TEXT("male")) && P.Shape.Num() > 5);
        TestTrue(Look + TEXT(" still goes by it in 1.2.0"), P.Written().Contains(TEXT("\"look\":\"") + Look));
    }
    TestTrue(TEXT("A look nobody knows is still somebody"), FKerbsidePerson::Read(TEXT("{\"v\":1,\"look\":\"male_44\",\"name\":\"Robin\"}"), P) == EKept::Older && P.bMale);
    TestTrue(TEXT("A later version's is kept"), FKerbsidePerson::Read(TEXT("{\"v\":9,\"sex\":\"female\",\"name\":\"Robin\",\"wings\":true}"), P) == EKept::Newer);
    TestTrue(TEXT("with its number and its wings"), P.Written().Contains(TEXT("\"v\":9")) && P.Written().Contains(TEXT("\"wings\":true")));
    for (const TCHAR* Broken : { TEXT(""), TEXT("{\"look\":"), TEXT("[]"), TEXT("{\"v\":1,\"look\":\"female_03\",\"name\":\" \"}"), TEXT("{\"v\":2,\"name\":\"Robin\"}") })
        TestTrue(FString::Printf(TEXT("Nobody in %s"), Broken), FKerbsidePerson::Read(Broken, P) == EKept::Nothing);
    // The files: the one beside the life, then the one in Epic's folder, where 1.1 had it.
    const FString Dir = FPaths::ProjectIntermediateDir() / TEXT("KerbsideWhoTest"), New = Dir / TEXT("new/player.json"), Old = Dir / TEXT("old/player.json");
    IFileManager& Files = IFileManager::Get();
    const auto Lay = [&](const TCHAR* InNew, const TCHAR* InOld) { Files.DeleteDirectory(*Dir, false, true); if (InNew) FFileHelper::SaveStringToFile(InNew, *New); if (InOld) FFileHelper::SaveStringToFile(InOld, *Old); };
    bool bAsk = false, bWrite = false;
    Lay(nullptr, nullptr);
    UKerbsideWho::FromFiles({ New, Old }, bAsk, bWrite);
    TestTrue(TEXT("Nobody anywhere is asked"), bAsk && !bWrite);
    Lay(nullptr, TEXT("{\"v\":1,\"look\":\"male_03\",\"name\":\"Robin\"}"));
    P = UKerbsideWho::FromFiles({ New, Old }, bAsk, bWrite);
    TestTrue(TEXT("In Epic's folder only: not asked, and brought over"), !bAsk && bWrite && P.Name == TEXT("Robin") && P.bMale);
    TestTrue(TEXT("written"), UKerbsideWho::Keep(New, P));
    P = UKerbsideWho::FromFiles({ New, Old }, bAsk, bWrite);
    TestTrue(TEXT("and the next start reads the new one"), !bAsk && !bWrite && P.Name == TEXT("Robin"));
    // Everybody begins again once: the person and the life go aside, whole, and the one after that is left alone.
    FFileHelper::SaveStringToFile(TEXT("{}"), *(Dir / TEXT("new/state/world.json")));
    FFileHelper::SaveStringToFile(TEXT("{}"), *(Dir / TEXT("new/homes/1.json")));
    TestTrue(TEXT("Begun again"), UKerbsideWho::StartOver(Dir / TEXT("new"), Old, 1));
    UKerbsideWho::FromFiles({ New, Old }, bAsk, bWrite);
    TestTrue(TEXT("asked, with no life, and the plans of houses as they were"), bAsk && !Files.DirectoryExists(*(Dir / TEXT("new/state"))) && Files.FileExists(*(Dir / TEXT("new/homes/1.json"))));
    TestTrue(TEXT("what was is kept"), Files.FileExists(*(Dir / TEXT("new/before 1/state/world.json"))) && Files.FileExists(*(Dir / TEXT("new/before 1/player.json"))) && Files.FileExists(*(Dir / TEXT("new/before 1/player-of-1.1.json"))));
    TestTrue(TEXT("somebody new"), UKerbsideWho::Keep(New, P));
    TestFalse(TEXT("is not sent back again"), UKerbsideWho::StartOver(Dir / TEXT("new"), Old, 1));
    TestTrue(TEXT("and is still there"), Files.FileExists(*New));
    Lay(nullptr, nullptr);
    TestFalse(TEXT("Nobody to begin again"), UKerbsideWho::StartOver(Dir / TEXT("new"), Old, 1));
    TestTrue(TEXT("and it is written down all the same"), Files.FileExists(*(Dir / TEXT("new/start.json"))));
    AddExpectedError(TEXT("cannot be read"), EAutomationExpectedErrorFlags::Contains, 0);
    Lay(TEXT("{\"v\":2,\"sex\":"), TEXT("{\"v\":1,\"look\":\"female_01\",\"name\":\"Robin\"}"));
    P = UKerbsideWho::FromFiles({ New, Old }, bAsk, bWrite);
    TestTrue(TEXT("The new one damaged, the old one whole: theirs"), !bAsk && bWrite && !P.bMale);
    Lay(TEXT("{\"v\":2,\"sex\":"), nullptr);
    UKerbsideWho::FromFiles({ New, Old }, bAsk, bWrite);
    TestTrue(TEXT("Damaged and nothing else: asked"), bAsk);
    UKerbsideWho::Keep(New, FKerbsidePerson::Start(true));
    TestTrue(TEXT("and the damaged one is put by"), Files.FileExists(*(Dir / TEXT("new/player-damaged.json"))));
    Lay(TEXT("{\"v\":9,\"name\":\"Robin\",\"body\":{}}"), nullptr);
    P = UKerbsideWho::FromFiles({ New, Old }, bAsk, bWrite);
    TestTrue(TEXT("A later version's: not asked, not written over"), !bAsk && !bWrite && P.Name == TEXT("Robin"));
    Files.DeleteDirectory(*Dir, false, true);
    // From the lightest skin to the deepest, and everything between.
    float Before = -1.f;
    for (const TCHAR* Tone : { TEXT("#f3d6c0"), TEXT("#c98e68"), TEXT("#8d5a3b"), TEXT("#331f15") }) { const float D = FKerbsidePerson::DepthOf(FKerbsidePerson::Colour(Tone, FLinearColor::Black)); TestTrue(Tone, D > Before || D == 1.f); Before = D; }
    // What a shop sells is there for the player's body too.
    for (const TCHAR* Piece : { TEXT("t_shirt"), TEXT("sweater"), TEXT("jeans"), TEXT("trousers"), TEXT("shorts"), TEXT("skirt"), TEXT("dress"), TEXT("summer_dress"), TEXT("sneakers"), TEXT("boots"), TEXT("plain_shirt"), TEXT("plain_shorts") })
        { FString Is, Dye; TestTrue(Piece, KerbsideDresser::FromShop(Piece, Is, Dye) && !Is.IsEmpty()); }
    { FString Is, Dye; TestFalse(TEXT("Your own clothes are no shop's"), KerbsideDresser::FromShop(TEXT("own_top"), Is, Dye)); }
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsidePointer, "Kerbside.World.PointerAndWalk",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)
bool FKerbsidePointer::RunTest(const FString& Parameters)
{
    const FBox2D Phone(FVector2D(100.0, 0.0), FVector2D(200.0, 300.0)), App(FVector2D(120.0, 40.0), FVector2D(160.0, 80.0));
    const TArray<AKerbsideHUD::FButton> Drawn = { { Phone, FString(), FString() }, { App, TEXT("press"), TEXT("app|maps") } };
    TestEqual(TEXT("What is drawn last is pressed"), AKerbsideHUD::ButtonAt(Drawn, FVector2D(130.0, 50.0))->Id, FString(TEXT("app|maps")));
    TestTrue(TEXT("The phone's glass is no button, and no street"), AKerbsideHUD::ButtonAt(Drawn, FVector2D(110.0, 200.0))->Act.IsEmpty());
    TestNull(TEXT("Anywhere else is the street"), AKerbsideHUD::ButtonAt(Drawn, FVector2D(10.0, 10.0)));
    TestEqual(TEXT("W goes where you look"), AKerbsideWalker::LookWay(1.f, 0.f, 30.f), 30.f, .01f);
    TestEqual(TEXT("D to its right"), AKerbsideWalker::LookWay(0.f, 1.f, 30.f), 120.f, .01f);
    TestEqual(TEXT("S back towards you"), FMath::Abs(AKerbsideWalker::LookWay(-1.f, 0.f, 0.f)), 180.f, .01f);
    TestEqual(TEXT("W and A between them"), AKerbsideWalker::LookWay(1.f, -1.f, 0.f), -45.f, .01f);
    float Off = 90.f, Time = 0.f;
    while (Off > 5.f && Time < 2.f) { Off -= AKerbsideWalker::TurnTo(Off, 0.f, .03f).X; Time += .03f; }
    TestTrue(TEXT("A quarter turn takes a third of a second or so"), Time > .15f && Time < .45f);
    TestTrue(TEXT("and turning about, the feet go first"), AKerbsideWalker::TurnTo(170.f, 0.f, .03f).Y < .1f);
    TestTrue(TEXT("never past it"), AKerbsideWalker::TurnTo(2.f, 0.f, .5f).X <= 2.f);
    TestEqual(TEXT("On a street's fall you stand between your feet"), AKerbsideWalker::StandsAt(100.f, 98.f, 102.f), 100.f);
    FVector Lag = FVector::ZeroVector;
    for (int32 K = 0; K < 200; ++K) { const float Dt = K % 3 ? .017f : .031f; Lag = AKerbsideWalker::Behind(Lag, FVector(400.0 * Dt, 0.0, 0.0), Dt, 10.f); if (K > 100) TestTrue(TEXT("The view keeps its distance at a walk, however uneven the frames"), FMath::Abs(Lag.X - 40.0) < .05); }
    TestEqual(TEXT("with one foot over a kerb, on the kerb"), AKerbsideWalker::StandsAt(15.f, 0.f, 15.f), 15.f);
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsidePhoneMap, "Kerbside.World.PhoneMap",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)
bool FKerbsidePhoneMap::RunTest(const FString& Parameters)
{
    FVector2D A(-300.0, 0.0), B(50.0, 0.0);
    TestTrue(TEXT("A street that comes in"), AKerbsidePlay::CutToSquare(A, B, 100.0));
    TestEqual(TEXT("is cut at the edge"), A.X, -100.0, .001);
    TestEqual(TEXT("and kept where it ends"), B.X, 50.0, .001);
    FVector2D C(-300.0, 200.0), D(300.0, 200.0);
    TestFalse(TEXT("One that goes by is not drawn"), AKerbsidePlay::CutToSquare(C, D, 100.0));
    FVector2D E(-300.0, -300.0), F(300.0, 300.0);
    TestTrue(TEXT("One right across"), AKerbsidePlay::CutToSquare(E, F, 100.0));
    TestEqual(TEXT("has both its ends on the edge"), E.X + F.X, 0.0, .001);
    FVector2D G(0.0, -300.0), K(0.0, 300.0);
    TestTrue(TEXT("The map is wider than it is high"), AKerbsidePlay::CutToBox(G, K, FVector2D(100.0, 60.0)));
    TestEqual(TEXT("and cut at its upper edge"), G.Y, -60.0, .001);
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideCornerMapTest, "Kerbside.World.CornerMap",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)
bool FKerbsideCornerMapTest::RunTest(const FString& Parameters)
{
    const FVector2D Standard(300.0, 186.0);
    {
        // The part the police look in: the whole circle, cut at the map's edge, all of the map, or none of it.
        const FBox2D Map(FVector2D(0.0, 0.0), FVector2D(300.0, 186.0));
        const auto Area = [](const TArray<FVector2D>& P) { double A = 0.0; for (int32 I = 0; I < P.Num(); ++I) A += FVector2D::CrossProduct(P[I], P[(I + 1) % P.Num()]) * .5; return FMath::Abs(A); };
        TestTrue(TEXT("A circle inside is a circle"), FMath::IsNearlyEqual(Area(KerbsideMapPicture::Round(FVector2D(150.0, 93.0), 50.0, Map)), UE_DOUBLE_PI * 2500.0, 120.0));
        TestTrue(TEXT("half over the edge, half of it"), FMath::IsNearlyEqual(Area(KerbsideMapPicture::Round(FVector2D(0.0, 93.0), 50.0, Map)), UE_DOUBLE_PI * 1250.0, 80.0));
        TestTrue(TEXT("round all the map, the map"), FMath::IsNearlyEqual(Area(KerbsideMapPicture::Round(FVector2D(150.0, 93.0), 900.0, Map)), 300.0 * 186.0, 1.0));
        TestEqual(TEXT("elsewhere, nothing"), KerbsideMapPicture::Round(FVector2D(-200.0, 93.0), 50.0, Map).Num(), 0);
        for (const FVector2D& P : KerbsideMapPicture::Round(FVector2D(290.0, 10.0), 80.0, Map)) TestTrue(TEXT("Nothing past the map's edge"), P.X <= 300.001 && P.Y >= -.001);
    }
    TestEqual(TEXT("Not pulled, it is its standard size"), FKerbsideCornerMap::SizeFor(Standard, Standard, 2.f), 1.f, .001f);
    TestEqual(TEXT("pulled half as far again, half as large again"), FKerbsideCornerMap::SizeFor(Standard * 1.5, Standard, 2.f), 1.5f, .001f);
    TestEqual(TEXT("never more than twice"), FKerbsideCornerMap::SizeFor(Standard * 5.0, Standard, 2.f), 2.f, .001f);
    TestEqual(TEXT("nor less than it was"), FKerbsideCornerMap::SizeFor(Standard * .2, Standard, 2.f), 1.f, .001f);
    TestTrue(TEXT("Straight up makes it larger too"), FKerbsideCornerMap::SizeFor(Standard + FVector2D(0.0, 200.0), Standard, 2.f) > 1.2f);
    TestEqual(TEXT("There is room for twice on a small screen"), FKerbsideCornerMap::LargestOn(FVector2D(1280.0, 720.0), .8f), 2.f, .001f);
    TestEqual(TEXT("and on a large one"), FKerbsideCornerMap::LargestOn(FVector2D(1920.0, 1080.0), 1.2f), 2.f, .001f);
    TestTrue(TEXT("not on a narrow one"), FKerbsideCornerMap::LargestOn(FVector2D(900.0, 900.0), 1.f) < 1.4f);

    FVector2D Off(400.0, -100.0);
    TestTrue(TEXT("A place off the map"), KerbsideMapPicture::Hold(Off, FVector2D(100.0, 60.0)));
    TestTrue(TEXT("is at its edge, on the side it is"), Off.Equals(FVector2D(100.0, -25.0), .001));
    FVector2D On(20.0, 10.0);
    TestFalse(TEXT("One on it is where it is"), KerbsideMapPicture::Hold(On, FVector2D(100.0, 60.0)));

    const FBox2D Room(FVector2D(0.0, 0.0), FVector2D(200.0, 100.0));
    TArray<KerbsideMapPicture::FStuck> Stuck = { { FVector2D(200.0, 0.0) }, { FVector2D(200.0, 2.0) }, { FVector2D(198.0, 0.0) } };
    KerbsideMapPicture::Spread(Stuck, 27.0, Room);
    TestEqual(TEXT("Held at the edge, the next one is along it"), Stuck[1].At.X, 200.0, .001);
    TestTrue(TEXT("The first pin stays"), Stuck[0].At.Equals(FVector2D(200.0, 0.0), .001));
    for (int32 I = 0; I < 3; ++I)
    {
        TestTrue(TEXT("Every pin is on the map"), Room.IsInsideOrOn(Stuck[I].At));
        for (int32 K = 0; K < I; ++K) TestTrue(TEXT("and none over another"), FVector2D::Distance(Stuck[I].At, Stuck[K].At) > 26.0);
    }

    TArray<FCanvasUVTri> Tris;
    KerbsideMapPicture::Strip(Tris, FVector2D(0.0, 0.0), FVector2D(10.0, 0.0), 2.0, FLinearColor::White);
    TestEqual(TEXT("A street is three bands of two triangles"), Tris.Num(), 6);
    TestEqual(TEXT("soft at its edge"), Tris[0].V0_Color.A, 0.f);
    TestEqual(TEXT("and on past its end by half its width"), Tris[0].V1_Pos.X, 12.0, .001);
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsidePhoneTyping, "Kerbside.World.PhoneTyping",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)
bool FKerbsidePhoneTyping::RunTest(const FString& Parameters)
{
    FString Text;
    TestFalse(TEXT("No blank to begin with"), AKerbsidePlay::TypeKey(Text, EKeys::SpaceBar, ' ', false));
    TestTrue(TEXT("A letter"), AKerbsidePlay::TypeKey(Text, EKeys::W, 'W', false));
    TestTrue(TEXT("a capital"), AKerbsidePlay::TypeKey(Text, EKeys::A, 'A', true));
    TestTrue(TEXT("a blank"), AKerbsidePlay::TypeKey(Text, EKeys::SpaceBar, ' ', false));
    TestFalse(TEXT("one is enough"), AKerbsidePlay::TypeKey(Text, EKeys::SpaceBar, ' ', false));
    TestTrue(TEXT("a number"), AKerbsidePlay::TypeKey(Text, EKeys::Two, '2', false));
    TestEqual(TEXT("are written"), Text, FString(TEXT("wA 2")));
    TestFalse(TEXT("An arrow writes nothing"), AKerbsidePlay::TypeKey(Text, EKeys::Up, 0, false));
    TestTrue(TEXT("Rubbed out"), AKerbsidePlay::TypeKey(Text, EKeys::BackSpace, 8, false));
    TestEqual(TEXT("from its end"), Text, FString(TEXT("wA ")));
    FString Full = FString::ChrN(40, TEXT('a'));
    TestFalse(TEXT("There is an end to it"), AKerbsidePlay::TypeKey(Full, EKeys::B, 'B', false));
    TestFalse(TEXT("A page from before the last press is not shown"), AKerbsidePlay::IsPageFor(4, 5, .2));
    TestTrue(TEXT("its own is"), AKerbsidePlay::IsPageFor(5, 5, .2));
    TestTrue(TEXT("and any, when no answer came"), AKerbsidePlay::IsPageFor(4, 5, 3.5));
    const FVector2D Size(1440.0, 810.0);
    TestEqual(TEXT("A place you see is pointed at where it is"), AKerbsidePlay::HoldOnScreen(FVector2D(700.0, 300.0), false, Size, 90.0).X, 700.0, .01);
    TestEqual(TEXT("one to the right at the right edge"), AKerbsidePlay::HoldOnScreen(FVector2D(4000.0, 405.0), false, Size, 90.0).X, 1350.0, .01);
    TestEqual(TEXT("one behind your left shoulder at the left"), AKerbsidePlay::HoldOnScreen(FVector2D(500.0, 405.0), true, Size, 90.0).X, 90.0, .01);
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsidePhoneIcons, "Kerbside.World.PhoneIcons",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)
bool FKerbsidePhoneIcons::RunTest(const FString& Parameters)
{
    KerbsideIcons::FLines Lines;
    for (const FString& Name : KerbsideIcons::Names())
    {
        TestTrue(FString::Printf(TEXT("%s is written right"), *Name), KerbsideIcons::Parse(KerbsideIcons::Path(Name), Lines));
        for (const TArray<FVector2D>& Run : Lines) for (const FVector2D& P : Run) if (P.GetMin() < .9 || P.GetMax() > 23.1) { AddError(FString::Printf(TEXT("%s goes out of its box"), *Name)); break; }
    }
    TestFalse(TEXT("Nonsense is no picture"), KerbsideIcons::Parse(TEXT("M 3 L"), Lines));
    TestNull(TEXT("nor is one nobody drew"), KerbsideIcons::Path(TEXT("KC")));
    KerbsideIcons::Parse(TEXT("M 2 12 L 22 12"), Lines);
    TestEqual(TEXT("On a line it is whole"), KerbsideIcons::Cover(Lines, FVector2D(12.0, 12.0), 1.0, .5), 1.f);
    TestEqual(TEXT("off it nothing"), KerbsideIcons::Cover(Lines, FVector2D(12.0, 16.0), 1.0, .5), 0.f);
    TestEqual(TEXT("at its edge half"), KerbsideIcons::Cover(Lines, FVector2D(12.0, 13.0), 1.0, .5), .5f, .01f);
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideWheels, "Kerbside.World.CarWheels",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)
bool FKerbsideWheels::RunTest(const FString& Parameters)
{
    FKerbsideWheel Front;
    Front.Hub = FVector(80.0, -140.0, 35.0); Front.Radius = 35.f; Front.bFront = true;
    FKerbsideWheel Rear = Front;
    Rear.Hub.Y = 130.0; Rear.bFront = false;
    const FTransform Turned = AKerbsideLiveCity::WheelTurn(Front, .3f, .2f);
    TestTrue(TEXT("A wheel turns about its hub"), Turned.TransformPosition(Front.Hub).Equals(Front.Hub, .001));
    // (The model's front is -Y: rolling on, the top of a wheel goes that way.)
    const FVector Top = AKerbsideLiveCity::WheelTurn(Rear, .3f, .5f).TransformPosition(Rear.Hub + FVector(0.0, 0.0, 35.0));
    TestTrue(TEXT("Its top goes forward"), Top.Y < Rear.Hub.Y - 5.0);
    TestEqual(TEXT("and a back wheel is not steered"), Top.X, Rear.Hub.X, .001);
    const float Base = AKerbsideLiveCity::WheelbaseOf({ Front, Rear, FKerbsideWheel() });
    TestEqual(TEXT("Its axles are as far apart as their hubs"), Base, 270.f, .001f);
    TestEqual(TEXT("Straight on, its wheels are straight"), AKerbsideLiveCity::SteerFor(0.f, 30.f, Base), 0.f);
    TestTrue(TEXT("Turning right they point right"), AKerbsideLiveCity::SteerFor(2.f, 60.f, Base) > 0.f);
    TestTrue(TEXT("and backing round the same way, left"), AKerbsideLiveCity::SteerFor(2.f, -60.f, Base) < 0.f);
    TestTrue(TEXT("but never further than they go"), AKerbsideLiveCity::SteerFor(90.f, 10.f, Base) < .63f);
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideActs, "Kerbside.World.Acts",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)
bool FKerbsideActs::RunTest(const FString& Parameters)
{
    bool bHolds = false;
    TestTrue(TEXT("A fall is had once"), UKerbsideGaitAnim::PlaysOnce(TEXT("Fall"), bHolds));
    TestTrue(TEXT("And they stay down"), bHolds);
    TestTrue(TEXT("A blow is had once"), UKerbsideGaitAnim::PlaysOnce(TEXT("PunchCross"), bHolds));
    TestFalse(TEXT("And is over"), bHolds);
    TestTrue(TEXT("A box is set down from where it is carried"), UKerbsideGaitAnim::StartsAt(TEXT("SetDown")) > 1.f && UKerbsideGaitAnim::StartsAt(TEXT("LiftBox")) == 0.f);
    TestFalse(TEXT("Hands stay up"), UKerbsideGaitAnim::PlaysOnce(TEXT("HandsUp"), bHolds));
    const TArray<FString> Folders = FKerbsideGaitClips::Folders(TEXT("/Game/KerbsideRuntime/People/male_01/looks/male_01_2/male_01_2/SkeletalMeshes/male_01_2"));
    TestTrue(TEXT("An outfit's clips are found with the person whose it is"), Folders.Contains(TEXT("/Game/KerbsideRuntime/People/male_01")));
    TestEqual(TEXT("and its own folder is looked in first"), Folders[0], FString(TEXT("/Game/KerbsideRuntime/People/male_01/looks/male_01_2/male_01_2/SkeletalMeshes")));
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideShopPointing, "Kerbside.World.ShopPointing",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)
bool FKerbsideShopPointing::RunTest(const FString& Parameters)
{
    // Three on a shelf ahead, one far behind it, one not come in yet (no size).
    const TArray<FVector> Middles = { FVector(150, -30, 120), FVector(150, 0, 120), FVector(150, 30, 120), FVector(900, 0, 120), FVector(100, 0, 120) };
    const TArray<float> Radii = { 12.f, 12.f, 12.f, 12.f, 0.f };
    const FVector Eye(-200, 0, 120), Me(0, 0, 100);
    const auto At = [&](const FVector& To, const TSet<int32>& Gone) { return UKerbsideShopFloor::Pointed(Middles, Radii, Gone, Eye, (To - Eye).GetSafeNormal(), Me, UKerbsideShopFloor::ReachCm); };
    TestEqual(TEXT("The one looked at"), At(Middles[1], {}), 1);
    TestEqual(TEXT("and the one beside it"), At(Middles[2], {}), 2);
    TestEqual(TEXT("One taken is not there to point at, nor the one out of reach behind it"), At(Middles[1], { 1 }), static_cast<int32>(INDEX_NONE));
    TestEqual(TEXT("Between things is nothing"), At(FVector(150, 0, 200), {}), static_cast<int32>(INDEX_NONE));
    TestTrue(TEXT("A full bag is the heavier"), UKerbsideShopFloor::BagKg(1.f) > UKerbsideShopFloor::BagKg(0.f) + 3.f);
    const FVector Foot = FVector(0, -13, 140) + UKerbsideShopFloor::Hangs() * 60.0;   // (a shoulder, and the middle of the bag on its strap)
    TestTrue(TEXT("It hangs outside the hip"), Foot.Y < -20.0);
    TestTrue(TEXT("and behind the arm"), Foot.X < -8.0);
    TestTrue(TEXT("A sweater lifts the strap"), UKerbsideShopFloor::IsThick(TEXT("female_01"), TEXT("sweater")) && UKerbsideShopFloor::Seat(true).X > UKerbsideShopFloor::Seat(false).X);
    TestFalse(TEXT("a shirt over one's own sweater does not"), UKerbsideShopFloor::IsThick(TEXT("female_02"), TEXT("t_shirt")));
    // (A slab on a rail that stands askew: 3 cm thick, half a metre long.)
    const FVector Slab(1000, 500, 115), Half(1.9, 21.4, 42), Along = FRotator(0.f, 120.f, 0.f).Vector();
    TestTrue(TEXT("The end of a slab is in its box"), UKerbsideMeshCuts::Holds(Slab, Half, 30.f, Slab + Along * 21.0 + FVector(0, 0, 41)));
    TestFalse(TEXT("the rail's own end is not"), UKerbsideMeshCuts::Holds(Slab, Half, 30.f, Slab + FRotator(0.f, 30.f, 0.f).Vector() * 60.0 + FVector(0, 0, 40)));
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideWireSpokes, "Kerbside.World.WireSpokes",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)
bool FKerbsideWireSpokes::RunTest(const FString& Parameters)
{
    // A wire between two poles as the export makes it: three sides, each of two triangles, 1.3 cm from the middle to a corner.
    const FVector3f A(2000.f, -300.f, 640.f), B(2310.f, -180.f, 610.f), Way = (B - A).GetSafeNormal(), Side = (FVector3f::UpVector ^ Way).GetSafeNormal(), Over = Way ^ Side;
    FVector3f Ring[3];
    for (int32 K = 0; K < 3; ++K) Ring[K] = Side * FMath::Cos(K * UE_TWO_PI / 3.f) + Over * FMath::Sin(K * UE_TWO_PI / 3.f);
    float Off = 0.f, Fold = 0.f; int32 Known = 0;
    for (int32 K = 0; K < 3; ++K) for (int32 Half = 0; Half < 2; ++Half) for (int32 Turned = 0; Turned < 2; ++Turned)
    {
        const FVector3f P = Ring[K], Q = Ring[(K + 1) % 3];
        FVector3f Ends[3] = {A, Half ? A : B, B}, Ways[3] = {P, Q, Half ? Q : P};
        if (Turned) { Swap(Ends[0], Ends[1]); Swap(Ways[0], Ways[1]); }
        const FVector3f Corner[3] = {Ends[0] + Ways[0] * 1.3f, Ends[1] + Ways[1] * 1.3f, Ends[2] + Ways[2] * 1.3f};
        const float Out = (((Corner[1] - Corner[0]) ^ (Corner[2] - Corner[0])) | (P + Q)) > 0.f ? 1.f : -1.f;
        FVector3f Told[3], Middle, Face;
        if (!UKerbsideMeshCuts::Spokes(Corner, 1.3f, Out, Told, Middle, Face)) continue;
        ++Known;
        for (int32 I = 0; I < 3; ++I)
        {
            Off = FMath::Max(Off, (Told[I] - Ways[I]).Size());
            Fold = FMath::Max(Fold, (UKerbsideMeshCuts::Unfolded(UKerbsideMeshCuts::Folded(Ways[I])) - Ways[I]).Size());
        }
        if (!UKerbsideMeshCuts::Spokes(Corner, 1.3f, -Out, Told, Middle, Face)) continue;
        TestTrue(TEXT("From its wrong side the middle is another place"), FMath::Min(FVector3f::Dist(Middle, A), FVector3f::Dist(Middle, B)) > 1.f);
    }
    TestEqual(TEXT("Every half of a side is known by itself, wound either way"), Known, 12);
    TestTrue(TEXT("Each corner is told its way from the wire's middle"), Off < .01f);
    TestTrue(TEXT("and it is the same read back from two numbers"), Fold < .001f);
    const FVector3f Post[3] = {FVector3f(0.f, 0.f, 0.f), FVector3f(12.f, 0.f, 0.f), FVector3f(0.f, 0.f, 600.f)};
    FVector3f Told[3], Middle, Face;
    TestFalse(TEXT("A post's side is no wire's"), UKerbsideMeshCuts::Spokes(Post, 1.3f, 1.f, Told, Middle, Face));
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideWornPieces, "Kerbside.World.WornPieces",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)
bool FKerbsideWornPieces::RunTest(const FString& Parameters)
{
    TMap<FName, FString> Own = { { TEXT("top"), TEXT("own_top") }, { TEXT("bottom"), TEXT("own_bottom") }, { TEXT("feet"), TEXT("own_shoes") } };
    TestTrue(TEXT("As they came"), FKerbsideWorn::IsOwn(Own));
    Own.Add(TEXT("top"), TEXT("sweater"));
    TestFalse(TEXT("With a sweater on"), FKerbsideWorn::IsOwn(Own));
    const auto All = [](const FString&) { return true; };
    const auto CameInADress = [](const FString& P) { return P != TEXT("own_bottom"); };
    TestEqual(TEXT("A piece a place"), FKerbsideWorn::Pieces(Own, All).Num(), 3);
    TestTrue(TEXT("Whoever came in a dress is covered once it is off"), FKerbsideWorn::Pieces(Own, CameInADress).Contains(TEXT("plain_shorts")));
    Own.Add(TEXT("top"), TEXT("own_top"));
    Own.Add(TEXT("feet"), TEXT("boots"));
    TestFalse(TEXT("and wears nothing under it that they did not"), FKerbsideWorn::Pieces(Own, CameInADress).Contains(TEXT("plain_shorts")));
    TestEqual(TEXT("Whose body it is"), FKerbsideWorn::PersonOf(TEXT("/Game/KerbsideRuntime/People/male_01/male_01/SkeletalMeshes/male_01.male_01")), FString(TEXT("male_01")));
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideBreakIn, "Kerbside.World.BreakIn",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)
bool FKerbsideBreakIn::RunTest(const FString& Parameters)
{
    TestTrue(TEXT("The line waits to be read first"), UKerbsideCrime::LineAt(.5f, 1.f, 4.f) < 0.f);
    TestEqual(TEXT("and is half way over half way through"), UKerbsideCrime::LineAt(3.f, 1.f, 4.f), .5f);
    TArray<FVector2D> Holds;
    UKerbsideCrime::Hold(Holds, .1f, .15f, false); UKerbsideCrime::Hold(Holds, .15f, .2f, true); UKerbsideCrime::Hold(Holds, .6f, 1.4f, false);
    TestEqual(TEXT("A key kept down is one hold"), Holds.Num(), 2);
    TestEqual(TEXT("to where it was let go"), Holds[0].Y, .2, .001);
    TestEqual(TEXT("and none goes past the end"), Holds[1].Y, 1.0, .001);
    const TArray<FVector4> Pieces = UKerbsideCrime::Pieces({ FVector2D(.1, .3) }, { FVector2D(.2, .4) }, .5f);
    TestEqual(TEXT("Black, white missed, white held, black held, black"), Pieces.Num(), 5);
    TestTrue(TEXT("White held is green"), Pieces[2].Z > 0.0 && Pieces[2].W > 0.0 && UKerbsideCrime::ColourOf(true, true).G > .5f);
    const TArray<FVector2D> Late = FKerbsideBreakInBar::Corrected({ FVector2D(.1, .3) }, { FVector2D(.13, .33) }, .04);
    TestTrue(TEXT("A little late at both ends is on it"), Late.Num() == 1 && Late[0].X == .1 && Late[0].Y == .3);
    TestTrue(TEXT("Black held is red"), Pieces[3].Z == 0.0 && Pieces[3].W > 0.0 && UKerbsideCrime::ColourOf(false, true).R > .5f);
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideBrokenGlassTest, "Kerbside.World.BrokenGlass",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)
bool FKerbsideBrokenGlassTest::RunTest(const FString& Parameters)
{
    UKerbsideGlass::FPane Pane;
    Pane.At = FVector(100.0, 200.0, 300.0); Pane.W = 100.f; Pane.H = 140.f; Pane.Yaw = 0.f; Pane.Ragged = .75f; Pane.bHole = true; Pane.Hole = FVector4(-30.0, 30.0, -40.0, 40.0);
    TestTrue(TEXT("What is inside the hole falls"), UKerbsideGlass::Falls(FVector2D(0.0, 0.0), Pane));
    TestFalse(TEXT("and what is by the frame stays"), UKerbsideGlass::Falls(FVector2D(45.0, 60.0), Pane));
    TestTrue(TEXT("Out of a pane facing east is east"), UKerbsideGlass::On(Pane, 0.f, 0.f, 10.f).Equals(FVector(110.0, 200.0, 300.0), .01));
    const TArray<float> Rows = UKerbsideGlass::BoardRows(140.f, 17.f);
    TestTrue(TEXT("Boards cover it, top to bottom"), Rows.Num() >= 6 && FMath::IsNearlyEqual(Rows[0], -Rows.Last(), .01f));
    TestTrue(TEXT("A throw comes down"), UKerbsideGlass::ArcAt(FVector::ZeroVector, FVector(1000.0, 0.0, 0.0), 1.f).Equals(FVector(1000.0, 0.0, -490.5), .01));
    const FVector2D Way = UKerbsideArms::WayTo(FVector::ZeroVector, FVector(0.0, -100.0, 100.0));
    TestTrue(TEXT("North is the page's nought, and up is up"), FMath::IsNearlyZero(Way.X, 1e-4) && FMath::IsNearlyEqual(Way.Y, UE_DOUBLE_PI / 4.0, 1e-4));
    const FQuat Gun = UKerbsideArms::Turned(FVector::ForwardVector, FVector::RightVector, FVector::UpVector, 0.f);
    TestTrue(TEXT("The barrel is ahead and the sights are up"), Gun.GetForwardVector().Equals(FVector::ForwardVector, .001) && Gun.GetUpVector().Equals(FVector::UpVector, .001));
    // A crowbar (its length up the model from its end) in a right hand hanging down, facing east: the palm is to the north.
    const FVector Wrist(0.0, 20.0, 80.0); const FTransform Bar = UKerbsideGlass::Held(FVector(0.0, 0.0, 30.0), FVector(2.2, 6.9, 30.0), Wrist, FVector::DownVector, FVector(0.0, -1.0, 0.0));
    const FVector End = Bar.TransformPosition(FVector::ZeroVector), Claw = Bar.TransformPosition(FVector(0.0, 0.0, 60.0)), Fist = Bar.TransformPosition(FVector(0.0, 0.0, 15.0));
    TestTrue(TEXT("Its claw is ahead and down, its end behind"), Claw.X > 30.0 && Claw.Z < End.Z && End.X < 0.0);
    TestTrue(TEXT("It is by the palm, and goes past the hip, not through it"), FVector::Dist(Fist, Wrist) < 12.0 && FMath::IsNearlyEqual(End.Y, Claw.Y, .1) && Claw.Y > 12.0);
    TestEqual(TEXT("Time left"), UKerbsideArms::Clock(245), FString(TEXT("4:05")));
    TestEqual(TEXT("What a till gave you is seen beside the bank's"), AKerbsideLiveCity::MoneyText(200000, 76305, TEXT("\u20A1")), FString(TEXT("Bank \u20A12,000.00   Cash \u20A1763.05")));
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideWorkTest, "Kerbside.Work", EAutomationTestFlags::EditorContext | EAutomationTestFlags::ProductFilter)
bool FKerbsideWorkTest::RunTest(const FString&)
{
    TestTrue(TEXT("Just before the beat is early"), FMath::IsNearlyEqual(UKerbsideWork::OffBeat(2.9, 1.0), -.1, 1e-6));
    TestTrue(TEXT("Just after it is late"), FMath::IsNearlyEqual(UKerbsideWork::OffBeat(3.1, 1.0), .1, 1e-6));
    const FTransform Broom = UKerbsideWork::InTwoHands(FVector(0.0, 0.0, 120.0), FVector(20.0, 0.0, 80.0), 0.f, 143.f, FVector::ForwardVector, 0.f);
    TestTrue(TEXT("A broom's foot is on the ground, ahead"), FMath::IsNearlyEqual(Broom.GetLocation().Z, 0.0, .01) && Broom.GetLocation().X > 50.0);
    TestTrue(TEXT("and its handle goes back up to the hands"), Broom.GetUnitAxis(EAxis::Z).Z > .8 && Broom.GetUnitAxis(EAxis::Z).X < 0.0);
    // (Two moments of the captured sweep on a person of the city, in cm: the push, and the lift back.)
    const auto OffIt = [](const FTransform& B, const FVector& Hand) { return FMath::PointDistToLine(Hand, B.GetUnitAxis(EAxis::Z), B.GetLocation()); };
    const FVector PushR(48.0, -11.0, 127.0), PushL(55.0, 7.0, 99.0), LiftR(49.0, 2.0, 119.0), LiftL(45.0, 47.0, 103.0);
    const FTransform Push = UKerbsideWork::InTwoHands(PushR, PushL, 0.f, 143.f, FVector::ForwardVector, 0.f), Lift = UKerbsideWork::InTwoHands(LiftR, LiftL, 0.f, 143.f, FVector::ForwardVector, 0.f);
    TestTrue(TEXT("The captured push has its foot down"), FMath::IsNearlyEqual(Push.GetLocation().Z, 0.0, .01));
    TestTrue(TEXT("The lift back is a low one"), Lift.GetLocation().Z > 0.0 && Lift.GetLocation().Z < 25.0);
    TestTrue(TEXT("and the handle stays by both hands"), OffIt(Push, PushR) < 12.1 && OffIt(Push, PushL) < 12.1 && OffIt(Lift, LiftR) < 12.1 && OffIt(Lift, LiftL) < 12.1);
    FVector2D At;
    TestTrue(TEXT("What you look at on a wall"), UKerbsideWork::OnSheet(FVector(-100.0, 0.0, 0.0), FVector::ForwardVector, FVector(0.0, -50.0, -50.0), FVector(0.0, 100.0, 0.0), FVector(0.0, 0.0, 200.0), At) && At.Equals(FVector2D(.5, .25), 1e-6));
    TestFalse(TEXT("and past its edge"), UKerbsideWork::OnSheet(FVector(-100.0, 80.0, 0.0), FVector::ForwardVector, FVector(0.0, -50.0, -50.0), FVector(0.0, 100.0, 0.0), FVector(0.0, 0.0, 200.0), At));
    const TArray<uint8> Cells = UKerbsideWork::Cells(TEXT("0f8"));
    TestTrue(TEXT("A film's cells"), Cells.Num() == 3 && Cells[0] == 0 && Cells[1] == 255 && Cells[2] == 136);
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideHoopsTest, "Kerbside.Hoops", EAutomationTestFlags::EditorContext | EAutomationTestFlags::ProductFilter)
bool FKerbsideHoopsTest::RunTest(const FString&)
{
    // What a frame asks, byte by byte as server/live/hoops-host.mjs reads it (readAsk).
    AKerbsideHoops::FAsk Ask; Ask.Number = 7; Ask.Dt = .016f; Ask.At = FVector(-128800.25, -48100.5, 310.0); Ask.View = 91.f; Ask.Ahead = 1.f; Ask.Want = 3; Ask.bShoot = Ask.bLeave = Ask.bJump = true; Ask.Pass = 2; Ask.Change = 9;
    uint8 Out[AKerbsideHoops::AskBytes]; AKerbsideHoops::Pack(Ask, Out);
    double X = 0.0; float View = 0.f; int16 Want = 0; FMemory::Memcpy(&X, Out + 12, 8); FMemory::Memcpy(&View, Out + 36, 4); FMemory::Memcpy(&Want, Out + 48, 2);
    TestTrue(TEXT("The place, the view and the court asked for are where they are read"), X == -128800.25 && View == 91.f && Want == 3);
    TestTrue(TEXT("and the keys"), Out[50] == (2 | 8 | 32) && Out[51] == 2 && Out[52] == 0 && Out[53] == 9);
    const FLinearColor Good = AKerbsideHoops::BarAt(.7f, .7f, .04f, .12f), Bad = AKerbsideHoops::BarAt(.1f, .7f, .04f, .12f), Near = AKerbsideHoops::BarAt(.7f + .04f + .054f, .7f, .04f, .12f);
    TestTrue(TEXT("The bar is green in the middle, red far off, yellow between"), Good.G > Good.R * 3.f && Bad.R > Bad.G * 3.f && Near.R > .8f && Near.G > .5f);
    // The view stays inside the court's fence (hoops/view.mjs), and is five metres back where there is room.
    float Wire = 1000.f;
    for (int32 K = 0; K < 4000; ++K)
    {
        const FVector2D At((FMath::Frac(K * .618) * 2.0 - 1.0) * 830.0, (FMath::Frac(K * .414) * 2.0 - 1.0) * 880.0); const float Yaw = K * 21.f, Pitch = 3.f - FMath::Frac(K * .23f) * 43.f;
        const AKerbsideHoops::FView V = AKerbsideHoops::ViewIn(At, FVector2D(870.0, 920.0), Yaw, Pitch, 500.f, 1.f / 60.f);
        const FVector Eye = FVector(At, 0.0) + FRotator(Pitch, Yaw, 0.f).RotateVector(FVector(-V.Arm, V.Side, V.Up));
        Wire = FMath::Min3(Wire, static_cast<float>(870.0 - FMath::Abs(Eye.X)), static_cast<float>(920.0 - FMath::Abs(Eye.Y)));
    }
    TestTrue(TEXT("The view is never beyond the court's fence"), Wire > 5.f);
    const AKerbsideHoops::FView Free = AKerbsideHoops::ViewIn(FVector2D::ZeroVector, FVector2D(900.0, 900.0), 0.f, -10.f, 500.f, 1.f / 60.f);
    TestTrue(TEXT("and as far back as it ever was in the middle"), Free.Arm == 500.f && Free.Lens == 80.f);
    FKerbsideNet Net; Net.Make();
    TestEqual(TEXT("A net's cords"), Net.Cords.Num(), 144);
    float Most = 0.f;
    for (int32 I = 0; I < 40; ++I) { Net.Step(1.f / 60.f, FVector3f(.05f, 0.f, .25f - I * .06f)); for (int32 K = 0; K < Net.At.Num(); ++K) Most = FMath::Max(Most, (Net.At[K] - Net.Home[K]).Size()); }
    TestTrue(TEXT("It swings as the ball goes through"), Most > .01f && Most < .5f);
    for (int32 I = 0; I < 240; ++I) Net.Step(1.f / 60.f, FVector3f(5.f, 0.f, 0.f));
    TestTrue(TEXT("and hangs still after"), (Net.At[80] - Net.Home[80]).Size() < .005f && !Net.Step(1.f / 60.f, FVector3f(5.f, 0.f, 0.f)));
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideClimbTest, "Kerbside.Climb", EAutomationTestFlags::EditorContext | EAutomationTestFlags::ProductFilter)
bool FKerbsideClimbTest::RunTest(const FString&)
{
    // A fence ahead (+x), its face at 60, ``Rise`` high, the ground beyond it ``Low`` lower than here.
    const auto Fence = [](float Rise, float Thick, float Low)
    {
        FKerbsideLedge L; L.Edge = FVector(60.0, 0.0, Rise); L.Out = FVector2D(-1.0, 0.0); L.Rise = Rise; L.Thick = Thick;
        L.bBeyond = true; L.Beyond = FVector(60.0 + Thick + 31.0, 0.0, -Low); return L;
    };
    TestTrue(TEXT("A garden fence is gone over"), UKerbsideClimb::Decide(Fence(180.f, 4.f, 0.f)) == EKerbsideClimb::Over);
    TestTrue(TEXT("Not one twice your height"), UKerbsideClimb::Decide(Fence(350.f, 4.f, 0.f)) == EKerbsideClimb::None);
    FKerbsideLedge Wire = Fence(350.f, 4.f, 0.f); Wire.bWire = true;
    TestTrue(TEXT("but for wire"), UKerbsideClimb::Decide(Wire) == EKerbsideClimb::Over);
    TestTrue(TEXT("Not down where there is no way back up"), UKerbsideClimb::Decide(Fence(180.f, 4.f, 120.f)) == EKerbsideClimb::None);
    FKerbsideLedge Shut = Fence(180.f, 4.f, 0.f); Shut.bBeyond = false;
    TestTrue(TEXT("Not into a wall beyond"), UKerbsideClimb::Decide(Shut) == EKerbsideClimb::None);
    FKerbsideLedge Bin = Fence(105.f, 55.f, 0.f); Bin.bOnTop = true; Bin.Top = FVector(87.0, 0.0, 105.0);
    TestTrue(TEXT("A bin is stood on"), UKerbsideClimb::Decide(Bin) == EKerbsideClimb::Up);
    FKerbsideLedge Car = Fence(147.f, 130.f, 0.f); Car.Edge.X = 99.0; Car.Back = 39.f; Car.bOnTop = true; Car.Top = FVector(129.0, 0.0, 147.0);
    TestTrue(TEXT("and a car, by its roof"), UKerbsideClimb::Decide(Car) == EKerbsideClimb::Up);
    TestTrue(TEXT("A kerb is stepped up"), UKerbsideClimb::Decide(Fence(15.f, 40.f, 0.f)) == EKerbsideClimb::None);

    // The way there: from your feet to the far ground, never through it, and no leap from one frame to the next.
    FKerbsideLedge Low = Fence(262.f, 4.f, 30.f); Low.bWire = true;
    for (const FKerbsideLedge& L : { Fence(45.f, 4.f, 0.f), Fence(90.f, 4.f, 0.f), Fence(110.f, 12.f, 30.f), Fence(90.f, 8.f, 60.f), Fence(180.f, 4.f, 0.f), Fence(214.f, 4.f, 0.f), Fence(250.f, 10.f, 0.f), Fence(80.f, 40.f, 0.f), Low, Wire, Bin, Car })
    {
        const EKerbsideClimb How = UKerbsideClimb::Decide(L);
        FKerbsideClimbPose Was = UKerbsideClimb::At(L, How, 0.f);
        TestTrue(TEXT("From where you stand"), Was.Feet.Equals(L.Feet, .1));
        float T = 0.f; bool bCrossed = false;
        for (; T < 12.f && !Was.bDone; T += 1.f / 60.f)
        {
            const FKerbsideClimbPose Is = UKerbsideClimb::At(L, How, T);
            if (FVector::Dist(Is.Feet, Was.Feet) > 16.0) AddError(FString::Printf(TEXT("A leap of %.0f cm at %.2f s of a rise of %.0f"), FVector::Dist(Is.Feet, Was.Feet), T, L.Rise));
            // (The body is as wide as its hips here: over its face with the feet lower than knee high under the top is through it.)
            if (Is.Feet.X > 60.0 - 14.0 && Is.Feet.X < 60.0 + L.Thick + 14.0 && Is.Feet.Z < L.Edge.Z - 45.0) AddError(FString::Printf(TEXT("Through it at %.2f s: %s of a rise of %.0f"), T, *Is.Feet.ToCompactString(), L.Rise));
            // (Nobody stands up on a board's edge: over a thin top the hips are low, whatever it is, and a hand is on it till they are past.)
            if (How == EKerbsideClimb::Over && L.Thick < UKerbsideClimb::StandCm && FMath::Abs(static_cast<float>(Is.Feet.X) - 60.f - L.Thick * .5f) < 8.f && Is.Phase == 1)
            {
                const float Hips = Is.Move ? UKerbsideClimb::HipsOver(Is.Move, Is.MoveAt) : 90.f;
                if (Hips > 50.f || Hips < 15.f || Is.Feet.Z > L.Edge.Z) AddError(FString::Printf(TEXT("The hips %.0f cm over the edge of a rise of %.0f, the feet %.0f"), Hips, L.Rise, Is.Feet.Z - L.Edge.Z));
                if (L.Rise > UKerbsideClimb::StepCm && Is.Hands < .5f) AddError(FString::Printf(TEXT("No hand on it at %.2f s of a rise of %.0f"), T, L.Rise));
                bCrossed = true;
            }
            Was = Is;
        }
        TestTrue(TEXT("gone over with the hips low"), bCrossed || How == EKerbsideClimb::Up || L.Thick >= UKerbsideClimb::StandCm);
        TestTrue(TEXT("and there in a few seconds"), Was.bDone && T < 7.f);
        TestTrue(TEXT("stood where it was meant"), Was.Feet.Equals(How == EKerbsideClimb::Up ? L.Top : L.Beyond, 2.0));
    }

    // An arm of 30 and 30, bent to a hand at 40; one that is too far is only stretched; the elbow stays on its side.
    FVector B, C;
    FKerbsideLimbs::Bend(FVector::ZeroVector, FVector(0.0, 5.0, -29.6), FVector(0.0, 0.0, -59.0), FVector(40.0, 0.0, 0.0), FVector::RightVector, B, C);
    TestTrue(TEXT("The hand is there"), C.Equals(FVector(40.0, 0.0, 0.0), .5) && FMath::IsNearlyEqual(B.Size(), 30.0, .5) && FMath::IsNearlyEqual(FVector::Dist(B, C), 30.0, .7));
    TestTrue(TEXT("its elbow where it bent"), B.Y > 5.0);
    FKerbsideLimbs::Bend(FVector::ZeroVector, FVector(0.0, 5.0, -29.6), FVector(0.0, 0.0, -59.0), FVector(200.0, 0.0, 0.0), FVector::RightVector, B, C);
    TestTrue(TEXT("Too far: as far as it goes"), C.X > 58.0 && C.X < 60.5);
    return true;
}

// Both hands need hold (the owner, 31 December 2026: "dont allow climbing on corners or strips too narrow for both hands").
IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideClimbHandsTest, "Kerbside.ClimbHands", EAutomationTestFlags::EditorContext | EAutomationTestFlags::ProductFilter)
bool FKerbsideClimbHandsTest::RunTest(const FString&)
{
    const UWorld::InitializationValues Init = UWorld::InitializationValues().AllowAudioPlayback(false).CreateNavigation(false).CreateAISystem(false).RequiresHitProxies(false).CreatePhysicsScene(true).ShouldSimulatePhysics(true);
    UWorld* World = UWorld::CreateWorld(EWorldType::Game, false, NAME_None, nullptr, true, ERHIFeatureLevel::Num, &Init);
    if (!TestNotNull(TEXT("A world"), World)) return false;
    GEngine->CreateNewWorldContext(EWorldType::Game).SetCurrentWorld(World);
    const auto Box = [World](FVector At, FVector Extent, float Yaw = 0.f)
    {
        AActor* A = World->SpawnActor<AActor>(); UBoxComponent* B = NewObject<UBoxComponent>(A);
        A->SetRootComponent(B); B->SetBoxExtent(Extent); B->SetCollisionProfileName(TEXT("BlockAll")); B->RegisterComponent();
        A->SetActorLocationAndRotation(At, FRotator(0.f, Yaw, 0.f));
    };
    Box(FVector(0, 0, -10), FVector(60000, 1000, 10));
    AKerbsideWalker* Walker = World->SpawnActor<AKerbsideWalker>(FVector(-2000, 0, 300), FRotator::ZeroRotator);
    // Each its own place along x; you stand at 0 of it, its face 60 ahead, and look along ``Way``.
    int32 Places = 0; FKerbsideLedge L;
    const auto Climbs = [&](TFunctionRef<void(double)> Build, double Aside = 0.0)
    {
        const double X = ++Places * 1000.0; Build(X); L = FKerbsideLedge();
        return UKerbsideClimb::LookFrom(Walker, FVector(X, Aside, 0.0), FVector2D(1.0, 0.0), 78.f, L) && UKerbsideClimb::Decide(L) != EKerbsideClimb::None;
    };
    const auto Strip = [&](double Wide, double High, double Thick) { return [&Box, Wide, High, Thick](double X) { Box(FVector(X + 60.0 + Thick * .5, 0.0, High * .5), FVector(Thick * .5, Wide * .5, High * .5)); }; };
    if (Walker)
    {
        TestTrue(TEXT("A wall is climbed"), Climbs(Strip(400.0, 180.0, 20.0)));
        TestTrue(TEXT("and a thin fence"), Climbs(Strip(400.0, 180.0, 4.0)));
        TestTrue(TEXT("and one low enough to vault"), Climbs(Strip(400.0, 100.0, 4.0)));
        TestTrue(TEXT("A bin has room for both hands"), Climbs(Strip(60.0, 105.0, 70.0)));
        for (const double Wide : { 5.0, 10.0, 20.0, 30.0, 40.0 }) for (const double High : { 60.0, 105.0, 180.0, 240.0 }) for (const double Thick : { 4.0, 30.0 })
            TestFalse(FString::Printf(TEXT("A strip %.0f wide, %.0f high and %.0f thick is not"), Wide, High, Thick), Climbs(Strip(Wide, High, Thick)));
        TestTrue(TEXT("and that is why"), L.Not && FString(L.Not).Contains(TEXT("both hands")));
        // The corner of a house's wall, come at from its corner; and the end of a wall, with one hand past it.
        TestFalse(TEXT("Not an outer corner"), Climbs([&](double X) { Box(FVector(X + 60.0 + 141.4, 0.0, 90.0), FVector(100, 100, 90), 45.f); }));
        TestFalse(TEXT("Not the end of a wall, half of you past it"), Climbs([&](double X) { Box(FVector(X + 70.0, 200.0, 90.0), FVector(10, 200, 90)); }, 2.0));
        TestTrue(TEXT("A step along it, it is"), Climbs([&](double X) { Box(FVector(X + 70.0, 200.0, 90.0), FVector(10, 200, 90)); }, 40.0));
        TestTrue(TEXT("Nearly there: half a step aside"), Climbs([&](double X) { Box(FVector(X + 70.0, 200.0, 90.0), FVector(10, 200, 90)); }, 20.0) && L.Edge.Y > 23.0 && L.Edge.Y < 33.0);
        // A cap broad enough for both, on a post that is not; and a gatepost that stands up beside the fence.
        TestFalse(TEXT("Not a post with a broad cap"), Climbs([&](double X) { Box(FVector(X + 80.0, 0.0, 170.0), FVector(20, 40, 10)); Box(FVector(X + 80.0, 0.0, 80.0), FVector(20, 8, 80)); }));
        TestFalse(TEXT("Nor with a gatepost where a hand would be"), Climbs([&](double X) { Box(FVector(X + 62.0, 0.0, 90.0), FVector(2, 200, 90)); Box(FVector(X + 62.0, 24.0, 120.0), FVector(8, 8, 120)); Box(FVector(X + 62.0, -24.0, 120.0), FVector(8, 8, 120)); }));
        // The body is square to its two holds before they are taken, and stays so.
        L = FKerbsideLedge(); L.Edge = FVector(60.0, 30.0, 180.0); L.Rise = 180.f; L.Thick = 4.f; L.bBeyond = true; L.Beyond = FVector(95.0, 30.0, 0.0);
        for (float T = .28f; T < 6.f; T += .05f)
        {
            const FKerbsideClimbPose P = UKerbsideClimb::At(L, EKerbsideClimb::Over, T);
            if (FMath::Abs(P.Feet.Y - 30.0) > 1.0) { AddError(FString::Printf(TEXT("%.0f cm beside its holds at %.2f s"), P.Feet.Y - 30.0, T)); break; }
        }
    }
    GEngine->DestroyWorldContext(World); World->DestroyWorld(false);
    return true;
}

// Knocked down (the owner, 31 December 2026: "need a falling animation when someone gets knocked down").
IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideKnockTest, "Kerbside.Knocked", EAutomationTestFlags::EditorContext | EAutomationTestFlags::ProductFilter)
bool FKerbsideKnockTest::RunTest(const FString&)
{
    float Yaw = 0.f;
    TestEqual(TEXT("Struck from the front, on to the back"), UKerbsideMoves::FallFor(0.f, 180.f, Yaw), FName(TEXT("FallBack")));
    TestEqual(TEXT("from behind, on to the face"), UKerbsideMoves::FallFor(0.f, 20.f, Yaw), FName(TEXT("FallDown")));
    TestEqual(TEXT("from a side, turned round and down"), UKerbsideMoves::FallFor(0.f, -90.f, Yaw), FName(TEXT("FallBackTurn")));
    const FKerbsideMoves* Book = FKerbsideMoves::Get();
    if (!Book) { AddInfo(TEXT("No library of moves in this project")); return true; }
    // Whichever way they face, the captured body goes the way of what struck it, and lies there as somebody can get up from.
    for (int32 Facing = -180; Facing < 180; Facing += 30) for (int32 Way = -180; Way < 180; Way += 45)
    {
        const FKerbsideMove* Fall = Book->Find(UKerbsideMoves::FallFor(Facing, Way, Yaw));
        if (!TestTrue(TEXT("The fall is in the library"), Fall && Fall->bHold && Fall->Group == FName(TEXT("fall")))) return false;
        const float Goes = Yaw - static_cast<float>(FMath::RadiansToDegrees(FMath::Atan2(Fall->Goes.X, Fall->Goes.Z)));
        if (FMath::Abs(FMath::FindDeltaAngleDegrees(Goes, static_cast<float>(Way))) > 30.f) AddError(FString::Printf(TEXT("Facing %d and struck the way %d, %s goes the way %.0f"), Facing, Way, *Fall->Id.ToString(), Goes));
        TestTrue(TEXT("There is a way up from it"), Book->Moves.ContainsByPredicate([Fall](const FKerbsideMove& M) { return M.Group == FName(TEXT("up")) && M.On == Fall->On; }));
    }
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideBikeTest, "Kerbside.Bicycle", EAutomationTestFlags::EditorContext | EAutomationTestFlags::ProductFilter)
bool FKerbsideBikeTest::RunTest(const FString&)
{
    float V = 0.f;
    for (int32 I = 0; I < 60 * 10; ++I) V = UKerbsideBike::NextSpeed(V, 1.f, 0.f, UKerbsideBike::RoadCm, 1.f / 60.f);
    TestTrue(TEXT("Pedalled, as fast as it goes and no faster"), FMath::IsNearlyEqual(V, UKerbsideBike::RoadCm, 1.f));
    float S = 0.f; for (S = 0.f; V > 0.f && S < 5.f; S += 1.f / 60.f) V = UKerbsideBike::NextSpeed(V, 0.f, 1.f, UKerbsideBike::RoadCm, 1.f / 60.f);
    TestTrue(TEXT("Braked, stood within three seconds"), S < 3.f);
    TestTrue(TEXT("It does not turn on the spot"), UKerbsideBike::TurnRate(0.f) == 0.f);
    TestTrue(TEXT("and turns wider the faster it goes"), UKerbsideBike::TurnRate(700.f) < UKerbsideBike::TurnRate(200.f));
    const FVector R = UKerbsideBike::PedalAt(true, 0.f), L = UKerbsideBike::PedalAt(false, 0.f), Next = UKerbsideBike::PedalAt(true, .3f);
    TestTrue(TEXT("Its pedals are opposite each other"), FMath::IsNearlyEqual((R.X + L.X) * .5, -18.2, .1) && R.Y > 0.0 && L.Y < 0.0);
    TestTrue(TEXT("and the front one goes down"), R.X > L.X && Next.Z < R.Z);
    return true;
}

namespace KerbsideTestBody
{
#include "KerbsideTestBodies.inl"
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideRiderTest, "Kerbside.Rider", EAutomationTestFlags::EditorContext | EAutomationTestFlags::ProductFilter)
bool FKerbsideRiderTest::RunTest(const FString&)
{
    // Five bodies on the bicycle, once round with the crank: palms on the grips, the balls of the feet on the pedals.
    using M = FKerbsideMoves; using namespace KerbsideTestBody;
    FKerbsideMoves Book; Book.Ankle = TestAnkle;
    for (const FTestBody& B : TestBodies)
    {
        FKerbsideWear Wear; Wear.Leg = B.Leg; Wear.Ankle = B.Ankle;
        for (int32 J = 0; J < 22; ++J) Wear.Offsets[J] = FVector(B.Offsets[J][0], B.Offsets[J][1], B.Offsets[J][2]);
        FKerbsideTurns Seat; Seat.Hips = FVector(TestSeat[0], TestSeat[1], TestSeat[2]);
        for (int32 J = 0; J < 22; ++J) Seat.Q[J] = FQuat(TestSeatTurns[J][0], TestSeatTurns[J][1], TestSeatTurns[J][2], TestSeatTurns[J][3]).GetNormalized();
        FVector At[22]; Wear.Places(Book, Seat, At);
        const FVector Hip = At[M::Hips];
        double Palm = 0.0, Sole = 0.0, Street = 0.0, Jump = 0.0; float Bow = 0.f; FVector Was[22];
        for (int32 I = 0; I <= 73; ++I)
        {
            const bool bStood = I == 73; const float Turned = I * UE_TWO_PI / 72.f, Stood = bStood ? 1.f : 0.f;
            const FVector Over = UKerbsideBike::HipsOver(Stood);
            // (Ahead, right, up of the bicycle in cm: left, up, ahead of the body in m, its hips where they sit.)
            const auto ToBody = [&](const FVector& P) { const FVector D = (P - Over) / 100.0; return Hip + FVector(-D.Y, D.Z, D.X); };
            TArray<FKerbsideTouch, TInlineAllocator<4>> Holds; UKerbsideBike::HoldsOf(Wear, Turned, Stood, 1.f, ToBody, Holds);
            FKerbsideTurns Pose = Seat; Bow = Wear.Hold(Book, Pose, Holds); Wear.Places(Book, Pose, At);
            for (int32 H = 0; H < 4; ++H)
            {
                const FKerbsideTouch& T = Holds[H];
                const bool bHand = T.Limb == M::LeftHand || T.Limb == M::RightHand, bRight = T.Limb == M::RightHand || T.Limb == M::RightFoot;
                const FVector Tip = At[T.Limb] + Pose.Q[T.Limb].RotateVector(T.Tip);
                // (Measured to the drawn thing itself, not to what was asked for.)
                const double Off = FVector::Dist(Tip, ToBody(bHand ? FVector(24.3, bRight ? 33.5 : -33.5, 101.2 + 1.7) : UKerbsideBike::PedalAt(bRight, Turned) + FVector(0.0, 0.0, .9))) * 100.0;
                if (bHand) Palm = FMath::Max(Palm, Off); else if (!bStood) Sole = FMath::Max(Sole, Off); else if (bRight) Sole = FMath::Max(Sole, Off); else Street = FMath::Abs(ToBody(FVector::ZeroVector).Y - Tip.Y) * 100.0;
            }
            if (I > 0 && !bStood) for (int32 J = 0; J < 22; ++J) Jump = FMath::Max(Jump, FVector::Dist(At[J], Was[J]) * 100.0);
            for (int32 J = 0; J < 22; ++J) Was[J] = At[J];
        }
        AddInfo(FString::Printf(TEXT("%s: palm %.1f cm, foot %.1f cm, the foot on the street %.1f cm, bowed %.0f degrees, %.1f cm at most from one picture to the next"), B.Name, Palm, Sole, Street, FMath::RadiansToDegrees(Bow), Jump));
        TestTrue(TEXT("palms on the grips"), Palm < 3.0);
        TestTrue(TEXT("feet on the pedals"), Sole < 4.0);
        TestTrue(TEXT("a foot on the street where it stands"), Street < 6.0);
        TestTrue(TEXT("no knee or elbow leaps"), Jump < 6.0);
    }
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideCountTest, "Kerbside.CrimeCount", EAutomationTestFlags::EditorContext | EAutomationTestFlags::ProductFilter)
bool FKerbsideCountTest::RunTest(const FString&)
{
    // 3, 2, 1, each its own second, and the line sets off as the 1 goes.
    TestEqual(TEXT("At once"), UKerbsideCrime::CountAt(0.f, 3.f, 3), 3);
    TestEqual(TEXT("The second second"), UKerbsideCrime::CountAt(1.2f, 3.f, 3), 2);
    TestEqual(TEXT("The third"), UKerbsideCrime::CountAt(2.9f, 3.f, 3), 1);
    TestEqual(TEXT("Then none"), UKerbsideCrime::CountAt(3.f, 3.f, 3), 0);
    TestTrue(TEXT("and the line at its start"), FMath::IsNearlyZero(UKerbsideCrime::LineAt(3.f, 3.f, 2.f)));
    TestEqual(TEXT("A later try is not counted in"), UKerbsideCrime::CountAt(.2f, 1.1f, 0), 0);
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideMenuTest, "Kerbside.Menu", EAutomationTestFlags::EditorContext | EAutomationTestFlags::ProductFilter)
bool FKerbsideMenuTest::RunTest(const FString&)
{
    TestEqual(TEXT("One more"), UKerbsideMenu::Count(1, 1, 20), 2);
    TestEqual(TEXT("None is the least"), UKerbsideMenu::Count(0, -1, 20), 0);
    TestEqual(TEXT("No more than there may be"), UKerbsideMenu::Count(20, 1, 20), 20);
    TestEqual(TEXT("Nor any of what cannot be had"), UKerbsideMenu::Count(0, 1, 0), 0);
    float Long = 0.f;
    const TArray<float> Y = UKerbsideMenu::Rows({ 0, 0, 1 }, true, 50.f, 40.f, Long);
    TestTrue(TEXT("A heading over the first of each section"), Y.Num() == 3 && Y[0] == 40.f && Y[1] == 90.f && Y[2] == 180.f && Long == 230.f);
    TestTrue(TEXT("None where there are no sections"), UKerbsideMenu::Rows({ 0, 0 }, false, 50.f, 40.f, Long)[1] == 50.f && Long == 100.f);
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideVaultTest, "Kerbside.Vault", EAutomationTestFlags::EditorContext | EAutomationTestFlags::ProductFilter)
bool FKerbsideVaultTest::RunTest(const FString&)
{
    const auto Thing = [](const TCHAR* Id, int32 N, bool bReal) { FKerbsideThing T; T.Id = Id; T.N = N; T.bReal = bReal; return T; };
    const TArray<FKerbsideThing> Eight = { Thing(TEXT("hammer"), 1, true), FKerbsideThing() }, Else = { Thing(TEXT("nails"), 3, false) }, Kept = { Thing(TEXT("saw"), 2, true), Thing(TEXT("lamp"), 1, false) };
    FString F;
    const auto For = [&](const TCHAR* From, const TCHAR* To, bool bVault) { return UKerbsideVault::AskFor(From, To, bVault, Eight, Else, Kept, F); };
    TestTrue(TEXT("Dragged to another place, it is there"), For(TEXT("p0"), TEXT("p1"), false) == TEXT("things_move") && F == TEXT("\"from\":0,\"to\":1"));
    TestTrue(TEXT("Clicked in the street, it is taken in the hand"), For(TEXT("p0"), TEXT("p0"), false) == TEXT("things_hold") && F == TEXT("\"at\":0"));
    TestTrue(TEXT("Clicked at the vault, it is put away"), For(TEXT("p0"), TEXT("p0"), true) == TEXT("things_put"));
    TestTrue(TEXT("An empty place is nothing to take"), For(TEXT("p1"), TEXT("p0"), true).IsEmpty());
    TestTrue(TEXT("Dragged onto a place, it goes in that one"), For(TEXT("s0"), TEXT("p1"), true) == TEXT("things_take") && F.Contains(TEXT("\"at\":1")));
    TestTrue(TEXT("What is no real thing goes in no place"), For(TEXT("s1"), TEXT("p1"), true) == TEXT("things_take") && !F.Contains(TEXT("\"at\"")));
    TestTrue(TEXT("A stack is put away whole"), For(TEXT("k0"), TEXT("S"), true) == TEXT("things_put") && F.Contains(TEXT("\"n\":3")));
    TestTrue(TEXT("Nothing of the vault from the street"), For(TEXT("s0"), TEXT("p1"), false).IsEmpty() && For(TEXT("p0"), TEXT("S"), false).IsEmpty());
    TestTrue(TEXT("Let go beside the window, it stays where it was"), For(TEXT("s0"), TEXT(""), true).IsEmpty());

    double Face = 0.0;
    TestTrue(TEXT("A flat wall where it should be"), UKerbsideVault::IsWall({ 74.0, 75.0, 76.0 }, 75.0, Face) && Face == 74.0);
    TestFalse(TEXT("No wall with a hole in it"), UKerbsideVault::IsWall({ 74.0, -1.0, 76.0 }, 75.0, Face));
    TestFalse(TEXT("Nor with a cupboard before it"), UKerbsideVault::IsWall({ 74.0, 30.0, 76.0 }, 75.0, Face));

    // A front door to the east, hinged at its north end, its leaf running south; hung on a wall one looks at from the south.
    for (const float Yaw : { 90.f, -90.f })
    {
        FKerbsideDoorLeaf Front; Front.Yaw = Yaw; Front.WidthCm = 100.f;
        const FVector2D Into(1.0, 0.0), Out(0.0, 1.0);
        const FKerbsideDoorLeaf L = UKerbsideVault::LeafOn(Front, Into, FVector(500.0, 300.0, 10.0), Out, 86.f);
        const double Was = FMath::DegreesToRadians(Front.Yaw), Is = FMath::DegreesToRadians(L.Yaw);
        const FVector2D A(FMath::Cos(Was), FMath::Sin(Was)), B(FMath::Cos(Is), FMath::Sin(Is));
        TestTrue(TEXT("It runs along the wall"), FMath::Abs(B | Out) < .01);
        TestTrue(TEXT("Its middle is the spot's"), (FVector2D(L.Hinge) + B * 43.0).Equals(FVector2D(500.0, 300.0), .1));
        TestTrue(TEXT("Its outer face is the one seen"), FMath::IsNearlyEqual(FVector2D::CrossProduct(A, Into), FVector2D::CrossProduct(B, -Out), .01));
    }
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideChoicesTest, "Kerbside.Choices", EAutomationTestFlags::EditorContext | EAutomationTestFlags::ProductFilter)
bool FKerbsideChoicesTest::RunTest(const FString&)
{
    // The arrows: over what can be picked, the way out last, and round again.
    const TArray<bool> Can = { true, false, true };
    TestEqual(TEXT("A short click shows no ring"), AKerbsideHUD::Held(.1), 0.f);
    TestTrue(TEXT("Held, it fills"), AKerbsideHUD::Held(.35) > .2f && AKerbsideHUD::Held(.35) < .8f);
    TestEqual(TEXT("and is whole as the pointer comes"), AKerbsideHUD::Held(AKerbsideHUD::HoldS), 1.f);
    TestEqual(TEXT("With a question up W still walks"), AKerbsideWalker::Steps(1.f, true, false, true), 1.f);
    TestEqual(TEXT("and S walks back"), AKerbsideWalker::Steps(-1.f, false, true, true), -1.f);
    TestEqual(TEXT("and an arrow goes through its answers, and does not walk"), AKerbsideWalker::Steps(1.f, false, false, true), 0.f);
    for (const FKey& Mine : { EKeys::X, EKeys::R, EKeys::Q, EKeys::T, EKeys::W, EKeys::RightMouseButton, EKeys::SpaceBar })
        TestFalse(FString::Printf(TEXT("A question on the street leaves you %s"), *Mine.ToString()), UKerbsideChoices::IsItsOwn(Mine, true, false));
    for (const FKey& Its : { EKeys::One, EKeys::Down, EKeys::Escape, EKeys::LeftMouseButton })
        TestTrue(FString::Printf(TEXT("and has %s"), *Its.ToString()), UKerbsideChoices::IsItsOwn(Its, true, false));
    TestFalse(TEXT("Enter is the door's or the car's with no answer chosen"), UKerbsideChoices::IsItsOwn(EKeys::Enter, true, false));
    TestTrue(TEXT("and the question's with one"), UKerbsideChoices::IsItsOwn(EKeys::Enter, true, true));
    TestTrue(TEXT("One you opened at a door has Enter"), UKerbsideChoices::IsItsOwn(EKeys::Enter, false, false));
    TestTrue(TEXT("and X"), UKerbsideChoices::IsItsOwn(EKeys::X, false, false));
    TestFalse(TEXT("and lets you walk off"), UKerbsideChoices::IsItsOwn(EKeys::W, false, false));
    TestEqual(TEXT("With none up an arrow walks"), AKerbsideWalker::Steps(1.f, false, false, false), 1.f);
    TestEqual(TEXT("Down from none is the first"), UKerbsideChoices::Next(Can, INDEX_NONE, 1), 0);
    TestEqual(TEXT("A greyed one is passed over"), UKerbsideChoices::Next(Can, 0, 1), 2);
    TestEqual(TEXT("The way out is last"), UKerbsideChoices::Next(Can, 2, 1), 3);
    TestEqual(TEXT("and then the first again"), UKerbsideChoices::Next(Can, 3, 1), 0);
    TestEqual(TEXT("Up from none is the way out"), UKerbsideChoices::Next(Can, INDEX_NONE, -1), 3);
    // The panel: at the foot, in the middle, its answers under each other, none over another; beside the corner's map where that reaches so far.
    FBox2D Panel;
    const TArray<FBox2D> At = UKerbsideChoices::Layout(FVector2D(1600.0, 900.0), 600.f, 100.f, { 60.f, 60.f, 50.f }, 400.f, 22.f, Panel);
    TestTrue(TEXT("In the middle, at the foot"), FMath::IsNearlyEqual(Panel.GetCenter().X, 800.0) && FMath::IsNearlyEqual(Panel.Max.Y, 878.0) && FMath::IsNearlyEqual(Panel.GetSize().X, 600.0));
    FBox2D Moved; UKerbsideChoices::Layout(FVector2D(1600.0, 900.0), 600.f, 100.f, { 60.f }, 700.f, 22.f, Moved);
    TestTrue(TEXT("Beside a large map"), FMath::IsNearlyEqual(Moved.Min.X, 700.0));
    UKerbsideChoices::Layout(FVector2D(1600.0, 900.0), 1200.f, 100.f, { 60.f }, 700.f, 22.f, Moved);
    TestTrue(TEXT("Never off the screen"), Moved.Max.X <= 1600.0);
    TestTrue(TEXT("Its answers in it"), At.Num() == 3 && At[0].Min.Y == Panel.Min.Y + 100.0 && At[1].Min.Y == At[0].Max.Y && At[2].Max.Y == Panel.Max.Y);
    // The dot: the nearer of two in a line, nothing out of reach, somebody from knees to head, a car by its box.
    TArray<FKerbsideTarget> Two;
    FKerbsideTarget T; T.Kind = TEXT("use"); T.At = FVector(200.0, 0.0, 0.0); T.Radius = 30.f; Two.Add(T);
    T.At = FVector(120.0, 5.0, 0.0); Two.Add(T);
    double Far = 0.0;
    TestEqual(TEXT("The first the look meets"), UKerbsideChoices::Aimed(Two, FVector::ZeroVector, FVector::ForwardVector, FVector::ZeroVector, Far), 1);
    TestEqual(TEXT("Not behind you"), UKerbsideChoices::Aimed(Two, FVector::ZeroVector, -FVector::ForwardVector, FVector::ZeroVector, Far), INDEX_NONE);
    TestEqual(TEXT("Not further than an arm"), UKerbsideChoices::Aimed(Two, FVector::ZeroVector, FVector::ForwardVector, FVector(-400.0, 0.0, 0.0), Far), INDEX_NONE);
    T.At = FVector(150.0, 0.0, 0.0); T.Half = 60.f;
    TestEqual(TEXT("Somebody's knees are them too"), UKerbsideChoices::Aimed({ T }, FVector(0.0, 0.0, -50.0), FVector::ForwardVector, FVector::ZeroVector, Far), 0);
    FKerbsideTarget Car; Car.Kind = TEXT("car"); Car.Box = FBox(FVector(-220.0, -90.0, 0.0), FVector(220.0, 90.0, 150.0)); Car.Lies = FTransform(FRotator(0.f, 90.f, 0.f), FVector(300.0, 0.0, 0.0));
    TestEqual(TEXT("A car's far corner, as it is turned"), UKerbsideChoices::Aimed({ Car }, FVector(0.0, 200.0, 80.0), FVector::ForwardVector, FVector::ZeroVector, Far), 0);
    TestTrue(TEXT("and how far off its side is"), FMath::IsNearlyEqual(Far, 210.0, 1.0));
    TestEqual(TEXT("Past its end is no car"), UKerbsideChoices::Aimed({ Car }, FVector(0.0, 240.0, 80.0), FVector::ForwardVector, FVector::ZeroVector, Far), INDEX_NONE);
    // A bench along x, its back to the north of it (y 25): you face south, wherever along it you looked.
    TArray<FVector> Tops;
    for (int32 X = -8; X <= 8; ++X) for (int32 Y = -2; Y <= 3; ++Y) Tops.Emplace(X * 10.0, Y * 10.0, Y >= 2 ? 85.0 : 45.0);
    FVector2D Seat; float Yaw = 0.f;
    TestTrue(TEXT("A bench is sat on"), UKerbsideChoices::BenchSeat(Tops, FVector2D(40.0, 0.0), FVector2D(40.0, -100.0), Seat, Yaw));
    TestTrue(TEXT("where you looked, on the seat"), FMath::Abs(Seat.X - 40.0) < 8.0 && Seat.Y > -20.0 && Seat.Y < 12.0);
    TestTrue(TEXT("its back behind you"), FMath::Abs(FMath::FindDeltaAngleDegrees(Yaw, -90.f)) < 12.f);
    // The same bench with arms (at 90 to either side, 65 high), however it stands to the net, its middle and both its ends looked at.
    for (const double Deg : { 0.0, 20.0, 45.0, 59.0, 110.0 }) for (const double Look : { -70.0, -30.0, 0.0, 40.0, 74.0 })
    {
        const FVector2D Long(FMath::Cos(FMath::DegreesToRadians(Deg)), FMath::Sin(FMath::DegreesToRadians(Deg))), Wide(-Long.Y, Long.X), Spot = Long * Look; TArray<FVector> Net;
        for (int32 I = -6; I <= 6; ++I) for (int32 K = -6; K <= 6; ++K)
        {
            const FVector2D Q = Spot + FVector2D(I, K) * 10.0; const double U = Q | Long, V = Q | Wide;
            if (FMath::Abs(U) < 96.0 && V > -25.0 && V < 30.0) Net.Emplace(Q, V > 20.0 ? 90.0 : FMath::Abs(U) > 86.0 ? 65.0 : 46.0);
        }
        TestTrue(TEXT("A bench with arms is sat on"), UKerbsideChoices::BenchSeat(Net, Spot, Spot - Wide * 90.0, Seat, Yaw));
        const float Want = static_cast<float>(FMath::RadiansToDegrees(FMath::Atan2(-Wide.Y, -Wide.X)));
        if (FMath::Abs(FMath::FindDeltaAngleDegrees(Yaw, Want)) > 9.f || FMath::Abs(Seat | Long) > 70.0) AddError(FString::Printf(TEXT("A bench at %.0f, looked at %.0f along: %.0f off its way, %.0f along"), Deg, Look, FMath::FindDeltaAngleDegrees(Yaw, Want), Seat | Long));
    }
    TestFalse(TEXT("A wall is no bench"), UKerbsideChoices::BenchSeat({ FVector(0.0, 0.0, 110.0), FVector(10.0, 0.0, 110.0) }, FVector2D::ZeroVector, FVector2D(0.0, -100.0), Seat, Yaw));
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideSmallTest, "Kerbside.World.Small", EAutomationTestFlags::EditorContext | EAutomationTestFlags::ProductFilter)
bool FKerbsideSmallTest::RunTest(const FString&)
{
    TestEqual(TEXT("Not asked for: the whole city"), UKerbsideSmall::MetresFrom(TEXT("City -KerbsideTour=a.txt")), 0.f);
    TestEqual(TEXT("As asked"), UKerbsideSmall::MetresFrom(TEXT("City -KerbsideSmall=80 -KerbsideHour=14.5")), 80.f);
    TestEqual(TEXT("Never less than the ground under the camera"), UKerbsideSmall::MetresFrom(TEXT("-KerbsideSmall=5")), UKerbsideSmall::LeastMetres);
    TestEqual(TEXT("A share of the squares' range"), UKerbsideSmall::ShareOf(80.f, 200.f), .4f);
    TestEqual(TEXT("and never more than all of it"), UKerbsideSmall::ShareOf(900.f, 200.f), 1.f);
    TestEqual(TEXT("People for a third of the ring"), UKerbsideSmall::PeopleFor(140, 50.f, 150.f), 47);
    TestEqual(TEXT("A few at least"), UKerbsideSmall::PeopleFor(140, 5.f, 150.f), 12);
    TestEqual(TEXT("All where the ring is whole"), UKerbsideSmall::PeopleFor(140, 200.f, 150.f), 140);
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideTrimTest, "Kerbside.Trim", EAutomationTestFlags::EditorContext | EAutomationTestFlags::ProductFilter)
bool FKerbsideTrimTest::RunTest(const FString&)
{
    FKerbsideMoment M; M.Calm = 10.f; M.SinceTrim = 60.f;
    const auto Due = [&M] { return FString(FKerbsideTrim::Due(M)); };
    TestEqual(TEXT("Nothing has gone: nothing to give back"), Due(), FString());
    M.bGone = true;
    TestEqual(TEXT("Squares have gone and it is calm"), Due(), FString(TEXT("squares gone")));
    M.SinceTrim = 10.f;
    TestEqual(TEXT("Not again so soon"), Due(), FString());
    M.bAway = true;
    TestEqual(TEXT("At once when nobody looks"), Due(), FString(TEXT("away")));
    M.bAwayDone = true;
    TestEqual(TEXT("and once"), Due(), FString());
    M.bAway = false; M.SinceTrim = 60.f; M.bPhone = true;
    TestEqual(TEXT("The phone out"), Due(), FString(TEXT("phone")));
    M.Calm = 0.f; M.bAway = true; M.bAwayDone = false;
    TestEqual(TEXT("Never while driving or loading"), Due(), FString());

    constexpr uint64 MB = 1ull << 20;
    TestEqual(TEXT("A small thing: a block of 128"), KerbsideMetal::BlockFor(512 * MB, 4096, 128), 128 * MB);
    TestEqual(TEXT("A large one: its own size, and a little"), KerbsideMetal::BlockFor(512 * MB, 200 * MB, 128), 202 * MB);
    TestEqual(TEXT("Not known what for: as asked"), KerbsideMetal::BlockFor(512 * MB, 0, 128), 512 * MB);
    TestEqual(TEXT("Never more than asked"), KerbsideMetal::BlockFor(512 * MB, 511 * MB + 1, 128), 512 * MB);
    TestEqual(TEXT("Turned off"), KerbsideMetal::BlockFor(512 * MB, 4096, 0), 512 * MB);
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideBoomTest, "Kerbside.View.AsIn12", EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)
bool FKerbsideBoomTest::RunTest(const FString&)
{
    TestEqual(TEXT("As far as in 1.2"), GetDefault<AKerbsideWalker>()->Boom->TargetArmLength, 342.f);
    TestTrue(TEXT("with an arm that looks back"), GetDefault<AKerbsideWalker>()->Boom->IsA<UKerbsideBoom>());
    TestEqual(TEXT("Indoors never further"), UKerbsideBoom::Within(2400.f, true), 342.f);
    TestEqual(TEXT("In the street a little"), UKerbsideBoom::Within(2400.f, false), 700.f);
    TestEqual(TEXT("and as near as you like"), UKerbsideBoom::Within(200.f, true), 200.f);
    // (A control rotation's pitch runs from 0 to 360.)
    TestTrue(TEXT("Not up from the ground"), UKerbsideBoom::Pitched(60.f, false) == UKerbsideBoom::UpMost && 142.0 + 14.0 - UKerbsideBoom::OwnCm * FMath::Sin(FMath::DegreesToRadians(UKerbsideBoom::UpMost)) > 50.0);
    TestTrue(TEXT("Down as before"), FMath::IsNearlyEqual(UKerbsideBoom::Pitched(330.f, false), -30.f, .01f));
    TestTrue(TEXT("Through your own eyes up to the roofs"), UKerbsideBoom::Pitched(70.f, true) == 70.f);
    // At home, under a ceiling nothing meets, 2.95 m up: from every steepness under it, along the same way; in the street as it was.
    const FVector Shoulder(0.0, 0.0, 142.0);
    for (const double Down : { 8.0, 35.0, 45.0, 60.0, 70.0, 80.0 })
    {
        const FVector Way = FRotator(-Down, 30.0, 0.0).Vector(), Far = Shoulder - Way * 342.0, At = UKerbsideBoom::Under(Shoulder, Far, UKerbsideBoom::RoomCm);
        TestTrue(FString::Printf(TEXT("Under the ceiling, looking down %.0f"), Down), At.Z <= 277.01 && FVector::Dist(At, Shoulder) >= FMath::Min(342.0, 130.0));
        TestTrue(TEXT("still looking at you"), FVector::Coincident((Shoulder - At).GetSafeNormal(), Way, .9999f));
    }
    const FVector High = Shoulder + FVector(-100.0, 0.0, 300.0);
    TestTrue(TEXT("In the street as it was"), UKerbsideBoom::Under(Shoulder, High, TNumericLimits<double>::Max()) == High);
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideJoinTest, "Kerbside.World.Join", EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)
bool FKerbsideJoinTest::RunTest(const FString&)
{
    // (Two boxes of their own, in two materials: a third in the first's.)
    UStaticMesh* Box = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Cube.Cube"));
    UMaterialInterface* Worn[] = { LoadObject<UMaterialInterface>(nullptr, TEXT("/Engine/BasicShapes/BasicShapeMaterial.BasicShapeMaterial")),
        LoadObject<UMaterialInterface>(nullptr, TEXT("/Engine/EngineMaterials/WorldGridMaterial.WorldGridMaterial")) };
    if (!TestTrue(TEXT("The engine's own box"), Box && Worn[0] && Worn[1])) return false;
    TArray<UStaticMeshComponent*> Pieces;
    for (int32 I = 0; I < 3; ++I)
    {
        UStaticMeshComponent* Piece = NewObject<UStaticMeshComponent>();
        Piece->SetStaticMesh(DuplicateObject<UStaticMesh>(Box, GetTransientPackage()));
        Piece->SetMaterial(0, Worn[I % 2]);
        Pieces.Add(Piece);
    }
    const auto Read = [this](const FString& Text) { TSharedPtr<FJsonObject> Out; TestTrue(TEXT("It can be read"), FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Text), Out)); return Out; };
    const TSharedPtr<FJsonObject> Before = Read(UKerbsideJoinLibrary::Describe(Pieces));
    UStaticMesh* Joined = UKerbsideJoinLibrary::Join(Pieces, TEXT("/Temp/KerbsideJoinTest"));
    if (!Before || !TestNotNull(TEXT("Three boxes make one model"), Joined)) return false;
    TestEqual(TEXT("in two materials"), Joined->GetStaticMaterials().Num(), 2);
    TestTrue(TEXT("with no light shape"), !Joined->bGenerateMeshDistanceField);
    UStaticMeshComponent* One = NewObject<UStaticMeshComponent>();
    One->SetStaticMesh(Joined);
    const TSharedPtr<FJsonObject> After = Read(UKerbsideJoinLibrary::Describe({ One }));
    if (!After) return false;
    for (const TPair<FString, TSharedPtr<FJsonValue>>& Of : Before->GetObjectField(TEXT("materials"))->Values)
    {
        const TArray<TSharedPtr<FJsonValue>>* Now = nullptr;
        TestTrue(TEXT("Every triangle in the material it wore"), After->GetObjectField(TEXT("materials"))->TryGetArrayField(Of.Key, Now) && (*Now)[0]->AsNumber() == Of.Value->AsArray()[0]->AsNumber());
    }
    Pieces[1]->SetCollisionProfileName(TEXT("NoCollision"));
    TestNull(TEXT("What is met in another way is not joined"), UKerbsideJoinLibrary::Join(Pieces, TEXT("/Temp/KerbsideJoinTestB")));
    Joined->GetPackage()->SetDirtyFlag(false);
    return true;
}

#endif
