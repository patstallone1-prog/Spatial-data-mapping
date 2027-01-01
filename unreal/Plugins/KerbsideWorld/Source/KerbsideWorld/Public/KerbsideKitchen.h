#pragma once

#include "CoreMinimal.h"
#include "Subsystems/WorldSubsystem.h"
#include "KerbsideKitchen.generated.h"

class ACameraActor;
class AKerbsideHUD;
class AKerbsideWalker;
class AActor;
class APawn;
class FJsonObject;
class UCanvas;
class UStaticMeshComponent;

/** One thing to do for the order you are at: its number is the key that does it. */
struct FKerbsideKitchenStep { int32 N = 0, Dish = 0; FString Name, Amount, State, Word, Came; float K = 0.f; };
/** An order at the top of the screen. */
struct FKerbsideTicket { FString Id, Who; TArray<FString> Dishes, Asks; float Secs = 0.f, Share = 1.f; bool bChosen = false; };
/** Something in hand that cooks: where it is, how far it is (1 is done) and how fast it goes. */
struct FKerbsideOnHeat { int32 Id = 0, N = 0; FVector At = FVector::ZeroVector; float K = 0.f, Rate = 0.f; bool bHeat = false, bChop = false; };

/** Where you stand in the kitchen and what your hands do there (server/live/kitchen-cook.mjs): one of the captured moves, and what of it is brought to the thing. */
struct FKerbsideCookAt
{
    FVector At = FVector::ZeroVector, Shift = FVector::ZeroVector, Hold = FVector::ZeroVector;
    float Yaw = 90.f;
    FName Act;
    FString Tool;
    /** What was pressed (0: nobody asked), and the thing that is shown there as the hand comes down. */
    int32 N = 0, Thing = 0, HoldBy = INDEX_NONE;
    bool IsSet() const { return !Act.IsNone(); }
};

/**
 * The restaurant game (docs/212-kitchen-in-unreal.md): your shift where there is a kitchen. What is ordered, how things cook, what a
 * plate scores and what you are paid is the city's (server/live/play-kitchen.mjs, the web page's own rules); this stands the kitchen up
 * from models under the city, puts you at its counter and a camera before it, and shows and presses what there is to do. The pointer is
 * out while it is up; leaving it, you are where you were in the room.
 */
UCLASS()
class KERBSIDEWORLD_API UKerbsideKitchen : public UTickableWorldSubsystem
{
    GENERATED_BODY()
public:
    static UKerbsideKitchen* In(const UWorld* World);
    virtual void Tick(float DeltaTime) override;
    virtual void Deinitialize() override;
    virtual TStatId GetStatId() const override;

    /** The snapshot's ``play.kitchen``, or an answer's. */
    void Read(const TSharedPtr<FJsonObject>& Kitchen);
    bool IsOpen() const { return bIn; }
    void DrawOn(AKerbsideHUD* Hud, UCanvas* Canvas);
    /** Its buttons: "step:<n>", "bin:<n>", "thing:<id>", "order:<id>", "serve", "end", "sure", "stay", "read". */
    void Pressed(const FString& What);
    bool KeyDown(const struct FKeyEvent& Event);
    /** Where the city is told you are: in the room you went to work from. */
    bool RoomPlace(FVector& At, float& Yaw) const;

    /** How done ``K`` (1: its time) is: 0 not yet, 1 right, 2 too long, 3 burnt (rules.json kitchen.doneness). Pure. */
    static int32 Done(float K) { return K < .82f ? 0 : K <= 1.2f ? 1 : K < 1.65f ? 2 : 3; }
    /** The helper's metres (right, up, towards the eye) as the engine's place in the kitchen. Pure. */
    static FVector Place(double X, double Y, double Z) { return FVector(X * 100.0, Z * 100.0, Y * 100.0); }

private:
    void Ask(const FString& Act, const FString& Fields = FString());
    void Build(const TSharedPtr<FJsonObject>& Stage);
    void Enter();
    void Leave();
    void Show(const TSharedPtr<FJsonObject>& Kitchen);
    UStaticMeshComponent* Stand(const FString& Mesh);
    void Put(UStaticMeshComponent* Piece, const TSharedPtr<FJsonObject>& Where) const;
    AKerbsideWalker* You() const;
    FKerbsideCookAt CookFrom(const TSharedPtr<FJsonObject>& Told) const;
    /** You at work: walked to where the hands are wanted, turned to it, and the move played there. */
    void Work(float Dt);
    void HoldTool(const FString& Tool);
    void Fog(bool bOn);
    void Say(const FString& Text);
    int32 StepRows() const;
    void DrawTickets(AKerbsideHUD* Hud, const struct FKitchenPen& Pen) const;
    void DrawSteps(AKerbsideHUD* Hud, const struct FKitchenPen& Pen) const;
    void DrawHeat(AKerbsideHUD* Hud, const struct FKitchenPen& Pen) const;
    void DrawOver(AKerbsideHUD* Hud, const struct FKitchenPen& Pen) const;

    UPROPERTY() TObjectPtr<AActor> Room;
    UPROPERTY() TObjectPtr<ACameraActor> Eye;
    /** The food and the plates as they stand now, by what they are of. */
    UPROPERTY() TMap<FString, TObjectPtr<UStaticMeshComponent>> Pieces;
    TWeakObjectPtr<AKerbsideWalker> Cook;
    TSharedPtr<class IInputProcessor> Typist;
    TArray<FKerbsideTicket> Tickets;
    TArray<FKerbsideKitchenStep> Steps;
    TArray<FKerbsideOnHeat> Heat;
    TArray<FString> Dishes, First, Notes;
    FKerbsideCookAt Post, Errand;
    TSharedPtr<FJsonObject> Shown;
    TWeakObjectPtr<UStaticMeshComponent> Tool, Lying;
    FVector From = FVector::ZeroVector, CookAt = FVector::ZeroVector, StandsAt = FVector::ZeroVector;
    float Turned = 90.f, Hands = 0.f;
    int32 ErrandN = 0, Late = 0;
    double ErrandAt = -100.0, DoneAt = -100.0;
    bool bDoing = false;
    bool bFogOut = false;
    FString AskWord, Said, Scored;
    float FromYaw = 0.f;
    int32 Number = 0, SaidN = 0, ResultN = 0, Score = 0, Sending = 0;
    double At = 0.0, ReadAt = -100.0, SaidAt = -100.0, ScoredAt = -100.0, AskedAt = -100.0;
    bool bIn = false, bCanServe = false, bAll = false, bShut = false, bBusy = false;
};
