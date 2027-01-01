// For the picture tour (AKerbsideWalker::TakeTour): a seat walked up to and sat on, something put in its way, a jump over what lies
// ahead, and where every joint of your own body is meanwhile. Pictures and measuring only: none of it is in a shipped build.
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
            All.Sort([&Here](const AActor& A, const AActor& B) { return FVector::DistSquared2D(A.GetActorLocation(), Here) < FVector::DistSquared2D(B.GetActorLocation(), Here); });
            FCollisionQueryParams Params(SCENE_QUERY_STAT(KerbsideNearBench), false, Who);
            int32 Skip = static_cast<int32>(Told(Args, 0, 0.f));
            for (const AActor* A : All)
            {
                const UStaticMeshComponent* Body = A->FindComponentByClass<UStaticMeshComponent>();
                if (!Body || !Body->GetStaticMesh() || FVector::Dist2D(A->GetActorLocation(), Here) > 30000.0) continue;
                const FBox Box = Body->GetStaticMesh()->GetBoundingBox(); const FTransform T = Body->GetComponentTransform(); const FVector Size = Box.GetSize() * T.GetScale3D().GetAbs(), Mid = T.TransformPosition(Box.GetCenter());
                const FVector Short = T.GetUnitAxis(Size.X < Size.Y ? EAxis::X : EAxis::Y);
                for (const double Side : { 1.0, -1.0 })
                {
                    const FVector2D Out = FVector2D(Short).GetSafeNormal() * Side, At = FVector2D(Mid) + Out * (FMath::Min(Size.X, Size.Y) * .5 + 62.0); float Floor = 0.f;
                    if (!AKerbsideLiveCity::FindGround(World, FVector(At, Mid.Z + 60.0), 300.f, Floor) || World->OverlapBlockingTestByChannel(FVector(At, Floor + 98.0), FQuat::Identity, ECC_Pawn, FCollisionShape::MakeCapsule(26.f, 86.f), Params)) continue;
                    // (Its seat is nearer than its back.)
                    FHitResult Low, High; const FVector2D Over = FVector2D(Mid) + Out * 10.0, Behind = FVector2D(Mid) - Out * (FMath::Min(Size.X, Size.Y) * .5 - 5.0);
                    const bool bLow = World->LineTraceSingleByChannel(Low, FVector(Over, Floor + 150.0), FVector(Over, Floor + 20.0), ECC_Visibility, Params), bHigh = World->LineTraceSingleByChannel(High, FVector(Behind, Floor + 150.0), FVector(Behind, Floor + 20.0), ECC_Visibility, Params);
                    if (!bLow || (Side > 0.0 && bHigh && High.ImpactPoint.Z < Low.ImpactPoint.Z - 5.0)) continue;
                    if (Skip-- > 0) break;
                    const float Yaw = static_cast<float>(FMath::RadiansToDegrees(FMath::Atan2(-Out.Y, -Out.X)));
                    UE_LOG(LogTemp, Display, TEXT("Kerbside near bench: %s, %.0f m off, its seat %.0f high, its back %.0f"), *A->GetName(), FVector::Dist2D(Mid, Here) / 100.0, Low.ImpactPoint.Z - Floor, bHigh ? High.ImpactPoint.Z - Floor : 0.0);
                    Who->StandIn(FVector(At, Floor + 2.0), Yaw);
                    if (AController* C = Who->GetController()) C->SetControlRotation(FRotator(-36.f, Yaw, 0.f));
                    return;
                }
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
            else if (!Choices->UseAimed()) UE_LOG(LogTemp, Warning, TEXT("Kerbside sit: no seat here, and none is looked at"));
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
                    *Text += TEXT("\n");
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
            TSharedRef<float> Since = MakeShared<float>(-1.f), T = MakeShared<float>(0.f); const TWeakObjectPtr<UWorld> In(World);
            Runs = MakeUnique<FGoing>(World, [=](float Dt)
            {
                const AKerbsideWalker* Now = Me(In.Get());
                if (!Now) return false;
                *T += Dt; const FVector2D At(Now->GetActorLocation());
                if (*Since < 0.f && (*T > 20.f || (bTo ? FVector2D::Distance(At, To) < Cm : FVector2D::Distance(At, From) > Cm)))
                {
                    *Since = 0.f; Key(EKeys::SpaceBar, IE_Pressed);
                    if (GEngine) { GEngine->Exec(In.Get(), TEXT("Kerbside.Still 90 430 0 60")); GEngine->Exec(In.Get(), bRun ? TEXT("Kerbside.Burst jump-run 22 0 .06") : TEXT("Kerbside.Burst jump-walk 22 0 .06")); }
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
