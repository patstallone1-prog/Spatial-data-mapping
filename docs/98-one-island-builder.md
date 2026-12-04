# 98. One island builder, the sidewalk by the houses, and the clothing packs (2026-12-04)

This plan follows the 12-03 investigation of the kerb islands and the sidewalk near houses. Its
findings are restated briefly here, then the plan, then what was built and measured.

## What was wrong

**Kerb islands.** These were measured in a City build at `3bde75872`:

| Measure | Value |
|---|---|
| Islands laid | 161 |
| Sides per island | median 12; 98 islands over 10; worst 93 (the limit was 64) |
| Fragmented places | 25 places with 2–5 separate pieces within 4 m (64 pieces) |
| Islands on the drawn lanes | 12 with over a quarter of their area there, several 98–100% |
| Crossing pads near islands | 16, of which 10 not wholly on an island |
| Street lights on the road | 62 of 487; 49 moved to the kerb (up to 16 m), 11 onto a median, 2 not drawn |

The root causes:

1. **Eleven systems made island shapes, each patching the last.** They were:
   - the survey and aerial rings, trimmed off the roadway, joined on a grid, and tidied;
   - the mapped dividers;
   - the inferred medians between divided halves;
   - the transit islands;
   - the tree islands;
   - `settleStreetShapes`' rectangles and hulls;
   - the raised fill between island kerbs;
   - two asphalt fills;
   - the road skirts;
   - crossing pads grown into islands.
2. **The island was cut to the lanes.** The lanes came from OpenStreetMap's centre lines, and
   an island was trimmed point by point where they overlapped it, which left bites and
   triangles. An island confirmed by hand was laid whole over the lanes, and the cars drove
   through it.
3. **Poles and pads were moved to fit the island; it never grew to fit them.** Lights in the road
   were moved to the kerb. Medians were ended 1 m short of every crosswalk, so they never
   reached its pads.
4. **The systems disagreed on which islands exist.**
   - Crossings were split, and their pads placed, against every survey island line, before the
     islands were decided.
   - The islands kept only confirmed rings: 35 of the Marina's 76 survey islands were dropped.
5. **The gaps were filled with road.** The kerb-to-kerb fill ran before any island existed and
   never raised concrete once the islands file was there. Wherever an island was trimmed,
   dropped or cut short, its asphalt showed.

**The sidewalk by the houses.**

- **A lower strip of concrete showed.** A property-line underlay lies in the same concrete
  23 cm below the pavement. It showed wherever no frontage fill or setback paving covered it:
  of 39,266 frontage stations, only 12,290 were paved to the house. 16,763 were left because no
  house front stood within 4 m, and 1,708 for lawns.
- **The squares near the houses could belong to a different walk.** Each 6 m cell of the square
  grid takes its frame from whichever walk is nearest the cell's middle. Near the houses that
  was often another walk.
- **The square grid never forgot a walk.** Rebuilt windows added their walks again, and the
  grid's cell grew coarser as its extent grew.

## The plan

### A. One island builder (module 15, before any street is drawn)

Everything that needs to know where islands are asks this builder (`kbIslands`), and it is
decided before the crossings, pads, lights, fills and traffic that depend on it.

1. **Evidence.** Each candidate island gathers:
   - **Rings:**
     - the survey and aerial rings (`sf-corridor-islands.json`);
     - an unconfirmed survey ring, where a street light, a traffic signal or a crossing lands
       on it (the photograph could not see it raised; the city's own records put something on
       it);
     - the closed mapped dividers.

     A ring over `ISLAND_BUILD.area_max_m2` is a park or a block, not an island.
   - **Poles:** the city's street lights and signals within `pole_reach_m` of a ring, on the
     roadway side.
   - **Crossing pads:** each mapped crossing that crosses a ring has its two pads there. A
     crossing that ends within `pad_reach_m` short of a ring has its pad at its end. Each pad
     is the tactile pad's own size, set in from the kerb as the page lays it.
2. **One mask.** A candidate's rings, pads and poles are drawn on a 0.25 m grid. Each pad and
   pole is joined to the ring by the shortest bridge. Gaps narrower than `join_m` are closed,
   holes filled and slivers taken off. Rings whose masks touch are one island.
3. **Its shapes.** One to three shapes, each with fewer than ten sides:
   - **One shape.** The outline is reduced (Visvalingam–Whyatt) to the fewest sides, 3 to 9,
     that cover at least `fit_one` of the mask by intersection over union. No pad corner or
     pole is ever left outside: a corner whose removal would uncover one is kept.
   - **Two or three shapes**, only where one shape fits worse than `fit_one` and the split fits
     at least `fit_gain` better. The outline is reduced to at most 23 sides and cut along chords
     between its own vertices. Each piece has 3 to 9 sides, and the largest piece is as large as
     it can be (one shape carries the island).
   - **Every shape shares one whole side with another.** A chord is a side of both pieces it
     divides, and no chord is shorter than `shared_side_min_m` (0.6 m), so the shared side is a
     real side, never a point. A third piece is cut from one of the two; the first chord stays
     whole on one of them, so each of the three shares a whole side with another.
   - **Nothing fits.** The single best shape of up to 9 sides is used.
4. **Nothing is cut to the lanes.** The evidence decides where the island is.
   - A crossing lands on its kerb, with its pads on the island and no paint over it.
   - A light on it stays where the city put it.
5. **Its record.** `kbIslands` holds each island's shapes, outline, poles and pads.
   `surveyedIslandAt` and its family, the island kerb grid the crossings read, the frontage
   fill, `settleStreetShapes`, the pole rule and the traffic all ask it.

### B. Laying them (module 16)

- **One prism per shape.** Each is raised at the median kerb's height. Its UVs run along the
  island, and its top is stamped for walking.
- **Gone:** the trim, the grid join, the pad seeds and the tidier.
- **Kept:**
  - the road skirts under small islands;
  - the inferred medians between divided halves (`TWIN_DIVIDER_RINGS`), where no island
    stands. Each goes through the same shape fitting (under ten sides a shape, a shared side
    between shapes).
- **`settleStreetShapes`** no longer redraws walk scraps in the roadway as rectangles or hulls
  (a twelfth way to make an island). A scrap on an island is clipped to it. Any other scrap in
  the roadway is taken out, and the road-gap fill lays asphalt there.

### C. Traffic works with them (`docs/city/people.mjs`)

- **The islands go to the city.** The page hands its island shapes to the city
  (`ctx.islands`), and `setLaneIslands` files them on a grid.
- **Lanes keep clear.** A lane's leftmost position on a segment (`leftOf`) keeps
  `ISLAND_LANE_CLEAR_M` clear of any island on the left of the way's line along that segment.
  Where the street is then too narrow for its lanes, they all go to the kerb lane, as they do
  beside a twin's gap.

### D. Poles (module 21)

A light on an island stands where the city put it, because the island was built round it. A
light on the road with no island under it keeps today's rule.

### E. The sidewalk by the houses

1. **No lower strip.** The underlay stays a low backstop under the lawns. Wherever it would
   show behind the footway, the setback paving is laid over it at the pavement's own height:
   - out to the house front;
   - or, with no house front near, as far as the underlay itself reaches (its 8.6 m);
   - stopping at a lawn, a park, a planted lot or another carriageway, as before.

   The "open" stations that were left at the underlay's height are now paved at the
   pavement's.
2. **The setback reaches the house** where the front is up to 8.6 m back (was 4 m).
3. **The square frame is chosen by the walk the pixel is on.** Each cell keeps its two nearest
   walks, and a point uses the nearer of the two by its own distance, not the cell middle's.
4. **The grid keeps each walk once** (deduplicated by its spine). A window released forgets its
   walks.

### F. Other bugs from the investigation

- The island counters say what happened (`kerbsideIslands`: islands, shapes, sides, poles and
  pads held).
- Islands `settleStreetShapes` had redrawn had all-zero UVs; it no longer redraws them.
- `closed_in_survey` was never set in the data. The unconfirmed rule is replaced by the
  evidence rule (A1).

### G. Clothing

The five MakeHuman CC0 packs the owner approved are added to the crowd's wardrobe:

| Pack | Size | Contents |
|---|---|---|
| pants01 | 20 MB | cargo pants, jeans shorts, harem pants, wool pants |
| skirts01 | 28 MB | five skirts |
| dress01 | 44 MB | dresses and gowns |
| shirts01 | 23 MB | t-shirts, polo shirt, tops |
| shoes01 | 79 MB | shoes and boots |

They go in through the crowd's existing build (`tools/avatars/build_crowd_people.py`):

- **What went in (street clothes only).** 23 pieces were added:
  - tops: men's tee and polo; women's tee, camisole and keyhole tank; a tucked tee and a fisherman
    sweater for both;
  - bottoms: cargo pants, wool pants and jean shorts for both; four skirts for women (mini, tiered
    mini, tiered, long full);
  - dresses (women): shift, knee and midi halter, keyhole neck, tiered, and camisole with a full
    skirt. A dress is the new `dress` slot: top and bottom in one;
  - shoes: men's ankle boots and work boots; women's flats, ballet flats, T-bar and ankle boots;
    cloth shoes for both.

  Left out as costume: harem pants, kimono, tunic, flapper dress, hero and pirate boots, go-go and
  water boots, and the tube and halter tops.
- **Each piece is whole.** Only the old suits are split at the waist. Pieces are cut to 1,300
  triangles (2,000 for a dress, 420 for shoes).
- **The cover grew from 24 bits to 48.** The body's cover is now four 12-bit words (`_cover0`–`_cover3`),
  and the page passes four mask words (`kbMask` vec4, `coverMask`). The live men's body already had
  26 parts with bits, past the 24 a float holds exactly, so the last two hid the wrong skin. The new
  bodies use 36 bits (men) and 39 (women).
- **How the wardrobe picks them** (`crowdLook`):
  - a tee → the tees, polo, camisole, tank or a casual suit's top;
  - a sweatshirt → the sweater or a casual suit's top;
  - shorts → the jean shorts; a skirt → the skirts;
  - chinos → cargo, wool or casual trousers; work trousers → the work suit's or cargo;
  - `dressFor`'s new `frock`: 40% of skirts, from a stream of its own, so nothing else anyone wears
    changes. It is drawn as a dress in the top's colour;
  - work → boots; a skirt → flats, T-bar or ankle boots.

  Skirts, shorts, boots and flats are never chosen unless the look asks for them (`ASKED_ONLY`).
- **Clips.** The original three.js Soldier is not in the repo. The build's new `--clips-from` takes
  Idle, Walk and Run from the live build's GLBs (same skeleton), baked bone for bone. They match the
  live clips to within 1e-7.
- **Credits** are in the manifest's `credit` and docs/55.

### Checks

- `tests/island_builder.test.mjs`:
  - under ten sides a shape;
  - one shape where one fits;
  - every shape shares a whole side (at least 0.6 m) with another;
  - pads and poles inside;
  - nothing trimmed off the lanes.
- `tests/lane_islands.test.mjs`: lanes keep clear of an island on their left.
- The 12-03 City probe again: sides, pieces, lanes, pads and poles.

### Measured after (headless City, 2026-12-03)

| | Before (3bde75872) | After |
|---|---|---|
| Shape sides, median / max | 12 / 93 | 7 / 9 |
| Islands over 10 sides | 98 | 0 |
| Islands as 1 / 2 / 3 shapes | — | 122 / 17 / 17 |
| Split pieces without a shared side | — | 0 |
| Pads centred on an island, wholly on it | — | 11 of 12 (the last 0.11 m over, on the 1.5 m sliver of survey line 4311) |
| Lights still on the road after placing | — | 8 of 487 |
| Setback stations paved | 12,290 | 30,261 |

The builder's pad evidence follows module 09's own placement (`tactilePadCorners`):
- it counts an island within 2 m of a crossing's end, or up to 6 m ahead of it;
- it steps the pad on a quarter metre at a time, first wholly on the island and then within 0.2 m;
- module 09 then tries wholly-on before the 0.2 m slack.

22 islands lie where the lane model (`insideCarriageway`) puts lanes, mostly Marina Boulevard's lit median. Traffic keeps clear of them, but the lane paint is not cut around them.
