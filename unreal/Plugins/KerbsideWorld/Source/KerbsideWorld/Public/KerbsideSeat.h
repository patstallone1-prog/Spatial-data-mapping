#pragma once

#include "CoreMinimal.h"
#include "KerbsideMoves.h"

class AKerbsideWalker;
class UKerbsideGaitAnim;

/** A seat as it stands in the world (cm): where the hips of whoever sits on it are, on the floor under them; the way it looks; how
 *  high it is, and how far before the hips it ends (server/live/seats.mjs seatShape). */
struct FKerbsideSeatPlace
{
    FVector At = FVector::ZeroVector;
    float Yaw = 0.f, HighCm = 45.f, FrontCm = 20.f;
    /** chair, sofa, bench, stool. */
    FName Kind;
    /** A table stands over the knees: one sits down from the side of it, and turns. */
    bool bTable = false;
    /** One has to sit here (your chair in court): down on to it whatever stands about. */
    bool bMust = false;
};

/** What makes a captured way down, up, or sat, fit this seat (tools/moves/sit.py ``warped`` is the same, and is measured on real bodies):
 *  the hips go to its height as far as they have gone down in the capture; the feet stay on the floor, or go up on a stool's rung one
 *  after the other; hands that lie on a thigh stay on it. */
struct KERBSIDEWORLD_API FKerbsideSeatWarp
{
    enum class EPart : uint8 { None, Down, Sits, Up };
    EPart Part = EPart::None;
    /** The seat over the floor and the hips over the seat, in the body's own size (m). */
    float High = .45f, Under = .16f;
    /** How long they have sat (s), for the second foot. */
    float Sat = 0.f;
    bool bRung = false;
    /** The body is put up on its shoes' soles already; else the feet are lifted by as much. */
    bool bOnSoles = false;
    /** How high the hips and the ankles are standing, and sat, in the capture on this body (m). */
    float HipsStood = 1.f, HipsSat = .55f, AnkleStood[2] = { .1f, .1f }, AnkleSat[2] = { .1f, .1f }, Seconds = 1.f;
    static FKerbsideSeatWarp For(const FKerbsideMoves& Book, const FKerbsideWear& Wear, const FKerbsideMove& Move, EPart Part, float High, float Under, float SoleM = 0.f);
    void Apply(const FKerbsideMoves& Book, const FKerbsideWear& Wear, FKerbsideTurns& Pose, float T) const;
    bool IsOn() const { return Part != EPart::None; }
    static constexpr float UnderLeast = .13f, UnderMost = .172f, RungFrom = .58f, RungLeast = .12f;
};

/**
 * Sitting down, being sat, and getting up (docs/213-body.md): a few steps of your own to where the captured way down begins, down on to
 * the seat as it really is, and up again on a side that is free. Before it, who or what is in the way: whoever can walk is given
 * the time to step aside; for what cannot, you are told, and stay as you are.
 */
struct KERBSIDEWORLD_API FKerbsideSeating
{
    enum class EStep : uint8 { None, Asks, Comes, Turns, Down, Sits, AsksUp, Up, Clears };
    enum class EWay : uint8 { Front, Right, Left };

    /** False: this body has no such moves (it is sat down the old way, AKerbsideWalker::SitOn). */
    bool Sit(AKerbsideWalker* Me, const FKerbsideSeatPlace& Where);
    /** A frame of it; false once it is over and you stand. */
    bool Step(AKerbsideWalker* Me, float Dt, bool bKeys);
    /** Up, on your own feet. */
    void GetUp();
    /** Let go of at once, where there is room to stand. */
    void Drop(AKerbsideWalker* Me);
    /** One of the library's shown while you sit (SitEat, SitDrink): true if it is. */
    bool Does(AKerbsideWalker* Me, FName Act);
    bool IsOn() const { return Now != EStep::None; }
    bool IsDown() const { return Now == EStep::Sits; }
    /** Why you did not sit down: taken, person, thing, reach; said once. */
    FString TakeWhy() { FString Out = MoveTemp(Why); Why.Reset(); return Out; }
    /** Somebody who is asked to step aside: from what, and how far. */
    bool RoomFor(const FString& Person, FVector2D& Middle, float& Room) const;

    // ---- pure, for the tests ------------------------------------------------------------------------------
    /** Where the captured way down begins (on the floor) for the hips to end on the seat, and which way one faces there. */
    struct FStart { FVector2D At = FVector2D::ZeroVector; float Yaw = 0.f; };
    static FStart StartFor(const FKerbsideMoves& Book, const FKerbsideMove& Down, const FKerbsideSeatPlace& Seat, double UnitCm);
    /** And where the captured way up ends. */
    static FStart EndFor(const FKerbsideMoves& Book, const FKerbsideMove& Up, const FKerbsideSeatPlace& Seat, double UnitCm);
    static FName MoveFor(const FKerbsideSeatPlace& Seat, EWay Way, FKerbsideSeatWarp::EPart Part);
    /** The ways on to it or off it, the best first: never first through a table. */
    static TArray<EWay, TInlineAllocator<3>> WaysFor(bool bTable, EWay Came);
    /** The ways round a seat to a place beside or before it: by these corners, each to be looked at for room. */
    static TArray<TArray<FVector2D, TInlineAllocator<3>>, TInlineAllocator<6>> RoundFor(const FKerbsideSeatPlace& Seat, const FVector2D& To);
    /** How long whoever can walk is waited for (s), and how fast the small steps are (cm/s). */
    static constexpr float WaitsS = 2.5f, WaitsUpS = 1.5f, StepCm = 150.f, ReadyCm = 42.f;

private:
    enum class EFound : uint8 { Free, Person, Taken, Thing, Reach };
    EFound LookAt(AKerbsideWalker* Me, const FStart& To, bool bWalks);
    bool IsClear(AKerbsideWalker* Me, const FVector2D& From, const FVector2D& To, float Radius) const;
    void Choose(AKerbsideWalker* Me, float Dt);
    void Rise(AKerbsideWalker* Me, float Dt);
    void Begin(AKerbsideWalker* Me, UKerbsideGaitAnim* Gait, FKerbsideSeatWarp::EPart Part, float MixFor);
    void Put(AKerbsideWalker* Me, const FVector2D& At, float Yaw, float Dt);
    void See(AKerbsideWalker* Me, UKerbsideGaitAnim* Gait, float Dt);
    void Refuse(AKerbsideWalker* Me, const TCHAR* Because);

    EStep Now = EStep::None;
    EWay Way = EWay::Front;
    FKerbsideSeatPlace Seat;
    FKerbsideSeatWarp Warp;
    FStart Start;
    const FKerbsideMove* Move = nullptr;
    const FKerbsideMove* Extra = nullptr;
    TArray<FVector2D, TInlineAllocator<4>> Path;
    TSet<FString> Movers;
    TArray<TWeakObjectPtr<AActor>> Folk;
    FVector2D At = FVector2D::ZeroVector, From = FVector2D::ZeroVector, Clear = FVector2D::ZeroVector;
    float Yaw = 0.f, FloorZ = 0.f, For = 0.f, Waited = 0.f, Since = 0.f, Unit = 86.f, Under = .16f, Eyes = 74.5f, EyesGo = 0.f, EyesAhead = 0.f, HeadStood = 0.f, HeadAhead = 0.f;
    bool bKeysUp = false, bUp = false, bEyes = false, bReady = false;
    FString Why;
};
