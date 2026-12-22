# 79 — The phone

T takes your phone out of your pocket. It comes up to the middle of the screen and grows to fill
the window at a real phone's proportions (9 by 19.5), always on its home screen with its six apps'
icons, which come up one after another. An app you left open the last time is closed, as a real
phone's is when you pick it up again (a notice or the money pill still opens its own app).

**Closing an app.** Press the bar at the phone's foot and drag up. The app follows your finger and
shrinks, with the home screen behind it. Let go after a short swipe (`CLOSE_SWIPE`, an eighth of
the phone's height) or a flick, and the app flies back into its icon. Let go sooner and it settles
back. A tap on the bar also closes the app. On the home screen the same swipe (or a tap) puts the
phone away, as do T and Esc. The city keeps going behind it, because it is one shared world.

The phone has six apps. Each is modelled on a well-known app but kept simpler, with large text
and icons drawn for this game:

| App | What it is | Modelled on |
|---|---|---|
| Messages | the city's message board as conversations, each with a face | iMessage |
| Maps | the district drawn from its own records; you; every task where it is; ways there with times; a taxi called and followed; Go | Apple Maps |
| Shop | categories over a grid of photos; an item's page with its photo and name pinned at the top; Buy; other players' listings; Services; Homes; Sell | eBay |
| Finances | net worth over time; the past month in and out by category; debts with the next payment and rates; bills and fines, each payable; credit score | a bank app |
| Assets | what you own, with market value, price paid, upkeep, tax and change a year; your job and hours; Jobs: who needs people now ([150](150-portal-jobs.md)) | — |
| Settings | quality, frame rate, the camera, hints, the controls, the clock, sound, your account | iOS Settings |

## The play screen

When the phone is in use (the default), the top bar's buttons (Inventory, Shop, Taxi, Time,
Controls), the tasks card and the profile card are gone from the screen. What stays:

- **The hint strip and the bar of 8.**
- **The Y/N prompt.**
- **The "what you can do here" chips.** These are actions open only where you stand, such as
  Clock in, Go in, Drive or Board. They sit in a small row above the hint strip
  (`#city-top.phone-ui`), as agreed with the controls party. The chips that only opened the old
  ride panel are dropped, because Maps does that job now.
- **The pocket button** (`#kb-pocket`, bottom right). It shows the phone, its T key cap, a red
  count of what is new, and your health, stamina and strength as three small bars.
- **The HUD pill at the bottom.** It shows money, time, place and notices, and the speed and limit
  while driving. A click on it opens Finances.
- **While a route is on, a pill at the top** (`#kb-guide`), for example "Turn right onto Chestnut
  St in 60 m". It also shows the place, the time left and the distance left, and has an ✕ to end
  the route.

`?phone=0` on the page brings the old top bar back, for comparing.

Explore mode is unchanged.

## How it is built

| File | What |
|---|---|
| `docs/city/phone.mjs` | the shell: size (`phoneSize`), home screen, app loading, Esc/back, toasts; `PHONE_CSS` |
| `docs/city/phone-pocket.mjs` | the pocket button (statically imported by the view: small) |
| `docs/city/phone/ui.mjs` | rows, groups, buttons, figures, segmented controls, a line chart, bars |
| `docs/city/phone/app-*.mjs` | the six apps, each `createApp(phone) → {show, hide, draw, back}` |
| `docs/city/phone/figures.mjs` | Finances' numbers: categories, net worth, the day's record, the month, debts, bills (pure) |
| `docs/city/phone/assets-book.mjs` | Assets' numbers: values, upkeep, tax, change; job recommendations (pure) |
| `docs/city/phone/routes.mjs` | Maps' ways there: walk, bike, bus (by the line's timetable), drive, taxi (pure) |
| `docs/city/phone/map-layers.mjs` | Maps' picture: Path2D layers in metres, street labels, pins, the view's maths (pure parts) |
| `docs/city/phone/guide-plan.mjs` | the way there once the phone is away: turns, left/right, onto what, how far (pure) |
| `docs/city/phone-guide.mjs` | the route laid on the ground (one mesh, compile-gated under the living city's group, disposed at the end) and the pill |
| `docs/city/phone/photos.mjs` | item photos: each item's own model (objectKit) in a small scene of its own, drawn by the page's renderer (`ctx.photo`, module 30) into a data URL, one a frame, kept for the visit |
| `docs/city/phone-world.mjs` | the world's side: `call_taxi`, `cancel_taxi`, `buy_listing`, `marketListings`, `p.money_days` |
| `docs/city/phone-sheet.html` | the phone on a small made-up world (real `CityWorld`, a grid of streets, a bus line) |

### What loads and when

- The phone and its route module are imported the first time it is taken out (`view.mjs`
  `phoneOpen`). Each app is imported the first time it is opened.
- `phone-guide.mjs` is imported the first time Go is pressed.
- The photos module is imported the first time the Shop asks for a photo.

### What it costs while closed

- It is hidden: no timers run and nothing is drawn.
- The route, while one is on, costs one `guideStep` four times a second, and only then.
- The pocket button updates its HTML only when its numbers change (in `drawBars`, which already
  runs).

### Commands

Purchases, listings, applications and taxi calls are all `CityWorld` commands: `buy_online`,
`buy_listing`, `list_item`, `unlist`, `accept_buyer`, `decline_buyer`, `apply_job`, `quit_job`,
`book_service`, `buy_home`, `rent_home`, `pay_bill`, `call_taxi` and `cancel_taxi`. The new ones
are in `PHONE_COMMANDS`, appended to `COMMANDS`.

On a server, `guard.mjs` checks the new ones:

- **`call_taxi`:** the destination must be inside the city's bounds, its name is cut to 80
  characters, minutes are kept between 1 and 30, and the distance is capped at 60 km.
- **`buy_listing`:** the listing must be named by an id string.

### Buying another player's listing

1. The buyer's money moves into an escrow account (`escrow:<listing>`).
2. The seller gets a "Sell / Not" choice in Messages, the same as for an NPC buyer
   (`accept_buyer`, `decline_buyer`).
3. A yes moves the thing into the buyer's bag and pays the seller. A no, a withdrawal, or no answer
   in two game days refunds the buyer.

Server views show other players' open listings in a public form: no account and no position
(`server/city/views.mjs` `C.market`, checked with `leaks()` in the test).

### Net worth by day

The ledger journal is cut short, so the world keeps a record of each game day itself, once a game
hour (`p.money_days`, the last 62 days). Each day holds:

- cash, what you own, what you owe, and net worth (the same sum as `view.mjs` `wealthOf`; the
  test checks this);
- money in and money out, by category.

### Item photos

- **No second WebGL context.** The page's own renderer draws into a 256 px target.
- **Lights.** The photo scene's hemisphere and sun lights belong to that scene alone, so the
  city's light count never changes. Its few programs compile on the first photo.
- **Shared parts.** The models are the kit's clones, sharing geometry and materials with the
  shelves, so nothing is disposed after a shot.
- **No model.** An item without one gets a drawn card: its first letter on a colour.

## Memory and frame cost (City mode, the Marina, 1440x872, 2026-11-28)

Measured with `kb_page.mjs --mode city --settle 45 --measure --wait 60 --measure`, the phone
steps, then `--measure` again (`build/checks/phone-real-run.json`). The machine was shared with
five other parties' runs; this load took 213 s against the baseline's ~150 s.

| | heap MB | geometries | textures | programs | triangles drawn | fps (p95 ms) |
|---|---|---|---|---|---|---|
| baseline (main, `BOARD/baseline.json`, 2nd) | 1670 | 5297 | 2329 | 670 | 17.66 M | 30.4 (50) |
| this branch, phone never opened (2nd, +60 s) | 1672 | 5082 | 2288 | 651 | 16.18 M | 23.8 (66.7) |
| this branch, after every app, a route on, the shop's photos, phone put away | 1522 | 5188 | 2359 | 671 | 16.18 M | 22.1 (183) |
| run 3 (2026-11-29, a quieter machine): a route on, a taxi called and cancelled, Controls, Borrow, phone put away, +30 s | 1703 | 5173 | 1553 | 659 | 17.06 M | 25.0 (50.1) |

What the numbers say:

- **Closed and never used.** The phone costs nothing measurable: the heap is the same as the
  baseline's to within its own drift.
- **After it has been used:**
  - +106 geometries, of which the route ribbon is one; the rest is the city's own churn over the
    same minutes.
  - +71 textures, of which the photo target is one.
  - +20 programs, which are expected: the photo scene's own two lights compile each item
    material once, and the ribbon's MeshBasic adds one.
- **Frame rate.** Lower on this branch than the baseline, both with the phone never opened and
  after. A p95 of 183 ms with a route on was not traced, and is not claimed as the phone's or
  not. The machine was loaded, and the first measure (45 s after ready) ran at 8.5 fps while the
  world was still filling. On a quieter machine (run 3), the same page with a route on, after
  the phone had been used, ran at 25 fps with a p95 of 50 ms: the baseline's p95. Its heap
  (1703 MB) is within the baseline's drift. It was measured only 30 s after the steps, so it is
  not a settled figure.

## Seen in the real page (City mode, the Marina)

Three `kb_page.mjs --mode city` runs (`build/checks/phone-real-run.json`, `-run2.json`, `-run3.json`):

- **Run 1.** T brings the phone up, and every app opens on the district's own data. Maps draws 433
  streets, 3567 buildings, 12 parks and 9 task pins. The Shop shows real photos. The top bar's
  buttons and the tasks and profile cards are gone, and the pocket button shows. No exceptions.
- **Run 2.**
  - **Directions to a courier pin.** All five ways are offered: Walk 4 min, Bike 2 min, Bus on
    Muni 28, Drive (marked "you have no car here", so not FASTEST) and Taxi (FASTEST, about
    ₡12.54).
  - **Go.** The route lies on the ground from where you stand, and the pill reads "Turn sharp
    right in 30 m".
  - **The taxi call.** It is on the world's record, the Maps sheet follows it ("Your taxi is on
    its way · 1 min · 750 m away"), the cab driver writes in Messages, and Cancel clears it.
  - **The shop item page.** It has the wrench's photo, name and price pinned at the top, the
    details, and Buy with tax.
  - **Settings › Controls and Finances › Borrow.** Both open inside the phone.
  - **No exceptions.**
- **What run 2 found, fixed after it:**
  - **The taxi call's distance.** The call was recorded without its distance (km 0, so the flag
    fare only). The Maps app now passes the option's km; the sheet shows 0.4 km and ₡12.22
    recorded.
  - **Borrow.** It still showed the online store's order menu and category chips. That row has
    an inline `display:flex`, which beat the rule, and `.tabs:first-of-type` never matched. Both
    are now hidden.
  - **Controls.** The key table squeezed the words into a narrow column. Each key's row now
    stacks the key above its words.
- **Run 3 (2026-11-29).**
  - **The taxi call.** Recorded with 0.6 km and ₡13.42, the same as the Maps quote.
  - **Controls.** The key table stacks (`phone-real-controls.png`).
  - **The play screen with a route on** (`phone-real-play.png`): no top-bar buttons, the route
    pill at the top, and the pocket with its badge.
  - **No exceptions.**
- **What run 3 found.** Borrow had lost the lender's own form: its div also holds a select, so
  the hiding rule caught it. The rule now hides only the div followed straight by the category
  `.tabs`. This was checked on the sheet with the same markup, not in the Marina again.
- **Still to note:**
  - **The pill's arrow.** It points where the route goes from the way you face, not at the next
    turn. At the start that can be "behind you, left" while the words say "Turn sharp right in
    30 m".
  - **The route at your feet.** Where its first two pieces meet, the see-through overlap shows
    lighter.

## Tests

Pure parts:

- `tests/city_phone_figures.test.mjs`
- `tests/city_phone_assets.test.mjs`
- `tests/city_phone_routes.test.mjs`
- `tests/city_phone_map.test.mjs`
- `tests/city_phone_guide.test.mjs`

World and server: `tests/city_phone_world.test.mjs`. It covers commands, escrow, refunds, the
server view, money by day through a save, and the guard.

Pictures: `build/checks/phone-sheet-*.png` (from the sheet) and `build/checks/phone-real-*.png`
(from the real page, City mode, the Marina).

## Not done, or not yet seen working

These are listed in the overhaul report; this list follows them.

- **Sound.** The city has none, so Settings says so.
- **Settings › Account.** It shows online or offline, name and id. It cannot switch between them,
  because the page decides that from the mode and the server.
- **Player listings.** They are only collected in person on the board. Shipped listings between
  players are not offered, because the carrier flow is NPC-only.
- **The tasks card's detail card** (steps, Go there, Cancel) is gone from the screen with the
  card. In its place:
  - a task's steps show on its pin in Maps;
  - "Walk me there" uses the same `startNav`;
  - dropping a task is still in the old Task board panel. It is not reachable from the phone yet.
