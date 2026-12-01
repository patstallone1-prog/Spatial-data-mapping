# 91. Camera presets and rig, smooth shadows, kerbs, joints, phone (2026-12-01)

## Camera presets on a rig

The City view's camera is now three parts, each carrying the next (`docs/city/camera-rig.mjs`,
page module 32 `cameraRigStep` / `cameraRigPlace`):

1. **Preset anchor (parent).** Moves smoothly (eased, 0.45 s) to the chosen preset: how far
   back, how high, to which side, and how far round from the way you or your car face. Its turn
   follows the way you face only while you move, the faster you go the closer. Standing and
   turning on the spot does not swing the view.
2. **Free-look gimbal (child).** A drag (mouse, finger, pinch) turns it, yaw and pitch, about
   the anchor. Standing still it stays where you put it. Once you move, 0.9 s after your last
   input, it eases back to the preset's angle. The time constant is 2.8 m/s ÷ your speed: about
   2 s at a walk, 0.5 s running, 0.25 s (its floor) in a car at speed. A wheel or pinch zoom is
   kept as a share of the preset's distance until you change preset.
3. **Camera on a spring arm (grandchild).** Anything between you and the camera (a building, or
   anything the cameraman's occluders count as solid to the eye) shortens the arm at once,
   0.25 m short of it. With room again it lets out slowly (0.6 s).

**Presets.** `V` steps to the next one and `Shift+V` back. Each mode keeps its own choice.

| On foot | | At the wheel | |
|---|---|---|---|
| Over the shoulder | 2.8 m, 8°, 0.55 m right | Chase | 7 m, 11° |
| Follow (default) | 4.6 m, 17° | Chase far (default) | 13 m, 25° |
| Wide | 8.5 m, 22° | High | 22 m, 49° |
| High | 13 m, 54° | Hood | on the car, 1.32 m up, looking ahead |
| Low | 5 m, level, 0.45 m down | Bumper | on the car's nose, 0.55 m up |

**Switching when blocked.** When the arm is held under half its length for 0.35 s, the rig tries
the preset's fallbacks in order. Follow falls back to over the shoulder, then high. The rig takes
the first fallback whose arm is at least 90% clear, holds it at least 2.5 s, and goes back to
your preset once that has been clear for 1.2 s.

**Cinematic cuts.** At the wheel, after 3.5 s over 17 m/s (38 mph), the rig cuts to one of four
shots for 3.2 s:
- low beside the car;
- from the wheel arch;
- a roadside camera the car drives past;
- a crane from above and behind.

There are at least 14 s between cuts, and none while you are steering the view. A crash at over
4 m/s cues the crane shot (view.mjs `cueCamera("crash")`).

First person (`F`) is unchanged. `kerbsideCameraRig(false)` or `?rig=0` gives back the cameraman
as it was (docs/70). `kerbsideCameraRig()` reports the preset, the arm, the gimbal and switch
counts.

## Shadows that move smoothly

The sun's direction now comes from a curve (`docs/sun-path.mjs`). The astronomical equations
(`solarState`: SunCalc and a time-zone clock) run only at key times, one every 4 minutes of sky
time. Four keys are kept: the one before now and the next two. Each frame reads a Catmull-Rom
curve through them. On the game's 72-minute day the light turns at most 0.1° a frame, never a
step. Before, the equations ran four times a second and the light jumped between their answers.

The fine shadows' still map (`docs/fine-shadows.mjs`) used to be redrawn every 0.2° of sun travel.
On the game clock that is every couple of seconds, and each redraw moved every shadow's edge at
once. Now:

- **The moving map** (people, cars, you) is drawn each frame from the sun as it is now, with its
  own matrix (`fineMatM`).
- **The still map** is read as the sun is now (module 02, `kbFSW`). The point's line to the sun is
  followed across the map the old sun drew: first what shaded it then, then 1.5, 5, 12 and 26 m
  out toward the sun. The first thing standing in that line is what shades it now, and the map is
  read there. The shadow's edge slides with the sun.
- **Redraws:** the still map is redrawn only every 2° of sun travel (`sun_deg`).
- **Memory:** no new map. Two still maps and one moving map, as before.

## Sidewalk joint lines at a constant width

Before, a joint's width was measured by the pixel's longest footprint on the ground (its
depth-wise side, at a low angle). A joint running away from you therefore widened into a wedge.
Close up it was a sub-pixel line that faded.

Now each way of joint is measured by the ground a pixel covers *across that joint*
(`fwidth` of the grid's own coordinate). The result:

- the same 1.1 cm in the world close to, with an edge over a pixel or two;
- never thinner than 1.5 pixels further off;
- fading only where the squares themselves shrink under a few pixels.

## Kerbs never level with the street

`tests/kerb_reveal.test.mjs` fails if any kerb the page's builder lays has its street edge within
5 cm of the road: every way a kerb's height is chosen (measured, uniform, fallback), the laying of
its top, and its profile. It caught one: a measured kerb under 5 cm (a 0.02 m reading) was drawn
at that height when the uniform kerb is off. Module 01 now draws no kerb under 10 cm
(`KERB_RENDER_MIN_M`).

A check on the drawn page was tried and dropped: in the City the Marina's ground is drawn by the
visual tile tree, where two depths overlap while one fades in and building footprints are holes,
so rays down could not say which surface the eye sees.

## Phone: a short slide closes the app

Press the bar at the foot of the phone and slide up about 30 px: the app goes back into its icon
on the home screen, without needing to let go. On the home screen the same slide puts the phone
away. The bar is taller (40 px) to take hold of.

## Shader compiles that never finished

three.js r160's `compileAsync` polls each material's program until the driver has it. A material
disposed during that wait (a tile rebuilt, a car gone) has no program left, and the poll threw
"reading 'isReady'" from a timer. Its promise never settled, so the compile gate (module 27)
waited for good on whatever it was holding back. Module 00 replaces `compileAsync` with the same
poll, which counts a material with no program as done (`tests/compile_async_safe.test.mjs`).
