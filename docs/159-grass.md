# Grass round the player, and painted entries (docs/159)

The owner, 2026-12-23: the Spawn world's 3D grass round the character, in back yards and open ground,
thinner on forest floors; the bushes and small plants stay; the flat grass texture where the 3D is out
of view. And the inside walls of a set-back entry carry the house's own cladding, painted light.

## Grass (its blades since replaced: docs/183)

`docs/grass-strands.mjs`, rewritten from the owner's Spawn world's own fescue (its idea and its
numbers; no code pasted).

- The ground is planted in half-metre sods, each a copy of one of six shapes: 1,024 blades under
  the feet, 12 at 28 m, where the last of them goes over into the lawn's own picture. That picture
  is under all of it, so a sod not drawn is the old texture and nothing pops.
- Blades are curved, bent by the wind and by feet, and lit through from behind.
- Only the sods in view are drawn. A shift per sod hides the planting grid.
- Forest floor carries 28% of a lawn's (`SWARD`); how much of a wood a place is comes from the trees
  round it. Beds, bushes and small plants are as they were.

Unreal gets the same blades and the same shader (`tools/unreal/grass_sods.mjs`, `grass_setup.py`,
`KerbsideGrass.cpp`): sods planted per tile, six instanced levels filled a level a frame round the
eye, and the engine's own occlusion of instances leaves out what a house hides.

## Entries

`docs/house-detail.mjs` `entryPaint`: the walls either side of a set-back door, its jambs and the
soffit take the house's own cladding (shingle, board, stucco) in a light paint. Seven in ten are a
white or a beige; three in ten are the house's own colour made light. It is the same for a house every
time.
