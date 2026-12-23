# When the HP P700 is back (Sunday 2026-12-20)

> **Status, 2026-12-23:** FINISHED WITH. The drive is back and the city has been compiled, imported and played since; unreal/README.md is current.

Laurence's MacBook can do all of this now, with the engine installed on it: [`TEST-MAC.md`](TEST-MAC.md).
The import now brings each tile's rooms and the water in itself (setup_world.py, 2026-12-19).

Everything since 2026-12-18 is checked only by source tests and a one-tile export on the Mac:
the engine lives on the HP drive (`/Volumes/HP P700/UE_5.8`), so nothing below has been compiled
or seen in Unreal. Work down the list in order; each step names what "done" looks like.

Project: `~/Documents/Unreal Projects/Kerbside/Kerbside.uproject`. Paths below are from the repo root.

## 1. Mount and rebuild

- [ ] Mount the drive; `ls "/Volumes/HP P700/UE_5.8"` shows the engine (an empty folder there means
      it is not mounted: the Mac's own disk is underneath).
- [ ] Install the runtime, base plugin only first:
      `python3 tools/unreal/install_runtime.py "<project>"` (adds `r.VirtualTextures`,
      `r.MegaLights.EnableForProject`).
- [ ] Build: `python3 tools/unreal/build_macos.py --project "<project>" --engine "/Volumes/HP P700/UE_5.8" --xcode /Applications/Xcode.app`.
      Done = the build passes with the new `ConfigureGroundLayer`, `ConfigureSurfaceNanite(…, bPreserveArea)`,
      `AKerbsideStreetLights` and `AKerbsideInstanceSet`. Likely fix-ups if the 5.8 API moved:
      `FMeshNaniteSettings::bPreserveArea`, `UDirectionalLightComponent::IsUsedAsAtmosphereSunLight`.
- [ ] Then the crowd plugin: `KERBSIDE_CROWD=1 python3 tools/unreal/install_runtime.py "<project>"` and rebuild.
      Done = `KerbsideCrowd` compiles (watch `UZoneGraphSettings::GetMutableLaneProfiles`,
      `UZoneShapeComponent::SetCommonLaneProfile`, `USmartObjectComponent::SetDefinition`).
      If it will not build, reinstall without `KERBSIDE_CROWD`: nothing else depends on it.
- [ ] Cesium: install Cesium for Unreal for 5.8 from Fab, then
      `KERBSIDE_CESIUM_PLUGIN=1 python3 tools/unreal/install_runtime.py "<project>"`. Put an ion token in
      `CESIUM_ION_TOKEN` (cesium.com/ion, free tier). Google 3D Tiles only after reading Google's
      Map Tiles terms (`KERBSIDE_CESIUM_BACKDROP=google`).

## 2. Fresh export and import

- [ ] Export the pilot region (on the Mac or the HP; ~15–18 min a tile and ~5 GB heap):
      `node --max-old-space-size=8000 tools/unreal/export_tiles.mjs --out build/unreal-pilot`.
- [ ] `node tools/unreal/audit_tiles.mjs build/unreal-pilot/manifest.json` passes.
- [ ] `node tools/unreal/compare_exports.mjs <previous manifest> build/unreal-pilot/manifest.json` passes
      (add `--allow-added` against an export from before 2026-12-18: those never waited for the
      street furniture, so poles, lamps and benches show as added surfaces).
- [ ] Import with a new revision: `KERBSIDE_WORLD_REVISION=r1220 KERBSIDE_TILE_MANIFEST=build/unreal-pilot/manifest.json`
      and run `tools/unreal/setup_world.py` in the editor. Read the import report's `ground_rvt`,
      `night_lighting`, `vegetation`, `interiors`, `crowd`, `cesium` and `streaming` sections:
      every count non-zero where the export had data, every `reason` understood.
- [ ] Build HLODs with the report's `streaming.hlod_build_command`.

## 3. Look at it (visual acceptance)

- [ ] **Paint**: lines, crosswalks and bike lanes sharp and stable at grazing angles with the camera
      moving; no shimmer where road meets sidewalk or patch. Tunnels: no ghost paint from the
      street above. Remaining audit pairs to look at: tunnel_floor~tunnel_road,
      building~terrain, building~storefront_backdrop.
- [ ] **Streaming**: walk and drive across tile edges; nothing pops in at near range; HLODs
      replace far tiles without holes.
- [ ] **Night**: set the sky to night. Lamps on at dusk, off at dawn; with MegaLights, each
      lamp's shadow visible; frame time recorded with and without (`r.MegaLights.EnableForProject 0`).
- [ ] **Windows**: by day, rooms dim behind the glass and shift with parallax; at night about half
      lit. Laid-out houses: furniture on the floor, not in the walls (check one per plan family).
- [ ] **Trees**: Nanite crowns stay full at distance; wind sway still moves them.
- [ ] **Cesium**: the backdrop meets the corridor edge without a step or overlap; nothing in the
      backdrop blocks the player; the cut covers the whole corridor.

## 4. Author in the editor (cannot be scripted)

- [ ] **Tree species**: in the Procedural Vegetation Editor, grow one asset per common kind the
      import report's `vegetation.kinds` lists (most trees first), saved as
      `/Game/KerbsideRuntime/Vegetation/SM_Tree_<kind>`, Nanite on. Re-import: those kinds swap in.
- [ ] **Crowd**: a Mass spawner on the ZoneGraph lanes with a crowd entity config (MakeHuman
      bodies from the bucket), and a StateTree that walks pedestrian lanes, waits at crossings and
      uses Smart Object spots (`SOD_Kerbside_sit`, `_shelter`, `_wait`). Check the lane profiles in
      Project Settings → ZoneGraph (KerbsideVehicle<N>, KerbsideOneWay<N>, KerbsidePedestrian,
      KerbsideCycle) and name tag bits 1/2/3 Pedestrian/Vehicle/Cycle.
- [ ] **PCG**: a graph that scatters what the plans do not place (clutter on shelves, plants on
      sills, litter) inside the laid-out rooms, with a seed per building so it never changes.
      Decide first whether it is worth it: the interior engine's plans already place the furniture.

## 5. Report back

- [ ] Native automation: `python3 tools/unreal/check_automation.py <automation-index.json>`.
- [ ] Note what passed and what did not in `docs/reports/` and in the memory note `unreal-ground-rvt`.

## Rooms in their own files (added 2026-12-19)

- [ ] The export now writes each tile's furnished rooms to `rooms/tile_<ix>_<iz>.glb` (manifest
      `tiles[].rooms`); house shells and windows stay in the tile. `setup_world.py` imports only
      `tiles[].file`: add the rooms files as a near-only streaming layer (World Partition cells
      with a short loading range, no collision but floors), then check a few houses and shops
      through their windows against the app's `world.html`.

