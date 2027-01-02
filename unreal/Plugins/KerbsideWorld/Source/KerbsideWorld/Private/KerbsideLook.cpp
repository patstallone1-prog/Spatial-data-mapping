// For the picture tour (AKerbsideWalker::TakeTour): the walker brought to something to climb or to a bicycle, and a camera that stands
// still beside them. Pictures only: none of it is in a shipped build.
#include "Camera/CameraActor.h"
#include "Animation/AnimSequence.h"
#include "Animation/SkeletalMeshActor.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/SkeletalMesh.h"
#include "Camera/CameraComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/Character.h"
#include "GameFramework/PlayerController.h"
#include "HAL/IConsoleManager.h"
#include "KerbsideClimb.h"
#include "KerbsideGaitAnim.h"
#include "KerbsideLiveCity.h"
#include "KerbsidePlay.h"
#include "KerbsideWorldActors.h"
#include "TimerManager.h"

#if !UE_BUILD_SHIPPING
namespace
{
    AKerbsideWalker* Me(const UWorld* World)
    {
        const APlayerController* PC = World ? World->GetFirstPlayerController() : nullptr;
        return PC ? Cast<AKerbsideWalker>(PC->GetPawn()) : nullptr;
    }
    void Face(AKerbsideWalker* Who, const FVector2D& At, float Yaw)
    {
        Who->StandAt(At, Yaw, false);
        if (AController* C = Who->GetController()) C->SetControlRotation(FRotator(-10.f, Yaw, 0.f));
    }
    //: Whether what is climbed there is of the kind asked for. (What is built says what it is.)
    bool IsKind(const FKerbsideLedge& L, const FString& Kind)
    {
        const AActor* Of = L.Of.Get();
        const auto Says = [Of](const TCHAR* Part) { return Of && Of->Tags.ContainsByPredicate([Part](const FName& T) { const FString Name = T.ToString(); return Name.StartsWith(TEXT("kerbside.archetype:")) && Name.Contains(Part); }); };
        if (Kind == TEXT("bin")) return Says(TEXT("_bin"));
        if (Kind == TEXT("wire")) return L.bWire;
        if (Kind == TEXT("wall")) return Says(TEXT("barrier.wall")) && L.Rise > 40.f && L.Rise < 140.f;
        if (Kind == TEXT("fence")) return (Says(TEXT("fence_board")) || Says(TEXT("fence_picket"))) && L.Rise > 120.f;
        return Says(*Kind);
    }
}

static FAutoConsoleCommandWithWorldAndArgs NearFence(TEXT("Kerbside.NearFence"), TEXT("Kerbside.NearFence <fence|picket|wire|wall|bin|car> [m]: stand before the nearest that can be climbed, no nearer than so far, facing it"),
    FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
    {
        AKerbsideWalker* Who = Me(World);
        if (!Who || !Args.Num()) return;
        const FString Kind = Args[0].ToLower();
        const FVector Here = Who->GetActorLocation();
        FCollisionQueryParams Params(SCENE_QUERY_STAT(KerbsideNearFence), false, Who);
        // A car: the live city's own nearest that is parked, stood at its side. (Only those near you are solid: none further off was found.)
        if (Kind == TEXT("car"))
        {
            const TActorIterator<AKerbsideLiveCity> City(World);
            AKerbsideLiveCity::FTaken Found;
            if (City && City->NearestVehicle(Here, 14000.f, Found) && !Found.bBus)
            {
                const double Half = FMath::Min(Found.Box.GetSize().X, Found.Box.GetSize().Y) * .5;
                for (const float Side : { 90.f, -90.f })
                {
                    const FVector2D Way(FRotator(0.f, Found.Yaw + Side, 0.f).Vector()), At = FVector2D(Found.At) + Way * (Half + 60.0);
                    if (World->OverlapBlockingTestByChannel(FVector(At, Found.At.Z + 112.0), FQuat::Identity, ECC_Pawn, FCollisionShape::MakeCapsule(26.f, 86.f), Params)) continue;
                    UE_LOG(LogTemp, Display, TEXT("Kerbside near car: %s, %.0f m off"), *Found.Id, FVector::Dist2D(Here, Found.At) / 100.0);
                    Face(Who, At, static_cast<float>(FMath::RadiansToDegrees(FMath::Atan2(-Way.Y, -Way.X))));
                    return;
                }
            }
            UE_LOG(LogTemp, Warning, TEXT("Kerbside near car: none parked within 140 m with room at its side"));
            return;
        }
        // Round about, ring after ring: from every place on the ground there, eight ways, what is a step off.
        for (double R = FMath::Max(1.5, Args.Num() > 1 ? FCString::Atod(*Args[1]) * 100.0 : 150.0); R < 14000.0; R += 150.0)
        {
            const int32 Many = FMath::Max(6, FMath::CeilToInt32(UE_DOUBLE_TWO_PI * R / 200.0));
            for (int32 I = 0; I < Many; ++I)
            {
                const double A = I * UE_DOUBLE_TWO_PI / Many; const FVector2D P(Here.X + FMath::Cos(A) * R, Here.Y + FMath::Sin(A) * R); float Z = 0.f;
                if (!AKerbsideLiveCity::FindGround(World, FVector(P, Here.Z + 600.0), 1600.f, Z)) continue;
                for (int32 W = 0; W < 8; ++W)
                {
                    const FVector2D Way = FVector2D(1.0, 0.0).GetRotated(W * 45.0); FHitResult Hit;
                    const FVector From(P, Z + 34.0);
                    if (!World->LineTraceSingleByChannel(Hit, From, From + FVector(Way, 0.0) * 160.0, ECC_Pawn, Params) || Hit.bStartPenetrating || FMath::Abs(Hit.ImpactNormal.Z) > .5) continue;
                    // Stood square before it, half a metre and a bit from its face.
                    const FVector2D Out = FVector2D(Hit.ImpactNormal).GetSafeNormal(), At = FVector2D(Hit.ImpactPoint) + Out * 62.0; float Floor = 0.f;
                    if (!AKerbsideLiveCity::FindGround(World, FVector(At, Z + 60.0), 160.f, Floor) || World->OverlapBlockingTestByChannel(FVector(At, Floor + 98.0), FQuat::Identity, ECC_Pawn, FCollisionShape::MakeCapsule(26.f, 86.f), Params)) continue;
                    FKerbsideLedge L;
                    if (!UKerbsideClimb::LookFrom(Who, FVector(At, Floor), -Out, 78.f, L) || !IsKind(L, Kind) || UKerbsideClimb::Decide(L) == EKerbsideClimb::None) continue;
                    UE_LOG(LogTemp, Display, TEXT("Kerbside near %s: %.0f cm high, %.0f thick, %.0f m off, stood at %.0f, %.0f, yaw %.1f"), *Kind, L.Rise, L.Thick, R / 100.0, At.X, At.Y, FMath::RadiansToDegrees(FMath::Atan2(-Out.Y, -Out.X)));
                    Face(Who, At, static_cast<float>(FMath::RadiansToDegrees(FMath::Atan2(-Out.Y, -Out.X))));
                    return;
                }
            }
        }
        UE_LOG(LogTemp, Warning, TEXT("Kerbside near %s: none to climb within 140 m"), *Kind);
    }));

// "Kerbside.Show <female_03 | female_03_2> [m ahead, 5] [m aside] [turned, 0: facing you]": somebody in one of their outfits stood there, drawn as coarsely as so far
// off as any passer-by; nothing said: away with them all.
static FAutoConsoleCommandWithWorldAndArgs ShowSomebody(TEXT("Kerbside.Show"), TEXT("Kerbside.Show <person or outfit> [m ahead] [m aside] [degrees turned]: for pictures, somebody stood there; nothing: away with them"),
    FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
    {
        static TArray<TWeakObjectPtr<AActor>> Stood;
        const AKerbsideWalker* Who = Me(World);
        if (!Args.Num()) { for (const TWeakObjectPtr<AActor>& A : Stood) if (A.IsValid()) A->Destroy(); Stood.Reset(); }
        if (!Who || !Args.Num()) return;
        const FString Name = Args[0]; FString Person = Name;
        const bool bLook = Name.Len() > 5 && Name[Name.Len() - 2] == TEXT('_');
        if (bLook) Person = Name.LeftChop(2);
        const FString Home = TEXT("/Game/KerbsideRuntime/People/") + Person + TEXT("/"), In = bLook ? Home + TEXT("looks/") + Name + TEXT("/") : Home;
        USkeletalMesh* Mesh = LoadObject<USkeletalMesh>(nullptr, *FString::Printf(TEXT("%s%s/SkeletalMeshes/%s.%s"), *In, *Name, *Name, *Name));
        UAnimSequence* Idle = LoadObject<UAnimSequence>(nullptr, *(Home + TEXT("Idle.Idle")));
        const FRotator Way(0.f, Who->GetControlRotation().Yaw, 0.f);
        const double Ahead = Args.Num() > 1 ? FCString::Atod(*Args[1]) * 100.0 : 500.0, Aside = Args.Num() > 2 ? FCString::Atod(*Args[2]) * 100.0 : 0.0;
        const FVector At = Who->GetActorLocation() + Way.RotateVector(FVector(Ahead, Aside, 0.0));
        FCollisionQueryParams Params(SCENE_QUERY_STAT(KerbsideShow), false, Who); FHitResult Hit;
        const bool bGround = World->LineTraceSingleByChannel(Hit, At + FVector(0, 0, 200), At - FVector(0, 0, 500), ECC_Visibility, Params);
        ASkeletalMeshActor* One = Mesh && bGround ? World->SpawnActor<ASkeletalMeshActor>(Hit.ImpactPoint, FRotator(0.f, Way.Yaw + 180.f - 90.f + (Args.Num() > 3 ? FCString::Atof(*Args[3]) : 0.f), 0.f)) : nullptr;
        UE_LOG(LogTemp, Display, TEXT("Kerbside show %s: %s"), *Name, One ? *Hit.ImpactPoint.ToCompactString() : Mesh ? TEXT("no ground there") : TEXT("no such outfit"));
        if (!One) return;
        One->GetSkeletalMeshComponent()->SetMobility(EComponentMobility::Movable);
        One->GetSkeletalMeshComponent()->SetSkeletalMesh(Mesh);
        if (Idle) One->GetSkeletalMeshComponent()->PlayAnimation(Idle, true);
        Stood.Add(One);
    }));

static FAutoConsoleCommandWithWorldAndArgs TurnRound(TEXT("Kerbside.Turn"), TEXT("Kerbside.Turn [degrees]: turned round on the spot (180 if not said)"),
    FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
    {
        if (AKerbsideWalker* Who = Me(World)) Face(Who, FVector2D(Who->GetActorLocation()), Who->GetActorRotation().Yaw + (Args.Num() ? FCString::Atof(*Args[0]) : 180.f));
    }));

static FAutoConsoleCommandWithWorldAndArgs TalkTo(TEXT("Kerbside.Talk"), TEXT("Kerbside.Talk [cm]: stand before the nearest person who stands still, or in the way of the nearest who walks, and speak to them as a click does"),
    FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
    {
        AKerbsideWalker* Who = Me(World);
        const TActorIterator<AKerbsideLiveCity> City(World);
        if (!Who || !City) return;
        FCollisionQueryParams Params(SCENE_QUERY_STAT(KerbsideTalkTo), false, Who);
        const float Cm = Args.Num() ? FCString::Atof(*Args[0]) : 130.f;
        //: The city hears where you are in so long (s); one who walks is met that much further on.
        constexpr float HeardS = 1.5f, HeardWalkS = .6f;
        // The nearest who stands; nobody: the nearest who walks (they stop for the click, as in the game).
        const ACharacter* Best = nullptr; FVector2D Stand = FVector2D::ZeroVector; bool bWalks = false;
        for (int32 Pass = 0; Pass < 2 && !Best; ++Pass)
        {
            double Near = FMath::Square(6000.0);
            for (TActorIterator<ACharacter> It(World); It; ++It)
            {
                const UKerbsideGaitAnim* Gait = *It != Who && !It->IsHidden() ? Cast<UKerbsideGaitAnim>(It->GetMesh()->GetAnimInstance()) : nullptr;
                const double D = FVector::DistSquared2D(It->GetActorLocation(), Who->GetActorLocation());
                // (Faster than a walk: a runner, or one who rides.)
                if (!Gait || (Pass == 0 ? Gait->Speed > 5.f : Gait->Speed <= 5.f || Gait->Speed > 220.f) || D > Near || City->PersonIn(*It).IsEmpty()) continue;
                const FVector At = It->GetActorLocation() + It->GetActorForwardVector() * (Cm + (Pass ? Gait->Speed * HeardWalkS : 0.f));
                if (World->OverlapBlockingTestByChannel(At + FVector(0.0, 0.0, 12.0), FQuat::Identity, ECC_Pawn, FCollisionShape::MakeCapsule(26.f, 80.f), Params)) continue;
                Near = D; Best = *It; Stand = FVector2D(At); bWalks = Pass == 1;
            }
        }
        if (!Best) { UE_LOG(LogTemp, Warning, TEXT("Kerbside talk: nobody within 60 m with room before them")); return; }
        const FString Id = City->PersonIn(Best);
        UE_LOG(LogTemp, Display, TEXT("Kerbside talk: to %s, %.0f m off, who %s"), *Id, FVector::Dist2D(Best->GetActorLocation(), Who->GetActorLocation()) / 100.0, bWalks ? TEXT("walks") : TEXT("stands"));
        Face(Who, Stand, static_cast<float>(Best->GetActorRotation().Yaw) + 180.f);
        // (Said when the city has heard where you are.)
        FTimerHandle Handle;
        World->GetTimerManager().SetTimer(Handle, FTimerDelegate::CreateWeakLambda(Who, [World, Id]
        {
            if (AKerbsidePlay* Play = AKerbsidePlay::In(World)) Play->Act(TEXT("ask_person"), FString::Printf(TEXT("\"id\":\"%s\""), *Id.ReplaceCharWithEscapedChar()));
        }), bWalks ? HeardWalkS : HeardS, false);
    }));

static FAutoConsoleCommandWithWorldAndArgs NearBike(TEXT("Kerbside.NearBike"), TEXT("Stand beside the nearest bicycle that is parked, facing it"),
    FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>&, UWorld* World)
    {
        AKerbsideWalker* Who = Me(World);
        const TActorIterator<AKerbsideLiveCity> City(World);
        AKerbsideLiveCity::FTaken Found;
        if (!Who || !City || !City->NearestBike(Who->GetActorLocation(), 9000.f, Found)) { UE_LOG(LogTemp, Warning, TEXT("Kerbside near a bicycle: none")); return; }
        FCollisionQueryParams Params(SCENE_QUERY_STAT(KerbsideNearBike), false, Who);
        for (const float Round : { 90.f, -90.f, 60.f, -60.f, 120.f, -120.f, 0.f, 180.f })
        {
            const FVector2D Way(FRotator(0.f, Found.Yaw + Round, 0.f).Vector()), At = FVector2D(Found.At) + Way * 115.0;
            if (World->OverlapBlockingTestByChannel(FVector(At, Found.At.Z + 100.0), FQuat::Identity, ECC_Pawn, FCollisionShape::MakeCapsule(26.f, 86.f), Params)) continue;
            UE_LOG(LogTemp, Display, TEXT("Kerbside near bicycle %s at %s"), *Found.Id, *Found.At.ToCompactString());
            Face(Who, At, static_cast<float>(FMath::RadiansToDegrees(FMath::Atan2(-Way.Y, -Way.X))));
            return;
        }
    }));

static FAutoConsoleCommandWithWorldAndArgs Still(TEXT("Kerbside.Still"), TEXT("Kerbside.Still <degrees round from ahead> <cm away> <cm above your middle> [how wide it sees]: seen from there, and it stays there while you go on; nothing: as the game shows you"),
    FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
    {
        static TWeakObjectPtr<ACameraActor> Eye;
        AKerbsideWalker* Who = Me(World);
        APlayerController* PC = World ? World->GetFirstPlayerController() : nullptr;
        if (!Who) return;
        if (Eye.IsValid()) Eye->Destroy();
        if (Args.Num() < 3) { PC->SetViewTarget(Who); return; }
        // (On the side where there is more room, and before whatever is in the way.)
        const float Round = FCString::Atof(*Args[0]), Off = FCString::Atof(*Args[1]), Up = FCString::Atof(*Args[2]), Yaw = Who->GetActorRotation().Yaw;
        const FVector Mid = Who->GetActorLocation() + FRotator(0.f, Yaw, 0.f).Vector() * 45.0 + FVector(0.0, 0.0, 40.0);
        FCollisionQueryParams Params(SCENE_QUERY_STAT(KerbsideStill), false, Who);
        FVector Best = Mid; double Most = -1.0;
        for (const float Side : { 1.f, -1.f })
        {
            const FVector To = Mid + FRotator(0.f, Yaw + Round * Side, 0.f).Vector() * Off + FVector(0.0, 0.0, Up - 40.0);
            FHitResult Hit; const bool bHit = World->SweepSingleByChannel(Hit, Mid, To, FQuat::Identity, ECC_Visibility, FCollisionShape::MakeSphere(12.f), Params);
            const double Free = bHit ? Hit.Distance : FVector::Dist(Mid, To);
            if (Free > Most + 20.0) { Most = Free; Best = bHit ? Hit.Location : To; }
        }
        Eye = World->SpawnActor<ACameraActor>(Best, (Mid - Best).Rotation());
        if (!Eye.IsValid()) return;
        Eye->GetCameraComponent()->bConstrainAspectRatio = false;
        Eye->GetCameraComponent()->SetFieldOfView(Args.Num() > 3 ? FMath::Clamp(FCString::Atof(*Args[3]), 20.f, 100.f) : 60.f);
        PC->SetViewTarget(Eye.Get());
    }));
#endif
