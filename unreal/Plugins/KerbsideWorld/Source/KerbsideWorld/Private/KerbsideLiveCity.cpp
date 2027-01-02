#include "KerbsideLiveCity.h"
#include "KerbsideAble.h"
#include "KerbsideHoops.h"
#include "KerbsideShopFloor.h"

#include "Animation/AnimInstance.h"
#include "Async/Async.h"
#include "KerbsideArms.h"
#include "KerbsideCarMarks.h"
#include "KerbsideDaylight.h"
#include "KerbsideGlass.h"
#include "KerbsideMoves.h"
#include "KerbsideNpcSeat.h"
#include "KerbsideGaitAnim.h"
#include "KerbsideKitchen.h"
#include "KerbsideJson.h"
#include "KerbsidePlay.h"
#include "KerbsideRace.h"
#include "KerbsideWho.h"
#include "KerbsideWorldActors.h"
#include "Components/CapsuleComponent.h"
#include "Components/InstancedStaticMeshComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Components/TextRenderComponent.h"
#include "Dom/JsonObject.h"
#include "Dom/JsonValue.h"
#include "Engine/HitResult.h"
#include "Engine/SkeletalMesh.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/Pawn.h"
#include "GameFramework/PlayerController.h"
#include "GenericPlatform/GenericPlatformFile.h"
#include "HAL/PlatformMisc.h"
#include "HAL/PlatformProperties.h"
#include "HttpModule.h"
#include "Misc/ConfigCacheIni.h"
#include "IPAddress.h"
#include "Materials/MaterialInterface.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "Misc/Paths.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"
#include "SocketSubsystem.h"
#include "Sockets.h"
#include "WorldPartition/WorldPartitionRuntimeCell.h"
#include "WorldPartition/WorldPartitionStreamingSource.h"
#include "WorldPartition/WorldPartitionSubsystem.h"

using namespace KerbsideJson;

namespace
{
    //: The player roster and the walker's animation (characters_setup.py writes them).
    const TCHAR* WalkerSection = TEXT("/Script/KerbsideWorld.KerbsideWalker");
    //: The roster's people are about this tall (cm); a person of the city is scaled to their own height.
    constexpr float RosterHeightCm = 178.f;
    //: Look for the ground again once someone near has gone this far (cm), someone far off, a car.
    constexpr float RetraceNearCm = 12.f, RetraceFarCm = 40.f, RetraceCarCm = 60.f;
    //: And after this long (s) where they stand still: a street that came in after them, or was changed, left whoever had been stood on
    //: what lies under it sunk for good (the owner, 31 December 2026). A car lies as its street does this far off (cm): level on a hill its nose was in it.
    constexpr double GroundNearS = 1.0, GroundFarS = 4.0; constexpr float CarLiesCm = 20000.f;
    //: The bare terrain lies so far under a street (cm: 41 in the median of all 41 squares, 47 at most in 95 of 100). Where only it is in
    //: yet, the street seen is its far copy, which nothing stands on: a parked car was in that to its sills.
    constexpr float StreetOverBareCm = 41.f, OneStepCm = 45.f;
    //: Someone near stands on the higher of what is under them, their heel and their toe (cm fore and
    //: aft): a kerb is stepped up onto before the toe is in it.
    constexpr float ToeCm = 24.f, NearCm = 4000.f;
    //: A move further than this between two snapshots (cm) is a new place, not a walk or a drive to it.
    constexpr float NewPlacePersonCm = 500.f, NewPlaceCarCm = 2500.f;
    //: People and cars this near the player are solid (cm); nobody is drawn nearer the player than
    //: ClearCm (the player's own radius and theirs), nor hurries to catch up faster than this.
    constexpr float SolidCm = 1500.f, NpcRadiusCm = 24.f, ClearCm = 60.f, CatchUp = 1.6f, CatchUpLeastCm = 210.f;
    //: What a walkable actor is tagged (setup_world.py, from docs/object-catalogue.json).
    const FName GroundTag(TEXT("kerbside.traversal:walk_on"));
    const FName RoomTag(TEXT("kerbside.rooms"));
    const FName TerrainTag(TEXT("kerbside.archetype:ground.terrain"));
    // A room's floor: within this of the player's feet it is the storey they are on; else so far under and over the street. Looked
    // for again this often by those who stand still (a clerk is there before the rooms are in).
    constexpr float SameStoreyCm = 60.f, FloorUnderCm = 60.f, FloorOverCm = 130.f; constexpr double FloorEveryS = 1.5;
    //: The bearings a junction's lights are given for (server/live/sim.mjs LIGHT_WAYS), and how far a
    //: head may stand from its junction (cm: view.mjs SIGNAL_HEAD_NODE_M).
    constexpr float SignalReachCm = 3000.f;
    //: A car's paint and lights as custom primitive data: 0-2 paint, 3 head, 4 brake.
    constexpr int32 PaintData = 0, HeadData = 3, BrakeData = 4, LiveryData = 5;
    //: A car's wheels are turned this near (cm), and what is written on it is there to read.
    constexpr float WheelsCm = 6000.f, LettersCm = 2600.f, MostSteer = .62f;

    float LerpYaw(float A, float B, float T)
    {
        return A + FMath::FindDeltaAngleDegrees(A, B) * T;
    }
    //: A command's name as CityWorld spells them (lower case and underscores): nothing else is sent.
    bool PlainName(const FString& Name)
    {
        if (Name.IsEmpty() || Name.Len() > 60) return false;
        for (const TCHAR C : Name) if (!(FChar::IsLower(C) || C == TEXT('_') || FChar::IsDigit(C))) return false;
        return true;
    }
}

// ---- a person's movement: what the animation reads -------------------------------------------

UKerbsideLiveMovement::UKerbsideLiveMovement()
{
    PrimaryComponentTick.bCanEverTick = false;
    bAutoActivate = true;
}

void UKerbsideLiveMovement::Drive(const FVector& NewVelocity)
{
    if (MovementMode != MOVE_Walking) SetMovementMode(MOVE_Walking);
    Velocity = NewVelocity;
    // (The walker's animation Blueprint walks only with an acceleration: "should move".)
    Acceleration = NewVelocity.IsNearlyZero() ? FVector::ZeroVector : NewVelocity.GetSafeNormal() * GetMaxAcceleration();
}

void UKerbsideLiveMovement::TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction)
{
    // Nothing simulated: the sidecar says where they are.
}

AKerbsideLiveNpc::AKerbsideLiveNpc(const FObjectInitializer& ObjectInitializer)
    : Super(ObjectInitializer.SetDefaultSubobjectClass<UKerbsideLiveMovement>(ACharacter::CharacterMovementComponentName))
{
    PrimaryActorTick.bCanEverTick = false;
    bReplicates = false;
    AutoPossessAI = EAutoPossessAI::Disabled;
    // Solid to the player when near (AKerbsideLiveCity::SetSolid): you cannot walk through anyone.
    GetCapsuleComponent()->InitCapsuleSize(NpcRadiusCm, GetCapsuleComponent()->GetUnscaledCapsuleHalfHeight());
    GetCapsuleComponent()->SetCollisionEnabled(ECollisionEnabled::NoCollision);
    GetCapsuleComponent()->SetCollisionResponseToAllChannels(ECR_Ignore);
    GetCapsuleComponent()->SetCollisionResponseToChannel(ECC_Pawn, ECR_Block);
    GetCapsuleComponent()->CanCharacterStepUpOn = ECB_No;
    GetCapsuleComponent()->SetGenerateOverlapEvents(false);
    USkeletalMeshComponent* Body = GetMesh();
    Body->SetCollisionEnabled(ECollisionEnabled::NoCollision);
    Body->SetGenerateOverlapEvents(false);
    Body->VisibilityBasedAnimTickOption = EVisibilityBasedAnimTickOption::OnlyTickPoseWhenRendered;
    Body->bEnableUpdateRateOptimizations = true;
    Body->SetRelativeLocation(FVector(0.f, 0.f, -GetCapsuleComponent()->GetUnscaledCapsuleHalfHeight()));
}

UKerbsideLiveMovement* AKerbsideLiveNpc::LiveMovement() const
{
    return Cast<UKerbsideLiveMovement>(GetCharacterMovement());
}

// ---- the city -------------------------------------------------------------------------------

AKerbsideLiveCity::AKerbsideLiveCity()
{
    PrimaryActorTick.bCanEverTick = true;
    RootComponent = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));
}

void AKerbsideLiveCity::BeginPlay()
{
    Super::BeginPlay();
    // An address without its host (a config value cut at "//") is the sidecar's own.
    if (!SidecarUrl.Contains(TEXT("://")) || SidecarUrl.EndsWith(TEXT("://"))) SidecarUrl = TEXT("http://127.0.0.1:8791");
    // In the packed game the helper inside it is the only one: started now, on a port of its own, before anything is asked
    // (whatever may answer at 8791 on somebody else's Mac is not ours).
    if (bLaunchSidecar) UKerbsideWho::StartOverOnce(); // (Before the helper reads the life that is kept.)
    if (bLaunchSidecar) PackedHelper = FindPackedHelper();
    if (!PackedHelper.IsEmpty()) LaunchSidecar();
    LoadAssets();
    MakeSignals();
    // What happens to you in it: the police, an ambulance, a hearing, talk, sound (KerbsidePlay.h).
    FActorSpawnParameters Params;
    Params.ObjectFlags |= RF_Transient;
    Play = GetWorld()->SpawnActor<AKerbsidePlay>(AKerbsidePlay::StaticClass(), FTransform::Identity, Params);
    if (Play) { Play->City = this; Play->BoxMaterial = PlayMaterial.LoadSynchronous(); }
    // And the basketball on its courts (KerbsideHoops.h).
    Hoops = GetWorld()->SpawnActor<AKerbsideHoops>(AKerbsideHoops::StaticClass(), FTransform::Identity, Params);
    if (Hoops) Hoops->City = this;
}

void AKerbsideLiveCity::Ask(const FString& Body, TFunction<void(const TSharedPtr<FJsonObject>&)> Then)
{
    if (!bConnected || bEnded) { Then(nullptr); return; }
    TSharedRef<IHttpRequest, ESPMode::ThreadSafe> Request = FHttpModule::Get().CreateRequest();
    Request->SetURL(SidecarUrl + TEXT("/command"));
    Request->SetVerb(TEXT("POST"));
    Request->SetHeader(TEXT("Content-Type"), TEXT("application/json"));
    Request->SetContentAsString(Body);
    Request->SetTimeout(5.f);
    TWeakObjectPtr<AKerbsideLiveCity> Self(this);
    Request->OnProcessRequestComplete().BindLambda([Self, Then](FHttpRequestPtr, FHttpResponsePtr Response, bool bOk)
    {
        if (!Self.IsValid()) return;
        TSharedPtr<FJsonObject> Root;
        if (bOk && Response.IsValid()) { const TSharedRef<TJsonReader<>> Reader = TJsonReaderFactory<>::Create(Response->GetContentAsString()); if (!FJsonSerializer::Deserialize(Reader, Root)) Root.Reset(); }
        Then(Root);
    });
    Request->ProcessRequest();
}

void AKerbsideLiveCity::Tell(const FString& Body)
{
    if (bConnected && !bEnded) Post(Body, FString());
}

bool AKerbsideLiveCity::WhereIs(const FString& Id, FVector& At, FRotator& Facing, float& SpeedCm) const
{
    const FAgent* A = Vehicles.Find(Id);
    if (!A || !A->bDrawn) return false;
    At = A->Drawn.At; Facing = FRotator(A->Drawn.Pitch, A->Drawn.Yaw, A->Drawn.Roll); SpeedCm = A->Drawn.bMoving ? A->Drawn.Speed : 0.f;
    return true;
}

FKerbsideBody2D AKerbsideLiveCity::AsBody(const FAgent& A) const
{
    if (A.Loose.bOn) return A.Loose.Body;
    FKerbsideBody2D Out;
    const double Yaw = FMath::DegreesToRadians(static_cast<double>(A.Drawn.Yaw));
    Out.At = FVector2D(A.Drawn.At); Out.Ahead = FVector2D(FMath::Cos(Yaw), FMath::Sin(Yaw));
    if (A.Drawn.bMoving) Out.Velocity = Out.Ahead * A.Drawn.Speed;
    const FKerbsideCarDrive* Does = Cars.Find(A.Car);
    Out.Kg = Does ? Does->Kg : A.Kind == TEXT("bike") ? 14.0 : A.Kind == TEXT("bus") ? 12000.0 : 1500.0;
    if (const FBox* Box = BoxOf.Find(A.Model))
    {
        const FVector Half = Box->GetExtent();
        Out.HalfLong = FMath::Max(Half.X, Half.Y); Out.HalfWide = FMath::Min(Half.X, Half.Y);
        if (Out.HalfWide > 60.0) Out.HalfWide -= FKerbsideContact::Mirror;
    }
    return Out;
}

void AKerbsideLiveCity::VehiclesNear(const FVector& At, double Cm, TArray<FString>& Ids, TArray<FKerbsideBody2D>& Bodies, const FString& Not) const
{
    for (const TPair<FString, FAgent>& P : Vehicles)
    {
        const FAgent& A = P.Value;
        if (!A.bDrawn || A.Slot == INDEX_NONE || FVector::DistSquared2D(A.Drawn.At, At) > Cm * Cm || FMath::Abs(A.Drawn.At.Z - At.Z) > 260.0 || P.Key == Not) continue;
        Ids.Add(P.Key); Bodies.Add(AsBody(A));
    }
}

bool AKerbsideLiveCity::CarOf(const FString& Id, FName Model, FName Row, const FLinearColor& Paint, const FString& Plate, FTaken& Out) const
{
    const FAgent* There = Vehicles.Find(Id);
    FAgent A;
    if (!There) { A.Model = Model; A.Kind = TEXT("car"); A.Car = Row.ToString(); A.Paint = Paint; A.Plate = Plate; A.bParked = true; }
    if (!MeshesOf.Contains(There ? There->Model : Model)) return false;
    FillTaken(Id, There ? *There : A, Out);
    const float* Offset = YawOf.Find(There ? There->Model : Model); Out.Turn = (Offset ? *Offset : 90.f) + ImportYaw;
    return true;
}

#if !UE_BUILD_SHIPPING
bool AKerbsideLiveCity::ExampleOf(FName Model, const FLinearColor& Paint, FTaken& Out) const
{
    if (!MeshesOf.Contains(Model)) return false;
    FAgent A; A.Model = Model; A.Kind = TEXT("car"); A.Paint = Paint; A.bParked = true;
    for (const auto& C : Cars) if (C.Key.EndsWith(TEXT(".") + Model.ToString())) { A.Car = C.Key; break; }   // (and drives, and bends, as the first of the table with that body)
    FillTaken(TEXT("example:") + Model.ToString(), A, Out);
    const float* Offset = YawOf.Find(Model); Out.Turn = (Offset ? *Offset : 90.f) + ImportYaw;
    return true;
}
#endif

const FKerbsideCarShell* AKerbsideLiveCity::ShellOf(const FString& Id) const
{
    const FAgent* A = Vehicles.Find(Id);
    const FKerbsideCarDrive* Does = A ? Cars.Find(A->Car) : nullptr;
    return Does && Does->Shell.IsSet() ? &Does->Shell : nullptr;
}

void AKerbsideLiveCity::DressNow(const FString& Id)
{
    FAgent* A = Vehicles.Find(Id);
    UKerbsideCarMarks* Marks = UKerbsideCarMarks::In(GetWorld());
    if (!A || A->Slot == INDEX_NONE || !Marks) return;
    FCarSlot& Slot = CarSlots[A->Slot];
    const TArray<FKerbsideWheel>* Wheels = WheelsOf.Find(A->Model);
    Marks->Show(this, Id, A->Dmg, Slot.Parts, [Wheels](int32 I) { return Wheels && Wheels->IsValidIndex(I) && (*Wheels)[I].Radius > 0.f; }, Slot.Hurt);
}

void AKerbsideLiveCity::Shove(const FString& Id, const FKerbsideBody2D& After)
{
    FAgent* A = Vehicles.Find(Id);
    // (One you race is not left standing where you pushed it: the helper knocks it aside, and it drives on.)
    if (!A || UKerbsideRace::IsRacer(Id)) return;
    const double Now = GetWorld()->GetRealTimeSeconds();
    if (!A->Loose.bOn) A->Loose.ToldAt = Now;
    A->Loose.bOn = true; A->Loose.Body = After; A->Loose.Body.bPushed = A->Loose.Body.bFixed = false; A->Loose.MovedAt = Now;
}

void AKerbsideLiveCity::Put(const FString& Id, const FVector2D& At)
{
    FAgent* A = Vehicles.Find(Id);
    if (!A || !CarSlots.IsValidIndex(A->Slot) || !CarSlots[A->Slot].Root) return;
    A->Drawn.At.X = At.X; A->Drawn.At.Y = At.Y;
    if (A->Loose.bOn) A->Loose.Body.At = At;
    CarSlots[A->Slot].Root->SetWorldLocation(A->Drawn.At);
}

void AKerbsideLiveCity::Slide(const FString& Id, FAgent& A, FSeen& S, double Now, double Dt)
{
    FKerbsideBody2D& B = A.Loose.Body;
    const FVector2D Was = B.At;
    if (B.Velocity.Size() > 1.0 || FMath::Abs(B.Spin) > .02)
    {
        A.Loose.MovedAt = Now;
        TArray<FString> Ids; TArray<FKerbsideBody2D> Others; TArray<FKerbsideMet> Met;
        const FVector At(B.At, A.Drawn.At.Z);
        VehiclesNear(At, NearCarsCm, Ids, Others, Id);
        // (Yours is not pushed by what it pushed: it finds out for itself what is before it, after this.)
        for (TActorIterator<AKerbsideCar> It(GetWorld()); It; ++It) if (FVector::DistSquared2D(It->GetActorLocation(), At) < NearCarsCm * NearCarsCm) { Others.Add(It->Lies()); Others.Last().bFixed = true; }
        const double Turn = B.Spin * Dt;
        FKerbsideContact::Go(B, B.Ahead.GetRotated(FMath::RadiansToDegrees(Turn)), B.Velocity * Dt, Dt, Others, Met);
        // (What it was shoved into in turn.)
        for (const FKerbsideMet& M : Met) if (Ids.IsValidIndex(M.Other) && Others[M.Other].bPushed) Shove(Ids[M.Other], Others[M.Other]);
        // A house, a pole, a tree: up to it, and what it still had goes along it.
        FHitResult Hit; FCollisionQueryParams Params(SCENE_QUERY_STAT(KerbsideShoved), false, this);
        const FVector Up(0.0, 0.0, 95.0), Box(FMath::Max(20.0, B.HalfLong - 6.0), FMath::Max(10.0, B.HalfWide - 6.0), 38.0);
        if (!(B.At - Was).IsNearlyZero(.01) && GetWorld()->SweepSingleByObjectType(Hit, FVector(Was, At.Z) + Up, FVector(B.At, At.Z) + Up, FRotator(A.Drawn.Pitch, FMath::RadiansToDegrees(FMath::Atan2(B.Ahead.Y, B.Ahead.X)), 0.f).Quaternion(), FCollisionObjectQueryParams(ECC_WorldStatic), FCollisionShape::MakeBox(Box), Params)
            && FMath::Abs(Hit.ImpactNormal.Z) < .7 && (!Hit.bStartPenetrating || FVector2D::DotProduct(B.At - Was, FVector2D(Hit.Normal)) < 0.0))
        {
            const FVector2D N = FVector2D(Hit.Normal).GetSafeNormal();
            B.At = Was + (B.At - Was) * (Hit.bStartPenetrating ? 0.0 : FMath::Max(0.0, static_cast<double>(Hit.Time) - .02));
            B.Velocity -= N * FMath::Min(0.0, FVector2D::DotProduct(B.Velocity, N)); B.Spin *= .3;
        }
        FKerbsideContact::Slow(B, Dt);
    }
    // (The sidecar is told as it goes, and till it has it there.)
    if (Now - A.Loose.ToldAt > (Now - A.Loose.MovedAt < 2.0 ? .2 : 2.0))
    {
        A.Loose.ToldAt = Now;
        Tell(FString::Printf(TEXT("{\"act\":\"shoved\",\"id\":%s,\"lies\":[%.3f,%.3f,%.4f]}"), *Quoted(Id), B.At.X / 100.0, B.At.Y / 100.0, FMath::Atan2(-B.Ahead.X, -B.Ahead.Y)));
    }
    // (Up and down with the street as it goes, as much as that does.)
    float From = 0.f, To = 0.f; const float High = static_cast<float>(A.Drawn.At.Z) + 120.f;
    S = A.Drawn;
    if (!(B.At - FVector2D(A.Drawn.At)).IsNearlyZero(.5) && FindGround(GetWorld(), FVector(A.Drawn.At.X, A.Drawn.At.Y, High), 320.f, From) && FindGround(GetWorld(), FVector(B.At, High), 320.f, To) && FMath::Abs(To - From) < 40.f) S.At.Z += To - From;
    S.At.X = B.At.X; S.At.Y = B.At.Y; S.Yaw = static_cast<float>(FMath::RadiansToDegrees(FMath::Atan2(B.Ahead.Y, B.Ahead.X)));
    S.Speed = static_cast<float>(FVector2D::DotProduct(B.Velocity, B.Ahead)); S.bMoving = FMath::Abs(S.Speed) > 20.f;
}

FTransform AKerbsideLiveCity::BonnetOf(const FBox& Box)
{
    // (Its front is -Y.)
    const bool bLong = Box.GetSize().Y > Box.GetSize().X;
    return FTransform(bLong ? FVector(0.0, Box.Min.Y + Box.GetSize().Y * .17, Box.Max.Z * .58) : FVector(Box.Min.X + Box.GetSize().X * .17, 0.0, Box.Max.Z * .58));
}

TArray<TPair<FString, FVector>> AKerbsideLiveCity::PeopleNear(const FVector& From, float WithinCm) const
{
    TArray<TPair<FString, FVector>> Out;
    for (const TPair<FString, FAgent>& P : People)
        if (P.Value.bDrawn && FVector::DistSquared2D(P.Value.Drawn.At, From) < WithinCm * WithinCm)
            Out.Emplace(P.Key, FVector(P.Value.Drawn.At.X, P.Value.Drawn.At.Y, P.Value.bGround ? P.Value.GroundZ : From.Z - 87.5));
    return Out;
}

bool AKerbsideLiveCity::CanStepAside(const FString& Person) const
{
    static const TSet<FName> Free = { NAME_None, TEXT("Talk"), TEXT("Call"), TEXT("FoldArms"), TEXT("LeanWall"), TEXT("Browse"), TEXT("Interact"), TEXT("Point") };
    const FAgent* A = People.Find(Person);
    return A && A->bDrawn && !A->bDown && A->Lift < 1.f && Free.Contains(A->Act);
}

AActor* AKerbsideLiveCity::BodyOf(const FString& Person) const
{
    const FAgent* A = People.Find(Person);
    return A && A->bDrawn && NpcPool.IsValidIndex(A->Slot) ? NpcPool[A->Slot].Get() : nullptr;
}

FString AKerbsideLiveCity::PersonIn(const AActor* Body) const
{
    if (Body) for (const TPair<FString, FAgent>& P : People) if (NpcPool.IsValidIndex(P.Value.Slot) && NpcPool[P.Value.Slot] == Body) return P.Key;
    return FString();
}

bool AKerbsideLiveCity::PoliceNear(const FVector& From, float WithinCm, FVector& Out) const
{
    double Near = FMath::Square(static_cast<double>(WithinCm)); bool bFound = false;
    const auto Look = [&](const FAgent& A) { if (const double D = FVector::DistSquared2D(A.Drawn.At, From); A.bDrawn && D < Near) { Near = D; bFound = true; Out = FVector(A.Drawn.At.X, A.Drawn.At.Y, A.bGround ? A.GroundZ : From.Z - 87.5); } };
    for (const TPair<FString, FAgent>& P : People) if (P.Key.StartsWith(TEXT("officer:"))) Look(P.Value);
    if (!bFound) for (const TPair<FString, FAgent>& V : Vehicles) if (V.Value.Model == FName(TEXT("patrol")) || V.Key.StartsWith(TEXT("patrol:"))) Look(V.Value);
    return bFound;
}

bool AKerbsideLiveCity::NearestVehicle(const FVector& From, float WithinCm, FTaken& Out) const
{
    const FString* Best = nullptr;
    double Near = WithinCm;
    for (const TPair<FString, FAgent>& P : Vehicles)
    {
        const FAgent& A = P.Value;
        const FBox* Box = BoxOf.Find(A.Model);
        // A parked car, or a bus stood at its stop or a taxi at the lights; nobody else's car is got
        // into in the traffic.
        const bool bTaxi = !A.bParked && A.Kind == TEXT("taxi"), bBus = bTaxi || A.Kind == TEXT("bus");
        if (!A.bDrawn || !Box || !Box->IsValid || (!bBus && !A.bParked) || (bBus && A.Drawn.bMoving && A.Drawn.Speed > 40.f) || A.Kind == TEXT("bike") || A.Kind == TEXT("bicycle")) continue;
        const float* Offset = YawOf.Find(A.Model);
        const FQuat Turn = FRotator(0.f, A.Drawn.Yaw + (Offset ? *Offset : 90.f) + ImportYaw, 0.f).Quaternion();
        const FVector Local = Turn.UnrotateVector(From - A.Drawn.At);
        const double D = FMath::Sqrt(FBox2D(FVector2D(Box->Min), FVector2D(Box->Max)).ComputeSquaredDistanceToPoint(FVector2D(Local)));
        if (D >= Near || FMath::Abs(From.Z - 88.0 - A.Drawn.At.Z) > 200.0) continue;
        Near = D; Best = &P.Key;
        FillTaken(P.Key, A, Out);
        Out.bBus = bBus; Out.bTaxi = bTaxi; Out.At = A.Drawn.At; Out.Yaw = A.Drawn.Yaw; Out.Turn = (Offset ? *Offset : 90.f) + ImportYaw;
    }
    return Best != nullptr;
}

bool AKerbsideLiveCity::NearestBike(const FVector& From, float WithinCm, FTaken& Out, const FString& Only) const
{
    double Near = WithinCm; bool bFound = false;
    for (const TPair<FString, FAgent>& P : Vehicles)
    {
        const FAgent& A = P.Value;
        if (!A.bDrawn || !A.bParked || !(P.Key.StartsWith(TEXT("bike:")) || A.Model == FName(TEXT("bike")) || A.Kind == TEXT("bike") || A.Kind == TEXT("bicycle")) || (!Only.IsEmpty() && P.Key != Only)) continue;
        const double D = FVector::Dist2D(From, A.Drawn.At);
        if (D >= Near || FMath::Abs(From.Z - 88.0 - A.Drawn.At.Z) > 200.0) continue;
        Near = D; bFound = true;
        const float* Offset = YawOf.Find(A.Model);
        FillTaken(P.Key, A, Out);
        Out.At = A.Drawn.At; Out.Yaw = A.Drawn.Yaw; Out.Turn = (Offset ? *Offset : 90.f) + ImportYaw;
    }
    return bFound;
}

void AKerbsideLiveCity::Take(const FString& Id)
{
    Taken.Add(Id);
    if (FAgent* A = Vehicles.Find(Id)) { FreeCar(A->Slot); Vehicles.Remove(Id); }
}

void AKerbsideLiveCity::EndPlay(const EEndPlayReason::Type Reason)
{
    bEnded = true;
    if (Pending.IsValid())
    {
        Pending->OnProcessRequestComplete().Unbind();
        Pending->CancelRequest();
        Pending.Reset();
    }
    if (bLaunched && Sidecar.IsValid())
    {
        FPlatformProcess::TerminateProc(Sidecar, true);
        FPlatformProcess::CloseProc(Sidecar);
    }
    if (IsValid(Play)) Play->Destroy();
    Play = nullptr;
    for (AKerbsideLiveNpc* Npc : NpcPool) if (IsValid(Npc)) Npc->Destroy();
    NpcPool.Reset();
    NpcPhone.Reset();
    NpcPistol.Reset();
    Super::EndPlay(Reason);
}

void AKerbsideLiveCity::LoadAssets()
{
    MeshesOf.Reset(); WheelsOf.Reset(); PlatesOf.Reset(); YawOf.Reset(); BoxOf.Reset(); ModelOfKind.Reset(); LoadedMeshes.Reset();
    for (const FKerbsideLiveModel& M : Models)
    {
        TArray<TObjectPtr<UStaticMesh>>& Parts = MeshesOf.FindOrAdd(M.Model);
        FBox& Box = BoxOf.Add(M.Model, FBox(ForceInit));
        for (const FSoftObjectPath& Path : M.Meshes)
            if (UStaticMesh* Mesh = Cast<UStaticMesh>(Path.TryLoad())) 
            {
                Parts.Add(Mesh); LoadedMeshes.Add(Mesh); Box += Mesh->GetBoundingBox();
                const FKerbsideWheel* Wheel = M.Wheels.FindByPredicate([Mesh](const FKerbsideWheel& W) { return W.Part == Mesh->GetFName(); });
                WheelsOf.FindOrAdd(M.Model).Add(Wheel ? *Wheel : FKerbsideWheel());
            }
        PlatesOf.Add(M.Model, M.Plates);
        YawOf.Add(M.Model, M.YawOffset);
        for (const FName& Kind : M.Kinds) if (!ModelOfKind.Contains(Kind)) ModelOfKind.Add(Kind, M.Model);
    }
    for (const FKerbsideLiveKindModel& K : KindModels) ModelOfKind.Add(K.Kind, K.Model);
    // The people: this actor's own list, else the player roster (only meshes: a MetaHuman's
    // Blueprint cannot be worn by a pooled character).
    TArray<FString> Paths;
    for (const FSoftObjectPath& P : PeopleMeshes) Paths.Add(P.ToString());
    if (Paths.Num() == 0 && GConfig) GConfig->GetArray(WalkerSection, TEXT("Roster"), Paths, GGameIni);
    Wearable.Reset(); WearableF.Reset(); WearableM.Reset();
    WearClips.Reset(); WearHeight.Reset(); WearSole.Reset(); Uniforms.Reset();
    LooksOf.Reset(); WaysOf.Reset();
    const auto Worn = [this](USkeletalMesh* Mesh)
    {
        const int32 I = Wearable.Add(Mesh);
        WearClips.Add(FKerbsideGaitClips::Beside(Mesh));
        const float Tall = Mesh->GetImportedBounds().BoxExtent.Z * 2.f;
        WearHeight.Add(Tall > 50.f && Tall < 260.f ? Tall : RosterHeightCm);
        WearSole.Add(AKerbsideWalker::SoleCm(Mesh));
        return I;
    };
    for (const FString& P : Paths)
    {
        // Someone with outfits of their own is one person however many they have: one place in the
        // roster, whose first outfit it is; the rest are found by it (LooksOf).
        TArray<int32> Looks;
        for (const FKerbsidePersonLook& L : PeopleLooks)
            if (P.Contains(FString::Printf(TEXT("/%s/"), *L.Person)))
                if (USkeletalMesh* Mesh = Cast<USkeletalMesh>(L.Mesh.TryLoad()))
                {
                    const int32 At = Worn(Mesh);
                    // (Clips made for another skeleton would leave a T in the street.)
                    if (!WearClips[At].IsValid()) { UE_LOG(LogTemp, Warning, TEXT("Kerbside live city: %s has no clips and is not worn"), *Mesh->GetName()); Wearable.Pop(); WearClips.Pop(); WearHeight.Pop(); WearSole.Pop(); continue; }
                    WaysOf.Add(At, L.Ways);
                    Looks.Add(At);
                }
        int32 I = Looks.Num() ? Looks[0] : INDEX_NONE;
        if (I == INDEX_NONE)
        {
            USkeletalMesh* Mesh = Cast<USkeletalMesh>(FSoftObjectPath(P).TryLoad());
            if (!Mesh) continue;
            I = Worn(Mesh);
        }
        else LooksOf.Add(I, Looks);
        const FString Lower = P.ToLower();
        // A uniform (build_crowd_outfits.mjs UNIFORMS: male_police_01): for those on that duty alone.
        FString Duty;
        for (const TCHAR* Name : { TEXT("police"), TEXT("paramedic"), TEXT("judge") }) if (Lower.Contains(FString::Printf(TEXT("male_%s_"), Name))) Duty = Name;
        if (!Duty.IsEmpty()) Uniforms.Add(FName(*(Duty + (Lower.Contains(TEXT("/female_")) ? TEXT(":f") : TEXT(":m")))), I);
        else if (P.Contains(TEXT("Quinn")) || Lower.Contains(TEXT("/female_"))) WearableF.Add(I);
        else if (P.Contains(TEXT("Manny")) || Lower.Contains(TEXT("/male_"))) WearableM.Add(I);
    }
    FString Anim = PeopleAnimation.ToString();
    if (Anim.IsEmpty() && GConfig) GConfig->GetString(WalkerSection, TEXT("Animation"), Anim, GGameIni);
    AnimClass = Anim.IsEmpty() ? nullptr : FSoftClassPath(Anim).TryLoadClass<UAnimInstance>();
    UE_LOG(LogTemp, Log, TEXT("Kerbside live city: %d vehicle models, %d roster meshes (%d of %d outfits worn), animation %s, sidecar %s"),
           MeshesOf.Num(), Wearable.Num(), WaysOf.Num(), PeopleLooks.Num(), AnimClass ? *AnimClass->GetName() : TEXT("none"), *SidecarUrl);
}

void AKerbsideLiveCity::Tick(float DeltaSeconds)
{
    Super::Tick(DeltaSeconds);
    const double Now = GetWorld()->GetRealTimeSeconds();
    Poll(Now);
    SendPlayer(Now);
    Draw(Now);
    if (UKerbsideCarMarks* Marks = UKerbsideCarMarks::In(GetWorld())) Marks->Grow();
    // (Once somebody looks: what a damaged car is drawn with.)
    if (!bMarksReady)
        if (const APlayerController* PC = GetWorld()->GetFirstPlayerController(); PC && PC->PlayerCameraManager && PC->GetPawn())
            if (UKerbsideCarMarks* Marks = UKerbsideCarMarks::In(GetWorld())) { bMarksReady = true; Marks->Ready(LoadedMeshes); }
}

// ---- talking to the sidecar ------------------------------------------------------------------

void AKerbsideLiveCity::Poll(double Now)
{
    if (Pending.IsValid() || bReading || Now < RetryAt || Now - LastPoll < PollSeconds) return;
    LastPoll = Now;
    TSharedRef<IHttpRequest, ESPMode::ThreadSafe> Request = FHttpModule::Get().CreateRequest();
    Request->SetURL(SidecarUrl + TEXT("/live?frame=ue"));
    Request->SetVerb(TEXT("GET"));
    Request->SetTimeout(2.f);
    Request->OnProcessRequestComplete().BindUObject(this, &AKerbsideLiveCity::OnLive);
    Pending = Request;
    Request->ProcessRequest();
}

void AKerbsideLiveCity::OnLive(FHttpRequestPtr Request, FHttpResponsePtr Response, bool bOk)
{
    Pending.Reset();
    const UWorld* World = GetWorld();
    if (!World) return;
    const double Now = World->GetRealTimeSeconds();
    if (!bOk || !Response.IsValid())
    {
        // Nothing listening: start it (once), and ask again more slowly meanwhile.
        bConnected = false; Failures += 1;
        // (And again if it has since stopped, a few times at most: a city that lost its sidecar
        // stood empty for the rest of the game.)
        // (The packed game's own: sooner and oftener, each time on another port. It may have lost its port to another program.)
        const bool bPacked = !PackedHelper.IsEmpty();
        if (bLaunchSidecar && Launches < (bPacked ? 6 : 3) && (!bLaunched || (Failures > (bPacked ? 1 : 4) && !FPlatformProcess::IsProcRunning(Sidecar)))) { Failures = 0; LaunchSidecar(); }
        RetryAt = Now + FMath::Min(5.0, .5 * Failures);
        return;
    }
    if (Response->GetResponseCode() != 200)
    {
        // 503 while the sidecar loads its district.
        bConnected = true; bWarming = true;
        RetryAt = Now + .5;
        return;
    }
    bConnected = true; Failures = 0;
    // Read off the game thread (a busy street is a couple of hundred kilobytes ten times a second);
    // the next is not asked for until this one is in.
    bReading = true;
    TWeakObjectPtr<AKerbsideLiveCity> Self(this);
    Async(EAsyncExecution::ThreadPool, [Self, Response]()
    {
        TSharedPtr<FJsonObject> Root;
        const TSharedRef<TJsonReader<>> Reader = TJsonReaderFactory<>::Create(Response->GetContentAsString());
        const bool bRead = FJsonSerializer::Deserialize(Reader, Root) && Root.IsValid();
        AsyncTask(ENamedThreads::GameThread, [Self, Root = MoveTemp(Root), bRead]()
        {
            AKerbsideLiveCity* City = Self.Get();
            // (Read while the game was being left, it came to a city already put away, and the game
            // stopped with an error on its way out.)
            if (!City || City->bEnded || !City->GetWorld()) return;
            City->bReading = false;
            if (!bRead) return;
            const double At = City->GetWorld()->GetRealTimeSeconds();
            // The same moment told again (asked before the city's next step) is nothing new: taken for
            // a new one, everybody stopped for it, and the street went by in little pulses.
            const double T = Num(Root, TEXT("t")) / 1000.0;
            if (T == City->LastT) return;
            // Drawn against the sidecar's own clock, not when each answer happened to come: the clock's
            // difference from ours follows the quickest answers.
            const double Difference = At - T;
            if (City->LastT <= 0.0 || FMath::Abs(Difference - City->ClockOffset) > 1.0 || T < City->LastT) City->ClockOffset = Difference;
            else City->ClockOffset = FMath::Lerp(City->ClockOffset, Difference, Difference < City->ClockOffset ? .3 : .02);
            if (City->LastT > 0.0 && T > City->LastT) City->Interval = FMath::Clamp(FMath::Lerp(City->Interval, T - City->LastT, .2), .05, .5);
            City->LastT = T;
            City->Apply(Root, At);
        });
    });
}

void AKerbsideLiveCity::SendPlayer(double Now)
{
    if (!bConnected || Now - LastPlayer < PlayerSeconds) return;
    const APlayerController* PC = GetWorld()->GetFirstPlayerController();
    const APawn* Pawn = PC ? PC->GetPawn() : nullptr;
    if (!Pawn) return;
    LastPlayer = Now;
    FVector At = Pawn->GetActorLocation(), V = Pawn->GetVelocity();
    float Yaw = Pawn->GetActorRotation().Yaw;
    // (At a kitchen's counter you are still in the room you went to work from.)
    if (const UKerbsideKitchen* Kitchen = UKerbsideKitchen::In(GetWorld()); Kitchen && Kitchen->RoomPlace(At, Yaw)) V = FVector::ZeroVector;
    // (Which way you look, not which way you stand: nobody is gone from the street before your eyes. sim.mjs watched.)
    const float Look = PC->PlayerCameraManager ? PC->PlayerCameraManager->GetCameraRotation().Yaw : Yaw;
    const bool bDriving = !Pawn->IsA<ACharacter>();
    const UKerbsideAble* Able = UKerbsideAble::In(GetWorld());
    Post(FString::Printf(TEXT("{\"op\":\"player\",\"ue\":{\"x\":%.1f,\"y\":%.1f,\"z\":%.1f,\"yaw\":%.2f,\"look\":%.2f,\"speed\":%.1f,\"vx\":%.1f,\"vy\":%.1f%s},\"driving\":%s}"),
                         At.X, At.Y, At.Z, Yaw, Look, V.Size2D(), V.X, V.Y, Able ? *Able->Telling(Pawn) : TEXT(""), bDriving ? TEXT("true") : TEXT("false")), FString());
}

void AKerbsideLiveCity::SendCommand(const FString& Command, const FString& ArgsJson)
{
    if (!PlainName(Command)) { OnCommandDone.Broadcast(Command, false, TEXT("{\"error\":\"not a command\"}")); return; }
    // Only a JSON object goes as the arguments.
    TSharedPtr<FJsonObject> Args;
    const TSharedRef<TJsonReader<>> Reader = TJsonReaderFactory<>::Create(ArgsJson.IsEmpty() ? FString(TEXT("{}")) : ArgsJson);
    const bool bArgs = FJsonSerializer::Deserialize(Reader, Args) && Args.IsValid();
    Post(FString::Printf(TEXT("{\"command\":%s,\"args\":%s}"), *Quoted(Command), bArgs ? *ArgsJson : TEXT("{}")), Command);
}

void AKerbsideLiveCity::Buy(const FString& ShopId, const FString& Item, int32 Quantity)
{
    SendCommand(TEXT("buy"), FString::Printf(TEXT("{\"item\":%s,\"qty\":%d,\"place\":{\"id\":%s}}"), *Quoted(Item), FMath::Max(1, Quantity), *Quoted(ShopId)));
}

void AKerbsideLiveCity::Post(const FString& Body, const FString& Command)
{
    TSharedRef<IHttpRequest, ESPMode::ThreadSafe> Request = FHttpModule::Get().CreateRequest();
    Request->SetURL(SidecarUrl + TEXT("/command"));
    Request->SetVerb(TEXT("POST"));
    Request->SetHeader(TEXT("Content-Type"), TEXT("application/json"));
    Request->SetContentAsString(Body);
    Request->SetTimeout(5.f);
    // (What you did to somebody: how it went is asked for as soon as the city has it, not at the next tenth of a second.)
    if (Command.IsEmpty() && Body.StartsWith(TEXT("{\"act\"")))
    {
        TWeakObjectPtr<AKerbsideLiveCity> Self(this);
        Request->OnProcessRequestComplete().BindLambda([Self](FHttpRequestPtr, FHttpResponsePtr, bool) { if (Self.IsValid()) Self->LastPoll = -10.0; });
    }
    if (!Command.IsEmpty())
    {
        TWeakObjectPtr<AKerbsideLiveCity> Self(this);
        Request->OnProcessRequestComplete().BindLambda([Self, Command](FHttpRequestPtr, FHttpResponsePtr Response, bool bOk)
        {
            if (!Self.IsValid()) return;
            const FString Text = bOk && Response.IsValid() ? Response->GetContentAsString() : FString(TEXT("{\"error\":\"the live city did not answer\"}"));
            TSharedPtr<FJsonObject> Root;
            const TSharedRef<TJsonReader<>> Reader = TJsonReaderFactory<>::Create(Text);
            const bool bParsed = FJsonSerializer::Deserialize(Reader, Root) && Root.IsValid();
            const TSharedPtr<FJsonObject> Result = bParsed ? Obj(Root, TEXT("result")) : nullptr;
            const bool bDone = bParsed && Flag(Root, TEXT("ok")) && (!Result.IsValid() || Flag(Result, TEXT("ok")));
            Self->OnCommandDone.Broadcast(Command, bDone, Text);
        });
    }
    Request->ProcessRequest();
}

FString AKerbsideLiveCity::FindRepo() const
{
    const FString Script = TEXT("server/live/serve.mjs");
    TArray<FString> Candidates;
    if (!RepoPath.IsEmpty()) Candidates.Add(RepoPath);
    const FString Env = FPlatformMisc::GetEnvironmentVariable(TEXT("KERBSIDE_REPO"));
    if (!Env.IsEmpty()) Candidates.Add(Env);
    Candidates.Add(FPaths::ConvertRelativePathToFull(FPaths::Combine(FPaths::ProjectDir(), TEXT("../.."))));
    for (FString Dir : Candidates)
    {
        FPaths::NormalizeDirectoryName(Dir);
        if (FPaths::FileExists(FPaths::Combine(Dir, Script))) return Dir;
    }
    return FString();
}

FString AKerbsideLiveCity::FindNode() const
{
    TArray<FString> Candidates;
    if (!NodePath.IsEmpty()) Candidates.Add(NodePath);
    Candidates.Append({ TEXT("/opt/homebrew/bin/node"), TEXT("/usr/local/bin/node"), TEXT("/usr/bin/node") });
    for (const FString& Path : Candidates) if (FPaths::FileExists(Path)) return Path;
    return FString();
}

FString AKerbsideLiveCity::FindPackedHelper()
{
    TArray<FString> Candidates;
#if !UE_BUILD_SHIPPING
    // (To try a helper made by tools/unreal/bundle_helper.mjs before anything is packed: -KerbsideHelper="<its folder>".)
    FString Asked;
    if (FParse::Value(FCommandLine::Get(), TEXT("KerbsideHelper="), Asked) && !Asked.IsEmpty()) Candidates.Add(Asked);
#endif
    if (FPlatformProperties::RequiresCookedData())
    {
        Candidates.Add(FPaths::Combine(FPaths::ProjectDir(), TEXT("KerbsideHelper")));
        Candidates.Add(FPaths::Combine(FPaths::ProjectContentDir(), TEXT("KerbsideHelper")));
    }
    // (Loose files beside the paks: asked of the disk itself.)
    IPlatformFile& Disk = IPlatformFile::GetPlatformPhysical();
    for (const FString& One : Candidates)
    {
        FString Dir = FPaths::ConvertRelativePathToFull(One);
        FPaths::NormalizeDirectoryName(Dir);
        if (Disk.FileExists(*FPaths::Combine(Dir, TEXT("bin/node"))) && Disk.FileExists(*FPaths::Combine(Dir, TEXT("server/live/packed.mjs")))) return Dir;
    }
    if (FPlatformProperties::RequiresCookedData()) UE_LOG(LogTemp, Warning, TEXT("Kerbside live city: no KerbsideHelper in this game (tools/unreal/bundle_helper.mjs)"));
    return FString();
}

int32 AKerbsideLiveCity::FreePort()
{
    // The system names one nobody has: bound for a moment, let go of, and given to the helper.
    int32 Port = 0;
    if (ISocketSubsystem* Sockets = ISocketSubsystem::Get(PLATFORM_SOCKETSUBSYSTEM))
    {
        bool bValid = false;
        const TSharedRef<FInternetAddr> Here = Sockets->CreateInternetAddr();
        Here->SetIp(TEXT("127.0.0.1"), bValid);
        Here->SetPort(0);
        if (FSocket* Try = bValid ? Sockets->CreateSocket(NAME_Stream, TEXT("KerbsidePort"), Here->GetProtocolType()) : nullptr)
        {
            if (Try->Bind(*Here)) Port = Try->GetPortNo();
            Try->Close();
            Sockets->DestroySocket(Try);
        }
    }
    return Port > 0 ? Port : FMath::RandRange(20000, 48000);
}

bool AKerbsideLiveCity::LaunchPacked()
{
    if (Sidecar.IsValid()) FPlatformProcess::CloseProc(Sidecar);
    const FString Node = FPaths::Combine(PackedHelper, TEXT("bin/node"));
    const int32 Port = FreePort();
    SidecarUrl = FString::Printf(TEXT("http://127.0.0.1:%d"), Port);
    // (What it keeps is in the player's own folder, never in the app, and it goes with the game: packed.mjs. Its Node would
    // read Homebrew's settings for OpenSSL on a Mac that has them: none are read. Homebrew's list of trusted certificates is
    // not there either on anybody else's Mac, and without one no page opens (the homes' seats, 31 December 2026): Node's own.)
    const FString Params = FString::Printf(TEXT("--openssl-config=/dev/null --use-bundled-ca --max-old-space-size=1024 \"%s\" %d --parent %u%s"),
        *FPaths::Combine(PackedHelper, TEXT("server/live/packed.mjs")), Port, FPlatformProcess::GetCurrentProcessId(),
        LiveArea.IsEmpty() ? TEXT("") : *(TEXT(" --area ") + LiveArea));
    Sidecar = FPlatformProcess::CreateProc(*Node, *Params, true, true, true, nullptr, -1, *PackedHelper, nullptr);
    UE_LOG(LogTemp, Log, TEXT("Kerbside live city: the game's own helper on port %d (%s)"), Port, Sidecar.IsValid() ? TEXT("running") : TEXT("failed"));
    return Sidecar.IsValid();
}

bool AKerbsideLiveCity::LaunchSidecar()
{
    bLaunched = true; ++Launches;
    if (!PackedHelper.IsEmpty()) return LaunchPacked();
    const FString Repo = FindRepo(), Node = FindNode();
    if (Repo.IsEmpty() || Node.IsEmpty())
    {
        UE_LOG(LogTemp, Warning, TEXT("Kerbside live city: nothing at %s, and no %s to start it (set RepoPath / NodePath, or run node server/live/serve.mjs)"),
               *SidecarUrl, Repo.IsEmpty() ? TEXT("repository") : TEXT("node"));
        return false;
    }
    // (Its port from the URL's; a heap held near its working size, beside Unreal on a 16 GB Mac.)
    FString Port = TEXT("8791");
    int32 Colon = INDEX_NONE;
    if (SidecarUrl.FindLastChar(TEXT(':'), Colon)) { const FString Tail = SidecarUrl.Mid(Colon + 1); if (Tail.IsNumeric()) Port = Tail; }
    const FString Params = FString::Printf(TEXT("--max-old-space-size=1024 \"%s\" %s --parent %u%s"),
        *FPaths::Combine(Repo, TEXT("server/live/serve.mjs")), *Port, FPlatformProcess::GetCurrentProcessId(),
        LiveArea.IsEmpty() ? TEXT("") : *(TEXT(" --area ") + LiveArea));
    Sidecar = FPlatformProcess::CreateProc(*Node, *Params, true, true, true, nullptr, -1, *Repo, nullptr);   // (below the game: -1)
    UE_LOG(LogTemp, Log, TEXT("Kerbside live city: started %s %s (%s)"), *Node, *Params, Sidecar.IsValid() ? TEXT("running") : TEXT("failed"));
    return Sidecar.IsValid();
}

// ---- the snapshot ------------------------------------------------------------------------------

void AKerbsideLiveCity::ReadEconomy(const TSharedPtr<FJsonObject>& Root)
{
    const TSharedPtr<FJsonObject> Clock = Obj(Root, TEXT("clock"));
    if (Clock.IsValid())
    {
        ClockLabel = Str(Clock, TEXT("label"));
        GameHour = static_cast<float>(Num(Clock, TEXT("hour"), GameHour));
        GameDay = static_cast<int32>(Num(Clock, TEXT("day"), GameDay));
        bNight = Flag(Clock, TEXT("night"));
        FKerbsideGameClock::SetShift(Num(Clock, TEXT("shift_s")));
    }
    const TSharedPtr<FJsonObject> Economy = Obj(Root, TEXT("economy"));
    if (const FString Sign = Str(Economy, TEXT("sign")); !Sign.IsEmpty()) MoneySign = Sign;
    const TSharedPtr<FJsonObject> Wallet = Obj(Economy, TEXT("wallet"));
    if (Wallet.IsValid())
    {
        bJoined = Flag(Wallet, TEXT("joined"));
        WalletCents = static_cast<int64>(Num(Wallet, TEXT("balance")));
        CashCents = static_cast<int64>(Num(Wallet, TEXT("cash")));
        // What has come in, shown for a moment (the owner, 1 January 2027). Card to cash and back is not earning, nor is the first count of all.
        const int64 Sum = WalletCents + CashCents;
        const double Now = GetWorld()->GetRealTimeSeconds();
        if (bJoined && bCounted && Sum > CountedCents) { EarnedCents = Sum - CountedCents + (Now - EarnedAt < EarnedS ? EarnedCents : 0); EarnedAt = Now; }
        bCounted = bJoined; CountedCents = Sum;
        OwedCents = static_cast<int64>(Num(Wallet, TEXT("owed")));
        Job = Str(Wallet, TEXT("job"));
    }
    NearbyShops.Reset();
    for (const TSharedPtr<FJsonValue>& V : *Arr(Economy, TEXT("shops")))
    {
        const TSharedPtr<FJsonObject> S = V.IsValid() && V->Type == EJson::Object ? V->AsObject() : nullptr;
        if (!S.IsValid()) continue;
        FKerbsideLiveShop Shop;
        Shop.Id = Str(S, TEXT("id")); Shop.Name = Str(S, TEXT("name"));
        // (The shops are in the page's metres: x east, z south.)
        Shop.Location = FVector(Num(S, TEXT("x")) * 100.0, Num(S, TEXT("z")) * 100.0, 0.0);
        Shop.DistanceCm = static_cast<float>(Num(S, TEXT("d")) * 100.0);
        for (const TSharedPtr<FJsonValue>& I : *Arr(S, TEXT("items"))) if (I.IsValid() && I->Type == EJson::String) Shop.Items.Add(I->AsString());
        NearbyShops.Add(MoveTemp(Shop));
    }
}

FString AKerbsideLiveCity::WalletText() const
{
    return bJoined ? MoneyText(WalletCents, CashCents, MoneySign) : FString(TEXT("--"));
}

FString AKerbsideLiveCity::EarnedText(float& OutAlpha) const
{
    const double For = GetWorld()->GetRealTimeSeconds() - EarnedAt;
    OutAlpha = FMath::Clamp(static_cast<float>((EarnedS + .6 - For) / .6), 0.f, 1.f);
    if (OutAlpha <= 0.f || EarnedCents <= 0) return FString();
    FString Whole = FString::Printf(TEXT("%lld"), EarnedCents / 100);
    for (int32 I = Whole.Len() - 3; I > 0; I -= 3) Whole.InsertAt(I, TEXT(","));
    return FString::Printf(TEXT("+ %s%s"), *MoneySign, *Whole) + (EarnedCents % 100 ? FString::Printf(TEXT(".%02lld"), EarnedCents % 100) : FString());
}

FString AKerbsideLiveCity::MoneyText(int64 Card, int64 Cash, const FString& Sign)
{
    // (As the captions write it: core.mjs makeCurrency.)
    const auto Of = [&Sign](int64 C)
    {
        FString Whole = FString::Printf(TEXT("%lld"), FMath::Abs(C) / 100);
        for (int32 I = Whole.Len() - 3; I > 0; I -= 3) Whole.InsertAt(I, TEXT(","));
        return FString::Printf(TEXT("%s%s%s.%02lld"), C < 0 ? TEXT("-") : TEXT(""), *Sign, *Whole, FMath::Abs(C) % 100);
    };
    return FString::Printf(TEXT("Bank %s   Cash %s"), *Of(Card), *Of(Cash));
}

bool AKerbsideLiveCity::IsGround(const AActor* Actor)
{
    return Actor && Actor->ActorHasTag(GroundTag);
}

bool AKerbsideLiveCity::FindGround(const UWorld* World, const FVector& Top, float Down, float& OutZ, bool* bBare)
{
    if (!World) return false;
    FCollisionQueryParams Params(SCENE_QUERY_STAT(KerbsideLiveGround), false);
    FVector From = Top;
    const FVector To(Top.X, Top.Y, Top.Z - Down);
    // What is not ground is looked through: people stood on cars' roofs, on awnings and in the
    // crowns of trees where the first thing under the sky was one.
    for (int32 Tries = 0; Tries < 12 && From.Z > To.Z; ++Tries)
    {
        FHitResult Hit;
        if (!World->LineTraceSingleByChannel(Hit, From, To, ECC_Visibility, Params)) return false;
        if (IsGround(Hit.GetActor())) { OutZ = static_cast<float>(Hit.ImpactPoint.Z); if (bBare) *bBare = Hit.GetActor()->ActorHasTag(TerrainTag); return true; }
        if (const AActor* Other = Hit.GetActor(); Other && Other->IsA<APawn>()) Params.AddIgnoredActor(Other);
        From.Z = FMath::Min(From.Z, Hit.ImpactPoint.Z) - 1.0;
    }
    return false;
}

float AKerbsideLiveCity::OnWheels(float Was, float Want, float Rise, float Went, float Dt, float Rate)
{
    // (The street's own rise is not smoothed: at 30 m/s up a hill of one in six that was 36 cm in the road.)
    return FMath::Clamp(FMath::FInterpTo(Was + FMath::Clamp(Rise, -.5f, .5f) * Went, Want, Dt, Rate), Want - SinkCm, Want + 25.f);
}

bool AKerbsideLiveCity::FindRoomFloor(const UWorld* World, const FVector2D& At, const float* Street, float Level, float& OutZ)
{
    if (!World) return false;
    const float Least = FMath::Min(Street ? *Street - FloorUnderCm : Level, Level) - SameStoreyCm, Most = FMath::Max(Street ? *Street + FloorOverCm : Level, Level) + SameStoreyCm;
    FCollisionQueryParams Params(SCENE_QUERY_STAT(KerbsideRoomFloor), false);
    bool bFound = false;
    float Best = 0.f;
    FVector From(At, Most + 1.f);
    for (int32 Tries = 0; Tries < 10 && From.Z > Least; ++Tries)
    {
        FHitResult Hit;
        if (!World->LineTraceSingleByChannel(Hit, From, FVector(At, Least), ECC_Visibility, Params)) break;
        const float Z = static_cast<float>(Hit.ImpactPoint.Z);
        if (Hit.GetActor() && Hit.GetActor()->ActorHasTag(RoomTag) && Hit.ImpactNormal.Z > .7f)
        {
            if (FMath::Abs(Z - Level) < SameStoreyCm) { OutZ = Z; return true; }
            if (Street && Z >= *Street - FloorUnderCm && Z <= *Street + FloorOverCm) { Best = Z; bFound = true; }
        }
        if (const AActor* Other = Hit.GetActor(); Other && Other->IsA<APawn>()) Params.AddIgnoredActor(Other);
        From.Z = FMath::Min(From.Z, Hit.ImpactPoint.Z) - 1.0;
    }
    if (bFound) OutZ = Best;
    return bFound;
}

void AKerbsideLiveCity::GroundUnder(FAgent& Agent, const FVector& At, float Yaw, const FBox* Car, bool bNear, double Now)
{
    const FVector2D Here(At.X, At.Y);
    const float Retrace = Car ? RetraceCarCm : bNear ? RetraceNearCm : RetraceFarCm;
    const bool bIndoors = !Car && bNear;   // (may be: somebody near enough for the rooms round them to be in)
    // (A car that turns on a hill lies another way at once: with the slope of its old way a corner of it was 23 cm in the street.)
    const bool bTurned = Car && FMath::Abs(FMath::FindDeltaAngleDegrees(Agent.TracedYaw, Yaw)) > 4.f;
    if (Agent.bGround && !bTurned && FVector2D::DistSquared(Here, Agent.Traced) < Retrace * Retrace && !(bIndoors && Now >= Agent.FloorAgain) && Now < Agent.GroundAgain) return;
    if (Now < Agent.TraceAgain) return;
    Agent.TracedYaw = Yaw;
    // (Not all in one snapshot: each by its own moment.)
    const UWorld* World = GetWorld();
    // From a little over where they last stood (a street climbs, a deck passes over), else from high
    // over the city: only the ground counts, so nothing between is taken for it.
    auto Height = [&](const FVector2D& P, float& Z)
    {
        return (Agent.bGround && FindGround(World, FVector(P, Agent.GroundZ + 180.f), 500.f, Z, &Agent.bBare))
            || FindGround(World, FVector(P, 40000.f), 80000.f, Z, &Agent.bBare);
    };
    float Z = 0.f;
    const bool bStreet = Height(Here, Z);
    const UWorldPartitionSubsystem* Tiles = Car ? World->GetSubsystem<UWorldPartitionSubsystem>() : nullptr;
    const auto OnFarStreet = [&](const FVector2D& P, bool bBare)
    {
        if (!bBare || !Tiles) return 0.f;
        FWorldPartitionStreamingQuerySource There(FVector(P, 0.0));
        There.Radius = 100.f; There.bUseGridLoadingRange = false;
        return Tiles->IsStreamingCompleted(EWorldPartitionRuntimeCellState::Activated, { There }, false) ? 0.f : StreetOverBareCm;
    };
    if (bStreet && Car) Z += OnFarStreet(Here, Agent.bBare);
    // (On the terrain, which lies under every street and may be in before it: soon again, twenty times; after that it is their ground.)
    Agent.BareLooks = bStreet && Agent.bBare ? FMath::Min(Agent.BareLooks + 1, 100) : 0;
    Agent.GroundAgain = Now + (Agent.BareLooks && Agent.BareLooks < 20 ? .5 : bNear ? GroundNearS : GroundFarS) * FMath::FRandRange(.75f, 1.25f);
    if (bIndoors)
    {
        const APlayerController* PC = World->GetFirstPlayerController();
        const ACharacter* You = PC ? Cast<ACharacter>(PC->GetPawn()) : nullptr;
        const float Level = You ? static_cast<float>(You->GetActorLocation().Z) - You->GetSimpleCollisionHalfHeight() : bStreet ? Z : Agent.GroundZ;
        float Floor = 0.f;
        Agent.FloorAgain = Now + FloorEveryS;
        if (FindRoomFloor(World, Here, bStreet ? &Z : nullptr, Level, Floor))
        {
            Agent.GroundPitch = Agent.GroundRoll = 0.f;
            Agent.Traced = Here; Agent.GroundZ = Floor; Agent.bGround = true;
            return;
        }
    }
    if (!bStreet)
    {
        // No ground here yet (its tile is not in): they are not shown till there is, and it is
        // asked for again soon. (A miss used to be kept, and they stayed at the player's height.)
        Agent.TraceAgain = Now + .5;
        return;
    }
    const FVector2D Ahead(FMath::Cos(FMath::DegreesToRadians(Yaw)), FMath::Sin(FMath::DegreesToRadians(Yaw))), Right(-Ahead.Y, Ahead.X);
    Agent.GroundPitch = Agent.GroundRoll = 0.f;
    const APawn* Looks = World->GetFirstPlayerController() ? World->GetFirstPlayerController()->GetPawn() : nullptr;
    if (Car && (bNear || !Looks || FVector2D::DistSquared(Here, FVector2D(Looks->GetActorLocation())) < CarLiesCm * CarLiesCm))
    {
        // A car stands on its wheels: nose up a hill, a side up a camber.
        const FVector Size = Car->GetSize();
        const float Half = FMath::Clamp(static_cast<float>(FMath::Max(Size.X, Size.Y)) * .3f, 60.f, 400.f), Wide = FMath::Clamp(static_cast<float>(FMath::Min(Size.X, Size.Y)) * .4f, 30.f, 120.f);
        float F = Z, B = Z, R = Z, L = Z;
        const auto End = [&](const FVector2D& P, float& Out) { bool bBare = false; if (!FindGround(World, FVector(P, Z + 150.f), 400.f, Out, &bBare)) return false; Out += OnFarStreet(P, bBare); return true; };
        // (Each pair for itself: one wheel over a gap left the whole car level, half of it in the hill. Steeper than any street is a
        // wheel over a drop or a wall, not a slope.)
        const bool bF = End(Here + Ahead * Half, F), bB = End(Here - Ahead * Half, B);
        if (bF && bB)
            if (const float Pitch = FMath::RadiansToDegrees(FMath::Atan2(F - B, 2.f * Half)); FMath::Abs(Pitch) < 20.f) { Agent.GroundPitch = Pitch; Z = FMath::Max((F + B) * .5f, Z - 8.f); }
        if (bNear && FindGround(World, FVector(Here + Right * Wide, Z + 150.f), 400.f, R) && FindGround(World, FVector(Here - Right * Wide, Z + 150.f), 400.f, L))
            if (const float Roll = FMath::RadiansToDegrees(FMath::Atan2(L - R, 2.f * Wide)); FMath::Abs(Roll) < 12.f) Agent.GroundRoll = Roll;
        // (An end on a step, the other on the ground: up on the step, not in it. More than a step is a wall it stands against.)
        const float Up = Half * FMath::Tan(FMath::DegreesToRadians(Agent.GroundPitch));
        for (const float Need : { bF ? F - Up - Z : 0.f, bB ? B + Up - Z : 0.f }) if (Need > SinkCm && Need < OneStepCm) Z += Need - SinkCm;
    }
    else if (!Car && bNear)
    {
        float Toe = Z, Heel = Z;
        if (FindGround(World, FVector(Here + Ahead * ToeCm, Z + 60.f), 120.f, Toe) && Toe - Z < 35.f) Z = FMath::Max(Z, Toe);
        if (FindGround(World, FVector(Here - Ahead * ToeCm * .6f, Z + 60.f), 120.f, Heel) && Heel - Z < 35.f) Z = FMath::Max(Z, Heel);
    }
    Agent.Traced = Here;
    Agent.GroundZ = Z;
    Agent.bGround = true;
}

void AKerbsideLiveCity::AskCars(double Now)
{
    if (Cars.Num() || Now - CarsAsked < 5.0) return;
    CarsAsked = Now;
    TWeakObjectPtr<AKerbsideLiveCity> Self(this);
    // (``crash``: this tells of every blow by itself, AKerbsideCar::Met.)
    Ask(TEXT("{\"act\":\"cars\",\"crash\":1}"), [Self](const TSharedPtr<FJsonObject>& Told)
    {
        if (!Self.IsValid() || !Told.IsValid()) return;
        for (const TSharedPtr<FJsonValue>& V : *Arr(Told, TEXT("cars")))
        {
            const TSharedPtr<FJsonObject> O = V.IsValid() && V->Type == EJson::Object ? V->AsObject() : nullptr;
            if (!O.IsValid()) continue;
            FKerbsideCarDrive D;
            D.Name = Str(O, TEXT("name")); D.Mph = static_cast<int32>(Num(O, TEXT("mph"), D.Mph));
            D.TopCm = Float(O, TEXT("top"), D.TopCm / 100.f) * 100.f; D.PushCm = Float(O, TEXT("push"), D.PushCm / 100.f) * 100.f; D.PowerCm = Float(O, TEXT("power"), D.PowerCm / 1e4f) * 1e4f;
            D.BrakeCm = Float(O, TEXT("brake"), D.BrakeCm / 100.f) * 100.f; D.GripCm = Float(O, TEXT("grip"), D.GripCm / 100.f) * 100.f;
            D.Lock = Float(O, TEXT("lock"), D.Lock); D.Wheel = Float(O, TEXT("wheel"), D.Wheel); D.Kg = Float(O, TEXT("kg"), D.Kg);
            D.Back = Float(O, TEXT("back"), D.Back); D.Nose = Float(O, TEXT("nose"), D.Nose); D.HighCm = Float(O, TEXT("high"), D.HighCm / 100.f) * 100.f;
            if (const TSharedPtr<FJsonObject> Body = Obj(O, TEXT("shell")); Body.IsValid())
            {
                const auto Read = [&Body](const TCHAR* Key, std::initializer_list<double*> Into) { const TArray<TSharedPtr<FJsonValue>>& A = *Arr(Body, Key); int32 I = 0; for (double* To : Into) { if (A.IsValidIndex(I) && A[I].IsValid()) *To = A[I]->AsNumber(); ++I; } };
                FKerbsideCarShell& Is = D.Shell; Is.Kg = D.Kg; Is.Bumper = Num(Body, TEXT("bumper"), Is.Bumper); Is.Edge = Num(Body, TEXT("edge"), Is.Edge);
                Read(TEXT("dims"), { &Is.Wide, &Is.High, &Is.Long }); Read(TEXT("wheels"), { &Is.ZFront, &Is.ZRear, &Is.Tire, &Is.Skin });
                Read(TEXT("front"), { &Is.Front[0], &Is.Front[1] }); Read(TEXT("rear"), { &Is.Rear[0], &Is.Rear[1] }); Read(TEXT("side"), { &Is.Side[0], &Is.Side[1] });
            }
            Self->Cars.Add(Str(O, TEXT("id")), D);
        }
    });
}

void AKerbsideLiveCity::Apply(const TSharedPtr<FJsonObject>& Root, double Now)
{
    AskCars(Now);
    ReadEconomy(Root);
    LightSignals(Root);
    if (const TSharedPtr<FJsonObject> Home = Obj(Root, TEXT("home")); Home.IsValid())
    {
        bHasHome = true;
        HomeAt = FVector(Num(Home, TEXT("x")), Num(Home, TEXT("y")), 0.0);
        HomeYaw = static_cast<float>(Num(Home, TEXT("yaw")));
        bHomeAhead = Flag(Home, TEXT("along"));
    }
    if (Play) Play->Read(Obj(Root, TEXT("play")));
    MadeNow = 0;
    bWarming = Flag(Root, TEXT("warming"));
    const APlayerController* PC = GetWorld()->GetFirstPlayerController();
    const APawn* Pawn = PC ? PC->GetPawn() : nullptr;
    const FVector Me = Pawn ? Pawn->GetActorLocation() : FVector::ZeroVector;
    const float Reach2 = VisibleRadiusCm * VisibleRadiusCm;
    const TActorIterator<AKerbsideWorldEdge> TheEdge(GetWorld());
    const AKerbsideWorldEdge* Map = TheEdge && TheEdge->Tiles.Num() ? *TheEdge : nullptr;
    for (TPair<FString, FAgent>& P : People) P.Value.bSeen = false;
    for (TPair<FString, FAgent>& P : Vehicles) P.Value.bSeen = false;

    // Each one's place at the snapshot's moment, kept with its last few (Draw goes between them).
    auto Place = [&](TMap<FString, FAgent>& Of, const TSharedPtr<FJsonObject>& O, const FBox* Car) -> FAgent*
    {
        const FString Id = Str(O, TEXT("id"));
        const FVector At(Num(O, TEXT("x")), Num(O, TEXT("y")), 0.0);
        // Past the last built street there is nothing to stand or drive on.
        if (Map && !Map->Built(FVector2D(At))) return nullptr;
        const double Far2 = FVector::DistSquared2D(At, Me);
        // (A little further to be let go than to be taken, so nobody at the edge comes and goes.)
        const FAgent* Had = Of.Find(Id);
        const float Edge = Car ? 0.f : PeopleRadiusCm * (Had && Had->Slot != INDEX_NONE ? 1.08f : 1.f);
        if (Id.IsEmpty() || (Pawn && Far2 > (Car ? Reach2 : Edge * Edge))) return nullptr;
        FAgent& A = Of.FindOrAdd(Id);
        A.bSeen = true;
        FSeen S;
        S.T = LastT;
        S.Yaw = static_cast<float>(Num(O, TEXT("yaw")));
        S.bMoving = Flag(O, TEXT("moving")); S.Speed = static_cast<float>(Num(O, TEXT("speed"))); S.Turn = static_cast<float>(Num(O, TEXT("turn")));
        if (HasNum(O, TEXT("z"))) { A.GroundZ = static_cast<float>(Num(O, TEXT("z"))); A.bGround = true; }
        else GroundUnder(A, At, S.Yaw, Car, Far2 < NearCm * NearCm, Now);
        if (!A.bGround) { A.bSeen = false; return nullptr; }
        S.At = FVector(At.X, At.Y, A.GroundZ); S.Pitch = A.GroundPitch; S.Roll = A.GroundRoll;
        const float NewPlace = Car ? NewPlaceCarCm : NewPlacePersonCm;
        if (A.Seen.Num() && (S.T <= A.Seen.Last().T || S.T - A.Seen.Last().T > 1.0 || FVector::DistSquared2D(S.At, A.Seen.Last().At) > NewPlace * NewPlace)) { A.Seen.Reset(); A.bDrawn = false; }
        if (A.Seen.Num() >= 4) A.Seen.RemoveAt(0, EAllowShrinking::No);
        A.Seen.Add(S);
        A.bFirst = false;
        return &A;
    };

    int32 Shown = 0;
    for (const TSharedPtr<FJsonValue>& V : *Arr(Root, TEXT("vehicles")))
    {
        if (Shown >= MaxVehicles) break;
        const TSharedPtr<FJsonObject> O = V.IsValid() && V->Type == EJson::Object ? V->AsObject() : nullptr;
        if (!O.IsValid() || Taken.Contains(Str(O, TEXT("id")))) continue;
        FName Model(*Str(O, TEXT("model")));
        if (!MeshesOf.Contains(Model) || MeshesOf[Model].Num() == 0) { const FName* K = ModelOfKind.Find(FName(*Str(O, TEXT("kind")))); Model = K ? *K : NAME_None; }
        if (Model.IsNone() || !MeshesOf.Contains(Model)) continue;
        const FBox* Box = BoxOf.Find(Model);
        FAgent* A = Place(Vehicles, O, Box);
        if (!A) continue;
        if (A->Slot != INDEX_NONE && A->Model != Model) { FreeCar(A->Slot); A->Slot = INDEX_NONE; A->bSolid = false; }
        if (A->Slot == INDEX_NONE) A->Slot = TakeCar(Model);
        A->Model = Model;
        if (A->Slot == INDEX_NONE) continue;
        Shown += 1;
        const TSharedPtr<FJsonObject> Lights = Obj(O, TEXT("lights"));
        FLinearColor Colour;
        const bool bPainted = Paint(Str(O, TEXT("paint")), Colour);
        A->Kind = FName(*Str(O, TEXT("kind"))); A->bParked = Flag(O, TEXT("parked")); A->Paint = bPainted ? Colour : FLinearColor(.3f, .3f, .32f);
        A->Plate = Str(O, TEXT("plate")); A->Car = Str(O, TEXT("car"));
        A->bSiren = Flag(Lights, TEXT("siren")); A->Dmg = static_cast<int32>(Num(O, TEXT("dmg"))); A->Smoke = Float(O, TEXT("smoke"));
        if (UKerbsideCarMarks* Marks = UKerbsideCarMarks::In(GetWorld()); Marks && (A->Dmg || Marks->IsFresh(Str(O, TEXT("id"))) || CarSlots[A->Slot].Hurt || CarSlots[A->Slot].Puffs.Num()))
        {
            FCarSlot& Slot = CarSlots[A->Slot];
            const TArray<FKerbsideWheel>* Wheels = WheelsOf.Find(Model);
            Marks->Show(this, Str(O, TEXT("id")), A->Dmg, Slot.Parts, [Wheels](int32 I) { return Wheels && Wheels->IsValidIndex(I) && (*Wheels)[I].Radius > 0.f; }, Slot.Hurt);
            // (Smoke is seen a street off, and no further.)
            Marks->Smoke(Slot.Root, Box ? BonnetOf(*Box) : FTransform::Identity, FVector::DistSquared2D(A->Drawn.At, Me) < FMath::Square(9000.0) ? A->Smoke : 0.f, Slot.Puffs);
        }
        if (const TSharedPtr<FJsonObject> Sign = Obj(O, TEXT("sign")); Sign.IsValid()) { A->Route = Str(Sign, TEXT("route")); A->Bound = Str(Sign, TEXT("to")); }
        for (UStaticMeshComponent* Part : CarSlots[A->Slot].Parts)
        {
            if (!Part) continue;
            if (bPainted) Part->SetCustomPrimitiveDataVector3(PaintData, FVector(Colour.R, Colour.G, Colour.B));
            // (The police's black and white is the page's paint: live_city_setup.py LIVERY_HLSL.)
            Part->SetCustomPrimitiveDataFloat(LiveryData, A->Kind == FName(TEXT("patrol")) ? 1.f : 0.f);
            if (A->bSiren) continue;   // (its lamps are flashed as it is drawn)
            Part->SetCustomPrimitiveDataFloat(HeadData, Flag(Lights, TEXT("head")) ? 1.f : 0.f);
            Part->SetCustomPrimitiveDataFloat(BrakeData, Flag(Lights, TEXT("brake")) ? 1.f : 0.f);
        }
    }
    VehiclesShown = Shown;

    Shown = 0;
    for (const TSharedPtr<FJsonValue>& V : *Arr(Root, TEXT("people")))
    {
        if (Shown >= MaxPeople) break;
        const TSharedPtr<FJsonObject> O = V.IsValid() && V->Type == EJson::Object ? V->AsObject() : nullptr;
        const FAgent* Had = O.IsValid() ? People.Find(Str(O, TEXT("id"))) : nullptr;
        const bool bThere = Had && Had->bDrawn && Had->Slot != INDEX_NONE;
        FAgent* A = O.IsValid() ? Place(People, O, nullptr) : nullptr;
        if (!A) continue;
        if (A->Slot == INDEX_NONE) A->Slot = TakeNpc(Obj(O, TEXT("look")), Str(O, TEXT("role")));
        if (A->Slot == INDEX_NONE) { A->bSeen = false; continue; }
        Shown += 1;
        A->Act = FName(*Str(O, TEXT("act"))); A->Mouth = Float(O, TEXT("mouth")); A->Lift = Float(O, TEXT("lift")); A->Bag = Float(O, TEXT("bag"), -1.f);
        A->SeatKind = FName(*Str(O, TEXT("seat"))); A->SeatCm = Float(O, TEXT("seat_h"));
        // Down since the last we heard: a car, a shot, a blow. They fall from where they are to where they are to lie, facing what struck them there
        // (play.mjs down). They were lying there from one frame to the next, or fell for .9 s, stood up and lay down.
        static const FName Falls(TEXT("Fall")), Lies(TEXT("LieHurt"));
        const bool bDown = A->Act == Falls || A->Act == Lies;
        if (UKerbsideMoves* Falling = bDown && !A->bDown && bThere && A->Lift < 5.f ? UKerbsideMoves::In(GetWorld()) : nullptr)
            if (Falling->Knock(NpcPool[A->Slot], A->Seen.Last().Yaw + 180.f, FVector2D(A->Seen.Last().At))) A->bDrawn = true;
        A->bDown = bDown;
        if (AKerbsideLiveNpc* Npc = NpcPool[A->Slot])
        {
            const TSharedPtr<FJsonObject> Look = Obj(O, TEXT("look"));
            const float Height = static_cast<float>(Num(Look, TEXT("height"), RosterHeightCm / 100.0)) * 100.f;
            const int32 W = NpcWear.IsValidIndex(A->Slot) ? NpcWear[A->Slot] : INDEX_NONE;
            const float Own = WearHeight.IsValidIndex(W) ? WearHeight[W] : RosterHeightCm;
            Npc->SetActorScale3D(FVector(FMath::Clamp(Height / Own, .5f, 1.4f)));
        }
    }
    PeopleShown = Shown;

    // Those no longer in the snapshot are let go of (their pooled body hidden for the next).
    for (auto It = Vehicles.CreateIterator(); It; ++It) if (!It.Value().bSeen) { FreeCar(It.Value().Slot); It.RemoveCurrent(); }
    // (Not one in the middle of a blow: whoever was about to be shoved was gone in at a door by the city's count, and the hands met nobody.)
    const UKerbsideMoves* Moves = UKerbsideMoves::In(GetWorld());
    for (auto It = People.CreateIterator(); It; ++It) if (!It.Value().bSeen && !(Moves && Moves->Keeps(It.Key()))) { FreeNpc(It.Value().Slot); It.RemoveCurrent(); }
}

AKerbsideLiveCity::FSeen AKerbsideLiveCity::Between(const FAgent& Agent, double T)
{
    const auto& S = Agent.Seen;
    if (S.Num() == 0) return Agent.Drawn;
    if (S.Num() == 1 || T <= S[0].T) return S[0];
    if (T >= S.Last().T)
    {
        // The next is late: on the way they were going for a moment, not stopped dead.
        FSeen Out = S.Last();
        const FSeen& Was = S[S.Num() - 2];
        if (Out.bMoving && Out.T > Was.T) Out.At += (Out.At - Was.At) * (FMath::Min(T - Out.T, .12) / (Out.T - Was.T));
        return Out;
    }
    int32 I = S.Num() - 2;
    while (I > 0 && S[I].T > T) --I;
    const FSeen &A = S[I], &B = S[I + 1];
    const float K = static_cast<float>((T - A.T) / FMath::Max(1e-4, B.T - A.T));
    FSeen Out = B;
    Out.T = T;
    Out.At = FMath::Lerp(A.At, B.At, K);
    Out.Yaw = LerpYaw(A.Yaw, B.Yaw, K);
    Out.Pitch = FMath::Lerp(A.Pitch, B.Pitch, K); Out.Roll = FMath::Lerp(A.Roll, B.Roll, K);
    Out.Speed = FMath::Lerp(A.Speed, B.Speed, K); Out.Turn = FMath::Lerp(A.Turn, B.Turn, K);
    Out.bMoving = A.bMoving || B.bMoving;
    return Out;
}

FVector2D AKerbsideLiveCity::StepRound(const FVector2D& From, const FVector2D& To, const FVector2D& You, float Clear)
{
    const FVector2D Off = To - You;
    if (Off.SizeSquared() >= Clear * Clear) return To;
    // Already too near (the player walked up to them): they stand, unless the step takes them off.
    const FVector2D Was = From - You;
    if (Off.SizeSquared() >= Was.SizeSquared() && Was.SizeSquared() < Clear * Clear) return To;
    // Else round the player, on the side they are on, as far as the step would have taken them.
    const double Step = (To - From).Size(), R = Was.Size();
    if (Step < .01 || Was.IsNearlyZero()) return From;
    const FVector2D Out = Was.GetSafeNormal(), Way = (To - From).GetSafeNormal();
    const double Side = Out.X * Way.Y - Out.Y * Way.X >= 0.0 ? 1.0 : -1.0;
    return You + Out.GetRotated(FMath::RadiansToDegrees(Side * Step / R)) * R;
}

void AKerbsideLiveCity::SetSolid(FAgent& Agent, bool bSolid)
{
    if (Agent.bSolid == bSolid) return;
    Agent.bSolid = bSolid;
    const ECollisionEnabled::Type To = bSolid ? ECollisionEnabled::QueryOnly : ECollisionEnabled::NoCollision;
    if (Agent.Model.IsNone()) { if (NpcPool.IsValidIndex(Agent.Slot) && NpcPool[Agent.Slot]) NpcPool[Agent.Slot]->GetCapsuleComponent()->SetCollisionEnabled(To); }
    else if (CarSlots.IsValidIndex(Agent.Slot))
        for (UStaticMeshComponent* Part : CarSlots[Agent.Slot].Parts) if (Part && Part->GetStaticMesh()) Part->SetCollisionEnabled(To);
}

void AKerbsideLiveCity::Draw(double Now)
{
    const float Dt = static_cast<float>(FMath::Clamp(Now - LastDraw, 0.0, .25));
    LastDraw = Now;
    // A little more than a snapshot behind the sidecar, so there is always one either side.
    const double T = Now - ClockOffset - FMath::Clamp(Interval * 1.35 + .02, .1, .6);
    const APlayerController* PC = GetWorld()->GetFirstPlayerController();
    const APawn* Pawn = PC ? PC->GetPawn() : nullptr;
    const FVector Me = Pawn ? Pawn->GetActorLocation() : FVector(1e9);
    // (While an officer has hold of you they are as near as they need to be.)
    const bool bAfoot = Pawn && Pawn->IsA<ACharacter>() && !(Play && Play->IsHeld());
    TArray<FKerbsideBody2D, TInlineAllocator<4>> Stood;
    for (TActorIterator<AKerbsideCar> It(GetWorld()); It; ++It) if (!It->GetController()) Stood.Add(It->Lies());
    for (TPair<FString, FAgent>& P : Vehicles)
    {
        FAgent& A = P.Value;
        if (A.Slot == INDEX_NONE || !CarSlots.IsValidIndex(A.Slot) || !CarSlots[A.Slot].Root) continue;
        FSeen S = Between(A, T);
        // (Pushed by you: Unreal has it, till the sidecar has it there as well.)
        if (A.Loose.bOn && !FKerbsideContact::Keeps(A.Loose, FVector2D(S.At), FVector2D(FMath::Cos(FMath::DegreesToRadians(static_cast<double>(S.Yaw))), FMath::Sin(FMath::DegreesToRadians(static_cast<double>(S.Yaw)))), S.bMoving && S.Speed > 60.f, Now)) A.Loose.bOn = false;
        if (A.Loose.bOn) Slide(P.Key, A, S, Now, Dt);
        // (One you left standing is not driven into either: held before it, as it is before you.)
        else if (A.bDrawn && !Stood.IsEmpty())
        {
            const FKerbsideBody2D Now2 = AsBody(A); FKerbsideBody2D Next = Now2; const double Y = FMath::DegreesToRadians(static_cast<double>(S.Yaw));
            Next.At = FVector2D(S.At); Next.Ahead = FVector2D(FMath::Cos(Y), FMath::Sin(Y)); bool bHeld = false; FVector2D Out; double Will = 0.0, Is = 0.0;
            for (const FKerbsideBody2D& Q : Stood) if (FKerbsideContact::Within(Next, Q, Out, Will) && Will > FKerbsideContact::Let && !(FKerbsideContact::Within(Now2, Q, Out, Is) && Is >= Will)) { bHeld = true; break; }
            if (bHeld) { SetSolid(A, FVector::DistSquared2D(A.Drawn.At, Me) < SolidCm * SolidCm); continue; }
        }
        const bool bNear = FVector::DistSquared2D(S.At, Me) < SolidCm * SolidCm;
        const float* Offset = YawOf.Find(A.Model);
        const float Own = (Offset ? *Offset : 90.f) + ImportYaw;
        // (The street's slope along the way it faces, as the model is turned in it.)
        const FQuat Turn = FRotator(S.Pitch, S.Yaw, S.Roll).Quaternion() * FRotator(0.f, Own, 0.f).Quaternion();
        if (bNear && bAfoot && A.bDrawn)
        {
            // Its bumper stops at you, whatever it was told: held where it is while its next place
            // has you under it.
            const FBox* Box = BoxOf.Find(A.Model);
            auto Under = [&](const FVector& At, const FQuat& Q)
            {
                const FVector L = Q.UnrotateVector(Me - At);
                return Box && Box->IsValid && FMath::Abs(Me.Z - 88.0 - At.Z) < 200.0
                    && L.X > Box->Min.X - 36.0 && L.X < Box->Max.X + 36.0 && L.Y > Box->Min.Y - 36.0 && L.Y < Box->Max.Y + 36.0;
            };
            const FQuat Was = FRotator(A.Drawn.Pitch, A.Drawn.Yaw, A.Drawn.Roll).Quaternion() * FRotator(0.f, Own, 0.f).Quaternion();
            if (Under(S.At, Turn) && !Under(A.Drawn.At, Was)) { if (A.Loose.bOn) { A.Loose.Body.At = FVector2D(A.Drawn.At); A.Loose.Body.Velocity = FVector2D::ZeroVector; } SetSolid(A, true); continue; }
        }
        SetSolid(A, bNear);
        const double Far2 = FVector::DistSquared2D(S.At, Me);
        if (A.bDrawn && Far2 < WheelsCm * WheelsCm) Roll(A, A.Drawn, S, Dt);
        if (const int32 Flash = A.bSiren ? 1 + FMath::FloorToInt32(GetWorld()->GetTimeSeconds() * 5.0) % 2 : 0; Flash != A.Flash)
        {
            A.Flash = Flash;
            if (Flash && CarSlots.IsValidIndex(A.Slot)) for (UStaticMeshComponent* Part : CarSlots[A.Slot].Parts) if (Part) { Part->SetCustomPrimitiveDataFloat(HeadData, Flash == 1 ? 1.6f : 0.f); Part->SetCustomPrimitiveDataFloat(BrakeData, Flash == 2 ? 1.2f : 0.f); }
        }
        ShowLetters(P.Key, A, Far2 < LettersCm * LettersCm);
        A.Drawn = S; A.bDrawn = true;
        CarSlots[A.Slot].Root->SetWorldLocationAndRotation(S.At, Turn);
    }
#if !UE_BUILD_SHIPPING
    // (Measured in a tour: how deep the wheels of the cars round you are in their street.)
    static const bool bMeasures = FString(FCommandLine::Get()).Contains(TEXT("KerbsideTour="));
    if (static double Measured = 0.0; bMeasures && Now - Measured > 3.0)
    {
        Measured = Now;
        int32 Of = 0, Deep = 0, Over = 0; float Worst = 0.f; FString Who; FVector Where = FVector::ZeroVector;
        for (const TPair<FString, FAgent>& P : Vehicles)
        {
            const FAgent& A = P.Value; const FBox* Box = BoxOf.Find(A.Model);
            if (!A.bDrawn || A.Slot == INDEX_NONE || !Box || FVector::DistSquared2D(A.Drawn.At, Me) > CarLiesCm * CarLiesCm) continue;
            const float Half = FMath::Clamp(static_cast<float>(FMath::Max(Box->GetSize().X, Box->GetSize().Y)) * .3f, 60.f, 400.f);
            float In = -1000.f, Z = 0.f;
            for (const float Side : { -Half, Half })
                if (const FVector Wheel = A.Drawn.At + FRotator(A.Drawn.Pitch, A.Drawn.Yaw, 0.f).Vector() * Side; FindGround(GetWorld(), Wheel + FVector(0.0, 0.0, 170.0), 500.f, Z)) In = FMath::Max(In, Z - static_cast<float>(Wheel.Z));
            if (In < -900.f) continue;
            ++Of; Deep += In > 6.f; Over += In < -12.f;
            static TMap<FString, int32> Told;
            if (In > 10.f && Told.FindOrAdd(P.Key)++ == 2)
            {
                // (What lies there, for one that stays so: each layer under the front, the middle and the back.)
                FString Lies;
                for (const float Side : { Half, 0.f, -Half })
                {
                    const FVector Wheel = A.Drawn.At + FRotator(0.f, A.Drawn.Yaw, 0.f).Vector() * Side;
                    TArray<FHitResult> Hits; FCollisionQueryParams Params(SCENE_QUERY_STAT(KerbsideWheels), false);
                    FVector From = Wheel + FVector(0.0, 0.0, 300.0); Lies += FString::Printf(TEXT(" [%.0f:"), Side);
                    for (int32 K = 0; K < 6; ++K)
                    {
                        FHitResult Hit; if (!GetWorld()->LineTraceSingleByChannel(Hit, From, Wheel - FVector(0.0, 0.0, 200.0), ECC_Visibility, Params)) break;
                        FString Kind; if (Hit.GetActor()) for (const FName& Tag : Hit.GetActor()->Tags) if (Tag.ToString().StartsWith(TEXT("kerbside.archetype:"))) { Kind = Tag.ToString().Mid(19); break; }
                        Lies += FString::Printf(TEXT(" %s%s %+.0f"), IsGround(Hit.GetActor()) ? TEXT("*") : TEXT(""), Kind.IsEmpty() ? *GetNameSafe(Hit.GetActor()) : *Kind, Hit.ImpactPoint.Z - A.Drawn.At.Z);
                        From = Hit.ImpactPoint - FVector(0.0, 0.0, 1.0);
                    }
                    Lies += TEXT("]");
                }
                UE_LOG(LogTemp, Display, TEXT("Kerbside sunk: %s %s %.0f cm, parked %d, at %.0f %.0f %.0f yaw %.0f pitch %.1f, ground %.0f bare %d;%s"), *P.Key, *A.Model.ToString(), In, A.bParked, A.Drawn.At.X, A.Drawn.At.Y, A.Drawn.At.Z, A.Drawn.Yaw, A.Drawn.Pitch, A.GroundZ, A.bBare, *Lies);
            }
            if (In > Worst) { Worst = In; Who = P.Key; Where = A.Drawn.At; }
        }
        UE_LOG(LogTemp, Display, TEXT("Kerbside wheels: %d cars, %d deeper than 6 cm, %d over the street, worst %.0f cm (%s at %.0f, %.0f)"), Of, Deep, Over, Worst, *Who, Where.X, Where.Y);
    }
#endif
    UKerbsideMoves* Moves = UKerbsideMoves::In(GetWorld());
    const AKerbsideWalker* Sitter = Cast<AKerbsideWalker>(Pawn);
    static const FName Falls(TEXT("Fall")), Lies(TEXT("LieHurt"));
    for (TPair<FString, FAgent>& P : People)
    {
        FAgent& A = P.Value;
        if (A.Slot == INDEX_NONE || !NpcPool.IsValidIndex(A.Slot) || !NpcPool[A.Slot]) continue;
        AKerbsideLiveNpc* Npc = NpcPool[A.Slot];
        FSeen S = Between(A, T);
        const double Far2 = FVector::DistSquared2D(S.At, Me);
        // (In a blow, or down from one: they are where it has them, and the city's place for them is theirs again after it.)
        if (FVector2D LedAt; Moves && Moves->Leads(P.Key, A.Act, A.Lift, FVector2D(S.At), LedAt, S.Yaw))
        {
            float Z = 0.f;
            // (It is always by you, whatever height the city has them at.)
            if (FindGround(GetWorld(), FVector(LedAt, Me.Z - 28.0), 160.f, Z) || FindGround(GetWorld(), FVector(LedAt, S.At.Z + 60.0), 160.f, Z)) S.At.Z = Z;
            S.At.X = LedAt.X; S.At.Y = LedAt.Y; S.bMoving = false; S.Speed = 0.f;
            A.Drawn = S; A.bDrawn = true;
            Npc->SetActorLocationAndRotation(S.At + FVector(0.f, 0.f, Npc->GetCapsuleComponent()->GetScaledCapsuleHalfHeight()), FRotator(0.f, S.Yaw, 0.f));
            if (UKerbsideGaitAnim* Gait = Cast<UKerbsideGaitAnim>(Npc->GetMesh()->GetAnimInstance()))
            {
                Gait->Seat = FKerbsideSeatWarp();
                Gait->Mouth = FMath::FInterpTo(Gait->Mouth, A.Mouth, Dt, 24.f);
                // (Under the move they lie as the city has them lie, for when the crew lifts them out of it; and stand, once they are up.)
                if (A.Act == Lies) Gait->Do(Lies); else if (Gait->DoingName == Lies || Gait->DoingName == Falls) Gait->Do(NAME_None);
            }
            continue;
        }
        float Speed = S.bMoving ? S.Speed : 0.f, Turning = S.Turn;
        // Near you nobody is put into you or slid aside: they step round, at a pace someone could
        // walk, facing the way they step; the rest of the time they are where the city has them.
        // (Two who fight, or one being taken down, are gone round with a step and a half between: they walked through the middle of it.)
        FVector2D Middle; float Room = 0.f;
        // (And one who stands where you are about to sit, or get up, steps aside the same way: KerbsideSeat.h.)
        const bool bFight = A.bDrawn && Dt > 0.f && Far2 < SolidCm * SolidCm && ((Moves && Moves->RoomFor(P.Key, FVector2D(A.Drawn.At), Middle, Room)) || (Sitter && Sitter->Seats().RoomFor(P.Key, Middle, Room)));
        if (bFight || (bAfoot && A.bDrawn && Dt > 0.f && FMath::Abs(Me.Z - 88.0 - S.At.Z) < 180.0 && Far2 < SolidCm * SolidCm))
        {
            const FVector2D From(A.Drawn.At), You(Me);
            FVector2D To(S.At);
            const double Lag = (To - From).Size(), Most = FMath::Max(CatchUpLeastCm, S.Speed * CatchUp) * Dt;
            const bool bBehind = Lag > Most + .5;
            if (bBehind) To = From + (To - From) * (Most / Lag);
            FVector2D Went = bFight ? UKerbsideMoves::KeepOff(From, To, Middle, Room, Dt) : StepRound(From, To, You, ClearCm);
            // (Not into a wall for it: then they stand.)
            if (bFight && !Went.Equals(To, .01)) { FHitResult Wall; const FVector2D Way = (Went - From).GetSafeNormal() * 30.0; const FVector Chest(From, A.Drawn.At.Z + 100.0); if (GetWorld()->LineTraceSingleByObjectType(Wall, Chest, Chest + FVector(Way, 0.0), FCollisionObjectQueryParams(ECC_WorldStatic))) Went = From; }
            const bool bRound = !Went.Equals(To, .01);
            if (bBehind || bRound)
            {
                const FVector2D Way = Went - From;
                Speed = Dt > 0.f ? static_cast<float>(Way.Size() / Dt) : 0.f;
                // (Turned at what a person turns at, and by their feet.)
                const float Want = Way.Size() > .2 ? static_cast<float>(FMath::RadiansToDegrees(FMath::Atan2(Way.Y, Way.X))) : A.Drawn.Yaw;
                const float By = FMath::Clamp(FMath::FindDeltaAngleDegrees(A.Drawn.Yaw, Want), -240.f * Dt, 240.f * Dt);
                S.Yaw = FRotator::NormalizeAxis(A.Drawn.Yaw + By);
                Turning = By / Dt;
                S.At.X = Went.X; S.At.Y = Went.Y;
            }
            else if (const float Off = FMath::FindDeltaAngleDegrees(A.Drawn.Yaw, S.Yaw); FMath::Abs(Off) > 260.f * Dt)
            {
                Turning = FMath::Sign(Off) * 240.f;
                S.Yaw = FRotator::NormalizeAxis(A.Drawn.Yaw + Turning * Dt);
            }
        }
        SetSolid(A, Far2 < SolidCm * SolidCm);
        A.Drawn = S; A.bDrawn = true;
        // (A far figure's shadow is a pixel or two, and a moving one has its patch of the shadow map drawn again every frame.)
        if (USkeletalMeshComponent* Body = Npc->GetMesh())
            if (const bool bShadow = Far2 < PeopleShadowCm * PeopleShadowCm; bool(Body->CastShadow) != bShadow) Body->SetCastShadow(bShadow);
        const float Half = Npc->GetCapsuleComponent()->GetScaledCapsuleHalfHeight();
        Npc->SetActorLocationAndRotation(S.At + FVector(0.f, 0.f, Half + A.Lift), FRotator(0.f, S.Yaw, 0.f));
        if (UKerbsideLiveMovement* Move = Npc->LiveMovement())
            Move->Drive(Speed > 1.f ? FRotator(0.f, S.Yaw, 0.f).Vector() * Speed : FVector::ZeroVector);
        Pace(A.Slot, Speed, Turning);
        static const FName Calling(TEXT("Call"));
        HoldPhone(A.Slot, A.Act == Calling && Far2 < 4000. * 4000.);
        if (UKerbsideShopFloor* Shop = UKerbsideShopFloor::In(GetWorld())) Shop->HangOn(A.Slot, Npc->GetMesh(), Far2 < 6000. * 6000. ? A.Bag : -1.f);
        static const FName Aiming(TEXT("Aim")), Shooting(TEXT("Shoot"));
        HoldPistol(A.Slot, A.Act == Aiming || A.Act == Shooting);
        if (UKerbsideGaitAnim* Gait = Cast<UKerbsideGaitAnim>(Npc->GetMesh()->GetAnimInstance()))
        {
            // (A body that cannot wear the library: its own fall held to its end, and its own way up.)
            const bool bLay = Gait->DoingName == Falls || Gait->DoingName == Lies;
            if (bLay && !A.bDown && Gait->Has(TEXT("GetUp"))) Gait->Once(TEXT("GetUp"));
            else if (A.Act == Lies && Gait->DoingName == Falls) Gait->Do(Falls);
            // (Sat the captured way, the body's own place is under its hips, not at its feet.)
            else if (const float Back = FKerbsideNpcSeat::Show(Gait, Npc->GetMesh(), A.Act, A.SeatKind, Far2 < 2500. * 2500. ? A.SeatCm : 0.f); Back > .01f) Npc->SetActorLocation(Npc->GetActorLocation() - Npc->GetActorForwardVector() * Back);
            Gait->Mouth = FMath::FInterpTo(Gait->Mouth, A.Mouth, Dt, 24.f);
        }
    }
}

// ---- the traffic lights ------------------------------------------------------------------------

bool AKerbsideLiveCity::LensLit(const FString& Ways, float PageYaw, int32 Lens)
{
    const int32 N = Ways.Len();
    if (N == 0) return false;
    // The lens faces the traffic, which travels the other way (view.mjs signalShown).
    const float Bearing = FMath::Atan2(-FMath::Sin(PageYaw), -FMath::Cos(PageYaw));
    const int32 Way = ((FMath::RoundToInt(Bearing / (2.f * PI) * N) % N) + N) % N;
    return Ways[Way] == (Lens == 0 ? TEXT('r') : Lens == 1 ? TEXT('a') : TEXT('g'));
}

void AKerbsideLiveCity::MakeSignals()
{
    LensInstance.Init(INDEX_NONE, SignalLenses.Num());
    LensOn.Init(false, SignalLenses.Num());
    UMaterialInterface* Material = SignalMaterial.LoadSynchronous();
    UStaticMesh* Ball = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Sphere.Sphere"));
    if (SignalLenses.Num() == 0 || !Material || !Ball) return;
    const FLinearColor Colours[3] = { FLinearColor(FColor(0xff, 0x2d, 0x1f)), FLinearColor(FColor(0xff, 0xb2, 0x1a)), FLinearColor(FColor(0x1d, 0xf0, 0x8a)) };
    for (int32 L = 0; L < 3; ++L)
    {
        UInstancedStaticMeshComponent* Lights = NewObject<UInstancedStaticMeshComponent>(this);
        Lights->SetMobility(EComponentMobility::Movable);
        Lights->SetupAttachment(RootComponent);
        Lights->SetStaticMesh(Ball);
        Lights->SetMaterial(0, Material);
        Lights->SetCollisionEnabled(ECollisionEnabled::NoCollision);
        Lights->SetCastShadow(false);
        Lights->SetCustomPrimitiveDataVector3(0, FVector(Colours[L].R, Colours[L].G, Colours[L].B));
        Lights->RegisterComponent();
        SignalLights.Add(Lights);
        TArray<FTransform> At;
        for (int32 I = 0; I < SignalLenses.Num(); ++I)
        {
            if (SignalLenses[I].Lens != L) continue;
            LensInstance[I] = At.Num();
            // (Out while dark -- the head's own dark lens shows -- and lit a little proud of it.)
            At.Add(FTransform(FQuat::Identity, SignalLenses[I].At, FVector::ZeroVector));
        }
        Lights->AddInstances(At, false, true);
    }
}

void AKerbsideLiveCity::LightSignals(const TSharedPtr<FJsonObject>& Root)
{
    if (SignalLights.Num() != 3) return;
    struct FJunction { FVector2D At; FString Ways; };
    TArray<FJunction> Junctions;
    for (const TSharedPtr<FJsonValue>& V : *Arr(Root, TEXT("lights")))
        if (V.IsValid() && V->Type == EJson::Object) Junctions.Add({ FVector2D(Num(V->AsObject(), TEXT("x")), Num(V->AsObject(), TEXT("y"))), Str(V->AsObject(), TEXT("ways")) });
    bool Changed[3] = { false, false, false };
    SignalsLit = 0;
    for (int32 I = 0; I < SignalLenses.Num(); ++I)
    {
        const FKerbsideSignalLens& Lens = SignalLenses[I];
        if (!SignalLights.IsValidIndex(Lens.Lens) || LensInstance[I] == INDEX_NONE) continue;
        const FJunction* Nearest = nullptr;
        double Best = SignalReachCm * SignalReachCm;
        for (const FJunction& J : Junctions)
            if (const double D = FVector2D::DistSquared(J.At, FVector2D(Lens.At)); D < Best) { Best = D; Nearest = &J; }
        const bool bOn = Nearest && LensLit(Nearest->Ways, Lens.PageYaw, Lens.Lens);
        SignalsLit += bOn;
        if (bOn == LensOn[I]) continue;
        LensOn[I] = bOn;
        Changed[Lens.Lens] = true;
        // The page's lens is 21 cm across and 10 deep (module 20); the engine's sphere is a metre.
        SignalLights[Lens.Lens]->UpdateInstanceTransform(LensInstance[I], FTransform(FRotator(0.f, 90.f - FMath::RadiansToDegrees(Lens.PageYaw), 0.f), Lens.At,
            bOn ? FVector(.11f, .215f, .215f) : FVector::ZeroVector), true, false, true);
    }
    for (int32 L = 0; L < 3; ++L) if (Changed[L]) SignalLights[L]->MarkRenderStateDirty();
}

// ---- the pools ---------------------------------------------------------------------------------

int32 AKerbsideLiveCity::TakeCar(FName Model)
{
    const TArray<TObjectPtr<UStaticMesh>>* Meshes = MeshesOf.Find(Model);
    if (!Meshes || Meshes->Num() == 0) return INDEX_NONE;
    // A free slot of the same model first (nothing to swap), then any free one, then a new one.
    int32 Free = INDEX_NONE;
    for (int32 I = 0; I < CarSlots.Num(); ++I)
    {
        if (CarSlots[I].bUsed) continue;
        if (CarSlots[I].Model == Model) { Free = I; break; }
        if (Free == INDEX_NONE) Free = I;
    }
    if (Free == INDEX_NONE)
    {
        if (CarSlots.Num() >= MaxVehicles || MadeNow >= MaxMadeAtOnce) return INDEX_NONE;
        ++MadeNow;
        FCarSlot Slot;
        Slot.Root = NewObject<USceneComponent>(this);
        Slot.Root->SetMobility(EComponentMobility::Movable);
        Slot.Root->SetupAttachment(RootComponent);
        Slot.Root->RegisterComponent();
        Slot.Root->SetVisibility(false, true);
        CarParts.Add(Slot.Root);
        Free = CarSlots.Add(MoveTemp(Slot));
    }
    FCarSlot& Slot = CarSlots[Free];
    if (Slot.Model != Model)
    {
        // As many parts as the model has, each its own mesh.
        while (Slot.Parts.Num() < Meshes->Num())
        {
            UStaticMeshComponent* Part = NewObject<UStaticMeshComponent>(this);
            Part->SetMobility(EComponentMobility::Movable);
            Part->SetupAttachment(Slot.Root);
            // Solid to the player (no walking through a parked car); the traffic is placed, not pushed.
            // (On only near the player, and never in a car put away: SetSolid.)
            Part->SetCollisionEnabled(ECollisionEnabled::NoCollision);
            Part->SetCollisionResponseToAllChannels(ECR_Ignore);
            Part->SetCollisionResponseToChannel(ECC_Pawn, ECR_Block);
            // (And to the camera behind you: with a van at your back it stood inside the van.)
            Part->SetCollisionResponseToChannel(ECC_Camera, ECR_Block);
            Part->SetGenerateOverlapEvents(false);
            Part->RegisterComponent();
            CarParts.Add(Part);
            Slot.Parts.Add(Part);
        }
        for (int32 I = 0; I < Slot.Parts.Num(); ++I)
        {
            Slot.Parts[I]->SetStaticMesh(Meshes->IsValidIndex(I) ? (*Meshes)[I].Get() : nullptr);
            Slot.Parts[I]->SetRelativeTransform(FTransform::Identity);   // (a wheel's turn is not the next part's)
            Slot.Parts[I]->SetVisibility(Meshes->IsValidIndex(I));
        }
        Slot.Model = Model;
    }
    Slot.Root->SetVisibility(true, true);
    // (That showed the last car's lettering too: put away till it is this one's.)
    for (USceneComponent* Part : Slot.Letters) if (Part) Part->SetVisibility(false);
    Slot.bLettersShown = false;
    Slot.bUsed = true;
    return Free;
}

void AKerbsideLiveCity::FreeCar(int32 Slot)
{
    if (!CarSlots.IsValidIndex(Slot)) return;
    CarSlots[Slot].bUsed = false;
    UKerbsideCarMarks::Undress(CarSlots[Slot].Parts, CarSlots[Slot].Hurt);
    for (USceneComponent* Puff : CarSlots[Slot].Puffs) if (Puff) Puff->DestroyComponent();
    CarSlots[Slot].Puffs.Reset();
    // (Hidden is not gone: a car put away stayed solid, and you walked into nothing.)
    for (UStaticMeshComponent* Part : CarSlots[Slot].Parts) if (Part) Part->SetCollisionEnabled(ECollisionEnabled::NoCollision);
    if (CarSlots[Slot].Root) CarSlots[Slot].Root->SetVisibility(false, true);
}

// ---- a car's wheels, and what is written on it --------------------------------------------------

FTransform AKerbsideLiveCity::WheelTurn(const FKerbsideWheel& Wheel, float Roll, float Steer)
{
    const FQuat Turn = FQuat(FVector::UpVector, Wheel.bFront ? Steer : 0.f) * FQuat(FVector::ForwardVector, Roll);
    return FTransform(Turn, Wheel.Hub - Turn.RotateVector(Wheel.Hub));
}

float AKerbsideLiveCity::SteerFor(float YawDeg, float WentCm, float WheelbaseCm)
{
    if (FMath::Abs(WentCm) < .5f) return 0.f;
    return FMath::Clamp(FMath::Atan(WheelbaseCm * FMath::DegreesToRadians(YawDeg) / WentCm), -MostSteer, MostSteer);
}

float AKerbsideLiveCity::WheelbaseOf(const TArray<FKerbsideWheel>& Wheels)
{
    float Front = 0.f, Rear = 0.f;
    for (const FKerbsideWheel& W : Wheels) if (W.Radius > 0.f) (W.bFront ? Front : Rear) = static_cast<float>(W.Hub.Y);
    return Rear > Front ? Rear - Front : 260.f;
}

void AKerbsideLiveCity::Roll(FAgent& Agent, const FSeen& Was, const FSeen& Is, float Dt)
{
    const TArray<FKerbsideWheel>* Wheels = WheelsOf.Find(Agent.Model);
    if (!Wheels || !CarSlots.IsValidIndex(Agent.Slot)) return;
    // How far it went along the way it faces (backwards is less than nothing), and the turn it took.
    const float Went = static_cast<float>(FVector::DotProduct(Is.At - Was.At, FRotator(0.f, Is.Yaw, 0.f).Vector())), Before = Agent.Steer;
    if (FMath::Abs(Went) > 400.f) return;
    if (FMath::Abs(Went) > .5f) Agent.Steer = FMath::FInterpTo(Agent.Steer, SteerFor(FMath::FindDeltaAngleDegrees(Was.Yaw, Is.Yaw), Went, WheelbaseOf(*Wheels)), Dt, 7.f);
    if (FMath::Abs(Went) < .05f && Before == Agent.Steer) return;
    Agent.Roll += Went;
    const TArray<TObjectPtr<UStaticMeshComponent>>& Parts = CarSlots[Agent.Slot].Parts;
    for (int32 I = 0; I < Wheels->Num() && I < Parts.Num(); ++I)
        if (const FKerbsideWheel& W = (*Wheels)[I]; W.Radius > 0.f && Parts[I])
            Parts[I]->SetRelativeTransform(WheelTurn(W, FMath::Fmod(Agent.Roll / W.Radius, UE_TWO_PI), Agent.Steer));
}

void AKerbsideLiveCity::FillTaken(const FString& Id, const FAgent& Agent, FTaken& Out) const
{
    Out.Id = Id; Out.Kind = Agent.Kind; Out.Paint = Agent.Paint;
    Out.Plate = Agent.Plate; Out.Route = Agent.Route; Out.Bound = Agent.Bound;
    Out.Meshes = MeshesOf.FindRef(Agent.Model); Out.Wheels = WheelsOf.FindRef(Agent.Model); Out.Plates = PlatesOf.FindRef(Agent.Model);
    if (const FBox* Box = BoxOf.Find(Agent.Model)) Out.Box = *Box;
    if (const FKerbsideCarDrive* Does = Cars.Find(Agent.Car)) Out.Drive = *Does;
    Out.Dmg = Agent.Dmg;
}

void AKerbsideLiveCity::Letter(AActor* Owner, USceneComponent* Root, const FTransform& Base, const FTaken& Of, UMaterialInterface* Material, TArray<TObjectPtr<USceneComponent>>& Out)
{
    UStaticMesh* Cube = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Cube.Cube"));
    if (!Owner || !Root || !Cube || !Material) return;
    auto Board = [&](const FVector& At, const FVector& Size, const FLinearColor& Colour, float Lit)
    {
        UStaticMeshComponent* Part = NewObject<UStaticMeshComponent>(Owner);
        Part->SetMobility(EComponentMobility::Movable);
        Part->SetupAttachment(Root);
        Part->SetStaticMesh(Cube);
        Part->SetMaterial(0, Material);
        Part->SetCollisionEnabled(ECollisionEnabled::NoCollision);
        Part->SetCastShadow(false);
        Part->SetRelativeTransform(FTransform(FQuat::Identity, At, Size / 100.0) * Base);
        Part->SetCustomPrimitiveDataVector3(0, FVector(Colour.R, Colour.G, Colour.B));
        Part->SetCustomPrimitiveDataFloat(3, Lit);
        Part->RegisterComponent();
        Out.Add(Part);
    };
    // (Letters face the way they are read from: the front's -Y, the back's +Y.)
    auto WriteAt = [&](const FString& Text, const FVector& At, float Yaw, float High, float Wide, const FColor& Colour)
    {
        if (Text.IsEmpty()) return;
        UTextRenderComponent* Part = NewObject<UTextRenderComponent>(Owner);
        Part->SetMobility(EComponentMobility::Movable);
        Part->SetupAttachment(Root);
        Part->SetHorizontalAlignment(EHTA_Center);
        Part->SetVerticalAlignment(EVRTA_TextCenter);
        Part->SetWorldSize(High);
        Part->SetText(FText::FromString(Text));
        Part->SetTextRenderColor(Colour);
        Part->SetCollisionEnabled(ECollisionEnabled::NoCollision);
        Part->SetCastShadow(false);
        const float Long = static_cast<float>(Part->GetTextLocalSize().Y);
        if (Long > Wide) Part->SetXScale(Wide / Long);
        Part->SetRelativeTransform(FTransform(FRotator(0.f, Yaw, 0.f), At) * Base);
        Part->RegisterComponent();
        Out.Add(Part);
    };
    const auto Write = [&](const FString& Text, const FVector& At, bool bFront, float High, float Wide, const FColor& Colour) { WriteAt(Text, At, bFront ? -90.f : 90.f, High, Wide, Colour); };
    if (!Of.Plate.IsEmpty())
    {
        // Today's white, the black with gold and the old blue, by the shares there are of them.
        const uint32 Share = GetTypeHash(Of.Plate) % 100;
        const FLinearColor Ground = Share < 76 ? FLinearColor(.90f, .89f, .86f) : Share < 90 ? FLinearColor(.007f, .007f, .007f) : FLinearColor(.012f, .042f, .255f);
        const FColor Ink = Share < 76 ? FColor(29, 43, 107) : Share < 90 ? FColor(228, 181, 74) : FColor(241, 194, 27);
        for (const FVector& At : Of.Plates)
        {
            const bool bFront = At.Y < 0.0;
            Board(At, FVector(30.5, .8, 15.2), Ground, 0.f);
            Write(Of.Plate, At + FVector(0.0, bFront ? -.6 : .6, -1.2), bFront, 8.5f, 27.f, Ink);
            Write(TEXT("California"), At + FVector(0.0, bFront ? -.6 : .6, 5.2), bFront, 3.f, 16.f, Share < 76 ? FColor(184, 35, 42) : Ink);
        }
    }
    if (Of.Kind == FName(TEXT("taxi")) && Of.Box.IsValid)
    {
        const FVector At(0.0, 25.0, Of.Box.Max.Z + 9.0);
        Board(At, FVector(62.0, 20.0, 20.0), FLinearColor(.90f, .87f, .78f), .35f);
        for (const bool bFront : { true, false }) Write(TEXT("TAXI"), At + FVector(0.0, bFront ? -10.3 : 10.3, 0.0), bFront, 17.f, 56.f, FColor(21, 21, 21));
    }
    // The police's word along both white doors (the Sonata's: its sides are 93 cm from its middle there).
    if (Of.Kind == FName(TEXT("patrol")))
        for (const float Side : { 1.f, -1.f }) WriteAt(TEXT("POLICE"), FVector(Side * 93.5, 42.0, 66.0), Side > 0.f ? 0.f : 180.f, 24.f, 92.f, FColor(12, 14, 20));
    if (Of.Kind == FName(TEXT("bus")) && !Of.Route.IsEmpty())
    {
        const FVector At(0.0, -579.0, 278.0);
        const FColor Amber(255, 179, 26);
        Board(At, FVector(172.0, 1.0, 27.0), FLinearColor(.003f, .003f, .004f), 0.f);
        // (Read from in front, its left is the bus's right.)
        Write(Of.Route, At + FVector(66.0, -.8, 0.0), true, 23.f, 34.f, Amber);
        Write(Of.Bound.IsEmpty() ? FString() : TEXT("to ") + Of.Bound, At + FVector(-18.0, -.8, 0.0), true, 14.f, 122.f, Amber);
    }
}

void AKerbsideLiveCity::ShowLetters(const FString& Id, const FAgent& Agent, bool bNear)
{
    FCarSlot& Slot = CarSlots[Agent.Slot];
    const FString Whose = Id + Agent.Route + Agent.Bound;
    if (bNear && Slot.LettersOf != Whose)
    {
        if (MadeNow >= MaxMadeAtOnce) return;
        ++MadeNow;
        for (USceneComponent* Was : Slot.Letters) if (Was) { CarParts.RemoveSwap(Was); Was->DestroyComponent(); }
        Slot.Letters.Reset();
        FTaken Of;
        FillTaken(Id, Agent, Of);
        Letter(this, Slot.Root, FTransform::Identity, Of, PlayMaterial.LoadSynchronous(), Slot.Letters);
        for (USceneComponent* Part : Slot.Letters) CarParts.Add(Part);
        Slot.LettersOf = Whose; Slot.bLettersShown = true;
    }
    const bool bShow = bNear && Slot.LettersOf == Whose;
    if (bShow == Slot.bLettersShown) return;
    Slot.bLettersShown = bShow;
    for (USceneComponent* Part : Slot.Letters) if (Part) Part->SetVisibility(bShow);
}

void AKerbsideLiveCity::Pace(int32 Slot, float SpeedCm, float Turning)
{
    // A body with its own clips walks on them (UKerbsideGaitAnim), at the speed it really goes.
    if (!NpcPool.IsValidIndex(Slot)) return;
    if (UKerbsideGaitAnim* Gait = Cast<UKerbsideGaitAnim>(NpcPool[Slot]->GetMesh()->GetAnimInstance()))
    {
        Gait->Speed = SpeedCm;
        Gait->Turning = Turning;
        Gait->BodyScale = NpcPool[Slot]->GetActorScale3D().Z;
    }
}

namespace
{
    /** A number for someone on a day: the same every time it is asked for. */
    uint32 Chosen(int32 Seed, int32 Day, uint32 Of) { return HashCombineFast(HashCombineFast(GetTypeHash(Seed), GetTypeHash(Day)), GetTypeHash(Of)) >> 3; }
}

void AKerbsideLiveCity::Dye(USkeletalMeshComponent* Body, int32 Index, int32 Seed) const
{
    // (people_setup.py: 0 top, 4 legs, 8 under; 12 hair and 16 skin, each times this where its last number is 1.)
    const auto Set = [Body](int32 At, const FLinearColor& C, float On) { Body->SetCustomPrimitiveDataVector4(At, FVector4(C.R, C.G, C.B, On)); };
    const TArray<FKerbsideWay>* Ways = WaysOf.Find(Index);
    const FKerbsideWay Way = Ways && Ways->Num() ? (*Ways)[Chosen(Seed, GameDay, 11) % Ways->Num()] : FKerbsideWay();
    Set(0, Way.Top, 1.f); Set(4, Way.Bottom, 1.f); Set(8, Way.Under, 1.f);
    // Two people cut from one pattern are not one person: their own hair and skin, a shade apart, for good.
    static const FLinearColor Hair[] = { FLinearColor(1, 1, 1), FLinearColor(.72f, .69f, .67f), FLinearColor(1.28f, 1.16f, 1.02f), FLinearColor(1.12f, .94f, .82f), FLinearColor(.86f, .88f, .92f) };
    static const FLinearColor Skin[] = { FLinearColor(1, 1, 1), FLinearColor(.90f, .885f, .87f), FLinearColor(1.05f, 1.04f, 1.02f), FLinearColor(.97f, .93f, .90f), FLinearColor(1.f, .985f, .95f) };
    Set(12, Hair[Chosen(Seed, 0, 13) % UE_ARRAY_COUNT(Hair)], 1.f);
    Set(16, Skin[Chosen(Seed, 0, 17) % UE_ARRAY_COUNT(Skin)], 1.f);
}

bool AKerbsideLiveCity::HandOf(const USkeletalMeshComponent* Body, FVector& H, FVector& Along, FVector& Palm)
{
    const auto Bone = [Body](const TCHAR* End)
    {
        for (int32 B = 0; B < Body->GetNumBones(); ++B) if (Body->GetBoneName(B).ToString().EndsWith(End)) return Body->GetBoneName(B);
        return FName();
    };
    const FName Hand = Bone(TEXT("RightHand")), Middle = Bone(TEXT("RightHandMiddle1")), Tip = Bone(TEXT("RightHandMiddle3")), Fore = Bone(TEXT("RightHandIndex1")), Small = Bone(TEXT("RightHandPinky1"));
    if (Hand.IsNone() || Middle.IsNone() || Tip.IsNone() || Fore.IsNone() || Small.IsNone()) return false;
    H = Body->GetSocketLocation(Hand); Along = (Body->GetSocketLocation(Middle) - H).GetSafeNormal();
    FVector Side = Body->GetSocketLocation(Fore) - Body->GetSocketLocation(Small);
    Side = (Side - (Side | Along) * Along).GetSafeNormal();
    Palm = Along ^ Side;
    if ((Palm | (Body->GetSocketLocation(Tip) - Body->GetSocketLocation(Middle))) < 0.) Palm = -Palm;      // (the fingers close towards it)
    return !Along.IsNearlyZero() && !Side.IsNearlyZero();
}

void AKerbsideLiveCity::HoldPhone(int32 Slot, bool bOn)
{
    if (!NpcPool.IsValidIndex(Slot) || !NpcPool[Slot]) return;
    while (NpcPhone.Num() <= Slot) NpcPhone.Add(nullptr);
    UStaticMeshComponent* Phone = NpcPhone[Slot];
    if (!bOn) { if (Phone && Phone->IsVisible()) Phone->SetVisibility(false); return; }
    USkeletalMeshComponent* Body = NpcPool[Slot]->GetMesh();
    FVector H, Along, Palm;
    if (!HandOf(Body, H, Along, Palm)) return;
    if (!Phone)
    {
        UStaticMesh* Cube = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Cube.Cube"));
        if (!Cube) return;
        Phone = NewObject<UStaticMeshComponent>(NpcPool[Slot]);
        Phone->SetStaticMesh(Cube);
        Phone->SetCollisionEnabled(ECollisionEnabled::NoCollision);
        Phone->SetCastShadow(false);
        Phone->SetupAttachment(Body);
        Phone->RegisterComponent();
        // (The play boxes' own material, dark: play_setup.py ensure_box.)
        if (UMaterialInterface* Box = PlayMaterial.LoadSynchronous()) Phone->SetMaterial(0, Box);
        Phone->SetCustomPrimitiveDataVector4(0, FVector4(.012, .013, .016, 0.));
        NpcPhone[Slot] = Phone;
    }
    Phone->SetWorldTransform(FTransform(FRotationMatrix::MakeFromXZ(Along, Palm).ToQuat(), H + Along * PhoneInHand.X + Palm * PhoneInHand.Y, FVector(.148, .072, .008)));
    if (!Phone->IsVisible()) Phone->SetVisibility(true);
}

void AKerbsideLiveCity::HoldPistol(int32 Slot, bool bOn)
{
    if (!NpcPool.IsValidIndex(Slot) || !NpcPool[Slot]) return;
    while (NpcPistol.Num() <= Slot) NpcPistol.Add(nullptr);
    UStaticMeshComponent* Pistol = NpcPistol[Slot];
    if (!bOn) { if (Pistol && Pistol->IsVisible()) Pistol->SetVisibility(false); return; }
    USkeletalMeshComponent* Body = NpcPool[Slot]->GetMesh();
    if (!Pistol)
    {
        UKerbsideGlass* Things = GetWorld()->GetSubsystem<UKerbsideGlass>();
        UStaticMesh* Mesh = Things ? Things->ModelOf(TEXT("pistol")) : nullptr;
        if (!Mesh) return;
        Pistol = NewObject<UStaticMeshComponent>(NpcPool[Slot]);
        Pistol->SetStaticMesh(Mesh);
        Pistol->SetCollisionEnabled(ECollisionEnabled::NoCollision);
        Pistol->SetupAttachment(Body);
        Pistol->RegisterComponent();
        NpcPistol[Slot] = Pistol;
    }
    UKerbsideArms::InHand(Body, Pistol, ImportYaw);
    if (!Pistol->IsVisible()) Pistol->SetVisibility(true);
}

int32 AKerbsideLiveCity::TakeNpc(const TSharedPtr<FJsonObject>& Look, const FString& Role)
{
    if (Wearable.Num() == 0) return INDEX_NONE;
    int32 Slot = NpcUsed.Find(false);
    if (Slot == INDEX_NONE)
    {
        // (A few new bodies a snapshot: a street of three hundred made in one frame was a freeze.)
        if (NpcPool.Num() >= MaxPeople || MadeNow >= MaxMadeAtOnce) return INDEX_NONE;
        ++MadeNow;
        FActorSpawnParameters Params;
        Params.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AlwaysSpawn;
        Params.ObjectFlags |= RF_Transient;
        AKerbsideLiveNpc* Npc = GetWorld()->SpawnActor<AKerbsideLiveNpc>(AKerbsideLiveNpc::StaticClass(), GetActorTransform(), Params);
        if (!Npc) return INDEX_NONE;
        Npc->GetMesh()->SetRelativeRotation(FRotator(0.f, PersonYawOffset, 0.f));
        Slot = NpcPool.Add(Npc);
        NpcUsed.Add(false);
    }
    // Their look: the roster's entry by their seed, a woman's or a man's where the roster has both.
    const int32 Seed = static_cast<int32>(Num(Look, TEXT("seed")));
    const FString Sex = Str(Look, TEXT("sex"));
    const TArray<int32>& Pick = Sex == TEXT("f") && WearableF.Num() ? WearableF : Sex == TEXT("m") && WearableM.Num() ? WearableM : TArray<int32>();
    const int32* Uniform = Role.IsEmpty() ? nullptr : Uniforms.Find(FName(*(Role + (Sex == TEXT("f") ? TEXT(":f") : TEXT(":m")))));
    int32 Index = Uniform ? *Uniform : Pick.Num() ? Pick[FMath::Abs(Seed) % Pick.Num()] : FMath::Abs(Seed) % Wearable.Num();
    // Today's outfit: another tomorrow, the same one whenever they are met today.
    if (const TArray<int32>* Looks = LooksOf.Find(Index)) Index = (*Looks)[Chosen(Seed, GameDay, 7) % Looks->Num()];
    AKerbsideLiveNpc* Npc = NpcPool[Slot];
    USkeletalMeshComponent* Body = Npc->GetMesh();
    while (NpcWear.Num() <= Slot) NpcWear.Add(INDEX_NONE);
    if (Body->GetSkeletalMeshAsset() != Wearable[Index])
    {
        Body->SetSkeletalMeshAsset(Wearable[Index]);
        const bool Own = WearClips.IsValidIndex(Index) && WearClips[Index].IsValid();
        // The app's crowd walks on its own clips (Pace); a mannequin on the animation Blueprint.
        Body->SetRelativeRotation(FRotator(0.f, Own ? CrowdYawOffset : PersonYawOffset, 0.f));
        Body->SetRelativeLocation(FVector(0.f, 0.f, (WearSole.IsValidIndex(Index) ? WearSole[Index] : 0.f) - Npc->GetCapsuleComponent()->GetUnscaledCapsuleHalfHeight()));
        if (Own)
        {
            Body->SetAnimInstanceClass(UKerbsideGaitAnim::StaticClass());
            if (UKerbsideGaitAnim* Gait = Cast<UKerbsideGaitAnim>(Body->GetAnimInstance()))
            {
                Gait->Clips = WearClips[Index];
                Gait->Start = static_cast<float>(FMath::Abs(Seed) % 997) * .013f;
            }
        }
        else if (AnimClass) Body->SetAnimInstanceClass(AnimClass);
    }
    NpcWear[Slot] = Index;
    Dye(Body, Index, Seed);
    // (Another player, should the city ever hold one: as they made themselves, KerbsideWho.h.)
    if (UKerbsideWho* Who = UKerbsideWho::In(GetWorld())) Who->ShowOther(Body, Str(Look, TEXT("player")));
    Npc->SetActorHiddenInGame(false);
    Body->SetComponentTickEnabled(true);
    NpcUsed[Slot] = true;
    return Slot;
}

void AKerbsideLiveCity::FreeNpc(int32 Slot)
{
    if (!NpcPool.IsValidIndex(Slot) || !NpcPool[Slot]) return;
    NpcUsed[Slot] = false;
    HoldPhone(Slot, false);
    if (UKerbsideShopFloor* Shop = UKerbsideShopFloor::In(GetWorld())) Shop->HangOn(Slot, NpcPool[Slot]->GetMesh(), -1.f);
    HoldPistol(Slot, false);
    NpcPool[Slot]->SetActorHiddenInGame(true);
    NpcPool[Slot]->GetCapsuleComponent()->SetCollisionEnabled(ECollisionEnabled::NoCollision);
    NpcPool[Slot]->GetMesh()->SetComponentTickEnabled(false);
    if (UKerbsideLiveMovement* Move = NpcPool[Slot]->LiveMovement()) Move->Drive(FVector::ZeroVector);
}
