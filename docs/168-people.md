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

**Movements.** The clips are turns of joints, so they are kept to the last key; the new body's joints are laid
under them. The hips go by the length of the new legs, and each moment is raised or lowered until the lowest
point of the body is where the old one's was: 1 to 2 cm, standing and walking.

**Terms.** Humanoit's code is MIT. The character it fits is Epic's MetaHuman data, under the Unreal Engine
agreement, which the owner accepted on 23 December 2026. So the bodies and anything made from them stay in the
Unreal build: not in this repository, not in the asset store, not on the web page. The tools here hold none of it.
Giving the Unreal app to other people needs an end user agreement that disclaims Epic's warranties.
