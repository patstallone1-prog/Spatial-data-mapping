# 123 — City fixes 12-12 (b): shelters, shop fronts, leaves, glass bases, house lines, walks at lot lines and fences

Branch `claude/city-fixes-1212b`. Everything measured in a headless City page (`tools/dev/kb_page.mjs --mode city`), Marina district.

## What the user saw, and what it was

| Report | Cause | Fix |
|---|---|---|
| Two bus shelters side by side outside Moscone, one belonging across the corner | Stops 3947 (30, Chestnut) and 5257 (43, Laguna) are 5 m apart. Both had snapped to the nearest kerb, which was Chestnut's | A stop snaps first to the kerb of the street its name starts with (`stopStreetKey` / `kerbStreetKey`, module 19). Only if none is within 25 m does it take the nearest. A shelter is never laid within one shelter length of another. In the page: 44 stops on their named street, 1 on the nearest |
| Apple Store faceless, bare wall | 2109 Chestnut (osm 272604446) lists four shops, but the plan had three facades. Apple had none | `openFronts` (renderer): a mapped tenant with no facade gets the longest open wall (at least 4 m) on an edge that already carries fronts. In the page, 22 buildings gained a front |
| Walgreens name on the wall behind its awning | The sign was drawn on the wall the box canopy covers | `awningFront`: a flat sign hidden behind an awning more than half its width and height goes onto the valance, or onto the awning's slope. 9 corridor signs move |
| Leaves between camera and walker block the view | — | `leafSeeThrough` (module 17): crowns crossing the eye-to-walker capsule are faded with screen-door noise to about 10%. Fade-in takes about 0.14 s, fade-back about 0.45 s. Shared uniforms, so there is no shader change while it fades |
| Shop glass to the ground | Glass started at the facade's floor line. The walk in front is laid up to 0.4 m above that line, so even a plan's 0.3 m base was buried (Walgreens) | Glass now starts at `GLASS_BASE_M` = 0.6 m at the lowest. A timber stall riser runs from 0.3 m below the floor line up to it. A door's bottom rail is 0.6 m of timber |
| Flickering horizontal lines across houses | Belt courses and other wall-mounted trim were boxes whose back face lay exactly on the wall's face. With the logarithmic depth buffer the two coplanar faces fought | `wallBox` (module 25) sinks any box whose back would lie within 6 mm of the wall 1.5 cm into it. The front stays where it was. On Mallorca (3 frames 2 cm apart), striped rows fell from 197 to 111. Turning wall relief or fine shadows off changed nothing, which rules those out |

## Recorded versus drawn sidewalk widths

- **Recorded** (`walk_m`): Public Works' `SIDEWALKFEET`, measured from the kerb face to the property line. Checked against parcels, it is right: the median error is −0.04 m. On a 21 m (69 ft) right of way, 11.7 m of road plus 2 × 4.57 m of walk equals the lot-to-lot width.
- **Drawn**: the page laid the recorded width out from the kerb it draws. That kerb comes from the OpenStreetMap street line, recentred on the city's kerb lines where those exist.
- **The problem**: the OpenStreetMap street layer sits about 1.1 m north-west of the city datum. Parcels, DataSF CNN centrelines and buildings all agree with each other:
  - on east-west streets the right of way's middle is about 1.0 m south of the line;
  - on north-south streets it is about 1.2 m east;
  - median offset 1.09 m, p90 1.59 m.
- **The effect**: a width that was right, laid from a kerb a metre off, ran a metre into the lots on one side (into buildings, or past a park's fence) and stopped a metre short on the other. That is the "too wide / too narrow" pairs.

**Measured** at 500 points on CNN centrelines, from the drawn kerb to the end of the drawn walk, against the parcel lot line on the same ray:

| | before | after (lot lines) |
|---|---|---|
| walk edge − lot line, median | −0.19 m | +0.08 m |
| within ±0.3 m of the lot line | 63 | 105 |
| 0.3–1 m short / past | 86 / 74 | 52 / 56 |

- The tails (more than 1 m out) are mostly places where something else paved continues past the lot line (plazas, the Marina Green edge, park paths) or the walk is clamped at a facade. The probe counts any pavement as walk.
- **Fix**: `docs/lot-lines.json`, built by `tools/build_lot_lines.py`. It holds the 46,995 active DataSF parcels (PDDL) merged into 958 block outlines and simplified to 0.15 m (172 KB).
- Module 08 indexes the outlines (`lotLineDistance`). Module 09 lays each station's walk from the kerb to the lot line. It does not do this where that would be under the walk's minimum width, or more than 2 m past the recorded width. A facade still clips it.
- In the page, 23,204 of 29,189 stations used the lot line, 707 were too far and 236 too near.
- `?lotlines=0` gives the old behaviour.
- A smooth shift field taking the OSM layer onto the CNN centrelines was also fitted. It left a median offset of 0.16 m (p90 0.85). It was not shipped: moving every way moves junctions, crossings and paint with it, and the lot line answers the walk directly.

## Sidewalk drawn inside the fence (Moscone)

- `cutPavingAtFences` (module 17) only cut paving whose far side was lawn, and only bites up to 1.5 m.
- A walk running 1.3 m past Moscone's fence was itself "paved" on the far side, and a playground surface is not lawn, so it was never cut.
- The public walk (`walk`, `walk_underlay`, `walk_fill_underlay`) is now cut at any fence with a street within 8 m on its other side. The cut is on the side away from the road, up to 6.5 m, whatever lies beyond.
- Without a street beside the fence, the walk is cut as other paving is.
- In the page: 933 walk triangles were cut at fences, and 1 bite was left.
- `?fencewalk=0` gives the old behaviour.

## Tests

`tests/city_fixes_1212b.test.mjs` (9), `tests/test_lot_lines.py` (2), `tests/marina_fences_courts_trees.test.mjs` (consts added), `tests/test_kerb_assets.py`.
