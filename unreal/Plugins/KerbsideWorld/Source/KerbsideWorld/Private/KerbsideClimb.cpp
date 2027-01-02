#include "KerbsideClimb.h"

#include "Components/CapsuleComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/Character.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GameFramework/PlayerController.h"
#include "HAL/IConsoleManager.h"
#include "KerbsideAble.h"
#include "KerbsideGaitAnim.h"
#include "KerbsideGlass.h"
#include "KerbsideMoves.h"
#include "KerbsidePlay.h"
#include "KerbsideWork.h"
#include "KerbsideWorldActors.h"

namespace
{
    //: How long each part takes (s): up to it, up a metre of it, a leg over, down a metre of it; and how near its face the body's middle is (cm), and with its knees bent.
    constexpr float ReachS = .28f, KneeOff = 46.f, BackOff = 14.f, PerMetreS = .52f, OverS = .62f, DownS = .42f, VaultS = 1.1f, Off = 31.f, FallCm = 981.f;
    //: The capsule looked with: a little less than the walker's own, so that what it stands against does not stop it.
    constexpr float Wide = 21.f, Half = 84.f;

    //: The first of these the body has.
    FName First(UKerbsideGaitAnim* Gait, std::initializer_list<const TCHAR*> Names)
    {
        for (const TCHAR* N : Names) if (const FName Name(N); Gait->Has(Name)) return Name;
        return NAME_None;
    }
    float Ease(float K) { K = FMath::Clamp(K, 0.f, 1.f); return K * K * (3.f - 2.f * K); }
    float UpS(const FKerbsideLedge& L) { return FMath::Max(.35f, L.Rise / 100.f * PerMetreS); }
    //: Down the far side the hands stay on the top as far as they reach; what is left is dropped.
    float HungFeet(const FKerbsideLedge& L) { return FMath::Max(L.Beyond.Z, L.bWire ? L.Beyond.Z : L.Edge.Z - UKerbsideClimb::HangCm); }
    float LowerS(const FKerbsideLedge& L) { return FMath::Max(.3f, static_cast<float>(L.Edge.Z - HungFeet(L)) / 100.f * DownS); }

    // ---- over a thin top, the way it was captured ----------------------------------------------------------
    // (Seen in the game, 30 December: carried by a way of its own, the feet were lifted over the edge and the body stood up
    // on four centimetres of board. How the hips go is what makes it a climb: it is the captures' own way now.)

    /** One picture of a captured way, from the edge the hands were on (cm): the body ahead of it, its feet and its hips over it. */
    struct FClimbWay { float Ahead, Feet, Hips; };
#include "KerbsideClimbWays.inl"
    constexpr float WayFps = 30.f;
    //: A vault is played a little slower than it was run; its hands let go here, its feet meet the ground there; and the pull up is
    //: this stretch of the high fence's climb, from which the vault's own rise is gone on with.
    constexpr float VaultRate = .72f, VaultLetGo = 22.f / WayFps, VaultLands = 28.f / WayFps, VaultEnds = 34.f / WayFps, ClimbPullFrom = 12.f / WayFps, ClimbPullTo = 36.f / WayFps, VaultRiseFrom = 10.f / WayFps, StepEnds = 66.f / WayFps;

    template <int32 N> FClimbWay WayAt(const FClimbWay (&W)[N], float Seconds)
    {
        const float F = FMath::Clamp(Seconds * WayFps, 0.f, N - 1.f);
        const int32 I = FMath::Min(static_cast<int32>(F), N - 2);
        const float K = F - I;
        return { FMath::Lerp(W[I].Ahead, W[I + 1].Ahead, K), FMath::Lerp(W[I].Feet, W[I + 1].Feet, K), FMath::Lerp(W[I].Hips, W[I + 1].Hips, K) };
    }
    //: When the captured body was so far from the edge, on its way to it.
    template <int32 N> float WhenAt(const FClimbWay (&W)[N], float Ahead)
    {
        for (int32 I = 1; I < N; ++I) if (W[I].Ahead >= Ahead) return (I - 1 + (Ahead - W[I - 1].Ahead) / FMath::Max(.01f, W[I].Ahead - W[I - 1].Ahead)) / WayFps;
        return (N - 1) / WayFps;
    }

    /** The ledge as the captures have theirs: ahead of its face and over its edge. */
    struct FThin
    {
        const FKerbsideLedge& L;
        float From, Ground, Far, FarGround;
        /** How far along it they have come to where both hands have hold (0-1): there before the hands are on it. */
        float Squared = 0.f;
        explicit FThin(const FKerbsideLedge& In) : L(In)
        {
            const FVector2D Way(-L.Out);
            From = static_cast<float>((FVector2D(L.Feet) - FVector2D(L.Edge)) | Way); Ground = static_cast<float>(L.Feet.Z - L.Edge.Z);
            Far = static_cast<float>((FVector2D(L.Beyond) - FVector2D(L.Edge)) | Way); FarGround = static_cast<float>(L.Beyond.Z - L.Edge.Z);
        }
        /** ``Side``: how far from their own place along it to the one beyond. */
        FVector At(float Ahead, float Up, float Side) const
        {
            const FVector2D Way(-L.Out), Along(-Way.Y, Way.X), To = FVector2D(L.Edge) + Way * Ahead;
            const double Aside = FMath::Lerp((FVector2D(L.Feet) - FVector2D(L.Edge)) | Along, (FVector2D(L.Beyond) - FVector2D(L.Edge)) | Along, static_cast<double>(FMath::Max(Side, Squared)));
            return FVector(To + Along * Aside, L.Edge.Z + Up);
        }
        /** Past the edge: over its thickness, and no further than there is room. */
        float Past(float Ahead) const
        {
            const float Over = L.Thick * Ease((Ahead + 12.f) / 24.f);
            if (Ahead <= 0.f) return Ahead + Over;
            const float Room = FMath::Max(10.f, Far - L.Thick), Ends = FenceVaultWay[UE_ARRAY_COUNT(FenceVaultWay) - 1].Ahead;
            return Over + Room * FMath::Min(1.f, (1.f - FMath::Exp(-Ahead / Room)) / (1.f - FMath::Exp(-Ends / Room)));
        }
        bool Steps() const { return -Ground <= UKerbsideClimb::StepCm && -FarGround <= UKerbsideClimb::StepCm + 20.f; }
        bool Vaults() const { return -Ground <= UKerbsideClimb::VaultCm && -FarGround <= UKerbsideClimb::VaultCm + 60.f; }
    };

    /** The vault from ``Start`` on: the hands on the edge, the hips low over it, the legs drawn over; let go of, and down. What the
     *  body was off the captured way as this began (``Ahead``, ``Up``) is made up in ``Blend`` seconds. */
    void OverByVault(const FThin& Thin, float T, float Start, float Ahead, float Up, float Blend, FKerbsideClimbPose& P, bool bHeld = true)
    {
        P.Phase = 1; P.Move = TEXT("FenceVault"); P.MoveAt = Start + T * VaultRate;
        if (P.MoveAt < VaultLetGo)
        {
            const FClimbWay W = WayAt(FenceVaultWay, P.MoveAt); const float Still = 1.f - Ease(T / Blend);
            P.Hands = FMath::Clamp(1.f - (P.MoveAt - .6f) * 9.f, 0.f, 1.f) * (bHeld ? 1.f : Ease(T / .12f));
            P.Feet = Thin.At(Thin.Past(W.Ahead + Ahead * Still), W.Feet + Up * Still, Ease((W.Ahead + 40.f) / 80.f));
            return;
        }
        // Off it, and down as things fall; the captured legs come down for the ground as it comes.
        T -= (VaultLetGo - Start) / VaultRate;
        const FClimbWay Off_ = WayAt(FenceVaultWay, VaultLetGo);
        const float Sinks = (WayAt(FenceVaultWay, VaultLetGo).Feet - WayAt(FenceVaultWay, VaultLetGo - .03f).Feet) / .03f * VaultRate, Drop = FMath::Max(1.f, Off_.Feet - Thin.FarGround);
        const float Falls = (Sinks + FMath::Sqrt(Sinks * Sinks + 2.f * FallCm * Drop)) / FallCm;
        P.Phase = 3; P.MoveAt = FMath::Lerp(VaultLetGo, VaultLands, FMath::Min(1.f, T / Falls));
        const bool bHigh = Drop > 90.f;
        if (T >= Falls && !bHigh) P.MoveAt = VaultLands + (T - Falls);
        // (A high drop is landed in a move of its own, deep in the knees, from right where it ends.)
        const float Goes = Thin.Past(WayAt(FenceVaultWay, P.MoveAt).Ahead);
        P.Feet = Thin.At(bHigh ? FMath::Lerp(Goes, Thin.Far, Ease(T / Falls)) : Goes, T < Falls ? Off_.Feet + Sinks * T - .5f * FallCm * T * T : Thin.FarGround, 1.f);
        P.bDone = T >= Falls && (bHigh || P.MoveAt >= VaultEnds);
        if (P.bDone) P.Feet = Thin.L.Beyond;
    }

    FKerbsideClimbPose OverThin(const FKerbsideLedge& L, float T)
    {
        FThin Thin(L); Thin.Squared = Ease(T / ReachS);
        FKerbsideClimbPose P; P.Yaw = static_cast<float>(FMath::RadiansToDegrees(FMath::Atan2(-L.Out.Y, -L.Out.X)));
        // Out of a jump: a hand on it and the legs over, in the one movement, from where the jump has brought you. (It was begun from the
        // crouch before a vault, which set somebody in the air half a step back; or a low one was stepped over, with nothing underfoot.)
        if (L.bAir && -Thin.FarGround <= UKerbsideClimb::DropCm && (-Thin.Ground <= 60.f || (-Thin.Ground <= UKerbsideClimb::VaultCm && Thin.From <= -50.f)))
        {
            const float Start = FMath::Clamp(WhenAt(FenceVaultWay, Thin.From), VaultRiseFrom, 13.5f / WayFps); const FClimbWay W = WayAt(FenceVaultWay, Start);
            OverByVault(Thin, T, Start, Thin.From - W.Ahead, Thin.Ground - W.Feet, .22f, P, false);
            return P;
        }
        if (!L.bAir && Thin.Steps())
        {
            // A leg over it, then the other, a foot on the ground all the while.
            const float As = FMath::Clamp(Thin.From, -78.f, -50.f), Start = WhenAt(StepOverWay, As), Ends = StepOverWay[UE_ARRAY_COUNT(StepOverWay) - 1].Ahead;
            P.Phase = 1; P.Move = TEXT("StepOver"); P.MoveAt = Start + T;
            const FClimbWay W = WayAt(StepOverWay, P.MoveAt);
            const float Ahead = W.Ahead + (Thin.From - As) * (1.f - Ease(T / .4f)), K = Ease((Ahead + 10.f) / 20.f);
            P.Feet = Thin.At(Ahead <= 0.f ? Ahead : Ahead / Ends * Thin.Far, FMath::Lerp(Thin.Ground, Thin.FarGround, K), K);
            P.bDone = P.MoveAt >= StepEnds;
            if (P.bDone) P.Feet = L.Beyond;
            return P;
        }
        if (!L.bAir && Thin.Vaults())
        {
            // (From the crouch before it, however near: begun later, somebody who stood there was in the air at once.)
            const float As = FMath::Clamp(Thin.From, -125.f, -108.f), Start = WhenAt(FenceVaultWay, As);
            // (Stood right against it there is no room for the knees: half a step back first, as anybody takes.)
            constexpr float Room = -62.f, BackS = .24f;
            if (Thin.From > Room && T < BackS)
            {
                P.Phase = 1; P.Move = TEXT("FenceVault"); P.MoveAt = Start - (BackS - T) * .4f;
                P.Feet = Thin.At(FMath::Lerp(Thin.From, Room, Ease(T / BackS)), Thin.Ground, 0.f);
                return P;
            }
            if (Thin.From > Room) T -= BackS;
            OverByVault(Thin, T, Start, FMath::Min(Thin.From, Room) - As, Thin.Ground - WayAt(FenceVaultWay, Start).Feet, .38f, P, false);
            return P;
        }
        // A high one: the hands up on to it, off the ground as far as that takes.
        const float Hung = L.bWire ? Thin.Ground : FMath::Max(Thin.Ground, -UKerbsideClimb::HangCm);
        if (T < ReachS)
        {
            const float K = Ease(T / ReachS);
            // (The captured spring up to it.)
            P.Move = TEXT("FenceClimb"); P.MoveAt = ClimbPullFrom - (ReachS - T) * .8f;
            P.Hands = K; P.Feet = Thin.At(FMath::Lerp(Thin.From, -KneeOff, K), FMath::Lerp(Thin.Ground, Hung, K), 0.f);
            return P;
        }
        T -= ReachS;
        // Pulled up in the captured rhythm, till the hips are level with the edge.
        const float Rises = FMath::Max(.75f, L.Rise / 100.f * PerMetreS), Low = WayAt(FenceClimbWay, ClimbPullFrom).Feet, High = WayAt(FenceClimbWay, ClimbPullTo).Feet;
        if (T < Rises)
        {
            const float K = T / Rises;
            P.Phase = 1; P.Move = TEXT("FenceClimb"); P.MoveAt = FMath::Lerp(ClimbPullFrom, ClimbPullTo, K);
            P.Hands = 1.f; P.Soles = FMath::Min(1.f, FMath::Min(K, 1.f - K) * 6.f);
            // (Back from it as the legs come up, for them to be over it before they come to it.)
            P.Feet = Thin.At(-KneeOff - 6.f * FMath::Sin(K * UE_PI) - BackOff * Ease((K - .5f) / .5f), FMath::Lerp(Hung, High, (WayAt(FenceClimbWay, P.MoveAt).Feet - Low) / (High - Low)), 0.f);
            return P;
        }
        T -= Rises;
        const FClimbWay At = WayAt(FenceVaultWay, VaultRiseFrom);
        // Over it with the hips low and the hands on it.
        constexpr float Swings = .65f, Turns = 20.f / WayFps;
        const float Sits = (Turns - VaultRiseFrom) / VaultRate;
        if (-Thin.FarGround <= UKerbsideClimb::DropCm || T < Sits) { OverByVault(Thin, T, VaultRiseFrom, -KneeOff - BackOff - At.Ahead, High - At.Feet, .3f, P); return P; }
        // From higher than anybody drops: round, to hang by the hands on the other side, and down it.
        T -= Sits;
        FKerbsideClimbPose Sat; OverByVault(Thin, Sits, VaultRiseFrom, -KneeOff - BackOff - At.Ahead, High - At.Feet, .3f, Sat);
        const FVector Hangs = Thin.At(Thin.Far, FMath::Max(Thin.FarGround, -UKerbsideClimb::HangCm), 1.f);
        P.Phase = 2; P.Hands = 1.f;
        if (T < Swings)
        {
            // (Clear of it first, then down.)
            const float K = T / Swings;
            P.Feet = FMath::Lerp(Sat.Feet, Hangs, static_cast<double>(Ease(K / .6f))); P.Feet.Z = FMath::Lerp<double>(Sat.Feet.Z, Hangs.Z, Ease((K - .2f) / .8f));
            P.Yaw += 180.f * Ease(K);
            return P;
        }
        T -= Swings; P.Yaw += 180.f;
        const float K = FMath::Min(1.f, T / FMath::Max(.3f, static_cast<float>(Hangs.Z - L.Beyond.Z) / 100.f * DownS));
        P.Feet = FMath::Lerp(Hangs, L.Beyond, static_cast<double>(Ease(K))); P.Soles = FMath::Min(1.f, FMath::Min(K, 1.f - K) * 6.f);
        P.bDone = K >= 1.f;
        return P;
    }
}

float UKerbsideClimb::HipsOver(const TCHAR* Move, float Seconds)
{
    const FString Name(Move);
    return Name == TEXT("StepOver") ? WayAt(StepOverWay, Seconds).Hips : Name == TEXT("FenceClimb") ? WayAt(FenceClimbWay, Seconds).Hips : WayAt(FenceVaultWay, Seconds).Hips;
}

bool UKerbsideClimb::IsUp(const UWorld* World)
{
    const UKerbsideClimb* C = World ? World->GetSubsystem<UKerbsideClimb>() : nullptr;
    return C && C->How != EKerbsideClimb::None;
}
TStatId UKerbsideClimb::GetStatId() const { RETURN_QUICK_DECLARE_CYCLE_STAT(UKerbsideClimb, STATGROUP_Tickables); }

// ---- what is there ----------------------------------------------------------------------------------

bool UKerbsideClimb::Look(const AKerbsideWalker* Who, float ReachCm, FKerbsideLedge& Out, bool bAir)
{
    if (!Who) return false;
    const FVector Feet = Who->GetActorLocation() - FVector(0.0, 0.0, Who->GetCapsuleComponent()->GetScaledCapsuleHalfHeight() + 2.0);
    const FVector2D Goes(Who->GetVelocity()), Ahead = Goes.Size() > 60.0 ? Goes.GetSafeNormal() : FVector2D(Who->GetActorForwardVector()).GetSafeNormal();
    return LookFrom(Who, Feet, Ahead, ReachCm, Out, bAir);
}

bool UKerbsideClimb::LookFrom(const AKerbsideWalker* Who, const FVector& Feet, const FVector2D& Ahead, float ReachCm, FKerbsideLedge& Out, bool bAir)
{
    const UWorld* World = Who ? Who->GetWorld() : nullptr;
    if (!World) return false;
    FCollisionQueryParams Params(SCENE_QUERY_STAT(KerbsideClimb), false, Who);
    // Only what stands still: nobody climbs somebody.
    const auto Sweep = [&](FHitResult& Hit, const FVector& From, const FVector& To, const FCollisionShape& Shape)
    {
        FCollisionQueryParams Now = Params;
        for (int32 Tries = 0; Tries < 4; ++Tries)
        {
            if (!World->SweepSingleByChannel(Hit, From, To, FQuat::Identity, ECC_Pawn, Shape, Now)) return false;
            if (!Hit.GetActor() || !Hit.GetActor()->IsA<APawn>()) return true;
            Now.AddIgnoredActor(Hit.GetActor());
        }
        return false;
    };
    const auto Free = [&](const FVector& Middle) { FHitResult Hit; return !Sweep(Hit, Middle, Middle + FVector(0.0, 0.0, .5), FCollisionShape::MakeCapsule(Wide, Half)); };

    // Its face: the nearest upright thing on the way, at the shins to the chest, a little to either side as well (a gap between two pales).
    FHitResult Face; double Near = UE_BIG_NUMBER;
    for (const float Turn : { 0.f, 13.f, -13.f, 26.f, -26.f })
    {
        const FVector Way(Ahead.GetRotated(Turn), 0.0);
        // (Off the ground its top may be at your shins: nothing was looked for there, and the body slid over it with the legs in it.)
        for (const float Up : { 6.f, 15.f, 26.f, 50.f, 78.f, 108.f, 140.f })
        {
            if (Up < 26.f && !bAir) continue;
            FHitResult Hit;
            const FVector From = Feet + FVector(0.0, 0.0, Up);
            if (!Sweep(Hit, From, From + Way * (ReachCm + 24.f), FCollisionShape::MakeSphere(5.f)) || Hit.bStartPenetrating) continue;
            if (FMath::Abs(Hit.ImpactNormal.Z) > .6 || FVector2D(Hit.ImpactNormal).GetSafeNormal().Dot(Ahead) > -.4) continue;
            if (const double D = Hit.Distance + FMath::Abs(Turn) * .8; D < Near) { Near = D; Face = Hit; }
        }
        if (Near < UE_BIG_NUMBER && Turn == 0.f) break;
    }
    if (Near >= UE_BIG_NUMBER) return false;
    static const FName Leaves(TEXT("kerbside.traversal:pass_through"));
    if (const AActor* Of = Face.GetActor(); Of && Of->ActorHasTag(Leaves)) return false;

    Out = FKerbsideLedge();
    Out.Feet = Feet; Out.Of = Face.GetActor(); Out.bAir = bAir;
    Out.Out = FVector2D(Face.ImpactNormal).GetSafeNormal();
    if (const AActor* Of = Face.GetActor()) for (const FName& Tag : Of->Tags) if (const FString Name = Tag.ToString(); Name.StartsWith(TEXT("kerbside.archetype:")) && (Name.Contains(TEXT("chainlink")) || Name.Contains(TEXT("fence_net")))) Out.bWire = true;
    // (The way its face runs, by where it is a hand to either side: a pale's own corner points anywhere.)
    {
        const FVector2D Side(-Ahead.Y, Ahead.X); FVector2D Two[2]; bool bBoth = true;
        for (int32 S = 0; S < 2 && bBoth; ++S)
        {
            FHitResult Hit; const FVector From = FVector(FVector2D(Feet) + Side * (S ? 18.0 : -18.0), Face.ImpactPoint.Z);
            bBoth = Sweep(Hit, From, From + FVector(Ahead, 0.0) * (ReachCm + 60.f), FCollisionShape::MakeSphere(7.f)) && !Hit.bStartPenetrating;
            Two[S] = FVector2D(Hit.ImpactPoint);
        }
        if (bBoth && FVector2D::Distance(Two[0], Two[1]) > 14.0 && FMath::Abs((Two[1] - Two[0]) | Ahead) < 34.0)
        {
            const FVector2D Runs = (Two[1] - Two[0]).GetSafeNormal(); FVector2D N(-Runs.Y, Runs.X);
            Out.Out = (N | Ahead) > 0.0 ? -N : N;
        }
    }
    const FVector In(-Out.Out, 0.0);
    const float Most = Highest(Out.bWire) + (Out.bWire ? 0.f : UKerbsideAble::Of(World).ReachCm);

    // Its top: let down on to it from over the highest that can be climbed, just past the face.
    float Top = -UE_BIG_NUMBER; FVector2D On(Face.ImpactPoint);
    for (const float Past : { 2.f, 6.f, 11.f })
    {
        const FVector P = FVector(FVector2D(Face.ImpactPoint), 0.0) + In * Past;
        FHitResult Hit;
        if (!Sweep(Hit, FVector(P.X, P.Y, Feet.Z + Most + 24.0), FVector(P.X, P.Y, Feet.Z + (bAir ? -4.0 : 16.0)), FCollisionShape::MakeSphere(4.f))) continue;
        if (Hit.bStartPenetrating) { Out.Not = TEXT("it goes on up"); return false; }
        if (Hit.ImpactPoint.Z > Top) Top = Hit.ImpactPoint.Z;
    }
    Out.Rise = Top - Feet.Z;
    if (const float Least = bAir ? AirLeastCm : LeastCm; Out.Rise < Least || Out.Rise > Most) { Out.Not = Out.Rise < Least ? TEXT("too low") : TEXT("too high"); return false; }

    // Nothing over you on the way up, nor over it on the way across (a wall's window sill is no top: the wall goes on).
    FVector Stand = FVector(On, 0.0) - In * Off;
    FHitResult Hit;
    // (A post's cap stands a hand over the rail, and is no wall.)
    const auto Barred = [&] { return Sweep(Hit, FVector(Stand.X, Stand.Y, Top + 36.0), FVector(FVector2D(FVector(On, 0.0) + In * 34.0), Top + 36.0), FCollisionShape::MakeSphere(16.f)); };
    if (Barred())
    {
        // It goes on up a little further in, as a car does over its doors: its top is where that is level. (What stops you at a
        // car is its outline cut at the corners: upright to the mirrors, then slanting in to the roof. Its side alone was looked
        // at, and there was "nothing to climb".)
        float Was = -UE_BIG_NUMBER, Past = 14.f;
        for (; Past <= 68.f; Past += 6.f)
        {
            const FVector P = FVector(FVector2D(Face.ImpactPoint), 0.0) + In * Past;
            if (!Sweep(Hit, FVector(P.X, P.Y, Feet.Z + Most + 24.0), FVector(P.X, P.Y, Top), FCollisionShape::MakeSphere(4.f))) { Was = -UE_BIG_NUMBER; continue; }
            if (Hit.bStartPenetrating) { Past = 100.f; break; }
            const float Z = static_cast<float>(Hit.ImpactPoint.Z);
            if (Z > Top + 8.f && FMath::Abs(Z - Was) < 3.f && Hit.ImpactNormal.Z > .85) break;
            Was = Z;
        }
        if (Past > 68.f) { Out.Not = TEXT("something over it"); return false; }
        Out.Back = Past - 6.f; Top = FMath::Max(Was, static_cast<float>(Hit.ImpactPoint.Z)); On = FVector2D(FVector(FVector2D(Face.ImpactPoint), 0.0) + In * Out.Back);
        Out.Rise = Top - Feet.Z;
        if (Out.Rise > Most || Barred()) { Out.Not = TEXT("something over it, further in"); return false; }
    }
    // Both hands need hold of it, a shoulder's width apart: its top under the whole breadth of each, and its face under that, all the
    // way down. A post, a pipe, a strip of trim and the corner of a house have it for one at most, and are not climbed (the owner, 31 December).
    const FVector Along(-Out.Out.Y, Out.Out.X, 0.0);
    const auto Holds = [&](float Middle, float Side)
    {
        for (const float Finger : { -HandCm, 0.f, HandCm })
        {
            const FVector Palm = FVector(FVector2D(Face.ImpactPoint), 0.0) + Along * (Middle + Side * HandsCm + Finger); bool bTop = false;
            for (const float Past : { 2.f, 8.f })
            {
                const FVector P = Palm + In * (Out.Back + Past);
                if (!Sweep(Hit, FVector(P.X, P.Y, Feet.Z + Most + 24.0), FVector(P.X, P.Y, Top - 14.0), FCollisionShape::MakeSphere(5.f))) continue;
                // (It goes on up there: a wall it runs in to, a gatepost.)
                if (Hit.bStartPenetrating || Hit.ImpactPoint.Z > Top + 14.f) return false;
                bTop |= Hit.ImpactPoint.Z > Top - 11.f;
            }
            if (!bTop) return false;
        }
        const FVector Palm = FVector(FVector2D(Face.ImpactPoint), 0.0) + Along * (Middle + Side * HandsCm);
        const auto Solid = [&](double Z)
        {
            const FVector From = FVector(Palm.X, Palm.Y, Z) - In * 30.0;
            return Sweep(Hit, From, From + In * (30.0 + Out.Back + 18.0), FCollisionShape::MakeSphere(5.f)) && !Hit.bStartPenetrating && ((Hit.ImpactPoint - Palm) | In) > -14.0;
        };
        if (!Solid(Top - 9.0)) return false;
        // (Rails have air between them: half of it will do.)
        int32 Rows = 0, Full = 0;
        for (double Z = Top - 32.0; Z > Feet.Z + 20.0; Z -= 23.0) { ++Rows; Full += Solid(Z); }
        return Full * 2 >= Rows;
    };
    bool bHold = false;
    for (const float Middle : { 0.f, SideCm * .5f, -SideCm * .5f, SideCm, -SideCm })
        if (Holds(Middle, -1.f) && Holds(Middle, 1.f))
        {
            // (Half a step to where both have it, and the rest is looked for from there.)
            bHold = true; On += FVector2D(Along) * Middle; Stand += Along * Middle;
            if (Middle != 0.f && Out.Back <= 0.f && Barred()) { Out.Not = TEXT("something over it"); return false; }
            break;
        }
    if (!bHold) { Out.Not = TEXT("too narrow for both hands"); return false; }
    if (Sweep(Hit, FVector(Stand.X, Stand.Y, Feet.Z + 60.0), FVector(Stand.X, Stand.Y, Top + 60.0), FCollisionShape::MakeSphere(17.f))) { Out.Not = TEXT("something over you"); return false; }
    Out.Edge = FVector(On, Top);

    // How thick it is there, looked for from above; and room to stand on it.
    Out.Thick = 4.f;
    for (float Past = 8.f; Past <= 150.f; Past += 7.f)
    {
        const FVector P = FVector(On, 0.0) + In * Past;
        if (!Sweep(Hit, FVector(P.X, P.Y, Top + 22.0), FVector(P.X, P.Y, Top - 16.0), FCollisionShape::MakeSphere(3.f)) || Hit.ImpactNormal.Z < .6) break;
        Out.Thick = Past + 3.f;
    }
    if (Out.Thick >= StandCm)
    {
        const FVector P = FVector(On, 0.0) + In * FMath::Clamp(Out.Thick * .5f, 11.f, 30.f);
        // (On its own height there: a car's bonnet is no table.)
        if (Sweep(Hit, FVector(P.X, P.Y, Top + 30.0), FVector(P.X, P.Y, Top - 20.0), FCollisionShape::MakeSphere(6.f)) && !Hit.bStartPenetrating && Free(FVector(P.X, P.Y, Hit.ImpactPoint.Z + Half + 6.0)))
        {
            Out.bOnTop = true; Out.Top = FVector(P.X, P.Y, Hit.ImpactPoint.Z);
        }
    }

    // And past it: ground to stand on, with room for you, that is not off the end of the map.
    const TActorIterator<AKerbsideWorldEdge> Edge(World);
    for (const float More : { Off, Off + 14.f, Off + 30.f })
    {
        const FVector P = FVector(On, 0.0) + In * (Out.Thick + More);
        if (Edge && Edge->Tiles.Num() && !Edge->Holds(FVector2D(P))) break;
        if (Sweep(Hit, FVector(P.X, P.Y, Top + 30.0), FVector(P.X, P.Y, Top + 28.0), FCollisionShape::MakeSphere(17.f))) continue;
        if (!Sweep(Hit, FVector(P.X, P.Y, Top + 28.0), FVector(P.X, P.Y, Top - Most - 60.0), FCollisionShape::MakeSphere(12.f)) || Hit.ImpactNormal.Z < .7) continue;
        if (!Free(FVector(P.X, P.Y, Hit.ImpactPoint.Z + Half + 8.0))) continue;
        Out.bBeyond = true; Out.Beyond = FVector(P.X, P.Y, Hit.ImpactPoint.Z);
        break;
    }
    return true;
}

EKerbsideClimb UKerbsideClimb::Decide(const FKerbsideLedge& L, float MoreCm)
{
    const float Most = Highest(L.bWire) + (L.bWire ? 0.f : MoreCm);
    // (In the air a thin one that comes to your shins is gone over too; what can be stood on is landed on.)
    if (L.Rise < (L.bAir && L.Thick < StandCm ? AirLeastCm : LeastCm) || L.Rise > Most) return EKerbsideClimb::None;
    if (L.bOnTop && L.Thick >= StandCm) return EKerbsideClimb::Up;
    // (Not down where it could not be climbed out of again: the same fence, from its other side.)
    if (L.Back <= 0.f && L.bBeyond && L.Edge.Z - L.Beyond.Z <= Most) return EKerbsideClimb::Over;
    return EKerbsideClimb::None;
}

FKerbsideClimbPose UKerbsideClimb::At(const FKerbsideLedge& L, EKerbsideClimb How, float T)
{
    FKerbsideClimbPose P;
    const FVector Out(L.Out, 0.0), Foot(L.Edge.X, L.Edge.Y, L.Feet.Z), Close = Foot + Out * (Off + L.Back);
    const float In = static_cast<float>(FMath::RadiansToDegrees(FMath::Atan2(-L.Out.Y, -L.Out.X))), Top = static_cast<float>(L.Edge.Z);
    P.Yaw = In;
    if (How == EKerbsideClimb::None) { P.Feet = L.Feet; P.bDone = true; return P; }
    // (Too thin to stand on: over it as it was captured. What is thick is climbed on to, and gone on from.)
    if (How == EKerbsideClimb::Over && L.Thick < StandCm) return OverThin(L, T);
    // Up to it, hands on it; to one higher than you reach, off the ground as far as that takes.
    const float Hang = FMath::Max(L.Feet.Z, Top - HangCm);
    if (T < ReachS)
    {
        const float K = Ease(T / ReachS);
        P.Feet = FMath::Lerp(L.Feet, FVector(Close.X, Close.Y, L.bWire ? L.Feet.Z : Hang), static_cast<double>(K)); P.Hands = K;
        return P;
    }
    T -= ReachS;
    const FVector Hung(Close.X, Close.Y, L.bWire ? L.Feet.Z : Hang);
    if (How == EKerbsideClimb::Over && L.Rise <= VaultCm && L.Edge.Z - L.Beyond.Z <= VaultCm + 60.f)
    {
        // A low one in one go: a hand on it, the legs over, down on the other side.
        const float K = FMath::Clamp(T / VaultS, 0.f, 1.f);
        P.Phase = 1; P.Hands = K < .6f ? 1.f : FMath::Clamp(1.f - (K - .6f) * 5.f, 0.f, 1.f);
        // (Risen before the face is reached, and not come down till the far one is passed.)
        const float Over = Ease(FMath::Clamp((K - .22f) / .5f, 0.f, 1.f)), Up = Ease(K / .34f), Down = Ease((K - .6f) / .4f), High = Top - 12.f;
        P.Feet = FMath::Lerp(FVector(Close.X, Close.Y, 0.0), FVector(L.Beyond.X, L.Beyond.Y, 0.0), static_cast<double>(Over));
        P.Feet.Z = K < .6f ? FMath::Lerp<double>(Hung.Z, High, Up) : FMath::Lerp<double>(High, L.Beyond.Z, Down);
        P.bDone = K >= 1.f;
        return P;
    }
    // Up it: the feet to its top, on its face as they come. (All the way, where there is a slant to go in over.)
    const float Under = L.Back > 0.f ? 1.f : 14.f;
    const float Rises = UpS(L), Over = How == EKerbsideClimb::Up ? OverS * .7f : OverS;
    const FVector Peak = How == EKerbsideClimb::Up ? L.Top : FVector(L.Edge.X, L.Edge.Y, Top) - Out * (L.Thick * .5f);
    if (T < Rises)
    {
        const float K = Ease(T / Rises);
        P.Phase = 1; P.Hands = 1.f; P.Soles = FMath::Min(1.f, FMath::Min(K, 1.f - K) * 6.f);
        P.Feet = FVector(Close.X, Close.Y, FMath::Lerp<double>(Hung.Z, Top - Under, K));
        return P;
    }
    T -= Rises;
    if (How == EKerbsideClimb::Up)
    {
        const float K = Ease(T / Over);
        P.Phase = 1; P.Hands = 1.f - K;
        P.Feet = FMath::Lerp(FVector(Close.X, Close.Y, Top - Under), Peak + FVector(0.0, 0.0, 1.0), static_cast<double>(K));
        P.Feet.Z = FMath::Max(P.Feet.Z, K > .25f ? L.Top.Z : P.Feet.Z);
        P.bDone = T >= Over;
        return P;
    }
    const FVector Far(L.Beyond.X, L.Beyond.Y, 0.0);
    if (T < Over)
    {
        // A leg over, and round to face it from the other side: the feet no lower than its top till they are past it.
        const float K = Ease(T / Over);
        P.Phase = 1; P.Hands = 1.f;
        P.Feet = FMath::Lerp(FVector(Close.X, Close.Y, 0.0), Far, static_cast<double>(K));
        P.Feet.Z = Top - 14.f + 18.f * FMath::Sin(K * UE_PI);
        P.Yaw = In + 180.f * K;
        return P;
    }
    T -= Over;
    P.Yaw = In + 180.f;
    const float Low = HungFeet(L), Lower = LowerS(L);
    if (T < Lower)
    {
        const float K = Ease(T / Lower);
        P.Phase = 2; P.Hands = 1.f; P.Soles = FMath::Min(1.f, FMath::Min(K, 1.f - K) * 6.f);
        P.Feet = FVector(Far.X, Far.Y, FMath::Lerp<double>(Top - 14.f, Low, K));
        return P;
    }
    T -= Lower;
    P.Phase = 3;
    P.Feet = FVector(Far.X, Far.Y, FMath::Max<double>(L.Beyond.Z, Low - .5f * FallCm * T * T));
    P.bDone = P.Feet.Z <= L.Beyond.Z + .01;
    return P;
}

#if !UE_BUILD_SHIPPING
namespace { float ClimbHeldAt = -1.f; }
static FAutoConsoleCommand ShowClimbAt(TEXT("Kerbside.ClimbAt"), TEXT("Kerbside.ClimbAt [seconds]: for pictures, a climb goes so far and is held there, till a later moment is said; none: it goes on"),
    FConsoleCommandWithArgsDelegate::CreateLambda([](const TArray<FString>& Args) { ClimbHeldAt = Args.Num() ? FCString::Atof(*Args[0]) : -1.f; }));
#endif

// ---- done ----------------------------------------------------------------------------------------------

bool UKerbsideClimb::Jumped(AKerbsideWalker* By)
{
    if (!By || How != EKerbsideClimb::None || By->IsCarried()) return How != EKerbsideClimb::None;
    const AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld());
    const UKerbsideGlass* Glass = GetWorld()->GetSubsystem<UKerbsideGlass>();
    if ((Play && (Play->IsHeld() || Play->IsPhoneOut())) || (Glass && Glass->IsClimbing()) || UKerbsideWork::UnderWay(GetWorld())) return false;
    if (By->GetCharacterMovement()->IsSwimming()) return false;
    FKerbsideLedge Found;
    // (As far as the page's reach, standing; running, as much further as the jump carries before its hands are up.)
    const float Speed = By->GetVelocity().Size2D();
    if (Look(By, 78.f + Speed * .22f, Found))
    {
        if (const EKerbsideClimb What = Decide(Found, UKerbsideAble::Of(GetWorld()).ReachCm); What != EKerbsideClimb::None) { Begin(By, Found, What); return true; }
        Found.Not = !Found.bBeyond && !Found.bOnTop ? TEXT("nowhere to come down") : TEXT("no way back from there");
    }
    // (Said, so that a fence that is not climbed tells why. Nothing in reach says nothing.)
    if (Found.Not) UE_LOG(LogTemp, Display, TEXT("Kerbside climb: not this, %s: %.0f cm up, %.0f thick, %s"), Found.Not, Found.Rise, Found.Thick, *GetNameSafe(Found.Of.Get()));
    WantHold();
    return false;
}

void UKerbsideClimb::Begin(AKerbsideWalker* By, const FKerbsideLedge& Found, EKerbsideClimb What)
{
    Who = By; Ledge = Found; How = What; For = WantFor = 0.f; Phase = INDEX_NONE;
    UE_LOG(LogTemp, Display, TEXT("Kerbside climb: %s, %.0f cm up, %.0f thick, at %s"), What == EKerbsideClimb::Up ? TEXT("on to it") : TEXT("over it"), Found.Rise, Found.Thick, *Found.Edge.ToCompactString());
    By->Carry(true);
}

void UKerbsideClimb::End(bool bLand)
{
    AKerbsideWalker* Goes = Who.Get();
    How = EKerbsideClimb::None; Who.Reset(); Phase = INDEX_NONE;
    if (!Goes) return;
    UKerbsideGaitAnim* Gait = Cast<UKerbsideGaitAnim>(Goes->GetMesh()->GetAnimInstance());
    if (Gait && bLeads) { Gait->bLed = false; Gait->Climb = FKerbsideClimbFit(); }
    bLeads = false;
    if (!Goes->IsCarried()) return;
    Goes->Carry(false);
    if (Gait && bLand && Gait->Has(TEXT("Land"))) Goes->PlayAct(TEXT("Land"));
}

void UKerbsideClimb::Show(AKerbsideWalker* Goes, const FKerbsideClimbPose& Pose, float Dt)
{
    UKerbsideGaitAnim* Gait = Cast<UKerbsideGaitAnim>(Goes->GetMesh()->GetAnimInstance());
    if (!Gait) return;
    Gait->Speed = Gait->Turning = 0.f;
    const FKerbsideMoves* Book = Pose.Move && Gait->CanWear() ? FKerbsideMoves::Get() : nullptr;
    const FKerbsideMove* Move = Book ? Book->Find(FName(Pose.Move)) : nullptr;
    if (Move)
    {
        // The very picture of the move whose place the body is in.
        if (!bLeads) { Gait->Once(NAME_None); Gait->bLed = bLeads = true; }
        if (Gait->Move != Move) Gait->MixFor = .28f;
        Gait->SetMove(Move, Pose.MoveAt, FMath::Min(1.f, Gait->MoveShare + Dt * 6.f));
        Phase = Pose.Phase;
    }
    else if (bLeads) { Gait->bLed = bLeads = false; Phase = INDEX_NONE; }
    if (!Move && Pose.Phase != Phase)
    {
        // The captured moves, the nearest there are (docs/200-play.md has the ones asked for).
        Phase = Pose.Phase;
        const bool bLow = How == EKerbsideClimb::Over && Ledge.Rise <= VaultCm;
        const FName Act = Phase == 0 ? (bLow ? NAME_None : First(Gait, { TEXT("JumpCatch"), TEXT("ReachUp") })) : Phase == 1 ? (bLow ? (Ledge.Rise < 75.f ? First(Gait, { TEXT("StepOver"), TEXT("Vault") }) : First(Gait, { TEXT("FenceVault"), TEXT("Vault") })) : Ledge.bWire ? First(Gait, { TEXT("FenceClimb"), TEXT("FenceUp"), TEXT("ClimbUp"), TEXT("Vault") })
            : Ledge.Rise > 170.f ? First(Gait, { TEXT("WallPullUp"), TEXT("ClimbUp"), TEXT("Vault") }) : First(Gait, { TEXT("ClimbUp"), TEXT("Vault") })) : Phase == 2 ? First(Gait, { TEXT("ClimbDown"), TEXT("ReachUp") }) : NAME_None;
        if (!Act.IsNone()) Goes->PlayAct(Act); else if (Phase > 0) Goes->HoldAct(NAME_None);
        // (As long as this part of the climb is: the fence is its own height, and the captured one was another.)
        const float Takes = Phase == 1 ? (bLow ? VaultS : UpS(Ledge) + OverS) : Phase == 2 ? LowerS(Ledge) : 0.f;
        if (!Act.IsNone() && Takes > 0.f) Gait->PlayIn(Takes);
    }
    // Over something thin in a captured move: the whole body made to fit it (KerbsideClimbFit.h).
    Gait->Climb = Move ? FKerbsideClimbFit::For(Ledge, Pose, 100.0 * Goes->GetMesh()->GetComponentScale().Z) : FKerbsideClimbFit();
    if (Gait->Climb.IsOn())
    {
        // (Seen in the game, 1 January: the hands 8 to 20 cm over the rail. The body stands on its soles, higher than its own floor.)
        Gait->Climb.Up = static_cast<float>((Goes->GetMesh()->GetComponentLocation().Z - Ledge.Edge.Z) / (100.0 * Goes->GetMesh()->GetComponentScale().Z));
        Gait->Climb.bOnSoles = true;
        Gait->Limbs.Clear(); return;
    }
    // Hands on its own top, a shoulder's width apart; feet on its own face, one after the other up the rungs of it.
    Gait->Limbs.Clear();
    const bool bFar = Pose.Phase >= 2 || (Pose.Phase == 1 && FMath::Abs(FMath::FindDeltaAngleDegrees(Pose.Yaw, static_cast<float>(FMath::RadiansToDegrees(FMath::Atan2(-Ledge.Out.Y, -Ledge.Out.X))))) > 90.f);
    const FVector Out(bFar ? -Ledge.Out : Ledge.Out, 0.0), Right = FRotator(0.f, Pose.Yaw, 0.f).RotateVector(FVector::RightVector);
    const FVector Line = Ledge.Edge - FVector(Ledge.Out, 0.0) * FMath::Min(Ledge.Thick * .5f, 9.f);
    // (Wire is held as high as the arms go, not at a top that is further.)
    const double High = FMath::Min(Line.Z, Pose.Feet.Z + (Ledge.bWire ? 185.0 : 1000.0));
    for (int32 S = 0; S < 2; ++S)
    {
        const double Side = S == 0 ? -1.0 : 1.0;
        const FVector Wrist = FVector(Line.X, Line.Y, High + 3.0) + Right * Side * 21.0 + (High < Line.Z ? Out * (Ledge.Thick * .5 + 3.0) : FVector::ZeroVector);
        Gait->Limbs.Want(Goes->GetMesh(), S == 0 ? FKerbsideLimbs::LeftHand : FKerbsideLimbs::RightHand, Wrist, Pose.Hands);
        if (Pose.Soles > 0.f)
        {
            const double Step = 34.0, Rung = (FMath::FloorToDouble((Pose.Feet.Z - Ledge.Feet.Z) / Step + (S == 0 ? .5 : 0.0)) + (S == 0 ? .5 : 1.0)) * Step;
            const FVector Ankle = FVector(FVector2D(bFar ? Ledge.Edge - Out * -Ledge.Thick : Ledge.Edge), FMath::Min(Ledge.Feet.Z + Rung, Ledge.Edge.Z - 12.0)) + Out * (11.0 + Ledge.Back) + Right * Side * 13.0;
            Gait->Limbs.Want(Goes->GetMesh(), S == 0 ? FKerbsideLimbs::LeftFoot : FKerbsideLimbs::RightFoot, Ankle, Pose.Soles);
        }
    }
}

void UKerbsideClimb::Initialize(FSubsystemCollectionBase& Collection)
{
    Super::Initialize(Collection);
    // (After everybody's tick, as it was: the pose of a frame was made for the place of the one before, and the hands rode up with the
    // body by as much as it rises in a frame, 10 cm at 30 a second. Seen in the game, 1 January.)
    Each = FWorldDelegates::OnWorldPreActorTick.AddWeakLambda(this, [this](UWorld* W, ELevelTick, float Dt) { if (W == GetWorld() && W->IsGameWorld() && !W->IsPaused()) Step(Dt); });
}

void UKerbsideClimb::Deinitialize() { FWorldDelegates::OnWorldPreActorTick.Remove(Each); Super::Deinitialize(); }

void UKerbsideClimb::Tick(float Dt)
{
    Super::Tick(Dt);
    if (!GetWorld()->IsGameWorld()) return;
    if (How != EKerbsideClimb::None || WantFor <= 0.f) return;
    // After a jump at it: whatever that brings you to is taken hold of, for as long as you are going at it. As the knees bend, in the
    // air, and where you have come down short of it and run on. (It was forgotten as you landed, and you stood against the fence.)
    const APlayerController* PC = GetWorld()->GetFirstPlayerController();
    // (Nobody playing here: nobody's wish is dropped for it, KerbsideClimbTests.cpp goes at its fences without a player.)
    if (PC) Seek(Cast<AKerbsideWalker>(PC->GetPawn()), Dt);
}

void UKerbsideClimb::Seek(AKerbsideWalker* By, float Dt)
{
    if (How != EKerbsideClimb::None || WantFor <= 0.f) return;
    WantFor -= Dt;
    if (!By || By->IsCarried() || By->IsHeldFast() || By->IsSat() || By->IsFlying()) { WantFor = 0.f; return; }
    const bool bOff = By->GetCharacterMovement()->IsFalling(); const float Speed = By->GetVelocity().Size2D();
    // (Going at it, or pushing against it: whoever comes down right before a knee-high wall is stopped by it in the same frame.)
    const bool bAtIt = Speed > 60.f || !By->KeysHeld().IsNearlyZero() || !By->GetCharacterMovement()->GetCurrentAcceleration().IsNearlyZero();
    FKerbsideLedge Found;
    if (bAtIt && Look(By, bOff ? 52.f + Speed * .04f : 78.f + Speed * .22f, Found, bOff))
        if (const EKerbsideClimb What = Decide(Found, UKerbsideAble::Of(GetWorld()).ReachCm); What != EKerbsideClimb::None) Begin(By, Found, What);
}

void UKerbsideClimb::Step(float Dt)
{
    if (How == EKerbsideClimb::None) return;
    AKerbsideWalker* Goes = Who.Get();
    // (Taken hold of, or put somewhere else: it is over.)
    if (!Goes || !Goes->IsCarried()) { End(false); return; }
    For += FMath::Min(Dt, .1f) * UKerbsideAble::Of(GetWorld()).Climb;
#if !UE_BUILD_SHIPPING
    if (ClimbHeldAt >= 0.f) For = FMath::Min(For, ClimbHeldAt);
#endif
    const FKerbsideClimbPose Pose = At(Ledge, How, For);
    Goes->CarryTo(Pose.Feet, Pose.Yaw);
    Show(Goes, Pose, FMath::Min(Dt, .1f));
    // (Down from a height, or on to something: into the knees. A low one was walked off, and that is in the move.)
    if (Pose.bDone) UKerbsideAble::Climbed(GetWorld(), Ledge.Rise);
    if (Pose.bDone) End(How == EKerbsideClimb::Up || Ledge.Thick >= StandCm || (Pose.Phase == 3 && Pose.MoveAt < VaultEnds - .02f));
}
