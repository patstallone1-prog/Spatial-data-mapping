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

**To put a look in the game:** the values into `GRASS_LOOK`; `grass_sods.mjs`; the flat lawns' colour through
`lookColour` (the page's `GRASS_TEXTURES`, Unreal's lawn ground); then Unreal's grass material made again.

## Doors

A door in Unreal turned into the house whoever opened it, so on the way out it swept through you. It now turns away
from who opens it: in from the street, out over the step from inside (`UKerbsideDoorways::SideFor`). A sliding door
is as it was. The page walks you through its doors with a hand on them (docs/153) and never had this.

## Feet

Unreal carries a character 2 cm above the ground, and on a hill as much more as its flat foot is wide. The player's
body is now let down on to what is under its two feet after each frame's walk (`AKerbsideWalker::SetOnGround`): between
them on a slope, on the higher where one is over an edge, and up or down a kerb in a moment instead of in one frame.
`-KerbsideFeet` writes every frame's numbers during a tour.
