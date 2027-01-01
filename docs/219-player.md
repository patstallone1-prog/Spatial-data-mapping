# The player as one person, edited in steps

One body per sex, changed by sliders, in place of the nine ready-made looks. The editor: woman or man → skin and age → face → hair and beard →
build and height → clothes → name. It shows once on a machine, ever; later it is in the phone under **You**.

## Why this way

- **The shapes are Humanoit's own.** Its body keeps the same points for every setting, and every slider moves them in a straight line. So each slider was
  read off once, as the difference between two exports, and is one shape of the mesh in Unreal. Nothing of a face is modelled in our code.
- **One skeleton a sex, the one everyone has.** Where a slider also moves the joints (muscle, curves), they are brought back. Every captured move fits every player,
  and no move had to be made again. Height is the whole person's scale.
- **Hair, beard, brows and clothes carry the same shapes,** taken from the skin under each of their points. The body leads, they follow, so nothing opens at a slider's end.
  The skin under clothes is let go of well inside the hems (seven masks at the points of the skin).
- **Colour is the material's:** skin tone, age's folds, freckles, eyes, hair, the shadow of a shaved head or a beard. No picture is made while the game runs.
- **Faces go 1.6 times as far as Humanoit's sliders** (`reach` in player.json): at its own ends two people still looked like brothers.

Humanoit's shoulders are an athlete's, and a head looked small on them: each arm is moved in by 1.3 cm (men) or 1.6 cm (women), joint and all
(`NARROW` in player_glb.py).

Body 84,000 triangles (face, ears and hands first), hair 60,000, a beard 25,000, each piece of clothing 8,000–15,000; three coarser cuts of each.

## The file

`~/Library/Application Support/Kerbside/player.json`, version 2. If it is not there, `…/Epic/Kerbside/player.json` (where 1.1 kept it) is read and brought over.

| found | what happens |
| --- | --- |
| version 2 | worn as it is; fields we do not know are kept |
| version 1 (one of nine looks, a name) | becomes the nearest person, name kept, nobody is asked |
| a newer version than ours | what we understand is worn, and the file is not written until the player edits |
| damaged, or none | the editor opens |

## Making it again

Needs the work folder on the drive (`KERBSIDE_PLAYER`) with Humanoit in it. Humanoit's people come from Epic's: they go into the packed game only,
never into this repository, the asset store or a web page.

1. `node tools/people/player_shapes.mjs`, `player_pieces.mjs`: bodies, a sample per slider, clothes and hair out of Humanoit
2. Blender: `player_body.py -- <sex>`, `player_wear.py -- <sex>`: fewer points, pictures baked
3. `python player_skin.py female male`, `python player_glb.py <sex>`: skins, then `ready/*.glb` with the shapes in
4. `node tools/unreal/crime_models.mjs clips|work <ready>/clips|work <folder of the two bodies>`: the later moves
5. Unreal: `tools/unreal/player_setup.py` → `/Game/KerbsideRuntime/Player`; `player_look.py` takes pictures of people without the game
