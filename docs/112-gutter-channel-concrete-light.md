# 112 · A gutter that is a channel, drains it falls to, concrete in sun and shade, weather by place

2026-12-06, after docs/110 (the sidewalk as one system). The owner's ask:

> continue with the plan including sun and shade calibration if not done, weathering, and most
> importantly a clean dedicated gutter channel since we already have the measurements for it,
> and the storm drains should have a dip so water would actually flow down the gutters and
> through a realistic gutter into the sewers.

(The planting plan asked for with it is docs/113. This work rides in the gaps-and-heights PR, not
in #287.)

## The gutter

It was a flat ribbon 46 cm wide laid three centimetres **over** the road, with a flat apron
sheet and a flat grate at each drain. It is the channel now (`src/smc/waterworks/renderer.mjs`,
copied to `docs/waterworks-renderer.mjs`; `GUTTER`):

- **The pan** is San Francisco's curb and gutter: 18 inches, falling an inch and a half (3.8 cm)
  from the asphalt's edge to the **flow line** at the kerb's foot. Three corners a metre: the
  kerb's face at the road's top, the flow line under it, the asphalt's edge flush with the road.
  The kerb's face is carried down to the flow line.
- **At a catch basin** the pan is dished a further inch and a half (4 cm), full within 0.45 m
  and eased out over 1.6 m either side (`drainDip`), so the flow line runs down into the inlet
  from both ways. The grate lies in the dish at the pan's depth; the kerb opening's mouth
  reaches down to the flow line; the flat apron sheet is not drawn where a pan is laid (the
  pan is the apron). 199 of the Marina's 433 drains stand in a laid gutter.
- Along the street the pan follows the ground, so it falls as the street does; the wet line to
  each drain lies on the flow line.

**How a dip is drawn under a road that is not cut.** The pan's geometry is really under the
road's top. The road is not cut open for it (51 km of kerb in the Marina). Instead each vertex
says how far under the road's top it is (`kbSink`), and the material (`sunkenMaterial`) writes
the depth the road's surface has along the same ray from the eye (the vertex pulled toward the
eye by its depth over the sine of the ray's angle to the ground, on the logarithmic depth
buffer and the plain one alike). So the pan is drawn where a dip is, with a dip's perspective
and its own facing to the light, and it goes behind a wheel, a kerb or a wall exactly as paint
on the road does. It is taken as 3.5 cm deeper again to clear the road's own chords on a hill,
which is what the old lift was for; a tyre standing in the gutter loses that much of its foot,
as it did to the lift.

## Concrete in sun and shade

The city's sun and sky are not changed. What changes is what the concrete family makes of them
(`PROXY_LIGHT.concreteLight`, applied in the light stage for every scored concrete kind): the
sun on it 10% up and warm (1.10, 1.04, 0.94); the sky's light in the open a touch cool
(0.96, 0.98, 1.02); in shadow cooler and darker (0.78, 0.83, 0.92), eased by how much sun
reaches the pixel. So shade on a walk reads as shade. One switch (`enabled`).

## Weather by place

Three more layers in the one weather (`NEAR_SURFACE.concreteWeather`), each placed:

- **Under a tree's crown**: leaf stain and damp in the blotches' own shapes, moss in the joints.
- **By a wall** that shuts off the sky: dust and grime.
- **Where feet go** (the walk's middle, 0.7 to 3.4 m in from the kerb): less dirt, a touch
  paler and smoother.

Where a crown is and where a wall shuts off the sky are read from the stand-in light's own maps
(its canopy and sky-openness channels), which are metres to a texel: zones, not edges. The
gutter side was already placed (docs/110).

## What was checked, and what was not

Checked in the running page (the Marina, headless, pictures looked at): the pan as a grey band
along the kerb with its darker flow line, behind parked cars' wheels and in front of the road;
a drain with its grate in the gutter; the red kerb's paint down to the pan; the walks in the
noon sun warmer than before. No exception, no shader refused, compile gate none late. Tests:
`tests/test_waterworks.py` (the channel's depths at and away from a drain, the grate in the
dish, no apron over a pan), `tests/sidewalk_system.test.mjs`.

Not checked: the dish itself was not seen clearly as a dish in the pictures (they were taken
from 1 to 2 m; nothing was measured on screen); a kerb opening at a dropped kerb stands proud of
the kerb as a dark block (it did before; not changed); the shade's look under a tree and beside
a building at a low sun; the placed weather by eye against a tree and a wall; frame rate; the
headset (gutters are off there); other regions.

## Not done

- Water itself (a film or a trickle in the flow line when it rains).
- The road's own crown: the asphalt is still flat from kerb to kerb.
- A gutter along islands and medians (none is laid there, as before).
