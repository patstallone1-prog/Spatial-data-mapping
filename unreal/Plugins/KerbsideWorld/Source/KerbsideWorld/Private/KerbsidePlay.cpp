#include "KerbsidePlay.h"

#include "KerbsideAble.h"
#include "KerbsideKitchen.h"
#include "KerbsideMenu.h"
#include "KerbsideVault.h"
#include "KerbsideMoves.h"
#include "Camera/CameraComponent.h"
#include "Components/AudioComponent.h"
#include "Components/BoxComponent.h"
#include "Components/CapsuleComponent.h"
#include "Components/PointLightComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/Canvas.h"
#include "Engine/Engine.h"
#include "Engine/Font.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/PlayerController.h"
#include "GameFramework/SpringArmComponent.h"
#include "HttpModule.h"
#include "Interfaces/IHttpRequest.h"
#include "Interfaces/IHttpResponse.h"
#include "KerbsideArms.h"
#include "KerbsideChoices.h"
#include "KerbsideBike.h"
#include "KerbsideCarContact.h"
#include "KerbsideCarMarks.h"
#include "KerbsideCornerMap.h"
#include "KerbsideCourt.h"
#include "KerbsideCrime.h"
#include "KerbsideGapLog.h"
#include "KerbsideGlass.h"
#include "KerbsideHoops.h"
#include "KerbsideJson.h"
#include "KerbsideLiveCity.h"
#include "KerbsideShopFloor.h"
#include "KerbsideWork.h"
#include "KerbsideHomeEditor.h"
#include "KerbsideTutorial.h"
#include "KerbsideRace.h"
#include "KerbsideWorldActors.h"
#include "Kismet/GameplayStatics.h"
#include "Materials/MaterialInterface.h"
#include "Misc/FileHelper.h"
#include "Misc/PackageName.h"
#include "Sound/SoundAttenuation.h"
#include "Sound/SoundWave.h"
#include "Sound/SoundWaveProcedural.h"

using namespace KerbsideJson;

namespace
{
    const TCHAR* SoundFolder = TEXT("/Game/KerbsideRuntime/Sounds");
    //: A steady sound comes in and goes out in this long (s); docs/city/sound-levels.mjs.
    constexpr float FadeInS = .9f, FadeOutS = .7f, GlideS = .2f;
    //: Recorded lines: eight-bit mu-law at this rate (tools/npc-voices/publish.py).
    constexpr int32 VoiceHz = 24000;
    //: A box (a door, a stretcher, a lamp) follows its next place over this long (s).
    constexpr float BoxGlideS = .12f;
    //: How near a parked car or a stood bus must be to get into it (cm), from its sides.
    constexpr float BoardCm = 220.f;
    constexpr int32 HintsMost = 6;

    int16 FromUlaw(uint8 B)
    {
        B = ~B;
        const int32 Mantissa = ((B & 0x0f) << 3) + 0x84, Value = (Mantissa << ((B & 0x70) >> 4)) - 0x84;
        return static_cast<int16>((B & 0x80) ? -Value : Value);
    }
}

// ---- the car ---------------------------------------------------------------------------------

AKerbsideCar::AKerbsideCar()
{
    PrimaryActorTick.bCanEverTick = true;
    AutoPossessAI = EAutoPossessAI::Disabled;
    Body = CreateDefaultSubobject<UBoxComponent>(TEXT("Body"));
    RootComponent = Body;
    Body->SetCollisionEnabled(ECollisionEnabled::QueryAndPhysics);
    Body->SetCollisionObjectType(ECC_Pawn);
    Body->SetCollisionResponseToAllChannels(ECR_Ignore);
    Body->SetCollisionResponseToChannel(ECC_WorldStatic, ECR_Block);
    Body->SetCollisionResponseToChannel(ECC_WorldDynamic, ECR_Block);
    // (People are met by the city's rules, which say what comes of it; they are no wall to a car.
    //  On foot you do not walk through it.)
    Body->SetCollisionResponseToChannel(ECC_Pawn, ECR_Ignore);
    Boom = CreateDefaultSubobject<USpringArmComponent>(TEXT("Boom"));
    Boom->SetupAttachment(Body);
    Boom->TargetArmLength = 680.f;
    Boom->ProbeChannel = ECC_Visibility;   // (walls, not the car behind you in the traffic)
    Boom->SocketOffset = FVector(0.f, 0.f, 170.f);
    Boom->bEnableCameraRotationLag = true;
    Boom->CameraRotationLagSpeed = 5.f;
    Boom->bInheritRoll = false;
    Camera = CreateDefaultSubobject<UCameraComponent>(TEXT("Camera"));
    Camera->SetupAttachment(Boom);
    Camera->SetRelativeRotation(FRotator(-6.f, 0.f, 0.f));
    Sprung = CreateDefaultSubobject<USceneComponent>(TEXT("Sprung"));
    Pressed = CreateDefaultSubobject<USceneComponent>(TEXT("Pressed"));
    Pressed->SetupAttachment(Body);
    Sprung->SetupAttachment(Pressed);
}

void AKerbsideCar::Wear(const AKerbsideLiveCity::FTaken& Of, UMaterialInterface* LetterMaterial)
{
    const FVector Size = Of.Box.GetSize();
    HalfLong = FMath::Max(80.f, static_cast<float>(FMath::Max(Size.X, Size.Y)) * .5f);
    HalfWide = FMath::Max(40.f, static_cast<float>(FMath::Min(Size.X, Size.Y)) * .5f);
    const float High = FMath::Max(100.f, static_cast<float>(Size.Z));
    // (Off the road by a kerb and a slope's worth: the street is stood on, not run into.)
    const float Under = 42.f, Half = FMath::Max(25.f, (High - Under) * .5f);
    Body->SetBoxExtent(FVector(HalfLong, HalfWide, Half));
    Stands = FTransform(FRotator(0.f, Of.Turn, 0.f), FVector(0.f, 0.f, -(Under + Half)));
    // Looked at from over its roof, and further back from a long one.
    const FVector2D From = SeenFrom(HalfLong, High);
    Boom->TargetArmLength = static_cast<float>(From.X);
    Boom->SocketOffset = FVector(0.f, 0.f, static_cast<float>(From.Y) - Under - Half);
    Camera->SetRelativeRotation(FRotator(-FMath::Lerp(8.f, 12.f, FMath::Clamp((High - 150.f) / 150.f, 0.f, 1.f)), 0.f, 0.f));
    Wheels = Of.Wheels;
    Drive = Of.Drive;
    Dmg = Of.Dmg;
    Bonnet = AKerbsideLiveCity::BonnetOf(Of.Box) * Stands;
    for (UStaticMesh* Mesh : Of.Meshes)
    {
        UStaticMeshComponent* Part = NewObject<UStaticMeshComponent>(this);
        // (Its wheels stay on the street; the rest leans.)
        Part->SetupAttachment(Wheels.IsValidIndex(Parts.Num()) && Wheels[Parts.Num()].Radius > 0.f ? Pressed.Get() : Sprung.Get());
        Part->SetStaticMesh(Mesh);
        Part->SetRelativeTransform(Stands);
        Part->SetCollisionEnabled(ECollisionEnabled::NoCollision);
        Part->SetCustomPrimitiveDataVector3(0, FVector(Of.Paint.R, Of.Paint.G, Of.Paint.B));
        Part->RegisterComponent();
        Parts.Add(Part);
    }
    AKerbsideLiveCity::Letter(this, Sprung, Stands, Of, LetterMaterial, Letters);
    Dress();
    // (Read now, to be there when they are wanted.)
    if (AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld())) for (const TCHAR* Name : { TEXT("crash-1"), TEXT("crash-2"), TEXT("metal-1"), TEXT("metal-3"), TEXT("car_skid-2") }) Play->Wave(Name);
}

void AKerbsideCar::Dress()
{
    AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    if (UKerbsideCarMarks* Marks = UKerbsideCarMarks::In(GetWorld()))
    {
        Marks->Show(Play ? Play->City.Get() : nullptr, Id, Dmg, Parts, [this](int32 I) { return Wheels.IsValidIndex(I) && Wheels[I].Radius > 0.f; }, Shown);
        Marks->Smoke(Pressed, Bonnet, Smoking, Puffs);
    }
}

void AKerbsideCar::Ail(int32 InDmg, float InPace, float InPull, float InSmoke, float InLoud)
{
    if (InLoud >= 0.f) Loud = FMath::Min(InLoud, 1.f);
    Dmg = InDmg; Pace = FMath::Clamp(InPace, .2f, 1.f); Pull = FMath::Clamp(InPull, -.4f, .4f); Smoking = InSmoke;
    Dress();
}

FKerbsideBody2D AKerbsideCar::Lies() const
{
    FKerbsideBody2D Out;
    Out.At = FVector2D(GetActorLocation()); Out.Ahead = FVector2D(GetActorForwardVector()).GetSafeNormal(); Out.Velocity = Over(Out.Ahead);
    Out.Spin = Going.Turn; Out.Kg = Drive.Kg; Out.HalfLong = HalfLong; Out.HalfWide = HalfWide - (HalfWide > 60.f ? FKerbsideContact::Mirror : 0.0);
    return Out;
}

void AKerbsideCar::Struck(const FKerbsideBody2D& After)
{
    Goes(After.Velocity, After.Ahead);
    Going.Turn = static_cast<float>(FMath::Clamp(After.Spin, -3.2, 3.2));
    SinceLook = 2.f;
}

void AKerbsideCar::Met(const FHitResult& Hit, const FVector2D& Came)
{
    const double Now = GetWorld()->GetTimeSeconds();
    const UPrimitiveComponent* What = Hit.GetComponent();
    FVector2D Into = FVector2D(Hit.ImpactNormal).GetSafeNormal();
    // (A ramp, a kerb: it is ridden up, not run into.)
    if (Into.IsNearlyZero() || FMath::Abs(Hit.ImpactNormal.Z) > .7) { Going.Speed *= .9f; return; }
    if (FVector2D::DotProduct(Into, FVector2D(GetActorLocation()) - FVector2D(Hit.ImpactPoint)) < 0.0) Into = -Into;
    FKerbsideBody2D Me = Lies(), Them;
    Me.Velocity = Came; Them.bFixed = true;
    const FVector2D Right(-Me.Ahead.Y, Me.Ahead.X);
    // Where on it: the middle of its front, not whichever corner the sweep found first; at a slant a wall is met by a corner.
    FVector2D Where(Hit.ImpactPoint);
    const double Face = FVector2D::DotProduct(Into, Me.Ahead);
    if (FMath::Abs(Face) > .8)
        Where = Me.At - Me.Ahead * FMath::Sign(Face) * Me.HalfLong + Right * (FMath::Abs(Face) < .985 ? FVector2D::DotProduct(Into, Right) > 0.0 ? -Me.HalfWide : Me.HalfWide : 0.0);
    // A pole or a wall: a wall goes on to both sides of where it was met.
    bool bPost = true;
    const FVector2D Along(-Into.Y, Into.X);
    FCollisionQueryParams Params(SCENE_QUERY_STAT(KerbsideCarMet), false, this);
    FCollisionObjectQueryParams Of(ECC_WorldStatic); Of.AddObjectTypesToQuery(ECC_WorldDynamic);
    for (const double Side : { -38.0, 38.0 })
    {
        FHitResult Beside;
        const FVector2D P = FVector2D(Hit.ImpactPoint) + Along * Side;
        if (GetWorld()->LineTraceSingleByObjectType(Beside, FVector(P + Into * 40.0, Hit.ImpactPoint.Z), FVector(P - Into * 45.0, Hit.ImpactPoint.Z), Of, Params)) { bPost = false; break; }
    }
    if (bPost) Where = FVector2D(Hit.ImpactPoint);
    double Closing = 0.0;
    if (!FKerbsideContact::Blow(Me, Them, Where, Into, Closing)) return;
    // (Against the same thing still, a moment on: it is leant on, not struck again.)
    const bool bSame = MetWhat.Get() == What && Now - MetAt < .5;
    const FVector2D Slip = Came - Into * FVector2D::DotProduct(Came, Into);
    Struck(Me); Going.Foot.Gas *= .3f;
    MetWhat = What; MetCar.Reset(); MetAt = Now;
    if (bSame && Closing <= 250.0 && !(Slip.Size() > 150.0 && Now - ToldAt > .5)) return;
    Say(bPost ? TEXT("post") : TEXT("wall"), FString(), nullptr, Where, static_cast<float>(Hit.ImpactPoint.Z), Into, Closing, Slip, Came);
}

void AKerbsideCar::AmongCars(FVector2D& At, FVector2D& Ahead, float Dt)
{
    AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    AKerbsideLiveCity* City = Play ? Play->City.Get() : nullptr;
    const FVector Here = GetActorLocation(); const double Foot0 = Here.Z - 42.0 - Body->GetUnscaledBoxExtent().Z;
    TArray<FString> Ids; TArray<FKerbsideBody2D> Others; TArray<FKerbsideMet> Mets; TArray<AKerbsideCar*> Cars;
    if (City)
    {
        // (The engine's sweep is for what stands: the city's cars are this one's. And they are where they are for this tick before it goes.)
        if (!bAfterCity) { bAfterCity = true; AddTickPrerequisiteActor(City); Body->IgnoreActorWhenMoving(City, true); }
        City->VehiclesNear(FVector(Here.X, Here.Y, Foot0), AKerbsideLiveCity::NearCarsCm, Ids, Others, Id);
    }
    const int32 Theirs = Others.Num();
    for (TActorIterator<AKerbsideCar> It(GetWorld()); It; ++It)
        if (*It != this && FVector::DistSquared(It->GetActorLocation(), Here) < FMath::Square(AKerbsideLiveCity::NearCarsCm)) { Body->IgnoreActorWhenMoving(*It, true); Cars.Add(*It); Others.Add(It->Lies()); }
    if (!Others.Num()) return;
    const FVector2D Was(Here);
    FKerbsideBody2D Me = Lies(); Me.Velocity = Over(Ahead);
    const FVector2D Came = Me.Velocity;
    FKerbsideContact::Go(Me, Ahead, At - Was, Dt, Others, Mets);
    if (!Mets.Num()) return;
    At = Me.At; Ahead = Me.Ahead; Struck(Me);
    const double Now = GetWorld()->GetTimeSeconds();
    for (const FKerbsideMet& M : Mets)
    {
        AKerbsideCar* Other = M.Other >= Theirs ? Cars[M.Other - Theirs] : nullptr;
        const FString Which = Other ? Other->Id : Ids[M.Other];
        if (Others[M.Other].bPushed) { if (Other) { Other->SetActorLocation(FVector(Others[M.Other].At, Other->GetActorLocation().Z)); Other->Struck(Others[M.Other]); } else City->Shove(Which, Others[M.Other]); }
        if (M.Closing > 60.0) Going.Foot.Gas *= .3f;
        const bool bSame = MetCar == Which && Now - MetAt < .5;
        MetCar = Which; MetWhat.Reset(); MetAt = Now;
        if (!bSame || M.Closing > 250.0 || (M.Slip.Size() > 150.0 && Now - ToldAt > .5)) Say(TEXT("car"), Which, Other, M.Where, static_cast<float>(Foot0) + 55.f, M.Into, M.Closing, M.Slip, Came);
    }
}

void AKerbsideCar::Say(const TCHAR* What, const FString& Which, const AKerbsideCar* Other, const FVector2D& Where, float High, const FVector2D& Into, double Closing, const FVector2D& Slip, const FVector2D& Came)
{
    AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    AKerbsideLiveCity* City = Play ? Play->City.Get() : nullptr;
    if ((Closing < 80.0 && Slip.Size() < 150.0) || !City || !GetController()) return;
    ToldAt = GetWorld()->GetTimeSeconds();
    const FVector Here = GetActorLocation();
    const float Foot0 = static_cast<float>(Here.Z) - 42.f - Body->GetUnscaledBoxExtent().Z;
    const auto Lie = [](const FKerbsideBody2D& B) { return FString::Printf(TEXT("[%.3f,%.3f,%.4f]"), B.At.X / 100.0, B.At.Y / 100.0, FMath::Atan2(-B.Ahead.X, -B.Ahead.Y)); };
    FString Theirs;
    if (Other) Theirs = TEXT(",\"them\":") + Lie(Other->Lies());
    else if (!Which.IsEmpty())
    {
        // (Where it is drawn: the sidecar has it a moment further on.)
        TArray<FString> Ids; TArray<FKerbsideBody2D> Bodies; City->VehiclesNear(FVector(Here.X, Here.Y, Foot0), AKerbsideLiveCity::NearCarsCm, Ids, Bodies, Id);
        if (const int32 I = Ids.Find(Which); I != INDEX_NONE) Theirs = TEXT(",\"lies\":") + Lie(Bodies[I]);
    }
    const double Up = FMath::Clamp((High - Foot0) / 100.0, .35, 1.0);
    int32 Blow = 0;
    const bool bHeard = Bend(FCString::Strcmp(What, TEXT("post")) == 0, Which, Other, Where, Up, Into, Closing, Slip, Blow);
    TWeakObjectPtr<AKerbsideCar> Self(this);
    City->Ask(FString::Printf(TEXT("{\"act\":\"crash\",\"n\":%d,\"what\":\"%s\",\"id\":%s,\"at\":[%.3f,%.3f,%.3f],\"way\":[%.4f,%.4f],\"v\":%.3f,\"slip\":[%.3f,%.3f],\"me\":%s,\"own\":%.2f,\"heard\":%s%s}"), ++Blows,
        What, *Quoted(Which), Where.X / 100.0, Where.Y / 100.0, Up, Into.X, Into.Y, Closing / 100.0, Slip.X / 100.0, Slip.Y / 100.0,
        *Lie(Lies()), Came.Size() / 100.0, bHeard ? TEXT("true") : TEXT("false"), *Theirs),
        [Self, Blow](const TSharedPtr<FJsonObject>& Told)
        {
            if (!Self.IsValid() || !Told.IsValid()) return;
            const int32 Now = static_cast<int32>(Num(Told, TEXT("dmg")));
            if (UKerbsideCarMarks* Marks = UKerbsideCarMarks::In(Self->GetWorld())) Marks->Take(Self->Id, Now, Told, Blow);
            if (Now) { Self->Dmg = Now; Self->Dress(); }
        });
}

bool AKerbsideCar::Bend(bool bPost, const FString& Which, const AKerbsideCar* Other, const FVector2D& Where, double Up, const FVector2D& Into, double Closing, const FVector2D& Slip, int32& OutBlow)
{
    AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    AKerbsideLiveCity* City = Play ? Play->City.Get() : nullptr;
    UKerbsideCarMarks* Marks = UKerbsideCarMarks::In(GetWorld());
    if (!City || !Marks || !Drive.Shell.IsSet()) return false;
    const FKerbsideBody2D Me = Lies();
    FKerbsideMeeting M; M.At = Where / 100.0; M.Way = Into; M.Slip = Slip / 100.0; M.Up = Up; M.Hard = FMath::Clamp(Closing / 100.0, 0.0, 45.0); M.MyAt = Me.At / 100.0; M.MyAhead = Me.Ahead; M.bPost = bPost;
    const FKerbsideCarShell* Theirs = Other ? (Other->Drive.Shell.IsSet() ? &Other->Drive.Shell : nullptr) : Which.IsEmpty() ? nullptr : City->ShellOf(Which);
    if (Theirs)
    {
        FKerbsideBody2D It;
        if (Other) It = Other->Lies();
        else { TArray<FString> Ids; TArray<FKerbsideBody2D> Bodies; City->VehiclesNear(GetActorLocation(), AKerbsideLiveCity::NearCarsCm, Ids, Bodies, Id); if (const int32 I = Ids.Find(Which); I != INDEX_NONE) It = Bodies[I]; else Theirs = nullptr; }
        M.TheirAt = It.At / 100.0; M.TheirAhead = It.Ahead;
    }
    // (Something with no body of a car's: a bicycle. The sidecar alone says what comes of that.)
    if (!Theirs && !Which.IsEmpty()) return false;
    FKerbsideLanded OnMine, OnTheirs;
    if (!FKerbsideCarCrush::Meet(M, Drive.Shell, Theirs, OnMine, OnTheirs)) return false;
    OutBlow = Marks->Blow(Id, Drive.Shell, OnMine, M.Hard);
    Dress();
#if !UE_BUILD_SHIPPING
    if (OnBlow) OnBlow(this);
#endif
    if (Theirs) { Marks->Blow(Which, *Theirs, OnTheirs, M.Hard); if (Other) const_cast<AKerbsideCar*>(Other)->Dress(); else City->DressNow(Which); }
    if (const double Deep = FMath::Min(OnMine.Depth + OnTheirs.Depth, .7) * 100.0; Deep > 1.5)
    {
        PressBy = GetActorTransform().InverseTransformVectorNoScale(FVector(-Into * Deep, 0.0)); PressBy.Z = 0.0;
        // (Struck again while it was still pressed on: from there, and not from the start.)
        PressFrom = Pressed->GetRelativeLocation();
        PressTakes = FKerbsideCarCrush::Takes(Deep / 100.0, M.Hard); PressFor = 1e-4;
    }
    USoundWave* Sound = M.Hard > 6.0 ? Play->Wave(FMath::RandBool() ? TEXT("crash-1") : TEXT("crash-2")) : Play->Wave(FMath::RandBool() ? TEXT("metal-1") : TEXT("metal-3"));
    if (!Sound) return false;
    UGameplayStatics::PlaySound2D(this, Sound, Loud * static_cast<float>(FMath::GetMappedRangeValueClamped(FVector2D(1.0, 14.0), FVector2D(.35, 1.3), M.Hard)), FMath::FRandRange(.94f, 1.06f));
    return true;
}

void AKerbsideCar::Press(float Dt)
{
    if (PressFor <= 0.0) return;
    constexpr double Stays = .12, Off = .8;
    PressFor += Dt;
    const double Back = 1.0 - FMath::SmoothStep(PressTakes + Stays, PressTakes + Stays + Off, PressFor);
    const FVector In = FMath::Lerp(PressFrom, PressBy, FKerbsideCarCrush::Share(PressFor, PressTakes));
    if (PressFor > PressTakes + Stays + Off) PressFor = 0.0;
    Pressed->SetRelativeLocation(In * (PressFor > 0.0 ? Back : 0.0));
}

FVector2D AKerbsideCar::SeenFrom(float HalfLongCm, float HighCm)
{
    // (A family car: seven meters back and three up, where it was 2.6 up to 1.4.0. A box truck: nine and a half back, and nearly five up.)
    return FVector2D(680.0 + FMath::Max(0.f, HalfLongCm - 240.f) * 1.7, HighCm + 155.0 + FMath::Max(0.f, HighCm - 150.f) * .25);
}

bool AKerbsideCar::StandOn(const TOptional<float>& F, const TOptional<float>& B, const TOptional<float>& R, const TOptional<float>& L, float Rise, float Tilt, float (&Out)[4])
{
    if (!F && !B && !R && !L) return false;
    const float Middle = F && B ? (*F + *B) * .5f : F ? *F - Rise * .5f : B ? *B + Rise * .5f : R && L ? (*R + *L) * .5f : R ? *R + Tilt * .5f : *L - Tilt * .5f;
    Out[0] = F ? *F : B ? *B + Rise : Middle + Rise * .5f;
    Out[1] = B ? *B : F ? *F - Rise : Middle - Rise * .5f;
    Out[2] = R ? *R : L ? *L - Tilt : Middle - Tilt * .5f;
    Out[3] = L ? *L : R ? *R + Tilt : Middle + Tilt * .5f;
    return true;
}

FVector AKerbsideCar::GetVelocity() const
{
    return Body ? Body->GetComponentVelocity() : FVector::ZeroVector;
}

#if !UE_BUILD_SHIPPING
// (The pedals held for you: see Kerbside.Hurt. While they are, a parked car is not locked.)
static TAutoConsoleVariable<FString> HeldPedals(TEXT("Kerbside.Drive"), TEXT(""), TEXT("gas and wheel, -1..1, and 1 for the hand brake (pictures only)"));
TFunction<void(AKerbsideCar*)> AKerbsideCar::OnBlow;
#endif

#if !UE_BUILD_SHIPPING
// "Kerbside.Drive <gas> <wheel>": the pedals held for you. "Kerbside.Hurt <file>": cars with what the file says on them, in a row ahead
// (a line each: model, #paint, turned so many degrees, its marks as the sidecar sends them, its smoke; tools/dev/car_damage.mjs --rows). Both
// for the picture tour only.
static FAutoConsoleCommandWithWorldAndArgs HurtRow(TEXT("Kerbside.Hurt"), TEXT("damaged cars in a row ahead (pictures only)"), FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
{
    AKerbsidePlay* Play = AKerbsidePlay::In(World); AKerbsideLiveCity* City = Play ? Play->City.Get() : nullptr; UKerbsideCarMarks* Marks = UKerbsideCarMarks::In(World);
    const APlayerController* PC = World ? World->GetFirstPlayerController() : nullptr; const APawn* Me = PC ? PC->GetPawn() : nullptr; TArray<FString> Lines;
    for (TActorIterator<AKerbsideCar> It(World); It; ++It) if (It->Id.StartsWith(TEXT("example:"))) It->Destroy();
    if (!City || !Marks || !Me || !Args.Num() || !FFileHelper::LoadFileToStringArray(Lines, *Args[0])) return;
    const FRotator Way(0.f, Me->GetActorRotation().Yaw, 0.f); const FVector Ahead = Way.Vector(), Right = FRotationMatrix(Way).GetUnitAxis(EAxis::Y); const float Apart = Args.Num() > 1 ? FCString::Atof(*Args[1]) : 330.f;
    for (int32 I = 0; I < Lines.Num(); ++I)
    {
        TArray<FString> P; AKerbsideLiveCity::FTaken Of; FLinearColor Colour;
        if (Lines[I].ParseIntoArrayWS(P) < 3 || !Paint(P[1], Colour) || !City->ExampleOf(FName(*P[0]), Colour, Of)) { UE_LOG(LogTemp, Warning, TEXT("Kerbside hurt: line %d is no car"), I); continue; }
        Of.Id += FString::Printf(TEXT(":%d"), I); Of.Dmg = P.Num() > 3 ? I + 1 : 0;
        if (Of.Dmg) { const TSharedRef<FJsonObject> Told = MakeShared<FJsonObject>(); Told->SetStringField(TEXT("row"), P[3]); Marks->Take(Of.Id, Of.Dmg, Told); }
        FActorSpawnParameters Params; Params.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AlwaysSpawn; Params.ObjectFlags |= RF_Transient;
        const FVector At = Me->GetActorLocation() + Ahead * 700.f + Right * ((I - (Lines.Num() - 1) * .5f) * Apart);
        if (AKerbsideCar* Car = World->SpawnActor<AKerbsideCar>(AKerbsideCar::StaticClass(), FTransform(FRotator(0.f, Way.Yaw + FCString::Atof(*P[2]), 0.f), At + FVector(0.0, 0.0, 20.0)), Params)) { Car->Id = Of.Id; Car->Wear(Of, City->PlayMaterial.LoadSynchronous()); if (P.Num() > 4) Car->Ail(Of.Dmg, 1.f, 0.f, FCString::Atof(*P[4])); }
    }
}));
#endif

void AKerbsideCar::Tick(float DeltaSeconds)
{
    Super::Tick(DeltaSeconds);
    const float Dt = FMath::Min(DeltaSeconds, .05f);
    const APlayerController* Player = Cast<APlayerController>(GetController());
    FKerbsideHands Do;
    float& Throttle = Do.Forward; float& Brake = Do.Back; float& Steer = Do.Steer;
    Do.bHold = !Player;
    const float Speed = Going.Speed;
    if (Player)
    {
        const auto Down = [Player](const FKey& A, const FKey& B) { return Player->IsInputKeyDown(A) || Player->IsInputKeyDown(B) ? 1.f : 0.f; };
        Throttle = Down(EKeys::W, EKeys::Up); Brake = Down(EKeys::S, EKeys::Down);
        Steer = Down(EKeys::D, EKeys::Right) - Down(EKeys::A, EKeys::Left);
        Do.bHandbrake = Player->IsInputKeyDown(EKeys::SpaceBar);
#if !UE_BUILD_SHIPPING
        if (TArray<FString> Held; HeldPedals.GetValueOnGameThread().ParseIntoArrayWS(Held) >= 2) { const float Gas = FCString::Atof(*Held[0]); Throttle = FMath::Max(0.f, Gas); Brake = FMath::Max(0.f, -Gas); Steer = FCString::Atof(*Held[1]); Do.bHandbrake = Held.Num() > 2 && FCString::Atof(*Held[2]) > 0.f; }
#endif
        if (UKerbsideRace::Holds(GetWorld())) Do.bHold = true;   // (at the line, before "Go")
        // Short of the end of the map it brakes by itself, whatever the pedal says (AKerbsideWorldEdge).
        if (const TActorIterator<AKerbsideWorldEdge> Edge(GetWorld()); Edge && Edge->Tiles.Num())
        {
            const float Way = FMath::Abs(Speed) > 30.f ? FMath::Sign(Speed) : Brake > 0.f ? -1.f : 1.f;
            if (!Edge->Holds(FVector2D(GetActorLocation() + GetActorForwardVector() * Way * UKerbsideRace::StoppingCm(GetWorld(), FMath::Abs(Speed)))) && (Throttle > 0.f || Brake > 0.f || FMath::Abs(Speed) > 30.f))
            {
                Do.bHold = true;
                if (FMath::Abs(Speed) < 60.f) Edge->Say();
            }
        }
        // Nor on to ground that is still being read: it stands and goes on when that is in.
        const float Way = FMath::Abs(Speed) > 30.f ? FMath::Sign(Speed) : Brake > 0.f ? -1.f : 1.f;
        if ((Throttle > 0.f || Brake > 0.f || FMath::Abs(Speed) > 30.f)
            && AKerbsideWalker::IsComingAhead(GetWorld(), GetActorLocation(), FVector2D(GetActorForwardVector()) * Way, AKerbsideWorldEdge::StoppingCm(FMath::Abs(Speed)))) Do.bHold = true;
    }
    // (Left standing it looks once a second: a street that came in after it, or was changed, had it sunk for good.)
    else if (bStood && Speed == 0.f && FMath::Abs(Going.Slide) < 1.f && FMath::Abs(Going.Turn) < .02f) { if ((SinceLook += Dt) < 1.f) return; SinceLook = 0.f; }
    // (What is wrong with it: less of its speed and its pull, and the wheel has to be held against the side that was hit.)
    FKerbsideCarDrive Does = Player ? UKerbsideAble::Driven(GetWorld(), Drive) : Drive;   // (how well you drive: docs/221-abilities.md)
    Does.TopCm *= Pace; Does.PushCm *= Pace; Does.PowerCm *= Pace;
    Do.Pull = Pull;
    const float Wheelbase = HalfLong * 1.2f;
    FKerbsideCarHandling::Step(Going, Do, Wheelbase, Dt, Does);
    float Yaw = GetActorRotation().Yaw + FMath::RadiansToDegrees(Going.Turn) * Dt;
    FVector2D Ahead(FMath::Cos(FMath::DegreesToRadians(Yaw)), FMath::Sin(FMath::DegreesToRadians(Yaw)));
    const FVector2D Was(GetActorLocation());
    FVector2D At = Was + Over(Ahead) * Dt;
    AmongCars(At, Ahead, Dt);
    Yaw = static_cast<float>(FMath::RadiansToDegrees(FMath::Atan2(Ahead.Y, Ahead.X)));
    const FVector2D Right(-Ahead.Y, Ahead.X);
    // On its four wheels: up and down with the street, its nose and sides with it.
    const float Deep = 42.f + Body->GetUnscaledBoxExtent().Z, Feet = GetActorLocation().Z - Deep;
    const auto Under = [&](const FVector2D& P, float Up = 160.f) { float Found = 0.f; return AKerbsideLiveCity::FindGround(GetWorld(), FVector(P, Feet + Up), Up + 260.f, Found) ? TOptional<float>(Found) : TOptional<float>(); };
    float Z = Feet, On[4];
    const float Long = HalfLong * 1.2f, Wide = HalfWide * 1.6f, Rise = Long * FMath::Tan(FMath::DegreesToRadians(Pitch)), Tilt = Wide * FMath::Tan(FMath::DegreesToRadians(Roll));
    TOptional<float> Of[4] = { Under(At + Ahead * Long * .5f), Under(At - Ahead * Long * .5f), Under(At + Right * Wide * .5f), Under(At - Right * Wide * .5f) };
    // (A wheel that much lower than the one across from it is over a wall's edge or a hole, not on a street.)
    for (int32 I = 0; I < 4; I += 2) if (Of[I] && Of[I + 1] && FMath::Abs(*Of[I] - *Of[I + 1]) > (I ? Wide : Long) * .5f) Of[*Of[I] < *Of[I + 1] ? I : I + 1].Reset();
    bool bOn = StandOn(Of[0], Of[1], Of[2], Of[3], Rise, Tilt, On);
    // (Nothing under any wheel, with you in it: under the street already. It never came up again.)
    if (!bOn && Player) if (const TOptional<float> Over = Under(At, 1200.f)) { for (float& O : On) O = *Over; bOn = true; bStood = false; }
    if (bOn)
    {
        const float WantPitch = FMath::Clamp(FMath::RadiansToDegrees(FMath::Atan2(On[0] - On[1], Long)), -22.f, 22.f), WantRoll = FMath::Clamp(FMath::RadiansToDegrees(FMath::Atan2(On[3] - On[2], Wide)), -14.f, 14.f);
        // (On the brow of a hill the street under its middle is higher than between its wheels.)
        const TOptional<float> Middle = Under(At);
        const float Want = FMath::Max((On[0] + On[1]) * .5f, Middle ? *Middle - 12.f : -UE_BIG_NUMBER);
        Pitch = bStood ? FMath::FInterpTo(Pitch, WantPitch, Dt, 18.f) : WantPitch;
        Roll = bStood ? FMath::FInterpTo(Roll, WantRoll, Dt, 14.f) : WantRoll;
        Z = bStood ? AKerbsideLiveCity::OnWheels(Feet, Want, (On[0] - On[1]) / Long, Going.Speed * Dt, Dt, 14.f) : Want;
        bStood = true;
        // (Nor either end of it, while its nose is still coming up or down to the street.)
        const float Up = Long * .5f * FMath::Tan(FMath::DegreesToRadians(Pitch));
        Z += FMath::Clamp(FMath::Max(On[0] - Up, On[1] + Up) - Z - AKerbsideLiveCity::SinkCm, 0.f, 40.f);
    }
    // (Not even that: on as the street went, not straight into the hill.)
    else if (bStood) Z = Feet + Rise / Long * Going.Speed * Dt;
#if !UE_BUILD_SHIPPING
    // (Measured: how deep each axle is in the street under it, and how often there was none, once every two seconds of driving.)
    static float For = 0.f, Worst = 0.f, Fastest = 0.f, Steepest = 0.f; static int32 Lost = 0;
    if (Player && FMath::Abs(Speed) > 30.f)
    {
        For += Dt; Lost += !bOn; Fastest = FMath::Max(Fastest, FMath::Abs(Speed)); Steepest = FMath::Max(Steepest, FMath::Abs(Pitch));
        const float Up = Long * .5f * FMath::Tan(FMath::DegreesToRadians(Pitch));
        if (Of[0]) Worst = FMath::Max(Worst, *Of[0] - Z - Up);
        if (Of[1]) Worst = FMath::Max(Worst, *Of[1] - Z + Up);
        if (For > 2.f) { UE_LOG(LogTemp, Display, TEXT("Kerbside car: worst %.0f cm in the street, up to %.0f km/h, %.0f degrees, no street in %d frames, at %.0f %.0f %.0f"), Worst, Fastest * .036f, Steepest, Lost, At.X, At.Y, Z); For = Worst = Fastest = Steepest = 0.f; Lost = 0; }
    }
#endif
    FHitResult Hit;
    const FVector Before = GetActorLocation();
    SetActorLocationAndRotation(FVector(At, Z + Deep), FRotator(Pitch, Yaw, Roll), true, &Hit);
    if (Hit.bBlockingHit && !Hit.bStartPenetrating)
    {
        Met(Hit, Over(Ahead));
        // (On along it with what is left of this frame: a wall met at a slant is scraped along, not stuck to.)
        const FVector2D Left = (FVector2D(At) - FVector2D(Before)) * (1.0 - Hit.Time), N = FVector2D(Hit.ImpactNormal).GetSafeNormal(), On2 = Left - N * FVector2D::DotProduct(Left, N) + N * .4;
        SetActorLocation(GetActorLocation() + FVector(On2, 0.0), true);
    }
    else if (Hit.bStartPenetrating && Hit.Component.IsValid())
    {
        // (In something that stands, and going further in -- the engine says so only then: out of it the way it says, not on through it. Where it
        //  says none, or only up, that is the street or a step: let go of it, not held for good.)
        const FVector2D Out = FVector2D(Hit.Normal).GetSafeNormal(), Step = At - FVector2D(Before), Clear = Out * (FMath::Min(static_cast<double>(Hit.PenetrationDepth), 250.0 * Dt) + .4);
        const bool bOut = !Out.IsNearlyZero() && FMath::Abs(Hit.Normal.Z) < .7 && FVector2D::DotProduct(Step, Out) < 0.0;
        if (bOut) { const FVector2D V = Over(Ahead); Goes(V - Out * FMath::Min(0.0, FVector2D::DotProduct(V, Out)), Ahead); }
        SetActorLocationAndRotation(FVector(bOut ? FVector2D(Before) + Step - Out * FVector2D::DotProduct(Step, Out) + Clear : At, Z + Deep), FRotator(Pitch, Yaw, Roll), false);
    }
    // A wall had it stand in them after all: they make room.
    if (Player)
        if (AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld()); Play && Play->City)
        {
            TArray<FString> Ids; TArray<FKerbsideBody2D> Others; const FKerbsideBody2D Me = Lies();
            Play->City->VehiclesNear(FVector(GetActorLocation().X, GetActorLocation().Y, Z), AKerbsideLiveCity::NearCarsCm, Ids, Others, Id);
            for (int32 I = 0; I < Ids.Num(); ++I) if (FKerbsideContact::Give(Me, Others[I])) Play->City->Put(Ids[I], Others[I].At);
        }
    // What the city is told of its speed, and its brake lamps.
    // Its wheels roll as far as it went, and its front ones are where the steering has them.
    Rolled += static_cast<float>(FVector::DotProduct(GetActorLocation() - Before, GetActorForwardVector()));
    for (int32 I = 0; I < Wheels.Num() && I < Parts.Num(); ++I)
        if (Wheels[I].Radius > 0.f && Parts[I]) Parts[I]->SetRelativeTransform(AKerbsideLiveCity::WheelTurn(Wheels[I], FMath::Fmod(Rolled / Wheels[I].Radius, UE_TWO_PI), Going.Front) * Stands);
    Body->SetCollisionObjectType(Player ? ECC_Pawn : ECC_WorldDynamic);   // (one left standing is run into; people and you meet it as before)
    Body->ComponentVelocity = Dt > 0.f ? (GetActorLocation() - Before) / Dt : FVector::ZeroVector;
    for (UStaticMeshComponent* Part : Parts) if (Part) Part->SetCustomPrimitiveDataFloat(4, Going.Foot.Brake > 0.f || Do.bHold || Do.bHandbrake ? 1.f : 0.f);
    // It leans out of a bend and dips on the brake, by how high its weight is, about where its wheels stand.
    const float High = Drive.HighCm / 54.f;
    const FRotator Lean(FMath::Clamp(Going.Ahead * .0016f * High, -2.4f, 2.f), 0.f, FMath::Clamp(Going.Aside * -.0026f * High, -5.f, 5.f));
    const FVector Foot0(0.f, 0.f, 25.f - Deep);
    Sprung->SetRelativeLocationAndRotation(Foot0 - Lean.RotateVector(Foot0), Lean);
    // Sliding, one looks where it goes and not only where its nose points.
    const float Aim = Going.Speed > 300.f ? FMath::Clamp(FMath::RadiansToDegrees(FMath::Atan2(Going.Slide - Going.Turn * Wheelbase * Drive.Nose, Going.Speed)) * .5f, -32.f, 32.f) : 0.f;
    Boom->SetRelativeRotation(FRotator(0.f, FMath::FInterpTo(static_cast<float>(Boom->GetRelativeRotation().Yaw), Aim, Dt, 4.f), 0.f));
    Press(Dt);
    Squeal();
}

void AKerbsideCar::Squeal()
{
    AKerbsidePlay* Play = GetController() ? AKerbsidePlay::In(GetWorld()) : nullptr;
    const float Slides = FMath::Max(Going.SkidBack, Going.SkidFront * .7f) * FMath::Clamp(static_cast<float>(FMath::Sqrt(FMath::Square(Going.Speed) + FMath::Square(Going.Slide))) / 900.f, 0.f, 1.f);
    Howl = FMath::FInterpTo(Howl, Play ? Slides : 0.f, GetWorld()->GetDeltaSeconds(), 9.f);
    if (Howl < .08f) { if (Tires && Tires->IsPlaying()) Tires->FadeOut(.12f, 0.f); return; }
    if (!Tires)
    {
        USoundWave* Sound = Play ? Play->Wave(TEXT("car_skid-2")) : nullptr;
        if (!Sound) return;
        Tires = NewObject<UAudioComponent>(this); Tires->bAutoActivate = false; Tires->bAllowSpatialization = false; Tires->SetSound(Sound); Tires->SetupAttachment(Body); Tires->RegisterComponent();
    }
    // (The recording is a second long: begun again a little into it, for as long as they slide.)
    if (!Tires->IsPlaying()) Tires->FadeIn(.05f, 1.f, FMath::FRandRange(0.f, .3f));
    Tires->SetVolumeMultiplier(FMath::Max(.01f, Howl * Loud)); Tires->SetPitchMultiplier(.85f + .25f * Howl);
}

// ---- what happens to you ---------------------------------------------------------------------

AKerbsidePlay::AKerbsidePlay()
{
    PrimaryActorTick.bCanEverTick = true;
    RootComponent = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));
    // Heard from where it is, and no quieter for it: how loud each is where you stand is worked out
    // already (docs/city/sound-levels.mjs), the same as in the app.
    Placement = CreateDefaultSubobject<USoundAttenuation>(TEXT("Placement"));
    Placement->Attenuation.bAttenuate = false;
    Placement->Attenuation.bSpatialize = true;
    Placement->Attenuation.bAttenuateWithLPF = false;
}

AKerbsidePlay* AKerbsidePlay::In(const UWorld* World)
{
    if (!World) return nullptr;
    const TActorIterator<AKerbsidePlay> It(World);
    return It ? *It : nullptr;
}

bool AKerbsidePlay::IsHeld() const
{
    // (In a game of basketball every key is the court's: KerbsideHoops.)
    const AKerbsideHoops* Hoops = City ? City->Hoops.Get() : nullptr;
    return bHeld || (Hoops && Hoops->IsPlaying());
}

AKerbsideWalker* AKerbsidePlay::Me() const
{
    if (Walker.IsValid() && IsAway()) return Walker.Get();
    const APlayerController* PC = GetWorld()->GetFirstPlayerController();
    return PC ? Cast<AKerbsideWalker>(PC->GetPawn()) : nullptr;
}

void AKerbsidePlay::Act(const FString& What, const FString& Fields)
{
    if (City) City->Tell(FString::Printf(TEXT("{\"act\":%s%s%s}"), *Quoted(What), Fields.IsEmpty() ? TEXT("") : TEXT(","), *Fields));
}

void AKerbsidePlay::Note(const FString& Text)
{
    const double Now = GetWorld()->GetRealTimeSeconds();
    for (TPair<int32, FNote>& N : Notes) if (N.Value.Text == Text) { N.Value.At = Now; return; }
    Notes.Emplace(-1, FNote{ Text, Now });
}

void AKerbsidePlay::Read(const TSharedPtr<FJsonObject>& Play)
{
    // (First: whoever takes you by the arm finds you in the room again, not at the kitchen under it.)
    if (UKerbsideKitchen* Kitchen = UKerbsideKitchen::In(GetWorld())) Kitchen->Read(Obj(Play, TEXT("kitchen")));
    if (!Play.IsValid()) return;
    bCityHeard = true;
    const double Now = GetWorld()->GetRealTimeSeconds();
    Health = HasNum(Play, TEXT("health")) ? Float(Play, TEXT("health")) : -1.f;
    // (The breath and the day's energy, and what you are able to do: server/live/able.mjs. Nothing said: as fresh as ever.)
    if (UKerbsideAble* Able = UKerbsideAble::In(GetWorld())) Able->Read(Play);
    const TSharedPtr<FJsonObject> Tired = Obj(Play, TEXT("tired"));
    Stamina = Float(Tired, TEXT("stamina"), -1.f);
    Energy = Float(Tired, TEXT("energy"), -1.f); bLow = Flag(Tired, TEXT("low"));
    bSpent = Flag(Tired, TEXT("spent"));
    Slow = bSpent ? FMath::Clamp(Float(Tired, TEXT("slow"), 1.f), .3f, 1.f) : 1.f;
    TArray<TPair<int32, FNote>> Told;
    for (const auto& O : Objects(Play, TEXT("notes")))
    {
        const int32 N = static_cast<int32>(Num(O, TEXT("n")));
        const auto* Had = Notes.FindByPredicate([N](const TPair<int32, FNote>& Q) { return Q.Key == N; });
        // (Said again while it is up: it stays as long again, and is not put up twice.)
        const int32 Again = static_cast<int32>(Num(O, TEXT("again")));
        Told.Emplace(N, Had && Had->Value.Again == Again ? Had->Value : FNote{ Str(O, TEXT("text")), Now, Again });
    }
    Notes = MoveTemp(Told);
    const TSharedPtr<FJsonObject> Line = Obj(Play, TEXT("line")), Caption = Obj(Play, TEXT("caption")), Moment = Obj(Play, TEXT("moment"));
    LineName = Str(Line, TEXT("name")); LineText = Str(Line, TEXT("text")); bLineMe = Flag(Line, TEXT("me"));
    // (Your own words are up from the press: a snapshot from before it does not take them down.)
    if (!bLineMe && Now - MineAt < .8) { LineName = TEXT("You"); LineText = MineText; bLineMe = true; }
    CaptionName = Str(Caption, TEXT("name")); CaptionText = Str(Caption, TEXT("text")); CaptionTag = Str(Caption, TEXT("tag"));
    if (const int32 N = static_cast<int32>(Num(Moment, TEXT("n"))); N != MomentNumber) { MomentNumber = N; MomentAt = Now; }
    MomentKind = Str(Moment, TEXT("kind")); MomentTitle = Str(Moment, TEXT("title"));
    MomentLines.Reset();
    for (const TSharedPtr<FJsonValue>& V : *Arr(Moment, TEXT("lines"))) if (V.IsValid() && V->Type == EJson::String) MomentLines.Add(V->AsString());
    Hints.Reset();
    for (const auto& O : Objects(Play, TEXT("hints"))) if (Hints.Num() < HintsMost) Hints.Add({ Str(O, TEXT("id")), Str(O, TEXT("word")), static_cast<int32>(Num(O, TEXT("n"))), Float(O, TEXT("gain")), Str(O, TEXT("say")) });
    { FString Now_; for (const FHint& H : Hints) Now_ += H.Id + TEXT("|"); if (Now_ != HintsWere) { if (Hints.Num()) { int32 In = 0; for (const FHint& H : Hints) In += H.N > 0 && Ready.Contains(H.N); FKerbsideGapLog::Tell(FString::Printf(TEXT("%d choices stand there, %d of them with their voice ready"), Hints.Num(), In)); } HintsWere = Now_; HintsAt = GetWorld()->GetRealTimeSeconds(); } }   // (new ones fade in)
    for (const FHint& H : Hints) if (H.N > 0) FetchLine(H.N);
    if (Now - PickedAt < 1.0 && Hints.Num() == PickedFrom.Num())
    {
        bool bOld = true;
        for (int32 I = 0; I < Hints.Num(); ++I) bOld &= Hints[I].Id == PickedFrom[I];
        if (bOld) Hints.Reset();
    }
    if (UKerbsideChoices* Choices = UKerbsideChoices::In(GetWorld())) Choices->Read(Obj(Play, TEXT("choice")), Obj(Play, TEXT("asks")));
    if (UKerbsideMenu* Menu = UKerbsideMenu::In(GetWorld())) Menu->Read(Obj(Play, TEXT("menu")));
    if (UKerbsideVault* Vault = UKerbsideVault::In(GetWorld())) Vault->Read(Obj(Play, TEXT("things")), Obj(Play, TEXT("vault")));
    if (UKerbsideTutorial* First = UKerbsideTutorial::In(GetWorld())) First->Read(Obj(Play, TEXT("tutorial")));
    if (UKerbsideRace* Race = UKerbsideRace::In(GetWorld())) Race->Read(Obj(Play, TEXT("race")));
    if (UKerbsideHomeEditor* Home = UKerbsideHomeEditor::In(GetWorld())) Home->Read(Obj(Play, TEXT("rooms")));
    ReadPhone(Obj(Play, TEXT("phone")), false, Obj(Play, TEXT("choice")).IsValid());
    ReadWay(Obj(Play, TEXT("way")));
    if (!Corner) Corner = MakeShared<FKerbsideCornerMap>(*this);
    Corner->Read(Obj(Play, TEXT("map")));
    ReadMail(Obj(Play, TEXT("mail")));
    for (const TSharedPtr<FJsonValue>& V : *Arr(Play, TEXT("sold"))) if (V.IsValid() && V->Type == EJson::String) Sold.Add(V->AsString());
    if (UKerbsideShopFloor* Shop = UKerbsideShopFloor::In(GetWorld())) Shop->Read(Obj(Play, TEXT("shopping")));
    ReadCourt(Obj(Play, TEXT("court")));
    if (UKerbsideMoves* Moves = UKerbsideMoves::In(GetWorld())) Moves->Read(Obj(Play, TEXT("fight")));
    ReadYou(Obj(Play, TEXT("you")));
    // What the car you are in has been through.
    if (const TSharedPtr<FJsonObject> Ails = Obj(Play, TEXT("drive")); Ails.IsValid() && Driving.IsValid())
        Driving->Ail(static_cast<int32>(Num(Ails, TEXT("dmg"))), Float(Ails, TEXT("pace"), 1.f), Float(Ails, TEXT("pull")), Float(Ails, TEXT("smoke")), Float(Ails, TEXT("loud"), -1.f));
    // ... and those you left: shot at meanwhile, or put right at the shop you left one before.
    if (Left.Num()) for (const TSharedPtr<FJsonValue>& V : *Arr(Play, TEXT("stood")))
        if (const TSharedPtr<FJsonObject> Ails = V.IsValid() ? V->AsObject() : nullptr; Ails.IsValid())
            for (const TWeakObjectPtr<AKerbsideCar>& Had : Left)
                if (AKerbsideCar* Car = Had.Get(); Car && Car->Id == Str(Ails, TEXT("id")))
                    Car->Ail(static_cast<int32>(Num(Ails, TEXT("dmg"))), Float(Ails, TEXT("pace"), 1.f), Float(Ails, TEXT("pull")), Float(Ails, TEXT("smoke")));
    ReadSounds(Obj(Play, TEXT("sounds")));
    TellSelf();
    ReadVoices(Play);
    ReadBoxes(Play);
    if (UKerbsideCrime* Crime = GetWorld()->GetSubsystem<UKerbsideCrime>()) Crime->Read(Obj(Play, TEXT("crime")));
    if (UKerbsideBike* Bikes = GetWorld()->GetSubsystem<UKerbsideBike>()) Bikes->Read(Obj(Play, TEXT("bike")));
    if (UKerbsideGlass* Glass = GetWorld()->GetSubsystem<UKerbsideGlass>()) Glass->Read(Obj(Play, TEXT("crime")));
    if (UKerbsideArms* Arms = GetWorld()->GetSubsystem<UKerbsideArms>()) Arms->Read(Obj(Play, TEXT("crime")));
    if (UKerbsideWork* Work = GetWorld()->GetSubsystem<UKerbsideWork>()) Work->Read(Obj(Play, TEXT("work")));
}

void AKerbsidePlay::ReadYou(const TSharedPtr<FJsonObject>& You)
{
    if (!You.IsValid()) return;
    // Put out of the car: arrested, or killed at the wheel.
    if (const double Out = Num(You, TEXT("out")); Out > 0.0 && Out != PutOutAt) { PutOutAt = Out; if (Driving.IsValid()) LeaveCar(); if (!Riding.IsEmpty()) LeaveBus(); }
    AKerbsideWalker* Who = Me();
    if (!Who) return;
    // "Attack", picked: the city has struck the blow already, and this is it being seen.
    const int32 Blows = static_cast<int32>(Num(You, TEXT("swing")));
    if (Swung >= 0 && Blows > Swung) Who->PlayAct(TEXT("PunchCross"));
    Swung = Blows;
    const TSharedPtr<FJsonObject> Place = Obj(You, TEXT("place"));
    const bool bHold = !Str(You, TEXT("hold")).IsEmpty(), bGone = Flag(You, TEXT("hidden"));
    if (Place.IsValid())
    {
        const FVector2D At(Num(Place, TEXT("x")), Num(Place, TEXT("y")));
        const float Yaw = Float(Place, TEXT("yaw"));
        const int32 N = static_cast<int32>(Num(Place, TEXT("n")));
        if (Flag(Place, TEXT("jump")) && N != Placed)
        {
            if (Driving.IsValid()) LeaveCar();
            if (HasNum(Place, TEXT("z"))) Who->StandIn(FVector(At, Num(Place, TEXT("z"))), Yaw);
            else Who->StandAt(At, Yaw, false);
        }
        // (Caught: held where you are, there and then. Where the city last heard of you is some metres back, and you ran on the spot to it.)
        else if (bHold && Flag(Place, TEXT("still"))) Who->HoldStill();
        else if (bHold) Who->Hold(At, Yaw);
        Placed = N;
    }
    if (bHeld && !bHold) Who->LetGo();
    bHeld = bHold;
    if (bHeld) Who->HeldAct = FName(*Str(You, TEXT("pose")));
    if (bGone != bHidden) { bHidden = bGone; if (!IsAway()) Who->SetActorHiddenInGame(bHidden); }
}

// ---- sounds ------------------------------------------------------------------------------------

USoundWave* AKerbsidePlay::Wave(const FString& File)
{
    if (const TObjectPtr<USoundWave>* Had = Waves.Find(File)) return *Had;
    if (Missing.Contains(File) || Fetching.Contains(File)) return nullptr;
    // (Names are the sidecar's own list; nothing else is looked for.)
    for (const TCHAR C : File) if (!(FChar::IsAlnum(C) || C == TEXT('_') || C == TEXT('-'))) { Missing.Add(File); return nullptr; }
    const FString Asset = File.Replace(TEXT("-"), TEXT("_")), Path = FString::Printf(TEXT("%s/%s"), SoundFolder, *Asset);
    if (!FPackageName::DoesPackageExist(Path)) { Missing.Add(File); return nullptr; }
    Fetching.Add(File);
    const FSoftObjectPath Soft(FString::Printf(TEXT("%s.%s"), *Path, *Asset));
    TWeakObjectPtr<AKerbsidePlay> Self(this);
    Streamable.RequestAsyncLoad(Soft, [Self, File, Soft]()
    {
        AKerbsidePlay* P = Self.Get();
        if (!P) return;
        P->Fetching.Remove(File);
        if (USoundWave* Found = Cast<USoundWave>(Soft.ResolveObject())) P->Waves.Add(File, Found); else P->Missing.Add(File);
    });
    return nullptr;
}

UAudioComponent* AKerbsidePlay::PlayAt(USoundWave* Sound, const TSharedPtr<FJsonObject>& O, float Gain, float Rate, bool bPlaced, const FVector& At)
{
    if (!Sound || !City) return nullptr;
    UAudioComponent* Out = NewObject<UAudioComponent>(this);
    Out->bAutoDestroy = true;
    Out->bIsUISound = false;
    Out->SetSound(Sound);
    Out->bAllowSpatialization = bPlaced;
    Out->AttenuationSettings = bPlaced ? Placement.Get() : nullptr;
    if (const float Hz = Float(O, TEXT("hz"), 20000.f); Hz < 19000.f) { Out->SetLowPassFilterEnabled(true); Out->SetLowPassFilterFrequency(Hz); }
    Out->RegisterComponent();
    Out->SetWorldLocation(At);
    Out->SetPitchMultiplier(FMath::Clamp(Rate, .4f, 2.5f));
    Out->SetVolumeMultiplier(Gain);
    return Out;
}

void AKerbsidePlay::ReadSounds(const TSharedPtr<FJsonObject>& Sounds)
{
    const APlayerController* PC = GetWorld()->GetFirstPlayerController();
    FVector Ear = FVector::ZeroVector; FRotator Facing = FRotator::ZeroRotator;
    if (PC) PC->GetPlayerViewPoint(Ear, Facing);
    const auto Where = [&Ear](const TSharedPtr<FJsonObject>& O) { return FVector(Num(O, TEXT("x"), Ear.X), Num(O, TEXT("y"), Ear.Y), Ear.Z - 20.0); };
    for (TPair<FString, FPlaying>& P : Steady) P.Value.bSeen = false;
    for (const auto& O : Objects(Sounds, TEXT("steady")))
    {
        const FString Key = Str(O, TEXT("key")), File = Str(O, TEXT("file"));
        USoundWave* Sound = Wave(File);
        if (!Sound || Key.IsEmpty()) continue;
        const float Gain = Float(O, TEXT("gain")), Rate = Float(O, TEXT("rate"), 1.f);
        const bool bPlaced = HasNum(O, TEXT("x"));
        FPlaying& P = Steady.FindOrAdd(Key);
        if (P.Sound.IsValid() && P.File != File) { P.Sound->FadeOut(FadeOutS, 0.f); P.Sound.Reset(); }
        P.bSeen = true; P.At = Where(O); P.bPlaced = bPlaced;
        if (!P.Sound.IsValid() || !P.Sound->IsPlaying())
        {
            P.File = File; P.Gain = Gain; P.Rate = Rate;
            P.Sound = PlayAt(Sound, O, 1.f, Rate, bPlaced, P.At);
            // (Come upon anywhere in it: a street of engines did not all start together.)
            if (P.Sound.IsValid()) P.Sound->FadeIn(FadeInS, Gain, FMath::FRand() * FMath::Max(0.f, Sound->Duration - .1f));
            continue;
        }
        if (FMath::Abs(P.Gain - Gain) > .004f) { P.Gain = Gain; P.Sound->AdjustVolume(GlideS, FMath::Max(.0005f, Gain)); }
        if (FMath::Abs(P.Rate - Rate) > .01f) { P.Rate = Rate; P.Sound->SetPitchMultiplier(FMath::Clamp(Rate, .4f, 2.5f)); }
    }
    for (auto It = Steady.CreateIterator(); It; ++It)
        if (!It.Value().bSeen) { if (It.Value().Sound.IsValid()) It.Value().Sound->FadeOut(FadeOutS, 0.f); It.RemoveCurrent(); }
    TSet<int32> Now;
    for (const auto& O : Objects(Sounds, TEXT("once")))
    {
        const int32 N = static_cast<int32>(Num(O, TEXT("n")));
        USoundWave* Sound = Heard.Contains(N) ? nullptr : Wave(Str(O, TEXT("file")));
        // (Not in yet: it is asked for, and played from the next snapshot if it is still told.)
        if (Heard.Contains(N) || Sound) Now.Add(N);
        if (!Sound) continue;
        const bool bPlaced = HasNum(O, TEXT("x"));
        if (UAudioComponent* Played = PlayAt(Sound, O, Float(O, TEXT("gain")), Float(O, TEXT("rate"), 1.f), bPlaced, Where(O))) Played->Play();
    }
    Heard = MoveTemp(Now);
}

void AKerbsidePlay::TellSelf()
{
    const APlayerController* PC = GetWorld()->GetFirstPlayerController();
    const AKerbsideWalker* Me = PC ? Cast<AKerbsideWalker>(PC->GetPawn()) : nullptr;
    const USkeletalMesh* Body = Me ? Me->GetMesh()->GetSkeletalMeshAsset() : nullptr;
    if (!Body) return;
    // (By the folder of the app's own people; Epic's do not say it there, and are known by their name.)
    const FString Path = Body->GetPathName().ToLower(), Sex = Path.Contains(TEXT("/female_")) ? TEXT("female") : Path.Contains(TEXT("/male_")) ? TEXT("male") : TEXT("");
    const FString Self = Sex + TEXT("|") + Me->CharacterName;
    // (Said again now and then: the sidecar may have been started afresh.)
    const double Now = GetWorld()->GetRealTimeSeconds();
    if (Self == ToldSelf && Now - ToldSelfAt < 30.0) return;
    if (Self != ToldSelf) Ready.Reset();      // (lines fetched for whoever you were)
    ToldSelf = Self; ToldSelfAt = Now;
    Act(TEXT("self"), FString::Printf(TEXT("\"sex\":%s,\"character\":%s"), *Quoted(Sex), *Quoted(Me->CharacterName)));
}

void AKerbsidePlay::ReadVoices(const TSharedPtr<FJsonObject>& Play)
{
    const double Real = GetWorld()->GetRealTimeSeconds();
    TSet<int32> Now;
    for (const auto& O : Objects(Play, TEXT("say")))
    {
        const int32 N = static_cast<int32>(Num(O, TEXT("n")));
        Now.Add(N);
        const FVector At(Num(O, TEXT("x")), Num(O, TEXT("y")), 0.0);
        const float Gain = Float(O, TEXT("gain"));
        const bool bStop = Flag(O, TEXT("stop")), bKnown = Said.Contains(N) || Mine.Contains(N);
        if (bStop) { Hushed.Add(N); Due.Remove(N); }
        // Somebody's next line cuts off the one before it: nobody says two things at once.
        if (const FString Speaker = Str(O, TEXT("key")); !Speaker.IsEmpty() && !bKnown)
        {
            int32& Last = LastOf.FindOrAdd(Speaker, N);
            if (Last != N) { Hush(Last, .18f); Last = N; }   // (as long as one snapshot may be late: a line said to its end keeps its end)
        }
        if (bKnown)
        {
            if (const TWeakObjectPtr<UAudioComponent>* Playing = Voices.Find(N); Playing && Playing->IsValid())
            {
                if (bStop) Hush(N);
                else (*Playing)->SetWorldLocation(FVector(At.X, At.Y, (*Playing)->GetComponentLocation().Z));
            }
            continue;
        }
        if (!City || bStop || Gain <= 0.f) continue;
        const float Late = Float(O, TEXT("late"));
        if (Ready.Contains(N)) { BeginLine(N, At, Gain, Late); continue; }
        Due.Add(N, FDue{ At, Gain, Late, Real, 0 });
        FetchLine(N);
    }
    Said = MoveTemp(Now);
    // What will be said next, fetched before it is.
    for (const TSharedPtr<FJsonValue>& V : *Arr(Play, TEXT("ahead"))) if (V.IsValid() && V->Type == EJson::Number) FetchLine(static_cast<int32>(V->AsNumber()));
    if (Ready.Num() > 40) { TArray<int32> Old; Ready.GetKeys(Old); Old.Sort(); for (int32 I = 0; I < Old.Num() - 30; ++I) Ready.Remove(Old[I]); }
    for (auto It = Due.CreateIterator(); It; ++It) if (Real - It.Value().From > 10.0) It.RemoveCurrent();
    for (auto It = Voices.CreateIterator(); It; ++It) if (!It.Value().IsValid()) It.RemoveCurrent();
    if (LastOf.Num() > 200) LastOf.Reset();
    if (Mine.Num() > 60) { TArray<int32> Old = Mine.Array(); Old.Sort(); for (int32 I = 0; I < Old.Num() - 30; ++I) Mine.Remove(Old[I]); }
    if (Hushed.Num() > 200) for (auto It = Hushed.CreateIterator(); It; ++It) if (!Said.Contains(*It)) It.RemoveCurrent();
}

void AKerbsidePlay::FetchLine(int32 Number)
{
    if (!City || Number <= 0 || Ready.Contains(Number) || Asking.Contains(Number) || Mine.Contains(Number) || (Said.Contains(Number) && !Due.Contains(Number))) return;
    Asking.Add(Number);
    TSharedRef<IHttpRequest, ESPMode::ThreadSafe> Request = FHttpModule::Get().CreateRequest();
    Request->SetURL(FString::Printf(TEXT("%s/voice?n=%d"), *City->SidecarUrl, Number));
    Request->SetVerb(TEXT("GET"));
    Request->SetTimeout(4.f);
    TWeakObjectPtr<AKerbsidePlay> Self(this);
    Request->OnProcessRequestComplete().BindLambda([Self, Number](FHttpRequestPtr, FHttpResponsePtr Response, bool bOk)
    {
        AKerbsidePlay* P = Self.Get();
        if (!P || !P->GetWorld()) return;
        P->Asking.Remove(Number);
        FDue* Want = P->Due.Find(Number);
        if (bOk && Response.IsValid() && Response->GetResponseCode() == 200)
        {
            P->Ready.Add(Number, Response->GetContent());
            if (!Want) return;
            const FDue Now = *Want;
            P->Due.Remove(Number);
            P->BeginLine(Number, Now.At, Now.Gain, Now.Late + static_cast<float>(P->GetWorld()->GetRealTimeSeconds() - Now.From));
        }
        // (Not had: asked for once more if it is being said now, else left; its words are on the screen.)
        else if (Want) { if (++Want->Tries < 2) P->FetchLine(Number); else P->Due.Remove(Number); }
    });
    Request->ProcessRequest();
}

void AKerbsidePlay::BeginLine(int32 Number, const FVector& At, float Gain, float Late)
{
    TArray<uint8> Ulaw;
    if (!Ready.RemoveAndCopyValue(Number, Ulaw)) return;
    // Told of it late (the game stood still a while): taken up where it has got to, in step with its words.
    const int32 From = Late > .6f ? FMath::FloorToInt32(Late * VoiceHz) : 0;
    if (From >= Ulaw.Num() - VoiceHz / 5) return;
    SayLine(Number, MakeArrayView(Ulaw).RightChop(From), At, Gain);
}

int32 AKerbsidePlay::SayMine(const FString& HintId)
{
    const FHint* H = Hints.FindByPredicate([&HintId](const FHint& Q) { return Q.Id == HintId; });
    const APlayerController* PC = GetWorld()->GetFirstPlayerController();
    const APawn* Pawn = PC ? PC->GetPawn() : nullptr;
    if (!H || H->N <= 0 || !Pawn || !Ready.Contains(H->N)) return 0;
    const int32 N = H->N;
    int32& Last = LastOf.FindOrAdd(TEXT("!you"), N);
    if (Last != N) { Hush(Last); Last = N; }
    Mine.Add(N);
    MineText = H->Say; MineAt = GetWorld()->GetRealTimeSeconds();
    LineName = TEXT("You"); LineText = MineText; bLineMe = true;
    BeginLine(N, Pawn->GetActorLocation(), H->Gain, 0.f);
    return N;
}

void AKerbsidePlay::Hush(int32 Number, float Seconds)
{
    Hushed.Add(Number);
    if (const TWeakObjectPtr<UAudioComponent>* Playing = Voices.Find(Number); Playing && Playing->IsValid()) (*Playing)->FadeOut(Seconds, 0.f);
}

void AKerbsidePlay::SayLine(int32 Number, TConstArrayView<uint8> Ulaw, const FVector& At, float Gain)
{
    if (Hushed.Contains(Number) || Ulaw.Num() < 200 || Ulaw.Num() > VoiceHz * 40) return;
    TArray<uint8> Pcm;
    Pcm.SetNumUninitialized(Ulaw.Num() * 2);
    int16* To = reinterpret_cast<int16*>(Pcm.GetData());
    int32 Loudest = 0;
    for (int32 I = 0; I < Ulaw.Num(); ++I) { To[I] = FromUlaw(Ulaw[I]); Loudest = FMath::Max(Loudest, FMath::Abs(static_cast<int32>(To[I]))); }
    USoundWaveProcedural* Line = NewObject<USoundWaveProcedural>(this);
    Line->SetSampleRate(VoiceHz);
    Line->NumChannels = 1;
    Line->Duration = static_cast<float>(Ulaw.Num()) / VoiceHz;
    Line->SoundGroup = SOUNDGROUP_Voice;
    Line->bLooping = false;
    Line->QueueAudio(Pcm.GetData(), Pcm.Num());
    FKerbsideGapLog::Tell(FString::Printf(TEXT("%s begin to speak, for %.2f s"), Mine.Contains(Number) ? TEXT("you") : TEXT("they"), Line->Duration));
    const APawn* Pawn = GetWorld()->GetFirstPlayerController() ? GetWorld()->GetFirstPlayerController()->GetPawn() : nullptr;
    UAudioComponent* Voice = PlayAt(Line, nullptr, Gain, 1.f, true, FVector(At.X, At.Y, (Pawn ? Pawn->GetActorLocation().Z : 0.0) + 65.0));
    if (!Voice) return;
    Voice->Play();
    UE_LOG(LogTemp, Display, TEXT("Kerbside voice %d: %.2f s, loudest %d of 32767, gain %.2f, %s"), Number, Line->Duration, Loudest, Gain, Voice->IsPlaying() ? TEXT("playing") : TEXT("not playing"));
    // (A made wave has no end of its own: it is put away once it has been said.)
    TWeakObjectPtr<UAudioComponent> Done(Voice);
    FTimerHandle Timer;
    GetWorldTimerManager().SetTimer(Timer, FTimerDelegate::CreateLambda([Done]() { if (Done.IsValid()) { Done->Stop(); Done->DestroyComponent(); } }), Line->Duration + .4f, false);
    Voices.Add(Number, Voice);
}

// ---- doors, the stretcher, light bars ----------------------------------------------------------

void AKerbsidePlay::ReadBoxes(const TSharedPtr<FJsonObject>& Play)
{
    const double Now = GetWorld()->GetRealTimeSeconds();
    UStaticMesh* Cube = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Cube.Cube"));
    if (!Cube || !BoxMaterial) return;
    for (TPair<FString, FBoxAt>& B : Boxes) B.Value.bSeen = false;
    TMap<FIntPoint, float> Ground;   // (a stretcher's dozen pieces stand on one piece of road)
    const APlayerController* PC = GetWorld()->GetFirstPlayerController();
    const double Near = PC && PC->GetPawn() ? PC->GetPawn()->GetActorLocation().Z : 0.0;
    for (const auto& O : Objects(Play, TEXT("boxes")))
    {
        const FVector2D At(Num(O, TEXT("x")), Num(O, TEXT("y")));
        const FIntPoint Cell(FMath::FloorToInt32(At.X / 300.0), FMath::FloorToInt32(At.Y / 300.0));
        float* Z = Ground.Find(Cell);
        if (!Z)
        {
            float Found = 0.f;
            if (!AKerbsideLiveCity::FindGround(GetWorld(), FVector(At, Near + 3000.0), 8000.f, Found)) continue;
            Z = &Ground.Add(Cell, Found);
        }
        FBoxAt& B = Boxes.FindOrAdd(Str(O, TEXT("id")));
        const FVector To(At, *Z + Num(O, TEXT("z")));
        const float Yaw = Float(O, TEXT("yaw"));
        const bool bNew = !B.Part.IsValid();
        if (bNew)
        {
            UStaticMeshComponent* Part = nullptr;
            while (!Part && BoxFree.Num()) Part = BoxFree.Pop().Get();
            if (!Part)
            {
                Part = NewObject<UStaticMeshComponent>(this);
                Part->SetMobility(EComponentMobility::Movable);
                Part->SetupAttachment(RootComponent);
                Part->SetStaticMesh(Cube);
                Part->SetMaterial(0, BoxMaterial);
                Part->SetCollisionEnabled(ECollisionEnabled::NoCollision);
                Part->RegisterComponent();
                BoxPool.Add(Part);
            }
            Part->SetVisibility(true);
            B.Part = Part;
        }
        const bool bFar = bNew || FVector::DistSquared(B.To, To) > 600.0 * 600.0;
        B.From = bFar ? To : B.Part->GetComponentLocation(); B.To = To;
        B.YawFrom = bFar ? Yaw : B.YawTo; B.YawTo = Yaw; B.At = Now; B.bSeen = true;
        B.Size = FVector(FMath::Max(.5, Num(O, TEXT("sx"))), FMath::Max(.5, Num(O, TEXT("sy"))), FMath::Max(.5, Num(O, TEXT("sz")))) / 100.0;
        FLinearColor Colour = FLinearColor::Gray;
        Paint(Str(O, TEXT("colour")), Colour);
        const float Lit = Float(O, TEXT("lit"));
        B.Part->SetCustomPrimitiveDataVector3(0, FVector(Colour.R, Colour.G, Colour.B));
        B.Part->SetCustomPrimitiveDataFloat(3, Lit);
        B.Part->SetCastShadow(Lit <= 0.f);
    }
    for (auto It = Boxes.CreateIterator(); It; ++It)
        if (!It.Value().bSeen) { if (It.Value().Part.IsValid()) { It.Value().Part->SetVisibility(false); BoxFree.Add(It.Value().Part); } It.RemoveCurrent(); }
}

// ---- the courthouse ----------------------------------------------------------------------------

void AKerbsidePlay::ReadCourt(const TSharedPtr<FJsonObject>& Court)
{
    if (!Court.IsValid()) { if (AActor* Was = Courthouse.Get()) { Was->Destroy(); Courthouse.Reset(); } return; }
    if (AKerbsideCourthouse* Hall = Cast<AKerbsideCourthouse>(Courthouse.Get())) { Hall->Read(Court); return; }
    // (Its building, its doors, your chair: KerbsideCourt.cpp.)
    AKerbsideCourthouse* Hall = GetWorld()->SpawnActor<AKerbsideCourthouse>();
    if (!Hall) return;
    Hall->Build(Court, City ? City->ImportYaw : 0.f);
    Courthouse = Hall;
}

// ---- cars and buses ----------------------------------------------------------------------------

bool AKerbsidePlay::Use(float WithinCm)
{
    const double Now = GetWorld()->GetRealTimeSeconds();
    if (Now - UsedAt < .3) return true;   // (one press of Enter, read by the car and by the walker)
    if (bHeld) return true;
    if (AKerbsideCourthouse* Hall = Cast<AKerbsideCourthouse>(Courthouse.Get())) { UsedAt = Now; Hall->Use(); return true; }
    UKerbsideCrime* Crime = GetWorld()->GetSubsystem<UKerbsideCrime>();
    if (Crime && Crime->IsBusy()) return true;
    if (Driving.IsValid())
    {
        UsedAt = Now;
        if (FMath::Abs(Driving->Going.Speed) > 250.f) { Note(TEXT("Stop first.")); return true; }
        LeaveCar();
        return true;
    }
    if (!Riding.IsEmpty())
    {
        UsedAt = Now;
        FVector At; FRotator Facing; float Speed = 0.f;
        if (City && City->WhereIs(Riding, At, Facing, Speed) && Speed > 60.f) { Note(RidingKind == TEXT("taxi") ? TEXT("Wait until it stops.") : TEXT("Wait for the stop.")); return true; }
        LeaveBus();
        return true;
    }
    AKerbsideWalker* Who = Me();
    APlayerController* PC = GetWorld()->GetFirstPlayerController();
    if (!Who || !PC || !City) return false;
    // The car you left, first.
    const float Reach = FMath::Min(WithinCm, BoardCm);
    for (int32 I = Left.Num() - 1; I >= 0; --I)
    {
        AKerbsideCar* Car = Left[I].Get();
        if (!Car) { Left.RemoveAt(I); continue; }
        if (Sold.Contains(Car->Id)) continue;
        if (Car->Body->Bounds.GetBox().ComputeSquaredDistanceToPoint(Who->GetActorLocation()) > Reach * Reach) continue;
        Left.RemoveAt(I);
        Driving = Car; UsedAt = Now; Walker = Who;
        Who->Away(true);
        PC->Possess(Car);
        Act(TEXT("car"), FString::Printf(TEXT("\"id\":%s,\"again\":true"), *Quoted(Car->Id)));
        return true;
    }
    AKerbsideLiveCity::FTaken Found;
    if (!City->NearestVehicle(Who->GetActorLocation(), Reach, Found)) return false;
    UsedAt = Now;
    if (Found.bBus)
    {
        Riding = Found.Id; RidingKind = Found.bTaxi ? TEXT("taxi") : TEXT("bus"); RideCm = 0.0; RideFrom = Who->GetActorLocation(); Walker = Who;
        Who->Away(true);
        Act(TEXT("ride"), FString::Printf(TEXT("\"kind\":\"%s\",\"id\":%s"), *RidingKind, *Quoted(Found.Id)));
        return true;
    }
    // Somebody else's: locked, till the bar is won (KerbsideCrime.h). You are asked first.
    bool bOpen = !Crime || Crime->IsOpen(Found.Id);
#if !UE_BUILD_SHIPPING
    bOpen |= !HeldPedals.GetValueOnGameThread().IsEmpty();
#endif
    if (!bOpen) { if (UKerbsideChoices* Choices = UKerbsideChoices::In(GetWorld())) Choices->AskCar(Found.Id, Found.At); return true; }
    FActorSpawnParameters Params;
    Params.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AlwaysSpawn;
    Params.ObjectFlags |= RF_Transient;
    AKerbsideCar* Car = GetWorld()->SpawnActor<AKerbsideCar>(AKerbsideCar::StaticClass(), FTransform(FRotator(0.f, Found.Yaw, 0.f), Found.At + FVector(0.0, 0.0, 100.0)), Params);
    if (!Car) return false;
    Car->Id = Found.Id;
    Car->Wear(Found, City->PlayMaterial.LoadSynchronous());
    City->Take(Found.Id);
    Driving = Car; Walker = Who;
    Who->Away(true);
    PC->Possess(Car);
    Act(TEXT("car"), FString::Printf(TEXT("\"id\":%s"), *Quoted(Found.Id)));
    return true;
}

bool AKerbsidePlay::CarNear(FKerbsideTarget& Out) const
{
    const AKerbsideWalker* Who = Me();
    if (!Who || !City || IsAway() || bHeld) return false;
    for (const TWeakObjectPtr<AKerbsideCar>& Had : Left)
        if (const AKerbsideCar* Car = Had.Get(); Car && !Sold.Contains(Car->Id))
            if (const FBox Box = Car->Body->Bounds.GetBox(); Box.ComputeSquaredDistanceToPoint(Who->GetActorLocation()) < BoardCm * BoardCm)
            {
                Out.Id = Car->Id; Out.Name = Car->Drive.Name.IsEmpty() ? FString(TEXT("Your car")) : Car->Drive.Name; Out.Does = TEXT("Get in"); Out.Box = Box; Out.Lies = FTransform::Identity;
                return true;
            }
    AKerbsideLiveCity::FTaken Found;
    if (!City->NearestVehicle(Who->GetActorLocation(), BoardCm, Found)) return false;
    const UKerbsideCrime* Crime = GetWorld()->GetSubsystem<UKerbsideCrime>();
    const bool bShut = !Found.bBus && Crime && !Crime->IsOpen(Found.Id);
    Out.Id = Found.Id; Out.Name = Found.bTaxi ? TEXT("Taxi") : Found.bBus ? TEXT("Bus") : Found.Drive.Name.IsEmpty() ? TEXT("Car") : *Found.Drive.Name; Out.Does = bShut ? TEXT("Locked: see what you can do") : TEXT("Get in");
    Out.Box = Found.Box; Out.Lies = FTransform(FRotator(0.f, Found.Yaw + Found.Turn, 0.f), Found.At);
    return Out.Box.IsValid != 0;
}

void AKerbsidePlay::LeaveCar()
{
    AKerbsideCar* Car = Driving.Get();
    AKerbsideWalker* Who = Walker.Get();
    APlayerController* PC = GetWorld()->GetFirstPlayerController();
    Driving.Reset();
    if (!Car || !Who || !PC) return;
    Car->Going.Speed = Car->Going.Slide = Car->Going.Turn = 0.f;
    // Out of the driver's door (the left), or the other where the map ends on that side.
    const TActorIterator<AKerbsideWorldEdge> Edge(GetWorld());
    const FVector Side = -Car->GetActorRightVector() * (Car->Body->GetScaledBoxExtent().Y + 60.f);
    const bool bOther = Edge && Edge->Tiles.Num() && !Edge->Holds(FVector2D(Car->GetActorLocation() + Side * 1.4f));
    Who->Away(false);
    Who->TeleportTo(Car->GetActorLocation() + (bOther ? -Side : Side) + FVector(0.0, 0.0, 60.0), FRotator(0.f, Car->GetActorRotation().Yaw, 0.f), false, true);
    PC->Possess(Who);
    Left.Add(Car);
    // (Three cars left about the town at most: the one longest gone is towed.)
    if (Left.Num() > 3) { if (AKerbsideCar* Old = Left[0].Get()) { Act(TEXT("towed"), FString::Printf(TEXT("\"id\":%s"), *Quoted(Old->Id))); Old->Destroy(); } Left.RemoveAt(0); }   // (your own is stood there again by the city: own-cars.mjs)
    Act(TEXT("out"));
}

void AKerbsidePlay::LeaveBus()
{
    AKerbsideWalker* Who = Walker.Get();
    FVector At; FRotator Facing; float Speed = 0.f;
    const bool bThere = City && City->WhereIs(Riding, At, Facing, Speed);
    Riding.Reset();
    if (Who)
    {
        // Out on the kerb side: the right.
        if (!bThere) { At = Who->GetActorLocation(); Facing = Who->GetActorRotation(); }
        const FVector2D Out(At + FRotationMatrix(FRotator(0.f, Facing.Yaw, 0.f)).GetUnitAxis(EAxis::Y) * 260.0);
        Who->Away(false);
        Who->StandAt(Out, Facing.Yaw, false);
    }
    Act(TEXT("ride"), FString::Printf(TEXT("\"kind\":%s,\"off\":true,\"km\":%.2f"), *Quoted(RidingKind), RideCm / 1e5));
}

// ---- each frame ----------------------------------------------------------------------------------

void AKerbsidePlay::Keys()
{
    const APlayerController* PC = GetWorld()->GetFirstPlayerController();
    if (!PC) return;
    // (A pop-up has the keys to itself: UKerbsideChoices. But for X and T at one on the street, which comes up by itself.)
    const UKerbsideChoices* Choices = UKerbsideChoices::In(GetWorld());
    const bool bAsked = Choices && Choices->IsOpen();
    if (bAsked && UKerbsideChoices::Takes(GetWorld(), EKeys::X)) return;
    if (const UKerbsideMenu* Menu = UKerbsideMenu::In(GetWorld()); Menu && Menu->IsOpen()) return;
    if (const UKerbsideVault* Vault = UKerbsideVault::In(GetWorld()); Vault && Vault->IsOpen()) return;
    if (const UKerbsideKitchen* Kitchen = UKerbsideKitchen::In(GetWorld()); Kitchen && Kitchen->IsOpen()) return;
    // A pick, while there is one to make: its number (the words are on the screen).
    static const FKey Numbers[HintsMost] = { EKeys::One, EKeys::Two, EKeys::Three, EKeys::Four, EKeys::Five, EKeys::Six };
    const UKerbsideMoves* Shown = UKerbsideMoves::In(GetWorld());
    for (int32 I = 0; I < Hints.Num() && I < HintsMost && !bAsked && !(Shown && Shown->IsShot()); ++I)
        if (PC->WasInputKeyJustPressed(Numbers[I])) { const FString Id = Hints[I].Id; Pressed(TEXT("pick"), Id); return; }
    if (!bAsked && IsAway() && PC->WasInputKeyJustPressed(EKeys::Enter)) { Use(0.f); return; }
    // T: the phone out, to its home screen, and away (the app's T).
    if (PC->WasInputKeyJustPressed(EKeys::T) && (IsPhoneOut() || (!IsHeld() && !IsInCourt())))
    {
        UKerbsideChoices::PutAway(GetWorld());
        const bool bOut = !IsPhoneOut();
        PutPhone(bOut);
        if (AKerbsideHUD* Hud = AKerbsideHUD::Of(PC); Hud && !bOut) Hud->CaptureMouse();
        return;
    }
    // X: a punch, or a swing of what is in the hand (the app's X). What it meets is the city's to say (play-blows.mjs).
    if (AKerbsideWalker* Who = Cast<AKerbsideWalker>(PC->GetPawn()); Who && !IsHeld() && !IsPhoneOut() && PC->WasInputKeyJustPressed(EKeys::X))
    {
        const double Now = GetWorld()->GetTimeSeconds();
        const UKerbsideGlass* Glass = GetWorld()->GetSubsystem<UKerbsideGlass>();
        const UKerbsideWork* Work = GetWorld()->GetSubsystem<UKerbsideWork>();
        if ((Glass && Glass->IsClimbing()) || (Work && Work->IsBusy()) || Who->IsSat() || Who->IsCarried()) return;
        UKerbsideChoices::PutAway(GetWorld());
        // A captured blow, and whoever it is thrown at in the same moment (KerbsideMoves.h); a body without them has the old one.
        if (UKerbsideMoves* Moves = UKerbsideMoves::In(GetWorld()); Moves && Moves->Strike(Who, Glass && !Glass->InHand().IsEmpty())) return;
        if (Now - StruckAt < .45) return;
        StruckAt = Now;
        Who->PlayAct(Glass && !Glass->InHand().IsEmpty() ? TEXT("SwingHeld") : TEXT("PunchCross"));
        Act(TEXT("punch"));
    }
}

void AKerbsidePlay::Tick(float DeltaSeconds)
{
    Super::Tick(DeltaSeconds);
    const double Now = GetWorld()->GetRealTimeSeconds();
    Keys();
    for (TPair<FString, FPlaying>& P : Steady) if (P.Value.bPlaced && P.Value.Sound.IsValid())
        P.Value.Sound->SetWorldLocation(FMath::VInterpTo(P.Value.Sound->GetComponentLocation(), P.Value.At, DeltaSeconds, 12.f));
    for (TPair<FString, FBoxAt>& Pair : Boxes)
    {
        FBoxAt& B = Pair.Value;
        if (!B.Part.IsValid()) continue;
        const float K = FMath::Clamp(static_cast<float>(Now - B.At) / BoxGlideS, 0.f, 1.f);
        B.Part->SetWorldTransform(FTransform(FRotator(0.f, B.YawFrom + FMath::FindDeltaAngleDegrees(B.YawFrom, B.YawTo) * K, 0.f), FMath::Lerp(B.From, B.To, K), B.Size));
    }
    if (!Riding.IsEmpty() && Walker.IsValid() && City)
    {
        FVector At; FRotator Facing; float Speed = 0.f;
        const TActorIterator<AKerbsideWorldEdge> Edge(GetWorld());
        const bool bThere = City->WhereIs(Riding, At, Facing, Speed);
        // The end of the map: it goes on along its route without you (docs/161).
        if (!bThere || (Edge && Edge->Tiles.Num() && !Edge->Holds(FVector2D(At) + FVector2D(Facing.Vector()) * 1200.0)))
        {
            if (Edge && bThere) Edge->Say();
            LeaveBus();
        }
        else
        {
            RideCm += FVector::Dist2D(RideFrom, At); RideFrom = At;
            Walker->SetActorLocationAndRotation(At + FVector(0.0, 0.0, 190.0), FRotator(0.f, Facing.Yaw, 0.f), false, nullptr, ETeleportType::TeleportPhysics);
        }
    }
}

void AKerbsidePlay::EndPlay(const EEndPlayReason::Type Reason)
{
    for (TPair<FString, FPlaying>& P : Steady) if (P.Value.Sound.IsValid()) P.Value.Sound->Stop();
    DropTypist();
    Super::EndPlay(Reason);
}

// ---- on the screen -------------------------------------------------------------------------------

bool AKerbsidePlay::CutToSquare(FVector2D& A, FVector2D& B, double Reach) { return CutToBox(A, B, FVector2D(Reach, Reach)); }

bool AKerbsidePlay::CutToBox(FVector2D& A, FVector2D& B, const FVector2D& Half)
{
    const FVector2D D = B - A;
    double From = 0.0, To = 1.0;
    for (int32 Axis = 0; Axis < 2; ++Axis)
    {
        if (FMath::Abs(D[Axis]) < UE_DOUBLE_SMALL_NUMBER) { if (FMath::Abs(A[Axis]) > Half[Axis]) return false; continue; }
        double In = (-Half[Axis] - A[Axis]) / D[Axis], Out = (Half[Axis] - A[Axis]) / D[Axis];
        if (In > Out) Swap(In, Out);
        From = FMath::Max(From, In); To = FMath::Min(To, Out);
    }
    if (From >= To) return false;
    B = A + D * To; A += D * From;
    return true;
}

float AKerbsidePlay::FootX(const UWorld* World, float W, float Wide, float Low)
{
    const AKerbsidePlay* Play = In(World);
    const float Middle = (W - Wide) * .5f;
    if (!Play || !Play->Corner || Low < Play->FootTop) return Middle;
    // (Never off the other side: so long a line begins on the map before it ends off the screen.)
    return FMath::Max(Middle, FMath::Min(static_cast<float>(Play->Corner->Reaches().X) + 14.f, W - Wide - 10.f));
}

float AKerbsidePlay::FootLeft(const UWorld* World)
{
    const AKerbsidePlay* Play = In(World);
    return Play && Play->Corner && Play->Corner->Reaches().X > 0.0 ? static_cast<float>(Play->Corner->Reaches().X) + 14.f : 28.f;
}

bool AKerbsidePlay::IsOnMap(const FVector2D& Pointer) const { return Corner && Corner->IsUnder(Pointer); }

void AKerbsidePlay::DrawOn(AKerbsideHUD* Hud, UCanvas* Canvas)
{
    if (!Hud || !Canvas) return;
    UFont* Font = GEngine ? GEngine->GetMediumFont() : nullptr;
    const double Now = GetWorld()->GetRealTimeSeconds();
    const float W = Canvas->ClipX, H = Canvas->ClipY;
    OfferPeople(Hud);
    const bool bPhone = IsPhoneOut() && MomentKind.IsEmpty();
    // The map in the corner and the two bars: first, for what is said at the foot stands beside it (FootX). Not while the
    // phone has the screen, a card or a game of ball; under the card of the keys not even the bars.
    if (!Corner) Corner = MakeShared<FKerbsideCornerMap>(*this);
    if (const AKerbsideWalker* Who = Cast<AKerbsideWalker>(Hud->GetOwningPawn()); !(Who && Who->bShowControls))
    {
        const UKerbsideCrime* Lock = GetWorld()->GetSubsystem<UKerbsideCrime>();
        const UKerbsideVault* Vault = UKerbsideVault::In(GetWorld());
        const UKerbsideMenu* Menu = UKerbsideMenu::In(GetWorld());   // (that has the middle of the screen, and part of the map's place)
        const bool bMap = !IsPhoneOut() && MomentKind.IsEmpty() && !IsInCourt() && !(City && City->Hoops && City->Hoops->IsPlaying()) && !(Menu && Menu->IsOpen()) && !(Vault && Vault->IsOpen());
        Corner->DrawOn(Hud, Canvas, bMap, Lock && Lock->IsBusy() ? 1.f : FKerbsideCornerMap::Grows, Health, Stamina, Energy, bSpent, bLow);
    }
    FootTop = H - static_cast<float>(Corner->Reaches().Y) - 6.f;
    // What you have got better at, over the corner they are about.
    if (const UKerbsideAble* Able = UKerbsideAble::In(GetWorld()); Able && MomentKind.IsEmpty()) Able->DrawOn(Canvas, 20.f * FMath::Clamp(H / 900.f, .8f, 2.4f), FootTop, [this](const FString& Name, int32 Pixels) { return Picture(Name, Pixels); });
    if (bPhone) DrawPhone(Hud, Canvas);
    else if (UKerbsideShopFloor* Shop = UKerbsideShopFloor::In(GetWorld()); Shop && MomentKind.IsEmpty()) Shop->DrawOn(Hud, Canvas);
    if (const UKerbsideCrime* Crime = GetWorld()->GetSubsystem<UKerbsideCrime>(); Crime && MomentKind.IsEmpty()) Crime->DrawOn(Hud, Canvas);
    if (const UKerbsideGlass* Glass = GetWorld()->GetSubsystem<UKerbsideGlass>(); Glass && MomentKind.IsEmpty() && !bPhone) Glass->DrawOn(Hud, Canvas);
    if (const UKerbsideArms* Arms = GetWorld()->GetSubsystem<UKerbsideArms>(); Arms && MomentKind.IsEmpty() && !bPhone) Arms->DrawOn(Hud, Canvas);
    if (const UKerbsideWork* Work = GetWorld()->GetSubsystem<UKerbsideWork>(); Work && MomentKind.IsEmpty() && !bPhone) Work->DrawOn(Hud, Canvas);
    if (City && City->Hoops && MomentKind.IsEmpty()) City->Hoops->DrawOn(Hud, Canvas);
    if (UKerbsideRace* Race = UKerbsideRace::In(GetWorld()); Race && MomentKind.IsEmpty() && !bPhone) Race->DrawOn(Hud, Canvas);
    const auto Boxed = [&](const FString& Text, float Y, float Scale, const FLinearColor& Colour, float Dark)
    {
        float Wide = 0.f, High = 0.f;
        Hud->GetTextSize(Text, Wide, High, Font, Scale);
        const float X = FootX(GetWorld(), W, Wide + 28.f, Y + High + 6.f);
        Hud->DrawRect(FLinearColor(0.f, 0.f, 0.f, Dark * Colour.A), X, Y - 6.f, Wide + 28.f, High + 12.f);
        Hud->DrawText(Text, Colour, X + 14.f, Y, Font, Scale);
        return High + 16.f;
    };
    // A line too long for the screen goes on under itself.
    const auto Wrapped = [&](const FString& Text, float Scale, float Most)
    {
        TArray<FString> Words, Lines; Text.ParseIntoArray(Words, TEXT(" "));
        FString Line;
        for (const FString& Word : Words)
        {
            const FString Next = Line.IsEmpty() ? Word : Line + TEXT(" ") + Word;
            float Wide = 0.f, High = 0.f; Hud->GetTextSize(Next, Wide, High, Font, Scale);
            if (Wide > Most && !Line.IsEmpty()) { Lines.Add(Line); Line = Word; } else Line = Next;
        }
        if (!Line.IsEmpty()) Lines.Add(Line);
        return Lines;
    };
    float Y = 92.f;
    // (With the phone out they are said on it: DrawPhone.)
    if (!bPhone) for (const TPair<int32, FNote>& N : Notes)
    {
        const float Age = static_cast<float>(Now - N.Value.At);
        if (Age > 6.f) continue;
        Y += Boxed(N.Value.Text, Y, 1.05f, FLinearColor(1.f, 1.f, 1.f, FMath::Clamp(6.f - Age, 0.f, 1.f)), .5f);
    }
    if (!bPhone && MomentKind.IsEmpty()) { DrawMail(Canvas); if (Riding.IsEmpty()) DrawWay(Hud, Canvas); DrawCourt(Hud, Canvas); }   // (in a car too: there you go by it)
    const bool bCard = !MomentKind.IsEmpty();
    if (bCard)
    {
        // Red for a death, blue for an arrest, as the app has them.
        const bool bFatal = MomentKind == TEXT("fatal");
        const float In = FMath::Clamp(static_cast<float>(Now - MomentAt) / .5f, 0.f, 1.f);
        // An arrest goes on into the dark, stays so while you are put back, and comes up under the next card: nobody is seen getting up through anybody.
        const float For = static_cast<float>(Now - MomentAt), Dark = bFatal || MomentKind != TEXT("arrested") ? 0.f : MomentLines.Num() ? 1.f - FMath::Clamp((For - 1.2f) / .8f, 0.f, 1.f) : FMath::Clamp((For - .4f) / .8f, 0.f, 1.f);
        const float Under = bFatal || !MomentLines.Num() || MomentKind != TEXT("arrested") ? In : 1.f;
        Hud->DrawRect(FMath::Lerp(FLinearColor(bFatal ? .3f : .01f, bFatal ? 0.f : .04f, bFatal ? .01f : .28f, (MomentLines.Num() ? .26f : .62f) * Under), FLinearColor(0.f, .003f, .02f, 1.f), Dark), 0.f, 0.f, W, H);
        const float Big = MomentLines.Num() ? 1.7f : 4.f;
        float At = MomentLines.Num() ? H * .3f : H * .42f;
        for (const FString& Line : Wrapped(MomentTitle, Big, W * .8f)) At += Boxed(Line, At, Big, FLinearColor(1.f, 1.f, 1.f, In), MomentLines.Num() ? .6f : 0.f);
        for (const FString& Text : MomentLines) for (const FString& Line : Wrapped(Text, 1.15f, W * .7f)) At += Boxed(Line, At + 8.f, 1.15f, FLinearColor(.93f, .93f, .93f, In), .6f);
    }
    // What is being said, and what you can say back: a word each, picked by its number.
    // Or clicked, with the pointer out (Esc). (On the phone they are its own buttons.)
    if (bPhone) return;
    float Low = FMath::Min(H * .86f, UKerbsideChoices::Top(GetWorld()) - 12.f);   // (over a pop-up, while one is up)
    if (Hints.Num())
    {
        TArray<FKerbsideAskLine> Rows;
        for (int32 I = 0; I < Hints.Num(); ++I) Rows.Add({ FString::FromInt(I + 1), Hints[I].Word, FString(), TEXT("pick"), Hints[I].Id });
        // (What to do now, over the way to skip it: the first minutes of a new player.)
        TArray<FString> Heads;
        if (const UKerbsideTutorial* First = UKerbsideTutorial::In(GetWorld()); First && !First->Said().IsEmpty()) Heads.Add(First->Said());
        Low = UKerbsideChoices::DrawLines(Hud, Canvas, Heads, Rows, FMath::Clamp(static_cast<float>((Now - HintsAt) / .35), 0.f, 1.f)) - 14.f;
    }
    const bool bCaption = !CaptionText.IsEmpty();
    const FString Text = bCaption ? CaptionText : LineText, Name = bCaption ? CaptionName + (CaptionTag.IsEmpty() ? TEXT("") : TEXT("  ·  ") + CaptionTag) : LineName;
    if (!Text.IsEmpty() && !bCard)
    {
        const TArray<FString> Lines = Wrapped(Text, 1.2f, FMath::Min(W * .6f, W - FootLeft(GetWorld()) - 40.f));
        float At = Low - 30.f * Lines.Num() - 26.f;
        if (!Name.IsEmpty()) { Boxed(Name, At, .95f, bCaption ? FLinearColor(.95f, .8f, .45f) : bLineMe ? FLinearColor(.6f, .8f, 1.f) : FLinearColor(1.f, .85f, .5f), .6f); }
        At += 28.f;
        for (const FString& Line : Lines) At += Boxed(Line, At, 1.2f, FLinearColor::White, .6f) - 4.f;
    }
}
