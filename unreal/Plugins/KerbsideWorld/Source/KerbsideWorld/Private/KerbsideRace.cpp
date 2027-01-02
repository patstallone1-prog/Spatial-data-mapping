#include "KerbsideRace.h"

#include "Camera/CameraComponent.h"
#include "Components/AudioComponent.h"
#include "Components/BoxComponent.h"
#include "Components/InstancedStaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "GameFramework/PlayerController.h"
#include "GameFramework/SpringArmComponent.h"
#include "KerbsideJson.h"
#include "KerbsideLiveCity.h"
#include "KerbsidePen.h"
#include "KerbsidePlay.h"
#include "KerbsideWorldActors.h"
#include "Sound/SoundWaveProcedural.h"
#include "TimerManager.h"
#include "UObject/UObjectIterator.h"

using namespace KerbsideJson;

namespace
{
    constexpr float Mph = .0223694f;                    // (of a cm/s)
    constexpr float FadeS = .45f, CardS = 11.f, GoS = 1.f;
    //: The street under a place, no further over or under ``Near`` than told: not the bare ground that is there alone till the street is in
    //: (41 cm lower), nor what stands on the street.
    bool StreetBy(const UWorld* World, const FVector2D& At, double Near, double Over, double Under, float& OutZ)
    {
        bool bBare = false;
        return AKerbsideLiveCity::FindGround(World, FVector(At, Near + Over), static_cast<float>(Over + Under), OutZ, &bBare) && !(bBare && AKerbsideWalker::IsComing(World, FVector(At, OutZ)));
    }
    //: The screen's colours: the strip's blue, and the white all else is in.
    const FLinearColor Blue(.012f, .16f, 1.f), Ink(1.f, 1.f, 1.f, 1.f);
}

TStatId UKerbsideRace::GetStatId() const { RETURN_QUICK_DECLARE_CYCLE_STAT(UKerbsideRace, STATGROUP_Tickables); }
AKerbsidePlay* UKerbsideRace::Play() const { return AKerbsidePlay::In(GetWorld()); }
void UKerbsideRace::Deinitialize() { Strip = White = Black = nullptr; Super::Deinitialize(); }

bool UKerbsideRace::Holds(const UWorld* World)
{
    const UKerbsideRace* Race = In(World);
    return Race && (Race->bPutting || Race->bCut || (Race->bOn && (Race->State == TEXT("count") || (Race->State == TEXT("grid") && Race->Phase == TEXT("race")))));
}

float UKerbsideRace::StoppingCm(const UWorld* World, float Speed)
{
    const UKerbsideRace* Race = In(World);
    return Race && Race->bOn && !Race->bLost && Race->State == TEXT("race") ? RaceStoppingCm(Speed) : AKerbsideWorldEdge::StoppingCm(Speed);
}

FString UKerbsideRace::Clock(double Seconds)
{
    const int32 Tenths = FMath::Max(0, FMath::FloorToInt32(Seconds * 10.0 + 1e-6));
    return FString::Printf(TEXT("%d:%02d.%d"), Tenths / 600, Tenths / 10 % 60, Tenths % 10);
}

FString UKerbsideRace::Place(int32 N)
{
    const int32 Last = N % 10; const bool bTeen = N / 10 % 10 == 1;
    return FString::FromInt(N) + (!bTeen && Last == 1 ? TEXT("st") : !bTeen && Last == 2 ? TEXT("nd") : !bTeen && Last == 3 ? TEXT("rd") : TEXT("th"));
}

int32 UKerbsideRace::Nearest(const TArray<FVector2D>& Line, bool bRing, const FVector2D& At, int32 Near, int32 Back, int32 Ahead)
{
    const int32 N = Line.Num();
    if (!N) return INDEX_NONE;
    int32 Best = INDEX_NONE; double Least = TNumericLimits<double>::Max();
    const auto Look = [&](int32 I) { if (const double D = FVector2D::DistSquared(Line[I], At); D < Least) { Least = D; Best = I; } };
    if (Near < 0 || Back + Ahead + 1 >= N) { for (int32 I = 0; I < N; ++I) Look(I); return Best; }
    for (int32 K = -Back; K <= Ahead; ++K)
    {
        const int32 I = Near + K;
        if (bRing) Look(((I % N) + N) % N); else if (I >= 0 && I < N) Look(I);
    }
    return Best;
}

double UKerbsideRace::BendAt(const TArray<FVector2D>& Line, bool bRing, int32 I, int32 Span)
{
    const int32 N = Line.Num();
    const auto At = [&](int32 K) { return Line[bRing ? ((K % N) + N) % N : FMath::Clamp(K, 0, N - 1)]; };
    if (N < 3 || Span < 1) return 0.0;
    const FVector2D A = At(I) - At(I - Span), B = At(I + Span) - At(I);
    const double La = A.Size(), Lb = B.Size();
    if (La < 1.0 || Lb < 1.0) return 0.0;
    return FMath::Atan2(FVector2D::CrossProduct(A, B), FVector2D::DotProduct(A, B)) / ((La + Lb) * .5);
}

// ---- what the city tells -------------------------------------------------------------------------

void UKerbsideRace::Read(const TSharedPtr<FJsonObject>& Told)
{
    const double Now = GetWorld()->GetRealTimeSeconds();
    const FString PhaseWas = Phase, StateWas = State;
    Phase = Str(Told, TEXT("phase"));
    const TSharedPtr<FJsonObject> Run = Obj(Told, TEXT("run")), Cut = Obj(Told, TEXT("cut")), To = Obj(Told, TEXT("put")), End = Obj(Told, TEXT("result"));
    bOn = Run.IsValid() && (Phase == TEXT("ready") || Phase == TEXT("race"));
    State = Str(Run, TEXT("state"));
    LineN = static_cast<int32>(Num(Told, TEXT("line")));
    CourseName = Str(Obj(Told, TEXT("course")), TEXT("name"));
    if (Run.IsValid())
    {
        PlaceN = static_cast<int32>(Num(Run, TEXT("place"), 1.0)); Of = static_cast<int32>(Num(Run, TEXT("of"), 1.0));
        Lap = static_cast<int32>(Num(Run, TEXT("lap"), 1.0)); Laps = static_cast<int32>(Num(Run, TEXT("laps"), 1.0));
        Leg = static_cast<int32>(Num(Run, TEXT("leg"), 1.0)); Legs = static_cast<int32>(Num(Run, TEXT("legs"), 1.0));
        Count = static_cast<int32>(Num(Run, TEXT("count")));
        TimeTold = Num(Run, TEXT("time")); TimeAt = Now;
        Done = Float(Run, TEXT("done")); Left = Float(Run, TEXT("left_m"));
        bLost = Flag(Run, TEXT("lost")); bWrong = Flag(Run, TEXT("wrong"));
        Board.Reset();
        for (const auto& O : Objects(Run, TEXT("board")))
            Board.Add({ Str(O, TEXT("name")), static_cast<int32>(Num(O, TEXT("place"))), Float(O, TEXT("gap")), Float(O, TEXT("done")), Num(O, TEXT("time"), -1.0), Flag(O, TEXT("me")) });
    }
    if (Count && Count != CountWas) { CountAt = Now; Beep(392.f, .2f, .5f); }
    CountWas = Count;
    if (State == TEXT("race") && StateWas == TEXT("count")) { GoAt = Now; Beep(784.f, .75f, .55f); }
    // ---- the dark, and where the car goes
    if (const TSharedPtr<FJsonObject> Who = Obj(Told, TEXT("by")); Who.IsValid()) { By = Str(Who, TEXT("id")); ByAt = FVector2D(Num(Who, TEXT("x")), Num(Who, TEXT("y"))); } else By.Reset();
    bCut = Cut.IsValid();
    if (bCut) { CutTitle = Str(Cut, TEXT("title")); CutSub = Str(Cut, TEXT("sub")); }
    if (const int32 N = static_cast<int32>(Num(To, TEXT("n"))); N > 0 && N != Put.N && N != PutDone)
    {
        Put = FPut(); Put.N = N; Put.Car = Str(To, TEXT("car")); Put.Plate = Str(To, TEXT("plate")); Put.Row = Str(To, TEXT("row")); Put.Model = FName(*Str(To, TEXT("body")));
        Paint(Str(To, TEXT("paint")), Put.Paint); Put.At = FVector2D(Num(To, TEXT("x")), Num(To, TEXT("y"))); Put.Yaw = Float(To, TEXT("yaw")); Put.bQuick = Flag(To, TEXT("quick"));
        bPutting = true; PutFor = StoodFor = 0.f;
    }
    // ---- the end of it
    if (End.IsValid())
    {
        if (!bResult) ResultAt = Now;
        ResultTitle = Str(End, TEXT("title")); ResultMoney = Str(End, TEXT("money")); ResultTime = Num(End, TEXT("time")); ResultTop = Float(End, TEXT("top")) * 2.23694f; ResultAverage = Float(End, TEXT("average")) * 2.23694f;
        ResultPlace = static_cast<int32>(Num(End, TEXT("place"))); ResultOf = static_cast<int32>(Num(End, TEXT("of"))); bRecord = Flag(End, TEXT("record")); bGaveUp = Flag(End, TEXT("gaveUp"));
    }
    bResult = End.IsValid();
    if (!LineN && HasN) { Line.Reset(); Heights.Reset(); HasN = 0; TakeUp(); }
}

void UKerbsideRace::AskLine()
{
    AKerbsidePlay* P = Play();
    const double Now = GetWorld()->GetRealTimeSeconds();
    if (!LineN || HasN == LineN || bAsking || !P || !P->City || Now - AskedAt < 1.0) return;
    bAsking = true; AskedAt = Now;
    TWeakObjectPtr<UKerbsideRace> Self(this);
    P->City->Ask(TEXT("{\"act\":\"race_line\"}"), [Self](const TSharedPtr<FJsonObject>& Told)
    {
        UKerbsideRace* R = Self.Get();
        if (!R) return;
        R->bAsking = false;
        const TArray<TSharedPtr<FJsonValue>>& Pts = *Arr(Told, TEXT("pts"));
        if (Pts.Num() < 8) return;
        R->TakeUp();
        R->Line.Reset(Pts.Num() / 2);
        for (int32 I = 0; I + 1 < Pts.Num(); I += 2) R->Line.Emplace(Pts[I]->AsNumber(), Pts[I + 1]->AsNumber());
        R->Heights.Init(UE_BIG_NUMBER, R->Line.Num());
        R->bRing = Flag(Told, TEXT("ring")); R->StartAt = static_cast<int32>(Num(Told, TEXT("start"))); R->FinishAt = static_cast<int32>(Num(Told, TEXT("finish")));
        R->HasN = static_cast<int32>(Num(Told, TEXT("line"))); R->Here = -1;
    });
}

// ---- the strip in the street ------------------------------------------------------------------------

AActor* UKerbsideRace::Holder()
{
    if (!Keeper.IsValid())
    {
        FActorSpawnParameters Params; Params.ObjectFlags |= RF_Transient;
        AActor* A = GetWorld()->SpawnActor<AActor>(AActor::StaticClass(), FTransform::Identity, Params);
        if (!A) return nullptr;
        USceneComponent* Root = NewObject<USceneComponent>(A, TEXT("Root"));
        Root->SetMobility(EComponentMobility::Movable);
        A->SetRootComponent(Root); Root->RegisterComponent();
        Keeper = A;
    }
    return Keeper.Get();
}

UInstancedStaticMeshComponent* UKerbsideRace::Flats(const FLinearColor& Colour, float Lit)
{
    AKerbsidePlay* P = Play();
    AActor* A = Holder();
    UStaticMesh* Flat = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Plane.Plane"));
    if (!A || !P || !P->BoxMaterial || !Flat) return nullptr;
    UInstancedStaticMeshComponent* C = NewObject<UInstancedStaticMeshComponent>(A);
    C->SetMobility(EComponentMobility::Movable); C->SetupAttachment(A->GetRootComponent());
    C->SetStaticMesh(Flat); C->SetMaterial(0, P->BoxMaterial);
    C->SetCollisionEnabled(ECollisionEnabled::NoCollision); C->SetCastShadow(false); C->SetReceivesDecals(false);
    C->SetCustomPrimitiveDataVector3(0, FVector(Colour.R, Colour.G, Colour.B)); C->SetCustomPrimitiveDataFloat(3, Lit);
    C->RegisterComponent();
    return C;
}

void UKerbsideRace::TakeUp()
{
    for (UInstancedStaticMeshComponent* C : { Strip.Get(), White.Get(), Black.Get() }) if (C) C->ClearInstances();
    LaidFrom = LaidTo = -1; bFinishLaid = false;
}

void UKerbsideRace::LayStrip()
{
    const AKerbsidePlay* P = Play();
    const AKerbsideCar* Car = P ? P->Driving.Get() : nullptr;
    const int32 N = Line.Num();
    if (N < 4 || !Car || bPutting) return;
    if (!Strip) Strip = Flats(Blue, .55f);
    if (!Strip) return;
    const double StepCm = FVector2D::Distance(Line[0], Line[1]);
    const int32 Per = FMath::Max(1, FMath::RoundToInt32(PieceCm / FMath::Max(StepCm, 1.0)));
    Here = Nearest(Line, bRing, FVector2D(Car->GetActorLocation()), Here, 20, 60);
    if (Here == INDEX_NONE) return;
    // (Far off it, or put somewhere else: looked for over all of it again.)
    if (FVector2D::DistSquared(Line[Here], FVector2D(Car->GetActorLocation())) > FMath::Square(6000.0)) Here = Nearest(Line, bRing, FVector2D(Car->GetActorLocation()), -1, 0, 0);
    const int32 From = Here / Per * Per, Last = bRing ? MAX_int32 : FinishAt;
    // The street's height under each corner of it, from the one before: a bridge or a room under the street is not taken for it.
    const auto At = [&](int32 I) { return bRing ? ((I % N) + N) % N : I; };
    double Near = Car->GetActorLocation().Z - 42.0 - Car->Body->GetUnscaledBoxExtent().Z;
    int32 Looked = 0; bool bMore = false, bNew = false;
    for (int32 K = 0; K <= Pieces; ++K)
    {
        const int32 I = From + K * Per;
        if (!bRing && I >= N) break;
        float& Z = Heights[At(I)];
        if (Z < UE_BIG_NUMBER) { Near = Z; continue; }
        if (Looked >= 40) { bMore = true; break; }
        ++Looked;
        float Found = 0.f;
        if (!StreetBy(GetWorld(), Line[At(I)], Near, 220.0, 300.0, Found)) { bMore = true; break; }   // (not in yet: from there on a moment later)
        Z = Found; Near = Found; bNew = true;
    }
    if (!bNew && LaidFrom == From) return;
    LaidFrom = From;
    TArray<FTransform> Flat; Flat.Reserve(Pieces);
    for (int32 K = 0; K < Pieces; ++K)
    {
        const int32 I = From + K * Per, J = I + Per;
        if (J > Last || (!bRing && J >= N)) break;
        const float A = Heights[At(I)], B = Heights[At(J)];
        if (A >= UE_BIG_NUMBER || B >= UE_BIG_NUMBER) break;
        const FVector P0(Line[At(I)], A), P1(Line[At(J)], B), Way = P1 - P0;
        const double Long = Way.Size();
        if (Long < 1.0 || Long > PieceCm * 3.0) continue;
        // (A little over its own end, so that a bend has no gap on its outer side; narrower to a point where it ends far off.)
        const float Thin = FMath::Clamp((Pieces - K) / 30.f, .25f, 1.f);
        Flat.Emplace(FRotationMatrix::MakeFromXY(Way / Long, FVector(-Way.Y, Way.X, 0.0)).ToQuat(), (P0 + P1) * .5 + FVector(0.0, 0.0, OverCm), FVector((Long + 14.0) / 100.0, WideCm * Thin / 100.0, 1.0));
    }
    Strip->ClearInstances();
    if (Flat.Num()) Strip->AddInstances(Flat, false, true);
}

void UKerbsideRace::LayFinish()
{
    const int32 N = Line.Num();
    if (bFinishLaid || N < 4 || !Line.IsValidIndex(FinishAt)) return;
    const AKerbsidePlay* P = Play();
    const AKerbsideCar* Car = P ? P->Driving.Get() : nullptr;
    if (!Car || bPutting || FVector2D::DistSquared(FVector2D(Car->GetActorLocation()), Line[FinishAt]) > FMath::Square(14000.0)) return;
    // Two rows of squares across the street, black and white.
    const FVector2D Mid = Line[FinishAt], Way = (Line[bRing ? (FinishAt + 1) % N : FMath::Min(FinishAt + 1, N - 1)] - Line[bRing ? (FinishAt + N - 1) % N : FinishAt - 1]).GetSafeNormal(), Side(-Way.Y, Way.X);
    constexpr double Square = 62.0;
    float Z = 0.f;
    if (!StreetBy(GetWorld(), Mid, Car->GetActorLocation().Z, 2500.0, 2500.0, Z)) return;
    TArray<FTransform> Of2[2];
    for (const int32 Turn : { -1, 1 })
    {
        double Was = Z;
        for (int32 I = Turn < 0 ? -1 : 0; FMath::Abs(I) <= 8; I += Turn)
        {
            const FVector2D At = Mid + Side * ((I + .5) * Square);
            float Under = 0.f, Beside = 0.f;
            if (!AKerbsideLiveCity::FindGround(GetWorld(), FVector(At, Was + 60.0), 140.f, Under) || !AKerbsideLiveCity::FindGround(GetWorld(), FVector(At + Side * (Turn * Square * .5), Was + 60.0), 140.f, Beside)) break;
            if (FMath::Abs(Beside - Was) > 8.0) break;   // (the curb)
            const FVector Along = FVector(Way, 0.0), Over(Side, 2.0 * (Beside - Under) * Turn / Square);
            float Fore = Under; AKerbsideLiveCity::FindGround(GetWorld(), FVector(At + Way * Square, Was + 60.0), 140.f, Fore);
            const FQuat Lies = FRotationMatrix::MakeFromXY(FVector(Way, (Fore - Under) / Square).GetSafeNormal(), Over.GetSafeNormal()).ToQuat();
            for (int32 Row = 0; Row < 2; ++Row) Of2[(I + Row) & 1].Emplace(Lies, FVector(At + Way * (Row * Square), FMath::Lerp(Under, Fore, static_cast<float>(Row)) + OverCm - .6), FVector(Square / 100.0, Square / 100.0, 1.0));
            Was = Under;
        }
    }
    if (!White) White = Flats(FLinearColor(.86f, .86f, .84f), .08f);
    if (!Black) Black = Flats(FLinearColor(.008f, .008f, .009f), 0.f);
    if (!White || !Black) return;
    if (Of2[0].Num()) White->AddInstances(Of2[0], false, true);
    if (Of2[1].Num()) Black->AddInstances(Of2[1], false, true);
    bFinishLaid = true;
}

// ---- put at the line --------------------------------------------------------------------------------

void AKerbsideCar::PutAt(const FVector& Feet, float Yaw)
{
    Going = FKerbsideCarGoing(); Pitch = Roll = 0.f; bStood = false; SinceLook = 2.f;
    SetActorLocationAndRotation(Feet + FVector(0.0, 0.0, 42.0 + Body->GetUnscaledBoxExtent().Z), FRotator(0.f, Yaw, 0.f), false, nullptr, ETeleportType::TeleportPhysics);
}

AKerbsideCar* UKerbsideRace::InTheCar()
{
    AKerbsidePlay* P = Play();
    APlayerController* PC = GetWorld()->GetFirstPlayerController();
    if (!P || !P->City || !PC) return nullptr;
    if (AKerbsideCar* Is = P->Driving.Get()) { if (Is->Id == Put.Car) return Is; P->LeaveCar(); }
    AKerbsideWalker* Who = P->Me();
    if (!Who) return nullptr;
    // The one you left somewhere, or the one that stands there, or one like it made here.
    AKerbsideCar* Car = nullptr;
    for (int32 I = P->Left.Num() - 1; I >= 0; --I) if (AKerbsideCar* Had = P->Left[I].Get(); Had && Had->Id == Put.Car) { Car = Had; P->Left.RemoveAt(I); break; }
    if (!Car)
    {
        AKerbsideLiveCity::FTaken Of2;
        if (!P->City->CarOf(Put.Car, Put.Model, FName(*Put.Row), Put.Paint, Put.Plate, Of2)) return nullptr;
        FActorSpawnParameters Params; Params.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AlwaysSpawn; Params.ObjectFlags |= RF_Transient;
        Car = GetWorld()->SpawnActor<AKerbsideCar>(AKerbsideCar::StaticClass(), FTransform(FRotator(0.f, Put.Yaw, 0.f), FVector(Put.At, Who->GetActorLocation().Z)), Params);
        if (!Car) return nullptr;
        Car->Id = Put.Car; Car->Wear(Of2, P->City->PlayMaterial.LoadSynchronous());
        P->City->Take(Put.Car);
    }
    P->Driving = Car; P->Walker = Who;
    Who->Away(true);
    PC->Possess(Car);
    return Car;
}

void UKerbsideRace::PutCar(float Dt)
{
    // (First it gets dark; for the way back to the course the blink of an eye is enough.)
    PutFor += Dt;
    if (Dark < .98f && PutFor < 1.5f) return;
    AKerbsideCar* Car = InTheCar();
    if (!Car) { if (PutFor > 12.f) { UE_LOG(LogTemp, Warning, TEXT("Kerbside race: no car to put at the line (%s)"), *Put.Car); bPutting = false; PutDone = Put.N; } return; }
    // Over the place, so that its streets are the ones brought in; down on to it once they are.
    const FVector Here3 = Car->GetActorLocation();
    float Z = 0.f; bool bBare = false;
    const bool bFound = AKerbsideLiveCity::FindGround(GetWorld(), FVector(Put.At, 40000.0), 80000.f, Z, &bBare) && !(bBare && AKerbsideWalker::IsComing(GetWorld(), FVector(Put.At, Z)));
    const FVector2D Way(FMath::Cos(FMath::DegreesToRadians(Put.Yaw)), FMath::Sin(FMath::DegreesToRadians(Put.Yaw)));
    Car->PutAt(FVector(Put.At, bFound ? Z : Here3.Z - 42.0 - Car->Body->GetUnscaledBoxExtent().Z), Put.Yaw);
    const bool bIn = bFound && !AKerbsideWalker::IsComingAhead(GetWorld(), FVector(Put.At, Z), Way, 9000.f);
    StoodFor = bIn ? StoodFor + FMath::Min(Dt, .1f) : 0.f;
    const float Wants = Put.bQuick ? .1f : .5f;
    if (StoodFor < Wants && PutFor < 26.f) return;
    if (!bFound) { UE_LOG(LogTemp, Warning, TEXT("Kerbside race: no street at %.0f %.0f after %.0f s"), Put.At.X, Put.At.Y, PutFor); }
    UE_LOG(LogTemp, Display, TEXT("Kerbside race: at the line (%.0f %.0f %.0f) after %.1f s"), Put.At.X, Put.At.Y, Z, PutFor);
    bPutting = false; PutDone = Put.N; Here = -1; LaidFrom = -1;
    if (Car->Boom) { const bool bLag = Car->Boom->bEnableCameraRotationLag; Car->Boom->bEnableCameraRotationLag = false; Car->Boom->TickComponent(0.f, LEVELTICK_All, nullptr); Car->Boom->bEnableCameraRotationLag = bLag; }
    if (AKerbsidePlay* P = Play()) P->Act(TEXT("race_ready"), FString::Printf(TEXT("\"n\":%d"), Put.N));
}

// ---- each frame -------------------------------------------------------------------------------------

void UKerbsideRace::Beep(float Hz, float Seconds, float Gain)
{
    // (A lamp's tone, made here: it is a second long and needs no recording.)
    constexpr int32 Rate = 24000;
    const int32 N = FMath::RoundToInt32(Seconds * Rate);
    TArray<int16> Pcm; Pcm.SetNumUninitialized(N);
    for (int32 I = 0; I < N; ++I)
    {
        const float T = static_cast<float>(I) / Rate, Env = FMath::Min3(1.f, T / .008f, (Seconds - T) / .09f);
        Pcm[I] = static_cast<int16>(9000.f * Env * (FMath::Sin(UE_TWO_PI * Hz * T) + .32f * FMath::Sin(UE_TWO_PI * Hz * 2.f * T) + .1f * FMath::Sin(UE_TWO_PI * Hz * 3.f * T)));
    }
    USoundWaveProcedural* Tone = NewObject<USoundWaveProcedural>(this);
    Tone->SetSampleRate(Rate); Tone->NumChannels = 1; Tone->Duration = Seconds; Tone->bLooping = false; Tone->SoundGroup = SOUNDGROUP_UI;
    Tone->QueueAudio(reinterpret_cast<const uint8*>(Pcm.GetData()), N * sizeof(int16));
    AActor* A = Holder();
    if (!A) return;
    UAudioComponent* Out = NewObject<UAudioComponent>(A);
    Out->bAutoDestroy = true; Out->bAllowSpatialization = false; Out->SetSound(Tone); Out->RegisterComponent(); Out->SetVolumeMultiplier(Gain); Out->Play();
    TWeakObjectPtr<UAudioComponent> Said(Out); FTimerHandle Timer;
    GetWorld()->GetTimerManager().SetTimer(Timer, FTimerDelegate::CreateLambda([Said] { if (Said.IsValid()) { Said->Stop(); Said->DestroyComponent(); } }), Seconds + .3f, false);
}

void UKerbsideRace::Kick(float Dt)
{
    // The faster it goes in a race, the wider it is seen; as it was again after.
    AKerbsidePlay* P = Play();
    AKerbsideCar* Car = P ? P->Driving.Get() : nullptr;
    const bool bRaces = bOn && State == TEXT("race") && Car && Car->Camera;
    if (Kicked.IsValid() && Kicked.Get() != Car) { if (Kicked->Camera) Kicked->Camera->SetFieldOfView(FovWas); Kicked.Reset(); }
    if (bRaces && !Kicked.IsValid()) { Kicked = Car; FovWas = Car->Camera->FieldOfView; }
    if (!Kicked.IsValid() || !Kicked->Camera) return;
    const float Want = FovWas + (bRaces ? 13.f * FMath::Clamp((FMath::Abs(Car->Going.Speed) - 700.f) / 2600.f, 0.f, 1.f) : 0.f);
    const float Is = FMath::FInterpTo(Kicked->Camera->FieldOfView, Want, Dt, 2.2f);
    Kicked->Camera->SetFieldOfView(Is);
    if (!bRaces && FMath::Abs(Is - FovWas) < .1f) { Kicked->Camera->SetFieldOfView(FovWas); Kicked.Reset(); }
}

void UKerbsideRace::Tick(float Dt)
{
    Super::Tick(Dt);
    const float Want = bCut || bPutting ? 1.f : 0.f;
    Dark = FMath::FInterpConstantTo(Dark, Want, FMath::Min(Dt, .05f), (bPutting && Put.bQuick ? 2.5f : 1.f) / FadeS);
    if (bPutting) PutCar(Dt);
    Kick(Dt);
    Meet(Dt);
    if (!LineN) return;
    AskLine();
    LayStrip();
    LayFinish();
}

// ---- he comes up to you -----------------------------------------------------------------------------

bool UKerbsideRace::Hides(const FBox& Of, FBox& OutPart)
{
    const FVector Size = Of.GetSize(), Mid = Of.GetCenter();
    if (!Of.IsValid || Size.Z < 90.0 || (Size.X > 900.0 && Size.Y > 900.0 && Size.Z < 400.0)) return false;
    const bool bTree = Size.Z > 480.0 && Size.X > 120.0 && Size.Y > 120.0;
    if (!bTree && FMath::Max(Size.X, Size.Y) > 420.0) return false;
    const double X = bTree ? 28.0 : FMath::Max(6.0, Size.X * .4), Y = bTree ? 28.0 : FMath::Max(6.0, Size.Y * .4);
    OutPart = FBox(FVector(Mid.X - X, Mid.Y - Y, Of.Min.Z), FVector(Mid.X + X, Mid.Y + Y, Of.Max.Z));
    return true;
}

TArray<FVector2D> UKerbsideRace::SpotsFor(const AKerbsideWalker& Me, float ViewYaw) const
{
    TArray<FVector2D> Good, Fair;
    const UWorld* World = GetWorld();
    const FVector At = Me.GetActorLocation();
    const double Feet = At.Z - Me.GetSimpleCollisionHalfHeight();
    FCollisionQueryParams Ask(SCENE_QUERY_STAT(KerbsideRaceSpot), true, &Me);
    // (Street trees' leaves and parking meters are drawn and not solid: by their bounds. He stood behind both, 2 January 2027.)
    TArray<FBox> Drawn;
    const FBox About(At - FVector(560.0, 560.0, 140.0), At + FVector(560.0, 560.0, 200.0));
    for (TObjectIterator<UStaticMeshComponent> It; It; ++It)
    {
        const UStaticMeshComponent* Part = *It;
        if (Part->GetWorld() != World || !Part->IsRegistered() || !Part->IsVisible() || !Part->GetStaticMesh() || !Part->Bounds.GetBox().Intersect(About)) continue;
        if (Part->GetOwner() && Part->GetOwner()->IsA<APawn>()) continue;
        const FBox Own = Part->GetStaticMesh()->GetBoundingBox();
        FBox Hid(ForceInit);
        if (const UInstancedStaticMeshComponent* Many = Cast<UInstancedStaticMeshComponent>(Part))
        {
            FTransform Where;
            for (const int32 I : Many->GetInstancesOverlappingBox(About, true)) if (Many->GetInstanceTransform(I, Where, true) && Hides(Own.TransformBy(Where), Hid)) Drawn.Add(Hid);
        }
        else if (Hides(Own.TransformBy(Part->GetComponentTransform()), Hid)) Drawn.Add(Hid);
    }
    TArray<FVector2D> Poor;
    for (const float Aside : { 30.f, 50.f, 10.f, 70.f, -10.f, 95.f, -35.f, 120.f, -60.f, 150.f, -90.f, -120.f, 180.f, -150.f })
    {
        const float Bearing = ViewYaw + Aside;
        const FVector2D Spot = FVector2D(At) + FVector2D(FRotator(0.f, Bearing, 0.f).Vector()) * 155.0;
        float Ground = 0.f;
        if (!StreetBy(World, Spot, Feet, 45.0, 45.0, Ground)) continue;
        if (World->OverlapBlockingTestByChannel(FVector(Spot, Ground + 105.0), FQuat::Identity, ECC_Pawn, FCollisionShape::MakeCapsule(34.f, 85.f), Ask)) continue;
        // (Where the view is then: the walker's own arm, back from the shoulder, a little to the right.)
        const FRotator See(-6.f, SeeYaw(Bearing), 0.f);
        const FVector Head = At + FVector(0.0, 0.0, 60.0), Eye = Head + See.RotateVector(FVector(-342.0, 32.0, 14.0)), Face(Spot, Ground + 160.0), Out = Eye + (Face - Eye).GetSafeNormal() * 60.0;
        const auto Shut = [&](const FVector& From, const FVector& To, float R) { return World->SweepTestByChannel(From, To, FQuat::Identity, ECC_Camera, FCollisionShape::MakeSphere(R), Ask) || World->SweepTestByChannel(From, To, FQuat::Identity, ECC_Visibility, FCollisionShape::MakeSphere(R), Ask); };
        if (Shut(Head, Eye, 14.f) || Shut(Eye, Face, 10.f)) continue;
        bool bIn = false, bBehind = false;
        for (const FBox& B : Drawn)
        {
            if (FBox(FVector(B.Min.X, B.Min.Y, 0.0), FVector(B.Max.X, B.Max.Y, 1.0)).ComputeSquaredDistanceToPoint(FVector(Spot, .5)) < FMath::Square(34.0)) { bIn = true; break; }
            bBehind |= FMath::LineBoxIntersection(B.ExpandBy(20.0), Eye, Face, Face - Eye) || FMath::LineBoxIntersection(B.ExpandBy(6.0), Eye, FVector(Spot, Ground + 95.0), FVector(Spot, Ground + 95.0) - Eye);
        }
        if (bIn) continue;
        if (bBehind) { Poor.Add(Spot); continue; }
        // (A young tree's leaves are round its trunk: better with room on both sides.)
        (Shut(Out, Face - FVector(0.0, 0.0, 30.0), 55.f) ? Fair : Good).Add(Spot);
    }
    Good.Append(Fair);
    Good.Append(Poor);
    return Good;
}

void UKerbsideRace::Meet(float Dt)
{
    AKerbsidePlay* P = Play();
    APlayerController* PC = GetWorld()->GetFirstPlayerController();
    AKerbsideWalker* Me = PC ? Cast<AKerbsideWalker>(PC->GetPawn()) : nullptr;
    if (!P || !P->City || !Me || By.IsEmpty() || (Phase != TEXT("come") && Phase != TEXT("talk"))) { Turned.Reset(); SpotFrom = FVector2D(1e9, 1e9); return; }
    const FVector2D At(Me->GetActorLocation()), To = ByAt - At;
    const double Now = GetWorld()->GetRealTimeSeconds();
    if (Phase == TEXT("come"))
    {
        Turned.Reset();
        const double Far = To.Size();
        if (Far > 1100.0 || Far < 260.0 || Now - SpotAt < .4 || FVector2D::Distance(At, SpotFrom) < 70.0) return;
        SpotAt = Now; SpotFrom = At;
        // (Seen from where he comes, so that he need not walk round you.)
        const float View = PC->GetControlRotation().Yaw, Come = FMath::RadiansToDegrees(FMath::Atan2(To.Y, To.X));
        FString List;
        for (const FVector2D& S : SpotsFor(*Me, FMath::Abs(FMath::FindDeltaAngleDegrees(View, Come)) > 75.f ? Come - 30.f : View)) List += FString::Printf(TEXT("%s[%.2f,%.2f]"), List.IsEmpty() ? TEXT("") : TEXT(","), S.X / 100.0, S.Y / 100.0);
        P->City->Ask(FString::Printf(TEXT("{\"act\":\"race_spot\",\"spots\":[%s]}"), *List), [](const TSharedPtr<FJsonObject>&) {});
        return;
    }
    if (Turned != By) { Turned = By; TurnFor = 0.f; }
    TurnFor += Dt;
    // (A moment, and not against you.)
    if (TurnFor > 1.6f || Me->GetVelocity().Size2D() > 60.0 || To.Size() < 20.0) { TurnFor = FMath::Max(TurnFor, 1.7f); return; }
    const float Bearing = FMath::RadiansToDegrees(FMath::Atan2(To.Y, To.X)), Most = 240.f * Dt, Ease = 1.f - FMath::Exp(-6.f * Dt);
    Me->FaceNow(FRotator::NormalizeAxis(Me->GetActorRotation().Yaw + FMath::Clamp(FMath::FindDeltaAngleDegrees(static_cast<float>(Me->GetActorRotation().Yaw), Bearing), -Most, Most)));
    FRotator View = PC->GetControlRotation();
    View.Yaw += FMath::Clamp(FMath::FindDeltaAngleDegrees(static_cast<float>(View.Yaw), Me->IsFirstPerson() ? Bearing : SeeYaw(Bearing)) * Ease, -Most, Most);
    View.Pitch = FRotator::NormalizeAxis(View.Pitch); View.Pitch += (-6.f - View.Pitch) * Ease;
    PC->SetControlRotation(View);
}

// ---- on the screen ----------------------------------------------------------------------------------

void UKerbsideRace::DrawDark(AKerbsideHUD* Hud, UCanvas* Canvas) const
{
    if (Dark <= .002f || !Hud || !Canvas) return;
    const float W = Canvas->ClipX, H = Canvas->ClipY, U = FMath::Clamp(H / 900.f, .7f, 2.6f);
    const KerbsidePen::FPen Pen{ Canvas, FVector2D::ZeroVector, U, nullptr };
    Pen.Box(0.f, 0.f, W / U, H / U, FLinearColor(0.f, 0.f, 0.f, FMath::SmoothStep(0.f, 1.f, Dark)));
    if (!bCut || Put.bQuick) return;
    const float A = FMath::Clamp(Dark * 2.f - 1.f, 0.f, 1.f);
    Pen.Middle(CutTitle, W / U * .5f, H / U * .44f, 40.f, FLinearColor(1.f, 1.f, 1.f, A), true);
    Pen.Middle(CutSub, W / U * .5f, H / U * .44f + 56.f, 20.f, FLinearColor(.7f, .74f, .8f, A));
}

void UKerbsideRace::DrawOn(AKerbsideHUD* Hud, UCanvas* Canvas)
{
    AKerbsidePlay* P = Play();
    if (!Hud || !Canvas || !P || (!bOn && !bResult)) return;
    const double Now = GetWorld()->GetRealTimeSeconds();
    const float U = FMath::Clamp(Canvas->ClipY / 900.f, .7f, 2.6f), W = Canvas->ClipX / U, H = Canvas->ClipY / U;
    const KerbsidePen::FPen Pen{ Canvas, FVector2D::ZeroVector, U, [P](const FString& Name, int32 Pixels) { return P->Picture(Name, Pixels); } };
    const FLinearColor Glass(.01f, .012f, .018f, .62f), Soft(.72f, .75f, .8f, 1.f), Gold(1.f, .62f, .06f, 1.f), Red(1.f, .12f, .06f, 1.f);
    // White words with a dark edge, over whatever is behind them.
    const auto Loud = [&](const FString& Text, float X, float Y, float Size, FLinearColor Colour)
    {
        for (const FVector2D& D : { FVector2D(2, 2), FVector2D(-2, 2), FVector2D(2, -2), FVector2D(-2, -2) }) Pen.Middle(Text, X + D.X, Y + D.Y, Size, FLinearColor(0.f, 0.f, 0.f, .5f * Colour.A), true);
        Pen.Middle(Text, X, Y, Size, Colour, true);
    };
    if (bOn)
    {
        const bool bRun = State == TEXT("race");
        const double Time = TimeTold + (bRun && Board.ContainsByPredicate([](const FRow& R) { return R.bMe && R.Time < 0.0; }) ? FMath::Min(Now - TimeAt, .4) : 0.0);
        // Your place and the time, on the left.
        constexpr float X = 28.f, Y = 26.f, Wide = 214.f;
        Pen.Round(X, Y, Wide, 104.f, 14.f, Glass);
        const FString Nth = Place(PlaceN);
        Pen.Say(Nth, X + 16.f, Y + 8.f, 44.f, PlaceN == 1 ? Gold : Ink, true);
        Pen.Say(FString::Printf(TEXT("of %d"), Of), X + 22.f + Pen.Wide(Nth, 44.f, true), Y + 32.f, 18.f, Soft);
        Pen.Say(Clock(Time), X + 16.f, Y + 66.f, 24.f, Ink, true);
        if (Laps > 1 || Legs > 1) Pen.Right(Laps > 1 ? FString::Printf(TEXT("Lap %d of %d"), FMath::Min(Lap, Laps), Laps) : FString::Printf(TEXT("Part %d of %d"), Leg, Legs), X + Wide - 16.f, Y + 71.f, 16.f, Soft);
        // Everybody, and how far they are from you.
        float Row = Y + 112.f;
        for (const FRow& R : Board)
        {
            Pen.Round(X, Row, Wide, 28.f, 8.f, R.bMe ? FLinearColor(Blue.R, Blue.G, Blue.B, .72f) : Glass);
            Pen.Say(FString::FromInt(R.Place), X + 12.f, Row + 4.f, 16.f, R.Place == 1 ? Gold : Ink, true);
            Pen.Say(R.Name, X + 34.f, Row + 4.f, 16.f, Ink, R.bMe);
            if (R.Time >= 0.0) Pen.Right(Clock(R.Time), X + Wide - 12.f, Row + 4.f, 16.f, Soft);
            else if (!R.bMe && bRun) Pen.Right(FString::Printf(TEXT("%+d ft"), FMath::RoundToInt32(R.Gap * 3.28084f)), X + Wide - 12.f, Row + 4.f, 16.f, Soft);
            Row += 31.f;
        }
        // How much of it is behind you, across the top.
        const float Bar = FMath::Min(460.f, W * .32f), BX = (W - Bar) * .5f, BY = 34.f;
        Shown = FMath::FInterpTo(Shown, Done, GetWorld()->GetDeltaSeconds(), 6.f);
        Pen.Round(BX - 12.f, BY - 11.f, Bar + 24.f, 28.f, 14.f, Glass);
        Pen.Round(BX, BY, Bar, 6.f, 3.f, FLinearColor(1.f, 1.f, 1.f, .22f));
        if (Shown * Bar > 6.f) Pen.Round(BX, BY, Bar * FMath::Clamp(Shown, 0.f, 1.f), 6.f, 3.f, FLinearColor(.1f, .36f, 1.f));
        for (const FRow& R : Board) if (!R.bMe) Pen.Disc(BX + Bar * R.Done, BY + 3.f, 5.f, FLinearColor(.95f, .95f, .95f));
        Pen.Disc(BX + Bar * Shown, BY + 3.f, 8.f, FLinearColor(.1f, .36f, 1.f)); Pen.Disc(BX + Bar * Shown, BY + 3.f, 4.f, Ink);
        // How fast, on the right at the foot.
        if (const AKerbsideCar* Car = P->Driving.Get())
        {
            const float Fast = FMath::Abs(Car->Going.Speed) * Mph, Full = FMath::Clamp(Fast / FMath::Max(60.f, Car->Drive.TopCm * Mph), 0.f, 1.f), SX = W - 222.f, SY = H - 128.f;
            Pen.Round(SX, SY, 194.f, 100.f, 14.f, Glass);
            Pen.Right(FString::FromInt(FMath::RoundToInt32(Fast)), SX + 118.f, SY + 8.f, 56.f, Ink, true);
            Pen.Say(TEXT("mph"), SX + 126.f, SY + 44.f, 18.f, Soft);
            for (int32 I = 0; I < 20; ++I) Pen.Box(SX + 17.f + I * 8.f, SY + 80.f, 6.f, 8.f, I < FMath::RoundToInt32(Full * 20.f) ? (I > 15 ? Red : FLinearColor(.1f, .36f, 1.f)) : FLinearColor(1.f, 1.f, 1.f, .16f));
        }
        // 3, 2, 1, and off.
        if (Count) { const float T = static_cast<float>(Now - CountAt), Big = FMath::Lerp(210.f, 130.f, FMath::Clamp(T / .22f, 0.f, 1.f)); Loud(FString::FromInt(Count), W * .5f, H * .3f - Big * .5f, Big, FLinearColor(1.f, 1.f, 1.f, FMath::Clamp(1.35f - T, 0.f, 1.f))); }
        else if (Now - GoAt < GoS) { const float T = static_cast<float>(Now - GoAt); Loud(TEXT("Go"), W * .5f, H * .3f - 75.f - T * 20.f, 150.f, FLinearColor(.2f, 1.f, .34f, FMath::Clamp((GoS - T) / .5f, 0.f, 1.f))); }
        else if (Phase == TEXT("race") && State == TEXT("grid")) Loud(TEXT("Get ready"), W * .5f, H * .24f, 54.f, Ink);
        else if (bRun && (bWrong || bLost)) { const float On = .7f + .3f * FMath::Sin(static_cast<float>(Now) * 7.f); Loud(bWrong ? TEXT("Wrong way") : TEXT("Off the course"), W * .5f, H * .2f, 52.f, FLinearColor(1.f, .2f, .1f, On)); if (!bWrong) Loud(TEXT("Follow the blue line"), W * .5f, H * .2f + 62.f, 24.f, Ink); }
    }
    if (bResult)
    {
        const float T = static_cast<float>(Now - ResultAt), In = FMath::Clamp(T / .35f, 0.f, 1.f) * FMath::Clamp((CardS - T) / .6f, 0.f, 1.f);
        if (In <= 0.f) return;
        const auto With = [In](FLinearColor C) { C.A *= In; return C; };
        constexpr float Wide = 440.f; const float High = bGaveUp ? 84.f : 195.f + (ResultMoney.IsEmpty() ? 0.f : 31.f) + (bRecord ? 30.f : 0.f), X = (W - Wide) * .5f, Y = H * .16f - (1.f - In) * 24.f;
        Pen.Round(X, Y, Wide, High, 18.f, With(FLinearColor(.01f, .012f, .018f, .84f)));
        Pen.Middle(ResultTitle, W * .5f, Y + 18.f, 40.f, With(ResultPlace == 1 && !bGaveUp ? Gold : Ink), true);
        if (bGaveUp) return;
        float Row = Y + 82.f;
        const auto Say = [&](const TCHAR* What, const FString& Is, const FLinearColor& Colour) { Pen.Say(What, X + 34.f, Row, 19.f, With(Soft)); Pen.Right(Is, X + Wide - 34.f, Row, 19.f, With(Colour), true); Row += 31.f; };
        Say(TEXT("Time"), Clock(ResultTime), Ink);
        Say(TEXT("Top speed"), FString::Printf(TEXT("%.0f mph"), ResultTop), Ink);
        Say(TEXT("Average"), FString::Printf(TEXT("%.0f mph"), ResultAverage), Ink);
        if (!ResultMoney.IsEmpty()) Say(ResultMoney.StartsWith(TEXT("+")) ? TEXT("Prize") : TEXT("Entry"), ResultMoney, ResultMoney.StartsWith(TEXT("+")) ? FLinearColor(.16f, .85f, .25f) : Ink);
        if (bRecord) Pen.Middle(TEXT("Your best time here"), W * .5f, Row + 4.f, 18.f, With(Gold));
    }
}
