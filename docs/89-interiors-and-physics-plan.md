# 89 — Plan: interiors stack and physics engine (decisions, tests, costs)

> **Status, 2026-12-23:** PARTLY BUILT. Physics and dressed rooms are built (docs/90). Hero interiors are not.

2026-11-30. A plan only: no game code was changed. It answers two outside reports:

- the "recommended interior-generation stack" (ATISS, Holodeck, ProcTHOR, Objaverse,
  Poly Haven, BlenderProc, Kiln);
- the "physics engine architecture and P0 report".

Every claim below was checked against Kerbside's code or tested on this Mac (M4) on 2026-11-30.
The scratch tests are listed at the end. The rule throughout is the most detail for the fewest
dollars.

---

## Part 1 — Interiors

### 1.1 Decisions

| # | Decision | Why |
|---|---|---|
| I-1 | **Two tiers.** Hero buildings get a semantic (Holodeck-style) furnishing pass. Every other building uses our own procedural engine. | The owner's plan, confirmed by cost. Hero LLM cost is ≈ $0.05 a building; procedural costs $0. |
| I-2 | **Our engine keeps the floor plans in both tiers** (`src/smc/interiors/inference`). Holodeck's and ProcTHOR's own floor-plan stages are not used. | The houses are real footprints with real doors, windows, garages and storeys. Our engine already lays hallways, stairs, closets and utility rooms. ProcTHOR cannot (tested, 1.3). Holodeck invents a building from text. |
| I-3 | **Holodeck is used from object selection onward**, fed our rooms, doors and windows. It runs on **DeepSeek V4.1 Flash off-peak** through the OpenAI-compatible endpoint; **Qwen Flash** is the fallback. GPT-4o is not used. | Holodeck is Apache-2.0. Its LLM is a plain OpenAI client, so the base URL is the only change. The app already has a DeepSeek key (`/api/npc`). |
| I-4 | **ProcTHOR is not used as a generator.** Its Apache-2.0 rule tables are taken into our furnisher (`receptacles.json`, `placement-annotations.json`, `object-groups.json`, `asset_groups/`). | Its floor plans cannot describe our houses, and its objects exist only inside AI2-THOR's Unity build, so they can't be drawn in three.js. Its tables are the part that adds variety (1.3, 1.4). |
| I-5 | **ATISS is rejected.** | Its licence (NVIDIA Source Code License §3.3) allows use "only … non-commercially and with NVIDIA Processors". This Mac has no NVIDIA GPU, and its weights come from 3D-FRONT, which is also non-commercial. |
| I-6 | **One asset library for both tiers.** Objaverse objects (through Holodeck's 50,092 annotated objects) are filtered to CC-BY and CC0 only, decimated and compressed to GLB, and kept in the bucket. Poly Haven (CC0) supplies materials and HDRIs. Kiln makes what is missing. | One library means a hero room and an ordinary room look alike in quality. Licences are checked per object (1.5). |
| I-7 | **The procedural tier picks assets without an LLM.** Category, size and the household profile choose, with a seeded draw. Holodeck's CLIP features are precomputed once into an index on disk. | Deterministic, repeatable and free. Reruns give the same house. |
| I-8 | **BlenderProc is not adopted.** Hero lighting is baked with plain Blender scripts (`bpy`, Cycles), already used for the Poly Haven work, as lightmaps shipped with the hero GLB. | BlenderProc renders training images. The browser needs baked light in the GLB, and `bpy` does that directly without a GPL-3 pipeline to maintain. |
| I-9 | **Bake on this Mac overnight (Cycles on Metal), not on RunPod.** RunPod only if one bake takes over 20 min. | $0 against RunPod's hourly rate, which ran out twice in October. |
| I-10 | **Kiln (`instruktlabs/kiln`, MIT) is the tool for missing objects.** Examples are San Francisco items Objaverse lacks or gets wrong: cast-iron radiators, bay-window seats, built-in Edwardian cabinets, the city's shop fixtures. Assets stay as parametric source in the repo. | Tested: a parametric radiator rendered in 4 s to a 55 KB, 1,440-triangle GLB, offline with no key. The coding agent writes the program, so there's no extra API cost. |

### 1.2 What a hero building is

It is chosen by rule, not by hand. A building is a hero if any of these hold:

- the player can enter it as a business: a shop, restaurant, workshop or bank (the Marina has about 82);
- it is a civic place: school, courthouse, police station, clinic or library;
- it is the player's home, or the home of an NPC with a story role (a household in `social.mjs` or a career that brings the player there).

That is about 100–150 buildings in the Marina and about 5,000 citywide. Everything else (about
1,900 Marina houses) is procedural. When a building becomes a hero, its procedural layout is
kept as the fallback until the hero pass is accepted.

### 1.3 ProcTHOR, tested on Marina houses

ProcTHOR was installed from source (`allenai/procthor`, Apache-2.0). Its floor-plan step was run
on **73 real floors from 60 Marina houses**, taken from the engine's own stored layouts
(`docs/inferred-interiors/houses/sf-corridor`). Each floor's footprint was turned to its own axis
and laid on ProcTHOR's grid. ProcTHOR was asked for the same rooms our engine made on that floor.

| Measure | 1 m grid | 1.9 m grid (ProcTHOR's own scale) | Our engine |
|---|---|---|---|
| Floors it failed on | 0 of 73 | 0 of 73 | — |
| Time per floor | 42 ms | 22 ms | — |
| Footprint lost outside the grid | 2.4% | 5.9% | 0% (it works on the real polygon) |
| Error in room sizes (share of floor) | 5.7% | 5.8% | — |
| Smallest room, mean | 10.5 m² | 10.5 m² | — |
| Floor area in room kinds ProcTHOR cannot make | **28%** | **28%** | 0% |
| Floor covered by rooms | — | — | 94.5% |

What this means:

- **ProcTHOR knows four room kinds**: Bedroom, Bathroom, Kitchen and LivingRoom. Every Marina
  floor with a hallway, stair, closet or utility room loses those rooms: 73 hallways, 68 stairs,
  52 closets and 36 utility rooms in this sample, 28% of the floor area.
- **It has no stairs and no storeys.** Marina houses have two to four storeys over a garage.
- **Small rooms come out large.** A toilet becomes 2 grid cells, 7.2 m² at its own scale.
- **It never fails and it is fast**, but only because the grid is coarse.

The full house generator (furniture and small objects) needs AI2-THOR's Unity player. That
player is a 775 MB Intel build run under Rosetta, and every object it places exists only inside
that build. AI2-THOR has no export of its meshes to GLB, so a ProcTHOR house cannot be drawn in
the browser without remaking its 1,653 assets.

#### 1.3a ProcTHOR's full generator, run with its Unity player

The run used AI2-THOR 5.0.0's player, ProcTHOR-10K room specs and seed 42.

| House | Rooms | Floor | Objects, small ones included | Kinds | Time |
|---|---|---|---|---|---|
| 0 | bedroom, bathroom, kitchen, living | 106 m² | 101 | 53 | 11.4 s (first, includes start-up) |
| 1 | bedroom, bathroom | 34 m² | 23 | 15 | 2.1 s |
| 2 | kitchen, living | 51 m² | 51 | 38 | 2.8 s |

It furnishes at about **1 object per m²**, small things included: a tennis racquet by the bed,
the remote, fruit and vegetables on the counter. Our engine places **0.14 per m²**: a median 47
objects over a median 315 m² of rooms in 100 Marina houses. Every object it places is an id of
a Unity prefab (`Bed_26_1`, `Fridge_2`, `Potato_7`), with no mesh outside the player.

It needed undeclared Python packages to run (attrs, pandas, `moviepy<2`, networkx, scipy). Its
default "main" build has no Mac download; only the pip release's Intel build runs, under Rosetta.

**Verdict: ProcTHOR does not work for Kerbside interiors as a generator.** Its value is its
tables, which are free to use.

| Table | What it holds |
|---|---|
| `receptacles.json` | 26 receptacle kinds, and which small objects sit on each with probabilities: books on armchairs, fruit in bowls, an alarm clock on a nightstand |
| `placement-annotations.json` | 109 object types, with which rooms they appear in and how often they stand against a wall, in a corner or in the middle |
| `asset_groups/` | 19 groups that travel together: a dining table with 2–7 chairs, a desk with its chair, a double pillow |

### 1.4 The gap the tables fill

A sample of 100 stored Marina houses holds a median of **47 objects** per house, drawn from
**23 roles**. Most are beds, nightstands, dressers, sofas and fixtures. The only small things are
generic `counter_item` and `table_item` boxes. There are no:

- rugs, lamps, art, plants, curtains or mirrors;
- TVs, books, kitchenware or bathroom goods.

That missing variety is the biggest visible weakness in ordinary houses, and the procedural tier
fixes it at $0:

1. **Household profile from the seed.** Occupants and ages, a renter or an owner, and wealth
   from the existing `neighborhood_price_per_sqft`. Hobbies are one or two of about 20, such as a
   cyclist, musician, cook, gamer or reader. The existing style tier is kept.
2. **More roles.** Our furnisher gains about 60 roles from ProcTHOR's 109 types: wall art,
   lamps, rugs, plants, TV units, curtains, mirrors, coat racks, bins and so on. They are placed
   by its wall/corner/middle frequencies inside our existing clearance and door rules
   (`layout-rules.mjs`, `seating-check.mjs`).
3. **Small things by receptacle.** The `counter_item` and `table_item` boxes become real objects
   drawn from `receptacles.json`, weighted by the profile. A cook's kitchen gets more pans, a
   reader's living room more books.
4. **Assets by category and size** from the shared library (I-6), seeded per house.

**Target:** at least **0.5 objects per m²**, about 160 for the median Marina house (ProcTHOR
manages 1.0, ours today 0.14), from at least 60 roles. Two neighbouring houses of the same size
should share no more than 40% of their asset picks. Small things are drawn only in the interior
you are in (1.7), so the density costs nothing on the street.

### 1.5 The asset library and its licences

Holodeck's annotated set has 50,092 objects. It carries sizes, categories, and flags for where
each can stand (floor, wall, on another object, ceiling), but no licence. Each object's licence
was looked up in Objaverse's own records, using a sample of 10 of its 160 metadata shards (3,315
of Holodeck's objects):

| Licence | Share | Use |
|---|---|---|
| CC-BY | 91.6% | yes, credited in the asset manifest as `docs/interior-assets` already does |
| CC0 | 1.1% | yes |
| CC-BY-SA | 1.7% | no: share-alike would bind our changes to them |
| CC-BY-NC, CC-BY-NC-SA | 5.6% | no: non-commercial |

So **about 93% are usable**. Of the furniture-like objects in the sample, 419 of 455 are usable.

Face counts run from a median of 7,628 to over 268,000 for one object in ten. Every object goes
through one import step before it enters the library:

- simplified to at most 20,000 triangles for furniture and 3,000 for small things (meshopt);
- textures as KTX2 at no more than 1K, or 2K for large surfaces;
- scaled to its annotated size and stood on its base;
- given a `furnishing:<role>` body entry, so the physics and colliders know it (doc 80).

The library is about **2,000 curated objects**, roughly 0.8 GB in the bucket. Storage is
pennies a month.

### 1.6 Hero pipeline, step by step

1. Our engine lays the floors, rooms, doors, windows and stairs, as today.
2. Holodeck's object selection and constraint stages run once per room. Their input is our room
   polygon, its doors and windows, the building's business or household, and Opus's storefront
   reading where there is one (doc 69).
3. Holodeck's DFS solver places the objects in our room polygon. Doors and windows are
   obstacles, and our clearance rules (`clearWays`, 0.9 m) run after it.
4. Assets come from the shared library. If nothing fits, a Kiln program is written once and
   kept in the repo.
5. Blender bakes the lightmaps. The hero GLB and its lightmaps are written to the store under
   `interiors/hero/…`.
6. The existing acceptance checks run: `seating-check`, layout rules and `interiorFitsShell`.
   A hero that fails falls back to procedural.

| Cost per hero | |
|---|---|
| LLM | about 30 calls, about 60k tokens in and 25k out: **≈ $0.05** at peak, half that off-peak. This is estimated from Holodeck's prompt sizes and call count; the first 10 runs are metered. |
| Bake | $0 on this Mac |
| Storage | about 5 MB |

That is **about $7 for the Marina's heroes and about $250 citywide**.

**Gate:** if 10 metered heroes average over $0.15, switch to Qwen Flash.

### 1.7 Drawing one detailed interior at a time

This matches the owner's goal.

- **Only the interior you are in, or at the door of, is drawn at hero or full detail.** Its
  limits are 300k triangles, 64 MB of GPU textures, and lightmaps on.
- **Interiors seen through windows** use the procedural tier's low form: the same layout, small
  objects dropped, no lightmaps. This keeps the rule that real rooms are behind the glass, never
  shader fakes (see "Real rooms through windows").
- **Loading a hero is time-sliced** and its shaders are prepared before you step in, through the
  module 27 compile gate. The freeze work (docs 76, 88) showed a single unsliced load costs
  0.5–2 s frames.
- **The Quest headset** keeps the procedural tier only.

### 1.8 Order of work

1. Curate the asset library (I-6) and pass the import step.
2. Bring ProcTHOR's tables and household profiles into the furnisher (1.4). Rerun the Marina
   houses as `interiors/v3` and measure against the 1.4 target.
3. Adapt Holodeck: our rooms in, DeepSeek base URL, library retrieval. Run 10 Marina restaurants
   as metered heroes.
4. Add the Blender bake and the hero loading path in the page.
5. Fill the remaining hero gaps with Kiln as they are found.

---

## Part 2 — Physics

### 2.1 What the report gets right, checked in the code

| Report item | What the code does today | Verdict |
|---|---|---|
| P0.1 one body definition | `docs/city/bodies.mjs` already turns every archetype, furnishing, item, vehicle, wall and person into one body: mass, size, hold, layers and section (doc 80). There is no moving state: no velocity, orientation or contact events. | Half done. Only the moving state is missing. |
| P0.2 persistent damage | Only things that go "down" or "gone" reach the server, as a `strike` into `world.damage`, mended after some hours (view.mjs `crashInto`). Wall cracks and holes, leaning poles, pushed or tipped furniture, felled trees and scratches are all drawn in the page only, and vanish on reload or for another player. Collisions send no damage command (`mechanics-collide.mjs`). | Correct, and the most valuable fix. |
| P0.3 collision chains | `walkerMeets` shoves, tips or rocks one holder and never pushes a thing into another. There is no solver. | Correct. |
| P0.4 interior = exterior collision | Furnishings are solid boxes in the shared collider index (`object-catalogue.mjs`). The city's shop rooms are held by their plan (`canWalkStore`), a different system. | Mostly correct. Two systems for rooms. |
| P0.5 browser = Unreal | Unreal has **static collision only** (`tools/unreal/setup_world.py`: Chaos static triangle collision, `set_simulate_physics(False)`, catalogue friction). It has no moving bodies and no material laws. | Two simulations can't be compared. Outcomes must be shared instead (P-5). |

### 2.2 Decisions

| # | Decision | Why |
|---|---|---|
| P-1 | **Rapier (`@dimforge/rapier3d-compat`, Apache-2.0) is the browser's moving-body solver.** Jolt is not adopted. | Tested below: it passes every report scenario, matched itself exactly across two runs, is 0.77 MB gzipped against Jolt's 0.91 MB, and has snapshot and restore. |
| P-2 | **`bodies.mjs` and the material laws (doc 62) stay the one judge of what a meeting does.** Rapier only moves things. Its contact impulses go to `meet` or `walkInto`, which decide dented, cracked, broken, tipped or shed. | Keeps the tested material work (35/38 on the holdout) and gives one law for both runtimes. |
| P-3 | **Rapier only holds a ring round the player.** Fixed colliders within about 30 m, at most 2,000. Moving bodies are only loose or knocked things that are awake, at most 100. It steps at 30 Hz with sleeping on. | Measured: 2,000 fixed and 100 moving cost 0.4–0.8 ms a step. The whole district (20,000 fixed) costs 4–9 ms, which the frame cannot afford (doc 88). |
| P-4 | **One damage record on the server for every lasting change.** For each object key: state (`marked`, `cracked`, `breached`, `leaning`, `moved`, `down`, `gone`), its pose if moved, its marks (decal ids and places), when, and by whom. The page sends it and the server keeps it. Each kind is mended on its own clock: public works for street furniture and walls, owners for furniture, never for a felled tree without replanting. | It is the report's P0.2. It extends `world.damage` (it already holds `broken` and mend timers) rather than adding a new store. |
| P-5 | **Unreal replays outcomes, not simulations.** It reads the same catalogue (as now) and the server's damage records, and draws each state. Moving bodies in Unreal use Chaos with the catalogue's mass and friction, for feel only. Agreement is tested on outcome classes, not positions. | Rapier and Chaos will never match to the millimetre, and need not. The outcome, as the server keeps it, is what both players see. |
| P-6 | **Shared scenario file.** A list of staged meetings, each with an expected class: held, slid, moved, tipped, cracked, breached, broke or down. It runs in Node (Rapier plus `bodies.mjs`) in CI, and in Unreal automation (`tools/unreal/check_automation.py`). | The report's acceptance list as a test that both runtimes run. |
| P-7 | **The city's shop rooms join the collider index.** Their fixtures become colliders like any furnishing, and `canWalkStore` becomes a check rather than the wall. | Removes the second system (P0.4). |

### 2.3 The report's scenarios, run in Rapier on this Mac

| Scenario | Result | Pass |
|---|---|---|
| Crate into crate into crate: three 20 kg crates, the first at 4 m/s | Peak speeds 3.9, 2.0 and 1.1 m/s, so momentum went through all three, and all came to rest | yes |
| A 20 kg box on a 20° slope | Friction 0.3: slid 2.66 m. Friction 0.5: held, 1 cm. tan 20° = 0.36, so this is right. | yes |
| A 0.2 m ball at 25 m/s at a 10 cm interior wall | Stopped at the wall, with or without continuous collision checking | yes |
| The same 200-crate scene run twice | Identical to 6 decimals | yes |
| Cost per step, 30 Hz | 2,000 fixed + 100 moving: 0.40–0.84 ms. 500 + 20: 0.09–0.14 ms. 20,000 fixed: 3.9–8.9 ms. | within P-3 limits |

Not yet tested: car into a railing, player into glass, and save and reload. They need P-2 and
P-4 in place, and become the first entries of the scenario file (P-6).

### 2.4 Order of work

1. **Damage record (P-4).** Do this first, because it makes what already exists last: wall
   cracks and holes, leans, felled trees, moved furniture, marks.
2. **Rapier ring (P-1, P-3)** for loose things and furniture. `walkerMeets` and `crashInto` hand
   their impulses to the solver, and its contacts go back to `bodies.mjs` (P-2).
3. **Shop rooms into the collider index (P-7).**
4. **Scenario file in CI (P-6).** Then Unreal reads the damage records (P-5).

---

## Rejected, and why

| Item | Reason |
|---|---|
| ATISS | Licence: non-commercial, NVIDIA hardware only, and 3D-FRONT weights that are also non-commercial |
| ProcTHOR as a generator | 4 room kinds, no stairs or storeys, 28% of Marina floor area unrepresentable, and objects only inside a Unity build |
| Holodeck's floor-plan, wall, door and window stages | They invent a building; ours are measured |
| GPT-4o for Holodeck | DeepSeek or Qwen does the same job for a fraction of the price |
| BlenderProc | A training-image renderer. Plain `bpy` bakes what the browser needs. |
| A new rigid-body solver written from scratch | Rapier already passes the scenarios |
| Matching browser and Unreal simulations | Impossible across solvers; outcomes are shared instead |
| An AI generating each object's geometry | Agreed with the report: the AI selects and arranges; Kiln programs are written once and kept |

Note: Kiln's "Holodeck worlds" site (`holodeck.kilnstudio.tools`) is Kiln's own viewer, not
AI2's Holodeck.

## Tests behind this plan (scratch, not in the repo)

- ProcTHOR floor plans on 73 Marina floors: `fp_test.py` against
  `docs/inferred-interiors/houses/sf-corridor`.
- ProcTHOR full generator: `t1.py`, three houses with the AI2-THOR 5.0.0 player (1.3a).
- Holodeck licence mix: its `annotations.json.gz` (2023_09_23) joined to 10 Objaverse metadata
  shards.
- Rapier: `rapier_p0.mjs` and `rapier_budget.mjs`, with `@dimforge/rapier3d-compat` 0.14.0 on Node.
- Kiln 1.10.1: a parametric radiator rendered offline.
- Prices, Nov 2026: DeepSeek V4.1 Flash $0.30 in and $1.20 out per million tokens (half
  off-peak); Qwen-Plus $0.40 / $1.20; Qwen3.8 Flash about $0.14 / $0.42.
