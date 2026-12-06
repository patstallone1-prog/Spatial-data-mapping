# 114 · Shop fronts with a body: one composer for every store exterior

2026-12-06. The owner's ask:

> Rebuild the store exterior system. Some stores we have data on but I want to implement that
> data in a completely new body. The current exteriors look horrible: there is no building to
> building awareness, the colour just changes, and multiple different things overlap each other
> and make no aesthetic sense. Completely redesign the exteriors while keeping any measured
> windows, doors, material types, colours and broad signage placement. Your job is to figure out
> how to best fill in the rest to make it as realistic as possible. This must be a scalable
> system, so no going store by store analysing each yourself: needs a deterministic system.

## What was wrong

A store exterior is a plan (`kerbside.inferred_exterior/1`, 19,059 buildings in 241 files,
`docs/30`, `docs/69`): where a front's doors and windows are, its material, its palette, its
signs. The renderer drew that list literally: a flat wall in the tenant's colour from one end of
its span to the other, a box round each opening, each sign at the coordinates it came with.
Nothing related one tenant to the next or to the building they are both in, so a wall changed
colour at an arbitrary line, windows of neighbours in one building stood at different heights,
and signs, awnings and openings were placed without regard to each other.

Two things were also simply broken. The parts of a front were lit as if they faced into the
building on every building whose outline is wound clockwise (their normals pointed inward), so
those fronts were drawn dark. And a sign's lettering was stretched to its box.

## The body

`composePlan(plan, street)` (in `src/smc/exteriors/renderer.mjs`, served as
`docs/storefront-renderer.mjs`) takes a plan and returns the same plan with a body on every
front. It is a pure function of the plan and of the fronts beside it: no randomness, no
per-store rules, the same answer on every load. A front's anatomy is the one real shop fronts
have, bottom to top:

| Part | Whose it is | Rule |
| --- | --- | --- |
| Piers | the building | One at each end of a tenant: 0.38 m at a free end, 0.2 m each where two tenants of one building meet (together one pier), never over an opening, omitted under 0.1 m. In the colour of the wall above. A change of tenant colour now happens behind a pier. |
| Plinth | the building | 0.14 m, along the wall between the doors. |
| Bulkhead | the tenant | Under each shop window: a panelled timber riser, a metal kerb, or one base course along a masonry wall. |
| Glass | the tenant | Windows nobody measured stand on one sill line and stop at one head line a building; side-by-side windows become one run of equal lights between the things that do not move. The transom bar is at the height of the door's head, and a light is added over each door up to the same head. |
| Sign band | the tenant | Between the head of the glass and the cornice, between the piers. The sign sits in it. |
| Cornice | the building | Over the whole front at one height for every tenant on a wall (the highest band among them, where they are within 0.7 m). |
| Awning, lamps | the tenant | Where the sign is an awning's valance it gets its awning; otherwise by trade and by which way the front faces the sun; one awning shape a building. Never lower than 2.15 m. |

**Three fit-outs** for a front nobody read, one a building: *framed* (a painted timber shop front
let in between the piers), *glazed* (a metal storefront system, low sill, thin frames), *punched*
(openings in the building's own wall, a base course, a head over each). The plan's material
decides (wood is framed, metal panel and render are glazed, brick, stone and tile are punched);
stucco, which says nothing about the shop let into it, takes one of the three by the building's
id. A front with a door and no shop window (the way up to an office) is always a door in the
building's wall.

**Signs.** Every sign keeps its kind and its place along the front and is fitted to the body: a
fascia, channel letters or painted letters go in the sign band, in one clear stretch of it; a
valance sign makes its awning; canopy letters get a canopy over the door; a blade hangs at the
nearest pier, clear of heads and under the roof, and yields to a neighbour's blade at the same
party line; door lettering goes on the door's glass. A sign with nowhere to go on the wall goes
on the glass; 2 of 5,666 found no place and are left off. Lettering is now drawn at its own
proportions.

## What is kept exactly

- Every door and garage, read or not: rooms, walkers and the inside faces are bound to them.
- Every opening with a source (`source_id`, `measured`, `source_record`): position and size.
- A front somebody read (`observed_by`): all of its openings, its wall, frame, base and accent
  colours, its material, its read awnings, boards, blades, lights, pilasters and friezes. The body
  adds only a thin strip of the building's wall at its ends where there is room, a plinth and a
  cornice clear of every read part, and brings a read sign that hung past the roof down under it.
- Material and band height everywhere.

The page composes a plan once, where it binds it to a building (`storeExteriorFor`, module 00), so
the rooms behind the glass, the inside faces of the wall and the drawing all read the same
windows.

## Building to building

`streetIndex(collections)` puts every front's two ends in the world and says which front stands
past each end, facing the same way: a neighbour in the same building or the next. It is built
from every plan the page holds, not from what happens to be drawn, so the answer does not depend
on loading order. It is used for:

- **Piers:** half a pier where the neighbour is the same building, a whole one where it is not.
- **Colour:** a front nobody read takes a colour family from its trade's list (charcoal, cream,
  burgundy, green, navy, teal, ochre, plum, grey), in an order fixed by its id, skipping the
  family of the front on either side (and families that read alike across a street: navy and
  teal, charcoal and grey, red and plum) and, where it can, the family one further along. A read
  neighbour's colours count. Of a family's two tones it takes the one that stands off the
  building's own wall.
- **Blades:** two at one party line do not hang into each other.
- **One building:** fit-out, sill line, awning shape and metal finish are by the building's id,
  so every tenant in a building shares them.

## Drawing

Every solid part is painted on its vertices and drawn with one of three materials (matte, satin,
metal), so a building's piers, frames, boards, sills and cornice are one or two draws instead of
one a colour. Brick, tile, stone and siding walls carry their joints as a small grey picture
multiplied by the part's colour. Glass is unchanged (`__kerbsideRealGlass`). Read parts are drawn
by the reading's own code (`drawObserved`), given the body's list.

## How it was checked

- `docs/storefront-sheet.html`: a real block's plans on plain shells, without loading a city
  (`node tools/dev/kb_page.mjs --page storefront-sheet.html --ready "window.sheetReady"
  --query "at=lon,lat&view=x,y,nx,ny,dist"`). Chestnut Street (read and inferred fronts), Union
  Street (all inferred) and a downtown block were looked at before and after.
- `tests/storefront_body.test.mjs`, over all 3,199 plans (5,900 fronts) of the corridor file:
  doors, garages and sourced openings unmoved; read fronts' openings, colours and parts kept;
  no opening, pier, sign band, sign or awning on top of another; windows on shared lines;
  neighbours in different colour families whatever order the plans are read in; composing is
  repeatable and does not write to its input.

## Second round: names, one-storey shops, handles

The owner, after the first pictures: signs must stay on the building but may run to two lines or
lengthen to hold a full real name, never a street address; a one-storey shop (Peet's on Chestnut)
was drawn with a house on top; every store needs a real door with a handle, glass doors too.

- **Names.** `fitName` gives a name one line as long as it needs, or two lines where one will not
  fit and two come out larger; lettering was shrunk to the plan's box before. `isRealName` leaves
  off a sign whose text is a street address or a stand-in ("Storefront", "Vacant shop", "Shop
  (left neighbour)"). Every sign is clamped inside its own front and under the roof, and a read
  board that ran past the building's corner is slid back onto its wall.
- **One-storey shops.** The page counted storeys by height alone (`homeStoreyCount`: height / 3.2,
  rounded), so a 6.2 m cafe with no floor count became two storeys and got a row of made-up
  windows over the shop. `singleStoreyShop` (module 25): a building of shops under 7.0 m, with no
  map tag or photograph saying it has a floor above, is one storey and gets no made-up windows.
  A house, a taller building, and one the map or a photograph gives two floors are as they were.
- **Handles.** Every store already had a door (checked per tenant over all plans); its handle was
  a thin grey bar on grey glass. Each leaf now has a 0.56 m pull bar on a plate, standing off the
  door, bright on a dark frame and dark on a pale one.

Checked in this round: the names, clamps, doors and the storey rule by test over every plan
(`tests/storefront_body.test.mjs`: 134 names on two lines, no sign off its front or over its
roof, a door in every store, Peet's 6.2 m counted as one storey); handles and office doors by eye
on the sheet (Union Street); 1,199 Python and 198 Node selected tests. Not checked: Peet's itself
in the City page after the storey rule (three tries did not load while another session's page
runs held the machine), so that it now stands with no windows over the shop rests on the test.

## Shop buildings with no plan

About a fifth of the Marina's shop buildings (119 of 608) have no plan in the bundle and were
still drawn as a painted picture of a shop front (module 11 `addStorefronts`). `fallbackPlan`
makes one by rule for these, where the building binds: one front on its street wall, a bay a
named business, a door and shop windows in each, the mapped name as its sign (a name is never
made up), then the same body as every other front. Not where a person or a photograph has said
what the front is, where a garage is cut into that wall, or on a shaped roof; those keep what
they had. Such a front asks the street index who is beside it without entering it, so no other
building's answer changes.

## Results

- The real page, Kerbside City at the Marina, three headless runs: no exception, the compile gate
  1,660 gated and none late, 344 exteriors mounted, 73 plans made by rule. Pictures looked at:
  Pacific Catch / United Dumplings / Arlene's Cleaners (three inferred tenants in one building:
  shared piers and cornice, awnings, sign bands, the rooms behind the glass), Marina Sushi Bar
  (a framed front with its sign in its band), Peet's / American Giant / The Woodbridge and Paper
  Source (read fronts, as read).
- Tests: 1,199 Python and 163 Node selected tests pass; ruff clean.
- `docs/inferred-interiors/envelopes.json` regenerated.

Not checked:

- A rule-made front by eye: the twelve the page listed first stand on Union Street, outside the
  near detail of the run. The plans are made and tested; their drawing is the same code.
- Regions other than the San Francisco corridor (the composer is the same; their plans were not
  run through the tests), night, the headset build, frame rate before and after (one run: 14 to
  22 frames a second on a loaded machine, as before).
- North-facing fronts in dark buildings read dark; the colours were not tuned against the page's
  light beyond keeping a front 0.15 off its wall in lightness.

Not done: recessed entries, shop windows dressed with goods (the rooms behind show instead),
upper-floor detail (the page's own shell), re-running the Python engine or the published plans
(nothing in `storefront-exteriors.json` changed).

## Files

- `src/smc/exteriors/renderer.mjs` = `docs/storefront-renderer.mjs` (`composePlan`, `streetIndex`,
  `frontColours`, `drawBody`, `Mesher`, `fallbackPlan`), `docs/storefront-exteriors.manifest.json` (renderer hash)
- `src/smc/renderer/page/module/00-boot.js` (compose at bind, the street index, `storeFallbackPlan`),
  `12-what-a-roof-is-made.js` (the building's colour to the body),
  `25-one-physical-visual-shell-shared.js` (`singleStoreyShop`), `11-storefronts.js`
- `src/smc/exteriors/integration.py` (the hook it checks for), `docs/inferred-interiors/envelopes.json`
- `docs/storefront-sheet.html`, `tests/storefront_body.test.mjs`
