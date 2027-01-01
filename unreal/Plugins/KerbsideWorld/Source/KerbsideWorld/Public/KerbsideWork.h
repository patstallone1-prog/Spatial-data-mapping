#pragma once

#include "CoreMinimal.h"
#include "Subsystems/WorldSubsystem.h"
#include "KerbsideWork.generated.h"

class AKerbsideHUD;
class AKerbsideWalker;
class FJsonObject;
class UCableComponent;
class UCanvas;
class UDecalComponent;
class UMaterialInstanceDynamic;
class UNiagaraComponent;
class USkeletalMeshComponent;
class UStaticMesh;
class UStaticMeshComponent;
class UTexture2D;

/**
 * The work button (docs/177-work-button.md) as it is seen and played. The sidecar says what `R` does here, what
 * is under way and what lies about (server/live/play-work.mjs, ``play.work``); this stands the project's own
 * models there, puts the tool in the hand, plays the captured move while the key is down, taps in time, and
 * tells where you point. What is wet, dirty or painted is a film laid on what is there (work_setup.py).
 */
UCLASS()
class KERBSIDEWORLD_API UKerbsideWork : public UTickableWorldSubsystem
{
    GENERATED_BODY()
public:
    virtual void Tick(float DeltaTime) override;
    virtual TStatId GetStatId() const override;
    virtual void Deinitialize() override;

    /** The snapshot's ``play.work``. */
    void Read(const TSharedPtr<FJsonObject>& Work);
    void DrawOn(AKerbsideHUD* Hud, UCanvas* Canvas) const;
    /** An act has been begun and is not over: the only words and bars by you are its own. */
    static bool UnderWay(const UWorld* World);
    /** Your hands have a tool or a load in them. */
    bool IsBusy() const { return On.bOn || !Load.IsEmpty(); }
    /** You work there and are not on a shift: its door asks whether you come as a customer or to work. */
    bool IsEmployedAt(const FString& Building) const { return Employers.Contains(Building); }
    /** The beat tapped now, as `R` does it. */
    void Tap();
    /** ``N`` beats tapped as they come (pictures only). */
    void TapInTime(int32 N) { Taps = N; }

    /** You, put where the shift wants you next (pictures only). */
    void GoToWork(float Off = 0.f, float Up = 20.f);

    /** How far off the nearest beat a moment is (s): early is less than nought. Pure. */
    static double OffBeat(double Since, double Every);
    /** A tool held in two hands: its foot on the ground, the handle as near both hands as it can then be. Pure. */
    static FTransform InTwoHands(const FVector& Upper, const FVector& Lower, float GroundZ, float LongCm, const FVector& Ahead, float ImportYaw);
    /** Where a line of sight meets a sheet: 0 to 1 along each side. False: it does not. Pure. */
    static bool OnSheet(const FVector& Eye, const FVector& Way, const FVector& Corner, const FVector& U, const FVector& V, FVector2D& Out);
    /** A film's cells from its letters, 0 to f each. Pure. */
    static TArray<uint8> Cells(const FString& Letters);
    /** Which way to turn for a place ``Degrees`` round from where you look: nothing when it is before you. Pure. */
    static FString TurnWord(float Degrees);

    /** ``Model`` in the right hand for so long: what is being eaten or drunk. */
    void Hold(const FString& Model, double Seconds);

private:
    FString Bite;
    double BiteTill = -1.0;
    TSet<FString> Employers;
    struct FOn { FString Act, Play, Word, Clip, Each, Hand; float K = 0.f, Face = 0.f, EveryS = 0.f; int32 Done = 0, Of = 0; bool bOn = false, bHeld = false, bFace = false; };
    struct FThing { FString Model; FVector At = FVector::ZeroVector; float Yaw = 0.f, Up = 0.f, Scale = 1.f; int32 N = 0, Pushed = 0; double PushedAt = -1.0; bool bHasZ = false, bLater = false, bStood = false, bSeen = false; TWeakObjectPtr<UStaticMeshComponent> Part; };
    struct FFilm { FString Kind, On, Letters; FVector Corner = FVector::ZeroVector, U = FVector::ZeroVector, V = FVector::ZeroVector; int32 Cols = 1, Rows = 1; float Strength = 1.f; bool bSeen = false, bStood = false; FLinearColor Colour = FLinearColor::Black;
        TWeakObjectPtr<USceneComponent> Part; TWeakObjectPtr<UMaterialInstanceDynamic> Skin; TWeakObjectPtr<UTexture2D> Mask; TArray<float> Shown; };

    AActor* Holder();
    UStaticMesh* ModelOf(const FString& Name);
    UStaticMeshComponent* Part(AActor* On, UStaticMesh* Mesh);
    void Stand(FThing& T);
    void Lay(FFilm& F, float Dt);
    void Carry(AKerbsideWalker* Who);
    void Water(AKerbsideWalker* Who, const FVector& From, float Dt);
    void Aim(AKerbsideWalker* Who, class APlayerController* PC);
    float ImportYaw() const;

    FOn On;
    FString Load, Did, DidShown, HandShown, Task, Title, BoardsOn, AimAt, Jet, Rope;
    float LoadScale = 1.f, LaidScale = 1.f, LoadFace = 0.f;
    FString Laid, Sign;
    /** On a shift; else ``Goal`` is the way to a job that was asked for. */
    bool bShift = false;
    bool bLaidBig = false;
    double PickAt = -1.0, DropAt = -1.0;
    float GoalFace = 0.f;
    bool bLoadBig = false, bGoal = false, bLine = false, bWasHeld = false, bSpray = false;
    int32 BoardsUp = 0, BoardsShown = -1, DoneShown = 0, Taps = 0;
    FVector Goal = FVector::ZeroVector, LineTo = FVector::ZeroVector, SprayTo = FVector::ZeroVector;
    double BeganAt = -1.0, ToldAt = -10.0, TappedAt = -10.0, AimedAt = -10.0, HitAt = -10.0;
    TMap<FString, FThing> Things;
    TMap<FString, FFilm> Films;
    TWeakObjectPtr<AActor> Keeper, BoardActor;
    TWeakObjectPtr<UStaticMeshComponent> HandPart;
    TWeakObjectPtr<UCableComponent> Cable;
    TWeakObjectPtr<UNiagaraComponent> Spray;
    UPROPERTY() TMap<FString, TObjectPtr<UStaticMesh>> Models;
    UPROPERTY() TArray<TObjectPtr<UObject>> Kept;
};
