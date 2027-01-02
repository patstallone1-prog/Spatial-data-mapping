#pragma once

#include "CoreMinimal.h"
#include "Engine/StreamableManager.h"
#include "GameFramework/Actor.h"
#include "GameFramework/Pawn.h"
#include "KerbsideCarHandling.h"
#include "KerbsideLiveCity.h"
#include "KerbsideMapPicture.h"
#include "KerbsidePolygon.h"
#include "KerbsidePlay.generated.h"

class AKerbsideWalker;
class AKerbsideHUD;
class AHUD;
class FJsonObject;
class UAudioComponent;
class UBoxComponent;
class UCanvas;
class UMaterialInterface;
class USoundAttenuation;
class USoundWave;
class USoundWaveProcedural;
class UStaticMesh;
class UStaticMeshComponent;

/** One of the city's own cars, taken by the player (docs/167-unreal-systems.md): its body as the
 *  traffic wears it, driven as its tires let it (KerbsideCarHandling.h), stood on the
 *  street under its four wheels, and stopped by whatever is solid. */
UCLASS(NotPlaceable, Transient)
class KERBSIDEWORLD_API AKerbsideCar : public APawn
{
    GENERATED_BODY()
public:
    AKerbsideCar();
    UPROPERTY() TObjectPtr<UBoxComponent> Body;
    UPROPERTY() TObjectPtr<class USpringArmComponent> Boom;
    UPROPERTY() TObjectPtr<class UCameraComponent> Camera;
    FString Id;
    /** How it goes: its speed, its slide, its turning, its wheel and its pedals. */
    FKerbsideCarGoing Going;

    void Wear(const AKerbsideLiveCity::FTaken& Of, UMaterialInterface* LetterMaterial);
    virtual void Tick(float DeltaSeconds) override;
    /** Stood still on a place, facing ``Yaw`` (KerbsideRace.cpp: at the line of a race). */
    void PutAt(const FVector& Feet, float Yaw);
    /** How fast it goes. It has no movement component, which is where a pawn's own answer comes from
     *  (always nothing here): the city took the driven car for a standing one. */
    virtual FVector GetVelocity() const override;

    /** Where it is looked at from: so far behind its middle, and so high over the street (cm), by its size. Pure. */
    static FVector2D SeenFrom(float HalfLongCm, float HighCm);

    /** What four wheels stand on, front, back, right, left: a wheel over nothing (a gap, a lawn's edge) has the height the street
     *  under the others goes on with, ``Rise`` and ``Tilt`` being what it rose and tilted by (cm from back to front, right to left)
     *  a moment ago. False when there is nothing under any of them. Pure. */
    static bool StandOn(const TOptional<float>& F, const TOptional<float>& B, const TOptional<float>& R, const TOptional<float>& L, float Rise, float Tilt, float (&Out)[4]);

    /** What each does forward, in a bend and to a stand is its own. */
    FKerbsideCarDrive Drive;
    /** What it has been through (KerbsideCarMarks.h): how much of its speed is left, which way it pulls (-1 left .. 1 right), and its smoke. */
#if !UE_BUILD_SHIPPING
    /** Told of every blow to a car you drive, in its tick (the picture tour: KerbsideRam.cpp). */
    static TFunction<void(AKerbsideCar*)> OnBlow;
#endif
    void Ail(int32 InDmg, float Pace, float Pull, float Smoke, float InLoud = -1.f);
    /** Run into by another car: how that leaves it. */
    void Struck(const struct FKerbsideBody2D& After);
    struct FKerbsideBody2D Lies() const;
private:
    /** It met something: both go off as their weights have it, and the city is told (server/live/car-crashes.mjs). */
    void Met(const FHitResult& Hit, const FVector2D& Came);
    /** The cars round it are driven into by their weights and never through (KerbsideCarContact.h): on to ``At``, facing ``Ahead``, as far as they let it. */
    void AmongCars(FVector2D& At, FVector2D& Ahead, float Dt);
    /** The city is told of a blow, where it is a new one. ``Which``: the car it was; empty: something that stands. */
    void Say(const TCHAR* What, const FString& Which, const AKerbsideCar* Other, const FVector2D& Where, float High, const FVector2D& Into, double Closing, const FVector2D& Slip, const FVector2D& Came);
    void Dress();
    /** What that does to both bodies, in the tick of it (KerbsideCarCrush.h). True: and its sound is played. ``OutBlow``: which blow to this car it is. */
    bool Bend(bool bPost, const FString& Which, const AKerbsideCar* Other, const FVector2D& Where, double Up, const FVector2D& Into, double Closing, const FVector2D& Slip, int32& OutBlow);
    /** While metal gives, the car goes on that far into what it met, as it is drawn: its crushed end stays on it. Then it comes off it. */
    void Press(float Dt);
    UPROPERTY() TObjectPtr<USceneComponent> Pressed;
    FVector PressBy = FVector::ZeroVector, PressFrom = FVector::ZeroVector;
    double PressFor = 0.0, PressTakes = 0.0;
    float Loud = .25f, Pace = 1.f, Pull = 0.f, Smoking = 0.f;
    int32 Dmg = 0, Shown = 0, Blows = 0;
    UPROPERTY() TArray<TObjectPtr<USceneComponent>> Puffs;
    FTransform Bonnet;
    /** Which way it goes, and how fast, over the street (cm/s), faced ``Ahead``; and the other way round. */
    FVector2D Over(const FVector2D& Ahead) const { return Ahead * Going.Speed + FVector2D(-Ahead.Y, Ahead.X) * Going.Slide; }
    void Goes(const FVector2D& V, const FVector2D& Ahead) { Going.Speed = static_cast<float>(FVector2D::DotProduct(V, Ahead)); Going.Slide = static_cast<float>(FVector2D::DotProduct(V, FVector2D(-Ahead.Y, Ahead.X))); }
    /** Its tires heard while they slide. */
    void Squeal();
    UPROPERTY() TObjectPtr<UAudioComponent> Tires;
    float Howl = 0.f;
    /** What of it leans on its springs: all but its wheels. */
    UPROPERTY() TObjectPtr<USceneComponent> Sprung;
    double MetAt = -1e9, ToldAt = -1e9;
    TWeakObjectPtr<const UPrimitiveComponent> MetWhat;
    FString MetCar;
    UPROPERTY() TArray<TObjectPtr<UStaticMeshComponent>> Parts;
    UPROPERTY() TArray<TObjectPtr<USceneComponent>> Letters;
    UPROPERTY() TArray<FKerbsideWheel> Wheels;
    /** Where the model's frame is in the car's, and how far it has gone (cm). */
    FTransform Stands;
    float Rolled = 0.f;
    float HalfLong = 220.f, HalfWide = 90.f, Pitch = 0.f, Roll = 0.f, SinceLook = 0.f;
    bool bStood = false, bAfterCity = false;
};

/**
 * What happens to the player, as the city's own rules have it (server/live/play.mjs): the page's
 * police, ambulance, hearings, talk and sound are run by the sidecar, and this shows them. Each
 * snapshot's ``play`` part is read (Read) and drawn between: sounds played where they are at the
 * loudness they are heard at, coming in and going out; people's recorded lines; the doors, stretcher and
 * light bars as boxes; captions, picks and cards on the HUD; and the player walked, turned and
 * posed while someone else has hold of them. What the player does goes back (Act).
 */
UCLASS(NotPlaceable, Transient)
class KERBSIDEWORLD_API AKerbsidePlay : public AActor
{
    GENERATED_BODY()
    friend class UKerbsideRace;   // (puts you in your car at the line: KerbsideRace.cpp)
    friend struct FKerbsideRaceLook;
public:
    AKerbsidePlay();
    static AKerbsidePlay* In(const UWorld* World);

    UPROPERTY() TObjectPtr<AKerbsideLiveCity> City;
    UPROPERTY() TObjectPtr<UMaterialInterface> BoxMaterial;

    void Read(const TSharedPtr<FJsonObject>& Play);
    /** Tell the sidecar what the player did: ``Fields`` are JSON members after "act". */
    void Act(const FString& What, const FString& Fields = FString());

    /** Enter: out of the car or off the bus, or into the nearest within ``WithinCm``. False: neither. */
    bool Use(float WithinCm);
    bool IsAway() const { return Driving.IsValid() || !Riding.IsEmpty(); }
    /** Someone has hold of the player: no steering of their own. */
    bool IsHeld() const;
    /** The same, but for a game of basketball, which is your own doing. */
    bool IsTaken() const { return bHeld; }
    bool IsInCourt() const { return Courthouse.IsValid(); }

    /** What is on the screen, and on ``Hud`` what of it can be clicked (KerbsidePhone.cpp). */
    void DrawOn(AKerbsideHUD* Hud, UCanvas* Canvas);
    /** One of its buttons, clicked. */
    void Pressed(const FString& What, const FString& Id);
    /** T: the phone out, with the mouse to press it, or away. */
    void PutPhone(bool bOut);
    /** Out of breath, or of the day's energy: no sprint, and with none of the second you go at SlowShare of a walk till you have eaten or slept. */
    bool IsSpent() const { return bSpent; }
    float SlowShare() const { return Slow; }
    /** The card of an arrest or a death is up. */
    bool IsCard() const { return !MomentKind.IsEmpty(); }
    /** The car, bus or taxi Enter would take: what it is and its box (UKerbsideChoices); false with none. */
    bool CarNear(struct FKerbsideTarget& Out) const;
    bool IsPhoneOut() const { return !Phone.Page.IsEmpty(); }
    /** Something is being said, or can be answered, at the foot of the screen. */
    bool IsTalk() const { return !LineText.IsEmpty() || !CaptionText.IsEmpty() || Hints.Num() > 0; }
    /** The wheel, while the phone is out: false if it is not. */
    bool ScrollPhone(float By);
    virtual void Tick(float DeltaSeconds) override;
    virtual void EndPlay(const EEndPlayReason::Type Reason) override;

    /** Something you can pick. ``N``, ``Say``, ``Gain``: your line for it and the number of its recording (0: none). */
    struct FHint { FString Id, Word; int32 N = 0; float Gain = 0.f; FString Say; };
    TArray<FHint> Hints;
    FString HintsWere;
    double HintsAt = -100.0;
    USoundWave* Wave(const FString& File);
    int32 SoundsPlaying() const { return Steady.Num(); }

    /** A line cut to a square of half-side ``Reach`` about nought; false if none of it is in there. */
    static bool CutToSquare(FVector2D& A, FVector2D& B, double Reach);
    /** The same for a box of half-sides ``Half``. */
    static bool CutToBox(FVector2D& A, FVector2D& B, const FVector2D& Half);
    /** A key while something is typed on the phone: ``Text`` as it then is. False when the key writes nothing. Pure. */
    static bool TypeKey(FString& Text, const struct FKey& Key, uint32 Letter, bool bShift, int32 Most = 40);
    /** Whether a page told of press ``Told`` may be shown, when ``Mine`` was the last press made, ``Since`` seconds ago. Pure. */
    static bool IsPageFor(int32 Told, int32 Mine, double Since) { return Told >= Mine || Since > 3.0; }
    /** Where the pointer to a place off the screen stands: inside ``Size`` less ``Edge``, on the side the place is. ``bBehind``: at your back. Pure. */
    static FVector2D HoldOnScreen(const FVector2D& At, bool bBehind, const FVector2D& Size, double Edge);
    /** A key pressed while the phone's search line is typed in (true: it was the phone's, nobody else has it). */
    bool PhoneKeyDown(const struct FKeyEvent& Key);
    bool IsTyping() const { return bTyping; }
    /** The search line left: what was found stays. */
    void EndTyping(bool bTell = true);
    /** (For a tour: words typed at once.) */
    void TypeWords(const FString& Text);
    /** Where words ``Wide`` across that end at ``Low`` begin on a screen ``W`` across: in its middle, or beside the map in the corner where that would lie on it. */
    static float FootX(const UWorld* World, float W, float Wide, float Low);
    /** How far from the left the foot of the screen is free (pixels). */
    static float FootLeft(const UWorld* World);
    /** The pointer is out and on the map in the corner. */
    bool IsOnMap(const FVector2D& Pointer) const;

private:
    struct FNote { FString Text; double At = 0.0; int32 Again = 0; };
    /** Said on screen; one that is up already stays longer. */
    void Note(const FString& Text);
    struct FPlaying { TWeakObjectPtr<UAudioComponent> Sound; FString File; float Gain = 0.f, Rate = 1.f; FVector At = FVector::ZeroVector; bool bPlaced = false, bSeen = false, bLoop = false; };
    struct FBoxAt { FVector From = FVector::ZeroVector, To = FVector::ZeroVector, Size = FVector::OneVector; float YawFrom = 0.f, YawTo = 0.f; double At = 0.0; bool bSeen = false; TWeakObjectPtr<UStaticMeshComponent> Part; };

    TArray<TPair<int32, FNote>> Notes;
    FString LineName, LineText, CaptionName, CaptionText, CaptionTag, MomentKind, MomentTitle;
    TArray<FString> MomentLines;
    bool bLineMe = false;
    int32 MomentNumber = 0;
    double MomentAt = 0.0;
    float Health = -1.f, Stamina = -1.f, Energy = -1.f, Slow = 1.f;
    bool bSpent = false, bLow = false;

    /** The phone (server/live/phone.mjs): what is on its screen, and what of it can be pressed (an Id). */
    struct FPhoneRow { FString Id, Text, Sub, Value, Tone, Icon; FLinearColor Tint = FLinearColor::Gray; bool bStrong = false, bMe = false, bHead = false, bNote = false, bMore = false, bPick = false, bHalf = false; float Bar = -1.f, Most = 100.f; TArray<FKerbsideAxis> Axes; };
    /** A message just in: whose it is, their picture, and how it starts. */
    struct FMail { int32 Number = -1; FString Name, Icon, Text; bool bAnswer = false; double At = -100.0; };
    struct FPhoneButton { FString Id, Word, Icon; FLinearColor Tint = FLinearColor::Gray; bool bOn = false, bOff = false; };
    struct FPhoneApp { FString Id, Name, Icon; FLinearColor Tint = FLinearColor::Gray; int32 Badge = 0; };
    struct FPhone
    {
        FString Page, Key, Title, Time, Date, CardSmall, CardBig, CardSub, CardIcon, SearchHint, SearchText;
        FLinearColor Colour = FLinearColor::Gray, CardTint = FLinearColor::Gray;
        int32 Depth = 0, Version = -1;
        bool bBack = false, bChat = false, bMap = false, bSearch = false, bSearchOn = false;
        TArray<FPhoneButton> Chips, Buttons;
        TArray<FPhoneRow> Rows;
        TArray<FPhoneApp> Apps;
        TArray<FKerbsideMapLine> Lines;
        TArray<FKerbsideMapPin> Pins;
        TArray<FVector2D> Route;
        double Reach = 26000.0;
    };
    FPhone Phone;
    FMail Mail;
    /** Cars you sold: left where they stand, and no longer yours to get into. */
    TSet<FString> Sold;
    FString PhoneKey, PressedId, Typed, Toast;
    float PhoneScroll = 0.f, PhoneScrollTo = 0.f;
    double PhoneTold = -10.0, PressedAt = -10.0, SlidAt = -10.0, ToastAt = -100.0, AskedAt = -10.0, AgainAt = -10.0;
    //: How far down each page was left.
    TMap<FString, float> Scrolled;
    //: Each press has a number, and a page told before the city heard it is not shown again (IsPageFor).
    int32 PressN = 0;
    float SlideFrom = 1.f;
    bool bPhoneOut = false, bCityHeard = false, bWaiting = false, bToastGood = true, bTyping = false;
    TSharedPtr<class IInputProcessor> Typist;
    /** The way the phone shows you over the street (phone-maps.mjs Guide). */
    struct FWay { FString Name, Words, Left, Turn, Icon; FVector2D To = FVector2D::ZeroVector; FLinearColor Tint = FLinearColor::Gray; };
    FWay Way;
    /** The phone's pictures and round corners (KerbsideIcons), each made once at the size it is drawn. */
    UPROPERTY() TMap<FString, TObjectPtr<class UTexture2D>> Pictures;

    /** The map in the corner, with the two bars under it. */
    friend class FKerbsideCornerMap;
    friend class UKerbsideWho;      // (its panel is drawn with the same pictures)
    friend class UKerbsideMenu;     // (and this one's)
    friend class UKerbsideVault;
    friend class UKerbsideTutorial;
    friend class UKerbsideHomeEditor;
    friend class UKerbsideKitchen;
    TSharedPtr<class FKerbsideCornerMap> Corner;
    //: How far down what is on the screen may stand in its middle (pixels): under that is the map.
    float FootTop = 1.0e6f;

    bool bHeld = false, bHidden = false;
    int32 Placed = -1;
    //: Blows the city has struck for you (picked in a talk): each is seen once. -1: not heard yet.
    int32 Swung = -1;
    /** When X was last pressed for a blow (s). */
    double StruckAt = -10.0;
    double PutOutAt = 0.0;

    TMap<FString, FPlaying> Steady;
    TSet<int32> Heard, Said;
    UPROPERTY() TMap<FString, TObjectPtr<USoundWave>> Waves;
    TSet<FString> Fetching, Missing;
    TMap<int32, TWeakObjectPtr<UAudioComponent>> Voices;
    //: Broken off before their recording came: never played late. And the last line of each speaker.
    TSet<int32> Hushed;
    TMap<FString, int32> LastOf;
    //: Recordings here before they are said (what you may pick, what will be answered), and those on their way.
    TMap<int32, TArray<uint8>> Ready;
    TSet<int32> Asking;
    //: To be said as soon as it is here: where, how loud, and how far on it was (s) at that moment.
    struct FDue { FVector At = FVector::ZeroVector; float Gain = 0.f, Late = 0.f; double From = 0.0; int32 Tries = 0; };
    TMap<int32, FDue> Due;
    //: Your own lines, said the moment you picked them: the city tells of them a little later.
    TSet<int32> Mine;
    FString MineText;
    double MineAt = -10.0;
    void FetchLine(int32 Number);
    void BeginLine(int32 Number, const FVector& At, float Gain, float Late);
    //: What there was to pick when you picked: gone at once, and not put up again by a snapshot from before it.
    TArray<FString> PickedFrom;
    double PickedAt = -10.0;
    UPROPERTY() TObjectPtr<USoundAttenuation> Placement;
    FStreamableManager Streamable;

    TMap<FString, FBoxAt> Boxes;
    UPROPERTY() TArray<TObjectPtr<UStaticMeshComponent>> BoxPool;
    TArray<TWeakObjectPtr<UStaticMeshComponent>> BoxFree;

    TWeakObjectPtr<AActor> Courthouse;
    TWeakObjectPtr<AKerbsideCar> Driving;
    TArray<TWeakObjectPtr<AKerbsideCar>> Left;
    TWeakObjectPtr<AKerbsideWalker> Walker;
    FString Riding, RidingKind;
    FVector RideFrom = FVector::ZeroVector;
    double RideCm = 0.0, UsedAt = -10.0;

    void ReadYou(const TSharedPtr<FJsonObject>& You);
    void ReadSounds(const TSharedPtr<FJsonObject>& Sounds);
    void ReadVoices(const TSharedPtr<FJsonObject>& Play);
    /** The sidecar told who you are to look at: your own lines have a woman's voice and a man's (server/live/voices.mjs PLAYERS). */
    void TellSelf();
    FString ToldSelf;
    double ToldSelfAt = 0.0;
    void ReadBoxes(const TSharedPtr<FJsonObject>& Play);
    void ReadCourt(const TSharedPtr<FJsonObject>& Court);
    void ReadPhone(const TSharedPtr<FJsonObject>& Told, bool bAnswer = false, bool bElse = false);
    void ReadWay(const TSharedPtr<FJsonObject>& Told);
    void DrawWay(AKerbsideHUD* Hud, UCanvas* Canvas);
    /** Your chair in the courtroom, and what Enter does there (KerbsideCourt.cpp). */
    void DrawCourt(AKerbsideHUD* Hud, UCanvas* Canvas);
    /** Told to the city with a number of its own; its answer is the page, and what came of it. */
    void AskPhone(const FString& What, const FString& Fields, bool bWait = true);
    void SayOnPhone(const FString& Text, bool bGood);
    void BeginTyping();
    void DropTypist();
    class UTexture2D* Picture(const FString& Name, int32 Pixels);
    void TellTyped(bool bOn);
    void Tap();
    void DrawPhone(AKerbsideHUD* Hud, UCanvas* Canvas);
    void ReadMail(const TSharedPtr<FJsonObject>& Told);
    void DrawMail(UCanvas* Canvas);
    void OfferPeople(AKerbsideHUD* Hud) const;
    UAudioComponent* PlayAt(USoundWave* Sound, const TSharedPtr<FJsonObject>& O, float Gain, float Rate, bool bPlaced, const FVector& At);
    /** One line broken off, whether it is being heard or still on its way. */
    void Hush(int32 Number, float Seconds = .05f);
    void SayLine(int32 Number, TConstArrayView<uint8> Ulaw, const FVector& At, float Gain);
    /** Picked: your line said now, if its recording is here. Its number, or 0. */
    int32 SayMine(const FString& HintId);
    void Keys();
    void LeaveCar();
    void LeaveBus();
    AKerbsideWalker* Me() const;
};
