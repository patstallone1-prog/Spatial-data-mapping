"""The faces of models that stand in an Unreal project, read from their files without Unreal, and whether they are those of an export.

    KERBSIDE_OODLE=<Engine>/Source/Runtime/OodleDataCompression/Sdks/2.9.16/lib/Mac/liboo2coremac64.2.9.16.dylib \\
    python tools/unreal/map_pieces.py <rooms/tile_x_z.glb> <Content/.../tile_x_z_rooms_<patch>/tile_x_z/StaticMeshes> [surface]

For what is ADDED to rooms or walls that are in the map already (railings, lowered ceilings, windows): it is made from an export, and
the map may have an older one in that square (31 December 2026: ten squares did; the floors stood up to 1.7 m elsewhere). Names and
counts do not show it. Only reads. A model's own mesh is kept in its .uasset as a packed mesh description (UE 5.8).
"""

from __future__ import annotations

import ctypes
import os
import re
import struct
import sys
from pathlib import Path

import numpy as np

MAGIC = bytes.fromhex("b7756362")


def unpacked(data: bytes) -> list[bytes]:
    """The packed blocks in a .uasset (FCompressedBuffer: a head of 64 bytes, big-endian)."""
    out = []
    for m in re.finditer(MAGIC, data):
        i = m.start()
        method, _, _, power = data[i + 8 : i + 12]
        count, = struct.unpack(">I", data[i + 12 : i + 16])
        size, = struct.unpack(">Q", data[i + 16 : i + 24])
        # (The four letters turn up inside other data too: one of 9,000 models, 1 January 2027. No such head, no block.)
        if method not in (0, 3) or not (0 < size < 1 << 32) or (method and not (10 <= power <= 30 and count == -(-size >> power) and i + 64 + 4 * count <= len(data))):
            continue
        if method == 0:
            out.append(data[i + 64 : i + 64 + size])
            continue
        sizes, at, got = struct.unpack(f">{count}I", data[i + 64 : i + 64 + 4 * count]), i + 64 + 4 * count, bytearray()
        for n in sizes:
            want, block = min(1 << power, size - len(got)), data[at : at + n]
            at += n
            got += block if n == want else _oodle(block, want)
        out.append(bytes(got))
    return out


def _oodle(block: bytes, want: int) -> bytes:
    call = ctypes.CDLL(os.environ["KERBSIDE_OODLE"]).OodleLZ_Decompress
    call.restype, P, N, K = ctypes.c_int64, ctypes.c_void_p, ctypes.c_int64, ctypes.c_int
    call.argtypes = [ctypes.c_char_p, N, P, N, K, K, K, P, N, P, P, P, N, K]
    room = ctypes.create_string_buffer(want)
    if call(block, len(block), room, want, 1, 0, 0, None, 0, None, None, None, 0, 3) != want:
        raise ValueError("a block does not unpack")
    return room.raw


def _values(mesh: bytes, name: bytes, start: int, kind: str, wide: int) -> np.ndarray:
    i = mesh.index(name, start)
    i += struct.unpack("<I", mesh[i - 4 : i])[0]
    _, width, n, channels, _, size, total = struct.unpack("<7I", mesh[i : i + 28])
    if (width * size, channels, total) != (4 * wide, 1, n * width):
        raise ValueError(f"{name.decode()} is laid out in another way")
    return np.frombuffer(mesh, kind, n * wide, i + 28).reshape(-1, wide)


def faces(data: bytes) -> np.ndarray:
    """A model's triangles in the page's metres (x, height, z)."""
    out = [np.zeros((0, 3, 3))]
    for mesh in unpacked(data):
        if b"VertexInstances" not in mesh:
            continue
        place = _values(mesh, b"Position", 0, "<f4", 3).astype(float)
        corner = _values(mesh, b"VertexIndex", mesh.index(b"VertexInstances"), "<i4", 1)[:, 0]
        tris = _values(mesh, b"VertexInstanceIndex", mesh.rindex(b"VertexInstanceIndex"), "<i4", 3)
        out.append(place[corner][tris][:, :, [0, 2, 1]] / 100)
    return np.concatenate(out)


def unlike(a: np.ndarray, b: np.ndarray, near: float = 0.03) -> int:
    """How many faces of ``a`` have none in ``b`` at the same place."""
    def of(t):
        return np.concatenate([t.mean(1), t.min(1), t.max(1)], 1)
    there: dict[tuple, list] = {}
    for row in of(b):
        there.setdefault(tuple(np.floor(row[:3] / (2 * near)).astype(int)), []).append(row)
    lost = 0
    for row in of(a):
        x, y, z = np.floor(row[:3] / (2 * near)).astype(int)
        lost += not any(np.linalg.norm(row - q) < near for i in (-1, 0, 1) for j in (-1, 0, 1) for k in (-1, 0, 1) for q in there.get((x + i, y + j, z + k), ()))
    return lost


if __name__ == "__main__":
    import check_rooms
    surface = sys.argv[3] if len(sys.argv) > 3 else "room_structure"
    source = check_rooms.triangles(Path(sys.argv[1]), surface)
    there = np.concatenate([faces(p.read_bytes()) for p in sorted(Path(sys.argv[2]).glob(f"{surface}*.uasset"))])
    only = unlike(there, source), unlike(source, there)
    print(f"in the map {len(there)}, in the export {len(source)}, only in the map {only[0]}, only in the export {only[1]}")
    sys.exit(bool(sum(only)))
