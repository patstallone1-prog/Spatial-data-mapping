# 90. Car paint, crashes that answer the blow, and the ambulance crew

Asked for by the owner on 2026-12-01, four things:

1. "tone down car reflectiveness ... the white trucks especially look completely metallic and
   unpainted": paint that reads as paint under a clear coat, its glint following the body's real
   curve, no baked bright spots.
2. Traffic at an ambulance scene: brakes and waits once the ambulance is there, until it has gone;
   slows coming up to and going past someone hurt in the road, passing them in another lane or
   waiting when it cannot.
3. Crashes that "feel real and reactive to how the car strikes", checked over several rounds of
   renders.
4. The ambulance itself: the casualty "floats in the air until ambulance arrives", the crew come out
   without the stretcher and go back for it, and walk through their own ambulance.

This page says what changed and what was measured before and after. The physics agent's work
(docs/89: the Rapier ring, bodies.mjs, the world's damage record, the crash hand-off) is left as it
was: nothing here is a rigid-body solver, and bodies.mjs's laws are not touched.

## 1. Paint, not metal

| Where | Before | After |
|---|---|---|
| The full model's painted parts (`fleetMaterial`, standard) | metalness 0.35, roughness 0.45 | metalness 0, roughness 0.5 |
| The workshop's and the parked cars' paint (`vehicleMaterials().paint`) | metalness 0.45, roughness 0.38 | metalness 0, roughness 0.45 |
| The clear coat's lobe (`CAR_PAINT.gloss`, `KB_GLOSS`) | 0.2 | 0.3 |
| The sun's glint on a clear coat (module 02) | up to 8x the paint's own light | up to 2.5x (KB_PLAIN, the catalogue's bare metal and glass, keeps 8) |
| The sky in the clear coat (module 02) | the sky's light itself, full Fresnel to 1 at grazing | the sky's radiance (light / pi), Fresnel's grazing end held to 1 - roughness, ground colour below the horizon |
| A photographed paint atlas's own shading | clamp(lum / 0.72, 0.3, 1.18): its highlights brightened | shadows kept, anything above the mean pressed to 15% of its excess, at most 1.04 |

Why each: a third of a metal's sheen on every painted part made a white van mirror the whole sky,
so it read as bare steel. The low-poly bodies' facets are large, so a narrow lobe at 0.2 lit a whole
facet white at once: a spot that looks baked on. And a photographed atlas carries the glare of the day
it was photographed, fixed to the panel whichever way the sun now is.

Tests: `tests/city_car_gloss.test.mjs` (no metalness, the coat as the figures have it, the atlas's
glare pressed down), `tests/shader_programs.test.mjs` (the sky term and the lobe cap),
`tests/city_player_detail.test.mjs` (the full model's paint at metalness 0).

## 2. Traffic at a scene

`crash-scene.mjs holds()` says where traffic must yield: while the ambulance is at work (and while
its crew close up) a circle round it from 7.5 m to 22 m (it reaches the casualty plus 3.5 m), and
each casualty not yet on the stretcher, 1.3 m round where they lie. `view.mjs` hands them to the
drivers (`D.holds`, the casualty's only when they are on the road) and adds each casualty as a
standing blocker, so the drivers' own dodge (`planDodge`) passes them in the next lane over, or
waits when that lane is not free.

`fleet.mjs sceneHold()`:

- the ambulance: a car whose own way enters the circle brakes to stop short of it, and one already
  in it and heading further in stops where it is. The reason, "the ambulance at work", is one of
  `HARD_HOLD`'s, so nothing pushes on through.
- someone hurt in the road: within 28 m ahead and 6 m to either side a car comes down to a crawl
  (2.2 m/s plus what its braking distance allows), held until its tail is past them.

The ambulance itself, held up in traffic for more than 90 s and still more than 30 m from the
casualty, now goes on through (out over the middle line, the traffic not stopping it) instead of
stopping where it was and its crew wheeling the stretcher a block.

Tests: `tests/city_scene_yield.test.mjs` (stops before the circle, waits, goes when it has gone;
crawls by someone hurt, swinging out round them in their own lane), and the last test of
`tests/city_ambulance_steps.test.mjs` (traffic held round a scene on the page).

## 3. Crashes that answer the blow

### Car against car (`impact-motion.mjs`, new)

`contactOf` finds where they meet: which face of the struck car (traced back along the closing
velocity, so an offset shunt is still into its back), how far along it, and where across the
striker's front. `blowOf` is a 2D impulse at that point, each car's mass and turning inertia
counted, a little restitution (0.12) and Coulomb friction across the contact. `slideOf` then lets
each car slide to rest on its tyres: scrubbed sideways (mu 0.8) harder than along its wheels
(0.55), its turn wound down, stopped short of a building's footprint. As they slide each is
followed against the other: one running on into the other gives it a second, dead blow along the
line between them (they go on together) as often as it happens, and two only turning into each
other part as they are, or stop where they met if they would go through (`footprintsMeet`). `view.mjs carHit` uses it for
the city's own cars and for you hitting one: each slid along its path (`slides`) and booked where
it comes to rest (the world record gets the rest pose, not the point of the blow).

Measured (two 1500 kg cars, the struck one standing; `node` on `carsMeet`):

| Blow | Struck car | Striker |
|---|---|---|
| T-bone, middle of the side, 13 m/s | 3.3 m sideways, 0 deg, 0.9 s | 3.0 m on |
| T-bone, behind the middle, 13 m/s | 3.3 m, spun 108 deg | 4.0 m, running on into it again |
| T-bone, middle, 6 m/s | 0.7 m | 0.6 m |
| Rear-end, square, 10 m/s | 2.9 m on, 0 deg | 1.8 m |
| Rear-end, offset 1.2 m, 10 m/s | 2.8 m, 42 deg | 3.1 m, 38 deg |
| Glancing (17 deg, at the corner), 12 m/s | 4.1 m, dragged 51 deg round | 4.2 m on, 31 deg |
| Head-on, 9 + 9 m/s, slightly offset | 0.15 m | 0.17 m |
| A car into a 9 t truck's side, 13 m/s | 0.26 m | stopped |

Before: every car-car crash stood both cars where they met, whatever the blow (the dent was the
only answer to it).

Tests: `tests/city_impact_motion.test.mjs`.

### Car against person (`crash.mjs struckBy`, `struckPose`)

Before, everyone struck was thrown straight on along the car's way and turned only by the clip.
Now `struckBy` gives `lateral_m` and `spin` from where across the front they were struck (and the
speed): square in the middle, straight on; off centre, out to that side and turned about by it,
harder the faster; over the wing on a corner, well clear of it. On the bonnet they move across it
no further than it reaches (they are carried); the rest of the way aside is flown and slid, with no
jump as they leave it. `view.mjs` draws them turned from the way they faced as it came round to
the blow's turn, and across while carried as well as after.

| Case (struck-sheet) | Before | After |
|---|---|---|
| wrap, 13 m/s, offset 0.6 | thrown 14.4 m straight on, 0 m aside, 0 deg | 14.4 m, 2.0 m aside, turned -48 deg |
| wrap, 13 m/s, offset -0.6 | the same as 0.6 | 14.4 m, -2.0 m aside, turned +48 deg |
| wrap, 9 m/s, middle | 7.1 m straight on | 7.1 m straight on (unchanged) |

Tests: `tests/city_struck_direction.test.mjs`.

## 4. The ambulance's crew (`ambulance-crew.mjs`, new)

The whole call is worked out once when the ambulance pulls up (`crewScript`) and played by time
(`crewAt`); `crash-scene.mjs` draws it. In order:

1. Each medic's cab door opens; they step out and it shuts (the driver on the left, the other on
   the right).
2. Each walks round their own side of the body to the back, by a way that keeps clear of it
   (`wayRound`: the shortest way round the body's grown corners, never through it).
3. The back doors open; the stretcher slides out on its rails, its legs letting down.
4. They wheel it round to the casualty (the way round the body again, wider for the stretcher)
   and set it beside them, along the way they lie; it is lowered.
5. Both go round to the far side, kneel and look them over, then lift them across onto it; it is
   raised.
6. They wheel it back round the side to the back, one steps aside and it rolls in; the back shuts.
   (More than one casualty: the stretcher comes out for each in turn.)
7. Each walks to their own door, opens it, gets in, and it shuts. Then it drives off.

The casualty lies where the fall left them until the crew lift them: the scene gives no pose for
them before that (before, the stretcher's height was put in place of theirs as soon as the
ambulance was called, which is what floated them). On their back a while, the Kimodo `LieHurt`
loop (captured lying, hips a hand off the road) is drawn with no lift of its own: it had been
lowered by the blow's clip's drop as well (that clip is posed at standing height), 0.8 m. On the
stretcher their own lying pose is raised by its deck.

Tests: `tests/city_ambulance_steps.test.mjs` (the order, never inside the body's footprint, two
casualties, lying on the ground until lifted, traffic held), `tests/city_ambulance_crew.test.mjs`.

## 5. The renders, round by round

Rendered headless (`tools/dev/kb_page.mjs`): in City mode for the street (step scripts staging a
car-car crash with `kerbsideCity().physics.crashCars` and a person struck and booked with
`world().npcCollision`, pictured by pinning the camera), and on the one-feature sheets
(`city/struck-sheet.html`, the new `city/meet-sheet.html`, `city/car-sheet.html`). The pictures are
in the session scratchpad, not in the repository.

| Round | What was rendered | What was seen | What changed |
|---|---|---|---|
| 0 (before) | struck-sheet on main: wrap 9 and 13 m/s, offset 0.6, vault, van, knock, roof | an off-centre strike threw the body dead straight, no sideways or turn | -- |
| 1 | struck-sheet after the first pass (offset +-0.6, over view) | out to the struck side 2.0 m and turned 48 deg, mirror for the other side; but on the bonnet the body drifted 1.4 m across, past the car's side, while still "on the car" -- and the page put none of that across on while carried, so it jumped sideways as it left the car | across held to the bonnet while carried, the rest flown and slid (no jump); the page adds it while carried |
| 1 | City: a person struck and booked, the ambulance called | the ambulance, held up in traffic, timed out after 90 s more than 100 m from the casualty and its crew wheeled the stretcher the whole block; the casualty lay at lift -0.68 (the blow's clip) and then 0.00 (LieHurt), on the ground | the ambulance goes on through when held up far off |
| 2 | City: seven car-car crashes, and the whole ambulance call from the strike to it driving off | crashes: each car pushed and spun by where it was struck -- but a glancing striker and a spun car's tail came to rest inside the car they hit. Ambulance: the casualty on the pavement until the crew came; the crew out of their doors, the stretcher out of the back, wheeled to the casualty and lowered, lifted onto it, wheeled back round the side and rolled in, both back in their cabs, driven off; the casualty on the deck, not floating | `carsMeet` follows both cars as they slide: one running into the other again gives it a second, dead blow (they go on together), as often as it happens; turning into each other they part, or stop if going through |
| 1 | car-sheet on main and after (box truck, van, cars; white paint, side on) | before, the white cab and box shaded grey-metallic, darkest where they face the sky; after, read as painted white (the sheet has no module 02, so the sun's glint and the sky term are not in it); in the street the camera did not land on a van close enough to judge | -- |
| 3 | meet-sheet (eight blows at their speeds, at 18 m/s, and into a 9 t body); struck-sheet (offset, vault, 16 m/s from the front) | no car passes through the other; a glancing striker now goes on 4.2 m and drags the car it caught 51 deg round; a car into a truck stops dead and moves it 0.3 m; the struck body stays over the bonnet while carried and goes off to the side as it falls | -- |

The best pictures (all under the session's `scratchpad/agent-b/shots/`):

- `struck0/wrap13_off_over.png` (before) and `struck2/wrap13_off_over.png` (after): the same strike,
  off centre, from above.
- `meet4/meet_default.png`, `meet3/meet_18.png`, `meet4/meet_truck.png`: two cars meeting.
- `s3_side_rear_13.jpg`, `s3_glance_12.jpg`: round 2 in the street (the overlap at rest that round 3
  fixed).
- `gloss_sheet/before_side.png` and `gloss_sheet/after_side.png`: the paint, before and after.
- `s3_amb_key.jpg` (the crew wheeling the casualty on the stretcher, loading at the back) and
  `s3_amb_w.jpg` (the call from above, every few seconds).

Not looked at by eye: the clear coat's sun glint and sky reflection on a van in the street (module 02;
the car sheet does not draw them); traffic actually queueing behind a working ambulance in the street (the
casualty in the rendered call lay on the pavement, so no car was held for them; the yield is
covered by `tests/city_scene_yield.test.mjs`), and a crash slide near you at full detail (the
rendered crashes were far from the walker, where the traffic is drawn a few times a second, so the
slide shows in steps there).
