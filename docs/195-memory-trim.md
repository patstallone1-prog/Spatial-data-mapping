# Unused memory given back to the Mac (Unreal, 30 December 2026)

Two parts: graphics memory is taken in smaller blocks, and spare memory is given back at quiet moments. **Neither has been measured in the city yet**; how to is below.

## Graphics memory in blocks of 128 MB (`KerbsideMetal`)

The engine takes graphics memory from the Mac in blocks of 512 MB, a row of blocks for every kind of memory (`MetalBuffer.cpp`, `FindOrAllocateBlock`). In the last memory report 3.5 GB of what it held stood empty.

**A correction:** docs and notes of 27 and 29 December say an empty block is never given back. It is (`FreeBlock`), but only when the last thing in it has gone. One small picture left behind keeps all 512 MB.

Tried on this M4 with a small program, no Unreal: a new block costs nothing; after 4 MB of a 256 MB block were drawn with, the Mac counted all 256; 200 MB used and freed in it gave nothing back; with the block itself gone, all of it came back.

The size is fixed in the engine and there is no setting for it. The engine is an installed one, so the request is changed on its way to Metal: where exactly 512 MB are asked for, 128 are asked for instead, which is the engine's own size on an iPhone. The device's `newHeapWithDescriptor:` and its three questions for a thing's size are replaced through the Objective-C runtime, before the graphics start.

- A thing larger than 128 MB gets a block of its own size.
- Were a block too small after all, the engine asks again at once, and that request is let through as it is.
- If a Mac's graphics driver lacks one of the four functions, nothing is changed.
- `-KerbsideBlocks=<MB>` takes another size, `-KerbsideBlocks=0` the engine's.

What it gives depends on how the leftovers lie. A made-up city in a small model gave back 0.1 to 0.5 GB of 1 GB empty; the real one has more standing empty and more kinds of memory, each with a last block hardly filled. More blocks also mean a little more for the drawing thread to name for each pass; to be watched in the frame times.

## The trim (`FKerbsideTrim`)

When: squares have gone since the last one, or the phone is taken out, and for three seconds nothing was read, no square came or went and the player moved no faster than a walk; at most every 45 s. Or once when another program comes to the front, with the same calm.

| Step | Where | When |
|---|---|---|
| Everything unused cleared at once | the engine, next frame | once after another program came to the front: it holds the picture |
| The allocator's spare pages (`FMemory::Trim`) | game thread, a frame of its own | each time |
| The Mac's own malloc: Metal, sound, system libraries (`malloc_zone_pressure_relief`) | beside the game | each time |

Until the afternoon of 30 December it cleared each time squares had gone while another program was in front. A photo run plays on behind other windows, and
there every square left had to be read again on the way back: 644 files waiting at one stop where 37 had been. Runs before that had `-KerbsideNoTrim`.

Each step is timed. One that takes over 5 ms on the game thread is after that done only while another program is in front.

A packed Mac game has the engine's Binned3 allocator (the editor has mimalloc). The engine trims it itself after each clear-up, so little is expected from the second step.

Left out, because there is next to nothing in them: render targets (985.5 of 985.9 MB in use), the texture pool (59 MB wanted), the drawing thread's spare lists (8 MB).

## Measuring it in the packed game

`-KerbsideMemory` writes `Saved/Logs/KerbsideMemory.csv`, in Shipping too: a line every half minute (in a car every five seconds, each with its frames, those over 100 ms, the longest and the top speed) and one for each trim, with the footprint before and after (`phys_footprint`), what Metal holds, how many blocks were made and how long each step took. The same route twice, once with `-KerbsideBlocks=0 -KerbsideNoTrim`, gives the difference.
