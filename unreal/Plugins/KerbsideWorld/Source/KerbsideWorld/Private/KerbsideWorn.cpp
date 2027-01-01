#include "KerbsideWorn.h"

#include "Components/SkeletalMeshComponent.h"
#include "Engine/SkeletalMesh.h"
#include "GameFramework/Character.h"
#include "KerbsideGaitAnim.h"
#include "KerbsideWho.h"
#include "Misc/PackageName.h"

namespace
{
    FString PathOf(const FString& Person, const FString& Piece)
    {
        return FString::Printf(TEXT("/Game/KerbsideRuntime/Garments/On/%s/%s__%s"), *Person, *Person, *Piece);
    }
    USkeletalMesh* MeshOf(const FString& Person, const FString& Piece)
    {
        const FString Path = PathOf(Person, Piece);
        return FPackageName::DoesPackageExist(Path) ? LoadObject<USkeletalMesh>(nullptr, *(Path + TEXT(".") + FPackageName::GetShortName(Path))) : nullptr;
    }
    /** The one mesh changed for the other of the same person, still walking as they were. */
    void Change(USkeletalMeshComponent* Body, USkeletalMesh* To)
    {
        const UKerbsideGaitAnim* Before = Cast<UKerbsideGaitAnim>(Body->GetAnimInstance());
        const FKerbsideGaitClips Clips = Before ? Before->Clips : FKerbsideGaitClips();
        Body->SetSkeletalMesh(To, false);
        if (UKerbsideGaitAnim* Gait = Cast<UKerbsideGaitAnim>(Body->GetAnimInstance()); Gait && Before && !Gait->Clips.IsValid()) Gait->Clips = Clips;
    }
}

bool FKerbsideWorn::IsOwn(const TMap<FName, FString>& Outfit)
{
    for (const TPair<FName, FString>& P : Outfit) if (!P.Value.StartsWith(TEXT("own_"))) return false;
    return true;
}

FString FKerbsideWorn::PersonOf(const FString& MeshPath)
{
    FString Rest, Person;
    return MeshPath.Split(TEXT("/People/"), nullptr, &Rest) && Rest.Split(TEXT("/"), &Person, nullptr) ? Person : FString();
}

TArray<FString> FKerbsideWorn::Pieces(const TMap<FName, FString>& Outfit, TFunctionRef<bool(const FString&)> bHas)
{
    TArray<FString> Out;
    for (const TPair<FName, FString>& P : Outfit)
    {
        if (bHas(P.Value)) { Out.Add(P.Value); continue; }
        // (Came in a dress: it is their top, and covers them while it is on.)
        const FString* Top = Outfit.Find(TEXT("top"));
        if (P.Value == TEXT("own_bottom") && !(Top && *Top == TEXT("own_top"))) Out.Add(TEXT("plain_shorts"));
    }
    return Out;
}

void FKerbsideWorn::Undo()
{
    for (USkeletalMeshComponent* Part : On) if (IsValid(Part)) Part->DestroyComponent();
    On.Reset();
    ACharacter* Me = Who.Get();
    if (Me && Was && Me->GetMesh())
        Change(Me->GetMesh(), Was);
    Was = nullptr;
}

void FKerbsideWorn::Dress(ACharacter* Me, const TMap<FName, FString>& Outfit)
{
    USkeletalMeshComponent* Body = Me ? Me->GetMesh() : nullptr;
    if (!Body) return;
    // (The player's own body wears the shops' things as pieces of its own, KerbsidePerson.h.)
    if (UKerbsideWho* Self = UKerbsideWho::In(Me->GetWorld()); Self && Self->Wears(Me, Outfit)) return;
    // (Another character taken: theirs is a mesh of its own, and what was on the last one is not on them.)
    const bool bSame = Who.Get() == Me && (!Was || FKerbsideWorn::PersonOf(Was->GetPathName()).IsEmpty() || Body->GetSkeletalMeshAsset() == MeshOf(PersonOf(Was->GetPathName()), TEXT("body")));
    if (!bSame)
    {
        for (USkeletalMeshComponent* Part : On) if (IsValid(Part)) Part->DestroyComponent();
        On.Reset(); Was = nullptr; Now.Reset(); Who = Me;
    }
    if (Now.OrderIndependentCompareEqual(Outfit)) return;
    Now = Outfit;
    if (IsOwn(Outfit)) { Undo(); return; }
    USkeletalMesh* Whole = Was ? Was.Get() : Body->GetSkeletalMeshAsset();
    const FString Person = Whole ? PersonOf(Whole->GetPathName()) : FString();
    USkeletalMesh* Under = Person.IsEmpty() ? nullptr : MeshOf(Person, TEXT("body"));
    if (!Under)
    {
        UE_LOG(LogTemp, Warning, TEXT("Kerbside clothes: nothing cut to %s"), Whole ? *Whole->GetPathName() : TEXT("nobody"));
        return;
    }
    if (!Was) { Was = Whole; Change(Body, Under); }
    for (USkeletalMeshComponent* Part : On) if (IsValid(Part)) Part->DestroyComponent();
    On.Reset();
    for (const FString& Piece : Pieces(Outfit, [&Person](const FString& P) { return FPackageName::DoesPackageExist(PathOf(Person, P)); }))
    {
        USkeletalMesh* Cloth = MeshOf(Person, Piece);
        if (!Cloth) continue;
        USkeletalMeshComponent* Part = NewObject<USkeletalMeshComponent>(Me);
        Part->SetupAttachment(Body);
        Part->SetCollisionEnabled(ECollisionEnabled::NoCollision);
        Part->SetSkeletalMesh(Cloth);
        Part->SetLeaderPoseComponent(Body, true);
        Part->bUseAttachParentBound = true;
        Part->SetOwnerNoSee(Body->bOwnerNoSee);
        Part->RegisterComponent();
        On.Add(Part);
    }
    UE_LOG(LogTemp, Display, TEXT("Kerbside clothes: %s in %d pieces"), *Person, On.Num());
}
