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
`ground_mend.mjs`: paving that is seen comes up level with the walk for 3.2 m and runs down to its own height by 6.4 m; a lawn, a house's floor
and what lies under something else stay. (The page itself still has the step in places.)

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

## Finished squares, without a new export

    node tools/unreal/ground_mend.mjs <export> <out> --name <new name> --mouths lot-mouths.json --holes fence-holes.json --floors floors-over-line.json
    node tools/unreal/check_mended.mjs <export> <out>
    python3 tools/unreal/patch_tiles.py <out> <patch> --name <new name> --surfaces '<MENDED in ground_mend.mjs>' <squares>
    KERBSIDE_IMPORT_PHASE=tiles KERBSIDE_TILES='...' ... setup_world.py

Then once for the map: `KERBSIDE_REFRESH=wirelook` (the net) and `KERBSIDE_REFRESH=lifts` (the squares in the grass).
The lists of mouths and holes come from the page (`kerbsideLotMouths()`, `kerbsideFenceGaps()`), the floors from `floors_over_line.mjs`. It also works
on a folder already cut for its import, which saves importing a square twice. Trees and poles in a
way out stay where they are until their square is exported again.
