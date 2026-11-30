"""Ask Kimodo for every variation in kimodo_moves.MOVES, checking each take and asking again where
it is wrong. Raw motions (Kimodo NPZ, standard T-pose, 30 fps) land in ``--out`` as
``<Move>~<k>.npz`` with a ``.json`` beside each (prompt, seed, tries, checks).

    python tools/avatars/kimodo_batch.py --out <dir> [--workers 2] [--only Move ...]

Each worker holds one session on the public Space (five are admitted at a time, five minutes
each): the session is used for a run of variations and reopened when it lapses. Two workers is
polite; the Space's queue does the rest.

A take is checked before it is kept (``check``): the hand the move needs did the work (Kimodo
sometimes mirrors it), a move on the spot stayed within half a metre of it and did not turn more
than 35 degrees, and a travelling move went forward. A failed take is asked again with a new seed,
up to four times; the last is kept with its failure noted.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import random
import sys
import time
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from kimodo_moves import FPS, MOVES
from kimodo_space import GenFailed, generate, open_session

SOMA = json.loads((Path(__file__).resolve().parent / "soma77_tpose.json").read_text())
J = {n: i for i, n in enumerate(SOMA["names"])}
MIN_S, MAX_TOTAL_S = 2.0, 10.0
TRIES = 4


def segments_for(spec: dict, prompt: str) -> list[tuple[str, int]]:
    """The timeline for one variation: a one-off padded so the action has room either side; a loop
    as ``segments`` small loops of the same prompt, stitched by Kimodo's transitions."""
    if spec["kind"] == "once":
        s = min(MAX_TOTAL_S, max(MIN_S, spec["dur"] * 1.25 + 0.8))
        return [(prompt, int(round(s * FPS)))]
    n = spec.get("segments", 2)
    each = max(MIN_S, min(MAX_TOTAL_S / n, spec["dur"] * 1.5 + 0.5))
    return [(prompt, int(round(each * FPS)))] * n


def heading(pj: np.ndarray) -> np.ndarray:
    """Facing (unit, ground plane x/z) per frame, from the hips' left-right line."""
    lr = pj[:, J["LeftLeg"]] - pj[:, J["RightLeg"]]
    f = np.stack([-lr[:, 2], lr[:, 0]], -1)    # (x, z): the left (+x at rest) turned a quarter to the front (+z)
    return f / np.maximum(np.linalg.norm(f, axis=-1, keepdims=True), 1e-6)


def check(spec: dict, data) -> list[str]:
    pj = data["posed_joints"]
    hips = pj[:, J["Hips"]]
    f0 = heading(pj)[0]
    problems = []
    h = heading(pj)
    yaw = np.degrees(np.arctan2(f0[0] * h[:, 1] - f0[1] * h[:, 0], (h * f0).sum(-1)))
    travel = hips[-1, [0, 2]] - hips[0, [0, 2]]
    if not spec.get("travel"):
        if np.linalg.norm(hips[:, [0, 2]] - hips[0, [0, 2]], axis=-1).max() > 0.5:
            problems.append("wandered")
        # (A one-off may square up -- a boxer's stance turns the body side-on -- but comes back.)
        turned = abs(yaw[-1]) > 35 or np.abs(yaw).max() > (75 if spec["kind"] == "once" else 35)
        if turned and spec.get("name", "") not in ("TurnLeft", "TurnRight"):
            problems.append("turned")
    elif spec["kind"] == "loop" and np.dot(travel, f0) < 0.3:
        problems.append("did not go forward")
    want = spec.get("hand")
    if want:
        reach = {}
        for side in ("Left", "Right"):
            h = pj[:, J[f"{side}Hand"]] - hips
            reach[side.lower()] = float(((h[:, [0, 2]] * heading(pj)).sum(-1)).max())
        other = "left" if want == "right" else "right"
        if reach[other] > reach[want] + 0.05:
            problems.append(f"used the {other} hand")
    return problems


async def worker(wid: int, queue: asyncio.Queue, out: Path, log):
    s = None
    used = 0
    while True:
        try:
            name, k, prompt = queue.get_nowait()
        except asyncio.QueueEmpty:
            break
        spec = dict(MOVES[name], name=name)
        target = out / f"{name}~{k}.npz"
        best = None
        for attempt in range(TRIES):
            seed = random.randint(1, 2**31 - 1)
            for again in range(3):
                try:
                    if s is None or used >= 22:
                        if s is not None:
                            await s.ws.close()
                        s = await open_session(log=lambda *a: None)
                        used = 0
                        try:   # (the first Generate of a session fails on the Space: warm it)
                            await generate(s, [("A person stands still.", 60)], 1, str(out / f".warm{wid}.npz"))
                        except GenFailed:
                            pass
                    t, nbytes = await generate(s, segments_for(spec, prompt), seed, str(target))
                    used += 1
                    break
                except Exception as e:   # (a lapsed session, the queue, a dropped socket: open anew)
                    log(f"[w{wid}] {name}~{k}: {type(e).__name__}: {e}; reopening")
                    try:
                        if s is not None:
                            await s.ws.close()
                    except Exception:
                        pass
                    s = None
                    await asyncio.sleep(5 + 10 * again)
            else:
                log(f"[w{wid}] {name}~{k}: gave up")
                break
            data = np.load(target)
            problems = check(spec, data)
            meta = {"move": name, "k": k, "prompt": prompt, "seed": seed, "segments": segments_for(spec, prompt),
                    "try": attempt + 1, "problems": problems, "frames": int(data["posed_joints"].shape[0]), "gen_s": round(t, 1)}
            if not problems:
                best = meta
                break
            best = meta
            log(f"[w{wid}] {name}~{k} try {attempt + 1}: {problems}")
        if best:
            (out / f"{name}~{k}.json").write_text(json.dumps(best, indent=1))
            log(f"[w{wid}] {name}~{k} ok={not best['problems']} frames={best['frames']} ({best['gen_s']} s)")
    if s is not None:
        await s.ws.close()


async def main_async(a):
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    todo = [(n, k, p) for n, s in MOVES.items() for k, p in enumerate(s["prompts"], 1)
            if (not a.only or n in a.only or f"{n}~{k}" in a.only) and (a.redo or not (out / f"{n}~{k}.json").exists())]
    print(f"{len(todo)} variations to make", flush=True)
    q: asyncio.Queue = asyncio.Queue()
    for item in todo:
        q.put_nowait(item)
    t0 = time.time()

    def log(msg):
        print(f"{time.time() - t0:7.0f}s {msg}", flush=True)
    await asyncio.gather(*(worker(i, q, out, log) for i in range(a.workers)))
    log("done")


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--out", required=True)
    p.add_argument("--workers", type=int, default=2)
    p.add_argument("--only", nargs="*", help="moves, or single takes (Move~k)")
    p.add_argument("--redo", action="store_true")
    asyncio.run(main_async(p.parse_args()))


if __name__ == "__main__":
    main()
