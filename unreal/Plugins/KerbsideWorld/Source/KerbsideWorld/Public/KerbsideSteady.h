#pragma once

#include "CoreMinimal.h"

/**
 * A picture that stays still while you move (docs/209-driving-and-flicker.md). Three things of the engine's own flickered from a
 * moving car, and each has its bit in ``kerbside.Steady`` (0: all as the engine has it; live, for a before and after):
 *
 *  1  The clouds are worked out for one pixel in sixteen. By the engine's default the sky next to anything nearer than 5 km -- a
 *     wire, a twig, an eave -- then shows that one ray, new and grainy each frame, as a block of 4 x 4 pixels drawn (8 x 8 on the
 *     screen at half resolution). In its other way (r.VolumetricRenderTarget.Mode 2) as many rays fill in every pixel of the sky
 *     in turn, behind whatever stands before it.
 *  2  The smoothing (TSR) knows a line that is hit in one frame and missed in the next, and holds it still. But it counts that in
 *     time, not in frames: at 30 frames a second only what flickers in more than half of all frames is held at all, and hardly.
 *     Counted in frames it works at 30 as at 60.
 *  4  A wire's shadow on the street is thinner than the shadow map can hold and comes in dashes. The sun is no point: 6 m under a
 *     wire of a centimetre there is none to see. The page draws none.
 *  8  To try: the smoothing also looks for things thinner than a pixel by their depth. Costs a little, may smear leaves.
 */
struct KERBSIDEWORLD_API FKerbsideSteady
{
    static constexpr int32 Clouds = 1, Lines = 2, WireShadows = 4, Thin = 8, Usual = Clouds | Lines | WireShadows;
    static int32 Now();
    /** The engine's settings as these bits want them; what is not wanted goes back to what it was. */
    static void Apply(int32 Bits);
    static void Begin(UWorld& World);
    /** A square that came in: its wires. */
    static void Square(const class ULevel& Level);
    /** How much of its hold (0..1) the smoothing has on a line whose brightness turns round in this share of the frames, as TSR
     *  works it out (TSRShadingAnalysis.ush CountFadeIn, once it has seen it for a second). Pure. */
    static float HoldOn(float Share, float Fps, bool bInFrames);
};
