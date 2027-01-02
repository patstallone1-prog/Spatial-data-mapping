// The economy for the Unreal sidecar (docs/146-unreal-live-city.md): the city server's own
// authority (server/city/authority.mjs, docs/45-city-server.md) run in the same process, on a
// file store of its own -- one world for this machine's Unreal player, apart from the online one.
// Every command goes through the server's door as a page's does: a session for this machine's
// device key, the command's shape and the player's position checked (guard.mjs), places and
// prices replaced by the canon's (canon.mjs), and CityWorld (docs/city/world.mjs) deciding.
//
// The signing secret and the device key are made here the first time, at random, and kept in
// ``identity.json`` beside the world (never in the repository: server/live/state is ignored).
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { storesAt } from "../../docs/city/core.mjs";
import { turnOn } from "../../docs/city/eight.mjs";
import { CityAuthority } from "../city/authority.mjs";
import { LIMITS } from "../city/guard.mjs";
import { FileStore, MemoryStore } from "../city/storage.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_STATE = resolve(HERE, "state");
//: The sidecar's world: its own, never the online city's (``kerbside``).
export const WORLD_ID = "kerbside-unreal";
const KEEP_MS = 20_000;
//: The name the player joins under when Unreal gives none.
export const PLAYER_NAME = "Unreal player";

//: This machine's secret and device key: read, or made once and kept (owner-only file).
export function identity(dir) {
  const path = resolve(dir, "identity.json");
  if (existsSync(path)) {
    const kept = JSON.parse(readFileSync(path, "utf8"));
    if (typeof kept.secret === "string" && typeof kept.key === "string") return kept;
  }
  const made = { secret: randomBytes(32).toString("base64url"), key: `unreal-${randomBytes(24).toString("base64url")}` };
  mkdirSync(dir, { recursive: true });
  writeFileSync(path, JSON.stringify(made, null, 1));
  try { chmodSync(path, 0o600); } catch { /* a file system without modes */ }
  return made;
}

//: What a new player is given to live in: a hundred square metres or so a floor, its rooms of an ordinary size and furnished, its own
//: door at the walk and room before it for the first minutes (tutorial.mjs). Chosen from the 133 such homes whose door is drawn in the
//: game's map (docs/217-home-editor.md). Their plans come with the game (seats.mjs WITH_IT). Whoever has a home keeps it.
export const FIRST_HOMES = ["263401190", "263401187"];

export class LiveEconomy {
  //: ``state``: the directory the world and the identity are kept in (null: in memory only, as
  //: the tests run it). ``now``: the real clock.
  constructor({ R, canon, state = DEFAULT_STATE, now = () => Date.now(), name = PLAYER_NAME }) {
    const id = state ? identity(state) : { secret: randomBytes(16).toString("hex"), key: `unreal-test-${randomBytes(12).toString("hex")}` };
    this.R = turnOn(R); this.canon = canon; this.now = now; this.name = name; this.key = id.key;
    this.store = state ? new FileStore(resolve(state, "world.json")) : new MemoryStore();
    this.authority = new CityAuthority({ R, canon, store: this.store, secret: id.secret, worldId: WORLD_ID, now });
    this.token = null; this.pid = null; this.exp = 0; this.req = 0;
    //: The player's position as last told (page metres): every command is made from there.
    this.at = null;
  }
  async session() {
    if (this.token && this.exp - this.now() > 60_000) return this.token;
    const s = await this.authority.handle({ op: "session", key: this.key });
    if (!s.ok) throw new Error(s.error || "no session");
    this.token = s.token; this.pid = s.pid; this.exp = s.exp;
    return this.token;
  }
  //: Who the player says they are (KerbsideWho.h asks once): the name they join under, and theirs from now on if they are here
  //: already. Letters, digits and what stands in names; anything else is left out.
  static nameFrom(text) { const n = String(text ?? "").normalize("NFC").replace(/[^\p{L}\p{M}\p{N} '.\-]/gu, "").replace(/\s+/g, " ").trim(); return [...n].slice(0, 20).join("").trim(); }
  async setName(text) {
    const name = LiveEconomy.nameFrom(text);
    if ([...name].length < 2) return { ok: false, error: "a name has two letters at least" };
    this.name = name;
    await this.session();
    const L = await this.authority.liveWorld(), p = L.world.players.get(this.pid);
    if (!p || p.name === name) return { ok: true, name };
    return this.authority.inTurn(async () => {
      const now = await this.authority.liveWorld(), me = now.world.players.get(this.pid);
      if (me) me.name = name;
      if (!now.version) return { ok: true, name };
      const done = await this.authority.commit(now.version, now.world, now.srv, null);
      if (done.ok) { now.version = done.version; now.text = null; now.views.clear(); }
      return done.ok ? { ok: true, name } : { ok: false, error: "not kept" };
    });
  }
  //: Where the player is: a command without an ``at`` of its own is made from here.
  setPosition(x, z) { if (Number.isFinite(x) && Number.isFinite(z)) this.at = { x, z }; }
  //: The kept world brought up to now, read only: {world, player} (player null until joined).
  async read() {
    await this.session();
    const L = await this.authority.liveWorld(); await this.keep(L);
    return { world: L.world, player: L.world.players.get(this.pid) || null };
  }
  //: What the world did by itself since it was last saved, saved: at once when somebody has written to you (made
  //: again from the old record at the next command, the message had another number and an answer to it went
  //: astray), else as often as the online city does it (authority.mjs sync).
  async keep(L) {
    const seq = L.world.mail?.seq || 0; if (!L.version) return;
    if (this.saved?.live !== L.world) this.saved = { live: L.world, seq: this.cachedSeq(), at: this.saved?.at ?? this.now() };
    if (seq === this.saved.seq && this.now() - this.saved.at < KEEP_MS) return;
    await this.authority.inTurn(async () => {
      if (this.authority.live !== L) return;
      L.srv.stepped = this.now(); const done = await this.authority.commit(L.version, L.world, L.srv, null);
      if (done.ok) { L.version = done.version; L.text = null; L.views.clear(); this.saved = { live: L.world, seq, at: this.now() }; }
    });
  }
  //: The last message's number in the record as saved.
  cachedSeq() { return this.authority.cache?.state?.world?.mail?.seq || 0; }
  //: The home a new player is given: the first of FIRST_HOMES that the city has here, else the nearest.
  firstHome(at) { return FIRST_HOMES.map((id) => this.canon.places.get(id)).find((p) => p?.use === "residential") || this.homeNear(at); }
  //: The nearest home of the city's record (for joining), within the server's reach of ``at``.
  homeNear(at) {
    let best = null, bd = Infinity;
    for (const p of this.canon.places.values()) {
      if (p.use !== "residential") continue;
      const d = Math.hypot(p.x - at.x, p.z - at.z);
      if (d < bd) { bd = d; best = p; }
    }
    return best && bd < 450 ? best : null;
  }
  //: Joined, once: the player is a resident with the starting balance and a room near where they stand.
  async ensureJoined() {
    const { player } = await this.read();
    if (player) return { ok: true, joined: false };
    if (!this.at) return { ok: false, error: "the city does not know where you are yet" };
    const home = this.firstHome(this.at);
    // (A home too far from where one stands is not given, guard.mjs: then they join at it, which is where the game puts them.)
    const far = home && Math.hypot(home.x - this.at.x, home.z - this.at.z) > LIMITS.join_home_m - 20;
    const r = await this.command("join", { name: this.name, ...(home ? { home: { id: home.id }, ...(far ? { at: { x: home.x, z: home.z } } : {}) } : {}) }, { join: false });
    return { ok: Boolean(r.result?.ok), joined: true, result: r.result, error: r.error };
  }
  //: A command of the player's, through the server's door: {ok, result, version} as the server answers.
  async command(command, args = {}, { join = true } = {}) {
    if (typeof command !== "string" || !command) return { ok: false, error: "no command" };
    if (join && command !== "join") { const j = await this.ensureJoined(); if (!j.ok) return j; }
    const token = await this.session();
    const a = { ...(args && typeof args === "object" ? args : {}) };
    if (!a.at && this.at) a.at = { x: this.at.x, z: this.at.z };
    this.req += 1;
    const out = await this.authority.handle({ op: "cmd", token, command, args: a, req: `u${this.now().toString(36)}-${this.req}` });
    // (The player's whole view of the world is the page's to load; Unreal is told the result.)
    if (out && typeof out === "object") delete out.state;
    return out;
  }
  //: What the HUD shows: the wallet, what is owed, the job and the home -- null until joined.
  async wallet() {
    const { world, player } = await this.read();
    if (!player) return { joined: false };
    return { joined: true, name: player.name, balance: world.ledger.balance(player.account), cash: world.purse(player).cash, owed: world.billing.owed(player.account),
      job: player.job?.role || null, clocked: Boolean(player.clocked), home: player.home?.building || null, currency: "cents" };
  }
  //: The city's shops within ``reach`` m of (x, z), from its record: what a buy may name.
  shopsNear(x, z, reach = 40, most = 8) {
    const out = [];
    for (const p of this.canon.places.values()) {
      if (!p.shops?.length) continue;
      const d = Math.hypot(p.x - x, p.z - z);
      if (d > reach) continue;
      const stores = storesAt(this.R, p.keys || []);
      out.push({ id: p.id, name: p.name || null, x: Math.round(p.x * 100) / 100, z: Math.round(p.z * 100) / 100, d: Math.round(d * 10) / 10, kinds: p.shops,
        items: [...new Set(stores.flatMap((s) => s.items))].slice(0, 40) });
    }
    return out.sort((a, b) => a.d - b.d).slice(0, most);
  }
}
