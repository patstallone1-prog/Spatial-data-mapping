# 108 · Fences by property, signs that stand, recessed entries and garages, the frame cost on 12-05

2026-12-05. The owner's ask:

> focus on getting in more varied fences and catching the light with them better and the other
> researched tasks which you can do without conflicting … and see if memory bloat is back up because
> when i tried to play on my m4 mac nothing else opened got about 4fps with huge freeze ups

Another agent was working on sidewalks at the same time, so nothing here touches the walk, kerbs or
islands. The list of City plans that were written up and never built is docs/109.

## Fences

**Before.** Every yard fence of a kind was one picture in one colour: every board fence in the city
the same redwood, laid as a plane with no thickness. One block's fences all matched (the ground
build gives a block one kind, `scripts/build_ground_cover.py` FENCE_KINDS). The property fences
(module 18: the front fences from the city's parcel verdicts) drew board and wall the same way and
hedges as one flat dark green, near black out of the sun.

**Now.** `docs/fence-looks.mjs` (pure, tested) gives each fence a look of its own, seeded by where its
run starts (yard fences) or by its property (front fences), so the same fence looks the same on every
load and the next property's differs:

| Kind | How it is built | Finishes |
|---|---|---|
| board, tall board | vertical boards, horizontal slats, shadowbox, boards with a lattice top | redwood, cedar, weathered grey, dark stain, charcoal, white, sage |
| picket | close or spaced pickets | white, cream, dark green, natural |
| wall | stucco, brick, concrete block | cream, grey, sand, terracotta |
| hedge | leaf clumps | privet, boxwood, pittosporum, yellowed |
| chain link | chain link | galvanised, black vinyl, green vinyl |

Heights vary by up to ±7.5 % as built fences do. Each pattern is one material: a neutral picture,
light where a board stands proud and dark in its gaps, a normal map from the same heights, and the
finish as a vertex colour. A block of ten finishes is still one draw per pattern. Pickets and
lattice are open (alpha test), so the yard shows through. Chain link takes its finish the same way
(`chainlinkMaterial(true)`).

On the sf-corridor build: 16,908 fence runs, laid as vertical boards 4,048, chain link 3,724,
horizontal 2,151, lattice top 1,722, shadowbox 1,416, picket 1,411, spaced picket 974, stucco 825,
brick 320, block 317 (`kerbsideFenceLooks()`).

**Catching the light.** The relief gives the sun edges to light: boards, gaps, rails, mortar, and
leaf clumps on hedges. Separately, the light patch (module 02) read the coarse light map and the fine
shadow map along the surface's *normal-mapped* normal. Every board edge and leaf moved the point
being read, so shadows on relief surfaces speckled and stepped. They are now read along the face's
own normal (`nonPerturbedNormal`); the normal map still shades the light itself. A thin vertical
fence has no area seen from above, so it is not in the coarse map at all. A fence beside a
building or a tree still takes that map's 0.7 m texels, and near you the fine shadow decides.

## Signs

From the sign inventory (`ground.signs`, module 20):

- **Signs that are not standing.** Records the sign shop lists as obsolete or provisional, and the
  temporary tow-away plates (TANSAT, put up for a move or a shoot and taken down after) are not
  drawn. These were the "signs I have never seen" (11 in the City build). Islands read the same
  filter (`signRecordStands`, module 15).
- **Posts at corners.** Plates within 3 m (was 1.2 m) share one post where the ground between them
  is one stretch of pavement (no carriageway, building or junction box between). Stop signs take
  their post first. This turned 327 posts that had 2+ others within 6 m into 70, and 1,838 posts
  into 1,455 (the inventory's own numbers). In the City build: 381 posts, 27 still with two
  others within 6 m (`kerbsideSigns().crowded`).
- **Legends.** The inventory's shorthand read out: arrows `(RA)`, `(LA)`, `(VA)`, `(45 LA-DN)` and
  runs such as `(RA-RA-VA)` as arrows; TANS, PASSGRS, SEAT CAP and RPTD spelled out; the shop's
  notes (colours, ETC, ¿) left off. An OBJECT MARKER is the yellow-and-black striped plate, not
  its name on a yellow plate. Tsunami routes and the blue "P" are white on blue. Speed bumps are
  warnings.

## Houses: garages and doors

- **Garage doors set in their walls.** A garage door stands `GARAGE.recess_m` (0.25 m) back in its
  opening (module 13 `GARAGE_STANDOFF_M`). The near shell's reveal runs back to it (module 25), the
  opening's sides catch the light, and `kerbsideGarageFit` measures the door from that recess.
- **Doors in an entry.** 114 doors in the Marina run stood in a new recess. Before, a street-level door with no stair stood flush in the wall's face.
  Now:
  - A door with no photograph and no stair stands in a recess 0.9 m deep and a foot wider than the
    door each side, where the footprint has room (`planAlcove`). It has a landing floor chosen by
    the house (terrazzo, hexagon tile, red quarry tile or concrete), a mat, and a lamp in the soffit.
  - A photographed door the photograph saw as flush gets a 0.2 m reveal in the wall's thickness,
    with no landing (`kerbsideEntryRecesses()`).
- **Doors with no leaf.** A photographed entry had been left with no door, its leaf meant to be in
  the facade photograph. Those photographs are not hung (`FACADE_PHOTOS` false), so those doors
  now get a made leaf like any other.

## Memory and frame cost (the M4 at 4 fps)

**Not the last two rounds.** The build before #284/#285 (83a50010d) measures the same as main:
13.3 against 13.4 fps headless, p95 133–150 ms, heap 2.3–2.7 GB through a 25 s run. The relief and
the people's engine did not cause it (the engine's step is 0.01–0.02 ms a frame).

**Memory is up a little, not bloated.** The heap with its garbage is 2.3–2.7 GB on a walk, against
1.6 GiB mean and 2.0 GiB max in docs/52 (11-17): about a quarter more, with the city's people,
shops, interiors and scanned walls added since. It is well short of the engine's 3.85 GiB limit.

**The draws had doubled.** docs/93 (12-01) measured about 1,600 draw calls. On 12-05 a walk view
drew 3,404 meshes in the frustum, and 952 of them were the far window decals (`house_window`).
Those decals are one instanced mesh per 250 m cell *for each window design*. Since the Opus and
photographed openings gave houses their own trim colours, each colour had become a draw of its own
in every cell (the glass colour was in that key too, though it never changed the picture). Now:

- the frame is drawn white and tinted per window (instance colour, frame only: the glass keeps its
  grey), so a design is its bars and shape alone;
- the bars are snapped to sixteenths of the window (`homeDesignKey`, module 10): each window's
  bars had come at its own fractions, so nearly every window was a design of its own;
- the glass colour is out of the key;
- the cells are 500 m.

On the same walk, the far window decals went from 952 draws in view to fewer than 52 (no longer
among the 14 largest). The frame's draw calls at the end of the walk went from 2,396 to 1,639.
Fences, entries and garages added a few draws. Where a walk ends among shops, the interiors seen
through the glass take over: rooms 497, a clothing shop's fringe model 329, doors 202. Each stock
model is still a draw of its own per mesh (next below).

The rest of the frame (CPU profile, 39 s walk):

- three.js's draw: 52 % (draw-call bound);
- the city tick: 14 %, mostly first plans for people coming into range (`fleet.mjs`
  `scanMore` → `planOf` → `visitorPlan`, already sliced by time);
- the fine shadow map's moving-things pass: 7 %;
- tile ground builds while walking: 5 %;
- GLB pictures decoded on the main thread (`createObjectURL`): 1.4 %.

Long frames of 300–1,150 ms come from tile builds and arrivals; docs/93's "what is left" still
stands.

**Still to do.** Shop stock GLBs (`Mesh_Fringe_`, `Mesh_Lozenge_`, `Object_`) are a draw per mesh
per shop: instancing them by model would remove most of 400–500 draws next to shops. Shop fronts
are one mesh per material per shop (303 draws in one view): one merge across shops would remove
most of them. The rooms behind the glass (290 draws) are the real
rooms the owner asked for. Merged far blocks and impostors (docs/94 B4) are the larger step.

Headless numbers here are not the M4's. The probe ran beside another agent's headless Chrome, so
the frame rates are low for both builds alike; the draw counts and profile shares are what compare.
