#include "KerbsideCrime.h"

#include "Engine/Canvas.h"
#include "Engine/Engine.h"
#include "Engine/Font.h"
#include "Engine/World.h"
#include "GameFramework/PlayerController.h"
#include "KerbsideBike.h"
#include "KerbsideBreakInBar.h"
#include "KerbsideDoors.h"
#include "KerbsideJson.h"
#include "KerbsidePlay.h"
#include "KerbsideWorldActors.h"

using namespace KerbsideJson;

void UKerbsideCrime::Hold(TArray<FVector2D>& Holds, float From, float To, bool bWasDown)
{
    From = FMath::Clamp(From, 0.f, 1.f); To = FMath::Clamp(To, 0.f, 1.f);
    if (To <= From) return;
    if (bWasDown && Holds.Num()) Holds.Last().Y = To; else Holds.Emplace(From, To);
}

TArray<FVector4> UKerbsideCrime::Pieces(const TArray<FVector2D>& Stripes, const TArray<FVector2D>& Holds, float Upto)
{
    TArray<double> Cuts = { 0.0, Upto };
    for (const TArray<FVector2D>* List : { &Stripes, &Holds }) for (const FVector2D& S : *List) for (const double At : { S.X, S.Y }) if (At > 0.0 && At < Upto) Cuts.Add(At);
    Cuts.Sort();
    const auto In = [](const TArray<FVector2D>& List, double At) { return List.ContainsByPredicate([At](const FVector2D& S) { return At > S.X && At < S.Y; }); };
    TArray<FVector4> Out;
    for (int32 I = 0; I + 1 < Cuts.Num(); ++I)
    {
        if (Cuts[I + 1] - Cuts[I] < 1e-6) continue;
        const double Mid = (Cuts[I] + Cuts[I + 1]) * .5;
        Out.Emplace(Cuts[I], Cuts[I + 1], In(Stripes, Mid) ? 1.0 : 0.0, In(Holds, Mid) ? 1.0 : 0.0);
    }
    return Out;
}

FLinearColor UKerbsideCrime::ColourOf(bool bWhite, bool bHeld)
{
    if (bWhite) return bHeld ? FLinearColor(.1f, .62f, .2f) : FLinearColor(.75f, .06f, .05f);
    return bHeld ? FLinearColor(.75f, .06f, .05f) : FLinearColor(.012f, .012f, .014f);
}

FString UKerbsideCrime::DoorId(const FKerbsideDoor& Door)
{
    return FString::Printf(TEXT("door:%s:%d:%d"), *Door.Building.ToString(), FMath::RoundToInt32(Door.At.X / 10.0), FMath::RoundToInt32(Door.At.Y / 10.0));
}

bool UKerbsideCrime::IsLetIn(const FKerbsideDoor& Door) const { return Door.Building.ToString() == HomeBuilding || Opened.Contains(DoorId(Door)); }

bool UKerbsideCrime::IsLocked(const FKerbsideDoor& Door, bool bShut) const
{
    // (A shop past its hours: its deadbolt, till the bar for it is won.)
    if (bHeard && bShut && Door.Kind == FName(TEXT("shop")) && Door.Opens()) return !Opened.Contains(DoorId(Door));
    if (!bHeard || Door.Kind != FName(TEXT("home")) || !Door.Opens()) return false;
    // A home just opens (the owner, 30 December 2026). The city names those that do not: one with valuables, which is broken
    // into, and another real player's, which is not gone into at all while its door is shut (server/live/home.mjs).
    return ShutHomes.Contains(Door.Building.ToString()) && Door.Building.ToString() != HomeBuilding && !Opened.Contains(DoorId(Door));
}

bool UKerbsideCrime::IsPlayers(const FKerbsideDoor& Door) const
{
    const FString* Why = Door.Kind == FName(TEXT("home")) ? ShutHomes.Find(Door.Building.ToString()) : nullptr;
    return Why && *Why == TEXT("player");
}

int32 UKerbsideCrime::CountAt(float Seconds, float LeadS, int32 From)
{
    const float Still = LeadS - Seconds;
    return From > 0 && Still > 0.f ? FMath::Clamp(FMath::CeilToInt32(Still), 1, From) : 0;
}

void UKerbsideCrime::Try(const TCHAR* Kind, const FString& Id, const FString& What, const TCHAR* Lock, const FVector& At)
{
    if (IsBusy()) return;
    if (AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld()))
        Play->Act(TEXT("break_in"), FString::Printf(TEXT("\"kind\":\"%s\",\"id\":%s,\"name\":%s,\"lock\":\"%s\",\"ue\":{\"x\":%.1f,\"y\":%.1f}"), Kind, *Quoted(Id), *Quoted(What), Lock, At.X, At.Y));
}

void UKerbsideCrime::Read(const TSharedPtr<FJsonObject>& Crime)
{
    if (!Crime.IsValid()) return;
    bHeard = true;
    HomeBuilding = Str(Crime, TEXT("home"));
    ShutHomes.Reset();
    if (const TSharedPtr<FJsonObject> Shut = Obj(Crime, TEXT("shut")); Shut.IsValid()) for (const auto& One : Shut->Values) if (One.Value.IsValid() && One.Value->Type == EJson::String) ShutHomes.Add(FString(One.Key), One.Value->AsString());
    const TSharedPtr<FJsonObject> Bar = Obj(Crime, TEXT("bar"));
    State = Str(Bar, TEXT("state")); Name = Str(Bar, TEXT("name")); Left = static_cast<int32>(Num(Bar, TEXT("left")));
    if (Bar.IsValid())
    {
        if (const int32 N = static_cast<int32>(Num(Bar, TEXT("n"))); N != Number)
        {
            Number = N; StartedAt = GetWorld()->GetRealTimeSeconds(); Last = -1.f; bSent = bWasDown = false;
            CrossS = Float(Bar, TEXT("cross_s"), 3.f); LeadS = Float(Bar, TEXT("lead_s"), 1.f); GraceS = Float(Bar, TEXT("grace_s"), .1f);
            if (const TArray<TSharedPtr<FJsonValue>>& Of = *Arr(Bar, TEXT("need")); Of.Num() == 2 && Of[0].IsValid() && Of[1].IsValid()) Need = FVector2D(Of[0]->AsNumber(), Of[1]->AsNumber());
            CountFrom = static_cast<int32>(Num(Bar, TEXT("count"))); LastMiss = Str(Bar, TEXT("end"));
            Holds.Reset(); Stripes.Reset();
            for (const TSharedPtr<FJsonValue>& V : *Arr(Bar, TEXT("stripes")))
                if (const TArray<TSharedPtr<FJsonValue>>* S = nullptr; V.IsValid() && V->TryGetArray(S) && S->Num() == 2) Stripes.Emplace((*S)[0]->AsNumber(), (*S)[1]->AsNumber());
        }
        const TSharedPtr<FJsonObject> Told = Obj(Bar, TEXT("marks"));
        Words = Str(Told, TEXT("words")); bWon = Flag(Told, TEXT("ok"));
    }
    // Let into: once for each time it is said.
    const TSharedPtr<FJsonObject> Open = Obj(Crime, TEXT("open"));
    if (const int32 N = static_cast<int32>(Num(Open, TEXT("n"))); N > 0 && N != OpenNumber)
    {
        OpenNumber = N;
        const FString Id = Str(Open, TEXT("id"));
        Opened.Add(Id);
        if (Str(Open, TEXT("kind")) == TEXT("cycle")) { if (UKerbsideBike* Bikes = GetWorld()->GetSubsystem<UKerbsideBike>()) Bikes->Ride(Id); }
        else if (Id.StartsWith(TEXT("door:"))) { if (UKerbsideDoorways* Doorways = GetWorld()->GetSubsystem<UKerbsideDoorways>()) Doorways->Use(true); }
        else if (AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld())) Play->Use(450.f);
    }
}

void UKerbsideCrime::Send()
{
    bSent = true;
    FString List;
    for (const FVector2D& H : Holds) List += FString::Printf(TEXT("%s[%.4f,%.4f]"), List.IsEmpty() ? TEXT("") : TEXT(","), H.X, H.Y);
    if (AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld())) Play->Act(TEXT("bar"), FString::Printf(TEXT("\"n\":%d,\"holds\":[%s]"), Number, *List));
}

#if !UE_BUILD_SHIPPING
// "Kerbside.Pick 1": every lock is worked right by itself, for the picture tour, which has no hands (0: yours to do).
static TAutoConsoleVariable<int32> PickItself(TEXT("Kerbside.Pick"), 0, TEXT("1: a lock's bar is held right by itself (pictures only)"));
#endif

void UKerbsideCrime::Tick(float Dt)
{
    Super::Tick(Dt);
    APlayerController* PC = GetWorld()->GetFirstPlayerController();
    if (!PC) return;
    if (bStopped != IsBusy()) { bStopped = IsBusy(); PC->SetIgnoreMoveInput(bStopped); }
    if (State != TEXT("run") || bSent) return;
    // Enter: thought better of it.
    if (Last >= 0.f && PC->WasInputKeyJustPressed(EKeys::Enter)) { bSent = true; if (AKerbsidePlay* Play = AKerbsidePlay::In(GetWorld())) Play->Act(TEXT("bar_off")); return; }
    const float At = LineAt(static_cast<float>(GetWorld()->GetRealTimeSeconds() - StartedAt), LeadS, CrossS);
    bool bDown = PC->IsInputKeyDown(EKeys::SpaceBar);
#if !UE_BUILD_SHIPPING
    // (To the hair, however few pictures a second there are: at seventeen it let go a picture too late, and the lock held three times.)
    if (PickItself.GetValueOnGameThread() > 0)
    {
        bDown = bWasDown = false; Holds.Reset();
        for (const FVector2D& S : Stripes) if (At > S.X) Holds.Emplace(S.X, FMath::Min<double>(S.Y, At));
    }
#endif
    // (Down before the line set off is not held on anything until it does.)
    if (bDown && At > 0.f) Hold(Holds, FMath::Max(Last, 0.f), At, bWasDown && Last > 0.f);
    bWasDown = bDown; Last = At;
    // (What was held last counts a moment after the line has left the bar.)
    if (At >= 1.f + Behind()) Send();
}

TStatId UKerbsideCrime::GetStatId() const { RETURN_QUICK_DECLARE_CYCLE_STAT(UKerbsideCrime, STATGROUP_Tickables); }

void UKerbsideCrime::DrawOn(AKerbsideHUD* Hud, UCanvas* Canvas) const
{
    if (!Hud || !Canvas || !IsBusy()) return;
    UFont* Font = GEngine ? GEngine->GetMediumFont() : nullptr;
    const float W = Canvas->ClipX, H = Canvas->ClipY, Wide = FMath::Clamp(W * .46f, 360.f, 900.f), High = 34.f, X = (W - Wide) * .5f, Y = H * .64f;
    const bool bRun = State == TEXT("run");
    const float Runs = bRun ? LineAt(static_cast<float>(GetWorld()->GetRealTimeSeconds() - StartedAt), LeadS, CrossS) : 2.f, At = FMath::Clamp(Runs, 0.f, 1.f);
    const auto Text = [&](const FString& Say, float Top, float Scale, const FLinearColor& Colour)
    {
        float TextW = 0.f, TextH = 0.f;
        Hud->GetTextSize(Say, TextW, TextH, Font, Scale);
        Hud->DrawRect(FLinearColor(0.f, 0.f, 0.f, .55f), (W - TextW) * .5f - 12.f, Top - 4.f, TextW + 24.f, TextH + 8.f);
        Hud->DrawText(Say, Colour, (W - TextW) * .5f, Top, Font, Scale);
    };
    Hud->DrawRect(FLinearColor(.5f, .5f, .52f, .9f), X - 3.f, Y - 3.f, Wide + 6.f, High + 6.f);
    Hud->DrawRect(FLinearColor(.012f, .012f, .014f), X, Y, Wide, High);
    for (const FVector2D& S : Stripes) Hud->DrawRect(FLinearColor(.93f, .93f, .93f), X + Wide * S.X, Y, Wide * (S.Y - S.X), High);
    // Each place of it as it counts, once that is settled: it is never another color after.
    const TArray<FVector2D> Counts = FKerbsideBreakInBar::Corrected(Stripes, Holds, Behind());
    const float Settled = FMath::Clamp(Runs - Behind(), 0.f, 1.f);
    for (const FVector4& P : Pieces(Stripes, Counts, Settled))
        if (P.Z > 0.0 || P.W > 0.0) Hud->DrawRect(ColourOf(P.Z > 0.0, P.W > 0.0), X + Wide * P.X, Y, Wide * (P.Y - P.X), High);
    // What it comes to, and the mark each has to be at in the end: the white held fills up to its own, the black spoiled comes down to its own.
    const FVector2D Is = FKerbsideBreakInBar::Shares(Stripes, Counts, Settled);
    const float Thin = 9.f, Under = Y + High + 14.f;
    const auto Gauge = [&](const TCHAR* Word, double Share, double Mark, float Top, const FLinearColor& Good, const FLinearColor& Short)
    {
        const double Shown = FMath::RoundToDouble(Share * 100.0) / 100.0;
        Hud->DrawRect(FLinearColor(0.f, 0.f, 0.f, .6f), X, Top, Wide, Thin);
        Hud->DrawRect(Shown >= Mark ? Good : Short, X, Top, Wide * FMath::Clamp(Share, 0.0, 1.0), Thin);
        Hud->DrawRect(FLinearColor(1.f, .72f, .1f), X + Wide * Mark - 1.5f, Top - 3.f, 3.f, Thin + 6.f);
        const FString Say = FString::Printf(TEXT("%s %d%%"), Word, FMath::RoundToInt32(Mark * 100.0));
        float TextW = 0.f, TextH = 0.f; Hud->GetTextSize(Say, TextW, TextH, Font, .8f);
        Hud->DrawText(Say, FLinearColor(.92f, .92f, .92f), X - TextW - 10.f, Top + (Thin - TextH) * .5f, Font, .8f);
    };
    Gauge(TEXT("White"), Is.X, Need.X, Under, FLinearColor(.1f, .62f, .2f), FLinearColor(.75f, .75f, .75f));
    Gauge(TEXT("Black"), Is.Y, Need.Y, Under + 18.f, FLinearColor(.1f, .62f, .2f), FLinearColor(.75f, .06f, .05f));
    const float Foot = Under + 18.f + Thin + 12.f;
    // (The line itself says at once that the key is down: it is thicker.)
    if (const float Thick = bWasDown ? 8.f : 4.f; bRun) Hud->DrawRect(FLinearColor(1.f, .72f, .1f), X + Wide * At - Thick * .5f, Y - 9.f, Thick, High + 18.f);
    if (!Name.IsEmpty()) Text(FString::Printf(TEXT("Break %s %s"), Name.EndsWith(TEXT("bicycle")) ? TEXT("the lock of") : TEXT("into"), *Name), Y - 44.f, 1.1f, FLinearColor::White);
    if (!Words.IsEmpty()) Text(Words + (bWon ? TEXT("  ·  You are in") : Left > 0 ? FString::Printf(TEXT("  ·  %d %s left"), Left, Left == 1 ? TEXT("try") : TEXT("tries")) : TEXT("  ·  ") + (LastMiss.IsEmpty() ? FString(TEXT("The alarm goes off")) : LastMiss)), Foot, 1.1f, bWon ? FLinearColor(.45f, .95f, .5f) : FLinearColor(1.f, .55f, .5f));
    // Counted in, before the first try: large, in the middle, each second its own.
    if (const float Been = static_cast<float>(GetWorld()->GetRealTimeSeconds() - StartedAt); const int32 Count = bRun ? CountAt(Been, LeadS, CountFrom) : 0)
    {
        const float Beat = FMath::Frac(LeadS - Been), Scale = H / 900.f * (5.f + 1.6f * Beat);
        const FString Say = FString::FromInt(Count);
        float TextW = 0.f, TextH = 0.f;
        Hud->GetTextSize(Say, TextW, TextH, Font, Scale);
        const float Side = FMath::Max(TextW, TextH) + 26.f, CY = Y - 60.f - H * .09f;
        Hud->DrawRect(FLinearColor(0.f, 0.f, 0.f, .5f), W * .5f - Side * .5f, CY - Side * .5f, Side, Side);
        Hud->DrawText(Say, FLinearColor(1.f, .72f, .1f), W * .5f - TextW * .5f, CY - TextH * .5f, Font, Scale);
    }
    if (bRun && Words.IsEmpty()) Text(TEXT("Hold Space on white, let go on black"), Foot, 1.f, FLinearColor(.92f, .92f, .92f));
}
