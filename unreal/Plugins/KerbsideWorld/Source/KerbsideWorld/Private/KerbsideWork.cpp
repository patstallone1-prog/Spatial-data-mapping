#include "KerbsideWork.h"

#include "CableComponent.h"
#include "Camera/PlayerCameraManager.h"
#include "Components/CapsuleComponent.h"
#include "Components/DecalComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/Canvas.h"
#include "Engine/Engine.h"
#include "Engine/Font.h"
#include "Engine/StaticMesh.h"
#include "Engine/Texture2D.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/PlayerController.h"
#include "HAL/IConsoleManager.h"
#include "KerbsideArms.h"
#include "KerbsideBite.h"
#include "KerbsideGaitAnim.h"
#include "KerbsideGlass.h"
#include "KerbsideJson.h"
#include "KerbsideLiveCity.h"
#include "KerbsidePlay.h"
#include "KerbsideWorldActors.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Misc/PackageName.h"
#include "NiagaraComponent.h"
#include "NiagaraFunctionLibrary.h"
#include "NiagaraSystem.h"
#include "PhysicsEngine/BodySetup.h"

using namespace KerbsideJson;

namespace
{
    const TCHAR* GoodsFolder = TEXT("/Game/KerbsideRuntime/Goods");
    const TCHAR* WorkFolder = TEXT("/Game/KerbsideRuntime/Work");
    //: How long a pushed thing is a body for (s); how often where you point is told (s); the hose's length and width (cm).
    constexpr double PushS = 1.6, AimS = .12;
    //: When in the captured lift the hands have hold of the box, and in the setting down when it stands (s).
    constexpr double PickS = 1.85, DropS = 1.2;
    constexpr float HoseCm = 1500.f, HoseWide = 2.f, LineWide = .15f;

    bool Plain(const FString& Name)
    {
        for (const TCHAR C : Name) if (!(FChar::IsAlnum(C) || C == TEXT('_'))) return false;
        return !Name.IsEmpty();
    }
    template <typename T> T* Load(const FString& Path)
    {
        return FPackageName::DoesPackageExist(Path) ? LoadObject<T>(nullptr, *(Path + TEXT(".") + FPackageName::GetShortName(Path))) : nullptr;
    }
    bool Bone(const USkeletalMeshComponent* Body, const TCHAR* End, FVector& At)
    {
        for (int32 B = 0; Body && B < Body->GetNumBones(); ++B) if (Body->GetBoneName(B).ToString().EndsWith(End)) { At = Body->GetSocketLocation(Body->GetBoneName(B)); return true; }
        return false;
    }
    FVector Three(const TArray<TSharedPtr<FJsonValue>>* A) { return A->Num() == 3 ? FVector((*A)[0]->AsNumber(), (*A)[1]->AsNumber(), (*A)[2]->AsNumber()) : FVector::ZeroVector; }
}

#if !UE_BUILD_SHIPPING
// "Kerbside.InTime 12": so many beats tapped as they come, for the picture tour.
static FAutoConsoleCommandWithWorldAndArgs InTimeCommand(TEXT("Kerbside.InTime"), TEXT("Kerbside.InTime <n>: tap the next n beats"),
    FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
    {
        if (UKerbsideWork* Work = World ? World->GetSubsystem<UKerbsideWork>() : nullptr) Work->TapInTime(Args.Num() ? FCString::Atoi(*Args[0]) : 1);
    }));
// "Kerbside.AtWork [cm] [cm up]": stood where the shift wants you next, seen from so far off on whichever side is clear.
static FAutoConsoleCommandWithWorldAndArgs AtWorkCommand(TEXT("Kerbside.AtWork"), TEXT("Stand where the shift wants you next, seen from [cm] off, [cm] up"), FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
{
    if (UKerbsideWork* Work = World ? World->GetSubsystem<UKerbsideWork>() : nullptr) Work->GoToWork(Args.Num() ? FCString::Atof(*Args[0]) : 0.f, Args.Num() > 1 ? FCString::Atof(*Args[1]) : 20.f);
}));
#endif

// ---- the plain parts --------------------------------------------------------------------------------

double UKerbsideWork::OffBeat(double Since, double Every)
{
    if (Every <= 0.0) return 0.0;
    const double In = FMath::Fmod(Since, Every);
    return In > Every * .5 ? In - Every : In;
}

FString UKerbsideWork::TurnWord(float Degrees)
{
    const float D = FMath::UnwindDegrees(Degrees);
    return FMath::Abs(D) < 40.f ? FString() : FMath::Abs(D) > 135.f ? FString(TEXT("behind you")) : D > 0.f ? FString(TEXT("to your right")) : FString(TEXT("to your left"));
}

bool UKerbsideWork::UnderWay(const UWorld* World)
{
    const UKerbsideWork* Work = World ? World->GetSubsystem<UKerbsideWork>() : nullptr;
    return Work && Work->On.bOn;
}

FTransform UKerbsideWork::InTwoHands(const FVector& Upper, const FVector& Lower, float GroundZ, float LongCm, const FVector& Ahead, float ImportYaw)
{
    // The captured hands were on another broom: along the line through them this one ends in the air. So it turns
    // about the point between them till its foot is down, and no further than leaves a hand ``OffCm`` from it: past
    // that the stroke is a lift, and it lifts.
    constexpr double OffCm = 12.0;
    const FVector Mid = (Upper + Lower) * .5, Apart = Lower - Upper;
    const double Half = Apart.Size() * .5, High = Mid.Z - GroundZ, Long = FMath::Max(LongCm - 4.0 - Half, 1.0);
    const FVector Out = Apart.GetSafeNormal2D().IsNearlyZero() ? Ahead.GetSafeNormal2D() : Apart.GetSafeNormal2D();
    const double Flat = FMath::Atan2(Apart.Size2D(), -Apart.Z), Reaches = FMath::Acos(FMath::Clamp(High / Long, 0.0, 1.0));
    const double Turned = FMath::Asin(FMath::Clamp(OffCm / FMath::Max(Half, 1.0), 0.0, 1.0));
    const double Lean = FMath::Max(FMath::Min(Flat, Reaches), Flat - Turned);
    const FVector Down = Out * FMath::Sin(Lean) - FVector::UpVector * FMath::Cos(Lean);
    const FVector Foot = Mid + Down * (Down.Z < -.05 ? FMath::Min(High / -Down.Z, Long) : Long);
    return FTransform(FRotationMatrix::MakeFromZX(-Down, Ahead).ToQuat() * FRotator(0.f, ImportYaw, 0.f).Quaternion(), Foot);
}

bool UKerbsideWork::OnSheet(const FVector& Eye, const FVector& Way, const FVector& Corner, const FVector& U, const FVector& V, FVector2D& Out)
{
    const FVector N = (U ^ V).GetSafeNormal();
    const double Facing = Way | N;
    if (FMath::Abs(Facing) < 1e-4) return false;
    const double T = ((Corner - Eye) | N) / Facing;
    if (T <= 0.0) return false;
    const FVector D = Eye + Way * T - Corner;
    Out = FVector2D((D | U) / FMath::Max(U.SizeSquared(), 1e-6), (D | V) / FMath::Max(V.SizeSquared(), 1e-6));
    return Out.X >= 0.0 && Out.X <= 1.0 && Out.Y >= 0.0 && Out.Y <= 1.0;
}

TArray<uint8> UKerbsideWork::Cells(const FString& Letters)
{
    TArray<uint8> Out; Out.Reserve(Letters.Len());
    for (const TCHAR C : Letters) Out.Add(static_cast<uint8>(FParse::HexDigit(C) * 17));
    return Out;
}

float UKerbsideWork::ImportYaw() const { const AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld()); return Play && Play->City ? Play->City->ImportYaw : 0.f; }

// ---- the models -------------------------------------------------------------------------------------

UStaticMesh* UKerbsideWork::ModelOf(const FString& Name)
{
    if (!Plain(Name)) return nullptr;
    if (const TObjectPtr<UStaticMesh>* Had = Models.Find(Name)) return *Had;
    UStaticMesh* Mesh = ::Load<UStaticMesh>(FString(GoodsFolder) / Name);
    if (!Mesh) Mesh = ::Load<UStaticMesh>(FString(WorkFolder) / (TEXT("SM_") + Name));
    if (Mesh)
    {
        // Something for it to fall on: a box about it, where the import gave none (as KerbsideShopFloor.cpp has it).
        if (!Mesh->GetBodySetup()) Mesh->CreateBodySetup();
        if (UBodySetup* Shape = Mesh->GetBodySetup(); Shape && !Shape->AggGeom.GetElementCount())
        {
            const FBox Box = Mesh->GetBoundingBox();
            FKBoxElem Whole(Box.GetSize().X, Box.GetSize().Y, Box.GetSize().Z);
            Whole.Center = Box.GetCenter();
            Shape->AggGeom.BoxElems.Add(Whole); Shape->InvalidatePhysicsData(); Shape->CreatePhysicsMeshes();
        }
    }
    else UE_LOG(LogTemp, Warning, TEXT("Kerbside work: no model %s"), *Name);
    return Models.Add(Name, Mesh);
}

AActor* UKerbsideWork::Holder()
{
    if (!Keeper.IsValid())
    {
        FActorSpawnParameters Params; Params.ObjectFlags |= RF_Transient;
        AActor* A = GetWorld()->SpawnActor<AActor>(AActor::StaticClass(), FTransform::Identity, Params);
        if (!A) return nullptr;
        A->SetRootComponent(NewObject<USceneComponent>(A, TEXT("Root")));
        A->GetRootComponent()->RegisterComponent();
        Keeper = A;
    }
    return Keeper.Get();
}

UStaticMeshComponent* UKerbsideWork::Part(AActor* OnActor, UStaticMesh* Mesh)
{
    if (!OnActor || !Mesh) return nullptr;
    UStaticMeshComponent* C = NewObject<UStaticMeshComponent>(OnActor);
    C->SetStaticMesh(Mesh);
    C->SetMobility(EComponentMobility::Movable);
    // (Nobody trips on it and no camera stops at it: it meets the ground and the walls alone.)
    C->SetCollisionObjectType(ECC_PhysicsBody);
    C->SetCollisionResponseToAllChannels(ECR_Ignore);
    C->SetCollisionResponseToChannel(ECC_WorldStatic, ECR_Block);
    C->SetCollisionEnabled(ECollisionEnabled::NoCollision);
    C->SetUsingAbsoluteLocation(true); C->SetUsingAbsoluteRotation(true); C->SetUsingAbsoluteScale(true);
    C->RegisterComponent();
    return C;
}

void UKerbsideWork::Stand(FThing& T)
{
    const double Now = GetWorld()->GetTimeSeconds();
    if (!T.bStood)
    {
        if (T.bLater && Now < DropAt) return;
        UStaticMesh* Mesh = ModelOf(T.Model);
        const AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
        if (!Mesh) { T.bStood = true; return; }
        // (Over the ground there; where a height is told -- a shop's floor -- from just above that.)
        float Z = 0.f; const FVector From(T.At.X, T.At.Y, T.bHasZ ? T.At.Z + 60.0 : Play && Play->City ? 20000.0 : T.At.Z);
        if (!AKerbsideLiveCity::FindGround(GetWorld(), From, T.bHasZ ? 200.f : 40000.f, Z)) { if (!T.bHasZ) return; Z = T.At.Z; }
        T.bStood = true; T.Pushed = T.N; T.At.Z = Z;
        T.Part = Part(Holder(), Mesh);
        if (UStaticMeshComponent* C = T.Part.Get())
        {
            const FBox Box = Mesh->GetBoundingBox();
            const FRotator Way(0.f, T.Yaw + ImportYaw(), 0.f);
            const FVector Mid = Way.RotateVector(FVector(Box.GetCenter().X, Box.GetCenter().Y, Box.Min.Z) * T.Scale);
            C->SetWorldTransform(FTransform(Way, FVector(T.At.X, T.At.Y, Z + T.Up) - Mid, FVector(T.Scale)));
        }
        return;
    }
    UStaticMeshComponent* C = T.Part.Get();
    if (!C) return;
    if (T.N != T.Pushed)
    {
        // Shoved to where it is now: a body, pushed that way along the ground, and let come to rest.
        T.Pushed = T.N; T.PushedAt = Now;
        C->SetCollisionEnabled(ECollisionEnabled::PhysicsOnly); C->SetSimulatePhysics(true); C->SetLinearDamping(1.2f); C->SetAngularDamping(2.f);
        C->SetPhysicsLinearVelocity(FVector(0.0, 0.0, 45.0));
    }
    if (T.PushedAt <= 0.0) return;
    const FBoxSphereBounds& B = C->Bounds;
    const FVector To(T.At.X - B.Origin.X, T.At.Y - B.Origin.Y, 0.0);
    // (The broom is behind it till it is there.)
    if (Now - T.PushedAt < PushS) { if (To.Size2D() > 6.0) C->SetPhysicsLinearVelocity(FVector(To.X, To.Y, 0.0).GetClampedToMaxSize2D(110.0) * 2.2 + FVector(0.0, 0.0, C->GetPhysicsLinearVelocity().Z)); return; }
    T.PushedAt = -1.0;
    C->SetSimulatePhysics(false); C->SetCollisionEnabled(ECollisionEnabled::NoCollision);
    // It lies where the city says, on the ground: one caught on something, or fallen through it, is put there.
    float Z = T.At.Z; AKerbsideLiveCity::FindGround(GetWorld(), FVector(T.At.X, T.At.Y, T.At.Z + 60.0), 200.f, Z); T.At.Z = Z;
    const double Low = B.Origin.Z - B.BoxExtent.Z;
    C->AddWorldOffset(FVector(To.Size2D() > 25.0 ? To.X : 0.0, To.Size2D() > 25.0 ? To.Y : 0.0, T.At.Z + T.Up - Low));
}

// ---- films ------------------------------------------------------------------------------------------

void UKerbsideWork::Lay(FFilm& F, float Dt)
{
    const TArray<uint8> Want = Cells(F.Letters);
    if (Want.Num() != F.Cols * F.Rows) return;
    if (!F.bStood)
    {
        const bool bPane = F.On == TEXT("glass"), bGround = F.On == TEXT("ground"), bCar = F.On == TEXT("car");
        const FVector Size(F.U.Size(), F.V.Size(), 0.0);
        if ((bGround || bCar) && F.Corner.Z == 0.0)
        {
            float Z = 0.f; const FVector Mid = F.Corner + (F.U + F.V) * .5;
            if (!AKerbsideLiveCity::FindGround(GetWorld(), FVector(Mid.X, Mid.Y, 20000.0), 40000.f, Z)) return;
            F.Corner.Z = Z + (bCar ? 42.0 : 0.0);   // (over the sill of a car's door)
        }
        UMaterialInterface* Of = ::Load<UMaterialInterface>(FString(WorkFolder) / (bPane ? TEXT("M_KerbsideWorkGlass") : TEXT("M_KerbsideWorkFilm")));
        AActor* A = Holder();
        F.bStood = true;
        if (!Of || !A) return;
        UTexture2D* Mask = UTexture2D::CreateTransient(F.Cols, F.Rows, PF_B8G8R8A8);
        Mask->SRGB = true; Mask->Filter = TF_Bilinear; Mask->AddressX = TA_Clamp; Mask->AddressY = TA_Clamp; Mask->NeverStream = true;
        UMaterialInstanceDynamic* Skin = UMaterialInstanceDynamic::Create(Of, this);
        Kept.Add(Mask); Kept.Add(Skin);
        F.Mask = Mask; F.Skin = Skin;
        const auto Side = [](const FVector& V) { const FVector N = V / FMath::Max(V.SizeSquared(), 1e-6); return FLinearColor(N.X, N.Y, N.Z, 0.f); };
        Skin->SetVectorParameterValue(TEXT("FilmO"), FLinearColor(F.Corner.X, F.Corner.Y, F.Corner.Z, 0.f));
        Skin->SetVectorParameterValue(TEXT("FilmU"), Side(F.U)); Skin->SetVectorParameterValue(TEXT("FilmV"), Side(F.V));
        Skin->SetTextureParameterValue(TEXT("Mask"), Mask);
        const bool bWet = F.Kind == TEXT("wet"), bPaint = F.Kind == TEXT("paint"), bSoap = F.Kind == TEXT("soap");
        Skin->SetVectorParameterValue(TEXT("Colour"), bWet ? FLinearColor(.012f, .011f, .01f) : bPaint ? F.Colour : bSoap ? FLinearColor(.8f, .82f, .84f) : FLinearColor(.085f, .07f, .05f));
        Skin->SetScalarParameterValue(TEXT("Rough"), bWet ? .12f : bPaint ? .55f : bSoap ? .3f : .9f);
        Skin->SetScalarParameterValue(TEXT("Speckle"), bWet || bPaint ? 0.f : 1.f);
        Skin->SetScalarParameterValue(TEXT("Strength"), F.Strength * (bWet ? .5f : bPaint ? 1.f : bSoap ? .5f : .62f));
        const FVector Out = (F.U ^ F.V).GetSafeNormal(), Mid = F.Corner + (F.U + F.V) * .5;
        if (bPane)
        {
            // A sheet of film a hair off the glass, on the engine's own plane.
            UStaticMesh* Plane = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Plane.Plane"));
            UStaticMeshComponent* C = Part(A, Plane);
            if (!C) return;
            C->SetWorldTransform(FTransform(FRotationMatrix::MakeFromXY(F.U, F.V).ToQuat(), Mid, FVector(Size.X * .01, Size.Y * .01, 1.0)));
            C->SetMaterial(0, Skin); C->SetCastShadow(false);
            F.Part = C;
        }
        else
        {
            UDecalComponent* D = NewObject<UDecalComponent>(A);
            D->SetUsingAbsoluteLocation(true); D->SetUsingAbsoluteRotation(true); D->SetUsingAbsoluteScale(true);
            D->DecalSize = FVector(bGround ? 25.0 : bCar ? 32.0 : 70.0, Size.X * .5, Size.Y * .5);
            D->SetWorldLocationAndRotation(Mid, FRotationMatrix::MakeFromXY(-Out, F.U).ToQuat());
            D->SetDecalMaterial(Skin); D->FadeScreenSize = 0.f; D->SortOrder = bPaint ? 3 : bWet ? 2 : 1;
            D->RegisterComponent();
            F.Part = D;
        }
    }
    // It comes and goes in half a second, not from one picture to the next.
    bool bNew = F.Shown.Num() != Want.Num();
    if (bNew) { F.Shown.SetNum(Want.Num()); for (int32 I = 0; I < Want.Num(); ++I) F.Shown[I] = Want[I]; }
    for (int32 I = 0; I < Want.Num(); ++I) if (!FMath::IsNearlyEqual(F.Shown[I], static_cast<float>(Want[I]), .5f)) { F.Shown[I] = FMath::FInterpConstantTo(F.Shown[I], Want[I], Dt, 520.f); bNew = true; }
    UTexture2D* Mask = F.Mask.Get();
    if (!bNew || !Mask || !Mask->GetPlatformData() || !Mask->GetPlatformData()->Mips.Num()) return;
    FTexture2DMipMap& Mip = Mask->GetPlatformData()->Mips[0];
    if (uint8* To = static_cast<uint8*>(Mip.BulkData.Lock(LOCK_READ_WRITE)))
        for (int32 I = 0; I < Want.Num(); ++I)
        {
            // (Kept as sRGB, for that is how the film reads it.)
            const uint8 V = FLinearColor(F.Shown[I] / 255.f, 0.f, 0.f).ToFColorSRGB().R;
            To[I * 4] = To[I * 4 + 1] = To[I * 4 + 2] = V; To[I * 4 + 3] = 255;
        }
    Mip.BulkData.Unlock();
    Mask->UpdateResource();
}

// ---- what the city says -----------------------------------------------------------------------------

void UKerbsideWork::Read(const TSharedPtr<FJsonObject>& Work)
{
    const double Now = GetWorld()->GetTimeSeconds();
    const auto Place = [](const TSharedPtr<FJsonObject>& O) { return FVector(Num(O, TEXT("x")), Num(O, TEXT("y")), Num(O, TEXT("z"))); };
    const auto O = Obj(Work, TEXT("on"));
    const bool bWas = On.bOn; const FString Was = On.Act;
    On = FOn();
    Jet = Str(O, TEXT("jet")); Rope = Str(O, TEXT("rope")); AimAt = Str(O, TEXT("aim")); bLine = false;
    if (O.IsValid())
    {
        On.bOn = true; On.Act = Str(O, TEXT("act")); On.Play = Str(O, TEXT("play")); On.Word = Str(O, TEXT("word")); On.Clip = Str(O, TEXT("clip")); On.Each = Str(O, TEXT("each")); On.Hand = Str(O, TEXT("hand"));
        On.K = Float(O, TEXT("k")); On.Done = static_cast<int32>(Num(O, TEXT("done"))); On.Of = static_cast<int32>(Num(O, TEXT("of"))); On.bHeld = Flag(O, TEXT("held"));
        On.bFace = HasNum(O, TEXT("face")); On.Face = Float(O, TEXT("face"));
        On.EveryS = Float(Obj(O, TEXT("beat")), TEXT("every_ms")) * .001f;
        if (const auto L = Obj(O, TEXT("line")); L.IsValid()) { bLine = true; LineTo = Place(L); }
    }
    if (On.bOn && (!bWas || Was != On.Act)) { BeganAt = Now; DoneShown = On.Done; }
    const auto L = Obj(Work, TEXT("load"));
    const FString Had = Load; const bool bHadBig = bLoadBig; const float HadScale = LoadScale;
    Load = Str(L, TEXT("model")); bLoadBig = Flag(L, TEXT("big")); LoadScale = Float(L, TEXT("s"), 1.f); LoadFace = Float(L, TEXT("face"));
    Did = Str(Work, TEXT("did"));
    // (The box comes up when the hands are down at it, and stands when they have put it there.)
    if (Had.IsEmpty() && bLoadBig && !Load.IsEmpty()) PickAt = Now + PickS;
    if (!Had.IsEmpty() && Load.IsEmpty() && Did == TEXT("set")) { Laid = Had; bLaidBig = bHadBig; LaidScale = HadScale; DropAt = Now + DropS; }
    const auto S = Obj(Work, TEXT("shift"));
    bShift = !Of(S, TEXT("on"), EJson::Boolean).IsValid() || Flag(S, TEXT("on")); Sign = Str(Work, TEXT("sign"));
    Title = Str(S, TEXT("title")); Task = Str(S, TEXT("task")); bGoal = HasNum(S, TEXT("x")); Goal = Place(S); GoalFace = Float(S, TEXT("face"));
    Employers.Reset();
    for (const TSharedPtr<FJsonValue>& V : *Arr(Work, TEXT("at"))) if (V.IsValid() && V->Type == EJson::String) Employers.Add(V->AsString());
    const auto B = Obj(Work, TEXT("boards"));
    BoardsOn = Str(B, TEXT("id")); BoardsUp = static_cast<int32>(Num(B, TEXT("n")));
    for (TPair<FString, FThing>& T : Things) T.Value.bSeen = false;
    for (const auto& Q : Objects(Work, TEXT("things")))
    {
        FThing& T = Things.FindOrAdd(Str(Q, TEXT("id")));
        T.bSeen = true; T.Model = Str(Q, TEXT("model")); T.N = static_cast<int32>(Num(Q, TEXT("n")));
        const FVector At = Place(Q); T.At.X = At.X; T.At.Y = At.Y;
        if (T.Model == Laid && !T.bStood && Now < DropAt) T.bLater = true;
        if (!T.bStood) { T.At.Z = At.Z; T.bHasZ = HasNum(Q, TEXT("z")); T.Yaw = Float(Q, TEXT("yaw")); T.Up = Float(Q, TEXT("up")); T.Scale = Float(Q, TEXT("s"), 1.f); }
    }
    for (auto It = Things.CreateIterator(); It; ++It) if (!It.Value().bSeen && !(bLoadBig && It.Value().Model == Load && Now < PickAt)) { if (It.Value().Part.IsValid()) It.Value().Part->DestroyComponent(); It.RemoveCurrent(); }
    for (TPair<FString, FFilm>& F : Films) F.Value.bSeen = false;
    for (const auto& Q : Objects(Work, TEXT("films")))
    {
        FFilm& F = Films.FindOrAdd(Str(Q, TEXT("id")));
        F.bSeen = true; F.Letters = Str(Q, TEXT("cells"));
        if (F.bStood) continue;
        F.Kind = Str(Q, TEXT("kind")); F.On = Str(Q, TEXT("on")); F.Corner = Place(Q); F.U = Three(Arr(Q, TEXT("u"))); F.V = Three(Arr(Q, TEXT("v")));
        F.Cols = FMath::Clamp(static_cast<int32>(Num(Q, TEXT("cols"))), 1, 64); F.Rows = FMath::Clamp(static_cast<int32>(Num(Q, TEXT("rows"))), 1, 64); F.Strength = Float(Q, TEXT("strength"), 1.f);
        Paint(Str(Q, TEXT("colour")), F.Colour);
    }
    for (auto It = Films.CreateIterator(); It; ++It) if (!It.Value().bSeen)
    {
        if (It.Value().Part.IsValid()) It.Value().Part->DestroyComponent();
        Kept.Remove(It.Value().Mask.Get()); Kept.Remove(It.Value().Skin.Get());
        It.RemoveCurrent();
    }
}

// ---- each frame ---------------------------------------------------------------------------------------

void UKerbsideWork::Hold(const FString& Model, double Seconds) { Bite = Model; BiteTill = GetWorld()->GetTimeSeconds() + Seconds; }

void UKerbsideWork::Carry(AKerbsideWalker* Who)
{
    USkeletalMeshComponent* Body = Who ? Who->GetMesh() : nullptr;
    const double Now = GetWorld()->GetTimeSeconds();
    const bool bLaid = Load.IsEmpty() && Now < DropAt, bBig = bLaid ? bLaidBig : bLoadBig;
    const float Size = bLaid ? LaidScale : LoadScale;
    const bool bBite = Now < BiteTill && Load.IsEmpty() && !bLaid && !On.bOn;
    const FString Held = bLaid ? Laid : bBig && Now < PickAt ? FString() : Load, Hand = !Held.IsEmpty() ? Held : On.bOn ? On.Hand : bBite ? Bite : FString();
    if (HandShown != Hand || (HandPart.IsValid() && HandPart->GetOwner() != Who))
    {
        if (HandPart.IsValid()) HandPart->DestroyComponent();
        HandPart.Reset(); HandShown = Hand;
        if (Body && !Hand.IsEmpty()) HandPart = Part(Who, ModelOf(Hand));
    }
    UStaticMeshComponent* C = HandPart.Get();
    FVector At, Along, Palm, Left;
    if (!C || !Body || !AKerbsideLiveCity::HandOf(Body, At, Along, Palm)) return;
    if (C->bOwnerNoSee != Body->bOwnerNoSee) C->SetOwnerNoSee(Body->bOwnerNoSee);
    const FBox Box = C->GetStaticMesh()->GetBoundingBox();
    const FVector Ahead = Who->GetActorForwardVector(); const float Turn = ImportYaw(), Tall = Box.GetSize().Z;
    const bool bTwo = Bone(Body, TEXT("LeftHand"), Left);
    const FRotator Upright(0.f, Who->GetActorRotation().Yaw + Turn, 0.f);
    if (!Held.IsEmpty() && bBig && bTwo)
    {
        // Between the two hands, as far out as they are, level.
        const FVector Mid = (At + Left) * .5 + Ahead * (Box.GetSize().GetMin() * .25 * Size) + FVector(0.0, 0.0, 2.0);
        C->SetWorldTransform(FTransform(Upright, Mid - FVector(0.0, 0.0, Tall * .45 * Size), FVector(Size)));
        return;
    }
    if (Hand == TEXT("imp_trash_bag") || Hand == TEXT("watering_can"))
    {
        // By its neck, or its handle: it hangs.
        const bool bCan = Hand == TEXT("watering_can");
        const FRotator Way(bCan && !Jet.IsEmpty() ? -28.f : 0.f, Upright.Yaw - Turn, 0.f);
        C->SetWorldTransform(FTransform(Way.Quaternion() * FRotator(0.f, Turn, 0.f).Quaternion(), At + Along * 9.0 - FVector(0.0, 0.0, Tall * (bCan ? .85 : .93))));
        return;
    }
    if (Hand == TEXT("push_broom") && bTwo)
    {
        const bool bRight = At.Z > Left.Z;
        C->SetWorldTransform(InTwoHands(bRight ? At : Left, bRight ? Left : At, Who->GetActorLocation().Z - Who->GetCapsuleComponent()->GetScaledCapsuleHalfHeight() + 1.f, Tall, Ahead, Turn));
        return;
    }
    FVector Fore, Small;
    if (bBite && Bone(Body, TEXT("RightHandIndex1"), Fore) && Bone(Body, TEXT("RightHandPinky1"), Small))
    {
        // A cup or a sandwich: in the fingers by its middle, its top the thumb's way, so that it tips as the hand does.
        FVector Up = (Fore - Small).GetSafeNormal(), Out;
        UKerbsideGaitAnim* Gait = Cast<UKerbsideGaitAnim>(Body->GetAnimInstance());
        FQuat Way = FRotationMatrix::MakeFromZX(Up, Along).ToQuat() * FRotator(0.f, Turn, 0.f).Quaternion(); FVector Lie = At + Along * 9.0 + Palm * (2.0 + Box.GetSize().Y * .4);
        // (What is eaten comes out of the fingers towards the mouth, held by its other end: sitting, the thumb's side is the far one.)
        if (FKerbsideBite::WayOut(Gait, Body, Out)) { Way = FKerbsideBite::Turned(Box.GetSize(), Out, Up ^ Along); Lie = At + Along * 9.0 + Palm * (2.0 + Box.GetSize().GetMin() * .4) + Out * FKerbsideBite::Long(Box.GetSize()) * .22; }
        const FTransform Lies(Way, Lie - Way.RotateVector(Box.GetCenter()));
        C->SetWorldTransform(Lies);
        FKerbsideBite::Bring(Gait, Body, At, Lies, Box, Up);
        return;
    }
    if (Tall > Box.GetSize().X * 1.5 && Bone(Body, TEXT("RightHandIndex1"), Fore) && Bone(Body, TEXT("RightHandPinky1"), Small))
    {
        // A handle in the fist: out of it on the thumb's side, its working face the way the knuckles go.
        const FVector Up = (Fore - Small).GetSafeNormal();
        const float Grip = Hand == TEXT("fishing_rod") ? .1f : .22f, Extra = Hand.Contains(TEXT("hammer")) ? 90.f : 0.f;
        C->SetWorldTransform(FTransform(FRotationMatrix::MakeFromZX(Up, Along).ToQuat() * FRotator(0.f, Turn + Extra, 0.f).Quaternion(), At + Along * 8.0 + Palm * 3.0 - Up * Tall * Grip));
        return;
    }
    // Flat in the palm.
    C->SetWorldTransform(FTransform(FRotationMatrix::MakeFromZX(Palm, Along).ToQuat() * FRotator(0.f, Turn, 0.f).Quaternion(), At + Along * 9.0 + Palm * 3.0));
}

void UKerbsideWork::Water(AKerbsideWalker* Who, const FVector& From, float Dt)
{
    // The hose from its coil to the hand, the line from the rod's tip to the water: the engine's own rope, while it is wanted.
    const FThing* Coil = Rope.IsEmpty() ? nullptr : Things.Find(Rope);
    const bool bHose = Coil && Coil->Part.IsValid(), bWant = On.bOn && (bHose || (bLine && HandPart.IsValid()));
    if (!bWant && Cable.IsValid()) { Cable->DestroyComponent(); Cable.Reset(); }
    if (bWant)
    {
        const FVector A = bHose ? Coil->Part->Bounds.Origin : HandPart->GetComponentTransform().TransformPosition(FVector(0.0, 0.0, HandPart->GetStaticMesh()->GetBoundingBox().Max.Z)), B = bHose ? From : LineTo;
        if (!Cable.IsValid())
        {
            UCableComponent* C = NewObject<UCableComponent>(Holder());
            C->bAttachStart = C->bAttachEnd = true;
            C->CableWidth = bHose ? HoseWide : LineWide; C->NumSides = bHose ? 8 : 3; C->NumSegments = bHose ? 40 : 14; C->TileMaterial = 40.f;
            C->bEnableCollision = bHose; C->CollisionFriction = .6f; C->SolverIterations = bHose ? 8 : 3; C->bEnableStiffness = bHose; C->SubstepTime = .01f;
            C->SetCollisionProfileName(TEXT("NoCollision")); C->SetCollisionResponseToAllChannels(ECR_Ignore); C->SetCollisionResponseToChannel(ECC_WorldStatic, ECR_Block);
            if (bHose) C->SetCollisionEnabled(ECollisionEnabled::QueryOnly);
            C->SetMaterial(0, bHose ? Coil->Part->GetMaterial(0) : ::Load<UMaterialInterface>(TEXT("/Game/KerbsideRuntime/Live/Materials/MI_KerbsideLive_metal")));
            C->SetUsingAbsoluteLocation(true); C->SetUsingAbsoluteRotation(true); C->SetUsingAbsoluteScale(true);
            C->SetWorldLocation(A); C->EndLocation = B - A; C->CableLength = FVector::Dist(A, B) * 1.1;
            C->RegisterComponent();
            Cable = C;
        }
        Cable->SetWorldLocation(A); Cable->EndLocation = B - A;
        Cable->CableLength = FMath::Min(HoseCm, FVector::Dist(A, B) * (bHose ? 1.12 : 1.01) + (bHose ? 25.0 : 0.0));
    }
    // The water itself, from the hand to where it lands.
    const bool bWater = bSpray && On.bHeld && !Jet.IsEmpty();
    if (bWater && !Spray.IsValid())
        if (UNiagaraSystem* Of = ::Load<UNiagaraSystem>(FString(WorkFolder) / TEXT("NS_KerbsideWater")))
            Spray = UNiagaraFunctionLibrary::SpawnSystemAtLocation(GetWorld(), Of, From, FRotator::ZeroRotator, FVector(1.0), false, true);
    if (Spray.IsValid())
    {
        const FVector To = SprayTo - From; const double Far = FMath::Max(To.Size2D(), 30.0);
        Spray->SetWorldLocationAndRotation(From, FRotationMatrix::MakeFromZ(To.GetSafeNormal() + FVector(0.0, 0.0, FMath::Min(.35, Far / 900.0))).ToQuat());
        if (!bWater) { Spray->DestroyComponent(); Spray.Reset(); }
    }
}

void UKerbsideWork::Aim(AKerbsideWalker* Who, APlayerController* PC)
{
    bSpray = false;
    const FFilm* F = AimAt.IsEmpty() ? nullptr : Films.Find(AimAt);
    if (!F || !F->bStood || On.Play != TEXT("aim")) return;
    FVector2D At;
    const FVector Eye = PC->PlayerCameraManager->GetCameraLocation(), Way = PC->PlayerCameraManager->GetCameraRotation().Vector();
    const bool bOn = OnSheet(Eye, Way, F->Corner, F->U, F->V, At);
    if (!bOn) At = FVector2D(FMath::Clamp(At.X, 0.0, 1.0), FMath::Clamp(At.Y, 0.0, 1.0));
    bSpray = true; SprayTo = F->Corner + F->U * At.X + F->V * At.Y;
    const double Now = GetWorld()->GetTimeSeconds();
    if (!bOn || !On.bHeld || Now - AimedAt < AimS) return;
    AimedAt = Now;
    if (AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld())) Play->Act(TEXT("work_aim"), FString::Printf(TEXT("\"u\":%.3f,\"v\":%.3f"), At.X, At.Y));
}

void UKerbsideWork::Tap()
{
    const double Now = GetWorld()->GetTimeSeconds();
    if (!On.bOn || On.EveryS <= 0.f || Now - TappedAt < .3) return;
    TappedAt = Now;
    const double Off = OffBeat(Now - BeganAt, On.EveryS);
    if (FMath::Abs(Off) < .17) HitAt = Now;
    if (AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld())) Play->Act(TEXT("work_beat"), FString::Printf(TEXT("\"off\":%.0f"), Off * 1000.0));
}

void UKerbsideWork::Tick(float Dt)
{
    Super::Tick(Dt);
    APlayerController* PC = GetWorld()->GetFirstPlayerController();
    AKerbsideWalker* Who = PC ? Cast<AKerbsideWalker>(PC->GetPawn()) : nullptr;
    AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    const double Now = GetWorld()->GetTimeSeconds();
    for (TPair<FString, FThing>& T : Things) Stand(T.Value);
    for (TPair<FString, FFilm>& F : Films) Lay(F.Value, Dt);
    // The boards that are up so far, as the city will have them all in the end (UKerbsideGlass).
    if (BoardsOn.IsEmpty() ? BoardsShown >= 0 : BoardsShown != BoardsUp)
    {
        if (BoardActor.IsValid()) BoardActor->Destroy();
        BoardActor.Reset(); BoardsShown = BoardsOn.IsEmpty() ? -1 : BoardsUp;
        if (UKerbsideGlass* Glass = GetWorld()->GetSubsystem<UKerbsideGlass>(); Glass && BoardsShown > 0) BoardActor = Glass->BoardsUpTo(BoardsOn, BoardsShown);
    }
    if (!Who || !Play) return;
    const bool bDown = PC->IsInputKeyDown(EKeys::R);
    if (On.bOn)
    {
        // Let go: said, and said again till it is heard.
        if (On.bHeld && On.Play != TEXT("beat") && !bDown && Now - ToldAt > .35) { ToldAt = Now; Play->Act(TEXT("work_hold"), TEXT("\"on\":false")); }
        if (On.EveryS > 0.f)
        {
            if (Now - BeganAt > .3 && PC->WasInputKeyJustPressed(EKeys::R)) Tap();
            if (Taps > 0 && Now - TappedAt > On.EveryS * .5 && Now - BeganAt > .5 && FMath::Abs(OffBeat(Now - BeganAt, On.EveryS)) < .03) { --Taps; Tap(); }
        }
        if (On.bFace && On.bHeld && Who->GetVelocity().Size2D() < 20.0) Who->FaceNow(On.Face);
    }
    // The captured move: gone round while you are at it, or once for each piece.
    const bool bMoves = Who->GetVelocity().Size2D() > 30.0, bLoaded = !Load.IsEmpty() && bLoadBig;
    if (bMoves) { PickAt = FMath::Min(PickAt, Now); DropAt = FMath::Min(DropAt, Now); }
    else if (bLoaded && Now < PickAt) Who->FaceNow(LoadFace);
    const bool bHold = (On.bOn && On.bHeld && !On.Clip.IsEmpty() && !bMoves) || (bLoaded && Did.IsEmpty());
    if (!Did.IsEmpty() && Did != DidShown && (bLoaded || Did == TEXT("set"))) Who->PlayAct(Did == TEXT("lift") ? TEXT("LiftBox") : TEXT("SetDown"));
    DidShown = Did;
    if (On.bOn && On.bHeld && !On.Each.IsEmpty() && (Now - BeganAt < Dt * 1.5 || On.Done != DoneShown)) { DoneShown = On.Done; Who->PlayAct(FName(*On.Each)); }
    if (bHold) Who->HoldAct(bLoaded ? (bMoves ? FName(TEXT("CarryBox")) : FName(TEXT("HoldBox"))) : FName(*On.Clip));
    else if (bWasHeld) Who->HoldAct(NAME_None);
    bWasHeld = bHold;
    Carry(Who);
    Aim(Who, PC);
    FVector At, Along, Palm;
    if (AKerbsideLiveCity::HandOf(Who->GetMesh(), At, Along, Palm))
        Water(Who, Jet == TEXT("can") && HandPart.IsValid() ? HandPart->Bounds.Origin + Who->GetActorForwardVector() * 20.0 : At + Along * 12.0, Dt);
}

void UKerbsideWork::GoToWork(float Off, float Up)
{
    const APlayerController* PC = GetWorld()->GetFirstPlayerController();
    AKerbsideWalker* Who = PC ? Cast<AKerbsideWalker>(PC->GetPawn()) : nullptr;
    UE_LOG(LogTemp, Display, TEXT("Kerbside work: to %s at %s, %.0f"), *Task, *Goal.ToCompactString(), GoalFace);
    if (!Who || !bGoal) return;
    // (On this floor if it goes on to there; else on the ground under the sky.)
    const double Feet = Who->GetActorLocation().Z - Who->GetSimpleCollisionHalfHeight(); float Z = 0.f;
    if (AKerbsideLiveCity::FindGround(GetWorld(), FVector(Goal.X, Goal.Y, Feet + 60.0), 200.f, Z) || AKerbsideLiveCity::FindGround(GetWorld(), FVector(Goal.X, Goal.Y, 20000.0), 40000.f, Z)) Who->StandIn(FVector(Goal.X, Goal.Y, Z), GoalFace);
    if (Off <= 0.f || !GEngine) return;
    // (The first side, going round from ahead, with nothing between the eye and you.)
    const FVector Mid(Goal.X, Goal.Y, Z + 95.0); FCollisionQueryParams Params(SCENE_QUERY_STAT(KerbsideWorkEye), false, Who);
    float Best = 60.f, Far = 0.f;
    for (const float D : { 100.f, -100.f, 130.f, -130.f, 65.f, -65.f, 35.f, -35.f })
    {
        // (No trace stops at a car: its own box is asked.)
        FHitResult Hit; const FVector To = Mid + FRotator(0.f, GoalFace + D, 0.f).Vector() * (Off + 25.f) + FVector(0.0, 0.0, Up);
        float Clear = GetWorld()->LineTraceSingleByChannel(Hit, Mid, To, ECC_Camera, Params) ? Hit.Distance : Off + 25.f;
        const AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld()); AKerbsideLiveCity::FTaken Car;
        for (float Way = 60.f; Play && Play->City && Way < Clear; Way += 40.f) if (Play->City->NearestVehicle(Mid + (To - Mid).GetSafeNormal() * Way, 45.f, Car)) { Clear = Way - 40.f; break; }
        if (Clear > Far + 5.f) { Far = Clear; Best = D; }
    }
    GEngine->Exec(GetWorld(), *FString::Printf(TEXT("Kerbside.From %.0f %.0f %.0f 72"), Best, FMath::Max(90.f, FMath::Min(Off, Far - 20.f)), Up));
}

TStatId UKerbsideWork::GetStatId() const { RETURN_QUICK_DECLARE_CYCLE_STAT(UKerbsideWork, STATGROUP_Tickables); }
void UKerbsideWork::Deinitialize() { Things.Reset(); Films.Reset(); Super::Deinitialize(); }

void UKerbsideWork::DrawOn(AKerbsideHUD* Hud, UCanvas* Canvas) const
{
    const APlayerController* PC = GetWorld()->GetFirstPlayerController();
    if (!Hud || !Canvas || !PC || !PC->GetPawn()) return;
    UFont* Font = GEngine ? GEngine->GetMediumFont() : nullptr;
    const float W = Canvas->ClipX, H = Canvas->ClipY;
    const FLinearColor Back(0.f, 0.f, 0.f, .5f), Gold(1.f, .72f, .1f);
    const auto Boxed = [&](const FString& Text, float X, float Y, float Scale)
    {
        float Wide = 0.f, High = 0.f; Hud->GetTextSize(Text, Wide, High, Font, Scale);
        if (X == W * .5f) X = AKerbsidePlay::FootX(GetWorld(), W, Wide + 20.f, Y + High + 4.f) + Wide * .5f + 10.f;   // (beside the map in the corner)
        Hud->DrawRect(Back, X - Wide * .5f - 10.f, Y - 4.f, Wide + 20.f, High + 8.f);
        Hud->DrawText(Text, FLinearColor::White, X - Wide * .5f, Y, Font, Scale);
    };
    const FVector Here = PC->GetPawn()->GetActorLocation();
    if (!Title.IsEmpty() && !On.bOn)
    {
        // The shift, and over the place itself the way to what is next.
        const double Away = bGoal ? FVector::Dist2D(Goal, Here) / 100.0 : 0.0;
        // (Top left, clear of the notices: the two were written over each other.)
        const bool bOff = bGoal && !Task.IsEmpty() && Away > 3.0;
        const float Round = bOff ? FMath::RadiansToDegrees(FMath::Atan2(Goal.Y - Here.Y, Goal.X - Here.X)) - PC->GetControlRotation().Yaw : 0.f;
        const FString Side = TurnWord(Round), Say = Task.IsEmpty() ? Title : Task;
        const FString Line = (bShift ? TEXT("At work: ") : TEXT("New job: ")) + (bOff ? FString::Printf(TEXT("%s, %.0f m%s%s"), *Say, Away, Side.IsEmpty() ? TEXT("") : TEXT(" "), *Side) : Say);
        float Wide = 0.f, High = 0.f; Hud->GetTextSize(Line, Wide, High, Font, 1.f);
        Boxed(Line, 24.f + Wide * .5f, H * .035f, 1.f);
        FVector2D Screen;
        if (bOff && Side.IsEmpty() && PC->ProjectWorldLocationToScreen(FVector(Goal.X, Goal.Y, Here.Z + 60.0), Screen) && Screen.X > 0.0 && Screen.Y > 0.0 && Screen.X < W && Screen.Y < H)
        {
            // (Seven dots high it was, and nobody saw it.)
            for (int32 I = 0; I < 16; ++I) Hud->DrawRect(Gold, Screen.X - 16.f + I, Screen.Y + I, 32.f - I * 2.f, 1.f);
            Boxed(FString::Printf(TEXT("%.0f m"), Away), Screen.X, Screen.Y - 28.f, .9f);
        }
        // Out of sight: at the edge of the picture you would turn to.
        else if (bOff)
        {
            const bool bRight = FMath::UnwindDegrees(Round) > 0.f; const float X = bRight ? W - 40.f : 40.f, Y = H * .45f;
            for (int32 I = 0; I < 16; ++I) Hud->DrawRect(Gold, bRight ? X + I : X - I, Y - 16.f + I, 1.f, 32.f - I * 2.f);
        }
    }
    // By a door that has work, or in a shop away from its counter: what it is and where to ask.
    if (const UKerbsideArms* Arms = GetWorld()->GetSubsystem<UKerbsideArms>(); !Sign.IsEmpty() && !On.bOn && !(Arms && !Arms->Line().IsEmpty())) Boxed(Sign, W * .5f, H * .775f, 1.05f);   // (just over the door's own line, not over your back)
    if (!On.bOn) return;
    const float Wide = 220.f, X = (W - Wide) * .5f, Y = H * .76f;
    Boxed(On.Play == TEXT("beat") ? FString::Printf(TEXT("%s: tap R on the mark"), *On.Word) : On.bHeld ? On.Word : FString::Printf(TEXT("Hold R: %s"), *On.Word), W * .5f, Y - 32.f, 1.05f);
    Hud->DrawRect(FLinearColor(0.f, 0.f, 0.f, .55f), X - 3.f, Y - 3.f, Wide + 6.f, 14.f);
    Hud->DrawRect(Gold, X, Y, Wide * FMath::Clamp(On.K, 0.f, 1.f), 8.f);
    if (On.Play == TEXT("aim")) { const FLinearColor Ink(1.f, 1.f, 1.f, .85f); Hud->DrawRect(Ink, W * .5f - 2.f, H * .5f - 2.f, 4.f, 4.f); }
    if (On.EveryS <= 0.f) return;
    // The beat: a mark that crosses to the middle and is there on it.
    const double Now = GetWorld()->GetTimeSeconds(), Off = OffBeat(Now - BeganAt, On.EveryS) / On.EveryS;
    const float Low = Y + 24.f, Half = Wide * .5f, Fair = Half * (.17f / (On.EveryS * .5f));
    Hud->DrawRect(FLinearColor(0.f, 0.f, 0.f, .55f), X - 3.f, Low - 3.f, Wide + 6.f, 18.f);
    Hud->DrawRect(Now - HitAt < .25 ? FLinearColor(.2f, .8f, .25f, .95f) : FLinearColor(1.f, 1.f, 1.f, .35f), W * .5f - Fair, Low, Fair * 2.f, 12.f);
    Hud->DrawRect(Gold, W * .5f + static_cast<float>(Off) * Wide - 2.f, Low - 2.f, 4.f, 16.f);
}
