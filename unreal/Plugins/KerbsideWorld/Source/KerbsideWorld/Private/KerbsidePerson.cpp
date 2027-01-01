#include "KerbsidePerson.h"

#include "Components/SkeletalMeshComponent.h"
#include "Dom/JsonObject.h"
#include "Engine/SkeletalMesh.h"
#include "KerbsideJson.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Misc/PackageName.h"
#include "Policies/CondensedJsonPrintPolicy.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"

namespace
{
    struct FOldLook { const TCHAR* Name; const TCHAR* Now; };
    const FOldLook OldLooks[] = {
#include "KerbsideLooks.inl"
    };
    const FName PieceTag(TEXT("KerbsidePiece"));
    const FString Folder = TEXT("/Game/KerbsideRuntime/Player");

    /** Every field a person has, by its name in the file. */
    void Fields(FKerbsidePerson& P, TFunctionRef<void(const TCHAR*, FString&)> Word, TFunctionRef<void(const TCHAR*, float&)> Number, TFunctionRef<void(const TCHAR*, bool&)> Flag)
    {
        Word(TEXT("name"), P.Name); Word(TEXT("skin"), P.Skin); Word(TEXT("eyes"), P.Eyes);
        Word(TEXT("hair"), P.Hair); Word(TEXT("hairColour"), P.HairColour); Word(TEXT("beard"), P.Beard); Word(TEXT("beardColour"), P.BeardColour); Word(TEXT("brows"), P.Brows);
        Word(TEXT("top"), P.Top); Word(TEXT("topColour"), P.TopColour); Word(TEXT("bottom"), P.Bottom); Word(TEXT("bottomColour"), P.BottomColour);
        Word(TEXT("shoes"), P.Shoes); Word(TEXT("shoesColour"), P.ShoesColour); Word(TEXT("hatColour"), P.HatColour);
        Number(TEXT("age"), P.Age); Number(TEXT("freckles"), P.Freckles); Number(TEXT("height"), P.Height);
        Flag(TEXT("glasses"), P.bGlasses); Flag(TEXT("hat"), P.bHat);
    }
    bool IsDress(const FString& Top) { return Top == TEXT("SummerDress"); }
}

FLinearColor FKerbsidePerson::Colour(const FString& Hex, const FLinearColor& Or)
{
    FLinearColor Out;
    return KerbsideJson::Paint(Hex, Out) ? Out : Or;
}

float FKerbsidePerson::DepthOf(const FLinearColor& Tone)
{
    // (The two pictures' own means, player_skin.py: by how dark the eye sees them, not by how much light they give.)
    const auto Dark = [](double R, double G, double B) { return FMath::Loge(FMath::Max(.004, .3 * R + .6 * G + .1 * B)); };
    const double Light = Dark(.692, .331, .2015), Deep = Dark(.155, .058, .028);
    return static_cast<float>(FMath::Clamp((Light - Dark(Tone.R, Tone.G, Tone.B)) / (Light - Deep), 0.0, 1.0));
}

TArray<FString> FKerbsidePerson::Looks()
{
    TArray<FString> Out;
    for (const FOldLook& L : OldLooks) Out.Add(L.Name);
    return Out;
}

bool FKerbsidePerson::FromLook(const FString& Look, FKerbsidePerson& Out)
{
    for (const FOldLook& L : OldLooks) if (Look == L.Name) return Read(L.Now, Out) != EKept::Nothing;
    return false;
}

FKerbsidePerson FKerbsidePerson::Start(bool bMan)
{
    FKerbsidePerson P;
    P.TurnInto(bMan);
    return P;
}

void FKerbsidePerson::TurnInto(bool bMan)
{
    const float Share = (Height - LeastCm(bMale)) / (MostCm(bMale) - LeastCm(bMale));
    if (bMan != bMale) Height = FMath::RoundToFloat(FMath::Lerp(LeastCm(bMan), MostCm(bMan), Share));
    if (bMan && !bMale) { if (Hair == TEXT("Bob")) Hair = TEXT("Quiff"); if (IsDress(Top)) Top = TEXT("Tee"); if (Bottom == TEXT("Skirt")) Bottom = TEXT("Jeans"); }
    if (!bMan && bMale) { if (Hair == TEXT("Quiff")) Hair = TEXT("Bob"); Beard = TEXT("None"); }
    bMale = bMan;
}

FKerbsidePerson::EKept FKerbsidePerson::Read(const FString& Text, FKerbsidePerson& Out)
{
    TSharedPtr<FJsonObject> Told;
    if (!FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Text), Told) || !Told.IsValid()) return EKept::Nothing;
    const int32 Of = FMath::RoundToInt32(KerbsideJson::Num(Told, TEXT("v")));
    const FString Sex = KerbsideJson::Str(Told, TEXT("sex")), Look = KerbsideJson::Str(Told, TEXT("look"));
    if (Of < Version)
    {
        // A look of the nine and a name.
        const FString Called = KerbsideJson::Str(Told, TEXT("name")).TrimStartAndEnd();
        FKerbsidePerson Was;
        if (Look.IsEmpty() || Called.IsEmpty()) return EKept::Nothing;
        if (!FromLook(Look, Was)) Was = Start(Look.StartsWith(TEXT("male")));
        Was.Name = Called;
        Was.Kept = MakeShared<FJsonObject>();
        for (const auto& F : Told->Values) if (FString(F.Key) != TEXT("v")) Was.Kept->SetField(FString(F.Key), F.Value);
        Out = Was;
        return EKept::Older;
    }
    const bool bKnown = Sex == TEXT("male") || Sex == TEXT("female");
    // (Of a later version, and its people are told some other way: still somebody's, and not to be asked again or written over.)
    if (!bKnown && Of <= Version) return EKept::Nothing;
    FKerbsidePerson P = Start(Sex == TEXT("male"));
    Fields(P, [&](const TCHAR* Key, FString& V) { if (KerbsideJson::Of(Told, Key, EJson::String)) V = KerbsideJson::Str(Told, Key); },
        [&](const TCHAR* Key, float& V) { V = KerbsideJson::Float(Told, Key, V); },
        [&](const TCHAR* Key, bool& V) { if (KerbsideJson::Of(Told, Key, EJson::Boolean)) V = KerbsideJson::Flag(Told, Key); });
    if (const TSharedPtr<FJsonObject> Shapes = KerbsideJson::Obj(Told, TEXT("shape")))
        for (const auto& S : Shapes->Values) if (double V = 0.0; S.Value.IsValid() && S.Value->TryGetNumber(V)) P.Shape.Add(FName(*FString(S.Key)), FMath::Clamp(static_cast<float>(V), -1.f, 1.f));
    P.Age = FMath::Clamp(P.Age, AgeLeast, AgeMost); P.Freckles = FMath::Clamp(P.Freckles, 0.f, 1.f);
    P.Height = FMath::Clamp(P.Height, LeastCm(P.bMale), MostCm(P.bMale));
    P.Kept = Told;
    Out = P;
    return Of > Version ? EKept::Newer : EKept::Ours;
}

FString FKerbsidePerson::Written() const
{
    const TSharedRef<FJsonObject> To = MakeShared<FJsonObject>();
    if (Kept.IsValid()) To->Values = Kept->Values;
    To->SetNumberField(TEXT("v"), FMath::Max<double>(Version, KerbsideJson::Num(Kept, TEXT("v"))));
    To->SetStringField(TEXT("sex"), bMale ? TEXT("male") : TEXT("female"));
    // (1.2.0 knows a look and a name, and would ask again without them.)
    const FString Look = KerbsideJson::Str(Kept, TEXT("look"));
    if (!Looks().Contains(Look) || Look.StartsWith(TEXT("male")) != bMale) To->SetStringField(TEXT("look"), bMale ? TEXT("male_02") : TEXT("female_02"));
    FKerbsidePerson Now = *this;
    Fields(Now, [&](const TCHAR* Key, FString& V) { To->SetStringField(Key, V); }, [&](const TCHAR* Key, float& V) { To->SetNumberField(Key, FMath::RoundToDouble(V * 100.0) / 100.0); },
        [&](const TCHAR* Key, bool& V) { To->SetBoolField(Key, V); });
    const TSharedRef<FJsonObject> Shapes = MakeShared<FJsonObject>();
    for (const TPair<FName, float>& S : Shape) if (!FMath::IsNearlyZero(S.Value, .005f)) Shapes->SetNumberField(S.Key.ToString(), FMath::RoundToDouble(S.Value * 100.0) / 100.0);
    To->SetObjectField(TEXT("shape"), Shapes);
    FString Out;
    FJsonSerializer::Serialize(To, TJsonWriterFactory<TCHAR, TCondensedJsonPrintPolicy<TCHAR>>::Create(&Out));
    return Out + TEXT("\n");
}

namespace
{
    FString PersonFolder(bool bMale) { return Folder + (bMale ? TEXT("/male_player_01/") : TEXT("/female_player_01/")); }
    FString PieceAt(bool bMale, const FString& Piece) { return PersonFolder(bMale) + TEXT("P_") + Piece; }
    USkeletalMesh* MeshAt(const FString& Path) { return FPackageName::DoesPackageExist(Path) ? LoadObject<USkeletalMesh>(nullptr, *(Path + TEXT(".") + FPackageName::GetShortName(Path)), nullptr, LOAD_NoWarn | LOAD_Quiet) : nullptr; }

    /** One thing worn: its colours, where they take one. */
    struct FPiece { FString Name; FLinearColor Main = FLinearColor(.6f, .6f, .6f), Under = FLinearColor(.8f, .8f, .8f); };

    void Give(USkeletalMeshComponent* Part, TFunctionRef<void(const FString&, UMaterialInstanceDynamic*)> Each)
    {
        const TArray<FName> Slots = Part->GetMaterialSlotNames();
        for (int32 I = 0; I < Part->GetNumMaterials(); ++I)
            if (UMaterialInstanceDynamic* M = Part->CreateDynamicMaterialInstance(I)) Each(Slots.IsValidIndex(I) ? Slots[I].ToString() : FString(), M);
    }
    void Shaped(USkeletalMeshComponent* Part, const FKerbsidePerson& P)
    {
        Part->ClearMorphTargets();
        for (const TPair<FName, float>& S : P.Shape) if (S.Value != 0.f) Part->SetMorphTarget(S.Key, FKerbsidePerson::Reach(S.Key, S.Value));
        if (const float A = FKerbsidePerson::Aged(P.Age); A > 0.f) Part->SetMorphTarget(TEXT("Aged"), A);
    }
    TArray<USkeletalMeshComponent*> PiecesOn(const USkeletalMeshComponent* Body)
    {
        TArray<USkeletalMeshComponent*> Out;
        for (USceneComponent* Child : Body->GetAttachChildren())
            if (USkeletalMeshComponent* Part = Cast<USkeletalMeshComponent>(Child); Part && Part->ComponentHasTag(PieceTag)) Out.Add(Part);
        return Out;
    }
}

USkeletalMesh* KerbsideDresser::BodyOf(bool bMale) { return MeshAt(PersonFolder(bMale) + TEXT("Body")); }
bool KerbsideDresser::Has(bool bMale, const FString& Piece) { return Piece == TEXT("None") || Piece == TEXT("Shaved") || Piece == TEXT("Stubble") || FPackageName::DoesPackageExist(PieceAt(bMale, Piece)); }

// (player_glb.py tells them; a man's are two millimetres thicker, which nobody sees.)
float KerbsideDresser::SoleCm(const FString& Shoes) { return Shoes == TEXT("None") ? 0.f : Shoes == TEXT("HighTops") ? 2.5f : 3.4f; }

bool KerbsideDresser::FromShop(const FString& Shop, FString& OutPiece, FString& OutColour)
{
    struct FRow { const TCHAR* Shop; const TCHAR* Piece; const TCHAR* Colour; };
    static const FRow Rows[] = { { TEXT("t_shirt"), TEXT("Tee"), TEXT("#d9d2c3") }, { TEXT("sweater"), TEXT("Sweater"), TEXT("#a7b39a") }, { TEXT("jeans"), TEXT("Jeans"), TEXT("#3c3f45") },
        { TEXT("trousers"), TEXT("Jeans"), TEXT("#6e6a5c") }, { TEXT("shorts"), TEXT("Shorts"), TEXT("#4b6078") }, { TEXT("skirt"), TEXT("Skirt"), TEXT("#2b2d33") }, { TEXT("dress"), TEXT("SummerDress"), TEXT("#7c5a86") },
        { TEXT("summer_dress"), TEXT("SummerDress"), TEXT("#51607a") }, { TEXT("sneakers"), TEXT("HighTops"), TEXT("#e8e4da") }, { TEXT("boots"), TEXT("Boots"), TEXT("#3a2a1e") },
        { TEXT("plain_shirt"), TEXT("Tee"), TEXT("#9fa1a5") }, { TEXT("plain_shorts"), TEXT("Shorts"), TEXT("#33363d") } };
    for (const FRow& R : Rows) if (Shop == R.Shop) { OutPiece = R.Piece; OutColour = R.Colour; return true; }
    return false;
}

void KerbsideDresser::Undress(USkeletalMeshComponent* Body)
{
    if (!Body) return;
    for (USkeletalMeshComponent* Part : PiecesOn(Body)) Part->DestroyComponent();
    Body->EmptyOverrideMaterials();
    Body->ClearMorphTargets();
    Body->bOverrideMinLod = false;
}

void KerbsideDresser::Blink(USkeletalMeshComponent* Body, float Shut) { if (Body) Body->SetMorphTarget(TEXT("Blink"), Shut); }

void KerbsideDresser::Dress(USkeletalMeshComponent* Body, const FKerbsidePerson& P, bool bOwn, const TMap<FName, FString>* Tried)
{
    if (!Body || !Body->GetOwner()) return;
    FString Top = P.Top, Bottom = P.Bottom, Shoes = P.Shoes, TopColour = P.TopColour, BottomColour = P.BottomColour, ShoesColour = P.ShoesColour;
    if (Tried) for (const TPair<FName, FString>& T : *Tried)
        if (FString Piece, Dye; FromShop(T.Value, Piece, Dye) && Has(P.bMale, Piece))
        {
            if (Piece == TEXT("Jeans") || Piece == TEXT("Shorts") || Piece == TEXT("Skirt")) { Bottom = Piece; BottomColour = Dye; }
            else if (Piece == TEXT("HighTops") || Piece == TEXT("Boots")) { Shoes = Piece; ShoesColour = Dye; }
            else { Top = Piece; TopColour = Dye; }
        }
    if (IsDress(Top)) Bottom = TEXT("None");
    const auto Ink = [](const FString& Hex) { return FKerbsidePerson::Colour(Hex, FLinearColor(.3f, .3f, .3f)); };
    TArray<FPiece> Want;
    const auto Add = [&](const FString& Piece, const FLinearColor& Main, const FLinearColor& Under = FLinearColor(.72f, .70f, .66f))
    {
        if (!Piece.IsEmpty() && Piece != TEXT("None") && Piece != TEXT("Shaved") && Piece != TEXT("Stubble") && Has(P.bMale, Piece)) Want.Add({ Piece, Main, Under });
    };
    Add(Top, Ink(TopColour)); Add(Bottom, Ink(BottomColour)); Add(Shoes, Ink(ShoesColour));
    Add(P.Hair, FLinearColor::White); Add(P.Brows, FLinearColor::White);
    if (P.bMale) Add(P.Beard, FLinearColor::White);
    if (P.bGlasses) Add(TEXT("Glasses"), FLinearColor(.02f, .02f, .022f));
    if (P.bHat) Add(TEXT("Beanie"), Ink(P.HatColour));
    // What is off comes off; what stays is not touched, so that a slider does not make the clothes blink.
    for (USkeletalMeshComponent* Part : PiecesOn(Body))
        if (!Want.ContainsByPredicate([&](const FPiece& W) { return Part->ComponentHasTag(FName(*W.Name)) && Part->GetSkeletalMeshAsset() && Part->GetSkeletalMeshAsset()->GetPathName().StartsWith(PersonFolder(P.bMale)); })) Part->DestroyComponent();
    float HatAt = 1000.f;
    TMap<FString, USkeletalMeshComponent*> On;
    for (USkeletalMeshComponent* Part : PiecesOn(Body)) for (const FPiece& W : Want) if (Part->ComponentHasTag(FName(*W.Name))) On.Add(W.Name, Part);
    for (const FPiece& W : Want)
    {
        USkeletalMeshComponent*& Part = On.FindOrAdd(W.Name);
        if (!Part)
        {
            USkeletalMesh* Mesh = MeshAt(PieceAt(P.bMale, W.Name));
            if (!Mesh) continue;
            Part = NewObject<USkeletalMeshComponent>(Body->GetOwner());
            Part->ComponentTags = { PieceTag, FName(*W.Name) };
            Part->SetupAttachment(Body);
            Part->SetCollisionEnabled(ECollisionEnabled::NoCollision);
            Part->SetSkeletalMesh(Mesh);
            Part->SetLeaderPoseComponent(Body, true);
            Part->bUseAttachParentBound = true;
            Part->SetOwnerNoSee(Body->bOwnerNoSee);
            Part->bCastHiddenShadow = Body->bCastHiddenShadow;
            Part->RegisterComponent();
        }
        if (W.Name == TEXT("Beanie") && Part->GetSkeletalMeshAsset()) { const FBoxSphereBounds B = Part->GetSkeletalMeshAsset()->GetImportedBounds(); HatAt = B.Origin.Z - B.BoxExtent.Z + 2.5f; }
    }
    const FLinearColor Tone = Ink(P.Skin), Hair = Ink(P.HairColour), Beard = P.BeardColour.IsEmpty() ? Hair : Ink(P.BeardColour);
    const float Aged = FKerbsidePerson::Aged(P.Age), Depth = FKerbsidePerson::DepthOf(Tone);
    const auto Is = [](const FString& A, std::initializer_list<const TCHAR*> Of) { for (const TCHAR* B : Of) if (A == B) return 1.f; return 0.f; };
    const FLinearColor HideA(Is(Top, { TEXT("Tee") }), Is(Top, { TEXT("LongSleeve"), TEXT("Sweater"), TEXT("Hoodie"), TEXT("Jacket") }), Is(Bottom, { TEXT("Jeans") }), Is(Bottom, { TEXT("Shorts") }));
    const FLinearColor HideB(Is(Bottom, { TEXT("Skirt") }), Is(Shoes, { TEXT("HighTops"), TEXT("Runners"), TEXT("Boots") }), IsDress(Top) ? 1.f : 0.f, 0.f);
    Shaped(Body, P);
    Give(Body, [&](const FString& Slot, UMaterialInstanceDynamic* M)
    {
        M->SetVectorParameterValue(TEXT("Tone"), Tone); M->SetScalarParameterValue(TEXT("Depth"), Depth); M->SetScalarParameterValue(TEXT("Age"), Aged); M->SetScalarParameterValue(TEXT("Freckles"), P.Freckles);
        M->SetVectorParameterValue(TEXT("HideA"), HideA); M->SetVectorParameterValue(TEXT("HideB"), HideB);
        M->SetVectorParameterValue(TEXT("Worn"), Ink(IsDress(Top) ? TopColour : BottomColour) * .8f);      // (what is under a skirt or a dress)
        M->SetVectorParameterValue(TEXT("EyeColour"), Ink(P.Eyes));
        M->SetVectorParameterValue(TEXT("HairColour"), Slot.Contains(TEXT("lash")) ? Hair * .25f : Hair);
        M->SetVectorParameterValue(TEXT("BeardColour"), Beard);
        // (Hair grows on the head's picture only: the body's has none, and would be tinted whole.)
        const bool bHead = !Slot.Contains(TEXT("body"));
        M->SetScalarParameterValue(TEXT("Scalp"), !bHead || P.Hair == TEXT("None") ? 0.f : P.Hair == TEXT("Shaved") ? .75f : .9f);
        M->SetScalarParameterValue(TEXT("Beard"), bHead && P.bMale ? P.Beard == TEXT("Stubble") ? .55f : P.Beard.StartsWith(TEXT("Beard")) ? .5f : 0.f : 0.f);
        M->SetScalarParameterValue(TEXT("Goatee"), bHead && P.bMale && P.Beard == TEXT("Goatee") ? .5f : 0.f);
        M->SetScalarParameterValue(TEXT("Moustache"), bHead && P.bMale && (P.Beard == TEXT("Goatee") || P.Beard == TEXT("Moustache")) ? .5f : 0.f);
    });
    const int32 Least = bOwn ? 0 : 1;
    Body->OverrideMinLOD(Least);
    for (const FPiece& W : Want)
    {
        USkeletalMeshComponent* Part = On.FindRef(W.Name);
        if (!Part) continue;
        // (Its shapes are the body's: whoever follows a pose follows its shapes.)
        Part->OverrideMinLOD(Least);
        const bool bBrow = W.Name.StartsWith(TEXT("Brows")), bBeard = W.Name == P.Beard;
        Give(Part, [&](const FString&, UMaterialInstanceDynamic* M)
        {
            M->SetVectorParameterValue(TEXT("Main"), W.Main); M->SetVectorParameterValue(TEXT("Under"), W.Under);
            M->SetVectorParameterValue(TEXT("HairColour"), bBeard ? Beard : bBrow ? Beard * .7f : Hair);
            M->SetScalarParameterValue(TEXT("HatAt"), HatAt);
        });
    }
}
