# The edge of the city (docs/161)

The owner, 2026-12-23: buses, cars and bikes stop at the edge of City mode by themselves, you get
out, and the vehicle goes on along its route (a cab goes back) - so the real bus routes can stay
whole without carrying anyone into the areas only Explore has.

| Riding | At the edge | Then |
| --- | --- | --- |
| A bus | sets you down at the last stop inside (as before) | goes on along its real route |
| The cab you called | pulls up 10 m short of it; you pay and get out | drives back where it came from |
| A passing cab | puts you out where it leaves the area | goes on its way |
| A friend's car | puts you out | theirs stops there too |
| Your own car | stops, and you get out; it is parked there | get in and back away |
| Your bicycle | stops, and you get off | it is with you again |

A cab goes back after any fare now, instead of vanishing at the kerb.

`docs/city/area-edge.mjs` (`cutAtEdge`, `atEdge`, `startFrom`), `docs/city/view.mjs`,
`tests/city_area_edge.test.mjs`. The city's own cars and buses are not stopped: their streets go on.

**Unreal**: the map's edge has a wall nobody sees (`AKerbsideWorldEdge`). Up to it a car you drive
now brakes in time for its speed, stops short, and you are out of it, with a line saying why
(`AKerbsideTraffic::StopAtEdge`); on foot the wall says so too. Unreal has no buses or cabs to ride yet.
