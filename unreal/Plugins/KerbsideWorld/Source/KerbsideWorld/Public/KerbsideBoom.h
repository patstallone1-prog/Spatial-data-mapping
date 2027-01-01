#pragma once

#include "CoreMinimal.h"
#include "GameFramework/SpringArmComponent.h"
#include "KerbsideBoom.generated.h"

/**
 * The walker's camera arm. The engine's own stops at what is solid towards it; a ceiling of this city is one sheet that is solid from above
 * alone, and a view from under it went through, into the storey above and out of the roof (1.3.0, the owner, 1 January 2027). Looked back
 * from where the camera would be as well, so a sheet stops it from either side. And the lowered ceilings of the high rooms (docs/204) are
 * drawn only: nothing meets them, and over them is a hollow up to the old ceiling. So indoors it also has a height of its own it stays under.
 */
UCLASS()
class KERBSIDEWORLD_API UKerbsideBoom : public USpringArmComponent
{
    GENERATED_BODY()
public:
    /** Its length as it was in 1.2, and how near and how far the wheel takes it; indoors never further than its own. */
    static constexpr float OwnCm = 342.f, LeastCm = 140.f, MostCm = 700.f;
    static float Within(float Arm, bool bIndoors) { return FMath::Clamp(Arm, LeastCm, bIndoors ? OwnCm : MostCm); }
    /** How far up and down the view goes from behind you: no lower than the knee, so never up along you from the ground. Through your own eyes, further. */
    static constexpr float UpMost = 16.f, DownMost = -70.f, EyesMost = 80.f;
    static float Pitched(float Pitch, bool bEyes) { return FMath::Clamp(FRotator::NormalizeAxis(Pitch), bEyes ? -EyesMost : DownMost, bEyes ? EyesMost : UpMost); }

    /** Indoors, how high over your feet the camera may be: the lowest ceiling there is hangs 2.95 m over its floor, less what the arm keeps
     *  from a wall. In a shop, whose ceilings are solid and high, and in the open: as high as it likes (TNumericLimits::Max). */
    static constexpr double RoomCm = 295.0 - 18.0;
    double Top = TNumericLimits<double>::Max();
    /** ``At`` brought along the way to ``From`` until it is under ``Top``. Pure. */
    static FVector Under(const FVector& From, const FVector& At, double Top)
    { return At.Z <= Top || At.Z <= From.Z ? At : FMath::Lerp(From, At, FMath::Clamp((Top - From.Z) / (At.Z - From.Z), 0.0, 1.0)); }

protected:
    virtual FVector BlendLocations(const FVector& Desired, const FVector& Hit, bool bHit, float Dt) override;
};
