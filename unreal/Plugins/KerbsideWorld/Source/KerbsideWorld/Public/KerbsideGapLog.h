#pragma once

#include "CoreMinimal.h"

/**
 * "Kerbside.GapLog 1": every moment somebody could be kept waiting is a line in the log, with the seconds since the last key (docs/232-body.md):
 * a blow (key, begun, landed, the other reacts, yours again, you move), a talk (key, your line, their answer, the choices). Not in the published game.
 */
struct KERBSIDEWORLD_API FKerbsideGapLog
{
#if UE_BUILD_SHIPPING
    static constexpr bool On() { return false; }
    static void Key(const FString&) {}
    static void Tell(const FString&) {}
#else
    static bool On();
    /** A key that does something to somebody: the time is counted from it. */
    static void Key(const FString& What);
    static void Tell(const FString& What);
#endif
};
