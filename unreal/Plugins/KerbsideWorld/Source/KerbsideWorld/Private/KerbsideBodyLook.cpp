// For the picture tour (AKerbsideWalker::TakeTour): a seat walked up to and sat on, something put in its way, a jump over what lies
// ahead, and where every joint of your own body is meanwhile. Pictures and measuring only: none of it is in a shipped build.
#include "Camera/CameraActor.h"
#include "Camera/CameraComponent.h"
#include "Components/CapsuleComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/Engine.h"
#include "Engine/StaticMesh.h"
#include "Engine/StaticMeshActor.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/PlayerController.h"
#include "HAL/IConsoleManager.h"
#include "KerbsideChoices.h"
#include "KerbsideGaitAnim.h"
#include "KerbsideLiveCity.h"
#include "KerbsideMoves.h"
#include "KerbsidePlay.h"
#include "KerbsideTutorial.h"
#include "KerbsideWorldActors.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "Tickable.h"
#include "TimerManager.h"

#if !UE_BUILD_SHIPPING
namespace KerbsideBodyLook
{
    AKerbsideWalker* Me(const UWorld* World)
    {
        const APlayerController* PC = World ? World->GetFirstPlayerController() : nullptr;
        return PC ? Cast<AKerbsideWalker>(PC->GetPawn()) : nullptr;
    }
    FVector Feet(const AKerbsideWalker& Who) { return Who.GetActorLocation() - FVector(0.0, 0.0, Who.GetSimpleCollisionHalfHeight()); }
    float Told(const TArray<FString>& Args, int32 I, float Else) { return Args.IsValidIndex(I) ? FCString::Atof(*Args[I]) : Else; }

    FVector BenchSeen(1e9);

    /** Something done every frame till it says it is over. */
    class FGoing : public FTickableGameObject
    {
    public:
        FGoing(UWorld* InWorld, TFunction<bool(float)> InDo) : World(InWorld), Do(MoveTemp(InDo)) {}
        virtual TStatId GetStatId() const override { RETURN_QUICK_DECLARE_CYCLE_STAT(FKerbsideBodyLook, STATGROUP_Tickables); }
        virtual bool IsTickable() const override { return World.IsValid() && !bOver; }
        virtual UWorld* GetTickableGameObjectWorld() const override { return World.Get(); }
        virtual void Tick(float Dt) override { bOver = !Do(Dt); }
    private:
        TWeakObjectPtr<UWorld> World; TFunction<bool(float)> Do; bool bOver = false;
    };
    TUniquePtr<FGoing> Writes, Runs;

    FAutoConsoleCommandWithWorldAndArgs AtSeat(TEXT("Kerbside.AtSeat"), TEXT("Kerbside.AtSeat <x> <y> <yaw it looks> [cm before it, 95] [cm aside] [floor's z]: on this floor before a seat, facing it"),
        FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
        {
            AKerbsideWalker* Who = Me(World);
            if (!Who || Args.Num() < 3) return;
            const float Yaw = Told(Args, 2, 0.f); const FVector2D F(FRotator(0.f, Yaw, 0.f).Vector());
            const FVector2D At = FVector2D(Told(Args, 0, 0.f), Told(Args, 1, 0.f)) + F * Told(Args, 3, 95.f) + FVector2D(-F.Y, F.X) * Told(Args, 4, 0.f);
            Who->StandIn(FVector(At, Told(Args, 5, static_cast<float>(Feet(*Who).Z)) + 4.0), Yaw + 180.f);
        }));

    FAutoConsoleCommandWithWorldAndArgs NearBench(TEXT("Kerbside.NearBench"), TEXT("Kerbside.NearBench [which, 0 the nearest]: before a street bench, looking at its seat"),
        FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
        {
            AKerbsideWalker* Who = Me(World);
            if (!Who) return;
            static const FName Tag(TEXT("kerbside.archetype:furniture.bench"));
            TArray<const AActor*> All;
            for (TActorIterator<AActor> It(World); It; ++It) if (It->ActorHasTag(Tag)) All.Add(*It);
            const FVector Here = Who->GetActorLocation();
            All.Sort([&Here](const AActor& A, const AActor& B) { return A.GetComponentsBoundingBox(true).ComputeSquaredDistanceToPoint(Here) < B.GetComponentsBoundingBox(true).ComputeSquaredDistanceToPoint(Here); });
            // (The benches of a whole stretch of street are one model: they are looked for from above, by what of it is as high as a seat.)
            FCollisionQueryParams Params(SCENE_QUERY_STAT(KerbsideNearBench), true, Who);
            int32 Skip = static_cast<int32>(Told(Args, 0, 0.f)), Hits = 0, Seats = 0; TArray<FVector2D> Seen;
            const auto Top = [World, &Params](const FVector2D& At, double From, double To, FHitResult& Hit) { return World->LineTraceSingleByChannel(Hit, FVector(At, From), FVector(At, To), ECC_Visibility, Params); };
            for (const AActor* A : All)
            {
                const FBox In = A->GetComponentsBoundingBox(true);
                if (!In.IsValid || In.ComputeSquaredDistanceToPoint(Here) > 30000.0 * 30000.0) continue;
                for (double X = In.Min.X + 12.0; X < In.Max.X; X += 30.0) for (double Y = In.Min.Y + 12.0; Y < In.Max.Y; Y += 30.0)
                {
                    FHitResult On; const FVector2D Seat(X, Y); float Floor = 0.f;
                    if (Seen.ContainsByPredicate([&Seat](const FVector2D& S) { return FVector2D::Distance(S, Seat) < 220.0; }) || !Top(Seat, In.Max.Z + 2.0, In.Min.Z - 2.0, On) || On.GetActor() != A || On.ImpactNormal.Z < .8) continue;
                    ++Hits;
                    for (const double Deg : { 0.0, 90.0, 180.0, 270.0 }) if (AKerbsideLiveCity::FindGround(World, FVector(Seat + FVector2D(FRotator(0.0, Deg, 0.0).Vector()) * 95.0, On.ImpactPoint.Z + 40.0), 200.f, Floor)) break;
                    if (On.ImpactPoint.Z - Floor < 32.0 || On.ImpactPoint.Z - Floor > 60.0) continue;
                    // (Which way it is sat on: as the game finds it. Before it, and with room to stand there.)
                    TArray<FVector> Tops;
                    for (int32 I = -6; I <= 6; ++I) for (int32 K = -6; K <= 6; ++K)
                        if (FHitResult T; Top(Seat + FVector2D(I, K) * 10.0, Floor + 130.0, Floor + 20.0, T) && T.GetActor() == A) Tops.Emplace(Seat + FVector2D(I, K) * 10.0, T.ImpactPoint.Z - Floor);
                    FVector2D Mid; float Faces = 0.f;
                    if (Tops.FilterByPredicate([](const FVector& T) { return T.Z > 75.0; }).Num() < 4 || !UKerbsideChoices::BenchSeat(Tops, Seat, Seat, Mid, Faces)) continue;
                    const FVector2D At = Mid + FVector2D(FRotator(0.f, Faces, 0.f).Vector()) * 90.0;
                    if (World->OverlapBlockingTestByChannel(FVector(At, Floor + 98.0), FQuat::Identity, ECC_Pawn, FCollisionShape::MakeCapsule(26.f, 86.f), Params)) continue;
                    ++Seats; Seen.Add(Seat);
                    if (Skip-- > 0) continue;
                    const float Yaw = static_cast<float>(FRotator::NormalizeAxis(Faces + 180.f));
                    UE_LOG(LogTemp, Display, TEXT("Kerbside near bench: %s, %.0f m off, its seat %.0f high, at %.0f %.0f, looks %.0f"), *A->GetName(), FVector2D::Distance(Seat, FVector2D(Here)) / 100.0, On.ImpactPoint.Z - Floor, Mid.X, Mid.Y, Faces);
                    BenchSeen = FVector(Mid, On.ImpactPoint.Z);
                    Who->StandIn(FVector(At, Floor + 2.0), Yaw);
                    if (AController* C = Who->GetController()) C->SetControlRotation(FRotator(-45.f, Yaw, 0.f));
                    return;
                }
                UE_LOG(LogTemp, Display, TEXT("Kerbside near bench: nothing at %s, %.0f m off, %.0f by %.0f m, %d places hit, %d seats"), *A->GetName(), FMath::Sqrt(In.ComputeSquaredDistanceToPoint(Here)) / 100.0, In.GetSize().X / 100.0, In.GetSize().Y / 100.0, Hits, Seats);
            }
            UE_LOG(LogTemp, Warning, TEXT("Kerbside near bench: none of %d"), All.Num());
        }));

    FAutoConsoleCommandWithWorldAndArgs Sit(TEXT("Kerbside.Sit"), TEXT("Kerbside.Sit [which, 0 the nearest]: sit down as a click does, on a bench you look at or the nearest seat of the room"),
        FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
        {
            AKerbsideWalker* Who = Me(World);
            UKerbsideChoices* Choices = UKerbsideChoices::In(World); AKerbsidePlay* Play = AKerbsidePlay::In(World);
            if (!Who || !Choices || !Play) return;
            TArray<FKerbsideTarget> Seats = Choices->Offered().FilterByPredicate([](const FKerbsideTarget& T) { return T.Does.StartsWith(TEXT("Sit down")); });
            const FVector Here = Who->GetActorLocation();
            Seats.Sort([&Here](const FKerbsideTarget& A, const FKerbsideTarget& B) { return FVector::DistSquared2D(A.At, Here) < FVector::DistSquared2D(B.At, Here); });
            const int32 I = static_cast<int32>(Told(Args, 0, 0.f));
            if (Seats.IsValidIndex(I))
            {
                UE_LOG(LogTemp, Display, TEXT("Kerbside sit: %s %s, %.0f cm off, its seat %.0f over the floor, of %d"), *Seats[I].Name, *Seats[I].Id, FVector::Dist2D(Seats[I].At, Here), Seats[I].At.Z - Feet(*Who).Z, Seats.Num());
                Play->Act(TEXT("use"), FString::Printf(TEXT("\"id\":\"%s\""), *Seats[I].Id.ReplaceCharWithEscapedChar()));
            }
            else if (!Choices->UseAimed() && !(FVector::Dist2D(BenchSeen, Here) < 200.0 && Choices->SitOnBench(Who, Here + FVector(0.0, 0.0, 65.0), BenchSeen))) UE_LOG(LogTemp, Warning, TEXT("Kerbside sit: no seat here, and none is looked at"));
        }));

    FAutoConsoleCommandWithWorldAndArgs Block(TEXT("Kerbside.Block"), TEXT("Kerbside.Block [cm ahead] [cm aside]: a box of half a metre stood there; nothing: away with them"),
        FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
        {
            static TArray<TWeakObjectPtr<AActor>> Put;
            AKerbsideWalker* Who = Me(World);
            if (!Who) return;
            if (!Args.Num()) { for (const TWeakObjectPtr<AActor>& A : Put) if (A.IsValid()) A->Destroy(); Put.Reset(); return; }
            UStaticMesh* Cube = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Cube.Cube"));
            AStaticMeshActor* A = World->SpawnActor<AStaticMeshActor>(Feet(*Who) + Who->GetActorForwardVector() * Told(Args, 0, 40.f) + Who->GetActorRightVector() * Told(Args, 1, 0.f) + FVector(0.0, 0.0, 25.0), Who->GetActorRotation());
            if (!A || !Cube) return;
            A->SetMobility(EComponentMobility::Movable); A->GetStaticMeshComponent()->SetStaticMesh(Cube); A->SetActorScale3D(FVector(.5)); A->GetStaticMeshComponent()->SetCollisionProfileName(TEXT("BlockAll"));
            Put.Add(A);
        }));

    FAutoConsoleCommandWithWorldAndArgs After(TEXT("Kerbside.After"), TEXT("Kerbside.After <seconds> <command...>: put to the console then (a burst takes a moment to begin)"),
        FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
        {
            if (!World || Args.Num() < 2) return;
            FString Line; for (int32 I = 1; I < Args.Num(); ++I) Line += (I > 1 ? TEXT(" ") : TEXT("")) + Args[I];
            FTimerHandle Handle;
            World->GetTimerManager().SetTimer(Handle, FTimerDelegate::CreateWeakLambda(World, [World, Line] { if (GEngine) GEngine->Exec(World, *Line); }), FMath::Max(.01f, Told(Args, 0, 0.f)), false);
        }));

    FAutoConsoleCommandWithWorldAndArgs Side(TEXT("Kerbside.Side"), TEXT("Kerbside.Side <x> <y> <yaw> <degrees round> <cm away> <height over your floor of the eye> [and of what it looks at, 60] [how wide, 60]: seen from beside a place, from the side with more room; nothing: back"),
        FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
        {
            static TWeakObjectPtr<ACameraActor> Eye;
            AKerbsideWalker* Who = Me(World); APlayerController* PC = World ? World->GetFirstPlayerController() : nullptr;
            if (!Who) return;
            if (Eye.IsValid()) Eye->Destroy();
            if (Args.Num() < 6) { PC->SetViewTarget(Who); return; }
            const double Floor = Feet(*Who).Z; const FVector At(Told(Args, 0, 0.f), Told(Args, 1, 0.f), Floor + Told(Args, 6, 60.f));
            FCollisionQueryParams Params(SCENE_QUERY_STAT(KerbsideSide), false, Who);
            FVector Best = At; double Most = -1.0;
            for (const float S : { 1.f, -1.f })
            {
                const FVector To = FVector(At.X, At.Y, Floor + Told(Args, 5, 90.f)) + FRotator(0.f, Told(Args, 2, 0.f) + Told(Args, 3, 90.f) * S, 0.f).Vector() * Told(Args, 4, 250.f);
                FHitResult Hit; const FVector High(At.X, At.Y, Floor + 130.0);
                const double Room = World->SweepSingleByChannel(Hit, High, FVector(To.X, To.Y, High.Z), FQuat::Identity, ECC_Visibility, FCollisionShape::MakeSphere(10.f), Params) ? Hit.Distance : 1e6;
                if (Room > Most) { Most = Room; Best = Room > 1e5 ? To : FVector(High + (FVector(To.X, To.Y, High.Z) - High).GetSafeNormal() * FMath::Max(40.0, Room - 12.0)); if (Room <= 1e5) Best.Z = To.Z; }
            }
            ACameraActor* Camera = World->SpawnActor<ACameraActor>(Best, (At - Best).Rotation());
            if (!Camera) return;
            Camera->GetCameraComponent()->SetFieldOfView(Told(Args, 7, 60.f)); Camera->GetCameraComponent()->bConstrainAspectRatio = false;
            Eye = Camera; PC->SetViewTarget(Camera);
        }));

    FAutoConsoleCommandWithWorldAndArgs Joints(TEXT("Kerbside.Joints"), TEXT("Kerbside.Joints <name> [seconds, 4]: where every joint of your own body is, frame by frame, written beside the pictures"),
        FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
        {
            FString Folder; FParse::Value(FCommandLine::Get(), TEXT("KerbsideShots="), Folder);
            if (!Me(World) || !Args.Num()) return;
            const FString File = FPaths::Combine(Folder, FPaths::MakeValidFileName(Args[0]) + TEXT("-joints.csv")); const float For = Told(Args, 1, 4.f);
            TSharedRef<FString> Text = MakeShared<FString>(); TSharedRef<float> T = MakeShared<float>(0.f);
            const TWeakObjectPtr<UWorld> In(World);
            Writes = MakeUnique<FGoing>(World, [File, For, Text, T, In](float Dt)
            {
                const AKerbsideWalker* Who = Me(In.Get());
                *T += Dt;
                const UKerbsideGaitAnim* Gait = Who ? Cast<UKerbsideGaitAnim>(Who->GetMesh()->GetAnimInstance()) : nullptr;
                if (Gait && Gait->Wear.IsValid())
                {
                    const FVector F = Feet(*Who); const TArray<FTransform>& Bones = Who->GetMesh()->GetComponentSpaceTransforms();
                    *Text += FString::Printf(TEXT("%.3f,%.1f,%.1f,%.1f,%.1f,%s,%.3f,%.2f,%.1f,%.4f"), *T, F.X, F.Y, F.Z, Who->GetActorRotation().Yaw, Gait->Move ? *Gait->Move->Id.ToString() : TEXT("-"), Gait->MoveTime, Gait->MoveShare, Who->GetVelocity().Size2D(), Gait->Wear->Ankle * Who->GetMesh()->GetComponentScale().Z * 100.0);
                    for (int32 J = 0; J < FKerbsideMoves::Joints; ++J)
                    {
                        const int32 B = Gait->Wear->BoneOf[J]; const FVector P = Bones.IsValidIndex(B) ? Who->GetMesh()->GetComponentTransform().TransformPosition(Bones[B].GetLocation()) : FVector::ZeroVector;
                        *Text += FString::Printf(TEXT(",%.1f,%.1f,%.1f"), P.X, P.Y, P.Z);
                    }
                    // (Last, how high the body's own floor is and the ground under it.)
                    float Ground = 0.f; AKerbsideLiveCity::FindGround(Who->GetWorld(), FVector(F.X, F.Y, F.Z + 30.0), 120.f, Ground);
                    *Text += FString::Printf(TEXT(",%.1f,%.1f\n"), Who->GetMesh()->GetComponentLocation().Z, Ground);
                }
                if (*T < For) return true;
                FFileHelper::SaveStringToFile(*Text, *File);
                UE_LOG(LogTemp, Display, TEXT("Kerbside joints: %s"), *File);
                return false;
            });
        }));

    FAutoConsoleCommandWithWorldAndArgs RunUp(TEXT("Kerbside.RunUp"), TEXT("Kerbside.RunUp <walk|run> <cm> [x y, or planks]: on ahead by the keys, and Space so far before that place (without one: after so much way); let go 1.5 s later; seen from the side from Space on"),
        FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
        {
            AKerbsideWalker* Who = Me(World);
            APlayerController* PC = World ? World->GetFirstPlayerController() : nullptr;
            if (!Who || Args.Num() < 2) return;
            const bool bRun = Args[0] == TEXT("run"); const double Cm = Told(Args, 1, 100.f);
            FVector2D Planks = FVector2D::ZeroVector; const UKerbsideTutorial* First = UKerbsideTutorial::In(World);
            const bool bPlanks = Args.IsValidIndex(2) && Args[2] == TEXT("planks");
            if (bPlanks && !(First && First->PlanksLie(Planks))) { UE_LOG(LogTemp, Warning, TEXT("Kerbside run-up: no planks lie there")); return; }
            const FVector2D From(Who->GetActorLocation()), To = bPlanks ? Planks : Args.Num() > 3 ? FVector2D(Told(Args, 2, 0.f), Told(Args, 3, 0.f)) : From; const bool bTo = bPlanks || Args.Num() > 3;
            if (bPlanks) UE_LOG(LogTemp, Display, TEXT("Kerbside run-up: the planks lie at %.0f, %.0f, %.0f cm off"), To.X, To.Y, FVector2D::Distance(From, To));
            if (bTo) if (AController* C = Who->GetController()) C->SetControlRotation(FRotator(-10.f, FMath::RadiansToDegrees(FMath::Atan2(To.Y - From.Y, To.X - From.X)), 0.f));
            const auto Key = [PC](const FKey& K, EInputEvent E) { PC->InputKey(FInputKeyEventArgs::CreateSimulated(K, E, E == IE_Pressed ? 1.f : 0.f)); };
            Key(EKeys::W, IE_Pressed); if (bRun) Key(EKeys::LeftShift, IE_Pressed);
            TSharedRef<float> Since = MakeShared<float>(-1.f), T = MakeShared<float>(0.f); TSharedRef<bool> bSeen = MakeShared<bool>(false); const TWeakObjectPtr<UWorld> In(World);
            Runs = MakeUnique<FGoing>(World, [=](float Dt)
            {
                const AKerbsideWalker* Now = Me(In.Get());
                if (!Now) return false;
                *T += Dt; const FVector2D At(Now->GetActorLocation());
                // (The pictures begin half a second's way before it: beginning them takes a moment.)
                if (const double Left = bTo ? FVector2D::Distance(At, To) - Cm : Cm - FVector2D::Distance(At, From); GEngine && !*bSeen && Left < FMath::Max(40.0, Now->GetVelocity().Size2D() * .55))
                {
                    *bSeen = true; const FVector2D Way = bTo ? (To - From).GetSafeNormal() : FVector2D(Now->GetActorForwardVector()), Mid = bTo ? To - Way * 30.0 : At + Way * (Left + 90.0);
                    GEngine->Exec(In.Get(), *FString::Printf(TEXT("Kerbside.Side %.0f %.0f %.0f 90 430 70 75 62"), Mid.X, Mid.Y, FMath::RadiansToDegrees(FMath::Atan2(Way.Y, Way.X))));
                    GEngine->Exec(In.Get(), bRun ? TEXT("Kerbside.Burst jump-run 24 0 .066") : TEXT("Kerbside.Burst jump-walk 24 0 .066"));
                }
                if (*Since < 0.f && (*T > 20.f || (bTo ? FVector2D::Distance(At, To) < Cm : FVector2D::Distance(At, From) > Cm)))
                {
                    *Since = 0.f; Key(EKeys::SpaceBar, IE_Pressed);
                    UE_LOG(LogTemp, Display, TEXT("Kerbside run-up: Space at %.0f, %.0f, %.0f cm/s, %.0f cm from it"), At.X, At.Y, Now->GetVelocity().Size2D(), FVector2D::Distance(At, To));
                }
                else if (*Since >= 0.f) { if (*Since < .1f && *Since + Dt >= .1f) Key(EKeys::SpaceBar, IE_Released); *Since += Dt; }
                if (*Since < 1.5f) return true;
                Key(EKeys::W, IE_Released); if (bRun) Key(EKeys::LeftShift, IE_Released);
                return false;
            });
        }));
}
#endif
