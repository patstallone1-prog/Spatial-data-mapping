# 183. Straight paint, whole corners, drains where the street needs them

2026-12-26. The owner: crosswalks with zigzag edges, messy corners "above all with drains", and whatever else is wrong
with the ground. Status of each part is said at its head; numbers not yet measured are not given.

## 1. The zigzag edges of the paint (Unreal)

*Cause found and fixed in the tools. The finished map is changed by `widen_city.py`.*

The ground takes its paint from two runtime virtual textures, one of colour and one of height. It lays paint where a
height read within 5 cm of it is the paint's. Every batch of tiles imported set the size of the two textures for its own
area, while the volume that holds them stayed that of the first area: 1,500 m square, -2.4 to 36.3 m high. So

- a point of the height texture was 9.16 cm wide (4.58 was meant), wider than the 5 cm the ground reads across. At the
  end of a bar the reads fell short in steps. Worked out: up to 3.3 cm at 9.5 degrees, 5.6 cm at 45 degrees;
- everything outside that square, or above 36 m, had no paint at all.

Now the textures are sized once for the whole city (`ground_setup.fit_volumes`), the height's point is under half the
5 cm read, and a batch of tiles leaves them alone (`tests/test_unreal_ground_layers.py`).

## 2. Corners (the page, so the website and Unreal)

*Module 19, `docs/street-corners.mjs`.*

A corner was what nine builders left: two walks, two kerbs, a square, a closing, strips, and two ramps with their
flares, each ended by its own rule. Where the rules disagreed a wedge of walk stood in the road, the kerb ended a metre
or more short, and the ramps showed their sides.

Now, with all of it laid and let down and the ground still flat, each corner is planned from its two kerb lines as
drawn. What was laid there is cut out along the plan's outline, and one piece is laid:

- one pavement, as deep as each street's walk, going out along each street past the last ramp;
- one kerb from one street round into the other, turned as widely as the crossings' pads leave room for, up to 3 m,
  and pressed down flush where a ramp or a driveway lets it down;
- the road in the tip the turn leaves, and one gutter strip round with the kerb.

A corner is left as it was laid, and counted with the reason, when its kerbs are not two straight lines, it is an
island's, a deck's or a driveway's, a third street crosses it, or it would meet a corner already laid
(`window.kerbsideStreetCorners()`).

`tools/dev/corner_audit.py` measures every corner from its kerb lines alone, so old and new are held to one test.

## 3. Drains

*`placeDrains` and `drainForm` in `src/smc/waterworks/renderer.mjs`.*

The data's point is a hint, good to a few metres. The rule:

1. A drain belongs to the nearest kerb within 8 m. One in the road with no kerb is not built. A yard's or a lot's drain
   stays where it is mapped.
2. It stands in the gutter against the kerb, where 1.5 m of kerb is whole and straight: no ramp, driveway, crossing,
   tree pit's edge or sign post, and never in the turn of a corner.
3. It may be moved up to 12 m along its kerb. Near a corner both streets' gutters are asked. The nearest place wins,
   with the lower gutter preferred: a metre of fall is worth 8 m of move, 6 m at most.
4. Two on one kerb within 3 m are one.
5. Type: the data's, except that a kerb with no walk behind it for the inlet's box has a flat grate, and an opening on a
   gutter steeper than 5% gets a grate in front of it.
6. The opening lies on the kerb's leaning face, a centimetre proud. (It was a black box standing 14 cm out in the
   gutter.) The kerb runs on unbroken over it.
7. With no such place within 12 m, none is built.

A tree pit is known here only through the kerb it touches; pits are set back from the kerb, so a drain's box beside one
is not checked against it.

## 4. The rest of the ground

`tools/unreal/export_tiles.mjs --ground-shapes <dir>` writes the ground's shapes alone, small enough for the whole city.
`tools/dev/ground_sweep.py` looks for holes, surfaces that flicker and ground that sticks up.
