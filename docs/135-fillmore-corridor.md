# 135 — Fillmore from Chestnut to Bay: islands, sidewalks, centre parking, buses

The owner drove Fillmore from Chestnut north through Cervantes and Alhambra to Bay and found four
kinds of fault, each of which turned out to be map-wide. Each has its own write-up, its own
measuring tool, and before/after numbers from one City load each:

| Part | Doc | Tool | Headline |
|---|---|---|---|
| Islands: signs, lights, stops and paint carried onto the islands built; remnants cut where made | [135a](135a-islands-transfer.md) | `tools/dev/island_audit/` | 7 islands were thrown away as scraps (now kept); paint on islands 94 → 0; misfacing plates 18 → 1; plates in the road 5 → 0 |
| Missing sidewalk: whole blocks, chunks, squares | [135b](135b-sidewalk-gaps.md) | `tools/dev/sidewalk_audit/` | missing 8,794 → 503 m²; whole-block runs 57 → 3 |
| Centre parking: one-width strip, end islands, park in / back out along the lane | [135c](135c-median-parking.md) | (headless jam counts) | jagged wedge gone; stall manoeuvres no longer block; waits over 30 s at Chestnut 2 → 0 |
| Buses: own joined path, off-tracking, planned corners, kerb stands | [135d](135d-bus-rules.md) | `busTrackStats` / `busesAt` | yaw spikes 1023 → 0, jumps 514 → 6, turning off the road 20.5 → 15.1 % |

## Integration fixes (this doc)

- **"Lights in the road" beside the narrowed centre island were lamp arms.** The island audit
  counted any instance of a light longer than 1.5 m as its pole; a cobra head's arm is a 1.6 m rod
  laid flat over the road. It now counts only upright ones (furniture on the road 9 → 3, the three
  left are parking meters). `window.kerbsidePolesPlaced()` lists each light's foot with the rule
  that placed it (`on_island`, `to_island`, `raised`, `off_road`, `to_median`, `to_kerb`).
- **What stood on ground a centre strip was freed of** goes to the island laid from up to the
  stale reach (14 m), as from a ring no island was built on: the pavement grid still reads that
  ground raised, so `kbTransfer` asks `centreParkingFreedAt` before the roadway test.

## Known, not done

- A pre-existing failure on main: `test_visual_support.py::test_committed_app_masks_match_rendered_assets_and_keep_buildings_dry`
  (the committed `docs/sf-corridor-3d.json` does not match its mask manifest's hash; neither file
  is touched here).
- Visible pavement reaching into junction boxes (Bay & Laguna, Fillmore & Cervantes corner slab),
  lanes not redrawn round moved islands, bus routes through places with no drawn carriageway and
  hairpins round wedge islands, square inside kerb corners: see each part's "still open".
