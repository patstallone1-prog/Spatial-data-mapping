"""A small client for NVIDIA's public Kimodo demo (the Hugging Face Space nvidia-kimodo.hf.space,
Kimodo-SOMA-RP-v1 on its own GPU), so the game's moves can be generated without a GPU here.

The demo is a viser app: one websocket carrying msgpack messages. This drives it the way its own
web page does -- the camera announced, the timeline's prompts written and sized, the seed set,
Generate pressed (the button is disabled while it runs) -- then asks for the motion as NPZ (the
download arrives as a script carrying the file in base64) and keeps it. The Space admits five
people at a time for five minutes each: a session is opened per batch of moves and closed after.
Needs ``msgpack`` and ``websockets`` (not the project's dependencies: run it from a scratch venv).
"""
import asyncio
import collections
import json
import sys
import time

import msgpack
import websockets

URL = "wss://nvidia-kimodo.hf.space/"
PROTO = "viser-v1.0.16"


class Session:
    def __init__(self, log=print):
        self.ws = None
        self.gui = {}            # uuid -> message dict (latest)
        self.by_label = collections.defaultdict(list)
        self.timeline = None
        self.prompts = {}
        self.files = {}          # transfer uuid -> {meta, parts}
        self.done_files = []
        self.notifications = []
        self.log = log
        self.types = collections.Counter()

    async def connect(self):
        self.ws = await websockets.connect(
            URL, subprotocols=[PROTO], max_size=None, ping_interval=20, ping_timeout=60,
            user_agent_header="kimodo-batch-client/1",
        )
        self.reader = asyncio.create_task(self._read())
        await self.send({"type": "ViewerCameraMessage", "wxyz": [1.0, 0.0, 0.0, 0.0],
                         "position": [2.74, 1.88, 7.68], "fov": 0.785, "near": 0.01, "far": 1000.0,
                         "image_height": 720, "image_width": 1280, "look_at": [0.0, 0.0, 0.0],
                         "up_direction": [0.0, 1.0, 0.0]})

    async def _read(self):
        async for raw in self.ws:
            if isinstance(raw, str):
                continue
            data = msgpack.unpackb(raw, raw=False)
            msgs = data.get("messages", [data]) if isinstance(data, dict) else []
            for m in msgs:
                self._handle(m)

    def _handle(self, m):
        t = m.get("type", "?")
        self.types[t] += 1
        if t.startswith("Gui") and "uuid" in m and t not in ("GuiUpdateMessage", "GuiRemoveMessage"):
            self.gui[m["uuid"]] = m
            label = (m.get("props") or {}).get("label") or m.get("label")
            if label:
                self.by_label[label].append(m["uuid"])
        elif t == "GuiUpdateMessage":
            g = self.gui.get(m["uuid"])
            if g is not None:
                for k, v in m["updates"].items():
                    if k == "value":
                        g["value"] = v
                    else:
                        g.setdefault("props", {})[k] = v
        elif t == "GuiRemoveMessage":
            self.gui.pop(m.get("uuid"), None)
        elif t == "TimelineMessage":
            self.timeline = m
            self.prompts = {p["uuid"] if "uuid" in p else p.get("id"): p for p in m.get("prompts", [])}
        elif t == "FileTransferStartDownload":
            self.files[m["transfer_uuid"]] = {"meta": m, "parts": {}}
        elif t == "FileTransferPart":
            f = self.files.get(m["transfer_uuid"])
            if f is not None:
                f["parts"][m["part_index"]] = m["content"]
                if len(f["parts"]) == f["meta"]["part_count"]:
                    data = b"".join(f["parts"][i] for i in range(f["meta"]["part_count"]))
                    self.done_files.append((f["meta"]["filename"], data))
        elif t in ("NotificationMessage",):
            self.notifications.append(dict(m.get("props") or {}, mode=m.get("mode")))
        elif t == "RunJavascriptMessage":
            src = m.get("source", "")
            import base64 as _b64
            import re as _re
            fn = _re.search(r'const filename = "([^"]*)"', src)
            b64 = _re.search(r'const b64 = "([^"]*)"', src)
            if fn and b64:
                self.done_files.append((fn.group(1), _b64.b64decode(b64.group(1))))

    async def send(self, msg):
        await self.ws.send(msgpack.packb(msg, use_bin_type=True))

    def find(self, label, kind=None):
        for u in reversed(self.by_label.get(label, [])):
            g = self.gui.get(u)
            if g and (kind is None or g["type"] == kind):
                return g
        return None

    async def set_value(self, label, value, kind=None):
        g = self.find(label, kind)
        if g is None:
            raise KeyError(label)
        await self.send({"type": "GuiUpdateMessage", "uuid": g["uuid"], "updates": {"value": value}})

    async def click(self, label):
        g = self.find(label, "GuiButtonMessage")
        if g is None:
            raise KeyError(label)
        await self.send({"type": "GuiUpdateMessage", "uuid": g["uuid"], "updates": {"value": True}})


async def _probe(seconds=25):
    s = Session()
    await s.connect()
    await asyncio.sleep(seconds)
    print(json.dumps(dict(s.types), indent=0))
    for u, g in s.gui.items():
        props = g.get("props") or {}
        print(g["type"], "|", props.get("label"), "|", repr(g.get("value"))[:80], "|", {k: props[k] for k in ("options", "min", "max", "disabled", "visible") if k in props})
    if s.timeline:
        tl = dict(s.timeline)
        print("TIMELINE", {k: tl[k] for k in tl if k not in ("tracks",)})
    for n in s.notifications:
        print("NOTE", {k: n.get(k) for k in ("title", "body")})
    await s.ws.close()


if __name__ == "__main__":
    asyncio.run(_probe(float(sys.argv[1]) if len(sys.argv) > 1 else 25))


class GenFailed(RuntimeError):
    pass


async def wait_for(cond, timeout, step=0.1):
    t0 = time.time()
    while time.time() - t0 < timeout:
        if cond():
            return True
        await asyncio.sleep(step)
    return False


async def open_session(log=print):
    s = Session(log)
    await s.connect()
    ok = await wait_for(lambda: s.find("Generate", "GuiButtonMessage") is not None and s.timeline is not None
                        and s.find("Download", "GuiButtonMessage") is not None, 1200)     # (its queue gives five minutes each: in 2026-12 we
    # left after two, always just before our turn)
    if not ok:
        raise RuntimeError("no GUI (queued?)")
    # The download as BVH on the standard T-pose (the retarget's reference).
    await s.set_value("Format", "NPZ", "GuiDropdownMessage")
    for u in s.by_label.get("Standard T-pose", []) + s.by_label.get("BVH standard T-pose", []):
        await s.send({"type": "GuiUpdateMessage", "uuid": u, "updates": {"value": True}})
    return s


async def set_prompts(s, segments):
    """segments: [(text, frames), ...] laid end to end on the timeline."""
    ids = [p["uuid"] for p in sorted(s.timeline["prompts"], key=lambda p: p["start_frame"])]
    # Keep one prompt; delete the rest.
    for pid in ids[1:]:
        await s.send({"type": "TimelinePromptDeleteMessage", "prompt_id": pid})
    first = ids[0]
    text, frames = segments[0]
    await s.send({"type": "TimelinePromptUpdateMessage", "prompt_id": first, "new_text": text})
    await s.send({"type": "TimelinePromptResizeMessage", "prompt_id": first, "new_start_frame": 0, "new_end_frame": frames - 1})
    at = frames
    for text, frames in segments[1:]:
        await s.send({"type": "TimelinePromptAddMessage", "start_frame": at, "end_frame": at + frames - 1, "text": text, "color": None})
        at += frames
    await asyncio.sleep(0.6)


async def generate(s, segments, seed, out_path, timeout=240):
    await set_prompts(s, segments)
    await s.set_value("Seed", float(seed), "GuiNumberMessage")
    gen = s.find("Generate", "GuiButtonMessage")
    n_before = len(s.done_files)
    notes_before = len(s.notifications)
    t0 = time.time()
    await s.click("Generate")
    # Generation running: the button is disabled, then enabled again.
    await wait_for(lambda: (gen.get("props") or {}).get("disabled") is True, 15)
    ok = await wait_for(lambda: (gen.get("props") or {}).get("disabled") is False, timeout)
    if not ok:
        raise RuntimeError("generation timed out")
    t_gen = time.time() - t0
    failed = [n for n in s.notifications[notes_before:] if "failed" in (n.get("title") or "").lower()]
    if failed:
        raise GenFailed(failed[-1].get("body"))
    await s.click("Download")
    ok = await wait_for(lambda: len(s.done_files) > n_before, 60)
    if not ok:
        raise RuntimeError("download timed out; notes: %r" % [(n.get("title"), n.get("body")) for n in s.notifications[-3:]])
    name, data = s.done_files[-1]
    with open(out_path, "wb") as f:
        f.write(data)
    return t_gen, len(data)
