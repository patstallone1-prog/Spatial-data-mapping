# The download version (itch)

The game as its own Mac app, for people without Unreal: `tools/unreal/package_app.py --config Shipping`.

- **Memory.** The packer loads sixteen packages before it saves one, and a square of the city brings about 1,500 models: 24 GB in
  December, past 13 GB on 30 December with a memory limit. `-KerbsideCalmCook` (KerbsideCalmCook.cpp, in the editor only) makes it one
  at a time, and `MemoryMaxUsedPhysical` with both `MemoryMinFree` at 0 makes it clear up at 8 GB.
- **Loaded by name only**, so named to the packer: the vehicles (`Live`), `Weather`, `Foliage`, the mannequin's moves, the player (docs/219-player.md).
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
- **Room.** 66,162 packages are 47 GB as Unreal sees them, 18 GB shrunk as they come (three workers, a minute behind the packer);
  under 4.5 GB free the packer is paused (`kill -STOP`), not ended, till there are 7 again. 80 minutes, 5 to 8 GB of memory.
- **The app is 13.7 GB of city in one file.** Staging writes it and then copies it into the app (`rsync` in Xcode's last step):
  twice the room. Where there is not enough, move the files into `Contents/UE` by hand and sign with `codesign --force --sign -`.

## What only the packed app showed

- **A window nobody sees.** The Mac keeps every picture handed to a window on another desktop: 3 a second, 10 MB each second, 10 GB in
  eight minutes. While no window is visible the engine is given one and the same picture again and again, never shown (KerbsideMetal.cpp
  `NextDrawable`). Three other ways failed: none handed out (the engine draws on into the one before: "InvalidResource", 2 of 8 starts),
  the city's drawing turned off (`bDisableWorldRendering`, a crash), new ones not shown (FramePacing keeps each, twenty a second).
  Try it with the screen unlocked and the window on another desktop: behind the lock screen it did not show.
- **The compiler writes home paths into the program** (`__FILE__`). The names are replaced in it, letter for letter, before signing.
- **A first game began at 3 in the morning.** The packed game's clock begins at mid-morning for a new save (`packed.mjs beganAt`),
  and Unreal's sky, which has a clock of its own, is told by how much (`shift_s`).
- Tried as on a stranger's Mac: `sandbox-exec` with our folders, Homebrew and the engine forbidden, and an empty home.
- Clicks sent to the app in the background land where the real pointer is (Unreal asks `[NSEvent mouseLocation]`): no way to test pages.

## Packed on one Mac with the program of another

`package_app.py --cook-only` packs the city alone, with the built models as plain files (`--cache`) and without Zen, whose service is one
for all the Unreals of a Mac. `--cooked --built` puts the app together with a program that was compiled elsewhere: nothing is compiled.
The program comes from the Mac with the older macOS and Xcode, so that the oldest macOS it runs on stays the same (`otool -l`, `minos`);
before it is signed both Macs' names are taken out of it, and every packed file is searched for them.
