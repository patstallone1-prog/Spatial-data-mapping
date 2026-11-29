# Feet on the ground, one money scale, sentences by gravity (2026-11-29)

Four asks of the owner's after the overhaul (docs/78 to 84) was merged.

## Feet on what is drawn

`docs/ground-snap.mjs`, wired in page modules 26, 27 and 30.

The walker and the city's people stand where the page's ground rule puts them
(`walkerGroundAt`), and that rule is worked out, not looked at. Where the drawn pavement, kerb,
road or lawn is a little off it, feet hover or stand in the ground.

The page now keeps a small picture of the drawn ground round the walker, from above: the height
of the highest ground-like surface at every quarter metre of a 96 m square (384 texels a side).
Ground-like is the street's own surfaces (road, pavement, kerb, lawn, plaza, terrain, a bridge's
deck); never a roof, a tree, a car, a person, or paint (which is drawn lifted off the road).

- **The walker** stands on the highest support under the feet (the middle and 12 cm out each
  way), the adjustment eased at 1.5 m a second so a texel's edge is not a jolt.
- **The city's people** take the height under their middle: one lookup each (`ctx.groundAt`).
- **Only a minor adjustment.** A height is taken only within 0.3 m of the rule's, and only on
  street ground (the rule's kinds `pavement`, `road`, `terrain`). Stairs, floors, decks, tunnels,
  water, a jump's lift and a fall are the rule's as before: a stair's step is not snapped, a
  bridge overhead is out of the window, and with nothing drawn the rule's height stands.
- **Cost.** The picture is drawn again when the walker has gone 14 m from its middle, or after
  12 s if they have moved: one pass of the ground's meshes and one read back, about 10 ms in the
  Marina, never while standing. Reading it is a lookup. One 590 KB buffer and one render target.

Measured in the Marina (432 street points on a 4 m grid round the spawn): the picture agrees
with the rule within the window at 424; the drawn ground is 1 mm off at the median, 14 mm below
at the tenth percentile and 39 mm above at the ninetieth; pavements average 15 mm below the
rule. Those are the gaps that are now closed. `kerbsideGroundSnap()` reports the picture's
state, and `kerbsideGroundSnap(x, z)` the drawn height at a point.

Not done: cars are not snapped (their wheels keep the rule's height); inside buildings nothing
is snapped (floors are exact); the walker in the headset build is not snapped.

## One money scale

`docs/city/rules.json`. Two scales had lived side by side: shop prices, fines, shop wages,
vehicles and homes in real dollars, and beside them the first design's scale for player jobs
(720 an hour at the floor, thirty-seven times real), the bus (15) and the taxi (10 and 6 a km).

The rule now, in `jobs.basis`: **what a thing costs is its real price, and what is paid or
charged by time is the real rate for that much of the game's clock.**

| | was | is |
|---|---|---|
| The least wage, an hour of the game's clock | 720 | 19.18 (San Francisco, 1 July 2025) |
| A barista | 805 | 21.44 |
| The highest (software engineer) | 3,565 | 94.97 |
| A shop's wages | the jobs' x 0.02664 | the jobs' own (`wage_scale` 1) |
| A bus trip | 15 | 2.75 (Muni) |
| A taxi | 10 + 6 a km | 4.15 + 2.02 a km (SFMTA's meter) |
| A starter room | 120 a day | 45 a day (a room in a shared flat, 1,350 a month) |

Left as they were, because they already follow the rule: a delivery, a courier run, an errand
and the task board's jobs are paid by the trip, and a trip's pay comes to a real hourly wage for
the game hours the walk takes (a kilometre on foot is about four hours of the game's clock:
30 + 55 a km is about 21 an hour).

The city's people live on the same pay, so a retiree with savings alone was penniless within a
season: a retired person now draws the average Social Security benefit (1,976 a month, SSA
January 2025) with the month's rent (`npc-economy.mjs`).

Not done: an existing player's balance earned on the old scale is not rescaled; the Python core
reads the same rules and needed no change.

## Sentences by how grave the charge is

`docs/city/trial.mjs` `sentenceFor`, `rules.json` `business.law.sentencing`.

The sentence had gone by the record alone, so leaving someone for dead was a fine until the
third conviction. It now goes by the charge's severity (the law's 1 to 6) and the record:

| Severity | Charges | No record | One | Two | Three or more |
|---|---|---|---|---|---|
| 1 | traffic-like criminal | fine on the record | the same | the same | probation |
| 2 | vandalism, trespass | fine on the record | the same | probation | jail |
| 3 | theft | fine on the record | probation | jail | jail |
| 4 | battery, taking a car | probation | jail | jail | jail |
| 5 | assault with a weapon, running someone down | jail | jail | jail | jail |
| 6 | leaving someone for dead | jail | jail | jail | jail |

- Convicted of the lesser offence: severity 6 is still jail (half the term), severity 5
  probation, anything else the reduced fine as before.
- A term is half as long again for each earlier conviction, up to three times.
- A charge of severity 4 or graver cannot be settled by paying its fine: it is tried on its day
  all the same, and the fine paid is only the fine.
- An arrest is not a conviction: it had counted against you at your own trial.
- Decided without a jury (the old weighted chance), a conviction is at least the rung above.
- Not guilty is not guilty, and nobody is jailed for a traffic matter.

## Checked again from the overhaul

- **Homes rerun** (docs/84): 64 of 67 batches had finished. It was started again for the 3 left
  and for the 11 that ran before the new garage door sizes (set aside in
  `build/v2-homes-old/`), in the `ov-buildings` worktree, publishing to `interiors/v2/`.
- **Garage doors.** A kerb-cut garage keeps stock door widths (2.44 to 2.74 m single, 4.88 m
  double). A photographed garage is now its measured rectangle, whatever its proportions
  (`garageOpeningSize`): at least 2.2 m wide and 1.9 m high, at most 3.3 m high and nine tenths
  of its wall. `tests/test_garage_fit.py` checks five different openings come back as measured.
