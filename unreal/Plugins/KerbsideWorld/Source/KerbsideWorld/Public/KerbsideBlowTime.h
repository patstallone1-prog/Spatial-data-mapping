#pragma once

/**
 * When each part of a blow is, in seconds from the key (docs/199-fight.md). Nothing of the engine's in here: tests/test_blow_time.py
 * compiles it as it stands and tries it on every blow of the library.
 *
 * The steps up to the other and the wind-up are one movement, not one after the other; the keys are yours again as soon as it has
 * landed, while the arm is still on its way back (the legs walk under it); the other begins when the captured answer does, which is
 * before it lands for a block and as it lands for a hit.
 */
struct FKerbsideBlowTime
{
    float Begins = 0.f, Lands = 0.f, There = 0.f, Free = 0.f, OtherBegins = 0.f, OtherIn = 0.f, Rate = 1.f;
    bool bKick = false;

    /** The wind-up is played quicker where it is longer than this, and no more than so much quicker. */
    static constexpr float WindupS = .30f, RateMost = 1.5f;
    /** How long before it lands the feet are there; how long after it the keys are still the blow's: a kick's foot has to come down first. */
    static constexpr float StoodS = .06f, FreeS = .08f, KickFreeS = .17f;
    /** Steps shorter than this are in the captured legs; longer ones are walked under the wind-up (cm). */
    static constexpr float WalkedCm = 22.f;

    static constexpr float Most(float A, float B) { return A > B ? A : B; }
    static constexpr float Least(float A, float B) { return A < B ? A : B; }
    static constexpr float RateFor(float HitAt) { return Least(RateMost, Most(1.f, HitAt / WindupS)); }

    /** ``HitAt``: when it lands in the captured move; ``PairAt``: when the other's part begins in it; ``StepS``: the steps up to them. */
    static constexpr FKerbsideBlowTime Of(float HitAt, float PairAt, float StepS, bool bKick)
    {
        FKerbsideBlowTime T; T.bKick = bKick; T.Rate = RateFor(HitAt); T.There = StepS;
        const float Windup = HitAt / T.Rate;
        // (A kick stands on the other leg: the steps first, but for the last of them.)
        T.Lands = bKick ? Most(.02f, StepS - .1f) + Windup : Most(Windup + .02f, StepS + StoodS);
        T.Begins = T.Lands - Windup;
        T.There = Least(T.There, T.Lands - StoodS);
        T.Free = T.Lands + (bKick ? KickFreeS : FreeS);
        // The two meet at the moment it lands, at whatever rate this one came.
        T.OtherBegins = T.Lands - (HitAt - Most(0.f, PairAt)); T.OtherIn = Most(0.f, -PairAt);
        if (T.OtherBegins < 0.f) { T.OtherIn -= T.OtherBegins; T.OtherBegins = 0.f; }
        return T;
    }

    /** At the air, where nobody has to be got to: a fist is thrown over whatever the legs do, and takes no keys at all. */
    static constexpr FKerbsideBlowTime Air(float HitAt, bool bKick)
    {
        FKerbsideBlowTime T = Of(HitAt, 0.f, 0.f, bKick);
        if (!bKick) T.Free = 0.f;
        return T;
    }

    /** How far into a move ``Since`` seconds after it was begun ``In`` seconds in: at ``Rate`` up to ``To``, as captured after it. */
    static constexpr float At(float In, float Since, float Rate, float To)
    {
        if (Rate == 1.f || In >= To) return In + Since;
        const float Quick = (To - In) / Rate;
        return Since < Quick ? In + Since * Rate : To + Since - Quick;
    }
    /** How long it is from there to its end. */
    static constexpr float Long(float In, float Seconds, float Rate, float To) { return Rate == 1.f || In >= To ? Seconds - In : (To - In) / Rate + Seconds - To; }

    /** How long after it landed whoever was struck may do something else (hit back, run, walk on). */
    enum class EEnd { Hit, Hard, Behind, Block, Dodge };
    static constexpr float OverIt(EEnd End, bool bYou)
    {
        return End == EEnd::Block ? .12f : End == EEnd::Dodge ? .22f : End == EEnd::Hit ? (bYou ? .0f : .38f) : End == EEnd::Behind ? (bYou ? .0f : .5f) : (bYou ? .4f : .65f);
    }
    /** What takes only your arms and head, and leaves you the legs. */
    static constexpr bool LeavesLegs(EEnd End) { return End == EEnd::Hit || End == EEnd::Block || End == EEnd::Behind; }
};
