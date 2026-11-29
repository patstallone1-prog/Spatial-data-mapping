# Streets: road grain, stop paint, stop poles, and the aerial review (2026-11-28)

The owner's asks, from the 2026-11-28 list: a road that looks like a road close to, with the
present look kept for the middle distance and one colour far off; stop paint that lies with the
street instead of at an angle to it or across its lanes; bus stop poles at the edge of the
pavement and never in the road; and the low-confidence islands and junctions gone over against
the best aerial photograph, without letting a photograph overrule a reliable record.

This also records the two tools every party of that day's work shared.

## The road in three ranges

Module 02, `NEAR_SURFACE`. The asphalt photograph is 3 mm a texel; under the walker's feet it was
a blur of soft squares. Now:

| Range | What is drawn | Decided by |
|---|---|---|
| Close to | The surface worked out at the pixel: stones of the aggregate about 12 mm across (dark basalt, grey, pale, red-brown chert, an occasional bright one) with the binder dark between them; bright specks; patches richer or leaner in binder; hairline cracks in the patches that have cracked. The photograph is read coarser here (its stains, not its texels). | The ground a pixel covers: stones under about 1 cm a pixel, specks and cracks under about 5 cm. No ring round the camera. |
| Middle | The photograph, as before. | |
| Far | One colour: the photograph fades between 90 m and 190 m from the eye (scaled by the quality preset's `lodScale`). | Distance. |

Paint on a road (lane lines, crossings, stop lines, words, stall marks) is a near kind of its
own, `road-paint`: a third of the asphalt's light and dark shows through it, a few flakes in a
hundred are gone on sound paint and about one part in seven where it is worn, and the road shows
through the gaps. A material is marked as road paint by `kbMarkRoadPaint` (module 05), and
`materialKey` now tells road paint from another white.

The fine grain is off at the Low preset (`fineGrain: false`).

Memory: the near photographs are loaded once a photograph instead of once a kind. The walk, the
narrow walk, the kerb and a driveway's apron are all the concrete photograph, and each kind had
loaded its own copy of it and of its relief.

Not done: the grain does not bend the light (no normal detail of its own), and wheel-path wear
on paint is noise, not where wheels actually run.

## Stop lines and STOP words

Module 20, `paintRoadLegends`.

- **Along the street's own line.** Paint was laid on a straight ray from the junction, on the
  direction read at the street's mouth. It is now laid in the way's own frame (`kbLegFrame`:
  the drawn centre line running out of the junction, its direction read over five metres).
  Measured in the page: of the Marina's 488 stop approaches, 195 were more than 0.3 m or
  2 degrees off their street at the word, the worst 5.05 m and 35 degrees
  (`kerbsideRoadLegends()` reports `realigned`, `maxOffM`, `maxTurnDeg`).
- **Never on a crossing.** Behind a crossing laid more than 22 degrees off square to the street
  (the wide mouth of a street that meets its junction at a slant), the bar is square to the lanes
  behind the crossing's far end, instead of following the crossing as far as 22 degrees and lying
  across it. And whatever placed it, a bar is moved back along the street until it is 0.6 m
  clear of every crossing's paint, up to 9 m, or not laid; a word that would lie on a crossing
  is not laid. In the Marina 57 bars were moved back and 5 approaches are left without paint.

## Stop poles

Modules 19, 20, 29, 30 and `drawStops` in `docs/city/view.mjs`.

Every stop's pole stands at the pavement's edge, half a metre behind the kerb's face
(`stopFlagKerbSpot`), wherever its record puts the stop; on a verge where there is no poured
pavement behind the kerb (beside the Marina Green); never in the gap between a street's two
halves; a boarding island's pole stays on its island.

Two faults found on the way:

- The city's own red poles were stood at the schedule's stop point, which lies in the roadway as
  often as beside it.
- They were drawn at every Marina stop, a second pole beside the region's flag, because the
  check for "the region already has a flag here" looked only at the host page's flags and the
  Marina is the attached region. `ctx.stopFlags()` now includes the attached region's, and
  `ctx.stopFlagSpot(x, z)` gives the pavement-edge spot in whichever world draws the ground.

Measured in the page afterwards: 60 region flags and 9 city poles, none in a roadway, the median
0.5 m from the kerb; two stand further in (2.1 m and 3.7 m), on an island and where no kerb spot
was pavement. Four stops with no pavement within ten metres have no pole.

## The aerial review

`docs/aerial-review.json`, applied by `kbApplyAerialReview` (module 00);
`kerbsideAerialReview()` reports what it changed.

**Method.** For each low or medium confidence place in `docs/marina-confidence.json` (26
junctions, 5 traffic islands; the four "islands" over 1,500 m² are parks and blocks and are not
drawn as islands), a crop of the NOAA 2025 photograph (0.25 m, flown 2025-02-05 to 08, CC0) was
laid beside a plan view of the page at the same place and scale, north up, and read by eye.
21 of the 26 junctions and all 5 islands were read; five Lombard Street junctions of the same
kind as the ones read were not.

**The rules** (a photograph settles what no record says and what was only inferred; it never
overrules a record):

1. A crossing's colour is the photograph's. No source carries it.
2. A crossing mapped as two plain lines that the photograph shows, in sun, as a ladder becomes
   continental, unless the city's inventory is what says it is plain.
3. A crossing the inventory has and the photograph shows is drawn even when its mapped line is
   longer than a crossing is otherwise trusted to be (40 m; up to 60 m when confirmed).
4. An island known only from a photograph's outline, which the photograph shows cars standing
   on, is not drawn. A surveyed island is never dropped this way.
5. Where the photograph disagrees with the city's inventory or the survey, the record stands
   and the disagreement is written down (`conflicts`).
6. Nothing in shadow is judged.

**What it changed.**

| Place | Photograph | Change |
|---|---|---|
| Bay & Cervantes | every ladder is school yellow | 7 crossings yellow |
| Beach & Fillmore, east leg | a ladder, mapped as two lines | continental |
| Marina Boulevard at Avila and Casa | one ladder across the whole mouth; the inventory has it | confirmed, so drawn (its 44 m line was over the limit) |
| Lombard at Richardson | the 12 m² photograph-only island lies in the westbound lanes, cars on it, lidar flat | not drawn |

**Kept as recorded, against the photograph.**

- Avila & Prado: the photograph shows no paint on the west leg; the inventory has marked
  crossings on all three legs. The inventory stands.
- Lombard at Richardson: the photograph shows a raised median about 40 m long that no survey has.
  Nothing is drawn from a photograph alone.

**Known limit.** At Marina Boulevard, Avila and Casa the confirmed ladder is painted only across
one street's mouth: the page's corner wedge between the two streets reaches up to the crossing's
line, where the photograph shows open asphalt. The wedge comes from the kerb geometry, which a
photograph does not move.

## Shared tools of the day

- `tools/dev/kb_page.mjs`: this checkout's page in a fresh headless Chrome with the real GPU:
  waits for the world or the Marina, then runs ordered steps (scripts, key presses, clicks,
  pictures, a memory and frame measurement). Serves `docs/` itself and answers `/store/*` from
  the deployed site.
- `tools/dev/heavy_lock.mjs`: one heavy job at a time on the machine, first come, first served;
  refuses to start with under 3 GiB of disk. `KERBSIDE_HEAVY_LOCK` names another lock (a light
  one for small single-feature pages).

Baseline measured with it on main (City, the spawn, 1440 by 872): about 1,650 MB of heap after a
collection, 17.6 M visible triangles, 30 frames a second, no frame over 250 ms.
