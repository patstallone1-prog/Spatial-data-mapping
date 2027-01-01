#pragma once

#include "CoreMinimal.h"
#include "Subsystems/WorldSubsystem.h"
#include "KerbsideWho.generated.h"

class AKerbsideHUD;
class AKerbsideWalker;
class ACharacter;
class UCanvas;
class USkeletalMesh;
class USkeletalMeshComponent;
struct FKerbsidePerson;

/**
 * Who you are (docs/219-player.md): one person, made a step at a time the first time the game is ever opened on a machine, and kept.
 * Gender, skin and age, face, hair, build, clothes, name; Next and Back. You stand before yourself: the button held beside the
 * panel turns you, and the camera comes to the face for what is on it. Kept in ``player.json`` beside the life it belongs to
 * (KerbsidePerson.h); whoever chose one of the nine looks of 1.2.0 is that person's nearest and is not asked. Later: "You" on the phone.
 */
UCLASS()
class KERBSIDEWORLD_API UKerbsideWho : public UTickableWorldSubsystem
{
    GENERATED_BODY()
public:
    UKerbsideWho();
    ~UKerbsideWho();
    UKerbsideWho(FVTableHelper& Helper);
    static UKerbsideWho* In(const UWorld* World);
    virtual void Tick(float DeltaTime) override;
    virtual void Deinitialize() override;
    virtual TStatId GetStatId() const override;

    /** The walker is in the world: worn as kept, or asked who they are. False: neither (nothing kept, and nobody at the keys to ask). */
    bool Begin(AKerbsideWalker* Me, bool bMayAsk);
    /** The same steps again, for somebody who is already playing. False: not now (in a car, held, or there are no bodies to change). */
    bool Edit();
    bool IsAsking() const { return bAsking; }
    void DrawOn(AKerbsideHUD* Hud, UCanvas* Canvas);
    void Pressed(const FString& What);
    bool KeyDown(const struct FKeyEvent& Event);
    /** The pointer's button, at a share of the screen (FNameTypist). */
    bool MouseDown(const FVector2D& Share);
    void MouseMoved(const FVector2D& Share);
    void MouseUp();

    /** What was bought or tried on, over what you chose (KerbsideWorn.cpp). False: this body is not the player's own. */
    bool Wears(const ACharacter* Me, const TMap<FName, FString>& Outfit);
    /** Another player, as they made themselves, drawn coarser, with their name over their head; ``Told`` is their player.json, empty: nobody's. */
    void ShowOther(USkeletalMeshComponent* Body, const FString& Told);
    /** The names over the other players' heads. Never your own. */
    void DrawNames(AKerbsideHUD* Hud, UCanvas* Canvas) const;

    static constexpr int32 NameLeast = 2, NameMost = 20;
    /** A name as it is kept: no blanks round it, none doubled; empty where it is too short. Pure. */
    static FString NameFrom(const FString& Typed);
    /** Which way to stand so that the camera before you sees you: as you stand (``Yaw``) if it does, else the nearest way in which no tree
     *  (``Trees``: where, and how wide its leaves) is between, and no wall close (``Walled``). Pure. */
    static float FreeYaw(const FVector2D& At, float Yaw, float Arm, float Across, TConstArrayView<FVector> Trees, TFunctionRef<bool(float)> Walled);
    static FString KeptFile();
    /** Where 1.1 and before kept it: the folder Unreal gives a packed game, Epic's. */
    static FString OldFile();
    /** Everybody begins again, once: where the last beginning of ``Kept`` (start.json) is before ``Number``, the person, the life and its home
     *  (player.json, state, and ``Old``) are moved to "before <Number>" beside them, never deleted, and the next start finds nobody. Settings stay. */
    static bool StartOver(const FString& Kept, const FString& Old, int32 Number);
    /** That for the packed game, before anything reads or writes what is kept; once a run, whoever comes first. */
    static void StartOverOnce();
    /** Whoever is kept in the first of ``Files`` that has somebody in it. ``bWrite``: it was not in the first, or is of an older kind,
     *  and belongs there. ``bAsk``: nobody is kept anywhere, or only in a file that cannot be read. */
    static FKerbsidePerson FromFiles(const TArray<FString>& Files, bool& bAsk, bool& bWrite);
    /** The file, written whole or not at all; a damaged one that was there is put beside it. */
    static bool Keep(const FString& File, const FKerbsidePerson& Person);

private:
    enum class EStep : uint8 { Sex, Skin, Face, Hair, Build, Clothes, Name, Count };
    void Open();
    void Close(bool bKeep);
    void Go(int32 By);
    void Wear(bool bNewBody);
    void Look(float Dt);
    void FindView(float Dt);
    void DropTypist();
    void Set(const FString& What, float Share);
    /** (-KerbsideWhoShots=<folder>, with nobody at the keys: every step photographed; then each person in <folder>/people, face and whole.) */
    void Try(float Dt);
    FString ShotsTo;
    float Trying = 0.f;
    int32 Tried = 0;
    TWeakObjectPtr<AKerbsideWalker> Who;
    TSharedPtr<class IInputProcessor> Typist;
    TUniquePtr<FKerbsidePerson> Person, Before;
    TMap<FName, FString> Tried_On;
    struct FOther { TWeakObjectPtr<USkeletalMeshComponent> Body; FString Name, Told; };
    TArray<FOther> Others;
    struct FPlace { FBox2D At; FString Id; bool bSlides = false; };
    TArray<FPlace> Places;
    FBox2D Panel = FBox2D(ForceInit);
    FVector2D Size = FVector2D::ZeroVector, Was = FVector2D::ZeroVector;
    FString Typed, Holding;
    EStep Step = EStep::Sex;
    int32 Part = 0;
    float Told = 0.f, Near = 0.f, Turned = 0.f, NextBlink = 3.f, BodyYaw = 0.f;
    float ViewNext = 0.f, Aside = 0.f;      // (when a free view is looked for again; how far round it is,)
    bool bFinding = false;      // (until the first thing is touched)
    struct { float Arm = 0.f, Lens = 0.f; FVector Side = FVector::ZeroVector, Up = FVector::ZeroVector; } View;
    TWeakObjectPtr<class UPointLightComponent> Lamp;
    bool bAsking = false, bEditing = false, bPlaced = false, bTold = false, bOwnBody = false, bBare = false;
};
