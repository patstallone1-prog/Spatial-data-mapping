# 136c — Bus corners: wider swings, under 10% off the road

The owner's bar to wrap up: buses turning over a corner below 10%. After PR #315 (docs/135d) the
sweep had turning buses with any point of the body off the drawn carriageway in 14.8% of samples;
30% of the planned corners (153 of 504) found no plan that cleared.

**Change.** `BUS_TURN` (docs/city/bus-path.mjs) lets the corner planner try wider: swing out up to
8.5 m (was 5.5), swing in up to 6 m (was 3), legs to 20 m in and 30 m out (were 14 / 22). The
planner still takes the least swing that clears first, and its existing rules hold (a two-way
street's middle line is not crossed on a wide street: `tests/city_bus_path.test.mjs`). Buses only:
vans and trucks are unchanged.

**Measured** (the 135d node harness: the page's Marina district, every bus for 30 min from
Wednesday 17:00, every 0.2 s; body outline every 1 m, 0.1 m inset, against the drawn carriageway
and the islands):

| | before | after |
|---|---|---|
| turning samples with the body off the road | 14.8% | 8.2% |
| … where the bus's own middle is on the road | 11.5% | 7.2% |
| moving samples off | 4.5% | 3.1% |
| corners planned clear / over | 345 / 153 | 389 / 111 |
| jumps / yaw spikes | 4 / 7 | 4 / 4 |
| turning speed p10 / p50 / p90 (m/s) | 2.4 / 4.0 / 6.1 | 2.6 / 4.0 / 5.6 |
| planning time over the sweep | 1.1 s | 1.9 s |

Planning runs ahead of the buses in small slices (`prepareBusTracks`, 3 ms a frame).

**Left.** The remaining off-road turns are mostly at the hairpins round wedge islands (Richardson &
Lombard), Lombard's planted medians, and where routes run over carriageway that is not drawn
(docs/135d "left").
