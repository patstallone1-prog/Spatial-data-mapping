#include "KerbsideCarMarks.h"

#include "KerbsideJson.h"
#include "KerbsideLiveCity.h"
#include "Components/StaticMeshComponent.h"
#include "Camera/PlayerCameraManager.h"
#include "Engine/AssetManager.h"
#include "Engine/StaticMesh.h"
#include "Engine/StreamableManager.h"
#include "Engine/Texture2D.h"
#include "Engine/World.h"
#include "GameFramework/PlayerController.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Misc/Base64.h"
#include "Misc/PackageName.h"
#include "TextureResource.h"

using namespace KerbsideJson;

namespace
{
    //: Of two car bodies: how much comes back of a blow (crumpling takes nearly all of it), and how they drag on each other.
    constexpr double Gives = .12, Drags = .35;
    //: A line nobody has looked at for so long is another car's to have (s), and how long to wait before asking for it again.
    constexpr double Idle = 2.0, AskAgain = 3.0;
    const TCHAR* SmokePath = TEXT("/Game/KerbsideRuntime/Live/Materials/M_KerbsideCarSmoke.M_KerbsideCarSmoke");
}

UKerbsideCarMarks* UKerbsideCarMarks::In(const UWorld* World) { return World ? World->GetSubsystem<UKerbsideCarMarks>() : nullptr; }

bool UKerbsideCarMarks::Blow(FKerbsideBody2D& A, FKerbsideBody2D& B, const FVector2D& Where, const FVector2D& Into, double& OutClosing)
{
    const auto Cross = [](const FVector2D& P, const FVector2D& Q) { return P.X * Q.Y - P.Y * Q.X; };
    const auto At = [](const FKerbsideBody2D& Q, const FVector2D& R) { return Q.Velocity + FVector2D(-R.Y, R.X) * Q.Spin; };
    const auto Inertia = [](const FKerbsideBody2D& Q) { return Q.Kg * (FMath::Square(Q.HalfLong * 2.0) + FMath::Square(Q.HalfWide * 2.0)) / 12.0; };
    const FVector2D RA = Where - A.At, RB = Where - B.At, Along(-Into.Y, Into.X), Together = At(A, RA) - (B.bFixed ? FVector2D::ZeroVector : At(B, RB));
    OutClosing = -FVector2D::DotProduct(Together, Into);
    if (OutClosing <= 0.0) return false;
    const auto Lets = [&](const FVector2D& W)
    {
        return 1.0 / A.Kg + FMath::Square(Cross(RA, W)) / Inertia(A) + (B.bFixed ? 0.0 : 1.0 / B.Kg + FMath::Square(Cross(RB, W)) / Inertia(B));
    };
    const double Push = (1.0 + Gives) * OutClosing / Lets(Into), Slide = FVector2D::DotProduct(Together, Along);
    // (Along the face: what stops them sliding on each other, if their friction can.)
    const double Drag = FMath::Clamp(-Slide / Lets(Along), -Drags * Push, Drags * Push);
    const FVector2D J = Into * Push + Along * Drag;
    A.Velocity += J / A.Kg; A.Spin += Cross(RA, J) / Inertia(A);
    if (!B.bFixed) { B.Velocity -= J / B.Kg; B.Spin -= Cross(RB, J) / Inertia(B); }
    return true;
}

bool UKerbsideCarMarks::ReadRow(const FString& Text, TArray<FFloat16>& Out)
{
    TArray<uint8> Bytes;
    if (!FBase64::Decode(Text, Bytes) || Bytes.Num() != Wide * High * 4 * static_cast<int32>(sizeof(FFloat16))) return false;
    Out.SetNumUninitialized(Wide * High * 4);
    FMemory::Memcpy(Out.GetData(), Bytes.GetData(), Bytes.Num());
    return true;
}

UKerbsideCarMarks::FLine* UKerbsideCarMarks::LineOf(const FString& Id, bool bMake, int32& OutRow)
{
    const double Now = GetWorld()->GetRealTimeSeconds();
    OutRow = Lines.IndexOfByPredicate([&Id](const FLine& L) { return L.Id == Id; });
    if (OutRow == INDEX_NONE && bMake)
    {
        if (Lines.Num() < Rows) OutRow = Lines.AddDefaulted();
        // (The one longest out of sight gives its line up; while all are in sight one more is drawn as new.)
        else for (int32 I = 0; I < Lines.Num(); ++I) if (Now - Lines[I].Used > Idle && (OutRow == INDEX_NONE || Lines[I].Used < Lines[OutRow].Used)) OutRow = I;
        if (OutRow != INDEX_NONE) { Lines[OutRow] = FLine(); Lines[OutRow].Id = Id; }
    }
    if (OutRow == INDEX_NONE) return nullptr;
    Lines[OutRow].Used = Now;
    return &Lines[OutRow];
}

bool UKerbsideCarMarks::MakeTable()
{
    if (!Table)
    {
        Table = UTexture2D::CreateTransient(Wide, High * Rows, PF_FloatRGBA, TEXT("KerbsideCarMarks"));
        if (!Table) return false;
        Table->SRGB = false; Table->Filter = TF_Bilinear; Table->AddressX = Table->AddressY = TA_Clamp; Table->NeverStream = true; Table->CompressionSettings = TC_HDR;
        if (FTexturePlatformData* Data = Table->GetPlatformData(); Data && Data->Mips.Num())
        {
            FByteBulkData& Bulk = Data->Mips[0].BulkData;
            FMemory::Memzero(Bulk.Lock(LOCK_READ_WRITE), Bulk.GetBulkDataSize());
            Bulk.Unlock();
        }
        Table->UpdateResource();
    }
    return true;
}

void UKerbsideCarMarks::Put(int32 Row, const TArray<FFloat16>& Halves)
{
    if (!MakeTable()) return;
    const int32 Size = Halves.Num() * sizeof(FFloat16);
    uint8* Copy = static_cast<uint8*>(FMemory::Malloc(Size));
    FMemory::Memcpy(Copy, Halves.GetData(), Size);
    FUpdateTextureRegion2D* Where = new FUpdateTextureRegion2D(0, Row * High, 0, 0, Wide, High);
    Table->UpdateTextureRegions(0, 1, Where, Wide * 4 * sizeof(FFloat16), 4 * sizeof(FFloat16), Copy,
        [](uint8* Data, const FUpdateTextureRegion2D* Region) { FMemory::Free(Data); delete Region; });
}

void UKerbsideCarMarks::Take(const FString& Id, int32 Dmg, const FString& Row)
{
    TArray<FFloat16> Halves;
    int32 At = INDEX_NONE;
    if (Dmg <= 0 || !ReadRow(Row, Halves)) return;
    if (FLine* L = LineOf(Id, true, At)) { Put(At, Halves); L->Has = Dmg; }
}

FString UKerbsideCarMarks::TwinPath(const UMaterialInterface* Material)
{
    return Material->GetPackage()->GetName() + TEXT("_Hurt.") + Material->GetName() + TEXT("_Hurt");
}

UMaterialInterface* UKerbsideCarMarks::TwinOf(UMaterialInterface* Material)
{
    if (!Material) return nullptr;
    if (const TObjectPtr<UMaterialInterface>* Had = Twins.Find(Material)) return Had->Get();
    UMaterialInterface* Twin = nullptr;
    if (UMaterialInterface* Made = LoadObject<UMaterialInterface>(nullptr, *TwinPath(Material), nullptr, LOAD_NoWarn | LOAD_Quiet); Made && MakeTable())
    {
        UMaterialInstanceDynamic* One = UMaterialInstanceDynamic::Create(Made, this);
        One->SetTextureParameterValue(TEXT("Marks"), Table);
        Twin = One;
    }
    Twins.Add(Material, Twin);
    return Twin;
}

void UKerbsideCarMarks::Ready(TArrayView<const TObjectPtr<UStaticMesh>> Meshes)
{
    if (bReadied) return;
    bReadied = true;
    TArray<FSoftObjectPath> Want; TSet<FString> Seen;
    for (UStaticMesh* Mesh : Meshes)
        for (int32 Slot = 0; Mesh && Slot < Mesh->GetStaticMaterials().Num(); ++Slot)
        {
            UMaterialInterface* Material = Mesh->GetMaterial(Slot);
            if (!Material) continue;
            const FString Path = TwinPath(Material);
            bool bHad = false; Seen.Add(Path, &bHad);
            if (bHad || !FPackageName::DoesPackageExist(FPackageName::ObjectPathToPackageName(Path))) continue;
            Want.Add(FSoftObjectPath(Path)); Firsts.Add({ Mesh, Material, Slot });
        }
    if (!Want.Num()) return;
    Want.Add(FSoftObjectPath(SmokePath));
    Coming = UAssetManager::GetStreamableManager().RequestAsyncLoad(Want, FStreamableDelegate::CreateWeakLambda(this, [this] { StandThemUp(); }));
}

void UKerbsideCarMarks::StandThemUp()
{
    const APlayerController* PC = GetWorld()->GetFirstPlayerController();
    APlayerCameraManager* Eye = PC ? PC->PlayerCameraManager.Get() : nullptr;
    FActorSpawnParameters Params; Params.ObjectFlags |= RF_Transient;
    AActor* Stand = Eye ? GetWorld()->SpawnActor<AActor>(AActor::StaticClass(), FTransform::Identity, Params) : nullptr;
    if (!Stand) { Firsts.Reset(); return; }
    // (A whole car a millimeter long, a meter and a half before the eye: in the picture, so that it is drawn, and under a pixel of it.)
    USceneComponent* Root = NewObject<USceneComponent>(Stand);
    Root->SetMobility(EComponentMobility::Movable); Stand->SetRootComponent(Root); Root->RegisterComponent();
    Root->AttachToComponent(Eye->GetTransformComponent(), FAttachmentTransformRules::KeepRelativeTransform);
    Root->SetRelativeLocation(FVector(150.0, 0.0, -30.0)); Root->SetRelativeScale3D(FVector(.0002));
    int32 Made = 0;
    for (const FFirst& F : Firsts)
    {
        UMaterialInterface* Twin = F.Material.IsValid() ? TwinOf(F.Material.Get()) : nullptr;
        if (!Twin || !F.Mesh.IsValid()) continue;
        UStaticMeshComponent* Part = NewObject<UStaticMeshComponent>(Stand);
        Part->SetMobility(EComponentMobility::Movable); Part->SetupAttachment(Root); Part->SetStaticMesh(F.Mesh.Get()); Part->SetMaterial(F.Slot, Twin);
        Part->SetCollisionEnabled(ECollisionEnabled::NoCollision); Part->SetAffectDistanceFieldLighting(false);
        Part->SetCustomPrimitiveDataFloat(RowData, static_cast<float>(Rows - 1));   // (a line nobody has: nothing on it)
        Part->RegisterComponent();
        ++Made;
    }
    TArray<TObjectPtr<USceneComponent>> Puffs;
    Smoke(Root, FTransform::Identity, .06f, Puffs);
    // (Smoke is as wide as it is however small what it hangs on: with none of it to be seen.)
    for (USceneComponent* P : Puffs) if (UStaticMeshComponent* Puff = Cast<UStaticMeshComponent>(P)) Puff->SetCustomPrimitiveDataFloat(1, 0.f);
    Firsts.Reset(); Coming.Reset();
    Stand->SetLifeSpan(4.f);
    UE_LOG(LogTemp, Display, TEXT("Kerbside car damage: %d looks made ready at %.1f s"), Made, GetWorld()->GetRealTimeSeconds());
}

void UKerbsideCarMarks::Deinitialize()
{
    if (Coming) Coming->CancelHandle();
    Coming.Reset();
    Super::Deinitialize();
}

void UKerbsideCarMarks::Undress(TArrayView<const TObjectPtr<UStaticMeshComponent>> Parts, int32& Shown)
{
    if (!Shown) return;
    Shown = 0;
    for (UStaticMeshComponent* Part : Parts) if (Part) { Part->EmptyOverrideMaterials(); Part->SetAffectDistanceFieldLighting(true); }
}

void UKerbsideCarMarks::Show(AKerbsideLiveCity* City, const FString& Id, int32 Dmg, TArrayView<const TObjectPtr<UStaticMeshComponent>> Parts, TFunctionRef<bool(int32)> IsWheel, int32& Shown)
{
    if (Dmg <= 0)
    {
        // (Put right: bent again later it must not wear for a moment what it had before.)
        int32 Had = INDEX_NONE;
        if (Shown) if (FLine* L = LineOf(Id, false, Had)) { L->Has = 0; L->Asked = 0; }
        Undress(Parts, Shown); return;
    }
    const double Now = GetWorld()->GetRealTimeSeconds();
    int32 Row = INDEX_NONE;
    FLine* L = LineOf(Id, true, Row);
    if (!L) { Undress(Parts, Shown); return; }
    if (L->Has != Dmg && City && (L->Asked != Dmg || Now - L->AskedAt > AskAgain))
    {
        L->Asked = Dmg; L->AskedAt = Now;
        TWeakObjectPtr<UKerbsideCarMarks> Self(this);
        City->Ask(FString::Printf(TEXT("{\"act\":\"car_damage\",\"id\":%s}"), *Quoted(Id)), [Self, Id](const TSharedPtr<FJsonObject>& Told)
        {
            if (Self.IsValid() && Told.IsValid()) Self->Take(Id, static_cast<int32>(Num(Told, TEXT("dmg"))), Str(Told, TEXT("row")));
        });
    }
    if (!L->Has || Shown == Row + 1) return;
    Shown = Row + 1;
    for (int32 I = 0; I < Parts.Num(); ++I)
    {
        UStaticMeshComponent* Part = Parts[I];
        if (!Part || !Part->GetStaticMesh() || IsWheel(I)) continue;
        for (int32 Slot = 0; Slot < Part->GetNumMaterials(); ++Slot)
            if (UMaterialInterface* Twin = TwinOf(Part->GetStaticMesh()->GetMaterial(Slot))) Part->SetMaterial(Slot, Twin);
        Part->SetCustomPrimitiveDataFloat(RowData, static_cast<float>(Row));
        // (Bent once and not again every frame: its shadow is kept.)
        // (Its distance field is the body as it was: what was pushed in lies inside that, and was black.)
        Part->SetAffectDistanceFieldLighting(false);
        Part->ShadowCacheInvalidationBehavior = EShadowCacheInvalidationBehavior::Rigid;
        Part->MarkRenderStateDirty();
    }
}

void UKerbsideCarMarks::Smoke(USceneComponent* Root, const FTransform& At, float Amount, TArray<TObjectPtr<USceneComponent>>& Puffs)
{
    if (Amount < .05f) { for (USceneComponent* P : Puffs) if (P) P->DestroyComponent(); Puffs.Reset(); return; }
    if (!Root || !Root->GetOwner()) return;
    if (!Puffs.Num())
    {
        if (!SmokeMaterial) SmokeMaterial = LoadObject<UMaterialInterface>(nullptr, SmokePath, nullptr, LOAD_NoWarn | LOAD_Quiet);
        UStaticMesh* Plane = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Plane.Plane"));
        if (!SmokeMaterial || !Plane) return;
        constexpr int32 Most = 7;
        for (int32 I = 0; I < Most; ++I)
        {
            // (Each a square turned to you, its rising and thinning out all in its material: nothing ticks.)
            UStaticMeshComponent* Puff = NewObject<UStaticMeshComponent>(Root->GetOwner());
            Puff->SetMobility(EComponentMobility::Movable); Puff->SetupAttachment(Root); Puff->SetStaticMesh(Plane); Puff->SetMaterial(0, SmokeMaterial);
            Puff->SetCollisionEnabled(ECollisionEnabled::NoCollision); Puff->SetCastShadow(false); Puff->SetRelativeTransform(At); Puff->SetBoundsScale(8.f);
            Puff->SetCustomPrimitiveDataFloat(0, static_cast<float>(I) / Most);
            Puff->RegisterComponent();
            Puffs.Add(Puff);
        }
    }
    for (USceneComponent* P : Puffs) if (UStaticMeshComponent* Puff = Cast<UStaticMeshComponent>(P)) Puff->SetCustomPrimitiveDataFloat(1, Amount);
}
