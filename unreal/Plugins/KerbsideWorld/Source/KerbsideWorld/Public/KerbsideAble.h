#pragma once

#include "CoreMinimal.h"
#include "Subsystems/WorldSubsystem.h"
#include "KerbsideAble.generated.h"

class APawn;
class FJsonObject;
class UCanvas;
struct FKerbsideCarDrive;

/** What you are able to do, as the city's books have it (server/live/able.mjs told, docs/221-abilities.md): shares of what everybody begins with. */
struct KERBSIDEWORLD_API FKerbsideFactors
{
    float Run = 1.f, Sprint = 1.f, Start = 1.f, Turn = 1.f, Jump = 1.f, Keeps = .75f, ReachCm = 0.f, Climb = 1.f, Swim = 1.f, Dive = 1.f;
    float Bike = 1.f, BikeTurn = 1.f, BikeBrake = 1.f, Rough = 1.f, Brake = 1.f, Steer = 1.f;
    /** False: your breath is nearly out, and under water you rise by yourself. */
    bool bSink = true;
    /** As told, none of it further than the game is built for (a pace the streets load at, a height the fences are made for). Pure. */
    static FKerbsideFactors From(const TSharedPtr<FJsonObject>& Told);
};

/**
 * Attributes and skills on Unreal's side: the factors whoever moves the body asks for (Of), what you have done that only
 * Unreal sees (Jumped, Climbed), told with where you are (Telling), and the small words of what it came to ("Swimming +1").
 */
UCLASS()
class KERBSIDEWORLD_API UKerbsideAble : public UWorldSubsystem
{
    GENERATED_BODY()
public:
    static UKerbsideAble* In(const UWorld* World) { return World ? World->GetSubsystem<UKerbsideAble>() : nullptr; }
    static const FKerbsideFactors& Of(const UWorld* World);
    /** A car's figures in your hands: it stops shorter and holds a tighter bend. */
    static FKerbsideCarDrive Driven(const UWorld* World, const FKerbsideCarDrive& Drive);
    /** Head and all under water. */
    static bool IsUnder(const APawn* Pawn);
    static void Jumped(const UWorld* World, bool bLeap);
    static void Climbed(const UWorld* World, float RiseCm);
    /** What goes with where you are, to the city (KerbsideLiveCity SendPlayer): ``,"how":"swim","did":{...}``. */
    FString Telling(const APawn* Pawn) const;
    void Read(const TSharedPtr<FJsonObject>& Play);
    /** The words, at most two, each over the one before it; ``Foot``: where the lowest ends (pixels from the top), ``Edge`` from the left. */
    void DrawOn(UCanvas* Canvas, float Edge, float Foot, TFunctionRef<class UTexture2D*(const FString&, int32)> Picture) const;
    /** How much of a word is seen ``Age`` s after it came (``bBig``: an unlock). Pure. */
    static float Seen(float Age, bool bBig);
    /** The lowest place for one ``Tall`` high that none of ``Taken`` (from, and how high) is in the way of. Pure. */
    static float LiftFor(float Tall, TConstArrayView<FVector2f> Taken);

private:
    struct FGain { int32 N = 0; FString Text, Sub, Icon; bool bBig = false; double At = 0.0; float Lift = -1.f, Tall = 0.f; };
    FKerbsideFactors Is;
    /** (Each stays at the height it came up at, ``Lift`` units over the foot, whatever goes from under it: found as it is first drawn.) */
    mutable TArray<FGain> Gains;
    int32 Jumps = 0, Leaps = 0, Climbs = 0;
    float RiseCm = 0.f;
};
