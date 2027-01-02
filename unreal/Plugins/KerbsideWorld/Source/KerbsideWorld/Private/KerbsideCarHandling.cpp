#include "KerbsideCarHandling.h"

namespace
{
    constexpr float Shape = 1.45f, Stiff = 1.885f;
    //: The back ones give less up past it: a slide can be held, not only caught or lost.
    constexpr float ShapeBack = 1.3f, StiffBack = 2.635f;
    //: How much of an axle's hold is left to it with its wheels locked.
    constexpr float Locked = .8f;
    //: Its turning is so much slower to begin than its two axles' weights alone would have it (1: as they have it).
    constexpr float Heft = .92f;
    //: On the hand brake it comes round up to this much quicker than by its weights, a slow-steering truck by less: a street corner is over in a second.
    constexpr float HandHelps = .45f;
    constexpr float G = 981.f;
    float Toward(float V, float Goal, float By) { return Goal > V ? FMath::Min(Goal, V + By) : FMath::Max(Goal, V - By); }
    float Ramp(float V, float From, float To) { const float K = FMath::Clamp((V - From) / (To - From), 0.f, 1.f); return K * K * (3.f - 2.f * K); }
}

float FKerbsideCarHandling::Bite(float Slip) { return FMath::Sin(Shape * FMath::Atan(Stiff * Slip)); }

// The page's pedals (docs/city/car-control.mjs, docs/57).
float FKerbsideCarHandling::Feet(FKerbsidePedals& P, float Speed, float Forward, float Back, float Dt)
{
    const float Is = FMath::Abs(Speed);
    constexpr float Still = 25.f;
    P.Stood = Is < Still ? P.Stood + Dt : 0.f;
    // S brakes a car that goes forward. Only once it has stood a moment with S held does it back away; W brakes that again.
    // (Both at once: the brake has it.)
    const bool bBacks = Back > 0.f && Forward <= 0.f && (Speed <= -Still || (Is < Still && P.Stood > .35f));
    const bool bStops = !bBacks && (Back > 0.f || (Forward > 0.f && Speed <= -Still));
    const bool bGoes = !bStops && (bBacks || Forward > 0.f);
    P.Gas = Toward(P.Gas, bGoes ? 1.f : 0.f, (bGoes ? 1.5f : 3.2f) * Dt);
    P.Brake = Toward(P.Brake, bStops ? 1.f : 0.f, (bStops ? 1.3f : 4.5f) * Dt);
    return bGoes ? (bBacks ? -1.f : 1.f) : FMath::Sign(Speed);
}

float FKerbsideCarHandling::NextWheel(float Wheel, float Steer, float Speed, float Dt, const FKerbsideCarDrive& D)
{
    // Quick at a walking pace, a little calmer at speed; let go or turned the other way it comes back through the middle faster than it went.
    const float Out = (3.4f - .7f * Ramp(FMath::Abs(Speed), 300.f, 1800.f)) * D.Wheel, Home = 5.5f * FMath::Sqrt(D.Wheel);
    Steer = FMath::Clamp(Steer, -1.f, 1.f);
    if (Steer * Wheel < 0.f) return FMath::Abs(Wheel) <= Home * Dt ? 0.f : Wheel - FMath::Sign(Wheel) * Home * Dt;
    return Toward(Wheel, Steer, (FMath::Abs(Steer) > FMath::Abs(Wheel) ? Out : Home * .7f) * Dt);
}

float FKerbsideCarHandling::Bend(float Speed, float WheelbaseCm, const FKerbsideCarDrive& D)
{
    return FMath::Min(FMath::Tan(D.Lock) / FMath::Max(100.f, WheelbaseCm), D.GripCm / FMath::Max(1.f, Speed * Speed));
}

void FKerbsideCarHandling::Step(FKerbsideCarGoing& Is, const FKerbsideHands& Do, float WheelbaseCm, float Dt, const FKerbsideCarDrive& D)
{
    const float L = FMath::Max(100.f, WheelbaseCm), A = L * (1.f - D.Nose), B = L * D.Nose, Round = A * B * Heft;
    Is.Wheel = NextWheel(Is.Wheel, Do.Steer, Is.Speed, Dt, D);
    const bool bHand = Do.bHandbrake && !Do.bHold;
    const float Way = Feet(Is.Foot, Is.Speed, bHand || Do.bHold ? 0.f : Do.Forward, Do.bHold ? 0.f : Do.Back, Dt);
    const float Turned = FMath::Clamp(Is.Wheel + Do.Pull * FMath::Clamp(FMath::Abs(Is.Speed) / 800.f, 0.f, 1.f), -1.f, 1.f);
    const int32 Steps = FMath::Clamp(FMath::CeilToInt32(Dt / .004f), 1, 25);
    const float H = Dt / Steps;
    Is.SkidFront = Is.SkidBack = 0.f;
    for (int32 S = 0; S < Steps; ++S)
    {
        const float Fast = FMath::Abs(Is.Speed), Dir = Is.Speed < 0.f ? -1.f : 1.f;
        // Its weight on each axle, and what each can hold with that.
        const float Front = FMath::Clamp(D.Nose - Is.Ahead * (Is.Ahead < 0.f ? .5f : .8f) * D.HighCm / (G * L), .12f, .88f), Rear = 1.f - Front;
        const float CanFront = D.GripCm * Front, CanRear = D.GripCm * 1.1f * Rear;
        // Hard from a stand and less the faster it goes (its power over its speed), coming to its top softly.
        const float Most = Way < 0.f ? ReverseCm : D.TopCm;
        const float Push = Way * Is.Foot.Gas * (Way < 0.f ? 160.f : FMath::Min(D.PushCm, D.PowerCm / FMath::Max(100.f, Fast))) * FMath::Clamp((Most + 90.f - Fast) / 150.f, 0.f, 1.f);
        const float Brake = Do.bHold ? D.BrakeCm + 70.f : Is.Foot.Brake > 0.f ? 140.f + (D.BrakeCm - 140.f) * Is.Foot.Brake : 0.f;
        // Where the back of it goes, and how far round that is from where it points.
        const float SideFront = Is.Slide + A * Is.Turn, SideRear = Is.Slide - B * Is.Turn;
        const float GoesRear = FMath::Atan2(SideRear, FMath::Max(Fast, 60.f));
        // The front wheels: as far round as the bend asked for needs, with what their tires have to be turned for it; and after the back of it if that comes round.
        const float Asked = Turned * Bend(Is.Speed, L, D), Share = FMath::Clamp(Asked * Fast * Fast / D.GripCm, -1.f, 1.f);
        const float Need = FMath::Tan(FMath::Asin(Share) / Shape) / Stiff, Usual = -PeakBack * Need;
        const float Over = Fast > 250.f && Dir > 0.f ? (bHand ? CatchHand : Catch) * (GoesRear - Usual) * Ramp(Fast, 250.f, 700.f) : 0.f;
        Is.Front = FMath::Clamp(FMath::Atan(Asked * L) + PeakFront * Need + Usual + Over, -D.Lock, D.Lock);
        const float SlipFront = FMath::Atan2(SideFront, FMath::Max(Fast, 60.f)) - Is.Front * Dir;
        // What each axle pushes or brakes with, and what that leaves it for the bend.
        const float LongFront = FMath::Clamp(Push * (1.f - D.Back) - Dir * Brake * Front, -CanFront, CanFront), LongRear0 = FMath::Clamp(Push * D.Back - Dir * Brake * Rear, -CanRear, CanRear);
        const auto Left = [](float Long, float Can) { return FMath::Sqrt(FMath::Max(.06f, 1.f - FMath::Square(.88f * Long / FMath::Max(1.f, Can)))); };
        // (On the gas back wheels turn faster than the street goes by under them, and have less for the bend than the push alone would take.)
        const float Kick = Brake > 0.f ? 1.f : 1.55f - .55f * Ramp(FMath::Abs(GoesRear), .1f, .4f);
        const float HoldFront = -CanFront * Left(LongFront, CanFront) * Bite(SlipFront / PeakFront);
        float LongRear = LongRear0, HoldRear = -CanRear * Left(LongRear0 * Kick, CanRear) * FMath::Sin(ShapeBack * FMath::Atan(StiffBack * GoesRear / PeakBack));
        if (bHand)
        {
            // Locked, they are dragged the way the back of it goes, and hold it to neither side.
            const float Goes = FMath::Max(30.f, FMath::Sqrt(Is.Speed * Is.Speed + SideRear * SideRear));
            LongRear = -CanRear * Locked * Is.Speed / Goes; HoldRear = -CanRear * Locked * SideRear / Goes;
        }
        const float Cos = FMath::Cos(Is.Front), Sin = FMath::Sin(Is.Front);
        const float Drag = 12.f + .0000042f * Fast * Fast + (Is.Foot.Gas < .02f && Fast > 30.f ? 50.f : 0.f);
        const float Free = Ramp(Fast, 200.f, 560.f);
        // (Wheels that roll where they point, or stand, push it nowhere by being turned.)
        const float Ahead = LongFront * Cos - HoldFront * Sin * Free + LongRear, Aside = HoldFront * Cos + LongFront * Sin + HoldRear;
        const float Spin = (A * (HoldFront * Cos + LongFront * Sin) - B * HoldRear) / Round * (bHand ? 1.f + HandHelps * FMath::Clamp((D.Wheel - .5f) * 2.f, 0.f, 1.f) : 1.f);
        // On its tires above a jog; below it the wheels roll where they point, as far as the tires can make them.
        const float WasTurn = Is.Turn, Rolls = Is.Speed * FMath::Tan(Is.Front) / L;
        float Slide = Is.Slide + (Aside - Is.Turn * Is.Speed) * H, Turn = Is.Turn + Spin * H;
        if (Free < 1.f)
        {
            const float Hard = D.GripCm * 1.1f * H, HardTurn = D.GripCm * 1.1f / B * H;
            Turn = Turn * Free + (1.f - Free) * (bHand ? Toward(Is.Turn, Rolls, HardTurn * .5f) : Toward(Is.Turn, Rolls, HardTurn));
            Slide = Slide * Free + (1.f - Free) * Toward(Is.Slide, Turn * B, Hard);
        }
        float Speed = Is.Speed + (Ahead + WasTurn * Is.Slide * Free) * H;
        // (Brakes hold what stands: they push it neither way.)
        if (Is.Speed == 0.f && (Brake > 0.f || bHand) && FMath::Abs(Push) <= Brake + (bHand ? CanRear * Locked : 0.f)) Speed = 0.f;
        // (By itself it slows for its tires, the air and the engine: to a stand, not on past it.)
        const float Slows = Drag * H; const bool bStops = Brake > 0.f || bHand;
        Speed = FMath::Abs(Speed) <= Slows || (bStops && Speed * Is.Speed < 0.f) ? 0.f : Speed - FMath::Sign(Speed) * Slows;
        Is.Speed = FMath::Clamp(Speed, Is.Speed < -ReverseCm ? Is.Speed : -ReverseCm, FMath::Max(D.TopCm, Fast));
        Is.Slide = Slide; Is.Turn = Turn;
        const float K = FMath::Min(1.f, H / .11f);
        Is.Ahead += (FMath::Clamp(Ahead, -1.3f * D.GripCm, 1.3f * D.GripCm) * (Is.Speed == 0.f ? 0.f : 1.f) - Is.Ahead) * K;
        Is.Aside += (Is.Turn * Is.Speed - Is.Aside) * K;
        const float Loose = Ramp(Fast, 300.f, 700.f);
        Is.SkidFront = FMath::Max(Is.SkidFront, Loose * Ramp(FMath::Abs(SlipFront) / PeakFront, 1.1f, 2.6f));
        Is.SkidBack = FMath::Max(Is.SkidBack, bHand ? Ramp(Fast, 100.f, 400.f) : Loose * Ramp(FMath::Abs(GoesRear) / PeakBack, 1.15f, 2.6f));
    }
    // (At a stand, and not pushed: it stands.)
    if (Is.Speed == 0.f && FMath::Abs(Is.Slide) < 4.f && FMath::Abs(Is.Turn) < .02f) Is.Slide = Is.Turn = 0.f;
}
