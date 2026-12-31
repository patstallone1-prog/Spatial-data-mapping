# 146 — The living city in Unreal

Unreal shows the city the web app runs: its walkers, its traffic (cars, taxis, vans, buses and
bicycles) and its economy. It does not run a second simulation. The page's own code runs headless
next to Unreal in a Node "sidecar", and Unreal draws what the sidecar reports.

## The pieces

| Piece | What it is |
| --- | --- |
| `server/live/district.mjs` | City mode's whole area. Its streets, paths and buildings come from `docs/city/area-ways.json`, placed in the page's own frame using the canon's projection (`server/city/canon/marina.json`). The places are made the way `view.mjs buildDistrict` makes them: with `placeFromBuilding`, and each front taken from the building's outline. The result is cached in `server/live/cache/district.json`, so a start takes about 0.1 s instead of 0.4 s. |
| `server/live/sim.mjs` | `view.mjs`'s frame without the drawing. It runs `fleet.mjs` `Roster`, `City` and `Drivers`, with the page's roster seed (`sf-corridor`), so the people are the page's own: the same names, homes and days. Their homes are housed in a ring round the player. `transit.mjs` buses run on Muni's timetable, and `service-traffic.mjs` holds them behind whatever is ahead of them. It also has the turn law and the lane gate. Everything runs on the game clock (`clock.mjs`: 48 minutes of day and 24 of night). |
| `server/live/economy.mjs` | The city server's own `CityAuthority` (doc 45), running in the same process on a file store (`server/live/state/`). It is a separate world (`kerbside-unreal`) with its own randomly generated secret and device key. Every command passes through the server's guard, its canon and `CityWorld`. |
| `server/live/serve.mjs` | The HTTP door (see below). |
| `server/live/models.mjs` → `tools/unreal/live_models.json` | Every vehicle body the page can draw (`vehicles.mjs bodyOf`, full tier), together with its GLB, kinds, size, materials and paint slot. |
| `tools/unreal/live_city_setup.py` | Editor script: imports those GLBs into `/Game/KerbsideRuntime/Live/Full/<model>/`, writes `[/Script/KerbsideWorld.KerbsideLiveCity]` into its own managed block in `DefaultGame.ini`, and provides `place_live_city(world)`. |
| `KerbsideLiveCity.h/.cpp` (plugin) | `AKerbsideLiveCity`: polls the sidecar, keeps pools of vehicles and people, and starts the sidecar if nothing answers. |

## The door

The sidecar listens on `127.0.0.1:8791`:

- `GET /live`: the snapshot, in the page's metres (x east, z south).
- `GET /live?frame=ue`: the same snapshot in Unreal's frame (cm; x east, y south, z up; yaw in degrees). This is the page's `(x, z, y) * 100`, the same mapping `setup_world.py` and `apply_world_changes.py` use.
  - `y` (the height) is null. The plugin traces the ground.
- The snapshot holds:
  - `clock`: the game's label, hour, day and night.
  - `people`: up to 300, nearest first. Each has an id, position, yaw, speed, `kind` (walk / stand / sit / down), activity and `look` (seed, sex, age, height).
  - `vehicles`: up to 200. Moving ones come first, then parked ones. Each has an id, position, yaw, speed, `kind`, `model` (a key of `live_models.json`), `paint`, plate, `lights` (head, brake, signal, reverse), and for buses the route and stop.
  - `people` also have `turn` (degrees a second) when they turn where they stand, so Unreal plays the step.
  - `lights`: each junction's traffic lights within 260 m, as the colour they show to 16 bearings (`r`, `a`, `g`).
  - `home`: the spot outside the player's front door, facing the street.
  - `economy`: the player's wallet and the shops of the city's record within 40 m.
  - `warming`: true until the first pass is done.
- `GET /health`: answers at once, even while the district loads.
- `POST /command`:
  - `{op: "player", ue: {x, y, z, yaw, speed}, driving}` tells the sidecar where the player is. The plugin sends it ten times a second; between two of them the sidecar carries the player on at their own pace. The scan, the housing ring and the drivers all use it. Cars within 240 m brake for the player, or for the player's car, as they do in the page.
  - `{command, args}` is a player command, answered the way the city server answers one.
  - `{op: "wallet"}` and `{op: "shops"}` are read-only.

## Where the sidecar keeps less than the page

The sidecar runs beside Unreal on a 16 GB Mac, so `sim.mjs SIDECAR_DENSITY` changes only the rules' density:

- **Residents scanned:** each pass looks only at residents whose home or work is within reach + 350 m. The page does this only above 30,000 followed people.
- **Through traffic:** there are 6,000 visitors instead of 15,000, and 0.75 of their trips are driven in sight instead of 0.3. That keeps the same through traffic on the street (15,000 × 0.3 = 6,000 × 0.75), with a third as many visitor days to plan.
- **People far off are records.** Someone beyond 220 m is looked at every 3 s, each in their own turn, and is a line in the sidecar's memory only. From there in they are followed every step, and Unreal gives a body to the 140 nearest within 150 m (a shadow within 45 m). Cars have bodies to 280 m (`sim.mjs LIMITS`, `KerbsideLiveCity.h`).
- **Plans:** `plans_max` is 32,000, which is above the roughly 24,000 people a pass looks at. The previous game day's plans are dropped when the day turns.

The drawn kerbs, stalls and lanes come from a file saved out of the page (`server/live/ground`, docs/147). People within 82 m of the player walk on the page's own rails (`walkers.mjs`, `docs/city/walk-rails.mjs`): they step round you, wait behind you, and wait at the kerb for the light or a gap. These parts of the page are not run here: the page's doors, the crash scenes, the police and the close lock. These are things the page adds when it draws; without them the sim behaves as the page does before they load.

Measured on this Mac, City mode's whole area, at about 10 steps a second:

| Measure | Value |
| --- | --- |
| Start from the cache | under 1 s |
| First pass (everyone's day planned) | 15–20 s, in slices; `/health` answers throughout |
| Step time | about 30–45 ms |
| Heap | 380–600 MB |
| Resident memory | about 0.5 GB at start, about 0.9 GB after 3 minutes, with `--max-old-space-size=1024` |

`KERBSIDE_LIVE_AREA=marina` limits it to the Marina's box. There, resident memory is about 0.5 GB at start and about 0.75 GB after 3 minutes, and a step takes about 30 ms.

**How much of the city lives** (30 December 2026). In Unreal `--area built`: the places in the squares of its map (`tools/unreal/city-tiles.json`,
read by `server/live/squares.mjs`) and the Marina's box, and every street of the box round them. A square added to the list lives with the next
start. The server's record of places (`server/city/canon/marina.json`) ends with the Marina, so the helper widens its own copy from the same map
(`Canon.extend`); the online server's is as it was. The drawn ground is one file a block in `server/live/ground/`, made by
`export_tiles.mjs --city-ground "a;b|c;d"` (two hours on a cloud machine, most of it the page): past them a car parks by its street's width, and
nobody knows a walk from a road. Windows that break (`server/live/panes`) are the Marina's still. On the second Mac, driving across the whole of
it, a step takes 17 to 28 ms and 99 in 100 are under 80 ms; the first takes a second.

## In Unreal

1. Build the plugin. It now also depends on the engine's `HTTP` module (public) and `Json` module (private).
2. Run `live_city_setup.py` in the editor. It imports the models and writes the settings.
3. Place the actor. `setup_world.py` calls `live_city_setup.place_live_city(world_now, import_yaw=yaw, signals=...)`.

At play, `AKerbsideLiveCity` does the following:

- **Sidecar:** if `/live` does not answer, it runs `node --max-old-space-size=1024 <repo>/server/live/serve.mjs`. The repository is `RepoPath`, else `KERBSIDE_REPO`, else two folders above the project. It stops that process at the end of play.
- **Vehicles:** each is drawn as the page's own model.
  - Parts are pooled static meshes, turned 90° plus the import's own yaw.
  - Paint goes in custom primitive data 0–2, which `M_KerbsideLiveCoat` reads; head and brake lights go in 3 and 4.
  - They are solid to the player.
- **People:** pooled characters wearing the player roster's meshes (`characters_setup.py`), with the walker's animation Blueprint.
  - A movement component that simulates nothing gives the animation its velocity and acceleration.
  - Each is scaled to the person's height.
- **Movement:** everyone is drawn between two snapshots by the sidecar's own clock, about a sixth of a second behind it. Eased over the time between answers, they surged and stopped.
- **You in the way:** a person is kept 60 cm clear of you, and a car is held where its next place is yours. Only what is within 15 m is solid.
- **Ground:** only what was imported to be walked on counts (`kerbside.traversal:walk_on`); roofs, awnings and cars are looked through. People stand on the higher of their toe and heel, cars pitch and roll with the street, and whoever has no ground under them yet is not drawn.
- **Traffic lights:** each lens the page draws gets a lit face in the colour the traffic is obeying.
- **HUD properties:**
  - `ClockLabel`, `GameHour`, `bNight`
  - `WalletCents`, `OwedCents`, `Job`
  - `NearbyShops`
  - `SendCommand` and `Buy` (answered through `OnCommandDone`)

## Not yet

What the page has and Unreal does not:

- The map, the phone and the tasks. (Homes and shops can be entered since 2026-12-23: docs/147.)
- Crashes, injuries, police and arrests.
- Turning wheels, drivers in the cars, the words on a bus's sign, taxi signs, plates.
- People's gestures and their work clothes; dogs; sound.
