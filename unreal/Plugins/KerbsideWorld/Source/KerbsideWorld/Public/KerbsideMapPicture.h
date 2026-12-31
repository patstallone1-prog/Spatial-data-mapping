#pragma once

#include "CoreMinimal.h"

struct FCanvasUVTri;
namespace KerbsidePen { struct FPen; }

/** A straight run of street, from the city's own streets (server/live/phone-maps.mjs streetLines), cm. */
struct FKerbsideMapLine { FVector2D A, B; bool bMain = false; };
/** A place on a map: where it is (cm), what it is called, what a press on it says, its picture (KerbsideIcons) and colour. */
struct FKerbsideMapPin { FVector2D At; FString Name, Id, Icon; FLinearColor Tint = FLinearColor::Gray; bool bOn = false; };

/**
 * How a map of the city is drawn: the one of the phone's Maps (KerbsidePhone.cpp) and the one in the corner of the screen
 * (KerbsideCornerMap.cpp). North is up and you are in the middle. The streets and the way are triangles with soft edges,
 * all of them one thing to draw, which whoever has the map can keep until something has moved.
 */
namespace KerbsideMapPicture
{
    /** Where on the pen the map lies (its middle and half its size, in the pen's units), what is in its middle (cm), and units a cm. */
    struct FView
    {
        FVector2D Mid, Half, Me;
        double Scale = 1.0;
        FVector2D HalfCm() const { return Half / Scale; }
        FVector2D Put(const FVector2D& Cm) const { return Mid + (Cm - Me) * Scale; }
        FBox2D Box() const { return FBox2D(Mid - Half, Mid + Half); }
    };
    /** How wide (units) and in what colours. */
    struct FLook { FLinearColor Minor, Main, Route; float MinorWide = 3.f, MainWide = 5.f, RouteWide = 6.f; };

    /** A strip from A to B (pixels), ``Half`` to each side, its long edges soft over a pixel; its ends go on by ``Half``, so that strips that meet have no notch. */
    void Strip(TArray<FCanvasUVTri>& Out, const FVector2D& A, const FVector2D& B, double Half, const FLinearColor& Colour);
    /** The streets, the small ones under the main ones. */
    void Streets(TArray<FCanvasUVTri>& Out, const KerbsidePen::FPen& P, const FView& View, TConstArrayView<FKerbsideMapLine> Lines, const FLook& Look);
    /** The way, from its point ``From`` on; ``bFromYou``: with a piece from the middle to there. */
    void Route(TArray<FCanvasUVTri>& Out, const KerbsidePen::FPen& P, const FView& View, TConstArrayView<FVector2D> Points, int32 From, bool bFromYou, const FLook& Look);
    /** They are drawn. */
    void Fill(const KerbsidePen::FPen& P, const TArray<FCanvasUVTri>& Tris);

    /** A pin as it is stuck in: where (units), and whether its place is off the map (then it is at the edge, on the side the place is). */
    struct FStuck { FVector2D At; const FKerbsideMapPin* Pin = nullptr; bool bOff = false; };
    /** A place ``Off`` from the middle held within ``Half``; true if it had to be. Pure. */
    bool Hold(FVector2D& Off, const FVector2D& Half);
    /** A circle cut off at the edges of ``Within``: its outline, point after point, or none where it is all outside. Pure. */
    TArray<FVector2D> Round(const FVector2D& Centre, double Radius, const FBox2D& Within);
    /** Pins closer than ``Gap`` moved apart, none out of ``Within``: each can be seen and clicked. The first ones stay where they are. Pure. */
    void Spread(TArray<FStuck>& Stuck, double Gap, const FBox2D& Within);
    /** A pin: its picture on a disc of its colour. */
    void Pin(const KerbsidePen::FPen& P, const FStuck& Stuck, float Size, const FLinearColor& Ring);
    /** The names, each beside its pin where there is room for it: never over another, a pin, you, or where ``Taken`` says. ``bRound``: under and over it too. */
    void Names(const KerbsidePen::FPen& P, const FView& View, TConstArrayView<FStuck> Stuck, float Size, const FLinearColor& Paper, const FLinearColor& Ink, bool bRound, TFunctionRef<bool(const FBox2D&)> Taken);
}
