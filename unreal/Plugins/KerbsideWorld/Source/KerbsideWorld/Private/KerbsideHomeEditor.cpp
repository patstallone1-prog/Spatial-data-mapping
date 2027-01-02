#include "KerbsideHomeEditor.h"

#include "Camera/CameraComponent.h"
#include "Components/DirectionalLightComponent.h"
#include "Components/SkyLightComponent.h"
#include "Engine/TextureCube.h"
#include "Engine/GameViewportClient.h"
#include "ShowFlags.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/AssetManager.h"
#include "Engine/StaticMesh.h"
#include "Engine/StreamableManager.h"
#include "Engine/Texture2D.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "Framework/Application/IInputProcessor.h"
#include "Framework/Application/SlateApplication.h"
#include "GameFramework/Pawn.h"
#include "GameFramework/PlayerController.h"
#include "HAL/IConsoleManager.h"
#include "ImageUtils.h"
#include "KerbsideDoors.h"
#include "KerbsideJson.h"
#include "Components/InstancedStaticMeshComponent.h"
#include "KerbsideHomes.h"
#include "KerbsideLiveCity.h"
#include "KerbsidePen.h"
#include "KerbsidePlay.h"
#include "KerbsideRoomSolids.h"
#include "KerbsideWorldActors.h"
#include "Materials/Material.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Misc/Base64.h"
#include "Misc/PackageName.h"

using namespace KerbsideJson;

namespace
{
    //: Where the models and the cut masters are (tools/unreal/home_pieces_setup.py).
    const TCHAR* HomeFolder = TEXT("/Game/KerbsideRuntime/Home/");
    //: A master of the rooms, and the same one that leaves the changed boxes out.
    const TPair<const TCHAR*, const TCHAR*> CutMasters[] = { { TEXT("M_KerbsideSkin3"), TEXT("M_KerbsideHome4") }, { TEXT("M_KerbsideBoards"), TEXT("M_KerbsideHomeBoards4") }, { TEXT("M_KerbsideSkinCut3"), TEXT("M_KerbsideHomeCut4") } };
    constexpr double HalfFov = 18.0;            // (degrees: a narrow eye far up, so that walls hardly lean)
    constexpr double CutCm = 270.0;             // the floors are cut open so far over each: under the lowest ceiling there is (2.95 m)
    constexpr double NearCm = 9000.0;           // your home is put right when you are this near its door
    constexpr int32 CardsMost = 10, KindRows = 2;
    constexpr float CardAcross = 288.f / 240.f;     // (a card's picture, as tools/unreal/home_cards.mjs makes them)
    constexpr double LowCm = 20.0;              // what is left of a wall that would hide something
    // The light in here: the lamps in lux, and the even light from all round as what white gives back in the picture itself (1 is white). The
    // engine lays that one on after the exposure (AmbientCubemapComposite.usf: "does not apply View.PreExposure"), so it is no luminance:
    // taken for one it was 77 times too strong and burnt everything out. And what the other rooms are, floors and the rest.
    float LampLux = 130.f, EvenShare = .4f, GrayFloor = .17f, GrayRest = .2f;
    constexpr float EyeEv = 6.f;

    /** The keys are the editor's while it is up: letters search, Escape goes a step back, nobody walks. */
    class FHomeTypist : public IInputProcessor
    {
    public:
        explicit FHomeTypist(UKerbsideHomeEditor* In) : Home(In) {}
        virtual void Tick(const float, FSlateApplication&, TSharedRef<ICursor>) override {}
        virtual bool HandleKeyDownEvent(FSlateApplication&, const FKeyEvent& Key) override { return Home.IsValid() && Home->KeyDown(Key); }
        virtual const TCHAR* GetDebugName() const override { return TEXT("KerbsideHomeEditor"); }
    private:
        TWeakObjectPtr<UKerbsideHomeEditor> Home;
    };

    FAutoConsoleCommandWithWorldAndArgs HomeCommand(
        TEXT("Kerbside.HomeEditor"),
        TEXT("Kerbside.HomeEditor [room <n>] | [floor <n>] | [pick <n>] | [offer <words>] | [add <n>] | [light <lux>] | [back] | [close]: your home from above, and any part of it."),
        FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World) { if (UKerbsideHomeEditor* Home = UKerbsideHomeEditor::In(World)) Home->Command(Args); }));

    //: The owner's code (2 January 2027): any home, not one's own alone. In the phone it is a line under Home & things.
    FAutoConsoleCommandWithWorld AnyHome(
        TEXT("Kerbside.EditHome"),
        TEXT("Changes the home you stand in, or at whose door you stand, whoever lives there. What you change is kept."),
        FConsoleCommandWithWorldDelegate::CreateLambda([](UWorld* World) { if (UKerbsideHomeEditor* Home = UKerbsideHomeEditor::In(World)) Home->Any(); }));

    TArray<double> Numbers(const TSharedPtr<FJsonValue>& V, int32 From = 0)
    {
        TArray<double> Out;
        if (V.IsValid() && V->Type == EJson::Array) for (int32 I = From; I < V->AsArray().Num(); ++I) Out.Add(V->AsArray()[I]->Type == EJson::Number ? V->AsArray()[I]->AsNumber() : 0.0);
        return Out;
    }
    TArray<FVector2D> RingOf(const TSharedPtr<FJsonObject>& O, const TCHAR* Key)
    {
        TArray<FVector2D> Out;
        for (const TSharedPtr<FJsonValue>& V : *Arr(O, Key)) if (const TArray<double> N = Numbers(V); N.Num() == 2) Out.Emplace(N[0], N[1]);
        return Out;
    }
    FVector2D MiddleOf(const TArray<FVector2D>& Ring) { FBox2D B(ForceInit); for (const FVector2D& P : Ring) B += P; return B.GetCenter(); }
}

UKerbsideHomeEditor* UKerbsideHomeEditor::In(const UWorld* World) { return World ? World->GetSubsystem<UKerbsideHomeEditor>() : nullptr; }
TStatId UKerbsideHomeEditor::GetStatId() const { RETURN_QUICK_DECLARE_CYCLE_STAT(UKerbsideHomeEditor, STATGROUP_Tickables); }
void UKerbsideHomeEditor::Deinitialize()
{
    if (Typist.IsValid() && FSlateApplication::IsInitialized()) FSlateApplication::Get().UnregisterInputPreProcessor(Typist);
    Typist.Reset(); Coming.Reset();
    Super::Deinitialize();
}

// ---- seen slantwise from above -------------------------------------------------------------------

UKerbsideHomeEditor::FView UKerbsideHomeEditor::Fit(const TArray<FVector>& Points, const FVector2D& Up, const FBox2D& Free, double Focal, double Ground)
{
    const FVector2D Right(-Up.Y, Up.X);
    FBox2D Flat(ForceInit);
    double Top = Ground;
    for (const FVector& P : Points) { Flat += FVector2D(FVector2D(P) | Right, FVector2D(P) | Up); Top = FMath::Max(Top, P.Z); }
    const FVector2D C = Right * Flat.GetCenter().X + Up * Flat.GetCenter().Y;
    FView V;
    V.Yaw = FMath::RadiansToDegrees(FMath::Atan2(Up.Y, Up.X)); V.Focal = Focal;
    double Deep = 2000.0;
    FBox2D Box(ForceInit);
    for (int32 I = 0; I < 12; ++I)
    {
        V.Eye = FVector(C - Up * (Deep * Slant), Ground + Deep);
        Box = FBox2D(ForceInit);
        for (const FVector& P : Points) Box += ToScreen(V, P);
        if (I < 11) Deep = FMath::Max(Top - Ground + 250.0, Deep * FMath::Max(Box.GetSize().X / Free.GetSize().X, Box.GetSize().Y / Free.GetSize().Y));
    }
    V.Middle = Free.GetCenter() - Box.GetCenter();
    return V;
}

double UKerbsideHomeEditor::Meets(const FView& V, const FVector2D& At, const TArray<FVector2D>& Ring, double Low, double High)
{
    // (Straight down that line of sight, from the top: where it comes in through the block's top or a side.)
    const FVector2D T = ToWorld(V, At, High), D = ToWorld(V, At, Low) - T, M = MiddleOf(Ring);
    double In = 0.0, Out = 1.0;
    for (int32 I = 0; I < Ring.Num(); ++I)
    {
        const FVector2D A = Ring[I], E = Ring[(I + 1) % Ring.Num()] - A;
        FVector2D N(-E.Y, E.X);
        if (((M - A) | N) < 0.0) N *= -1.0;
        const double S = (T - A) | N, G = D | N;
        if (FMath::Abs(G) < 1e-9) { if (S < 0.0) return Low - 1.0; continue; }
        if (G > 0.0) In = FMath::Max(In, -S / G); else Out = FMath::Min(Out, -S / G);
    }
    return In <= Out ? FMath::Lerp(High, Low, In) : Low - 1.0;
}

TArray<FVector2D> UKerbsideHomeEditor::Round(TArray<FVector2D> P)
{
    P.Sort([](const FVector2D& A, const FVector2D& B) { return A.X < B.X || (A.X == B.X && A.Y < B.Y); });
    TArray<FVector2D> Out;
    for (int32 Way = 0; Way < 2; ++Way)
    {
        const int32 From = Out.Num();
        for (int32 K = 0; K < P.Num(); ++K)
        {
            const FVector2D Q = P[Way ? P.Num() - 1 - K : K];
            while (Out.Num() > From + 1 && ((Out.Last() - Out[Out.Num() - 2]) ^ (Q - Out.Last())) <= 0.0) Out.Pop();
            Out.Add(Q);
        }
        Out.Pop();
    }
    return Out;
}

TArray<UKerbsideHomeEditor::FSide> UKerbsideHomeEditor::Sides(const TArray<FVector2D>& Ring, const FVector2D& Up, bool bOwn, bool bAlone, bool bHole, bool bStairs)
{
    TArray<FSide> Out;
    for (int32 I = 0; I < Ring.Num(); ++I)
    {
        FSide S; S.A = Ring[I]; S.B = Ring[(I + 1) % Ring.Num()]; S.bOwn = bOwn; S.Keep = bStairs ? -1 : 0;
        const FVector2D E = (S.B - S.A).GetSafeNormal();
        if (E.IsZero()) continue;
        S.In = FVector2D(-E.Y, E.X);
        if (InRing(Ring, (S.A + S.B) * .5 + S.In) == bHole) S.In *= -1.0;      // (it points into the room; round a hole, out of the hole)
        // Whole is only what stands behind the room in hand, and hides none of it: not the side of a stairwell the room goes round.
        if (bOwn && bAlone && !bHole && (S.In | Up) < -.3)
        {
            bool bHides = false;
            for (double T = .1; T < 1.0 && !bHides; T += .2) for (double D = 30.0; D < 450.0 && !bHides; D += 20.0) bHides = InRing(Ring, FMath::Lerp(S.A, S.B, T) + Up * D);
            S.bFar = true;
            if (!bHides) S.Keep = 1;
        }
        Out.Add(S);
    }
    return Out;
}

bool UKerbsideHomeEditor::IsWithin(const TArray<FVector2D>& Ring, const TArray<FVector2D>& Other)
{
    const FVector2D M = MiddleOf(Ring);
    for (const FVector2D& P : Ring) if (!InRing(Other, FMath::Lerp(P, M, .03))) return false;
    return Ring.Num() > 2;
}

bool UKerbsideHomeEditor::IsWhole(const TArray<FSide>& All, const FVector2D& At, bool bFarIsEnough)
{
    for (const FSide& S : All)
    {
        const FVector2D E = (S.B - S.A).GetSafeNormal();
        const double Long = (At - S.A) | E, In = (At - S.A) | S.In;
        if ((S.Keep > 0 || (bFarIsEnough && S.bFar)) && Long > -9.0 && Long < FVector2D::Distance(S.A, S.B) + 9.0 && In > -17.0 && In < 25.0) return true;
    }
    return false;
}

bool UKerbsideHomeEditor::Hangs(const FString& On, const FVector2D& At) const { return On != TEXT("wall") || IsWhole(Seen, At, true); }

FVector2D UKerbsideHomeEditor::ToScreen(const FView& V, const FVector& At)
{
    const double A = FMath::DegreesToRadians(V.Yaw), Deep = FMath::Max(1.0, V.Eye.Z - At.Z), X = At.X - V.Eye.X, Y = At.Y - V.Eye.Y;
    return V.Middle + FVector2D(-FMath::Sin(A) * X + FMath::Cos(A) * Y, -(FMath::Cos(A) * X + FMath::Sin(A) * Y)) * (V.Focal / Deep);
}

FVector2D UKerbsideHomeEditor::ToWorld(const FView& V, const FVector2D& At, double Z)
{
    const double A = FMath::DegreesToRadians(V.Yaw), Deep = FMath::Max(1.0, V.Eye.Z - Z);
    const FVector2D D = (At - V.Middle) * (Deep / V.Focal);
    return FVector2D(V.Eye) + FVector2D(-FMath::Sin(A), FMath::Cos(A)) * D.X - FVector2D(FMath::Cos(A), FMath::Sin(A)) * D.Y;
}

bool UKerbsideHomeEditor::InRing(const TArray<FVector2D>& Ring, const FVector2D& At)
{
    bool bIn = false;
    for (int32 I = 0, J = Ring.Num() - 1; I < Ring.Num(); J = I++)
        if ((Ring[I].Y > At.Y) != (Ring[J].Y > At.Y) && At.X < (Ring[J].X - Ring[I].X) * (At.Y - Ring[I].Y) / (Ring[J].Y - Ring[I].Y) + Ring[I].X) bIn = !bIn;
    return bIn;
}

void UKerbsideHomeEditor::Across(const TArray<FVector2D>& Ring, double Y, TArray<double, TInlineAllocator<16>>& Out)
{
    Out.Reset();
    for (int32 I = 0, J = Ring.Num() - 1; I < Ring.Num(); J = I++)
        if ((Ring[I].Y > Y) != (Ring[J].Y > Y)) Out.Add((Ring[J].X - Ring[I].X) * (Y - Ring[I].Y) / (Ring[J].Y - Ring[I].Y) + Ring[I].X);
    Out.Sort();
}

FTransform UKerbsideHomeEditor::Stand(const FVector& At, float Yaw, const FVector& Scale, float ImportYaw)
{
    // (Its width lies along whichever axis the import leaves it on.)
    const bool bCross = FMath::Abs(FMath::Abs(FRotator::NormalizeAxis(ImportYaw)) - 90.f) < 1.f;
    return FTransform(FRotator(0.f, Yaw + ImportYaw, 0.f), At, bCross ? FVector(Scale.Y, Scale.X, Scale.Z) : Scale);
}

TArray<FVector2D> UKerbsideHomeEditor::FItem::Ring() const
{
    const double A = FMath::DegreesToRadians(Yaw);
    const FVector2D X(FMath::Cos(A), FMath::Sin(A)), Y(-FMath::Sin(A), FMath::Cos(A)), M(At);
    return { M - X * W * .5 - Y * D * .5, M + X * W * .5 - Y * D * .5, M + X * W * .5 + Y * D * .5, M - X * W * .5 + Y * D * .5 };
}

// ---- what the city tells -------------------------------------------------------------------------

void UKerbsideHomeEditor::Ask(const FString& Op, const FString& Fields, TFunction<void(const TSharedPtr<FJsonObject>&)> Then)
{
    AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    if (!Play || !Play->City) { Then(nullptr); return; }
    TWeakObjectPtr<UKerbsideHomeEditor> Self(this);
    Play->City->Ask(FString::Printf(TEXT("{\"act\":\"home_edit\",\"op\":%s%s%s}"), *Quoted(Op), Fields.IsEmpty() ? TEXT("") : TEXT(","), *Fields), [Self, Then](const TSharedPtr<FJsonObject>& Told) { if (Self.IsValid()) Then(Told); });
}

void UKerbsideHomeEditor::Read(const TSharedPtr<FJsonObject>& Told)
{
    const FString Now = Str(Told, TEXT("building"));
    if (Now != Building)
    {
        if (bUp) Close();
        PutBack();
        Building = Now; bFloorKnown = bDoorTold = bWholeHome = false; DoorIn = FVector2D::ZeroVector; WantFor = 0.f; Drawn = 0; Floors.Reset(); Foot.Reset();
    }
    if (Now.IsEmpty()) return;
    Version = static_cast<int32>(Num(Told, TEXT("v")));
    if (const TArray<double> D = Numbers(Of(Told, TEXT("door"), EJson::Array)); D.Num() == 4) { DoorAt = FVector(D[0], D[1], DoorAt.Z); DoorIn = FVector2D(D[2], D[3]); }
    const int32 N = static_cast<int32>(Num(Told, TEXT("asked")));
    const bool bOpen = Flag(Told, TEXT("open"));
    if (N != Asked) { const bool bFirst = Asked < 0; Asked = N; if (bOpen && !bUp && !bFirst) { if (!bFloorKnown) FindFloor(); if (bFloorKnown) Open(); else WantFor = 4.f; } }
    // (Something bigger has come up, an arrest or a blow: the city has put it away.)
    if (bUp && !bOpen && UpFor > 2.f) Close();
}

void UKerbsideHomeEditor::Any()
{
    if (bUp) { Close(); return; }
    FString Fields;
    const APlayerController* PC = GetWorld()->GetFirstPlayerController();
    if (const UKerbsideHomes* Homes = UKerbsideHomes::In(GetWorld()); Homes && PC && PC->GetPawn())
        if (const FString In = Homes->NameOf(Homes->HomeAt(PC->GetPawn()->GetActorLocation())); !In.IsEmpty()) Fields = FString::Printf(TEXT("\"building\":%s"), *Quoted(In));
    // (It opens as the city's next word comes: Read.)
    Ask(TEXT("any"), Fields, [this](const TSharedPtr<FJsonObject>& Told)
    {
        if (Flag(Told, TEXT("ok"))) return;
        const FString Why = Str(Told, TEXT("error"));
        if (AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld())) Play->Note(Why.IsEmpty() ? TEXT("Not just now.") : *Why);
    });
}

// ---- opened and shut -----------------------------------------------------------------------------

void UKerbsideHomeEditor::Open()
{
    if (bUp || bOpening) return;
    if (!bFloorKnown) FindFloor();
    bOpening = true;
    Ask(TEXT("open"), FString(), [this](const TSharedPtr<FJsonObject>& Told)
    {
        bOpening = false;
        AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
        if (!Flag(Told, TEXT("ok")) || !bFloorKnown)
        {
            const FString Why = Str(Told, TEXT("error"));
            if (Play) Play->Note(Why.IsEmpty() ? TEXT("Not just now.") : *Why);
            if (Flag(Told, TEXT("ok"))) Ask(TEXT("close"), FString(), [](const TSharedPtr<FJsonObject>&) {});
            return;
        }
        Floors.Reset(); Kinds.Reset();
        for (const TSharedPtr<FJsonObject>& F : Objects(Told, TEXT("floors")))
        {
            FFloor& One = Floors.AddDefaulted_GetRef();
            One.Level = static_cast<int32>(Num(F, TEXT("level"))); One.Z = Num(F, TEXT("z")); One.High = Num(F, TEXT("h"), 300.0);
            const auto From = [](const TSharedPtr<FJsonObject>& O) { const TArray<double> N = Numbers(Of(O, TEXT("from"), EJson::Array)); return N.Num() == 2 ? FVector2D(N[0], N[1]).GetSafeNormal() : FVector2D(0.0, -1.0); };
            One.From = From(F);
            for (const TSharedPtr<FJsonValue>& W : *Arr(F, TEXT("walls"))) if (const TArray<double> N = Numbers(W); N.Num() > 5) One.Walls.Add({ FVector2D(N[0], N[1]), FVector2D(N[2], N[3]), N[4], N[5] > 0.0 });
            for (const TSharedPtr<FJsonObject>& R : Objects(F, TEXT("rooms"))) One.Rooms.Add({ Str(R, TEXT("id")), Str(R, TEXT("name")), RingOf(R, TEXT("ring")), Flag(R, TEXT("can")), From(R) });
        }
        for (const TSharedPtr<FJsonObject>& K : Objects(Told, TEXT("kinds"))) Kinds.Emplace(Str(K, TEXT("id")), Str(K, TEXT("name")));
        if (!Floors.Num()) return;
        const APlayerController* PC = GetWorld()->GetFirstPlayerController();
        const double Feet = PC && PC->GetPawn() ? PC->GetPawn()->GetActorLocation().Z - FloorZ : 0.0;
        Floor = 0;
        for (int32 I = 0; I < Floors.Num(); ++I) if (Floors[I].Z < Feet) Floor = I;
        RoomId.Reset(); PickedId.Reset(); Typed.Reset(); KindOn.Reset(); Items.Reset(); Offers.Reset(); Said.Reset(); Dragging = 0; KindPage = 0; bReplacing = bEditing = false; UpFor = 0.f;
        bUp = true; Turns = Sought = 0;
        Look(true);
        Dress();
        Hide(); SinceHide = 0.f;
    });
}

void UKerbsideHomeEditor::Close()
{
    if (!bUp) return;
    bUp = false; Dragging = 0;
    Look(false);
    Ask(TEXT("close"), FString(), [](const TSharedPtr<FJsonObject>&) {});
}

void UKerbsideHomeEditor::Back()
{
    if (bReplacing || bEditing || !PickedId.IsEmpty()) { PickedId.Reset(); if (bReplacing) Offer(FString()); bReplacing = bEditing = false; }
    else if (!Typed.IsEmpty() || !KindOn.IsEmpty()) { Typed.Reset(); KindOn.Reset(); Offer(FString()); }
    else if (!RoomId.IsEmpty()) { Turns = 0; RoomId.Reset(); Items.Reset(); Offers.Reset(); }
    else Close();
}

void UKerbsideHomeEditor::Look(bool bOn)
{
    APlayerController* PC = GetWorld()->GetFirstPlayerController();
    AKerbsideHUD* Hud = AKerbsideHUD::Of(PC);
    if (!PC) return;
    if (bOn)
    {
        if (!Eye.IsValid())
        {
            FActorSpawnParameters Params; Params.ObjectFlags |= RF_Transient;
            AActor* A = GetWorld()->SpawnActor<AActor>(AActor::StaticClass(), FTransform::Identity, Params);
            if (!A) return;
            Camera = NewObject<UKerbsideCutCamera>(A, TEXT("Camera"));
            A->SetRootComponent(Camera);
            Camera->bOverrideAspectRatioAxisConstraint = true; Camera->AspectRatioAxisConstraint = AspectRatio_MaintainXFOV; Camera->bConstrainAspectRatio = false;
            Camera->SetFieldOfView(HalfFov * 2.0);
            Camera->PostProcessSettings.bOverride_MotionBlurAmount = true; Camera->PostProcessSettings.MotionBlurAmount = 0.f;
            Camera->PostProcessSettings.bOverride_DepthOfFieldFocalDistance = true; Camera->PostProcessSettings.DepthOfFieldFocalDistance = 0.f;
            Camera->RegisterComponent();
            // A light of its own, the same at every hour: from above and a little from the front, and weaker from both sides, none with a
            // shadow; and as much again from all round, which alone is darker where things meet.
            for (int32 I = 0; I < 3; ++I)
            {
                UDirectionalLightComponent* L = NewObject<UDirectionalLightComponent>(A);
                L->SetupAttachment(Camera); L->SetMobility(EComponentMobility::Movable);
                L->SetCastShadows(false); L->SetAtmosphereSunLight(false); L->SetAffectTranslucentLighting(I == 0);
                L->RegisterComponent();
                Lamps.Add(L);
            }
            Even = UTextureCube::CreateTransient(1, 1, PF_B8G8R8A8);
            if (Even)
            {
                Even->SRGB = false;
                FTexture2DMipMap& Mip = Even->GetPlatformData()->Mips[0];
                FMemory::Memset(Mip.BulkData.Lock(LOCK_READ_WRITE), 0xff, Mip.BulkData.GetBulkDataSize());
                Mip.BulkData.Unlock();
                Even->UpdateResource();
            }
            FPostProcessSettings& Post = Camera->PostProcessSettings;
            Post.bOverride_AmbientCubemapTint = Post.bOverride_AmbientCubemapIntensity = true;
            Post.AmbientCubemap = Even; Post.AmbientCubemapTint = FLinearColor::White; Post.AmbientCubemapIntensity = EvenShare;
            Post.bOverride_AmbientOcclusionIntensity = Post.bOverride_AmbientOcclusionRadius = Post.bOverride_AmbientOcclusionStaticFraction = true;
            Post.AmbientOcclusionIntensity = 1.f; Post.AmbientOcclusionRadius = 45.f; Post.AmbientOcclusionStaticFraction = 1.f;
            // (Nothing that remembers the sun: no light thrown back by what it shone on.)
            Post.bOverride_DynamicGlobalIlluminationMethod = Post.bOverride_ReflectionMethod = true;
            Post.DynamicGlobalIlluminationMethod = EDynamicGlobalIlluminationMethod::None; Post.ReflectionMethod = EReflectionMethod::None;
            // The eye held still, and the city's colours of the hour left out.
            Post.bOverride_AutoExposureMinBrightness = Post.bOverride_AutoExposureMaxBrightness = Post.bOverride_AutoExposureBias = true;
            Post.AutoExposureMinBrightness = Post.AutoExposureMaxBrightness = EyeEv; Post.AutoExposureBias = 0.f;
            Post.bOverride_AutoExposureSpeedUp = Post.bOverride_AutoExposureSpeedDown = true; Post.AutoExposureSpeedUp = Post.AutoExposureSpeedDown = 100.f;
            Post.bOverride_WhiteTemp = Post.bOverride_ColorContrast = Post.bOverride_ColorSaturation = Post.bOverride_BloomIntensity = Post.bOverride_VignetteIntensity = true;
            Post.WhiteTemp = 6500.f; Post.ColorContrast = Post.ColorSaturation = FVector4(1.0, 1.0, 1.0, 1.0); Post.BloomIntensity = 0.f; Post.VignetteIntensity = 0.f;
            Post.bOverride_LocalExposureHighlightContrastScale = Post.bOverride_LocalExposureShadowContrastScale = true;
            Post.LocalExposureHighlightContrastScale = Post.LocalExposureShadowContrastScale = 1.f;
            // (Under it all a dark plate: what of the house is not this floor, and what is round it, is not in the picture.)
            Plate = NewObject<UStaticMeshComponent>(A, TEXT("Plate"));
            Plate->SetupAttachment(Camera); Plate->SetUsingAbsoluteLocation(true); Plate->SetUsingAbsoluteRotation(true); Plate->SetUsingAbsoluteScale(true);
            Plate->SetMobility(EComponentMobility::Movable); Plate->SetStaticMesh(LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Plane.Plane")));
            Plate->SetCollisionEnabled(ECollisionEnabled::NoCollision); Plate->SetCastShadow(false); Plate->SetWorldScale3D(FVector(400.0));
            Plate->RegisterComponent();
            Gray = FPackageName::DoesPackageExist(FString(HomeFolder) + TEXT("M_KerbsideHomeGray")) ? LoadObject<UMaterialInterface>(nullptr, *(FString(HomeFolder) + TEXT("M_KerbsideHomeGray.M_KerbsideHomeGray"))) : nullptr;
            if (Gray) { UMaterialInstanceDynamic* Dark = UMaterialInstanceDynamic::Create(Gray, Plate); Dark->SetVectorParameterValue(TEXT("Colour"), FLinearColor(.006f, .0065f, .008f, 1.f)); Plate->SetMaterial(0, Dark); }
            Eye = A;
        }
        Light(true); Plate->SetVisibility(true);
        ViewBefore = PC->GetViewTarget();
        Hidden = PC->GetPawn();
        if (Hidden.IsValid()) Hidden->SetActorHiddenInGame(true);
        Aim(0.f, true);
        PC->SetViewTarget(Eye.Get());
        if (!Typist.IsValid() && FSlateApplication::IsInitialized()) { Typist = MakeShared<FHomeTypist>(this); FSlateApplication::Get().RegisterInputPreProcessor(Typist); }
        if (Hud) Hud->FreeMouse(false);
        // (From high up as from near: the rooms are drawn to a distance.)
        for (TActorIterator<AActor> It(GetWorld()); It; ++It)
            if (It->ActorHasTag(TEXT("kerbside.rooms")) && FVector::DistSquared2D(It->GetActorLocation(), DoorAt) < 1.0e10)
                It->ForEachComponent<UPrimitiveComponent>(false, [&](UPrimitiveComponent* C) { if (C->LDMaxDrawDistance > 0.f && C->Bounds.GetBox().ExpandBy(3000.0).IsInsideXY(DoorAt)) { Drawing.Add(C, C->LDMaxDrawDistance); C->SetCullDistance(0.f); } });
        return;
    }
    for (const TPair<TWeakObjectPtr<UPrimitiveComponent>, float>& D : Drawing) if (D.Key.IsValid()) D.Key->SetCullDistance(D.Value);
    Drawing.Reset();
    Light(false);
    for (const TObjectPtr<UStaticMeshComponent>& B : Blocked) if (B) B->DestroyComponent();
    Blocked.Reset();
    if (Plate) Plate->SetVisibility(false);
    PC->HiddenPrimitiveComponents.Reset();
    Dress();
    if (Hidden.IsValid()) Hidden->SetActorHiddenInGame(false);
    if (Eye.IsValid() && PC->GetViewTarget() == Eye.Get()) PC->SetViewTarget(ViewBefore.IsValid() ? ViewBefore.Get() : Cast<AActor>(PC->GetPawn()));
    if (Typist.IsValid() && FSlateApplication::IsInitialized()) FSlateApplication::Get().UnregisterInputPreProcessor(Typist);
    Typist.Reset();
    if (Hud) Hud->CaptureMouse();
}

double UKerbsideHomeEditor::CutZ() const { const FFloor* F = Here(); return FloorZ + (F ? F->Z + FMath::Min(F->High - 25.0, CutCm) : CutCm); }
const UKerbsideHomeEditor::FRoom* UKerbsideHomeEditor::Room() const { const FFloor* F = Here(); return F && !RoomId.IsEmpty() ? F->Rooms.FindByPredicate([this](const FRoom& R) { return R.Id == RoomId; }) : nullptr; }
const UKerbsideHomeEditor::FRoom* UKerbsideHomeEditor::RoomAt(const FVector2D& At) const
{
    // (Of two of which one lies in the other, the inner.)
    const FRoom* Best = nullptr;
    if (const FFloor* F = Here()) for (const FRoom& R : F->Rooms) if (InRing(R.Ring, At) && (!Best || IsWithin(R.Ring, Best->Ring))) Best = &R;
    return Best;
}
const UKerbsideHomeEditor::FItem* UKerbsideHomeEditor::Picked() const { return PickedId.IsEmpty() ? nullptr : Items.FindByPredicate([this](const FItem& I) { return I.Id == PickedId; }); }

void UKerbsideHomeEditor::Aim(float Dt, bool bNow)
{
    const FFloor* F = Here();
    if (!F || !F->Rooms.Num() || !Camera) return;
    const FVector2D Size = ScreenSize;
    const double U = Size.Y / 900.0, Ground = FloorZ + F->Z, Top = CutZ();
    const FRoom* In = Room();
    TArray<FVector> Points;
    // What is to be in the picture: the floor with what stands on it, and the walls that stand whole.
    for (const FRoom& R : F->Rooms) if (!In || &R == In) for (const FVector2D& P : R.Ring) { Points.Emplace(P, Ground); Points.Emplace(P, Ground + 100.0); }
    for (const FSide& S : Seen) if (S.Keep > 0) { Points.Emplace(S.A, Top); Points.Emplace(S.B, Top); }
    for (const FPiece& P : Pieces) if (P.On != TEXT("ceiling") && (In ? P.Room == In->Id : F->Rooms.ContainsByPredicate([&P](const FRoom& R) { return R.Id == P.Room; }))) Points.Emplace(P.At.X, P.At.Y, Ground + FMath::Min<double>(P.High, Top - Ground));
    const double Focal = Size.X * .5 / FMath::Tan(FMath::DegreesToRadians(HalfFov));
    // (A room takes all there is over the cards, up between the words in the corners; one too broad for that stays under them.)
    FBox2D Free = In ? FBox2D(FVector2D(146.0 * U, 16.0 * U), FVector2D(Size.X - 100.0 * U, 598.0 * U)) : FBox2D(FVector2D(60.0 * U, 92.0 * U), FVector2D(Size.X - 110.0 * U, 880.0 * U));
    FView To = Fit(Points, Along(), Free, Focal, Ground);
    if (In)
    {
        FBox2D Got(ForceInit);
        for (const FVector& P : Points) Got += ToScreen(To, P);
        if (Got.Min.X < 400.0 * U || Got.Max.X > Size.X - 226.0 * U) { Free.Min.Y = 74.0 * U; To = Fit(Points, Along(), Free, Focal, Ground); }
    }
    const bool bJump = bNow || View.Focal != To.Focal || FMath::Abs(FRotator::NormalizeAxis(View.Yaw - To.Yaw)) > .01 || FVector::Distance(View.Eye, To.Eye) > 20000.0;
    const double Share = bJump ? 1.0 : 1.0 - FMath::Exp(-9.0 * Dt);
    View = FView{ FMath::Lerp(View.Eye, To.Eye, Share), To.Yaw, To.Focal, FMath::Lerp(View.Middle, To.Middle, Share) };
    Camera->SetWorldLocationAndRotation(View.Eye, FRotator(-90.0, View.Yaw, 0.0));
    Camera->CutCm = static_cast<float>(FMath::Max(10.0, View.Eye.Z - Top));
    Camera->Shift = FVector2D(1.0 - View.Middle.X * 2.0 / Size.X, View.Middle.Y * 2.0 / Size.Y - 1.0);
    for (int32 I = 0; I < Lamps.Num(); ++I) if (Lamps[I]) Lamps[I]->SetWorldRotation(FRotator(I ? -35.0 : -65.0, View.Yaw + (I ? (I == 1 ? 50.0 : -50.0) : 20.0), 0.0));
}

// ---- what is asked for ---------------------------------------------------------------------------

void UKerbsideHomeEditor::Tell(const FString& Words) { Said = Words; SaidFor = 4.f; }

void UKerbsideHomeEditor::Enter(const FString& Id)
{
    const bool bNew = Id != RoomId;
    if (bNew) { Turns = 0; KindPage = 0; PickedId.Reset(); Typed.Reset(); KindOn.Reset(); bReplacing = bEditing = false; Items.Reset(); }
    RoomId = Id;
    Ask(TEXT("room"), FString::Printf(TEXT("\"room\":%s"), *Quoted(Id)), [this, Id](const TSharedPtr<FJsonObject>& Told)
    {
        if (!Flag(Told, TEXT("ok")) || RoomId != Id) return;
        Items.Reset();
        // (The kinds as this room has them: its own first.)
        const TArray<TSharedPtr<FJsonValue>>& Order = *Arr(Told, TEXT("kinds"));
        TMap<FString, int32> Place;
        for (int32 I = 0; I < Order.Num(); ++I) Place.Add(Order[I]->AsString(), I);
        Kinds.StableSort([&Place](const TPair<FString, FString>& A, const TPair<FString, FString>& B) { return Place.FindRef(A.Key, 999) < Place.FindRef(B.Key, 999); });
        for (const TSharedPtr<FJsonObject>& O : Objects(Told, TEXT("items")))
        {
            FItem& I = Items.AddDefaulted_GetRef();
            I.Id = Str(O, TEXT("id")); I.Name = Str(O, TEXT("name")); I.Kind = Str(O, TEXT("kind")); I.On = Str(O, TEXT("on"));
            I.At = FVector(Num(O, TEXT("x")), Num(O, TEXT("y")), FloorZ + Num(O, TEXT("z"))); I.W = Num(O, TEXT("w")); I.D = Num(O, TEXT("d")); I.H = Num(O, TEXT("h")); I.Yaw = Float(O, TEXT("yaw"));
            I.bMove = Flag(O, TEXT("move")); I.bSwap = Flag(O, TEXT("swap")); I.bSize = Flag(O, TEXT("size"));
        }
    });
    if (bNew) Offer(FString());
}

void UKerbsideHomeEditor::Offer(const FString& Fields)
{
    const int32 N = ++Wanted;
    Ask(TEXT("offer"), FString::Printf(TEXT("\"room\":%s%s%s"), *Quoted(RoomId), Fields.IsEmpty() ? TEXT("") : TEXT(","), *Fields), [this, N](const TSharedPtr<FJsonObject>& Told)
    {
        if (N != Wanted || !Flag(Told, TEXT("ok"))) return;
        Offers.Reset();
        if (Cards.Num() > 80) Cards.Reset();      // (here and nowhere else: those on show are held by this alone)
        for (const TSharedPtr<FJsonObject>& O : Objects(Told, TEXT("items"))) if (Offers.Num() < CardsMost) Offers.Add({ Str(O, TEXT("id")), Str(O, TEXT("name")), CardOf(Str(O, TEXT("mesh")), Str(O, TEXT("picture"))), Num(O, TEXT("w")), Num(O, TEXT("d")), Num(O, TEXT("h")) });
    });
}

void UKerbsideHomeEditor::Do(const FString& Op, const FString& Fields)
{
    if (bBusy) return;
    bBusy = true;
    Ask(Op, Fields, [this, Op](const TSharedPtr<FJsonObject>& Told)
    {
        bBusy = false; Ghost = FItem();
        if (!Flag(Told, TEXT("ok"))) { const FString Why = Str(Told, TEXT("error")); Tell(Why.IsEmpty() ? FString(TEXT("That did not work.")) : Why); return; }
        if (const FString Words = Str(Told, TEXT("said")); !Words.IsEmpty()) Tell(Words);
        Version = static_cast<int32>(Num(Told, TEXT("v")));
        const FString Id = Str(Told, TEXT("id"));
        if (Op == TEXT("remove") || Op == TEXT("undo")) PickedId.Reset(); else if (!Id.IsEmpty()) PickedId = Id;
        if (bReplacing) { bReplacing = false; Typed.Reset(); KindOn.Reset(); Offer(FString()); }
        if (!RoomId.IsEmpty()) Enter(RoomId);
        Fetch();
    });
}

void UKerbsideHomeEditor::Pick(const FString& Id)
{
    if (PickedId != Id) { if (bReplacing) Offer(FString()); bReplacing = bEditing = false; }
    PickedId = Id;
}

void UKerbsideHomeEditor::Pressed(const FString& Act, const FString& Id, const FVector2D& At)
{
    if (!bUp) return;
    const FItem* On = Picked();
    if (Act == TEXT("home"))
    {
        FString What, Of;
        if (!Id.Split(TEXT("|"), &What, &Of)) What = Id;
        const FString Mine = On ? FString::Printf(TEXT("\"id\":%s"), *Quoted(On->Id)) : FString();
        if (What == TEXT("back")) Back();
        else if (What == TEXT("done")) Close();
        else if (What == TEXT("undo")) Do(TEXT("undo"), FString());
        else if (What == TEXT("view")) { Turns = (Turns + 1) % 4; PickedId.Reset(); bReplacing = bEditing = false; }
        else if (What == TEXT("up") || What == TEXT("down")) Step(0, What == TEXT("up") ? 1 : -1);
        else if (What == TEXT("room")) Step(FCString::Atoi(*Of), 0);
        else if (What == TEXT("kind")) { KindOn = KindOn == Of ? FString() : Of; Typed.Reset(); Offer(KindOn.IsEmpty() ? FString() : FString::Printf(TEXT("\"kind\":%s"), *Quoted(KindOn))); }
        else if (What == TEXT("page")) KindPage += FCString::Atoi(*Of);
        else if (What == TEXT("item")) { Dragging = 7; DragFrom = DragTo = At; bDragged = false; Ghost = FItem(); Ghost.Id = Of; }
        else if (On && What == TEXT("remove")) Do(TEXT("remove"), Mine);
        else if (On && What == TEXT("replace")) { bReplacing = !bReplacing; bEditing = false; Typed.Reset(); KindOn.Reset(); Offer(bReplacing ? FString::Printf(TEXT("\"for\":%s"), *Quoted(On->Id)) : FString()); }
        else if (On && What == TEXT("edit")) bEditing = !bEditing;
        else if (On && What == TEXT("turn")) Do(TEXT("move"), FString::Printf(TEXT("%s,\"room\":%s,\"x\":%.1f,\"y\":%.1f,\"yaw\":%.1f"), *Mine, *Quoted(RoomId), On->At.X, On->At.Y, On->Yaw + FCString::Atof(*Of)));
        else if (On && What == TEXT("size")) { const double By = FCString::Atod(*Of); Do(TEXT("size"), FString::Printf(TEXT("%s,\"w\":%.1f,\"d\":%.1f"), *Mine, On->W * By, On->D * By)); }
        return;
    }
    if (!Act.IsEmpty() || bBusy) return;
    if (RoomId.IsEmpty())
    {
        if (const FFloor* F = Here())
            if (const FRoom* R = RoomAt(ToWorld(View, At, FloorZ + F->Z))) { if (R->bCan) Enter(FString(R->Id)); else Tell(TEXT("The stairs stay as they are.")); }
        return;
    }
    // The handles of what is picked, else what is seen under the pointer.
    if (On)
    {
        const TArray<FVector2D> R = On->Ring();
        const double Z = On->At.Z + On->H;
        const auto By = [&](const FVector2D& P) { return FVector2D::Distance(ToScreen(View, FVector(P, Z)), At) < 15.0 * ScreenSize.Y / 900.0; };
        int32 What = 0;
        if (bEditing && On->Kind == TEXT("rug")) for (int32 I = 0; I < 4; ++I) if (By(R[I])) What = 3 + I;
        if (!What && On->bMove && On->On != TEXT("wall") && By(FVector2D(On->At) + FVector2D(-FMath::Sin(FMath::DegreesToRadians(On->Yaw)), FMath::Cos(FMath::DegreesToRadians(On->Yaw))) * (On->D * -.5 - 28.0))) What = 2;
        if (What) { Dragging = What; DragFrom = DragTo = At; bDragged = false; Ghost = *On; return; }
    }
    double Met = 0.0;
    const FItem* Best = Under(At, Met);
    if (!Best) { PickedId.Reset(); if (bReplacing) Offer(FString()); bReplacing = bEditing = false; return; }
    Pick(Best->Id);
    if (Best->bMove) { Dragging = 1; GrabZ = Met; DragFrom = DragTo = At; bDragged = false; Ghost = *Best; }
}

const UKerbsideHomeEditor::FItem* UKerbsideHomeEditor::Under(const FVector2D& At, double& OutZ) const
{
    // What is met first looking down there: the higher of two, and of two as high the smaller.
    const FItem* Best = nullptr;
    double Least = 0.0;
    OutZ = -TNumericLimits<double>::Max();
    for (const FItem& I : Items)
    {
        if (I.At.Z > CutZ() || !Hangs(I.On, FVector2D(I.At))) continue;
        FItem Big = I; Big.W = FMath::Max(I.W, 14.0); Big.D = FMath::Max(I.D, 14.0);
        const double Z = Meets(View, At, Big.Ring(), I.At.Z, FMath::Min(I.At.Z + I.H, CutZ())), Size = Big.W * Big.D;
        if (Z < I.At.Z || Z < OutZ - 1.0 || (Best && Z < OutZ + 1.0 && Size > Least)) continue;
        Best = &I; OutZ = Z; Least = Size;
    }
    return Best;
}

void UKerbsideHomeEditor::Step(int32 Rooms, int32 Levels)
{
    const FFloor* F = Here();
    const FRoom* R = Room();
    const FVector2D Was = R ? MiddleOf(R->Ring) : FVector2D::ZeroVector;
    if (Levels)
    {
        const int32 To = FMath::Clamp(Floor + Levels, 0, Floors.Num() - 1);
        if (To == Floor) return;
        Floor = To; Turns = 0; RoomId.Reset(); PickedId.Reset(); bReplacing = bEditing = false;
        if (!R || !(F = Here())) return;
        // From a room to the one over or under it, or the nearest to that.
        const FRoom* Next = nullptr;
        double Least = TNumericLimits<double>::Max();
        for (const FRoom& N : F->Rooms) if (N.bCan) if (const double Far = InRing(N.Ring, Was) ? 0.0 : FVector2D::Distance(MiddleOf(N.Ring), Was); Far < Least) { Least = Far; Next = &N; }
        if (Next) Enter(Next->Id);
        return;
    }
    if (!F || !R) return;
    for (int32 I = static_cast<int32>(R - F->Rooms.GetData()), K = 0; K < F->Rooms.Num(); ++K)
    {
        I = (I + Rooms + F->Rooms.Num()) % F->Rooms.Num();
        if (F->Rooms[I].bCan) { if (F->Rooms[I].Id != RoomId) Enter(F->Rooms[I].Id); return; }
    }
}

void UKerbsideHomeEditor::Drag()
{
    const APlayerController* PC = GetWorld()->GetFirstPlayerController();
    const AKerbsideHUD* Hud = AKerbsideHUD::Of(PC);
    if (!Dragging || !PC || !Hud) return;
    DragTo = Hud->PointerAt();
    bDragged |= FVector2D::Distance(DragFrom, DragTo) > 6.0;
    const FFloor* F = Here();
    const double Ground = FloorZ + (F ? F->Z : 0.0);
    const FItem* On = Picked();
    if (Dragging == 7)
    {
        const int32 K = FCString::Atoi(*Ghost.Id);
        if (Offers.IsValidIndex(K)) { Ghost.W = Offers[K].W; Ghost.D = Offers[K].D; Ghost.H = Offers[K].H; Ghost.At = FVector(ToWorld(View, DragTo, Ground), Ground); Ghost.Yaw = View.Yaw + 90.f; }
    }
    else if (On && bDragged)
    {
        // (By the height it was taken at: that point of it stays under the pointer.)
        if (Dragging == 1) Ghost.At = FVector(FVector2D(On->At) + ToWorld(View, DragTo, GrabZ) - ToWorld(View, DragFrom, GrabZ), On->At.Z);
        else if (Dragging == 2)
        {
            const FVector2D M(On->At), A = ToWorld(View, DragFrom, On->At.Z + On->H) - M, B = ToWorld(View, DragTo, On->At.Z + On->H) - M;
            const double By = FMath::RadiansToDegrees(FMath::Atan2(A.X * B.Y - A.Y * B.X, A | B));
            // (By fifteen degrees, square with the house.)
            Ghost.Yaw = FRotator::NormalizeAxis(View.Yaw + FMath::RoundToDouble((On->Yaw + By - View.Yaw) / 15.0) * 15.0);
        }
        else
        {
            const FVector2D Fixed = On->Ring()[(Dragging - 3 + 2) % 4], To = ToWorld(View, DragTo, On->At.Z), D = To - Fixed;
            const double A = FMath::DegreesToRadians(On->Yaw);
            Ghost.W = FMath::Max(30.0, FMath::Abs(D | FVector2D(FMath::Cos(A), FMath::Sin(A)))); Ghost.D = FMath::Max(30.0, FMath::Abs(D | FVector2D(-FMath::Sin(A), FMath::Cos(A))));
            Ghost.At = FVector((To + Fixed) * .5, On->At.Z);
        }
    }
    if (PC->IsInputKeyDown(EKeys::LeftMouseButton)) return;
    const int32 Was = Dragging;
    Dragging = 0;
    if (Was == 7)
    {
        const int32 K = FCString::Atoi(*Ghost.Id);
        const FRoom* R = Room();
        if (!Offers.IsValidIndex(K) || !R) return;
        const bool bIn = bDragged && InRing(R->Ring, FVector2D(Ghost.At));
        if (bReplacing && On) Do(TEXT("swap"), FString::Printf(TEXT("\"id\":%s,\"piece\":%s"), *Quoted(On->Id), *Quoted(Offers[K].Id)));
        else Do(TEXT("add"), FString::Printf(TEXT("\"room\":%s,\"piece\":%s%s"), *Quoted(RoomId), *Quoted(Offers[K].Id), bIn ? *FString::Printf(TEXT(",\"x\":%.1f,\"y\":%.1f"), Ghost.At.X, Ghost.At.Y) : TEXT("")));
    }
    else if (bDragged && On)
    {
        const FString Mine = FString::Printf(TEXT("\"id\":%s,\"x\":%.1f,\"y\":%.1f"), *Quoted(On->Id), Ghost.At.X, Ghost.At.Y);
        if (Was <= 2) Do(TEXT("move"), FString::Printf(TEXT("%s,\"yaw\":%.2f,\"room\":%s"), *Mine, Ghost.Yaw, *Quoted(RoomId)));
        else Do(TEXT("size"), FString::Printf(TEXT("%s,\"w\":%.1f,\"d\":%.1f"), *Mine, Ghost.W, Ghost.D));
    }
}

bool UKerbsideHomeEditor::KeyDown(const FKeyEvent& Event)
{
    if (!bUp) return false;
    const FKey Key = Event.GetKey();
    if (Event.IsCommandDown() || Event.IsControlDown() || Event.IsAltDown() || Key.IsModifierKey() || Key.IsMouseButton()) return false;
    if (Key == EKeys::Escape) { Back(); return true; }
    if (RoomId.IsEmpty())
    {
        if (Key == EKeys::Up || Key == EKeys::Down) Pressed(TEXT("home"), Key == EKeys::Up ? TEXT("up") : TEXT("down"), FVector2D::ZeroVector);
        return true;
    }
    const FString Was = Typed;
    AKerbsidePlay::TypeKey(Typed, Key, Event.GetCharacter(), Event.IsShiftDown(), 24);
    if (Typed != Was) { KindOn.Reset(); const FItem* On = Picked(); Offer(!Typed.IsEmpty() ? FString::Printf(TEXT("\"q\":%s"), *Quoted(Typed)) : bReplacing && On ? FString::Printf(TEXT("\"for\":%s"), *Quoted(On->Id)) : FString()); }
    return true;
}

bool UKerbsideHomeEditor::StandInside()
{
    if (!bFloorKnown) FindFloor();
    APlayerController* PC = GetWorld()->GetFirstPlayerController();
    AKerbsideWalker* Me = PC ? Cast<AKerbsideWalker>(PC->GetPawn()) : nullptr;
    if (!bFloorKnown || !Me) return false;
    Me->StandIn(FVector(DoorAt.X + DoorIn.X * 170.0, DoorAt.Y + DoorIn.Y * 170.0, FloorZ + 2.0), FMath::RadiansToDegrees(FMath::Atan2(DoorIn.Y, DoorIn.X)));
    return true;
}

void UKerbsideHomeEditor::Command(const TArray<FString>& Args)
{
    const FString What = Args.Num() ? Args[0] : FString(), Of = FString::JoinBy(Args.Num() > 1 ? TArray<FString>(Args.GetData() + 1, Args.Num() - 1) : TArray<FString>(), TEXT(" "), [](const FString& S) { return S; });
    const int32 N = FCString::Atoi(*Of);
    if (What == TEXT("light")) { if (Args.Num() > 1) LampLux = FCString::Atof(*Args[1]); if (Args.Num() > 2) EvenShare = FCString::Atof(*Args[2]); if (bUp) Light(true); }
    else if (What == TEXT("gray")) { if (Args.Num() > 1) GrayFloor = FCString::Atof(*Args[1]); if (Args.Num() > 2) GrayRest = FCString::Atof(*Args[2]); DressedAs.Reset(); }
    else if (What == TEXT("close")) Close();
    else if (What == TEXT("back")) Back();
    else if (!bUp) { StandInside(); Open(); }
    else if (What == TEXT("floor")) Step(0, N - Floor);
    else if (What == TEXT("view")) Pressed(TEXT("home"), What, FVector2D::ZeroVector);
    else if (What == TEXT("room")) { if (const FFloor* F = Here(); F && F->Rooms.IsValidIndex(N)) Enter(F->Rooms[N].Id); }
    else if (What == TEXT("pick")) { if (Items.IsValidIndex(N)) Pick(Items[N].Id); }
    else if (What == TEXT("replace") || What == TEXT("edit") || What == TEXT("remove") || What == TEXT("undo")) Pressed(TEXT("home"), What, FVector2D::ZeroVector);
    else if (What == TEXT("offer")) { Typed = Of; Offer(FString::Printf(TEXT("\"q\":%s"), *Quoted(Typed))); }
    else if (What == TEXT("add")) { if (Offers.IsValidIndex(N)) Do(TEXT("add"), FString::Printf(TEXT("\"room\":%s,\"piece\":%s"), *Quoted(RoomId), *Quoted(Offers[N].Id))); }
}

// ---- what was changed, in the world ---------------------------------------------------------------

double UKerbsideHomeEditor::RoomFloor(double Door, double Met, bool bRooms) { return bRooms && FMath::Abs(Met - Door) < 12.0 ? Met : Door + 1.0; }

void UKerbsideHomeEditor::FindFloor()
{
    const UKerbsideDoorways* Doorways = GetWorld()->GetSubsystem<UKerbsideDoorways>();
    const APlayerController* PC = GetWorld()->GetFirstPlayerController();
    if (Building.IsEmpty() || DoorIn.IsZero() || !Doorways || !PC || !PC->GetPawn()) return;
    // The door that is there, of those about the place the city has it, on whichever floor of the street that is.
    FKerbsideDoor D;
    const double Me = PC->GetPawn()->GetActorLocation().Z - 90.0;
    bool bFound = false;
    for (const double Z : { Me, Me - 160.0, Me + 160.0, Me - 320.0, Me + 320.0, Me - 480.0, Me + 480.0 })
        for (const double In : { 60.0, 250.0, 500.0 })
            if (!bFound && Doorways->HomeRound(FVector(DoorAt.X + DoorIn.X * In, DoorAt.Y + DoorIn.Y * In, Z), D) && D.Building.ToString() == Building) bFound = true;
    if (!bFound) return;
    // Its rooms' floor, a step in. The door has it from the export; the drawn floor is asked only for the last centimetres, and only where it
    // is the rooms' own: with the rooms still coming in, what is met there is the ground under the house.
    FloorZ = RoomFloor(D.FloorZ, 0.0, false); bFloorKnown = true; DoorAt = FVector(D.At.X, D.At.Y, D.FloorZ);
    FHitResult Hit;
    FCollisionQueryParams Params(SCENE_QUERY_STAT(KerbsideHome), false);
    Params.AddIgnoredActor(PC->GetPawn());
    for (const double In : { 120.0, 180.0, 260.0 })
    {
        const FVector At(D.At.X + D.Into.X * In, D.At.Y + D.Into.Y * In, D.FloorZ);
        if (!GetWorld()->LineTraceSingleByChannel(Hit, At + FVector(0.0, 0.0, 60.0), At - FVector(0.0, 0.0, 60.0), ECC_Visibility, Params) || Hit.ImpactNormal.Z < .95f) continue;
        const bool bRooms = Hit.GetActor() && Hit.GetActor()->ActorHasTag(TEXT("kerbside.rooms"));
        FloorZ = RoomFloor(D.FloorZ, Hit.ImpactPoint.Z, bRooms);
        if (bRooms && FloorZ == Hit.ImpactPoint.Z) break;
    }
    if (bFloorKnown && !bDoorTold)
    {
        bDoorTold = true;
        Ask(TEXT("door"), FString::Printf(TEXT("\"building\":%s,\"doorUe\":{\"x\":%.1f,\"y\":%.1f,\"z\":%.1f,\"nx\":%.5f,\"ny\":%.5f}"), *Quoted(Building), D.At.X, D.At.Y, D.FloorZ, D.Into.X, D.Into.Y), [](const TSharedPtr<FJsonObject>&) {});
        UE_LOG(LogTemp, Display, TEXT("Kerbside home: %s, its rooms' floor at %.1f, the door's at %.1f"), *Building, FloorZ, D.FloorZ);
    }
}

void UKerbsideHomeEditor::Fetch()
{
    if (bFetching || !bFloorKnown) return;
    bFetching = true;
    const int32 Of = Version;
    Ask(TEXT("pieces"), FString(), [this, Of](const TSharedPtr<FJsonObject>& Told)
    {
        bFetching = false;
        if (!Flag(Told, TEXT("ok"))) { Drawn = Told.IsValid() ? Of : 0; return; }   // (a home with no plan: it stays as the map has it)
        Drawn = static_cast<int32>(Num(Told, TEXT("v"), Of));
        Build(Told);
    });
}

FString UKerbsideHomeEditor::PackageOf(const FString& Name) { return FString(Name.StartsWith(TEXT("piece_")) ? TEXT("/Game/KerbsideRuntime/Homes/Pieces/") : HomeFolder) + TEXT("SM_") + Name; }

UStaticMesh* UKerbsideHomeEditor::ModelOf(const FString& Name)
{
    const FString Package = PackageOf(Name);
    return FPackageName::DoesPackageExist(Package) ? LoadObject<UStaticMesh>(nullptr, *(Package + TEXT(".SM_") + Name)) : nullptr;
}

void UKerbsideHomeEditor::Build(const TSharedPtr<FJsonObject>& Told)
{
    Pieces.Reset(); Cuts.Reset(); Solids.Reset();
    Foot = RingOf(Told, TEXT("foot"));
    // (A piece as it was built whose model is not in the game is left to the map.)
    TSet<FString> Left;
    bWholeHome = Flag(Told, TEXT("own"));
    if (!bWholeHome && !FPackageName::DoesPackageExist(FString(HomeFolder) + CutMasters[0].Value)) { UE_LOG(LogTemp, Warning, TEXT("Kerbside home: its pieces are not in the game (tools/unreal/home_pieces_setup.py), the map's are kept")); return; }
    for (const TSharedPtr<FJsonValue>& V : *Arr(Told, TEXT("pieces")))
        if (const TArray<double> N = Numbers(V, 2); N.Num() == 11)
        {
            const FString Id = V->AsArray()[0]->AsString(), Mesh = V->AsArray()[1]->AsString();
            if (N[7] > .5 && !FPackageName::DoesPackageExist(PackageOf(Mesh))) { Left.Add(Id); continue; }
            Pieces.Add({ Id, Mesh, FVector(N[0], N[1], FloorZ + N[2]), static_cast<float>(N[3]), FVector(N[4], N[5], N[6]), V->AsArray()[10]->AsString(), V->AsArray()[11]->AsString(), N[10] });
        }
    for (const TSharedPtr<FJsonValue>& V : *Arr(Told, TEXT("cuts"))) if (const TArray<double> N = Numbers(V, 1); N.Num() == 7 && !Left.Contains(V->AsArray()[0]->AsString())) for (const double One : N) Cuts.Add(static_cast<float>(One));
    for (const TSharedPtr<FJsonValue>& V : *Arr(Told, TEXT("solids")))
        if (const TArray<double> N = Numbers(V); N.Num() == 7)
        {
            const float Yaw = static_cast<float>(FMath::GridSnap(N[6], .1));
            TPair<float, TArray<float>>* Had = Solids.FindByPredicate([Yaw](const TPair<float, TArray<float>>& S) { return S.Key == Yaw; });
            if (!Had) Had = &Solids.Emplace_GetRef(Yaw, TArray<float>());
            Had->Value.Append({ static_cast<float>(N[0]), static_cast<float>(N[1]), static_cast<float>(FloorZ + (N[2] + N[3]) * .5), static_cast<float>(N[4] * 2.0), static_cast<float>(N[5] * 2.0), static_cast<float>(N[3] - N[2]) });
        }
    // All of it at once when the last model is here: until then the rooms stay as they are.
    TArray<FSoftObjectPath> Want;
    for (const FPiece& P : Pieces) if (const FString Package = PackageOf(P.Mesh); FPackageName::DoesPackageExist(Package)) Want.AddUnique(FSoftObjectPath(Package + TEXT(".SM_") + P.Mesh));
    if (!Want.Num()) { Show(); return; }
    Coming = UAssetManager::GetStreamableManager().RequestAsyncLoad(Want, FStreamableDelegate::CreateWeakLambda(this, [this] { Show(); }));
}

AActor* UKerbsideHomeEditor::Holder()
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

bool UKerbsideHomeEditor::Blocks(TArray<UStaticMeshComponent*>& Out, bool bWalls) const
{
    FBox2D Home(ForceInit);
    for (const FVector2D& P : Foot) Home += P;
    if (!Home.bIsValid) return false;
    for (TActorIterator<AActor> It(GetWorld()); It; ++It)
        if (const bool bRooms = It->ActorHasTag(TEXT("kerbside.rooms")); bRooms || bWalls)
            It->ForEachComponent<UStaticMeshComponent>(false, [&](UStaticMeshComponent* C)
            {
                // (A new home's walls are one model, its floors with them, and what holds you up another; its furniture is every home's.)
                if (C->IsA<UInstancedStaticMeshComponent>()) return;
                if (const int32 Own = UKerbsideHomes::WallsOf(C)) { const FBox B = C->Bounds.GetBox(); if (Own == 1 && bWalls && Home.IsInside(FVector2D(B.GetCenter()))) Out.Add(C); return; }
                // (The inner faces of the outer walls are the house's own, with its shell.)
                if (!bRooms && !(C->GetStaticMesh() && C->GetStaticMesh()->GetName().StartsWith(TEXT("house_shell")))) return;
                // (Floors and walls hold you up and stop you: nothing that was changed is left out of those. What stands in the rooms does not.)
                const FBox B = C->Bounds.GetBox();
                if (C->GetStaticMesh() && (!bRooms || (C->GetCollisionEnabled() != ECollisionEnabled::NoCollision) == bWalls) && Home.Intersect(FBox2D(FVector2D(B.Min), FVector2D(B.Max)))) Out.Add(C);
            });
    return Out.Num() > 0;
}

void UKerbsideHomeEditor::Show()
{
    AActor* A = Holder();
    const AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    if (!A) return;
    for (const TObjectPtr<UPrimitiveComponent>& P : Parts) if (P) P->DestroyComponent();
    Parts.Reset();
    float ImportYaw = Play && Play->City ? Play->City->ImportYaw : 0.f;
    UKerbsideHomes* Homes = UKerbsideHomes::In(GetWorld());
    if (bWholeHome && Homes) Homes->Has(Building, &ImportYaw);
    UStaticMesh* Cube = nullptr;
    int32 Without = 0;
    for (const FPiece& P : Pieces)
    {
        UStaticMesh* Mesh = ModelOf(P.Mesh);
        // (The new homes' models have the plan's mirror in them already, home_rooms.mjs: placed by a negative scale their fronts took
        // no light from the lamp before them.)
        FTransform To = P.Mesh.StartsWith(TEXT("piece_")) ? Stand(P.At, P.Yaw + 180.f - 2.f * ImportYaw, P.Scale.GetAbs(), ImportYaw) : Stand(P.At, P.Yaw, P.Scale, ImportYaw);
        if (!Mesh)
        {
            // (Its model is not in the game: a plain block of its size, so that it is there to be seen and moved.)
            ++Without;
            if (!Cube) Cube = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Cube.Cube"));
            const FVector Size(FMath::Abs(P.Scale.X) * .6, FMath::Abs(P.Scale.Y) * .5, P.Scale.Z * .6);
            Mesh = Cube; To = FTransform(FRotator(0.f, P.Yaw, 0.f), P.At + FVector(0.0, 0.0, Size.Z * 50.0), Size);
        }
        UStaticMeshComponent* C = NewObject<UStaticMeshComponent>(A);
        C->SetMobility(EComponentMobility::Movable); C->SetupAttachment(A->GetRootComponent());
        C->SetStaticMesh(Mesh); C->SetCollisionEnabled(ECollisionEnabled::NoCollision); C->SetCastShadow(bWholeHome && Mesh->GetBounds().SphereRadius > 22.0);
        // (A home one looks into from over the street: as far as the other homes' things are drawn.)
        C->SetCullDistance(bWholeHome ? FMath::Clamp(static_cast<float>(Mesh->GetBounds().SphereRadius) * 210.f, 2500.f, 13000.f) : 6000.f);
        C->RegisterComponent(); C->SetWorldTransform(To);
        Parts.Add(C);
    }
    if (Without) UE_LOG(LogTemp, Warning, TEXT("Kerbside home: %d of %d pieces have no model in the game (tools/unreal/home_pieces_setup.py)"), Without, Pieces.Num());
    for (const TPair<float, TArray<float>>& S : Solids)
    {
        UKerbsideSolidsComponent* C = NewObject<UKerbsideSolidsComponent>(A);
        C->Boxes = S.Value; C->Yaw = S.Key;
        C->SetupAttachment(A->GetRootComponent()); C->RegisterComponent();
        Parts.Add(C);
    }
    if (Homes) Homes->SetBare(bWholeHome ? Building : FString());      // (in the same frame: nothing is missing and nothing stands twice)
    // The boxes that are left out of the map's rooms, two pixels each: its middle and its turn, its half size and its heights.
    Boxes = nullptr;
    const int32 N = Cuts.Num() / 7;
    if (N)
    {
        Boxes = UTexture2D::CreateTransient(2, N + 1, PF_A32B32G32R32F);
        Boxes->SRGB = false; Boxes->Filter = TF_Nearest; Boxes->NeverStream = true; Boxes->CompressionSettings = TC_HDR;
        FLinearColor* To = static_cast<FLinearColor*>(Boxes->GetPlatformData()->Mips[0].BulkData.Lock(LOCK_READ_WRITE));
        FBox All(ForceInit);
        for (int32 I = 0; I < N; ++I)
        {
            const float* C = &Cuts[I * 7];
            const float T = FMath::DegreesToRadians(C[6]), Round = C[4] + C[5];
            All += FBox(FVector(C[0] - DoorAt.X - Round, C[1] - DoorAt.Y - Round, C[2]), FVector(C[0] - DoorAt.X + Round, C[1] - DoorAt.Y + Round, C[3]));
            To[I * 2 + 2] = FLinearColor(C[0] - static_cast<float>(DoorAt.X), C[1] - static_cast<float>(DoorAt.Y), FMath::Cos(T), FMath::Sin(T));
            To[I * 2 + 3] = FLinearColor(C[4], C[5], C[2], C[3]);
        }
        // (First the box round all of them: the neighbours' rooms in the same model are done with at once.)
        To[0] = FLinearColor(All.GetCenter().X, All.GetCenter().Y, 1.f, 0.f);
        To[1] = FLinearColor(All.GetExtent().X, All.GetExtent().Y, All.Min.Z, All.Max.Z);
        Boxes->GetPlatformData()->Mips[0].BulkData.Unlock();
        Boxes->UpdateResource();
    }
    for (const FMasked& M : Masked)
        if (M.Component.IsValid()) for (const TPair<int32, TWeakObjectPtr<UMaterialInterface>>& S : M.Slots)
            if (UMaterialInstanceDynamic* Own = Cast<UMaterialInstanceDynamic>(M.Component->GetMaterial(S.Key)))
            {
                if (M.bWalls) continue;
                Own->SetScalarParameterValue(TEXT("HomeCount"), N);
                if (Boxes) Own->SetTextureParameterValue(TEXT("HomeBoxes"), Boxes);
            }
    Mask();
    DressedAs.Reset();
    if (bUp) Dress();
}

// ---- how it looks in here ------------------------------------------------------------------------

FVector2D UKerbsideHomeEditor::Along() const
{
    const FFloor* F = Here();
    const FRoom* R = Room();
    FVector2D Way = R ? R->From : F ? F->From : FVector2D(0.0, -1.0);
    for (int32 I = 0; I < Turns; ++I) Way = FVector2D(-Way.Y, Way.X);
    return Way;
}

void UKerbsideHomeEditor::Dressed(UMaterialInstanceDynamic* Own, int32 Walls) const
{
    const FFloor* F = Here();
    const bool bOn = bUp && F && SidesMap;
    Own->SetVectorParameterValue(TEXT("HomeLook"), FLinearColor(bOn ? static_cast<float>(Seen.Num()) : 0.f, F ? static_cast<float>(F->Z + LowCm) : 0.f, static_cast<float>(Walls), static_cast<float>(FMath::Atan2(Along().Y, Along().X))));
    Own->SetVectorParameterValue(TEXT("HomeGrays"), FLinearColor(GrayFloor, GrayRest, 0.f, 0.f));
    if (SidesMap) Own->SetTextureParameterValue(TEXT("HomeSides"), SidesMap);
}

int32 UKerbsideHomeEditor::WallsOf(const FMasked& M) { return !M.bWalls ? 0 : M.Component.IsValid() && M.Component->GetStaticMesh() && M.Component->GetStaticMesh()->GetName().StartsWith(TEXT("house_shell")) ? 2 : 1; }

void UKerbsideHomeEditor::Dress()
{
    const FFloor* F = Here();
    const FString As = bUp && F ? FString::Printf(TEXT("%d|%s|%d"), Floor, *RoomId, Turns) : FString(TEXT("-"));
    if (As == DressedAs) return;
    DressedAs = As;
    const FRoom* In = Room();
    const FVector2D Up = Along();
    Seen.Reset();
    if (bUp && F)
    {
        for (const FRoom& R : F->Rooms)
        {
            const bool bOwn = !In || &R == In;
            Seen.Append(Sides(R.Ring, Up, bOwn, In != nullptr, false, !R.bCan));
            for (const FRoom& Q : F->Rooms) if (&Q != &R && IsWithin(Q.Ring, R.Ring)) Seen.Append(Sides(Q.Ring, Up, bOwn, In != nullptr, true, !R.bCan));
        }
        // (What lies behind the room but is open has no wall to stand whole.)
        for (FSide& S : Seen) if (S.Keep > 0 && !F->Walls.ContainsByPredicate([&S](const FWall& W) { const FVector2D E = (W.B - W.A).GetSafeNormal(); return !W.bWay && FMath::Abs(E | S.In) < .3 && IsWhole({ S }, (W.A + W.B) * .5); })) S.Keep = 0;
        // Two pixels a side: its ends; whether it is of the room in hand, whether its wall stays, and which way is in.
        SidesMap = UTexture2D::CreateTransient(2, FMath::Max(1, Seen.Num()), PF_A32B32G32R32F);
        SidesMap->SRGB = false; SidesMap->Filter = TF_Nearest; SidesMap->NeverStream = true; SidesMap->CompressionSettings = TC_HDR;
        FLinearColor* To = static_cast<FLinearColor*>(SidesMap->GetPlatformData()->Mips[0].BulkData.Lock(LOCK_READ_WRITE));
        for (int32 I = 0; I < Seen.Num(); ++I)
        {
            const FSide& S = Seen[I];
            To[I * 2] = FLinearColor(S.A.X - DoorAt.X, S.A.Y - DoorAt.Y, S.B.X - DoorAt.X, S.B.Y - DoorAt.Y);
            To[I * 2 + 1] = FLinearColor(S.bOwn ? 1.f : 0.f, static_cast<float>(S.Keep), S.In.X, S.In.Y);
        }
        SidesMap->GetPlatformData()->Mips[0].BulkData.Unlock();
        SidesMap->UpdateResource();
        Mask();
        Build();
        if (Plate) Plate->SetWorldLocation(FVector(DoorAt.X, DoorAt.Y, FloorZ + F->Z - 4.0));
    }
    // (The walls are the map's own again once the picture is shut.)
    if (!bUp) Masked.RemoveAll([](const FMasked& M)
    {
        if (!M.bWalls) return false;
        if (M.Component.IsValid()) for (const TPair<int32, TWeakObjectPtr<UMaterialInterface>>& S : M.Slots) M.Component->SetMaterial(S.Key, S.Value.Get());
        return true;
    });
    for (const FMasked& M : Masked) if (M.Component.IsValid()) for (const TPair<int32, TWeakObjectPtr<UMaterialInterface>>& S : M.Slots) if (UMaterialInstanceDynamic* Own = Cast<UMaterialInstanceDynamic>(M.Component->GetMaterial(S.Key))) Dressed(Own, WallsOf(M));
    if (Gray && !Dull) Dull = UMaterialInstanceDynamic::Create(Gray, this);
    if (Dull) Dull->SetVectorParameterValue(TEXT("Colour"), FLinearColor(GrayRest, GrayRest, GrayRest, 1.f));
    for (int32 I = 0; I < Pieces.Num() && I < Parts.Num(); ++I)
    {
        const FPiece& P = Pieces[I];
        UStaticMeshComponent* C = Cast<UStaticMeshComponent>(Parts[I]);
        if (!C) continue;
        const bool bOut = bUp && In && P.Room != In->Id;
        // Not in here: lights on the ceiling; what hangs on a wall that ends low (another side of the room shows it); and what is high and
        // stands out of reach before the room in hand.
        bool bGone = bUp && (P.On == TEXT("ceiling") || (bOut && P.On == TEXT("wall")) || !Hangs(P.On, FVector2D(P.At)));
        if (bOut && !bGone) for (double Z = 40.0; Z <= P.High && !bGone; Z += 20.0) bGone = RoomAt(FVector2D(P.At) + Up * (Z * Slant)) == In;
        C->SetVisibility(!bGone);
        C->SetCullDistance(bUp ? 0.f : 6000.f);
        if (bOut && Gray) for (int32 M = 0; M < C->GetNumMaterials(); ++M) C->SetMaterial(M, Dull ? static_cast<UMaterialInterface*>(Dull) : Gray.Get());
        else if (C->GetNumOverrideMaterials()) C->EmptyOverrideMaterials();
    }
    SinceHide = 1.f;
}

void UKerbsideHomeEditor::Light(bool bOn)
{
    for (int32 I = 0; I < Lamps.Num(); ++I) if (Lamps[I]) { Lamps[I]->SetIntensity(I ? LampLux * .45f : LampLux); Lamps[I]->SetVisibility(bOn); }
    if (Camera) Camera->PostProcessSettings.AmbientCubemapIntensity = EvenShare;
    // The air is left out: from up here, with an eye set for a room by lamplight, the day's haze lay over everything as blue.
    if (UGameViewportClient* Port = GetWorld()->GetGameViewport())
    {
        FEngineShowFlags& Show = Port->EngineShowFlags;
        if (bOn && !bNoAir) { bNoAir = true; Air = static_cast<uint8>((Show.Fog ? 1 : 0) | (Show.Atmosphere ? 2 : 0) | (Show.Cloud ? 4 : 0) | (Show.VolumetricFog ? 8 : 0)); Show.SetFog(false); Show.SetAtmosphere(false); Show.SetCloud(false); Show.SetVolumetricFog(false); }
        else if (!bOn && bNoAir) { bNoAir = false; Show.SetFog((Air & 1) != 0); Show.SetAtmosphere((Air & 2) != 0); Show.SetCloud((Air & 4) != 0); Show.SetVolumetricFog((Air & 8) != 0); }
    }
    if (!bOn)
    {
        for (const TPair<TWeakObjectPtr<ULightComponent>, uint8>& L : Shone) if (L.Key.IsValid()) L.Key->SetLightingChannels((L.Value & 1) != 0, (L.Value & 2) != 0, (L.Value & 4) != 0);
        for (const TWeakObjectPtr<USkyLightComponent>& S : Skies) if (S.IsValid()) S->SetVisibility(true);
        Shone.Reset(); Skies.Reset();
        return;
    }
    // The sun, the moon and every lamp shine on nothing meanwhile (their brightness is set by others all the time, this is not), and the
    // sky's own light is out.
    for (TActorIterator<AActor> It(GetWorld()); It; ++It)
    {
        if (*It == Eye.Get()) continue;
        It->ForEachComponent<ULightComponentBase>(true, [&](ULightComponentBase* C)
        {
            if (USkyLightComponent* Sky = Cast<USkyLightComponent>(C)) { if (Sky->GetVisibleFlag()) { Skies.AddUnique(Sky); Sky->SetVisibility(false); } return; }
            ULightComponent* L = Cast<ULightComponent>(C);
            if (!L || Shone.Contains(L)) return;
            Shone.Add(L, static_cast<uint8>((L->LightingChannels.bChannel0 ? 1 : 0) | (L->LightingChannels.bChannel1 ? 2 : 0) | (L->LightingChannels.bChannel2 ? 4 : 0)));
            L->SetLightingChannels(false, false, false);
        });
    }
}

void UKerbsideHomeEditor::Build()
{
    const FFloor* F = Here();
    const FRoom* In = Room();
    AActor* A = Eye.Get();
    UStaticMesh* Cube = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Cube.Cube"));
    int32 N = 0;
    const double Ground = FloorZ + (F ? F->Z : 0.0), Top = CutZ();
    const auto Lay = [&](const FWall& W, double Half, double Low, double High, double Past, bool bPale)
    {
        if (!Blocked.IsValidIndex(N))
        {
            UStaticMeshComponent* C = NewObject<UStaticMeshComponent>(A);
            C->SetupAttachment(Camera); C->SetUsingAbsoluteLocation(true); C->SetUsingAbsoluteRotation(true); C->SetUsingAbsoluteScale(true);
            C->SetMobility(EComponentMobility::Movable); C->SetStaticMesh(Cube); C->SetCollisionEnabled(ECollisionEnabled::NoCollision); C->SetCastShadow(false);
            C->SetMaterial(0, UMaterialInstanceDynamic::Create(Gray, C));
            C->RegisterComponent();
            Blocked.Add(C);
        }
        UStaticMeshComponent* C = Blocked[N++];
        const FVector2D D = W.B - W.A, M = (W.A + W.B) * .5;
        C->SetWorldLocationAndRotation(FVector(M, (Low + High) * .5), FRotator(0.0, FMath::RadiansToDegrees(FMath::Atan2(D.Y, D.X)), 0.0));
        C->SetWorldScale3D(FVector((D.Size() + Past * 2.0) / 100.0, Half / 50.0, (High - Low) / 100.0));
        if (UMaterialInstanceDynamic* Own = Cast<UMaterialInstanceDynamic>(C->GetMaterial(0))) Own->SetVectorParameterValue(TEXT("Colour"), bPale ? FLinearColor(.56f, .55f, .53f, 1.f) : FLinearColor(GrayRest, GrayRest, GrayRest, 1.f));
        C->SetVisibility(true);
    };
    if (bUp && F && A && Cube && Gray) for (const FWall& W : F->Walls)
    {
        const FVector2D M = (W.A + W.B) * .5, E = (W.B - W.A).GetSafeNormal(), Side(-E.Y, E.X);
        const bool bOwn = !In || RoomAt(M + Side * 20.0) == In || RoomAt(M - Side * 20.0) == In;
        const bool bWhole = bOwn && Seen.ContainsByPredicate([&](const FSide& S) { return S.Keep > 0 && FMath::Abs(S.In | Side) > .9 && IsWhole({ S }, M); });
        // (A hair thicker and higher than the map's own wall, whose cut edge is inside; and of two that meet the room's own is the higher.)
        if (!W.bWay && !bWhole) Lay(W, W.Half + .6, Ground - 1.0, Ground + LowCm + (bOwn ? .8 : .4), W.Half, bOwn);
        if (!bWhole) continue;
        // Behind the face of a whole one, so that a window in it is no hole into the dark; and its top.
        if (!W.bWay) Lay(W, W.Half - 1.5, Ground - 1.0, Top - 3.0, 0.0, true);
        Lay(W, W.Half + .6, Top - 3.0, Top - .5, W.Half, true);
    }
    for (int32 I = N; I < Blocked.Num(); ++I) if (Blocked[I]) Blocked[I]->SetVisibility(false);
}

void UKerbsideHomeEditor::Hide()
{
    // The street, the house's own front and roof and the neighbours' rooms are not drawn: whatever is not one of this home's rooms.
    APlayerController* PC = GetWorld()->GetFirstPlayerController();
    FBox2D Home(ForceInit);
    for (const FVector2D& P : Foot) Home += P;
    if (!PC || !Home.bIsValid) return;
    Home = Home.ExpandBy(6000.0);
    Light(true);
    PC->HiddenPrimitiveComponents.Reset();
    for (TActorIterator<AActor> It(GetWorld()); It; ++It)
    {
        if (*It == Keeper.Get() || *It == Eye.Get()) continue;
        It->ForEachComponent<UPrimitiveComponent>(true, [&](UPrimitiveComponent* C)
        {
            const FBox B = C->Bounds.GetBox();
            if (!C->IsRegistered() || !Home.Intersect(FBox2D(FVector2D(B.Min), FVector2D(B.Max)))) return;
            if (!Masked.ContainsByPredicate([C](const FMasked& M) { return M.Component.Get() == C && M.Slots.Num() == C->GetNumMaterials(); })) PC->HiddenPrimitiveComponents.Add(C);
        });
    }
}

void UKerbsideHomeEditor::Mask()
{
    const int32 N = Cuts.Num() / 7;
    Masked.RemoveAll([](const FMasked& M) { return !M.Component.IsValid(); });
    TArray<UStaticMeshComponent*> Found;
    if (N && Boxes) Blocks(Found, false);
    const int32 Stands = Found.Num();
    if (bUp) Blocks(Found, true);
    for (int32 K = 0; K < Found.Num(); ++K)
    {
        UStaticMeshComponent* C = Found[K];
        if (Masked.ContainsByPredicate([C](const FMasked& M) { return M.Component.Get() == C; })) continue;
        FMasked& M = Masked.AddDefaulted_GetRef();
        M.Component = C; M.bWalls = K >= Stands;
        for (int32 I = 0; I < C->GetNumMaterials(); ++I)
        {
            UMaterialInterface* Was = C->GetMaterial(I);
            const UMaterial* Base = Was ? Was->GetMaterial() : nullptr;
            const TPair<const TCHAR*, const TCHAR*>* Cut = Base ? Algo::FindByPredicate(CutMasters, [Base](const TPair<const TCHAR*, const TCHAR*>& P) { return Base->GetName() == P.Key; }) : nullptr;
            if (!Cut && Base && WallsOf(M) == 2) Cut = &CutMasters[0];      // (the shell is one plain colour, whichever master it was made with)
            const FString Package = Cut ? FString(HomeFolder) + Cut->Value : FString();
            UMaterialInterface* Master = Cut && FPackageName::DoesPackageExist(Package) ? LoadObject<UMaterialInterface>(nullptr, *(Package + TEXT(".") + Cut->Value)) : nullptr;
            if (!Master)
            {
                static TSet<FString> Told;
                if (Base && !Told.Contains(Base->GetName())) { Told.Add(Base->GetName()); UE_LOG(LogTemp, Warning, TEXT("Kerbside home: nothing can be left out of what is drawn with %s"), *Base->GetName()); }
                continue;
            }
            UMaterialInstanceDynamic* Own = UMaterialInstanceDynamic::Create(Master, C);
            Own->CopyMaterialUniformParameters(Was);
            Own->SetScalarParameterValue(TEXT("HomeCount"), M.bWalls ? 0 : N);
            Own->SetVectorParameterValue(TEXT("HomeOrigin"), FLinearColor(DoorAt.X, DoorAt.Y, FloorZ, 0.f));
            if (Boxes) Own->SetTextureParameterValue(TEXT("HomeBoxes"), Boxes);
            Dressed(Own, WallsOf(M));
            M.Slots.Emplace(I, C->OverrideMaterials.IsValidIndex(I) ? C->OverrideMaterials[I].Get() : nullptr);
            if (Was) Were.AddUnique(Was);
            C->SetMaterial(I, Own);
        }
    }
    // What stood there stops nobody any more: the boxes of the pieces as they are now do.
    if (!N || SolidsOff.IsValid()) return;
    for (TActorIterator<AKerbsideRoomSolids> It(GetWorld()); It && !SolidsOff.IsValid(); ++It)
        for (const TObjectPtr<UKerbsideSolidsComponent>& B : It->Buildings)
        {
            if (!B || !B->Boxes.Num()) continue;
            int32 In = 0;
            for (int32 I = 0; I + 5 < B->Boxes.Num(); I += 6) In += InRing(Foot, FVector2D(B->Boxes[I], B->Boxes[I + 1])) ? 1 : 0;
            if (In * 12 > B->Boxes.Num()) { B->SetCollisionEnabled(ECollisionEnabled::NoCollision); SolidsOff = B; break; }
        }
}

void UKerbsideHomeEditor::PutBack()
{
    for (const FMasked& M : Masked) if (M.Component.IsValid()) for (const TPair<int32, TWeakObjectPtr<UMaterialInterface>>& S : M.Slots) M.Component->SetMaterial(S.Key, S.Value.Get());
    Masked.Reset(); Were.Reset(); Cuts.Reset(); Pieces.Reset(); Solids.Reset(); Boxes = nullptr;
    for (const TObjectPtr<UPrimitiveComponent>& P : Parts) if (P) P->DestroyComponent();
    Parts.Reset();
    if (UKerbsideHomes* Homes = UKerbsideHomes::In(GetWorld()); Homes && bWholeHome) Homes->SetBare(FString());
    if (SolidsOff.IsValid()) SolidsOff->SetCollisionEnabled(ECollisionEnabled::QueryOnly);
    SolidsOff.Reset();
}

// ---- a picture of each -----------------------------------------------------------------------------

UTexture2D* UKerbsideHomeEditor::CardOf(const FString& Mesh, const FString& Jpeg)
{
    if (const TObjectPtr<UTexture2D>* Had = Cards.Find(Mesh)) return *Had;
    TArray<uint8> Bytes;
    if (Jpeg.IsEmpty() || !FBase64::Decode(Jpeg, Bytes)) return nullptr;
    UTexture2D* Made = FImageUtils::ImportBufferAsTexture2D(Bytes);
    if (Made) Cards.Add(Mesh, Made);
    return Made;
}

// ---- every frame ------------------------------------------------------------------------------------

void UKerbsideHomeEditor::Tick(float Dt)
{
    Super::Tick(Dt);
    if (Building.IsEmpty()) return;
    const APlayerController* PC = GetWorld()->GetFirstPlayerController();
    const APawn* Me = PC ? PC->GetPawn() : nullptr;
    if (!Me) return;
    if (WantFor > 0.f && !bUp && !bOpening)
    {
        // (Asked for before its door was known.)
        WantFor -= Dt;
        FindFloor();
        if (bFloorKnown) { WantFor = 0.f; Open(); }
        else if (WantFor <= 0.f) { if (AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld())) Play->Note(TEXT("Stand in the home, or at its door.")); Ask(TEXT("close"), FString(), [](const TSharedPtr<FJsonObject>&) {}); }
    }
    if ((SinceLook += Dt) > 1.f)
    {
        SinceLook = 0.f;
        if (FVector::DistSquared2D(Me->GetActorLocation(), DoorAt) < NearCm * NearCm)
        {
            if (!bFloorKnown) FindFloor();
            if (bFloorKnown && Drawn != Version) Fetch();
            else if (Cuts.Num()) Mask();      // (rooms that have come in since)
        }
    }
    if (!bUp) return;
    UpFor += Dt; SaidFor -= Dt;
    // (A question answered gives the pointer back to looking round, a moment after this has come up.)
    if (AKerbsideHUD* Hud = AKerbsideHUD::Of(PC); Hud && !Hud->IsMouseFree()) Hud->FreeMouse(false);
    if ((SinceHide += Dt) > 1.f) { SinceHide = 0.f; Mask(); Hide(); }
    // (What was just hung on a wall that ends low is shown from the side where that wall is behind.)
    if (const FItem* On = Picked(); !On || Dragging || Hangs(On->On, FVector2D(On->At))) Sought = 0;
    else if (Sought < 4) { Turns = (Turns + 1) % 4; ++Sought; }
    Dress();
    Aim(Dt, false);
    Drag();
}

// ---- drawn --------------------------------------------------------------------------------------------

void UKerbsideHomeEditor::DrawOn(AKerbsideHUD* Hud, UCanvas* Canvas)
{
    if (!bUp || !Hud || !Canvas) return;
    ScreenSize = FVector2D(Canvas->ClipX, Canvas->ClipY);
    using namespace KerbsidePen;
    AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    const float U = Canvas->ClipY / 900.f, Wide = Canvas->ClipX / U;
    const FPen P{ Canvas, FVector2D::ZeroVector, U, [Play](const FString& Picture, int32 Pixels) { return Play ? Play->Picture(Picture, Pixels) : nullptr; } };
    const FLinearColor White(1.f, 1.f, 1.f, 1.f), Soft(1.f, 1.f, 1.f, .62f), Faint(1.f, 1.f, 1.f, .14f), Field(1.f, 1.f, 1.f, .12f), Blue = Hex(0x2f7cf6), Gold = Hex(0xffc83d), Dark(.012f, .013f, .016f, 1.f), Plain(.05f, .055f, .07f, .94f);
    // (A name over the picture, on a ground of its own: the floors are light.)
    const auto Named = [&](const FString& Words, float X, float Y) { P.Round(X - 9.f, Y - 5.f, P.Wide(Words, 15.f, true) + 18.f, 28.f, 8.f, FLinearColor(0.f, 0.f, 0.f, .7f)); P.Say(Words, X, Y, 15.f, White, true); };
    const FFloor* F = Here();
    const FRoom* In = Room();
    if (!F) return;
    const double Ground = FloorZ + F->Z, Top = CutZ();
    const auto Shape = [&](const TArray<FVector2D>& Ring, double Z) { TArray<FVector2D> Out; for (const FVector2D& Q : Ring) Out.Add(ToScreen(View, FVector(Q, Z))); return Out; };
    const auto Strip = [&](double X0, double X1, double Y, double H, const FLinearColor& Colour)
    {
        if (X1 <= X0) return;
        FCanvasTileItem Item(FVector2D(X0, Y), FVector2D(X1 - X0, H), Colour);
        Item.BlendMode = Colour.A < 1.f ? SE_BLEND_Translucent : SE_BLEND_Opaque;
        Canvas->DrawItem(Item);
    };
    const auto Lines = [&](const TArray<FVector2D>& S, float Thick, const FLinearColor& Colour) { for (int32 I = 0; I < S.Num(); ++I) { const FVector2D A = S[I] / U, B = S[(I + 1) % S.Num()] / U; P.Line(A.X, A.Y, B.X, B.Y, Thick, Colour); } };
    constexpr double Row = 3.0;
    TArray<double, TInlineAllocator<16>> Cross;
    const auto Key = [&](const FString& Word, float X, float Y, float W, float H, const FString& Id, bool bOn, const FLinearColor& Tint, float Size = 16.f)
    {
        const FBox2D At = P.Area(X, Y, W, H);
        P.Round(X, Y, W, H, FMath::Min(10.f, H * .5f), bOn && Hud->Over(At) ? FMath::Lerp(Tint, White, .2f) : Tint);
        P.Middle(Word, X + W * .5f, Y + H * .5f - Size * .66f, Size, bOn ? White : Soft, true);
        if (bOn) Hud->AddButton(At, TEXT("home"), Id); else Hud->AddButton(At, TEXT("none"), FString());
    };
    const FVector2D Mouse = Hud->PointerAt();
    // Up and down: bright only where there is a floor that way.
    const auto Arrow = [&](float Y, bool bUpwards, bool bCan)
    {
        const float X = Wide - 92.f, S = 60.f;
        const FBox2D At = P.Area(X, Y, S, S);
        P.Round(X, Y, S, S, 14.f, bCan && Hud->Over(At) ? FMath::Lerp(Plain, White, .2f) : Plain);
        const FLinearColor C = bCan ? White : FLinearColor(.16f, .165f, .18f, 1.f);      // (a line has no see-through: dull, where there is no floor that way)
        const float A = bUpwards ? Y + 38.f : Y + 22.f, B = bUpwards ? Y + 21.f : Y + 39.f;
        P.Line(X + 14.f, A, X + 30.f, B, 5.f, C); P.Line(X + 30.f, B, X + 46.f, A, 5.f, C);
        if (bCan) Hud->AddButton(At, TEXT("home"), bUpwards ? TEXT("up") : TEXT("down"));
    };
    Arrow(In ? 200.f : 380.f, true, Floor + 1 < Floors.Num());
    P.Round(Wide - 84.f, In ? 263.f : 443.f, 44.f, 34.f, 9.f, Plain);
    P.Middle(FString::Printf(TEXT("%d"), Floor + 1), Wide - 62.f, In ? 267.f : 447.f, 22.f, White, true);
    Arrow(In ? 300.f : 480.f, false, Floor > 0);
    // ---- the whole floor
    if (!In)
    {
        const FRoom* Lit = Dragging ? nullptr : RoomAt(ToWorld(View, Mouse, Ground));
        for (const FRoom& R : F->Rooms)
        {
            const TArray<FVector2D> S = Shape(R.Ring, Ground);
            const bool bOn = R.bCan && &R == Lit && Mouse.X < (Wide - 120.f) * U;
            if (bOn)
            {
                FBox2D B(ForceInit);
                for (const FVector2D& Q : S) B += Q;
                for (double Y = B.Min.Y; Y < B.Max.Y; Y += Row) { Across(S, Y + Row * .5, Cross); for (int32 I = 0; I + 1 < Cross.Num(); I += 2) Strip(Cross[I], Cross[I + 1], Y, Row, FLinearColor(1.f, .95f, .8f, .26f)); }
            }
            Lines(S, bOn ? 3.f : 1.f, bOn ? White : FLinearColor(1.f, 1.f, 1.f, .28f));
            const FVector2D M = ToScreen(View, FVector(MiddleOf(R.Ring), Ground)) / U;
            if (bOn) { const float W = P.Wide(R.Name, 18.f, true); P.Round(M.X - W * .5f - 10.f, M.Y - 15.f, W + 20.f, 30.f, 9.f, FLinearColor(0.f, 0.f, 0.f, .7f)); P.Middle(R.Name, M.X, M.Y - 11.f, 18.f, White, true); }
        }
        const FString Title = FString::Printf(TEXT("Your home, floor %d"), Floor + 1);
        P.Round(16.f, 14.f, FMath::Max(P.Wide(Title, 24.f, true), P.Wide(TEXT("Choose a room"), 16.f, false)) + 28.f, 66.f, 10.f, Plain);
        P.Say(Title, 30.f, 24.f, 24.f, White, true);
        P.Say(TEXT("Choose a room"), 30.f, 54.f, 16.f, Soft);
    }
    // ---- one room
    else
    {
        P.Round(112.f, 22.f, P.Wide(In->Name, 24.f, true) + 24.f, 40.f, 10.f, Plain);
        P.Say(In->Name, 124.f, 24.f, 24.f, White, true);
        const FItem* On = Picked();
        double Met = 0.0;
        const FItem* Over = !Dragging && Mouse.Y < 600.f * U && Mouse.Y > 80.f * U ? Under(Mouse, Met) : nullptr;
        const auto Block = [&](const FItem& I) { TArray<FVector2D> All = Shape(I.Ring(), I.At.Z); All.Append(Shape(I.Ring(), I.At.Z + FMath::Min(I.H, FMath::Max(0.0, Top - I.At.Z)))); return Round(MoveTemp(All)); };
        const auto Round2 = [&](const FItem& I, const FLinearColor& Colour, float Thick) { Lines(Block(I), Thick, Colour); };
        // (To the rooms beside this one.)
        Key(TEXT("Turn view"), 24.f, 384.f, 104.f, 36.f, TEXT("view"), !bBusy, Plain);
        if (F->Rooms.Num() > 1) { Key(TEXT("<"), 24.f, 300.f, 48.f, 72.f, TEXT("room|-1"), !bBusy, Plain, 24.f); Key(TEXT(">"), 80.f, 300.f, 48.f, 72.f, TEXT("room|1"), !bBusy, Plain, 24.f); }
        if (Over && Over != On) { Round2(*Over, White, 2.f); const FVector2D M = Mouse / U; Named(Over->Name, M.X + 24.f, M.Y + 14.f); }
        if ((Dragging && bDragged) || (bBusy && Ghost.W > 0.0)) Round2(Ghost, Gold, 3.f);
        if (On && !Dragging)
        {
            Round2(*On, Gold, 3.f);
            const double Z = On->At.Z + On->H, A = FMath::DegreesToRadians(On->Yaw);
            const FVector2D Behind = FVector2D(On->At) + FVector2D(-FMath::Sin(A), FMath::Cos(A)) * (On->D * -.5 - 28.0), Edge = FVector2D(On->At) + FVector2D(-FMath::Sin(A), FMath::Cos(A)) * (On->D * -.5);
            if (On->bMove && On->On != TEXT("wall") && !bEditing)
            {
                const FVector2D H = ToScreen(View, FVector(Behind, Z)) / U, E = ToScreen(View, FVector(Edge, Z)) / U;
                P.Line(E.X, E.Y, H.X, H.Y, 2.f, Gold); P.Disc(H.X, H.Y, 9.f, Gold); P.Disc(H.X, H.Y, 4.f, Dark);
            }
            if (bEditing && On->Kind == TEXT("rug")) for (const FVector2D& C : Shape(On->Ring(), Z)) P.Disc(C.X / U, C.Y / U, 9.f, Gold);
            // What can be done with it, beside it.
            TArray<TPair<FString, FString>> Words;
            if (bEditing) { Words = { { TEXT("Larger"), TEXT("size|1.15") }, { TEXT("Smaller"), TEXT("size|0.87") }, { TEXT("Done"), TEXT("edit") } }; }
            else
            {
                if (On->bSwap) Words.Emplace(TEXT("Replace"), TEXT("replace"));
                if (On->bSize) Words.Emplace(TEXT("Edit"), TEXT("edit"));
                if (On->bMove && On->On == TEXT("floor")) Words.Emplace(TEXT("Turn"), TEXT("turn|90"));
                Words.Emplace(TEXT("Remove"), TEXT("remove"));
            }
            FBox2D B(ForceInit);
            for (const FVector2D& Q : Block(*On)) B += Q / U;
            const float W = 104.f, H = 34.f, All = Words.Num() * (H + 6.f) + 30.f;
            const float X = B.Max.X + 24.f + W < Wide - 10.f ? B.Max.X + 24.f : FMath::Max(10.f, B.Min.X - 24.f - W), Y = FMath::Clamp(static_cast<float>(B.GetCenter().Y) - All * .5f, 84.f, 596.f - All);
            Named(On->Name, X + 9.f, Y - 6.f);
            for (int32 I = 0; I < Words.Num(); ++I) Key(Words[I].Key, X, Y + 26.f + I * (H + 6.f), W, H, Words[I].Value, !bBusy, Words[I].Value == TEXT("replace") && bReplacing ? Blue : Plain);
        }
        // The kinds and the field to search in, and under them the ten.
        P.Box(0.f, 606.f, Wide, 294.f, FLinearColor(.02f, .022f, .028f, 1.f));
        P.Round(24.f, 618.f, 236.f, 66.f, 12.f, Typed.IsEmpty() ? Field : FLinearColor(1.f, 1.f, 1.f, .2f));
        const bool bBlink = FMath::Fmod(GetWorld()->GetRealTimeSeconds(), 1.0) < .55;
        P.Say(Typed.IsEmpty() ? TEXT("Type to search") : *Typed, 42.f, 638.f, 19.f, Typed.IsEmpty() ? Soft : White, true);
        if (bBlink && !Typed.IsEmpty()) P.Box(44.f + P.Wide(Typed, 19.f, true), 638.f, 2.f, 26.f, White);
        const float Chip = 128.f, From = 318.f;
        const int32 Columns = FMath::Max(1, FMath::FloorToInt32((Wide - From - 70.f) / (Chip + 6.f))), Page = Columns * KindRows, Pages = FMath::Max(1, FMath::DivideAndRoundUp(Kinds.Num(), Page));
        KindPage = (KindPage % Pages + Pages) % Pages;
        Key(TEXT("<"), 272.f, 618.f, 38.f, 66.f, TEXT("page|-1"), Pages > 1, Field, 20.f);
        Key(TEXT(">"), Wide - 62.f, 618.f, 38.f, 66.f, TEXT("page|1"), Pages > 1, Field, 20.f);
        for (int32 I = 0; I < Page && KindPage * Page + I < Kinds.Num(); ++I)
        {
            const TPair<FString, FString>& K = Kinds[KindPage * Page + I];
            Key(K.Value, From + (I % Columns) * (Chip + 6.f), 618.f + (I / Columns) * 35.f, Chip, 31.f, TEXT("kind|") + K.Key, true, KindOn == K.Key ? Blue : Field, 14.f);
        }
        P.Say(bReplacing && On ? Offers.Num() ? FString(TEXT("In place of: ")) + On->Name : FString(TEXT("There is nothing else like it")) : !Typed.IsEmpty() || !KindOn.IsEmpty() ? FString(Offers.Num() ? TEXT("Best matches") : TEXT("Nothing like that")) : FString::Printf(TEXT("For a %s"), *In->Name.ToLower()), 26.f, 692.f, 14.f, Soft);
        const float CardW = (Wide - 48.f - 9.f * 10.f) / CardsMost, CardH = 176.f, PicH = 112.f;
        for (int32 I = 0; I < Offers.Num(); ++I)
        {
            const float X = 24.f + I * (CardW + 10.f), Y = 714.f;
            const FBox2D At = P.Area(X, Y, CardW, CardH);
            P.Round(X, Y, CardW, CardH, 12.f, Hud->Over(At) ? FLinearColor(1.f, 1.f, 1.f, .24f) : Field);
            P.Box(X + 6.f, Y + 6.f, CardW - 12.f, PicH, Hex(0xe6e3dc));
            if (const UTexture2D* Picture = Offers[I].Picture; Picture && Picture->GetResource())
            {
                // (As wide as it was taken, in the middle of its frame.)
                const float W = FMath::Min(CardW - 12.f, PicH * CardAcross), H = W / CardAcross;
                FCanvasTileItem Item(FVector2D(X + CardW * .5f - W * .5f, Y + 6.f + (PicH - H) * .5f) * U, Picture->GetResource(), FVector2D(W, H) * U, FLinearColor::White);
                Item.BlendMode = SE_BLEND_Opaque;
                Canvas->DrawItem(Item);
            }
            const TArray<FString> Name = P.Fit(Offers[I].Name, 14.f, CardW - 16.f, 2, true);
            for (int32 L = 0; L < Name.Num(); ++L) P.Say(Name[L], X + 8.f, Y + PicH + 9.f + L * 17.f, 14.f, White, true);
            P.Say(FString::Printf(TEXT("%.1f x %.1f m"), Offers[I].W / 100.0, Offers[I].D / 100.0), X + 8.f, Y + CardH - 21.f, 12.f, Soft);
            Hud->AddButton(At, TEXT("home"), FString::Printf(TEXT("item|%d"), I));
        }
        if (Dragging == 7 && bDragged) Round2(Ghost, Gold, 3.f);
    }
    if (In) Key(TEXT("Back"), 24.f, 22.f, 82.f, 40.f, TEXT("back"), true, Plain);
    Key(TEXT("Undo"), Wide - 208.f, 22.f, 82.f, 40.f, TEXT("undo"), !bBusy, Plain);
    Key(TEXT("Done"), Wide - 116.f, 22.f, 92.f, 40.f, TEXT("done"), true, Blue);
    if (SaidFor > 0.f) { const float W = P.Wide(Said, 19.f, true) + 40.f; P.Round(Wide * .5f - W * .5f, 24.f, W, 42.f, 13.f, FLinearColor(0.f, 0.f, 0.f, .86f * FMath::Min(1.f, SaidFor * 2.f))); P.Middle(Said, Wide * .5f, 33.f, 19.f, FLinearColor(1.f, 1.f, 1.f, FMath::Min(1.f, SaidFor * 2.f)), true); }
}
