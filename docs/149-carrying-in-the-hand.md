# 149. Carrying in the hand

Asked for by the owner on 2026-12-22: test the character holding ten different things and watch how
it goes. Holding a bagel, the hand was bent backwards into a position no hand can take, and it kept
going up to the mouth and down again with nobody eating. What is carried should have one good
position, stay in it, and move and jolt with the arm.

## 1. The test

`docs/city/carry-check.mjs` takes sixteen things (a bagel, a coffee, a slice of pizza, a sandwich, a
burger, a beer, an apple, a hammer, a shovel, a grocery tote, a book, a bottle, a phone, a storage
box, a newspaper, a toolbox) through the same ten seconds: standing, walking, running, stopping,
turning. Each frame it reads the arm's joints off the bones (`arm-limits.mjs`) and compares them
with what a person's do:

| Joint | Limit |
|---|---|
| Wrist, toward the palm / the back of the hand | 80° / 70° |
| Wrist, toward the thumb / the little finger | 20° / 35° |
| Forearm turned, either way | 85° |
| Elbow | never bent backwards |

and how far the thing moves in the hand, how deep a finger is in it and how many touch it, how near
the mouth it comes, how far it tips.

* `node --test tests/city_carry_limits.test.mjs` runs it on the game's three skeletons and their own
  clips, no page needed (5 seconds). With `CARRY_TABLE=1` it prints the tables.
* `docs/city/carry-sheet.html` draws it, with the real figure and models.

## 2. What was wrong

* **The hand bent backwards.** Two causes, both for everything carried, not only the bagel. Food was
  held from its far side: the fingers pointed back at the walker with the palm up, which no wrist
  reaches. And whatever the hold, the arm was told where the hand should be and which way it should
  face with nothing to say what a wrist or a forearm can do, so it took any position asked of it.
* **Up to the mouth and down again.** The right button both turns the view and uses what is in the
  hand, and food was eaten from the moment it went down: every look round was a bite. A tap, or a
  press anywhere on the food (or on parts of it not drawn), ran a whole mouthful to its end. Standing
  about, the idle moves (scratching the head, looking at a watch) lifted the hand too. This was found
  in the code; it was not filmed in the page first.
* **Stiff, or loose.** Food was fixed to the body and the hand chased it, so it did not move with the
  arm, and where the arm fell short the food hung in the air beside it.

## 3. What it does now

**One position, worked out once** (`carry.mjs`). When a thing is taken up, the easiest way for this
figure's arm to carry it is looked for: elbow, forearm and wrist near the middle of their range, the
thing clear of the body and the forearm, a cup level, a bag hanging. That is its place until it is
put away. Small things go in front of the waist, tools and bags at the side, boxes in both arms.

**The arm stops at its limits.** Every arm laid by the game's carrying and eating goes through one
place, which stops each joint short of a person's limit whatever is asked of it.

**The thing goes where the hand goes.** The arm is posed, then the thing is placed from the hand, so
it cannot slip in the fingers or come away from them. The arm keeps some of the walk's own swing, and
the weight in the hand is on a damped spring: it lags as you set off, runs on as you stop, dips at
each footfall. A heavy thing is slower and moves further. A cup is carried level.

**How food is held** (`eat-grip.mjs`). Flat things by an edge, fingers under and thumb over; thick
ones in a closed hand; a burger in both; a glass or a mug round its body, a wine glass by its stem.
Raised, the arm goes from one hold to the other by its joints, so what is between is as easy as the
ends.

**The fingers close on what is drawn** (`grip-solve.mjs`). The thumb comes down over the top of a flat
thing and round the near side of a glass; it used to pass under the one and stick out beside the other.
A phone lies with its back along the palm. The palm is as deep as the figure's own (20 to 25 mm, not 14):
a slice of pizza lay inside it.

**A fork, a spoon, chopsticks** are held as a pen is, and the hand comes round the handle whichever way is
easiest for the arm; the fork comes to the mouth from the hand's own side. A plate is carried at the height
of the bent elbow, on the flat of the left hand.

**Eating only while the command is held** (`use-hold.mjs`). The right button held still for 0.18 s
(and three frames, so that a slow frame is not taken for a hold) eats; dragged, it turns the view and uses nothing; tapped on food, it says how. Let go before the bite
and it comes back down uneaten. A press held on the food itself does the same. The buttons in the bag
and the hint strip still take one mouthful. With anything in the hand, the idle moves are left out.

## 4. Before and after

The man's figure over the whole run. Bend: + to the palm; side: + to the thumb; turn: + palm up.

| Thing | Wrist bend° | Side bend° | Forearm turn° | Slip mm | Fingers on it |
|---|---|---|---|---|---|
| bagel | 119 to 138 → **-7 to 4** | -13 to 2 → **-3 to 4** | -97 to -35 → **53 to 55** | 106.8 → **0** | 0 → **5** |
| coffee | -28 to 2 → **-7 to -2** | 8 to 40 → **-2 to 10** | 29 to 38 → **9 to 11** | 0 → **0** | 0 → **5** |
| pizza slice | 120 to 139 → **-7 to 4** | -13 to 2 → **-3 to 4** | -97 to -35 → **53 to 55** | 108.1 → **0** | 0 → **5** |
| sandwich | 120 to 139 → **-7 to 4** | -13 to 2 → **-3 to 4** | -97 to -35 → **53 to 55** | 108.2 → **0** | 0 → **5** |
| burger fries | -49 to -4 → **-29 to -21** | 12 to 63 → **1 to 19** | -39 to 38 → **-13 to 0** | 0 → **0** | 5 → **3** |
| beer | -34 to -5 → **-7 to -2** | 3 to 35 → **-2 to 11** | 26 to 36 → **9 to 11** | 0 → **0** | 0 → **5** |
| apple | 27 to 64 → **-3 to 9** | -7 to 24 → **-3 to 1** | 73 to 131 → **72 to 75** | 54.4 → **0** | 5 → **4** |
| hammer | -146 to 9 → **-3 to 5** | -144 to -7 → **-33 to -16** | -2 to 161 → **18 to 29** | 0 → **0** | 2 → **5** |
| shovel | -146 to 9 → **-6 to 6** | -144 to -7 → **-33 to -16** | -2 to 161 → **18 to 31** | 0 → **0** | 1 → **5** |
| grocery tote | -136 to 9 → **-18 to -14** | -135 to 0 → **-20 to -3** | 2 to 75 → **-1 to 5** | 0 → **0** | 2 → **4** |
| book | 43 to 75 → **-7 to 6** | -6 to 14 → **-3 to 1** | 72 to 130 → **72 to 74** | 73 → **0** | 4 → **3** |
| water | -49 to 9 → **-8 to -2** | -38 to 50 → **-5 to 8** | 5 to 28 → **11 to 13** | 0 → **0** | 1 → **5** |
| smartphone | -49 to 9 → **-8 to -3** | -38 to 50 → **-4 to 7** | 5 to 28 → **11 to 13** | 0 → **0** | 4 → **5** |
| storage box | -29 to 5 → **-17 to -7** | 20 to 65 → **-7 to 19** | -30 to 39 → **12 to 16** | 34.9 → **0** | 4 → **4** |
| newspaper | 26 to 63 → **-11 to 1** | -7 to 24 → **-3 to 2** | 74 to 130 → **72 to 74** | 49.9 → **0** | 5 → **4** |
| toolbox | -136 to 9 → **-15 to -8** | -135 to 0 → **-27 to -3** | 2 to 75 → **3 to 15** | 0 → **0** | 2 → **4** |

The woman's figure and the soldier (the stand-in when the game's own figures cannot be fetched) are inside
the limits with all sixteen as well. Nothing comes within 25 cm of the mouth while it is carried.

How far the bagel moves against the shoulder, side to side / up and down / fore and aft: 1.3 / 2.1 / 4.8 cm
walking, 2.5 / 6.3 / 5.1 cm running. Before, it did not move at all.

## 5. What it costs

Nothing for anyone else in the street: the crowd's own carrying (a cook's pan, a phone) is in their baked
clips and is as it was, and no one but the player goes through this. For the player, about 0.03 ms a frame
for a tool and 0.1 ms for food (a drink more, nearly all of it the liquid's), and once, when a thing is
taken up, 3 to 30 ms (food held by an edge is the dearest: several holds are tried).

## 6. What is left

* In the whole city (one run, 4 to 10 frames a second) a bagel and a coffee were carried and the bagel
  eaten as here, and a look round and a tap were seen to lift the bagel 15 cm, uneaten: one long frame
  passed for a hold. That is put right and tested in node; the city was not run again after it. A hammer
  and a tote were not seen there, only on the sheet.
* The burger is held at both sides with the thumbs up, not tucked under it.
* Several apples in one hand are the same loose heap as before, and one can overhang the palm.
* In the first third of a second the arm is still on its way from the idle clip, whose own wrist is bent
  35 degrees toward the thumb.
* The phone's model has no back: seen from behind you look through it.
* The soldier's fingers barely reach round a hammer or a glass (one touches).
* A basket or a cart in a shop is placed by `shop-floor.mjs`, which this does not change.
