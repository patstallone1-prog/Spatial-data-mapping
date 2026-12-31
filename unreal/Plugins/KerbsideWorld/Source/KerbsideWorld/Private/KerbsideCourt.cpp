#include "KerbsideCourt.h"

#include "Components/PointLightComponent.h"
#include "Components/SceneComponent.h"
#include "Components/SpotLightComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/Canvas.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "GameFramework/PlayerController.h"
#include "KerbsideFramePace.h"
#include "KerbsideJson.h"
#include "KerbsideLiveCity.h"
#include "KerbsidePen.h"
#include "KerbsidePlay.h"
#include "KerbsideWorldActors.h"
#include "Misc/PackageName.h"

using namespace KerbsideJson;

namespace
{
    const TCHAR* Folder = TEXT("/Game/KerbsideRuntime/Court");
    constexpr int32 PartsMost = 96;
    //: Somebody this near a doorway is going through it; the gate gives way to your legs (cm).
    constexpr float ComesCm = 150.f, GateCm = 95.f;
    //: A leaf does not close on you (cm from your middle to the leaf).
    constexpr float ClearCm = 36.f;
    //: Shut again when nobody has been by it for so long (s).
    constexpr float AloneS = 2.f;
    constexpr float GateDegrees = 80.f, GatePerSecond = 260.f;

    UStaticMesh* Mesh(const FString& Name)
    {
        const FString Package = FString::Printf(TEXT("%s/%s"), Folder, *Name);
        return FPackageName::DoesPackageExist(Package) ? LoadObject<UStaticMesh>(nullptr, *FString::Printf(TEXT("%s.%s"), *Package, *Name)) : nullptr;
    }
}

AKerbsideCourthouse::AKerbsideCourthouse()
{
    PrimaryActorTick.bCanEverTick = true;
    RootComponent = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));
}

float AKerbsideCourthouse::SoftFor(int32 Step) { return UKerbsideFramePace::FineLight(Step) ? SoftLeast : 1.f; }

float AKerbsideCourthouse::SoftNext(float Now, int32 Step, float Dt)
{
    return FMath::FInterpConstantTo(Now, SoftFor(Step), Dt, (1.f - SoftLeast) / SoftSeconds);
}

int32 AKerbsideCourthouse::PaceStep() const
{
    const UKerbsideFramePace* Pace = GetWorld() ? GetWorld()->GetSubsystem<UKerbsideFramePace>() : nullptr;
    return Pace ? Pace->Step : 0;
}

void AKerbsideCourthouse::ShowSoft()
{
    for (int32 I = 0; I < Fills.Num(); ++I)
    {
        if (Fills[I]) Fills[I]->SetIntensity(FillLux[I] * Soft);
    }
}

const APawn* AKerbsideCourthouse::You() const
{
    const APlayerController* PC = GetWorld() ? GetWorld()->GetFirstPlayerController() : nullptr;
    return PC ? PC->GetPawn() : nullptr;
}

TArray<FKerbsideDoorLeaf> AKerbsideCourthouse::LeavesFor(const FVector& Middle, bool bAcross, float WideCm, int32 Leaves)
{
    // Which way a leaf turns is told as for the street's doors (tools/unreal/doors.mjs swingSign): into x, or into y.
    TArray<FKerbsideDoorLeaf> Out;
    const FVector Along = bAcross ? FVector(0.0, 1.0, 0.0) : FVector(1.0, 0.0, 0.0);
    for (int32 I = 0; I < FMath::Clamp(Leaves, 1, 2); ++I)
    {
        FKerbsideDoorLeaf& L = Out.AddDefaulted_GetRef();
        L.Hinge = Middle + Along * (I == 0 ? -.5 : .5) * WideCm;
        L.Yaw = (bAcross ? 90.f : 0.f) + (I == 0 ? 0.f : 180.f);
        L.Swing = (bAcross ? -1.f : 1.f) * (I == 0 ? 1.f : -1.f);
        L.WidthCm = Leaves > 1 ? WideCm * .5f - .1f : WideCm;
    }
    return Out;
}

int32 AKerbsideCourthouse::DoorAt(const TArray<FKerbsideCourtDoor>& Doors, const FVector& Feet, float ReachCm)
{
    int32 Best = INDEX_NONE; double Near = ReachCm;
    for (int32 I = 0; I < Doors.Num(); ++I)
    {
        if (Doors[I].bGate) continue;
        const double Cm = FVector::Dist2D(Doors[I].Door.At, Feet);
        if (Cm < Near) { Near = Cm; Best = I; }
    }
    return Best;
}

void AKerbsideCourthouse::Build(const TSharedPtr<FJsonObject>& Court, float ImportYaw)
{
    Yaw = ImportYaw;
    const FVector Corner(Num(Court, TEXT("x")), Num(Court, TEXT("y")), Num(Court, TEXT("z")));
    SetActorLocation(Corner);
    const auto Stand = [this](UStaticMesh* What, bool bMoves)
    {
        UStaticMeshComponent* Part = NewObject<UStaticMeshComponent>(this, NAME_None, RF_Transient);
        Part->SetMobility(EComponentMobility::Movable);
        Part->SetupAttachment(RootComponent);
        Part->SetStaticMesh(What);
        Part->SetCollisionProfileName(TEXT("BlockAll"));
        // (A leaf on its way does not lift you on to it.)
        if (bMoves) Part->CanCharacterStepUpOn = ECB_No;
        Part->SetRelativeRotation(FRotator(0.f, Yaw, 0.f));
        Part->RegisterComponent();
        return Part;
    };
    // Its parts, one mesh a material (tools/unreal/export_court.mjs, play_setup.py import_court); the first one's names, from before it was mended.
    int32 Parts = 0;
    for (const TCHAR* Named : { TEXT("SM_Hall_%02d"), TEXT("SM_Court_%02d") })
    {
        for (; Parts < PartsMost; ++Parts)
        {
            UStaticMesh* Part = Mesh(FString(Named).Replace(TEXT("%02d"), *FString::Printf(TEXT("%02d"), Parts)));
            if (!Part) break;
            Stand(Part, false);
        }
        if (Parts) break;
    }
    // The doors: the city's own leaf in each doorway, and the gate that came with the building.
    UStaticMesh* Leaf = Mesh(TEXT("SM_CourtLeaf"));
    UStaticMesh* Gate = Mesh(TEXT("SM_Hall_gate"));
    for (const TSharedPtr<FJsonObject>& O : Objects(Court, TEXT("doors")))
    {
        FKerbsideCourtDoor D;
        D.bGate = Flag(O, TEXT("gate"));
        UStaticMesh* What = D.bGate ? Gate : Leaf;
        if (!What) continue;
        const bool bAcross = Flag(O, TEXT("across"));
        D.Door.At = Corner + FVector(Num(O, TEXT("x")), Num(O, TEXT("y")), 0.0);
        D.Door.FloorZ = static_cast<float>(Corner.Z);
        D.Door.Into = bAcross ? FVector2D(1.0, 0.0) : FVector2D(0.0, 1.0);
        // (Between its posts: each stands five centimetres into the opening.)
        D.Door.WidthCm = D.bGate ? Float(O, TEXT("wide"), 120.f) : FMath::Max(60.f, Float(O, TEXT("wide"), 100.f) - 11.f);
        D.Door.Leaves = LeavesFor(D.Door.At, bAcross, D.Door.WidthCm, static_cast<int32>(Num(O, TEXT("leaves"), 1.0)));
        const FBox Box = What->GetBoundingBox();
        for (FKerbsideDoorLeaf& L : D.Door.Leaves)
        {
            // (A leaf is made a metre wide and as high as a house's; the gate is its own size.)
            L.Scale = D.bGate ? 1.f : L.WidthCm / 100.f;
            D.ScaleZ = D.bGate || Box.Max.Z < 50.0 ? 1.f : Float(O, TEXT("high"), 240.f) / static_cast<float>(Box.Max.Z);
            D.Drawn.Add(Stand(What, true));
        }
        Hang(D);
        Doors.Add(MoveTemp(D));
    }
    // A lamp under the ceiling every few metres of each room (x, y, z, how far it has to reach).
    const TArray<TSharedPtr<FJsonValue>>& Lamps = *Arr(Court, TEXT("lamps"));
    for (int32 I = 0; I + 3 < Lamps.Num(); I += 4)
    {
        const auto At = [&Lamps, I](int32 K) { return Lamps[I + K].IsValid() && Lamps[I + K]->Type == EJson::Number ? Lamps[I + K]->AsNumber() : 0.0; };
        UPointLightComponent* Lamp = NewObject<UPointLightComponent>(this, NAME_None, RF_Transient);
        Lamp->SetMobility(EComponentMobility::Movable);
        Lamp->SetupAttachment(RootComponent);
        Lamp->SetRelativeLocation(FVector(At(0), At(1), At(2)));
        Lamp->SetIntensityUnits(ELightUnits::Lumens);
        // (The same light on the floor from a high ceiling as from a low one.)
        Lamp->SetIntensity(static_cast<float>(FMath::Clamp(2600.0 * FMath::Square(At(2) / 300.0), 2200.0, 9000.0)));
        Lamp->SetLightColor(FLinearColor(1.f, .93f, .82f));
        Lamp->SetAttenuationRadius(static_cast<float>(FMath::Clamp(At(3) * 1.1 + At(2), 700.0, 1600.0)));
        Lamp->SetSourceRadius(18.f);
        Lamp->SetCastShadows(false);
        Lamp->RegisterComponent();
    }
    // The room's soft light (x, y, z, how far, lux): what comes off the walls and the floor. Without the engine's
    // bounced light the panelling and the front of the jury box were black: at the pace's steps 4 and 5, and at the
    // others while the engine fills its store of light anew (it empties it when the pace changes the store's size, and
    // a room just put up is not in it yet). No shadows, no shine, and nothing of it bounces on.
    const int32 PaceIs = PaceStep();
    Soft = SoftFor(PaceIs);
    const TArray<TSharedPtr<FJsonValue>>& Round = *Arr(Court, TEXT("fills"));
    for (int32 I = 0; I + 4 < Round.Num() && Fills.Num() < 3; I += 5)
    {
        const auto At = [&Round, I](int32 K) { return Round[I + K].IsValid() && Round[I + K]->Type == EJson::Number ? Round[I + K]->AsNumber() : 0.0; };
        UPointLightComponent* Fill = NewObject<UPointLightComponent>(this, NAME_None, RF_Transient);
        Fill->SetMobility(EComponentMobility::Movable);
        Fill->SetupAttachment(RootComponent);
        Fill->SetRelativeLocation(FVector(At(0), At(1), At(2)));
        // (Not by the square of the distance: nearly the same all over the room. Its number is then lux as it is.)
        Fill->SetUseInverseSquaredFalloff(false);
        Fill->SetLightFalloffExponent(1.f);
        Fill->SetAttenuationRadius(static_cast<float>(FMath::Clamp(At(3), 300.0, 2500.0)));
        Fill->SetLightColor(FLinearColor(1.f, .95f, .88f));
        Fill->SetSpecularScale(0.f);
        Fill->SetIndirectLightingIntensity(0.f);
        Fill->SetVolumetricScatteringIntensity(0.f);
        Fill->SetCastShadows(false);
        Fill->RegisterComponent();
        Fills.Add(Fill);
        FillLux.Add(static_cast<float>(At(4)));
    }
    ShowSoft();
    // The light on your chair.
    Beam = NewObject<USpotLightComponent>(this, NAME_None, RF_Transient);
    Beam->SetMobility(EComponentMobility::Movable);
    Beam->SetupAttachment(RootComponent);
    Beam->SetRelativeRotation(FRotator(-90.f, 0.f, 0.f));
    Beam->SetIntensityUnits(ELightUnits::Lumens);
    Beam->SetIntensity(0.f);
    Beam->SetLightColor(FLinearColor(1.f, .72f, .28f));
    Beam->SetInnerConeAngle(9.f);
    Beam->SetOuterConeAngle(17.f);
    Beam->SetAttenuationRadius(520.f);
    Beam->SetCastShadows(false);
    Beam->SetVisibility(false);
    Beam->RegisterComponent();
    UE_LOG(LogTemp, Display, TEXT("Kerbside courthouse: %d parts, %d doors (leaf %s, gate %s), %d lamps, %d soft at %.0f%% (pace step %d)"), Parts, Doors.Num(), Leaf ? TEXT("in") : TEXT("missing"), Gate ? TEXT("in") : TEXT("missing"), Lamps.Num() / 4, Fills.Num(), Soft * 100.f, PaceIs);
    Read(Court);
}

void AKerbsideCourthouse::Read(const TSharedPtr<FJsonObject>& Court)
{
    const TSharedPtr<FJsonObject> C = Obj(Court, TEXT("chair"));
    bChair = C.IsValid();
    if (!bChair) return;
    Chair = FVector(Num(C, TEXT("x")), Num(C, TEXT("y")), Num(C, TEXT("z")));
    if (Beam) Beam->SetWorldLocation(Chair + FVector(0.0, 0.0, 420.0));
}

void AKerbsideCourthouse::Hang(FKerbsideCourtDoor& D) const
{
    for (int32 I = 0; I < D.Drawn.Num(); ++I)
    {
        if (!D.Drawn[I] || !D.Door.Leaves.IsValidIndex(I)) continue;
        // (The gate came lying along the building's south, a leaf along its own length: the leaf's yaw is in the first already.)
        FTransform At = AKerbsideDoors::LeafAt(D.Door.Leaves[I], D.Door.Into, D.Angle * D.Side, Yaw);
        if (D.bGate) At = FTransform(FRotator(0.f, Yaw + D.Door.Leaves[I].Swing * D.Angle * D.Side, 0.f), D.Door.Leaves[I].Hinge);
        FVector Size = At.GetScale3D(); Size.Z = D.ScaleZ; At.SetScale3D(Size);
        D.Drawn[I]->SetWorldTransform(At);
    }
}

void AKerbsideCourthouse::Tick(float Dt)
{
    Super::Tick(Dt);
    const AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    const APawn* Me = You();
    const AKerbsideWalker* Walker = Cast<AKerbsideWalker>(Me);
    const FVector Here = Me ? Me->GetActorLocation() : FVector(0.0, 0.0, 1e9);
    // (Whoever sits by a door is not on their way through it.)
    TArray<TPair<FString, FVector>> Folk;
    if (Play && Play->City) Folk = Play->City->PeopleNear(GetActorLocation() + FVector(700.0, 2000.0, 0.0), 4500.f);
    for (FKerbsideCourtDoor& D : Doors)
    {
        const FVector2D At(D.Door.At);
        const float MeCm = static_cast<float>(FVector2D::Distance(At, FVector2D(Here)));
        bool bComes = D.bGate && MeCm < GateCm, bBy = MeCm < (D.bGate ? GateCm + 25.f : DoorCm);
        FVector2D From(Here);
        for (const TPair<FString, FVector>& F : Folk)
        {
            const double Cm = FVector2D::Distance(At, FVector2D(F.Value));
            if (Cm < ComesCm) { bBy = true; if (Cm < ComesCm * .8 && !bComes) { bComes = true; From = FVector2D(F.Value); } }
        }
        if (bComes && !D.bOpen) { D.bOpen = true; if (D.Angle < 2.f) D.Side = UKerbsideDoorways::SideFor(D.Door, From); }
        D.Alone = bBy ? 0.f : D.Alone + Dt;
        if (D.bOpen && D.Alone > (D.bGate ? .6f : AloneS)) D.bOpen = false;
        const float Next = UKerbsideDoorways::Turn(D.Angle, D.bOpen, Dt, D.bGate ? GateDegrees : UKerbsideDoorways::OpenDegrees, D.bGate ? GatePerSecond : UKerbsideDoorways::DegreesPerSecond);
        if (Next == D.Angle) continue;
        // Not on to you: it waits until you are clear of where it is going, unless it is going away from you.
        bool bClear = true;
        for (const FKerbsideDoorLeaf& L : D.Door.Leaves)
        {
            const float Then = UKerbsideDoorways::LeafCm(L, Next * D.Side, FVector2D(Here)), Was = UKerbsideDoorways::LeafCm(L, D.Angle * D.Side, FVector2D(Here));
            bClear &= Then > ClearCm || Then >= Was;
        }
        if (!bClear) continue;
        D.Angle = Next;
        Hang(D);
    }
    // The soft light makes up for the engine's own when the city's drawing goes a step coarser or finer meanwhile.
    if (const float Next = SoftNext(Soft, PaceStep(), Dt); Next != Soft)
    {
        Soft = Next;
        ShowSoft();
    }
    // The light over your chair comes and goes slowly, till you are in it.
    if (Beam)
    {
        const bool bOn = bChair && !(Walker && Walker->IsSat());
        Glow = FMath::FInterpTo(Glow, bOn ? 1.f : 0.f, Dt, 3.f);
        const bool bSeen = Glow > .02f;
        if (Beam->IsVisible() != bSeen) Beam->SetVisibility(bSeen);
        if (bSeen) Beam->SetIntensity(Glow * (5200.f + 2200.f * FMath::Sin(static_cast<float>(GetWorld()->GetTimeSeconds()) * 2.6f)));
    }
}

void AKerbsideCourthouse::Use()
{
    const APawn* Me = You();
    const AKerbsideWalker* Walker = Cast<AKerbsideWalker>(Me);
    if (!Me || (Walker && Walker->IsSat())) return;
    const FVector Here = Me->GetActorLocation();
    const float Now = static_cast<float>(GetWorld()->GetRealTimeSeconds());
    if (bChair && FVector::Dist2D(Here, Chair) < SitCm)
    {
        // (Asked once: the city's answer takes a moment.)
        if (Now - AskedAt < 1.f) return;
        AskedAt = Now;
        if (AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld())) Play->Act(TEXT("court_sit"));
        return;
    }
    const int32 I = DoorAt(Doors, Here, DoorCm);
    if (I == INDEX_NONE) return;
    FKerbsideCourtDoor& D = Doors[I];
    D.bOpen = !D.bOpen; D.Alone = 0.f;
    if (D.bOpen && D.Angle < 2.f) D.Side = UKerbsideDoorways::SideFor(D.Door, FVector2D(Here));
}

FString AKerbsideCourthouse::Line() const
{
    const APawn* Me = You();
    const AKerbsideWalker* Walker = Cast<AKerbsideWalker>(Me);
    if (!Me || (Walker && Walker->IsSat())) return FString();
    if (bChair && FVector::Dist2D(Me->GetActorLocation(), Chair) < SitCm) return TEXT("Enter: sit down. Your case starts.");
    const int32 I = DoorAt(Doors, Me->GetActorLocation(), DoorCm);
    return I == INDEX_NONE ? FString() : Doors[I].bOpen ? TEXT("Enter: close the door") : TEXT("Enter: open the door");
}

// ---- on the screen (AKerbsidePlay::DrawOn) --------------------------------------------------------

void AKerbsidePlay::DrawCourt(AKerbsideHUD* Hud, UCanvas* Canvas)
{
    using namespace KerbsidePen;
    const AKerbsideCourthouse* Hall = Cast<AKerbsideCourthouse>(Courthouse.Get());
    const APlayerController* PC = GetWorld()->GetFirstPlayerController(); const APawn* Pawn = PC ? PC->GetPawn() : nullptr;
    if (!Hall || !Pawn || bHeld) return;
    const float U = FMath::Clamp(Canvas->ClipY / 900.f, .8f, 1.6f);
    const auto Pictured = [this](const FString& Name, int32 Pixels) { return Picture(Name, Pixels); };
    const AKerbsideWalker* Who = Cast<AKerbsideWalker>(Pawn);
    FVector Chair;
    if (Hall->ChairWaits(Chair) && !(Who && Who->IsSat()))
    {
        FVector Eye; FRotator Facing; PC->GetPlayerViewPoint(Eye, Facing);
        const FVector Place = Chair + FVector(0.0, 0.0, 135.0), Local = Facing.UnrotateVector(Place - Eye);
        const bool bBehind = Local.X < 50.0; const FVector2D Size(Canvas->ClipX, Canvas->ClipY);
        const FVector Seen = bBehind ? FVector::ZeroVector : Hud->Project(Place);
        const FPen Pin{ Canvas, HoldOnScreen(bBehind ? Size * .5 + FVector2D(Local.Y, 0.0) : FVector2D(Seen), bBehind, Size, 90.0 * U), U, Pictured };
        const float Beat = 2.f * FMath::Sin(static_cast<float>(GetWorld()->GetRealTimeSeconds()) * 3.f);
        const FLinearColor Gold = Hex(0xe0a020);
        Pin.Disc(0.f, 0.f, 22.f + Beat, FLinearColor::White); Pin.Disc(0.f, 0.f, 18.f, Gold); Pin.Draw(TEXT("court"), -11.f, -11.f, 22.f, FLinearColor::White);
        const FString Label = FString::Printf(TEXT("Your chair, %d m"), FMath::Max(1, FMath::RoundToInt32(FVector::Dist2D(Pawn->GetActorLocation(), Chair) / 100.0)));
        const float W = Pin.Wide(Label, 16.f, true) + 16.f;
        Pin.Round(-W * .5f, 28.f, W, 25.f, 8.f, Hex(0x14171d, .82f)); Pin.Say(Label, -W * .5f + 8.f, 30.f, 16.f, FLinearColor::White, true);
    }
    if (const FString Now = Hall->Line(); !Now.IsEmpty())
    {
        const FPen Flat{ Canvas, FVector2D(Canvas->ClipX * .5f, Canvas->ClipY * .57f), U, Pictured };
        const float W = Flat.Wide(Now, 19.f, true) + 30.f;
        Flat.Round(-W * .5f, 0.f, W, 38.f, 12.f, Hex(0x14171d, .88f)); Flat.Say(Now, -W * .5f + 15.f, 7.f, 19.f, FLinearColor::White, true);
    }
}
