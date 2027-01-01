#include "KerbsideJump.h"
#include "KerbsideMoves.h"
#include "KerbsideWorldActors.h"
#include "Misc/AutomationTest.h"

#if WITH_DEV_AUTOMATION_TESTS

/** A jump's beginning: answered in the very frame, over in the time it may take, and left with three quarters of the pace. */
IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideJumpTest, "Kerbside.Jump", EAutomationTestFlags::EditorContext | EAutomationTestFlags::ProductFilter)
bool FKerbsideJumpTest::RunTest(const FString&)
{
    using J = FKerbsideJump;
    const float Run = AKerbsideWalker::SprintCmPerSecond, Walk = AKerbsideWalker::WalkCmPerSecond;
    TestTrue(TEXT("Standing, the knees take a quarter of a second"), J::BendFor(0.f) >= .25f && J::BendFor(0.f) <= .3f);
    TestTrue(TEXT("Out of a walk or a run, less"), J::BendFor(Walk) >= .15f && J::BendFor(Run) <= .2f);
    for (const float Pace : { Walk, Run })
    {
        TestTrue(TEXT("Begun at your own pace"), FMath::IsNearlyEqual(J::PaceAt(Pace, 0.f), Pace, .01f));
        TestTrue(TEXT("Left with 65 to 75 in the hundred of it"), J::PaceAt(Pace, J::RunS) >= Pace * .65f && J::PaceAt(Pace, J::RunS) <= Pace * .7501f);
        float Was = Pace;
        for (float T = .01f; T < .25f; T += .01f) { const float P = J::PaceAt(Pace, T); TestTrue(TEXT("Eased, never faster again"), P <= Was + .01f && Was - P < Pace * .03f); Was = P; }
        // Over a plank 40 cm high and 20 thick, with a body 48 cm broad, at 315 cm/s up.
        const float Over = 2.f * FMath::Sqrt(315.f * 315.f - 2.f * 980.f * 40.f) / 980.f;
        TestTrue(TEXT("Far enough for the planks of the first day"), J::PaceAt(Pace, J::RunS) * Over > 68.f);
    }
    FKerbsideMove M; M.JumpOff = .41f; M.JumpTop = .61f; M.JumpDown = .84f; M.Seconds = 1.37f;
    TestTrue(TEXT("The knees bend from the first frame on"), J::BendAt(M, 1.f / 60.f, J::StandS) > .02f && FMath::IsNearlyEqual(J::BendAt(M, J::StandS, J::StandS), M.JumpOff));
    TestTrue(TEXT("The flight begins where the push ended, and turns at the top"), FMath::IsNearlyEqual(J::FlightAt(M, 1.f), M.JumpOff) && FMath::IsNearlyEqual(J::FlightAt(M, 0.f), M.JumpTop));
    TestTrue(TEXT("However long the fall, they are not down before the ground"), J::FlightAt(M, -1.f) < M.JumpDown && FMath::IsNearlyEqual(J::FlightAt(M, -9.f), J::FlightAt(M, -1.f)));
    if (const FKerbsideMoves* Book = FKerbsideMoves::Get(); Book && Book->Find(TEXT("JumpStand")))
        for (const TCHAR* Id : { TEXT("JumpStand"), TEXT("JumpLeft"), TEXT("JumpRight") })
            if (const FKerbsideMove* Q = Book->Find(Id); TestNotNull(Id, Q)) TestTrue(TEXT("Off, at the top, down, and then some"), Q->JumpOff > .1f && Q->JumpTop > Q->JumpOff && Q->JumpDown > Q->JumpTop && Q->Seconds > Q->JumpDown + .2f);
    return true;
}

#endif
