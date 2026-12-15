# 130. The grip engine

Asked for by the owner on 2026-12-13: what you carry should be held the way a hand would hold
it -- by its handle if it has one, off its blade, turned to rest the way it should, with a second
hand where one is not enough -- worked out ahead of time for each hand so the fingers close on
the thing's own surface, and all of it inside the existing handling and collision flow, without
becoming a memory hog.

Before this, a held thing was one of four fixed poses (`handling.mjs` hold: hand, tool,
two_hands, shoulder): a "hand" or "tool" item was made a child of the right hand bone at the
wrist, whatever way the bone pointed; a two-handed one floated at the chest; a shoulder one lay
at the shoulder. No finger moved, and the thing had no shape as far as walls were concerned.

## 1. The pieces

| File | What it is |
|---|---|
| `docs/city/grip.mjs` | Pure rules. `factsOf` (what the thing is to a hand), `gripPlan` (the ladder, the movement stipulations, the carry and action states), `holdsThrough`, `tierOf`, `canGrip`. |
| `docs/city/grip-solve.mjs` | Pure. `solveWrap` closes a hand onto the thing's shape; `createWrapCache` (stored + lazy, capped); `solvedGrip` (plan + wraps, one fallback rung). |
| `docs/city/grip-play.mjs` | The page side: the held thing's holder, the arms brought to it, hands turned, finger bones laid along the wrap, the held rod for collisions, the release on a blow. |
| `tools/build_grip_data.mjs` → `docs/city/grips.json` | Each model's shape in slices, and the wraps solved ahead for every item. 151 KB, fetched once, on the first thing held. |
| `docs/city/rules.json` `handling.grip` | Every number (the hand, forces, the ladder's shares, friction, caps) and what is declared per item. |
| `docs/city/view.mjs` | Hooks only: `drawHeld` asks for a planned holder, `afterPose` hands the arms to `grip.pose`, `inHand` (a swing) to the hand-led pose, `knockBack` asks `grip.jolt`, the frame step calls `grip.step`, `kerbsideCity().grip`. |
| `docs/city/grip-sheet.html` | The figure holding the real item models, the carry and an action side by side. |
| `tests/city_grip.test.mjs`, `city_grip_solve.test.mjs`, `city_grip_play.test.mjs` | 26 tests. |

## 2. What a thing is to a hand (`factsOf`)

Per item kind, from data, cached:

- **Weight** `kg`, and **where it sits**: the centre of gravity is the mean of the model's slices
  weighted by their section, a struck tool's head counted six times as dense as its handle
  (`head_density`). The hammer's comes out 12 cm above its middle, in the quarter by the head.
- **Shape**: `grips.json` holds, for each of the object lab's 291 readable models, 16 slices
  across its longest side (and 8 across its height where that is another side): the half-widths
  and centre of the surface there, in millimetres, and whether the section is round. The build
  tool reads the `.glb` files directly (meshopt, quantised positions) and refuses a model that
  does not come out the size `objects.json` records (two do not: `ware-bowl`, `ware-plate`; they
  and the 54 items with no model are their catalogue box).
- **Handles, found in the shape**: a run of slices 8 to 68 mm thick and at least 70 mm long, clear
  of the working end, on a rigid thing that has something else to it (a can is all one section:
  that is a wrap, not a handle); a bar over the top far thinner than the body (a toolbox); a
  pistol grip as the narrow lower part of a tool whose body runs on past it (the drill, whose
  working end is found the same way). **Declared** only where a shape cannot tell: a ladder's
  rail, a bag's loops, a bucket's bail, a mug's ear, an ice cream's stick.
- **The working end and the keep-off parts**: the kind is declared (head, blade, teeth, jaws,
  bristles, bit, lens, spout...), the shape says which end it is at (the end away from the handle;
  a head is the bulkier end, a blade the thinner). Its share of the length is a keep-off span for
  kinds that cut or strike; things declared `sharp` (glass shards, scrap) are never closed in a fist.
- **Rest attitude**: `up` (anything open, spilling, a plant, a plate), `level` (1.2 m or longer:
  a ladder, lumber -- along the way you walk), `down` (a tool by its handle, the working end ahead
  and 55 degrees down).
- **Triggers and lids**: the drill's trigger (index finger), the flashlight's switch and the
  lighter's wheel (thumb); lids, caps and tabs by id pattern (jars, bottles, cans, cups).
- **Actions**: carry; swing (where `swingOf` allows); aim; open; pour; a tool's own work (dig,
  sweep, cut).

## 3. The ladder (`gripPlan`)

In the owner's order, each rung tried only when the one before cannot hold the thing at this
strength; the answer lists every rung tried and why it failed.

| Rung | Holds when | Carries (share of `liftKg`) |
|---|---|---|
| `handle_1` one hand on a handle | the hand does not slip (friction of skin on the material times the grip, or a hooked hand under a bar) and the weight's lever on the wrist is within the wrist's turning | 0.42 |
| `wrap_1` one hand round it | a place off every keep-off part no thicker than 105 mm one way and 130 mm the other, the whole hand on it; friction; the wrist | 0.25 |
| `under_1` one hand under it | not wider than 0.5 m nor tall and narrow; the body may steady it (`balanced`), never bear it | 0.30 |
| `handle_2` one hand on the handle, one elsewhere | the second hand past the weight from the first, closed right round where it can be, never on a keep-off part | 0.70 |
| `wrap_2` a hand each side | within the arms' reach; the squeeze times friction holds it | 0.85 |
| `under_2` both hands under, against the chest | always, up to what you can lift | 1.00 |

The last rung carries exactly `liftKg`, so "too heavy for every grip" is the same answer, in the
same words, as `handling.mjs` `canLift` (tested for every item at four strengths): there is one
"too heavy" path. The hand on a handle goes to the place nearest the weight (least for the wrist):
a hammer is carried just under its head and swung from the far end of its handle.

At strength 20, of 382 things that can be held: 198 one hand round, 129 one hand under, 40 by a
handle, 11 two hands round, 2 two hands under, 2 refused (concrete mix, car door).

**By how you move.** Climbing (`climb_up`, `climb_down`): one hand round the thing's top so that
it hangs below the hand (`top_1`), then a handle, then a wrap; nothing balanced on a hand; a
thing that takes two hands is refused ("you cannot climb with it"); what must stay up still stays
up. Pushing (`push`): both palms level on its back at 0.95 m, the ground taking the weight, held
if half the weight is within your push (`push_2`) -- so a bag of concrete too heavy to lift can
still be pushed.

**Fine handling asks more than carrying.** A swing needs the grip to hold the thing's weight and
its pull outward at the blow (mass times speed squared over the reach); a sledgehammer or an axe
goes in one hand and swings with two. Aiming holds a thing out and steady: over 1 to 3 kg by
strength, or with more than half the wrist's turning, it takes a second hand under the fore part
(the 1.8 kg drill: two hands at strength 20, one at 90). Opening takes two (one holds, the left
turns the lid at the top) though one carries it.

**The states.** `passive`: the attitude and its turn, whether the wrist leads (one hand at your
side, where the walk has it) or the thing (held at the chest, the side, on a flat hand), the
hands, how firm. `active`: the action's attitude, where the thing is held, its hands (moved along
the handle for a swing; a second hand added), the trigger finger or the lid hand, how firm.
`transition`: the keys from one to the other (passive, the shift of the hand at 35 %, active) and
the settle back afterwards (0.25 s).

## 4. The wrap solve, and the cost rule

`solveWrap(shape, placement, hand)`: the palm comes in along its facing until it meets the
surface and is seated (a thin bar across the finger roots, a thick thing filling the palm), is
backed off until no point of its face is inside; then each finger's three joints are bent in
turn from the knuckle out, by 0.06 rad steps and six bisections, until that bone or one beyond
it touches. The thumb comes round from beside the palm to stand opposite the fingers (leaning
back round a thick handle) and bends over to meet them. The thing is the union of its slices
(a step stays a step: a lamp's stem under its shade); a bar handle is its own capsule. The result
is the wrist's place and the hand's frame on the thing, 15 joint angles, which digits touch,
whether the palm does, and the deepest any part is inside (0 to 0.3 mm on the catalogue).

The owner's rule -- precise simulation only for the best possibilities, only very near, no
memory hog -- is kept this way:

- **Rules rank; the solve runs for the best one or two.** `solvedGrip` solves the hands of the
  rung the ladder chose; only if the fingers find no hold there does it solve the next rung that
  holds, and never a third (tested: at most two rungs' hands per thing). Across the catalogue the
  second rung was needed once (cookies).
- **Once per shape and placement, ahead of time.** `tools/build_grip_data.mjs` solves every item
  at strengths 20 and 60 for the carry and each action: 380 wraps (things of one model and size
  share theirs: every spice jar is one solve), mean 0.9 ms, worst 4.4 ms each, stored as integers
  in `grips.json`. In the page nothing is solved for a catalogue item (tested: 0 solves).
- **Lazily for the rest, capped** (`handling.grip.caps`): at most 1 solve a frame (one more is
  put off to a later frame; the old fixed pose stands meanwhile), at most 96 wraps kept (the
  least lately used let go), facts for at most 96 kinds.
- **Only the player, and a few very near.** `tierOf`: the player; others only within 6 m or in
  the same room, at most 3 of them; everyone else the plan's `cheap` pose (the old hold kind and
  one curl). See section 7: the crowd's figures do not yet use either.
- **Nothing per frame.** Posing a held thing is two-bone reaches and 15 to 30 bone turns with
  scratch vectors: 0.04 to 0.06 ms a frame in node on a test rig, 0.2 to 0.3 ms in the sheet on
  the Soldier with a model in hand. The collision probe runs ten times a second, and only for a
  thing reaching more than 0.45 m from its middle.

## 5. In the page

`drawHeld` asks `grip.holderFor(item)`: a group in the thing's own frame (the model seated so its
box is the facts' box). With no plan (too heavy, a service) it returns null and the old code
stands. Each frame `afterPose` sets the arms as before -- but from the plan's own start
(`hand`: forearm raised; `hang`: the arm as the walk has it; `two_hands`) -- then `grip.pose`:

- **one hand, wrist-led**: the hand stays where the walk has it; it is turned so the thing rests
  at its attitude; the thing is placed from the hand by the solved wrap; the finger bones are laid
  along the wrap's directions.
- **held by plan** (two hands, a flat hand, an action): the thing is put where the plan has it in
  the walker's frame, each wrist reached to its solved place on it, the hand turned, the fingers laid.
- **a swing**: the viewer's swing (its own, or Kimodo's `SwingHeld` / `ChopHeld` -- now chosen by
  the plan's count of hands) moves the arm; the thing goes with the right hand by its swing grip
  and the left hand comes to the handle; it settles back after.

**The shop's product in your hand** (`showProduct`) is held the same way -- `grip.holderFor` for
it, posed by `afterPose` -- when the grip holds nothing from your bag and you are seen from outside;
in the first person it is drawn in view as before. (The game keeps you in the first person inside a
shop unless seated, so this is rarely seen: see section 6.)

**Collision.** The held thing is a rod along its longest side (`kerbsideCity().grip.shape(a, b)`
gives its two ends in the world and its radius). Ten times a second its ends are tested against
the page's solids (`ctx.solidAt`); a long thing carried level that meets one is stood up against
the shoulder while it is in the way, with a line saying so, and `grip.blocked()` is true. A blow
that knocks you back asks `grip.jolt`: if the grip's margin does not cover it, the thing leaves
your hands through the game's own `drop`. While it is caught, the walker's own step asks it
(`walkerBlocked` / `walkerSlide` call `grip.stops(x0, z0, x1, z1)`): a step with any part toward a
caught end is refused; back, or square to it, is free. Module 23 then tries each way alone, as it
does for a parked car.

**Kimodo.** Not run for this work. The connected tooling (docs/85) drives NVIDIA's public demo
Space and retargets in Blender; nothing new was generated. What is used is what was already
made with it: the swing, chop, pick-up, set-down and carry takes the viewer already plays; the
grip is inverse kinematics and finger placement over those.

**One hand at the side must clear the ground.** `handle_1` and `wrap_1` (wrist-led, the hand where
the walk has it, its palm about `side_grip_m` 0.74 m up) are refused when the thing, as held, hangs
lower than that less `ground_clear_m` (5 cm). Only the step ladder changed rung in the catalogue:
1.29 m across, it had hung by its rail through the pavement and the legs; it now takes two hands
(`handle_2`), level at your side with its near face 0.16 m clear of the hip.

## 6. Measured

- Node tests: 29 pass (`node --test tests/city_grip.test.mjs tests/city_grip_solve.test.mjs
  tests/city_grip_play.test.mjs`).
- Build: 291 shapes, 381 wraps, 151 KB; solve mean 1.0 ms, worst 4.9 ms.
- Wraps over a spread of 18 shapes at two strengths: every power or hook grip has at least 3
  digits on the surface, nothing more than 2.5 mm inside on a finer audit than the solve's own.
- Sheet and page: see the report that came with this change (pictures are not kept in the repo).

**The real page (City, practice world, 12-14, headless, two loads).** Items were bought with the
game's own `buy` and taken into the hand through the hotbar (the bar is the hand's authority:
`send("hold")` alone is undone by `syncSlots`). Third-person pictures were drawn with a camera of
the check's own (the cameraman owns the city's camera).

- A hammer (`handle_1`, head down), a bottle of water (`wrap_1`, upright), a small table (7 kg,
  `wrap_2`, both hands, upright in front), a sledgehammer (`handle_1` carried): each in the hand,
  fingers closed on it. Distance of each right-hand finger joint (the last bone's root) to the
  model's surface: hammer 1.3-2.1 cm, water 1.8-4.2 cm, table 1.7-3.1 cm for both hands -- the
  joints sit inside the finger, so these are fingers on the surface, the bottle's a little loose.
  The sledgehammer's (held short, by the head, the handle up past the shoulder) was judged by eye
  in its picture only.
  Nothing was floating or through the hand.
- **Fault found and fixed:** after any captured act (a punch, a swing) `pose.mocap` stayed set
  with `pose.kind` null, so `afterPose` called `inHand()` -- `grip.act("swing")` -- every frame from
  then on: everything held stayed in its swing grip (the hammer head up). Now only while the act
  lasts; the second load showed the hammer back head-down after a swing (action null, k 0).
- **Fault found and fixed:** the step ladder (above).
- The swing (X): the hammer goes up in the hand by its swing grip and settles back in about half
  a second. During the settle one frame showed the handle across the back of the neck (the clip
  fading out under the grip's transition): not fixed.
- Cost in the page: pose mean 0.09-0.12 ms a frame, worst 0.6-1.6 ms; cache 7 entries, all from
  `grips.json`, 0 solved in the page. Frame time with and without a held thing: 75.8 / 73.9 ms
  mean (headless software GL, about 13 fps: no difference to see). Heap after a collection 2792 MB
  for the whole city page; the grip's share is its 151 KB of data and a few holders.
- Not seen: the shop product in the planned grip (inside a shop the game forces the first person,
  line `if (shop.place && !ctx.isFirstPerson?.() && !seated.on) ctx.firstPerson?.(true)`); the
  caught-ladder step stop (tested in node only); the ladder after its fix (sheet only).

## 7. Not done

- **The crowd.** NPC figures are baked clips on bound geometry (`npc-figures.mjs`): no finger or
  wrist bones to pose, and only the kitchen's cooks carry anything (their hands' places come from
  the clip, `handsOf`). `tierOf` and each plan's `cheap` pose are there for them, but nothing in
  the crowd calls them: it needs the crowd to carry things first.
- **Climbing and pushing in the page.** The plans and refusals exist and are tested; the climb
  (`climb-play.mjs`) and the push pose do not yet ask for them.
- **Loose things.** The held rod is tested against solids only; it does not knock a loose body
  along through the physics ring.
- **Actions with no key yet.** Aim, open, pour and a tool's work are planned and posed
  (`kerbsideCity().grip.act(action, seconds)`), but only the swing is tied to a control.
- **The trigger finger** is named in the plan, not yet moved on its own.
- **Hand size.** The solve uses one adult hand (19 cm); a figure with other proportions is posed
  to the same joint directions, so its fingertips can sit a few millimetres off the surface.
- **Open frames.** A ladder's hull is its outline, so only its rail (declared) is solved against.
