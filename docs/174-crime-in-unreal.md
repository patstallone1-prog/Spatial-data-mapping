# 174. Crime and police in Unreal: what the page has, what is missing

Asked for on 24 December 2026 (docs/171, sections 3 to 7). The page's rules run in the sidecar
(`server/live`); Unreal draws them. This list was made by reading both before anything was written.

| Part | The page's code has it | Truly missing |
|---|---|---|
| Blow on glass | `mechanics.mjs strike`: energy, face, plate bending, tempered dice; `glass_annealed`, `glass_tempered` in the catalogue; `handling.mjs throwOf` (speed by strength and weight); `cmd_throw`, `cmd_strike`, `cmd_strike_vehicle` | laminated glass that crazes and holds; which pane was struck in a tile's one glass mesh; a hole's size; who fits; cuts; boards; whole again out of sight |
| Break-in | `cmd_take`, `cmd_strike_vehicle`, `car-entry.mjs` | the bar, its scoring, its speed by value; doors |
| Reported | `police.mjs personFrame`, `law.mjs callPlan/callStep`, `cmd_report_crime`; a patrol comes from where it is | being told; more than one car; searching where it was reported and round it |
| Chase | one car on your trail, plate read, lost, stopped, on foot | parts for several cars, a time by how grave it is, the helicopter |
| Endings | the cut at the cuffs, custody, the court; `W.die` and the fatal card | held down 3 s; "Drop it!" and fire; an escape that says so |
| Robbery | cash and card kept apart (`wallet.mjs`, "robbed money will be cash"); `temperament.mjs` | all of it: threat, what they do, the till |
| Stolen goods | a record for each thing, with its owner (`things.mjs`); home storage; an arrest loses what is on you | the mark, home making it yours, the fences, the victim's trip to buy again |
| Weapons | knife, hammer, crowbar, sledgehammer with real edges and faces | the pistol, its register, aim and fire |
| Unreal | officers, patrol cars, being held, cards, sounds | everything above on the screen; a tile's pane cut out |

## What others may rely on (`docs/city/crime.mjs`)

- `W.emit("robbery", {stage, who, by, cash})`: `threat`, `comply`, `refuse`, `open_till`, `flee`. `who` was robbed,
  `by` did it, `cash` in minor units so far.
- `W.emit("glass", {pane, state})`: `broken`, `boarded`, `whole`. `pane` is `{id, x, y, z, w, h, nx, nz, kind, place}` in metres.
- `thing.hot = {from, owner, at, value, home}` on the thing's own record (`things.mjs`). `p.hotcars` has the same mark on each car.

A command runs on a copy of the world, so nobody can listen to the world itself. What it emitted comes back as
`emitted` in its answer; the sidecar tells its listeners: `play.on("robbery", (e) => …)`, `play.on("glass", …)`.
