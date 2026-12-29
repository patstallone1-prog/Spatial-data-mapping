// The board, the rim and the net on a court (docs/180 section 8): which take is played, and what is heard without them.
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { test } from "node:test";

import { HARD, courtSounds, takeOf } from "../docs/city/hoops/sound.mjs";

const wait = () => new Promise((done) => setTimeout(done, 20));
//: A browser's sound, as much of it as a court asks for: keeps what was started.
function browser(files) {
  const started = [], asked = [], param = () => ({ value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {} }), node = (o = {}) => ({ connect() {}, ...o });
  globalThis.AudioContext = class {
    state = "running"; sampleRate = 100; currentTime = 0; destination = node();
    constructor() { browser.now = this; }
    createBuffer(_, n) { return { noise: true, getChannelData: () => new Float32Array(n) }; }
    createGain() { return node({ gain: param() }); }
    createBiquadFilter() { return node({ frequency: param(), Q: param() }); }
    createOscillator() { return node({ frequency: param(), start: () => started.push("tone"), stop() {} }); }
    createBufferSource() { return node({ playbackRate: param(), start() { started.push(this.buffer.noise ? "noise" : this.buffer.name); }, stop() {} }); }
    async decodeAudioData(d) { return { name: new TextDecoder().decode(d) }; }
  };
  globalThis.fetch = async (url) => { const name = String(url).split("/").pop(); asked.push(name); return { ok: files, status: files ? 200 : 404, arrayBuffer: async () => new TextEncoder().encode(name.replace(".ogg", "")).buffer }; };
  return { started, asked };
}

test("every take is there, and small", () => {
  let all = 0; for (const kind of Object.keys(HARD)) for (let n = 1; n <= 6; n += 1) { const at = new URL(`../docs/city/hoops/sounds/${kind}_${n}.ogg`, import.meta.url); assert.equal(readFileSync(at).subarray(0, 4).toString(), "OggS"); all += statSync(at).size; }
  assert.ok(all < 250_000, `${all} bytes`);
});

test("a take is never played twice running, and a hard hit has its own", () => {
  for (const kind of Object.keys(HARD)) for (const [speed, from] of [[1, 1], [undefined, 1], [HARD[kind], 4]]) { const seen = new Set(); let was = 0; for (let i = 0; i < 300; i += 1) { const n = takeOf(kind, speed, was); assert.ok(n >= from && n < from + 3 && n !== was); seen.add(was = n); } assert.equal(seen.size, 3); }
  assert.ok(takeOf("rim", 1, 0, () => 1) === 3);
});

test("the clips are fetched once, when a court is first near, and played", async () => {
  const { started, asked } = browser(true), S = courtSounds(); S.wake(); S.play("ground", 5, 80); assert.equal(asked.length, 0);
  S.play("ground", 5, 5); await wait(); assert.equal(asked.length, 18); started.length = 0;
  for (const [kind, speed] of [["rim", 1.4], ["rim", 7], ["board", 1], ["net", 6]]) { browser.now.currentTime += 1; S.play(kind, speed, 5); }
  assert.match(started.join(" "), /^rim_[123] rim_[456] board_[123] net_[456]$/); S.play("net", 6, 5); assert.equal(started.length, 4); assert.equal(asked.length, 18);
});

test("without the clips a court is still heard, with no note in it", async () => {
  const { started } = browser(false), S = courtSounds(); S.wake(); S.play("rim", 3, 5); await wait(); for (const kind of ["board", "net", "rim"]) { browser.now.currentTime += 1; S.play(kind, 3, 5); }
  assert.ok(started.length > 5 && started.every((s) => s === "noise"));
});
