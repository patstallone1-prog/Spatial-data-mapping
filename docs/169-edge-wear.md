# 169. Chipped and cracked corners

Where two walls, or a wall and a roof, meet in the open is where render breaks first. In Unreal every such
corner was a knife's edge. Now it is worn: nicks, hairline cracks, and on one house in eight a ragged corner
with what is under the finish showing.

| Step | Tool | What it does |
|---|---|---|
| 1 | `tools/edges/chips.py` | Cuts the bare patches and cracks out of a photographed peeling wall (Poly Haven, CC0) and lays them along an edge: `docs/textures/edges`. |
| 2 | `tools/unreal/edge_wear.mjs <export>` | Finds a finished export's bare corners and writes thin strips along them, 2 mm off each face: `edges/<tile>.glb`. About ten seconds a tile. |
| 3 | `tools/unreal/edge_wear_setup.py` | Brings them in and stands them, when `setup_world.py` finishes a city. |

When a finished city's houses are laid anew (a patch cut from an export made elsewhere has no strips), step 2 is run on each export
and `lay_again` (`KERBSIDE_EDGE_LEVEL`, `KERBSIDE_EDGE_EXPORT`, `KERBSIDE_EDGE_NAME`) takes up every old strip and lays the new ones in one run.

**Only bare corners.** Nothing may stand within 4.5 cm of it (a corner board, a moulding, a gutter, a cornice), the
sky must be seen from it (no room's corner, no gap between two houses), and the wall must stop there. A strip
is as wide as the face lets it be, up to 20 cm.

**By what the wall is.** Four strips of picture: render, concrete and stone, brick, painted boards. Render breaks in
hand-sized patches with cracks; concrete and brick only crumble at the corner; paint flakes in thin tongues.
Shingles, tar and metal are left out.

**How badly.** The picture's third channel says how worn an edge must be for each spot to be gone, so one number a
point is the whole difference between a kept house and a poor one. Each house has its own: over half have a nick
or two, one in eight is ragged. A corner is worse for its bottom metre and a half, where bins knock it.

A strip fades out over its last fifth: the four kinds lie side by side in one picture, and its far side
showed a dotted line of the next kind's breaks.

They are drawn within 60 m, throw no shadow and stop nothing: about 380,000 triangles for the whole city, in
squares of 32 m. Inferred wear, not surveyed damage. The web page has none.

Tests: `tests/edge_wear.test.mjs`, `tests/test_edge_wear.py`.
