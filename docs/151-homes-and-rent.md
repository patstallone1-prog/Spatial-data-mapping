# 151 — Your home: how you want to play, the rent, and what you keep there

The owner, 2026-12-22: ask someone new what they want from the game and give them a home to suit it,
the first two months free; then rent every month, a warning when it is late, and out a week after the
deadline; what is left at home is safe, whatever happens to the player.

The rules are in `docs/city/homes.mjs`, the screens in `docs/city/homes-panels.mjs`, every number in
`docs/city/rules.json` (`start.goals`, `housing.niceness`, `housing.storage`, `housing.lease`), the
tests in `tests/city_homes.test.mjs`.

## Arriving

One card, once: **How do you want to play?** Four goals (work and be part of the city, get rich,
enjoy the city, cause trouble), and how much each of working, making money and chaos matters (not
much, some, a lot; filled in by the goal). "Find my home" with nothing changed is a fair answer.

The page offers up to 48 residential buildings within 1.5 km (for the worker, those nearest the
shops). The world takes the units in them that nobody has and that are as nice as the goal says
(run-down or dated for trouble, renovated or luxury for enjoying the city), sorts them by rent, and picks one so far
up that list: `rent_share`, moved by the three answers. Trouble gets the cheapest home there is,
getting rich a small cheap one, working a decent one near the shops, enjoying the city a nice one.
On the server the buildings are looked up in the city's own record, so no page can name its own rent.

A second card says where the home is, its size, its condition and its rent, and offers the way there.
Players from before are asked too; one who has since rented or bought keeps that home.
A page opened with `home=0` (the headless checks) is not asked, unless `ask=1` is given as well.

## What a home is like

`homeTraits` (market.mjs): its condition (run-down, dated, well kept, renovated, luxury), a view from
the fourth floor up, a balcony or garden, a parking space or garage. They are seeded by the home's id,
so they are the same for everyone. Together they make its niceness (1 to 5) and move its price,
where a plain random spread did before. Both marketplaces show them.

## The rent

| When | What happens |
| --- | --- |
| Moving into the first home | The first two months (60 game days) are free, no deposit |
| Each 30 days after | The landlord writes, with a Pay button; it is in To do, the Shop and Bills too |
| 5 days later, unpaid | 5% more, and a warning: a week left |
| 7 days after that | Evicted |

A game day is 72 real minutes, so a month is a day and a half and a night's sleep is ten days. Being
away would lose you your home, so **no deadline runs while you are away**, and only the first five
days of an absence count toward the next month's rent. "Away" is three game hours since you were
last here. A mortgage keeps the same clock.

## Where you start

In City mode you start right outside your home, rented or owned: a step from its door, facing the
street. A newcomer is put there as soon as they are given one. It is also where you are put back when you
are wasted or arrested. It comes before a spawn point you chose, which is Explore's (and City's, for
someone with no home there).

## What is kept, and what is lost

- **At home** (put away there, put up, or set down inside): safe, always. It is yours to take back
  and nobody else's to pick up. How much fits depends on the home's floor area.
- **Moving** (renting, buying, choosing another home you own): everything comes with you.
- **Evicted or foreclosed**: your cars stay yours. Of what was at home, what goes in an inventory and
  still fits is kept, the most valuable first; the rest is gone. With another home of your own,
  everything goes there instead.
- **Killed, arrested or jailed**: your inventory and the cash on you are gone, whether or not you have a
  home (docs/155). The clothes you wear are not, nor is your Kerbcard balance.

Later, when theft is added, home is also where a stolen thing or car is brought to become yours. That
is not in this.
