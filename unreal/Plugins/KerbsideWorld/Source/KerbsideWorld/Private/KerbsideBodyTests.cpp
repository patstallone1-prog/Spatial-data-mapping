#include "KerbsideBite.h"
#include "KerbsideChoices.h"
#include "KerbsideClimb.h"
#include "KerbsideClimbFit.h"
#include "KerbsideJump.h"
#include "KerbsideMoves.h"
#include "KerbsideSeat.h"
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

/** A seat: which ways on to it, round it, and where one stands before the captured way down for the hips to end on it. */
IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideSeatTest, "Kerbside.Seat", EAutomationTestFlags::EditorContext | EAutomationTestFlags::ProductFilter)
bool FKerbsideSeatTest::RunTest(const FString&)
{
    using S = FKerbsideSeating; using EPart = FKerbsideSeatWarp::EPart;
    TestTrue(TEXT("From before it first"), S::WaysFor(false, S::EWay::Front)[0] == S::EWay::Front && S::WaysFor(false, S::EWay::Front).Num() == 3);
    TestTrue(TEXT("Never through a table"), !S::WaysFor(true, S::EWay::Left).Contains(S::EWay::Front) && S::WaysFor(true, S::EWay::Left)[0] == S::EWay::Left);
    FKerbsideSeatPlace Seat; Seat.At = FVector(1000.0, 500.0, 0.0); Seat.Yaw = 90.f; Seat.Kind = TEXT("stool"); Seat.HighCm = 75.f;
    TestEqual(TEXT("A stool's own way"), S::MoveFor(Seat, S::EWay::Front, EPart::Down), FName(TEXT("SeatStoolDown")));
    TestEqual(TEXT("From the side, any seat's"), S::MoveFor(Seat, S::EWay::Left, EPart::Up), FName(TEXT("SeatLeftUp")));
    for (const auto& Round : S::RoundFor(Seat, FVector2D(1000.0, 534.0))) TestTrue(TEXT("Every way round ends where it is sat down from"), Round.Last().Equals(FVector2D(1000.0, 534.0)));
    // A bench along x with its back to the north (y 25), 43 high, its edge at y -25: the hips off its back, or back from its edge.
    TArray<FVector> Tops;
    for (int32 X = -6; X <= 6; ++X) for (int32 Y = -2; Y <= 3; ++Y) Tops.Emplace(X * 10.0, Y * 10.0, Y >= 2 ? 85.0 : 43.0);
    FVector2D At(0.0, -5.0); float High = 0.f, Front = 0.f;
    UKerbsideChoices::BenchShape(Tops, -90.f, At, High, Front);
    TestTrue(TEXT("As high as it is"), FMath::IsNearlyEqual(High, 43.f, .1f));
    TestTrue(TEXT("Hips a hand before its back, legs over its edge"), FMath::Abs(At.X) < .1 && At.Y < 2.0 && At.Y > -9.1 && Front >= 15.9f && Front <= 28.1f);
    const FKerbsideMoves* Book = FKerbsideMoves::Get();
    if (!Book || !Book->Find(TEXT("SeatChairDown"))) { AddInfo(TEXT("The library is not in this project yet: the rest is not looked at.")); return true; }
    Seat.Kind = TEXT("chair"); Seat.HighCm = 45.f;
    const double Unit = 86.0;
    const FVector2D F(0.0, 1.0), R(-1.0, 0.0);       // the way it looks (south), and to the right of that
    {
        const S::FStart A = S::StartFor(*Book, *Book->Find(S::MoveFor(Seat, S::EWay::Front, EPart::Down)), Seat, Unit); const FVector2D D = A.At - FVector2D(Seat.At);
        TestTrue(TEXT("Before it, a foot's length and a half, looking as it looks"), (D | F) > 25.0 && (D | F) < 45.0 && FMath::Abs(D | R) < 8.0 && FMath::Abs(FMath::FindDeltaAngleDegrees(A.Yaw, 90.f)) < 8.f);
    }
    for (const S::EWay W : { S::EWay::Right, S::EWay::Left })
    {
        const double Side = W == S::EWay::Right ? 1.0 : -1.0;
        const S::FStart A = S::StartFor(*Book, *Book->Find(S::MoveFor(Seat, W, EPart::Down)), Seat, Unit), B = S::EndFor(*Book, *Book->Find(S::MoveFor(Seat, W, EPart::Up)), Seat, Unit);
        for (const S::FStart& Q : { A, B })
        {
            const FVector2D D = Q.At - FVector2D(Seat.At);
            TestTrue(TEXT("Beside it, looking away from it"), (D | R) * Side > 28.0 && (D | R) * Side < 50.0 && FMath::Abs(D | F) < 12.0 && FMath::Abs(FMath::FindDeltaAngleDegrees(Q.Yaw, 90.f + static_cast<float>(Side) * 90.f)) < 10.f);
        }
    }
    return true;
}

// A captured climb made to fit the fence: what it is told of it, and that every height has a way with the hands on it.
IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideClimbFitTest, "Kerbside.ClimbFit", EAutomationTestFlags::EditorContext | EAutomationTestFlags::ProductFilter)
bool FKerbsideClimbFitTest::RunTest(const FString&)
{
    using EWay = FKerbsideClimbFit::EWay;
    for (float Rise = UKerbsideClimb::LeastCm; Rise <= UKerbsideClimb::Highest(false); Rise += 10.f) for (const float Low : { -20.f, 0.f, 40.f })
    {
        FKerbsideLedge L; L.Edge = FVector(60.0, 0.0, Rise); L.Out = FVector2D(-1.0, 0.0); L.Rise = Rise; L.Thick = 4.f; L.bBeyond = true; L.Beyond = FVector(95.0, 0.0, -Low);
        float Held = 0.f; bool bDone = false; TSet<EWay> Ways;
        for (float T = 0.f; T < 8.f && !bDone; T += 1.f / 60.f)
        {
            const FKerbsideClimbPose P = UKerbsideClimb::At(L, EKerbsideClimb::Over, T); bDone = P.bDone;
            const FKerbsideClimbFit F = FKerbsideClimbFit::For(L, P, 100.0);
            if (P.Move && !F.IsOn()) AddError(FString::Printf(TEXT("%s is not made to fit"), P.Move));
            if (!F.IsOn()) continue;
            Ways.Add(F.Way);
            if (F.Hands > .9f) Held += 1.f / 60.f;
            if (!FMath::IsNearlyEqual(F.Ahead * 100.0, P.Feet.X - 60.0, .1) || !FMath::IsNearlyEqual(F.Up * 100.0, P.Feet.Z - Rise, .1) || !FMath::IsNearlyEqual(F.Rise * 100.f, Rise, .1f)) { AddError(TEXT("It is told another place than the body is at")); break; }
        }
        TestTrue(FString::Printf(TEXT("%.0f high, %.0f lower beyond: over it"), Rise, Low), bDone);
        TestTrue(FString::Printf(TEXT("%.0f high: the hands on it, unless it is stepped over"), Rise), Ways.Contains(EWay::Step) ? Rise <= UKerbsideClimb::StepCm : Held > .3f);
    }
    // Half as big a body: the same fence is twice as high to it. And what is stood on is another matter.
    FKerbsideLedge L; L.Edge = FVector(60.0, 0.0, 90.0); L.Rise = 90.f; L.Thick = 4.f; FKerbsideClimbPose P; P.Move = TEXT("FenceVault");
    TestTrue(TEXT("In the body's own size"), FMath::IsNearlyEqual(FKerbsideClimbFit::For(L, P, 50.0).Rise, 1.8f, .01f));
    L.Thick = 60.f; TestFalse(TEXT("Not a bin"), FKerbsideClimbFit::For(L, P, 100.0).IsOn());
    return true;
}

/** What is eaten goes to the mouth while the hand is up there, and is let go of again before the move is over. */
IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideBiteTest, "Kerbside.Bite", EAutomationTestFlags::EditorContext | EAutomationTestFlags::ProductFilter)
bool FKerbsideBiteTest::RunTest(const FString&)
{
    using B = FKerbsideBite;
    const FVector Half(6.0, 2.5, 4.0), Up = FVector::UpVector;
    TestTrue(TEXT("Nothing of it in any other move"), B::ShareAt(TEXT("PunchCross"), 1.f) == 0.f);
    TestTrue(TEXT("The side that is nearest, a little of it in the mouth"), B::Edge(FVector(20.0, 0.0, 0.0), FQuat::Identity, Half, Up, false).Equals(FVector(4.8, 0.0, 0.0), .01) && B::Edge(FVector(0.0, 0.0, 9.0), FQuat::Identity, Half, Up, false).Equals(FVector(0.0, 0.0, 2.8), .01));
    const FVector Rim = B::Edge(FVector(10.0, 0.0, 3.0), FQuat::Identity, FVector(4.0, 4.0, 5.0), Up, true);
    TestTrue(TEXT("A cup by its rim, on the mouth's side"), Rim.X > 2.5 && Rim.X < 4.0 && Rim.Z > 4.5 && Rim.Z <= 5.0);
    for (const FVector& Size : { FVector(12.0, 3.0, 10.0), FVector(9.0, 16.0, 4.0), FVector(14.0, 6.0, 5.0) })
    {
        const FQuat Q = B::Turned(Size, FVector(.6, 0.0, .8), FVector(0.0, 1.0, 0.0)); FVector Long = FVector::ZeroVector; Long[B::LongAxis(Size)] = 1.0;
        TestTrue(TEXT("Its long side goes out to the mouth, and nothing is mirrored"), Q.RotateVector(Long).Equals(FVector(.6, 0.0, .8), .001) && FMath::IsNearlyEqual(Q.Size(), 1.0, .001));
    }
    const FKerbsideMoves* Book = FKerbsideMoves::Get();
    for (const TCHAR* Id : { TEXT("EatStand"), TEXT("SitEat"), TEXT("DrinkStand"), TEXT("SitDrink") })
    {
        float Most = 0.f, Was = 0.f; for (float T = 0.f; T < 4.f; T += .02f) { const float S = B::ShareAt(Id, T); Most = FMath::Max(Most, S); if (FMath::Abs(S - Was) > .15f) AddError(FString::Printf(TEXT("%s: a jerk at %.2f"), Id, T)); Was = S; }
        TestTrue(FString::Printf(TEXT("%s: all the way once"), Id), Most > .999f && B::ShareAt(Id, 0.f) == 0.f);
        if (const FKerbsideMove* M = Book ? Book->Find(Id) : nullptr) TestTrue(FString::Printf(TEXT("%s: over before the move is"), Id), B::ShareAt(Id, M->Seconds) < .02f);
    }
    return true;
}

#endif
