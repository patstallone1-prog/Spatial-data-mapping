# 122 · Detail without geometry: surfaces that read closer, and small things that are there

> **Status, 2026-12-23:** OPEN. Not built as planned; planter boxes and scanned wall surfaces came separately (docs/107, page module 25c).

2026-12-12. A plan, not built. The owner's ask:

> write a planning document for how to add more detail like a wood grain in walls or subtle details
> that make colored walls pop as 3d small things around the neighborhood like planter boxes etc
> anything to increase visual quality without hurting geometry

"Without hurting geometry" is read as: no step back on any of the things the page already fights.
Those are, as last measured:

| Limit | Where it stands | Source |
|---|---|---|
| Draw calls | about 1,600 a frame on a walk (1,639 at the end of docs/108's walk, down from 2,396); three.js's draw is 52 % of the CPU profile: the page is draw-call bound | docs/93, docs/108 |
| Triangles | about 17 M a frame while new streets come in; 15-22 ms for the draw | docs/93 |
| Frame rate | capped at 40 (`FPS_CAP`, module 01); 30 is the floor asked for | docs/93 |
| Heap | 2.3-2.7 GB with garbage on a walk; the governor aims at 3.1 GiB and acts at 3.65 GiB (`DESKTOP_MEMORY`, module 28) | docs/108 |
| Shader programs | 745-777 in the Marina, none refused; the compile gate 0-6 late | docs/105, docs/107 |
| Program bursts | a new material variant, or a change in the number of lights, compiles every lit material again: 0.5-1.2 s freezes | docs/76, `tests/test_desktop_app_and_frame_cost.py` |
| Garbage | 175 MB/s after the 11-21 pass, 412 MB/s on 11-27 before that day's cuts | docs/48, docs/76 |
| Swaps | nothing changes form while it is looked at (`unseenForSwap`, module 01) | docs/102 |

The plan below is written against those numbers. Everything in it either costs nothing on that
table, or costs a stated amount that a measured cut elsewhere pays for first.

## 1. What already adds detail, and what it cost

| Piece | Where | What it gives | Cost, as measured |
|---|---|---|---|
| Wall relief | module 02 `WALL_RELIEF_SHADER`, `WALL_RELIEF`; `docs/wall-relief.mjs` (`PATTERNS`, `bake`) | parallax, a normal a pixel and self-shadow on every wall but glass and metal; 14 worked-out patterns, 11 scanned Poly Haven walls (`docs/textures/relief/`) | 0.45 ms (facing and shade) to 0.86 ms (full walk) for a screen of near wall at 1440 x 872; no frame-rate change told from noise in the page; one program family (`\|relief`); 8.6 MB of pictures fetched when first needed (docs/105, docs/107) |
| Near photographs | module 02 `NEAR_SURFACE` (`kinds`, `near`) | a CC0 photograph's grain and normal map laid in world metres on stucco, lawn, soil, sand, gravel roofs, courts, garden brick and stone, asphalt, concrete, wood | full to 32 m, gone by 58 m; 18 pictures, 4.8 MB; a `near:<kind>` key per kind (docs/86) |
| Sidewalk squares | module 02 `NEAR_SURFACE.walkGrid`, `walkSquares` | one world grid of tooled joints, each square its own shade and roughness | in the sidewalk's own program (docs/86) |
| Orange peel and slow roughness | module 25 `giveWallSurface` | a stucco normal map and a roughness map on a near house's shell, left off where relief is on | two shared `DataTexture`s |
| House detail | `docs/house-detail.mjs` (`DETAIL`, `houseStyle`, `frontFixtures`, `windowDressing`); module 25 shells | reveals, casings, sashes, muntins, belts, cornices, downspouts, gas and electric meters with conduit, vents, house number, mailboxes, lamps, cameras, blinds | only on near shells: the 16 nearest houses within 60 m (`HOME_SHELL_REACH_M`, `HOME_SHELL_MAX`), built while unseen; merged one mesh a material a shell (`batchHomeShell`); trim casts no shadow (docs/101, docs/102) |
| Door leaves | module 24 `woodenDoorLeaf` | panels, a brass plate and knob, all boxes in one vertex-coloured geometry | one draw a leaf, whatever its parts |
| Alcove entries | module 24 `planAlcove`, `doorMatMaterial` | a landing floor, a mat and a soffit lamp in a recessed entry | docs/108 |
| Fence looks | `docs/fence-looks.mjs`; `kerbsideFenceLooks()` | ten fence patterns, the finish as vertex colour: a block of ten finishes is one draw a pattern | docs/108 |
| Far window decals | module 10 `homeDesignKey`, `homeDesignTintMaterial`, `homeDesignTrim` | the frame tinted per window by instance colour | the lesson: keyed by trim colour they were 952 draws in one view; keyed by shape alone, under 52 (docs/108) |
| Pole steel and footings | module 21 `poleMetal`, `poleFootings` | the near kind `metal` on poles; one instanced concrete footing a kind | docs/107 |
| Park models | module 18 `placeParkPiece`, `emitParkModels` | Poly Haven bench and picnic table, instanced, one draw a material | 3,395 triangles each, under `docs/city/objects.json` `lod.near_max_triangles` (3,500) |
| Leaf and street litter | `docs/leaf-litter.mjs` (`LEAVES`), `docs/city/street-litter.mjs` (`LITTER`, `createStreetLitter`); module 17 `leafLitterStep`, module 19 `streetLitterStep` | fixed-size instanced meshes round the walker (at most 3,600 leaves to 34 m; 1,400 pieces and 220 grime blots to 42 m) | no allocation a frame; one draw a shape |
| Roof planters and decks | module 11 | instanced boxes, split by `tileInstanced` (module 05) so the distance cull can drop them | the comment there: 13,000 planters were 1.25 M triangles nobody sees |
| Street furniture | module 21 `renderStreetFurniture`, `addBikeRacks`, `addDividerHedges` | signs, lights, meters, racks (DataSF, `docs/bike-racks.json`), the Lombard hedge | culled by `DETAIL_RANGE_M` (module 26) and dropped by zoom tier (`ZOOM_DROPS`, module 27) |
| Proxy light | `docs/proxy-light.mjs`; module 02 `PROXY_LIGHT` | the sky a point sees, the bounce, lamp pools, from a picture of the world from above | about 40 MiB of GPU pictures, two reads a pixel |

What these left as rules, each learned the hard way:

- **Draws, not triangles, are the limit.** Any key that splits a material by something that
  changes per building (a colour, a bar position) multiplies draws by the number of buildings
  (docs/108). Per-building differences go in instance colour, vertex colour, uniforms or the
  surface's own coordinates.
- **One program family for a kind of surface.** The relief serves 14 patterns with one program
  because a pattern is a picture and four numbers (`WALL_RELIEF.laidOn`). A new chunk of shader
  goes into an existing family's text, not a new `customProgramCacheKey` suffix. Text changed once
  recompiles every program of that family once per player, on a cold GPU cache after a deploy
  (docs/105 "not checked"); that is the price, paid at load behind `warmDraw` (module 28), not in
  play.
- **No light is added or removed in play.** A glow is an emissive material (`HOUSE_LAMP_GLOW`,
  module 25), never a `PointLight` (`tests/test_desktop_app_and_frame_cost.py`).
- **Anything patched after it was first drawn goes through the compile gate**
  (`patchMaterial`, module 02, calls `compileGateMaterial`, module 27).
- **Small trim casts no shadow.** A belt's shadow read as a black line and shimmered as the sun's
  map was redrawn (docs/102).
- **Weathering as dark geometry failed.** The grime band at the foot of every wall read as a black
  line under each house; the streaks under the sills as uniform grey stripes, shinier than the
  wall. Both were taken out (module 25, the comment of 2026-12-04). Anything of that kind now must
  be a few per cent of the wall's own value, graded, never a band.
- **Nothing coplanar.** A face laid on another must stand off it, or the two fight for pixels
  (docs/101's overlap probe).
- **No allocation a frame.** Placement is worked out when a piece of the city is built, sliced to
  the build budget (`QUALITY().budgetMs`), never in the frame loop (docs/52, docs/76,
  `tests/city_frame_garbage.test.mjs`).

## 2. Surface detail that costs no geometry

Every item here lives inside a program that already exists: the relief's (walls) or the near
photographs' (`near:<kind>`). Each is a few lines of GLSL in that family's text, a shared picture
or none, and numbers handed in as uniforms. No item makes a material per building.

### 2.1 Wood grain on boarded walls

**Now.** Wood siding draws one of three patterns: the scanned `ph-siding-lap`
(weathered_plank_siding) and `ph-siding-planks` (blue_painted_planks), or the worked-out
`lap-narrow`. Vinyl takes `lap-wide`; shingle and board and batten have no scan (docs/107). The
worked-out patterns carry a grain term (`noise(...)` in `lap`, `shingle`, `boardBatten` in
`docs/wall-relief.mjs`), but at 5 % of the height in a 256 pixel picture spread over 2.4 m: a texel
is about 9 mm, coarser than grain. Seen close, a worked-out board is smooth.

**Plan.**

1. **A shared grain picture**, read by the relief program only within the walk's range (full to
   12 m, gone by 22 m at High: `WALL_RELIEF.ranges`). One 512 x 512 picture, the same layout as a
   pattern's (red and green the facing, blue a height, alpha a shade), tiled at about 0.6 m along
   the wall and stretched along the boards' run, made by `bake` from a new grain pattern (no
   download). It adds to the board's facing and shade; it does not take part in the parallax walk
   (grain is a fraction of a millimetre deep: the walk would not move it by a pixel).
2. **How much by cladding** is one more number in what a pattern is laid on. `WALL_RELIEF.laidOn`
   already shares one `Vector4` uniform a setting (shade, normal, ao, mortar); the grain strength
   becomes a second shared uniform of the same kind, keyed the same way. Bare and stained wood
   (shingle, unpainted boards) 1.0; painted siding 0.3 (paint fills the grain; what shows is the
   brush and the raised summer wood); everything else 0, which the shader skips.
3. **Scans for the three claddings without one**: shingle, board and batten, vinyl lap, fetched and
   packed by `tools/materials/polyhaven_relief.py` as the other eleven were, if Poly Haven has
   suitable CC0 scans (to be checked; nothing is fetched by this plan).

**Cost.** One more texture read a pixel inside 22 m, on wood walls only. 512 x 512 RGBA with mips is
about 1.4 MB of GPU memory (by arithmetic: 4 bytes a texel, a third more for mips); the bake's
array is 1 MB of heap, kept. Three scans would add about 0.6 MB of download each and about 11 MB of
GPU memory each pair (two 1024 pictures, uncompressed). No program is added; the relief's text
changes once.

### 2.2 Colour that keeps its mean and is not flat

The colours are measured (the photographs' readings and the material assignments) and docs/100 §5
holds that no colour moves. What can change is how even a colour is across a wall. A real painted
wall is never one value: the sunny side has faded, one bay was repainted, the paint is thinner on
the edges of boards. All of it averages back to the measured colour.

| Item | How | Range | Program |
|---|---|---|---|
| **Slow breakup** | value noise in world metres (two octaves, 3 m and 0.8 m), worked out in the shader from the world position (no picture), ±2-3 % of the wall's value and a slight shift toward the cladding's own grey; its mean over a wall is the measured colour | with the facing (to 140 m at High, 90 at Medium) | relief |
| **Board edges** | on lap and shingle patterns, the paint a shade lighter on each board's proud edge and darker in the shadow line, from the pattern's own height (already in the picture's blue) | with the facing | relief |
| **Roughness that follows the surface** | roughness a little higher in joints and hollows, lower on proud faces, from the same height | with the facing | relief |
| **Contact shade at the foot** | a graded darkening of at most 5 % of value over the lowest 0.5 m, and roughness up by 0.05 (the splash zone), from the facade's own `v` (`FACADE_UV`, module 09: storeys up from the wall's base, so `v * storey` is metres) | to 140 m | relief |
| **Inside corners** | where a wall meets a taller neighbour's at an inside corner, the last 0.3 m darkened by a few per cent | to 140 m | relief |

The foot and the corners are the items that failed once as geometry. They are planned as a graded
term with its strength a uniform, default 0 until the owner has seen them on
`docs/wall-relief-sheet.html` and in the page (see the questions at the end).

The inside corner needs to know where a wall ends. `FACADE_UV` starts each side face's `u` at 0,
so one end is known; the other is not. Two ways, in order: (a) read the proxy light's own light
picture (`kbPLMap`, already bound to every lit material, whose sky-seen share is already read a
pixel) a little out from the wall to each side, and darken where less sky is seen there than at
the wall's middle; its texels are about a metre (`docs/proxy-light.mjs`), so this may be too soft
to read;
(b) a per-vertex attribute carrying each wall face's run, 4 bytes a wall vertex, filled when the
footprint is extruded. (b) must go into every wall geometry that `addMerged` (module 05) puts in
one bucket, since a merge needs the same attributes in every part, so its memory is measured first: the wall vertex count is the first number taken
in phase 0.

### 2.3 Trim that pops by contrast

A coloured wall pops most by its trim. Two free fixes, both instance or material colour:

- **The far house and the near shell agree on trim.** The near shell takes its trim tone from
  `houseStyle(seed)` (white, cream, a dark accent or a shade of the wall) where no reading gave
  one; the far window decals fall back to `WINDOW_FRAME_DEFAULT` (`homeDesignTrim`, module 10).
  So about 60 % of the unread houses (the weights in `houseStyle`) have white frames from the
  street and coloured trim once their shell is built. Giving `homeDesignTrim` the same fallback
  costs nothing: the tint is already per instance.
- **Sills and casings by the trim's paint, not the wall's.** Already so on the shell. Nothing to do
  on the far decals beyond the item above.

No gloss is planned for trim: below roughness 0.35 a material leaves the plain light (docs/86) and
takes the full standard program, a new variant for every trim material.

### 2.4 Parallax only near

Already so: the walk runs to 12 m and is gone by 22 m at High, 18/34 m at Max, off at Medium and
Low and on the headset. Nothing here widens it. The grain (2.1) follows the walk's range, so it
costs nothing past 22 m.

### 2.5 Other surfaces

- **Garden and retaining walls** (modules 13 and 14) keep their photographs without the walk
  (docs/105 "not done"). Giving them the relief is a material mark (`WALL_RELIEF.mark`) and their
  photographs' height maps: one program family already exists. Low priority: few are seen close.
- **Fences** already have relief and vertex-coloured finishes (docs/108). Wood grain on board
  fences from the same shared grain picture is possible but the fence has its own program
  (`fence-looks.mjs` patterns): left out of this plan.
- **Pictures, compressed.** The vendored three.js (`docs/vendor/three-0.160.0/examples/jsm`) has
  `GLTFLoader`, the meshopt decoder, `OrbitControls` and `BufferGeometryUtils`, and no KTX2 loader
  or Basis transcoder. Every picture is uncompressed on the GPU. Compressing the relief and near
  pictures (about 40 of them) would cut their GPU memory about four times, but needs the loader and
  transcoder vendored and the pictures re-encoded. It is worth doing only if phase 0 shows the
  GPU's texture memory, not the heap, near a limit. It is a phase of its own, last.

## 3. Small 3D things round the neighbourhood

Two ways to draw a small thing exist in the page, and each kind below takes one of them:

- **On a near shell**: laid by `docs/house-detail.mjs` in the wall's frame (`{kind, u, v, n, w, h,
  d}`), built by module 25 (`wallBox`, `wallQuad`) and merged into the shell's existing buckets by
  `batchHomeShell`. A kind drawn in a material the shell already has costs no draw. It appears
  only with the shell, which is built while unseen: it never pops. Its collision is the house's
  (`building.facade_detail`, collision `host`).
- **On the ground, static**: built once when the district is built, as one `InstancedMesh` a kind
  (split by `tileInstanced` only where a tile still holds 250 or more, `INSTANCED_TILE_MIN`),
  marked with a `userData.surface` that the catalogue resolves, culled by a `DETAIL_RANGE_M` entry
  where it is about two pixels tall, dropped at zoom tier 3 by the `furniture:` prefix
  (`ZOOM_DROPS`). Because it is there from the build and goes only where it is two pixels, it
  never swaps in view. The walker meets it through `createProximity` (`docs/object-catalogue.mjs`),
  which indexes instanced meshes instance by instance. Ring pools like the litter's are kept for
  things that move or are swept; a pool whose instances move under the same mesh would not be
  re-indexed by `createProximity` (its cache is keyed on the count and the mesh's own matrix), so
  nothing solid goes in a pool.

One shared material serves every new kind of both ways: a `MeshStandardMaterial` with vertex
colours and one small picture (a 512 x 512 atlas: soil, bark mulch, terracotta, painted metal,
leaves), plain-lit, no alpha test (alpha test is a program variant of its own). Colours of a kind's
instances are instance colours. Leaves and flowers are low solid clumps (20-60 triangles) with
vertex colour, not cut-out cards. A dark ring of vertex colour at each thing's foot stands in for
its contact shadow; nothing new casts a shadow.

| Thing | Today | Where it is placed from | Basis | Drawn as | Triangles an instance | Range | Catalogue |
|---|---|---|---|---|---|---|---|
| **Planter boxes at shop fronts** | not drawn | the Opus storefront reader's `street_objects` (`storefronts-lab/kerbfront/auto/opus.py`): 24 planters in the 158 readings under `storefronts-lab/models/auto-opus`, each with its place along the front (`u`), width and colour. `scripts/publish_store_exteriors.py` brings those readings' plans to the live page but not their street objects | observed | static instanced, ground | 60-150 | 280 m | `furniture.raised_bed` until the catalogue has a planter (solid, `climb_over`, `sit`) |
| **A-frame boards, patio heaters** | not drawn | the same readings: 3 A-frames, 14 heaters | observed | static instanced, ground | 40-120 | 200 m | needs archetypes |
| **Window boxes** | not drawn | no city record. Inferred: a seeded share of houses (weighted by the block, as `houseStyle` is), under street-front windows of the lowest two floors that have a sill, never over a door, a garage or a sidewalk | inferred | shell | 40 box + 40 planting | with the shell (60-78 m) | `building.facade_detail` (host) |
| **Pots at stoops** | not drawn | the stoop's own plan (`stoopPlan`, module 24); only on a stoop at least 1.2 m wide (docs/113's rule), one or two, on the landing or the bottom step, clear of the door's swing and the stair's walking line | inferred | shell | 60-100 | with the shell | `building.facade_detail` (host): the shell's walls hold the walker there already |
| **Doormats** | in recessed entries (`planAlcove`) | extended to stoop landings and flush doors | inferred | shell, the existing `doorMatMaterial` | 2-12 | with the shell | host |
| **House numbers** | on shells, from `addr:housenumber` | the same; but each is a material and a canvas of its own (`houseNumberMaterial`, module 25) | mapped | to be one shared atlas of digits on the kit material | 2 a digit | with the shell | host |
| **Mailboxes, meters, conduit, vents, downspouts, lamps** | on shells (`frontFixtures`) | as now | rule on mapped openings | shell (existing) | as now | with the shell | host |
| **Door hardware** | brass plate and knob on wooden leaves (`woodenDoorLeaf`) | a kick plate and a letter slot on some, by the leaf's seed | inferred | the leaf's own geometry | 12-24 | with the leaf | host |
| **Eave gutters** | not drawn (module 12 draws none) | pitched roofs' street eaves, where a downspout already comes down | inferred from the downspout | the roof's own merged geometry | 8 a metre | the roof's | `building.facade_detail` |
| **Tree basins** | the opening is cut (`TREE_HARD_OPENING_M`, module 18) | the survey's `site` field: 100,746 `cutout`, 31,381 `other`, 4,711 `median` across `docs/sf-tree-survey`; nothing says grate or edging | grate or edging inferred | static instanced, ground, flush (a steel ring 2 cm proud) | 24-48 | 150 m | `ground.tree_pit` |
| **Fire hydrants** | not drawn (docs/86); archetype `furniture.hydrant` exists | no hydrant point layer in the repository. The curb-zone records in `docs/sf-corridor-furniture.json` mention hydrant red zones in free text, which is not a position | none yet | static instanced | about 300 | 250 m | `furniture.hydrant` |
| **Bike racks, meters, benches, bins, sign posts** | drawn (docs/43, docs/86) | as now | mapped | as now | as now | as now | as now |

Placement rules every ground kind keeps, as tests over the Marina: nothing on the walk's clear 1.2
m (docs/113), nothing in a door strip, a garage's width or a driveway apron, nothing on a ramp,
a tactile pad or a tree pit, nothing within `TREE_OBSTACLE_CLEARANCE_M` of a hydrant, sign or meter
(module 18), and every face at least 2 mm off the face it stands on. A kind with no truthful
source is drawn only where its rule says so and carries `inferred: true` with its reason, as the
litter does (`street-litter.mjs`).

Front-garden planting (beds, shrubs, garden trees) is docs/113's plan. It shares this plan's kit
material and its budgets and is not repeated here.

## 4. Budgets and guardrails

Each is a ceiling for the whole of this plan once every phase is in, measured on the same walk and
sprint routes as docs/93, at High quality, 1440 x 872.

| What | Ceiling | How it is kept |
|---|---|---|
| Draw calls in any view | **+12** over the phase 0 baseline, and a phase that adds any must first take out as many (the house-number atlas, 3.1, takes out up to 16) | one material for all new kinds; one instanced mesh a ground kind; shell kinds in existing buckets |
| Triangles in view | **+150 k** (under 1 % of 17 M) | per-instance caps in the table above; ranges at about two pixels |
| Triangles in any 100 m square | +20 k | counted from the instance lists, not the frame |
| New program keys | **0** | grain, breakup, edges, contact all in the relief's text; the kit material made at build, compiled behind `warmDraw` |
| Programs after a walk | baseline +3 at most | `kerbsideShaderCheck()` |
| Compile gate late | no more than the baseline | `kerbsideCompileGate()` |
| Lights | none added or removed, ever | `tests/test_desktop_app_and_frame_cost.py` |
| GPU picture memory | **+16 MB** by arithmetic (RGBA8, a third more for mips) without compression | one grain picture, one kit atlas, three scans at most |
| Heap kept | **+8 MB** | instance arrays are packed `Float32Array`s; placement lists dropped after the build |
| Garbage | **0 bytes a frame** from any of this | no work in the frame loop; builds sliced to `QUALITY().budgetMs` |
| Shader time | +0.15 ms for a screen of near wall | the relief sheet's own 200-frame measure (docs/105) |
| Frame | p95 on the walk no worse than the baseline by more than 1 ms; no frame over 250 ms that the baseline lacks | `--measure` |
| Swaps | nothing appears or changes while seen nearer than where it is two pixels | shell kinds ride the shell's `unseenForSwap`; ground kinds are built with the district; shader terms fade with distance by `smoothstep`, never switch |

Tiers: Low draws none of it (as the relief is off there). Medium draws the surface terms that ride
the facing (to 90 m) and no grain; the small things at 0.8 of their range (`detailScale`). The
headset draws none of it (`WALL_RELIEF.enabled` is false there; its materials are made plain).

**How it is measured.** One headless page at a time (`tools/dev/kb_page.mjs` takes the
machine-wide lock in `tools/dev/heavy_lock.mjs` and checks the disk). Each phase runs the same
three-run set before and after, on the same commit base:

- `node tools/dev/kb_page.mjs --mode city --settle 20 --key ... --measure`: the walk and the sprint
  of docs/93 as key steps; `--measure` gives the heap after a collection, GPU geometries, textures
  and programs, visible meshes, triangles and instances, and frame rate, p95, worst frame and
  frames over 250 ms.
- Draw calls by wrapping the GL draw calls in a `--js` step, as docs/93 and docs/108 did
  (`renderer.info.render.calls` counts a render pass, not a frame).
- `--eval` reads of `kerbsideShaderCheck()`, `kerbsideCompileGate()`, `kerbsideWallRelief()`,
  `kerbsideMemory()`, `kerbsideHomeShells()` and `kerbsideNearby()`.
- `--profile-start` / `--profile-stop` on the walk: the draw's share must not grow.
- Pictures: `docs/wall-relief-sheet.html` through `kb_page.mjs --page wall-relief-sheet.html` for
  every surface term (the sheet runs the page's own shader); pinned-camera pictures in the City
  with `tools/dev/street_probe/probe.js` (`__top`, `__obl`) for the small things; the home stills
  (`tools/dev/home_shots/capture.mjs`) as a before-and-after of the Marina from above.
- Tests: `tests/wall_relief.test.mjs` (the shader goes in once, no depth write, off on the headset),
  `tests/shader_programs.test.mjs`, `tests/house_detail.test.mjs` (the new kinds and their
  keep-clear rules), `tests/city_frame_garbage.test.mjs`, `tests/test_polyhaven_surfaces.py` (a
  scan's numbers against `sources.json`).

Headless frame rates on this machine are lower than the M4's on its own screen and move with other
work on the machine (docs/93, docs/108); the counts (draws, triangles, programs, textures, heap)
are what is compared, and the frame times only between runs taken side by side.

## 5. Order of work

Smallest risk and largest visible gain first. A phase is accepted only when its "after" meets the
ceilings above against its own "before".

**Phase 0. Baseline and census (no change).** Three runs each of the walk and the sprint on the
current base, every number in section 4. Also counted, once: the wall vertices in the Marina's
merged geometry (for 2.2's corner attribute), wall programs with `|relief`, GPU picture count and
size, near shells built in a walk, and the distinct materials in shells. Accept: the table is
written into this doc's results note.

**Phase 1. Free fixes.**
- The far decals' trim falls back to the house's `houseStyle` tone (2.3).
- House numbers drawn from one shared digit atlas instead of a canvas and a material each.
Before/after: draws (expected down by the shells with a number), programs equal, textures down,
a picture of three unread houses from 40 m and 15 m showing the same trim from both.

**Phase 2. Surface terms in the relief program, on the sheet first.**
- The grain picture and its strength by cladding (2.1).
- Slow breakup, board edges, roughness that follows the surface (2.2, first three rows).
Before/after: the relief sheet's 200-frame cost for a screen of near wall (no more than +0.15 ms),
programs after a walk (baseline +0), compile gate late (no more than baseline), GPU textures
(+1.4 MB), pictures of clapboard, shingle and stucco at 2, 8 and 40 m by eye, and the same three
walls with the terms at 0 to show the mean colour did not move (the mean of a 64 x 64 patch within
1 %).

**Phase 3. Small things on the near shell.**
- Window boxes, stoop pots and landing mats in `docs/house-detail.mjs` (pure, seeded, tested),
  drawn in the kit material by module 25.
- Door kick plates and letter slots in `woodenDoorLeaf`.
Before/after: draws (no more than +1 a shell, the kit material), triangles a shell (no more than
+1.5 k), `kerbsideHomeShells()` build time a shell (no more than +10 %), the keep-clear tests, a
pinned picture of a Marina block from the walk at 10 and 30 m.

**Phase 4. Observed things on the ground.**
- Shop planters, A-frames and heaters from the Opus readings: carried by
  `scripts/publish_store_exteriors.py` beside the plans it already writes, drawn static and
  instanced; archetypes added to `docs/object-catalogue.json` through its owner (it is CI-owned:
  docs/101).
- Tree-basin edging where the survey says `cutout`, only on the streets the owner picks
  (question 3).
Before/after: draws (no more than +1 a kind), triangles in view, `kerbsideNearby()` lists them,
the walker stops at or is turned round them (`knockRoundObject`, module 23), walkers' routes
unchanged on a `tools/dev/traffic/audit.js` run (none now pass through a planter), heap.

**Phase 5. Contact shade (2.2, last two rows), only after the owner has seen it.**
The foot and corner terms at the strengths chosen on the sheet; default 0 until then.
Before/after: the same as phase 2, and pictures of five houses from the street at noon and at 17:00
(the time a low sun shows a dark foot most).

**Phase 6. Scans and compression, if the numbers ask.**
- Scans for shingle, board and batten, vinyl (2.1 step 3).
- KTX2 pictures (2.5), only if phase 0 shows GPU picture memory near a limit.
Before/after: GPU texture bytes, the first-visit download, compile gate late (a scan arriving after
its wall was first drawn was the likely cause of docs/107's 6 late).

Not planned: rain streaks under sills (they failed as geometry, and as a shader term they need each
sill's place in every wall's pixels, which only the near shell knows); gloss on trim (2.3); grain on
fences (2.5); anything that adds a light.

## 6. Questions for the owner

1. **The foot of the walls.** The grime band was taken out on 12-04 because it read as a black line.
   Is a graded darkening of a few per cent over the lowest half metre wanted at all, if pictures
   from the sheet show it reads as weather and not as a line? Or are the walls to stay even to the
   ground?
2. **Window boxes and pots are inferred.** No city record says which houses have them. Is a seeded
   share per block (say one house in six for window boxes, one stoop in four for pots, marked
   inferred) acceptable, or should they be drawn only where a photograph reading saw them (which
   today means none: the Opus reader's street objects are planters, heaters, A-frames, poles,
   trees and shelters, not window boxes)?
3. **Tree basins.** The survey says only `cutout`. Should cutouts get a steel edge everywhere, grates
   on the commercial streets only (Chestnut, Union, Lombard), or be left as the cut opening?
4. **Hydrants.** There is no hydrant point layer in the repository. Is it worth looking for a city
   source (the hydrants are SFPUC's and SFFD's), or should they wait?
5. **New archetypes.** Planters, A-frames and heaters need entries in `docs/object-catalogue.json`,
   which CI owns. Should they go in as their own archetypes, or ride `furniture.raised_bed` for now?
6. **Painted wood's grain.** On a painted Victorian, is the grain to show faintly through the paint
   (as planned, 0.3) or not at all?
7. **Compression.** Is vendoring a KTX2 loader and the Basis transcoder acceptable when phase 0's
   numbers call for it? It is a download and a few hundred kilobytes more on the first visit.
