// For the picture tour (AKerbsideWalker::TakeTour): the first race of the Hush Hush Racing Club from the founder walking up to the prize and
// the club's messages, gone through by itself. Each picture is taken when its moment is there, and the log says how long each step took.
// "Kerbside.RaceLook <folder> [how much of its grip it drives with, .6]". The helper must be started with KERBSIDE_TRY=1 and a save made for it
// (server/live/race-try.mjs). Pictures only: none of it is in a shipped build.
#include "KerbsideRace.h"

#if !UE_BUILD_SHIPPING
#include "Components/InstancedStaticMeshComponent.h"
#include "Containers/Ticker.h"
#include "Engine/Engine.h"
#include "Engine/World.h"
#include "GameFramework/PlayerController.h"
#include "HAL/IConsoleManager.h"
#include "KerbsideChoices.h"
#include "KerbsideJson.h"
#include "KerbsideLiveCity.h"
#include "KerbsidePlay.h"
#include "KerbsideWorldActors.h"
#include "Kismet/KismetSystemLibrary.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "Misc/Paths.h"
#include "UnrealClient.h"

struct FKerbsideRaceLook
{
    TWeakObjectPtr<UWorld> World;
    FString Folder, Thread;
    float Grip = .6f;
    int32 Step = 0, Shots = 0, CountSeen = 0, Backs = 0, Waits = 0;
    double Was = 0.0, SaidAt = 0.0;
    double Began = 0.0, StepAt = 0.0, AskedAt = -10.0, StuckAt = 0.0, TurnedAt = 0.0, Top = 0.0, SweptAt = 0.0;
    bool bShot = false, bShot2 = false, bBend = false, bMid = false, bAsking = false, bTried = false, bLate = false;
    bool bWhole = false;   // (the whole course, and not only its beginning and its end)

    static TSharedPtr<FKerbsideRaceLook>& Now() { static TSharedPtr<FKerbsideRaceLook> Is; return Is; }

    void Shot(const TCHAR* Name) { ++Shots; FScreenshotRequest::RequestScreenshot(FPaths::Combine(Folder, FString(Name) + TEXT(".png")), false, false); UE_LOG(LogTemp, Display, TEXT("Kerbside race look: picture %s"), Name); }
    void Next(double T, const TCHAR* Did)
    {
        UE_LOG(LogTemp, Display, TEXT("Kerbside race look: %s, %.1f s (%.1f s in all)"), Did, T - StepAt, T - Began);
        ++Step; StepAt = T; bShot = bShot2 = false; Waits = 0;
    }
    static void Pedals(float Gas, float Wheel, bool bOff = false)
    {
        if (IConsoleVariable* V = IConsoleManager::Get().FindConsoleVariable(TEXT("Kerbside.Drive"))) V->Set(bOff ? TEXT("") : *FString::Printf(TEXT("%.3f %.3f"), Gas, Wheel), ECVF_SetByCode);
    }

    /** What is round the car when it is held up, for the log. */
    void Around(const AKerbsideCar& Car, const TCHAR* Why, double V) const
    {
        const FVector Me = Car.GetActorLocation(); const FVector2D Ahead = FVector2D(Car.GetActorForwardVector()).GetSafeNormal(), Right(-Ahead.Y, Ahead.X);
        FString Said;
        TArray<FString> Ids; TArray<FKerbsideBody2D> Bodies;
        if (const AKerbsidePlay* P = AKerbsidePlay::In(World.Get()); P && P->City) P->City->VehiclesNear(Me, 1200.0, Ids, Bodies, Car.Id);
        for (int32 I = 0; I < Ids.Num(); ++I) { const FVector2D D = Bodies[I].At - FVector2D(Me); Said += FString::Printf(TEXT("; %s %.1f m ahead, %.1f m right, %.0f km/h"), *Ids[I], FVector2D::DotProduct(D, Ahead) / 100.0, FVector2D::DotProduct(D, Right) / 100.0, Bodies[I].Velocity.Size() * .036); }
        FHitResult Hit; FCollisionQueryParams Ask(SCENE_QUERY_STAT(KerbsideRaceLook), false, &Car);
        if (World->SweepSingleByObjectType(Hit, Me, Me + FVector(Ahead, 0.0) * 420.0, FQuat::Identity, FCollisionObjectQueryParams(ECC_WorldStatic), FCollisionShape::MakeSphere(40.f), Ask)) Said += FString::Printf(TEXT("; before it %s, %.1f m, slope %.2f"), *GetNameSafe(Hit.GetComponent() && Hit.GetComponent()->GetOwner() ? static_cast<const UObject*>(Hit.GetComponent()->GetOwner()) : Hit.GetComponent()), Hit.Distance / 100.0, Hit.ImpactNormal.Z);
        UE_LOG(LogTemp, Display, TEXT("Kerbside race look: %s at %.0f %.0f, %.0f km/h%s"), Why, Me.X, Me.Y, V * .036, *Said);
    }

    /** Along the strip as somebody drives: towards a point ahead of it, no faster than the bends in reach let it. */
    void Drive(const UKerbsideRace& Race, const AKerbsideCar& Car, double T)
    {
        const TArray<FVector2D>& Line = Race.Line;
        if (Line.Num() < 4 || Race.Here < 0) { Pedals(0.f, 0.f); return; }
        const int32 N = Line.Num();
        const double Cm = FVector2D::Distance(Line[0], Line[1]), V = FMath::Max(0.f, Car.Going.Speed);
        const auto At = [&](int32 I) { return Line[Race.bRing ? I % N : FMath::Min(I, N - 1)]; };
        const FVector2D Me(Car.GetActorLocation()), Ahead = FVector2D(Car.GetActorForwardVector()).GetSafeNormal();
        const double Look = 420.0 + V * .42;
        // (Round whoever is before it, on the side with more room, and not into them.)
        double Slow = 1e9, Aside = 0.0;
        {
            TArray<FString> Ids; TArray<FKerbsideBody2D> Bodies; const FVector2D Right(-Ahead.Y, Ahead.X);
            if (const AKerbsidePlay* P = AKerbsidePlay::In(World.Get()); P && P->City) P->City->VehiclesNear(Car.GetActorLocation(), 4500.0, Ids, Bodies, Car.Id);
            for (const FKerbsideBody2D& B : Bodies)
            {
                const double Far = FVector2D::DotProduct(B.At - Me, Ahead), Side = FVector2D::DotProduct(B.At - Me, Right), Goes = FVector2D::DotProduct(B.Velocity, Ahead);
                if (Far < 100.0 || FMath::Abs(Side) > 240.0 || Goes > V) continue;
                if (Far < 2800.0) Aside = Side > 0.0 ? -FMath::Min(260.0, 270.0 - Side) : FMath::Min(260.0, 270.0 + Side);
                if (FMath::Abs(Side) < 195.0) Slow = FMath::Min(Slow, FMath::Sqrt(FMath::Square(FMath::Max(0.0, Goes)) + 2.0 * 420.0 * FMath::Max(0.0, Far - 620.0)));
            }
        }
        const FVector2D On = At(Race.Here + FMath::Max(1, FMath::CeilToInt32(Look / Cm))), Next2 = At(Race.Here + FMath::Max(1, FMath::CeilToInt32(Look / Cm)) + 2), Way2 = (Next2 - On).GetSafeNormal();
        const FVector2D To = On + FVector2D(-Way2.Y, Way2.X) * Aside - Me;
        const double Off = FMath::Atan2(FVector2D::CrossProduct(Ahead, To), FVector2D::DotProduct(Ahead, To)), Bend = 2.0 * FMath::Sin(FMath::Clamp(Off, -1.5, 1.5)) / FMath::Max(200.0, To.Size());
        const double Most = FMath::Max(1e-5f, FKerbsideCarHandling::Bend(static_cast<float>(V), 276.f, Car.Drive));
        double Want = 2150.0;
        const int32 Span = FMath::Max(1, FMath::RoundToInt32(400.0 / Cm));
        for (double Far = 0.0; Far < 900.0 + V * V / 1000.0; Far += 200.0)
        {
            const double K = FMath::Abs(UKerbsideRace::BendAt(Line, Race.bRing, Race.Here + FMath::RoundToInt32(Far / Cm), Span));
            Want = FMath::Min(Want, FMath::Sqrt(Car.Drive.GripCm * Grip / FMath::Max(K, 1e-5) + 2.0 * 480.0 * FMath::Max(0.0, Far - 250.0)));
        }
        Want = FMath::Min(Want, Slow);
        Top = FMath::Max(Top, V);
        if (Was - V > 140.0) Around(Car, TEXT("struck"), V);
        Was = V;
        if (V < 250.0 && T - StepAt > 4.0 && T - SaidAt > 1.0) { SaidAt = T; Around(Car, TEXT("slow"), V); }
        double Gas = FMath::Clamp((Want - V) / 160.0, -1.0, 1.0);
        if (V < 120.0) Gas = FMath::Max(Gas, .5);
        Pedals(static_cast<float>(Gas), static_cast<float>(FMath::Clamp(Bend / Most, -1.0, 1.0)));
        // (Held while the street it was set down on is read: that is no standing still, and being put back again cost it the race.)
        if (V > 80.0 || UKerbsideRace::Holds(World.Get())) StuckAt = T;
        else if (T - StuckAt > 4.0 && Race.State == TEXT("race")) { StuckAt = T; ++Backs; UE_LOG(LogTemp, Warning, TEXT("Kerbside race look: stood at %.0f %.0f, back to the course"), Me.X, Me.Y); if (AKerbsidePlay* P = Race.Play()) P->Act(TEXT("race_back")); }
    }

    bool Tick()
    {
        UWorld* W = World.Get();
        UKerbsideRace* Race = UKerbsideRace::In(W);
        AKerbsidePlay* P = AKerbsidePlay::In(W);
        APlayerController* PC = W ? W->GetFirstPlayerController() : nullptr;
        if (!W || !PC || !Race) return false;
        const double T = W->GetRealTimeSeconds(), For = T - StepAt;
        if (!P || !P->City) return true;
        UKerbsideChoices* Ask = UKerbsideChoices::In(W);
        AKerbsideCar* Car = P->Driving.Get();
        // (On a machine with too little room, what has gone is given back soon.)
        if (T - SweptAt > 20.0) { SweptAt = T; if (GEngine) GEngine->ForceGarbageCollection(true); }
        const bool bClear = Race->Dark < .03f && !Race->bPutting;
        // (How long each may take at the most; then it is over, and the log says where.)
        static const float Longest[] = { 60.f, 55.f, 45.f, 30.f, 45.f, 25.f, 20.f, 195.f, 20.f, 30.f, 20.f };
        // (The meeting went wrong: said, and on to the line all the same, so that the race itself is seen.)
        if ((Step == 1 || Step == 2) && For > Longest[Step])
        {
            Shot(TEXT("98-no-meeting")); UE_LOG(LogTemp, Error, TEXT("Kerbside race look: the meeting was not done in %.0f s, step %d (the city says \"%s\")"), For, Step, *Race->Phase);
            P->City->Ask(TEXT("{\"act\":\"race_try\",\"skip\":true}"), [](const TSharedPtr<FJsonObject>&) {});
            Step = 2; Next(T, TEXT("the meeting left out"));
            return true;
        }
        if (Step < UE_ARRAY_COUNT(Longest) && For > Longest[Step]) { Shot(TEXT("99-stopped-here")); UE_LOG(LogTemp, Error, TEXT("Kerbside race look: step %d was not done in %.0f s (the city says \"%s\", \"%s\")"), Step, For, *Race->Phase, *Race->State); Pedals(0.f, 0.f, true); Step = 100; StepAt = T; return true; }
        if (Step < 100 && T - Began > 290.0) { Shot(TEXT("99-too-long")); UE_LOG(LogTemp, Error, TEXT("Kerbside race look: five minutes are over, at step %d"), Step); Pedals(0.f, 0.f, true); Step = 100; StepAt = T; return true; }
        // (Turned to him as he comes and while he talks: he walks round what stands in his way.)
        const auto Look = [&]
        {
            const FVector2D To = Race->ByAt - FVector2D(PC->GetPawn() ? PC->GetPawn()->GetActorLocation() : FVector::ZeroVector);
            if (To.Size() > 30.0) PC->SetControlRotation(FRotator(-8.f, FMath::RadiansToDegrees(FMath::Atan2(To.Y, To.X)), 0.f));
            return To;
        };
        switch (Step)
        {
        case 0:   // a car of your own, and somebody is to come
            if (!bAsking && T - AskedAt > 1.5)
            {
                bAsking = true; AskedAt = T;
                P->City->Ask(TEXT("{\"act\":\"race_try\"}"), [](const TSharedPtr<FJsonObject>& Told)
                {
                    if (const TSharedPtr<FKerbsideRaceLook> L = Now()) { L->bAsking = false; L->Thread = KerbsideJson::Str(Told, TEXT("thread")); L->bTried = KerbsideJson::Flag(Told, TEXT("ok")); if (!L->bTried) UE_LOG(LogTemp, Display, TEXT("Kerbside race look: the helper says %s"), *KerbsideJson::Str(Told, TEXT("error"))); }
                });
            }
            if (bTried) Next(T, TEXT("a car bought, the founder asked for"));
            break;
        case 1:   // he walks up
            if (Race->Phase == TEXT("come"))
            {
                const FVector2D To = Look();
                if (!bShot && To.Size() < 900.0) { bShot = true; Shot(TEXT("01-he-walks-up")); }
            }
            if (Race->Phase == TEXT("talk")) Next(T, TEXT("he walked up"));
            break;
        case 2:   // he asks (the view turns by itself: UKerbsideRace::Meet)
            if (!bShot2 && For > 2.5) { bShot2 = true; Shot(TEXT("02-he-asks")); }
            if (P->Hints.ContainsByPredicate([](const AKerbsidePlay::FHint& H) { return H.Id == TEXT("yes"); }))
            {
                if (!Waits) { Waits = 1; TurnedAt = T; }
                if (Waits == 1 && T - TurnedAt > .9) { Waits = 2; Shot(TEXT("03-your-answers")); }
                if (Waits == 2 && T - TurnedAt > 1.3) { P->Act(TEXT("pick"), TEXT("\"id\":\"yes\"")); Next(T, TEXT("asked, and yes")); }
            }
            break;
        case 3:   // the cut
            if (Race->bCut && Race->Dark > .97f) { if (!bShot) { bShot = true; Shot(TEXT("04-the-cut")); } else if (Race->bPutting) Next(T, TEXT("till it was dark")); }
            break;
        case 4:   // both at the line
            if (Race->Phase == TEXT("ready") && bClear && Car)
            {
                if (!bShot) { bShot = true; TurnedAt = T; }
                if (!bShot2 && T - TurnedAt > .7) { bShot2 = true; Shot(TEXT("05-at-the-line")); UE_LOG(LogTemp, Display, TEXT("Kerbside race look: you at %s facing %.1f, told %.0f %.0f facing %.1f; the strip has %d pieces"), *Car->GetActorLocation().ToCompactString(), Car->GetActorRotation().Yaw, Race->Put.At.X, Race->Put.At.Y, Race->Put.Yaw, Race->Strip ? Race->Strip->GetInstanceCount() : 0); Next(T, TEXT("the cut, till the picture came back")); }
            }
            break;
        case 5:   // do you want to race?
            if (Ask && Ask->IsOpen()) { if (!bShot) { bShot = true; TurnedAt = T; } if (!bShot2 && T - TurnedAt > .6) { bShot2 = true; Shot(TEXT("06-do-you-want-to-race")); } if (T - TurnedAt > 1.0) Ask->Choose(TEXT("race")); }
            if (Race->Phase == TEXT("race")) Next(T, TEXT("the question, and yes"));
            break;
        case 6:   // three, two, one
            if (Race->Count && Race->Count != CountSeen && T - Race->CountAt > .25) { CountSeen = Race->Count; Shot(*FString::Printf(TEXT("07-count-%d"), CountSeen)); }
            if (Race->State == TEXT("race")) { StuckAt = T; Next(T, TEXT("the count")); }
            break;
        case 7:   // the race
            if (Car) Drive(*Race, *Car, T);
            if (!bShot && For > .3) { bShot = true; Shot(TEXT("08-go")); }
            if (!bShot2 && For > 9.0) { bShot2 = true; Shot(TEXT("09-on-the-road")); }
            if (!bBend && For > 11.0 && Race->Here >= 0 && Car && FMath::Abs(UKerbsideRace::BendAt(Race->Line, Race->bRing, Race->Here + FMath::RoundToInt32(500.0 / FVector2D::Distance(Race->Line[0], Race->Line[1])), 3)) > 1.0 / 2600.0) { bBend = true; Shot(TEXT("10-in-a-bend")); }
            // (The road has been seen: the rest of it is left out, and the cars stand 350 m before the finish. A tour of five minutes, on a small machine.)
            if (!bLate && !bWhole && bBend && For > 30.0 && Race->State == TEXT("race")) { bLate = true; StuckAt = T; P->City->Ask(TEXT("{\"act\":\"race_try\",\"late\":350}"), [](const TSharedPtr<FJsonObject>&) {}); UE_LOG(LogTemp, Display, TEXT("Kerbside race look: on to the last 350 m, after %.1f s"), For); }
            if (!bMid && Race->Done > .55f) { bMid = true; Shot(TEXT("11-past-the-middle")); }
            if (Race->bResult || Race->Phase == TEXT("after"))
            {
                Pedals(-.6f, 0.f);
                UE_LOG(LogTemp, Display, TEXT("Kerbside race look: %s, %d of %d, %s, top %.0f mph, %s; put back %d times"), *Race->ResultTitle, Race->ResultPlace, Race->ResultOf, *UKerbsideRace::Clock(Race->ResultTime), Race->ResultTop, *Race->ResultMoney, Backs);
                if (Race->bResult) Next(T, TEXT("the race"));
            }
            break;
        case 8:   // how it ended
            if (Car && Car->Going.Speed > 60.f) Pedals(-.8f, 0.f); else Pedals(0.f, 0.f);
            if (!bShot && For > 1.1) { bShot = true; Shot(TEXT("12-the-finish")); }
            if (Ask && Ask->IsOpen()) { if (!bShot2) { bShot2 = true; TurnedAt = T; } else if (T - TurnedAt > .7 && !Waits) { Waits = 1; Shot(TEXT("13-again")); } else if (Waits && T - TurnedAt > 1.2) { Ask->Leave(); Pedals(0.f, 0.f, true); Next(T, TEXT("the finish")); } }
            break;
        case 9:   // the club on your phone
            if (!bShot && For > 1.0) { bShot = true; P->PutPhone(true); TurnedAt = T; }
            if (bShot && !bShot2 && T - TurnedAt > 2.0) { bShot2 = true; P->AskPhone(TEXT("press"), FString::Printf(TEXT("\"id\":%s"), *KerbsideJson::Quoted(TEXT("thread|") + Thread))); }
            if (bShot2 && !Waits && P->Phone.bChat && T - TurnedAt > 3.5) { Waits = 1; TurnedAt = T; Shot(TEXT("14-the-clubs-messages")); }
            if (Waits == 1 && T - TurnedAt > .6) { Waits = 2; TurnedAt = T; if (P->Phone.Buttons.Num()) { const FString Id = P->Phone.Buttons[0].Id; UE_LOG(LogTemp, Display, TEXT("Kerbside race look: you text \"%s\""), *P->Phone.Buttons[0].Word); P->AskPhone(TEXT("press"), FString::Printf(TEXT("\"id\":%s"), *KerbsideJson::Quoted(Id))); } }
            if (Waits == 2 && T - TurnedAt > 3.5) { Shot(TEXT("15-the-next-place")); Next(T, TEXT("the phone")); }
            break;
        case 10:   // the way there on your map
            if (!bShot && For > .6) { bShot = true; P->PutPhone(false); }
            if (!bShot2 && For > 3.0) { bShot2 = true; Shot(TEXT("16-on-your-map")); Next(T, TEXT("the map")); Step = 100; }
            break;
        default:
            if (For < 2.0) return true;
            UE_LOG(LogTemp, Display, TEXT("Kerbside race look: over, %d pictures in %.0f s"), Shots, T - Began);
            UKismetSystemLibrary::QuitGame(W, PC, EQuitPreference::Quit, false);
            return false;
        }
        return true;
    }
};

static FAutoConsoleCommandWithWorldAndArgs RaceLook(TEXT("Kerbside.RaceLook"), TEXT("Kerbside.RaceLook <folder> [grip, .6] [whole]: the club's first race from the founder walking up to the prize, by itself, with its pictures; then the game closes"),
    FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
    {
        if (!World || !Args.Num() || FKerbsideRaceLook::Now().IsValid()) return;
        const TSharedPtr<FKerbsideRaceLook> L = MakeShared<FKerbsideRaceLook>();
        L->World = World; L->Folder = Args[0]; if (Args.Num() > 1) L->Grip = FMath::Clamp(FCString::Atof(*Args[1]), .2f, 1.f);
        L->bWhole = Args.Contains(TEXT("whole")) || FParse::Param(FCommandLine::Get(), TEXT("KerbsideRaceWhole"));
        L->Began = L->StepAt = World->GetRealTimeSeconds();
        FKerbsideRaceLook::Now() = L;
        FTSTicker::GetCoreTicker().AddTicker(FTickerDelegate::CreateLambda([L](float) { const bool bOn = L->Tick(); if (!bOn) FKerbsideRaceLook::Now().Reset(); return bOn; }));
    }));
#endif
