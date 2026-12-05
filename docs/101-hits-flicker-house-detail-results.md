# 101 · Hit volumes, flicker and house detail: what was built and measured

This is the results note for the plan in docs/100. It covers, desktop first (Mac and PC):
- what changed;
- how it was measured;
- what is still open.

## 1. Flicker: what was really there

docs/100 §4.1 blamed two things: `polygonOffset` not working, and "buildings drawn twice". Both
were wrong.
- **`polygonOffset` works.** Module 00's `LOGDEPTH_OFFSET` hook carries polygon-offset *units*
  into the log depth (since #184).
- **The "drawn twice" figure was a probe bug.** The overlap probe's polygon clip had its
  intersection sign flipped. With the clip fixed (it is checked against a known split quad that
  must give 0), the same building against itself comes to **0 m²**.

The probe was then run with the fix at two places: the Marina shops at spawn, and a block of row
houses with shells and furnished interiors. It counted surfaces that lie in one plane, face the same
way and overlap. Those are the ones that can fight for pixels. The real ones:

| Where | Before | Cause | Fix |
|---|---|---|---|
| Rooms: walls meeting walls | 525 m² over the 8 sample houses; 179 + 149 m² at the row-house block | Each wall box runs half its depth past its ends. Two walls in a line overlap face on face, and a corner's end lies in the other wall's face. The engine's layouts also give two walls over the same stretch of one line (38 pairs in the samples). | `docs/inferred-interiors/renderer.mjs`: a wall carrying on past a joint meets the next end to end; an end closing a corner stops 1.5 mm inside the face it meets (`JOINT_INSET_M`); each stretch of a line is drawn once (`wallPieces`). Samples: 525 → 38 m², and what is left is furniture (a bed's frame and headboard) and joints out of sight. |
| Rooms: floor slabs against the house shell | 17–18 m² a house | The subfloor and ceiling slabs ran out to the outline, which is the plane of the shell's outside face. Every floor line fought from the street. | The slabs are drawn 3 cm in from the outline (`SLAB_INSET_M`), still inside the walls. |
| House shell against the batched house's parapet | 14–18 triangles a house | The parapet is merged as a roof, so it was not hidden with its house's walls. The shell's walls run up past it, in the same plane. | Module 05 `addMerged` and module 12: a house's parapet carries the house id and is hidden with its walls (`withHomeWalls`). |
| House shell against a neighbour's wall | 105–327 m² a house | Two mapped footprints overlap, and the neighbour's wall stands exactly where the shell's does, facing the same way. | Module 25 `setCoincidentWallsHidden`: while a shell is drawn, other buildings' triangles lying wholly in its wall planes, and within its height, are folded away. They are put back when the shell goes, and folded again if the neighbour's own shell comes and goes. A taller neighbour's wall above the roof stays. |
| Shop preview room against its building | 37.5 m² | The preview box was the frontage's full width, with double-sided side walls in the building's own side walls (seen on corner shops). | `view.mjs`: the box is 3 cm in at the sides and back; the front stays on the window line. |
| Storefront frames | 12 m² at one front | Two openings side by side each put a jamb at the shared edge, and a door's head meets a transom's sill: the same box twice. | `storefront-renderer.mjs` `box`: an exact repeat is left out; an overlapping box stands 2 mm back on every face. The manifest's renderer hash is updated. |
| Indoors: the street's light on room surfaces | (docs/100 §4.2) | Room surfaces read the street's coarse proxy maps whenever the walker was not flagged indoors, and lost all shadow when they were. | Module 02 `KB_INDOOR`: a room material is lit by its own light (the fine sun shadow through the windows, and a fixed sky share), never the street maps. Fine shadows stay on indoors (module 27, `fine-shadows.mjs`). Shell linings, plain rooms, generated interiors and shop rooms are all flagged (`PROXY_LIGHT.indoorLight`). |
| Fine-shadow acne on grazing walls | (docs/100 §4.2) | A fixed bias on a wall the sun barely touches. | `kbFine`: bias grows with the slope (`1 + tan`); fades out edge-on. |

Left as they are, because they cannot flicker:
- gutters (`depthWrite: false`, drawn in order: 257 m² of self-overlap with nothing to fight);
- the inferred asphalt and grass fills (`depthTest: false`);
- party-wall faces that only meet back to back.

Still standing (small):
- the 3D tile tree's walls beside a few buildings (2–4 triangles each);
- photo detail parts of a batched house under its shell (2 triangles);
- ceiling against subfloor edges inside the walls (out of sight).

A house front at 13 m (`docs/101-house-detail.png`, night) was taken twice, the camera 3 mm apart.
0.2% of pixels changed: edges, the walker, the clock and far traffic. No surface on the front
speckles.

### How to measure it again

The probe is in the session scratchpad as `dup6.js`, run through `tools/dev/kb_page.mjs --js`.
- It buckets every visible triangle within 60 m by plane (3 mm) and facing.
- It clips each pair, after a self-test on a split quad that must give 0.
- It sums the overlap.

`tests/interior_wall_joints.test.mjs` does the same for the interior renderer, over the sample
houses. It fails on the old renderer: 8 m² for the test house, 95 m² for `osm-243591156`.

## 2. Hit volumes

- **`docs/city/hit-volumes.mjs`** is pure, with tests in `tests/hit_volumes.test.mjs`. It holds:
  - sphere, capsule and box shapes;
  - a swept test for a fist's path (`sweep`, `sweepFirst`; a tie at a joint goes to the part
    whose shaft it is on);
  - people as 17 parts on their bones;
  - cars as 29 parts;
  - things as 1–2 parts;
  - a broad-phase grid with per-kind budgets (8 people, 6 cars, 32 things armed at once).
- **`hit-reaction.mjs`** has one 17-part body (`BODY_PARTS`), each part with its zone, layers,
  fracture force and what a blow there does:
  - the head stuns, more easily from the side (the jaw);
  - the belly winds;
  - a raised forearm or upper arm blocks and passes on only its share of the push;
  - a shin buckles the leg;
  - a bare fist on bone can hurt the striker (`striker_hurt`).

  Old callers (an aimed height, or a zone) work as before. Tests: `tests/hit_parts.test.mjs`.
- **The crowd's bones on the CPU.** `npc-figures.mjs` `jointsOf(id)` poses each joint from the
  same baked skin matrices the shader draws with:
  - the two frames blended;
  - scaled to the person and turned their way.

  Someone not drawn falls back to an upright stance from body proportions (`restJoints`).
- **The punch in the City** (`view.mjs`):
  - `fistMeets` sweeps the walker's arm, shoulder to knuckles, against the target's parts, in both
    punch paths (`punchLands` and the captured move's `punchStep`).
  - The first part met is struck. A forearm in the way lands before the body's reach test does.
  - A fist that gets within the old reach and meets no part lands on the nearest part, so nothing
    that landed before now misses.
  - The part, its height and side go to `blowOn`.
  - The city is told the part and whether the striker was hurt.
  - A blocked blow reads "to a raised arm".
  - `kerbsideHits(id)` shows the last sweep, and where someone's joints are.

**In the City (headless, 2026-12-04).** Four punches on standing people landed:
- on the chest and on an upper arm in the way (`swept`: the arm's path met them first);
- twice on the head (`reach`: within the old reach, on the nearest part).

The crowd's figures were not drawn in the headless run, so these joints came from the upright
stand-in. `jointsOf` on drawn bones is still to be checked in a real window.

**Not done yet:**
- **Cars.** `carVolumes` gives 29 parts, but `strikeCar` still uses `car-strike.mjs` `carGap`, with
  its panes and four zones. Wiring the parts in needs:
  - the server (`world.mjs` `cmd_strike_vehicle`) to keep damage per part;
  - per-part drawn damage;
  - the catalogue forms `vehicle.windscreen`, `lamp`, `mirror`, `bumper` and `tyre`.

  The catalogue is CI-owned (`material-mechanics-engine`).
- **Objects.** Objects still meet as their middle. `objectVolumes` is ready, but there is no
  catalogue `hit` field yet.
- **Hits on the walker.** Their counter-punch still lands by distance.
- **The broad phase.** `createHitWorld` is built and tested but not yet fed each frame. The punch
  poses its one target directly.

## 3. House detail

- **`docs/house-detail.mjs`** is pure, with tests in `tests/house_detail.test.mjs`. It lays out:
  - window reveals into the wall's depth;
  - trim by cladding (full on brick, thin on stucco, none on glass), sills flush with the wall;
  - double-hung sashes with the upper sash proud of the lower, and muntins;
  - belt courses at the floor lines and a cap on a flat roof's front, kept clear of openings;
  - downspouts and shoes, the door lamp, house number and mailboxes;
  - gas and electric meters with conduit, and crawlspace vents on a raised floor;
  - grime at the foot of the walls and streaks under upper sills;
  - real blinds or curtains in some windows (seeded), never a painted room.
- **Module 25's house shell** draws them in its batched materials. Glass is set back in its reveal;
  stucco has a procedural normal and roughness. Garage doors get jambs, head, seal and raised
  panels.
- Nothing moves an opening, the footprint or the height. Everything sits on or in the measured
  walls.

## 4. Records

- Snapshot hashes updated:
  - `storefront-exteriors.manifest.json` renderer hash;
  - `inferred-interiors/envelopes.json` source hash (window envelopes unchanged).
- Four source-text tests were updated for the new structure:
  - punch: `fistMeets`;
  - fine map: `kbFine`;
  - shop room: indoor light.
