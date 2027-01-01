#pragma once

#include "CoreMinimal.h"

class AActor;
class FJsonObject;
class USkeletalMesh;
class USkeletalMeshComponent;

/**
 * A player's own person (docs/219-player.md): what was chosen, how it is kept, and how it is put on a body.
 *
 * One Humanoit body a sex (tools/people/player_glb.py, tools/unreal/player_setup.py) on the city's own joints, so every captured
 * move fits. A face is that body with Humanoit's sliders as shapes, each from -1 to 1; the tone, the years and the
 * colours are the material's; hair, beard and clothes are pieces with the same shapes, moved by the body's pose.
 */
struct FKerbsidePerson
{
    bool bMale = false;
    FString Name;
    /** As "#rrggbb": a list of colours in another order, or a longer one, changes nobody. */
    FString Skin = TEXT("#c98e68"), Eyes = TEXT("#4a2f1c"), HairColour = TEXT("#2a1c14"), BeardColour;
    float Age = 28.f, Freckles = 0.f, Height = 170.f;
    /** A slider of player.json "shapes" -> -1 to 1; one that is not there is 0. */
    TMap<FName, float> Shape;
    /** Pieces by their names in player.json; "None" for none. */
    FString Hair = TEXT("Bob"), Beard = TEXT("None"), Brows = TEXT("BrowsNatural"), Top = TEXT("Tee"), Bottom = TEXT("Jeans"), Shoes = TEXT("HighTops");
    FString TopColour = TEXT("#d9d2c3"), BottomColour = TEXT("#3b4a63"), ShoesColour = TEXT("#2b2d33");
    bool bGlasses = false, bHat = false;
    FString HatColour = TEXT("#2f3b36");

    static constexpr int32 Version = 2;
    static constexpr float AgeLeast = 18.f, AgeMost = 80.f;
    /** As tall as the base is, and may be (cm). */
    static float BaseCm(bool bMan) { return bMan ? 180.f : 168.f; }
    static float LeastCm(bool bMan) { return bMan ? 158.f : 148.f; }
    static float MostCm(bool bMan) { return bMan ? 202.f : 190.f; }

    /** What a file of text turned out to be. */
    enum class EKept : uint8 { Nothing, Ours, Older, Newer };
    /** ``Nothing``: damaged, or nobody in it. ``Older``: a look and a name of 1.2.0, made the nearest person. ``Newer``: of a
        later version, what this one knows of it read and the rest kept as it is. Pure. */
    static EKept Read(const FString& Text, FKerbsidePerson& Out);
    /** As it is kept: what was read and not known goes back in, and a later version's number stays. Pure. */
    FString Written() const;
    /** The person one of the nine looks of 1.2.0 is now. Pure. */
    static bool FromLook(const FString& Look, FKerbsidePerson& Out);
    /** The nine, in order, and the nearest of them for a version of the game that knows no other. */
    static TArray<FString> Looks();
    /** The first person offered to somebody new. */
    static FKerbsidePerson Start(bool bMan);
    /** Of the other sex, everything else that can stay as it was. */
    void TurnInto(bool bMan);

    float Of(FName Slider) const { const float* V = Shape.Find(Slider); return V ? *V : 0.f; }
    /** How far a slider of the build goes: thin and weak stop sooner than heavy and strong, or a waist is a wrist. (player_fit.py: LEAN) */
    static float Reach(FName Shape, float Value) { return Value >= 0.f ? Value : Value * (Shape == TEXT("Weight") ? .4f : Shape == TEXT("Muscle") ? .5f : 1.f); }
    /** 0 at 25 and before, 1 at 75. Pure. */
    static float Aged(float Years) { return FMath::Clamp((Years - 25.f) / 50.f, 0.f, 1.f); }
    static FLinearColor Colour(const FString& Hex, const FLinearColor& Or);
    /** How far between the lightest and the deepest skin's picture a tone is. Pure. */
    static float DepthOf(const FLinearColor& Tone);

private:
    TSharedPtr<FJsonObject> Kept;
};

namespace KerbsideDresser
{
    /** The body, or null where it was never imported. */
    USkeletalMesh* BodyOf(bool bMale);
    /** Whether a piece is there to be put on. */
    bool Has(bool bMale, const FString& Piece);
    /** Everything of ``Person`` on ``Body``, which already is BodyOf: shapes, colours and pieces. What is on and stays on is left
        alone, so this can be called while a slider moves. ``bOwn``: yours, as fine as it is; anybody else is never drawn finer than the
        second cut. ``Tried``: what is worn from the shops instead (place -> piece, KerbsideWorn.h). */
    void Dress(USkeletalMeshComponent* Body, const FKerbsidePerson& Person, bool bOwn, const TMap<FName, FString>* Tried = nullptr);
    /** Off again: a body of the pool that goes on as somebody else. */
    void Undress(USkeletalMeshComponent* Body);
    /** The eyes shut by so much (0 to 1). */
    void Blink(USkeletalMeshComponent* Body, float Shut);
    /** How thick the soles of what is worn are (cm). Pure. */
    float SoleCm(const FString& Shoes);
    /** What a shop's piece is among the player's, and in which colour ("" : its own); false where there is none. Pure. */
    bool FromShop(const FString& Shop, FString& OutPiece, FString& OutColour);
}
