#pragma once

#include "CoreMinimal.h"

struct FCanvasUVTri;
namespace KerbsidePen { struct FPen; }

/** An axis of a figure: what it is called, how far along it the dot stands (of the figure's most), what a press on it says. */
struct FKerbsideAxis { FString Id, Name; float Value = 0.f; bool bOn = false; };

/**
 * A figure of as many axes as it is given (the phone's ``figure`` row, server/live/phone-health.mjs): rings, axes from the
 * middle, a dot on each, the dots joined and what is inside them filled. Its names stand outside it, whole, none over another:
 * it is drawn as large as leaves room for that. All of it but the words is triangles with soft edges, in one thing to draw.
 */
namespace KerbsidePolygon
{
    /** Which way axis ``I`` of ``N`` goes: the first up, the rest round by the clock. Pure. */
    FVector2D Way(int32 I, int32 N);
    /** How far out a value is: nothing is not the very middle, where the dots would be one blot. 0 to 1. Pure. */
    float Along(float Value, float Most);

    struct FCalled { TArray<FString> Lines; FVector2D Size = FVector2D::ZeroVector; FBox2D At = FBox2D(ForceInit); };
    struct FLaid { FVector2D Mid = FVector2D::ZeroVector; float Radius = 0.f, High = 0.f; TArray<FCalled> Names; };
    constexpr float NameSize = 15.f, LineHigh = 18.f;
    /** Laid out in ``Wide`` units from 0, 0: the names cut in two lines where they are long, the figure as large as they let it be. ``Measure``: a word's width. Pure. */
    FLaid Lay(TConstArrayView<FKerbsideAxis> Axes, float Wide, TFunctionRef<float(const FString&)> Measure);
    /** The distance from a box to the figure's outermost ring (0: they meet). Pure. */
    double Apart(const FBox2D& Box, const FVector2D& Mid, double Radius, int32 N);

    /** Only what of it lies between two heights (pixels): a page scrolls under its head and its foot. Pure. */
    void Cut(TArray<FCanvasUVTri>& Tris, double Low, double High);
    /** ``Grown``: 0 to 1, the dots on their way out as the page comes in. ``From``, ``To``: the heights it is seen between, in the pen's units. ``Over``: the axis under the pointer. */
    void Draw(const KerbsidePen::FPen& P, const FVector2D& Corner, const FLaid& Laid, TConstArrayView<FKerbsideAxis> Axes, float Most, const FLinearColor& Tint, float Grown, float From, float To, int32 Over);
    /** Where a press is that axis: its name, and its dot and the end of its line. */
    TArray<FBox2D, TInlineAllocator<2>> Hits(const FLaid& Laid, int32 I, int32 N, float Value, float Most);
}
