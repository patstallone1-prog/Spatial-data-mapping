#include "KerbsideAble.h"

#include "Engine/Canvas.h"
#include "Engine/World.h"
#include "GameFramework/Character.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "KerbsideCarDrive.h"
#include "KerbsideClimb.h"
#include "KerbsideJson.h"
#include "KerbsidePen.h"
#include "KerbsidePlay.h"
#include "KerbsideWater.h"

using namespace KerbsideJson;
using namespace KerbsidePen;

FKerbsideFactors FKerbsideFactors::From(const TSharedPtr<FJsonObject>& Told)
{
    FKerbsideFactors F;
    const auto Take = [&](const TCHAR* Key, float& Into, float Least, float Most) { Into = FMath::Clamp(Float(Told, Key, Into), Least, Most); };
    Take(TEXT("run"), F.Run, .6f, 1.1f); Take(TEXT("sprint"), F.Sprint, .6f, 1.25f); Take(TEXT("start"), F.Start, .6f, 1.5f); Take(TEXT("turn"), F.Turn, .6f, 1.35f);
    Take(TEXT("jump"), F.Jump, .6f, 1.15f); Take(TEXT("keeps"), F.Keeps, .5f, 1.f); Take(TEXT("reach"), F.ReachCm, 0.f, 25.f); Take(TEXT("climb"), F.Climb, .6f, 1.35f);
    Take(TEXT("swim"), F.Swim, .4f, 1.35f); Take(TEXT("dive"), F.Dive, .4f, 1.4f); Take(TEXT("bike"), F.Bike, .5f, 1.2f); Take(TEXT("bike_turn"), F.BikeTurn, .6f, 1.35f);
    Take(TEXT("bike_brake"), F.BikeBrake, .6f, 1.4f); Take(TEXT("rough"), F.Rough, 1.f, 1.5f); Take(TEXT("brake"), F.Brake, .7f, 1.25f); Take(TEXT("steer"), F.Steer, .7f, 1.3f);
    F.bSink = !HasNum(Told, TEXT("run")) || Flag(Told, TEXT("sink"));
    return F;
}

const FKerbsideFactors& UKerbsideAble::Of(const UWorld* World)
{
    static const FKerbsideFactors Begins;
    const UKerbsideAble* A = In(World);
    return A ? A->Is : Begins;
}

FKerbsideCarDrive UKerbsideAble::Driven(const UWorld* World, const FKerbsideCarDrive& Drive)
{
    const FKerbsideFactors& F = Of(World);
    FKerbsideCarDrive Out = Drive;
    Out.BrakeCm *= F.Brake; Out.Wheel *= F.Steer; Out.GripCm *= 1.f + (F.Steer - 1.f) * .4f;
    return Out;
}

bool UKerbsideAble::IsUnder(const APawn* Pawn)
{
    const ACharacter* Who = Cast<ACharacter>(Pawn);
    const UKerbsideMovement* Move = Who ? Cast<UKerbsideMovement>(Who->GetCharacterMovement()) : nullptr;
    // (Afloat the head is just out: nine tenths of the body is under, by its buoyancy.)
    return Move && Move->IsSwimming() && Move->KerbsideImmersion() > .985f;
}

void UKerbsideAble::Jumped(const UWorld* World, bool bLeap) { if (UKerbsideAble* A = In(World)) { ++A->Jumps; if (bLeap) ++A->Leaps; } }
void UKerbsideAble::Climbed(const UWorld* World, float RiseCm) { if (UKerbsideAble* A = In(World)) { ++A->Climbs; A->RiseCm = RiseCm; } }

FString UKerbsideAble::Telling(const APawn* Pawn) const
{
    const ACharacter* Who = Cast<ACharacter>(Pawn);
    const UCharacterMovementComponent* Move = Who ? Who->GetCharacterMovement() : nullptr;
    const TCHAR* How = !Move ? nullptr : Move->IsSwimming() ? (IsUnder(Pawn) ? TEXT("dive") : TEXT("swim")) : UKerbsideClimb::IsUp(GetWorld()) ? TEXT("climb") : Move->IsFalling() ? TEXT("air") : nullptr;
    return FString::Printf(TEXT(",\"did\":{\"jumps\":%d,\"leaps\":%d,\"climbs\":%d,\"rise\":%.0f}"), Jumps, Leaps, Climbs, RiseCm) + (How ? FString::Printf(TEXT(",\"how\":\"%s\""), How) : FString());
}

void UKerbsideAble::Read(const TSharedPtr<FJsonObject>& Play)
{
    Is = FKerbsideFactors::From(Obj(Play, TEXT("able")));
    const double Now = GetWorld()->GetRealTimeSeconds();
    TArray<FGain> Next;
    for (const auto& O : Objects(Play, TEXT("gained")))
    {
        const int32 N = static_cast<int32>(Num(O, TEXT("n")));
        const FGain* Had = Gains.FindByPredicate([N](const FGain& G) { return G.N == N; });
        if (Had) Next.Add(*Had); else Next.Add({ N, Str(O, TEXT("text")), Str(O, TEXT("sub")), Str(O, TEXT("icon")), Flag(O, TEXT("big")), Now });
    }
    Gains = MoveTemp(Next);
}

float UKerbsideAble::Seen(float Age, bool bBig)
{
    // (Gone a little before the city takes it down: it fades and is never cut off.)
    const float Up = bBig ? 4.3f : 1.9f;
    return FMath::SmoothStep(0.f, .18f, Age) * (1.f - FMath::SmoothStep(Up - .5f, Up, Age));
}

float UKerbsideAble::LiftFor(float Tall, TConstArrayView<FVector2f> Taken)
{
    float Lift = 0.f;
    for (bool bMoved = true; bMoved;)
    {
        bMoved = false;
        for (const FVector2f& T : Taken) if (Lift < T.X + T.Y && T.X < Lift + Tall) { Lift = T.X + T.Y; bMoved = true; }
    }
    return Lift;
}

void UKerbsideAble::DrawOn(UCanvas* Canvas, float Edge, float Foot, TFunctionRef<UTexture2D*(const FString&, int32)> Picture) const
{
    const double Now = GetWorld()->GetRealTimeSeconds();
    const float U = FMath::Clamp(Canvas->ClipY / 900.f, .8f, 2.4f);
    const auto Place = [&](FGain& G, float High)
    {
        if (G.Lift < 0.f)
        {
            TArray<FVector2f, TInlineAllocator<4>> Taken;
            for (const FGain& O : Gains) if (O.Lift >= 0.f && Seen(static_cast<float>(Now - O.At), O.bBig) > .01f) Taken.Add(FVector2f(O.Lift, O.Tall));
            G.Lift = LiftFor(High + 8.f, Taken); G.Tall = High + 8.f;
        }
        return FMath::RoundToDouble(Foot - (G.Lift + High + 2.f) * U);
    };
    for (FGain& G : Gains)
    {
        const float Share = Seen(static_cast<float>(Now - G.At), G.bBig);
        if (Share <= .01f) continue;
        FPen P{ Canvas, FVector2D(Edge, 0.0), U, [&Picture](const FString& Name, int32 Pixels) { return Picture(Name, Pixels); } };
        if (!G.bBig)
        {
            const float Wide = P.Wide(G.Text, 15.f, true) + 42.f;
            P.At.Y = Place(G, 28.f);
            P.Round(0.f, 0.f, Wide, 28.f, 14.f, Hex(0x0b0e12, .6f * Share));
            P.Draw(G.Icon, 9.f, 6.f, 16.f, FLinearColor(1.f, 1.f, 1.f, .85f * Share)); P.Say(G.Text, 30.f, 4.5f, 15.f, FLinearColor(1.f, 1.f, 1.f, Share), true);
            continue;
        }
        const TArray<FString> Sub = P.Fit(G.Sub, 15.f, 236.f, 3);
        const float High = 42.f + Sub.Num() * 20.f;
        P.At.Y = Place(G, High);
        P.Round(0.f, 0.f, 312.f, High, 14.f, Hex(0x0b0e12, .8f * Share));
        P.Round(10.f, 10.f, 40.f, 40.f, 11.f, Hex(0x1f8fe5, Share)); P.Draw(G.Icon, 18.f, 18.f, 24.f, FLinearColor(1.f, 1.f, 1.f, Share));
        P.Say(G.Text, 62.f, 9.f, 18.f, FLinearColor(1.f, 1.f, 1.f, Share), true);
        for (int32 I = 0; I < Sub.Num(); ++I) P.Say(Sub[I], 62.f, 32.f + I * 20.f, 15.f, Hex(0xd5dcec, Share));
    }
}
