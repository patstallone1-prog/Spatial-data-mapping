# 147 — Unreal brought up to the app

What the Unreal city lacked beside the app's, why, and where each thing is put right. The page
stays the source: a fault that was the page's is fixed in the page, and both have it.

## Paint, signs and pads

| Seen | Cause | Now |
|---|---|---|
| Paint in the road between a crossing's bars | The bars' picture was worn in two tracks, and one lay over the gap: its flecks were paint on bare road | Wear is drawn only where there is paint (module 07) |
| Paint as solid boxes | Paint moved out of the ground's virtual texture (over another level) lost its picture | It keeps its picture and its look (`export_tiles.mjs` `layerTile`) |
| Each sign on its own pole | Posts moved onto the walk or an island came to stand beside each other after they had been joined, and a plate with no room below went to a second post | Posts within a shared pole's reach are joined again where they end up (`shareSignPosts`), and a plate goes above the others first (`placePlateAbove`) |
| Signs with no words, or cut wrong | Pictures with alpha went out as JPEG, which has none | PNG where the picture is cut or see-through, and sign atlases at 2048 px |
| Crossing pads a flat yellow square, 3 cm over the ramp | A mesh of its own | Part of the ground's surface, its domes drawn as relief |
| Lamp posts, tree grates and drain covers white | "street", "tree_grate" and "waterworks" have "tree" and "water" in them, and those were left to other materials | Matched by the name's first word (`surfaces_setup.kept`) |
| A black hole along the kerbs | The page draws a gutter's pan from under the road by a trick of its shader, and Unreal has no such shader: only the pan's edge showed | The exporter lays what is sunken flush (`kbSink`, `sunken`) |
| Black between a crossing's bars, and paint like a sheet laid over the road | Two faults. Every marking was drawn twice, once in the ground's virtual texture and once as a mesh of its own (`Exclusive` hides it only where a volume also says so). And the texture never held the road: the ground is Nanite, and in 5.8 a Nanite mesh writes nothing into a runtime virtual texture, so where a marking had no paint the black of an empty texel was taken for asphalt | Paint is never drawn but into the texture (`Never`). The texture is paint alone, with how much of it there is, and the ground lays it over its own colour by that (`GROUND_HLSL`) |
| A torn edge on lines, letters and a crossing's end | The height that keeps a deck from wearing the street's paint has texels of 5 cm: at a line's edge one is half empty. A crossing also floats 6 cm, the most the ground allowed | The nearest of five heights is taken, and paint writes the height of the ground it lies on (`FloatCm`) |
| Black steel frames hanging over junctions | They are where trolley wires cross, and the wires, being lines, were not sent | The wires go too, 26 mm thick (`wireGeometry`) |
| Shop signs Unreal could not draw | Taken for glass because their name has "storefront" in it | Cut out by their pictures, as signs |
| White signs yellow, green ones lime, every pictured surface short of blue | Unreal's glTF importer leaves out a colour factor of 1. The look-up for "base colour" then took the next name it found, `BaseColorTexture_TilingMethod`, which is (1, 1, 0): yellow as a tint | A name with "texture" in it is never a colour, a gloss or a metalness (`surfaces_setup.pick`); people and trees kept from before are given their tint again |
| Signs pale, see-through and mirrored | With Substrate on, 5.8 brings a cut-out in as see-through, the same as glass (`InterchangeglTFPipeline.cpp`), so asking Unreal what was glass gave every sign | The export's own file is asked (`surfaces_setup.learn`, alphaMode) |
| A black box across a crossing's ramp | A drain's mouth in the kerb's face, drawn at a kerb's height where the kerb is let down | There the drain is a grate alone, in the gutter (`waterworks/renderer.mjs` `kerbLow`; both have it) |
| Teeth of bare ground along an alley | Paving that lay partly on a road was dropped three metres at a time, before the fine cut got to it | What straddles the edge is left for the fine cut (`ringGeometry`; both have it) |
| Black slits and small holes in the pavement | The page's walks are strips, and two can stop a finger short of meeting | The exporter carries the slab beside a gap on across it (`pavement_seams.mjs`) |
| White tyres on the pickup | Its tyres came in one part with its rims, told apart by colour alone, and were polished metal | What is black in a car's metal is a part of its own (`unpack_models.mjs` `blackOutOfMetal`) |

## Street lines are splines

The exporter reads the lane lines back out of the page's merged paint (`street_lines.mjs`): where
each runs, its width and colour, and after which points a broken line lays nothing. The page has
already ended them at the stop lines and cut them out of junctions and islands. In Unreal
`AKerbsideStreetLines` lays each on a spline, **splits it at its strokes**, and bakes the strokes
into one mesh a tile that draws into the road's virtual texture. In the editor, *Show Splines*
puts them on the actor to be moved, and *Bake* lays the paint again. The downloaded browser world
draws its tiles as they are, so its export sets `KERBSIDE_STREET_SPLINES=0`.

## Materials

Every surface the page gives a photograph or a relief now has it in Unreal (`skins.py`): the
exporter names what each material is made of, and walls, roofs, trim and rooms take the picture,
its normals and its height by world position, as the page's shader does. Ground has stones,
cracks and normals of its own; paint is worn in flakes. Leaves let light through and are the
green of a tree in that light. Glass reflects as glass does: little face on, nearly all of it at a
slant.

The page lights its city with lamps of its own, and its colours are right under those: asphalt that
gives back 0.2% of the light, paint 85%, a leaf a third. Under Unreal's sun and sky that was a black
road beside a white walk under lime trees. The masters bring each to what the real thing gives back
(asphalt about 5%, concrete a third, worn paint 65%, a leaf 7%; `ALBEDO`, `LEAF_HLSL`).

A vehicle's parts are metal, rubber, trim, dark glass and paint under a clear coat (`PARTS` in
`live_city_setup.py`), and it is drawn from the page's full model, the one a player drives: the
page's traffic copies are cut to a seventh and crack along their panels, and Nanite thins a far car
by itself.

A sidewalk's concrete has the page's own weather (2026-12-23): each square's shade, its stains, gum
and grime, and its cracks, which are one text in both (`concreteCracks` in module 02, `CRACK_HLSL`
in `ground_setup.py`; a test holds them the same). About one sound square in twenty has
one and half of the most worn; its route comes from the square's sides, so a crack goes on over a joint. The squares' place is
two uvs, the place in a block of 32 and the block, because Nanite keeps 14 bits of a uv: as one
number a joint was 11 cm out. Tiles exported before then need a fresh export and import.

What the page only does as it draws is done by the exporter: the advertising's pictures are asked
for, chain link's wires become a cut-out picture, and a model whose roughness and metal are pictures
goes out with their mean (it was bare metal). `extras` has each traffic light's lenses (`signals`).

## People

They were grey twice over: their materials were never marked for skinned meshes, which a game cannot
do for itself (`material_flags.py` marks every master), and the clothes put on them were never
saved -- a commandlet marks nothing as changed, and Unreal saves only what is. Everything a setup
script changes is now saved whether marked or not, and the import stops if anyone is left bare. They slid because a body took one clip or
none: `UKerbsideGaitAnim` blends the body's own idle, walk and run by the pace it really goes at.
Most had no head, hair or shoes: a body shape that leaves a part as it was is written as a list of
zeros with no data, and Unreal's importer drops the part it is on with only a warning. The shapes are
not drawn in Unreal, so they are left out, and the import stops if a part is missing. Skin under
clothes is cut away as the page's shader hides it (`cutCovered`), shoes stand on the ground and not in
it (`SoleCm`), the ground is felt for every short pace, and a body is imported again when its outfit
changes. The player is one of them; a MetaHuman follows a mannequin that has a pose to follow.

They sank to the ankles (2026-12-23): the walk itself put the shoes 5 to 10 cm under the ground, and a
run 8 to 12, because the clips were made for a body with other legs. `build_crowd_outfits.mjs`
(`plantFeet`) lifts the hips frame by frame so the lower sole is on the ground, and `outfits.json` says
how far off each clip is left (0 cm on all 24). They turn on the spot by the page's own step turns
(`TurnLeft`, `TurnRight`), the player too.

They moved like soldiers, too: the clips are one's, and the page puts them right as it draws
(`docs/city/npc-figures.mjs`), which Unreal knew nothing of. `build_crowd_outfits.mjs` now does it in
the clips: a civilian's stand (`standAs`), arms that swing by the page's own numbers (`civilWalk`), and
soles flat on the ground (`flatSoles`; these bodies' feet slope 16 to 20 degrees to the toe, so they
walked on their heels). Both turns are made from the one take that steps with each foot
(`addTurns`): of the others, one lifted a knee to the waist and those to the right moved one foot.

A truck, and three cars made in one part, were painted all over, tyres and lamps too: the page says
which corners take no paint in an attribute of its own (`_PAINT`). `unpaintedOut` in
`unpack_models.mjs` makes those parts of their own.

## Start, edge and night

The player starts outside their own front door (`start_place.py`; the sidecar's books say which), and
`AKerbsideWorldEdge` is a wall nobody sees round the tiles that were built, 4 m inside the last of the
ground. Unreal's red messages are off unless `-KerbsideMessages` is given.

By night about four rooms in ten are lamplit (`surfaces_setup.LAMPLIT_HLSL`); past 105 m, where rooms
stop being drawn, the same rule lights the glass, so a window does not change as you walk up to it.

A picture several tiles share is kept once. Folding the copies together left five materials with no
picture (four rooms' floors, a house's front), so each is now pointed at the shared one and saved
(`keep_pictures`).

## The living city's ground

The simulation behind Unreal's people and traffic is the page's own, run without the page
(`server/live`), so it had no drawn kerbs: a street was as wide as its lanes were counted, parked
cars stood on the walk or inside one another, and nobody could tell the road from the walk.
`export_tiles.mjs --city-ground "-9:-4;-6:-2" --out <scratch>` now bakes the roadway, the kerbs (with
driveways and painted kerb) and the car parks' stalls into `server/live/ground/marina.json.gz`, and
the simulation reads them as the page does. Run it again when the page's streets change.

It bakes the lanes as painted too: the lines, stop bars, crossings, islands, the walks, and how wide
each street is drawn. The page's cars drive on those (docs/137a). Without them the simulation guessed
each lane from the map's centre line, and a car going straight on over an offset junction crossed two
corners of the pavement on the way.

A resident who took a cab also had their own car drive the whole way inside it: the cab's ride was
counted among their car's. That was the page's fault, and is put right in `docs/city/fleet.mjs` for both.

## Pace

Unreal starts at its finest settings. `UKerbsideFramePace` steps the light, the shadows and the
picture's own resolution down until frames come at 30 a second, and up again where there is room;
the textures and the city itself never change. The step found is kept. `KerbsideQuality <0..5>` in
the console, or `-KerbsideQuality=`, holds one, and the log then says every few seconds what a frame
takes there and how many long stops there have been. Ray tracing's copy of every mesh is no longer built
(light here is traced in software), rooms are cut into 62.5 m cells that are not drawn past 130 m,
and the live city's sidecar stops when Unreal does.

## A project under ~/Documents

iCloud syncs it, and its other version of a file rewritten meanwhile ("KerbsideWater 2.cpp") lands
in the plugin's own folder, where Unreal compiles it and the build fails. `install_runtime.py` now
rewrites only what changed, removes copies that are the same as their original and moves the rest to
`Saved/KerbsideInstall/synced-copies`. Better still is a project kept outside iCloud: with
*Optimize Mac Storage* on, a map's files can be sent away and fetched again in the middle of play.

## Going indoors (2026-12-23)

You could not go into any building in Unreal, and there were five reasons, one behind another:

1. **Every door was a piece of wall.** The exporter merged each tile's door leaves with their
   casings (one surface, `door:wood`), and the import made that mesh solid: 1330 doors welded shut.
   A house's wall behind them was cut right through, as the page cuts it; the leaf was what stopped
   you. A shop's was not: its designed front has the doorway, and 3 cm behind it the building's own
   wall ran straight across.
2. **Nothing opened a door.** Enter asked the traffic for a car and did nothing else.
3. **There was no floor behind it.** The rooms were drawn to be seen through windows
   (`import_rooms`: "no collision"), so past a door you would have fallen on to the hill below.
4. **Most shops had no room at all**: only the ones with a fitted interior did (22 of 98). The
   others' rooms are the living city's, laid out as you come up to them, and the export runs no
   living city.
5. **Parts of a house could be missing.** A building's rooms are kept to 12,000 triangles, the
   smallest pieces left out first, and a stair's step is a small piece.

Now:

- **The leaves go out by themselves** (`tools/unreal/doors.mjs`, `takeDoors` in the exporter), each in
  its own frame: hinge at nought, x along the leaf. A made door is one of 4 kinds in 7 finishes at any
  width, so it is one file a kind and finish, widened where it hangs; a designed shop front's drawn door
  is taken out of the front by the page's own list of which triangles are which leaf (`doorLeaves`);
  a gate across an entry goes the same way. The casing, steps, recess and wall stay in the tile.
  `doors/tile_x_z.json` says where each hangs, which way it swings and what is behind it.
- **A shop's wall is cut to its doorway** (`cutDoorway`), its picture's edges kept in step.
- **Every shop gets the room its trade has on the page** (`tools/unreal/shop_rooms.mjs`): the same
  plans and fixtures (`planStore`, `planRestaurant`, `storeFixtures`, `restaurantScene`), laid out
  from the building's outline and its door. Its shelves are bare: the goods on them are thousands of
  models a shop, the living city's to bring.
- **The ground stops at a house's walls** (`tools/unreal/house_ground.mjs`). The page draws its yards,
  paving and hill straight through the houses and hides them by shader once you are inside; here they
  lay over the floors of 35 of one tile's 39 buildings with rooms. They are cut to 5 cm inside the
  walls, and in front of a garage up to its door, 28 cm back. (Checked by unit tests and, but for the
  garages, a replay on an earlier export; not yet seen in Unreal.)
- **A door opens only if you can get in at it.** As a tile is written, a walker the size of the
  player's is sent in at each door through everything that will be solid (`check_doors.mjs`): it has
  to come to stand on the rooms' own floor. Replayed on two tiles, 149 of 174 doors let
  you in, 13 had no rooms and 12 stay shut, most because the house's plan has a wall just inside. A floor laid over the pavement by more than a step (a shop on a hill)
  gets a ramp nobody sees, 16 to 80 cm; the page sets you down on the floor there.
- **A door says why it does not open**, as the page does: "Locked: nobody is in" (no rooms),
  "No house interior" (its floor is a storey over the pavement, or nobody could get in).
- **`AKerbsideDoors`**, one a tile: every shut leaf an instance with a box to walk into, no tick,
  streamed with the tile and part of its far stand-in. **`UKerbsideDoorways`** looks for the door
  nearest you five times a second; Enter opens it. The leaf that moves is taken out of its set and
  drawn by a component of its own until it is shut again: 85° into the house at 200° a second, not
  solid while it is open, stopped against you when it shuts, and shut by itself once you are
  2.6 m off for two and a half seconds. It opens only when a floor of the rooms is there to stand on.
- **Enter takes whichever is nearer**, the car or the door. No new key.
- **Floors, walls, stairs, guards and ceilings are solid** (`room_structure`, a surface of its own in
  the rooms file; never left out for the triangle budget). Furniture is not, so nothing shuts you in.
- **One lamp** in the room you are in, at the room's own light, as the page's indoor light.
- Backed against a wall, the view comes in to your shoulder and your own body is not drawn over it.

`node tools/unreal/check_doors.mjs <export>` walks a capsule the size of the player in at every door
of an export and says what stood in its way, without Unreal. A tour's ninth column presses Enter
that many seconds in, so `-KerbsideTour` can walk into a house.

## Seen in the finished city's pictures, 24 December

- **Cars drove on past the last street**, over the sea: the live city runs on beyond the exported tiles. A car
  or a person is now drawn only over a built tile (`AKerbsideWorldEdge::Built`).
- **Set down far off, one fell through the city.** The walker was let go after half a minute whether or not
  its ground had come in; short of memory, it had not. It is held, the picture dark, until the ground is in
  (`KeepWaiting`), and put back at the height it last stood at.
- **No car had headlamps.** The models' lamps are behind clear covers of the same part as the windows, which
  Unreal draws dark. `tools/unreal/car_lenses.mjs` makes the covers lamps on the five that have them. The
  bus, jeep, box truck and the two small cars have none modelled.
- **The road showed through the wheel arches**: a body is a skin, not drawn from behind. Now it is, dark.
- Still to do: a few slabs' corners at the kerb are missing (4 by 16 cm, cut round a pole; the page has
  them too), and shops' shelves are bare.

- **The road through a car's wheels.** Two models (the saloon and the van) have nothing behind some of their wheels,
  and the street beyond showed through both arches at once. Where a line straight across an arch meets nothing, a dark
  box stands between the wheels (`tools/unreal/car_wells.mjs`).

- **Dark slits in the pavement, lawn through a car park.** Not holes: the road runs on under a walk, a park under its car
  park, and where the two come within a finger of each other the lower showed through, a triangle at a ramp, patches of
  green on asphalt. The page keeps them apart by depth offsets; in Unreal the walks stand 1.5 cm and the car parks 2.5
  cm higher (`LIFTS_CM`, tools/unreal/ground_setup.py), which is all that was measured. People and cars stand on what
  is drawn, so they go up with it.

## Lamps by night, 24 December

No car had headlamps: the models' lamps sit behind covers that were made black glass. The covers are lamps now
(`car_lenses.mjs`: a pane at least half of which lies where covers are, so not the foot of a van's windscreen), a car
with none is given the page's (`car_lamps.mjs`), and a pictured model's `lamp` part takes the lit material too. Seen by
night on the civic, sonata, van, small car and Jeep. The cars were first imported again from copies unpacked before any
of this: `live_city_setup.unpacked` now refuses a copy older than its model or its tools.

**The patrol car that never came.** Sent for you on foot, it looked for its way anew every 2.5 s, from the corner
nearest it, and stood on that corner again each time; on a long block it "lost" you where you stood. It joins the new
way from where it is, and one pulled up at a corner is pointed to you if you are still where it happened
(docs/city/police.mjs, so the page's too; `tests/city_police_arrives.test.mjs`).

## Freezes, 24 December

A walk of four minutes through the finished city, from the editor (`-game`, a trace on): 33.6 frames a second, 59 of
7,716 frames over 80 ms. Of the 24 longest, six were the check saving its own pictures; the longest (2.9 s) was a
material changed that day being compiled, kept since; four of 1.2 to 1.6 s waited for the machine (tiles read from the
external drive while a 16 GB Mac swaps). Python in the game went (`-DisablePython`): 0.6 s at the start, and a fifth of
a second at each clearing up.

## Packing the city into an app of its own

`python3 tools/unreal/package_app.py` compiles the game, cooks the city and archives `Kerbside.app`. On 24
December it was got as far as the cook, and no further on a Mac with 16 GB:

- It compiles: without Unreal's build accelerator, which writes nothing through the link the project's
  `Intermediate` is, and with links beside it for what Xcode looks for there.
- The cooker's caches are on the external drive: their path is quoted now. Its drive has spaces in its name,
  and the cooker had been making everything again on the internal disk.
- **The cook itself needs more than 24 GB.** It opens the whole city at once: loading eight packages at a
  time in place of 256, and sweeping every three seconds, changed nothing. It wants a Mac with 48 GB or
  more, or the city cut into smaller maps. Until then the game is played from the editor (`-game`).

## Areas from a second Mac (30 December)

An import on another Mac can be carried into the map here as files: every actor is a file of its own under a random name.
Measured on -3:0 and -3:2: 2,876 actor files went, 2,719 came, 46,797 stayed as they were. `tools/unreal/carry_area.py` packs
one import there (models, new actors, new looks, the list of what goes, all with their hashes) and puts it in here. It looks
at every file before it touches one, stops where something has changed here meanwhile, keeps what it replaces until the actors
are counted in the game, goes on where it was broken off, and can be undone. The map file is never carried.

Both Macs need the same project copy, tree, commit, plugin and engine. An area belongs to one of them only, and its signs and
doors are done where it was imported. Joining the houses comes after, here.
