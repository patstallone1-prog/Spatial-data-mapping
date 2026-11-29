# 80 — Everything is a body: one law for any two things meeting

2026-11-28, party 2 of the overhaul. This is the record of what was found, what was built and how
each part was checked. `docs/62-material-mechanics.md` is still the reference for the contact
laws underneath (cutting, blunt blows, friction, layers and coats).

## What was wrong

1. **Walk-through shelves.** Two causes.
   * In fitted shops and houses a furnishing is a holder group named `furnishing:<role>` with its
     model under it. The collider index (`docs/object-catalogue.mjs`) asked only a mesh and its
     direct parent for a surface name. The stand-in box was solid; once the real model (nested
     deeper) replaced it, nothing of the piece was. Every modelled furnishing was walk-through.
   * In the city's own shop rooms the arrows were checked against the room's plan, but a click
     that walked you to a thing used the page's mover, which knew nothing of the fixtures.
     Party 3 fixed that side (their `inRoom`).
2. **"Items dropped in a crash."** Nothing ever left the inventory (the books' `crashYield` is
   empty). What was seen was `debrisAt`: every touch between cars threw 2 to 9 whole parts from
   the hand-made kit (a door, a bumper, a tyre, a spoiler) which lay in the road for two minutes.
3. **A car into anything fixed had no physics.** Health went by speed, the car's damage by three
   bands of speed, the same for a hedge and a concrete wall. Walls never took a mark. Glass
   never broke.
4. **A struck person** was the old box figure turned rigid about its feet, by speed alone.
5. **The catalogue** said what 97 archetypes are made of but not what they weigh, how they are
   held down or how they give. Fixtures and furniture by role, bins, hydrants, litter, long grass
   had no physical entry. Nothing said what a hand can take from the ground.
6. `mechanics-collide.mjs` treated anything without a mass as fixed for ever and a fixed thing as
   unbreakable: the "immovable by decree" the owner named.

## The data (docs/object-catalogue.json, `mechanics`)

| Section | What it holds |
|---|---|
| `holds` | How a thing is held to the world, eight kinds: `loose`, `wheeled`, `hung` (on a shelf or hook), `fastened` (fixings up to `pull_n`), `bolted` (`bolts`, `bolt_mm`, `circle_m`), `embedded` (`depth_m` in a soil, or in concrete or paving), `rooted`, `built_in`. Each says its law and its sources. |
| `bodies` | 180 entries: every archetype, and `furnishing:<role>` for 100 fixtures and pieces of furniture. Mass (`kg`, or `kg_per_m`, `kg_per_m2`, `kg_per_m3`), typical `size_m`, `hold`, a `form` where `forms` had none, `contents_kg` (loose goods it can shed), `soft` and its drag, `wall`, `post` (a fence's or rail's posts), `releases` (a hydrant: water). |
| `walls` | A wall as an assembly, one per cladding class plus partitions, shopfront glazing, roll-up doors and garden walls: the moment a metre run carries, weight per square metre, the share of its breaking load at which the face cracks, the work to break a square metre out. |
| `vehicles` | Eight classes: mass, crush stiffness of front, side and rear (force per metre of width, rising with crush), bumper and bonnet-edge heights, bonnet length, glass. `by_model` names each city model's class; an unlisted model is classed by its size. |
| `person` | Segment shares, how the trunk gives in a bump, step height, sole area. |
| `ground` | For each ground material: its substance and what a hand takes from it (the item, how much, the verb, what it leaves). |

New substances: bark mulch, HDPE. New archetypes: fire hydrant, litter bin, wheeled bin. New
surface names for eight that the code wrote but the catalogue did not list. 14 new sources
(crush stiffness, narrow objects, anchor bolts, Broms, tree anchorage, yield lines, wall
assemblies, plastic hinges, tipping, pedestrian kinematics, throw distance, glazing, body
segments, bumps).

`rules.json`: eight items that come from the ground (`grass_blades`, `fallen_leaves`, `twig`,
`pebble`, `handful_of_dirt`, `handful_of_sand`, `handful_of_gravel`, `handful_of_mulch`), their
materials in `handling.materials`, and `wall_m` on glass and ceramic (how thick a bottle or a
mug is, so the engine can tell whether it breaks). An item may carry its own `size_m` and
`wall_m`.

## The law (docs/city/bodies.mjs)

`createBodies(M, collisions, catalogue, rules, work)`. Pure: no three.js, no clock, no randomness.

**`body(ref)`** turns an archetype id, a surface name, `furnishing:<role>`, `item:<id>`,
`vehicle:<model>`, `wall:<cladding>` or `"person"` into one shape: mass, size, hold, layers and
section (from `mechanics-collide.mjs` `stats`), and where it applies its wall, vehicle or
person figures.

**`gives(Q, h, width)`** lists what Q can do when pressed at height `h`, weakest first, each with
the force that starts it and the work to finish it:

| What gives | Force | Then |
|---|---|---|
| A loose thing slides | μ m g | free |
| A loose thing tall for its base tips | m g (b/2) / h, when that is less than sliding | free; goes over if its turning energy passes m g × the rise of its centre of mass, else rocks |
| Fixings tear off | `pull_n` | free |
| Bolts shear or the base turns over | min(far bolts' tension × lever / h, 0.6 × all bolts) | free |
| A post in soil ploughs out | Broms: 9 c d over the length below 1.5 d, plus the frictional part | leans, then down |
| A root plate turns | 120 kN m per m³ of dbh² × height, over h | leans, then uprooted |
| A ductile post bends | σ_y Z_p / h, absorbing M_p × angle to 1.2 rad | bent, then folded |
| A wooden or brittle post snaps | σ_u Z / h | free |
| A pane or a slat breaks | its plate or beam strength | shattered or broken |
| A wall is breached | 2π(m + m') widened for the patch struck; its face cracks at a share of that | a plug of its weight carried off |

**`meet(P, Q, {speed})`**. The force between them rises until the blow's energy is spent. On the
way each thing Q can do is met in turn: what only soaks up work and stays (a skin dishing in, a
slat breaking on a bench still bolted down) is paid for and passed; what lets Q go ends it, and
what is left of P's motion is shared with what came free, momentum kept. P gives too: a vehicle
crushes by its class's stiffness over the width engaged (a pole engages its own width and what
the sheet metal beside it drags in, so it goes deep); a person gives like a spring; anything else
by its shape's stiffness. Past the end of a car's crush the passenger cell takes it, ten times as
stiff. From the result come the car's crush depth and level, which panes went (the laminated
windscreen cracks when the crush reaches it or a tall narrow thing has gone most of the bonnet's
length; tempered panes go when the frame folds on them), the struck thing's word (`holds`,
`cracked`, `bowed`, `breached`, `bent`, `folded`, `leaning`, `torn_out`, `uprooted`, `snapped`,
`sheared`, `torn_off`, `shattered`, `broken`, `slid`, `rolled`, `tipped`, `rocked`), how far it
went, what it shed, and the marks the contact left in each one's layers.

**`walkInto(Q, {speed, strength})`**. Underfoot: a flat layer is trodden on (crushed where the
sole's pressure passes what it carries: dry leaves crunch), a stick snaps if the body's weight
passes its section's strength, a small loose thing is kicked on by the leg's mass. Soft things
(grass, a shrub) are pushed through against their drag. At body height it is a bump with 40% of
the body's mass behind a 20 kN/m spring (about 1 kN at a walk), run through `meet`; the answer is
`shoved` (knocked along or over without breaking stride), `pushed` (moved with effort), or
`blocked`, by the force the thing needs against what the walker can push.

**`drop(item, onto, {height})`**. A soft surface beds the item in and takes up energy as a
spring as far as its thickness allows; what is left goes through `impact`. A brittle shell
shatters when that passes its fracture work.

**`ground(surface)`** says what the ground is and what a hand takes from it.

### What comes out (the engine's own figures, a 1,500 kg car)

| Into | 11 mph | 20 mph | 30 mph |
|---|---|---|---|
| Parking meter | folded flat; car goes on at 8 | folded; 19 | folded; 29 |
| Street light (4 × 25 mm bolts) | holds; car crushed 29 cm | bent 49°; car stops | folded; car goes on at 20 |
| Wooden utility pole | holds; 26 cm | holds; 55 cm | holds; 83 cm, windscreen cracks (snaps at 45) |
| Board fence | posts torn out; car at 11 | 20 | 30 |
| Hydrant | sheared, water; car at 10 | 19 | 28 |
| Bolted bench | bolts sheared, thrown 1.7 m | 13 m | 34 m |
| Tree, 30 cm | holds; 25 cm | holds; 54 cm | uprooted; car at 12 |
| Tree, 60 cm | holds | holds | holds; 72 cm |
| Wall, wood frame and stucco | cracked; 9 cm | broken through; car at 5 | through; 20 |
| Wall, brick | cracked | cracked; 29 cm | broken through; car at 5 |
| Wall, reinforced concrete | holds | holds; 29 cm | holds; 52 cm |
| Concrete divider, 2 t | slid 0.9 m | 2.9 m | 6.4 m |

On foot at a walk: a dining chair is knocked 38 cm aside; a dining table shifts when pushed; a
loaded gondola stops you and sheds about 4 kg; a free-standing shelf rocks, and goes over at a
sprint; a braked car stops you and rocks 9 mm on its springs, in neutral it rolls to a full push.

## A struck person (docs/city/crash.mjs)

`struckBy({speed, vehicle, person, offset, braking})` chooses by where the front meets the body:

| Kind | When | What happens |
|---|---|---|
| `nudge` | under 1.2 m/s | stays standing |
| `knock` | a low front under 4 m/s | sat on the bonnet's edge and dropped |
| `wrap` | a low front, 4 m/s and over | legs taken, folded onto the bonnet, head on the bonnet or windscreen a wrap-around distance back, carried while the car brakes, off its front |
| `fender_vault` | struck near a corner | off over the wing, lands on their side |
| `roof_vault` | 15.5 m/s and over, not braking | over the roof |
| `forward` | a front as tall as their centre of mass (van, bus, any car against a child) | thrown ahead, lands face down |
| `run_under` | the same, under 5 m/s | knocked down and gone over |

The throw is Searle's: the body leaves at a share of the car's speed (0.8 in a wrap, nearly all
thrown ahead, and off a braking car at the speed the car has come down to) and slides on a
road's friction on a tumbling body, 0.66. At 30 mph, braking, that is about 15 m from where they
stood. A head on the windscreen cracks it from 5.5 m/s; the bonnet is dented.

`struckPose(plan, age)` gives where the body is (along, across, pelvis height), whether it is on
the car and how far back, and `u`, the place in the struck clip. `STRUCK_CLIPS` are three clips
(wrap, forward, vault) that are worked out, not captured: the trunk's turns are set at each
phase's end, and each limb is a damped pendulum hung on the trunk, thrown the other way by the
trunk's own turning and pulled toward where that phase leaves it lying. So the limbs trail,
overshoot and settle.

The crowd's figures (`npc-figures.mjs`) pose those clips onto their own bones at the bake
(33 frames each) and play them at the time the page gives (`moveAt`), in step with the body's
path. The old box figure, where one is still drawn, is turned and its limbs set by the same clip.

**The state left for the ambulance** (`rests.get(id)`): `{ x, z, yaw, crash: true, lying:
"supine" | "prone" | "side", under, lift, clip, pose, struck: { kind, speed_mps, thrown_m,
head_on }, t }`.

## A car's damage (docs/city/crash.mjs, crash-effects.mjs)

* `impactOn` takes what the meeting worked out: `level` (crush as a share of the most that end
  gives), `glass` (the panes that went), `wide` (the share of the end's width engaged). With only
  a speed (the books' crashes between the city's own cars) the old bands still stand in.
* `crumple` pushes a narrow thing in as a notch its own width; a wall takes the whole width.
* `glassOf` works on any model's glass part with no naming: each triangle is a pane by where it is
  and which way it faces. Tempered panes that went are taken out of the index; a cracked
  windscreen stays and is crazed through the marks overlay. One shared material for all marks, as
  before: no material per car.
* `carMeets` wraps the meeting for the page: the car's `where`, its speed after, the change of
  speed (which is what hurts those inside, not the speed it was doing), the thing's fate
  (`stands`, `cracked`, `breached`, `leans`, `down`, `gone`, `moved`) and the small stuff that
  comes off.
* `createShards`: glass dice, chips, splinters and bits of trim as one instanced mesh with one
  material, 360 at most, flat arrays, nothing allocated in a frame, nothing to step once they
  lie still. The debris kit is no longer loaded or thrown. Nothing of a crash can be picked up.

## In the page

* **Driving into something** (`view.mjs` `crashTarget`, `crashInto`): the nearest solid thing
  across the car's leading end, a tree out in the landscape, or a building's wall. The thing is
  then left as the meeting says: an instance is turned about its foot (leaning by the angle the
  plastic hinge took, or laid down beside the car's way), a pane is gone, a wall gets a crack or
  a hole drawn on it (two shared pictures), fragments fly. The city's books hear of what was
  broken (its repair, a fine if seen). The car goes on at the speed the meeting left it.
* **Car on car**: each crushed by its own stiffness where it was struck; glass where a pane went.
* **A person**: `struck` plans the reaction from the car's class, the person's height and where
  across the front they stood; the frame loop keeps them on the bonnet of the actual car while
  carried.
* **On foot** (`walkerMeets`, called by the page's mover when a step meets a collider): a holder
  is shoved along (over a quarter of a second), tipped (a quarter turn about its foot), or rocked
  (a few degrees and back); a loaded shelf sheds small things onto the floor; a notice says what
  happened. A thing is not pushed into a wall or another thing. In the city's own shop rooms,
  where the plan holds you off the fixtures, walking into one is still a bump (`shopBump`).
* **Colliders** (`object-catalogue.mjs`): a `furnishing:` holder is one solid box (its layout
  size, else the box round what is under it), whatever the depth of its model, and the box
  follows the holder when it is pushed.
* **The ground**: `kerbsideCity().physics.groundAt(x, z, surface?)`; world command `take_ground`.
* `kerbsideCity().physics`: `body`, `meet`, `walkInto`, `drop`, `groundAt`, `on("shed" | "moved" |
  "broke" | "crash", fn)`, and check hooks (`wheel`, `stage`, `approach`, `wallNear`, `near`,
  `strikeNearest`, `state`).

## How it was checked

* `tests/city_bodies.test.mjs` (21 tests): the table of unlike pairs (car into pole, fence, wall;
  walls by construction; poles by section and hold, including the same light on thinner bolts;
  trees by size; loose things; car on car; glass; the crush law against its formula and energy
  never made); on foot; dropped things; the ground; coverage (every archetype is a body, every
  body entry is well formed, every city vehicle model has a class, every rules item has a
  substance, every furnishing role found in the shop-room code, the page's furniture code and the
  interiors on disk has an entry, every surface name the code writes resolves); the colliders;
  the wiring.
* `tests/city_crash.test.mjs` (5 new): damage by level, the notch, glass, the struck kinds and
  throw distances, the path continuous and the clip in step, limbs that move, trail and settle.
* `tests/city_crash_effects.test.mjs` (3): three fates and three sets of marks; only small stuff
  comes off; the fragments are one mesh and come to rest.
* Sheets, opened with `tools/dev/kb_page.mjs`: `docs/city/struck-sheet.html` (the crowd's own
  figure through one impact) and `docs/city/crash-sheet.html` (one car as each meeting leaves
  it). Pictures in `build/checks/` (not kept in git).
* The whole Marina in City mode, a bought car staged at each thing and driven into it through the
  ordinary `drive()` path (five loads, 2026-11-29):
  * a parking meter at 20 mph: folded flat, the car goes on at 16 mph; seen lying on the pavement
    beside the car's way;
  * a chain-link fence at 19 mph: folded flat, the car goes on at 18 mph;
  * a street tree at 24 mph: holds, the car's front pushed in 48 cm, -11 health;
  * a stucco shop front at 10 mph: cracked, the car dented 4 to 6 cm, no harm; at 19 mph: bowed
    in, 25 cm, -5 health; at 26 to 29 mph: broken through (the hole drawn, chips on the ground),
    28 cm, the car left with 11 to 20 mph;
  * a person at 19 mph: wrapped, the windscreen cracked (`glass [1,0,0,0]` on the car's record);
    another caught by the corner: off over the wing, left lying on their side;
  * in a city shop room (a bookshop), the arrows walked into a display table: stopped, "The
    display table shifts as you push", `shed` events;
  * after every crash the fragments count was 0, 40 or 80 and nothing could be picked up.
  Found and fixed on the way: a car stopped by its body (not its middle) was never counted as a
  hit; a car leaving the road was cut to a crawl at once, so nothing off the road was ever hit
  hard; what a crash laid over was stood up again by the next sync with the books.

## What is not done

* A car that breaks through a wall stops at it with the hole drawn: it does not go into the
  building (the buildings' footprints still hold the car out).
* Not seen in the whole Marina: a street light struck (the staged run-ups met a wall first; the
  meter and the sheet stand for poles), a picture of the struck person in mid-reaction (seen on
  the sheet, with the crowd's own figures), the crazed windscreen on the driven car (seen on
  the sheet), a furnishing in a fitted interior shoved or tipped (the collider and the law are
  tested in Node; in City mode the Marina's shops are the city's own rooms).
* A fence drawn as one run gets a gap the car's width; the fallen panel is not drawn.
* The player's own body, hit by a car, is still knocked back as before; the struck clips are on
  the city's people.
* What a shelf sheds is drawn as small packets on the floor, not as the shelf's own products
  taken off it (that is party 3's shelf stock; the `shed` event carries what they need).
* Litter and twigs in the street are trodden on in the law but nothing is drawn or heard of it.
* The city's own cars do not leave the road, so only the player's car meets poles and walls.
* A wall's cladding is taken as stucco unless the place names one; the city's places name none yet.
* The server's books still price a crash by its speed (`harm.vehicle`); the page sends the change
  of speed the meeting worked out.
