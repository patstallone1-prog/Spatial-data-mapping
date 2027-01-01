#pragma once

#include "CoreMinimal.h"
#include "Subsystems/WorldSubsystem.h"
#include "KerbsideMenu.generated.h"

class AKerbsideHUD;
class FJsonObject;
class UCanvas;

/** One thing sold there, and how many of it you have chosen. */
struct FKerbsideWare { FString Id, Name, Info, Price, Off; int32 Section = 0, N = 0, Most = 0; };
/** One thing from the shelves in your bag, not paid for. */
struct FKerbsideInBag { FString Id, Name, Price; int32 N = 0; };

/**
 * The one menu at every counter, as the web page has it (the owner, 1 January 2027; docs/city/shop-window.mjs): all that is sold
 * there with its price, one or more of each, the sum, paid once. The city says what is on it and what it comes to
 * (server/live/shop-menu.mjs); a count is changed here at once, its sum when the city has answered. The pointer is out while it is up;
 * Esc puts it away, and so does walking off.
 */
UCLASS()
class KERBSIDEWORLD_API UKerbsideMenu : public UTickableWorldSubsystem
{
    GENERATED_BODY()
public:
    static UKerbsideMenu* In(const UWorld* World);
    virtual void Tick(float DeltaTime) override;
    virtual void Deinitialize() override;
    virtual TStatId GetStatId() const override;

    /** The snapshot's ``play.menu``: {n} while one is up. */
    void Read(const TSharedPtr<FJsonObject>& Menu);
    bool IsOpen() const { return Number > 0 && !bLeft && bTold; }
    void DrawOn(AKerbsideHUD* Hud, UCanvas* Canvas);
    /** Its buttons: "+<id>", "-<id>", "back:<id>", "do:<id>", "go:<section>", "pay", "clear", "close"; nothing for its own ground. */
    void Pressed(const FString& What);
    bool KeyDown(const struct FKeyEvent& Event);
    void Scroll(float By);

    /** So many of it, one more or one less, never past what there is. Pure. */
    static int32 Count(int32 Now, int32 By, int32 Most) { return FMath::Clamp(Now + By, 0, FMath::Max(0, Most)); }
    /** Where each row of a list begins, with a heading over the first of each section, and how long it all is. Pure. */
    static TArray<float> Rows(const TArray<int32>& Sections, bool bHeads, float Row, float Head, float& OutLong);

private:
    void Take(const TSharedPtr<FJsonObject>& Told);
    void TakeSum(const TSharedPtr<FJsonObject>& Sum);
    void Ask(const FString& Act, const FString& Fields = FString());
    void Change(int32 Index, int32 By);
    void Leave();
    void Drop();
    TArray<FKerbsideWare> Wares;
    TArray<FKerbsideInBag> Bag;
    TArray<TPair<FString, FString>> More;
    TArray<FString> Sections, Lines;
    TSharedPtr<class IInputProcessor> Typist;
    FString Title, Look, Price, Tax, Total, Pay, By, Off, Said;
    int32 Number = 0, Asked = 0, On = INDEX_NONE, Chosen = 0;
    float At = 0.f, To = 0.f, Long = 0.f, Seen = 1.f;
    double SaidAt = -100.0, PaidAt = -100.0, AgainAt = -100.0;
    bool bLeft = false, bTold = false, bPaying = false, bFreed = false;
};
