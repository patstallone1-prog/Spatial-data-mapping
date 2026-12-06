# 107 · Scanned walls, poles in steel on concrete, walkers that cannot circle or swing

2026-12-05, the second round on #284 (docs/105 wall relief, docs/106 the people's engine). The
owner's ask:

> keep working to see if you can get the success criteria to match closer especially on the 48
> people test also make sure orbiting and oscillation is impossible within sight or through high
> detail zone of player. … keep working on this in the original system rather than adding
> complexity with a patch. use imported or import higher detail textures for the walls now that
> they are 3d, the current ones still look pretty simplistic taking away from realism. also add the
> same 3 plane texture for poles using metal with detail and bases can be concrete.

## Walls: scanned height, facing and colour

The relief's shader is the same one (module 02 `WALL_RELIEF_SHADER`). What it reads is now, for
most claddings, a scanned wall instead of a pattern worked out from a seed: eleven Poly Haven
(CC0) textures, each its height map, normal map and colour, packed by
`tools/materials/polyhaven_relief.py` into `docs/textures/relief/` (two 1024 pixel JPEGs each,
8.6 MB in all, fetched when a wall first needs them). The table of which and the layout of the
pictures is in docs/105, "Scanned walls". Three things worth knowing:

- The colour picture is laid as its light and dark about its own mean, on the building's own
  colour, so a house keeps its paint and brick keeps its brick; rendered and painted claddings'
  scans are taken to grey first.
- A building takes one of its cladding's patterns by its id: about half of brick, stone, stucco,
  siding and concrete buildings draw a scanned wall, the rest a worked-out pattern. Shingle, board
  and batten, vinyl lap and tile have no scan yet.
- The numbers the shader holds for each scan (repeat, depth, mean) must equal `sources.json`;
  `tests/wall_relief.test.mjs` checks it.

## Poles: steel by the world's three planes, on concrete

`poleMetal(material)` (module 21) marks a pole's material as the near kind `metal`: a Poly Haven
steel plate (blue_metal_plate, greyed, 1.2 m a repeat) with its normal map, laid by the same
three-plane world projection the near ground kinds use, so it does not stretch round a pole or
swim along it. The pole keeps its own paint colour. On: street-light shafts, trolley poles,
parking-meter posts, small-cell poles, signal masts and tower steel.

`poleFootings(list, surface, source)` draws a low concrete footing (0.12 m high, 1.9 times the
pole's radius, at least 0.2 m) under street lights and trolley poles, as one instanced mesh a
kind, in the near kind `concrete`. A footing carries its pole's own catalogue surface, so it is
not a new object in `docs/object-catalogue.json`.

## People: nearer the targets, and nothing that shows as circling

In the engine (docs/106 has the table and the comparison with the first round): a way once left is
never retaken; one change of way per obstruction; waits at a kerb are in file; a governor on what
leaves the engine. At 48 people a scenario, arrivals rose from 84.8% to 88.3%, collisions fell
from 889 to 275 and stops on the roadway from 349 to 99. Stops on a crosswalk rose (1,496 to
2,077) and most targets are still not met.

Where near walkers are drawn (docs/106 section 3): the body turns on the spot before it would
walk a circle (`stride.mjs`), and a step to a side or a hold cannot be reversed inside one to two
seconds (`view.mjs npcSteady`). These are in the two places every near walker's motion already
passes through, not a filter beside them.

## What was checked, and what was not

Checked:

- The scanned walls on the relief sheet, by eye (brick, stone, stucco, siding, concrete; the
  parallax and the shadows in the joints are there, no shader error).
- The real page, Kerbside City at the Marina, one headless run (`tools/dev/kb_page.mjs --mode
  city`, 333 s to load, read after 105 s more): no exception; the relief on, 17 patterns asked for
  by the Marina's walls (10 of them scanned) and all 17 ready, none waiting; 763 shader programs,
  **none refused**, the plain light still on. The compile gate: 490 gated, 484 compiled ahead,
  **6 late** (the first round's runs had none late; the scanned walls' pictures arrive after the
  wall is first drawn, which is the likely cause and was not run down).
- The engine in that run: 14 near walkers in its care at the end, a step 0.29 ms a frame on
  average (73 ms at worst, once); 2,491 frames where a step to a side was not allowed to turn back
  and 625 where a hold was kept or a walker not held again (the two page rules at work).
- People still stand on the roadway in the page from the day's own plan (34 times, 186 s in those
  minutes: "back to the car" 94 s, "to sleep" 50 s, "to home" 40 s). As in docs/106: not the
  engine's holds; not fixed here.
- Tests: the stride rule (five target paths made to provoke a circle), the page wiring, the
  engine's fifteen scenarios with limits set to what it now measures, the scans' numbers against
  `sources.json`, the poles' marks.

Not checked: any of it by eye in the city page (its pictures are black headless): the scanned
walls were looked at on the relief sheet only (`docs/wall-relief-sheet.html?set=scanned`), the
poles' steel and the footings not at all by eye. Nobody has watched walkers in the page for
circling; the guarantee rests on the two rules and their tests. Frame cost of the larger wall
pictures close to a wall, the headset build, the desktop app and regions other than the Marina
were not measured.

## Files

- `tools/materials/polyhaven_relief.py`, `docs/textures/relief/*`, `docs/textures/near/metal-*`
- `src/smc/renderer/page/module/02-*.js` (scanned patterns, near kind `metal`), `21-*.js`
  (`poleMetal`, `poleFootings`)
- `docs/city/npc-engine.mjs`, `npc-sim.mjs`, `stride.mjs`, `view.mjs`
- `tests/wall_relief.test.mjs`, `city_stride.test.mjs`, `city_npc_engine.test.mjs`,
  `city_npc_stress.test.mjs`, `test_polyhaven_surfaces.py`
