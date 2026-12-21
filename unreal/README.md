# Kerbside on Unreal

## Current desktop project (UE 5.8)

The existing user-created project now receives the versioned `unreal/Plugins/KerbsideWorld`
runtime through `tools/unreal/install_runtime.py`. Physics, physical sky and shadow source,
the safe importer and outstanding native acceptance are documented in the
[current runtime checkpoint](../docs/reports/2026-10-03-unreal-runtime.md).
Do not use the older 5.4/EOS setup below as the current desktop deployment path, or replace
the user's project with this repository's legacy project. Source checks are not a native
build result. The native Editor target and isolated-world gravity/wall/camera tests have
passed; deployment remains blocked pending imported-city and graphical acceptance.

Always audit final exports with `node tools/unreal/audit_tiles.mjs <manifest>` and native
test reports with `python tools/unreal/check_automation.py <automation-index.json>`.
The latter is necessary because Unreal can exit 0 after failed automation tests.
`clean_diagnostic_tiles.mjs` creates a separately tagged diagnostic derivative, not a
release asset: it cannot restore faces already collapsed by older approximate welding.
Use a fresh exact-index export for deployment. `KERBSIDE_WORLD_REVISION` prevents retries
from overwriting saved maps or prior tile namespaces.
Blocking mesh fallbacks now retain 100% of source triangles with zero relative-error trimming;
the importer rejects a difference between exported and fallback blocking-face totals.
This preserves source geometry, not independently measured accuracy. The fresh pilot export
passed final GLB decoding, but full regional coverage and native visual acceptance remain open.

The Unreal project is a consumer of the repository's data, not a second copy of it. The page's
own JavaScript builds the corridor; `tools/unreal/export_tiles.mjs` runs that build headless
with the real three.js and writes the result as 250 m glTF tiles; the editor script imports
them. Nothing about the city is authored in Unreal.

## Seamless ground: paint, Nanite, streaming (2026-12-18)

The page keeps road, sidewalk, patches and paint apart with a GPU depth bias (`polygonOffset`)
that glTF cannot carry, so in Unreal those layers fought for the same depth. Now:

- **Ground RVT** (`tools/unreal/ground_layers.mjs`, `ground_setup.py`). The exporter takes each
  surface's role from `docs/object-catalogue.json` (catalogued ground, catalogued paint) and its
  depth order from the page's materials, and writes them to `manifest.json` → `ground_layers`.
  Ground and paint carry their colour per vertex (RGBA, 16-bit). In Unreal, ground writes its
  colour and height into `RVT_KerbsideGround`/`RVT_KerbsideGroundHeight` and draws the composited
  texel back. Paint only writes, in the page's order, and is not a main-pass surface. Kerb faces,
  kerb tops over a line at road level, and covered places (a street under a freeway: vertex alpha
  0) draw their own colour. A tunnel writes nothing into the RVT. Paint that is stacked or does not face up stays a mesh,
  `<paint>:geometry`, as before. `KERBSIDE_GROUND_RVT=0` imports without it.
- **Nanite per surface**: on for ground and solid surfaces, with a fixed 2^-5 cm position step and
  a full fallback compiled once (`ConfigureSurfaceNanite`). Off for paint. On for trees, crowns and
  shrubs (leaf cards keep their area as they simplify; `KERBSIDE_NANITE_FOLIAGE=0` leaves them).
  Glass is left as imported.
- **World Partition + HLOD** (`streaming_setup.py`). The city map is partitioned. Ground, buildings
  and trees have HLOD layers. Paint, furniture and grass are near-only. The sky, RVT volumes,
  wet decals and spawn are always loaded. Build the HLODs after import with the
  `streaming.hlod_build_command` the import report carries. `KERBSIDE_WORLD_PARTITION=0` makes a
  plain level, as before.
- **Checks**: `node tools/unreal/compare_exports.mjs <baseline manifest> <new manifest>` fails when
  a surface loses or gains triangles, when the main-pass coplanar area (z-fighting left) grows,
  or when bytes, meshes or main-pass triangles grow past their limits. `--allow-added` lists a
  layer the baseline missed (exports before 2026-12-18 had no street furniture: the exporter did
  not wait for that lazy layer) without counting it as load.

Not natively verified yet: the plugin needs a rebuild (`build_macos.py`), then a fresh import,
the HLOD build and visual acceptance.

## Night, globe, trees, people, rooms (2026-12-18)

The exporter now also writes, per tile, `extras/tile_<ix>_<iz>.json` (`world_points.mjs`): each
street lamp the page lights at night, each tree it plants (base, heading, height, crown, kind) and
each catalogued place a person can sit, shelter, wait or play. Once for the world it writes
`lanes.json`, every street, sidewalk, path, crossing and cycleway it routes.

- **Night lighting** (`lighting_setup.py`, `AKerbsideStreetLights`): a downward spot light per lamp,
  lit from dusk to dawn by the Celestial Vault sun; shadows where MegaLights runs
  (`r.MegaLights.EnableForProject`). The night (0..1) goes to `MPC_KerbsideNight`.
- **Cesium** (`cesium_setup.py`): a georeference at the export frame (WGS84, NAVD88 offset) and,
  with `CESIUM_ION_TOKEN`, a backdrop (World Terrain + Bing, or Google 3D Tiles with
  `KERBSIDE_CESIUM_BACKDROP=google`) with the corridor cut out and no collision. Needs the plugin
  (`KERBSIDE_CESIUM_PLUGIN=1` at install).
- **Trees by species** (`vegetation_setup.py`): where `/Game/KerbsideRuntime/Vegetation/SM_Tree_<kind>`
  exists (grown in the Procedural Vegetation Editor), that kind's trees become instances of it at
  their measured height; the page's merged trees of that kind are hidden, collision kept.
- **Lanes and spots** (`crowd_setup.py`, plugin `KerbsideCrowd`, `KERBSIDE_CROWD=1` at install):
  the lanes as ZoneGraph shapes with vehicle/pedestrian/cycle profiles, the spots as Smart
  Objects. The Mass spawner and StateTree are authored in the editor.
- **Rooms behind windows** (2026-12-19): the exporter has the page build every house's windowed
  shell and every building's rooms with its own builders (`buildShells`, `roomsByTile`: the store's
  dressed interiors as the site reads them at /store/, generated plans, fitted
  plans, plain rooms; a shop keeps its shell and backdrop, as on the street), so the tiles carry the
  rooms the app shows. `interiors_setup.py` gives every window surface clear glass; the painted
  room (`M_KerbsideWindowRoom`) is for office curtain walls only. `--no-rooms` exports the massing.

What is left for the editor: [`DRIVE-BACK-CHECKLIST.md`](DRIVE-BACK-CHECKLIST.md).

## The downloaded world (the app, without Unreal)

`docs/world.html` opens the same tiles Unreal imports, in the browser: `pack_world.mjs` compresses an
export (EXT_meshopt_compression, positions quantised to 16 bits a tile: under 4 mm; every triangle
checked), `upload_world.py` puts it in the public store under `world/<name>/<version>/` with
`latest.json` naming the version, and the page keeps the tiles on the device once downloaded. The
ground is drawn in the export's order with the page's depth bias (Unreal composites it in its RVT);
textured surfaces take a colour by surface, as Unreal gives them materials by surface.

    node --max-old-space-size=9000 tools/unreal/export_tiles.mjs --only "<tiles>" --out build/unreal-marina
    node tools/unreal/pack_world.mjs build/unreal-marina [build/unreal-marina-2 ...] build/world-marina
    python3 tools/unreal/upload_world.py build/world-marina --name marina

## One click: the Kerbside plugin and the published world (2026-12-19)

- `merge_exports.py` makes one export of a district exported in batches; `upload_world.py --unreal`
  publishes it to the public store, each file once under its hash, with the version's `files.json`.
- `fetch_world.py` (standard library only, so it runs in Unreal's Python) downloads it, checks every
  file, resumes, and on an update takes unchanged files from the version already there.
- `setup_world.py` downloads the published world when given no `KERBSIDE_TILE_MANIFEST` and no local
  pilot export, imports each tile's `rooms/` file (no collision, near detail only), and places water.
- `package_plugin.py` makes the Fab plugin (`build/fab/Kerbside`): the runtime, the importer and the
  catalogue under `Content/Python`, and the **Kerbside** menu (*Install the Marina*,
  `unreal/Fab/Kerbside/Content/Python/kerbside_install.py`). Listing it: [`FAB-LISTING.md`](FAB-LISTING.md).
- **Water** (`water_outlines.mjs` -> `water.json`, `water_setup.py`, `KerbsideWater.h`): the bay as a
  Water plugin ocean with Gerstner chop, ponds as lakes, the water bodies' own underwater view, and
  swimming (`UKerbsideMovement`: Unreal's swimming wherever the body is waist-deep in Kerbside
  water; look down to dive). `export_tiles.mjs --water-only <export>` adds `water.json` to an export.
- `engine_paths.py` finds the engine (Epic launcher, then the HP drive), Xcode and the project, so
  `build_macos.py` and `launch_macos.py` need no paths. Testing on Laurence's MacBook:
  [`TEST-MAC.md`](TEST-MAC.md).

## The whole city, as the app has it (2026-12-21)

**Playing.** The app's keys: arrows walk and turn on a curve (Down turns you round), Shift
sprints, Space jumps, F switches to first person (third person is the default), Enter gets in and
out of the car beside you, `?` or `/` shows the controls. Esc frees the mouse; click in the
window to play again. The mouse wheel zooms the camera.

**What comes across.** The exporter draws the page's canvases for real (`@napi-rs/canvas`): each
material's picture travels in the tile, named by its pixels (`kx_<hash>`), and the import keeps one
copy in `/Game/KerbsideRuntime/Pictures`. `surfaces_setup.py` gives every surface that is not
ground the page's colour -- vertex colour x picture x the material's tint (houses, fences, signs,
furniture); `ground_setup.py` does the same for the ground and cuts the sidewalk's squares as
the page's shader does (the exporter writes each walk point's place in the squares into its
uvs). Every door, stoop and stair is drawn before the houses are cut (module 24
`kerbsideDoors`). The page's people, traffic and economy come from the live sidecar
(`server/live`, docs/146), which the game starts by itself.

**Importing a big export.** One Unreal process holding every tile filled a 16 GB Mac's swap at
10-19 tiles. `import_world.py` imports an export a few tiles a process, then finishes the map:

    python3 tools/unreal/import_world.py --manifest <export>/manifest.json --revision r<new> \
        --project <Kerbside.uproject> --engine <UE_5.8> --xcode <Xcode.app> [--batch 6] [--resume]

It stops cleanly when the disk runs low (`--min-free-gb`), and `--resume` carries on.

**Checking by eye with no one at the window.** `-KerbsideShots=<dir>` takes six pictures round
the walker once the world is in (`-KerbsideShotsAfter=<s>`, `-KerbsideShotsQuit` ends the game);
with `-RenderOffscreen` no window opens.

## Stays up to date (2026-12-21)

The web app is the live site; the Unreal world is imported into the project. On the Mac that plays
it, a launchd agent keeps it in step with `main`, so nothing is downloaded or run by hand:

    python3 tools/unreal/install_auto_update.py --dry-run          # see what it writes
    python3 tools/unreal/install_auto_update.py                    # write it
    launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.kerbside.unreal-auto-update.plist

- **`auto_update.py`**, one pass, at login and every 30 minutes, at background priority. It keeps
  its own clean checkout of main (`~/Projects/Applications/kerbside-unreal-live`, a git worktree),
  fetches, fast-forwards, and decides by the paths that changed: plugin C++ → `install_runtime.py`
  and `build_macos.py`; the page, what it reads from `docs/`, or the exporter → a fresh export and an
  import as a new revision (`City_main_<sha>`); the importer alone → an import of the export already
  made; anything else → nothing. It waits while the game or the editor is open, runs one pass at a
  time, refuses to start an export or import with under 8 GB free on the internal disk, and stops
  one if free space drops under 1.5 GB. The last good map stays the default until a new one has
  imported; then only maps it made are removed, never the newest two (maps imported by hand stay).
  `--dry-run` prints the plan; `--status` one line; `--world-hours 1-7` rebuilds only overnight.
- **`export_world.py`** runs `export_tiles.mjs` a batch of tiles at a time (`--batch 12`; `--area
  marina`, `full`, or `--tiles`), resumes a stopped export from its last batch, merges the batches
  (`merge_exports.py`) and adds the water (`--water-only`). `--plan` lists the batches.
- **Kerbside Unreal.app** (in `~/Applications`) says which world you have and whether an update is
  under way, pauses one so the game comes first (the last good world opens), and starts the game
  with `launch_macos.py`. Status: `~/Library/Application Support/Kerbside Unreal/status.json`; logs:
  `~/Library/Logs/Kerbside Unreal/`.

## Legacy UE 5.4 setup (not the current deployment path)

- `Kerbside/Kerbside.uproject` — UE 5.4 project: EOS (Online Subsystem EOS, EOS Shared,
  Online Services EOS), Interchange glTF import, World Partition HLOD, Enhanced Input, Python
  editor scripting.
- `Kerbside/Config/DefaultEngine.ini.template` — rendered to `DefaultEngine.ini` by
  `tools/unreal/write_config.py` from `.env.local`; the rendered file is git-ignored because it
  carries the EOS client secret.
- `Kerbside/Content/Kerbside/import_tiles.py` — runs inside the editor: imports every tile
  from `build/unreal/manifest.json`, enables Nanite, assigns materials by surface name, places
  the tiles in the `Corridor` level.

## Once, on this machine (needs the Epic account)

1. Install the Epic Games Launcher and Unreal Engine 5.4 (macOS: launcher → Unreal Engine →
   Library → 5.4.x). Xcode is required for the C++ module; the launcher will say so.
2. In the EOS Developer Portal, product **Kerbside** → Product Settings → Clients → *Add New
   Client*: name `KerbsideGame`, client policy **Peer2Peer** (a game client that may host and
   join). Copy the Client ID and Client Secret into `.env.local` as `EOS_CLIENT_ID` and
   `EOS_CLIENT_SECRET` (the product, sandbox and deployment ids are already there).
3. Render the engine config (never commit the result):

   ```bash
   set -a; source .env.local; set +a; .venv/bin/python tools/unreal/write_config.py
   ```

4. The tiles: either export them here (legacy estimates no longer apply; the current full-app
   scene build took about 18 minutes even when selecting one cell on this machine) --

   ```bash
   node --max-old-space-size=14000 tools/unreal/export_tiles.mjs
   ```

   -- or do nothing: `import_tiles.py` downloads the published archive (160 MB, checksummed)
   from the repository's `unreal-tiles-v1` release when `build/unreal/` is empty, so an Unreal
   machine needs only this repository checked out.

5. Open `unreal/Kerbside/Kerbside.uproject` (it compiles the module the first time), then
   Tools → Execute Python Script → `Content/Kerbside/import_tiles.py`. Materials named in the
   script that do not exist yet leave the tile on its vertex colours; make them under
   `Content/Kerbside/Materials` and re-run.

## Frame

Tiles are in the page's local frame: metres east and north of the corridor's middle
(`manifest.json` → `frame.mid_lon`, `frame.mid_lat`), heights in NAVD88 metres from the lidar
terrain. glTF is y-up metres; Interchange turns that into Unreal's z-up centimetres. A tile's
south-west corner is at `(x0, -z0)` metres.

## Licences carried across

The tiles derive from OpenStreetMap (ODbL), the City's open records, USGS 3DEP lidar and the
project's own measurements; the same reference-only discipline applies inside Unreal as in the
repository, and the project stays non-commercial.
