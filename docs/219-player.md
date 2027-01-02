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

## Shape and holes (after 1.3.0)

The first players found the person fat about the arms and the belly, and could look into empty clothes. Four causes, all measured first:

- Humanoit cuts clothes for a large man. A T-shirt stood 3 cm off the whole belly, a sweater 4 to 6, so a waist of 73 cm looked like 92.
- Its man has a belly with nothing on, and forearms of 33 cm (27 is usual).
- The skin under clothes was let go of 2.6 cm from a hem, worked out on the cloth as it was before it was refitted, and the masks of a top
  and of trousers were added up, which cut the skin at the very waist one looks over.
- The long sleeve had some thirty slits where a rib had come loose from its cloth.

`tools/people/player_tailor.py` mends them: the build everybody starts from (`BUILD`), how far off the skin each garment lies (`LIES`), a waistband
and what goes over and into it, slits closed, and the joints of the skin it lies on, so that it stays as far off in every move. The far
ends of Weight and Muscle on the thin side are milder (`FKerbsidePerson::Reach`). The inside of cloth is drawn in its own colour, darker.
Hems beside the hips are told from the leg, not from the trunk a hand's breadth away (they stood out 5 to 8 cm there). Under a skirt or a dress
the skin, drawn as close shorts, lies 2.5 cm deeper (`DEEPER_HLSL` in `player_setup.py`, `DEEPER` in `player_fit.py`: keep them alike).

`tools/people/player_fit.py` tells whether it is right, without the engine:

    python tools/people/player_fit.py girth     # the bare body, beside usual measures
    python tools/people/player_fit.py gaps      # skin to cloth, part by part, in six poses
    python tools/people/player_fit.py holes     # every top, bottom and shoe, 23 moves, 42 cameras: pixels that look into something empty
    python tools/people/player_fit.py open      # writes down where that was; the next build of the body leaves the skin there

After a change to a garment: `player_glb.py <sex>`, then `open` and `player_glb.py <sex> body` until `open` finds next to nothing, then `holes`.

Where one garment meets another (all in `player_tailor.py`):

- A shirt is tucked in along the band's own edge (`rim`, `trimmed`), not at one height: a band dips by 5 cm in front, and the shirt ended there.
- A skirt's waist goes with the skin's joints, as every top does. With the hips alone it came through whatever lay over or in it.
- Belt loops lie close on the band (`flat`). `SPOTS` names the few places that still needed a few millimeters more.
- Under clothes the skin lies half a centimeter deeper, also where it is left uncut because one could look in there.

Counted over all outfits, 1.3.0 and then now: pixels that look into something empty, woman 2,756,649 and 7,741, man 3,121,378 and 8,697. What is left is
at a kneeling knee, the armpit in a punch and crossed wrists. Skin that comes through cloth: woman 2,787,535 and 236,493, man 374,310 and 89,818.
The count is a drawing of its own, not the engine: look in the game before saying something is right.

As bought, not faults: the man's T-shirt hem is some 9 cm higher in front than at the sides; the loose end of the jacket's belt hangs at its front corner.
