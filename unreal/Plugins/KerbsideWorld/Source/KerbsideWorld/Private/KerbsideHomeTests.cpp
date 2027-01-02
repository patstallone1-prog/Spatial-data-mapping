#include "Misc/AutomationTest.h"

#include "KerbsideHomeCuts.h"
#include "KerbsideHomeLamps.h"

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

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideHomeLampsTest, "Kerbside.Homes.Lamps", EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)
bool FKerbsideHomeLampsTest::RunTest(const FString&)
{
    using L = UKerbsideHomeLamps;
    const FVector Feet(0., 0., 1000.);
    const TArray<FKerbsideHomeLamp> Lamps = {
        {FVector(300., 0., 1250.), 400.f, .9f, 1, 0}, {FVector(300., 0., 1550.), 400.f, .1f, 1, 1},        // your room, and the one over it
        {FVector(2000., 0., 1250.), 400.f, .2f, 2, 0}, {FVector(2100., 0., 1250.), 400.f, .8f, 2, 1}, {FVector(9000., 0., 1250.), 400.f, .1f, 3, 0}};
    TestEqual(TEXT("By day your own room alone"), L::Burning(Lamps, Feet, 1, .5f, 0.f), TArray<int32>({0}));
    TestEqual(TEXT("In the evening a neighbor's too, the early sleeper's not, nor one far off"), L::Burning(Lamps, Feet, 1, .5f, 1.f), TArray<int32>({0, 2}));
    TestTrue(TEXT("More at nine than at three"), L::ShareLit(21.f) > .4f && L::ShareLit(3.f) < .1f);
    TestEqual(TEXT("One comes in from nothing"), L::FromAfar(L::FarCm), 0.f);
    TestEqual(TEXT("and is whole when you are near"), L::FromAfar(1000.), 1.f);
    return true;
}
#endif
