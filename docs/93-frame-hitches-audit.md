# 93 — Frame hitches and the audit (2026-12-01)

Asked: the game kept stopping for a fifth of a second, again and again; it is to run at 30 frames
a second at the least and 40 by preference, with no one frame overloaded. Clean the codebase up
(redundant code, old branches), report what else turned up, fix small bugs on the way. The plans
asked for at the same time (realism, all of urban San Francisco, staff at work, NPC minds) are in
docs/94.

## How it was measured

Headless Chrome through `tools/dev/kb_page.mjs` (city mode, the Marina), on this Mac, driving the
walker with the keyboard. Two routes:

- **the walk**: 56 s of walking, running and turning in streets already built;
- **the sprint**: 107–118 s of running into streets not yet built (two turns), then 20 s standing.
  The worst case: tiles, rooms, trees and people all coming in at once.

Every frame was timed (requestAnimationFrame), long frames were read as Long Animation Frames,
and a CPU profile was taken over the run and laid against the frames
(each long frame's own functions). The machine was busy through most of it (load average 4–8:
Apple's neural-engine compiler, a software update), so two runs of the same code differ by up to a
quarter; the causes below were each confirmed in the profile, not only by the frame rate.

## Numbers

The walk (profiler on):

| | before | after the first fixes |
|---|---|---|
| frames a second | 26.4 | 40.9 |
| median frame | 33 ms | 17 ms |
| 99th percentile | 133 ms | 83 ms |
| frames over 100 ms | 23 | 7 |
| frames over 250 ms | 6 | 3 |

Standing after the walk (89 s in all, 50 of them standing): 52.6 frames a second, median and 90th
percentile both 17 ms.

The sprint:

| | before (profiler on) | after (profiler on) | after (profiler off) |
|---|---|---|---|
| frames a second | 20.2 | 26.1 | 28.1 |
| median / 90th | 33 / 67 ms | 33 / 50 ms | 33 / 50 ms |
| 99th percentile | 183 ms | 117 ms | 100 ms |
| frames over 100 ms | 66 | 36 | 29 |
| frames over 150 ms | 36 | 12 | 14 |
| frames over 250 ms | 19 | 3 | 2 |
| longest frame | 4,000 ms | 900 ms | 300 ms |

What the sprint's frames went on (share of the run, profiler on): shader programs linked while
drawing 6.6 % → 0.5 %; the light map's picture 7.6 % → 3.7 %; the crowd's scan 10.2 % → 8–10 %
(it now does more of the district in the same time); far lawns 1.8 % → 1.5 %.

## What made the hitches, and what was done

**Shaders built in the frame that first drew them.** A furnished room coming in (its lamps,
glass, cushions, pictures) was drawn at once, and each new material's program was compiled and
linked in that frame — 10–300 ms each, and again for the light map's picture. The rooms now go
through the compile gate (module 25: `interiorGroup.userData.compileGate`), as house shells and
the living city already did.

**The compile gate's own draw.** With rooms in it, the gate's one-pixel draw became the cost:
every texture of a room went up in one frame (2K and 4K pictures), and every draw walked the whole
scene twice (every object's world matrix worked out again, every light looked for). Now
(module 27): a job's pictures go up 12 MB a frame before it is drawn (`compileGateUpload`); the gate
draws at most four times a second; only the new objects' matrices are worked out; the lights are
looked for every 2 s.

**Plain light turned off for the whole city.** The plain-light patch (module 02) gives walls
Lambert's terms inside the standard program. three.js's AO chunk, in a scene with an environment
map, darkens the mirrored sky by `material.roughness` — a field Lambert's material does not have —
so a furnished room's sofa or rug with an AO map was refused by the driver. The page's own safety
net then turned plain light off everywhere, for good, and every frame cost about a quarter more.
This is on the live site too: it happens whenever such a room is drawn. The patch now drops that
one line (a matt surface has no mirrored sky to darken); test in `tests/shader_programs.test.mjs`.

**The crowd's scan.** The district scan ran a 10 ms slice in frame after frame while running. Its
looks are cheaper now — the kerb at a point kept under the street and the distance along it
(`kerbNear`), the parked cars' 12 m squares keyed by a number not a string (`takenCell`), a trip's
delay key written once and not looked up for a trip not begun — and the slice is 6 ms. It also
stops for the frame straight after a first plan (four of them ran a slice to 120–850 ms), and the
nearest corner (`Streets.nearest`), a gate's facts and its weights are kept.

**Far ground.** A park's big triangle by the water was cut into pieces and laid on the ground in
one go, 20–40 ms past its 6 ms budget: the cut now stops between any two pieces and goes on the
next frame (`dryLawnPieces` with a stack). The far lawns' and roads' normals are worked out in one
pass over the arrays (`tileNormals`), the same numbers as three.js's routine, several times
faster. The far buildings' roofs had been wound by their ring's direction, so half of them faced
down and were culled: they now face up whichever way the ring runs.

**Smaller ones.** The profile card's face is read from the GPU without waiting on it (a fence, not
`readPixels`: 160–300 ms every 45 s), and is drawn alone (its own layer) so it no longer compiles
whatever stood behind your head. At night, lamp positions for at most one new car a frame. The
siren's sound is made at a quiet moment after the first key. The periodic shader check skips a
program the driver is still compiling instead of waiting for it. A restaurant's tables of one size
share their laid places (90–145 ms of one frame before).

## What is left

- **The draw itself.** 15–22 ms a frame for about 1,600 draw calls and 17 M triangles, plus about
  11 ms of city work. That is a 30 fps floor while new streets come in, not 40. A steady 40 needs
  fewer draws far off (merged far blocks and impostors), which is part B of docs/94.
- **Rooms built in one go.** `mountGeneratedInterior` lays a house's rooms in one call (up to
  ~200 ms for a big one). It wants slicing like the tiles; it is in `docs/inferred-interiors/renderer.mjs`,
  which the physics branch is changing now, so it was left to that work.
- **GLB pictures.** GLTFLoader turns each embedded picture into a Blob and an object URL on the
  page's thread (30–70 ms for a big one).
- **Garbage collection.** A few pauses of 100–250 ms a run; the steady garbage is from the city tick.
- An occasional program still linked in the light map's picture (something drawn there before it
  was gated).

## Clean-up

- Worktrees of merged work removed (about 22 GB back; the disk had 231 MB free).
- Branches: local 55 → 11, on GitHub 44 → 6. Every deleted branch's tip is kept as an
  `archive/*` tag (142, checked against GitHub).
- The WebKit desktop shell (`desktop-webkit/`, measured at 4.7 fps on 11-19 and not used) and its
  test removed.
- `kerbside-grant-1m-credits.sql` moved to `supabase/kerbside_grant_1m_credits.sql` with the other
  SQL.
- `docs/README.md`: the write-ups indexed by subject (numbers used twice are listed there).
- The cloud workflow's GPU image had failed since 11-29: its layer cache filled the repository's
  10 GB of Actions cache and the older layers were evicted under the index. It now keeps only the
  final image's layers, and a cache that cannot be written no longer fails the build.

## Found, not fixed

- The cloud watchdog cannot resolve `rest.runpod.io` (DNS) from where it runs.
- `docs/city/repair.mjs` is not imported anywhere.
- Stair `osm-120317204`: a fault in its interior data, not the renderer.
- Thirteen exports nothing imports (`PHONE_KEY`, `copyMask`, `LANE_W`, `STRUCK_MOVES`,
  `VARIANTS_DIR`, `forage`, `vandalismYield`, `chairFront`, `DEFAULT_OPTICS`, `CAR_GLASS`,
  `NATURE_BUILDING_KINDS`, `crownSway`, `crownEnvelope`): small, left in place.

Tests: `tests/frame_hitches_1201.test.mjs`, and additions to `tests/shader_programs.test.mjs`,
`tests/test_water_ground_streets_trees.py` and `tests/test_frame_freezes_1127.py`.
