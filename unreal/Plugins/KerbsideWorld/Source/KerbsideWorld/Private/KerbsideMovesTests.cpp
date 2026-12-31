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
    FKerbsideMovePair P; P.Apart = 1.1f; P.Aside = -.3f; P.Turn = 180.f;
    for (int32 I = 0; I < 12; ++I)
    {
        const double R = I * .52; const FVector2D A(120.0, -340.0), B = A + FVector2D(FMath::Cos(R), FMath::Sin(R)) * (80.0 + 12.0 * I);
        const auto Go = UKerbsideMoves::PlacesFor(P, A, 10.f, B, static_cast<float>(FMath::RadiansToDegrees(R)) + 170.f, 1.f, 1.f);
        const double Y = FMath::DegreesToRadians(Go.YawA); const FVector2D D = Go.B - Go.A;
        TestEqual(TEXT("so far ahead"), D.X * FMath::Cos(Y) + D.Y * FMath::Sin(Y), 110.0, .01); TestEqual(TEXT("so far to the left"), D.X * FMath::Sin(Y) - D.Y * FMath::Cos(Y), -30.0, .01);
        TestEqual(TEXT("face to face"), FMath::Abs(FMath::FindDeltaAngleDegrees(Go.YawA, Go.YawB)), 180.f, .01f);
        TestTrue(TEXT("in half a second at most"), Go.Seconds <= UKerbsideMoves::StepMostS && Go.Seconds > 0.f);
        TestTrue(TEXT("the striker goes most of it"), (Go.A - A).Size() > 2.5 * (Go.B - B).Size());
    }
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
    // Every blow, for two of a size and for two of different sizes: the fist is on them as it lands, by an arm's bend of no more than a hand's length.
    int32 Tried = 0, Off = 0; double Worst = 0.0;
    for (const FKerbsideMovePair& P : Book->Pairs) if (P.End == EKerbsideEnd::Hit || P.End == EKerbsideEnd::Hard)
        for (const float SizeB : { 1.f, .94f, 1.07f })
        {
            const FKerbsideMove& A = Book->Moves[P.A]; if (FMath::Abs(UKerbsideMoves::LiftFor(*Book, P, 1.f, SizeB)) > .36f || A.Tool > 0.f) continue;
            FKerbsideTurns Pose; FKerbsideWent Went; Book->Sample(A, A.HitAt, Pose, &Went);
            const int32 Limb = FKerbsideMoves::JointOf(A.Limb); if (!TestTrue(TEXT("a limb"), Limb != INDEX_NONE)) continue;
            Wear->Places(*Book, Pose, At);
            const FVector Point = Limb == FKerbsideMoves::LeftHand ? FVector(.088, 0, 0) : Limb == FKerbsideMoves::RightHand ? FVector(-.088, 0, 0) : FVector(0, -.045, .13);
            const FVector Is = At[Limb] + Pose.Q[Limb].RotateVector(Point), Goal = Is + FVector(0, UKerbsideMoves::LiftFor(*Book, P, 1.f, SizeB), 0);
            Wear->Reach(*Book, Pose, Limb, Point, Goal, 1.f); Wear->Places(*Book, Pose, At);
            const double Miss = FVector::Dist(At[Limb] + Pose.Q[Limb].RotateVector(Point), Goal); Worst = FMath::Max(Worst, Miss); ++Tried; Off += Miss > .06;
        }
    AddInfo(FString::Printf(TEXT("%d blows tried, worst %.1f cm off"), Tried, Worst * 100.0));
    TestTrue(TEXT("nineteen in twenty touch"), Tried > 60 && Off * 20 <= Tried);
    return true;
}

#endif
