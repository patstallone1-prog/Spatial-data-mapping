# 200 · Climbing, choices, doors, bicycles, the count, the police on the map

2026-12-30. The owner's asks:

> the player isn't climbing i tried jumping up going towards a fence nothing happened
>
> dialogue choices should take over the screen but stay bottom middle in a readable font size without excess blanc space
> around the options this way you can still see the screen and move while the options are up (if you move too far away they
> should dissapear)
>
> Make going into houses not require breaking in, but jsut open the door (keep the code in case hero homes are added with
> valuables) dont allow entry at all to other real players houses (unless the door is already open) and let people steal bikes
>
> the steal bar should read a countdown 3,2,1 before starting the first attmept so you are prepared
>
> in the corner map automatically show cops and their search area as moving beacons and a shaded part of the minimap (only
> acitvely pursueing cops) and this is an exception to the 3 max rule

## Climbing (`KerbsideClimb.h`)

**Why nothing happened:** there was no climbing in the Unreal game at all. The fences are solid and carry the tag
`climb_over`, but Space was only a jump of half a metre.

Space towards a fence, a wall, a bin or a parked car (standing within 78 cm of it, running from further off, or coming to it
in the air):

1. `Look` finds its face, lets a small ball down on to its top, and measures how high and how thick it is there, whether
   there is room for you on it, and ground with room for you beyond it.
2. `Decide`: as thick as a foot (22 cm) is stood on; thinner is gone over; lower than 32 cm is an ordinary hop; higher than
   2.62 m cannot be caught. Chain link is held anywhere, so up to 4.2 m. Never where there is no room or no ground beyond,
   past the end of the map, or where the same fence could not be climbed back.
3. `At` says where the body is each moment: up to it, up its face, over, down the other side; a low one (under 1.18 m) in
   one go. The body never passes through it; a test goes along the whole way for six kinds of fence.
4. The move is a captured one from `tools/moves/INDEX.md`, played as long as this fence takes. `KerbsideLimbs.h` then bends
   the arms and legs so that the hands are on this fence's own top and the feet on its own face (over a thin top: `KerbsideClimbFit.h`,
   docs/213-body.md).

**Over a thin top** (under 22 cm: boards, wire, pickets) the body goes the captured way, not one of its own. `tools/moves/ways.py`
writes how the hips went over the edge in the captures to `KerbsideClimbWays.inl`, and the pose is given the same moment. The
hips stay 15 to 50 cm over the edge with both hands on it. Before, the feet were lifted over the edge and the body stood up on
4 cm of board. Up to 44 cm: `StepOver`, a leg at a time. Up to 1.18 m: `FenceVault`. Higher: the spring and the pull up of
`FenceClimb`, then over with `FenceVault` and down. More than 2.7 m down (wire only): round, hung by the hands, and climbed down.
Run `ways.py` again when one of these moves is cut differently.

**On to a thick top** (bin, car): `ClimbUp`, `WallPullUp` over 1.7 m, and stood on. A car stops you by its outline with the corners
cut (Unreal's "18 DOP"): upright to 1.08 m, then slanting to the roof. The roof is looked for further in, up to 68 cm (`Back`).

**Both hands need hold** (31 December). At 24 cm to either side of the middle, over the breadth of a hand each, the top must be there
(from 11 cm under to 14 cm over its height) and the face under it, with at least half of the way down solid. If one hand lacks it, up to
12 cm aside are tried. Posts, pipes, trim, strips under about half a metre, wall ends and outer corners are "too narrow for both hands".
The body is square to the two holds before the hands are on them. Tests: `Kerbside.ClimbHands`.

"Kerbside climb: not this, ..." in the log says why something was not climbed. For pictures: `Kerbside.ClimbAt <s>` holds a climb
at that moment, `Kerbside.Turn` turns the walker round.

## Choices at the foot

At the bottom in the middle, beside the corner map, as wide as their longest line and no wider. Nothing is darkened. You look
and walk as always; 8 m from where they came up they go away by themselves (`LOOSE_M`, `server/live/choices.mjs`). Number keys,
or the arrows and Enter, or the wheel and a click; a click with nothing lit frees the mouse pointer.
- Somebody you click on stops at once and stands till you have chosen, gone, or said "Never mind". Before, they stopped only
  once something was said: one who was walking was out of hearing by then.

## Doors of houses

A house just opens. `HOMES_WITH_VALUABLES` in `server/live/home.mjs` is the flag: a building named there, with its lock, has the
whole break-in again (question, bar, alarm, case). **None is named now.** Another real player's home stays shut to you while
its door is shut. The Unreal game's city has one player only today, so this shows once players share a world.

## Bicycles (`server/live/bikes.mjs`, `KerbsideBike.h`)

- The city's racks (DataSF) are given to the live city, at the places where they are drawn. Two in five places at them have a
  locked bicycle, the same ones all day; before, one bicycle was to be seen in the whole Marina.
- Enter or a click beside one asks. A locked one has the steal bar; one that is not locked is taken at once. Both are theft,
  with witnesses as for any other. Nothing rings: a bicycle has no alarm.
- W and S pedal and brake, A and D steer, Enter gets off. It stays where you leave it, and is yours to get on again. At most
  8 m a second on the road, 5 on a pavement. A captured seat, with the hands on the grips and the feet on the pedals.
- The rider sits in a captured seat (`SitStill`), hips on the saddle. From there `FKerbsideWear::Hold` brings each palm to its
  grip and each ball of the foot to its pedal by the fight's own `Reach`, bows the back just as far as the arms need (41 to 49
  degrees for people of 1.66 to 1.89 m) and lets the toes down where a leg is too short. At a stand the left foot is on the
  street. Hips, hands, feet and pedals are set before anyone's own tick, so they are of one moment. Before, wrists were sent
  to the grips, with arms too short to get there: the hands hung 15 cm above and behind.
- `Kerbside.Rider` measures it on five of the city's bodies (`KerbsideTestBodies.inl`), once round with the crank. The bars are
  one piece with the frame in the model; only the front wheel turns.

## The count

3, 2, 1 over the bar before the first try: the locks of cars, doors and bicycles (`COUNT_S`, `play-crime.mjs`). A later
try begins at once, as before. (Picking pockets is not in the Unreal game; when it comes it is to use this same bar.)

## The police on the corner map

Only those after you, blinking blue and red, at the map's edge when they are further off. Where they look for you is a shaded
circle round the last place you were seen; it grows, and is gone while they see you. Not counted in the three places. Both
glide between two snapshots. Nobody after you: nothing.

## The menu at a counter (`server/live/shop-menu.mjs`, `KerbsideMenu.h`)

One panel for every kind of shop, as the web page has it: everything sold there by section with its price, one or more of each, the sum
with its tax, paid once. What you took off the shelves stands in it and is paid with the rest. It opens when you stop at the counter, once a
visit, and by a click on whoever serves; Esc or walking off puts it away. With a weapon out there is none. Arrows choose and count, Enter pays.
Names, sections and descriptions are the page's (`docs/city/menu-lines.mjs`). `tests/live_shop_menu.test.mjs`.

## Getting a job (`docs/city/hiring.mjs`)

Asked at a counter, they say they will get back to you; 30 to 60 s later a message on your phone says yes, with the pay and tips where the
trade has them, or no and why. It is kept with your life, so quitting does not lose it. The door of a place that has you then asks:
Customer, or Employee, which starts the shift. Unreal has no kitchen game, so a restaurant starts the same shift as any other place. Cooks,
bakers, baristas, servers and bartenders get a tip with each task, by the kitchen's own rule. `tests/city_hiring.test.mjs`.
