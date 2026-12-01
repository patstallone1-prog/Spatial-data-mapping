# 90 — Dressed interiors and the physics ring (what was built from plan 89)

Plan 89 set the decisions. This page records what was built, the numbers it was held to, and
how to run it. Branch `claude/interiors-physics-1201`.

## Part 1 — Physics

### 1.1 The ring (P-3): `docs/city/physics-ring.mjs`

Rapier (`docs/vendor/rapier3d-compat-0.14.0.mjs`, Apache-2.0) only moves things. `bodies.mjs`
still decides what a meeting does (P-2).

| Parameter | Value | Why |
|---|---|---|
| `hz` | 30 steps a second, at most 3 a frame | plan 89, P-3 |
| `reach_m` | 30 m of fixed colliders round the push | plan 89, P-3 |
| `max_static` | 2,000 (nearest kept past that) | measured 0.4–0.8 ms a step |
| `max_dynamic` | 100 moving bodies | plan 89, P-3 |
| `gravity` | −9.81 m/s² | |
| `mu` | 0.45 (catalogue friction where the thing has its own) | |
| `restitution` | 0.05 | furniture does not bounce |
| `rest_mps`, `rest_rad_s` | 0.04 m/s, 0.06 rad/s | below both for `settle_ms` = asleep |
| `settle_ms` | 500 | |
| `give_up_ms` | 6,000 | a body still moving is settled where it is |
| `tip_at` | 0.85 of the tip speed | a struck tall thing goes over |
| walls | 3 m high, 0.12 m thick cuboids from `wallSegments` | |

- A push takes a slide speed from the distance the meeting asked for,
  `sqrt(2·mu·g·d)`, or a tip speed from the thing's shape.
- Fixed things are boxes where their outline is a rectangle, about 7 times cheaper to make;
  any other outline is a convex hull. Each spans its low to its high.
- Moving things are cuboids on their holder box.
- When everything sleeps, the ring is torn down. Each body's start, distance moved, tilt and
  final pose are reported.

Tests (`tests/physics_ring.test.mjs`):

- The shared scenario file (`docs/city/physics-scenarios.json`, P-6) runs in CI: a slide, a
  chain push, a wall stop, a bookcase tip, and a post stopping a slide.
- A ring of 1,900 fixed and 60 moving bodies builds in under 40 ms (6.7 ms on the Mac) and steps in under 8 ms.

### 1.2 Persistence (P-4, P-5): `docs/city/world-changes.mjs`, `cmd_world_change`

- Whatever moved, leaned, went down, broke through or cracked is sent as a `world_change`.
  This covers furniture (`furn:<house>:<object>`, its pose in the room frame), instanced
  things, whole things, merged runs and wall faces.
- The city server keeps the change. Every player's page puts it back (`applyChanges`) until
  the thing is mended.
- Unreal replays the same records (`tools/unreal/apply_world_changes.py`): lay, place, hole
  and decal, converted to Unreal's axes.

### 1.3 Shop rooms in the collider index (P-7)

Every fixture in `store-room.mjs` has a holder (`fixed: true`). Walking into one rocks it or
blocks you, through the same law as any furnishing.

### 1.4 The street rules asked for with it

- **Drivers.** No car or bike moves without its driver seated. Each driver sits from the
  model's own windscreen line, which fixes the rider floating out of the van window.
- **Injured NPCs.** An injured NPC is billed for the hospital (`npc_treated`). Once they have
  been off screen and away from the camera for 2 s, and are more than a click away, they are
  healed and put back on their path.
- **Rejoining the day.** An NPC who has fallen behind its route, and would otherwise have
  jumped forward, rejoins out of sight past the reality-lock ring. It comes in behind, or
  level with a different heading, and never ahead (where it would freeze).

### 1.5 House shells

- Walls have their thickness. Wall ends overlap at corners, so there are no gaps.
- Ceilings and the sub-floor are slabs with stair holes.
- Each room's floor runs 5 cm out under its walls, so no crack shows the void beneath.

## Part 2 — Dressed interiors

### 2.1 The library: `docs/interior-assets/library.json`

Built by `tools/interiors/objaverse_library.py` with these stages: licences, select, fetch,
publish.

- **Sources.** 534 assets for 80 roles:
  - Holodeck's annotated Objaverse objects (504 CC-BY-4.0, 19 CC0). Each one is credited in
    its `attribution`.
  - 11 Kiln programs (`tools/interiors/kiln/*.js`, plan I-10) for what Objaverse lacks or does
    badly: towel, coat rack, shoe rack, pet bed, knife block, remote, clothes dryer, rug,
    closet rail, clothes rack and mannequin.
- **Normalising** (`normalize_glb.mjs`). Each object is turned so its front faces +z. This uses
  minus Holodeck's angle, which was checked on every turned seat. It is then scaled to its
  annotated height, grounded, cut to 20,000 triangles, given WebP textures and quantized.
- **Size and serving.** About 207 MB in total. Served from the store at
  `/store/interior-library/<stamp>/`.
- **Price tier.** The library has no prices. Each asset gets a tier from its annotation words
  ("elegant", "leather" → premium; "plain", "plastic" → economy). Without such words, it is
  ranked by model size within its role. A neighbourhood's allowance then draws dearer or
  cheaper pieces.

### 2.2 Dressing: `src/smc/interiors/inference/dressing.py`

The essentials are laid first, by the engine as before. Then every room is dressed:

- **Floor and walls.** Rugs lie flat under the furniture (`floor_cover`). Pictures, mirrors and
  clocks hang on clear walls (`wall`), away from doors, windows and anything at that height.
  Every room has a ceiling light, or a grid of them in large rooms (`ceiling`).
- **Small things.** Cushions and bears sit on sofas and beds (`seat`). Small things go on
  surfaces, using ProcTHOR's receptacle table (`data/procthor_receptacles.json`, Apache-2.0).
- **Households.** Each house draws a household from 10 traits (reader, cook, plants, music,
  kids, pets, work-from-home…). This changes what is out, so the same footprint is not the
  same house twice.
- **Picks.** The library is drawn by a seed per house among the 6 best fits. Furniture keeps one
  design through a house. Decor mixes.
- **Business rooms.** Restaurants and shops are dressed by trade (`dress_existing`): dining
  rooms and bars, the professional kitchen, sales floors (racks and mannequins only for
  apparel), stockrooms, and toilets. Seating envelopes, checkout queues and every seat's
  approach are kept clear.

### 2.3 The hero pass: `src/smc/interiors/inference/hero.py`

Holodeck's object-selection and constraint step is cut to one call per room.

- **Model.** DeepSeek V4.1 Flash through OpenRouter, with Qwen Flash as the fallback. Reasoning
  is off.
- **Input and output.** The model is given our room, its doors and windows, and what is
  already in it. It chooses roles, counts, descriptions and what sits on what.
- **Placement.** Our placer places the objects. The library asset nearest each description is
  drawn.
- **When it runs.** Only on the layout the engine keeps (`_FINAL`), never on the candidates.
  If the result fails validation, the procedural layout stands, and `ledger.jsonl` records why.
- **Cache.** Answers are cached by prompt in `build/interior-heroes/cache`.
- **Cost.** About $0.0007 and 3 s a room. A ten-room house costs about $0.006.
- **Turning it on.** Heroes are named by `KERBSIDE_HERO_IDS` (ids, or `*`).

### 2.4 Measured

| | Before | Dressed |
|---|---|---|
| Lab houses, objects per m² | ~0.15 | 0.35–0.96 (all 16 valid) |
| Lab houses, kinds of thing | ~20 | 44–60 per house, 67 across the set |
| Neighbours sharing a pick | — | 18–55% |
| Restaurants, kinds of thing | 21 | 29–35, 42 with the hero pass, at 0.55–0.87 per m² |
| Hero house osm-407852081 | — | 145 objects, 43 kinds, 10 rooms chosen by the model, $0.006 |

**Restaurants and shops: yes.**

- Restaurants dress with their trade and pass the restaurant validator.
- Shops pass the store validator once queue zones are kept clear.
- Salons, barbers, jewellers and laundries are dressed too (`dress_business`). Their validator
  now treats only standing things as obstacles. A Chestnut nail bar went from 11–20 objects
  to 41–61.

The one limit is the shop engine: a few unusual stores (two entrances, two parking levels)
were already hard to fit, and dressing does not change that.

## Part 3 — Running it

- **Homes, a list of ids:**
  `run_interior_engine.py --homes --regions sf-corridor --ids-file ids.json --store $KERBSIDE_PUBLIC_STORE --prefix interiors/v3 --keep-older --workers 3`
- **Shops and restaurants in a bbox:**
  `run_shop_interiors.py --out build/shop-run-v3 --bbox=W,S,E,N --store $KERBSIDE_PUBLIC_STORE --prefix interiors/v3 --keep-older`
- **`--keep-older`.** This rerun only adds. A building it does not accept keeps its v2 or v1
  rooms instead of being retired.
- **What the page reads.** It reads `interiors/v3`, then `interiors/v2`, then `interiors`.

### 3.1 The first blocks (2026-11-30, from the Mac)

**Homes.** All 100 homes on Avila Street, Alhambra Street and Toledo Way were run. The 43 on
Avila were heroes.

- 76 were accepted and are in `interiors/v3`: 33 on Avila (every one a hero), 20 on
  Alhambra and 23 on Toledo.
- The run took 1,347 s with 3 workers, sharing the CPU with the shop run and the tests.
- Homes average 190 objects and 51 kinds.
- The 24 misses are the engine's existing layout failures, the same with dressing off (dining
  set, bed or sink not reachable in narrow rooms). They keep their v2 rooms.

**Chestnut Street and Lombard Street, Scott Street to Fillmore Street.**

- 36 of 41 venues were accepted: 30 of 33 restaurants, 1 of 2 stores and 5 of 6 salons.
- The run took 629 s with 3 workers, all of them heroes.
- 14 venues kept the model's choice. For 22, the hero layout failed validation, so the
  procedural dressing stands.
- The misses fail on the footprint (no WC, entrance outside the customer area, a GEOS topology
  error), before any dressing.

**Hero cost:** 447 rooms asked, $0.30 in all, about 5 s a room.

**The whole Marina from the Mac:** 2,954 eligible homes and about 76 venues.

| | Measured here | Whole Marina, 3 workers | 6 workers (overnight) |
|---|---|---|---|
| Homes | 13.5 s a home | about 11 h | about 6–7 h |
| Venues | 15 s a venue | about 20 min | about 12 min |
| Hero, every room | $0.0067 a home | about $20 | — |

Disk use is small (batches go to the store as they finish; 8 MB of local working files for
these blocks). The runner holds a batch while less than 1.5 GB is free.
