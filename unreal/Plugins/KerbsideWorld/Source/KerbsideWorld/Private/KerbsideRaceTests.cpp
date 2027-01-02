#include "Dom/JsonObject.h"
#include "KerbsideRace.h"
#include "KerbsideWorldActors.h"
#include "Misc/AutomationTest.h"

#if WITH_DEV_AUTOMATION_TESTS

/** What a race goes by on the screen and in the street, without a world (docs/222-racing.md). */
IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideRaceTest, "Kerbside.Race", EAutomationTestFlags::EditorContext | EAutomationTestFlags::ProductFilter)
bool FKerbsideRaceTest::RunTest(const FString&)
{
    // The clock and your place, as they are written.
    TestEqual(TEXT("Nothing yet"), UKerbsideRace::Clock(0.0), FString(TEXT("0:00.0")));
    TestEqual(TEXT("A minute and a bit"), UKerbsideRace::Clock(62.44), FString(TEXT("1:02.4")));
    TestEqual(TEXT("Never a sixtieth second"), UKerbsideRace::Clock(119.99), FString(TEXT("1:59.9")));
    TestEqual(TEXT("Never under nothing"), UKerbsideRace::Clock(-3.0), FString(TEXT("0:00.0")));
    const TPair<int32, const TCHAR*> Places[] = { { 1, TEXT("1st") }, { 2, TEXT("2nd") }, { 3, TEXT("3rd") }, { 4, TEXT("4th") }, { 11, TEXT("11th") }, { 12, TEXT("12th") }, { 21, TEXT("21st") } };
    for (const auto& P : Places) TestEqual(FString::Printf(TEXT("Number %d"), P.Key), UKerbsideRace::Place(P.Key), FString(P.Value));

    // A ring of a hundred metres across, a point every two metres.
    constexpr int32 N = 157; constexpr double R = 5000.0;
    TArray<FVector2D> Ring; for (int32 I = 0; I < N; ++I) { const double A = I * UE_DOUBLE_TWO_PI / N; Ring.Emplace(FMath::Cos(A) * R, FMath::Sin(A) * R); }
    TestEqual(TEXT("Found anywhere on it"), UKerbsideRace::Nearest(Ring, true, Ring[90] * 1.02, -1, 0, 0), 90);
    TestEqual(TEXT("On over the line, from the end to the beginning"), UKerbsideRace::Nearest(Ring, true, Ring[3], N - 2, 20, 60), 3);
    TestEqual(TEXT("and back over it"), UKerbsideRace::Nearest(Ring, true, Ring[N - 4], 2, 20, 60), N - 4);
    TestEqual(TEXT("An open one ends where it ends"), UKerbsideRace::Nearest(Ring, false, Ring[3], N - 2, 20, 60), N - 1);
    TestEqual(TEXT("No line, no place on it"), UKerbsideRace::Nearest({}, true, FVector2D::ZeroVector, -1, 0, 0), static_cast<int32>(INDEX_NONE));
    // (Where the course comes by itself again, as in Lombard's crooked block: the part you are on, not the one that is nearer.)
    TArray<FVector2D> Fold; for (int32 I = 0; I <= 100; ++I) Fold.Emplace(I * 200.0, 0.0); for (int32 I = 100; I >= 0; --I) Fold.Emplace(I * 200.0, 500.0);
    TestEqual(TEXT("On the part you are on"), UKerbsideRace::Nearest(Fold, false, FVector2D(4000.0, 300.0), 19, 20, 60), 20);

    // How sharp it turns: one over its radius, to the right positive.
    TestTrue(TEXT("A ring's bend is its radius"), FMath::IsNearlyEqual(1.0 / UKerbsideRace::BendAt(Ring, true, 0, 2), R, R * .01));
    TestTrue(TEXT("A straight has none"), FMath::IsNearlyZero(UKerbsideRace::BendAt(Fold, false, 40, 3), 1e-9));

    // The strip: three hundred metres of it, narrower than a lane, and over the street by less than a tire is thick.
    TestTrue(TEXT("Far enough ahead to drive by"), UKerbsideRace::Pieces * UKerbsideRace::PieceCm >= 25000.f);
    TestTrue(TEXT("A strip, not a carpet"), UKerbsideRace::WideCm >= 40.f && UKerbsideRace::WideCm <= 90.f && UKerbsideRace::OverCm > 1.f && UKerbsideRace::OverCm < 4.f);

    // On a course the end of the map is looked for less far ahead, and never less far than it takes to stop.
    for (const float V : { 0.f, 500.f, 1000.f, 2000.f, 2800.f })
    {
        TestTrue(FString::Printf(TEXT("At %.0f cm/s less far than elsewhere"), V), UKerbsideRace::RaceStoppingCm(V) < AKerbsideWorldEdge::StoppingCm(V));
        TestTrue(FString::Printf(TEXT("At %.0f cm/s no wall is met that hard braking avoids"), V), UKerbsideRace::RaceStoppingCm(V) >= V * V / (2.f * 980.f));
    }
    // What hides him: a young tree and a parking meter, a grown tree by its trunk; not the ground, a wall, or a curb.
    {
        FBox Part(ForceInit);
        TestTrue(TEXT("a young tree"), UKerbsideRace::Hides(FBox(FVector(-70, -70, 0), FVector(70, 70, 380)), Part) && Part.GetSize().X > 100.0);
        TestTrue(TEXT("a parking meter"), UKerbsideRace::Hides(FBox(FVector(-9, -7, 0), FVector(9, 7, 150)), Part));
        TestTrue(TEXT("a grown tree: its trunk"), UKerbsideRace::Hides(FBox(FVector(-300, -300, 0), FVector(300, 300, 900)), Part) && Part.GetSize().X < 60.0);
        TestFalse(TEXT("the ground"), UKerbsideRace::Hides(FBox(FVector(-6400, -6400, -20), FVector(6400, 6400, 100)), Part));
        TestFalse(TEXT("a wall"), UKerbsideRace::Hides(FBox(FVector(-600, -10, 0), FVector(600, 10, 900)), Part));
        TestFalse(TEXT("a low thing"), UKerbsideRace::Hides(FBox(FVector(-60, -60, 0), FVector(60, 60, 45)), Part));
    }
    TestTrue(TEXT("a car you race drives on when it is bumped"), UKerbsideRace::IsRacer(TEXT("race:founder")));
    TestFalse(TEXT("one of the city's is pushed"), UKerbsideRace::IsRacer(TEXT("veh:12")));
    return true;
}

#endif
