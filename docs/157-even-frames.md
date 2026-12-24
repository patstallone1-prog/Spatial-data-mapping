# 157. Even frames: what each frame does, and what a stopped one was doing

## The page

`docs/frame-work.mjs` watches the frame loop (`animate`, module 27).

* **What stopped it.** Every job in a frame is timed under its own name: the sky, the shadows, the
  walker, people and cars, a district being sent to the graphics, the picture itself. When a frame
  comes more than 100 ms late, what each job took is kept with it. If none of them did it, the
  browser's own account of what ran is kept instead. In the console: `kerbsideStops()`.
* **Turns.** Jobs done now and then (the photographs to fetch, the hills round the Bay, the words on
  the map) used to go by the frame's number, so every sixtieth frame had all of them at once. Now one
  has its turn a frame, and waits if the frame has already used its time, a while at most.
* **Only for frames that are drawn.** The sky and the shadows were worked out for every frame the
  screen offered, also those held back by the frame-rate cap or while nothing moved.

What the camera cannot see behind buildings is left out as well: docs/158.

What was taken out of the frames (a walk through the Marina, 2026-12-22):

* **Finding a way by car** was the longest thing in them. The search keeps its notes in flat lists,
  a street's turn cost is worked out once, a way once found is kept between the city's scans, and a
  long search stops at the frame's allowance and carries on in the next one (`Streets.within`).
* **A parking space** is looked for along the kerbs nearest first, and **a home's nearest shops** are
  found once a home, not once a person.
* **The city's clock** asked the browser for the local time for every bus and walker. It asks once a
  quarter of an hour now (`cityTime`).
* **Nothing drawn waits for its shader** (`docs/first-draw.mjs`). A thing whose shader is not ready is
  left out of the picture and drawn a few frames later; before, the frame stood still for it, 0.1 to
  0.4 s each time. `?wait=1` waits, as before; `kerbsideFirstDraw.stats` counts them.
* **The light's stand-in** waits a frame after one that was late.

## Unreal

* **While you play**, `KerbsideFramePace` writes down every frame longer than 80 ms: how long the
  game, the picture's setting up, the graphics' calls and the drawing each took, whether memory was
  being cleared, tiles put in or taken out, or shaders made. A line in the log, a bookmark in a
  trace, and `KerbsideStops` in the console for the sum.
* **To know exactly what**, function by function:

  ```
  python3 tools/unreal/freezes.py walk --out <folder>
  python3 tools/unreal/freezes.py read <trace.utrace> --out <folder>
  ```

  The first takes a walk through the city by itself (`freeze_walk.txt`: standing still, along
  streets, over tile edges, turning back, a jump) with an Unreal Insights trace on. (Until 2026-12-23
  it stood still at every stop: the keys say 0 each frame, and that was taken for the walk's.) Both then have
  Insights read the trace and say, for each stopped frame, which thread held it and the functions it
  spent the time in. Unreal is not to be run beside another heavy job on a 16 GB Mac.
* **What a frame may spend** on tiles being read, put in and taken out, and on clearing memory, is
  set in `tools/unreal/install_runtime.py` (`ENGINE_CONFIG`): what does not fit waits for the next.
* **Ahead of you**: `KerbsideLookAhead` has the tiles where you are going, those further down the way
  you look, and the last places you stood, read in the background before they are needed. Only held
  ready, never waited for. Short of memory, only the way ahead is kept. Short means little free, or
  the city itself having over 70% of the machine's (`MostOfMemory`): a Mac keeps some 1.5 GB free by
  writing the rest to the disk, so at 21 GB on a 16 GB machine there still seemed to be room, and the
  longest stops (up to 32 s) were the disk.
* **Two prepared levels, none between.** Everything within 200 m of the player is there in full, in
  squares of 125 m (`tools/unreal/cells.mjs`). Past that there is one stand-in that is always in
  memory: a small merged shell for each square's buildings in their own mean colours, its windows dark by
  day and some of them lit by night, one trimmed mesh of its ground, and the far trees. Stand-ins are made once, after an import, by `tools/unreal/build_hlods.py`,
  and only ever loaded. Until that has been run there is nothing drawn past the loaded squares.
* **What the levels were before 2026-12-23.** There were meant to be three, and there were none. A
  World Partition map drops a stand-in layer that its own settings do not name, and no one had told it
  of the city's. It used the new map's default one, for everything: 90 stand-ins that were each a full
  copy of a square, rooms and chairs too. The build ground to a halt on the seventh.
  `KerbsideStreaming.cpp` now writes the map's settings itself, and `DescribeCity` reads them back.
* **Our own maker of the shells** (`UKerbsideFarBuilder`, `KerbsideFar.cpp`). Unreal's own, Mesh
  Approximate, is built for Windows only: on a Mac it stops the build with a null pointer. Ours
  merges a square's walls, roofs, shop fronts and panes into one Nanite mesh with one material
  (`M_KerbsideFar`), leaves out window frames and anything finer than 20 cm, and gives each surface
  the mean of its picture. The ground's (`UKerbsideFarGroundBuilder`) keeps its own materials, so a
  road does not change colour where the near squares end. Neither has collision or a distance field.
* **No pathfinding of Unreal's own.** The live city says where everybody goes. Unreal's navigation
  system kept a copy of every wall (484 MB) for paths nobody asked for, so the map has none.
