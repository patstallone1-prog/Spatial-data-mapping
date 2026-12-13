# Assets: real vehicles, tableware, menus, uniforms, the ambulance, street trees, 2026-11-28

Party 4 of the overhaul (branch `claude/ov-assets`). Every item below is in the game with its
licence recorded beside the files; what was checked, and how, is listed under each.

## No hand-made vehicles

The Kenney car kit (`docs/city/models/kenney/`) and the crash debris built from its parts are
deleted. Every vehicle kind the city draws (sedan, hatchback, suv, pickup, van, bus, taxi, patrol,
ambulance, tow truck) resolves to an imported model through `fleetParts`
(`docs/city/vehicles.mjs`). The taxi is the imported Hyundai Sonata in a San Francisco cab livery
with a roof sign; the patrol car is the same Sonata in a black-and-white patrol livery (a real
sedan, not a toy). `tests/city_car_models.test.mjs` asserts that every kind resolves to an
imported model and that no code path builds a body of its own. `debrisAt` is a no-op.

## The ambulance

A Ford E-450 type III ambulance (377iq, CGTrader, "Royalty Free License (no AI)",
https://www.cgtrader.com/free-3d-models/vehicle/truck/quebec-ambulance), converted like the other
cars (`scripts/blender_city_cars.py`, `scripts/build_city_cars.mjs --only e450`):

| tier | triangles | bytes |
|---|---|---|
| full | 54,626 | 486,960 |
| npc | 9,004 | 89,352 |
| mid | 1,614 | 19,600 |

Measured 2.584 m wide, 2.665 m tall and 7.0 m long (`VEHICLE_DIMS.ambulance`).
`AMBULANCE_LAYOUT` (vehicles.mjs) places its back doors and six warning lamps (the cab's light
bar and the box's four corner lamps), from the model's bounds.

The call (`docs/city/crash-scene.mjs`) plays in this order:

1. Someone rings (5 s after the crash).
2. The ambulance comes by road from a few blocks off, with its lamps flashing in turn.
3. It pulls up. The two crew are people of the crowd in the paramedics' dark blue
   (`wardrobe.mjs DUTY.paramedic`). They walk from the cab doors to the casualty and kneel to
   them (Crouch) for 8 s, then walk back as the back doors swing open.
4. They carry the stretcher out and load each casualty in turn.
5. One of them climbs in. The other shuts the doors and walks round to the cab.
6. It leaves.

`tests/city_ambulance_crew.test.mjs` plays a whole call on a straight street and checks that
order. The lamps light while it comes, nobody is out before it pulls up, the crew kneel by the
casualty, carry the stretcher and shut the doors, and the casualty is cleared.

### You, hit by a car

When a car hits you hard enough for hospital (the pedestrian bands of `rules.json harm`: severity
3 and over), or your health runs out, `world.mjs cmd_collision` admits you
(`docs/city/hospital.mjs W.admit`). You are not fainted home.

On the page (`docs/city/player-casualty.mjs`):

- You lie on your back where you fell, with the controls taken.
- You are one of the scene's casualties (id `"you"`). The ambulance comes for you, and the crew
  lift you onto the stretcher and in.
- Then `hospital_stay` tells the stay by severity: hours or days in hospital, what was done, and
  your health part mended.
- The bill goes to the driver's insurer for a car (to you otherwise). You also get the weeks of
  mending still to go.
- You are let out at the door of the nearest clinic.

If no ambulance can come (no way in), you are taken after 75 s. `kerbsideCity().hurtDrill(speed)`
plays it. `tests/city_hospital.test.mjs` covers both sides.

### Watched in the Marina

Run2 (`build/checks/run_b.sh`): you hit at the spawn point and a stranger hurt beside you, one
frame every 2.8 s with the scene's state (`build/checks/run2/ambulance`):

- The call is made (5 s), and the ambulance comes about 1.2 km by road (about 50 s). It pulls up
  12 m from you, in the street.
- The two crew walk out, kneel to you for 8 s, walk back, and come with the stretcher. You are
  carried in, then the stranger. The doors are shut, one walks round to the cab, and it leaves.
- You come round at the door of the nearest clinic, told "2 days in hospital (broken leg)" with
  the story, the bill (the driver's insurer) and the mending to go.

Two faults were found and fixed:

1. The crew stood over you when they should have knelt. The crowd never read a person's `move`;
   `crowdMoveFor` now plays it.
2. The walker's ring (a child of the avatar) stood on end when you were laid down. It is now
   hidden while you lie.

Both fixes are covered by tests (`city_ambulance_crew`, `city_hospital`), not yet by a second
look in the Marina.

## Plate and bowl

Two imported models, sized to a 27 cm dinner plate and a 16 cm bowl, in three tiers
(`scripts/build_city_tableware.mjs`):

- `ware-plate.glb`, 76.9 KB, 2,044 / 408 / 102 triangles: "Gibson Ceramic Dinnerware" by STOLAS,
  CGTrader "Royalty Free License (no AI)".
- `ware-bowl.glb`, 27.5 KB, 2,580 / 644 / 160 triangles: "Free Ceramic Bowl" by ohsoorange10,
  CGTrader "Custom License: CC0."

The profile, the well and the inside of each are measured from the model. `rules.json` items
`plate` and `bowl` are ceramic, with mass (0.55 / 0.45 kg), size, wall thickness and a hold. They
break into `ceramic_shards`. `makeDish` lays food on them (`tableware.mjs useImportedWare`).

## Menus

Each restaurant kind has its own menu (`tools/build_menus.py`), with 20 new dishes and their
recipes (`tools/build_kitchen_rules.py`). Every food and drink item has:

- `serve`: "pack", "table" or "hand".
- `vessel`: "plate", "bowl", "cup" or null.

Soups and salads come in a bowl. Prices are by tier. The generic restaurant is a place's menu only
where nothing else there cooks (`storesAt` `fallback`). `tests/city_menus.test.mjs` checks all of
this.

## Uniforms

Officers are crowd people dressed by `wardrobe.mjs DUTY.police`:

- A dark navy shirt and trousers (the work suit; the long-trousered suit on the women's bodies,
  never shorts) and a navy cap.
- `docs/city/duty-gear.mjs` adds a duty belt round the waist (buckle, holster on the right hip,
  radio on the left), a gold badge on the left breast and block-letter "POLICE" across the back.
  The gear is drawn with the crowd's phone material, so it needs no shader of its own.

Pictures: `build/checks/uniforms/front.png` and `back.png` (crowd sheet, `?store=1&roles=police,paramedic`).

## The arrest, watched

The arrest was watched in the Marina (`kerbsideCity().arrestDrill()`, one frame every 0.6 s, with
the police state beside each: `build/checks/run1/arrest`). The officer's grab, the walk to the
wall, the hands on it and the cuffs went as written. One fault was found and fixed:

- The car called to an arrest stood 4 m off on a diagonal (yaw 0, wherever that fell). In the
  Marina it stood on the pavement, its nose in a shop front, and the walk to its back door ran into
  the wall: the escort stood still for 13 s until its 20 s timeout. `police.mjs carFromKerb` now
  pulls it up at the kerb nearest you (the page's `kerbAt`, passed as `kerbNear`), its right side
  to the kerb and its back door level with you (`tests/city_arrest_car.test.mjs`).

The same run showed a fault in the check, not the game: the arrest was still going when the
ambulance check began, and its end (home, released) moved you 42 m off the scene. The check now
lets the arrest finish first.

## Street trees

Three Poly Haven models (CC0), drawn in place of the code-built street, broad and columnar kinds.
Palms and conifers stay code-built. CGTrader was not signed in (see the board's
`needs-owner.md`).

| id | Poly Haven model | stands for |
|---|---|---|
| round | jacaranda_tree | plane, magnolia, fig, acacia, gum |
| gnarled | island_tree_01 | olive, Victorian box, bottlebrush, strawberry tree |
| slender | tree_small_02 | Brisbane box, water gum, pear, ginkgo; every thin pavement |

`scripts/blender_city_trees.py` builds each tree:

- The trunk and branches are decimated, unwrapped, and the original's colour and relief baked
  onto them (colour and normal map).
- The leaves are cards, one where a cell of the crown holds leaves. The cards use the city's own
  leaf texture, tinted the model's green, so there is no new leaf texture.

`scripts/build_city_trees.mjs` writes `docs/nature/trees/`. `docs/street-trees.mjs` chooses each
tree's model, in this order:

1. A thin pavement (an opening two feet across or less) gets the slender tree.
2. A known genus gets the closest form.
3. Otherwise, the tree gets the model nearest its height.

Module 17 loads the models. Module 18 sorts the trees with `kindFor`.

| id | file | near triangles (bark + cards) | far triangles | bark textures |
|---|---|---|---|---|
| round | 175 KB | 3,824 (2,657 + 1,167) | 841 | 256 px colour + 256 px normal, WebP |
| gnarled | 111 KB | 1,428 (1,028 + 400) | 361 | 256 + 256 |
| slender | 123 KB | 1,407 (899 + 508) | 523 | 256 + 256 |

The leaves use the city's own 1024 px leaf card (no new leaf texture).

The first build (512 px bark, 3,315 and 2,710 near triangles for gnarled and slender) raised the
trees' memory in the Marina by about 7.8 MB over the code-built kinds (run1). Most of that was
the bark textures (3 x 512x256 colour + normal, 4.2 MB) and a clone of the near tier per near
tree. The rebuild quarters the bark and halves gnarled and slender. A collapse that stalls on
loose twigs is now pruned and collapsed again (`decimated`, within `--slack` of the target). The
jacaranda keeps its one-pass collapse (`--slack 1.6`): a second pass thinned its stems to slivers.

### Their memory in the Marina

Measured by surface (`build/checks/trees/treemem.js`) in the same Marina run as the brief's
measurements:

| run | tree geometry | tree textures | of which near-tier copies (46) |
|---|---|---|---|
| run1, first build | 7.77 MB | 19.35 MB | 7.26 MB |
| run2, lighter build | 5.25 MB | 16.21 MB | 4.76 MB |
| run3, + compact copies | 3.72 MB | 16.21 MB | 3.25 MB |

The textures include the city's 1024 px leaf card and the palm and conifer bark, which were there
before. The models add 2.1 MB of bark (three 256 px colour + normal).

The code-built kinds they replace would cost, by the same measure:

- about 0.22 MB of instanced geometry (the models: 0.11 MB);
- about 1.8 MB of near copies (46 trees at about 39 KB each; the models: 3.25 MB);
- no textures of their own.

So the trees still cost about 3.4 MB more than the code-built kinds (down from about 11 MB in the
first build). The brief's "must not rise" is not met yet. Dropping the bark normal maps (1 MB) or
halving the round tree's near tier would be the next steps.

### Pavement widths

At the 639 surveyed trees within 400 m of the spawn point, from the kerb (`kerbAt`) to the
building line (`wallSegmentsNear`), in 0.5 m bins: most are 2.5 to 5.5 m; 47 are under 2 m
(thin: the slender tree); 98 have no wall within reach and 4 no kerb.

How they were made: gnarled and slender `--near 900 --far 300 --cells 9 --bake 256`; round
`--near 1800 --far 300 --prune 0.09 --slack 1.6 --bake 256`; then
`build_city_trees.mjs --bark 256 --normal 256`. Pictures:
`build/checks/trees/after-all.png` (tree sheet: near tier in front, far behind).

## Shop shelving and what stands on it (2026-12-13)

The shelving in a shop's room was boxes: white uprights and boards, and a coloured box for every
product (eight colours). It is now three Poly Haven models (CC0), and the products are the shop's
own, from the object lab's models.

| id | Poly Haven model | author | stands for | triangles | file |
|---|---|---|---|---|---|
| gondola | [worn_metal_rack](https://polyhaven.com/a/worn_metal_rack) | Luca B | the aisle units, open to both sides | 752 (of 6,372) | 41.5 KB |
| wall-shelf | [steel_frame_shelves_01](https://polyhaven.com/a/steel_frame_shelves_01) | James Ray Cock | units down the walls, across the back, in the stock room, a chemist's dispensary | 620 (of 4,348) | 28.2 KB |
| bookcase | [wooden_bookshelf_worn](https://polyhaven.com/a/wooden_bookshelf_worn) | Ulan Cabanilla | a bookshop's, gift shop's and gallery's shelves | 700 (of 10,106) | 54.8 KB |

All CC0-1.0; the record is `docs/city/models/store/models.json`. Each has one material and one
512 px WebP colour picture (no normal or roughness maps), no normals (drawn flat-shaded), and is
meshopt-compressed. The rack is a rusted one from a lighthouse store: its picture is lightened and
greyed, so a shop's is the same rack kept clean. `tools/dev/build_store_shelves.mjs` makes them
(gltf-transform and meshoptimizer; no Blender) and measures where each model's boards are.

How they are drawn (`docs/city/shelf-kit.mjs`, `store-room.mjs`): one instanced mesh a model a
room. A fixture is cut into units near the model's own width (a 2.4 m aisle unit is two racks)
and each unit is stretched to its place. A room is built with the models or, until they have
loaded, with box shelving, and stays as built; the rooms seen through shop windows wait for the
three files (once).

What stands on them (`shelf-stock.mjs`): every trade's shelving now has shelf slots on the
models' boards, as a grocer's had. A grocer's and a corner store's are faced in full as before.
Any other trade shows a short range (`STORE_STOCK`): at most 8 products, 300 in the room, 6 of
one on one board, none whose lowest model is over 260 triangles. The first three are the trade's
first wares, the rest those that fill a shelf for the fewest triangles. The three boards across
the back with a run of every modelled ware at its near tier are gone from fitted rooms. A shop
with nothing modelled to show (a bank, a shoe shop) keeps the coloured stand-ins, on the models'
boards. The supermarket's own gondolas (`grocery-room.mjs`) are unchanged.

### What it costs

`node tools/dev/store_room_budget.mjs` counts a room's draw calls and triangles from its plan
(fixtures and stock; not the shell, sign and lamps). Rooms 8 x 12 m:

| room | | draw calls | triangles | of which stock |
|---|---|---|---|---|
| pharmacy | before | 19 | 7,188 | none (coloured boxes) |
| pharmacy | after | 19 | 60,200 | 252 products, 49,392 |
| hardware | before | 52 | 93,245 | 56 at the near tier, 86,969 |
| hardware | after | 21 | 49,970 | 292 products, 37,446 |

Draw calls do not rise. Triangles fall where a shop had the near-tier back wall (hardware,
books, general, electronics, corner stores) and rise where it had no real stock at all: a
product's lowest model is about 200 triangles and a coloured box was 12. The shelf units
themselves are 10,808 triangles in that pharmacy (16 units) against 7,152 for its box shelving
with stand-ins. `STORE_STOCK.cap` and `.per` are the levers; a 60-triangle shelf tier for the
products would be the real saving.
