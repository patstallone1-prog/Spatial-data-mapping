// Recorded lines kept on this machine (docs/163): packs made by tools/npc-voices and not published,
// or published and wanted without the network.
//
// The folder is KERBSIDE_VOICES (the recording folder, its packs in ``packs/``, or a folder of packs),
// else server/live/cache/voices. Its own npc-voices.json says where each line is, so the published
// index (docs/city/npc-voices.json) is never changed for it. A line that is in both is taken from
// here; one that is not here comes from the store as before.
import { existsSync, readFileSync } from "node:fs";
import { open, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const INDEX = "npc-voices.json";
export const DEFAULT_VOICES = resolve(fileURLToPath(new URL(".", import.meta.url)), "cache/voices");
//: Before a pack's name when it is read here: a pack made again keeps its name, not its lines' places.
const HERE = "here~";

export class LocalVoices {
  constructor(folder = process.env.KERBSIDE_VOICES || DEFAULT_VOICES, log = () => {}) {
    this.root = [join(folder, "packs"), folder].find((f) => existsSync(join(f, INDEX))) || null; this.index = null;
    if (!this.root) return;
    try { this.index = JSON.parse(readFileSync(join(this.root, INDEX), "utf8")); } catch (error) { log(`kerbside voices: ${error.message}`); return; }
    this.packs = this.index.packs.filter((p) => existsSync(join(this.root, `${p.name}.ul`)));
    log(`kerbside voices: ${this.packs.length} packs on this machine`);
  }
  //: The published index with the packs that are here laid over it.
  over(published) {
    if (!this.index) return published;
    return { ...this.index, ...published, voices: { ...this.index.voices, ...published?.voices }, packs: [...(published?.packs || []), ...this.packs.map((p) => ({ ...p, name: HERE + p.name }))] };
  }
  has(pack) { return Boolean(this.index) && String(pack).startsWith(HERE); }
  file(pack, ext) { return join(this.root, `${pack.slice(HERE.length)}.${ext}`); }
  //: A pack's jaw and word times, or null for one that is not here.
  meta(pack) { return this.has(pack) ? readFile(this.file(pack, "json"), "utf8").then(JSON.parse) : null; }
  //: ``length`` bytes of its sound.
  async bytes(pack, from, length) {
    const f = await open(this.file(pack, "ul"));
    try { const { buffer, bytesRead } = await f.read(Buffer.alloc(length), 0, length, from); return buffer.subarray(0, bytesRead); } finally { await f.close(); }
  }
}
