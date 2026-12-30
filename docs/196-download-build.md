# The download version (itch)

The game as its own Mac app, for people without Unreal: `tools/unreal/package_app.py --config Shipping`.

- **Memory.** The packer loads sixteen packages before it saves one, and a square of the city brings about 1,500 models: 24 GB in
  December, past 13 GB on 30 December with a memory limit. `-KerbsideCalmCook` (KerbsideCalmCook.cpp, in the editor only) makes it one
  at a time, and `MemoryMaxUsedPhysical` with both `MemoryMinFree` at 0 makes it clear up at 8 GB.
- **Loaded by name only**, so named to the packer: the vehicles (`Live`), `Weather`, `Foliage`, the mannequin's moves, Ada.
- **The rules' helper** (server/live) goes along inside the app, with a Node of its own: `tools/unreal/bundle_helper.mjs`.
- **Unused memory given back**: docs/195-memory-trim.md.
