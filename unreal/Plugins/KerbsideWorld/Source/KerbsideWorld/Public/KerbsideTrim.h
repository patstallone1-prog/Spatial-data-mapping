#pragma once

#include "CoreMinimal.h"

/** What is going on, for the moment to be judged by. */
struct FKerbsideMoment
{
    float Calm = 0.f;           // seconds since a square came or went, a file was read, or the player went faster than a walk
    float SinceTrim = 1.e6f;    // seconds since the last one
    bool bGone = false;         // squares have gone since the last one
    bool bPhone = false;        // the phone was taken out since the last one
    bool bAway = false;         // another program is in front
    bool bAwayDone = false;     // and this was done for it already
};

/**
 * Gives the Mac back memory the game no longer uses, at moments when nobody would see it (docs/195-memory-trim.md). Never while
 * something is read or the player drives. One step a frame, each timed: one that holds the picture for longer than MostMs is
 * after that done only while another program is in front.
 *
 * ``-KerbsideNoTrim`` leaves it all out. ``-KerbsideMemory`` writes what the game holds, before and after each trim and every
 * half minute (every five seconds in a car, with the frames of that time), to Saved/Logs/KerbsideMemory.csv, in a Shipping build too (which writes no other log).
 */
struct KERBSIDEWORLD_API FKerbsideTrim
{
    static constexpr float MostMs = 5.f;
    static constexpr float CalmSeconds = 3.f, EverySeconds = 45.f;

    /** Why to do it now, or none. Pure. */
    static const TCHAR* Due(const FKerbsideMoment& Now);

    void Begin();
    /** ``Tiles``: squares that came or went in this frame; ``Gone`` of them went. */
    void Tick(class UWorld& World, float Seconds, int32 Tiles, int32 Gone);

private:
    enum EStep : uint8 { Clear, Allocator, Spare, Say, Done };
    void Run();
    void Write(const TCHAR* What, float Before, const FString& Steps) const;
    static float FootprintMB();

    FKerbsideMoment Now;
    uint8 Step = Done;
    bool bTooLong[Done] = {};
    bool bOff = false, bWrite = false, bPhoneWas = false, bFirst = true;
    float Wait = 0.f, SinceLine = 0.f, Before = 0.f;
    double From = 0.0, FrameAt = 0.0;
    /** Since the last line: how smooth it was and how fast one went. */
    struct FFrames { int32 Count = 0, Over100 = 0; float LongestMs = 0.f, FastestCm = 0.f; };
    FFrames Frames;
    FVector Last = FVector::ZeroVector;
    const TCHAR* Why = nullptr;
    FString Steps, File;
};
