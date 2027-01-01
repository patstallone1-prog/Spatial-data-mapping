#include "KerbsideWho.h"

#include "Camera/CameraComponent.h"
#include "Components/CapsuleComponent.h"
#include "Components/InstancedStaticMeshComponent.h"
#include "Components/PointLightComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Dom/JsonObject.h"
#include "Engine/GameViewportClient.h"
#include "Engine/SkeletalMesh.h"
#include "Engine/StaticMesh.h"
#include "EngineUtils.h"
#include "Framework/Application/IInputProcessor.h"
#include "Framework/Application/SlateApplication.h"
#include "GameFramework/PlayerController.h"
#include "GameFramework/SpringArmComponent.h"
#include "HAL/FileManager.h"
#include "GenericPlatform/GenericPlatformFile.h"
#include "HAL/PlatformProcess.h"
#include "KerbsideGaitAnim.h"
#include "KerbsideGrove.h"
#include "KerbsideJson.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"
#include "KerbsideLiveCity.h"
#include "KerbsidePen.h"
#include "KerbsidePerson.h"
#include "KerbsidePlay.h"
#include "KerbsideWorldActors.h"
#include "Misc/CommandLine.h"
#include "Misc/FileHelper.h"
#include "Misc/Parse.h"
#include "Misc/Paths.h"
#include "UnrealClient.h"
#include "Widgets/SViewport.h"

namespace
{
    /** All keys and the pointer's button are the panel's while it is up: nobody walks, opens a phone or strikes with the letters of a name. */
    class FNameTypist : public IInputProcessor
    {
    public:
        explicit FNameTypist(UKerbsideWho* In) : Who(In) {}
        virtual void Tick(const float, FSlateApplication&, TSharedRef<ICursor>) override {}
        virtual bool HandleKeyDownEvent(FSlateApplication&, const FKeyEvent& Key) override { return Who.IsValid() && Who->KeyDown(Key); }
        // (Taken here: the game's own view holds the pointer still for as long as a button is down on it.)
        virtual bool HandleMouseButtonDownEvent(FSlateApplication&, const FPointerEvent& E) override
        {
            FVector2D At;
            if (!Who.IsValid() || E.GetEffectingButton() != EKeys::LeftMouseButton || !Share(E, At)) return false;
            return bDown = Who->MouseDown(At);
        }
        virtual bool HandleMouseMoveEvent(FSlateApplication&, const FPointerEvent& E) override { if (FVector2D At; bDown && Who.IsValid() && Share(E, At)) Who->MouseMoved(At); return false; }
        virtual bool HandleMouseButtonUpEvent(FSlateApplication&, const FPointerEvent& E) override
        {
            if (!bDown || E.GetEffectingButton() != EKeys::LeftMouseButton) return false;
            bDown = false;
            if (Who.IsValid()) Who->MouseUp();
            return true;
        }
        virtual const TCHAR* GetDebugName() const override { return TEXT("KerbsideWho"); }
    private:
        static bool Share(const FPointerEvent& E, FVector2D& Out)
        {
            const TSharedPtr<SViewport> View = GEngine && GEngine->GameViewport ? GEngine->GameViewport->GetGameViewportWidget() : nullptr;
            if (!View.IsValid()) return false;
            const FGeometry& G = View->GetCachedGeometry();
            if (G.GetLocalSize().X < 1.0 || G.GetLocalSize().Y < 1.0) return false;
            Out = FVector2D(G.AbsoluteToLocal(E.GetScreenSpacePosition())) / FVector2D(G.GetLocalSize());
            return true;
        }
        TWeakObjectPtr<UKerbsideWho> Who;
        bool bDown = false;
    };

    struct FSlide { const TCHAR* Id; const TCHAR* Word; };
    struct FPart { const TCHAR* Word; TArray<FSlide> Slides; };
    const TArray<FPart>& Parts()
    {
        static const TArray<FPart> All = {
            { TEXT("Face"), { { TEXT("FaceWidth"), TEXT("Width") }, { TEXT("Forehead"), TEXT("Forehead") } } },
            { TEXT("Eyes"), { { TEXT("EyeSize"), TEXT("Size") }, { TEXT("EyeOpen"), TEXT("Open") }, { TEXT("EyeSpace"), TEXT("Apart") }, { TEXT("EyeTilt"), TEXT("Slant") }, { TEXT("EyeDepth"), TEXT("Depth") } } },
            { TEXT("Brows"), { { TEXT("BrowHeight"), TEXT("Height") }, { TEXT("BrowArch"), TEXT("Arch") }, { TEXT("BrowDepth"), TEXT("Ridge") } } },
            { TEXT("Nose"), { { TEXT("NoseWidth"), TEXT("Width") }, { TEXT("NoseLength"), TEXT("Length") }, { TEXT("NoseBridge"), TEXT("Bridge") }, { TEXT("NoseOut"), TEXT("Out") }, { TEXT("NoseTip"), TEXT("Tip") } } },
            { TEXT("Mouth"), { { TEXT("MouthWidth"), TEXT("Width") }, { TEXT("MouthHeight"), TEXT("Height") }, { TEXT("UpperLip"), TEXT("Upper lip") }, { TEXT("LowerLip"), TEXT("Lower lip") }, { TEXT("MouthCorners"), TEXT("Corners") } } },
            { TEXT("Jaw"), { { TEXT("JawWidth"), TEXT("Width") }, { TEXT("JawAngle"), TEXT("Angle") }, { TEXT("ChinLength"), TEXT("Chin length") }, { TEXT("ChinWidth"), TEXT("Chin width") }, { TEXT("ChinOut"), TEXT("Chin out") } } },
            { TEXT("Cheeks"), { { TEXT("Cheekbones"), TEXT("Cheekbones") }, { TEXT("Cheeks"), TEXT("Full") } } },
            { TEXT("Ears"), { { TEXT("EarSize"), TEXT("Size") }, { TEXT("EarAngle"), TEXT("Out") } } } };
        return All;
    }
    using FNames = TArray<TPair<FString, FString>>;
    const FNames Hairs = { { TEXT("None"), TEXT("None") }, { TEXT("Shaved"), TEXT("Shaved") }, { TEXT("Crop"), TEXT("Short") }, { TEXT("Quiff"), TEXT("Swept up") }, { TEXT("Coils"), TEXT("Curls") }, { TEXT("Bob"), TEXT("Bob") },
        { TEXT("Layers"), TEXT("Long, parted") }, { TEXT("Waves"), TEXT("Long, wavy") }, { TEXT("Straight"), TEXT("Long, straight") }, { TEXT("Ponytail"), TEXT("Ponytail") }, { TEXT("Bun"), TEXT("Bun") }, { TEXT("Braid"), TEXT("Braid") } };
    const FNames BeardNames = { { TEXT("None"), TEXT("None") }, { TEXT("Stubble"), TEXT("Stubble") }, { TEXT("Moustache"), TEXT("Moustache") }, { TEXT("Goatee"), TEXT("Goatee") }, { TEXT("BeardShort"), TEXT("Short") }, { TEXT("BeardFull"), TEXT("Full") } };
    const FNames BrowNames = { { TEXT("BrowsFine"), TEXT("Fine") }, { TEXT("BrowsNatural"), TEXT("Natural") }, { TEXT("BrowsThick"), TEXT("Thick") } };
    const FNames Tops = { { TEXT("Tee"), TEXT("T-shirt") }, { TEXT("LongSleeve"), TEXT("Long sleeves") }, { TEXT("Sweater"), TEXT("Sweater") }, { TEXT("Hoodie"), TEXT("Hoodie") }, { TEXT("Jacket"), TEXT("Jacket") }, { TEXT("SummerDress"), TEXT("Dress") } };
    const FNames Bottoms = { { TEXT("Jeans"), TEXT("Pants") }, { TEXT("Shorts"), TEXT("Shorts") }, { TEXT("Skirt"), TEXT("Skirt") } };
    const FNames ShoeNames = { { TEXT("HighTops"), TEXT("High-tops") }, { TEXT("Runners"), TEXT("Harness boots") }, { TEXT("Boots"), TEXT("Lace-up boots") } };
    const TArray<FString> Skins = { TEXT("#f3d6c0"), TEXT("#e8b996"), TEXT("#dba580"), TEXT("#c98e68"), TEXT("#b07a55"), TEXT("#8d5a3b"), TEXT("#6b4128"), TEXT("#4a2c1c"), TEXT("#331f15") };
    const TArray<FString> EyeInks = { TEXT("#2b1a10"), TEXT("#4a2f1c"), TEXT("#6f4a24"), TEXT("#7a6a35"), TEXT("#566b3c"), TEXT("#4f6f73"), TEXT("#4c6f93"), TEXT("#6f8fa8"), TEXT("#7d8489") };
    const TArray<FString> HairInks = { TEXT("#0f0b09"), TEXT("#2a1c14"), TEXT("#452c1b"), TEXT("#6b4a2b"), TEXT("#9a7444"), TEXT("#c9a66b"), TEXT("#8a3d1e"), TEXT("#8f8b84"), TEXT("#d8d4cc") };
    const TArray<FString> ClothInks = { TEXT("#e8e4da"), TEXT("#9fa1a5"), TEXT("#23252b"), TEXT("#3b4a63"), TEXT("#51607a"), TEXT("#5a6b52"), TEXT("#6e6a5c"), TEXT("#6d1f2a"), TEXT("#a34a33") };
    const TCHAR* const Titles[] = { TEXT("Who are you?"), TEXT("Skin and age"), TEXT("Face"), TEXT("Hair"), TEXT("Build"), TEXT("Clothes"), TEXT("Your name") };
    constexpr float Wide = 430.f, High = 660.f;

    /** ``By`` further in a list, past what is not there, round and round. */
    FString Further(const FNames& Of, const FString& Now, int32 By, TFunctionRef<bool(const FString&)> bCan)
    {
        const int32 N = Of.Num(), At = Of.IndexOfByPredicate([&](const TPair<FString, FString>& P) { return P.Key == Now; });
        for (int32 I = 1; I <= N; ++I) if (const FString& Next = Of[(((At == INDEX_NONE ? 0 : At) + By * I) % N + N) % N].Key; bCan(Next)) return Next;
        return Now;
    }
    FString WordOf(const FNames& Of, const FString& Now) { for (const TPair<FString, FString>& P : Of) if (P.Key == Now) return P.Value; return Now; }
    /** Put down whole: nobody is left with half a file. */
    bool WriteWhole(const FString& File, const FString& Text)
    {
        const FString Beside = File + TEXT(".new");
        IFileManager::Get().MakeDirectory(*FPaths::GetPath(File), true);
        // (Letters as they are in any language: with no mark at its head, which the game's helper would trip over.)
        return FFileHelper::SaveStringToFile(Text, *Beside, FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM) && IFileManager::Get().Move(*File, *Beside, true, true);
    }
}

UKerbsideWho::UKerbsideWho() : Person(MakeUnique<FKerbsidePerson>()) {}
UKerbsideWho::UKerbsideWho(FVTableHelper& Helper) : Super(Helper) {}
UKerbsideWho::~UKerbsideWho() = default;
UKerbsideWho* UKerbsideWho::In(const UWorld* World) { return World ? World->GetSubsystem<UKerbsideWho>() : nullptr; }
TStatId UKerbsideWho::GetStatId() const { RETURN_QUICK_DECLARE_CYCLE_STAT(UKerbsideWho, STATGROUP_Tickables); }
void UKerbsideWho::Deinitialize() { DropTypist(); Super::Deinitialize(); }

FString UKerbsideWho::NameFrom(const FString& In)
{
    TArray<FString> Words;
    In.TrimStartAndEnd().ParseIntoArrayWS(Words);
    const FString Out = FString::Join(Words, TEXT(" ")).Left(NameMost).TrimEnd();
    return Out.Len() >= NameLeast ? Out : FString();
}

FString UKerbsideWho::KeptFile()
{
    FString Asked;
    if (FParse::Value(FCommandLine::Get(), TEXT("KerbsideWho="), Asked) && !Asked.IsEmpty()) return Asked;
    // (Beside the life it belongs to, the helper's own folder: server/live/packed.mjs keptIn.)
    // (Not UserSettingsDir: in the packed game that is Application Support/Epic.)
    return FPlatformProperties::RequiresCookedData() ? FPaths::Combine(FPlatformProcess::UserHomeDir(), TEXT("Library/Application Support/Kerbside/player.json"))
        : FPaths::Combine(FPaths::ProjectSavedDir(), TEXT("player.json"));
}

FString UKerbsideWho::OldFile()
{
    FString Asked;
    if (FParse::Value(FCommandLine::Get(), TEXT("KerbsideWhoOld="), Asked) && !Asked.IsEmpty()) return Asked;
    return FPlatformProperties::RequiresCookedData() ? FPaths::Combine(FPlatformProcess::UserHomeDir(), TEXT("Library/Application Support/Epic/Kerbside/player.json")) : FString();
}

bool UKerbsideWho::StartOver(const FString& Kept, const FString& Old, int32 Number)
{
    const FString Mark = Kept / TEXT("start.json");
    FString Text;
    int32 Last = 0;
    if (FFileHelper::LoadFileToString(Text, *Mark, FFileHelper::EHashOptions::None, FILEREAD_Silent))
    {
        TSharedPtr<FJsonObject> Said;
        if (FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Text), Said) && Said.IsValid()) Said->TryGetNumberField(TEXT("start"), Last);
    }
    if (Last >= Number) return false;
    IPlatformFile& Disk = IPlatformFile::GetPlatformPhysical();
    const TPair<FString, FString> Lives[] = { { Kept / TEXT("state"), TEXT("state") }, { Kept / TEXT("player.json"), TEXT("player.json") }, { Old, TEXT("player-of-1.1.json") } };
    // (A folder of its own each time: one that could not be finished the last time is not written over.)
    FString By = Kept / FString::Printf(TEXT("before %d"), Number);
    for (int32 I = 2; Disk.DirectoryExists(*By); ++I) By = Kept / FString::Printf(TEXT("before %d (%d)"), Number, I);
    bool bAny = false, bAll = true;
    for (const TPair<FString, FString>& Life : Lives)
    {
        if (Life.Key.IsEmpty() || (!Disk.FileExists(*Life.Key) && !Disk.DirectoryExists(*Life.Key))) continue;
        bAny = true;
        bAll &= Disk.CreateDirectoryTree(*By) && Disk.MoveFile(*(By / Life.Value), *Life.Key);
    }
    // (One that would not move: as it is, and tried again at the next start.)
    if (bAll) WriteWhole(Mark, FString::Printf(TEXT("{\"start\":%d}"), Number));
    UE_LOG(LogTemp, Display, TEXT("Kerbside who: %s"), !bAll ? TEXT("could not begin again, tried the next time") : bAny ? *(TEXT("everybody begins again; what was is in ") + By) : TEXT("a first beginning"));
    return bAny && bAll;
}

void UKerbsideWho::StartOverOnce()
{
    // 1: with 1.3.0, for the first walk home and the person one makes (the owner, 1 January 2027). One more, and everybody begins again once more.
    constexpr int32 Beginning = 1;
    static bool bDone = false;
    FString Asked;
    if (bDone || !FPlatformProperties::RequiresCookedData() || FParse::Value(FCommandLine::Get(), TEXT("KerbsideWho="), Asked)) return;
    bDone = true;
    StartOver(FPaths::GetPath(KeptFile()), OldFile(), Beginning);
}

FKerbsidePerson UKerbsideWho::FromFiles(const TArray<FString>& Files, bool& bAsk, bool& bWrite)
{
    bAsk = bWrite = false;
    for (int32 I = 0; I < Files.Num(); ++I)
    {
        FString Text;
        FKerbsidePerson Found;
        if (Files[I].IsEmpty() || !FFileHelper::LoadFileToString(Text, *Files[I], FFileHelper::EHashOptions::None, FILEREAD_Silent)) continue;
        const FKerbsidePerson::EKept Is = FKerbsidePerson::Read(Text, Found);
        if (Is == FKerbsidePerson::EKept::Nothing) { UE_LOG(LogTemp, Warning, TEXT("Kerbside who: %s cannot be read"), *Files[I]); continue; }
        Found.Name = NameFrom(Found.Name);
        // (Somebody of this version without a name never got to the end of it.)
        if (Found.Name.IsEmpty() && Is != FKerbsidePerson::EKept::Newer) continue;
        bWrite = I > 0 || Is == FKerbsidePerson::EKept::Older;
        return Found;
    }
    bAsk = true;
    return FKerbsidePerson();
}

bool UKerbsideWho::Keep(const FString& File, const FKerbsidePerson& Of)
{
    FString There;
    FKerbsidePerson Somebody;
    if (FFileHelper::LoadFileToString(There, *File, FFileHelper::EHashOptions::None, FILEREAD_Silent) && FKerbsidePerson::Read(There, Somebody) == FKerbsidePerson::EKept::Nothing)
        IFileManager::Get().Copy(*(FPaths::GetPath(File) / TEXT("player-damaged.json")), *File);
    if (WriteWhole(File, Of.Written())) return true;
    UE_LOG(LogTemp, Warning, TEXT("Kerbside who: %s could not be written, asked again next time"), *File);
    return false;
}

void UKerbsideWho::Wear(bool bNewBody)
{
    if (!Who.IsValid()) return;
    USkeletalMesh* Body = KerbsideDresser::BodyOf(Person->bMale);
    bOwnBody = Body != nullptr;
    const FString Called = Person->bMale ? TEXT("male_player") : TEXT("female_player");
    if (!Body)
    {
        // (A project the player's own bodies were never brought into: the look that is nearest, or the first of the sex.)
        int32 At = INDEX_NONE;
        for (int32 I = 0; I < Who->Roster.Num() && At == INDEX_NONE; ++I) if (Who->Roster[I].GetAssetName().StartsWith(Person->bMale ? TEXT("male_") : TEXT("female_"))) At = I;
        if (bNewBody && At != INDEX_NONE) Who->WearCharacter(At);
        return;
    }
    USkeletalMeshComponent* Mesh = Who->GetMesh();
    if (bNewBody || Mesh->GetSkeletalMeshAsset() != Body) KerbsideDresser::Undress(Mesh);
    Who->WearBody(Body, FKerbsidePerson::BaseCm(Person->bMale), Person->Height, KerbsideDresser::SoleCm(Person->Shoes), Called);
    // (Close to the body, and clear of wider hips.)
    if (UKerbsideGaitAnim* Gait = Cast<UKerbsideGaitAnim>(Mesh->GetAnimInstance())) Gait->Hang = 2.5f + 4.5f * FMath::Max3(0.f, Person->Of(TEXT("Weight")), Person->Of(TEXT("Curves")));
    KerbsideDresser::Dress(Mesh, *Person, true, Tried_On.Num() ? &Tried_On : nullptr);
}

bool UKerbsideWho::Wears(const ACharacter* Me, const TMap<FName, FString>& Outfit)
{
    if (!bOwnBody || !Who.IsValid() || Me != Who.Get()) return false;
    if (Tried_On.OrderIndependentCompareEqual(Outfit)) return true;
    Tried_On = Outfit;
    Wear(false);
    return true;
}

void UKerbsideWho::ShowOther(USkeletalMeshComponent* Body, const FString& ToldOf)
{
    if (!Body || (Who.IsValid() && Body == Who->GetMesh())) return;
    const int32 At = Others.IndexOfByPredicate([Body](const FOther& O) { return O.Body == Body; });
    if (At != INDEX_NONE && Others[At].Told == ToldOf) return;
    if (At != INDEX_NONE) { Others.RemoveAt(At); KerbsideDresser::Undress(Body); }
    FKerbsidePerson Them;
    if (ToldOf.IsEmpty() || FKerbsidePerson::Read(ToldOf, Them) == FKerbsidePerson::EKept::Nothing) return;
    if (USkeletalMesh* Mesh = KerbsideDresser::BodyOf(Them.bMale))
    {
        AKerbsideWalker::PutOn(Body, Mesh, Them.Height / FKerbsidePerson::BaseCm(Them.bMale));
        KerbsideDresser::Dress(Body, Them, false);
    }
    Others.Add({ Body, NameFrom(Them.Name), ToldOf });
}

void UKerbsideWho::DrawNames(AKerbsideHUD* Hud, UCanvas* Canvas) const
{
    if (!Hud || !Canvas || !Others.Num() || !Who.IsValid()) return;
    const float U = Canvas->ClipY / 900.f;
    const KerbsidePen::FPen P{ Canvas, FVector2D::ZeroVector, U, nullptr };
    for (const FOther& O : Others)
    {
        const USkeletalMeshComponent* Body = O.Body.Get();
        if (!Body || O.Name.IsEmpty() || !Body->GetOwner() || Body->GetOwner()->IsHidden() || Body == Who->GetMesh() || !Body->WasRecentlyRendered(.3f)) continue;
        const FVector Head = Body->GetBoneLocation(TEXT("Head")) + FVector(0.0, 0.0, 34.0);
        const double Far = FVector::Dist(Head, Who->GetActorLocation());
        if (Far > 3000.0) continue;
        const FVector At = Hud->Project(Head, false);
        if (At.Z <= 0.0) continue;
        const float Shown = static_cast<float>(1.0 - FMath::SmoothStep(2200.0, 3000.0, Far)), X = At.X / U, Y = At.Y / U, W = P.Wide(O.Name, 15.f, true);
        P.Round(X - W * .5f - 9.f, Y - 12.f, W + 18.f, 25.f, 8.f, FLinearColor(0.f, 0.f, 0.f, .5f * Shown));
        P.Middle(O.Name, X, Y - 10.f, 15.f, FLinearColor(1.f, 1.f, 1.f, Shown), true);
    }
}

bool UKerbsideWho::Begin(AKerbsideWalker* Me, bool bMayAsk)
{
    Who = Me;
    if (!Me) return false;
    if (bMayAsk) FParse::Value(FCommandLine::Get(), TEXT("KerbsideWhoShots="), ShotsTo);
    bool bAsk = false, bWrite = false;
    StartOverOnce();
    const FKerbsidePerson Kept = FromFiles({ KeptFile(), OldFile() }, bAsk, bWrite);
    if (!bAsk)
    {
        *Person = Kept;
        Wear(true);
        if (bWrite) Keep(KeptFile(), Kept);
        UE_LOG(LogTemp, Display, TEXT("Kerbside who: kept in %s%s"), *KeptFile(), bWrite ? TEXT(", brought over") : TEXT(""));
        return Me->GetMesh()->GetSkeletalMeshAsset() != nullptr;
    }
    if (!bMayAsk) return false;
    *Person = FKerbsidePerson::Start(false);
    Wear(true);
    if (!Me->GetMesh()->GetSkeletalMeshAsset()) return false;
    Open();
    UE_LOG(LogTemp, Display, TEXT("Kerbside who: asked"));
    return true;
}

bool UKerbsideWho::Edit()
{
    if (bAsking || !bOwnBody || !Who.IsValid() || Who->IsHidden() || Who->IsSat() || Who->IsCarried() || Who->IsWaiting()) return false;
    if (const AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld()); Play && (Play->IsAway() || Play->IsHeld())) return false;
    Before = MakeUnique<FKerbsidePerson>(*Person);
    Typed = Person->Name; bEditing = true;
    Open();
    return true;
}

void UKerbsideWho::Open()
{
    bAsking = true; bPlaced = false; Step = EStep::Sex; Part = 0; Near = Turned = 0.f; Holding.Reset(); Places.Reset();
    if (FSlateApplication::IsInitialized()) { Typist = MakeShared<FNameTypist>(this); FSlateApplication::Get().RegisterInputPreProcessor(Typist); }
}

void UKerbsideWho::DropTypist()
{
    if (Typist.IsValid() && FSlateApplication::IsInitialized()) FSlateApplication::Get().UnregisterInputPreProcessor(Typist);
    Typist.Reset();
}

void UKerbsideWho::Close(bool bKeep)
{
    if (!Who.IsValid()) return;
    const FString Now = NameFrom(Typed);
    if (bKeep && (Now.IsEmpty() || Who->IsWaiting())) return;
    if (!bKeep && Before) { *Person = *Before; Wear(true); }
    if (bKeep)
    {
        if (Person->Name != Now) bTold = false;
        Person->Name = Now;
        Keep(KeptFile(), *Person);
    }
    bAsking = bEditing = false; Before.Reset();
    DropTypist();
    if (bPlaced)
    {
        Who->GetMesh()->SetRelativeRotation(FRotator(0.f, BodyYaw, 0.f));
        if (Who->Boom) { Who->Boom->TargetArmLength = View.Arm; Who->Boom->SocketOffset = View.Side; Who->Boom->TargetOffset = View.Up; }
        if (Who->ShoulderCamera) Who->ShoulderCamera->SetFieldOfView(View.Lens);
        if (Lamp.IsValid()) Lamp->DestroyComponent();
        Lamp.Reset();
    }
    if (APlayerController* Player = Cast<APlayerController>(Who->GetController()))
    {
        Player->SetControlRotation(FRotator(-10.f, Who->GetActorRotation().Yaw, 0.f));
        if (AKerbsideHUD* Hud = AKerbsideHUD::Of(Player)) Hud->CaptureMouse();
    }
    UE_LOG(LogTemp, Display, TEXT("Kerbside who: %s"), bKeep ? TEXT("kept") : TEXT("left as it was"));
}

void UKerbsideWho::Go(int32 By)
{
    const int32 Last = static_cast<int32>(EStep::Count) - 1;
    int32 Next = static_cast<int32>(Step) + By;
    // (With no body of the player's own there is nothing to change but these two.)
    if (!bOwnBody && Next > 0 && Next < Last) Next = By > 0 ? Last : 0;
    if (Next > Last) { Close(true); return; }
    if (Next < 0) { if (bEditing) Close(false); return; }
    Step = static_cast<EStep>(Next); Holding.Reset();
    Turned = 0.f;
}

bool UKerbsideWho::KeyDown(const FKeyEvent& Event)
{
    if (!bAsking) return false;
    const FKey Key = Event.GetKey();
    if (Event.IsCommandDown() || Event.IsControlDown() || Event.IsAltDown() || Key.IsModifierKey() || Key.IsMouseButton()) return false;
    if (Key == EKeys::Enter) { if (!Event.IsRepeat()) Go(1); }
    else if (Key == EKeys::Escape) Go(-1);
    else if (Key == EKeys::Left) Turned -= 15.f;
    else if (Key == EKeys::Right) Turned += 15.f;
    else if (Step == EStep::Name) AKerbsidePlay::TypeKey(Typed, Key, Event.GetCharacter(), Event.IsShiftDown() || Typed.IsEmpty() || Typed.EndsWith(TEXT(" ")), NameMost);
    return true;
}

bool UKerbsideWho::MouseDown(const FVector2D& Share)
{
    if (!bAsking || Size.X < 1.0) return false;
    const FVector2D At = Share * Size;
    Was = At; Holding.Reset();
    for (int32 I = Places.Num() - 1; I >= 0; --I)
        if (Places[I].At.IsInside(At))
        {
            const FPlace On = Places[I];
            if (On.bSlides) { Holding = On.Id; Set(On.Id, (At.X - On.At.Min.X) / (On.At.Max.X - On.At.Min.X)); }
            else Pressed(On.Id);
            return true;
        }
    if (!Panel.IsInside(At)) Holding = TEXT("turn");
    return true;
}

void UKerbsideWho::MouseMoved(const FVector2D& Share)
{
    if (!bAsking || Holding.IsEmpty()) return;
    const FVector2D At = Share * Size, By = At - Was;
    Was = At;
    if (Holding == TEXT("turn")) { Turned = FRotator::NormalizeAxis(Turned - static_cast<float>(By.X / FMath::Max(1.0, Size.Y)) * 320.f); return; }
    if (const FPlace* On = Places.FindByPredicate([this](const FPlace& P) { return P.bSlides && P.Id == Holding; })) Set(Holding, (At.X - On->At.Min.X) / (On->At.Max.X - On->At.Min.X));
}

void UKerbsideWho::MouseUp() { Holding.Reset(); }

void UKerbsideWho::Set(const FString& What, float Share)
{
    Share = FMath::Clamp(Share, 0.f, 1.f);
    FKerbsidePerson& P = *Person;
    if (What == TEXT("age")) P.Age = FMath::RoundToFloat(FMath::Lerp(FKerbsidePerson::AgeLeast, FKerbsidePerson::AgeMost, Share));
    else if (What == TEXT("freckles")) P.Freckles = Share;
    else if (What == TEXT("height")) P.Height = FMath::RoundToFloat(FMath::Lerp(FKerbsidePerson::LeastCm(P.bMale), FKerbsidePerson::MostCm(P.bMale), Share));
    // (The middle holds: as the base is, without hunting for it.)
    else P.Shape.Add(FName(*What), FMath::Abs(Share - .5f) < .025f ? 0.f : Share * 2.f - 1.f);
    Wear(false);
}

void UKerbsideWho::Pressed(const FString& What)
{
    if (!bAsking) return;
    FKerbsidePerson& P = *Person;
    FString Kind, Id;
    if (What == TEXT("next")) { Go(1); return; }
    if (What == TEXT("back")) { Go(-1); return; }
    if (!What.Split(TEXT(":"), &Kind, &Id)) return;
    const int32 By = Id == TEXT("<") ? -1 : 1;
    const auto Can = [&P](const FString& Piece) { return KerbsideDresser::Has(P.bMale, Piece); };
    if (Kind == TEXT("part")) { Part = FMath::Clamp(FCString::Atoi(*Id), 0, Parts().Num() - 1); return; }
    if (Kind == TEXT("sex"))
    {
        if (P.bMale == (Id == TEXT("m"))) return;
        P.TurnInto(Id == TEXT("m"));
        Wear(true);
        return;
    }
    if (Kind == TEXT("face"))
    {
        // The nine faces of 1.2.0 to start from: what is on the head, and not the rest of them.
        const TArray<FString> Looks = FKerbsidePerson::Looks();
        static int32 At = -1;
        At = ((At + By) % Looks.Num() + Looks.Num()) % Looks.Num();
        FKerbsidePerson From;
        if (!FKerbsidePerson::FromLook(Looks[At], From)) return;
        for (const FPart& F : Parts()) for (const FSlide& S : F.Slides) { const FName N(S.Id); if (From.Of(N) != 0.f) P.Shape.Add(N, From.Of(N)); else P.Shape.Remove(N); }
    }
    else if (Kind == TEXT("skin")) P.Skin = Id;
    else if (Kind == TEXT("eyes")) P.Eyes = Id;
    else if (Kind == TEXT("hairink")) P.HairColour = Id;
    else if (Kind == TEXT("beardink")) P.BeardColour = Id;
    else if (Kind == TEXT("topink")) P.TopColour = Id;
    else if (Kind == TEXT("bottomink")) P.BottomColour = Id;
    else if (Kind == TEXT("shoesink")) P.ShoesColour = Id;
    else if (Kind == TEXT("hair")) P.Hair = Further(Hairs, P.Hair, By, Can);
    else if (Kind == TEXT("beard")) P.Beard = Further(BeardNames, P.Beard, By, Can);
    else if (Kind == TEXT("brows")) P.Brows = Further(BrowNames, P.Brows, By, Can);
    else if (Kind == TEXT("top")) { P.Top = Further(Tops, P.Top, By, Can); Tried_On.Remove(TEXT("top")); }
    else if (Kind == TEXT("bottom")) { P.Bottom = Further(Bottoms, P.Bottom, By, Can); Tried_On.Remove(TEXT("bottom")); }
    else if (Kind == TEXT("shoes")) { P.Shoes = Further(ShoeNames, P.Shoes, By, Can); Tried_On.Remove(TEXT("shoes")); }
    else if (Kind == TEXT("on")) { if (Id == TEXT("glasses")) P.bGlasses = !P.bGlasses; else P.bHat = !P.bHat; }
    Wear(false);
}

/** Before you: all of you for the build and the clothes, half for the skin, the face for what is on it. You stand left of the panel. */
float UKerbsideWho::FreeYaw(const FVector2D& At, float Yaw, float Arm, float Across, TConstArrayView<FVector> Trees, TFunctionRef<bool(float)> Walled)
{
    float Best = Yaw, Least = MAX_flt, AsYouStand = 0.f;
    for (int32 K = 0; K < 16; ++K)
    {
        // (As you stand, then further and further round to either side.)
        const float Way = Yaw + ((K + 1) / 2) * 22.5f * (K % 2 ? 1.f : -1.f);
        const FVector2D Ahead(FMath::Cos(FMath::DegreesToRadians(Way)), FMath::Sin(FMath::DegreesToRadians(Way)));
        const FVector2D Eye = At + Ahead * Arm + FVector2D(Ahead.Y, -Ahead.X) * Across;
        float Cost = Walled(Way) ? 1.f : 0.f;
        for (const FVector& T : Trees)
        {
            const FVector2D Tree(T.X, T.Y);
            // (By how much, not whether: under a tree its leaves are round you whichever way you stand, and behind you they do no harm.)
            const double Off = FMath::Sqrt(FMath::PointDistToSegmentSquared(FVector(Tree, 0.0), FVector(At, 0.0), FVector(Eye, 0.0)));
            Cost += 2.f * static_cast<float>(FMath::Max(0.0, 1.0 - Off / FMath::Max(T.Z, 1.0)));
        }
        if (K == 0) AsYouStand = Cost;
        if (Cost < Least - .01f) { Least = Cost; Best = Way; }
        if (Least <= 0.f) break;
    }
    return FRotator::NormalizeAxis(AsYouStand - Least > .25f ? Best : Yaw);
}

/** Before anything is touched: the squares come in one after another, and a tree may stand between you and the camera only then. */
void UKerbsideWho::FindView(float Dt)
{
    if (!bFinding) return;
    bFinding = Step == EStep::Sex && Turned == 0.f && Holding.IsEmpty();
    if ((ViewNext -= Dt) > 0.f) return;
    ViewNext = .3f;
    const FVector At = Who->GetActorLocation();
    const float Arm = static_cast<float>(Person->Height) * 2.05f, Across = Arm * FMath::Tan(FMath::DegreesToRadians(28.f)) * .34f;
    TArray<FVector> Trees;
    for (TActorIterator<AKerbsideGrove> Grove(GetWorld()); Grove; ++Grove)
        for (const UInstancedStaticMeshComponent* Shape : Grove->Shapes)
        {
            if (!Shape || !Shape->GetStaticMesh()) continue;
            const FBoxSphereBounds Bulk = Shape->GetStaticMesh()->GetBounds();
            for (const int32 I : Shape->GetInstancesOverlappingSphere(At, Arm + 300.f, true))
                if (FTransform Tree; Shape->GetInstanceTransform(I, Tree, true))
                    Trees.Add(FVector(Tree.GetLocation().X, Tree.GetLocation().Y, FMath::Max(Bulk.BoxExtent.X, Bulk.BoxExtent.Y) * Tree.GetMaximumAxisScale() * .85 + 25.0));
        }
    FCollisionQueryParams Params(SCENE_QUERY_STAT(KerbsideWhoView), false, Who.Get());
    const auto Walled = [&](float To)
    {
        const FRotator Turn(0.f, To, 0.f);
        const FVector Eye = At + Turn.Vector() * Arm * .8 - FRotationMatrix(Turn).GetUnitAxis(EAxis::Y) * Across;
        FHitResult Hit;
        return GetWorld()->LineTraceSingleByChannel(Hit, At + FVector(0, 0, 40), Eye + FVector(0, 0, 40), ECC_Visibility, Params);
    };
    const float Stands = Who->GetActorRotation().Yaw + Aside, Free = FreeYaw(FVector2D(At), Stands, Arm, Across, Trees, Walled);
    if (FMath::Abs(FRotator::NormalizeAxis(Free - Stands)) < 1.f) return;
    // (The camera and the body, not the walker: that one keeps a heading of its own, and turns back to it every frame.)
    Aside = FRotator::NormalizeAxis(Free - Who->GetActorRotation().Yaw);
    UE_LOG(LogTemp, Display, TEXT("Kerbside who: turned %.0f degrees for a free view, %d trees near"), FRotator::NormalizeAxis(Free - Stands), Trees.Num());
}

void UKerbsideWho::Look(float Dt)
{
    APlayerController* Player = Cast<APlayerController>(Who->GetController());
    USpringArmComponent* Boom = Who->Boom;
    UCameraComponent* Eye = Who->ShoulderCamera;
    USkeletalMeshComponent* Mesh = Who->GetMesh();
    if (!Player || !Boom || !Eye) return;
    const float To = Step == EStep::Face || Step == EStep::Hair ? 1.f : Step == EStep::Skin ? .8f : 0.f;
    if (!bPlaced)
    {
        bPlaced = bFinding = true; ViewNext = Aside = 0.f; Near = To; BodyYaw = Mesh->GetRelativeRotation().Yaw;
        View.Arm = Boom->TargetArmLength; View.Side = Boom->SocketOffset; View.Up = Boom->TargetOffset; View.Lens = Eye->FieldOfView;
        if (Who->IsFirstPerson()) Who->ToggleView();
        if (AKerbsideHUD* Hud = AKerbsideHUD::Of(Player)) Hud->FreeMouse(false);
        // (At night too a colour can be seen for what it is.)
        UPointLightComponent* Made = NewObject<UPointLightComponent>(Who.Get());
        Made->SetupAttachment(Eye); Made->SetRelativeLocation(FVector(10.0, -70.0, 55.0));
        Made->SetIntensityUnits(ELightUnits::Candelas); Made->SetIntensity(14.f); Made->SetAttenuationRadius(1400.f); Made->SetSourceRadius(22.f); Made->SetLightColor(FLinearColor(1.f, .95f, .88f)); Made->SetCastShadows(false); Made->SetSpecularScale(.3f);
        Made->RegisterComponent();
        Lamp = Made;
    }
    FindView(Dt);
    Near = FMath::FInterpTo(Near, To, Dt, 4.f);
    const float S = FMath::SmoothStep(0.f, 1.f, Near), Lens = FMath::Lerp(56.f, 30.f, S), Arm = FMath::Lerp(static_cast<float>(Person->Height) * 2.05f, 205.f, S);
    const double Feet = Who->GetActorLocation().Z - Who->GetCapsuleComponent()->GetScaledCapsuleHalfHeight(), Tall = Person->Height;
    const double Focus = Feet + FMath::Lerp(Tall * .5, Tall * .925, static_cast<double>(S));
    const double Across = Arm * FMath::Tan(FMath::DegreesToRadians(Lens * .5)) * (bBare ? 0.0 : .34);
    Eye->SetFieldOfView(Lens);
    // (As bright on you from far as from near: the sun may well stand behind you.)
    if (Lamp.IsValid()) Lamp->SetIntensity(5.5f * FMath::Square(Arm / 100.f));
    Boom->TargetArmLength = Arm; // (Its height here too: the arm's other offset is the walker's own, set again every frame.)
    Boom->SocketOffset = FVector(0.0, Across, Focus - Boom->GetComponentLocation().Z);
    Player->SetControlRotation(FRotator(-1.5f, Who->GetActorRotation().Yaw + Aside + 180.f, 0.f));
    Mesh->SetRelativeRotation(FRotator(0.f, BodyYaw + Aside + Turned, 0.f));
}

void UKerbsideWho::Tick(float Dt)
{
    Super::Tick(Dt);
    if (!ShotsTo.IsEmpty()) Try(Dt);
    if (!Who.IsValid()) { if (bAsking) { bAsking = false; DropTypist(); } return; }
    Others.RemoveAll([](const FOther& O) { return !O.Body.IsValid(); });
    if (bOwnBody && (NextBlink -= Dt) < .2f)
    {
        // Shut and open again in a fifth of a second, every few seconds.
        KerbsideDresser::Blink(Who->GetMesh(), NextBlink <= 0.f ? 0.f : 1.f - FMath::Abs(NextBlink / .1f - 1.f));
        if (NextBlink <= 0.f) NextBlink = FMath::FRandRange(2.4f, 6.5f);
    }
    if (bAsking) { Look(Dt); return; }
    if (bTold || Person->Name.IsEmpty() || (Told += Dt) < 1.f) return;
    Told = 0.f;
    const TActorIterator<AKerbsideLiveCity> City(GetWorld());
    if (!City || !City->bConnected) return;
    const TWeakObjectPtr<UKerbsideWho> Me(this);
    City->Ask(FString::Printf(TEXT("{\"op\":\"who\",\"name\":%s}"), *KerbsideJson::Quoted(Person->Name)), [Me](const TSharedPtr<FJsonObject>& Said)
    {
        bool bOk = false;
        if (Me.IsValid() && Said.IsValid() && Said->TryGetBoolField(TEXT("ok"), bOk) && bOk) Me->bTold = true;
    });
}

void UKerbsideWho::Try(float Dt)
{
    if (!Who.IsValid() || (Tried == 0 && Who->IsWaiting())) return;
    // (Seconds from when the street is in: for its pieces and the light to settle, then one picture after another.)
    Trying += FMath::Min(Dt, .2f);
    if (Trying < (Tried == 0 ? 14.f : 2.6f)) return;
    Trying = 0.f;
    const auto Shot = [this](const FString& Called) { FScreenshotRequest::RequestScreenshot(FPaths::Combine(ShotsTo, Called + TEXT(".png")), true, false); };
    TArray<FString> People;
    IFileManager::Get().FindFiles(People, *FPaths::Combine(ShotsTo, TEXT("people/*.json")), true, false);
    People.Sort();
    const int32 Now = Tried++, Steps = static_cast<int32>(EStep::Count);
    if (!bAsking && Now == 0) { Tried = 1000; Shot(TEXT("who_again")); return; }
    if (Now < Steps * 2)
    {
        // A picture of a step, then on to the next.
        if (Now % 2 == 0) { if (Step == EStep::Name) Typed = TEXT("Robin"); Shot(FString::Printf(TEXT("step_%d"), Now / 2 + 1)); return; }
        if (Step == EStep::Name) return;
        Go(1);
        return;
    }
    // Each person: put on, the face, the whole of them.
    const int32 N = (Now - Steps * 2) / 4, Of = (Now - Steps * 2) % 4;
    if (Tried < 1000 && N < People.Num())
    {
        FString Text;
        const FString Called = FPaths::GetBaseFilename(People[N]);
        if (Of == 0) { bBare = true; if (FFileHelper::LoadFileToString(Text, *FPaths::Combine(ShotsTo, TEXT("people"), People[N]))) FKerbsidePerson::Read(Text, *Person); Step = EStep::Face; Turned = -18.f; Wear(true); }
        else if (Of == 1) Shot(Called + TEXT("_face"));
        else if (Of == 2) { Step = EStep::Build; Turned = -25.f; }
        else Shot(Called + TEXT("_body"));
        return;
    }
    if (bAsking) { bBare = false; Typed = TEXT("Robin"); Close(true); Tried = 999; return; }
    if (Tried == 1000) { Shot(TEXT("who_begun")); return; }
    FPlatformMisc::RequestExit(false);
}

void UKerbsideWho::DrawOn(AKerbsideHUD* Hud, UCanvas* Canvas)
{
    if (!bAsking || !Who.IsValid() || !Hud || !Canvas || bBare) return;
    using namespace KerbsidePen;
    AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    const float U = Canvas->ClipY / 900.f, L = 26.f, W = Wide - 2.f * L;
    const FPen P{ Canvas, FVector2D(FMath::RoundToDouble(FMath::Min(Canvas->ClipX * .58, Canvas->ClipX - (Wide + 30.0) * U)), FMath::RoundToDouble((Canvas->ClipY - High * U) * .5)), U,
        [Play](const FString& Picture, int32 Pixels) { return Play ? Play->Picture(Picture, Pixels) : nullptr; } };
    const FLinearColor White(1.f, 1.f, 1.f, 1.f), Soft(1.f, 1.f, 1.f, .62f), Field(1.f, 1.f, 1.f, .12f), Blue = Hex(0x2f7cf6);
    const FKerbsidePerson& Me = *Person;
    Size = FVector2D(Canvas->ClipX, Canvas->ClipY);
    Panel = P.Area(0.f, 0.f, Wide, High);
    Places.Reset();
    P.Round(0.f, 0.f, Wide, High, 20.f, FLinearColor(.015f, .017f, .022f, .86f));
    const int32 Nth = static_cast<int32>(Step), Last = static_cast<int32>(EStep::Count) - 1;
    P.Say(Titles[Nth], L, 22.f, 27.f, White, true);
    P.Right(FString::Printf(TEXT("%d of %d"), Nth + 1, Last + 1), Wide - L, 31.f, 15.f, Soft);
    float Y = 76.f;
    const auto Put = [&](const FBox2D& At, const FString& Id, bool bSlides = false) { Places.Add({ At, Id, bSlides }); if (!bSlides) Hud->AddButton(At, TEXT("who"), Id); };
    const auto Key = [&](const FString& Word, float X, float Top, float Wd, float Hi, const FString& Id, bool bOn, const FLinearColor& Tint, float Text = 17.f)
    {
        const FBox2D At = P.Area(X, Top, Wd, Hi);
        P.Round(X, Top, Wd, Hi, 11.f, bOn ? (Hud->Over(At) ? FMath::Lerp(Tint, White, .18f) : Tint) : FLinearColor(1.f, 1.f, 1.f, .06f));
        P.Middle(Word, X + Wd * .5f, Top + Hi * .5f - Text * .64f, Text, bOn ? White : Soft, true);
        if (bOn) Put(At, Id);
    };
    const auto Slide = [&](const FString& Word, const FString& Id, float Share, const FString& Value = FString(), bool bMiddle = true)
    {
        P.Say(Word, L, Y, 15.f, Soft);
        if (!Value.IsEmpty()) P.Right(Value, Wide - L, Y, 15.f, White, true);
        const float Top = Y + 31.f, At = L + W * FMath::Clamp(Share, 0.f, 1.f), From = bMiddle ? L + W * .5f : L;
        P.Round(L, Top, W, 5.f, 2.5f, Field);
        if (FMath::Abs(At - From) > 1.f) P.Box(FMath::Min(At, From), Top, FMath::Abs(At - From), 5.f, Blue);
        if (bMiddle) P.Box(L + W * .5f - 1.f, Top - 4.f, 2.f, 13.f, FLinearColor(1.f, 1.f, 1.f, .3f));
        P.Disc(At, Top + 2.5f, Holding == Id ? 11.f : 9.f, White);
        Put(P.Area(L, Top - 15.f, W, 34.f), Id, true);
        Y += 56.f;
    };
    const auto Inks = [&](const TArray<FString>& Of, const FString& Kind, const FString& Now)
    {
        const float Each = W / Of.Num();
        for (int32 I = 0; I < Of.Num(); ++I)
        {
            const float X = L + Each * (I + .5f), R = FMath::Min(16.f, Each * .42f);
            const FBox2D At = P.Area(X - Each * .5f, Y, Each, 38.f);
            if (Of[I] == Now) P.Disc(X, Y + 19.f, R + 3.5f, White); else if (Hud->Over(At)) P.Disc(X, Y + 19.f, R + 2.5f, Soft);
            P.Disc(X, Y + 19.f, R, FKerbsidePerson::Colour(Of[I], FLinearColor::Gray));
            Put(At, Kind + TEXT(":") + Of[I]);
        }
        Y += 48.f;
    };
    const auto Choose = [&](const FString& Word, const FString& Kind, const FString& Now)
    {
        P.Say(Word, L, Y, 15.f, Soft);
        Key(TEXT("<"), L, Y + 23.f, 48.f, 40.f, Kind + TEXT(":<"), true, Field, 19.f);
        P.Middle(Now, Wide * .5f, Y + 32.f, 18.f, White, true);
        Key(TEXT(">"), Wide - L - 48.f, Y + 23.f, 48.f, 40.f, Kind + TEXT(":>"), true, Field, 19.f);
        Y += 76.f;
    };
    const auto Of = [&](const TCHAR* Id) { return Me.Of(FName(Id)) * .5f + .5f; };
    switch (Step)
    {
    case EStep::Sex:
        Key(TEXT("Woman"), L, Y + 8.f, (W - 12.f) * .5f, 86.f, TEXT("sex:f"), true, Me.bMale ? Field : Blue, 21.f);
        Key(TEXT("Man"), L + (W + 12.f) * .5f, Y + 8.f, (W - 12.f) * .5f, 86.f, TEXT("sex:m"), true, Me.bMale ? Blue : Field, 21.f);
        P.Say(TEXT("Drag to turn."), L, Y + 120.f, 15.f, Soft);
        if (!bEditing && bOwnBody) P.Say(TEXT("You can change all of it later, on your phone."), L, Y + 144.f, 15.f, Soft);
        break;
    case EStep::Skin:
        P.Say(TEXT("Skin"), L, Y, 15.f, Soft); Y += 24.f;
        Inks(Skins, TEXT("skin"), Me.Skin); Y += 10.f;
        Slide(TEXT("Age"), TEXT("age"), (Me.Age - FKerbsidePerson::AgeLeast) / (FKerbsidePerson::AgeMost - FKerbsidePerson::AgeLeast), FString::FromInt(FMath::RoundToInt32(Me.Age)), false);
        Slide(TEXT("Freckles"), TEXT("freckles"), Me.Freckles, FString(), false);
        break;
    case EStep::Face:
    {
        const TArray<FPart>& All = Parts();
        for (int32 I = 0; I < All.Num(); ++I)
            Key(All[I].Word, L + (I % 4) * (W + 8.f) / 4.f, Y + (I / 4) * 44.f, (W - 24.f) / 4.f, 36.f, FString::Printf(TEXT("part:%d"), I), true, I == Part ? Blue : Field, 15.f);
        Y += 102.f;
        if (Part == 0) Choose(TEXT("Start from"), TEXT("face"), TEXT("Another face"));
        if (Part == 1) { P.Say(TEXT("Color"), L, Y, 15.f, Soft); Y += 22.f; Inks(EyeInks, TEXT("eyes"), Me.Eyes); Y += 4.f; }
        if (Part == 2) Choose(TEXT("Hair"), TEXT("brows"), WordOf(BrowNames, Me.Brows));
        for (const FSlide& S : All[Part].Slides) Slide(S.Word, S.Id, Of(S.Id));
        break;
    }
    case EStep::Hair:
        Choose(TEXT("Hair"), TEXT("hair"), WordOf(Hairs, Me.Hair));
        Inks(HairInks, TEXT("hairink"), Me.HairColour); Y += 14.f;
        if (!Me.bMale) break;
        Choose(TEXT("Beard"), TEXT("beard"), WordOf(BeardNames, Me.Beard));
        Inks(HairInks, TEXT("beardink"), Me.BeardColour.IsEmpty() ? Me.HairColour : Me.BeardColour);
        break;
    case EStep::Build:
    {
        const int32 Inches = FMath::RoundToInt32(Me.Height / 2.54f);
        Slide(TEXT("Height"), TEXT("height"), (Me.Height - FKerbsidePerson::LeastCm(Me.bMale)) / (FKerbsidePerson::MostCm(Me.bMale) - FKerbsidePerson::LeastCm(Me.bMale)), FString::Printf(TEXT("%d'%d\"   %d cm"), Inches / 12, Inches % 12, FMath::RoundToInt32(Me.Height)), false);
        Slide(TEXT("Weight"), TEXT("Weight"), Of(TEXT("Weight"))); Slide(TEXT("Muscle"), TEXT("Muscle"), Of(TEXT("Muscle"))); Slide(TEXT("Curves"), TEXT("Curves"), Of(TEXT("Curves")));
        break;
    }
    case EStep::Clothes:
    {
        const bool bDress = Me.Top.EndsWith(TEXT("Dress"));
        Choose(TEXT("Top"), TEXT("top"), WordOf(Tops, Me.Top)); Y -= 6.f; Inks(ClothInks, TEXT("topink"), Me.TopColour);
        if (!bDress) { Choose(TEXT("Below"), TEXT("bottom"), WordOf(Bottoms, Me.Bottom)); Y -= 6.f; Inks(ClothInks, TEXT("bottomink"), Me.BottomColour); }
        Choose(TEXT("Shoes"), TEXT("shoes"), WordOf(ShoeNames, Me.Shoes)); Y -= 6.f; Inks(ClothInks, TEXT("shoesink"), Me.ShoesColour);
        Key(TEXT("Glasses"), L, Y + 6.f, (W - 12.f) * .5f, 40.f, TEXT("on:glasses"), true, Me.bGlasses ? Blue : Field, 16.f);
        Key(TEXT("Hat"), L + (W + 12.f) * .5f, Y + 6.f, (W - 12.f) * .5f, 40.f, TEXT("on:hat"), true, Me.bHat ? Blue : Field, 16.f);
        break;
    }
    default:
        // The name, its end blinking.
        P.Round(L, Y + 8.f, W, 50.f, 12.f, Field);
        if (Typed.IsEmpty()) P.Say(TEXT("Type your name"), 44.f, Y + 21.f, 20.f, FLinearColor(1.f, 1.f, 1.f, .4f)); else P.Say(Typed, 42.f, Y + 21.f, 20.f, White, true);
        if (FMath::Fmod(GetWorld()->GetRealTimeSeconds(), 1.0) < .55) P.Box(43.f + (Typed.IsEmpty() ? -4.f : P.Wide(Typed, 20.f, true)), Y + 19.f, 2.f, 28.f, White);
    }
    const bool bLast = Step == EStep::Name, bReady = !bLast || (!NameFrom(Typed).IsEmpty() && !Who->IsWaiting());
    if (Nth > 0 || bEditing) Key(Nth > 0 ? TEXT("Back") : TEXT("Leave it"), L, High - 70.f, 118.f, 48.f, TEXT("back"), true, Field, 18.f);
    Key(!bLast ? TEXT("Next") : Who->IsWaiting() ? TEXT("The street is coming in") : bEditing ? TEXT("Done") : TEXT("Begin"), L + 130.f, High - 70.f, W - 130.f, 48.f, TEXT("next"), bReady, Blue, 18.f);
}
