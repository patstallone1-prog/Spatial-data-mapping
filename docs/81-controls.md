# 81. Controls: lenient clicks, first person on the body, meals at the table, shelves

The 2026-11-28 controls overhaul (party 3 of six, branch `claude/ov-controls`). It covers:

- the audit of every key and click;
- the lenient picker;
- first person turning with the body;
- where bought food goes;
- shelves with hooks, full models up close, and putting things back;
- the reach, gather and set-down poses.

The animation plan is in [82-animation-plan.md](82-animation-plan.md).

## 1. The audit

Each control was pressed in the real page (`tools/dev/kb_page.mjs --mode city`, the Marina).

Working as intended:
- arrows and Shift (sprint);
- Space (jump);
- I (opens and shuts the bag);
- / (the controls table);
- 1-8 (the bar);
- X (a punch: the body turns to the target);
- Shift+X (a push says "fixed down" at a fixed thing);
- R, Q, Z and L, each of which says why it cannot act (no tool, nothing held, no bed, no pet).

Found broken, and fixed:

1. **"In front" followed the camera, not the body.** `ctx.getYaw()` is the view's yaw. In third
   person the view can point anywhere, so taking from a shelf, pushing, swinging and dropping chose
   the wrong thing. The city now uses `faceYaw()`, which reads the body's way (`ctx.bodyYaw()`).
2. **`placeAvatar` mixed two yaw conventions half a turn apart.** On entering a shop the body
   faced the door while the view faced into the room. `yaw` now means the body's rotation, and the
   view is put at `yaw + PI`.
3. **Walking in a shop room moved the body relative to the view.** Down walked you backwards into
   the camera. Shop rooms now steer the body like the street does (`ctx.steer`).
4. **First person stayed where it was after a quick turn.** After a tap of Down or Right the view
   was 2.5 to 2.9 rad away from the body until you walked. See section 3 for the fix.
5. **Picking needed an exact hit.** A shelf product had to be within 0.16 m of the ray, and a
   thing on the ground within half a metre. Nothing was scored. See section 2 for the fix.
6. **Carrying something turned every click into "set it down here"**, even a click on a person or
   a shelf. Set-down is now one candidate among the others.
7. **Every bought meal went to the inventory.** See section 4 for the fix.
8. **Pegged goods stood on the shelf.** `aisles.mjs` declared a `peg` display but nothing drew
   hooks. See section 5 for the fix.
9. **A click on a product in a shop room more than about a metre away did nothing.** Module 26
   returned into `walkInside` before the click's walk ran. Shop rooms now walk click errands too
   (`stepReach(dt, inRoom)`).
10. **Releasing a fitted interior disposed geometry other shops still used.** The stock meshes were
    not marked `sharedInteriorAsset`, so module 26 disposed geometry that every shop shares.

11. **Enter with nothing in reach said nothing.** It now says what Enter is for (module 24, the
    page's Enter handler; `tests/test_enter_says_why.py`).

## 2. Lenient picking (`docs/city/pick.mjs`)

A click gathers every candidate the click could have meant (`view.mjs pickCandidates`):

- seats; staff and people within 14 m; other players;
- meals served at a table;
- shelf products within 7 m, and the empty spaces on the shelf when a product is in the hand;
- things lying within 25 m; pushable things;
- the ground, for setting something down or gathering from it.

Each candidate is `{kind, sx, sy, rpx, d, ok, label}`: its point on the screen, its outline's
radius in pixels, its distance, and whether it can be done now.

`pickScore` adds these and then divides by the kind's weight (`KINDS`):

| Term | Share |
| --- | --- |
| Pixels from the click to the outline's edge, over `radius_px` (64) | 0.72 |
| Distance beyond arm's reach (1.6 m), over 14 m | 0.28 |
| Cannot be done now | +0.6 |
| The ground | +0.5, so it is chosen only when nothing else is near |

The kind weights:

| Kind | Weight |
| --- | --- |
| take | 1.15 |
| plate | 1.12 |
| pick up | 1.1 |
| staff | 1.0 |
| seat | 0.95 |
| person, player | 0.9 |
| shelf (put back) | 0.8 |
| push | 0.55 |
| gather | 0.5 |
| set down | 0.45 |

A candidate may carry its own weight. The empty place a product in the hand can go back into has
1.3: the products either side of a gap reach over it on the screen, and a click on the gap is for
the gap.

Inside a shop's room only what is inside its walls is a candidate (`pickInRoom`); inside a
fitted interior, only what is within 6 m. Nothing in the street is clicked through a wall.

`choosePick` returns the lowest score. Two rules apply first:

- "set down" is a candidate only while you carry something;
- "gather" is a candidate only while your hands are empty.

**The hint strip shows the choice before you click.** Moving the pointer calls
`livingCity.hover(px, py)` (module 22). The answer is kept, recomputed at most every 200 ms, and
dropped after 8 s. The `aim` control (`affordances.mjs`, `always: true`) puts it first in the
strip as "Click: Take the cereal ($3.49)". Pressing that chip does the same as the click.

**Adding a new clickable thing** takes two steps:

1. Add a candidate in `pickCandidates`.
2. Add a case in `runPick`.

The picker is tested in `tests/city_pick.test.mjs`, and the aim chip in
`tests/city_affordances.test.mjs`.

## 3. First person looks where the body faces (module 26)

`firstPersonFollow(dt, moved, drag, now)` runs at the start of `stepAvatar` in first person. It
does not run while driving, riding or entering. It works like this:

- **The view is the body's forward plus a head offset** (`fpHead`).
- **A drag turns the head**, up to `FP_HEAD_MAX_RAD` (1.45 rad). Past that the body turns with the
  drag, so you can look round without limit.
- **Once the walker moves** (not dragging, or more than `FP_DRAG_TAIL_MS` after a drag), the head
  offset eases back to zero over `FP_HEAD_RETURN_S` (0.3 s).
- **A view the page sets** (a door, a pin, `goTo`) turns the body to it.
- **On entering first person** the view looks ahead.

`walkSteer` no longer eases the view in first person.

Tests:
- `tests/test_first_person_follow.py` runs the function from the built page under node;
- `tests/test_walk_steering.py` checks that the view rate is 0 in first person.

## 4. Bought food (`docs/city/food.mjs`)

The data contract on each food or drink item in `rules.json`:

- `serve`: one of
  - `"pack"`: into the inventory (sealed, portable, groceries). **A missing value means "pack".**
  - `"table"`: brought on its vessel to the nearest table and eaten there.
  - `"hand"`: handed over at once, such as a cone or a coffee to go.
- `vessel`: `"plate"`, `"bowl"`, `"cup"` or null.

Party 4 fills these in.

How an order is handled (`buyHere`):

1. `splitOrder` sorts the lines by how each is served.
2. **"table" lines:** `createServing().serve` takes the nearest table with room. That is at most
   four meals per table, within 12 m, from `tablesHere()`. The tables are taken from the room's
   fitted pieces by role.
   - The meal goes on one of the four places round the table's edge, 0.17 m in, the one nearest
     you first.
   - It is drawn by `makeDish` (dish-models.mjs).
   - The notice says so: "Burger: brought to your table (click it to sit and eat)". With no table
     near, the meal is handed to you instead.
3. **"hand" lines:** go to the bar slot at once, with a reach for what is handed over.
4. **"pack" lines:** go to the inventory as before.

Then:

- **A served meal is not on the bar** (`withoutServed`). It is still in the city's inventory, so
  it stays yours and the server's records are unchanged.
- **Clicking the plate** (pick kind `plate`) walks you to the seat nearest it, sits you down, and
  holds the meal. Eating then plays through `eat-play.mjs` with the arm and the utensil.
- While you eat, the plate on the table is hidden, since the eating draws it.
- **Eating from your eyes shows your arms** (`docs/city/fp-arms.mjs`). In first person the walker
  is not drawn, so while eating it is drawn with its head bone scaled to nothing: what is left in
  view is the arms and hands that eat-play reaches to the food, and the chest below. The head's
  own scale and the walker's visibility are restored when the eating ends or the view leaves the
  eyes. Nothing is created or freed (`tests/city_fp_arms.test.mjs`).
- A shop's room is otherwise seen in first person, but sat down at a table the view key gives
  third person, so you can watch yourself eat; standing up puts you back in your eyes.
- Once eaten, the meal is cleared from the table.
- If you walk more than 3.5 m away, the meal waits on its table.

Tested in `tests/city_food.test.mjs`.

## 5. Shelves

- **Hooks.** `shelf-stock.mjs faceShelf` has a `"peg"` display. Cards hang under hooks that come
  out of the back board:
  - pitch `max(w + 0.035, 0.1)`;
  - one or two rows, depending on the clear height;
  - hook length `min(deep - 0.03, max(0.12, d*3 + 0.04))`.

  Each spot carries its hook (`{x, y, z, len}`). `view.mjs drawHooks` draws the hooks from one
  shared geometry and material.

  `tests/city_grocery_room.test.mjs` checks that pegged goods hang on hooks and that nothing
  floats: every product rests on a board or hangs on a hook.
- **Full models up close.** `shop-floor.mjs detail(here, now)` runs every 400 ms. It swaps the
  products within `FINE_M` (2.6 m) from the simple instanced shapes to the full kit models:
  - at most `FINE_MOST` (48) in all;
  - at most `FINE_EACH` (24) of one product;
  - instanced per product (`fineSets`).

  From outside, and further off, the simple shapes stay. `close()` drops the full models.
- **Take, carry, put back.**
  - A click near a product takes it (`takeProduct`). The reach pose plays and the kit model shows
    in the right hand (`showProduct`). In first person, where the body is not drawn, it is held in
    view instead: 0.55 m ahead of the eyes, 0.2 m right and 0.24 m down (`placeHandProduct`).
  - While it is in the hand, the empty spaces on that shelf become candidates (`spacesFor`).
  - A click near one puts the product back in that exact space (`putBack`), with a reach.
  - A click on the ground sets it down there.

## 6. Reaching, gathering, setting down (`docs/city/body-moves.mjs`)

`REACH = { dur_s: 0.9, take: 0.5, ground_s: 1.25 }`.

`reachPose(t, h, hand)` gives the upper arm, forearm, lean, thigh, shin, hip drop, rise, grip and
cup for a reach to a height `h`:

- the shoulder is at 1.45 m;
- the knees bend for anything under 0.75 m;
- the walker goes onto their toes for anything over 1.75 m.

`gatherPose` is a reach to the ground (`h = 0.05`) with a cupped hand. In `setDownPose` the grip
opens after the take moment.

The page drives the poses with `reachFor(kind, h, hand, fn)`:

- `fn` runs at the take moment;
- `stepBody` sets the hips' drop;
- `afterPose` places the arm through `createLimbIK`.

Tested in `tests/city_body_moves.test.mjs`.

## 7. Grass and a handful of dirt

Party 3 owns the click and the bend-down; party 2 owns the catalogue.

- **The click:** a click on open ground with nothing near and empty hands is a `gather` candidate.
  The surface comes from `physics.groundAt(x, z)`, falling back to `ctx.groundKind`.
  "Pull a few blades of grass" or "Take a handful of dirt" shows in the hint strip.
- **The move:** the gather pose plays.
- **The take:** the page sends `take_ground { x, z, item, surface }`. `item` is
  `groundAt().takes[0].item`. If the world has no such command yet, the notice says it is "not
  yet in this city's rules".

## 8. Hooks for checks (`kerbsideCity()`)

| Hook | What it does |
| --- | --- |
| `hover(px, py)` | Aims at a screen point |
| `aimed()` | What a click there would choose |
| `served()` | The meals on tables |
| `tables()` | The tables in the room |
| `orderHere(lines)` | Buys at the counter you stand at |
| `shopFloor()` | The shop floor's state, with the count of full models |
| `shelfItems(r)` | The products within `r` m |
| `groundKind(x, z)` | The surface at a point |
| `carrying()` | What is in the hands |

## 9. Verification

Each check was a scripted run in the real page (`tools/dev/kb_page.mjs --mode city`, the Marina).
The scripts and pictures are in `build/checks/audit` and `run3` to `run10` (not committed).

| Check | Run | Result |
| --- | --- | --- |
| First person after a tap of Down, then of Right | 6 | view 0 rad off the body both times (was 2.86 and 2.49) |
| A product taken by a click 20 px off it | 3, 6 | the hint strip named it first ("Take the mixed nuts"); taken |
| Full models up close | 3, 4, 6 | 41 to 48 products in full within 2.6 m |
| Put back by a click 6 px off its empty place | 6 | aim "Put the mixed nuts back here"; back on the shelf |
| A packaged snack bought (no `serve`) | 4, 6 | cookies: "in your bag (I)", none served |
| A thing on the pavement picked up by a click 24 px beside it, set down by a click on the ground | 4 | picked up, set down 1.5 m away |
| A click on open ground with empty hands | 4, 6 | aim "Pull a few blades of grass"; the walk and the gather squat (`groundAt` stubbed: not in this branch) |
| A meal (`serve: "table"`, set at run time) bought in a cafe | 6, 7 | brought to the nearest table; a click 18 px off the plate sat the walker down to it |
| The meal taken up on sitting down, eaten a forkful at a time | 8, 9 | eat-play active, "scoop" phases run, the salad goes down (1, 0.93, 0.86, 0.79) |
| Eaten in third person | 9 | picture 84: seated walker, the bowl held up in the hand, the arm visible |
| Eaten from the eyes | 10 | picture 90: the bowl below the view and a sleeve coming up; head scaled 0.001, near plane 0.24 m. Rough: the forearm reads as a dark shape at the top of the view |
| The scripted controls pass (arrows, Shift, Space, I, /, 1-8, X, Shift+X, R, Q, Z, L, Enter) | audit | each answered (`build/checks/audit/run1.json`); Enter with nothing in reach now says why |

Memory, in the brief's form (`--settle 45 --measure --wait 60 --measure`, run 7), against
`baseline.json` (unmodified main):

| | Baseline, 2nd | This branch, 2nd |
| --- | --- | --- |
| heap (MB) | 1670 | 1724 |
| GPU geometries | 5297 | 5183 |
| GPU textures | 2329 | 1560 |
| programs | 670 | 678 |
| visible triangles | 17.7 M | 17.1 M |
| people | 51 | 139 |

The baseline's first measure came after about ten minutes of world time; this one came 45 s after
load, while the city was still filling (its first measure had 0 people and 7 fps). The frame rate
(30 against 20) is not comparable: other parties were working on the machine during this run.

Still rough or open:

- **The walker's seated pose while eating.** In picture 84 the walker leans over the chair more
  than it sits in it.
- **The camera in a small room.** In third person it can end up inside a partition. Picture 83,
  taken from across the table, shows only the wall.
- **Grass and dirt.** These need party 2's `groundAt` and `take_ground` to be merged. Here
  `groundAt` was stubbed and the notice said "not yet in this city's rules".
- **Dark scanned produce.** Garlic, cookies and bread come out near-black because of their vertex
  colours. This is with party 4.
