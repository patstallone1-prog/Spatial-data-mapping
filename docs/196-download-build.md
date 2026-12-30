# The download version (itch)

The game as its own Mac app, for people without Unreal: `tools/unreal/package_app.py --config Shipping`.

- **Memory.** The packer loads sixteen packages before it saves one, and a square of the city brings about 1,500 models: 24 GB in
  December, past 13 GB on 30 December with a memory limit. `-KerbsideCalmCook` (KerbsideCalmCook.cpp, in the editor only) makes it one
  at a time, and `MemoryMaxUsedPhysical` with both `MemoryMinFree` at 0 makes it clear up at 8 GB.
- **Loaded by name only**, so named to the packer: the vehicles (`Live`), `Weather`, `Foliage`, the mannequin's moves, Ada.
- **The rules' helper** (server/live) goes along inside the app, with a Node of its own: `tools/unreal/bundle_helper.mjs`.
- **Unused memory given back**: docs/195-memory-trim.md.

## What the first whole runs taught (30 December 2026)

- **A stopped run cannot be gone on with.** Unreal writes what the next run needs (`CookedIniVersion.txt`, the asset registry) only
  at the end; begun again, it deletes everything packed so far. So it is one run, let be unless the Mac is in danger.
- **22,938 models at once.** A square whose models are not ready is put at the back and the next begun. `Editor.Async*Compilation=0`
  makes them ready where they are read: 8 GB instead of 14 after seven minutes.
- **Memory that never came back.** For one moment 19,753 packages were loaded; after clearing up there were 6,500, and Unreal's own
  memory manager (mimalloc) still held 13 GB. `-ansimalloc` uses the Mac's own.
- What is packed shrinks to about a third with macOS's file compression (`ditto --hfsCompression`), and Unreal reads it as before.
