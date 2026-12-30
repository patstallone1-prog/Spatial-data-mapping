#pragma once

#include "CoreMinimal.h"

/**
 * The Mac's graphics memory in smaller blocks (docs/195-memory-trim.md).
 *
 * The engine takes graphics memory from the Mac in blocks of 512 MB, one row of them for every kind of memory, and gives a block
 * back only when the last thing in it is gone. The Mac counts a whole block as the game's from the first thing drawn out of it.
 * So one picture left behind keeps 512 MB: 3.5 of 7 GB stood empty that way. The size is fixed in the engine, which is an
 * installed one. Here the request itself is made smaller on its way to Metal: 128 MB, the engine's own size on an iPhone.
 * A thing larger than that gets a block of its own size.
 *
 * ``-KerbsideBlocks=<MB>``: another size; 0 leaves the engine's.
 */
namespace KerbsideMetal
{
    /** The size of block asked for instead of 512 MB; 0 where the engine's own stands (another platform, or turned off). */
    KERBSIDEMETAL_API int32 BlockMB();
    /** How large a block to ask for: ``Asked`` and ``Needed`` in bytes (Needed 0: not known, then as asked). Pure. */
    KERBSIDEMETAL_API uint64 BlockFor(uint64 Asked, uint64 Needed, int32 WantedMB);
    /** Blocks made smaller so far, and all the graphics memory Metal holds for the game (MB). */
    KERBSIDEMETAL_API int32 BlocksMade();
    KERBSIDEMETAL_API float HeldMB();
    /** The spare pages of the Mac's own malloc (Metal, sound, the system's libraries: the engine has its own) given back.
     *  Bytes given back, by the Mac's word. Any thread; may take many ms, so not the game's. */
    KERBSIDEMETAL_API uint64 GiveBackSpare();
    /** The packed game's window is out of sight (another desktop, covered, put away). The Mac keeps every picture shown to a
     *  window nobody sees: three a second, 10 MB each second, for as long as the player is elsewhere (30 Dec: 10 GB in eight
     *  minutes). So while it is so no picture is handed out, and the engine leaves the frame as when none is free. */
    KERBSIDEMETAL_API bool Unseen();
}
