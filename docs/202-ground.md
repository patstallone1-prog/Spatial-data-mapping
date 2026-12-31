# 202: wire fences, car parks' ways out, one pavement

**A fence was a pane of frosted glass while you walked.** The net was cut out of its sheet, its wires widened to a pixel and thinned again
by a grain that changed every frame. Standing still, the frames' average is a fine net. Walking, each frame's grain lies on another part of
the picture and the average smears. The net is now drawn by how much of each pixel its wires cover, worked out exactly, with nothing in it
that changes by itself, and it writes its place and movement where a wire covers a third of a pixel, so the anti-aliasing carries the wires
along (`surfaces_setup.py` `WIRE_HLSL`). It is see-through, so a mesh that wears it is not Nanite. It costs a sheet of see-through
pixels and throws no shadow, as before. The cause is read from the
shader and the engine's source, and tried in a small model of the anti-aliasing: walking past, the picture's error goes from 0.19 to 0.16
where wires stand 5 pixels apart, 0.21 to 0.13 at 3 and 0.21 to 0.05 at 1.8 (that is from about 5 m off straight ahead, 2 m along the fence).
Nearer than that the model finds no difference: the ground seen between wires is new each frame whatever the net does.

**The net and its bar.** `docs/fence-net.mjs` holds the rules, for the page and for finished squares. A property's bar was one straight
pipe from end to end of a side while the net under it followed the hill; the mapped chain link had no bar and no posts at all. Bar, foot wire
and net now bend at the same places, posts stand at even distances of 2.8 m at most, and the foot goes 60 cm into the ground asked for
(in a finished square, down to the ground that is drawn). Where a door opens a net, the bar is cut back with it and a post stands each side.

**Nets that were not there at all.** Beside a property's net (`fence:chainlink|property`) Unreal drew posts, bar and nothing between. The
import knows a cut-out by the part of its name before the bar but asked with the whole name, took these nets for glass and left them their
bare material. Seventeen squares have such nets. `see_through` in `surfaces_setup.py` asks both ways now; a square already imported needs its nets
imported again (a patch does it).

**No false entrance.** Once every fence is laid, each end that meets nothing looks for the nearest fence, end or wall within 5.6 m. If no
gate, path, driveway, road or walk is between, the hole is closed in the fence's own make; a net's gets two posts, as far from the one side
as from the other. Most were a property's fence stopping 2.5 m short of a playground's. `kerbsideFenceOpenings()` in the page lists every hole left.

**Car parks' ways out.** The city's list has a dropped kerb for every garage and none for a car park. Where a driveway, an aisle or an
access way crosses a street's kerb (module 13 `noteLotMouths`) the kerb and the walk are let down to the street, level all the way
through, since the lot lies at the street's level, and up again over 0.9 m either side. A lot that no way reaches has one in the
middle of its frontage, where its fence's gate already was. Crossing pads slide along the kerb out of it (or are left out where there is no
room), trees, poles, signs, bins and benches step to its side, no car parks across it, and the city's cars in a lot go in and out by it.
Lots' ways out come from OpenStreetMap's service ways; it has no `parking_entrance` points in our data.

**One pavement.** Behind the walk lay a second pavement a kerb's height lower with squares of its own: a step, and squares at the bottom
of it. A plaza's was also a shade yellower. All of it has the walk's colour now. The step is mended in finished squares by
`ground_mend.mjs`: paving that is seen comes up level with the walk for 3.2 m and runs down to its own height by 6.4 m, stretch by stretch of the walk's edge
and only where that takes away more steps than it makes too steep (on eleven hilly squares not at all); a lawn, a house's floor
and what lies under something else stay. (The page itself still has the step in places.)

**Fences whose strips floated.** Garden pickets and boards were laid on the coarse ground: 3,140 m of 9,160 stood more than 3 cm over the ground that is
drawn. `ground_mend.mjs` lets such a fence down whole till it stands (846 m are left, on terraces more than a metre high or along their edges). Pickets have their two rails in
their picture. A playground's fence of strips is chain link with posts and bars now, on the page and, by `ground_mend.mjs`, in finished squares.

**The walk's edge at a car park was a saw.** The walk is laid in whole squares and the car park drawn from its own outline, which reaches up to
2 m under them, so single squares and their halves stood over the asphalt. `ground_mend.mjs` takes out what of the walk lies over a car
park's outer 2 m, cut along the car park's own side, wherever at least 1.6 m of walk remain behind that line. In a way out the walk stays, and lies
1.5 cm over whatever asphalt is laid under it.

**Squares through the grass** were not the rooms' floors. Unreal stands the walks 1.5 cm higher so that the road does not come through
their ramps, and stood what is laid *under* the walks higher with them: it came up through every lawn less than that above it. Only the
walk is lifted now, with the trees' openings in it, and `ground_mend.mjs` takes out the walk's own faces where a lawn lies on them.

**Ground over a room's floor.** An export takes the ground out of a house over the floor it builds there. Three things slipped through: a
house over a square's line, whose other half was cut by last week's list of floors (`house-floors.json`, now made anew from the exports of
30 December); two kinds of ground the rule did not name (`neutral_ground`, `front_walk`: added); and what follows from both in the exports
already made. `ground_mend.mjs` cuts those against the boards as built, inside the house's own outline and not in the last 7 cm under its walls.

**Trees in the road.** A tree on walk built out into the road is set back from that walk's edge, unless a street corner took the walk away
again. The trees waited a minute for the streets to be laid, then went on without them. An export builds for over an hour, so there they always
went on without. They now wait until the streets are laid or the page has failed. Found at Larkin Street and Cervantes Boulevard.

**Open, first: a road over a car park.** On 6,315 m2 (most in -2:-4, -3:-5, -5:-4) a road is drawn 4 to 15 mm over a car park's asphalt and can flicker
from afar. For the next version: cut the car park's asphalt away where the road covers it, so that one layer lies in one place. Not by changing how far the import
lifts either of them.

**Open: a court on a hill beside a street.** The page lowers a front garden to the street and lays a hard court level, but moves no ground by
more than 8 m (3 m round a court) and leaves the rest as surveyed. By the courts at Hyde and Lombard the lowered garden (92 m) met the court's
edge (99 m) in one step: a grass pyramid, cut off by the edge of the finished square. In 0:-2 it is let down by hand (patch `gm1231t`). In the
page the bank should run on up to the court. Counted over the finished squares: 15 places stand more than 3 m over the open ground within 10 m
where the survey has none; this one has 7 m, the others are one to eleven cells of 2 m between or behind houses.

**Open: hills missing in the far city.** The page fills a far park from the heights of its rim alone, so a hill inside it is a flat sheet. Beside
the finished squares that lacks more than 4 m of height on 1.3 ha, most of it in -7:2, -1:-2, -4:3 and -6:3. For -1:-2 the hill is laid
(one far piece); the others wait.

**Open: walks built out at corners.** In 26 places of the built squares (185 of 270 pieces of built-out walk) the walk at a corner should reach
further into the street than it is drawn, longest at page x, z -1851,-770; -702,-1011; -1541,-594; -536,-1015; -1517,-589; -203,-844. Module 19's corner outlines
clear walk that lies past the street's own kerb. Trees follow the kerb as drawn, so none stands in the road there, but the walk is still narrow.

## Lawn through what is laid on it, asphalt up a wall

Seen at Moscone and behind the Safeway on 30 December. It was there before the mending, and the check did not count it: courts and play
surfaces were not among its layers, and lawn over a path was only "too close".

- **Why.** A park's faces follow the ground's own grid, and a path, court or play surface lies about a centimetre over that grid with its own
  corners. Between corners the lawn is the higher of the two, by up to 13 cm at Moscone's path. At a wall the ground's grid already has the height under
  the house (7.7 m where the stalls lie at 6.6 m), so a car park's sheet climbed the wall in its last 2 to 6 m, and the bare ground came through it.
- **The rule** (`cutUnder` in `ground_mend.mjs`, `--only under`). Soft ground (`park`, `yard`, `terrain`, `inferred:grass`) is cut along the edge of whatever is laid on it and put 6 cm under it.
  Under the middle, more than 0.8 m from the edge, it is left out. Where the lawn stands higher than the laid thing its edge comes down as a small upright
  face, so nobody looks in under it. Lawn more than half a metre over a surface is another level and stays: a hillside beside a car park.
- **Car parks** (`climbOf`, `--only climb`). Within 5.5 m of a house's wall the sheet goes on in the plane it has 5.5 to 9 m from it, and bays, wheel stops, bare ground
  and a plaza hidden under it go down with it. Not at a door. `--beside` names the neighbouring squares' tiles, so that both sides of a square's line come to one height.
- **Sods** over something laid, or whose lawn went down, are taken out of the grass field in the same run.
- **Cabinets** (`--only cabinets`). A footprint under 8 m2 with no height of its own got its neighbours' (`height_source: neighbour_lod1`), and `structureMesh` in module 12 takes any
  source but `inferred_default` for a measurement: two cabinets at Moscone stood 9.3 m high. They are pressed to 2.6 m. In the page `measured` should leave `neighbour_lod1` out as well; that is not done.
- **The check** counts `through` (soft over laid), `shallow` (less than 6 cm under it), `climbs` and `cabinets`, and lists as `bared` where a path has come to light. `--soft` counts only these.

In two finished squares (gm1231u brings -5:-2, the new export v3c brings -5:-4):

| Square | Soft over laid, m2 | Less than 6 cm under, m2 | Car park up a wall, m2 |
|---|---|---|---|
| -5:-2 (Moscone) | 450 > 0.2 | 3,184 > 0 | none |
| -5:-4 (Safeway) | 214 > 3 | 6,311 > 0 | 326 > 1 |

The asphalt at the Safeway goes on into -5:-3, up to 0.4 m higher there until that square's own patch (gm1231v) is in the map; it belongs with v3c.
`line_heights.mjs <tile> <neighbour> z -750` says whether two squares meet.

**A way in that ended in an edge at the fence** (Marina Middle School, page -1352,-554). The kerb was down (2.5 to 3 cm over the street for 4 m), but where the driveway goes on
under the walk the ramp ran steeply up and the walk stayed 11 to 14 cm over the drive behind it. `rampOf` now takes the lowest line without a dip over what lies under the walk, for each
eighth of the width, and ends at the height behind the walk: 4 to 5 cm are left. gm1231w brings it for the school. `mouth_heights.mjs <folder> lot-mouths.json` measures every way out.

**Gaps in the walk through which the dark shows** (seen on the steep street at page -882,380 in -4:1). They are in the export, the same before and after the mending. The walk's top is
made of pieces that do not share their corners: a long edge without corners lies against one whose corners follow the slope (up to 3 cm between them over 2 m), the strip along
the houses has corners every 1.04 m and its neighbour every 0.83 m with 2 cm between them, and here and there a piece lies on the walk with its rim 4 to 10 cm up. `walk_gaps.mjs`
counts them (an open edge with walk again within 12 cm, more than 1 cm away or lower) and closes them, `--only gaps` in `ground_mend.mjs`: a rim comes down onto what it lies on,
corners within 3 cm are drawn together, an edge takes the corners of its neighbour, and what is still open gets a narrow face of the walk itself under it. In -4:1 505 m become 17,
with a fifth more faces in the walk. Faces that touch a square's line are frozen (`line_same.mjs` proves it), so between two squares nothing is joined yet,
and the page still makes the gaps. Over all 41 squares 16,250 m were counted; about 700 m stay, about 300 m of them wider or higher than 3 cm, in pieces under 0.7 m. A patch of the walk alone is cut WITHOUT
`--within`: the walk's faces that lap a few centimetres over the line belong to it, and slits open where they are dropped. In the game (-4:1) the slivers and the dotted row are gone; one sliver of 20 cm is left.

**A house on the line of two squares** goes whole to the older one. The Safeway belongs to -5:-4, whose export did not know -5:-3 yet, so its southern half was
in neither. `house_faces.mjs <export>` finds such houses: rooms or a door, but no wall along a fifth of the outline or no roof over half of it.

**... and the cut took its other half away again** (found 31 December). `patch_tiles.py --whole --within` keeps only faces whose middle lies in the square. On the city's outer line that is wanted: the far city holds
the other half. On a line between two of our squares nobody holds it. The Safeway's own tile had it whole, the cut left 55 % of its walls and 40 % of its roof. Over all 41 squares 36 of the 245 houses on inner lines
lost something, 23 of them 3 m of wall or 5 m2 of roof and more. `house_halves.mjs` takes just those faces out of the uncut export, `check_halves.mjs` proves them (walls and roof whole, nothing double, nothing outside our
squares), and the patch only adds: its `patch_surfaces` matches nothing old. So hs1231c and hs1231e. A square imported whole again needs them again. An area on an inner line must be cut without `--within`; its
ground has nothing over the line.

## Finished squares, without a new export

    node tools/unreal/ground_mend.mjs <export> <out> --name <new name> --mouths lot-mouths.json --holes fence-holes.json --floors floors-over-line.json
    node tools/unreal/check_mended.mjs <export> <out>
    node tools/unreal/check_fences.mjs --holes fence-holes.json <holes to use> <pairs of folders>     (before: over all squares together)
    node tools/unreal/check_fences.mjs <pairs of folders>                                          (after)
    node tools/unreal/check_layers.mjs <pairs of folders> --floors ... --mouths ... --dump <folder>          (all layers of ground, before and after, on 10 cm; draws the worst places)
    python3 tools/unreal/patch_tiles.py <out> <patch> --name <new name> --surfaces '<MENDED in ground_mend.mjs>' <squares>
    KERBSIDE_IMPORT_PHASE=tiles KERBSIDE_TILES='...' ... setup_world.py

Then once for the map: `KERBSIDE_REFRESH=wirelook` (the net) and `KERBSIDE_REFRESH=lifts` (the squares in the grass).
The lists of mouths and holes come from the page (`kerbsideLotMouths()`, `kerbsideFenceGaps()`), the floors from `floors_over_line.mjs`. A hole is closed only where
a fence is really drawn at both its ends, once, and not beside another fence; 86 have a fence at one end only and stay open. It also works
on a folder already cut for its import, which saves importing a square twice. Trees and poles in a
way out stay where they are until their square is exported again.

## What still lies too close, or makes a step

From `check_layers.mjs` over the 36 squares after mending, in Unreal's heights. Most of it was there before.

| Kind | m2 | Where most | Seen? |
|---|---|---|---|
| Too close: a road over a car park's asphalt, 4 to 15 mm | 6,315 | -2:-4, -3:-5, -5:-4 | can flicker from afar, dark on dark |
| Too close: yard and the ground under it, either on top | 2,690 | 29 squares | green on green |
| Too close: plaza, park or asphalt over the strip under a road's edge | 3,139 | -1:-5, -5:-5 | can flicker along the edge |
| Too close: yard, park over paving laid under the walk | 1,710 | 30 squares | grey in green, where the paving wins |
| Too close: walk and lawn, either on top | 1,691 | 0:-2, -3:2 | the squares in the grass |
| Too close: a tree's opening and its soil | 958 | 31 squares | meant |
| Step: within the walk, 3 to 6 cm | 4,340 | 0:-2, -3:-5 | mostly the slope of steep streets |
| Step: within the walk, over 6 cm | 1,198 | 0:-2, -3:-5 | partly seen |
| Step: within a plaza | 4,711 | -2:-4, -3:-1 | mostly the slope of the hill |
| Step: the walk's back edge to the paving behind it | 2,863 | 33 squares | seen: 6 to 60 cm down behind the walk |
| Step: between two pavings behind the walk | 3,286 | 31 squares | partly under lawns |
| Step: within paths and yards' paving | 1,614 | -9:-4, 0:-2 | mostly slope |

"Seen?" is judged from the kinds and the plans, not from pictures in the game.
