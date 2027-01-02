// The work button (`R`): what there is to do with your hands in the city, and what comes of it
// (docs/171 section 2 judged, docs/177-work-button.md). `R` is right for a thing that takes time,
// skill or a tool; one press that is the whole act stays a click or `Enter`.
//
//   ACTS             the table: {n, id, label, where, play, needs, unit_s, units, again_h, share, trades, built}
//                    ``play``: "hold" (goes on while held), "beat" (tapped in time), "aim" (held and
//                    steered), "carry" (lifted, walked there, set down), or null with ``why``: no button
//   actsFor(role)    what a shift of that trade hands out (world.mjs nextTask), best first
//   missing(R, p, act)  the tools ``p`` has not got, in words, or null
//
// The world's command ``work`` {act, do, ...} (installWork): "ready" {place, item, n} the shelf as the
// morning's customers left it, "begin" {target, x, z, place}, "unit" (one more piece of it done), "drop".
// It says whether you have the tool (a shift lends its own), holds each piece to its time, and does what
// follows: the goods stand on the shelf, the boards are on the pane, the fish is yours. On a shift the act
// is the task and the wages pay for it; off one, only what somebody would pay for is paid.
// (tests/city_work_acts.test.mjs)

const HOUR = 3_600_000;
const SHOP = ["clerk", "grocer", "pharmacist", "pharmacy_tech"];
const FOOD = ["barista", "baker", "cook", "server", "bartender"];
const DESK = ["stylist", "teller", "laundry_attendant", "attendant"];

//: ``unit_s``: real seconds one piece takes; ``again_h``: game hours till the same place wants it again;
//: ``share``: how many places want it unasked, 0 to 1; ``uses``: what is used up; ``pay``: off a shift.
export const ACTS = [
  { n: 1, id: "water", label: "Water the young tree", where: "kerb", play: "aim", needs: [["watering_can"]], unit_s: 1.5, units: 4, again_h: 24, share: 0.6, trades: [], built: false },
  { n: 2, id: "wash_car", label: "Wash the car", where: "kerb", play: "aim", needs: [["sponges"], ["bucket"]], unit_s: 2, units: 4, again_h: 48, share: 0.12, trades: [], pay: 15, built: false },
  { n: 3, id: "hose", label: "Hose down the pavement", where: "kerb", play: "aim", needs: [["garden_hose"]], unit_s: 2, units: 4, again_h: 12, share: 0, trades: [...FOOD, ...SHOP, "attendant"], built: false },
  { n: 4, id: "fish", label: "Fish", where: null, play: "beat", needs: [["fishing_rod"]], unit_s: 0.5, units: 8, again_h: 0, share: 1, trades: [], built: false },
  { n: 5, id: "crab", label: "Drop a crab net", play: null, trades: [], why: "Letting it down and lifting it are one press each, with a wait between: a click, like putting a thing down and picking it up." },
  { n: 6, id: "windows", label: "Clean the window", where: "kerb", play: "aim", needs: [["sponges"], ["bucket"]], unit_s: 2, units: 4, again_h: 24, share: 0, trades: ["janitor", ...SHOP, ...DESK, ...FOOD], built: true },
  { n: 7, id: "sweep", label: "Sweep the pavement", where: "kerb", play: "hold", needs: [["broom"]], unit_s: 1.5, units: 6, again_h: 6, share: 0, trades: ["street_cleaner", "janitor", ...SHOP, ...FOOD, ...DESK, "security_guard", "parking_attendant", "housekeeper"], built: true },
  { n: 8, id: "mop", label: "Mop the floor", where: "counter", play: "hold", needs: [["mop"], ["bucket"]], unit_s: 1.5, units: 6, again_h: 6, share: 0, trades: ["janitor", ...FOOD], built: false },
  { n: 9, id: "litter", label: "Pick up the litter", where: "kerb", play: "hold", needs: [["trash_bag"]], uses: { trash_bag: 1 }, unit_s: 1.4, units: 5, again_h: 24, share: 0.5, trades: ["street_cleaner", "janitor", "security_guard", "parking_attendant"], built: true },
  { n: 10, id: "rubbish", label: "Take out the rubbish", where: "back", play: "carry", needs: [], unit_s: 1, units: 1, again_h: 12, share: 0, trades: ["janitor", "housekeeper", ...FOOD, ...SHOP, ...DESK], built: true },
  { n: 11, id: "paint", label: "Paint over it", where: "kerb", play: "aim", needs: [["paint_brush"], ["paint"]], unit_s: 0, units: 1, again_h: 240, share: 1, trades: [], built: false },
  { n: 12, id: "board", label: "Board up the window", where: "kerb", play: "beat", needs: [["hammer"], ["lumber"], ["nails"]], uses: { lumber: 1 }, unit_s: 0.35, units: 3, again_h: 0, share: 1, trades: [], pay: 40, built: true },
  { n: 13, id: "stock", label: "Fill the shelf", where: "back", play: "hold", needs: [], unit_s: 1.3, units: 6, again_h: 0, share: 0, trades: SHOP, built: true },
  { n: 14, id: "unload", label: "Bring in the delivery", where: "kerb", play: "carry", needs: [], unit_s: 1, units: 3, again_h: 12, share: 0, trades: [...SHOP, "warehouse_worker"], built: true },
  { n: 15, id: "tyre", label: "Change the tyre", where: "kerb", play: "beat", needs: [["jack"]], unit_s: 0.5, units: 10, again_h: 0, share: 1, trades: ["mechanic"], built: false },
  { n: 16, id: "fuel", label: "Fill the car up", where: "kerb", play: "hold", needs: [], unit_s: 1, units: 1, again_h: 0, share: 1, trades: [], built: false },
  { n: 17, id: "jump", label: "Jump-start the car", where: "kerb", play: "beat", needs: [["jump_leads"]], unit_s: 0.5, units: 6, again_h: 0, share: 1, trades: ["mechanic"], built: false },
  { n: 18, id: "first_aid", label: "Give first aid", where: null, play: "beat", needs: [["first_aid_kit"]], unit_s: 0.4, units: 16, again_h: 0, share: 1, trades: [], built: false },
  { n: 19, id: "fire", label: "Put out the fire", where: null, play: "aim", needs: [["fire_extinguisher"]], unit_s: 0, units: 1, again_h: 0, share: 1, trades: [], built: false },
  { n: 20, id: "busk", label: "Play for coins", where: "kerb", play: "beat", needs: [["guitar"]], unit_s: 0.4, units: 24, again_h: 1, share: 1, trades: [], built: false },
  { n: 21, id: "plant", label: "Plant the bed", where: "kerb", play: "hold", needs: [["trowel"]], unit_s: 2, units: 5, again_h: 240, share: 1, trades: [], built: false },
  { n: 22, id: "dog", label: "Pick up after the dog", play: null, trades: [], why: "One stoop and it is done: a click, with a bag on you." },
  { n: 23, id: "wash_up", label: "Wash up", where: "counter", play: "hold", needs: [], unit_s: 1.5, units: 6, again_h: 8, share: 1, trades: ["housekeeper"], built: false,
    why: "Only the washing up. Making the bed and starting the machine are one press each: a click." },
];
export const ACT = Object.fromEntries(ACTS.map((a) => [a.id, a]));
//: What is written on the screen: an act's own id is said by its label, and no other id is shown as one.
export function inWords(text) {
  if (!text) return null;
  if (Object.hasOwn(ACT, text)) return ACT[text].label;
  return /^[a-z0-9]+(_[a-z0-9]+)+$/.test(text) ? `${text[0].toUpperCase()}${text.slice(1).replace(/_/g, " ")}` : text;
}
//: What a shift of ``role`` hands out: the built acts of that trade; any other trade sweeps and takes out the rubbish.
export function actsFor(role) {
  const own = ACTS.filter((a) => a.built && a.trades.includes(role));
  return own.length ? own : [ACT.sweep, ACT.rubbish];
}
//: The task ``roll`` (0 to 1) picks for ``role``, of those that can be done there (``can``: ids, or null for all):
//: {act, label, where, seconds, tip}, as the page and the books have a shift's task (world.mjs nextTask).
export function taskFor(role, roll, can = null, last = null) {
  let list = actsFor(role).filter((a) => !can || can.includes(a.id));
  if (list.length > 1) list = list.filter((a) => a.id !== last);
  if (!list.length) return null;
  const a = list[Math.floor(roll * list.length) % list.length];
  return { act: a.id, label: a.label, where: a.where, seconds: Math.max(4, Math.round(a.unit_s * a.units)), tip: [0, 0] };
}
const has = (p, item) => (p?.inventory?.[item] || 0) > 0;
//: Tools too big for a shop's shelf (a 2.4 m board), or with no model of them as they are sold (a roll of bags): the
//: phone's Shop app sends them, and the prompt says so.
export const BY_PHONE = new Set(["lumber", "trash_bag"]);
//: Where to get what is missing, when the phone is the only way: ": order it on your phone", or nothing.
export function howToGet(p, act) { const lack = (act.needs || []).filter((any) => !any.some((i) => has(p, i))); return lack.length && lack.every((any) => any.every((i) => BY_PHONE.has(i))) ? ": order it on your phone" : ""; }
//: What ``p`` still needs for ``act``: "a hammer and lumber", or null. (Each need is one of its list.)
export function missing(R, p, act) {
  const lack = (act.needs || []).filter((any) => !any.some((i) => has(p, i))).map((any) => { const n = (R.items[any[0]]?.name || any[0].replace(/_/g, " ")).toLowerCase(); return / of /.test(n) || !/s$|lumber/.test(n) ? `a ${n}` : n; });
  return lack.length ? `${lack.slice(0, -1).join(", ")}${lack.length > 1 ? " and " : ""}${lack.at(-1)}` : null;
}
//: 0 to 1 from words, the same every time.
export function chance(...words) { let h = 2166136261; for (const c of words.join("|")) h = Math.imul(h ^ c.charCodeAt(0), 16777619); h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13; return (h >>> 0) / 4294967296; }

export const WORK_COMMANDS = ["work"];
//: How long after the last piece of work your hands are still at it, and with nothing done you are sent home (real s).
export const BUSY_S = 75, IDLE_S = 240;
//: How far from where it began you may be for a piece of it (m); a thing carried may go this far.
const NEAR_M = 6, CARRY_M = 60;

export function installWork(CityWorld, CityError) {
  const W = CityWorld.prototype, fail = (why) => { throw new CityError(why); };
  const realS = (w, at) => (w.clock.real(w.now) - w.clock.real(at)) / 1000;
  const toJSON = W.toJSON, fromJSON = CityWorld.fromJSON;
  W.toJSON = function () { const o = toJSON.call(this); if (this.worked?.size) o.worked = [...this.worked]; return o; };
  CityWorld.fromJSON = function (R, o) { const w = fromJSON.call(this, R, o); w.worked = new Map(o.worked || []); return w; };

  // Real work counts for the wages as the hands in a kitchen do: by the real second (careers.mjs handsBusy).
  const busy = W.handsBusy, idled = W.idledOut;
  W.handsBusy = function (p) { const c = p.clocked; return busy.call(this, p) || Boolean(c?.hands_at && realS(this, c.hands_at) <= BUSY_S); };
  W.idledOut = function (p) { const c = p.clocked; return idled.call(this, p) && !(c?.floor && realS(this, c.hands_at || c.since) < IDLE_S); };

  //: Whether ``act`` at ``target`` wants doing: your task there, or a place that wants it unasked, and not done lately.
  W.workDue = function (p, act, target) {
    const a = ACT[act]; if (!a?.built) return false;
    const last = this.worked?.get(`${act}:${target}`);
    if (last !== undefined && this.now - last < a.again_h * HOUR && !this.workTask(p, act, target)) return false;
    return Boolean(this.workTask(p, act, target)) || chance(act, target) < a.share;
  };
  //: The shift's task just now, if it is this act (at this place).
  W.workTask = function (p, act, place = null) { const t = p?.clocked?.task; return t?.act === act && (place === null || String(p.job?.place?.id) === String(place)) ? t : null; };

  W.cmd_work = function (pid, { act, do: what, target = null, place = null, item = null, n = 0, x = null, z = null, who = null } = {}) {
    const p = this.player(pid), a = ACT[act], worked = (this.worked ||= new Map());
    if (what === "drop") { const had = p.work || null; p.work = null; return { dropped: Boolean(had) }; }
    if (!a?.built || !a.play) fail("there is nothing like that to do");
    const id = String(target ?? place?.id ?? ""), task = this.workTask(p, act, place?.id ?? id);
    if (what === "ready") {
      // The shelf to be filled, as the customers have left it: only for the task itself, and once.
      if (act !== "stock" || !task) fail("that is not your work just now");
      if (this.bizAt?.(place.id)) fail("this shop fills its shelves from its own stock");
      if (task.item) return { item: task.item, n: task.n };
      const s = this.shelfRecord(place), faced = s?.faced?.[item] || 0, gone = s?.taken?.[item] || 0;
      const want = Math.min(faced, Math.max(gone, Math.min(a.units, Math.max(1, n | 0))));
      if (want < 1) fail("nothing of that is on the shelves here");
      const more = want - gone; s.taken[item] = want; Object.assign(task, { item, n: Math.min(want, a.units) });
      return { item, n: task.n, more };
    }
    if (what === "begin") {
      if (!id) fail("where?");
      if (Number.isFinite(x) && p.x !== undefined && Math.hypot(p.x - x, p.z - z) > NEAR_M) fail("go a little nearer");
      if (act === "wash_car" && !(who?.id && who?.name)) fail("nobody would pay for that one");
      if (act === "stock" && !task?.item) fail("that is not your work just now");
      // (Your own work's tools are lent you: for the task, and for the heap it left.)
      const lent = task || (p.clocked && id === `heap:${p.job?.place?.id}`), lack = lent ? null : missing(this.R, p, a); if (lack) fail(`you need ${lack}`);
      let units = a.units;
      if (act === "stock") units = task.n;
      else if (act === "board") {
        const q = this.panes?.get(id); if (!q || q.state !== "broken") fail("that window is not broken");
        units = a.units * boardsFor(q.pane.h);
      } else if (!String(id).startsWith("heap:") && !this.workDue(p, act, id)) fail("that is done already");
      p.work = { act, id, place: place?.id ?? null, x: x ?? p.x, z: z ?? p.z, units, done: 0, at: this.now, task: task?.id || null, ...(who?.id && who?.name ? { who: { id: String(who.id).slice(0, 80), name: String(who.name).slice(0, 60) } } : {}) };
      if (!lent) for (const [i, k] of Object.entries(a.uses || {})) { p.inventory[i] -= k; if (p.inventory[i] <= 0) delete p.inventory[i]; if (p.hands === i && !p.inventory[i]) p.hands = null; }
      return { units, lent: Boolean(lent) };
    }
    if (what !== "unit") fail("there is nothing like that to do");
    const w = p.work; if (!w || w.act !== act || w.id !== id) fail("begin it first");
    if (Math.hypot((p.x ?? w.x) - w.x, (p.z ?? w.z) - w.z) > (a.play === "carry" ? CARRY_M : NEAR_M)) { p.work = null; fail("you walked away from it"); }
    if (realS(this, w.at) < a.unit_s * 0.7) fail("not finished yet");
    w.at = this.now; w.done += 1;
    if (p.clocked && w.task) p.clocked.hands_at = this.now;
    if (act === "stock") {
      const s = this.shelfRecord({ id: w.place }), sku = p.clocked?.task?.item;
      if (sku && s.taken[sku] > (s.held[sku] || 0)) { s.taken[sku] -= 1; if (!s.taken[sku]) delete s.taken[sku]; }
    }
    if (w.done < w.units) return { done: w.done, units: w.units };
    p.work = null;
    return { done: w.done, units: w.units, finished: true, ...this.workDone(p, a, w) };
  };
  //: What comes of it, whole.
  W.workDone = function (p, a, w) {
    const out = {};
    if (a.again_h) { this.worked.set(`${a.id}:${w.id}`, this.now); while (this.worked.size > 500) this.worked.delete(this.worked.keys().next().value); }
    if (a.id === "board") {
      const q = this.panes.get(w.id); Object.assign(q, { state: "boarded", hole: null, ragged: 0 });
      this.emit("glass", { pane: { id: q.id, x: q.pane.x, y: q.pane.y, z: q.pane.z, w: q.pane.w, h: q.pane.h, nx: q.pane.nx, nz: q.pane.nz, kind: q.kind, place: q.pane.place || null }, state: "boarded" });
      out.state = "boarded";
      // (Whoever broke it is not paid to mend it.)
      if (q.by !== p.id && !w.task) out.paid = this.paidFor(p, a.pay, "boarding up a window", q.pane.place);
    }
    if (a.id === "wash_car") { out.from = w.who.name; out.paid = this.paidFor(p, a.pay, `${w.who.name}, for washing their car`, null, `resident:${w.who.id}`); }
    const t = p.clocked?.task;
    if (w.task && t?.id === w.task) out.task = this.taskDone(p);
    this.log("worked", { player: p.id, act: a.id, at: w.id, shift: Boolean(w.task) });
    return out;
  };
  //: Paid by whoever's it is, out of what their business takes in.
  W.paidFor = function (p, units, memo, place = null, person = null) {
    const pay = this.R.money(Math.round(units * (this.fx?.(p).work_pay ?? 1))), b = place !== null ? this.bizAt?.(place) : null, from = person ? this.ledger.open(person, "resident") : this.ledger.open(b ? b.account : `business:place:${place ?? "city"}`, "business");
    if (!b) this.ledger.mint(from, pay, "npc_income", { at: this.now, memo });
    else if (this.ledger.balance(from) < pay) return 0;
    this.ledger.transfer(from, p.account, pay, { kind: "gig", memo, at: this.now });
    return pay;
  };
}
//: How many boards go over a window so high (m), as they are drawn (KerbsideGlass.cpp BoardRows: 17 cm, a gap between).
export const boardsFor = (high) => Math.max(1, Math.ceil(high * 100 / (17 * 1.22)));
