# 218. Real plants in shops and homes

The owner, 1 January 2027: "make sure none of the decorative bushes in stores are those single shape green blobs but are all actual bushes".

**What was wrong.** A plant without a model of its own was drawn as a pot with one ball, 14 by 10 faces, stretched tall
(`docs/inferred-interiors/renderer.mjs`). In homes the export's limit then left out the smaller part, the pot, and the ball hung
in the air: 120 of the 372 in the map.

**What stands there now.** `docs/inferred-interiors/house-plants.mjs` picks a plant by the thing's name and fits it to its place: a
bush, a dracaena, two ferns, hydrangeas and lavender on the floor; small ferns and flowers on shelves. They are scans and models that
were in the repository already, put together into one file with one picture (`tools/plants/house_plants.mjs`, `docs/interior-assets/house-plants/`).
A plant keeps its shape (at most 1.3 times taller than it is wide for its kind) and its leaves stop short of the wall. No clipped
box: a ball of leaves is a green ball again from across a shop. Where the models cannot be read there is a pot of earth.
The export leaves a plant out whole or not at all (`tools/unreal/room_budget.mjs`).

**A map that is finished already** is mended without exporting its rooms again:

1. `tools/unreal/round_plants.py` reads the room models from their files, finds the balls by their shape and writes what comes out, with the exact
   number of faces. Of plants closer than 1.6 m in a row every second or third stays.
2. `tools/unreal/cut_openings.py` takes those faces out of the models as they stand. A plant whose count is not exact is left alone and named.
3. `tools/unreal/room_plants.mjs` makes a folder of additions: one model a block, one material, leaves cut out and seen from both sides.
4. `round_plants.py --count` says how many balls are left, and ends with 1 if there are any.

Not changed: the boxes a walker is stopped by (docs/193). Where one of a row went, its box stays; the plants on both sides are wider now.
