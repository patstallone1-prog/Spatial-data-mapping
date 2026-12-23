#include "KerbsideLiveCity.h"

#include "Animation/AnimInstance.h"
#include "Async/Async.h"
#include "KerbsideGaitAnim.h"
#include "KerbsideWorldActors.h"
#include "Components/CapsuleComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Dom/JsonObject.h"
#include "Dom/JsonValue.h"
#include "Engine/HitResult.h"
#include "Engine/SkeletalMesh.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "GameFramework/Pawn.h"
#include "GameFramework/PlayerController.h"
#include "HAL/PlatformMisc.h"
#include "HttpModule.h"
#include "Misc/ConfigCacheIni.h"
#include "Misc/Paths.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"

namespace
{
    //: The player roster and the walker's animation (characters_setup.py writes them).
    const TCHAR* WalkerSection = TEXT("/Script/KerbsideWorld.KerbsideWalker");
    //: The roster's people are about this tall (cm); a person of the city is scaled to their own height.
    constexpr float RosterHeightCm = 178.f;
    //: Re-trace the ground under someone once they have gone this far (cm): a short pace. At 120 a
    //: walker up a kerb or a sloping block went in to the ankles.
    constexpr float RetraceCm = 30.f;
    //: A gap between snapshots longer than this (s) is not eased over: they are put where they are.
    constexpr double SnapAfter = .6;
    //: A car's paint and lights as custom primitive data: 0-2 paint, 3 head, 4 brake.
    constexpr int32 PaintData = 0, HeadData = 3, BrakeData = 4;

    double Num(const TSharedPtr<FJsonObject>& O, const TCHAR* Key, double Default = 0.0)
    {
        const TSharedPtr<FJsonValue> V = O.IsValid() ? O->TryGetField(Key) : nullptr;
        return V.IsValid() && V->Type == EJson::Number ? V->AsNumber() : Default;
    }
    bool HasNum(const TSharedPtr<FJsonObject>& O, const TCHAR* Key)
    {
        const TSharedPtr<FJsonValue> V = O.IsValid() ? O->TryGetField(Key) : nullptr;
        return V.IsValid() && V->Type == EJson::Number;
    }
    FString Str(const TSharedPtr<FJsonObject>& O, const TCHAR* Key)
    {
        const TSharedPtr<FJsonValue> V = O.IsValid() ? O->TryGetField(Key) : nullptr;
        return V.IsValid() && V->Type == EJson::String ? V->AsString() : FString();
    }
    bool Flag(const TSharedPtr<FJsonObject>& O, const TCHAR* Key)
    {
        const TSharedPtr<FJsonValue> V = O.IsValid() ? O->TryGetField(Key) : nullptr;
        return V.IsValid() && V->Type == EJson::Boolean && V->AsBool();
    }
    TSharedPtr<FJsonObject> Obj(const TSharedPtr<FJsonObject>& O, const TCHAR* Key)
    {
        const TSharedPtr<FJsonValue> V = O.IsValid() ? O->TryGetField(Key) : nullptr;
        return V.IsValid() && V->Type == EJson::Object ? V->AsObject() : nullptr;
    }
    const TArray<TSharedPtr<FJsonValue>>* Arr(const TSharedPtr<FJsonObject>& O, const TCHAR* Key)
    {
        static const TArray<TSharedPtr<FJsonValue>> None;
        const TSharedPtr<FJsonValue> V = O.IsValid() ? O->TryGetField(Key) : nullptr;
        return V.IsValid() && V->Type == EJson::Array ? &V->AsArray() : &None;
    }
    //: "#rrggbb" as linear colour (the paint's sRGB as the page gives it).
    bool Paint(const FString& Hex, FLinearColor& Out)
    {
        if (Hex.Len() != 7 || !Hex.StartsWith(TEXT("#"))) return false;
        Out = FLinearColor(FColor::FromHex(Hex));
        return true;
    }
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
    FString Quoted(const FString& Text)
    {
        return TEXT("\"") + Text.ReplaceCharWithEscapedChar() + TEXT("\"");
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
    GetCapsuleComponent()->SetCollisionEnabled(ECollisionEnabled::NoCollision);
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
    LoadAssets();
}

void AKerbsideLiveCity::EndPlay(const EEndPlayReason::Type Reason)
{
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
    for (AKerbsideLiveNpc* Npc : NpcPool) if (IsValid(Npc)) Npc->Destroy();
    NpcPool.Reset();
    Super::EndPlay(Reason);
}

void AKerbsideLiveCity::LoadAssets()
{
    MeshesOf.Reset(); YawOf.Reset(); ModelOfKind.Reset(); LoadedMeshes.Reset();
    for (const FKerbsideLiveModel& M : Models)
    {
        TArray<TObjectPtr<UStaticMesh>>& Parts = MeshesOf.FindOrAdd(M.Model);
        for (const FSoftObjectPath& Path : M.Meshes)
            if (UStaticMesh* Mesh = Cast<UStaticMesh>(Path.TryLoad())) { Parts.Add(Mesh); LoadedMeshes.Add(Mesh); }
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
    WearClips.Reset(); WearHeight.Reset(); WearSole.Reset();
    for (const FString& P : Paths)
    {
        USkeletalMesh* Mesh = Cast<USkeletalMesh>(FSoftObjectPath(P).TryLoad());
        if (!Mesh) continue;
        const int32 I = Wearable.Add(Mesh);
        const FString Lower = P.ToLower();
        if (P.Contains(TEXT("Quinn")) || Lower.Contains(TEXT("/female_"))) WearableF.Add(I);
        else if (P.Contains(TEXT("Manny")) || Lower.Contains(TEXT("/male_"))) WearableM.Add(I);
        WearClips.Add(FKerbsideGaitClips::Beside(Mesh));
        const float Tall = Mesh->GetImportedBounds().BoxExtent.Z * 2.f;
        WearHeight.Add(Tall > 50.f && Tall < 260.f ? Tall : RosterHeightCm);
        WearSole.Add(AKerbsideWalker::SoleCm(Mesh));
    }
    FString Anim = PeopleAnimation.ToString();
    if (Anim.IsEmpty() && GConfig) GConfig->GetString(WalkerSection, TEXT("Animation"), Anim, GGameIni);
    AnimClass = Anim.IsEmpty() ? nullptr : FSoftClassPath(Anim).TryLoadClass<UAnimInstance>();
    UE_LOG(LogTemp, Log, TEXT("Kerbside live city: %d vehicle models, %d roster meshes, animation %s, sidecar %s"),
           MeshesOf.Num(), Wearable.Num(), AnimClass ? *AnimClass->GetName() : TEXT("none"), *SidecarUrl);
}

void AKerbsideLiveCity::Tick(float DeltaSeconds)
{
    Super::Tick(DeltaSeconds);
    const double Now = GetWorld()->GetRealTimeSeconds();
    Poll(Now);
    SendPlayer(Now);
    Draw(Now);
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
        if (bLaunchSidecar && Launches < 3 && (!bLaunched || (Failures > 4 && !FPlatformProcess::IsProcRunning(Sidecar)))) { Failures = 0; LaunchSidecar(); }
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
            if (!City || !City->GetWorld()) return;
            City->bReading = false;
            if (!bRead) return;
            const double At = City->GetWorld()->GetRealTimeSeconds();
            if (City->LastSnapshot > 0.0) City->Interval = FMath::Clamp(FMath::Lerp(City->Interval, At - City->LastSnapshot, .2), .05, .5);
            City->LastSnapshot = At;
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
    const FVector At = Pawn->GetActorLocation(), V = Pawn->GetVelocity();
    const bool bDriving = !Pawn->IsA<ACharacter>();
    Post(FString::Printf(TEXT("{\"op\":\"player\",\"ue\":{\"x\":%.1f,\"y\":%.1f,\"z\":%.1f,\"yaw\":%.2f,\"speed\":%.1f},\"driving\":%s}"),
                         At.X, At.Y, At.Z, Pawn->GetActorRotation().Yaw, V.Size2D(), bDriving ? TEXT("true") : TEXT("false")), FString());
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

bool AKerbsideLiveCity::LaunchSidecar()
{
    bLaunched = true; ++Launches;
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
    }
    const TSharedPtr<FJsonObject> Economy = Obj(Root, TEXT("economy"));
    const TSharedPtr<FJsonObject> Wallet = Obj(Economy, TEXT("wallet"));
    if (Wallet.IsValid())
    {
        bJoined = Flag(Wallet, TEXT("joined"));
        WalletCents = static_cast<int64>(Num(Wallet, TEXT("balance")));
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
    return bJoined ? FString::Printf(TEXT("$%lld.%02lld"), WalletCents / 100, FMath::Abs(WalletCents % 100)) : FString(TEXT("--"));
}

float AKerbsideLiveCity::GroundAt(FAgent& Agent, const FVector& At)
{
    const FVector2D Here(At.X, At.Y);
    if (FVector2D::DistSquared(Here, Agent.Traced) < RetraceCm * RetraceCm) return Agent.GroundZ;
    Agent.Traced = Here;
    const APlayerController* PC = GetWorld()->GetFirstPlayerController();
    const APawn* Pawn = PC ? PC->GetPawn() : nullptr;
    const float Around = Pawn ? static_cast<float>(Pawn->GetActorLocation().Z) : Agent.GroundZ;
    FCollisionQueryParams Params(SCENE_QUERY_STAT(KerbsideLiveGround), false, this);
    if (Pawn) Params.AddIgnoredActor(Pawn);
    // Down from a little over where they last stood (the player's feet, the first time), so a
    // roof, a shelter's top, an awning or a tree over the walk is never taken for the ground; from
    // high up only where nothing is under that (a street climbing more than that in one step).
    FHitResult Hit;
    const float Ref = Agent.bFirst ? Around - 90.f : Agent.GroundZ;
    if (GetWorld()->LineTraceSingleByChannel(Hit, FVector(At.X, At.Y, Ref + 180.f), FVector(At.X, At.Y, Ref - 6000.f), ECC_Visibility, Params)
        || GetWorld()->LineTraceSingleByChannel(Hit, FVector(At.X, At.Y, Around + 6000.f), FVector(At.X, At.Y, Around - 6000.f), ECC_Visibility, Params))
        Agent.GroundZ = static_cast<float>(Hit.ImpactPoint.Z);
    else if (Agent.bFirst)
        Agent.GroundZ = Around - 90.f;
    return Agent.GroundZ;
}

void AKerbsideLiveCity::Apply(const TSharedPtr<FJsonObject>& Root, double Now)
{
    ReadEconomy(Root);
    MadeNow = 0;
    bWarming = Flag(Root, TEXT("warming"));
    const APlayerController* PC = GetWorld()->GetFirstPlayerController();
    const APawn* Pawn = PC ? PC->GetPawn() : nullptr;
    const FVector Me = Pawn ? Pawn->GetActorLocation() : FVector::ZeroVector;
    const float Reach2 = VisibleRadiusCm * VisibleRadiusCm;
    for (TPair<FString, FAgent>& P : People) P.Value.bSeen = false;
    for (TPair<FString, FAgent>& P : Vehicles) P.Value.bSeen = false;

    // Each one eased from where it is drawn now to where the snapshot has it, over one interval.
    auto Place = [&](TMap<FString, FAgent>& Of, const TSharedPtr<FJsonObject>& O) -> FAgent*
    {
        const FString Id = Str(O, TEXT("id"));
        const FVector At(Num(O, TEXT("x")), Num(O, TEXT("y")), 0.0);
        if (Id.IsEmpty() || (Pawn && FVector::DistSquared2D(At, Me) > Reach2)) return nullptr;
        FAgent& A = Of.FindOrAdd(Id);
        const float Ground = HasNum(O, TEXT("z")) ? static_cast<float>(Num(O, TEXT("z"))) : GroundAt(A, At);
        const FVector To(At.X, At.Y, Ground);
        const float Yaw = static_cast<float>(Num(O, TEXT("yaw")));
        if (A.bFirst || Now - A.T0 > SnapAfter + Interval) { A.From = To; A.FromYaw = Yaw; }
        else
        {
            const float T = FMath::Clamp(static_cast<float>((Now - A.T0) / Interval), 0.f, 1.f);
            A.From = FMath::Lerp(A.From, A.To, T); A.FromYaw = LerpYaw(A.FromYaw, A.ToYaw, T);
        }
        A.To = To; A.ToYaw = Yaw; A.T0 = Now; A.bSeen = true; A.bFirst = false;
        A.bMoving = Flag(O, TEXT("moving")); A.Speed = static_cast<float>(Num(O, TEXT("speed")));
        return &A;
    };

    int32 Shown = 0;
    for (const TSharedPtr<FJsonValue>& V : *Arr(Root, TEXT("vehicles")))
    {
        if (Shown >= MaxVehicles) break;
        const TSharedPtr<FJsonObject> O = V.IsValid() && V->Type == EJson::Object ? V->AsObject() : nullptr;
        FAgent* A = O.IsValid() ? Place(Vehicles, O) : nullptr;
        if (!A) continue;
        FName Model(*Str(O, TEXT("model")));
        if (!MeshesOf.Contains(Model) || MeshesOf[Model].Num() == 0) { const FName* K = ModelOfKind.Find(FName(*Str(O, TEXT("kind")))); Model = K ? *K : NAME_None; }
        if (Model.IsNone() || !MeshesOf.Contains(Model)) { A->bSeen = false; continue; }
        if (A->Slot != INDEX_NONE && A->Model != Model) { FreeCar(A->Slot); A->Slot = INDEX_NONE; }
        if (A->Slot == INDEX_NONE) A->Slot = TakeCar(Model);
        A->Model = Model;
        if (A->Slot == INDEX_NONE) continue;
        Shown += 1;
        const TSharedPtr<FJsonObject> Lights = Obj(O, TEXT("lights"));
        FLinearColor Colour;
        const bool bPainted = Paint(Str(O, TEXT("paint")), Colour);
        for (UStaticMeshComponent* Part : CarSlots[A->Slot].Parts)
        {
            if (!Part) continue;
            if (bPainted) Part->SetCustomPrimitiveDataVector3(PaintData, FVector(Colour.R, Colour.G, Colour.B));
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
        FAgent* A = O.IsValid() ? Place(People, O) : nullptr;
        if (!A) continue;
        if (A->Slot == INDEX_NONE) A->Slot = TakeNpc(Obj(O, TEXT("look")));
        if (A->Slot == INDEX_NONE) { A->bSeen = false; continue; }
        Shown += 1;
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
    for (auto It = People.CreateIterator(); It; ++It) if (!It.Value().bSeen) { FreeNpc(It.Value().Slot); It.RemoveCurrent(); }
}

void AKerbsideLiveCity::Draw(double Now)
{
    for (TPair<FString, FAgent>& P : Vehicles)
    {
        FAgent& A = P.Value;
        if (A.Slot == INDEX_NONE || !CarSlots.IsValidIndex(A.Slot) || !CarSlots[A.Slot].Root) continue;
        const float T = FMath::Clamp(static_cast<float>((Now - A.T0) / Interval), 0.f, 1.f);
        const float* Offset = YawOf.Find(A.Model);
        const float Yaw = LerpYaw(A.FromYaw, A.ToYaw, T) + (Offset ? *Offset : 90.f) + ImportYaw;
        CarSlots[A.Slot].Root->SetWorldLocationAndRotation(FMath::Lerp(A.From, A.To, T), FRotator(0.f, Yaw, 0.f));
    }
    for (TPair<FString, FAgent>& P : People)
    {
        FAgent& A = P.Value;
        if (A.Slot == INDEX_NONE || !NpcPool.IsValidIndex(A.Slot) || !NpcPool[A.Slot]) continue;
        AKerbsideLiveNpc* Npc = NpcPool[A.Slot];
        const float T = FMath::Clamp(static_cast<float>((Now - A.T0) / Interval), 0.f, 1.f);
        const float Yaw = LerpYaw(A.FromYaw, A.ToYaw, T);
        const float Half = Npc->GetCapsuleComponent()->GetScaledCapsuleHalfHeight();
        Npc->SetActorLocationAndRotation(FMath::Lerp(A.From, A.To, T) + FVector(0.f, 0.f, Half), FRotator(0.f, Yaw, 0.f));
        if (UKerbsideLiveMovement* Move = Npc->LiveMovement())
            Move->Drive(A.bMoving ? FRotator(0.f, Yaw, 0.f).Vector() * A.Speed : FVector::ZeroVector);
        Pace(A.Slot, A.bMoving ? A.Speed : 0.f);
    }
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
            Part->SetCollisionEnabled(ECollisionEnabled::QueryOnly);
            Part->SetCollisionResponseToAllChannels(ECR_Ignore);
            Part->SetCollisionResponseToChannel(ECC_Pawn, ECR_Block);
            Part->SetGenerateOverlapEvents(false);
            Part->RegisterComponent();
            CarParts.Add(Part);
            Slot.Parts.Add(Part);
        }
        for (int32 I = 0; I < Slot.Parts.Num(); ++I)
        {
            Slot.Parts[I]->SetStaticMesh(Meshes->IsValidIndex(I) ? (*Meshes)[I].Get() : nullptr);
            Slot.Parts[I]->SetVisibility(Meshes->IsValidIndex(I));
        }
        Slot.Model = Model;
    }
    Slot.Root->SetVisibility(true, true);
    Slot.bUsed = true;
    return Free;
}

void AKerbsideLiveCity::FreeCar(int32 Slot)
{
    if (!CarSlots.IsValidIndex(Slot)) return;
    CarSlots[Slot].bUsed = false;
    if (CarSlots[Slot].Root) CarSlots[Slot].Root->SetVisibility(false, true);
}

void AKerbsideLiveCity::Pace(int32 Slot, float SpeedCm)
{
    // A body with its own clips walks on them (UKerbsideGaitAnim), at the speed it really goes.
    if (!NpcPool.IsValidIndex(Slot)) return;
    if (UKerbsideGaitAnim* Gait = Cast<UKerbsideGaitAnim>(NpcPool[Slot]->GetMesh()->GetAnimInstance()))
    {
        Gait->Speed = SpeedCm;
        Gait->BodyScale = NpcPool[Slot]->GetActorScale3D().Z;
    }
}

int32 AKerbsideLiveCity::TakeNpc(const TSharedPtr<FJsonObject>& Look)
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
    const int32 Index = Pick.Num() ? Pick[FMath::Abs(Seed) % Pick.Num()] : FMath::Abs(Seed) % Wearable.Num();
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
    Npc->SetActorHiddenInGame(false);
    Body->SetComponentTickEnabled(true);
    NpcUsed[Slot] = true;
    return Slot;
}

void AKerbsideLiveCity::FreeNpc(int32 Slot)
{
    if (!NpcPool.IsValidIndex(Slot) || !NpcPool[Slot]) return;
    NpcUsed[Slot] = false;
    NpcPool[Slot]->SetActorHiddenInGame(true);
    NpcPool[Slot]->GetMesh()->SetComponentTickEnabled(false);
    if (UKerbsideLiveMovement* Move = NpcPool[Slot]->LiveMovement()) Move->Drive(FVector::ZeroVector);
}
