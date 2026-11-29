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
