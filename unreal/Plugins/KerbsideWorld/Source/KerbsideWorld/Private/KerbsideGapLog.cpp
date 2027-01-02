#include "KerbsideGapLog.h"

#if !UE_BUILD_SHIPPING
#include "HAL/IConsoleManager.h"
#include "HAL/PlatformTime.h"

static TAutoConsoleVariable<int32> GapLogOn(TEXT("Kerbside.GapLog"), 0, TEXT("1: every moment one could be kept waiting in a blow or a talk, said in the log"));
namespace { double GapKeyAt = 0.0; FString GapKey; }

bool FKerbsideGapLog::On() { return GapLogOn.GetValueOnGameThread() != 0; }
void FKerbsideGapLog::Key(const FString& What)
{
    if (!On()) return;
    GapKeyAt = FPlatformTime::Seconds(); GapKey = What;
    UE_LOG(LogTemp, Display, TEXT("Kerbside gap: 0.000 key, %s"), *What);
}
void FKerbsideGapLog::Tell(const FString& What)
{
    if (On()) UE_LOG(LogTemp, Display, TEXT("Kerbside gap: %.3f after %s: %s"), FPlatformTime::Seconds() - GapKeyAt, GapKey.IsEmpty() ? TEXT("nothing") : *GapKey, *What);
}
#endif
