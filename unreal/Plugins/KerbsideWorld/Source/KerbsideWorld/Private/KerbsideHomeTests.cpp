#include "Misc/AutomationTest.h"

#include "KerbsideHomeCuts.h"

#if WITH_DEV_AUTOMATION_TESTS
IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideOldRoomsTest, "Kerbside.Homes.OldRooms", EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)
bool FKerbsideOldRoomsTest::RunTest(const FString&)
{
    // An L: what is in its notch is the neighbor's.
    const TArray<FVector2D> L = {{0., 0.}, {1000., 0.}, {1000., 400.}, {400., 400.}, {400., 900.}, {0., 900.}};
    TestEqual(TEXT("in the long part"), UKerbsideHomeCuts::Within(L, FVector2D(700., 100.)), 100.);
    TestEqual(TEXT("in the notch"), UKerbsideHomeCuts::Within(L, FVector2D(450., 600.)), -50.);
    TestTrue(TEXT("on the shared wall it is neither"), FMath::Abs(UKerbsideHomeCuts::Within(L, FVector2D(1000., 200.))) < .001);
    TestEqual(TEXT("past the corner, as the crow flies"), UKerbsideHomeCuts::Within(L, FVector2D(-30., -40.)), -50.);
    return true;
}
#endif
