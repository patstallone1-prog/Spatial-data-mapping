// Recorded lines kept on this machine (docs/163): packs made by tools/npc-voices and not published,
// or published and wanted without the network.
//
// The folder is KERBSIDE_VOICES (the recording folder, its packs in ``packs/``, or a folder of packs),
// else server/live/cache/voices, else this Mac's own (~/Library/Application Support/Kerbside/voices, a
// link to them): with no folder named, the game was silent and only showed the words (28 December 2026). Its own npc-voices.json says where each line is, so the published
// index (docs/city/npc-voices.json) is never changed for it. A line that is in both is taken from
// here; one that is not here comes from the store as before.
import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { open, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const INDEX = "npc-voices.json";
export const DEFAULT_VOICES = resolve(fileURLToPath(new URL(".", import.meta.url)), "cache/voices");
//: Where a game started any way at all finds them, whichever worktree its server runs from.
export const THIS_MACS = join(homedir(), "Library/Application Support/Kerbside/voices");
//: ffmpeg, by name: a game opened from the Finder has no Homebrew on its path.
const FFMPEG = [...(process.env.PATH || "").split(delimiter), "/opt/homebrew/bin", "/usr/local/bin"].map((d) => join(d, "ffmpeg")).find((f) => existsSync(f)) || "ffmpeg";
//: Before a pack's name when it is read here: a pack made again keeps its name, not its lines' places.
const HERE = "here~";

//: Mu-law as it is heard, and back (tools/npc-voices/publish.py writes it the same way).
const HEARD = Int16Array.from({ length: 256 }, (_, c) => { const u = ~c & 0xff, size = (((u & 0x0f) << 3) + 0x84) << ((u >> 4) & 7); return u & 0x80 ? 0x84 - size : size - 0x84; });
function code(x) { const sign = x < 0 ? 0x80 : 0, size = Math.min(Math.abs(x), 32635) + 0x84, power = 31 - Math.clz32(size) - 7; return ~(sign | (power << 4) | ((size >> (power + 3)) & 0x0f)) & 0xff; }
//: A line said a little faster or slower (its sliders, talk-bar.mjs): the game plays what it is given, so it is done here.
export function atRate(bytes, rate = 1) {
  if (!bytes?.length || !rate || Math.abs(rate - 1) < 0.004) return bytes;
  const n = Math.floor((bytes.length - 1) / rate), out = Buffer.alloc(n);
  for (let i = 0; i < n; i += 1) { const p = i * rate, k = Math.floor(p), a = HEARD[bytes[k]], b = HEARD[bytes[k + 1]]; out[i] = code(Math.round(a + (b - a) * (p - k))); }
  return out;
}

export class LocalVoices {
  constructor(folder = process.env.KERBSIDE_VOICES || [DEFAULT_VOICES, THIS_MACS], log = () => {}) {
    this.log = log;
    this.root = [folder].flat().flatMap((f) => [join(f, "packs"), f]).find((f) => existsSync(join(f, INDEX))) || null; this.index = null;
    if (!this.root) return;
    try { this.index = JSON.parse(readFileSync(join(this.root, INDEX), "utf8")); } catch (error) { log(`kerbside voices: ${error.message}`); return; }
    this.packs = this.index.packs.filter((p) => ["ul", "webm"].some((ext) => existsSync(join(this.root, `${p.name}.${ext}`))));
    log(`kerbside voices: ${this.packs.length} packs on this machine`);
  }
  //: The published index with the packs that are here laid over it. ``part`` reads a part of a long one: they are
  //: joined here, or the bar would lay them over ours when they come.
  over(published, part = null) {
    if (published?.parts && part) { const { parts, ...whole } = published; published = { ...whole, packs: parts.flatMap((name) => part(name)?.packs || []) }; }
    if (published?.origin) published = { ...published, base: published.origin };          // (its ``base`` is the site's own way to the store)
    // (Put in the store for the page alone, tools/npc-voices/publish.py --page-only: what is not on this machine is as if it
    // were not recorded, so its words are shown, and nobody asks the store for a sound it has not got.)
    if (published?.ul === false) {
      if (!this.told) this.log(`kerbside voices: the store has no sound for Unreal yet; ${this.index ? "the packs on this machine are heard" : "words are shown and nobody is heard"}`);
      this.told = true; published = { ...published, packs: [] };
    }
    if (!this.index) return published;
    // (The invented people replace the old reading voices, and are never mixed with them: docs/185.)
    if (this.index.own && !published?.own) published = null;
    return { ...this.index, ...published, voices: { ...this.index.voices, ...published?.voices }, packs: [...(published?.packs || []), ...this.packs.map((p) => ({ ...p, name: HERE + p.name }))] };
  }
  has(pack) { return Boolean(this.index) && String(pack).startsWith(HERE); }
  file(pack, ext) { return join(this.root, `${pack.slice(HERE.length)}.${ext}`); }
  //: A pack's jaw and word times, or null for one that is not here.
  meta(pack) { return this.has(pack) ? readFile(this.file(pack, "json"), "utf8").then(JSON.parse) : null; }
  //: ``length`` bytes of its sound: out of its samples, or, where only the page's file is here, out of that (ffmpeg, a
  //: pack at a time, the last few kept).
  async bytes(pack, from, length) {
    if (!existsSync(this.file(pack, "ul"))) {
      this.open ||= new Map();
      if (!this.open.has(pack)) this.open.set(pack, new Promise((done, fail) => execFile(FFMPEG, ["-v", "error", "-i", this.file(pack, "webm"), "-ac", "1", "-ar", "24000", "-f", "mulaw", "-"], { encoding: "buffer", maxBuffer: 2e7 }, (error, sound) => (error ? fail(error) : done(sound)))));
      const all = this.open.get(pack); all.catch(() => this.open.delete(pack));
      if (this.open.size > 6) this.open.delete(this.open.keys().next().value);
      return (await all).subarray(from, from + length);
    }
    const f = await open(this.file(pack, "ul"));
    try { const { buffer, bytesRead } = await f.read(Buffer.alloc(length), 0, length, from); return buffer.subarray(0, bytesRead); } finally { await f.close(); }
  }
}
