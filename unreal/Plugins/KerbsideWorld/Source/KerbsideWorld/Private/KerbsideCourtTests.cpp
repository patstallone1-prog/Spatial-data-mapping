#include "KerbsideCourt.h"
#include "KerbsideFramePace.h"
#include "Misc/AutomationTest.h"

#if WITH_DEV_AUTOMATION_TESTS

// The courthouse's doors (KerbsideCourt.cpp): the two leaves of a doorway meet in its middle, and both turn the same way.
IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideCourtTest, "Kerbside.Court", EAutomationTestFlags::EditorContext | EAutomationTestFlags::ProductFilter)
bool FKerbsideCourtTest::RunTest(const FString&)
{
    for (const bool bAcross : { true, false })
    {
        const FVector Middle(220.0, 3370.0, 0.0);
        const FVector2D Into = bAcross ? FVector2D(1.0, 0.0) : FVector2D(0.0, 1.0);
        const TArray<FKerbsideDoorLeaf> Two = AKerbsideCourthouse::LeavesFor(Middle, bAcross, 249.f, 2);
        if (!TestEqual(TEXT("A wide doorway has two leaves"), Two.Num(), 2)) return false;
        for (const FKerbsideDoorLeaf& L : Two)
        {
            const float Rad = FMath::DegreesToRadians(L.Yaw), Turned = FMath::DegreesToRadians(L.Yaw + L.Swing * 60.f);
            const FVector2D End = FVector2D(L.Hinge) + FVector2D(FMath::Cos(Rad), FMath::Sin(Rad)) * L.WidthCm;
            TestTrue(TEXT("Shut, it reaches the middle"), FVector2D::Distance(End, FVector2D(Middle)) < 1.0);
            TestTrue(TEXT("Opened, it is on the far side"), FVector2D::DotProduct(FVector2D(FMath::Cos(Turned), FMath::Sin(Turned)), Into) > .8);
        }
    }
    for (int32 Step = 0; Step < UKerbsideFramePace::Steps; ++Step)
        TestEqual(FString::Printf(TEXT("The room's soft light at pace step %d"), Step), AKerbsideCourthouse::SoftNext(.5f, Step, 1.f), Step >= 4 ? 1.f : 0.f);
    TestEqual(TEXT("It comes in a second: half of it after half of one"), AKerbsideCourthouse::SoftNext(0.f, 4, .5f), .5f);
    TestEqual(TEXT("and goes in one"), AKerbsideCourthouse::SoftNext(1.f, 3, .25f), .75f);
    TArray<FKerbsideCourtDoor> Doors; Doors.SetNum(2);
    Doors[0].bGate = true; Doors[1].Door.At = FVector(200.0, 0.0, 0.0);
    TestEqual(TEXT("Enter is for a door, not for the gate"), AKerbsideCourthouse::DoorAt(Doors, FVector::ZeroVector, 230.f), 1);
    TestEqual(TEXT("and for none out of reach"), AKerbsideCourthouse::DoorAt(Doors, FVector(-900.0, 0.0, 0.0), 230.f), static_cast<int32>(INDEX_NONE));
    return true;
}

#endif
