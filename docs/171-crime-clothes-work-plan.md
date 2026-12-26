# 171. Plan: crime and police, clothes and bags, talk and messages, the work button

> **Status, 2026-12-24:** scope agreed before code. Nothing here is built yet unless it says so.

Asked for by the owner on 24 December 2026. This is what will be built, who builds it, the numbers it
starts from, and what is left out. Numbers are first settings: they live in `docs/city/rules.json`,
not in code, so they can be changed after playing.

## 1. Where it is built

- **The rules are written once**, in `docs/city/*.mjs`, and run by the page and by Unreal's sidecar (`server/live`).
- **Unreal is the finished product** (the owner, 24 December). The web page is for quick prototypes and for trying a rule before
  a slow import: nothing is carried over to it for its own sake.
- **The page's code is reused**, run by the sidecar, before anything is written. Unreal has no shelf shopping, inventory or `R`
  key yet, but their rules exist on the page.
- **No object is made in code and no movement is written in code.** Things are imported models; movements are motion capture;
  cloth and swing are Unreal's physics. What cannot be found free is listed, not faked.
- **No new people.** Every fence, clerk, officer and customer is someone who already lives in the city.
- **No new keys.** `R` works, `X` strikes, a click picks, `Space` is the break-in bar while it is up. A gun in
  the hand is aimed with the right button and fired with the left, only while the mouse looks about.

## 2. The work button (`R`)

"Do what's in front of you" goes. The prompt names the act: **R  Water the planters**. It shows only when it
can be done, and says what is missing when a tool is ("needs a hose").

**When `R` is right:** a thing that takes time, skill or a tool. **When it is not:** doors, sitting, picking up,
buying, talking and eating stay a click or `Enter`, because one press is the whole act.

Four ways to play, so each feels different without new controls: **hold** (progress while held), **beat** (tap in
time), **aim** (hold and steer with the mouse), **carry** (lift it, walk with it, set it down).

| # | Activity | Where | Needs | Play | What changes | Job it can be |
|---|---|---|---|---|---|---|
| 1 | Water planters and lawns | gardens, planters | hose or can | aim | soil darkens, plants recover | gardener |
| 2 | Wash a car | parked cars you may touch | hose, sponge | aim | dirt goes where the water went | car washer |
| 3 | Hose down the pavement | shop fronts | hose | aim | wet, then clean | shop hand |
| 4 | Fish | piers, sea wall | rod, bait | beat | a fish by hour and place, to eat or sell | fisher |
| 5 | Drop a crab net | piers | net, bait | no button | crabs by the wait | fisher |
| 6 | Clean windows | shops, homes | squeegee | aim | streaks go | window cleaner |
| 7 | Sweep a walk | any front | broom | hold | leaves and litter gather | shop hand |
| 8 | Mop a floor | shops, kitchens | mop | hold | wet floor, then clean | cleaner |
| 9 | Pick up litter | street, park | bag | hold | bag fills, bin it | city crew |
| 10 | Take out the rubbish | shops | none | carry | the bag stands at the kerb | cleaner |
| 11 | Paint over graffiti, paint a fence | walls, fences | brush, paint | aim | the paint covers where you go | painter |
| 12 | Board up a broken window | broken panes | planks, hammer | beat | the boards of section 3 | handyman |
| 13 | Stock a shelf | shops | the goods | hold | goods appear one by one | clerk |
| 14 | Unload a delivery | vans at shops | none | carry | boxes go from van to shop | porter |
| 15 | Change a tyre, pump a bicycle tyre | cars, bicycles | jack, pump | beat | it drives straight again | mechanic |
| 16 | Fill or charge a car | pumps, chargers | card | hold | the tank fills, the meter runs | attendant |
| 17 | Jump-start a car | flat cars | leads | beat | it starts | mechanic |
| 18 | First aid | someone hurt | first-aid kit | beat | they hold on till the ambulance | paramedic |
| 19 | Put out a small fire | kitchens, bins | extinguisher | aim | the fire dies back | kitchen hand |
| 20 | Play for coins | busy corners | instrument | beat | people stop, some pay | busker |
| 21 | Plant and weed a bed | gardens | trowel | hold | plants stand there after | gardener |
| 22 | Pick up after the dog | behind your dog | bag | no button | no fine | none |
| 23 | Wash up | home | none | hold | the home is tidier; you feel better | housekeeper |

**Judged row by row (25 December).** A row keeps the button only if the act takes time, skill or a tool:

- 5 and 22 lose it. Letting a net down, lifting it, and picking up after the dog are one press each: clicks.
- 23 is only washing up. The bed and the laundry are one press each.
- 10 and 14 are carried, not held: the work is the walk with the thing in your arms. 10 is a bag, not a wheeled bin,
  for no free model of a bin on wheels was found.

Every row is in `docs/city/work-acts.mjs`; one with `built: false` is never offered. How it works, and which rows
are built, is in docs/177. A shift hands out acts from this table in place of the made-up tasks, which only counted
seconds.

## 3. Breaking glass

- **Force decides.** The material engine (`mechanics.mjs`) already knows glass, energy and where a blow lands. A
  brick is picked up with a click and thrown with `Q` (charge by holding): its weight and speed do the work. A
  bottle may bounce off a shop front; a brick will not.
- **Three glasses.** Homes: plain glass, long shards, some left in the frame. Doors and car sides: tempered, falls in
  small cubes, nothing left. Large shop fronts: laminated, crazes white and holds for more than one blow.
- **Shards** fall as bodies from where it was struck, then lie still and cost nothing.
- **Going through.** The hole is measured. You must fit (about 0.5 m wide, 0.9 m high ducked). Shards left in the
  frame cut: 4 to 18 health by how many and how fast. Knock them out first with a tool (`R`) and it is safe.
- **After.** It stays broken until you are out of sight. About 4 real minutes later it is boarded with planks. Two
  game days later (2 h 24 min) it is whole. Neither change happens while it can be seen: that is asked of the
  camera, not guessed from distance.
- **In Unreal** a tile's glass is one mesh. The struck pane is cut out by its own rectangle, a broken pane is stood in
  its place, and only that opening lets a body through, as doors do now.

## 4. The break-in bar

A black bar with white stripes of random widths. A line crosses at a steady speed. Hold `Space` on white, let go on
black. White held turns green; white missed, and black held, turn red. Then: **"92% on white, 95% on black"**.

| Setting | Start |
|---|---|
| Stripes | 4 to 7, each 3 to 14% of the bar |
| One crossing | 4.2 s for a $5,000 car, down to 1.6 s for $150,000 and up |
| To succeed | 75% on white and 80% on black |
| A miss | noise; new stripes. A third miss sets off the alarm |

Doors use the lock's grade in place of value. Bicycles and motorcycles use it now. Boats when there are boats.
Success starts the engine and you drive off. Your own car never asks.

## 5. Weapons

- Knives, bats, crowbars and hammers are already things in the city. New: **a pistol**, sold at one counter.
- **A gun is registered** when bought: serial number, shop, buyer, day. **Other weapons** are traced only if
  bought with a card; cash leaves no name.
- One left at the scene, or taken off you, is looked up. If it is yours, the case has your name and
  the police come to your door, or a summons follows, by how grave it was.
- Police wear a holstered pistol. Draw, aim, fire, reload and holster are animated. People hit fall and are treated
  by the ambulance as now. No gore.

## 6. Robbery and stolen goods

- **In the street:** with a weapon in hand, `R` on a person says "Rob them". **In a shop:** `R` at the till says
  "Hold up the till".
- **People notice** a drawn weapon, a raised one, and one pointed at them. By temper they freeze, hand it over,
  run, or fight back; others run and call. A person never carries on as if nothing happened.
- **Words and deeds are one event.** If the clerk says "just take the money", the drawer opens and the cash is there to take.
- **Hot goods.** Whatever is stolen is marked with whose it was. It is yours once it is **at your home**. Being arrested
  on the way loses it. The Shop app never lists hot goods, at home or not.
- **The victim** misses what was taken: they walk to a shop that sells it and buy another; a shop is short until it restocks.
- **Fences.** Four places: the two empty pier sheds at Fort Mason (large) and two plain back-street garages with no
  business in them. No real business is ever named as a fence. They pay 25 to 45% for goods, 10 to 20% for cars.

## 7. The police

**A crime becomes a chase only when it is reported or seen.** Fines and small crimes stay court mail.

1. Someone gets through on the phone. You are told: **"You have been reported to the police."**
2. Cars come to **where it was reported**, not to where you are, then roam the main roads round it.
3. One sees you: it follows and calls the others. Each takes a part: one behind, one on the next street over, one
   ahead to block a crossing, the rest closing in. They steer round people and other cars.
4. Out of sight long enough, or time up: **you got away.** What they know (plate, weapon, face) can still bring a summons.

| How grave | Cars | Helicopter | Longest chase |
|---|---|---|---|
| 1 to 2 (speeding, broken window) | none: mail, unless an officer sees it | no | none |
| 3 (theft) | 2 | no | 3 min |
| 4 (car theft, battery) | 3 | no | 4 min 30 s |
| 5 (armed robbery, assault) | 4 | yes | 6 min |
| 6 (shooting, killing) | 6 | yes | 8 min |

Real minutes, never under 3 or over 8. New crimes on the way add to it up to 8. Police boats wait for boats.

**Four endings.**

| Ending | When | What you see |
|---|---|---|
| Surrender | you stop, or `R` "Put your hands up" | the handcuffs, and the cut there, as now |
| Pinned | you resist and an officer holds you down for 3 seconds | cut to the arrested shot |
| Killed | you attack them, or a crime of 5 or 6 with a weapon out | "Drop it!", two seconds, then they fire; the wasted screen |
| Escape | out of sight, or the time runs out | "You got away" |

Officers never fire at someone unarmed who is only running.

## 8. Clothes

- **Every shop that sells anything worn**: clothing, shoes, hats, glasses. Real pieces on rails, shelves and stands,
  the same pieces the body can wear.
- **Click a piece:** its picture above it, about 3 by 2 inches, with **Try on** and **Never mind** under it.
- **Try on** takes off what is in the way and puts it on. A piece that only covers half (a dress coming off, a top
  with no trousers) is made up with a plain shirt and shorts so nobody is undressed.
- While anything worn is unpaid, a quiet line stays on screen: **"You are wearing things you have not paid for. Buy
  them at the checkout, or put your own clothes back on from your inventory."** Walking out in them is theft.
- Places on the body: top, bottom, dress, coat, shoes, hat, glasses.

## 9. Shopping and bags

- **Walk in, and a bag is on your arm** where the shop would need one. Carts and baskets go, from shops and hands.
- **Point at anything:** its name, price and what it does for you ("+8 stamina").
- **What you pick** goes into the bag; it fills with simple shapes and hangs lower. It holds more than would really fit.
- **At the checkout:** the list, **Purchase bag, $41.20**, **Confirm**. Nothing else to press.
- **Three bags:** a canvas tote, a paper carrier with twisted handles, a soft leather shoulder bag. Each swings with
  the walk, creases as it fills, and sits on the forearm or shoulder without cutting into it. You and people in the
  street both carry them; shoppers walk out with one and walk home with it.

## 10. Talk and messages

- **A few known faces**, from people who already live here: one buys goods, one buys cars, one runs each shed.
- **The car buyer** writes to you: what he wants, and quick answers to give back. He quotes a price by value and
  damage, names a place and a time, and pays when it is delivered.
- **Lines for robbery** from both sides, each tied to what the speaker then does, with their voices.
- **Messages is for people who need you:** landlord, boss, lawyer, court and police, a cab you called, buyers, and other
  players. A stranger's hello, neighbours' chatter and wrong numbers go: hello is said in the street.
- **The Assets app goes.** What you own and your work move into Finances.

## 11. Who builds what

| Agent | Owns | New files |
|---|---|---|
| **Clothes and shopping** | sections 8, 9 | `clothes.mjs`, `bags.mjs`, `KerbsideShopFloor.cpp` |
| **Crime and police** | sections 3 to 7 | `crime.mjs`, `glass.mjs`, `robbery.mjs`, `break-in.mjs`, `arms.mjs`, `chase.mjs`, `KerbsideCrime.cpp`, `KerbsideGlass.cpp` |
| **Dialogue** | section 10 except the apps | `fence-talk.mjs`, `robbery-lines.json`, `contacts.mjs` |
| **Work button** | section 2 | `work-acts.mjs`, `KerbsideWork.cpp` |
| **Quality** | everything that is seen; old leftovers; the phone's apps | `docs/172` (standards and findings) |
| **Director** (this session) | shared files, the queue, merging, playing it | this plan |

**Shared files** (`view.mjs`, `play.mjs`, `phone.mjs`, `rules.json`, `KerbsidePlay.cpp`, `KerbsideWorldActors.cpp`): a builder adds
a hook of a few lines and keeps the substance in their own file.

**What they agree on, so nobody waits for anybody:**

| Name | Shape | Said by | Heard by |
|---|---|---|---|
| `p.bag` | `{kind, items: [{id, n, price, from}], unpaid}` | shopping | crime (theft), quality |
| `p.worn` | `{top, bottom, dress, coat, feet, head, eyes}` each `{id, paid}` | shopping | crime (a face described), talk |
| `item.hot` | `{from, owner, at, value, home}` | crime | talk (prices), shopping (never listed) |
| `W.emit("robbery", …)` | `{stage: "threat"/"comply"/"refuse"/"open_till"/"flee", who, by, cash}` | crime | talk (the line), Unreal (the deed) |
| `W.emit("glass", …)` | `{pane, state: "broken"/"boarded"/"whole"}` | crime | work (board it up) |
| `workHere(p)` | `{id, label, play, needs}` or null | work | the prompt, crime ("Rob them", "Hold up the till") |

## 12. Keeping the Mac up

It has 16 GB. An export or Unreal alone can use all of it; swap filled the disk once today.

- **Two builders at a time**, not five, and the director. First clothes with crime; then dialogue with the work button; then quality.
- **Exports go to Kaggle's free CPU machines** (30 GB of memory); imports, builds and Unreal stay here, as do the agents.
- **One heavy job at a time** (Unreal, an export, a page in Chrome, a plugin build), through the lock, first come first
  served. A turn is at most 20 minutes; then back of the line, so nobody is starved.
- No heavy job starts with under 4 GB of disk free or on battery under 20%.
- Each builder has a copy of the project that takes no extra room, commits every few minutes, and keeps results on the HP drive.

## 13. Done means

- Seen in the real city in Unreal, not only in tests: each of the four endings, a window from brick to boards to
  glass, a car taken, a till held up, goods home and sold, an outfit tried and bought, three bags walking, the 14 acts.
- Every test passes, and no slower a frame than before (measured, same street).
- Quality has looked at it all together and its list is empty or told to the owner.

## 14. Not in this round

Boats and police boats; the other 9 acts; gangs, drugs and killing for pay; other players
robbing each other (that needs its own rules of fairness).
