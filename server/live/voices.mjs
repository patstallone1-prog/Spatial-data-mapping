// Recorded lines kept on this machine (docs/163): packs made by tools/npc-voices and not published,
// or published and wanted without the network.
//
// The folder is KERBSIDE_VOICES (the recording folder, its packs in ``packs/``, or a folder of packs),
// else server/live/cache/voices, else this Mac's own (~/Library/Application Support/Kerbside/voices, a
// link to them): with no folder named, the game was silent and only showed the words (28 December 2026). Its own npc-voices.json says where each line is, so the published
// index (docs/city/npc-voices.json) is never changed for it. A line that is in both is taken from
// here; one that is not here comes from the store as before.
//
// A pack's sound is its samples (.ul), or its Opus: in a .caf, opened by the Mac's own afconvert (inside the packed game,
// which has its own packs: tools/unreal/voice_caf.mjs), or in the page's .webm, opened by ffmpeg.
import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { open, readFile, unlink } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const INDEX = "npc-voices.json";
export const DEFAULT_VOICES = resolve(fileURLToPath(new URL(".", import.meta.url)), "cache/voices");
//: Where a game started any way at all finds them, whichever worktree its server runs from.
export const THIS_MACS = join(homedir(), "Library/Application Support/Kerbside/voices");
//: ffmpeg, by name: a game opened from the Finder has no Homebrew on its path.
const FFMPEG = [...(process.env.PATH || "").split(delimiter), "/opt/homebrew/bin", "/usr/local/bin"].map((d) => join(d, "ffmpeg")).find((f) => existsSync(f)) || "ffmpeg";
const AFCONVERT = "/usr/bin/afconvert";
//: The sound in a WAVE file: what its "data" chunk holds.
export function soundOf(wave) {
  for (let o = 12; o + 8 <= wave.length; ) { const n = wave.readUInt32LE(o + 4); if (wave.toString("latin1", o, o + 4) === "data") return wave.subarray(o + 8, o + 8 + n); o += 8 + n + (n & 1); }
  throw new Error("no sound in it");
}
let opened = 0;
const run = (what, args, how = {}) => new Promise((done, fail) => execFile(what, args, how, (error, out) => (error ? fail(error) : done(out))));
//: A .caf's samples as the game takes them (mu-law, 24,000 a second). (afconvert writes only to a file: made, read, and gone.)
export async function cafSound(path) {
  const beside = join(tmpdir(), `kerbside-voice-${process.pid}-${opened += 1}.wav`);
  try { await run(AFCONVERT, ["-f", "WAVE", "-d", "ulaw@24000", "-c", "1", path, beside]); return soundOf(await readFile(beside)); } finally { await unlink(beside).catch(() => {}); }
}
//: So much sound is kept opened, the last used (bytes; a pack is about a fifth of a megabyte).
const KEPT_BYTES = 24e6;
//: Who you can be in Unreal, and which of the two voices recorded for you is theirs (npc-voices.json ``player_f``, ``player_m``:
//: both about thirty; no older or younger one has your lines). The city's own people say it in their name (female_03, male_01);
//: Epic's do not, and Ada spoke with the man's voice (29 December 2026). A MetaHuman that is not here: add them.
export const PLAYERS = Object.freeze({ ada: "female", celeste: "female", isaiah: "male", jorge: "male", lani: "female", omari: "male", sunita: "female", trey: "male", vivian: "female", quinn: "female", manny: "male" });
export function playerSex({ sex = null, character = null } = {}) {
  const name = String(character || "").toLowerCase(), first = name.split(/[ _]/)[0];
  if (/^(fe)?male$/.test(first)) return first;
  return PLAYERS[first] || (sex === "female" || sex === "male" ? sex : null);
}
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
    this.packs = this.index.packs.filter((p) => ["ul", "caf", "webm"].some((ext) => existsSync(join(this.root, `${p.name}.${ext}`))));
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
  //: A pack opened and ready to be cut from: null when it is already (or need not be), else a promise of whether it could be.
  loading(pack) {
    if (!this.has(pack)) return null;
    const had = this.open?.get(pack); if (had?.sound) { this.open.delete(pack); this.open.set(pack, had); return null; }
    if (!had && existsSync(this.file(pack, "ul"))) return null;
    return this.whole(pack).then(() => true, (error) => { this.log(`kerbside voices: ${pack.slice(HERE.length)} cannot be opened (${String(error.message).split("\n")[0]})`); return false; });
  }
  //: All of a pack's sound out of its Opus (afconvert, or ffmpeg for the page's file), the last few kept.
  whole(pack) {
    this.open ||= new Map(); let one = this.open.get(pack);
    if (!one) {
      one = { sound: null }; this.open.set(pack, one);
      const caf = this.file(pack, "caf");
      one.wait = (existsSync(caf) ? cafSound(caf) : run(FFMPEG, ["-v", "error", "-i", this.file(pack, "webm"), "-ac", "1", "-ar", "24000", "-f", "mulaw", "-"], { encoding: "buffer", maxBuffer: 2e7 }))
        .then((sound) => { one.sound = sound; let all = 0; for (const [k, q] of [...this.open].reverse()) { all += q.sound?.length || 0; if (all > KEPT_BYTES && k !== pack && q.sound) this.open.delete(k); } return sound; });
      one.wait.catch(() => this.open.delete(pack));
    } else { this.open.delete(pack); this.open.set(pack, one); }
    return one.wait;
  }
  //: ``length`` bytes of its sound: out of its samples, or, where only its Opus is here, out of that.
  async bytes(pack, from, length) {
    if (!existsSync(this.file(pack, "ul"))) return (await this.whole(pack)).subarray(from, from + length);
    const f = await open(this.file(pack, "ul"));
    try { const { buffer, bytesRead } = await f.read(Buffer.alloc(length), 0, length, from); return buffer.subarray(0, bytesRead); } finally { await f.close(); }
  }
}
