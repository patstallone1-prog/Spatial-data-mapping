#pragma once

#include "CoreMinimal.h"
#include "CanvasItem.h"
#include "KerbsideMapPicture.h"

class AKerbsideHUD;
class AKerbsidePlay;
class APawn;
class FJsonObject;
class UCanvas;

/**
 * The map in the corner of the screen, with your health and stamina under it (docs/198-corner-map.md). Which streets, which
 * three places and which way are the city's to say (server/live/corner-map.mjs); this draws them, asks for the streets and
 * the way when their numbers have changed, and has the mouse on it: a place clicked, its upper right corner pulled.
 */
class FKerbsideCornerMap
{
public:
    explicit FKerbsideCornerMap(AKerbsidePlay& In);
    /** The snapshot's ``map``: nothing where there is no map to be seen (indoors, in court). */
    void Read(const TSharedPtr<FJsonObject>& Told);
    /** ``bMap``: false leaves the two bars alone. ``Largest``: how far it may be pulled just now (1 while the middle of the screen is wanted). */
    void DrawOn(AKerbsideHUD* Hud, UCanvas* Canvas, bool bMap, float Largest, float Health, float Stamina, float Energy, bool bSpent, bool bLow);
    /** Clicked: a place on it, or its corner taken hold of. */
    void Pressed(AKerbsideHUD* Hud, const FString& Id);
    /** What it takes up of the screen, from the lower left corner to here (pixels): words at the foot stand beside it. */
    FVector2D Reaches() const { return Reach; }
    /** The pointer is out and on it. */
    bool IsUnder(const FVector2D& Pointer) const { return bShown && Whole.IsInside(Pointer); }

    /** How large it is pulled (1 to ``Largest``) with its corner so far right of and above its lower left one, ``Standard`` its size untouched. Pure. */
    static float SizeFor(const FVector2D& Corner, const FVector2D& Standard, float Largest);
    /** The largest it may be on a screen: twice, or less where that would reach the middle of it. Pure. */
    static float LargestOn(const FVector2D& Screen, float U);
    static constexpr float Grows = 2.f, WideUnits = 300.f, HighUnits = 186.f;

private:
    AKerbsidePlay& Play;
    TArray<FKerbsideMapPin> Marks;
    /** The police after you, and none but them: where each was and is told to be, gone over in between two snapshots; and where they look for you. */
    struct FCop { FVector2D Was, Is; double Since = 0.0; bool bCar = false; FVector2D Now(double T, double Takes) const { return FMath::Lerp(Was, Is, FMath::Clamp((T - Since) / Takes, 0.0, 1.0)); } };
    TMap<FString, FCop> Cops;
    struct FSearch { FVector2D At = FVector2D::ZeroVector, To = FVector2D::ZeroVector; double R = 0.0, ToR = 0.0; float Seen = 0.f; bool bOn = false; };
    FSearch Search;
    double ToldAt = 0.0, Every = .3;
    TArray<FKerbsideMapLine> Lines;
    TArray<FVector2D> Way;
    FString Lock, LockName, Left;
    /** The numbers of what is told of and of what is held (-1: nothing yet), and the first point of the way still ahead. */
    int32 ToldN = -1, ToldR = -1, N = -1, R = -1, From = 0;
    float HalfCm = 19000.f, Half = 19000.f, Size = 1.f, SizeAsked = 0.f, Pulled = 1.f;
    double AskedAt = -10.0, ClickedAt = -10.0, AnsweredAt = -10.0;
    bool bThere = false, bShown = false, bAsking = false, bClicked = false, bPulling = false;
    FVector2D Reach = FVector2D::ZeroVector, Grip = FVector2D::ZeroVector, Foot = FVector2D::ZeroVector, Standard = FVector2D(1.0, 1.0);
    FBox2D Whole = FBox2D(ForceInit);
    /** The streets and the way as they were last laid, and what they were laid for: laid again only when that has changed. */
    struct FLaid { FVector2D Me, Mid, Half; double Scale = 0.0; float U = 0.f; int32 N = -1, R = -1, From = -1; };
    FLaid Laid;
    TUniquePtr<FCanvasTriangleItem> Streets;

    void Ask(const FString& Press);
    void Take(const TSharedPtr<FJsonObject>& Told);
    void ReadPolice(const TSharedPtr<FJsonObject>& Told, double Now);
    void DrawSearch(UCanvas* Canvas, const struct FKerbsideCornerPlace& At, const KerbsideMapPicture::FView& View);
    void DrawCops(const struct FKerbsideCornerPlace& At, const KerbsideMapPicture::FView& View, UCanvas* Canvas);
    void Pull(AKerbsideHUD* Hud, float Largest);
    void DrawMap(AKerbsideHUD* Hud, UCanvas* Canvas, const APawn* Pawn, const struct FKerbsideCornerPlace& At);
};
