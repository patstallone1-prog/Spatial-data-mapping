# The grass editor, doors that open away from you, feet on the ground (docs/191)

From the owner's play of the Unreal city on 28 December 2026.

## The grass editor

`python3 tools/dev/grass_tuner/serve.py`, then http://127.0.0.1:8799. Sixteen sliders on the game's own
grass (`docs/grass-strands.mjs`), drawn by the game's own shader, with the game's setting beside yours. The lawn
is set; the park's, the meadow's and the wood's grass follow, because each is the same words with its own `SWARD`
(length, cover and kind). Looks only: where grass grows is not in it.

The numbers are `GRASS_LOOK`, in that one file. The page puts them in its shader, Unreal gets them through
`node tools/unreal/grass_sods.mjs` (`grass_shape.json`, read by `grass_setup.py`), and the editor has them as
uniforms. `lookColour` is the same change for a flat picture of a lawn, so that grass further off than any strand
can follow. The page's light is set so that the game's own setting is the colour an Unreal photo of a sunlit lawn has.

What the sliders show is kept in `~/Library/Application Support/Kerbside/grass-looks.json` ("current").

**The owner's look** went in on 28 December 2026 (its copy: `grass-looks-final-1228.json` beside it): about half as
light, a little browner and greyer, more light and dark between strands and more straw, a little thinner, longer and
more uneven, leaning half as much again, and darker at the root.

**To put another look in the game:**

1. The values into `GRASS_LOOK`, then `node tools/unreal/grass_sods.mjs`.
2. The page's flat lawns, under and beyond the strands, are painted with `lookColour` (module 16 `grassTexture`), so
   they follow by themselves. Build the page and its `envelopes.json`.
3. Unreal: `KERBSIDE_REFRESH=sward` with `tools/unreal/refresh_looks.py` puts the look in the grass material already
   made, and lays `lawn_share` on the flat lawns whose pictures were painted before the look (`ground_setup.py`
   `LAWN_BEFORE`: by the pictures' names, so an old export brought in again gets it too). Pictures painted since
   carry it. If the look changes again, the pictures made in between have to be added, with a share of their own.
   Unreal's grass is drawn at 0.8 of the page's lightness (`in_unreal`): against the paving beside it, it came out a
   quarter lighter than in the editor, in every colour alike. The parks beyond the edge of the city take the flat
   lawns' colour too (`far_city_setup.py` `FAR_LAWN`; on the page `TILE_LAWN`).
4. The distant copies of the squares hold the lawns as they were: made again at the next ground change.

## Doors

A door in Unreal turned into the house whoever opened it, so on the way out it swept through you. It now turns away
from who opens it: in from the street, out over the step from inside (`UKerbsideDoorways::SideFor`). A sliding door
is as it was. The page walks you through its doors with a hand on them (docs/153) and never had this.

## Feet

Unreal carries a character 2 cm above the ground, and on a hill as much more as its flat foot is wide. The player's
body is now let down on to what is under its two feet after each frame's walk (`AKerbsideWalker::SetOnGround`): between
them on a slope, on the higher where one is over an edge, and up or down a kerb in a moment instead of in one frame.
`-KerbsideFeet` writes every frame's numbers during a tour.

The view trembled for another reason. The engine's own camera lag moves in steps of a sixtieth of a second, so how far
the view was behind changed with the length of each frame: 1 to 4 cm from one frame to the next at a steady walk. It is
now worked out exactly for a frame of any length (`Behind`, `FollowView`), and follows the body where it is drawn.

## Slower on foot, quieter steps, and Unreal left open between photo jobs (28 December, late)

The owner: "slow down the character by about 20% and disable sprinting indoors", "make the sound of normal walking
quieter especially on grass with a louder sound when moving faster", "make sure it just stays open in between workers
photos".

* **Pace.** A walk is 3.22 m/s (was 4.02) and a sprint 4.29 (was 5.36) in Unreal and through the eyes on the page; the
  page's drawn-back view goes a fifth slower too. Indoors the sprint key does nothing. The stride is worked out from the
  real speed, so it follows by itself. Whoever runs after you, and how far off a step is heard, are set by your own
  paces (`rules.json` `law`): they are a fifth slower as well, or every chase would have been lost.
* **Steps.** `soundscape.mjs` `STEP_DB`: your walk is 8 dB under what it was, on grass 11, slower is quieter, and a run is
  as loud as it was. The people round you sound as before.
* **Unreal between photo jobs.** `tools/dev/open_game.mjs`: when a photo job is done and somebody waits for the lock, the
  game stays open and the next job's tour is handed to it, if the map, the settings, the plugin as built and the page's
  helper are the same. It closes before any job that builds, imports or tests, when nobody waits, after five tours, after a
  tour that left something behind (a console command, Enter), or by itself after two minutes. The memory guard and the
  owner's own start (`open.sh`) both close it. It always plays on a copy of the saved game.
* **The view at your shoulder.** With something close behind you the camera comes in and your own body is not drawn; the
  shirt and hair of a character dressed in pieces still were (and through their own eyes too): they are an actor of their
  own, which the engine gives no owner, so "not drawn to its owner" hid them from nobody. It is yours now, and
  `AKerbsideWalker::HideOwnBody` hides all of it together.
