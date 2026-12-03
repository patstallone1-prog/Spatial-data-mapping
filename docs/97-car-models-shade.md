# 97 · The bought-in cars cleaned, and their shade (2026-12-03)

The six bought-in cars (Civic, Sonata, GLK, Frontier, ProMaster, E-450) were rebuilt from their
shipped full files (`node scripts/build_city_cars.mjs --rework <folder of the old full GLBs>
--modules <tools>`: the CGTrader downloads are not kept). Checked from every side with
`node tools/dev/car_angles.mjs --out <dir>` (docs/city/car-angles.html: twelve views round the
car and twelve close ones, wheels, mirrors, lamps, sills; `--flat 1` paints each part one colour
to tell what a stray piece is).

## What was wrong, and what was done (scripts/car_lod.mjs)

- **Bright and dark rectangles** on doors, a van's sides, bumpers: panels wound inside-out and
  drawn double-sided, so their back faces were lit as if they faced into the car. Every triangle
  is now turned to the side of it that sees more open sky (`orientFaces`) and its normals made
  again in smoothing groups with a crease angle (`smoothNormals`) -- no seams split for nothing.
- **Torn wheels** (the Sonata's three copies of its one wheel, each collapsed differently by
  Blender): the most whole of the four copied to every corner, the torn ones' long shards out with
  them, tyres made where it has none (`repairWheels`, `"wheels": "copy_best"` in
  scripts/city_cars.json).
- **Shards**: the Sonata's lone flat triangles out past its mirror and under it
  (`dropStrays`, `"strays": "drop"` -- only where asked: the Frontier's lower grille slats are
  lone triangles too); inner door panels whose middle was pulled down past the sills
  (`liftDropped`); its grey arch liners made black plastic (`blackenLiners`).
- **The traffic's level** (npc): only what can be seen from round the car, simplified per part
  with its colour weighed in, a permissive pass if a budget is not met -- no more crumpled panels.
- **The far level** (mid, ~1.6k triangles): one remeshed shell, one draw call; its windows dark
  glass colour and its paint share in its own vertices (`shellLevel`). No more star-shaped wheels
  or holes. (Far cars still blur a black bumper into the paint: 1.6k triangles cannot hold it.)

## The shade (scripts/car_shade_bake.mjs, docs/city/vehicles.mjs CAR_SHADE)

Not painted shapes: each vertex carries `_SHADE`, how shut in from the sky the car's own shape
and the road under it make it -- 40 cosine-weighted rays a vertex, each hit within 0.7 m (0.9 m on
the far level) counted by (1 − distance/reach)², the more open side of a sheet kept, two
smoothing passes, never past 0.92. So it is a region that fades out over a hand's width or two:
under the sills and bumpers, up the arches, round the lamps and the mirror stalks, where a panel
curves under. Glass has none.

On the street the shade takes the light down before it is added up: the sky's (and its glint) by
`k.x` of it, the sun's by `k.y` of that, leaning toward the colour of the light reaching in. How
deep, and that colour, follow the day: view.mjs reads the scene's sun and sky lights each frame
and `CAR_SHADE.follow` works the target out again every 5 game minutes, easing from where it is
to the new one with a smoothstep over the next 5 -- no step to see
(`tests/city_car_shade.test.mjs`).

## Not done

- The fleet pack's models (cuore, jeep, porsche, truck) were not touched.
- "Indistinguishable from the real car" could not be checked against photos or the original
  downloads; the clean-up is of what the downloads had.
