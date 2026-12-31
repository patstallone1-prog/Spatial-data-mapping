#pragma once

#include "CoreMinimal.h"
#include "Animation/AnimInstance.h"
#include "Animation/AnimInstanceProxy.h"
#include "Engine/StreamableManager.h"
#include "GameFramework/Actor.h"
#include "KerbsideLiveCity.h"
#include "KerbsideHoops.generated.h"

class AKerbsideHUD;
class AKerbsideWalker;
class FSocket;
class UCanvas;
class UCapsuleComponent;
class UInstancedStaticMeshComponent;
class UMaterialInterface;
class USoundAttenuation;
class USoundWave;

/** What a pair of basketball shoes is dyed (hoops_shoes.py WAYS): three colours and the sole. */
USTRUCT(BlueprintType)
struct FKerbsideShoeWay
{
    GENERATED_BODY()
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Hoops") FLinearColor First = FLinearColor::White;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Hoops") FLinearColor Second = FLinearColor::White;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Hoops") FLinearColor Third = FLinearColor::White;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Hoops") FLinearColor Sole = FLinearColor::White;
};

/** Somebody dressed to play (hoops_setup.py writes them into DefaultGame.ini). */
USTRUCT(BlueprintType)
struct FKerbsideHoopsPlayer
{
    GENERATED_BODY()
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Hoops") FString Person;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Hoops") FSoftObjectPath Mesh;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Hoops") bool bFemale = false;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Hoops") TArray<FKerbsideWay> Ways;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category="Kerbside|Hoops") TArray<FKerbsideShoeWay> Shoes;
};

/** Which of a body's bones the game turns (its answer to the body's bones), and which is the hips. */
struct FKerbsideHoopsBones
{
    /** For each bone of the mesh, its place in the turns that are told, or -1: it follows the bone over it. */
    TArray<int32> Of;
    int32 Hips = INDEX_NONE, Told = 0;
};

/** Puts the bones where the game has them, off the game thread. */
struct FKerbsideHoopsProxy : public FAnimInstanceProxy
{
    FKerbsideHoopsProxy() = default;
    explicit FKerbsideHoopsProxy(UAnimInstance* Instance) : FAnimInstanceProxy(Instance) {}
    virtual void PreUpdate(UAnimInstance* Instance, float DeltaSeconds) override;
    virtual bool Evaluate(FPoseContext& Output) override;
private:
    TSharedPtr<const FKerbsideHoopsBones, ESPMode::ThreadSafe> Bones;
    TArray<FQuat4f> Turns;
    FVector HipsAt = FVector::ZeroVector;
};

/** The pose of somebody at a game: every bone's turn in the body's own frame, as the sidecar told it. */
UCLASS(Transient, NotBlueprintable)
class KERBSIDEWORLD_API UKerbsideHoopsAnim : public UAnimInstance
{
    GENERATED_BODY()
public:
    TSharedPtr<const FKerbsideHoopsBones, ESPMode::ThreadSafe> Bones;
    TArray<FQuat4f> Turns;
    FVector HipsAt = FVector::ZeroVector;
protected:
    virtual FAnimInstanceProxy* CreateAnimInstanceProxy() override { return new FKerbsideHoopsProxy(this); }
};

/** One net: twelve cords down from the ring, crossing, that swing as the ball goes by (draw.mjs Net). Metres, the ring's middle at nought. */
struct FKerbsideNet
{
    static constexpr int32 Round = 12, Down = 7;
    TArray<FVector3f> At, Going, Home;
    TArray<FIntPoint> Cords;
    float Still = 9.f;
    void Make();
    /** ``Ball`` from the ring's middle. True: it moved, and must be laid again. */
    bool Step(float Dt, const FVector3f& Ball);
};

/**
 * Basketball on the city's courts (docs/181-unreal-basketball.md). The game is the page's own, run beside the live
 * city (server/live/hoops*.mjs) and asked over a socket of this machine's, once a frame, to go on by the time the
 * last frame took; it answers with the ball, the line you aim by, what was heard, and everybody on the court already
 * posed. This stands the courts up (floor, baskets, nets), shows what was answered, and sends your keys.
 */
UCLASS(Config=Game, NotPlaceable, Transient)
class KERBSIDEWORLD_API AKerbsideHoops : public AActor
{
    GENERATED_BODY()
public:
    AKerbsideHoops();
    static AKerbsideHoops* In(const UWorld* World);

    UPROPERTY() TObjectPtr<AKerbsideLiveCity> City;
    /** Who there is to play, dressed for it. */
    UPROPERTY(Config, EditAnywhere, BlueprintReadWrite, Category="Kerbside|Hoops") TArray<FKerbsideHoopsPlayer> Players;

    /** You are in a game: the keys and the view are the court's. */
    bool IsPlaying() const { return Mine != INDEX_NONE; }
    /** Enter, stood on a court somebody may join. False: there is none here. */
    bool Join();
    void Leave() { bLeave = true; }
    void DrawOn(AKerbsideHUD* Hud, UCanvas* Canvas) const;

    virtual void Tick(float DeltaSeconds) override;
    virtual void EndPlay(const EEndPlayReason::Type Reason) override;

    /** The bones of a mesh as bound, as the sidecar takes them ({name, bones, ...}). */
    static FString BodyJson(const FString& Name, const class USkeletalMesh* Mesh, bool bFemale, int32 Ways, int32 Shoes, float Scale);
    /** The shot bar's colour at ``At`` (0-1) of its height: red, through yellow, to green, and back. Pure. */
    static FLinearColor BarAt(float At, float Mid, float Green, float Yellow);
    /** What a frame asks (hoops-host.mjs readAsk). Pure. */
    struct FAsk
    {
        uint32 Number = 0; float Dt = 0.f; FVector At = FVector::ZeroVector; float Yaw = 0.f, View = 0.f, Ahead = 0.f, Right = 0.f; int16 Want = -1;
        bool bSprint = false, bShoot = false, bJump = false, bFree = false, bLeave = false; uint8 Pass = 0, Fake = 0, Change = 0, Scene = 0;
    };
    /** The view on you in a game: how far back, how far to the side and up (cm), and how wide (degrees). */
    struct FView { float Arm = 500.f, Side = 45.f, Up = 38.f, Lens = 80.f; };
    /** Never with the court's fence between it and the game (hoops/view.mjs, the same sums): ``P`` where it turns about and ``Half`` the
        fence, both in the court's own frame, ``Yaw`` and ``Pitch`` the way it looks there, ``Arm`` how far back it was a moment ago. */
    static FView ViewIn(const FVector2D& P, const FVector2D& Half, float Yaw, float Pitch, float Arm, float Dt);
    void LookOn(class USpringArmComponent& Boom, class UCameraComponent& Lens, float Dt) const;
    static constexpr int32 AskBytes = 64;
    static void Pack(const FAsk& Ask, uint8 (&Out)[AskBytes]);

private:
    struct FHoop { float X = 0.f; bool bBack = false; FKerbsideNet Net; };
    struct FCourt
    {
        FVector2D At = FVector2D::ZeroVector;
        float Yaw = 0.f, Long = 0.f, Wide = 0.f, Run = 0.f, Arc = 0.f, Foul = 0.f, Z = 0.f;
        bool bGround = false, bUp = false;
        /** How the pad climbs, a centimetre a centimetre each way, and how far from that it is at its worst. */
        FVector2D Lean = FVector2D::ZeroVector;
        float Rough = 0.f;
        FVector Over(const FVector& P) const { return FVector(At.X + P.X, At.Y + P.Y, Z + P.Z + Lean.X * P.X + Lean.Y * P.Y); }
        double TraceAt = 0.0;
        TArray<FHoop> Hoops;
        TWeakObjectPtr<USceneComponent> Root;
        TWeakObjectPtr<UStaticMeshComponent> Ball;
        TArray<TWeakObjectPtr<UInstancedStaticMeshComponent>> Nets;
        TArray<TWeakObjectPtr<UActorComponent>> Parts;
        FVector BallAt = FVector::ZeroVector;
        int32 Here = 0;
    };
    struct FPlayer
    {
        uint32 Key = 0; int32 Body = INDEX_NONE; bool bSeen = false;
        TWeakObjectPtr<USkeletalMeshComponent> Mesh;
        TWeakObjectPtr<UCapsuleComponent> Round;
    };
    struct FRead;

    bool Lie(FCourt& Court) const;

    TArray<FCourt> Courts;
    TArray<FPlayer> Drawn;
    /** By the sidecar's number for a body, which of Players it is, and its bones. */
    TMap<int32, int32> BodyOf;
    TMap<int32, TSharedPtr<const FKerbsideHoopsBones, ESPMode::ThreadSafe>> BonesOf;
    TSharedPtr<const FKerbsideHoopsBones, ESPMode::ThreadSafe> MyBones;
    TWeakObjectPtr<USkeletalMesh> MyMesh;
    UPROPERTY() TArray<TObjectPtr<USkeletalMesh>> Bodies;
    UPROPERTY() TMap<FString, TObjectPtr<USoundWave>> Waves;
    UPROPERTY() TObjectPtr<USoundAttenuation> Placement;
    UPROPERTY() TObjectPtr<UInstancedStaticMeshComponent> Dots;
    UPROPERTY() TArray<TObjectPtr<UStaticMeshComponent>> Rings;
    FStreamableManager Streamable;
    TSharedPtr<FStreamableHandle> Loading;

    FSocket* Socket = nullptr;
    int32 Port = 0, Posting = 0, HeardBodies = -1, RingsUsed = 0;
    bool bAsked = false, bLoaded = false, bYouKnown = false, bHeard = false;
    double AskedAt = -100.0, HeardAt = -100.0, PostedAt = -100.0;
    FAsk Ask;
    uint32 First = 0;

    int32 Mine = INDEX_NONE, Near = INDEX_NONE;
    bool bLeave = true, bNearBusy = false, bJoin = false;
    uint8 Joins = 0;
    TWeakObjectPtr<AKerbsideWalker> Walker;
    /** The screen's part of the last answer. */
    struct { uint8 Mine = 0, Theirs = 0, Flags = 0, Zone = 0, Tip = 0; float At = 0.f, Mid = 0.f, Green = 0.f, Yellow = 0.f, Look = 0.f; double BarAt = -10.0; float WasMid = 0.f, WasGreen = 0.f, WasYellow = 0.f, WasAt = 0.f; } Told;

    void AskCourts();
    void ReadCourts(const FString& Body);
    void LoadPlayers();
    void PostBodies();
    void PostBody(const FString& Json, int32 Which);
    void StandUp(FCourt& Court);
    void TakeDown(FCourt& Court);
    void Listen();
    void ReadHello(FRead& In);
    void ReadCourt(FRead& In, float Dt);
    void Send(float Dt);
    void Dress(USkeletalMeshComponent* Body, const FKerbsideHoopsPlayer& Of, uint32 Number, int32 Way, int32 Shoe) const;
    void Sound(int32 Kind, float Speed, const FVector& At);
    void PlayOn();
    void PlayOff();
    static void Pose(USkeletalMeshComponent* Body, const TSharedPtr<const FKerbsideHoopsBones, ESPMode::ThreadSafe>& Bones, const FVector& Hips, const TArray<FQuat4f>& Turns);
    float LastDt = 0.f;
};
