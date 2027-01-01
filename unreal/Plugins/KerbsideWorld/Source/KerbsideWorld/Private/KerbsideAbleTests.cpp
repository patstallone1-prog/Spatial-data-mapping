#include "CanvasItem.h"
#include "CanvasTypes.h"
#include "Dom/JsonObject.h"
#include "KerbsideAble.h"
#include "KerbsideBike.h"
#include "KerbsideClimb.h"
#include "KerbsideJump.h"
#include "KerbsidePolygon.h"
#include "KerbsideWorldActors.h"
#include "Misc/AutomationTest.h"

#if WITH_DEV_AUTOMATION_TESTS

/** The phone's figure: every name whole, none over another or over the figure, each at its own axis, and nothing drawn outside the page. */
IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsidePolygonTest, "Kerbside.Polygon", EAutomationTestFlags::EditorContext | EAutomationTestFlags::ProductFilter)
bool FKerbsidePolygonTest::RunTest(const FString&)
{
    using namespace KerbsidePolygon;
    const TArray<TArray<FString>> Figures = {
        { TEXT("Strength"), TEXT("Endurance"), TEXT("Coordination"), TEXT("Balance"), TEXT("Agility") },
        { TEXT("Running"), TEXT("Sprinting"), TEXT("Jumping"), TEXT("Climbing"), TEXT("Swimming"), TEXT("Cycling"), TEXT("Basketball") },
        { TEXT("Driving"), TEXT("Cooking"), TEXT("Handiwork"), TEXT("Customer service"), TEXT("Negotiation"), TEXT("Lock picking") },
        { TEXT("One"), TEXT("Two"), TEXT("Three") },
    };
    for (const TArray<FString>& Words : Figures)
    {
        TArray<FKerbsideAxis> Axes; for (const FString& W : Words) Axes.Add({ W, W, 10.f, false });
        const int32 N = Axes.Num();
        const FLaid L = Lay(Axes, 342.f, [](const FString& W) { return W.Len() * 8.4f; });
        TestTrue(FString::Printf(TEXT("%d axes: large enough to read (%.0f)"), N, L.Radius), L.Radius >= 70.f && L.Names.Num() == N);
        for (int32 I = 0; I < N; ++I)
        {
            const FBox2D& At = L.Names[I].At;
            TestTrue(Words[I] + TEXT(" is whole on its card"), At.Min.X >= 5.0 && At.Max.X <= 337.0 && At.Min.Y >= -.01 && At.Max.Y <= L.High + .01);
            TestTrue(Words[I] + TEXT(" is clear of the figure"), Apart(At, L.Mid, L.Radius, N) >= 5.0);
            for (int32 J = 0; J < I; ++J) TestFalse(Words[I] + TEXT(" is not over ") + Words[J], At.Intersect(L.Names[J].At));
            const FVector2D End = L.Mid + Way(I, N) * L.Radius;
            for (int32 J = 0; J < N; ++J) if (J != I) TestTrue(Words[I] + TEXT(" stands at its own axis"), FVector2D::Distance(At.GetCenter(), End) < FVector2D::Distance(At.GetCenter(), L.Mid + Way(J, N) * L.Radius));
        }
        // A press on a name or a dot is that axis, at any value.
        for (const float V : { 0.f, 10.f, 55.f, 100.f }) for (int32 I = 0; I < N; ++I)
        {
            const auto Mine = Hits(L, I, N, V, 100.f);
            TestTrue(TEXT("The name can be pressed"), Mine[0].IsInside(L.Names[I].At.GetCenter()));
            for (int32 J = 0; J < N; ++J) if (J != I) TestFalse(TEXT("and not for another"), Hits(L, J, N, V, 100.f)[1].IsInside(L.Names[I].At.GetCenter()));
        }
    }
    TestTrue(TEXT("The first axis is up"), Way(0, 5).Equals(FVector2D(0.0, -1.0), 1e-6));
    TestTrue(TEXT("Nothing is not the very middle; all of it is the outer ring"), Along(0.f, 100.f) > .1f && Along(100.f, 100.f) == 1.f && Along(400.f, 100.f) == 1.f && Along(20.f, 100.f) > Along(10.f, 100.f));
    // Cut where the page ends: the same colour at the cut, and the same ground covered as there is inside.
    FCanvasUVTri T; T.V0_UV = T.V1_UV = T.V2_UV = FVector2D::ZeroVector; T.V0_Color = T.V1_Color = T.V2_Color = FLinearColor::Red;
    T.V0_Pos = FVector2D(0.0, 0.0); T.V1_Pos = FVector2D(100.0, 0.0); T.V2_Pos = FVector2D(0.0, 100.0);
    TArray<FCanvasUVTri> Tris{ T }; Cut(Tris, 20.0, 60.0);
    double Area = 0.0;
    for (const FCanvasUVTri& Q : Tris)
    {
        Area += FMath::Abs((Q.V1_Pos.X - Q.V0_Pos.X) * (Q.V2_Pos.Y - Q.V0_Pos.Y) - (Q.V1_Pos.Y - Q.V0_Pos.Y) * (Q.V2_Pos.X - Q.V0_Pos.X)) * .5;
        for (const FVector2D& V : { Q.V0_Pos, Q.V1_Pos, Q.V2_Pos }) TestTrue(TEXT("Inside the page"), V.Y >= 20.0 - 1e-6 && V.Y <= 60.0 + 1e-6);
    }
    TestTrue(TEXT("All that is inside is still there"), FMath::IsNearlyEqual(Area, 2400.0, .01));
    Tris = { T }; Cut(Tris, 200.0, 300.0); TestEqual(TEXT("Nothing of what is outside"), Tris.Num(), 0);
    return true;
}

/** What you are able to do: nothing told is 1.3.0's play to the number, and whatever is told stays within what the streets and the fences are made for. */
IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideAbleTest, "Kerbside.Able", EAutomationTestFlags::EditorContext | EAutomationTestFlags::ProductFilter)
bool FKerbsideAbleTest::RunTest(const FString&)
{
    const FKerbsideFactors None = FKerbsideFactors::From(nullptr);
    for (const float One : { None.Run, None.Sprint, None.Start, None.Turn, None.Jump, None.Climb, None.Swim, None.Dive, None.Bike, None.BikeTurn, None.BikeBrake, None.Rough, None.Brake, None.Steer }) TestEqual(TEXT("As everybody begins"), One, 1.f);
    TestTrue(TEXT("and so the jump and the climb"), None.Keeps == FKerbsideJump::Keeps && None.ReachCm == 0.f && None.bSink);
    TSharedPtr<FJsonObject> Wild = MakeShared<FJsonObject>();
    for (const TCHAR* Key : { TEXT("run"), TEXT("sprint"), TEXT("reach"), TEXT("bike"), TEXT("jump"), TEXT("keeps") }) Wild->SetNumberField(Key, 900.0);
    Wild->SetBoolField(TEXT("sink"), false);
    const FKerbsideFactors Most = FKerbsideFactors::From(Wild);
    TestTrue(TEXT("Never so fast that the streets do not load"), AKerbsideWalker::SprintCmPerSecond * Most.Sprint < 560.f && UKerbsideBike::RoadCm * Most.Bike < 1000.f);
    TestTrue(TEXT("Never higher than fences are built for"), UKerbsideClimb::Highest(false) + Most.ReachCm < 290.f && Most.Jump <= 1.15f);
    TestFalse(TEXT("Out of breath you do not sink"), Most.bSink);
    TestTrue(TEXT("A full leap keeps your pace"), FMath::IsNearlyEqual(FKerbsideJump::PaceAt(400.f, FKerbsideJump::RunS, Most.Keeps), 400.f, .01f));
    FKerbsideLedge Wall; Wall.Rise = 270.f; Wall.Thick = 4.f; Wall.bBeyond = true; Wall.Edge = FVector(60.0, 0.0, 270.0); Wall.Beyond = FVector(95.0, 0.0, 0.0);
    TestTrue(TEXT("A wall too high for a beginner"), UKerbsideClimb::Decide(Wall) == EKerbsideClimb::None);
    TestTrue(TEXT("is not for one who has learned"), UKerbsideClimb::Decide(Wall, 12.f) == EKerbsideClimb::Over);
    TestTrue(TEXT("A word comes and goes in two seconds"), UKerbsideAble::Seen(0.f, false) == 0.f && UKerbsideAble::Seen(.8f, false) == 1.f && UKerbsideAble::Seen(1.95f, false) == 0.f);
    TestTrue(TEXT("Each over the one that is there, and under it again once that has gone"), UKerbsideAble::LiftFor(36.f, {}) == 0.f && UKerbsideAble::LiftFor(90.f, { FVector2f(0.f, 36.f) }) == 36.f && UKerbsideAble::LiftFor(36.f, { FVector2f(36.f, 90.f) }) == 0.f && UKerbsideAble::LiftFor(90.f, { FVector2f(36.f, 90.f) }) == 126.f);
    TestTrue(TEXT("An unlock stays twice as long"), UKerbsideAble::Seen(3.f, true) == 1.f && UKerbsideAble::Seen(4.4f, true) == 0.f);
    return true;
}

#endif
