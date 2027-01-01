#include "KerbsideNpcSeat.h"

#include "Components/SkeletalMeshComponent.h"
#include "KerbsideGaitAnim.h"
#include "KerbsideMoves.h"
#include "KerbsideWorldActors.h"

FKerbsideSeatWarp::EPart FKerbsideNpcSeat::PartOf(FName Act, FName Kind, FName& OutMove)
{
    using EPart = FKerbsideSeatWarp::EPart;
    static const FName Sit(TEXT("Sit")), Down(TEXT("SitDown")), Up(TEXT("StandUp")), Rises(TEXT("WitnessRises")), Bench(TEXT("bench"));
    OutMove = Act;
    if (Act == Sit) { OutMove = Kind == Bench ? FName(TEXT("SeatBenchSits")) : FName(TEXT("SeatChairSits")); return EPart::Sits; }
    return Act == Down ? EPart::Down : Act == Up || Act == Rises ? EPart::Up : EPart::None;
}

float FKerbsideNpcSeat::Show(UKerbsideGaitAnim* Gait, const USkeletalMeshComponent* Body, FName Act, FName Kind, float HighCm)
{
    static const FName Seats(TEXT("seat")), Sitting(TEXT("sit"));
    FName Shown;
    const FKerbsideMoves* Book = HighCm > 20.f ? FKerbsideMoves::Get() : nullptr;
    const FKerbsideSeatWarp::EPart Part = PartOf(Act, Kind, Shown);
    const bool bFits = Book && Part != FKerbsideSeatWarp::EPart::None && Gait->CanWear() && Book->Find(Shown);
    Gait->Do(bFits ? Shown : Act);
    if (!Gait->Move || (Gait->Move->Group != Seats && Gait->Move->Group != Sitting)) Gait->Seat = FKerbsideSeatWarp();
    // Begun here and not in the animation's own step, so that the body's place and the pose change in the same frame: the hips stay where they are.
    if (Gait->Held && Gait->Held != Gait->Move && !Gait->bLed && Gait->Speed < 30.f && (bFits || Gait->Seat.IsOn()))
    {
        Gait->bMoveJoined = Gait->MoveShare > .02f;
        Gait->SetMove(Gait->Held, 0.f, Gait->MoveShare); Gait->MixFor = .25f;
        const float Scale = FMath::Max(.1f, static_cast<float>(Body->GetComponentScale().Z));
        Gait->Seat = bFits ? FKerbsideSeatWarp::For(*Book, *Gait->Wear, *Gait->Held, Part, HighCm / 100.f / Scale, Book->UnderOf(Body->GetSkeletalMeshAsset()), AKerbsideWalker::SoleCm(Body->GetSkeletalMeshAsset()) / 100.f) : FKerbsideSeatWarp();
        Gait->Seat.Sat = 10.f;
    }
    return Gait->Move && Gait->Move->Group == Seats ? FeetCm * Gait->MoveShare : 0.f;
}
