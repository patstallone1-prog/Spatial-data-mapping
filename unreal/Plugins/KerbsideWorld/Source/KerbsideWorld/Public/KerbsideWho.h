#pragma once

#include "CoreMinimal.h"
#include "Subsystems/WorldSubsystem.h"
#include "KerbsideWho.generated.h"

class AKerbsideHUD;
class AKerbsideWalker;
class UCanvas;

/**
 * Who you are: asked once, the first time, and kept. (The play test of 31 December 2026: "every time the app opens you get a
 * persistent life but a different character; let each player choose their character once at the start as well as their username".)
 * You stand before yourself: left and right go through the looks, the letters are your name's, Enter begins. Both are kept in
 * ``player.json`` beside the life they belong to; the city is told the name at every start (server/live/serve.mjs ``who``).
 */
UCLASS()
class KERBSIDEWORLD_API UKerbsideWho : public UTickableWorldSubsystem
{
    GENERATED_BODY()
public:
    static UKerbsideWho* In(const UWorld* World);
    virtual void Tick(float DeltaTime) override;
    virtual void Deinitialize() override;
    virtual TStatId GetStatId() const override;

    /** The walker is in the world: worn as kept, or asked who they are. False: neither (nothing kept, and nobody at the keys to ask). */
    bool Begin(AKerbsideWalker* Me, bool bMayAsk);
    bool IsAsking() const { return bAsking; }
    void DrawOn(AKerbsideHUD* Hud, UCanvas* Canvas);
    /** The panel's buttons: ``before``, ``after``, ``begin``. */
    void Pressed(const FString& What);
    bool KeyDown(const struct FKeyEvent& Event);

    static constexpr int32 NameLeast = 2, NameMost = 20;
    /** A name as it is kept: no blanks round it, none doubled; empty where it is too short. Pure. */
    static FString NameFrom(const FString& Typed);
    /** The look ``By`` further among those that can be chosen (``Can``), round and round; -1 with none. Pure. */
    static int32 NextLook(const TArray<bool>& Can, int32 At, int32 By);
    /** What is kept, as text and read again. The look is kept by its mesh's name: a list in another order gives nobody another body. Pure. */
    static FString Written(const FString& Look, const FString& Name);
    static bool Read(const FString& Text, FString& OutLook, FString& OutName);
    static FString KeptFile();

private:
    TArray<bool> Looks() const;
    void Wear(int32 Index);
    void Done();
    void DropTypist();
    /** (-KerbsideWhoShots=<folder>, with nobody at the keys: the panel photographed, another look, a name, begun, photographed, and out.) */
    void Try(float Dt);
    FString ShotsTo;
    float Trying = 0.f;
    int32 Tried = 0;
    TWeakObjectPtr<AKerbsideWalker> Who;
    TSharedPtr<class IInputProcessor> Typist;
    FString Typed, Name;
    int32 Look = INDEX_NONE;
    float Told = 0.f, ArmBefore = 0.f;
    FVector SideBefore = FVector::ZeroVector;
    bool bAsking = false, bPlaced = false, bTold = false;
};
