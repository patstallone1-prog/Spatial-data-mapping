# 100. Plan: hit volumes, systems grown too complicated, why houses flicker, and house detail (2026-12-04)

> **Status, 2026-12-23:** MOSTLY BUILT (docs/101). Open: hit volumes for cars and objects, and the clean-up of section 3.

This note is a plan only. No code was changed for it. It covers the owner's four questions from 12-04:

1. Hit volumes.
   - Simple objects get one or two.
   - Cars get one for each part that can be damaged on its own.
   - People get one for each body part.

   It also covers how each volume gives its own outcome, and how only the nearby, relevant ones are
   kept active.
2. Whether to build this on the current architecture or change course.
3. Which other systems have grown into patches on patches, as the old 12-part kerb-island drawing
   had.
4. Why houses, inside and out, show different lines and pixels from frame to frame. It also covers
   how to add detail to houses without making them less accurate.

All figures below were measured on main at 9e48c580f (after PR #279).

---

## 1. Hit volumes

### 1.1 What there is now

| Who is hit | The shape tested now | Where on them it lands | Code |
|---|---|---|---|
| A person | **An upright circle**, 0.2 m radius, round their feet. The fist is tested by distance across the ground only: its height is never compared. | Chosen by **the height the blow was aimed at**, plus a seeded scatter of 0.12 m. A blow aimed at the chest lands on the "arm" 18% of the time, wherever the fist really went. | `view.mjs` `BODY_R`, `FIST_TOUCH`, `fistTo`, `punchLands`; `hit-reaction.mjs` `hitZone` |
| A car | **One box**, with the side glass set in by 0.07 m above the waist line. | **4 zones** (front, rear, left, right), and a pane only on the sides. The damage record holds 4 zones, 4 panes and 4 scrapes. | `car-strike.mjs` `carGap`, `carPart`; `crash.mjs` `impactZone`, `newDamage` |
| A thing in the street | **A point**, its middle. | Its archetype as a whole. | `view.mjs` `strikeTarget`, `nearestHittable` |
| The walker walking into things | **Wall segments**: footprints, doors, gates, hedges, station walls, deck edges. Fallen wood is handled on its own. | Not applicable. | module 23 `moveWalker`, `wallSegmentsNear` |
| Loose things shoved | **Rapier** prisms within 30 m: at most 2,000 fixed and 100 moving. | Not applicable. | `physics-ring.mjs` |

The body is divided **four different ways**:

| Source | How it divides the body |
|---|---|
| `hit-reaction.mjs` `BODY_ZONES` | head, chest, belly, arm, leg |
| Catalogue `mechanics.person.segments` | head, trunk, arm, thigh, shank |
| `crash.mjs` `LIMBS` | 12 limb angles |
| `STRUCK_CLIPS` | its own split |

None of them is tied to a bone.

The laws that decide **what a contact does** are sound, pure and tested, and are kept as they are:
- `mechanics.mjs` `strike`: the substance layers, force and restitution;
- `bodies.mjs` `meet`, `walkInto`, `drop`;
- `hit-reaction.mjs`: the push as an inverted pendulum, the capture point, instinct;
- `crash.mjs`: crumple and glass.

What is missing is **the geometry of the contact**. The laws are handed a zone that was guessed,
not one that was met.

One fact makes per-part volumes cheap for the crowd. The crowd is skinned on the graphics card
from bones baked into a float texture (`npc-figures.mjs` `bake`), and the same `Float32Array` is
still on the CPU. Any person's bone at their clip time can be read there without a GPU read-back.

### 1.2 The volumes

There will be one pure module, `docs/city/hit-volumes.mjs`, with no three.js, no clock and no
randomness, like `bodies.mjs`. It has three shapes:
- **sphere**: a head, a wheel seen end-on;
- **capsule**: a limb, a post, a tree trunk;
- **oriented box**: a car panel, a bin, a bench.

It has three tests:
- **segment against shape**: the fist or tool tip from last frame to this one, so a fast fist on a
  slow frame cannot pass through;
- **ray**: thrown things;
- **shape against shape**: bodies bumping, a car's front into a person.

Every volume is a record:

```
{ owner, part, shape, frame: bone | object | car, layers | form, slot }
```

- `layers | form` says what it is made of: the catalogue substances or form.
- `slot` says where its damage is kept.

**Simple objects: 1 or 2 volumes.** A new optional `hit` field on each catalogue archetype holds
them. Where an archetype has none, one box is made from the mesh's bounds when it loads. Some
things have a second part that behaves differently:

| Object | Volume 1 | Volume 2 |
|---|---|---|
| Bus shelter | glass panel | frame |
| Parking meter | head | post |
| Bench | seat | back |
| Tree | trunk (capsule) | crown (sphere; only thrown things stop in it) |
| Street light | pole (capsule) | lamp head |
| Bin | body | lid |

**Cars: 1 volume per part that can be damaged on its own, 27 in all.** The template is built from
figures already in the catalogue's vehicle class: `bumper_m`, `bonnet_edge_m`, `bonnet_m`,
`glass_from_m`, `screen_deg`, `wheelbase_share`, and the dimensions. A model whose GLB has named
parts overrides it, now that the car models are rebuilt per part (docs/97).

| Group | Parts |
|---|---|
| Ends | front bumper, rear bumper |
| Top | bonnet, boot lid, roof |
| Glass | windscreen (laminated: cracks and holds), rear window, 4 side windows (tempered: goes to dice) |
| Sides | 4 doors, 2 front wings, 2 rear quarters |
| Running gear | 4 wheels/tyres |
| Lights | 2 headlamps, 2 tail lamps |
| Mirrors | 2 mirrors |

The damage record grows a per-part map. The old `front`, `rear`, `left` and `right` are kept as the
greatest damage among their parts, so `crumple`, `damagePace` and the city's saved records go on
working unchanged.

**People: 17 volumes, one per body part, each tied to a bone.** The walker and the crowd use the
same template.

| Volume | Shape |
|---|---|
| Head | sphere |
| Neck, chest, belly, pelvis | capsules |
| Upper arm, forearm, hand (left and right) | capsules |
| Thigh, shin, foot (left and right) | capsules |

Each part's radius comes from the person's own build:
- the height;
- the fat and muscle morphs (`crowdLook`);
- clothing thickness from `wardrobe` cloth.

`BODY_ZONES` grows to these 17 parts, with layers and a fracture force for each:
- a hand's metacarpals break at about 1.5–2 kN; this is also what hurts the striker on a skull;
- a nose at about 1.8 kN;
- a knee and a shin at about 4–5 kN.

The catalogue's `person.segments` becomes the mass share of those same parts. That makes **one**
partition of the body.

### 1.3 Different outcomes per volume

A hit test returns one record:

```
{ owner, part, point, normal, speed, tool }
```

From there, every outcome comes from the laws that already exist. Only their input becomes the
real part.

**A person.** `blowOn(..., zone = part)`: the pendulum lever is the real height of the point,
not the height aimed at. What each part does:

| Part hit | What happens |
|---|---|
| Head | can stun (`head_stun_j`), and the head turns away from the blow. The striker's hand can break on the skull. |
| Jaw, from the side | turns the head and may knock them down at a lower energy. |
| Chest | pushes the whole body. |
| Belly | winds them: a doubled-over take, little push. |
| Forearm in guard | the blow is blocked: a fraction of the energy, and a guard take. |
| Hand | a parry. |
| Thigh or shin | a dead leg or a buckle, and a stumble toward that side. |
| Foot | stamped on: a limp. |

The reaction take is chosen by **part × side × energy**. The Kimodo hit takes already have head
left and right, chest, belly and knockback, and the onset-baked starts from #279 still apply. The
fist that meets an arm raised in guard is the case that `hitZone`'s 18% roll fakes now.

**A car.** `carBlow` is run with that part's form:

| Part | What a blow does |
|---|---|
| Side or rear glass | goes to dice at about 30 J from a fist |
| Windscreen | a star crack that holds |
| Door, wing, bonnet, roof (0.8 mm steel) | a dent once the energy passes the panel's yield; a kick can dent a door, a fist cannot |
| Lamps (polycarbonate lens) | crack, and the lamp goes out |
| Mirror | snaps off at its pivot |
| Tyre | only a blade punctures it |
| Bumper | plastic scuffs and pops a clip |

Each part has its own drawn state:
- a pane that is gone;
- a dent shape on the panel;
- a lamp's light off;
- a mirror hidden.

This is added to the per-car `crumple` and `glassOf` that exist now. Crashes write to the parts
too: the parts in the crushed depth are damaged by `impactOn`.

**A simple object.** `bodies.meet` / `walkInto` with that volume's form. A bus shelter's glass
panel breaks; its frame holds. A trunk stops a car; a crown stops a thrown can.

### 1.4 Only the nearby, relevant volumes are active

There are three tiers:

**Tier 0: one coarse shape per thing, always kept.**
- People are a capsule, cars a box, objects their box.
- They live in **one shared spatial hash**: integer cells of 4 m, updated only when a thing
  crosses a cell.
- It serves the broad phase and everything far off: crash prediction, thrown things, sight.

**Tier 1: armed.** A thing's detailed volumes exist only while its coarse shape overlaps an
*interest*:

| Interest | Region |
|---|---|
| The walker's reach | 2.5 m round the walker |
| The swept path of a blow, a throw or a held tool | while it is under way |
| A fight or arrest | everyone in it |
| A moving car | anything within 6 m ahead of it (crash look-ahead) |

Volumes are posed **when asked**, not every frame. The first query in a frame poses that thing's
parts, and the poses are cached against the frame number. Crowd bones are read from the CPU copy
of the bake at that person's clip time. Nothing is read back from the GPU.

**Tier 2: asleep.** Nothing past tier 0.

**Budgets.** At most 8 people, 6 cars and 32 objects are armed; past that, the least recently
used is dropped. The target cost is under 0.3 ms a frame. It is checked with the headless bench
(`viewer-perf-measuring`).

Rapier is **not** used for hit tests. It stays the mover for shoved things. A struck loose thing
is handed to the ring, as now.

### 1.5 Order of work (next session)

1. **`hit-volumes.mjs`** (pure) with `tests/hit_volumes.test.mjs`: the shapes, the tests, and the
   three templates.
2. **The shared spatial hash** (`docs/city/space-hash.mjs`), used first by the hits. Later the ad-hoc
   grids can move onto it (§3).
3. **People.**
   - `punchLands`, `strikePerson` and the counter use the swept fist segment against armed
     capsules.
   - `hitZone`'s aimed height and scatter are retired.
   - The reaction take is chosen by part.
4. **Cars.**
   - The 27-part template and the per-part damage map, kept compatible.
   - Per-part drawn state.
   - `carGap` is replaced.
5. **Objects.** The catalogue `hit` field. `strikeTarget` uses boxes.
6. **Thrown things, car against person, and walker bumps** go through the same tests.
7. **A debug overlay** (`kerbsideHits()`: armed volumes as wireframe, and the last hits) and a
   headless probe.

---

## 2. Build on what there is, or start again?

**Recommendation: keep the architecture. Add one hit-volume layer and refactor around it. Do not
rewrite.**

The reasons:
- **The laws are the valuable part, and they are right.** They are pure, tested and sourced:
  - `mechanics.mjs` (substances, forms, strike);
  - `bodies.mjs` (holds, meet);
  - `hit-reaction.mjs` (pendulum, capture point, instinct);
  - `crash.mjs`.

  Every punch failure in #279 was **geometry and timing**, never the law:
  - which figure's hand was followed;
  - the wall clock against the clip clock;
  - the angle the fist came in at;
  - a centre weighed against a surface.

  The volume layer is exactly that missing geometry.
- **A full physics engine for everything** would be heavy. That means Rapier for all collision,
  or moving the game to Unreal. It would throw away laws that are tuned and in the catalogue,
  and it would cost heap the page does not have (about 4 GiB held already; emergency trims in the
  City load). Rapier is right where it is now: a small ring of shoved things.
- **What does need changing is structural, not the approach.** The fight code lives in a
  10,000-line closure, and each kind of target has its own path (§3, items 1 and 8). Moving it into
  `fight.mjs` beside `hit-volumes.mjs` is part of step 3 above.

---

## 3. Systems that have grown into patches on patches

Each item is like the old 12-part island drawing: one job done in many places, each place fixed on
its own. They are ordered by how much each costs in bugs.

1. **Road paint is drawn in 7 page modules:** 05, 06, 09, 15, 16, 20, 21, plus `street-paint.json`
   through `PaintPlan`.
   - #279 had to add the same island cut to three of them separately (06, 15, 16).
   - A fill line in 16 was drawn before the islands existed.

   **Fix:** one paint plan, as was done for the islands. Every drawer hands in paint pieces, and
   one settler cuts them at islands, crossings and kerbs and lays them.
2. **`polygonOffset` is relied on in 45 places.** *(Corrected: it works on desktop through module 00's
   `LOGDEPTH_OFFSET` hook, units only; see §4.1's note and docs/101.)*
3. **The walker's ground is resolved by one function over 17 sources.** `walkerGroundInfo`
   (module 13, 89 lines) calls:
   - drawn ground and approach surfaces;
   - elevated decks, public stairs and the guest's ground;
   - two water sources and two tunnel sources;
   - walk cover, pavement and underlay;
   - and others.

   Each new surface adds a branch. "Walker frozen in ground" was never reproduced, because no one
   can follow the order of precedence. **Fix:** surfaces register in the shared hash with a
   priority, and one query takes the highest walkable one under the feet.
4. **No shared spatial index.**
   - There are 45 `…Near` functions, such as `wallSegmentsNear`, `hedgeWallsNear`, `doorsNear`,
     `sidewalkNear` and `junctionNear`.
   - There are about 40 separate grid cell sizes (`CELL = 4`, `8`, `24`, `32`, `40`, `150`;
     `GRID = 24`, `48`; `PAVED_CELL = 1.5`; `FOOTPRINT_CELL = 60`; …).
   - Each is built and kept its own way.

   **Fix:** `space-hash.mjs` (§1.4), then move the lookups onto it one at a time.
5. **The page "modules" are one global script cut into 34 pieces.** Their names no longer say what
   is in them:
   - module 21, "the electrical network", holds bike racks, the orbit camera, imagery truth and
     the camera's near and far planes;
   - module 23, "pins 1, 2 and 3", holds `moveWalker`;
   - module 13, "photographed facades", holds `walkerGroundInfo` and the tunnels.

   There are **295 `typeof X === "function"` guards** for calls across pieces. That is why #279
   needed one for `walkerFootprintInside`. **Fix:** rename the pieces by content and move
   self-contained parts out to `.mjs` modules with imports. Ground, walls and paint come first.
6. **The light is one shader patch with 22 uniforms.** It holds:
   - the coarse height map and the bounce map;
   - the lamp-pool map and a leaf pattern;
   - a fine still map and a fine moving map;
   - a 5-step warp march;
   - the glint, `_SHADE` AO and the plain-light AO.

   Indoors it switches the fine map off and falls back to the coarse one. This is where the house
   flicker lives (§4.2). **Fix:** split it into named chunks, each with an on/off for probing, and
   give interiors their own simple light term (§4).
7. **The body is divided four ways** (§1.1). **Fix:** one 17-part partition.
8. **The fight code is 15 functions in `view.mjs`, a single 11,069-line file with 405 inner
   functions:**
   - `punchStep`, `punchLands`, `fistTo`, `fistToPoint`, `fistOnCar`;
   - `strikeKey`, `strikePerson`, `strikeCar`, `strikeTarget`, `strikeWith`;
   - `swingKey`, `throwKey`;
   - `counterLands`, `counterOnly`, `counterPoint`.

   Each kind of target has its own path. **Fix:** `fight.mjs` over the hit volumes (§2).
9. **The walker has two figures:** the hidden Soldier and the MakeHuman body. #279's first root
   cause was a bone lookup finding the hidden one. **Fix:** stop loading the Soldier once every clip
   is retargeted, or rename its bones.
10. **A house's inside wall surface comes from two builders.**
    - Module 25 lays a shell lining at `INTERIOR_WALL_INSET_M`.
    - Module 26 lays an outside-wall lining at the same inset, and its room skins 4 mm and 8 mm
      further in.

    Which one is used is chosen by `entry.homeShell`. **Fix:** one lining owner.
11. **A house can be drawn about 10 ways.**
    - Outside:
      - the tile tree, with a parent fading out over its children;
      - the lighter build;
      - the near blocks;
      - the photographed facades;
      - the home shell;
      - the plain-texture tier.
    - Inside:
      - the rooms;
      - the inferred interiors;
      - the Codex interior engine.
    - Shops:
      - the store rooms;
      - the shop previews;
      - the storefront renderer.

    Each hand-over is a place where two drawings can overlap or pop. **Fix:** write down the
    hand-over table (who draws what at what distance) and test it.
12. **There are 5 camera owners:**
    - the plain camera;
    - the magic camera;
    - the rig presets;
    - the cameraman;
    - the orbit camera in module 21.

    **Fix:** one camera state with owners that take and give it back.

---

## 4. Why houses flicker, inside and out

### 4.1 Cause one, found: no `polygonOffset` works on desktop, and buildings and rooms are drawn twice

> **Corrected (2026-12-04, docs/101).** Two claims in this section were wrong:
> - **`polygonOffset` does work on desktop.** Module 00 has carried a `LOGDEPTH_OFFSET` hook since
>   #184 that puts a material's polygon-offset *units* into the depth the shader writes. Only
>   *factor-only* offsets (no units) are still lost.
> - **The overlap figures below are wrong.** The probe's polygon clip had its intersection sign
>   flipped, so the two halves of every quad counted as overlapping. "The same building's walls
>   drawn twice" (31,365 m²) was that error. Measured again with the clip fixed: about 0 m² of
>   building against itself.
>
> The real overlaps, and what was done about each, are in docs/101.

The page turns on three.js's logarithmic depth buffer everywhere except the headset (module 00,
line 1116: `logarithmicDepthBuffer: !META`). In three r160, every lit material then writes its own
depth in the fragment shader:

```
gl_FragDepthEXT = vIsPerspective == 0.0 ? gl_FragCoord.z : log2( vFragDepth ) * logDepthBufFC * 0.5;
```

That line was checked in `docs/vendor/three-0.160.0/three.module.min.js`. The GPU applies polygon
offset only to the depth it rasterizes. When the shader writes `gl_FragDepth`, the offset is
dropped (OpenGL ES 3.0 §3.6.2; the same in WebGL 2).

So **every one of the 45 `polygonOffset` materials is drawn at exactly the depth of the surface
under it** on desktop. Those surfaces then fight pixel by pixel, and the pattern moves with the
smallest change in the camera. On the headset the log depth is off, so the same code works there.
That is why it was never seen as a bug.

The ones on or in houses:

| Material | Lies on |
|---|---|
| Module 25, line 1106: carpet | the floor |
| Module 31: garage door panels and the dark opening behind them | the wall |
| Module 05, lines 335 and 709: painted plates on near blocks | their base |
| Module 07, line 1048 | its base |
| Module 27, lines 1165 and 1168: building outlines and overlays | the building |
| Module 13: photographed facades | clear of the wall by a real offset (it says so); not affected |

Outside houses, the same cause fights at:
- crossings and kerb paint (modules 06, 16, 19);
- stairs (14);
- parks (18);
- tree pits (17);
- stations (20);
- drains and creeks (`waterworks-renderer`);
- punch holes (`view.mjs` `HOLE_MAT`).

**Measured in the headless City** (Marina, within 40 m of the spawn; probe in the session's
scratchpad, `zf2.js`). Every pair of triangles that lie in the same plane (within 3 mm) and
overlap was counted:
- **About 59,000 m² of overlap faces the same way.** These are pairs that can fight. Areas are
  summed per pair, so a big triangle under many small ones counts more than once.
- 3,100 m² is back to back, such as party walls, which cannot be seen.

The largest groups:

| Pairs | Overlap | Surfaces |
|---|---|---|
| 1,033 | 31,365 m² | `building` ↔ `building`: the same building's walls drawn twice |
| 5,229 | 2,730 m² | `inferred_storefront` ↔ `inferred_storefront` |
| 1,014 | 1,708 m² | `inferred_storefront` ↔ its own glass |
| 28 | 1,299 m² | `ceiling` ↔ `ceiling`: a room drawn twice |
| 28 | 1,298 m² | `subfloor` ↔ `subfloor`: a room drawn twice |
| 26 | 881 m² | `building` ↔ `wall` (shell against lining) |
| 659 | 458 m² | `storey:0` ↔ `storey:0` |
| 84 | 484 m² | `restaurant-interior` ↔ itself |
| 179 | 62 m² | `building` ↔ `inferred_storefront`: the 3 mm band cut missed |
| 18 | 30 m² | `garage_wall` (polygonOffset, transparent) ↔ itself |

So whole buildings and whole rooms are being laid twice in the same place. Next session must find
which builders do it. Candidates:
- the host page and the Marina guest;
- a shop preview and the real room;
- a rebuild that does not dispose the old one.

Where both copies have the same material, no fight shows. Where the copies differ (lit
differently, a tint, a texture offset), it is exactly the per-pixel crawl the owner sees.

The camera was set at one of these spots, inside a restaurant, and moved by 2 mm and 4 mm between
frames. Only the edges changed (0.24% of pixels: ordinary parallax). That wall showed no speckle,
because its two copies are drawn alike. **Not yet proven:** that the screenshot's pattern is this
cause and not §4.2. Next session's first probe is the screenshot's own spot, indoors, drawn four
ways:
- as it is;
- with the fine shadow off;
- with the proxy light off;
- with the duplicates hidden.

Whichever switch makes the pattern go is the cause.

**Fix** (next session; done once, everywhere):
- Give every overlay a real offset along its normal, enough for the depth precision at the
  distance it is drawn. With a log depth buffer over 0.1 m to 20 km, 1–2 mm at 50 m is plenty.
- Better still, cut the base under the overlay, as the island builder does.
- Add a test that fails on any `polygonOffset: true` in the page while `logarithmicDepthBuffer` is
  on.

### 4.2 The second cause: the shadow lookup on walls lit at a grazing angle

The fine sun shadow (`docs/fine-shadows.mjs`) has these settings:
- a 2048 px map over 112 m, so **5.5 cm a texel**;
- a normal offset of 0.07 m and a bias of 0.05 m;
- a hand-written 2×2 filter (`kbFSPcf`).

Where the sun meets a wall at a low angle, the depth across one texel changes by more than the
bias. Each texel then shades itself in a checker of 5.5 cm squares. That is the blocky dark patching
in the owner's screenshot.

Two things make it move from frame to frame:
- **The warp march.** Between redraws, the still map is read along the sun's line now, in 4 steps
  of 1.5, 5, 12 and 26 texels (module 02, `kbFSW`). The sun moves every frame (the 72-minute day),
  so the samples move every frame, and the patches crawl.
- **The square's centre.** It is snapped to whole texels across the sun (`snapAcross`) but not
  along it. A redraw every 10 m or every 2° of sun redraws every acne pattern at once.

Inside: the fine map is switched off indoors (`update(… indoors)`), and the coarse height map
takes over. Its texels are metres, and it is looked up **1.6 texels out from the surface, along the
normal** ("a wall reads the street it faces"). On an inside wall near a window, that lookup lands
outside the house, in the street's light, while the wall beside it reads the roof. The result is
hard-edged, metre-sized patches that change when `indoors` flips.

The leaf pattern (`kbLeaf`) is added wherever the bounce map's alpha says a tree is overhead.
That includes rooms under a street tree.

**Fix:**
- Bias by slope: the bias grows with the tangent of the angle between the normal and the sun.
- Fade the fine shadow out on surfaces nearly edge-on to the sun. They are in their own shadow by
  their normal anyway: N·L ≤ 0.1.
- Snap the warp's step lengths to whole texels.
- Inside rooms, do not use the street maps at all. Give rooms their own light:
  - the window's light falling in, the real sun through the real opening;
  - plus a flat indoor ambient.

  This also needs `userData.indoor` on the room meshes, so the patch can skip `kbPL`/`kbFS` for
  them.

### 4.3 Smaller contributors to check after the two above

- **Tile fades.** A parent tile fades out over its solid children (`TILE_FADE_MS`, module 05).
  For that time the same building is drawn twice, in the same place, and fights. **Fix:** draw the
  fading parent with depth write off, or a small inward offset.
- **Window glass.** The outer and inner panes are the same plane, facing opposite ways. That is
  fine only while both stay single-sided. A test should hold them so.
- **The plain tier.** `setBuildingsPlain` swaps every facade texture for a 4×4 average at zoom
  tier ≤ 2. That is a pop, not a flicker, but it reads as a glitch at the tier edge. The 1.1/0.9
  hysteresis is there; a cross-fade would hide it.

---

## 5. House detail that does not cost accuracy

The rule is that **no footprint, height, opening or colour moves.** Only things that sit on or in
the measured surfaces are added. Every item is either already in the data or is a fixed property of
how SF houses are built.

What exists now (module 25):
- The windows' frames are 0.05 m boxes **centred on the wall plane**.
- The glass is 0.025 m in.
- Opus readings give bar counts (`vertical_bars`, `horizontal_bars`), the trim colour, the arch
  spring, the panel style and the glass colour.
- Stoops, garage doors and bay windows are built.

Nothing exists for:
- muntin depth or a sash offset;
- downspouts;
- meters;
- mailboxes;
- house numbers on the wall;
- sconces;
- security gates;
- stucco normal maps;
- grime or drip streaks.

Only paving, roads and kerbs have `normalMap`.

The owner's three groups, mapped to what to do:

### 5.1 Depth and thin trim (the biggest gain for the cost)

| Detail | How | Accuracy |
|---|---|---|
| Window and door **reveals** of 4–8 in (0.10–0.20 m) | Cut the opening as a box into the wall: 4 return faces of the facade material. The frame sits at the back of the reveal. Victorian/Edwardian 0.15 m, stucco 1950s+ 0.10 m, by era from the assessor's year. | The opening's outline and size are unchanged; depth is a construction fact by era. |
| **Double-hung sashes**: the upper sash 0.04 m proud of the lower, meeting rail, lock | From `horizontal_bars`; a meeting rail at the bar nearest the middle. | Only where the reading says double-hung (`panel_style`). |
| **Muntins** 0.02 m wide, 0.02 m proud of the glass | Replace the 0.035 m flat bars with thin real ones. | The same bar counts as the reading. |
| **Casings** 1–2 in (0.025–0.05 m) proud of the wall, 0.09 m wide, with a sill nose and an apron | Around the reveal, in the trim colour. | Trim colour as now. |
| **Garage doors**: 4 rows of panels (stamped 0.01 m), a row of lites at top, a rubber seal, jamb trim | In module 31's door mesh; lites only where the photo reading says glass. | The door size and position as measured. |
| **Belt courses** and **parapet caps**: a 0.05–0.1 m projecting band at each floor line and the roof edge | At the floor lines the shell already has (`storeyM`); a cornice cap where the roof is flat. | Floor lines already measured. |

These are real geometry, so they fix the "flat" look. They also give the sun something to throw
small shadows with. That is a reason to fix §4.2 first.

### 5.2 Things on the house

| Detail | Where it goes |
|---|---|
| **Downspouts** (a 0.08 m round pipe) and **flashing** | At each shared wall between row houses, and at each end of a front gutter. These are the meeting lines of footprints that touch, already known. |
| **Gas and electric meters** with conduit | Beside the garage or under the stoop, on the side nearest the street's service. One set per unit (assessor units). |
| **Crawlspace vents** (0.4 × 0.15 m grilles) | Along the base of a raised-floor house, 2–3 per bay. |
| **House numbers** | Beside the door, at 1.5 m. The real number from the address data (the city's own address points). |
| **Mailboxes** | Wall-mounted beside the door, one per unit. |
| **Porch sconces** | Either side of, or above, the door. These are lit at night through the existing lamp pool (`kbPLLamp`). |
| **Wrought-iron gates** | In recessed entries. Where the photo reading sees a gate (`stoopPlan.gate`), as the property-fence verdicts already infer. |

All of these are instanced from a small kit of meshes (one draw per kind). They are placed by
rule from data that already exists, and are left out where the data is silent.

### 5.3 Surface

| Detail | How |
|---|---|
| **Stucco orange-peel** normal map, and **roughness variation** | One tiling normal and roughness pair per cladding (`claddings` in the catalogue), at 1–2 m repeat, with a large-scale breakup texture to stop tiling. Colour is untouched. |
| **Drip streaks** under sills, and **damp grime** on the bottom 0.3 m | A second UV set in metres on the wall; a mask texture darkens only roughness and value by a few %. The streak under each sill comes from the window list. |
| **Blinds and curtains** | **Not** the interior-mapping shader. The owner rejected faked rooms behind glass on 11-26: they want the real room seen through the window. Instead, real blinds and curtain panels are hung inside the real windows of the real rooms (module 26), at a seeded open fraction. Offices keep `curtain_room` because they have no built rooms. |

### 5.4 Order

1. Fix the flicker first (§4.1, then §4.2). Extra trim on surfaces that fight would only show more
   of it.
2. Then, in this order:
   - reveals and casings;
   - sashes and muntins;
   - garage doors;
   - belt courses and caps;
   - downspouts and meters;
   - numbers, mailboxes and sconces;
   - gates;
   - surface maps;
   - blinds and curtains.

Each step is measured on the Marina for its draw calls and triangles against the frame budget
(docs/93).
