# 168. The people you see up close

Unreal's people were the page's crowd: MakeHuman bodies in thirty outfits (docs/167, `build_crowd_outfits.mjs`).
Those seen up close are now made in **Humanoit** (github.com/azakhary/humanoit), a character editor with real
faces, strand hair and sewn clothes. The names, the jobs and the count are the same: a new body on each person
there was, not new people. The web page keeps its own crowd.

| Step | Tool | What it does |
|---|---|---|
| 1 | `tools/people/humans.json` | Who they are: face, height, build, skin, hair, beard, clothes. |
| 2 | `make_humans.mjs` (with `serve_humanoit.sh`) | Builds each in Humanoit's own editor, pictures them, saves them whole (about 700,000 triangles, 80 MB). |
| 3 | `slim_human.py` (Blender) | Cuts them to a game body: about 13,000 triangles, three or four materials. |
| 4 | `wear_human.py` | Puts the body on that person's outfit (into `build/unreal-humans`): the same joints, the same 33 movements. |
| 5 | `people_setup.py` | Imports it as before, with coarser cuts for people further away. |

**What is kept and what goes.** Half the skin's triangles are the face's, and brows, lashes and stubble are baked
into its picture. Skin and cloth nobody can see (every line out of it meets cloth) is cut away. Stitches, eyelets
and laces are drawn into the cloth's picture. Hair is Humanoit's own game cut: a soft volume, so it is not flat,
under a few hundred strips, with its colour painted on the scalp so no gap shows skin.

**Skin.** `skin_life.py` gives each person a believable tone. The recipes ran from paper white to nearly black; each
person keeps their place from light to dark, on a scale from a warm fair tan (lightness 71 of 100) to a deep brown
(34). Cheeks, nose and ears have blood in them, some fair people freckles, the brow and nose a little oil. Shade
under the chin, in the collar and below the hairline is baked in. Close to, Unreal works out pores and the down on
a face from the point's place on the body, so they cost no picture.

The skin is dry (it shone like a doll's): the folds of a brow, an eyelid, a smile and a neck are in its relief, faint in
the young and plainer in the older, with a fine net of lines between the pores close to. Moles, freckles and sun
spots are each person's own.

**Standing up.** The page's movements were made on a stooped body: standing still, a neck leaned as far as 89 degrees
where 12 is natural, with the shoulders up by the ears. `wear_human.py` stands each movement straight first, then
gives the person one of six ways of holding themselves (tall, easy, proud, loose, keen, shy). On the phone the
face tips to the street and the hand is at the ear, with a phone in it (`HoldPhone`).

**Outfits.** The 28 people keep their faces and change their clothes. `bases.json` makes each civilian once more plainly
dressed; `tailor.py` cuts tops, coats, trousers and skirts to that body from `wardrobe.json`: 76 outfits, three a person and one for each officer and paramedic,
chosen for who they are, with 265 colourings. All of them share one picture of cloths (`fabrics.py`: denim, knit,
flannel, wool, twill and so on), and the colours are given in the game (`FKerbsideWay`), so an outfit costs its
shape, about a megabyte, and no pictures. Hair and skin vary a shade too. Who wears what is settled by the person
and the day (`Chosen`): they change overnight..

**Small hairs.** Lashes and brow hairs stand where Humanoit's own do, with a short growth at the hairline and some
85 strands come loose: blades of three triangles, about 1,500 in all, gone in the first coarser cut.

**Movements.** The clips are turns of joints, so they are kept to the last key; the new body's joints are laid
under them. The hips go by the length of the new legs, and each moment is raised or lowered until the lowest
point of the body is where the old one's was: 1 to 2 cm, standing and walking.

**Terms.** Humanoit's code is MIT. The character it fits is Epic's MetaHuman data, under the Unreal Engine
agreement, which the owner accepted on 23 December 2026. So the bodies and anything made from them stay in the
Unreal build: not in this repository, not in the asset store, not on the web page. The tools here hold none of it.
Giving the Unreal app to other people needs an end user agreement that disclaims Epic's warranties.

## Seen in the city, 24 December

Nobody in the city wore an outfit: a body's clips were looked for in the four folders above it, an outfit's lie five
up, and every one was turned down as having none (the line-up the outfits were judged in stands them up by itself, and
did not ask). `FKerbsideGaitClips::Folders` looks far enough, a test holds it, and the live city says at the start how
many outfits are worn: "80 of 80".

## Players for the courts, 26 December

Six more bodies were made for basketball, and eight of the city's got a player's outfit and shoes: docs/181.
