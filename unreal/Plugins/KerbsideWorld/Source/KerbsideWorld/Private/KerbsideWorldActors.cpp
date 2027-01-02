#include "KerbsideWorldActors.h"
#include "KerbsideRoomSolids.h"
#include "KerbsideAble.h"
#include "KerbsideBike.h"
#include "KerbsideSmall.h"
#include "KerbsideChoices.h"
#include "KerbsideClimb.h"
#include "KerbsideCrime.h"
#include "KerbsideDoors.h"
#include "KerbsideGlass.h"
#include "KerbsideHoops.h"
#include "KerbsideKeys.h"
#include "KerbsideLiveCity.h"
#include "KerbsidePlay.h"
#include "KerbsideRace.h"
#include "KerbsideTraffic.h"
#include "KerbsideWater.h"
#include "KerbsideHomeEditor.h"
#include "KerbsideTutorial.h"
#include "KerbsideWho.h"
#include "KerbsideBoom.h"
#include "KerbsideShopFloor.h"
#include "KerbsideKitchen.h"
#include "KerbsideMenu.h"
#include "KerbsideVault.h"
#include "Components/HierarchicalInstancedStaticMeshComponent.h"
#include "Camera/CameraComponent.h"
#include "Components/BoxComponent.h"
#include "Misc/ScopeExit.h"
#include "Components/CapsuleComponent.h"
#include "Components/DirectionalLightComponent.h"
#include "Components/ExponentialHeightFogComponent.h"
#include "Components/InputComponent.h"
#include "EngineUtils.h"
#include "InputCoreTypes.h"
#include "KerbsideCelestialSky.h"
#include "KerbsidePhysicalMaterial.h"
#include "Animation/AnimInstance.h"
#include "HAL/PlatformMemory.h"
#include "Misc/FileHelper.h"
#include "RenderTimer.h"
#include "DynamicRHI.h"
#include "KerbsideMoves.h"
#include "KerbsideGaitAnim.h"
#include "Components/ChildActorComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/SkeletalMesh.h"
#include "GameFramework/SpringArmComponent.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "PhysicalMaterials/PhysicalMaterial.h"
#include "Components/SkyAtmosphereComponent.h"
#include "Components/SkyLightComponent.h"
#include "Engine/StaticMesh.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GameFramework/PlayerController.h"
#include "PhysicsEngine/BodySetup.h"
#include "Engine/Engine.h"
#include "Engine/Canvas.h"
#include "Components/PostProcessComponent.h"
#include "UnrealClient.h"
#include "Kismet/KismetSystemLibrary.h"
#include "Engine/Font.h"
#include "Engine/OverlapResult.h"
#include "Engine/World.h"
#include "WorldPartition/WorldPartitionRuntimeCell.h"
#include "WorldPartition/WorldPartitionStreamingSource.h"
#include "WorldPartition/WorldPartitionSubsystem.h"
#include "Components/PrimitiveComponent.h"
#include "VT/RuntimeVirtualTexture.h"
#include "VT/RuntimeVirtualTextureEnum.h"
#include "Components/SpotLightComponent.h"
#include "HAL/IConsoleManager.h"
#include "Kismet/KismetMaterialLibrary.h"
#include "Materials/MaterialParameterCollection.h"
#if WITH_EDITOR
#include "StaticMeshCompiler.h"
#endif

AKerbsideSky::AKerbsideSky()
{
    RootComponent = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));
    Atmosphere = CreateDefaultSubobject<USkyAtmosphereComponent>(TEXT("Atmosphere"));
    Atmosphere->SetupAttachment(RootComponent);
    Sun = CreateDefaultSubobject<UDirectionalLightComponent>(TEXT("Sun"));
    Sun->SetupAttachment(RootComponent);
    Sun->SetMobility(EComponentMobility::Movable);
    Sun->SetIntensity(110000.f); // Lux; pair with EV100 exposure, not the web shader's tint.
    Sun->bAtmosphereSunLight = true;
    Sun->AtmosphereSunLightIndex = 0;
    Sun->LightSourceAngle = .5357f;
    Sun->SetCastShadows(true);
    SkyLight = CreateDefaultSubobject<USkyLightComponent>(TEXT("SkyLight"));
    SkyLight->SetupAttachment(RootComponent);
    SkyLight->SetMobility(EComponentMobility::Movable);
    SkyLight->SetRealTimeCaptureEnabled(true);
    SkyLight->SetIntensity(1.f);
    Fog = CreateDefaultSubobject<UExponentialHeightFogComponent>(TEXT("Fog"));
    Fog->SetupAttachment(RootComponent);
    Fog->SetFogDensity(.002f);
    Fog->SetVolumetricFog(true);
    Look = CreateDefaultSubobject<UPostProcessComponent>(TEXT("Look"));
    Look->SetupAttachment(RootComponent);
    Look->bUnbound = true;
    Look->Settings.bOverride_AutoExposureBias = true;
    Look->Settings.AutoExposureBias = ExposureBias;
}

void AKerbsideSky::UpdateDaylight()
{
    // Directional light points from sun to ground; north is -Y in this ENU consumer.
    Sun->SetRelativeRotation(FRotator(-SunElevation, SunBearing + 90.f, 0.f));
    if (Look) Look->Settings.AutoExposureBias = ExposureBias;
}

void AKerbsideSky::OnConstruction(const FTransform& Transform)
{
    Super::OnConstruction(Transform);
    UpdateDaylight();
}

AKerbsideWalker::AKerbsideWalker(const FObjectInitializer& ObjectInitializer)
    : Super(ObjectInitializer.SetDefaultSubobjectClass<UKerbsideMovement>(ACharacter::CharacterMovementComponentName))
{
    // The app's walker: an everyday 1.75 m (module 22 AVATAR_HEIGHT), not the seven feet it was.
    // (As broad as the city's people, 48 cm: at 64 a room's door of 88 left twelve either side, and eighty-odd shops could not be entered.)
    GetCapsuleComponent()->InitCapsuleSize(24.f, 87.5f);
    GetCapsuleComponent()->SetCollisionProfileName(TEXT("Pawn"));
    // The walker faces where the arrows steer it (Steer), not where the mouse looks.
    bUseControllerRotationYaw = false;
    GetCharacterMovement()->bOrientRotationToMovement = false;
    GetCharacterMovement()->MaxWalkSpeed = WalkCmPerSecond;
    // Up to speed in the app's 0.55 s, stopped in its 0.25 s (module 26 WALK_WAY_ON_S / OFF_S).
    GetCharacterMovement()->MaxAcceleration = SprintCmPerSecond / .55f;
    GetCharacterMovement()->BrakingDecelerationWalking = SprintCmPerSecond / .25f;
    GetCharacterMovement()->JumpZVelocity = 315.f;   // half a metre up, as the app's jump
    GetCharacterMovement()->AirControl = .35f;
    GetCharacterMovement()->MaxStepHeight = 20.f; // Curbs, not wall/fence climbing (catalogue step_height_m).
    GetCharacterMovement()->SetWalkableFloorAngle(45.f);
    GetCharacterMovement()->GravityScale = 1.f;
    GetCharacterMovement()->bUseFlatBaseForFloorChecks = true;
    Camera = CreateDefaultSubobject<UCameraComponent>(TEXT("Camera"));
    Camera->SetupAttachment(GetCapsuleComponent());
    Camera->SetRelativeLocation(FVector(0.f, 0.f, 74.5f));   // eyes 1.62 m up
    Camera->bUsePawnControlRotation = true;
    Camera->FieldOfView = 85.f;
    NearbyThings = CreateDefaultSubobject<UKerbsideNearbyComponent>(TEXT("NearbyThings"));
    Boom = CreateDefaultSubobject<UKerbsideBoom>(TEXT("Boom"));
    Boom->SetupAttachment(GetCapsuleComponent());
    // Spawn's third person, as the app's indoor camera has it (module 21 INDOOR_CAMERA): a pivot
    // 1.42 m up, 3.42 m back, a third of a metre over the shoulder, kept .18 m off any wall.
    Boom->SetRelativeLocation(FVector(0.f, 0.f, 54.5f));
    Boom->TargetArmLength = UKerbsideBoom::OwnCm;
    Boom->SocketOffset = FVector(0.f, 32.f, 14.f);
    Boom->bUsePawnControlRotation = true;
    Boom->bDoCollisionTest = true;
    Boom->ProbeSize = 18.f;
    // (The view comes after you a tenth of a second behind: FollowView, not the arm's own lag, whose distance changed with the
    // length of each frame, so that you shook against the view as you walked.)
    Boom->bEnableCameraLag = false;
    // The view turns smoothly to where it is asked to (a mouse flick, the swing round behind the
    // walker): it did not fly round with every count of the mouse.
    Boom->bEnableCameraRotationLag = true;
    Boom->CameraRotationLagSpeed = 16.f;   // (at 9 it trailed the hand by a tenth of a second)
    ShoulderCamera = CreateDefaultSubobject<UCameraComponent>(TEXT("ShoulderCamera"));
    ShoulderCamera->SetupAttachment(Boom, USpringArmComponent::SocketName);
    ShoulderCamera->FieldOfView = 80.f;
    ShoulderCamera->SetAutoActivate(true);
    Camera->SetAutoActivate(false);
    Appearance = CreateDefaultSubobject<UChildActorComponent>(TEXT("Appearance"));
    Appearance->SetupAttachment(GetMesh());
    // The mannequin stands on the capsule's foot and faces the way the walker walks.
    GetMesh()->SetRelativeLocationAndRotation(FVector(0.f, 0.f, -GetCapsuleComponent()->GetUnscaledCapsuleHalfHeight()),
                                              FRotator(0.f, -90.f, 0.f));
    GetMesh()->SetRelativeScale3D(FVector(.97f));   // the 1.8 m mannequin at 1.75 m
    // Seen from behind at first (the app starts there); F goes into the eyes, where the body is hidden.
    GetMesh()->SetOwnerNoSee(false);
    GetMesh()->SetCastShadow(true);
    GetMesh()->bCastHiddenShadow = true;
    PrimaryActorTick.bCanEverTick = true;
}

int32 AKerbsideWalker::PickCharacter(const TArray<FString>& Names, int32 Count, const FString& Asked, int32 Roll)
{
    if (Count <= 0) return INDEX_NONE;
    if (!Asked.IsEmpty())
    {
        if (Asked.IsNumeric()) return FMath::Clamp(FCString::Atoi(*Asked), 0, Count - 1);
        for (int32 I = 0; I < FMath::Min(Count, Names.Num()); ++I)
            if (Names[I].Equals(Asked, ESearchCase::IgnoreCase)) return I;
    }
    return ((Roll % Count) + Count) % Count;
}

bool AKerbsideWalker::HasMoves(const FSoftObjectPath& Body) { return !Body.IsNull() && !Body.GetAssetName().EndsWith(TEXT("_C")); }

float AKerbsideWalker::GripFor(float SurfaceFriction)
{
    return FMath::Clamp(SurfaceFriction / .7f, .2f, 1.3f);
}

float AKerbsideWalker::SoleCm(const USkeletalMesh* Body)
{
    // The app's people stand barefoot on zero, and their shoes go under it by the sole.
    if (!Body) return 0.f;
    const FBoxSphereBounds Bounds = Body->GetImportedBounds();
    return FMath::Clamp(static_cast<float>(Bounds.BoxExtent.Z - Bounds.Origin.Z), 0.f, 8.f);
}

void AKerbsideWalker::PutOn(USkeletalMeshComponent* Own, USkeletalMesh* Body, float Scale)
{
    if (Own->GetSkeletalMeshAsset() != Body) Own->SetSkeletalMesh(Body);
    Own->SetVisibility(true);
    // (Its bones moved on out of sight too: a move that once took it out of the picture left it there for good.)
    Own->VisibilityBasedAnimTickOption = EVisibilityBasedAnimTickOption::AlwaysTickPoseAndRefreshBones;
    Own->SetRelativeScale3D(FVector(Scale));
    const FKerbsideGaitClips Clips = FKerbsideGaitClips::Beside(Body);
    if (!Clips.IsValid()) return;
    if (!Cast<UKerbsideGaitAnim>(Own->GetAnimInstance())) Own->SetAnimInstanceClass(UKerbsideGaitAnim::StaticClass());
    if (UKerbsideGaitAnim* Gait = Cast<UKerbsideGaitAnim>(Own->GetAnimInstance())) Gait->Clips = Clips;
}

void AKerbsideWalker::WearBody(USkeletalMesh* Body, float MadeCm, float TallCm, float Sole, const FString& Called)
{
    Appearance->SetChildActorClass(nullptr);
    const float Scale = TallCm / MadeCm;
    PutOn(GetMesh(), Body, Scale);
    WornZ = Sole * Scale - GetCapsuleComponent()->GetUnscaledCapsuleHalfHeight();
    GetMesh()->SetRelativeLocation(FVector(0.f, 0.f, WornZ + SetDown));
    Wearing = INDEX_NONE;
    CharacterName = Called;
}

bool AKerbsideWalker::WearCharacter(int32 Index)
{
    if (!Roster.IsValidIndex(Index)) return false;
    UObject* Loaded = Roster[Index].TryLoad();
    if (!Loaded) return false;
    UClass* Anim = Animation.IsNull() ? nullptr : Animation.TryLoadClass<UAnimInstance>();
    USkeletalMeshComponent* Own = GetMesh();
    if (USkeletalMesh* Body = Cast<USkeletalMesh>(Loaded))
    {
        Appearance->SetChildActorClass(nullptr);
        // One of the app's own people walks on its own clips; a mannequin on Epic's locomotion.
        const FKerbsideGaitClips Clips = FKerbsideGaitClips::Beside(Body);
        PutOn(Own, Body, 1.f);
        if (!Clips.IsValid()) Own->SetAnimInstanceClass(Anim);
        // At the walker's own height, whatever the body was made at.
        const float Tall = Body->GetImportedBounds().BoxExtent.Z * 2.f;
        Own->SetRelativeScale3D(FVector(Clips.IsValid() && Tall > 120.f && Tall < 230.f ? 2.f * GetCapsuleComponent()->GetUnscaledCapsuleHalfHeight() / Tall : .97f));
        WornZ = SoleCm(Body) * Own->GetRelativeScale3D().Z - GetCapsuleComponent()->GetUnscaledCapsuleHalfHeight();
        Own->SetRelativeLocation(FVector(0.f, 0.f, WornZ + SetDown));
    }
    else if (UClass* Class = Cast<UClass>(Loaded))
    {
        // A built MetaHuman: its body, face and clothes follow the walker's animated mesh, which
        // is still played (for the pose) but not drawn. The walker's own mesh has to be a body on
        // the same bones: with none, there was no pose to follow, and the MetaHuman slid along
        // stiff (and warned of a bone out of range thousands of times a minute).
        USkeletalMesh* Base = nullptr;
        for (const FSoftObjectPath& Path : Roster)
        {
            USkeletalMesh* Mesh = Cast<USkeletalMesh>(Path.TryLoad());
            if (Mesh && !FKerbsideGaitClips::Beside(Mesh).IsValid()) { Base = Mesh; break; }
        }
        if (!Base) Base = Cast<USkeletalMesh>(PoseMesh.TryLoad());
        if (!Base || !Anim)
        {
            UE_LOG(LogTemp, Warning, TEXT("Kerbside walker: no mannequin to pose %s with; passed over"), *Class->GetName());
            return false;
        }
        Own->SetSkeletalMesh(Base);
        Own->SetAnimInstanceClass(Anim);
        Own->SetRelativeScale3D(FVector(.97f));
        Appearance->SetChildActorClass(Class);
        if (AActor* Child = Appearance->GetChildActor())
        {
            // (Yours: the engine gives a child actor no owner, and what is hidden from its owner alone was then hidden from nobody.)
            Child->SetOwner(this);
            TArray<USkeletalMeshComponent*> Parts;
            Child->GetComponents<USkeletalMeshComponent>(Parts);
            for (USkeletalMeshComponent* Part : Parts)
            {
                Part->SetLeaderPoseComponent(Own, true);
                Part->SetOwnerNoSee(IsFirstPerson());
                Part->bCastHiddenShadow = true;
            }
        }
        Own->SetVisibility(false);
        Own->VisibilityBasedAnimTickOption = EVisibilityBasedAnimTickOption::AlwaysTickPoseAndRefreshBones;
    }
    else return false;
    Wearing = Index;
    CharacterName = RosterNames.IsValidIndex(Index) ? RosterNames[Index] : Roster[Index].GetAssetName();
    UE_LOG(LogTemp, Display, TEXT("Kerbside walker wears %s"), *CharacterName);
    return true;
}

void AKerbsideWalker::BeginPlay()
{
    Super::BeginPlay();
    BaseGroundFriction = GetCharacterMovement()->GroundFriction;
    BaseBraking = GetCharacterMovement()->BrakingDecelerationWalking;
    Heading = GetActorRotation().Yaw;
    StartedAt = FVector2D(GetActorLocation());
    // The engine's own warnings (in red, over the street) are for the log; -KerbsideMessages shows them.
    if (GEngine && !FParse::Param(FCommandLine::Get(), TEXT("KerbsideMessages"))) GEngine->Exec(GetWorld(), TEXT("DISABLEALLSCREENMESSAGES"));
    if (FParse::Param(FCommandLine::Get(), TEXT("KerbsideNearby"))) NearbyThings->bShowOnScreen = true;
    FParse::Value(FCommandLine::Get(), TEXT("KerbsideShots="), ShotsDir);
    FParse::Value(FCommandLine::Get(), TEXT("KerbsideLook="), LookSensitivity);
    ShotsAfter = UKerbsideSmall::TourAfter(ShotsAfter);
    FParse::Value(FCommandLine::Get(), TEXT("KerbsideShotsAfter="), ShotsAfter);
    if (FString File; FParse::Value(FCommandLine::Get(), TEXT("KerbsideTour="), File)) LoadTour(File);
    FParse::Value(FCommandLine::Get(), TEXT("KerbsideNext="), NextDir);
    bShotsQuit = FParse::Param(FCommandLine::Get(), TEXT("KerbsideShotsQuit"));
    CaptureMouse();
    FString Asked;
    FParse::Value(FCommandLine::Get(), TEXT("KerbsideCharacter="), Asked);
    // Yours, kept with your life; the first time you are asked (KerbsideWho.h). By chance only for a tour, with nobody to ask.
    if (UKerbsideWho* Who = Asked.IsEmpty() ? UKerbsideWho::In(GetWorld()) : nullptr)
        if (Who->Begin(this, !Tour.Num() && ShotsDir.IsEmpty() && NextDir.IsEmpty() && !FApp::IsUnattended())) return;
    const int32 Pick = PickCharacter(RosterNames, Roster.Num(), Asked, FMath::Rand());
    // A roster entry that will not load is passed over for the next one. By chance only somebody who can punch, throw and
    // work: the captured moves are the app's own people's, and on a MetaHuman not one of them showed (29 December 2026).
    // Asked for by name (-KerbsideCharacter=), anybody.
    bool bWorn = false;
    for (int32 Any = Asked.IsEmpty() ? 0 : 1; Any < 2 && !bWorn; ++Any)
        for (int32 Tries = 0; Pick != INDEX_NONE && Tries < Roster.Num() && !bWorn; ++Tries)
            if (const int32 Next = (Pick + Tries) % Roster.Num(); Any || HasMoves(Roster[Next])) bWorn = WearCharacter(Next);
}

float AKerbsideWalker::GroundSpeed(FVector2D& At, FVector2D& Way, const FVector2D& Now, float Asked, float Dt)
{
    const FVector2D By = Dt > 0.f ? (Now - At) / Dt : FVector2D::ZeroVector;
    At = Now;
    // (Put somewhere else: that was no walk.)
    if (By.Size() > 2500.0) { Way = FVector2D::ZeroVector; return Asked; }
    Way += (By - Way) * (1.0 - FMath::Exp(-Dt / .07));
    const float Gets = static_cast<float>(Way.Size());
    return FMath::Min(Asked, Gets * 1.5f * FMath::SmoothStep(12.f, 40.f, Gets));
}

void AKerbsideWalker::Tick(float DeltaSeconds)
{
    Super::Tick(DeltaSeconds);
    if (!Controller && IsHidden() && Tour.Num()) { TakeTour(DeltaSeconds); return; }
    UCharacterMovementComponent* Move = GetCharacterMovement();
    const FHitResult& Floor = Move->CurrentFloor.HitResult;
    float Surface = .7f;
    if (Move->CurrentFloor.bBlockingHit)
    {
        if (const UPrimitiveComponent* Ground = Floor.GetComponent())
            if (const FBodyInstance* Body = Ground->GetBodyInstance())
                Surface = UKerbsidePhysicalMaterial::WalkingFriction(Body->GetSimplePhysicalMaterial());
    }
    const float Grip = GripFor(Surface);
    Move->GroundFriction = BaseGroundFriction * Grip;
    Move->BrakingDecelerationWalking = BaseBraking * Grip;
    // (In a move of the library, or being taken down: body and feet are its own, KerbsideMoves.h.)
    UKerbsideMoves* Moves = UKerbsideMoves::In(GetWorld());
    const bool bLed = Moves && Moves->IsActing(this);
    // (What the walk's legs go by is what the ground does under them, not what was asked of them.)
    const float Gets = GroundSpeed(WentFrom, Went, FVector2D(GetActorLocation()), GetVelocity().Size2D(), DeltaSeconds);
    if (bLed) IsBusy();
    if (UKerbsideGaitAnim* Gait = bLed ? nullptr : Cast<UKerbsideGaitAnim>(GetMesh()->GetAnimInstance()))
    {
        Gait->Speed = Move->IsMovingOnGround() && !bCarried ? Gets : GetVelocity().Size2D();
        Gait->BodyScale = GetMesh()->GetRelativeScale3D().Z;
        Gait->Turning = Move->IsMovingOnGround() ? TurningNow : 0.f;
    }
    SinceLook += DeltaSeconds;
    ControlsHintSeconds = FMath::Max(0.f, ControlsHintSeconds - DeltaSeconds);
    ListenForFlight();
    // (Knocked off the seat, or taken by a move of somebody else's.)
    if (bLed && bSat && Seating.IsOn()) { EndSit(); Move->SetMovementMode(MOVE_Walking); }
    if (Jumping.IsOn() && (bFlying || bAtBall || bLed || bHeldFast || bSat || bCarried)) Jumping.Drop(this);
    if (bFlying) FlyOn(DeltaSeconds);
    else if (bAtBall) { if (const AKerbsideHoops* Hoops = AKerbsideHoops::In(GetWorld())) Hoops->LookOn(*Boom, *ShoulderCamera, DeltaSeconds); }
    else if (bLed) TurningNow = 0.f;          // (in a captured move: KerbsideMoves.h)
    else if (bHeldFast) BeHeld(DeltaSeconds);
    else if (bSat) SitOn(DeltaSeconds);
    else if (bCarried) TurningNow = 0.f;      // (where it is, is the climb's or the bicycle's to say)
    else if (IsBusy())
    {
        TurningNow = 0.f; TurnBackLeft = 0.f;
        Move->Velocity.X = Move->Velocity.Y = 0.0;
        if (Tour.Num() == 0) KeepOnGround(DeltaSeconds);
    }
    else
    {
        if (Jumping.Step(this, DeltaSeconds)) TurningNow = 0.f; else Steer(DeltaSeconds);
        KeepOnGround(DeltaSeconds);
    }
    if (bOwnAct && (!IsFirstPerson() || GetWorld()->GetTimeSeconds() > OwnActUntil)) ShowOwnAct(false);
    if (const AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld()); !bAtBall && Boom && (bCourtView || (Play && Play->IsInCourt())))
    {
        const bool bCourt = Play && Play->IsInCourt();
        const FVector Side = bCourt ? FVector(0.0, 66.0, 38.0) : FVector(0.0, 32.0, 14.0);
        Boom->SocketOffset = bCourt ? FMath::VInterpTo(Boom->SocketOffset, Side, DeltaSeconds, 6.f) : Side;
        bCourtView = bCourt;
    }
    LookFrom();
    // Backed against a wall the view comes in to your shoulder: your own head is not drawn over it.
    if (!IsFirstPerson() && ShoulderCamera)
        HideOwnBody(FVector::DistSquared(ShoulderCamera->GetComponentLocation(), GetActorLocation() + FVector(0.0, 0.0, 60.0)) < FMath::Square(GetMesh()->bOwnerNoSee ? 75.0 : 60.0));
    if (Tour.Num() || NextWaited > 0.f) TakeTour(DeltaSeconds);
    else if (!ShotsDir.IsEmpty()) TakeShots(DeltaSeconds);
}

void AKerbsideWalker::ListenForFlight()
{
    const APlayerController* Player = Tour.Num() ? nullptr : Cast<APlayerController>(Controller);
    if (!Player || bHeldFast || bAtBall || bSat || UKerbsideChoices::TakesArrows(GetWorld())) return;
    const FKey Arrows[4] = {EKeys::Up, EKeys::Down, EKeys::Left, EKeys::Right};
    for (int32 i = 0; i < 4; ++i)
    {
        if (!Player->WasInputKeyJustPressed(Arrows[i])) continue;
        const double Now = FPlatformTime::Seconds();
        CodeAt = CodeNext(Now - CodeLast < 1.5 ? CodeAt : 0, i);
        CodeLast = Now;
        if (CodeAt == 8) { CodeAt = 0; Fly(!bFlying); }
    }
}

void AKerbsideWalker::Fly(bool bOff)
{
    if (bOff == bFlying) return;
    Carry(false);
    bFlying = bOff;
    UE_LOG(LogTemp, Display, TEXT("Kerbside walker: %s at %s"), bOff ? TEXT("flying") : TEXT("down"), *GetActorLocation().ToCompactString());
    if (bOff)
    {
        bWaiting = false;
        GetCharacterMovement()->StopMovementImmediately();
        GetCharacterMovement()->DisableMovement();
        SetActorEnableCollision(false);
        // Seen through the eyes, with no body in the way; as it was again on the ground.
        if ((bWasBehind = !IsFirstPerson())) ToggleView();
        if (!Tour.Num()) SetActorLocation(GetActorLocation() + FVector(0, 0, 1500), false, nullptr, ETeleportType::TeleportPhysics);
        return;
    }
    SetActorEnableCollision(true);
    if (bWasBehind && IsFirstPerson()) ToggleView();
    // On the street under you: a roof is no ground (KeepOnGround waits for it, and goes back where there is none).
    StandAt(FVector2D(GetActorLocation()), Controller ? Controller->GetControlRotation().Yaw : Heading, false);
}

void AKerbsideWalker::FlyOn(float Dt)
{
    TurningNow = 0.f;
    const APlayerController* Player = Tour.Num() ? nullptr : Cast<APlayerController>(Controller);
    if (!Player || IsMouseFree()) return;
    const auto Down = [Player](const FKey& A, const FKey& B) { return Player->IsInputKeyDown(A) || Player->IsInputKeyDown(B) ? 1.0 : 0.0; };
    const FRotator Look = Controller->GetControlRotation();
    FVector Way = Look.Vector() * (Down(EKeys::W, EKeys::Up) - Down(EKeys::S, EKeys::Down))
        + FRotationMatrix(FRotator(0.f, Look.Yaw, 0.f)).GetUnitAxis(EAxis::Y) * (Down(EKeys::D, EKeys::Right) - Down(EKeys::A, EKeys::Left))
        + FVector::UpVector * (Down(EKeys::SpaceBar, EKeys::SpaceBar) - Down(EKeys::LeftControl, EKeys::RightControl));
    FVector At = GetActorLocation() + Way.GetClampedToMaxSize(1.0) * (bSprint ? 9000.0 : 2200.0) * FMath::Min(Dt, .1f);
    At.Z = FMath::Clamp(At.Z, -2000.0, 120000.0);
    SetActorLocation(At, false, nullptr, ETeleportType::TeleportPhysics);
}

void AKerbsideWalker::Carry(bool bOn)
{
    if (bOn == bCarried) return;
    if (bOn && bSat) GetUp();
    bCarried = bOn;
    SetActorEnableCollision(!bOn);
    TurningNow = TurnBackLeft = 0.f;
    if (UKerbsideGaitAnim* Gait = Cast<UKerbsideGaitAnim>(GetMesh()->GetAnimInstance())) { Gait->Limbs.Clear(); if (!bOn && !bHeldFast) Gait->Do(NAME_None); }
    if (bOn) { GetCharacterMovement()->StopMovementImmediately(); GetCharacterMovement()->DisableMovement(); }
    else if (!bWaiting && !bHeldFast && !bFlying) GetCharacterMovement()->SetMovementMode(MOVE_Walking);
}

void AKerbsideWalker::CarryTo(const FVector& Feet, float Yaw, float SpeedCm)
{
    if (!bCarried) return;
    Heading = FRotator::NormalizeAxis(Yaw);
    // (What the city is told of how fast you go, and what the picture is loaded ahead by.)
    GetCharacterMovement()->Velocity = FRotator(0.f, Heading, 0.f).Vector() * SpeedCm;
    SetActorLocationAndRotation(Feet + FVector(0.0, 0.0, GetCapsuleComponent()->GetScaledCapsuleHalfHeight() + 2.0), FRotator(0.f, Heading, 0.f), false, nullptr, ETeleportType::TeleportPhysics);
}

void AKerbsideWalker::StandAt(const FVector2D& At, float Yaw, bool bSeeAlong)
{
    Carry(false);
    EndSit();
    WaitingAt = At; WaitingYaw = Yaw; bSeeAlongThen = bSeeAlong;
    WaitedSeconds = 0.f; TilesInFor = 0.f; bWaiting = true; bIndoorsBelow = false;
    GetCharacterMovement()->StopMovementImmediately();
    GetCharacterMovement()->DisableMovement();
    // Over the place, so the tiles there are the ones brought in.
    SetActorLocation(FVector(At, GetActorLocation().Z), false, nullptr, ETeleportType::TeleportPhysics);
    Heading = Yaw;
    TurnBackLeft = 0.f;
}

void AKerbsideWalker::StandIn(const FVector& Feet, float Yaw)
{
    Carry(false);
    EndSit();
    bWaiting = false; bIndoorsBelow = true;
    GetCharacterMovement()->StopMovementImmediately();
    SetActorLocation(Feet + FVector(0.0, 0.0, GetCapsuleComponent()->GetScaledCapsuleHalfHeight() + 4.0), false, nullptr, ETeleportType::TeleportPhysics);
    GetCharacterMovement()->SetMovementMode(MOVE_Walking);
    Heading = Yaw; TurnBackLeft = 0.f;
    SetActorRotation(FRotator(0.f, Yaw, 0.f));
    if (Controller) Controller->SetControlRotation(FRotator(-8.f, Yaw, 0.f));
}

void AKerbsideWalker::SitAt(const FVector& Feet, float Yaw, float RaiseCm)
{
    if (bFlying || bAtBall || bHeldFast || bWaiting || bCarried) return;
    if (!bSat) { SatFrom = GetActorLocation(); EyesWere = static_cast<float>(Camera->GetRelativeLocation().Z); }
    bSat = true; bKeysUp = false; SatFor = 0.f; SatYaw = Yaw; TurningNow = TurnBackLeft = 0.f;
    // (Down on to it as it was captured, tools/moves SitDown; the seat the hips come to is the same as in "Sit".)
    const UAnimSequence* Down = FKerbsideGaitClips::Clip(GetMesh()->GetSkeletalMeshAsset(), TEXT("SitDown"));
    DownFor = Down ? FMath::Min(Down->GetPlayLength(), 3.f) : 0.f;
    // (In the captured move the hips are behind the feet's point, 24 cm in her and 29 in him: forward by that, or you sit in the chair's back.)
    SatAt = Feet + FRotator(0.f, Yaw, 0.f).Vector() * 26.0 + FVector(0.0, 0.0, GetCapsuleComponent()->GetScaledCapsuleHalfHeight() + RaiseCm);
    GetCharacterMovement()->StopMovementImmediately();
    GetCharacterMovement()->DisableMovement();
    // (Through the eyes you look the way the seat does; from behind, the view stays where it is.)
    if (Controller && IsFirstPerson()) Controller->SetControlRotation(FRotator(-7.f, Yaw, 0.f));
}

void AKerbsideWalker::SitOnSeat(const FKerbsideSeatPlace& Where)
{
    if (bFlying || bAtBall || bHeldFast || bWaiting || bCarried) return;
    if (bSat) EndSit();
    Jumping.Drop(this);
    if (!Seating.Sit(this, Where)) { SitAt(Where.At, Where.Yaw, FMath::Clamp(Where.HighCm - 45.f, -8.f, 40.f)); return; }
    bSat = true; TurningNow = TurnBackLeft = 0.f; SatFrom = GetActorLocation();
    GetCharacterMovement()->StopMovementImmediately();
    GetCharacterMovement()->DisableMovement();
}

void AKerbsideWalker::SitOn(float Dt)
{
    if (Seating.IsOn())
    {
        const bool bKeys = FMath::Abs(ForwardHeld) > .1f || FMath::Abs(RightHeld) > .1f;
        if (Seating.Step(this, Dt, bKeys)) { Heading = static_cast<float>(GetActorRotation().Yaw); return; }
        bSat = false; Heading = static_cast<float>(GetActorRotation().Yaw);
        GetCharacterMovement()->SetMovementMode(MOVE_Walking);
        return;
    }
    // Over to it from where you stood, turned, in half a second; and down, as long as the captured move takes (in half a second without it).
    SatFor += Dt;
    const float K = FMath::SmoothStep(0.f, 1.f, SatFor / FMath::Max(.5f, DownFor * .7f));
    const FVector From = FMath::Lerp(GetActorLocation(), SatAt, SatFor >= .5f ? 1.f : FMath::Clamp(Dt * 9.f, 0.f, 1.f));
    Heading = FRotator::NormalizeAxis(Heading + FMath::FindDeltaAngleDegrees(Heading, SatYaw) * (SatFor >= .5f ? 1.f : FMath::Clamp(Dt * 9.f, 0.f, 1.f)));
    SetActorLocationAndRotation(From, FRotator(0.f, Heading, 0.f), false, nullptr, ETeleportType::TeleportPhysics);
    // The eyes at a sitter's height (the page's SEAT_DROP_M).
    Camera->SetRelativeLocation(FVector(0.f, 0.f, EyesWere - 45.f * K));
    if (UKerbsideGaitAnim* Gait = Cast<UKerbsideGaitAnim>(GetMesh()->GetAnimInstance())) { Gait->Speed = Gait->Turning = 0.f; Gait->Do(SatFor < DownFor - .1f ? FName(TEXT("SitDown")) : FName(TEXT("Sit"))); }
    // (The key you walked up with is no wish to get up.)
    const bool bMoves = FMath::Abs(ForwardHeld) > .1f || FMath::Abs(RightHeld) > .1f;
    if (!bMoves) bKeysUp = true;
    else if (bKeysUp && SatFor > .5f) GetUp();
}

void AKerbsideWalker::EndSit()
{
    if (!bSat) return;
    bSat = false;
    if (Seating.IsOn()) { Seating.Drop(this); return; }
    Camera->SetRelativeLocation(FVector(0.f, 0.f, EyesWere));
    if (UKerbsideGaitAnim* Gait = Cast<UKerbsideGaitAnim>(GetMesh()->GetAnimInstance())) Gait->Do(NAME_None);
}

void AKerbsideWalker::GetUp()
{
    if (!bSat) return;
    if (Seating.IsOn()) { EndSit(); GetCharacterMovement()->SetMovementMode(MOVE_Walking); return; }
    EndSit();
    SetActorLocation(SatFrom, false, nullptr, ETeleportType::TeleportPhysics);
    GetCharacterMovement()->SetMovementMode(MOVE_Walking);
}

void AKerbsideWalker::Hold(const FVector2D& At, float Yaw)
{
    if (bSat) GetUp();
    Carry(false);
    if (!bHeldFast)
    {
        bHeldFast = true;
        HeldZ = GetActorLocation().Z;
        GetCharacterMovement()->StopMovementImmediately();
        GetCharacterMovement()->DisableMovement();
    }
    HeldAt = At; HeldYaw = Yaw;
}

void AKerbsideWalker::HoldStill()
{
    if (!bHeldFast) Hold(FVector2D(GetActorLocation()), Heading);
}

void AKerbsideWalker::LetGo()
{
    if (!bHeldFast) return;
    bHeldFast = false;
    HeldAct = NAME_None;
    if (UKerbsideGaitAnim* Gait = Cast<UKerbsideGaitAnim>(GetMesh()->GetAnimInstance())) Gait->Do(NAME_None);
    if (!bWaiting) GetCharacterMovement()->SetMovementMode(MOVE_Walking);
}

void AKerbsideWalker::BeHeld(float Dt)
{
    // Walked where they take you: at a walk, on your feet, and turned at what a person turns at.
    const FVector Was = GetActorLocation();
    const FVector2D To = FMath::Vector2DInterpConstantTo(FVector2D(Was), HeldAt, Dt, 260.f);
    float Z = 0.f;
    if (AKerbsideLiveCity::FindGround(GetWorld(), FVector(To, Was.Z + 60.f), 400.f, Z)) HeldZ = FMath::FInterpTo(HeldZ, Z + GetCapsuleComponent()->GetScaledCapsuleHalfHeight() + 2.f, Dt, 12.f);
    const float By = FMath::Clamp(FMath::FindDeltaAngleDegrees(Heading, HeldYaw), -260.f * Dt, 260.f * Dt);
    Heading = FRotator::NormalizeAxis(Heading + By);
    SetActorLocationAndRotation(FVector(To, HeldZ), FRotator(0.f, Heading, 0.f), false, nullptr, ETeleportType::TeleportPhysics);
    const float Speed = Dt > 0.f ? static_cast<float>((To - FVector2D(Was)).Size()) / Dt : 0.f;
    if (UKerbsideGaitAnim* Gait = Cast<UKerbsideGaitAnim>(GetMesh()->GetAnimInstance()))
    {
        Gait->Speed = Speed;
        Gait->Turning = Dt > 0.f ? By / Dt : 0.f;
        // (Taken along in cuffs is a walk of its own.)
        Gait->Do(Speed > 20.f ? (HeldAct == TEXT("Cuffed") ? FName(TEXT("CuffedWalk")) : NAME_None) : HeldAct);
    }
}

void AKerbsideWalker::PlayBall(bool bOn, TSubclassOf<UAnimInstance> Moves)
{
    if (bOn == bAtBall) return;
    USkeletalMeshComponent* Own = GetMesh();
    if (bOn)
    {
        BeforeBall.bEyes = IsFirstPerson();
        if (BeforeBall.bEyes) ToggleView();
        BeforeBall.Body = Own->GetRelativeTransform(); BeforeBall.Arm = Boom->TargetArmLength; BeforeBall.Side = Boom->SocketOffset; BeforeBall.Lens = ShoulderCamera->FieldOfView;
        BeforeBall.bClips = Cast<UKerbsideGaitAnim>(Own->GetAnimInstance()) != nullptr;
        bAtBall = true;
        // (The court's fence is not a wall to the view: it stood between you and the game.)
        Boom->bDoCollisionTest = false;
        GetCharacterMovement()->StopMovementImmediately();
        GetCharacterMovement()->DisableMovement();
        Own->SetAnimInstanceClass(Moves);
        return;
    }
    bAtBall = false;
    const float Facing = Own->GetComponentRotation().Yaw - static_cast<float>(BeforeBall.Body.Rotator().Yaw);
    Own->SetAnimInstanceClass(BeforeBall.bClips ? UKerbsideGaitAnim::StaticClass() : Animation.IsNull() ? nullptr : Animation.TryLoadClass<UAnimInstance>());
    if (UKerbsideGaitAnim* Gait = Cast<UKerbsideGaitAnim>(Own->GetAnimInstance())) Gait->Clips = FKerbsideGaitClips::Beside(Own->GetSkeletalMeshAsset());
    Own->SetRelativeTransform(BeforeBall.Body);
    Boom->bDoCollisionTest = true; Boom->TargetArmLength = BeforeBall.Arm; Boom->SocketOffset = BeforeBall.Side; ShoulderCamera->SetFieldOfView(BeforeBall.Lens);
    Heading = FRotator::NormalizeAxis(Facing);
    SetActorRotation(FRotator(0.f, Heading, 0.f));
    if (!bHeldFast) GetCharacterMovement()->SetMovementMode(MOVE_Walking);
    if (BeforeBall.bEyes) ToggleView();
}

void AKerbsideWalker::StandAtBall(const FVector& Feet, float BodyYaw, float Scale)
{
    if (!bAtBall) return;
    SetActorLocationAndRotation(Feet + FVector(0.0, 0.0, GetCapsuleComponent()->GetScaledCapsuleHalfHeight() + 2.0), FRotator(0.f, BodyYaw - static_cast<float>(BeforeBall.Body.Rotator().Yaw), 0.f), false, nullptr, ETeleportType::TeleportPhysics);
    GetMesh()->SetWorldTransform(FTransform(FRotator(0.f, BodyYaw, 0.f), Feet, FVector(Scale)));
}

void AKerbsideWalker::LookFrom()
{
    const UKerbsideDoorways* Rooms = GetWorld()->GetSubsystem<UKerbsideDoorways>();
    bRoofOver = Rooms && Rooms->IsIndoors();
    // (On a tour too: what it sees is what you would.)
    const UKerbsideShopFloor* Shop = UKerbsideShopFloor::In(GetWorld());
    const AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    if (UKerbsideBoom* Arm = Cast<UKerbsideBoom>(Boom)) Arm->Top = bRoofOver && !bFlying && !bAtBall && !(Shop && Shop->GoodsShown() > 0) && !(Play && Play->IsInCourt())
        ? GetActorLocation().Z - GetCapsuleComponent()->GetScaledCapsuleHalfHeight() + UKerbsideBoom::RoomCm : TNumericLimits<double>::Max();
    // (A tour, a game of basketball, the flight and the water have views of their own.)
    if (Tour.Num() || bAtBall || bFlying || !Controller || !Boom || GetCharacterMovement()->IsSwimming()) return;
    if (const UKerbsideWho* Me = UKerbsideWho::In(GetWorld()); Me && Me->IsAsking()) return;
    const bool bEyes = IsFirstPerson();
    if (!bEyes) { const float Arm = UKerbsideBoom::Within(Boom->TargetArmLength, bRoofOver); if (Arm != Boom->TargetArmLength) Boom->TargetArmLength = Arm; }
    FRotator View = Controller->GetControlRotation();
    const float Pitch = UKerbsideBoom::Pitched(static_cast<float>(View.Pitch), bEyes);
    if (FMath::Abs(FRotator::NormalizeAxis(Pitch - View.Pitch)) > .01) { View.Pitch = Pitch; Controller->SetControlRotation(View); }
}

float AKerbsideWalker::StandsAt(float Middle, float Left, float Right)
{
    // Between the two feet on a street's fall; on the higher of them where one is over an edge (a kerb, a step, a stoop).
    const float Low = FMath::Min3(Middle, Left, Right), High = FMath::Max3(Middle, Left, Right);
    return High - Low > 9.f ? High : (Left + Right) * .5f;
}

FVector AKerbsideWalker::Behind(const FVector& Was, const FVector& Moved, float Dt, float Rate)
{
    // What is left to make up of a way gone evenly all through the frame, whatever the frame's length.
    const float Kept = FMath::Exp(-Rate * Dt);
    return Was * Kept + Moved * ((1.f - Kept) / FMath::Max(1e-6f, Rate * Dt));
}

void AKerbsideWalker::FollowView(float Dt)
{
    if (Dt <= 0.f || !Boom) return;
    // The place followed is where the body is drawn (SetDown), not where the engine carries it.
    const FVector Here = GetActorLocation() + FVector(0.0, 0.0, SetDown), Moved = Here - FollowedAt;
    ViewBehind = Moved.SizeSquared() > FMath::Square(300.0) ? FVector::ZeroVector : Behind(ViewBehind, Moved, Dt, 10.f);
    FollowedAt = Here;
    Boom->TargetOffset = FVector(0.0, 0.0, SetDown) - ViewBehind;
    // And through your own eyes: they hang on what the engine carries, which goes up a step in one frame, and the view jerked up a hand's
    // breadth six times a second on a stair (2 January 2027).
    Camera->ClearAdditiveOffset();
    if (FMath::Abs(SetDown) > .01f) Camera->AddAdditiveOffset(FTransform((Controller && Camera->bUsePawnControlRotation ? Controller->GetControlRotation() : Camera->GetComponentRotation()).UnrotateVector(FVector(0.0, 0.0, SetDown))), 0.f);
}

void AKerbsideWalker::SetOnGround(float Dt)
{
    ON_SCOPE_EXIT { FollowView(Dt); };
    // The engine carries a body 2 cm over the ground, and on a hill as much more as its flat foot is wide: your feet hung in
    // the air, a hand's breadth on a steep street (the owner, 28 December 2026). The body is let down on to what is under it
    // here, after the walk of this frame, so it neither hangs nor trembles with the engine's own holding off.
    USkeletalMeshComponent* Own = GetMesh();
    if (!Own || Dt <= 0.f || bAtBall) { bStood = false; if (bAtBall) { SetDown = 0.f; if (Own) Stairs.Step(this, 0.f, 0.f, false, false, Dt); } return; }
    const UCharacterMovementComponent* Move = GetCharacterMovement();
    const FVector Here = GetActorLocation();
    const float Foot = static_cast<float>(Here.Z) - GetCapsuleComponent()->GetScaledCapsuleHalfHeight();
    float Ground = 0.f;
    bool bOn = !bFlying && !bWaiting && (bHeldFast || Move->IsMovingOnGround());
    if (bOn)
    {
        const FVector Side = FRotationMatrix(FRotator(0.f, Heading, 0.f)).GetUnitAxis(EAxis::Y) * 13.0;
        FCollisionQueryParams Params(SCENE_QUERY_STAT(KerbsideFeet), false, this);
        float Z[3];
        for (int32 K = 0; K < 3 && bOn; ++K)
        {
            const FVector At = Here + Side * (K == 1 ? -1.0 : K == 2 ? 1.0 : 0.0);
            FHitResult Hit;
            // (What you walk on is what stops you: the same things the walk itself is stood on by.)
            if (GetWorld()->LineTraceSingleByChannel(Hit, FVector(At.X, At.Y, Foot + 25.0), FVector(At.X, At.Y, Foot - 30.0), ECC_Pawn, Params)) Z[K] = static_cast<float>(Hit.ImpactPoint.Z);
            else if (K) Z[K] = Z[0];
            else bOn = false;
        }
        if (bOn) Ground = StandsAt(Z[0], Z[1], Z[2]);
    }
    if (bOn)
    {
        const FVector2D At(Here);
        // A kerb or a step is gone up in a moment, not in one frame; a slope is followed as it goes.
        if (!bStood) StepLeft = Foot + SetDown - Ground;
        else if (const float Jump = Ground - StoodZ; FMath::Abs(Jump) > 1.2f + .45f * FVector2D::Distance(At, StoodAt)) StepLeft -= Jump;
        StepLeft = FMath::Clamp(StepLeft, -20.f, 20.f) * FMath::Exp(-14.f * Dt);
        StoodZ = Ground; StoodAt = At; bStood = true;
        SetDown = FMath::Clamp(Ground + StepLeft - Foot, -25.f, 25.f);
    }
    else
    {
        // (To a seat and on it, and over a fence: the soles are where the move has them, not where the engine would hold a walker.)
        bStood = false; StepLeft = 0.f; SetDown = FMath::FInterpTo(SetDown, (bSat && Seating.IsOn()) || (bCarried && UKerbsideClimb::IsUp(GetWorld())) ? -2.f : 0.f, Dt, 10.f);
    }
    // On a flight of steps, along the line of its treads in the stair's own stride (KerbsideStairWalk.h).
    SetDown = Stairs.Step(this, Foot, SetDown, bOn && !bHeldFast && !bSat && !bCarried && !Jumping.IsOn(), bSprint, Dt);
    ON_SCOPE_EXIT { Stairs.Hold(this); };
    FVector Rel = Own->GetRelativeLocation();
    if (!FMath::IsNearlyEqual(Rel.Z, static_cast<double>(WornZ + SetDown), .005)) { Rel.Z = WornZ + SetDown; Own->SetRelativeLocation(Rel); }
#if !UE_BUILD_SHIPPING
    // -KerbsideFeet: every frame's numbers, for finding what trembles.
    static const bool bTell = FParse::Param(FCommandLine::Get(), TEXT("KerbsideFeet"));
    if (bTell && Tour.IsValidIndex(ShotsTaken) && TourFrames > 0)
        UE_LOG(LogTemp, Display, TEXT("Kerbside feet %s %.4f: actor %.3f %.3f %.3f yaw %.3f, ground %.3f, down %.3f, speed %.2f, way %.3f, floor %.3f, eye %.3f %.3f %.3f"), *Tour[ShotsTaken].Name, Dt, Here.X, Here.Y, Here.Z, GetActorRotation().Yaw, Ground, SetDown,
               GetVelocity().Size2D(), TurningNow, Move->CurrentFloor.FloorDist, ShoulderCamera->GetComponentLocation().X, ShoulderCamera->GetComponentLocation().Y, ShoulderCamera->GetComponentLocation().Z);
    // And head, chest and hands in the body's own space (tools/unreal/shiver.py reads them), with the pace the legs go by.
    if (const UKerbsideGaitAnim* Gait = bTell && Tour.IsValidIndex(ShotsTaken) && TourFrames > 0 ? Cast<UKerbsideGaitAnim>(GetMesh()->GetAnimInstance()) : nullptr)
    {
        static const TCHAR* Parts[4] = { TEXT("Head"), TEXT("Spine2"), TEXT("LeftHand"), TEXT("RightHand") };
        FString Said;
        for (const TCHAR* Part : Parts)
            for (int32 B = 0; B < GetMesh()->GetNumBones(); ++B)
                if (const FName Bone = GetMesh()->GetBoneName(B); Bone.ToString().EndsWith(Part))
                {
                    const FVector P = GetMesh()->GetSocketTransform(Bone, RTS_Component).GetLocation();
                    Said += FString::Printf(TEXT(" %s %.4f %.4f %.4f,"), Part, P.X, P.Y, P.Z); break;
                }
        UE_LOG(LogTemp, Display, TEXT("Kerbside body %s %.4f:%s gait %.2f"), *Tour[ShotsTaken].Name, Dt, *Said, Gait->Speed);
    }
#endif
}

void AKerbsideWalker::Away(bool bAway)
{
    if (bSat) GetUp();
    Carry(false);
    SetActorHiddenInGame(bAway);
    SetActorEnableCollision(!bAway);
    SetActorTickEnabled(!bAway || Tour.Num() > 0);   // (a picture tour goes on from inside a car)
    GetCharacterMovement()->StopMovementImmediately();
    GetCharacterMovement()->SetComponentTickEnabled(!bAway);
    if (!bAway) GetCharacterMovement()->SetMovementMode(MOVE_Walking);
}

void AKerbsideWalker::PlayAct(FName Act)
{
    UKerbsideGaitAnim* Gait = Cast<UKerbsideGaitAnim>(GetMesh()->GetAnimInstance());
    // (Sat: eaten and drunk there, KerbsideSeat.h.)
    if (bSat && Seating.Does(this, Act)) return;
    if (Gait) Gait->Once(Act);
    if (Gait && Gait->Held)
    {
        // (Up a fence the climb has the body, and this is only shown on it; else the body goes where the captured one went.)
        if (bCarried) return;
        Gait->Held = nullptr; Gait->DoingName = NAME_None; Gait->OnceUntil = 0.0;
        if (UKerbsideMoves* Moves = UKerbsideMoves::In(GetWorld()); Moves && Moves->Play(this, Act)) return;
    }
    if (!Gait || !Gait->Doing)
    {
        // (Said once each: a move that never shows is a fault nobody sees in the picture.)
        static TSet<FName> Told;
        if (!Told.Contains(Act)) { Told.Add(Act); UE_LOG(LogTemp, Warning, TEXT("Kerbside walker: %s has no move %s"), *CharacterName, *Act.ToString()); }
        return;
    }
    // Through your own eyes the body is not drawn, and nor was the punch: for as long as it lasts it is, without the head you look out of.
    if (IsFirstPerson()) { OwnActUntil = GetWorld()->GetTimeSeconds() + FMath::Min(1.6f, Gait->Doing->GetPlayLength()); ShowOwnAct(true); }
}

void AKerbsideWalker::ShowMove(float Seconds)
{
    if (IsFirstPerson()) { OwnActUntil = GetWorld()->GetTimeSeconds() + Seconds; ShowOwnAct(true); }
}

bool AKerbsideWalker::IsBusy()
{
    // (The keys went on moving the body while an act was played over its walk: it slid about in the middle of a punch,
    // 30 December 2026.)
    const APlayerController* Player = Tour.Num() ? nullptr : Cast<APlayerController>(Controller);
    const auto Down = [Player](const FKey& K) { return Player && Player->IsInputKeyDown(K); };
    const bool bMoves = FMath::Abs(ForwardHeld) > .1f || FMath::Abs(RightHeld) > .1f || Down(EKeys::W) || Down(EKeys::A) || Down(EKeys::S) || Down(EKeys::D);
    if (UKerbsideMoves* Moves = UKerbsideMoves::In(GetWorld()); Moves && Moves->HoldsKeys(this, bMoves)) return true;
    const UKerbsideGaitAnim* Gait = Cast<UKerbsideGaitAnim>(GetMesh()->GetAnimInstance());
    if (bMoves && Gait && UKerbsideGaitAnim::LeavesLegs(Gait->DoingName)) return false;
    return Gait && Gait->Doing && GetWorld()->GetTimeSeconds() < Gait->OnceUntil - .18 && GetCharacterMovement()->IsMovingOnGround();
}

void AKerbsideWalker::ShowOwnAct(bool bShow)
{
    USkeletalMeshComponent* Body = GetMesh();
    if (bShow == bOwnAct || !Body) return;
    bOwnAct = bShow;
    for (int32 B = 0; B < Body->GetNumBones(); ++B)
        if (const FName Bone = Body->GetBoneName(B); Bone.ToString().EndsWith(TEXT("Head"))) { if (bShow) Body->HideBoneByName(Bone, PBO_None); else Body->UnHideBoneByName(Bone); break; }
    HideOwnBody(!bShow && IsFirstPerson());
}

void AKerbsideWalker::HoldAct(FName Act)
{
    if (UKerbsideGaitAnim* Gait = Cast<UKerbsideGaitAnim>(GetMesh()->GetAnimInstance())) Gait->Do(Act);
}

void AKerbsideWalker::StartAtHome()
{
    // Right outside your own front door (docs/151): the map starts there, and where the city's books
    // say another door, there -- once, and never after you have walked off.
    if (bHomeDone || Tour.Num() || !ShotsDir.IsEmpty()) return;
    if (HomeWait <= 0.f || FVector2D::Distance(StartedAt, FVector2D(GetActorLocation())) > 300.f) { bHomeDone = true; return; }
    const TActorIterator<AKerbsideLiveCity> City(GetWorld());
    if (!City || !City->bHasHome) return;
    bHomeDone = true;
    const FVector2D Home(City->HomeAt);
    const TActorIterator<AKerbsideWorldEdge> Edge(GetWorld());
    if (Edge && !Edge->Holds(Home)) return;
    // (Out of your door you look along the street; a new player, up the street, along the line to the door.)
    if (City->bHomeAhead || FVector2D::Distance(Home, FVector2D(GetActorLocation())) > 300.f) StandAt(Home, City->HomeYaw, !City->bHomeAhead);
}

bool AKerbsideWalker::StreetOver(const UWorld* World, const FVector& Feet, float& OutZ)
{
    // (From just over the head: a bridge or a roof garden higher than that is not what one is stuck in.)
    return AKerbsideLiveCity::FindGround(World, Feet + FVector(0.0, 0.0, 180.0), 180.f, OutZ) && IsSunk(Feet.Z, OutZ);
}

bool AKerbsideWalker::FloorThrough(const UWorld* World, const AActor* Who, const FVector& Feet, bool bRoomsOnly, float& OutZ)
{
    if (!World) return false;
    static const FName Room(TEXT("kerbside.rooms"));
    FCollisionQueryParams Params(SCENE_QUERY_STAT(KerbsideFloorThrough), false, Who);
    FHitResult Hit;
    // (What stops a body cannot be inside it, unless it was put there round it: whatever is met here came later.)
    bool bMet = false;
    for (int32 Past = 0; Past < 8; ++Past)
    {
        bMet = World->LineTraceSingleByChannel(Hit, Feet + FVector(0.0, 0.0, 120.0), Feet + FVector(0.0, 0.0, 8.0), ECC_Pawn, Params);
        // (A table stands on the floor one is stuck in: past it. Its top was taken for the end of the matter, and one stayed in the floor
        // to the knee beside one's own table, "outside", with the view over the ceiling. 1 January 2027.)
        if (!bMet || !Cast<UKerbsideSolidsComponent>(Hit.GetComponent())) break;
        Params.AddIgnoredComponent(Hit.GetComponent()); bMet = false;
    }
    if (!bMet || Hit.bStartPenetrating || Hit.ImpactNormal.Z < .8f) return false;
    const AActor* On = Hit.GetActor();
    if (!On || !(On->ActorHasTag(Room) || (!bRoomsOnly && AKerbsideLiveCity::IsGround(On)))) return false;
    OutZ = static_cast<float>(Hit.ImpactPoint.Z);
    return true;
}

bool AKerbsideWalker::IsComing(const UWorld* World, const FVector& At)
{
    float Z = 0.f; bool bBare = false;
    // (The bare terrain lies some 40 cm under every street, and may be in before it: with that alone the street is still asked for.)
    if (!World || ((AKerbsideLiveCity::FindGround(World, At + FVector(0.0, 0.0, 300.0), 1500.f, Z, &bBare) || AKerbsideLiveCity::FindGround(World, FVector(At.X, At.Y, 40000.0), 80000.f, Z, &bBare)) && !bBare)) return false;
    const UWorldPartitionSubsystem* Tiles = World->GetSubsystem<UWorldPartitionSubsystem>();
    if (!Tiles) return false;
    FWorldPartitionStreamingQuerySource Here(At);
    Here.Radius = 100.f; Here.bUseGridLoadingRange = false;
    return !Tiles->IsStreamingCompleted(EWorldPartitionRuntimeCellState::Activated, { Here }, false);
}

bool AKerbsideWalker::IsComingAhead(const UWorld* World, const FVector& From, const FVector2D& Way, float FarCm)
{
    for (float Far = FMath::Min(80.f, FarCm); ; Far = FMath::Min(Far + 250.f, FarCm))
    {
        if (IsComing(World, From + FVector(Way * Far, 0.0))) return true;
        if (Far >= FarCm) return false;
    }
}

void AKerbsideWalker::KeepOnGround(float Dt)
{
    UCharacterMovementComponent* Move = GetCharacterMovement();
    HomeWait -= Dt;
    StartAtHome();
    const FVector Here = GetActorLocation();
    if (bWaiting)
    {
        WaitedSeconds += Dt;
        float Z = 0.f;
        bool bBare = false;
        bool bFound = AKerbsideLiveCity::FindGround(GetWorld(), FVector(WaitingAt, 40000.f), 80000.f, Z, &bBare);
        if (bFound && bBare && WaitedSeconds < 8.f && IsComing(GetWorld(), FVector(WaitingAt, Z))) bFound = false;   // (the street over it is on its way)
        // Held over the place, and nothing shown of the city from underneath, until its ground is in: a
        // machine short of memory takes longer. Let go sooner than that, one falls through where it will be.
        APlayerController* Player = Cast<APlayerController>(Controller);
        // (A long frame counts as a short one: eight seconds of a machine standing still are no eight seconds of loading.)
        TilesInFor = bFound || IsComing(GetWorld(), FVector(WaitingAt, 0.0)) ? 0.f : TilesInFor + FMath::Min(Dt, .1f);
        // (And never without end, whatever keeps the ground from coming: back to where one last stood.)
        const bool bTooLong = WaitedSeconds > 45.f && bSafe && FVector2D::Distance(WaitingAt, SafeAt) > 100.f;
        if (!bFound && !bTooLong && KeepWaiting(TilesInFor))
        {
            if (!bDark && WaitedSeconds > .3f && Player && Player->PlayerCameraManager) { bDark = true; Player->PlayerCameraManager->SetManualCameraFade(1.f, FLinearColor::Black, false); }
            return;
        }
        // No ground there at all: back to where one last stood, not let fall through the city first.
        if (!bFound && bSafe && FVector2D::Distance(WaitingAt, SafeAt) > 100.f)
        {
            UE_LOG(LogTemp, Display, TEXT("Kerbside walker: no ground at %s after %.0f s, back at %s"), *WaitingAt.ToString(), WaitedSeconds, *SafeAt.ToString());
            StandAt(SafeAt, Heading, false);
            return;
        }
        if (bDark && Player && Player->PlayerCameraManager) Player->PlayerCameraManager->StartCameraFade(1.f, 0.f, .4f, FLinearColor::Black, false, false);
        bWaiting = false; bDark = false;
        if (bFound)
        {
            // (Safe ground from now on is this: measured against the hill one came from, the first moment in the air
            // here was a fall of thirty metres, and one was put back up there.)
            SafeAt = WaitingAt; SafeZ = Z + GetCapsuleComponent()->GetScaledCapsuleHalfHeight() + 4.f; bSafe = true; SinceSafe = 0.f;
            SetActorLocation(FVector(SafeAt, SafeZ), false, nullptr, ETeleportType::TeleportPhysics);
        }
        else if (bSafe) SetActorLocation(FVector(SafeAt, SafeZ), false, nullptr, ETeleportType::TeleportPhysics);
        Move->SetMovementMode(MOVE_Walking);
        Heading = WaitingYaw;
        SetActorRotation(FRotator(0.f, Heading, 0.f));
        // Seen along the front of the house, not from inside its wall (the app's opening shot).
        if (Controller) Controller->SetControlRotation(FRotator(-10.f, Heading + (bSeeAlongThen ? 62.f : 0.f), 0.f));
        return;
    }
    // A floor or a street that came in after you, and stands round your knees: up on to it. (A shop's floor is laid a hand over the
    // street under it, and its rooms come in after the street: one stood in it to the knee and walked on so. The owner, 31 December 2026.)
    if ((SinceFloor += Dt) > .25f && !Move->IsFlying())
    {
        SinceFloor = 0.f;
        const float Half = GetCapsuleComponent()->GetScaledCapsuleHalfHeight(); float Top = 0.f;
        if (FloorThrough(GetWorld(), this, Here - FVector(0.0, 0.0, Half), bIndoorsBelow, Top))
        {
            UE_LOG(LogTemp, Display, TEXT("Kerbside walker: %.0f cm in a floor at %s, stood on it"), Top - Here.Z + Half, *Here.ToCompactString());
            SetActorLocation(FVector(FVector2D(Here), Top + Half + 2.f), false, nullptr, ETeleportType::TeleportPhysics);
            Move->SetMovementMode(MOVE_Walking);
            return;
        }
    }
    // The last ground stood on, a moment ago: where one who gets under or off the city is put back.
    if (Move->IsMovingOnGround() && Move->CurrentFloor.bBlockingHit && AKerbsideLiveCity::IsGround(Move->CurrentFloor.HitResult.GetActor()))
    {
        if ((SinceSafe += Dt) > .5f)
        {
            SinceSafe = 0.f;
            // (Through the street in a long frame and onto what lies under it: up again, and that is no safe place.)
            float Z = 0.f; const float Half = GetCapsuleComponent()->GetScaledCapsuleHalfHeight();
            if (!bIndoorsBelow && StreetOver(GetWorld(), Here - FVector(0.0, 0.0, Half), Z))
            {
                UE_LOG(LogTemp, Display, TEXT("Kerbside walker: %.0f cm under the ground at %s, put on it"), Z - Here.Z + Half, *Here.ToCompactString());
                SetActorLocation(FVector(FVector2D(Here), Z + Half + 4.f), false, nullptr, ETeleportType::TeleportPhysics);
                return;
            }
            SafeAt = FVector2D(Here); SafeZ = Here.Z; bSafe = true;
        }
    }
    // (Off ground that is not in yet: at once, not after twenty-five metres of falling.)
    else if (bSafe && !bIndoorsBelow && Move->IsFalling() && (Here.Z < SafeZ - 2500.f || (Here.Z < SafeZ - 150.f && IsComing(GetWorld(), Here))))
    {
        UE_LOG(LogTemp, Display, TEXT("Kerbside walker: fell off the city at %s, put back"), *Here.ToCompactString());
        StandAt(SafeAt, Heading, false);
        SetActorLocation(FVector(SafeAt, SafeZ), false, nullptr, ETeleportType::TeleportPhysics);
    }
}

void AKerbsideWalker::LoadTour(const FString& File)
{
    TArray<FString> Lines;
    if (!FFileHelper::LoadFileToStringArray(Lines, *File)) return;
    TArray<FString> Before;
    for (const FString& Line : Lines)
    {
        TArray<FString> P;
        // "!command": put to the console on the way to the next stop (one thing at a time turned off).
        if (Line.StartsWith(TEXT("!"))) { Before.Add(Line.Mid(1).TrimStartAndEnd()); continue; }
        if (Line.StartsWith(TEXT("#")) || Line.ParseIntoArray(P, TEXT(","), false) < 4) continue;
        FTourStop Stop;
        Stop.Name = FPaths::MakeValidFileName(P[0]);
        // "-": wherever you are by then (taken to a cell, or before the judge), seen as the game shows it.
        Stop.bStay = P[1].TrimStartAndEnd() == TEXT("-");
        Stop.At = FVector2D(FCString::Atod(*P[1]), FCString::Atod(*P[2]));
        Stop.Yaw = FCString::Atof(*P[3]);
        if (P.Num() > 4) Stop.Pitch = FCString::Atof(*P[4]);
        if (P.Num() > 5) Stop.Arm = FCString::Atof(*P[5]);
        if (P.Num() > 6) Stop.Seconds = FCString::Atof(*P[6]);
        if (P.Num() > 7) Stop.Walk = FCString::Atof(*P[7]);
        if (P.Num() > 8) Stop.Enter = FCString::Atof(*P[8]);   // seconds in, Enter is pressed
        if (P.Num() > 9) Stop.Height = FCString::Atof(*P[9]);  // seen from this high up (cm, the city's own), flying
        Stop.Before = MoveTemp(Before); Before.Reset();
        Tour.Add(Stop);
    }
    UE_LOG(LogTemp, Display, TEXT("Kerbside tour: %d stops from %s"), Tour.Num(), *File);
}

bool AKerbsideWalker::ReadNext(const FString& Text, FString& OutTour, FString& OutShots)
{
    TArray<FString> Lines;
    Text.ParseIntoArrayLines(Lines);
    if (Lines.Num() < 2) return false;
    OutTour = Lines[0].TrimStartAndEnd(); OutShots = Lines[1].TrimStartAndEnd();
    return !OutTour.IsEmpty() && !OutShots.IsEmpty();
}

bool AKerbsideWalker::WaitsForNext(float DeltaSeconds)
{
    if (NextDir.IsEmpty()) return false;
    // "done": this one's pictures are taken. Then asked twice a second for the next, or to close; two minutes and nobody: closed.
    if (NextWaited == 0.f) FFileHelper::SaveStringToFile(ShotsDir, *(NextDir / TEXT("done")));
    const int32 Asked = FMath::FloorToInt(NextWaited * 2.f);
    NextWaited += DeltaSeconds;
    if (FMath::FloorToInt(NextWaited * 2.f) == Asked) return true;
    IFileManager& Files = IFileManager::Get();
    if (NextWaited > 120.f || Files.FileExists(*(NextDir / TEXT("close")))) return false;
    FString Text, File, Shots;
    if (!FFileHelper::LoadFileToString(Text, *(NextDir / TEXT("next"))) || !ReadNext(Text, File, Shots)) return true;
    Files.Delete(*(NextDir / TEXT("next")), false, true, true);
    Tour.Reset(); LoadTour(File); ShotsDir = Shots;
    ShotsTaken = 0; bShotsPlaced = false; NextWaited = 0.f; TourUntil = ShotsClock;
    return true;
}

void AKerbsideWalker::TakeTour(float DeltaSeconds)
{
    ShotsClock += DeltaSeconds;
    if ((!Controller && !(IsHidden() && Tour.IsValidIndex(ShotsTaken) && Tour[ShotsTaken].bStay)) || ShotsClock < ShotsAfter) return;
    if (!Tour.IsValidIndex(ShotsTaken))
    {
        // Where the memory went, once, at the end (a file in the project's Saved/Profiling/MemReports).
        if (GEngine && FParse::Param(FCommandLine::Get(), TEXT("KerbsideMemory")) && !bMemoryTold) { bMemoryTold = true; GEngine->Exec(GetWorld(), TEXT("memreport -full")); }
        if (bShotsQuit && ShotsClock > TourUntil + 2.f && !WaitsForNext(DeltaSeconds)) UKismetSystemLibrary::QuitGame(this, nullptr, EQuitPreference::Quit, false);
        return;
    }
    FTourStop& Stop = Tour[ShotsTaken];
    if (!bShotsPlaced)
    {
        // Moved as the game moves you: held over the place until its ground has come in.
        if (Stop.Height > 0.f)
        {
            Fly(true);
            SetActorLocation(FVector(Stop.At, Stop.Height), false, nullptr, ETeleportType::TeleportPhysics);
            Heading = Stop.Yaw;
        }
        else if (bFlying) Fly(false);
        if (!Stop.bStay && Stop.Height <= 0.f) { StandAt(Stop.At, Stop.Yaw, false); Boom->TargetArmLength = Stop.Arm; SetActorHiddenInGame(Stop.Arm <= 1.f); }  // (no arm: seen from the walker's own eyes)
        bShotsPlaced = true;
        TourUntil = ShotsClock + Stop.Seconds; TourWaited = 0.f;
        for (const FString& Command : Stop.Before) { UE_LOG(LogTemp, Display, TEXT("Kerbside tour: %s"), *Command); if (GEngine) GEngine->Exec(GetWorld(), *Command); }
        TourFrames = 0; TourSlow = 0; TourWorst = 0.f; TourTime = 0.f; TourGame = 0.0; TourRender = 0.0; TourGpu = 0.0;
        return;
    }
    // (A jump of half a kilometre: the stop's time runs once the tiles there have come in. Stood where you were, it is for what happens there, and does not wait.)
    bool bHeldUp = false;
    if (TourFrames == 0)
    {
        UWorldPartitionSubsystem* Tiles = GetWorld()->GetSubsystem<UWorldPartitionSubsystem>();
        if (bWaiting || (!Stop.bStay && TourWaited < (Stop.Height > 0.f ? 240.f : 15.f) && Tiles && !Tiles->IsAllStreamingCompleted()))
        {
            TourWaited += DeltaSeconds; bHeldUp = true;
            TourUntil = ShotsClock + Stop.Seconds;
        }
    }
    if (!Stop.bStay)
    {
        FRotator View = Controller->GetControlRotation();
        View.Yaw = Stop.Yaw; View.Pitch = Stop.Pitch;
        Controller->SetControlRotation(View);
    }
    SinceLook = 0.f; ControlsHintSeconds = 0.f;
    TourWalk = bHeldUp ? 0.f : Stop.Walk;   // (nor walked on while its tiles come in)
    if (Stop.Enter >= 0.f && !Stop.bEntered && ShotsClock > TourUntil - Stop.Seconds + Stop.Enter) { Stop.bEntered = true; UseVehicle(); }
    // What the frames cost here, but for the first two seconds (the jump itself).
    if (ShotsClock > TourUntil - Stop.Seconds + 2.f)
    {
        ++TourFrames; TourTime += DeltaSeconds; TourWorst = FMath::Max(TourWorst, DeltaSeconds);
        if (DeltaSeconds > .1f) ++TourSlow;
        TourGame += FPlatformTime::ToMilliseconds(GGameThreadTime);
        TourRender += FPlatformTime::ToMilliseconds(GRenderThreadTime);
        TourGpu += FPlatformTime::ToMilliseconds(RHIGetGPUFrameCycles());
    }
    if (ShotsClock < TourUntil) return;
    TourWalk = 0.f;
    const float N = FMath::Max(1, TourFrames);
    const FPlatformMemoryStats Memory = FPlatformMemory::GetStats();
    const UKerbsideDoorways* Doorways = GetWorld()->GetSubsystem<UKerbsideDoorways>();
    UE_LOG(LogTemp, Display, TEXT("Kerbside tour stop %s: %.1f fps, worst %.0f ms, %d of %d over 100 ms; game %.1f render %.1f gpu %.1f ms; %.0f MB used, %.0f MB free; at %s%s; on %s, the camera %.0f cm over your feet and %.0f cm away"),
           *Stop.Name, N / FMath::Max(.001f, TourTime), TourWorst * 1000.f, TourSlow, TourFrames, TourGame / N, TourRender / N, TourGpu / N,
           Memory.UsedPhysical / 1048576.0, Memory.AvailablePhysical / 1048576.0, *GetActorLocation().ToCompactString(), Doorways && Doorways->IsIndoors() ? TEXT(", indoors") : TEXT(""),
           *GetNameSafe(GetCharacterMovement()->CurrentFloor.HitResult.GetActor()),
           ShoulderCamera->GetComponentLocation().Z - GetActorLocation().Z + GetCapsuleComponent()->GetScaledCapsuleHalfHeight(), FVector::Dist(ShoulderCamera->GetComponentLocation(), Boom->GetComponentLocation()));
    if (!ShotsDir.IsEmpty()) FScreenshotRequest::RequestScreenshot(FPaths::Combine(ShotsDir, Stop.Name + TEXT(".png")), false, false);
    ++ShotsTaken;
    bShotsPlaced = false;
    TourUntil = ShotsClock;
}

void AKerbsideWalker::TakeShots(float DeltaSeconds)
{
    ShotsClock += DeltaSeconds;
    // -KerbsideAt=<x>,<y>[,<yaw>] (world cm): stood there, on whatever is under it, a little
    // before the first picture -- once the ground there has streamed in.
    FString At;
    if (!bShotsPlaced && ShotsClock > ShotsAfter - 8.f && FParse::Value(FCommandLine::Get(), TEXT("KerbsideAt="), At))
    {
        TArray<FString> Parts;
        At.ParseIntoArray(Parts, TEXT(","));
        if (Parts.Num() >= 2)
        {
            const float X = FCString::Atof(*Parts[0]), Y = FCString::Atof(*Parts[1]);
            FHitResult Hit;
            const FVector Top(X, Y, 100000.f), Bottom(X, Y, -100000.f);
            float Z = GetActorLocation().Z;
            if (GetWorld()->LineTraceSingleByChannel(Hit, Top, Bottom, ECC_Visibility)) Z = Hit.ImpactPoint.Z + 100.f;
            SetActorLocation(FVector(X, Y, Z), false, nullptr, ETeleportType::TeleportPhysics);
            if (Parts.Num() >= 3) Heading = FCString::Atof(*Parts[2]);
        }
        bShotsPlaced = true;
    }
    // One every four seconds once the world is in: time for the view to turn and the near
    // detail to stream before each.
    const float Due = ShotsAfter + ShotsTaken * 4.f;
    if (ShotsClock < Due || !Controller) return;
    const int32 Views = 6;
    if (ShotsTaken >= Views)
    {
        if (bShotsQuit && ShotsClock > Due + 2.f) UKismetSystemLibrary::QuitGame(this, nullptr, EQuitPreference::Quit, false);
        return;
    }
    // The next view a little before its picture: four ways round behind the walker, then two
    // from higher, looking along the street.
    FRotator View = Controller->GetControlRotation();
    View.Yaw = Heading + 90.f * (ShotsTaken % 4);
    View.Pitch = ShotsTaken < 4 ? -8.f : -28.f;
    Controller->SetControlRotation(View);
    SinceLook = 0.f;
    if (ShotsTaken >= 4) Boom->TargetArmLength = 900.f;
    ControlsHintSeconds = 0.f;
    const FString File = FPaths::Combine(ShotsDir, FString::Printf(TEXT("kerbside-%d.png"), ShotsTaken));
    FScreenshotRequest::RequestScreenshot(File, false, false);
    UE_LOG(LogTemp, Display, TEXT("Kerbside shot %s"), *File);
    ++ShotsTaken;
}

FVector2D AKerbsideWalker::WalkTurn(float Speed)
{
    const float V = FMath::Max(.1f, Speed);
    const float Radius = FMath::Clamp(.3f * V, .4f, 2.f);
    const float Rate = V / Radius;
    return Rate > 3.3f ? FVector2D(3.3f, 3.3f * Radius / V) : FVector2D(Rate, 1.f);
}

FVector2D AKerbsideWalker::TurnTo(float Delta, float Speed, float Dt)
{
    // On the spot as quick as a person turns about, wider at a run; eased in to the end of it.
    const float Fast = FMath::Clamp((Speed - 1.1f) / 3.4f, 0.f, 1.f), Off = FMath::Abs(Delta);
    const float Most = FMath::RadiansToDegrees(FMath::Lerp(10.f, 6.5f, Fast)) * Dt;
    const float Step = FMath::Clamp(Delta * (1.f - FMath::Exp(-14.f * Dt)), -Most, Most);
    // Nearly about: turned on the feet first, and off after it.
    const float Share = Off > 110.f ? FMath::Lerp(.06f, .3f, Fast) : FMath::Lerp(1.f, .45f, FMath::SmoothStep(20.f, 110.f, Off));
    return FVector2D(Step, Share);
}

#if !UE_BUILD_SHIPPING
// "Kerbside.Run <file>": the walker sprints to the point the file names (Unreal's "x y", cm), wherever that is moved to, till
// the file is gone or says nothing: a chase for the picture tour, led by a script that sees what the police do.
static TAutoConsoleVariable<FString> RunFile(TEXT("Kerbside.Run"), TEXT(""), TEXT("a file with the point to sprint to (pictures only)"));
static bool LedTo(FVector2D& Goal)
{
    static double ReadAt = 0.0; static bool bLed = false; static FVector2D Last;
    const FString File = RunFile.GetValueOnGameThread();
    if (File.IsEmpty()) return bLed = false;
    if (const double Now = FPlatformTime::Seconds(); Now - ReadAt > .1)
    {
        ReadAt = Now; FString Text, X, Y;
        bLed = FFileHelper::LoadFileToString(Text, *File) && Text.TrimStartAndEnd().Split(TEXT(" "), &X, &Y);
        if (bLed) Last = FVector2D(FCString::Atod(*X), FCString::Atod(*Y));
    }
    Goal = Last;
    return bLed;
}
#endif

void AKerbsideWalker::Steer(float Dt)
{
    UCharacterMovementComponent* Move = GetCharacterMovement();
    if (!Controller || !Move || Dt <= 0.f || bWaiting) { TurningNow = 0.f; return; }
    const float Was = Heading;
    const float Speed = GetVelocity().Size2D() / 100.f;      // m/s, the way on
    const FKerbsideFactors& Able = UKerbsideAble::Of(GetWorld());   // (what you have learned, and how you are: docs/221-abilities.md)
    const UKerbsideDoorways* Rooms = GetWorld()->GetSubsystem<UKerbsideDoorways>();
    const float Pace = PaceFor(bSprint, Rooms && Rooms->IsIndoors());
    const bool Up = ForwardHeld > .1f, Down = ForwardHeld < -.1f;
    const float Side = FMath::Abs(RightHeld) > .1f ? FMath::Sign(RightHeld) : 0.f;
    if (!Down) bBackLatched = false;
    float Share = 0.f, Going = Heading;
    // W A S D: the way you look. (It turned the walker where it stood and walked it where its body
    // faced, whatever the mouse looked at.)
    const APlayerController* Player = Tour.Num() ? nullptr : Cast<APlayerController>(Controller);
    const auto Key = [Player](const FKey& K) { return Player && Player->IsInputKeyDown(K) ? 1.f : 0.f; };
    FVector2D Goal; bool bLed = false;
#if !UE_BUILD_SHIPPING
    if ((bLed = LedTo(Goal))) bSprint = true;
#endif
    const bool bByLook = Key(EKeys::W) + Key(EKeys::S) + Key(EKeys::A) + Key(EKeys::D) > 0.f;
    if (bLed)
    {
        TurnBackLeft = 0.f;
        if (const FVector2D To = Goal - FVector2D(GetActorLocation()); To.Size() > 30.0)
        {
            const FVector2D Turn = TurnTo(FMath::FindDeltaAngleDegrees(Heading, static_cast<float>(FMath::RadiansToDegrees(FMath::Atan2(To.Y, To.X)))), Speed, Dt * Able.Turn);
            Heading += Turn.X; Going = Heading; Share = Turn.Y;
        }
    }
    else if (bByLook)
    {
        TurnBackLeft = 0.f; bBackLatched = true;
        const float Ahead = Key(EKeys::W) - Key(EKeys::S), Aside = Key(EKeys::D) - Key(EKeys::A);
        if (Ahead != 0.f || Aside != 0.f)
        {
            const float View = Controller->GetControlRotation().Yaw, Want = LookWay(Ahead, Aside, View);
            if (IsFirstPerson()) { Heading = View; Going = Want; Share = Ahead < 0.f ? .6f : Ahead == 0.f ? .75f : 1.f; }
            else
            {
                const FVector2D Turn = TurnTo(FMath::FindDeltaAngleDegrees(Heading, Want), Speed, Dt * Able.Turn);
                Heading += Turn.X; Going = Heading; Share = Turn.Y;
            }
        }
    }
    else
    {
    if (Down && !bBackLatched)
    {
        // Down: pivot round to face back (to the side Right or Left asks, else to the left).
        TurnBackLeft = Side >= 0.f ? -180.f : 180.f;
        bBackLatched = true;
    }
    if (!FMath::IsNearlyZero(TurnBackLeft))
    {
        const float A = FMath::Clamp((Speed - 1.1f) / (4.5f - 1.1f), 0.f, 1.f);
        const float Rate = FMath::RadiansToDegrees(FMath::Lerp(7.8f, 4.2f, A));
        const float Step = FMath::Sign(TurnBackLeft) * FMath::Min(FMath::Abs(TurnBackLeft), Rate * Dt);
        Heading += Step;
        TurnBackLeft -= Step;
        Share = FMath::Lerp(.04f, .32f, A);
    }
    else if (Up || Down || Side != 0.f)
    {
        if (Side != 0.f)
        {
            if (!Up && !Down && Speed < 1.1f)
            {
                Heading += Side * FMath::RadiansToDegrees(4.7f) * Dt;   // a step turn on the spot
                Share = .06f;
            }
            else
            {
                const float Asked = (Up || Down) ? 1.f : .7f;
                const FVector2D Curve = WalkTurn(FMath::Max(Speed, 1.5f) * Asked);
                Heading += Side * FMath::RadiansToDegrees(Curve.X) * Dt;
                Share = Asked * Curve.Y;
            }
        }
        else Share = 1.f;
    }
    Going = Heading;
    }
    TurningNow = FMath::FindDeltaAngleDegrees(Was, Heading) / Dt;
    Heading = FRotator::NormalizeAxis(Heading);
    SetActorRotation(FRotator(0.f, Heading, 0.f));
    // Run out: no sprint, and slower (server/live/able.mjs). Only the pace you ask for yourself: whoever is carried, held,
    // set down or walked in somewhere is moved by other hands, and a swim goes as it did.
    const AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    const float Fresh = Play && Play->IsSpent() ? WalkCmPerSecond * Able.Run * Play->SlowShare() : Pace * (Pace > WalkCmPerSecond ? Able.Sprint : Able.Run);
    Move->MaxWalkSpeed = Fresh * FMath::Max(Share, .06f);
    for (const float Most : { Jumping.PaceMost(), Stairs.PaceMost(bSprint) }) if (Most > 0.f) Move->MaxWalkSpeed = FMath::Min(Move->MaxWalkSpeed, Most);
    const bool bUnder = UKerbsideAble::IsUnder(this);
    Move->MaxSwimSpeed = Pace * .5f * (bUnder ? Able.Dive : Able.Swim);
    Move->MaxAcceleration = SprintCmPerSecond / .55f * Able.Start;
    Move->JumpZVelocity = 315.f * FMath::Sqrt(Able.Jump);
    // Ground that is still being read is not walked on to: you stop short of it as if the key were let go, and go on when it is in.
    if (Share > 0.f && !bIndoorsBelow && Move->IsMovingOnGround()
        && IsComingAhead(GetWorld(), GetActorLocation(), FVector2D(FMath::Cos(FMath::DegreesToRadians(Going)), FMath::Sin(FMath::DegreesToRadians(Going))), LookAheadCm(GetVelocity().Size2D()))) Share = 0.f;
    if (Share > 0.f)
    {
        // Swimming, the way is where you look: down dives, up comes back to the surface.
        const float Look = Move->IsSwimming() ? FRotator::NormalizeAxis(Controller->GetControlRotation().Pitch) : 0.f, Pitch = Able.bSink ? Look : FMath::Max(0.f, Look);
        AddMovementInput(FRotator(Pitch, Going, 0.f).Vector(), 1.f);
    }
    // Nearly out of breath under water: up, by itself, whatever is held.
    if (bUnder && !Able.bSink) AddMovementInput(FVector::UpVector, 1.f);
    // The view swings round behind a walker on the move, as the app's does (module 26
    // WALK_VIEW_FOLLOW): a share a second, at most a rate, closer and quicker through the eyes;
    // not while the mouse has just looked round.
    // And not for W A S D, which go where it looks: it is yours.
    if (!bByLook && Speed > .4f && SinceLook > 1.2f)
    {
        const bool Eyes = IsFirstPerson();
        const float Follow = Eyes ? 4.f : .7f, MaxRate = FMath::RadiansToDegrees(Eyes ? 2.2f : 1.0f);
        FRotator View = Controller->GetControlRotation();
        const float Delta = FMath::FindDeltaAngleDegrees(View.Yaw, Heading);
        const float Turn = FMath::Clamp(Delta * (1.f - FMath::Exp(-Follow * Dt)), -MaxRate * Dt, MaxRate * Dt);
        View.Yaw += Turn;
        Controller->SetControlRotation(View);
    }
}

bool AKerbsideWalker::IsFirstPerson() const { return !ShoulderCamera || !ShoulderCamera->IsActive(); }

// (The pointer is the HUD's: it is there in a car too.)
void AKerbsideWalker::FreeMouse() { if (AKerbsideHUD* Hud = AKerbsideHUD::Of(Cast<APlayerController>(GetController()))) Hud->FreeMouse(); }
void AKerbsideWalker::CaptureMouse()
{
    APlayerController* Player = Cast<APlayerController>(GetController());
    if (AKerbsideHUD* Hud = AKerbsideHUD::Of(Player)) { Hud->CaptureMouse(); return; }
    if (Player) { Player->SetShowMouseCursor(false); Player->SetInputMode(FInputModeGameOnly()); }
}
bool AKerbsideWalker::IsMouseFree() const
{
    const AKerbsideHUD* Hud = AKerbsideHUD::Of(Cast<APlayerController>(GetController()));
    return Hud && Hud->IsMouseFree();
}

void AKerbsideWalker::ZoomIn()
{
    if (UKerbsideChoices::Wheel(GetWorld(), -1)) return;      // (a pop-up's answers, while one is up)
    if (AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld()); Play && Play->ScrollPhone(-70.f)) return;
    if (bAtBall) return;      // (one view at a game)
    // (Two fingers on a trackpad while the click is held for the pointer are a wheel too: the view went off to 24 m.)
    if (IsMouseFree()) return;
    Boom->TargetArmLength = UKerbsideBoom::Within(Boom->TargetArmLength * .85f, bRoofOver);
}
void AKerbsideWalker::ZoomOut()
{
    if (UKerbsideChoices::Wheel(GetWorld(), 1)) return;
    if (AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld()); Play && Play->ScrollPhone(70.f)) return;
    if (bAtBall) return;
    // (Two fingers on a trackpad while the click is held for the pointer are a wheel too: the view went off to 24 m.)
    if (IsMouseFree()) return;
    Boom->TargetArmLength = UKerbsideBoom::Within(Boom->TargetArmLength / .85f, bRoofOver);
}

void AKerbsideWalker::ToggleView()
{
    if (bAtBall) return;      // (F is a fake there)
    const bool Shoulder = !ShoulderCamera->IsActive();
    ShoulderCamera->SetActive(Shoulder);
    Camera->SetActive(!Shoulder);
    // From behind, the body is drawn; through the eyes it is not.
    HideOwnBody(!Shoulder);
}

void AKerbsideWalker::HideOwnBody(bool bHide)
{
    // All of it: with the body alone hidden, the shirt and the hair of someone dressed in pieces hung before the view
    // (28 December 2026).
    if (GetMesh()->bOwnerNoSee == bHide) return;
    GetMesh()->SetOwnerNoSee(bHide);
    TArray<USceneComponent*> Pieces;
    GetMesh()->GetChildrenComponents(true, Pieces);
    for (USceneComponent* Piece : Pieces)
        if (UPrimitiveComponent* Drawn = Cast<UPrimitiveComponent>(Piece)) Drawn->SetOwnerNoSee(bHide);
}

void AKerbsideWalker::KerbsideCharacter()
{
    for (int32 Tries = 1; Tries <= Roster.Num(); ++Tries)
        if (WearCharacter((FMath::Max(Wearing, 0) + Tries) % Roster.Num())) return;
}

UKerbsideNearbyComponent::UKerbsideNearbyComponent()
{
    PrimaryComponentTick.bCanEverTick = true;
}

void UKerbsideNearbyComponent::TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction)
{
    Super::TickComponent(DeltaTime, TickType, ThisTickFunction);
    SinceRefresh += DeltaTime;
    if (SinceRefresh < IntervalSeconds) return;
    SinceRefresh = 0.f;
    Refresh();
}

void UKerbsideNearbyComponent::Refresh()
{
    AActor* Owner = GetOwner();
    UWorld* World = GetWorld();
    if (!Owner || !World) return;
    const FVector At = Owner->GetActorLocation();
    FCollisionQueryParams Query(SCENE_QUERY_STAT(KerbsideNearby), true, Owner);
    TMap<AActor*, FKerbsideNearbyThing> Found;
    auto Describe = [&Found](AActor* Actor) -> FKerbsideNearbyThing*
    {
        if (!Actor) return nullptr;
        if (FKerbsideNearbyThing* Known = Found.Find(Actor)) return Known;
        FKerbsideNearbyThing Thing;
        for (const FName& Tag : Actor->Tags)
        {
            FString Text = Tag.ToString(), Value;
            if (Text.Split(TEXT("kerbside.archetype:"), nullptr, &Value)) Thing.Archetype = FName(*Value);
            else if (Text.Split(TEXT("kerbside.material:"), nullptr, &Value)) Thing.Material = FName(*Value);
            else if (Text.Split(TEXT("kerbside.traversal:"), nullptr, &Value)) Thing.Traversal = FName(*Value);
        }
        if (Thing.Archetype.IsNone()) return nullptr;
        return &Found.Add(Actor, Thing);
    };
    TArray<FOverlapResult> Overlaps;
    World->OverlapMultiByChannel(Overlaps, At, FQuat::Identity, ECC_WorldStatic, FCollisionShape::MakeSphere(RadiusCm), Query);
    for (const FOverlapResult& Overlap : Overlaps) Describe(Overlap.GetActor());
    // Distances: rays round the walker at knee and chest height, the nearest hit per thing.
    for (const float Up : {-50.f, 40.f})
        for (int32 Ray = 0; Ray < 24; ++Ray)
        {
            const FVector Dir = FRotator(0.f, Ray * 15.f, 0.f).Vector();
            FHitResult Hit;
            if (!World->LineTraceSingleByChannel(Hit, At + FVector(0, 0, Up), At + FVector(0, 0, Up) + Dir * RadiusCm, ECC_Visibility, Query)) continue;
            if (FKerbsideNearbyThing* Thing = Describe(Hit.GetActor()))
                if (Thing->DistanceCm < 0.f || Hit.Distance < Thing->DistanceCm) Thing->DistanceCm = Hit.Distance;
        }
    Nearby.Reset();
    TSet<FName> Listed;
    Found.GenerateValueArray(Nearby);
    Nearby.Sort([](const FKerbsideNearbyThing& A, const FKerbsideNearbyThing& B)
    {
        return (A.DistanceCm < 0.f ? 1e9f : A.DistanceCm) < (B.DistanceCm < 0.f ? 1e9f : B.DistanceCm);
    });
    // One line per kind: the city is merged a surface per tile, so two tiles' trees are one kind.
    Nearby.RemoveAll([&Listed](const FKerbsideNearbyThing& Thing) { bool Seen = false; Listed.Add(Thing.Archetype, &Seen); return Seen; });
    if (bShowOnScreen && GEngine)
    {
        FString Text = FString::Printf(TEXT("Nearby within %.0f m"), RadiusCm / 100.f);
        for (const FKerbsideNearbyThing& Thing : Nearby)
        {
            if (Thing.Traversal == FName(TEXT("walk_on"))) continue;  // the ground underfoot
            Text += FString::Printf(TEXT("\n%s  %s  %s%s"), *Thing.Archetype.ToString(), *Thing.Traversal.ToString(), *Thing.Material.ToString(),
                Thing.DistanceCm >= 0.f ? *FString::Printf(TEXT("  %.1f m"), Thing.DistanceCm / 100.f) : TEXT(""));
        }
        GEngine->AddOnScreenDebugMessage(static_cast<uint64>(reinterpret_cast<UPTRINT>(this)), IntervalSeconds + .1f, FColor::White, Text);
    }
}

void AKerbsideWalker::SetupPlayerInputComponent(UInputComponent* Input)
{
    Super::SetupPlayerInputComponent(Input);
    Input->BindAxis(TEXT("KerbsideForward"), this, &AKerbsideWalker::MoveForward);
    Input->BindAxis(TEXT("KerbsideRight"), this, &AKerbsideWalker::MoveRight);
    Input->BindAxis(TEXT("KerbsideYaw"), this, &AKerbsideWalker::LookYaw);
    Input->BindAxis(TEXT("KerbsidePitch"), this, &AKerbsideWalker::LookPitch);
    // The app's keys (src/smc/city/ACTIONS.md), bound to the keys themselves so the managed
    // input config is not edited for them. One key, one meaning.
    Input->BindKey(EKeys::F, IE_Pressed, this, &AKerbsideWalker::ToggleView);
    Input->BindKey(EKeys::Enter, IE_Pressed, this, &AKerbsideWalker::UseVehicle);
    Input->BindKey(EKeys::SpaceBar, IE_Pressed, this, &AKerbsideWalker::JumpUp);
    Input->BindKey(EKeys::LeftShift, IE_Pressed, this, &AKerbsideWalker::SprintOn);
    Input->BindKey(EKeys::LeftShift, IE_Released, this, &AKerbsideWalker::SprintOff);
    Input->BindKey(EKeys::RightShift, IE_Pressed, this, &AKerbsideWalker::SprintOn);
    Input->BindKey(EKeys::RightShift, IE_Released, this, &AKerbsideWalker::SprintOff);
    Input->BindKey(EKeys::Slash, IE_Pressed, this, &AKerbsideWalker::ToggleControls);
    // (Esc and the click: AKerbsideHUD::Tick, in a car as on foot.)
    Input->BindKey(EKeys::MouseScrollUp, IE_Pressed, this, &AKerbsideWalker::ZoomIn);
    Input->BindKey(EKeys::MouseScrollDown, IE_Pressed, this, &AKerbsideWalker::ZoomOut);
}

void AKerbsideWalker::OnJumped_Implementation()
{
    Super::OnJumped_Implementation();
    UKerbsideAble::Jumped(GetWorld(), GetVelocity().Size2D() >= FKerbsideJump::RunsFrom);
}

void AKerbsideWalker::JumpUp()
{
#if !UE_BUILD_SHIPPING
    // (In a picture run of 30 December 2026 Space did nothing at a fence, and nothing said why.)
    if (Tour.Num()) UE_LOG(LogTemp, Display, TEXT("Kerbside climb: Space, flying %d, at a ball %d, carried %d, sat %d, busy %d, on the ground %d, waiting %d"), bFlying, bAtBall, bCarried, bSat, IsBusy(), GetCharacterMovement()->IsMovingOnGround(), bWaiting);
#endif
    if (bFlying || bAtBall || bCarried || Jumping.Bends() || (!bSat && IsBusy())) return;
    if (bSat) { StandUp(); return; }
    // (Space is the break-in bar's key while it is up.)
    if (const UKerbsideCrime* Crime = GetWorld()->GetSubsystem<UKerbsideCrime>(); Crime && Crime->IsBusy()) return;
    // (And at a hole in a window, the way through it.)
    if (UKerbsideGlass* Glass = GetWorld()->GetSubsystem<UKerbsideGlass>(); Glass && Glass->Climb(this)) return;
    // (Up at a fence, a wall, a bin or a car: over it or on to it. Nothing there to climb: a jump, and whatever that comes to.)
    if (bCarried) return;
    if (UKerbsideClimb* Climbs = GetWorld()->GetSubsystem<UKerbsideClimb>(); Climbs && Climbs->Jumped(this)) return;
    // (The knees first, KerbsideJump.h; a body without that move is off at once.)
    // (Out of the end of a blow as out of anything: KerbsideMoves.h.)
    if (UKerbsideMoves* Moves = UKerbsideMoves::In(GetWorld())) Moves->GiveWay(this);
    if (Jumping.Press(this)) return;
    Jump();
}

void AKerbsideWalker::UseVehicle()
{
    APlayerController* Player = Cast<APlayerController>(GetController());
    if (!Player || bFlying) return;
    // With the phone out Enter is the phone's: the shop behind it was gone into (seen 2026-12-30).
    if (const AKerbsidePlay* Phone = AKerbsidePlay::In(GetWorld()); Phone && Phone->IsPhoneOut()) return;
    // Enter is the pop-up's while one is up; and what the dot is on, where the city has something there.
    UKerbsideChoices* Choices = UKerbsideChoices::In(GetWorld());
    if (UKerbsideChoices::Takes(GetWorld(), EKeys::Enter)) return;
    // (Beside somebody who was asked about: the door, the car, and not them over again.)
    const bool bAsked = Choices && Choices->IsOpen();
    UKerbsideChoices::PutAway(GetWorld());
    if (Choices && !(bAsked && Choices->AimedAt().Kind == FName(TEXT("person"))) && Choices->UseAimed()) return;
    if (bSat) { StandUp(); return; }
    // On a bicycle: off it; beside one, nearer than any car or door: it.
    if (UKerbsideClimb::IsUp(GetWorld())) return;
    if (UKerbsideBike* Bikes = GetWorld()->GetSubsystem<UKerbsideBike>(); Bikes && Bikes->Use(true)) return;
    // On a court somebody plays on: into the game.
    if (AKerbsideHoops* Hoops = AKerbsideHoops::In(GetWorld()); Hoops && Hoops->Join()) return;
    // Whichever is nearer you: a car, or a door (KerbsideDoors).
    UKerbsideDoorways* Doorways = GetWorld()->GetSubsystem<UKerbsideDoorways>();
    const float DoorCm = Doorways ? Doorways->DoorCm() : -1.f;
    if (AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld()); Play && Play->Use(DoorCm >= 0.f ? DoorCm : 450.f)) return;
    for (TActorIterator<AKerbsideTraffic> It(GetWorld()); It; ++It) if (It->EnterNearest(Player, this, DoorCm >= 0.f ? DoorCm : 450.f)) return;
    if (Doorways && Doorways->Use()) return;
    if (Choices) Choices->UseNearest();
}

void AKerbsideWalker::KerbsideWeather()
{
    for (TActorIterator<AKerbsideCelestialSky> It(GetWorld()); It; ++It) It->CycleWeather();
}

void AKerbsideWalker::KerbsideWind()
{
    for (TActorIterator<AKerbsideCelestialSky> It(GetWorld()); It; ++It) It->CycleWind();
}

// (A question up takes the arrows, never W A S D: with one that came by itself you could neither walk nor leave, from
// 30 December 2026 to 2 January 2027.)
float AKerbsideWalker::Steps(float Value, bool bOn, bool bBack, bool bArrowsTaken)
{
    return bArrowsTaken ? (bOn ? 1.f : 0.f) - (bBack ? 1.f : 0.f) : Value;
}
static float StepsOf(const AController* Of, UWorld* World, float Value, const FKey& On, const FKey& Back)
{
    const APlayerController* PC = Cast<APlayerController>(Of);
    return AKerbsideWalker::Steps(Value, PC && PC->IsInputKeyDown(On), PC && PC->IsInputKeyDown(Back), UKerbsideChoices::TakesArrows(World));
}
// (On a tour nobody is at the keys, which say 0 every frame: the walk of it was never taken.)
void AKerbsideWalker::MoveForward(float Value) { ForwardHeld = Tour.Num() && FMath::Abs(Value) < .1f ? TourWalk : StepsOf(Controller, GetWorld(), Value, EKeys::W, EKeys::S); }
void AKerbsideWalker::MoveRight(float Value) { RightHeld = StepsOf(Controller, GetWorld(), Value, EKeys::D, EKeys::A); }
void AKerbsideWalker::LookYaw(float Value)
{
    if (IsMouseFree() || FMath::IsNearlyZero(Value)) return;
    SinceLook = 0.f;
    AddControllerYawInput(Value * LookSensitivity);
}
void AKerbsideWalker::LookPitch(float Value)
{
    if (IsMouseFree() || FMath::IsNearlyZero(Value)) return;
    SinceLook = 0.f;
    AddControllerPitchInput(Value * LookSensitivity);
}

void AKerbsideHUD::DrawControls()
{
    // By what you are doing, in two columns (KerbsideKeys.h, the one list of the keys).
    UFont* Font = GEngine ? GEngine->GetMediumFont() : nullptr;
    const int32 Rows = UE_ARRAY_COUNT(KerbsideKeyRows);
    const auto Heads = [Rows](int32 I) { return I < Rows && (I == 0 || FCString::Strcmp(KerbsideKeyRows[I].When, KerbsideKeyRows[I - 1].When) != 0); };
    // A heading takes a line and a half. The second column begins with the first heading past the middle.
    float Tall = 0.f, Left = 0.f, Right = 0.f; int32 Break = Rows;
    for (int32 I = 0; I < Rows; ++I) Tall += Heads(I) ? 2.5f : 1.f;
    for (int32 I = 0; I < Rows; ++I)
    {
        if (Break == Rows && I > 0 && Heads(I) && Left >= Tall * .45f) Break = I;
        (I < Break ? Left : Right) += Heads(I) ? 2.5f : 1.f;
    }
    const float Most = FMath::Max(Left, Right) + 2.f, Line = FMath::Min(22.f, (Canvas->ClipY - 48.f) / Most), Scale = Line / 22.f, KeyWide = 118.f * Scale, Column = 470.f * Scale;
    const float X = 28.f;
    DrawRect(FLinearColor(0.f, 0.f, 0.f, .72f), X - 14.f, 20.f, Column * 2.f + 28.f, Line * Most + 12.f);
    DrawText(TEXT("Keys"), FLinearColor::White, X, 28.f, Font, 1.15f * Scale);
    float Y = 28.f + Line * .6f, At = X;
    for (int32 I = 0; I < Rows; ++I)
    {
        const FKerbsideKeyRow& Row = KerbsideKeyRows[I];
        if (I == Break) { At = X + Column; Y = 28.f + Line * .6f; }
        if (Heads(I)) { Y += Line * .5f; DrawText(Row.When, FLinearColor(1.f, .72f, .1f), At, Y, Font, 1.05f * Scale); Y += Line; }
        DrawText(Row.Key, FLinearColor::White, At, Y, Font, Scale);
        DrawText(Row.Does, FLinearColor(.86f, .86f, .86f), At + KeyWide, Y, Font, Scale);
        Y += Line;
    }
}

void AKerbsideHUD::DrawHUD()
{
    Super::DrawHUD();
    if (!Canvas) return;
    LastSize = FVector2D(Canvas->ClipX, Canvas->ClipY);
    ReadPointer();
    Buttons.Reset();
    // (You are being taken down, seen by a camera: nothing is written over it. It all comes back after.)
    if (const UKerbsideMoves* Moves = UKerbsideMoves::In(GetWorld()); Moves && Moves->IsShot()) if (const AKerbsidePlay* Card = AKerbsidePlay::In(GetWorld()); !Card || !Card->IsCard()) return;
    // (While you are asked who you are, nothing else is on the screen.)
    if (UKerbsideWho* Who = UKerbsideWho::In(GetWorld()); Who && Who->IsAsking()) { Who->DrawOn(this, Canvas); return; } else if (Who) Who->DrawNames(this, Canvas);
    // (Nor while you change your home: it is seen from above.)
    if (UKerbsideHomeEditor* Home = UKerbsideHomeEditor::In(GetWorld()); Home && Home->IsUp()) { Home->DrawOn(this, Canvas); return; }
    const AKerbsideWalker* Walker = Cast<AKerbsideWalker>(GetOwningPawn());
    UFont* Font = GEngine ? GEngine->GetMediumFont() : nullptr;
    const float X = 28.f;
    // The city's clock and your money, top right as the app's bar has them.
    if (const TActorIterator<AKerbsideLiveCity> It(GetWorld()); It && !It->ClockLabel.IsEmpty())
    {
        const FString Text = It->bJoined ? It->ClockLabel + TEXT("      ") + It->WalletText() : It->ClockLabel;
        float Wide = 0.f, High = 0.f;
        GetTextSize(Text, Wide, High, Font, 1.1f);
        DrawRect(FLinearColor(0.f, 0.f, 0.f, .45f), Canvas->ClipX - Wide - 52.f, 22.f, Wide + 28.f, High + 14.f);
        DrawText(Text, FLinearColor::White, Canvas->ClipX - Wide - 38.f, 29.f, Font, 1.1f);
        float Alpha = 0.f;
        if (const FString Came = It->EarnedText(Alpha); !Came.IsEmpty())
        {
            float CameW = 0.f, CameH = 0.f;
            GetTextSize(Came, CameW, CameH, Font, 2.f);
            const float CameX = (Canvas->ClipX - CameW) * .5f, CameY = Canvas->ClipY * .3f - (1.f - Alpha) * 24.f;
            DrawText(Came, FLinearColor(0.f, 0.f, 0.f, .75f * Alpha), CameX + 2.f, CameY + 2.f, Font, 2.f);
            DrawText(Came, FLinearColor(.16f, .85f, .25f, Alpha), CameX, CameY, Font, 2.f);
        }
    }
    AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    // (At work in a kitchen the screen is the kitchen's.)
    if (UKerbsideKitchen* Kitchen = UKerbsideKitchen::In(GetWorld()); Kitchen && Kitchen->IsOpen() && !(Play && Play->IsCard())) { Kitchen->DrawOn(this, Canvas); return; }
    if (Play) Play->DrawOn(this, Canvas);
    if (const UKerbsideRace* Race = UKerbsideRace::In(GetWorld())) { Race->DrawDark(this, Canvas); if (Race->IsDark()) return; }
    // (The menu at a counter has the middle of the screen, and the pointer.)
    if (UKerbsideMenu* Menu = UKerbsideMenu::In(GetWorld()); Menu && Menu->IsOpen() && Play && !Play->IsPhoneOut() && !Play->IsCard()) { Menu->DrawOn(this, Canvas); return; }
    if (UKerbsideVault* Vault = UKerbsideVault::In(GetWorld()); Vault && Vault->IsOpen() && Play && !Play->IsPhoneOut() && !Play->IsCard()) { Vault->DrawOn(this, Canvas); return; }
    // Last, over all of it: what you are asked, and the dot.
    ON_SCOPE_EXIT { if (UKerbsideChoices* Choices = UKerbsideChoices::In(GetWorld()); Choices && Play && !Play->IsPhoneOut() && !Play->IsCard()) Choices->DrawOn(this, Canvas); DrawPointer(); };
    if (!Walker) return;
    if (Walker->bShowControls)
        DrawControls();
    else if (Walker->ControlsHintSeconds > 0.f)
    {
        DrawText(TEXT("? or /  all the keys      T  your phone      hold the click  for a pointer"), FLinearColor(1.f, 1.f, 1.f, FMath::Min(1.f, Walker->ControlsHintSeconds)), X, 30.f, Font);
    }
    // What the door you are at says (the app's hint line, KerbsideDoors); not over what somebody says there.
    if (const UKerbsideDoorways* Doorways = GetWorld()->GetSubsystem<UKerbsideDoorways>(); Doorways && !Doorways->Line().IsEmpty() && UKerbsideChoices::Top(GetWorld()) >= UE_BIG_NUMBER && !(Play && (Play->IsTalk() || Play->IsPhoneOut())))
    {
        float Wide = 0.f, High = 0.f;
        GetTextSize(Doorways->Line(), Wide, High, Font, 1.15f);
        const float Left = AKerbsidePlay::FootX(GetWorld(), Canvas->ClipX, Wide + 28.f, Canvas->ClipY * .82f + High + 7.f);
        DrawRect(FLinearColor(0.f, 0.f, 0.f, .5f), Left, Canvas->ClipY * .82f - 7.f, Wide + 28.f, High + 14.f);
        DrawText(Doorways->Line(), FLinearColor::White, Left + 14.f, Canvas->ClipY * .82f, Font, 1.15f);
    }
    const TActorIterator<AKerbsideWorldEdge> Edge(GetWorld());
    if (const FString Said = Edge ? Edge->Line() : FString(); !Said.IsEmpty() && UKerbsideChoices::Top(GetWorld()) > Canvas->ClipY * .8f)
    {
        float Wide = 0.f, High = 0.f;
        GetTextSize(Said, Wide, High, Font, 1.15f);
        const float Left = AKerbsidePlay::FootX(GetWorld(), Canvas->ClipX, Wide + 28.f, Canvas->ClipY * .74f + High + 7.f);
        DrawRect(FLinearColor(0.f, 0.f, 0.f, .5f), Left, Canvas->ClipY * .74f - 7.f, Wide + 28.f, High + 14.f);
        DrawText(Said, FLinearColor::White, Left + 14.f, Canvas->ClipY * .74f, Font, 1.15f);
    }
    // What the pointer is for, for a little while after it comes out.
    if (bMouseFree && !(Play && Play->IsPhoneOut()) && GetWorld()->GetRealTimeSeconds() - FreedAt < 7.0)
    {
        const FString Said = TEXT("Click an answer, a place on the map or someone near you. Click anywhere else to look round again.");
        float Wide = 0.f, High = 0.f;
        GetTextSize(Said, Wide, High, Font, 1.1f);
        DrawRect(FLinearColor(0.f, 0.f, 0.f, .55f), (Canvas->ClipX - Wide) * .5f - 14.f, 66.f, Wide + 28.f, High + 14.f);
        DrawText(Said, FLinearColor::White, (Canvas->ClipX - Wide) * .5f, 73.f, Font, 1.1f);
    }
}

AKerbsideWorldEdge::AKerbsideWorldEdge()
{
    PrimaryActorTick.bCanEverTick = true;
    PrimaryActorTick.TickInterval = .1f;
    RootComponent = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));
}

TArray<FBox> AKerbsideWorldEdge::WallsFor(const TArray<FIntPoint>& Tiles, float TileCm, float InsideCm)
{
    TArray<FBox> Walls;
    const TSet<FIntPoint> Built(Tiles);
    const FIntPoint Sides[4] = { {1, 0}, {-1, 0}, {0, 1}, {0, -1} };
    for (const FIntPoint& T : Built)
        for (const FIntPoint& S : Sides)
        {
            if (Built.Contains(T + S)) continue;
            // Along that side of the tile, a little inside it, and past both ends so corners close.
            const FVector2D Mid((T.X + .5 + .5 * S.X) * TileCm - S.X * (InsideCm + ThickCm * .5), (T.Y + .5 + .5 * S.Y) * TileCm - S.Y * (InsideCm + ThickCm * .5));
            const FVector Half(S.X ? ThickCm * .5 : TileCm * .5 + ThickCm, S.Y ? ThickCm * .5 : TileCm * .5 + ThickCm, HighCm);
            Walls.Add(FBox::BuildAABB(FVector(Mid, 0.0), Half));
        }
    return Walls;
}

bool AKerbsideWorldEdge::Holds(const FVector2D& At) const
{
    const FIntPoint T(FMath::FloorToInt32(At.X / TileCm), FMath::FloorToInt32(At.Y / TileCm));
    if (!Tiles.Contains(T)) return false;
    for (const FBox& Wall : WallsFor(Tiles, TileCm, InsideCm)) if (Wall.IsInsideXY(FVector(At, 0.0))) return false;
    return true;
}

void AKerbsideWorldEdge::Say()
{
    SaidAt = GetWorld()->GetTimeSeconds();
}

FString AKerbsideWorldEdge::Line() const
{
    return GetWorld()->GetTimeSeconds() - SaidAt < 5.0 ? TEXT("World boundary reached: the city ends here.") : FString();
}

void AKerbsideWorldEdge::Tick(float DeltaSeconds)
{
    Super::Tick(DeltaSeconds);
    // On foot against it: a wall nobody sees says what it is. (In a car: AKerbsideTraffic::StopAtEdge.)
    const APlayerController* Player = GetWorld()->GetFirstPlayerController();
    const AKerbsideWalker* Walker = Player ? Cast<AKerbsideWalker>(Player->GetPawn()) : nullptr;
    if (!Walker || !Tiles.Num()) return;
    const FVector2D At(Walker->GetActorLocation()), Way(Walker->GetLastMovementInputVector());
    if (!Way.IsNearlyZero() && Holds(At) && !Holds(At + Way.GetSafeNormal() * 90.0)) Say();
}

void AKerbsideWorldEdge::BeginPlay()
{
    Super::BeginPlay();
    for (const FBox& Wall : WallsFor(Tiles, TileCm, InsideCm))
    {
        UBoxComponent* Box = NewObject<UBoxComponent>(this);
        Box->SetupAttachment(RootComponent);
        Box->SetWorldLocation(Wall.GetCenter());
        Box->SetBoxExtent(Wall.GetExtent());
        Box->SetCollisionEnabled(ECollisionEnabled::QueryAndPhysics);
        Box->SetCollisionObjectType(ECC_WorldStatic);
        Box->SetCollisionResponseToAllChannels(ECR_Ignore);
        Box->SetCollisionResponseToChannel(ECC_Pawn, ECR_Block);
        Box->SetCollisionResponseToChannel(ECC_Vehicle, ECR_Block);
        Box->SetGenerateOverlapEvents(false);
        Box->CanCharacterStepUpOn = ECB_No;
        Box->RegisterComponent();
    }
}

AKerbsideGameMode::AKerbsideGameMode()
{
    DefaultPawnClass = AKerbsideWalker::StaticClass();
    HUDClass = AKerbsideHUD::StaticClass();
}

bool UKerbsideWorldLibrary::ConfigureWorldMesh(UStaticMesh* Mesh, bool BlocksPlayer)
{
    if (!Mesh) return false;
#if WITH_EDITOR
    if (BlocksPlayer)
    {
        // Complex collision uses the Nanite fallback, not its visible clusters.
        // Automatic relative-error simplification can erase curbs and ramp lips.
        FMeshNaniteSettings Settings = Mesh->GetNaniteSettings();
        const FMeshNaniteSettings Previous = Settings;
        Settings.GenerateFallback = ENaniteGenerateFallback::Enabled;
        Settings.FallbackTarget = ENaniteFallbackTarget::PercentTriangles;
        Settings.FallbackPercentTriangles = 1.f;
        Settings.FallbackRelativeError = 0.f;
        Settings.KeepPercentTriangles = 1.f;
        Settings.TrimRelativeError = 0.f;
        Mesh->SetNaniteSettings(Settings);
        if (Settings.bEnabled && !(Settings == Previous))
        {
            Mesh->NotifyNaniteSettingsChanged();
            // Cook collision only after the full-detail fallback replaces the old one.
            TArray<UStaticMesh*> PendingMeshes = {Mesh};
            FStaticMeshCompilingManager::Get().FinishCompilation(PendingMeshes);
        }
    }
#endif
    // Nobody here finds their way by Unreal's navigation (the city's own routes are walked), and what
    // each mesh kept for it was half a gigabyte on the streets loaded (docs/157, 2026-12-23).
    Mesh->MarkAsNotHavingNavigationData();
    Mesh->CreateBodySetup();
    UBodySetup* Body = Mesh->GetBodySetup();
    if (!Body) return false;
    Body->CollisionTraceFlag = BlocksPlayer ? CTF_UseComplexAsSimple : CTF_UseDefault;
    Body->bDoubleSidedGeometry = BlocksPlayer;
    Body->DefaultInstance.SetCollisionProfileName(BlocksPlayer ? TEXT("BlockAll") : TEXT("NoCollision"));
#if WITH_EDITOR
    Body->InvalidatePhysicsData();
    Body->CreatePhysicsMeshes();
    Mesh->MarkPackageDirty();
#endif
    return true;
}

bool UKerbsideWorldLibrary::ConfigureGroundLayer(UPrimitiveComponent* Component, const TArray<URuntimeVirtualTexture*>& Textures,
                                                 bool bDrawInMainPass, int32 Priority)
{
    if (!Component || Textures.Num() == 0) return false;
    for (const URuntimeVirtualTexture* Texture : Textures)
        if (!Texture) return false;
    Component->RuntimeVirtualTextures.Reset();
    for (URuntimeVirtualTexture* Texture : Textures) Component->RuntimeVirtualTextures.Add(Texture);
    // Never, not Exclusive: Exclusive leaves the main pass only where a volume also sets "Hide
    // Primitives", which none did, so every painted mesh was drawn a second time over the road: an
    // opaque sheet, black between a crossing's bars and torn where it met the road's own copy.
    // (The project always runs with r.VirtualTextures: install_runtime.py.)
    Component->VirtualTextureRenderPassType = bDrawInMainPass
        ? ERuntimeVirtualTextureMainPassType::Always : ERuntimeVirtualTextureMainPassType::Never;
    // (UE 5.8 has no per-component RVT sort priority: the order primitives are written into a
    // runtime virtual texture is their translucency sort priority.)
    Component->SetTranslucentSortPriority(FMath::Clamp(Priority, 0, 127));
    Component->MarkRenderStateDirty();
    return true;
}

bool UKerbsideWorldLibrary::LeaveOutLightShape(UStaticMesh* Mesh, bool bBuildNow)
{
#if WITH_EDITOR
    if (!Mesh || Mesh->GetNumSourceModels() < 1) return false;
    FMeshBuildSettings& Settings = Mesh->GetSourceModel(0).BuildSettings;
    if (Settings.DistanceFieldResolutionScale == 0.f) return true;
    Mesh->Modify();
    Settings.DistanceFieldResolutionScale = 0.f;
    if (bBuildNow)
    {
        Mesh->PostEditChange();
        TArray<UStaticMesh*> PendingMeshes = {Mesh};
        FStaticMeshCompilingManager::Get().FinishCompilation(PendingMeshes);
    }
    Mesh->MarkPackageDirty();
    return true;
#else
    return false;
#endif
}

bool UKerbsideWorldLibrary::TrunkCollision(UStaticMesh* Mesh, const FVector& Foot, float RadiusCm, float TopCm)
{
    if (!Mesh || RadiusCm <= 0.f || TopCm <= 0.f) return false;
    Mesh->MarkAsNotHavingNavigationData();
    Mesh->CreateBodySetup();
    UBodySetup* Body = Mesh->GetBodySetup();
    if (!Body) return false;
    // (Reaching a radius into the ground, so that its round end is under it.)
    FKSphylElem Trunk;
    Trunk.Center = Foot + FVector(0, 0, .5f * (TopCm - RadiusCm));
    Trunk.Radius = RadiusCm;
    Trunk.Length = TopCm - RadiusCm;
    Body->AggGeom.EmptyElements();
    Body->AggGeom.SphylElems.Add(Trunk);
    Body->CollisionTraceFlag = CTF_UseSimpleAsComplex;

    Body->DefaultInstance.SetCollisionProfileName(TEXT("BlockAll"));
#if WITH_EDITOR
    Body->InvalidatePhysicsData();
    Body->CreatePhysicsMeshes();
    Mesh->MarkPackageDirty();
#endif
    return true;
}

bool UKerbsideWorldLibrary::ConfigureSurfaceNanite(UStaticMesh* Mesh, bool bEnabled, int32 PositionPrecision, bool bPreserveArea, bool bFullFallback)
{
    if (!Mesh) return false;
#if WITH_EDITOR
    FMeshNaniteSettings Settings = Mesh->GetNaniteSettings();
    const FMeshNaniteSettings Previous = Settings;
    Settings.bEnabled = bEnabled;
    if (bEnabled)
    {
        Settings.PositionPrecision = FMath::Clamp(PositionPrecision, 0, 8);
        // Leaf cards: keep their area as Nanite simplifies, so a crown does not thin at a distance.
        Settings.ShapePreservation = bPreserveArea ? ENaniteShapePreservation::PreserveArea : ENaniteShapePreservation::None;
        // The same full-detail fallback ConfigureWorldMesh requires of a collider, set here so
        // the mesh compiles once rather than once for Nanite and again for its fallback.
        // (What nothing collides with keeps the engine's own small one: a second full copy of every
        // room and every sign was a good part of the city's memory.)
        Settings.GenerateFallback = bFullFallback ? ENaniteGenerateFallback::Enabled : ENaniteGenerateFallback::PlatformDefault;
        Settings.FallbackTarget = bFullFallback ? ENaniteFallbackTarget::PercentTriangles : ENaniteFallbackTarget::Auto;
        Settings.FallbackPercentTriangles = 1.f;
        Settings.FallbackRelativeError = bFullFallback ? 0.f : 1.f;
        Settings.KeepPercentTriangles = 1.f;
        Settings.TrimRelativeError = 0.f;
    }
    if (!(Settings == Previous))
    {
        Mesh->SetNaniteSettings(Settings);
        Mesh->NotifyNaniteSettingsChanged();
        TArray<UStaticMesh*> PendingMeshes = {Mesh};
        FStaticMeshCompilingManager::Get().FinishCompilation(PendingMeshes);
        Mesh->MarkPackageDirty();
    }
#endif
    return true;
}

AKerbsideStreetLights::AKerbsideStreetLights()
{
    RootComponent = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));
    RootComponent->SetMobility(EComponentMobility::Static);
    PrimaryActorTick.bCanEverTick = true;
    PrimaryActorTick.TickInterval = 0.f;
}

int32 AKerbsideStreetLights::PlaceLamps(const TArray<FVector>& At, const TArray<FLinearColor>& Colours)
{
    for (int32 i = 0; i < At.Num(); ++i)
    {
        USpotLightComponent* Lamp = NewObject<USpotLightComponent>(this, NAME_None, RF_Transactional);
        Lamp->SetupAttachment(RootComponent);
        Lamp->SetMobility(EComponentMobility::Movable);
        Lamp->SetWorldLocationAndRotation(At[i], FRotator(-90.f, 0.f, 0.f));   // straight down
        Lamp->SetIntensityUnits(ELightUnits::Lumens);
        Lamp->SetIntensity(0.f);
        Lamp->SetAttenuationRadius(AttenuationCm);
        Lamp->SetInnerConeAngle(40.f);
        Lamp->SetOuterConeAngle(72.f);
        Lamp->SetLightColor(Colours.IsValidIndex(i) ? Colours[i] : FLinearColor(1.f, .85f, .63f));
        Lamp->SetCastShadows(false);
        Lamp->SetVisibility(false);
        AddInstanceComponent(Lamp);
        Lamp->RegisterComponent();
        Lamps.Add(Lamp);
    }
    return Lamps.Num();
}

float AKerbsideStreetLights::NightFor(float SunElevationDegrees, float FullBelow, float OffAbove)
{
    if (OffAbove <= FullBelow) return SunElevationDegrees < FullBelow ? 1.f : 0.f;
    const float T = FMath::Clamp((OffAbove - SunElevationDegrees) / (OffAbove - FullBelow), 0.f, 1.f);
    return T * T * (3.f - 2.f * T);
}

bool AKerbsideStreetLights::MegaLightsEnabled()
{
    const IConsoleVariable* Variable = IConsoleManager::Get().FindConsoleVariable(TEXT("r.MegaLights.EnableForProject"));
    return Variable && Variable->GetBool();
}

float AKerbsideStreetLights::SunElevationDegrees() const
{
    if (!Sun.IsValid() && GetWorld())
        for (TActorIterator<AActor> It(GetWorld()); It && !Sun.IsValid(); ++It)
        {
            TInlineComponentArray<UDirectionalLightComponent*> Lights(*It);
            for (UDirectionalLightComponent* Light : Lights)
                if (Light && Light->IsUsedAsAtmosphereSunLight() && Light->GetAtmosphereSunLightIndex() == 0) { Sun = Light; break; }
        }
    if (!Sun.IsValid()) return 45.f;   // no sky: daylight, lamps off
    // The light travels along its forward vector, from the sun down to the ground.
    return FMath::RadiansToDegrees(FMath::Asin(FMath::Clamp(-Sun->GetDirection().Z, -1.f, 1.f)));
}

void AKerbsideStreetLights::BeginPlay()
{
    Super::BeginPlay();
    const bool bShadows = MegaLightsEnabled();
    for (USpotLightComponent* Lamp : Lamps) if (Lamp) Lamp->SetCastShadows(bShadows);
}

void AKerbsideStreetLights::Tick(float DeltaSeconds)
{
    Super::Tick(DeltaSeconds);
    SinceCheck += DeltaSeconds;
    if (SinceCheck < 1.f) return;
    SinceCheck = 0.f;
    const float Night = NightFor(SunElevationDegrees(), FullBelowDegrees, OffAboveDegrees);
    if (FMath::Abs(Night - AppliedNight) < .01f) return;
    AppliedNight = Night;
    for (USpotLightComponent* Lamp : Lamps)
    {
        if (!Lamp) continue;
        Lamp->SetVisibility(Night > 0.f);
        Lamp->SetIntensity(LampLumens * Night);
    }
    if (UMaterialParameterCollection* Collection = NightParameters.LoadSynchronous())
        UKismetMaterialLibrary::SetScalarParameterValue(this, Collection, TEXT("Night"), Night);
}

AKerbsideInstanceSet::AKerbsideInstanceSet()
{
    Instances = CreateDefaultSubobject<UHierarchicalInstancedStaticMeshComponent>(TEXT("Instances"));
    RootComponent = Instances;
    Instances->SetMobility(EComponentMobility::Static);
    Instances->bEvaluateWorldPositionOffset = true;
    PrimaryActorTick.bCanEverTick = false;
}

int32 AKerbsideInstanceSet::PlaceInstances(UStaticMesh* Mesh, const TArray<FTransform>& Transforms, bool bCastShadow, bool bCollide)
{
    if (!Mesh || !Instances) return 0;
    Instances->SetStaticMesh(Mesh);
    Instances->SetCastShadow(bCastShadow);
    Instances->SetCollisionEnabled(bCollide ? ECollisionEnabled::QueryAndPhysics : ECollisionEnabled::NoCollision);
    if (bCollide) Instances->SetCollisionProfileName(TEXT("BlockAll"));
    Instances->AddInstances(Transforms, false, true);
    return Instances->GetInstanceCount();
}
