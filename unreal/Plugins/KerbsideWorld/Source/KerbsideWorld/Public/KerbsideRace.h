#pragma once

#include "CoreMinimal.h"
#include "Subsystems/WorldSubsystem.h"
#include "KerbsideRace.generated.h"

class AKerbsideCar;
class AKerbsideHUD;
class AKerbsideWalker;
class AKerbsidePlay;
class FJsonObject;
class UCanvas;
class UInstancedStaticMeshComponent;

/**
 * A race of the Hush Hush Racing Club, as it is seen (docs/222-racing.md). The rules, the rivals and the money are the city's
 * (server/live/play-race.mjs, told in ``play.race``); the rivals' cars come with the rest of the street's. This lays the blue
 * strip in the street ahead of you, puts your car where the city says while the screen is dark (``race_ready`` says it stands
 * there), holds it till "Go", and draws the count, your place, the time, the speed, and how it ended.
 */
UCLASS()
class KERBSIDEWORLD_API UKerbsideRace : public UTickableWorldSubsystem
{
    GENERATED_BODY()
    friend struct FKerbsideRaceLook;   // (the picture tour of it: KerbsideRaceLook.cpp)
public:
    static UKerbsideRace* In(const UWorld* World) { return World ? World->GetSubsystem<UKerbsideRace>() : nullptr; }
    virtual void Tick(float DeltaTime) override;
    virtual TStatId GetStatId() const override;
    virtual void Deinitialize() override;

    /** The snapshot's ``play.race``, or null. */
    void Read(const TSharedPtr<FJsonObject>& Told);
    void DrawOn(AKerbsideHUD* Hud, UCanvas* Canvas);
    /** Over everything else: the dark between two places. */
    void DrawDark(AKerbsideHUD* Hud, UCanvas* Canvas) const;
    /** What of a thing with these bounds hides a face behind it: a young tree or a post all of it, a grown tree its trunk (its leaves are
     *  over your heads), the ground, a wall and a low thing nothing (those are solid, and asked for by touch). Pure. */
    static bool Hides(const FBox& Of, FBox& OutPart);
    /** The view's way when he stands ``Bearing`` from you: he is to your right in the picture, and your head not before his. Pure. */
    static float SeeYaw(float Bearing) { return FRotator::NormalizeAxis(Bearing - 30.f); }
    /** The picture is as good as black: what you look at and the dot are not drawn over it. */
    bool IsDark() const { return Dark > .5f; }
    /** One of the cars you race, by its id (server/live/play-race.mjs names them): bumped, it drives on. */
    static bool IsRacer(const FString& Id) { return Id.StartsWith(TEXT("race:")); }
    /** You are being put somewhere, or stand at the line before "Go": the car stays where it is. */
    static bool Holds(const UWorld* World);
    /** How far ahead the end of the map is looked for at a speed (cm/s). In a race, on its course, no further than the hardest braking needs: the
     *  street turns there, and the car was slowed in every bend that looks out of the map (the crooked block's, Marina Boulevard by the bay). */
    static float StoppingCm(const UWorld* World, float Speed);
    static constexpr float RaceStoppingCm(float Speed) { return 80.f + Speed * Speed / (2.f * 950.f); }
    /** At the line, racing, or just over it. */
    bool IsOn() const { return bOn; }

    /** "1:02.4" for seconds. Pure. */
    static FString Clock(double Seconds);
    /** "1st", "2nd", "3rd", "4th". Pure. */
    static FString Place(int32 N);
    /** The point of ``Line`` (a ring, or from one end to the other) nearest ``At``, looked for from ``Near`` on, ``Back`` points behind it and ``Ahead`` before it; all of it where ``Near`` < 0. Pure. */
    static int32 Nearest(const TArray<FVector2D>& Line, bool bRing, const FVector2D& At, int32 Near, int32 Back, int32 Ahead);

    /** The bend at ``I`` of ``Line`` (1/cm, to the right positive), over ``Span`` points to each side. Pure. */
    static double BendAt(const TArray<FVector2D>& Line, bool bRing, int32 I, int32 Span);

    /** The strip: how wide, how long a piece of it is, how many lie at a time, and how far over the street (cm). */
    static constexpr float WideCm = 62.f, PieceCm = 200.f, OverCm = 2.2f;
    static constexpr int32 Pieces = 150;

private:
    struct FRow { FString Name; int32 Place = 0; float Gap = 0.f, Done = 0.f; double Time = -1.0; bool bMe = false; };
    AKerbsidePlay* Play() const;
    AActor* Holder();
    UInstancedStaticMeshComponent* Flats(const FLinearColor& Colour, float Lit);
    void AskLine();
    void LayStrip();
    void LayFinish();
    void TakeUp();
    void PutCar(float Dt);
    AKerbsideCar* InTheCar();
    void Beep(float Hz, float Seconds, float Gain);
    void Kick(float Dt);

    bool bOn = false;
    FString Phase, State, CourseName, Street;
    // ---- what is raced
    int32 PlaceN = 1, Of = 1, Lap = 1, Laps = 1, Leg = 1, Legs = 1, Count = 0, CountWas = 0;
    double TimeTold = 0.0, TimeAt = 0.0, GoAt = -1e9, CountAt = -1e9;
    float Done = 0.f, Left = 0.f, Shown = 0.f;
    bool bLost = false, bWrong = false;
    TArray<FRow> Board;
    // ---- how it ended
    bool bResult = false; double ResultAt = -1e9;
    FString ResultTitle, ResultMoney; double ResultTime = 0.0; float ResultTop = 0.f, ResultAverage = 0.f; int32 ResultPlace = 0, ResultOf = 0; bool bRecord = false, bGaveUp = false;
    // ---- the strip
    TArray<FVector2D> Line;
    TArray<float> Heights;
    bool bRing = false, bAsking = false;
    int32 LineN = 0, HasN = 0, Here = -1, LaidFrom = -1, LaidTo = -1, StartAt = 0, FinishAt = 0;
    double AskedAt = -1e9;
    bool bFinishLaid = false;
    UPROPERTY() TObjectPtr<UInstancedStaticMeshComponent> Strip;
    UPROPERTY() TObjectPtr<UInstancedStaticMeshComponent> White;
    UPROPERTY() TObjectPtr<UInstancedStaticMeshComponent> Black;
    TWeakObjectPtr<AActor> Keeper;
    // ---- put at the line
    struct FPut { int32 N = 0; FString Car, Plate, Row; FName Model; FLinearColor Paint = FLinearColor::Gray; FVector2D At = FVector2D::ZeroVector; float Yaw = 0.f; bool bQuick = false; } Put;
    int32 PutDone = 0;
    float PutFor = 0.f, StoodFor = 0.f;
    bool bPutting = false;
    // ---- the dark
    bool bCut = false; FString CutTitle, CutSub; float Dark = 0.f;
    /** Who walks up to you, and where (told while they do). */
    FString By; FVector2D ByAt = FVector2D::ZeroVector;
    /** The founder's first words are a meeting, and seen: free places for him before you are told to the city as he comes near, and
     *  as he begins you turn to one another, body and view, so that his face is beside you in the picture. Yours again at a step. */
    void Meet(float Dt);
    /** Where he could stand, the best first: room for a body, and nothing between his face and the view that then looks at him. */
    TArray<FVector2D> SpotsFor(const AKerbsideWalker& Me, float ViewYaw) const;
    FString Turned; float TurnFor = 0.f; double SpotAt = -1e9; FVector2D SpotFrom = FVector2D(1e9, 1e9);
    TWeakObjectPtr<AKerbsideCar> Kicked; float FovWas = 0.f;
};
