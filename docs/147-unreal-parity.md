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

## People

They were grey because their materials were never marked for skinned meshes, which a game cannot do
for itself (`material_flags.py` marks every master). They slid because a body took one clip or
none: `UKerbsideGaitAnim` blends the body's own idle, walk and run by the pace it really goes at.
The player is one of them; a MetaHuman follows a mannequin that has a pose to follow.

## Pace

Unreal starts at its finest settings. `UKerbsideFramePace` steps the light, the shadows and the
picture's own resolution down until frames come at 30 a second, and up again where there is room;
the textures and the city itself never change. The step found is kept. `KerbsideQuality <0..5>` in
the console, or `-KerbsideQuality=`, holds one. Ray tracing's copy of every mesh is no longer built
(light here is traced in software), rooms are cut into 62.5 m cells that are not drawn past 130 m,
and the live city's sidecar stops when Unreal does.

## A project under ~/Documents

iCloud syncs it, and its other version of a file rewritten meanwhile ("KerbsideWater 2.cpp") lands
in the plugin's own folder, where Unreal compiles it and the build fails. `install_runtime.py` now
rewrites only what changed, removes copies that are the same as their original and moves the rest to
`Saved/KerbsideInstall/synced-copies`. Better still is a project kept outside iCloud: with
*Optimize Mac Storage* on, a map's files can be sent away and fetched again in the middle of play.
