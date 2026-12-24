# roofs.json.gz (kerbside.roofs/1)

One gzipped JSON object. `roofs` is keyed by building id (the same ids as `sf-corridor-3d.json`). Beside it: `shapes`,
`coverings`, `things` (id to plain name), `sources`, `revision` of the rules, and `proved` (right, judged by eye).

**Where things are.** All rings and points are metres in the building's own frame, seen from above: x to the right along the
street side, y from the street to the rear. To map metres (EPSG:6339, UTM 10N):
`point = origin_utm10n + x * x_axis + y * y_axis`. `origin_utm10n` already holds the correction of the outline: the mapped
footprint was moved by `moved_m` (east, north). To keep a building where the game has it, subtract `moved_m`.
Heights are metres above `ground_m`, which is metres above sea level (NAVD88).

| Field | What it is |
|---|---|
| `state` | `measured`, or `no_roof` with `why` (48 of 9,172: nothing stood there in 2023, or it is underground) |
| `outline`, `roof_edge` | the footprint, and where the roof's surface really ends (without the open wells at its side) |
| `height_m` | `main` part and `top` |
| `shape` | `id`, `confidence`, `next` (second choice); `form` is the coarse class with `form_confidence`. If `id` is `none_fits`, `closest` names the nearest entry |
| `parts` | the levels and faces: `kind`, `ring`, `height_m` (its middle), `pitch_deg`, `area_m2`, `colour`, `covering`. `main_part` is the largest |
| `parts[].colour` | `hex` and `lab` with asphalt grey as the reference, `source` photograph. `only_in_shade`: do not use it. `covered_anew`: the roof was redone between 2022 and 2025, the newer colour is given |
| `parts[].covering` | `id`, `family`, `next`. Read the `family`: at 0.25 m a photograph cannot tell gravel from cap sheet |
| `facets` | the planes: `ring`, `height_m`, `pitch_deg`, `falls` (where water runs: degrees, 0 = +x, 90 = +y, counter-clockwise) |
| `things` | `kind` with `at`, `size` [long, short], `angle` of the long side (degrees counter-clockwise from +x), often `ring`; `railing` and `parapet` have `from`, `to`. `height_m` stands above the roof round it, `depth_m` goes below it |

**Confidence.** 0 to 1, never above what 40 random roofs showed: exact shape 34 of 40, coarse form 39 of 40, things real 152 of
248. By kind, real of judged, see `proved`: light wells 26/30, skylights 23/29, raised boxes 23/34, vents 38/65, but railings 6/21,
decks 5/10 and patches 1/12. Every railing and patch carries
`"not_proven": true`, because most of them were wrong. Suggested use: draw things from 0.5 up, and nothing marked `not_proven`. `how` is `measured` or `inferred`; no model has read any roof.

**Accuracy of the numbers.** Against the independent 2010 laser survey: roof level median 0.03 m off (10 roofs), pitch median 0.6
degrees off (18 faces of 10 roofs). Against the city's footprint heights: median 0.14 m off (1,516 roofs).

`roofs/<id>.svg` holds a drawing of each roof, `roofs/<id>.json` the full record with every number behind the choice.
