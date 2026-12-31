// The captured moves and the fights made of them (docs/199-fight.md): Automation RunTests Kerbside.World.Moves
#include "KerbsideMoves.h"

#include "Misc/AutomationTest.h"
#include "ReferenceSkeleton.h"
#include "Engine/SkeletalMesh.h"

#if WITH_DEV_AUTOMATION_TESTS && WITH_EDITOR

namespace
{
    constexpr EAutomationTestFlags Always = EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter;
    /** Two blows and what they bring, made up: for the rules alone. */
    FKerbsideMoves Small()
    {
        FKerbsideMoves B;
        const TCHAR* const Blows[] = { TEXT("JabLeft"), TEXT("CrossRight"), TEXT("HookLeft"), TEXT("FrontKick"), TEXT("UppercutRight"), TEXT("ToolSwing"), TEXT("Shove") };
        const float Apart[] = { 1.2f, 1.22f, .85f, 1.32f, .95f, 1.3f, .9f }, High[] = { 1.39f, 1.4f, 1.3f, 1.17f, 1.35f, 1.4f, 1.3f };
        for (int32 I = 0; I < 7; ++I) { FKerbsideMove& M = B.Moves.AddDefaulted_GetRef(); M.Id = Blows[I]; M.Group = TEXT("blow"); M.HitAt = .3f; M.Seconds = 1.f; M.Frames = 31; M.HitPlace = FVector(0, High[I], Apart[I] - .2f); }
        FKerbsideMove& R = B.Moves.AddDefaulted_GetRef(); R.Id = TEXT("Reel"); R.Group = TEXT("hit"); R.Goes = FVector(0, 0, -1.5); R.Seconds = 1.f; R.Frames = 31;
        FKerbsideMove& H = B.Moves.AddDefaulted_GetRef(); H.Id = TEXT("HitHead"); H.Group = TEXT("hit"); H.Seconds = 1.f; H.Frames = 31;
        for (int32 I = 0; I < 7; ++I) { FKerbsideMovePair P; P.A = I; P.B = 8; P.Apart = Apart[I]; P.High = .12f; P.End = EKerbsideEnd::Hit; B.Pairs.Add(P); P.B = 7; P.End = EKerbsideEnd::Hard; B.Pairs.Add(P); }
        B.Name();
        return B;
    }
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideMovesChoiceTest, "Kerbside.World.Moves.Choice", Always)
bool FKerbsideMovesChoiceTest::RunTest(const FString&)
{
    const FKerbsideMoves B = Small();
    FRandomStream Dice(7);
    const auto Id = [&B](int32 I) { return I == INDEX_NONE ? FName() : B.Moves[B.Pairs[I].A].Id; };
    // Variety: never the same twice running, and most of what there is within a dozen blows.
    TArray<FName> Recent; TSet<FName> Seen;
    for (int32 I = 0; I < 40; ++I)
    {
        FKerbsideStand S; S.ApartM = .9f + .02f * (I % 20);
        const FName N = Id(UKerbsideMoves::Choose(B, S, EKerbsideEnd::Hit, Recent, Dice));
        TestFalse(TEXT("there is one"), N.IsNone());
        TestTrue(TEXT("not the same twice running"), !Recent.Num() || Recent.Last() != N);
        TestTrue(TEXT("no tool in an empty hand"), N != FName(TEXT("ToolSwing")));
        Recent.Add(N); if (Recent.Num() > 6) Recent.RemoveAt(0);
        Seen.Add(N);
    }
    TestTrue(TEXT("five of the six are seen"), Seen.Num() >= 5);
    FKerbsideStand Far; Far.ApartM = 3.f;
    TestEqual(TEXT("nobody is hit from three metres off"), UKerbsideMoves::Choose(B, Far, EKerbsideEnd::Hit, {}, Dice), static_cast<int32>(INDEX_NONE));
    FKerbsideStand Wall; Wall.ApartM = 1.1f; Wall.RoomM = .5f;
    TestEqual(TEXT("nobody is sent back through a wall"), UKerbsideMoves::Choose(B, Wall, EKerbsideEnd::Hard, {}, Dice), static_cast<int32>(INDEX_NONE));
    FKerbsideStand Tool; Tool.ApartM = 1.2f; Tool.bTool = true;
    TestEqual(TEXT("what is held is swung"), Id(UKerbsideMoves::Choose(B, Tool, EKerbsideEnd::Hit, {}, Dice)), FName(TEXT("ToolSwing")));
    FKerbsideStand Push; Push.ApartM = 1.2f; Push.bShoveOnly = true;
    TestEqual(TEXT("one who shoves, shoves"), Id(UKerbsideMoves::Choose(B, Push, EKerbsideEnd::Hit, {}, Dice)), FName(TEXT("Shove")));
    // Blocks and dodges now and then; the far stronger put more down; who does not see it can do nothing.
    int32 N[8] = {}, Strong = 0, Weak = 0;
    for (int32 I = 0; I < 1000; ++I)
    {
        ++N[static_cast<int32>(UKerbsideMoves::EndFor(I / 1000.f, .15f, .12f, 0.f, true))];
        Strong += UKerbsideMoves::EndFor(I / 1000.f, .1f, .1f, .8f, true) == EKerbsideEnd::Fall; Weak += UKerbsideMoves::EndFor(I / 1000.f, .1f, .1f, -.8f, true) == EKerbsideEnd::Fall;
    }
    TestTrue(TEXT("blocked"), FMath::Abs(N[static_cast<int32>(EKerbsideEnd::Block)] - 150) < 3); TestTrue(TEXT("slipped"), FMath::Abs(N[static_cast<int32>(EKerbsideEnd::Dodge)] - 120) < 3);
    TestTrue(TEXT("most land"), N[static_cast<int32>(EKerbsideEnd::Hit)] > 400); TestTrue(TEXT("the stronger floor more"), Strong > 3 * Weak && Weak > 0);
    TestTrue(TEXT("from behind"), UKerbsideMoves::EndFor(.01f, .5f, .5f, 0.f, false) == EKerbsideEnd::Behind);
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideMovesPlacesTest, "Kerbside.World.Moves.Places", Always)
bool FKerbsideMovesPlacesTest::RunTest(const FString&)
{
    for (int32 I = 0; I < 12; ++I)
    {
        const double R = I * .52; const FVector2D A(120.0, -340.0), B = A + FVector2D(FMath::Cos(R), FMath::Sin(R)) * (80.0 + 12.0 * I);
        const auto Go = UKerbsideMoves::PlacesFor(1.1f, -.3f, 180.f, A, 10.f, B, static_cast<float>(FMath::RadiansToDegrees(R)) + 170.f);
        const double Y = FMath::DegreesToRadians(Go.YawA); const FVector2D D = Go.B - Go.A;
        TestEqual(TEXT("so far ahead"), D.X * FMath::Cos(Y) + D.Y * FMath::Sin(Y), 110.0, .01); TestEqual(TEXT("so far to the left"), D.X * FMath::Sin(Y) - D.Y * FMath::Cos(Y), -30.0, .01);
        TestEqual(TEXT("face to face"), FMath::Abs(FMath::FindDeltaAngleDegrees(Go.YawA, Go.YawB)), 180.f, .01f);
        TestTrue(TEXT("in half a second at most"), Go.Seconds <= UKerbsideMoves::StepMostS && Go.Seconds > 0.f);
        TestTrue(TEXT("the striker goes most of it"), (Go.A - A).Size() > 2.5 * (Go.B - B).Size());
    }
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideMovesRoomTest, "Kerbside.World.Moves.Room", Always)
bool FKerbsideMovesRoomTest::RunTest(const FString&)
{
    // A passer-by whose way goes through the middle of a fight walks round it; one who stands in it walks out of it.
    const FVector2D Middle(0.0, 0.0); constexpr float Room = 200.f, Dt = 1.f / 30.f;
    FVector2D Day(-600.0, 5.0), Is = Day; double Least = 1e9, Quickest = 0.0;
    for (int32 I = 0; I < 400; ++I)
    {
        Day.X += 135.0 * Dt;
        FVector2D To = Day; if (const double Lag = (To - Is).Size(), Most = 216.0 * Dt; Lag > Most) To = Is + (To - Is) * (Most / Lag);
        const FVector2D Went = UKerbsideMoves::KeepOff(Is, To, Middle, Room, Dt);
        Quickest = FMath::Max(Quickest, (Went - Is).Size() / Dt); Is = Went; Least = FMath::Min(Least, Is.Size());
    }
    TestTrue(TEXT("never nearer than a step and a half to either"), Least >= Room - 2.0);
    TestTrue(TEXT("at a walk"), Quickest < 230.0);
    TestTrue(TEXT("and gets by"), Is.X > 400.0);
    FVector2D In(40.0, 0.0);
    for (int32 I = 0; I < 60; ++I) In = UKerbsideMoves::KeepOff(In, In, Middle, Room, Dt);
    TestTrue(TEXT("out of it in two seconds"), In.Size() >= Room - 2.0);
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FKerbsideMovesTouchTest, "Kerbside.World.Moves.Touch", Always)
bool FKerbsideMovesTouchTest::RunTest(const FString&)
{
    // A body on the app's bones, made up: a T of joints. (The project's own library, or -KerbsideMoves=: without it, only this much is tried.)
    FReferenceSkeleton Ref;
    {
        FReferenceSkeletonModifier Add(Ref, nullptr);
        static const FVector At[22] = { {0, 0, 98}, {9, 0, -6}, {0, 0, -43}, {0, 0, -43}, {0, 13, -5}, {-9, 0, -6}, {0, 0, -43}, {0, 0, -43}, {0, 13, -5}, {0, 0, 10}, {0, 0, 12}, {0, 0, 13}, {0, 0, 16}, {0, 2, 10}, {6, 0, 9}, {12, 0, 0}, {28, 0, 0}, {26, 0, 0}, {-6, 0, 9}, {-12, 0, 0}, {-28, 0, 0}, {-26, 0, 0} };
        for (int32 J = 0; J < 22; ++J) Add.Add(FMeshBoneInfo(FName(*(FString(TEXT("mixamorig:")) + FKerbsideMoves::Names[J])), FKerbsideMoves::Names[J], FKerbsideMoves::Parent[J]), FTransform(At[J]));
    }
    const auto Wear = FKerbsideWear::Make(Ref);
    if (!TestTrue(TEXT("the app's bones wear them"), Wear.IsValid())) return false;
    TestEqual(TEXT("its leg"), Wear->Leg, .86f, .001f);
    FKerbsideMoves None; None.Ankle = .1f;
    FKerbsideTurns T; for (FQuat& Q : T.Q) Q = FQuat::Identity; T.Hips = FVector(0, 1.1, 0);
    FVector At[22]; Wear->Places(None, T, At);
    TestTrue(TEXT("the left hand is to the left"), At[FKerbsideMoves::LeftHand].X > .6 && At[FKerbsideMoves::RightHand].X < -.6);
    TestTrue(TEXT("the toes are ahead"), At[FKerbsideMoves::LeftToe].Z > .1);
    FQuat Turn; TestTrue(TEXT("a bone told"), Wear->TurnOf(Wear->HipsBone, T, 0.f, Turn)); TestTrue(TEXT("as bound where nothing is turned"), Turn.Equals(FQuat::Identity, 1e-4) || Turn.Equals(FQuat::Identity * -1.0, 1e-4));
    const FVector Tip(-.088, 0, 0), Want = At[FKerbsideMoves::RightHand] + Tip + FVector(.2, -.1, .15);
    Wear->Reach(None, T, FKerbsideMoves::RightHand, Tip, Want, 1.f, .5f); Wear->Places(None, T, At);
    TestTrue(TEXT("a hand is put where it is wanted"), FVector::Dist(At[FKerbsideMoves::RightHand] + T.Q[FKerbsideMoves::RightHand].RotateVector(Tip), Want) < .012);
    const FKerbsideMoves* Book = FKerbsideMoves::Get();
    if (!Book) { AddInfo(TEXT("no library of moves here: the blows themselves are not tried")); return true; }
    // Every blow, for small and tall, thin and thick: what strikes is on the other's skin as it lands, or it is never thrown; and there
    // is always something to throw. (The same on the people themselves, clothes and all: tests/test_fight_touch.py.)
    TestTrue(TEXT("the people are measured"), Book->Girths.Num() >= 100);
    int32 Tried = 0, Never = 0; double Worst = 0.0;
    for (const float SizeA : { .9f, 1.f, 1.12f }) for (const float SizeB : { .9f, 1.f, 1.12f }) for (const float Thick : { .85f, 1.f, 1.35f })
    {
        UKerbsideMoves::FFighter A, B; A.Wear = B.Wear = Wear.Get(); A.Scale = SizeA; B.Scale = SizeB;
        for (float& M : B.Girth.M) M *= Thick;
        FKerbsideTurns Up; for (FQuat& Q : Up.Q) Q = FQuat::Identity; Up.Hips = FVector(0, 1.0 + Book->Ankle, 0); Wear->Pose(*Book, Up, B.Stand);
        TSet<FName> Left[8];
        for (const FKerbsideMovePair& P : Book->Pairs)
        {
            if (P.End == EKerbsideEnd::Cuff) continue;
            const UKerbsideMoves::FFit Fit = UKerbsideMoves::Fit(*Book, P, A, B);
            if (Fit.Miss > UKerbsideMoves::MissMostM || FMath::Abs(UKerbsideMoves::LiftFor(*Book, P, SizeA, SizeB)) > .3f) { ++Never; continue; }
            Worst = FMath::Max(Worst, static_cast<double>(Fit.Miss)); ++Tried; Left[static_cast<int32>(P.End)].Add(Book->Moves[P.A].Id);
            // As far apart as it was captured, for these two sizes, and what the bodies' own shape and thickness ask for: a flat limit of
            // 2 m called a tall one's push kick wrong (captured at 1.9 m, so 2.1 m for somebody of 1.96 m).
            const float Size = .7f * SizeA + .3f * SizeB, Further = Fit.Apart - P.Apart * Size, Beside = Fit.Aside - P.Aside * Size;
            if (Fit.Apart < .3f || Further < -.55f || Further > .25f || FMath::Abs(Beside) > .5f)
                AddError(FString::Printf(TEXT("%s on %s (end %d), sizes %.2f on %.2f, %.2f thick: %.0f cm apart, %.0f aside; captured %.0f and %.0f; the arm leaves %.1f"), *Book->Moves[P.A].Id.ToString(), *Book->Moves[P.B].Id.ToString(),
                    static_cast<int32>(P.End), SizeA, SizeB, Thick, Fit.Apart * 100.f, Fit.Aside * 100.f, P.Apart * Size * 100.f, P.Aside * Size * 100.f, Fit.Miss * 100.f));
        }
        for (const EKerbsideEnd End : { EKerbsideEnd::Hit, EKerbsideEnd::Hard, EKerbsideEnd::Fall, EKerbsideEnd::Behind, EKerbsideEnd::Block, EKerbsideEnd::Dodge })
            if (const int32 N = Left[static_cast<int32>(End)].Num(); N < 4) AddError(FString::Printf(TEXT("only %d blows left that end %d, sizes %.2f on %.2f, %.2f thick"), N, static_cast<int32>(End), SizeA, SizeB, Thick));
    }
    AddInfo(FString::Printf(TEXT("%d blows tried, worst %.1f cm off, %d never thrown"), Tried, Worst * 100.0, Never));
    TestTrue(TEXT("most can be thrown"), Tried > 3 * Never);
    return true;
}

#endif
