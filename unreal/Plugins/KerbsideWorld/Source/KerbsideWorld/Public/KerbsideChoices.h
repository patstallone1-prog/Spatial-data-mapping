#pragma once

#include "CoreMinimal.h"
#include "InputCoreTypes.h"
#include "Subsystems/WorldSubsystem.h"
#include "KerbsideChoices.generated.h"

class AKerbsideHUD;
class AKerbsideWalker;
class FJsonObject;
class UCanvas;
struct FKerbsideDoor;

/** Something within reach that a click (or Enter) does something with. */
struct FKerbsideTarget
{
    /** good, use (the city's own: a clerk, a seat, a meal), door, car, bike, person, loose, bench. */
    FName Kind;
    FString Id, Name, Does;
    /** Its middle; how far the look may pass it, and how far up and down from there it goes on (cm). */
    FVector At = FVector::ZeroVector;
    float Radius = 30.f, Half = 0.f, Reach = 260.f;
    /** A car: its box, and how that lies. */
    FBox Box = FBox(ForceInit);
    FTransform Lies;
    bool IsThere() const { return !Kind.IsNone(); }
};

/** One answer of a pop-up. */
struct FKerbsideAnswer { FString Id, Word, Sub, Off; };

/** One line you can pick, as it is drawn: its number or key, its words, what is said small after them, and the button it is. */
struct FKerbsideAskLine { FString Key, Word, Small, Act, Id; bool bCan = true, bLit = false; };

/**
 * What you are asked, and what you point at (the play test of 29 December 2026). The city asks
 * (server/live/choices.mjs and asks.mjs: a door, a car, the clerk, the menu, the till): one panel at
 * the foot of the screen, in the middle, no larger than its words, its answers picked by number, by the pointer, by the
 * wheel and a click, or by the arrows and Enter. You see, look and walk on while it is up (W A S D and the mouse); Esc is
 * the way out, and so is walking off (the city says how far). The dot in the middle of the screen says what a click does to what
 * it is on. A seat is sat on here: the walker put on it, in the captured pose, till a move key.
 */
UCLASS()
class KERBSIDEWORLD_API UKerbsideChoices : public UTickableWorldSubsystem
{
    GENERATED_BODY()
public:
    static UKerbsideChoices* In(const UWorld* World);
    virtual void Tick(float DeltaTime) override;
    virtual TStatId GetStatId() const override;

    /** The snapshot's ``play.choice`` and ``play.asks``. */
    void Read(const TSharedPtr<FJsonObject>& Choice, const TSharedPtr<FJsonObject>& Asks);
    void DrawOn(AKerbsideHUD* Hud, UCanvas* Canvas);

    /** A pop-up is up: the keys and the click are its own. */
    bool IsOpen() const { return Number > 0 && !bLeft; }
    /** The wheel, while it is up: to the next answer or the one before. False with none up. */
    static bool Wheel(const UWorld* World, int32 By);
    /** How high up the screen it begins, for what else is said at the foot; far below it with none up. */
    static float Top(const UWorld* World);
    /** The arrows go through its answers, and do not walk. */
    static bool TakesArrows(const UWorld* World);
    /**
     * Whether a key is the pop-up's own. One you opened (a door, a car, the till) has them all but W A S D. One on the
     * street comes by itself, so it has only its numbers, the arrows, the click and Esc, and Enter once an answer is chosen:
     * X, R, Q, T, the aim and Enter stay yours (they were dead beside anybody, 30 December 2026 to 2 January 2027).
     */
    static bool IsItsOwn(const FKey& Key, bool bOnTheStreet, bool bChosen);
    static bool Takes(const UWorld* World, const FKey& Key);
    /** You did something else: a question on the street is away. */
    static void PutAway(const UWorld* World);
    /** Black words on white, a strip to each line and no wider than it, at the foot in the middle; each line a button. How high up it begins. */
    static float DrawLines(AKerbsideHUD* Hud, UCanvas* Canvas, const TArray<FString>& Heads, const TArray<FKerbsideAskLine>& Rows, float Alpha);
    void Choose(const FString& Id);
    void Leave();

    /** The click: what is pointed at used; false with nothing there. */
    bool Press();
    /** Enter: the same, for what the city has there (a clerk, a seat, a meal); a car and a door have their own way. */
    bool UseAimed();
    /** Enter with nothing else about: the clerk, else the nearest seat, else whoever you face. */
    bool UseNearest();
    /** What the city has for you here. */
    const TArray<FKerbsideTarget>& Offered() const { return Uses; }
#if !UE_BUILD_SHIPPING
    /** Sat down on the bench that is seen from ``Eye`` at ``At``, wherever the picture is taken from. */
    bool SitOnBench(AKerbsideWalker* Me, const FVector& Eye, const FVector& At) { FindBench(Me, Eye, (At - Eye).GetSafeNormal()); return Bench.IsThere() && Do(Bench); }
#endif
    /** The next click is spoken for: nothing else picks anything up with it. */
    bool TakesClick() const { return IsOpen() || (Aim.IsThere() && Aim.Kind != FName(TEXT("loose"))); }

    /** Somebody else's door, or car: the city asks what you want to do about it. */
    void AskDoor(const FKerbsideDoor& Door);
    void AskCar(const FString& Id, const FVector& At);

    /** Which of ``Among`` the look from ``Eye`` along ``Way`` falls on first, within its reach of ``Me``; -1 for none. ``OutFar``: how good (less is nearer). Pure. */
    const FKerbsideTarget& AimedAt() const { return Aim; }
    static int32 Aimed(const TArray<FKerbsideTarget>& Among, const FVector& Eye, const FVector& Way, const FVector& Me, double& OutFar);
    /** The answer the arrows go to from ``At`` (-1: none yet), ``By`` 1 down or -1 up: those that can be picked, and the way out last (``Can``.Num()). Pure. */
    static int32 Next(const TArray<bool>& Can, int32 At, int32 By);
    /** Where the panel is and a box for each answer, the way out last. ``Head``: how high the words over them are; ``Left``: where the map in the
     *  corner ends; ``Foot``: how far it stands from the foot of the screen. All in pixels. Pure. */
    static TArray<FBox2D> Layout(const FVector2D& Screen, float Wide, float Head, const TArray<float>& Rows, float Left, float Foot, FBox2D& OutPanel);
    /** The place on a bench that was looked at: ``Tops`` is what lies under a net of points about it (Z over your feet). False where nothing is a seat's height. Pure. */
    static bool BenchSeat(const TArray<FVector>& Tops, const FVector2D& LookedAt, const FVector2D& Me, FVector2D& OutSeat, float& OutYaw);
    /** And how it is for whoever sits there, looking along ``Yaw``: how high (cm), where the hips come to be (``InOutSeat`` moved there, off its
     *  back or back from its edge, as server/live/seats.mjs has it for a chair), and how far before them it ends. Pure. */
    static void BenchShape(const TArray<FVector>& Tops, float Yaw, FVector2D& InOutSeat, float& OutHigh, float& OutFront);

private:
    void Gather(AKerbsideWalker* Me);
    void FindBench(AKerbsideWalker* Me, const FVector& Eye, const FVector& Way);
    bool Do(const FKerbsideTarget& On);
    void Keys();
    void SitOrStand(AKerbsideWalker* Me);
    /** Somebody faced from close by, for a moment: what you could say to them comes up by itself; turned away from, it goes. */
    void Face(const AKerbsideWalker* Me, float Dt);
    void LookAway(const class APlayerController* PC, const AKerbsideWalker* Me, float Dt);
    void GiveBackMouse();
    void DrawAsk(AKerbsideHUD* Hud, UCanvas* Canvas);
    void DrawDot(AKerbsideHUD* Hud, UCanvas* Canvas);

    int32 Number = 0;
    FString Title, WayOut, Lit;
    TArray<FString> Lines;
    TArray<FKerbsideAnswer> Answers;
    int32 On = INDEX_NONE;
    float PanelTop = UE_BIG_NUMBER;
    double OpenedAt = -100.0, ChosenAt = -100.0, LeftAt = -100.0, GoneAt = -1.0, GuardTill = 0.0;
    bool bLeft = false, bFreed = false;
    /** What is up is only what you could say to somebody; whom you have faced, whom you are coming to face, and for how long (s). */
    bool bStreet = false;
    FString Faced, Facing;
    double FacedFor = 0.0, Elsewhere = 0.0, AwayFor = 0.0, FadedAt = -100.0, AskedAt = -100.0;

    TArray<FKerbsideTarget> Uses, Around;
    FKerbsideTarget Aim, Bench;
    FVector BenchFeet = FVector::ZeroVector;
    float BenchYaw = 0.f, BenchHigh = 45.f, BenchFront = 20.f, SinceGather = 1.f, SinceHome = 0.f;
    bool bDot = false;
    double PressedAt = -100.0;

    FString Clerk, BasketTotal;
    int32 Basket = 0;
    TMap<FString, double> HomesTold;

    /** Where the city says you sit (its number), what of that has been done, and whether it is to be told you got up. */
    int32 SitNumber = 0, SatNumber = 0;
    FString SitId;
    FVector SitFeet = FVector::ZeroVector;
    float SitYaw = 0.f, SitHigh = 45.f, SitFront = 20.f;
    FName SitKind;
    bool bSitTable = false;
    bool bSitting = false;
};
