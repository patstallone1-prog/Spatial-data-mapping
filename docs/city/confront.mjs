// What an insult, a threat or money put in somebody's hand does (docs/179 section 10): picked in a talk
// (talk-run.mjs falloutOf says which, by their temper), settled here by the world.
//
// Commands: ``confront`` {npc: {id, name, role, x, z}, kind: "insult" | "threaten", does: "swing" | "run" |
// "call" | "leave" | "stand"} -> {does, hurt?, offence?}: a blow of theirs is owed as one they hit back with is
// (world.mjs cmd_hit_back), and a threat is an offence (California Penal Code 422) that somebody can report;
// ``give_cash`` {npc, amount} -> {given}: cash to one of the city's people.
import { injuryFor } from "./fleet.mjs";
import { hash32 } from "./people.mjs";

export const CONFRONT_COMMANDS = ["confront", "give_cash"];
const DOES = new Set(["swing", "run", "call", "leave", "stand"]), DUE_MS = 6000, MOST_GIVEN = 20;

export function installConfront(CityWorld, CityError) {
  const W = CityWorld.prototype, fail = (m) => { throw new CityError(m); };
  const near = (w, p, q) => { if (!q?.id) fail("nobody there"); if (p.x !== undefined && Number.isFinite(q.x) && Math.hypot(p.x - q.x, p.z - q.z) > 8) fail("they are too far off to hear it"); };
  W.cmd_confront = function (pid, { npc, kind = "insult", does = "stand" } = {}) {
    const p = this.player(pid); near(this, p, npc);
    if (!DOES.has(does) || !["insult", "threaten"].includes(kind)) fail("nobody does that");
    const out = { does };
    if (does === "swing") {
      const [a, b] = this.R.harm.retaliate_health, hurt = out.hurt = Math.round(a + (hash32(npc.id, this.now, "swing") % 1000) / 1000 * (b - a)), mine = injuryFor(this.R, { joules: 30 + hurt * 4, seed: `${pid}:${this.now}` });
      p.counter = { npc: npc.id, name: npc.name || null, hurt, injury: { type: mine.type, severity: mine.severity }, x: Number.isFinite(npc.x) ? npc.x : null, z: Number.isFinite(npc.z) ? npc.z : null, due: this.now + DUE_MS };
    }
    if (kind === "threaten") { const o = this.offence(p, "threat", { npc, memo: `threatening ${npc.name || "a resident"}` }); out.offence = { id: o.id, crime: o.crime, severity: o.severity }; }
    this.log("confront", { player: pid, npc: npc.id, kind, does });
    return out;
  };
  W.cmd_give_cash = function (pid, { npc, amount } = {}) {
    const p = this.player(pid), n = this.R.money(Math.round(Number(amount))), cash = this.cashOf(p); near(this, p, npc);
    if (!(n > 0 && n <= this.R.money(MOST_GIVEN))) fail("that is not a sum you hand over in the street");
    if (this.ledger.balance(cash) < n) fail("you do not have it in cash");
    this.ledger.transfer(cash, "business:residents", n, { kind: "gift", memo: `given to ${npc.name || "someone in the street"}`, at: this.now });
    return { given: n };
  };
}
