#pragma once

#include "CoreMinimal.h"
#include "Subsystems/WorldSubsystem.h"
#include "KerbsideCrime.generated.h"

class AKerbsideHUD;
class FJsonObject;
class UCanvas;
struct FKerbsideDoor;

/**
 * Breaking in, as the player sees it (docs/174-crime-in-unreal.md): the bar of white stripes, the line
 * that crosses it and the key held on the white. The sidecar makes each bar and marks it
 * (server/live/play-crime.mjs); this runs the line, so that the key is read the moment it is pressed,
 * and sends when it was held. Whose door is locked is asked here by UKerbsideDoorways, whose car by
 * AKerbsidePlay.
 */
UCLASS()
class KERBSIDEWORLD_API UKerbsideCrime : public UTickableWorldSubsystem
{
    GENERATED_BODY()
public:
    virtual void Tick(float DeltaTime) override;
    virtual TStatId GetStatId() const override;

    /** The snapshot's ``play.crime``. */
    void Read(const TSharedPtr<FJsonObject>& Crime);
    void DrawOn(AKerbsideHUD* Hud, UCanvas* Canvas) const;

    /** The bar is up: Space is its key, and nobody walks. */
    bool IsBusy() const { return !State.IsEmpty(); }
    /** Nothing said by the city yet (no sidecar): nothing is locked. */
    bool IsHeard() const { return bHeard; }
    bool IsOpen(const FString& Id) const { return !bHeard || Opened.Contains(Id); }
    /** Asks for the bar at a car or a door. */
    void Try(const TCHAR* Kind, const FString& Id, const FString& Name, const TCHAR* Lock, const FVector& At);

    /** A door's name to the sidecar: its building and where it is. */
    static FString DoorId(const FKerbsideDoor& Door);
    /** Your own home's door, or one you have been let into. */
    bool IsLetIn(const FKerbsideDoor& Door) const;
    /** Another real player's home: nobody goes in while it is shut. */
    bool IsPlayers(const FKerbsideDoor& Door) const;
    /** A street door that does not just open: a home the city names, or a shop that is shut, not let into yet. */
    bool IsLocked(const FKerbsideDoor& Door, bool bShut = false) const;

    /** Where the line is so long after the bar came up: under 0 before it starts, past 1 when across. Pure. */
    static float LineAt(float Seconds, float LeadS, float CrossS) { return CrossS > 0.f ? (Seconds - LeadS) / CrossS : 2.f; }
    /** The number on the screen so long after the bar came up, counting down from ``From`` to 1 while the line waits; 0 for none. Pure. */
    static int32 CountAt(float Seconds, float LeadS, int32 From);
    /** The key down at ``From`` .. ``To`` along the bar, added to what was held: one hold goes on while it is kept down. Pure. */
    static void Hold(TArray<FVector2D>& Holds, float From, float To, bool bWasDown);
    /** The bar as far as ``Upto``, in pieces: X from, Y to, Z 1 on white, W 1 held. Pure. */
    static TArray<FVector4> Pieces(const TArray<FVector2D>& Stripes, const TArray<FVector2D>& Holds, float Upto);
    static FLinearColor ColourOf(bool bWhite, bool bHeld);

private:
    void Send();
    /** How much of the bar the line goes over in the time a hand is forgiven: the bar is filled so far behind it, in the colors it keeps. */
    float Behind() const { return CrossS > 0.f ? GraceS / CrossS : 0.f; }
    bool bHeard = false, bSent = false, bWasDown = false, bStopped = false;
    int32 Number = -1, OpenNumber = 0, Left = 0, CountFrom = 0;
    FString State, Name, Words, HomeBuilding, LastMiss;
    TMap<FString, FString> ShutHomes;
    bool bWon = false;
    float CrossS = 3.f, LeadS = 1.f, GraceS = .12f, Last = 0.f;
    double StartedAt = 0.0;
    /** How much of the white and of the black it takes (0..1). */
    FVector2D Need = FVector2D(.75, .8);
    TArray<FVector2D> Stripes, Holds;
    TSet<FString> Opened;
};
