# Kerbcard, cash and the cash machines

Your money is in two places. The **Kerbcard** is an account at the bank. **Cash** is on you. The rules
are [`docs/city/wallet.mjs`](city/wallet.mjs); the numbers are `wallet` in `rules.json`.

## What pays into which

| Kerbcard | Cash |
|---|---|
| Wages, task and delivery pay, bonuses, loans | Tips |
| Businesses' takings paid out to you | Things you sell: at a counter, by a listing, on consignment, to another player |
| A car, home or building sold | (Robberies, when there are any) |

## Paying

A purchase is paid in **cash, at no charge, if your cash covers all of it**. If not, the **Kerbcard**
pays, with a **2% fee** on top that goes to the bank. It is never split between the two. The till, the
phone's Shop and the clinic say which it will be, and the fee, before you pay.

That is everything bought: goods, meals, fares, fuel, meters, cars, bookings, pets, the vet, a lawyer,
the hospital. Bills and contracts are paid from the Kerbcard with no fee: rent, deposits, fines, tolls,
taxes, loans, homes, buildings and a business's own money. Money given to a friend goes cash to cash
if you have it in cash, else card to card, with no fee.

## Wasted or arrested

Your inventory and your cash are gone. The Kerbcard, the clothes you are wearing and what is at home
are not. The card you wake to says what went.

## Cash machines

They are the ones OpenStreetMap has in San Francisco: 296 of them, in
[`docs/city/atms.json`](city/atms.json), made by `scripts/build_atms.py`. In the part of the city that is
built, each stands in the front wall of the building it is mapped at (`docs/city/atms.mjs`), clear of
the door. One inside a shop is put at the shop's front.

Stand at one and the hint says **R**. Its screen starts with all of your cash. **Up and down** move it by
a tenth of what you have, **left and right** by a dollar, never past what you have. It shows the fee
(**5%**) and what reaches the card. **Enter** pays it in; **Esc**, Leave or walking off does not. On the
server the machine is looked up by its id, and you must be within 40 m of where it really is.

The map of all of them is in Finances, under Cash machines: drag, zoom, tap one, and *Take me there* if
it is in the part of the city you can walk to. The base map is `docs/city/sf-map.json`, from the same
script.

## One place for your money

The phone's **Finances** app: Kerbcard, cash, credit score, total debt and net worth at the top; then
significant assets, bills and fines (paid or contested there), loans (paid off or taken out there), net
worth over time, the month, and the last payments with how each was paid. The bank, credit, bills and
history that were on your profile are gone from it; it keeps the city's laws and rates.

## The fresh start

Players from before this began again, once (`server/city/reset.mjs`): their things are gone and their
balance is kept, on the Kerbcard. Their home is let free for a month and they are asked how they want to
play, which finds them a home like any newcomer's. Cars, homes and businesses they own, jobs, pets, debts
and records stay. The world as it was is kept beside the live one under `<world>:before-2026-12-22-kerbcard`.

Tests: `tests/city_wallet.test.mjs`, `tests/city_atms.test.mjs`, `tests/city_reset.test.mjs`,
`tests/test_atms_build.py`.
