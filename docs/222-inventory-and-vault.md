# Your inventory and your vault

For Unreal; the web page keeps its own thirty-two slots. Rules: `docs/city/eight.mjs` (on where `R.inventory.eight` is,
which `server/live/economy.mjs` sets). The live part: `server/live/vault.mjs`, `vault-spot.mjs`. In Unreal: `KerbsideVault.cpp`.

## Eight places, real things only

- A thing takes a place when its entry in `docs/city/rules.json` says `"real"`: `weapon`, `tool`, `gear`, `bag` or
  `valuable` (31 of them today). Everything else on you is in your pockets and takes none: food, medicine, clothes,
  materials. Food is eaten with R as before. What you wear takes no place.
- Two of a thing take two places. With all eight taken, a ninth is refused in a shop and on the street; ordered on the
  phone, it goes to your vault.
- Q takes out the next place, in the order you gave them, then nothing. A tool comes out with food on you. What has no
  model in the hand (the watch) is passed over. The model is the crime kit's, else the one on the shops' shelves.
- Home & things, "Open your inventory": drag to rearrange, click to take in your hand. No new key.

## The vault

- One door in the home that is yours, rented or owned. It opens, it is black behind, and the window is up: all that you
  left at home on one side, your eight places on the other. Drag, or click to send across. Esc, the cross, or walking
  off shuts the window, and with it the door.
- What is in it is got at only there. What you put down about your home is gathered into it when you open it. Stolen
  things put in it are yours, as they were when put away at home before. It does not open with the police after you.
- It holds any weight. Killed, you lose what is on you and nothing that is in it. Evicted, moved out, sold up or
  foreclosed: it is kept for you and is in the vault of your next home. There is no way to burgle it.

## Where its door stands

`vaultSpots(house)`: the plan's own `vault` if it has one (docs/230-homes.md). A plan from before has none; then a metre
of wall is looked for with nothing on it and 1.1 m free before it, off the stairs and doorways, walked to from the
street door where it is on that floor, in the least of the rooms first (closet, utility, garage, hall). Of the 723 plans
of January 2027, 719 have one. Unreal looks at each spot, best first, once the rooms are in: a flat wall (nine rays) and
its floor. It hangs the leaf of your own front door there, with a plain frame. Where there is no wall for it, the vault
opens from the phone, at home. The home editor puts nothing before the door (one line in `home-editor.mjs`).

## Saves from before

At the first load the eight places fill by kind (weapons, tools, gear, bags, valuables), dearest first. Real things over
eight go to the vault; without a home they stay on you. Nothing else moves. Checked with saves written by the code of
1.3 and 1.4 (`tests/fixtures/save-1.3.json`, `save-1.4.json`).

## Pictures

`node tools/unreal/thing_cards.mjs` takes them from the web version's models into `server/live/homes/things.bin` (1.2 MB,
246 things). Clothes use the pictures the shops have; what has neither shows its sign. Credits are the models' own
(`docs/city/objects.json`).

Nothing has to be imported: the leaf, the shelf models and the black material (`Court/M_CourtLit`) are in the game.
