#include "KerbsideKitchen.h"

#include "Camera/CameraActor.h"
#include "Camera/CameraComponent.h"
#include "Camera/PlayerCameraManager.h"
#include "Components/CapsuleComponent.h"
#include "Components/PointLightComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Dom/JsonObject.h"
#include "Engine/StaticMesh.h"
#include "EngineUtils.h"
#include "Framework/Application/IInputProcessor.h"
#include "Framework/Application/SlateApplication.h"
#include "GameFramework/PlayerController.h"
#include "KerbsideJson.h"
#include "KerbsideLiveCity.h"
#include "KerbsidePen.h"
#include "KerbsidePlay.h"
#include "KerbsideWorldActors.h"
#include "Misc/PackageName.h"

using namespace KerbsideJson;

/** The pen, and how wide the screen is in its units. */
struct FKitchenPen { KerbsidePen::FPen P; float Wide = 0.f, High = 760.f; };

namespace KerbsideKitchenLook
{
    /** The kitchen's keys while you are in it. Nobody walks off from a counter: no other key does anything. */
    class FKitchenTypist : public IInputProcessor
    {
    public:
        explicit FKitchenTypist(UKerbsideKitchen* In) : Kitchen(In) {}
        virtual void Tick(const float, FSlateApplication&, TSharedRef<ICursor>) override {}
        virtual bool HandleKeyDownEvent(FSlateApplication&, const FKeyEvent& Key) override { return Kitchen.IsValid() && Kitchen->KeyDown(Key); }
        virtual const TCHAR* GetDebugName() const override { return TEXT("KerbsideKitchen"); }
    private:
        TWeakObjectPtr<UKerbsideKitchen> Kitchen;
    };

    //: So far under the floor you stand on it is stood up (cm): out of sight of the street, as the courthouse is.
    constexpr double DownCm = 7000.0;
    const FLinearColor Ground = KerbsidePen::Hex(0x15191f, .88f), Lifted = KerbsidePen::Hex(0x2a313b, .95f), Ink = KerbsidePen::Hex(0xffffff), Soft = KerbsidePen::Hex(0xa9b3c0), Gold = KerbsidePen::Hex(0xffc53d), OnGold = KerbsidePen::Hex(0x15191f),
        Cool = KerbsidePen::Hex(0x5ab0ff), Good = KerbsidePen::Hex(0x45d07a), Warm = KerbsidePen::Hex(0xff9a3d), Bad = KerbsidePen::Hex(0xff5a4d);
    FLinearColor ColourOf(float K, bool bHeat) { const int32 D = UKerbsideKitchen::Done(K); return !bHeat ? (K >= 1.f ? Good : Cool) : D == 0 ? Cool : D == 1 ? Good : D == 2 ? Warm : Bad; }

    UStaticMesh* MeshOf(const FString& Name)
    {
        for (const TCHAR C : Name) if (!(FChar::IsAlnum(C) || C == TEXT('_'))) return nullptr;
        const FString Package = (Name.StartsWith(TEXT("kay_")) ? TEXT("/Game/KerbsideRuntime/Kitchen/") : TEXT("/Game/KerbsideRuntime/Goods/")) + Name;
        if (Name.IsEmpty() || !FPackageName::DoesPackageExist(Package))
        {
            static TSet<FString> Told;
            if (!Told.Contains(Name)) { Told.Add(Name); UE_LOG(LogTemp, Warning, TEXT("Kerbside kitchen: no model %s"), *Name); }
            return nullptr;
        }
        return LoadObject<UStaticMesh>(nullptr, *(Package + TEXT(".") + Name));
    }
    double Nth(const TArray<TSharedPtr<FJsonValue>>& A, int32 I, double Else = 0.0) { return A.IsValidIndex(I) && A[I].IsValid() && A[I]->Type == EJson::Number ? A[I]->AsNumber() : Else; }
    TArray<FString> Words(const TSharedPtr<FJsonObject>& O, const TCHAR* Name) { TArray<FString> Out; for (const TSharedPtr<FJsonValue>& V : *Arr(O, Name)) if (V.IsValid() && V->Type == EJson::String) Out.Add(V->AsString()); return Out; }
}

using namespace KerbsideKitchenLook;

#if !UE_BUILD_SHIPPING
// "Kerbside.Kitchen cooking [american]": a shift got so far, for the picture run (first, open, cooking, burning, built, served, end; off).
static FAutoConsoleCommandWithWorldAndArgs KitchenCommand(TEXT("Kerbside.Kitchen"), TEXT("Show the kitchen at: first, open, cooking, burning, built, served, end; or off. [kind of place]"),
    FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
    {
        const TActorIterator<AKerbsideLiveCity> City(World);
        if (!City || !Args.Num()) return;
        const TWeakObjectPtr<UKerbsideKitchen> Me(UKerbsideKitchen::In(World));
        City->Ask(FString::Printf(TEXT("{\"act\":\"kitchen_show\",\"state\":%s,\"kind\":%s}"), *Quoted(Args[0]), *Quoted(Args.Num() > 1 ? Args[1] : FString(TEXT("american")))), [Me](const TSharedPtr<FJsonObject>& Told)
        {
            UE_LOG(LogTemp, Display, TEXT("Kerbside kitchen: shown %d %s"), Flag(Told, TEXT("ok")), *Str(Told, TEXT("error")));
            if (Me.IsValid() && Flag(Told, TEXT("ok"))) Me->Read(Obj(Told, TEXT("kitchen")));
        });
    }));
#endif

UKerbsideKitchen* UKerbsideKitchen::In(const UWorld* World) { return World ? World->GetSubsystem<UKerbsideKitchen>() : nullptr; }
TStatId UKerbsideKitchen::GetStatId() const { RETURN_QUICK_DECLARE_CYCLE_STAT(UKerbsideKitchen, STATGROUP_Tickables); }
void UKerbsideKitchen::Deinitialize()
{
    if (Typist.IsValid() && FSlateApplication::IsInitialized()) FSlateApplication::Get().UnregisterInputPreProcessor(Typist);
    Typist.Reset(); bIn = false;
    Super::Deinitialize();
}

AKerbsideWalker* UKerbsideKitchen::You() const
{
    const APlayerController* PC = GetWorld()->GetFirstPlayerController();
    return PC ? Cast<AKerbsideWalker>(PC->GetPawn()) : nullptr;
}

bool UKerbsideKitchen::RoomPlace(FVector& OutAt, float& OutYaw) const
{
    if (!bIn) return false;
    OutAt = From; OutYaw = FromYaw;
    return true;
}

void UKerbsideKitchen::Say(const FString& Text) { Said = Text; SaidAt = GetWorld()->GetRealTimeSeconds(); }

// ---- what the city says ------------------------------------------------------------------------------

void UKerbsideKitchen::Ask(const FString& Act, const FString& Fields)
{
    const TActorIterator<AKerbsideLiveCity> City(GetWorld());
    if (!City) return;
    const TWeakObjectPtr<UKerbsideKitchen> Me(this);
    const int32 Of = Number;
    ++Sending;
    City->Ask(FString::Printf(TEXT("{\"act\":%s%s%s}"), *Quoted(Act), Fields.IsEmpty() ? TEXT("") : TEXT(","), *Fields), [Me, Of, Act](const TSharedPtr<FJsonObject>& Told)
    {
        UKerbsideKitchen* K = Me.Get();
        if (!K) return;
        K->Sending = FMath::Max(0, K->Sending - 1);
        if (K->Number != Of) return;
        if (!Told.IsValid()) { K->Say(TEXT("That did not go through.")); return; }
        if (Act == TEXT("kitchen_stage")) { if (Flag(Told, TEXT("ok")) && !K->bIn) { K->Build(Obj(Told, TEXT("stage"))); if (K->Room) K->Enter(); } return; }
        // (Why it was not done is in what is told with it.)
        if (Told->HasField(TEXT("kitchen"))) K->Read(Obj(Told, TEXT("kitchen")));
    });
}

void UKerbsideKitchen::Read(const TSharedPtr<FJsonObject>& Kitchen)
{
    const int32 N = static_cast<int32>(Num(Kitchen, TEXT("n")));
    if (N <= 0) { if (Number > 0) { Number = 0; Leave(); } return; }
    // (Told before what an answer has told since: not taken, or a thing just done was undone for a moment.)
    const double When = Num(Kitchen, TEXT("at"));
    if (N < Number || (N == Number && When < At)) return;
    if (N != Number)
    {
        if (bIn) Leave();
        Number = N; SaidN = ResultN = DidN = 0; Said.Reset(); ScoredAt = -100.0; AskedAt = GetWorld()->GetRealTimeSeconds();
        Ask(TEXT("kitchen_stage"));
    }
    At = When; ReadAt = GetWorld()->GetRealTimeSeconds();
    Tickets.Reset(); Steps.Reset(); Heat.Reset(); Dishes.Reset();
    for (const auto& O : Objects(Kitchen, TEXT("tickets")))
    {
        FKerbsideTicket& T = Tickets.AddDefaulted_GetRef();
        T.Id = Str(O, TEXT("id")); T.Who = Str(O, TEXT("who")); T.Secs = Float(O, TEXT("secs"), 0.f); T.Share = Float(O, TEXT("share"), 1.f); T.bChosen = Flag(O, TEXT("chosen"));
        for (const auto& D : Objects(O, TEXT("dishes"))) { T.Dishes.Add(Str(D, TEXT("name"))); T.Asks.Add(FString::Join(Words(D, TEXT("asks")), TEXT(", "))); }
    }
    const TSharedPtr<FJsonObject> Order = Obj(Kitchen, TEXT("order"));
    for (const auto& D : Objects(Order, TEXT("dishes"))) Dishes.Add(Str(D, TEXT("name")));
    for (const auto& O : Objects(Order, TEXT("steps")))
        Steps.Add({ static_cast<int32>(Num(O, TEXT("n"))), static_cast<int32>(Num(O, TEXT("dish"))), Str(O, TEXT("name")), Str(O, TEXT("amount")), Str(O, TEXT("state")), Str(O, TEXT("word")), Str(O, TEXT("came")), Float(O, TEXT("k"), 0.f) });
    bCanServe = Flag(Order, TEXT("can")); bAll = Flag(Order, TEXT("all")); bShut = Flag(Kitchen, TEXT("shut"));
    First = Words(Kitchen, TEXT("first")); AskWord = Str(Kitchen, TEXT("ask"));
    if (const TSharedPtr<FJsonObject> S = Obj(Kitchen, TEXT("said")); static_cast<int32>(Num(S, TEXT("n"))) > SaidN) { SaidN = static_cast<int32>(Num(S, TEXT("n"))); Say(Str(S, TEXT("text"))); }
    if (const TSharedPtr<FJsonObject> R = Obj(Kitchen, TEXT("result")); static_cast<int32>(Num(R, TEXT("n"))) > ResultN)
    {
        ResultN = static_cast<int32>(Num(R, TEXT("n"))); Score = static_cast<int32>(Num(R, TEXT("score"))); Notes = Words(R, TEXT("notes")); Scored = Str(R, TEXT("tip_word")); ScoredAt = ReadAt;
    }
    if (bIn) Show(Kitchen);
    // The captured move that goes with what was done.
    if (const TSharedPtr<FJsonObject> D = Obj(Kitchen, TEXT("did")); static_cast<int32>(Num(D, TEXT("n"))) > DidN)
    {
        DidN = static_cast<int32>(Num(D, TEXT("n")));
        if (bIn && Cook.IsValid()) Cook->PlayAct(TEXT("Interact"));
    }
}

// ---- the kitchen itself --------------------------------------------------------------------------------

UStaticMeshComponent* UKerbsideKitchen::Stand(const FString& Mesh)
{
    UStaticMesh* What = MeshOf(Mesh);
    if (!What || !Room) return nullptr;
    UStaticMeshComponent* Piece = NewObject<UStaticMeshComponent>(Room, NAME_None, RF_Transient);
    Piece->SetMobility(EComponentMobility::Movable);
    Piece->SetupAttachment(Room->GetRootComponent());
    Piece->SetStaticMesh(What);
    Piece->SetCollisionEnabled(ECollisionEnabled::NoCollision);
    Piece->RegisterComponent();
    return Piece;
}

void UKerbsideKitchen::Put(UStaticMeshComponent* Piece, const TSharedPtr<FJsonObject>& Where) const
{
    if (!Piece) return;
    const TArray<TSharedPtr<FJsonValue>>& S = *Arr(Where, TEXT("s"));
    Piece->SetRelativeLocationAndRotation(Place(Num(Where, TEXT("x")), Num(Where, TEXT("y")), Num(Where, TEXT("z"))), FRotator(0.f, -Float(Where, TEXT("yaw"), 0.f), 0.f));
    Piece->SetRelativeScale3D(FVector(Nth(S, 0, 1.0), Nth(S, 2, 1.0), Nth(S, 1, 1.0)));
}

void UKerbsideKitchen::Build(const TSharedPtr<FJsonObject>& Stage)
{
    // (Waiting for the ground of where you were put: asked for again when you stand.)
    const AKerbsideWalker* Who = You();
    if (!Who || !Stage.IsValid() || Who->IsWaiting()) return;
    const FVector Feet = Who->GetActorLocation() - FVector(0.0, 0.0, Who->GetCapsuleComponent()->GetScaledCapsuleHalfHeight());
    FActorSpawnParameters How; How.ObjectFlags |= RF_Transient; How.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AlwaysSpawn;
    Room = GetWorld()->SpawnActor<AActor>(How);
    if (!Room) return;
    USceneComponent* Root = NewObject<USceneComponent>(Room, TEXT("Root"), RF_Transient);
    Room->SetRootComponent(Root); Root->SetMobility(EComponentMobility::Movable); Root->RegisterComponent();
    Room->SetActorLocation(Feet - FVector(0.0, 0.0, DownCm));
    for (const auto& O : Objects(Stage, TEXT("set"))) Put(Stand(Str(O, TEXT("m"))), O);
    // Two lamps over the counter that throw shadows, and a soft one for what the walls would give back (docs/201-court.md).
    for (const TSharedPtr<FJsonValue>& V : *Arr(Stage, TEXT("lamps")))
    {
        const TArray<TSharedPtr<FJsonValue>>* L = nullptr;
        if (!V.IsValid() || !V->TryGetArray(L) || !L) continue;
        UPointLightComponent* Lamp = NewObject<UPointLightComponent>(Room, NAME_None, RF_Transient);
        Lamp->SetMobility(EComponentMobility::Movable);
        Lamp->SetupAttachment(Root);
        Lamp->SetRelativeLocation(Place(Nth(*L, 0), Nth(*L, 1), Nth(*L, 2)));
        Lamp->SetIntensityUnits(ELightUnits::Lumens);
        Lamp->SetIntensity(2400.f);
        Lamp->SetLightColor(FLinearColor(1.f, .93f, .82f));
        Lamp->SetAttenuationRadius(900.f);
        Lamp->SetSourceRadius(16.f);
        Lamp->SetCastShadows(true);
        Lamp->RegisterComponent();
    }
    UPointLightComponent* Fill = NewObject<UPointLightComponent>(Room, NAME_None, RF_Transient);
    Fill->SetMobility(EComponentMobility::Movable);
    Fill->SetupAttachment(Root);
    Fill->SetRelativeLocation(Place(0.0, 2.6, 2.2));
    Fill->SetUseInverseSquaredFalloff(false);
    Fill->SetLightFalloffExponent(1.f);
    Fill->SetAttenuationRadius(1100.f);
    Fill->SetIntensity(140.f);
    Fill->SetLightColor(FLinearColor(1.f, .96f, .9f));
    Fill->SetSpecularScale(0.f);
    Fill->SetIndirectLightingIntensity(0.f);
    Fill->SetVolumetricScatteringIntensity(0.f);
    Fill->SetCastShadows(false);
    Fill->RegisterComponent();
    // The eye, and where you stand.
    const TSharedPtr<FJsonObject> E = Obj(Stage, TEXT("eye")), C = Obj(Stage, TEXT("cook"));
    const TArray<TSharedPtr<FJsonValue>>& A = *Arr(E, TEXT("at")), & B = *Arr(E, TEXT("look"));
    const FVector From_ = Room->GetActorLocation() + Place(Nth(A, 0), Nth(A, 1), Nth(A, 2)), To = Room->GetActorLocation() + Place(Nth(B, 0), Nth(B, 1), Nth(B, 2));
    Eye = GetWorld()->SpawnActor<ACameraActor>(From_, (To - From_).Rotation(), How);
    if (Eye) { Eye->GetCameraComponent()->bConstrainAspectRatio = false; Eye->GetCameraComponent()->SetFieldOfView(Float(E, TEXT("fov"), 78.f)); }
    CookAt = Room->GetActorLocation() + Place(Num(C, TEXT("x")), 0.0, Num(C, TEXT("z")));
}

void UKerbsideKitchen::Enter()
{
    AKerbsideWalker* Who = You();
    APlayerController* PC = GetWorld()->GetFirstPlayerController();
    if (!Who || !PC || !Room || !Eye || Who->IsFlying() || Who->IsHeldFast())
    {
        // (Not now: the shift is given up rather than gone on with unseen.)
        if (Room) Room->Destroy();
        if (Eye) Eye->Destroy();
        Room = nullptr; Eye = nullptr;
        Ask(TEXT("kitchen_end"), TEXT("\"sure\":true"));
        return;
    }
    Who->Carry(true);
    From = Who->GetActorLocation(); FromYaw = Who->GetActorRotation().Yaw; Cook = Who; bIn = true;
    // (You look over the counter to whoever orders: towards the eye.)
    Who->CarryTo(CookAt, 90.f);
    PC->SetViewTarget(Eye);
    if (PC->PlayerCameraManager) PC->PlayerCameraManager->StartCameraFade(1.f, 0.f, .45f, FLinearColor::Black, false, false);
    if (FSlateApplication::IsInitialized() && !Typist.IsValid()) { Typist = MakeShared<FKitchenTypist>(this); FSlateApplication::Get().RegisterInputPreProcessor(Typist); }
    if (AKerbsideHUD* Hud = AKerbsideHUD::Of(PC)) Hud->FreeMouse(false);
}

void UKerbsideKitchen::Leave()
{
    if (Typist.IsValid() && FSlateApplication::IsInitialized()) FSlateApplication::Get().UnregisterInputPreProcessor(Typist);
    Typist.Reset(); Pieces.Reset(); Tickets.Reset(); Steps.Reset(); Heat.Reset();
    const bool bWas = bIn;
    bIn = false;
    APlayerController* PC = GetWorld()->GetFirstPlayerController();
    if (bWas && Cook.IsValid())
    {
        // Back where you were in the room, to the centimetre, and your own eyes again.
        Cook->CarryTo(From - FVector(0.0, 0.0, Cook->GetCapsuleComponent()->GetScaledCapsuleHalfHeight() + 2.0), FromYaw);
        Cook->Carry(false);
        if (PC && PC->GetViewTarget() == Eye) PC->SetViewTarget(Cook.Get());
        if (PC && PC->PlayerCameraManager) PC->PlayerCameraManager->StartCameraFade(1.f, 0.f, .45f, FLinearColor::Black, false, false);
        if (AKerbsideHUD* Hud = AKerbsideHUD::Of(PC)) Hud->CaptureMouse();
    }
    Cook.Reset();
    if (Room) Room->Destroy();
    if (Eye) Eye->Destroy();
    Room = nullptr; Eye = nullptr;
}

/** The food and the plates as they are now: what is there already stays and is moved, what is gone is taken off. */
void UKerbsideKitchen::Show(const TSharedPtr<FJsonObject>& Kitchen)
{
    TSet<FString> Seen;
    const auto Each = [&](const FString& Of, const TSharedPtr<FJsonObject>& O)
    {
        const FString Key = Of + Str(O, TEXT("m"));
        Seen.Add(Key);
        TObjectPtr<UStaticMeshComponent>* Had = Pieces.Find(Key);
        UStaticMeshComponent* Piece = Had ? Had->Get() : Stand(Str(O, TEXT("m")));
        if (!Had && Piece) Pieces.Add(Key, Piece);
        Put(Piece, O);
    };
    int32 P = 0;
    for (const auto& O : Objects(Kitchen, TEXT("plates"))) Each(FString::Printf(TEXT("plate%d:"), P++), O);
    for (const auto& T : Objects(Kitchen, TEXT("things")))
    {
        const int32 Id = static_cast<int32>(Num(T, TEXT("id")));
        int32 I = 0;
        for (const auto& O : Objects(T, TEXT("show"))) Each(FString::Printf(TEXT("%d.%d:"), Id, I++), O);
        if (Str(T, TEXT("station")).IsEmpty()) continue;
        const TArray<TSharedPtr<FJsonValue>>& W = *Arr(T, TEXT("at"));
        Heat.Add({ Id, static_cast<int32>(Num(T, TEXT("n"))), Room ? Room->GetActorLocation() + Place(Nth(W, 0), Nth(W, 1) + .16, Nth(W, 2)) : FVector::ZeroVector, Float(T, TEXT("k"), 0.f), Float(T, TEXT("rate"), 0.f), Flag(T, TEXT("heat")), Str(T, TEXT("proc")) == TEXT("chop") });
    }
    for (auto It = Pieces.CreateIterator(); It; ++It)
        if (!Seen.Contains(It.Key())) { if (It.Value()) It.Value()->DestroyComponent(); It.RemoveCurrent(); }
}

void UKerbsideKitchen::Tick(float Dt)
{
    Super::Tick(Dt);
    const double Now = GetWorld()->GetRealTimeSeconds();
    // (The kitchen itself did not come: asked for again.)
    if (Number > 0 && !bIn && !Room && Now - AskedAt > 3.0) { AskedAt = Now; Ask(TEXT("kitchen_stage")); }
    if (!bIn) return;
    APlayerController* PC = GetWorld()->GetFirstPlayerController();
    if (!Cook.IsValid() || !PC || PC->GetPawn() != Cook.Get()) { Number = 0; Leave(); return; }
    const AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    if (Eye && PC->GetViewTarget() != Eye) PC->SetViewTarget(Eye);
    // (Whatever was put away as this came up took the pointer with it.)
    if (AKerbsideHUD* Hud = AKerbsideHUD::Of(PC); Hud && !Hud->IsMouseFree() && !(Play && Play->IsCard())) Hud->FreeMouse(false);
    // (Put down by something else meanwhile: taken back to the counter.)
    if (!Cook->IsCarried() && !Cook->IsHeldFast()) { Cook->Carry(true); Cook->CarryTo(CookAt, 90.f); }
}

// ---- what you do --------------------------------------------------------------------------------------

void UKerbsideKitchen::Pressed(const FString& What)
{
    if (!bIn || What.IsEmpty()) return;
    FString Kind = What, Of;
    What.Split(TEXT(":"), &Kind, &Of);
    const auto Numbered = [this, &Of](const TCHAR* Act, const TCHAR* Name) { Ask(Act, FString::Printf(TEXT("\"%s\":%d"), Name, FCString::Atoi(*Of))); };
    if (!AskWord.IsEmpty()) { if (Kind == TEXT("sure")) Ask(TEXT("kitchen_end"), TEXT("\"sure\":true")); else if (Kind == TEXT("stay")) { AskWord.Reset(); Ask(TEXT("kitchen_stay")); } return; }
    if (First.Num()) { First.Reset(); Ask(TEXT("kitchen_read")); if (Kind == TEXT("read")) return; }
    if (Kind == TEXT("step")) Numbered(TEXT("kitchen_press"), TEXT("n"));
    else if (Kind == TEXT("bin")) Numbered(TEXT("kitchen_bin"), TEXT("n"));
    else if (Kind == TEXT("thing")) Numbered(TEXT("kitchen_touch"), TEXT("id"));
    else if (Kind == TEXT("order")) Ask(TEXT("kitchen_choose"), FString::Printf(TEXT("\"id\":%s"), *Quoted(Of)));
    else if (Kind == TEXT("serve")) { if (Tickets.Num()) Ask(TEXT("kitchen_serve")); }
    else if (Kind == TEXT("end")) { AskWord = TEXT("End your shift?"); Ask(TEXT("kitchen_end")); }
}

bool UKerbsideKitchen::KeyDown(const FKeyEvent& Event)
{
    const AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    if (!bIn || (Play && Play->IsCard())) return false;
    const FKey Key = Event.GetKey();
    if (Event.IsCommandDown() || Key.IsModifierKey() || Key.IsMouseButton()) return false;
    if (Event.IsRepeat()) return true;
    static const FKey Numbers[9] = { EKeys::One, EKeys::Two, EKeys::Three, EKeys::Four, EKeys::Five, EKeys::Six, EKeys::Seven, EKeys::Eight, EKeys::Nine };
    if (Key == EKeys::Escape) Pressed(AskWord.IsEmpty() ? TEXT("end") : TEXT("stay"));
    else if (Key == EKeys::Enter) { if (!AskWord.IsEmpty()) Pressed(TEXT("sure")); else if (First.Num()) Pressed(TEXT("read")); else Pressed(TEXT("serve")); }
    else if (Key == EKeys::SpaceBar) Pressed(TEXT("serve"));
    else if (Key == EKeys::Tab) Pressed(TEXT("order:next"));
    else if (Key == EKeys::B) { if (const FKerbsideKitchenStep* S = Steps.FindByPredicate([](const FKerbsideKitchenStep& Q) { return Q.State == TEXT("burnt") || Q.Came == TEXT("burnt"); })) Pressed(FString::Printf(TEXT("bin:%d"), S->N)); }
    else for (int32 I = 0; I < 9; ++I) if (Key == Numbers[I]) Pressed(FString::Printf(TEXT("step:%d"), I + 1));
    return true;
}

// ---- on the screen -----------------------------------------------------------------------------------

void UKerbsideKitchen::DrawOn(AKerbsideHUD* Hud, UCanvas* Canvas)
{
    if (!bIn || !Hud || !Canvas) return;
    const float U = FMath::Min(Canvas->ClipY / 760.f, Canvas->ClipX / 1180.f);
    AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    FKitchenPen Pen{ { Canvas, FVector2D::ZeroVector, U, [Play](const FString& Picture, int32 Pixels) { return Play ? Play->Picture(Picture, Pixels) : nullptr; } }, Canvas->ClipX / U, Canvas->ClipY / U };
    DrawHeat(Hud, Pen);
    DrawTickets(Hud, Pen);
    DrawSteps(Hud, Pen);
    DrawOver(Hud, Pen);
}

int32 UKerbsideKitchen::StepRows() const { return Dishes.Num() > 1 ? FMath::Min(Dishes.Num(), 3) : Steps.Num() > 8 ? 2 : 1; }

/** Over each thing on a station: how far it is. */
void UKerbsideKitchen::DrawHeat(AKerbsideHUD* Hud, const FKitchenPen& Pen) const
{
    const auto& P = Pen.P;
    const float Since = static_cast<float>(GetWorld()->GetRealTimeSeconds() - ReadAt);
    for (const FKerbsideOnHeat& H : Heat)
    {
        const FVector On = P.Canvas->Project(H.At);
        if (On.Z <= 0.0) continue;
        const float X = static_cast<float>(On.X) / P.U, Y = static_cast<float>(On.Y) / P.U, K = H.K + H.Rate * FMath::Min(Since, 2.f), W = 74.f;
        const FLinearColor C = ColourOf(K, H.bHeat);
        // (Burning, it blinks.)
        const bool bLit = !H.bHeat || Done(K) != 2 || FMath::Frac(GetWorld()->GetRealTimeSeconds() * 2.5) < .6;
        P.Round(X - W * .5f - 4.f, Y - 32.f, W + 8.f, 30.f, 8.f, Ground);
        P.Middle(H.bChop ? FString(TEXT("Chop")) : K < (H.bHeat ? .82f : 1.f) ? FString::Printf(TEXT("%d"), H.N) : Done(K) == 1 || !H.bHeat ? FString(TEXT("Done")) : Done(K) == 2 ? FString(TEXT("Burning")) : FString(TEXT("Burnt")), X, Y - 30.f, 12.5f, bLit ? C : Soft, true);
        P.Round(X - W * .5f, Y - 12.f, W, 6.f, 3.f, Lifted);
        // (The whole bar is up to burnt: the part where it is right is marked on it.)
        const float Most = H.bHeat ? 1.65f : 1.f;
        if (H.bHeat) P.Box(X - W * .5f + W * .82f / Most, Y - 12.f, W * .38f / Most, 6.f, Good.CopyWithNewOpacity(.4f));
        P.Round(X - W * .5f, Y - 12.f, FMath::Max(6.f, W * FMath::Min(1.f, K / Most)), 6.f, 3.f, C);
        Hud->AddButton(P.Area(X - W * .5f - 4.f, Y - 32.f, W + 8.f, 62.f), TEXT("kitchen"), FString::Printf(TEXT("thing:%d"), H.Id));
    }
}

/** The orders, the one you are at lit; the time each has left runs down under it. */
void UKerbsideKitchen::DrawTickets(AKerbsideHUD* Hud, const FKitchenPen& Pen) const
{
    const auto& P = Pen.P;
    const float Since = static_cast<float>(GetWorld()->GetRealTimeSeconds() - ReadAt), W = FMath::Min(196.f, (Pen.Wide - 330.f) / 5.f);
    float X = 18.f;
    for (const FKerbsideTicket& T : Tickets)
    {
        float High = 44.f;
        for (int32 I = 0; I < T.Dishes.Num(); ++I) High += 19.f + (T.Asks[I].IsEmpty() ? 0.f : 17.f);
        const FBox2D Whole = P.Area(X, 16.f, W, High);
        P.Round(X, 16.f, W, High, 10.f, T.bChosen ? KerbsidePen::Hex(0xfdf7e6, .97f) : Hud->Over(Whole) ? KerbsidePen::Hex(0xf1e8cf, .9f) : KerbsidePen::Hex(0xe6dcc2, .72f));
        const FLinearColor Dark = KerbsidePen::Hex(0x20242b), Faint = KerbsidePen::Hex(0x6b6454);
        const float Left = FMath::Max(0.f, T.Secs - Since), Share = T.Secs > 0.f ? T.Share * Left / T.Secs : 0.f;
        const FLinearColor C = Share > .5f ? KerbsidePen::Hex(0x2f9e5b) : Share > .22f ? KerbsidePen::Hex(0xe08a1e) : KerbsidePen::Hex(0xd8392b);
        P.Say(T.Who.Left(T.Who.Find(TEXT(" ")) == INDEX_NONE ? 20 : T.Who.Find(TEXT(" "))), X + 10.f, 22.f, 13.f, Faint);
        P.Right(FString::Printf(TEXT("%d:%02d"), FMath::CeilToInt(Left) / 60, FMath::CeilToInt(Left) % 60), X + W - 10.f, 21.f, 14.f, C, true);
        float Y = 41.f;
        for (int32 I = 0; I < T.Dishes.Num(); ++I)
        {
            if (const TArray<FString> Name = P.Fit(T.Dishes[I], 15.f, W - 20.f, 1, true); Name.Num()) P.Say(Name[0], X + 10.f, Y, 15.f, Dark, true);
            Y += 19.f;
            if (T.Asks[I].IsEmpty()) continue;
            if (const TArray<FString> Word = P.Fit(T.Asks[I], 13.f, W - 20.f, 1, true); Word.Num()) P.Say(Word[0], X + 10.f, Y, 13.f, KerbsidePen::Hex(0xc2271a), true);
            Y += 17.f;
        }
        P.Round(X + 10.f, 16.f + High - 12.f, W - 20.f, 5.f, 2.5f, KerbsidePen::Hex(0x20242b, .18f));
        if (Share > 0.f) P.Round(X + 10.f, 16.f + High - 12.f, FMath::Max(5.f, (W - 20.f) * Share), 5.f, 2.5f, C);
        if (!T.bChosen) Hud->AddButton(Whole, TEXT("kitchen"), TEXT("order:") + T.Id);
        X += W + 8.f;
    }
    if (Tickets.IsEmpty())
    {
        const FString Word = bShut ? TEXT("The kitchen has closed. End your shift when you are ready.") : TEXT("No orders yet. Somebody will be in soon.");
        const float Long = P.Wide(Word, 16.f, true) + 32.f;
        P.Round(18.f, 16.f, Long, 40.f, 10.f, Ground); P.Say(Word, 34.f, 25.f, 16.f, Ink, true);
    }
}

/** What there is to do for it, a card each with the key that does it, and Serve. */
void UKerbsideKitchen::DrawSteps(AKerbsideHUD* Hud, const FKitchenPen& Pen) const
{
    const auto& P = Pen.P;
    const float Since = static_cast<float>(GetWorld()->GetRealTimeSeconds() - ReadAt), Side = 176.f, Foot = Pen.High - 16.f;
    // A dish to a row, its name before it, when somebody wants more than one; a long one alone goes on in a second row.
    const int32 N = Steps.Num(), Rows = StepRows();
    const bool bNames = Dishes.Num() > 1;
    const float Left = bNames ? 142.f : 18.f, Room_ = Pen.Wide - Side - 26.f - Left, Gap = 7.f, High = Rows > 1 ? 66.f : 84.f;
    TArray<int32> Row, Col, Many;
    Many.SetNumZeroed(Rows);
    for (int32 I = 0; I < N; ++I)
    {
        const int32 R = FMath::Clamp(bNames ? Steps[I].Dish : I / FMath::DivideAndRoundUp(N, Rows), 0, Rows - 1);
        Row.Add(R); Col.Add(Many[R]++);
    }
    for (int32 R = 0; bNames && R < Rows; ++R)
    {
        const float Y = Foot - (Rows - R) * (High + Gap) + Gap;
        P.Round(18.f, Y, 117.f, High, 10.f, Ground);
        const TArray<FString> Name = P.Fit(Dishes[R], 14.f, 101.f, 3, true);
        for (int32 L = 0; L < Name.Num(); ++L) P.Say(Name[L], 26.f, Y + (High - Name.Num() * 17.f) * .5f + L * 17.f, 14.f, Gold, true);
    }
    for (int32 I = 0; I < N; ++I)
    {
        const FKerbsideKitchenStep& S = Steps[I];
        const float W = FMath::Min(168.f, (Room_ - Gap * (Many[Row[I]] - 1)) / FMath::Max(1, Many[Row[I]])), X = Left + Col[I] * (W + Gap), Y = Foot - (Rows - Row[I]) * (High + Gap) + Gap;
        const FBox2D Whole = P.Area(X, Y, W, High);
        const bool bPlate = S.State == TEXT("plate"), bHot = S.State == TEXT("cooking") || S.State == TEXT("done") || S.State == TEXT("burning") || S.State == TEXT("burnt"), bSpoilt = S.State == TEXT("burnt") || S.Came == TEXT("burnt");
        // (What of it cooks now is the same bar as over the stove.)
        const FKerbsideOnHeat* H = Heat.FindByPredicate([&S](const FKerbsideOnHeat& Q) { return Q.N == S.N && !Q.bChop; });
        const float K = H && bHot ? H->K + H->Rate * FMath::Min(Since, 2.f) : S.K;
        const FLinearColor C = bHot ? ColourOf(K, !H || H->bHeat) : bPlate ? Good : bSpoilt ? Bad : Ink;
        P.Round(X, Y, W, High, 10.f, !bPlate && Hud->Over(Whole) ? Lifted : Ground);
        if (bPlate) P.Round(X, Y, W, High, 10.f, Good.CopyWithNewOpacity(.14f));
        const bool bKey = S.N <= 9;
        P.Round(X + 8.f, Y + 9.f, 24.f, 24.f, 7.f, bPlate ? Good.CopyWithNewOpacity(.35f) : Gold);
        P.Middle(bKey ? FString::FromInt(S.N) : FString(TEXT("+")), X + 20.f, Y + 11.f, 15.f, bPlate ? Ink : OnGold, true);
        const TArray<FString> Name = P.Fit(S.Amount.IsEmpty() ? S.Name : S.Name + TEXT(", ") + S.Amount, 14.f, W - 48.f, Rows > 1 ? 1 : 2, true);
        for (int32 L = 0; L < Name.Num(); ++L) P.Say(Name[L], X + 39.f, Y + 8.f + L * 17.f, 14.f, bPlate ? Soft : Ink, true);
        const FString Does = bHot && H && H->bHeat && Done(K) >= 1 && S.State == TEXT("cooking") ? FString(TEXT("Take it off")) : S.Word;
        P.Say(Does, X + 12.f, Y + High - (bHot || S.State == TEXT("chop") ? 31.f : 27.f), 14.f, C, !bPlate);
        if (bHot || S.State == TEXT("chop"))
        {
            const float Most = H && H->bHeat ? 1.65f : 1.f;
            P.Round(X + 12.f, Y + High - 11.f, W - 24.f, 5.f, 2.5f, Lifted);
            P.Round(X + 12.f, Y + High - 11.f, FMath::Max(5.f, (W - 24.f) * FMath::Min(1.f, K / Most)), 5.f, 2.5f, C);
        }
        if (!bPlate) Hud->AddButton(Whole, TEXT("kitchen"), FString::Printf(TEXT("step:%d"), S.N));
        if (bSpoilt)
        {
            const FBox2D B = P.Area(X + W - 62.f, Y + High - 34.f, 54.f, 26.f);
            P.Round(X + W - 62.f, Y + High - 34.f, 54.f, 26.f, 8.f, Hud->Over(B) ? Bad : Bad.CopyWithNewOpacity(.7f));
            P.Middle(TEXT("Bin it"), X + W - 35.f, Y + High - 30.f, 13.f, Ink, true);
            Hud->AddButton(B, TEXT("kitchen"), FString::Printf(TEXT("bin:%d"), S.N));
        }
    }
    const float SX = Pen.Wide - Side - 18.f;
    if (Tickets.Num())
    {
        const FBox2D K = P.Area(SX, Foot - 84.f, Side, 52.f);
        P.Round(SX, Foot - 84.f, Side, 52.f, 12.f, bAll ? (Hud->Over(K) ? FMath::Lerp(Gold, FLinearColor::White, .25f) : Gold) : Hud->Over(K) && bCanServe ? Lifted : Ground);
        P.Middle(TEXT("Serve"), SX + Side * .5f, Foot - 78.f, 21.f, bAll ? OnGold : bCanServe ? Ink : Soft, true);
        P.Middle(TEXT("Space"), SX + Side * .5f, Foot - 53.f, 12.f, bAll ? OnGold : Soft);
        Hud->AddButton(K, TEXT("kitchen"), TEXT("serve"));
    }
    const FBox2D E = P.Area(SX, Foot - 26.f, Side, 26.f);
    P.Round(SX, Foot - 26.f, Side, 26.f, 8.f, Hud->Over(E) ? Lifted : Ground);
    P.Middle(TEXT("End shift  (Esc)"), SX + Side * .5f, Foot - 22.f, 13.f, Hud->Over(E) ? Ink : Soft);
    Hud->AddButton(E, TEXT("kitchen"), TEXT("end"));
}

/** What a plate came to, what is said, the first day's lines, and the one question. */
void UKerbsideKitchen::DrawOver(AKerbsideHUD* Hud, const FKitchenPen& Pen) const
{
    const auto& P = Pen.P;
    const double Now = GetWorld()->GetRealTimeSeconds();
    const float Mid = Pen.Wide * .5f;
    if (const float T = static_cast<float>(Now - ScoredAt); T < 5.f)
    {
        const float A = FMath::Clamp((5.f - T) * 2.f, 0.f, 1.f), W = 330.f, H = 74.f + Notes.Num() * 19.f, Y = Pen.High * .36f;
        P.Round(Mid - W * .5f, Y, W, H, 14.f, Ground.CopyWithNewOpacity(.92f * A));
        const FLinearColor C = Score >= 80 ? Good : Score >= 50 ? Gold : Bad;
        P.Say(FString::FromInt(Score), Mid - W * .5f + 20.f, Y + 12.f, 40.f, C.CopyWithNewOpacity(A), true);
        P.Say(TEXT("out of 100"), Mid - W * .5f + 22.f + P.Wide(FString::FromInt(Score), 40.f, true) + 8.f, Y + 32.f, 13.f, Soft.CopyWithNewOpacity(A));
        P.Right(Scored, Mid + W * .5f - 20.f, Y + 24.f, 19.f, Good.CopyWithNewOpacity(A), true);
        for (int32 I = 0; I < Notes.Num(); ++I) if (const TArray<FString> L = P.Fit(Notes[I], 14.f, W - 40.f, 1); L.Num()) P.Say(L[0], Mid - W * .5f + 20.f, Y + 64.f + I * 19.f, 14.f, Ink.CopyWithNewOpacity(A));
    }
    if (!Said.IsEmpty() && Now - SaidAt < FMath::Max(3.2, Said.Len() * .07))
    {
        const TArray<FString> L = P.Fit(Said, 16.f, 620.f, 3, true);
        float W = 0.f;
        for (const FString& Line : L) W = FMath::Max(W, P.Wide(Line, 16.f, true) + 32.f);
        const float H = 14.f + L.Num() * 20.f, Y = Pen.High - (StepRows() > 1 ? 32.f + StepRows() * 73.f : 134.f) - H;
        P.Round(Mid - W * .5f, Y, W, H, 10.f, Ground);
        for (int32 I = 0; I < L.Num(); ++I) P.Middle(L[I], Mid, Y + 7.f + I * 20.f, 16.f, Ink, true);
    }
    const auto Button = [&](const TCHAR* Word, const TCHAR* Id, float X, float Y, float W, bool bGold)
    {
        const FBox2D K = P.Area(X, Y, W, 42.f);
        P.Round(X, Y, W, 42.f, 11.f, bGold ? (Hud->Over(K) ? FMath::Lerp(Gold, FLinearColor::White, .25f) : Gold) : Hud->Over(K) ? KerbsidePen::Hex(0x465160) : Lifted);
        P.Middle(Word, X + W * .5f, Y + 10.f, 17.f, bGold ? OnGold : Ink, true);
        Hud->AddButton(K, TEXT("kitchen"), Id);
    };
    if (!AskWord.IsEmpty())
    {
        // (Over everything: nothing behind it is pressed.)
        Hud->AddButton(P.Area(0.f, 0.f, Pen.Wide, Pen.High), TEXT("kitchen"), FString());
        P.Box(0.f, 0.f, Pen.Wide, Pen.High, FLinearColor(0.f, 0.f, 0.f, .45f));
        const float W = 380.f, Y = Pen.High * .38f;
        P.Round(Mid - W * .5f, Y, W, 132.f, 16.f, Ground.CopyWithNewOpacity(.98f));
        P.Middle(AskWord, Mid, Y + 22.f, 23.f, Ink, true);
        Button(TEXT("Keep working"), TEXT("stay"), Mid - W * .5f + 20.f, Y + 72.f, 164.f, false);
        Button(TEXT("End it"), TEXT("sure"), Mid + W * .5f - 184.f, Y + 72.f, 164.f, true);
        return;
    }
    if (First.Num())
    {
        float W = 0.f;
        for (const FString& L : First) W = FMath::Max(W, P.Wide(L, 17.f));
        W += 74.f;
        const float H = 92.f + First.Num() * 32.f, Y = Pen.High * .5f - H * .5f;
        Hud->AddButton(P.Area(Mid - W * .5f, Y, W, H), TEXT("kitchen"), FString());
        P.Round(Mid - W * .5f, Y, W, H, 16.f, Ground.CopyWithNewOpacity(.97f));
        for (int32 I = 0; I < First.Num(); ++I)
        {
            P.Disc(Mid - W * .5f + 34.f, Y + 36.f + I * 32.f, 4.f, Gold);
            P.Say(First[I], Mid - W * .5f + 50.f, Y + 25.f + I * 32.f, 17.f, Ink);
        }
        Button(TEXT("Start"), TEXT("read"), Mid - 75.f, Y + H - 58.f, 150.f, true);
    }
}
