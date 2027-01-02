// The city's world: one authoritative set of books, records and laws that every player acts on
// through ``submit(player, command, args)`` -- held by the city's server (server/city), which
// decides every outcome and shows each player their own part of it; a browser holds one only as
// an offline practice world that is never brought into the city. Pure, as core.mjs is
// (tests/city.test.mjs).
//
// It follows the Python core (smc.city.world) and adds what the viewer needs: jobs at the
// buildings in front of you and pay with tax withheld, shopping with sales tax, cars with their
// fees, bridge tolls by FasTrak or invoice, carpool and express lanes, speed cameras, parking,
// bills that turn into notices, real estate with its transfer and property taxes, measures a
// party can vote into force within the platform's limits -- and a body: health, stamina and
// strength, what you carry, the shops' wares and services, things on the pavement to pick up, bus
// and taxi rides and delivery gigs.

import { installAbilities } from "./abilities.mjs";
import {
  Billing, Ledger, LedgerError, PropertyError, Registry, applyExertion, applyUse, carriedKg, carryCapacity, cityTime, expressPrice,
  fuelPrice, incomeTax, itemTax, jurisdictionAt, newVitals, payrollTax, propertyTax, salesRate, salesTax, storesAt, strikeEnergy,
  strikeWear, tollAmount, transferTax, vehicleFees, vitalsStep, withholding,
} from "./core.mjs";
import { clockOf } from "./clock.mjs";
import { shadeFor } from "./cars.mjs";
import { homePrices, mortgageTerms, neighbourhoodAt } from "./market.mjs";
import { hash32 as hash, rng } from "./people.mjs";
import { injuryFor, vehicleDamage, vehicleState } from "./fleet.mjs";
import { RESPONSE, injuryAt, instinct } from "./hit-reaction.mjs";
import { temperamentOf } from "./temperament.mjs";
import { CRASH, PANES, damageLevel, impactOn } from "./crash.mjs";
import { damaged, repairOf, shotAt } from "./car-crash.mjs";
import { canLift, swingOf, throwOf } from "./handling.mjs";
import { canTake, carried, carriedText } from "./inventory.mjs";
import { ENTERPRISE_COMMANDS, chargeClass, installEnterprise } from "./enterprise.mjs";
import { MESSAGE_COMMANDS, installMessages } from "./messages.mjs";
import { COMMERCE_COMMANDS, installCommerce } from "./commerce.mjs";
import { CREDIT_COMMANDS, installCredit } from "./credit.mjs";
import { SOCIAL_COMMANDS, installSocial } from "./social.mjs";
import { ANIMAL_COMMANDS, installAnimals } from "./animals.mjs";
import { installTrials } from "./trial.mjs";
import { LAW_COMMANDS, installLaw } from "./law.mjs";
import { chargesOf } from "./joined-case.mjs";
import { WORKSHOP_COMMANDS, installWorkshop, isWorkshop } from "./workshop.mjs";
import { KITCHEN_COMMANDS, installKitchen } from "./kitchen.mjs";
import { REFUSE_COMMANDS, installRefuse } from "./refuse.mjs";
import { Things } from "./things.mjs";
import { SHOPPING_COMMANDS, installShopping } from "./shopping.mjs";
import { CLOTHES_COMMANDS, installClothes } from "./clothes.mjs";
import { BAG_COMMANDS, installBags } from "./bags.mjs";
import { HOSPITAL_COMMANDS, installHospital } from "./hospital.mjs";
import { INJURY_COMMANDS, deltaVWith, injuryCap, installInjury, mendingInjuries, pedestrianFatalChance, vehicleKg } from "./injury.mjs";
import { CHANGE, cleanChange, mergeChange } from "./world-changes.mjs";
import { FAVOUR_COMMANDS, installFavours } from "./npc-favours.mjs";
import { CONFRONT_COMMANDS, installConfront } from "./confront.mjs";
import { RACING_COMMANDS, installRacing } from "./racing-world.mjs";
import { HOME_COMMANDS, installHomes } from "./homes.mjs";
import { EIGHT_COMMANDS, eightOn, installEight, isReal } from "./eight.mjs";
import { WALLET_COMMANDS, installWallet } from "./wallet.mjs";
import { CAREER_COMMANDS, installCareers } from "./careers.mjs";
import { HIRING_COMMANDS, installHiring } from "./hiring.mjs";
import { HOME_INTERIOR_COMMANDS, installHomeInteriors } from "../interior-lab/home-world.mjs";
import { PHONE_COMMANDS, installPhone } from "./phone-world.mjs";
import { installCrime } from "./crime.mjs";
import { BREAK_IN_COMMANDS, installBreakIn } from "./break-in.mjs";
import { GLASS_COMMANDS, installGlass } from "./glass.mjs";
import { ARMS_COMMANDS, installArms } from "./arms.mjs";
import { ROBBERY_COMMANDS, installRobbery } from "./robbery.mjs";
import { CONTACT_COMMANDS, installContacts } from "./contacts.mjs";
import { WORK_COMMANDS, installWork, taskFor } from "./work-acts.mjs";

const rngOnce = (...parts) => rng(...parts)();
//: What a vehicle weighs (kg), for the energy of its impact, by its kind.
const VEHICLE_KG = { car: 1500, truck: 2600, van: 2500, bus: 13000 };
//: What a blow can do to a body, and where it can land (hit-reaction.mjs).
const REACTION_KINDS = new Set(["flinch", "stumble", "fall"]), ZONES = new Set(["head", "chest", "belly", "arm", "leg"]);

export const AUTHORITIES = {
  "authority:bata": "Bay Area Toll Authority",
  "authority:ggbhtd": "Golden Gate Bridge District",
  "authority:express": "Bay Area Express Lanes",
  "authority:sfmta": "Municipal Transportation Agency",
  "authority:dmv": "California DMV",
  "authority:ftb": "Franchise Tax Board",
  "authority:irs": "Internal Revenue Service",
  "authority:ssa": "Social Security and Medicare",
  "authority:edd": "Employment Development Department",
  "authority:court": "Superior Court",
};
//: How much of a car's own change of speed in a crash its engine and gear feel (its body gives for the rest).
const WEAR = 0.62;
const DAY = 86_400_000;
//: The most one backend grant may put in a wallet (cents): the same ceiling a saved self brings in.
export const ACCOUNT_GRANT_MAX = 5_000_000_00;

//: How much of a swing's energy (and its stamina) a thrust and a stroke of work are.
const STRIKE_MODES = { swing: { energy: 1, stamina: 1 }, thrust: { energy: 0.6, stamina: 0.7 }, work: { energy: 0.35, stamina: 0.4 } };
//: The strike kinds that work (R): a saw saws, a crowbar pries, bolt cutters cut.
const WORK_TOOLS = new Set(["saw", "crowbar", "bolt_cutters", "knife", "shovel"]);
//: Work by hand that is not a blow (mechanics-work.mjs): the stamina a stroke costs, and what must
//: be in the hand for it. A box of nails holds this many.
const LABOUR = { dig: { stamina: 0.8, tool: "shovel" }, carve: { stamina: 0.15, tool: "pocket_knife" }, hammer: { stamina: 0.35, tool: "hammer" }, push: { stamina: 0.5, tool: null },
  //: Setting a nail on the wood by hand, point first, ready for the hammer (a click with nails in the hand).
  set_nail: { stamina: 0.02, tool: null } };
//: How far from where you stand you can set a thing down (m).
//: How far (m) a thing let go of may roll or fall from where it was let go, and how long after (ms) it is told.
const SETTLE = { reach_m: 12, ms: 60_000 };
const PLACE_REACH_M = 2.5;
const NAILS_PER_BOX = 50;
//: A hurt resident treated out of sight (cmd_npc_treated): out of view for ``unseen_ms`` and more
//: than ``hidden_m`` from you (a couple of seconds' running) before they are; at most ``most`` at
//: once; a visit (not kept in) billed at ``visit_share`` of a stay.
export const NPC_TREATED = { unseen_ms: 2000, hidden_m: 12, most: 12, visit_share: 0.35 };

export class CityError extends Error {}

//: A blow back owed is landed this long after your punch if the page has not said (ms), and missed
//: only from this far from where they stood (m).
const COUNTER_DUE_MS = 6000, COUNTER_DODGE_M = 1.6;

export class CityWorld {
  constructor(R, { now = Date.now(), seed = "city" } = {}) {
    this.R = R; this.seed = seed; this.now = now;
    this.ledger = new Ledger(); this.billing = new Billing(this.ledger); this.registry = new Registry(this.ledger);
    this.players = new Map(); this.offers = new Map(); this.measures = new Map(); this.laws = {}; this.events = [];
    this.items = new Map(); this.found = new Set();   // things on the ground; found things already picked up
    this.damage = new Map();                           // things struck: how much they have taken, and broken ones
    this.market = { taken: new Set() };                // homes bought or let off the market
    this.harm = new Map();                             // people hurt and cars damaged: the city's residents', and what became of them
    this.businessInteriors = new Map();
    this.homeInteriors = new Map();                    // validated user layouts, shared in the world snapshot
    this.seq = 0; this.lastStep = now;
    for (const id of Object.keys(AUTHORITIES)) this.ledger.open(id, "authority");
    for (const c of R.jurisdictions.cities) this.ledger.open(`treasury:${c.id}`, "treasury");
    for (const c of R.jurisdictions.counties) this.ledger.open(`treasury:${c.id}`, "treasury");
    this.ledger.open(`treasury:${R.jurisdictions.state}`, "treasury");
    this.ledger.open("business:dealership", "business");
    this.ledger.open("business:landlords", "business");
    this.ledger.open("business:fuel", "business");
    this.ledger.open("business:taxi", "business");
    this.ledger.open("business:hospital", "business");
    this.ledger.open("business:bank", "business");
    this.ledger.open("business:residents", "business");
    this.enterpriseInit();   // businesses, cases, openings, storefronts (enterprise.mjs)
    this.workOrders = new Map();
    this.workshopStock = new Map();
    this.kitchenInit();      // restaurants' kitchens: pantries, tickets, the lab (kitchen.mjs)
  }
  get time() { return cityTime(this.now, this.R.clock.zone); }
  //: The game's clock (clock.mjs): a day in 72 real minutes.
  get clock() { return clockOf(this.R); }
  //: The game time ``realMs`` of real time from now: how long a ride or a walk takes, on the game's
  //: clock (a courier's deadline is the real minutes the ride needs, not game minutes).
  afterReal(realMs) { return this.clock.after(this.now, realMs); }
  id(prefix) { return `${prefix}:${(++this.seq).toString(36)}`; }
  log(kind, data = {}) { const e = { t: this.now, kind, ...data }; this.events.push(e); if (this.events.length > 300) this.events.shift(); return e; }
  treasury(id) { return `treasury:${id}`; }
  player(pid) { const p = this.players.get(pid); if (!p) throw new CityError("join the city first"); return p; }
  where(p) { return jurisdictionAt(this.R, p.lon ?? -122.4194, p.lat ?? 37.7749, p.county); }

  //: Every command a player can send. Unknown commands, and anything a player may not do, come
  //: back as {ok: false, error}; nothing is thrown at the caller.
  submit(pid, command, args = {}) {
    const fn = this[`cmd_${command}`];
    if (typeof fn !== "function" || !COMMANDS.has(command)) return { ok: false, error: `no such command: ${command}` };
    if (command !== "join" && !this.players.has(pid)) return { ok: false, error: "join the city first" };
    if (this.players.has(pid)) {
      const p = this.players.get(pid);
      if (args.at) Object.assign(p, pick(args.at, ["x", "z", "lon", "lat", "county"]));
      p.seen = this.now;
    }
    try {
      const result = { ok: true, ...(fn.call(this, pid, args) || {}) };
      const p = this.players.get(pid);
      if (p) { handsCheck(p); const fell = this.settleHands(p), sent = this.settlePlaces(p); if (fell.length) result.fell = fell; if (Object.keys(sent).length) result.vaulted = sent; }
      return result;
    }
    catch (error) {
      if (error instanceof CityError || error instanceof LedgerError || error instanceof PropertyError) return { ok: false, error: error.message };
      throw error;
    }
  }

  //: Can you take it up as well as what you have (inventory.mjs canTake)? Throws why not; else whether
  //: what you carry is then in a bag.
  takeUp(p, item, qty = 1, opts = {}) {
    const t = canTake(this.R, p, item, qty, opts);
    if (!t.ok) throw new CityError(t.reason);
    p.bag = t.bag || null;
    return t;
  }
  //: After any command: hands that carry something hold nothing out of the inventory as well; and
  //: what came to you with no bag to carry it in (a box unpacked, a thing taken apart) is at your
  //: feet, all but what is in your hands. Returns what was put down so: [item].
  settleHands(p) {
    if (!p.inventory) return [];
    const load = carried(this.R, p.inventory), fell = [];
    if (load.reduce((n, l) => n + l.qty, 0) <= 1) p.bag = null;
    if (!load.length) return fell;
    // (Which of it is held is then asked for -- cmd_hold: a meal on its table is in neither hand.)
    // (Of the eight places, it is out of its place, and the bag is on your arm: eight.mjs.)
    const tool = eightOn(this.R) && isReal(this.R, p.hands);
    if (p.hands && !tool && !load.some((l) => l.item === p.hands)) p.hands = null;
    if (load.length > 1 && !p.bag) {
      if (p.x === undefined) p.bag = true;
      else for (const l of load) if (l.item !== (tool ? load[0].item : p.hands || load[0].item) && !this.R.items[l.item].parcel) { this.cmd_drop(p.id, { item: l.item, qty: l.qty }); fell.push(l.item); }
    }
    return fell;
  }

  // ---- arriving -------------------------------------------------------------------------------
  cmd_join(pid, { name = "Player", home = null, at = {} } = {}) {
    if (this.players.has(pid)) throw new CityError("already here");
    const account = this.ledger.open(`player:${pid}`, "player");
    this.ledger.mint(account, this.R.start.balance, "starter_grant", { at: this.now, key: `grant:${pid}` });
    const p = { id: pid, name, account, joined: this.now, resident_since: this.now, home: null, job: null, clocked: null,
      ytd: { year: this.time.year, wages: 0, withheld: 0 }, fastrak: null, driving: null, parked: {}, ...pick(at, ["x", "z", "lon", "lat", "county"]),
      vitals: newVitals(this.R, this.now), inventory: {}, worn: {}, resting: false, seen: this.now, delivery: null, ride: null, fainted: null, rx: 0,
      hands: null, errand: null, mortgages: [], lease: null, injuries: [], task: null };
    this.players.set(pid, p);
    if (home) {
      // A room in the building you start beside, until you say how you want to play (homes.mjs).
      this.letRoom(p, home);
    }
    this.log("join", { player: pid });
    return { balance: this.ledger.balance(account), home: p.home };
  }
  //: Money the backend put in this player's device account (supabase/kerbside_city_grants.sql):
  //: into their wallet once, by the grant's id. This is the city server's to call
  //: (server/city/authority.mjs: the grant is marked claimed in the same commit); it is not a
  //: command, so no client can ask for it, and there is no other way money comes in from outside
  //: -- a balance is never read from a browser (the old ``import`` is gone, 2026-11-15).
  accountGrant(pid, grant, amount) {
    const p = this.player(pid), id = String(grant ?? "");
    const cents = Math.floor(+amount);
    if (!id || !(cents > 0) || cents > ACCOUNT_GRANT_MAX) throw new CityError("not a grant");
    p.grants ??= [];
    if (p.grants.includes(id)) return { balance: this.ledger.balance(p.account), already: true };
    this.ledger.mint(p.account, cents, "account_grant", { at: this.now, key: `account_grant:${pid}:${id}` });
    p.grants.push(id);
    this.log("account_grant", { player: pid, grant: id, amount: cents });
    return { balance: this.ledger.balance(p.account) };
  }
  cmd_status(pid) {
    const p = this.player(pid);
    const here = this.where(p);
    return {
      name: p.name, balance: this.ledger.balance(p.account), cash: this.purse(p).cash, owed: this.billing.owed(p.account), where: here.name, chain: here.chain,
      home: p.home, job: p.job, clocked: p.clocked, fastrak: p.fastrak, ytd: p.ytd, driving: p.driving,
      vehicles: this.registry.owned(p.account, "vehicle").map(slim), holds: this.registry.held(p.account).map(slim),
      properties: this.registry.owned(p.account, "building").map(slim), bills: this.billing.open(p.account),
      sales_rate: salesRate(this.R, here.chain, this.laws), resident_days: (this.now - p.resident_since) / DAY,
      vitals: p.vitals, inventory: p.inventory, worn: p.worn, carry: this.carry(p), resting: p.resting, delivery: p.delivery, ride: p.ride, fainted: p.fainted,
      injuries: mendingInjuries(p.injuries, this.now).map((j) => ({ type: j.type, severity: j.severity, cause: j.cause || null, at: j.at })), died: p.died || null, custody: p.custody || null, injury_cap: injuryCap(p.injuries, this.now),
      hands: p.hands, errand: p.errand, bookings: p.bookings || [], mortgages: p.mortgages || [], lease: p.lease, goal: p.goal || null, stored: p.stored || {}, evicted: p.evicted || null, homes: this.registry.owned(p.account, "home").map(slim),
      ...this.enterpriseStatus(p),
    };
  }
  carry(p) { return { kg: carriedKg(this.R, p.inventory), capacity: Math.round(carryCapacity(this.R, p.vitals.strength, p.inventory) * 10) / 10 }; }

  // ---- work -----------------------------------------------------------------------------------
  //: Hired at the city's own places as you walk in (careers.mjs cmd_start_work): on the best rung of
  //: the role your hours reach, or the ``rank`` asked for if they reach that.
  cmd_take_job(pid, { role, place, rank = null }) {
    const spec = this.R.jobs.roles[role];
    if (!spec || !this.R.jobs.player_jobs.includes(role)) throw new CityError("that job is not open to players");
    if (!place?.id || !spec.at.some((k) => (place.keys || []).includes(k))) throw new CityError(`a ${spec.title.toLowerCase()} works at ${spec.at.join(" or ")}`);
    const p = this.player(pid);
    if (this.bizAt(place.id)) throw new CityError("a player runs that business: see its openings in Jobs (your phone's Finances)");
    this.recordCheck(p, role);
    const rung = this.qualify(p, role, rank);
    if (p.clocked) this.cmd_clock_out(pid);
    this.leaveStaff(p);
    p.job = { role, rank: rung.id, title: rung.title, pay: rung.pay, level: 0, place: { id: place.id, x: place.x, z: place.z, name: place.name || null }, employer: `business:${place.id}` };
    this.ledger.open(p.job.employer, "business");
    this.log("hired", { player: pid, role });
    return { job: p.job };
  }
  cmd_quit_job(pid) { const p = this.player(pid); if (p.clocked) this.cmd_clock_out(pid); this.leaveStaff(p); p.job = null; return {}; }
  cmd_clock_in(pid, args = {}) {
    const p = this.player(pid);
    if (!p.job) throw new CityError("no job to go to");
    if (Math.hypot((p.x ?? 1e9) - p.job.place.x, (p.z ?? 1e9) - p.job.place.z) > this.R.jobs.workplace_reach_m) throw new CityError("go to work first");
    p.clocked = { since: this.now, paid_to: this.now, spots: args.spots || null, task: null, next_task: this.now + 8000, done: 0, idle: 0, tasks_total: 0 };
    this.clockedIn(p);   // on time or late (enterprise.mjs)
    return { clocked: p.clocked };
  }
  cmd_clock_out(pid) {
    const p = this.player(pid);
    if (!p.clocked) throw new CityError("not at work");
    const shift = p.clocked;
    this.payWork(p, true);
    p.clocked = null;
    const promoted = this.shiftDone(p, shift);   // a shift counted, and perhaps a promotion
    return { balance: this.ledger.balance(p.account), promoted, net: shift.net || 0, worked: shift.worked || 0 };
  }
  //: Pay for the time worked since the last pay: by the employer, out of what the business takes
  //: in (minted as its takings, since the NPC economy is not yet one book with the players'), with
  //: income and payroll taxes withheld by the cumulative method. A player's business pays out of
  //: its own account (or owes it as a bill); a late arrival's dock comes off once, and a
  //: recruiter's fee comes out of the pay as it comes.
  payWork(p, final = false) {
    if (!p.clocked || !p.job) return null;
    const every = this.R.jobs.pay_every_minutes * 60_000;
    const shift = p.clocked, span = this.now - shift.paid_to;
    if (!final && span < every) return null;
    if (Math.hypot((p.x ?? 1e9) - p.job.place.x, (p.z ?? 1e9) - p.job.place.z) > this.R.jobs.workplace_reach_m * 2) {
      // Walked off the job: paid to now and clocked out.
      final = true;
    }
    // Pay is for work done: a stretch with no task done earns nothing, and three in a row send you home.
    // (In a kitchen or a bay it is the hands that count, by the real second: careers.mjs handsBusy.)
    const windows = Math.max(1, Math.floor(span / every));
    const worked = (p.clocked.done || 0) > 0 || this.handsBusy(p) || (Boolean(shift.game && shift.worked_at) && this.handsSpan(p, span, shift.paid_to) > 0);
    p.clocked.done = 0;
    p.clocked.idle = worked ? 0 : (p.clocked.idle || 0) + windows;
    let sentHome = false;
    if (!worked && this.idledOut(p)) { final = true; sentHome = true; }
    // (In a place's game the time your hands were at it and a little after: a shift left open when the game was quit had paid for the days away.)
    const paidFor = this.handsSpan(p, span, shift.paid_to);
    let gross = worked ? Math.round(p.job.pay * paidFor / 3_600_000) : 0;
    if (gross > 0 && p.clocked.dock) { const d = Math.min(gross, p.clocked.dock); gross -= d; p.clocked.dock -= d; }
    p.clocked.paid_to = this.now;
    // The hours count towards better jobs and the milestones' bonuses (a long gap between steps as
    // no more than the idle stretches a shift allows).
    if (worked) shift.worked = (shift.worked || 0) + paidFor;
    if (worked) this.workedTime(p, Math.min(paidFor, every * this.R.work_tasks.idle_windows_to_dismiss));
    if (final) { p.clocked = null; if (sentHome) { p.sent_home = this.now; this.log("sent_home", { player: p.id }); } }
    if (gross <= 0) return null;
    const year = this.time.year;
    if (p.ytd.year !== year) p.ytd = { year, wages: 0, withheld: 0 };
    const w = withholding(this.R, p.ytd.wages, gross);
    const employer = p.job.employer;
    if (this.isFirm(employer)) {
      if (this.ledger.balance(employer) < gross) {
        this.billing.issue({ payer: employer, payee: p.account, kind: "wages", amount: gross, memo: `Unpaid wages, ${p.job.title}`, at: this.now, due_days: 7, penalties: [Math.round(gross * 0.1)] });
        this.log("unpaid", { player: p.id, gross });
        return null;
      }
      const b = this.biz.get(p.job.business);
      if (b) b.today.staff_wages = (b.today.staff_wages || 0) + gross;
    } else this.ledger.mint(employer, gross, "npc_income", { at: this.now, memo: "takings" });
    const here = this.where(p);
    const fee = p.job.fee_due?.left > 0 ? Math.min(p.job.fee_due.left, Math.floor(w.net / 2)) : 0;
    this.ledger.post([[employer, -gross], [p.account, w.net - fee], ...(fee ? [[p.job.fee_due.agency, fee]] : []), ["authority:irs", w.federal], ["authority:ftb", w.state],
      ["authority:ssa", w.social + w.medicare], ["authority:edd", w.disability]].filter(([, v]) => v !== 0),
      { kind: "wage", memo: `${p.job.title}, ${(paidFor / 60_000).toFixed(0)} min`, at: this.now });
    if (fee) { p.job.fee_due.left -= fee; if (p.job.fee_due.left <= 0) delete p.job.fee_due; }
    p.ytd.wages += gross; p.ytd.withheld += w.total;
    shift.net = (shift.net || 0) + w.net - fee;
    this.log("paid", { player: p.id, gross, net: w.net, where: here.name });
    return { gross, ...w };
  }

  // ---- buying, carrying, using -----------------------------------------------------------------
  //: What a service lets you buy after it (``grants``): a doctor's visit two prescriptions, an
  //: eye exam two pairs of prescription lenses. A prescription is kept as ``rx``, as it was.
  permits(p, what) { return what === "prescription" ? p.rx || 0 : p.permits?.[what] || 0; }
  permit(p, what, n) {
    if (what === "prescription") { p.rx = Math.max(0, (p.rx || 0) + n); return; }
    p.permits ||= {};
    p.permits[what] = Math.max(0, (p.permits[what] || 0) + n);
  }
  needsText(spec) {
    if (spec.needs === "prescription") return `${spec.name.toLowerCase()} needs a doctor's prescription: see a doctor at a clinic first`;
    const by = Object.values(this.R.items).find((x) => x && x.grants === spec.needs);
    return `${spec.name.toLowerCase()} needs ${by ? `a ${by.name.toLowerCase()}` : spec.needs} first`;
  }
  //: Buying at a store in ``place``: ``qty`` of an item it sells, with its tax. A service (a
  //: doctor's visit, a workout, a haircut, a night's stay) is had there and then; anything else is
  //: carried if you can carry it, or eaten or used on the spot with ``use``.
  cmd_buy(pid, { item, place, qty = 1, use = false }) {
    const spec = this.R.items[item];
    if (!spec || spec.parcel) throw new CityError(`nothing called ${item} is sold`);
    const store = storesAt(this.R, place?.keys || []).find((st) => st.items.includes(item));
    if (!store) throw new CityError(`${spec.name.toLowerCase()} is not sold here`);
    const p = this.player(pid);
    if (place.x !== undefined && p.x !== undefined && Math.hypot(p.x - place.x, p.z - place.z) > this.R.stores.reach_m * 2) throw new CityError("walk up to the shop first");
    qty = Math.max(1, Math.min(spec.service ? 1 : 20, qty | 0));
    if (spec.needs && this.permits(p, spec.needs) < qty) throw new CityError(this.needsText(spec));
    if (spec.workout && p.vitals.stamina < Math.abs(spec.use?.stamina || 0)) throw new CityError("too tired to work out: eat something or rest first");
    const consumed = Boolean(spec.service || (use && spec.use));
    if (!consumed) {
      const c = this.carry(p);
      if (c.kg + (spec.kg || 0) * qty > c.capacity) throw new CityError(`too heavy to carry: ${c.kg} of ${c.capacity} kg already (strength carries more)`);
      this.takeUp(p, item, qty, { till: true });
    }
    const here = this.where(p);
    const price = spec.price * qty;
    const tax = itemTax(this.R, here.chain, spec, price, this.laws);
    const shop = this.ledger.open(`business:${place.id}`, "business");
    const paid = this.payFor(p, [[shop, price], [this.treasury(here.city || here.county), tax]], { kind: "purchase", memo: `${qty > 1 ? qty + " x " : ""}${spec.name}` });
    if (spec.needs) this.permit(p, spec.needs, -qty);
    let effect = null;
    if (consumed) for (let i = 0; i < qty; i += 1) effect = this.useEffect(p, spec);
    else p.inventory[item] = (p.inventory[item] || 0) + qty;
    if (spec.grants) this.permit(p, spec.grants, 2);
    this.log("purchase", { player: pid, item, qty, price, store: store.kind });
    return { item, qty, price, tax, rate: salesRate(this.R, here.chain, this.laws), store: store.name, effect, vitals: p.vitals, carry: this.carry(p) };
  }
  useEffect(p, spec) {
    const before = p.vitals;
    p.vitals = applyUse(this.R, before, spec.use || {}, { workout: Boolean(spec.workout), day: this.time.day });
    return Object.fromEntries(["health", "stamina", "strength"].map((k) => [k, Math.round((p.vitals[k] - before[k]) * 10) / 10]).filter(([, d]) => d));
  }
  //: Using what you carry: food and drink, medicine -- or putting on clothes. Tools are kept for
  //: building and repairs.
  //: What a blow with your hands is: fists, the tool you hold, or another thing held, swung
  //: (handling.mjs swingOf: soft things and two-handed lumps do not swing).
  blowWith(p) {
    const held = p.hands && p.inventory[p.hands] > 0 ? p.hands : null;
    const sw = swingOf(this.R, held, p.vitals.strength);
    if (!sw.ok) throw new CityError(sw.reason);
    return sw;
  }
  //: A fragile thing that hit something breaks: one fewer, and what it breaks into on the ground.
  shatter(p, item) {
    const spec = this.R.items[item];
    take(p.inventory, item, 1); handsCheck(p);
    const into = this.R.handling.materials[spec?.material_of]?.breaks_to;
    if (into && this.R.items[into] && into !== item) {
      const id = this.id("item");
      this.items.set(id, { id, item: into, qty: 1, x: p.x ?? 0, z: p.z ?? 0, by: "debris", at: this.now });
    }
  }
  //: A throw of what is in your hand toward ``to`` (where the viewer worked out it lands), and
  //: anyone it hit on the way. It lands there whole, breaks (glass, a pot) or spills (a drink).
  cmd_throw(pid, { item = null, to, hit = null, witnesses = 0 } = {}) {
    const p = this.player(pid);
    item = item || p.hands;
    if (!item || !(p.inventory[item] > 0)) throw new CityError("nothing in your hand to throw: pick something on the bar (1-8)");
    if (this.R.items[item]?.parcel) throw new CityError("the parcel is someone's delivery: hand it over, do not throw it");
    const t = throwOf(this.R, item, p.vitals.strength);
    if (!t.ok) throw new CityError(t.reason);
    if (!to || !Number.isFinite(to.x) || !Number.isFinite(to.z)) throw new CityError("throw where?");
    // No further than the throw goes (with a little slack for a slope).
    const d = p.x === undefined ? 0 : Math.hypot(to.x - p.x, to.z - p.z);
    if (d > t.range * 1.3 + 2) to = { y: to.y, x: p.x + (to.x - p.x) * (t.range / d), z: p.z + (to.z - p.z) * (t.range / d) };
    take(p.inventory, item, 1); handsCheck(p);
    for (const slot of Object.keys(p.worn)) if (p.worn[slot] === item && !p.inventory[item]) p.worn[slot] = null;
    p.vitals = { ...p.vitals, stamina: Math.max(0, p.vitals.stamina - (0.3 + t.energy / 300)) };
    const out = { item, speed: t.speed, energy: Math.round(t.energy), lands: t.lands, at: to };
    const landed = t.lands === "whole" ? item : t.lands === "breaks" ? t.breaksTo : null;
    if (landed && this.R.items[landed]) {
      const id = this.id("item");
      this.items.set(id, { id, item: landed, qty: 1, x: to.x, z: to.z, ...(Number.isFinite(to.y) ? { y: +to.y } : {}), by: pid, at: this.now });
      this.trimGround();
      out.dropped = id; out.landed = landed;
    }
    if (hit?.id) out.hit = this.cmd_strike_person(pid, { npc: hit, witnesses, thrown: { item, joules: t.energy } });
    this.log("throw", { player: pid, item, lands: t.lands, hit: hit?.id || null });
    return out;
  }
  //: The shop's checkout: everything in the basket at once, with the sales tax, if you can pay for
  //: all of it and carry it; else nothing is bought.
  //: ``overflow``: "bag" -- what will not fit in your inventory or what you can carry is bagged
  //: and left for you at the shop's door (the tills of shopping.mjs), not refused.
  cmd_checkout(pid, { place, cart = [], overflow = null } = {}) {
    const p = this.player(pid);
    const lines = (cart || []).map((l) => ({ item: l.item, qty: Math.max(1, Math.min(20, l.qty | 0)) })).filter((l) => this.R.items[l.item]);
    if (!lines.length) throw new CityError("the basket is empty");
    if (place?.x !== undefined && p.x !== undefined && Math.hypot(p.x - place.x, p.z - place.z) > this.R.stores.reach_m * 2) throw new CityError("walk up to the shop first");
    const stores = this.storesHere(place);
    const here = this.where(p);
    let price = 0, tax = 0, kg = 0;
    for (const l of lines) {
      const spec = this.R.items[l.item];
      if (spec.parcel || !stores.some((st) => st.items.includes(l.item))) throw new CityError(`${spec.name.toLowerCase()} is not sold here`);
      if (spec.needs && this.permits(p, spec.needs) < l.qty) throw new CityError(this.needsText(spec));
      if (spec.service) l.qty = 1;
      l.price = this.priceAt(place, l.item) * l.qty; l.tax = itemTax(this.R, here.chain, spec, l.price, this.laws);
      price += l.price; tax += l.tax;
      if (!spec.service) {
        kg += (spec.kg || 0) * l.qty;
        const lift = canLift(this.R, l.item, p.vitals.strength);
        if (!lift.ok) throw new CityError(lift.reason);
      }
    }
    this.stockCheck(place, lines);
    const c = this.carry(p);
    const bagged = overflow === "bag" ? {} : null;
    if (bagged) {
      // One at a time into your inventory, or the bag in your hands, while there is room and you can
      // carry it; the rest (what is too big for a bag, too) is left at the door.
      const into = { ...p.inventory };
      let kgNow = c.kg, bag = p.bag;
      for (const l of lines) {
        const spec = this.R.items[l.item];
        if (spec.service) continue;
        for (let k = 0; k < l.qty; k += 1) {
          const next = { ...into, [l.item]: (into[l.item] || 0) + 1 };
          const t = canTake(this.R, { inventory: into, bag }, l.item, 1, { till: true });
          if (t.ok && kgNow + (spec.kg || 0) <= c.capacity) { into[l.item] = next[l.item]; kgNow += spec.kg || 0; bag = t.bag; }
          else bagged[l.item] = (bagged[l.item] || 0) + 1;
        }
      }
    } else {
      if (c.kg + kg > c.capacity) throw new CityError(`too heavy to carry it all: ${c.kg} of ${c.capacity} kg already, and the basket is ${Math.round(kg * 10) / 10} kg`);
      const into = { ...p.inventory };
      let bag = p.bag;
      for (const l of lines) {
        if (this.R.items[l.item].service) continue;
        const t = canTake(this.R, { inventory: into, bag }, l.item, l.qty, { till: true });
        if (!t.ok) throw new CityError(t.reason);
        into[l.item] = (into[l.item] || 0) + l.qty; bag = t.bag;
      }
    }
    const paid = this.payFor(p, [[this.tillOf(place), price], [this.treasury(here.city || here.county), tax]],
      { kind: "purchase", memo: lines.map((l) => `${l.qty > 1 ? l.qty + " x " : ""}${this.R.items[l.item].name}`).join(", ").slice(0, 120) });
    this.soldHere(place, lines, pid);
    const effects = [], left = bagged ? { ...bagged } : null;
    for (const l of lines) {
      const spec = this.R.items[l.item];
      if (spec.service) { effects.push([l.item, this.useEffect(p, spec)]); if (spec.grants) this.permit(p, spec.grants, 2); }
      else {
        const bag = left?.[l.item] ? Math.min(left[l.item], l.qty) : 0;
        if (bag) left[l.item] -= bag;
        if (l.qty > bag) { this.takeUp(p, l.item, l.qty - bag, { till: true }); p.inventory[l.item] = (p.inventory[l.item] || 0) + l.qty - bag; }
      }
      if (spec.needs) this.permit(p, spec.needs, -l.qty);
    }
    // The bags at the door: yours, on the ground where you come out of the shop.
    const bags = [];
    if (bagged) for (const [item, qty] of Object.entries(bagged)) {
      if (!(qty > 0)) continue;
      const id = this.id("item"), at = place?.door || place || p;
      this.items.set(id, { id, item, qty, x: at.x ?? p.x ?? 0, z: at.z ?? p.z ?? 0, by: pid, at: this.now, bagged: String(place?.id ?? "") });
      bags.push({ id, item, qty });
      this.trimGround();
    }
    this.log("checkout", { player: pid, lines: lines.length, price, tax });
    return { lines, price, tax, total: price + tax, paid, effects, balance: this.ledger.balance(p.account), carry: this.carry(p), vitals: p.vitals, ...(bags.length ? { bags } : {}) };
  }
  cmd_use(pid, { item }) {
    const p = this.player(pid);
    const spec = this.R.items[item];
    if (!spec || !(p.inventory[item] > 0)) throw new CityError("you are not carrying that");
    if (spec.wear) {
      const was = p.worn[spec.wear];
      p.worn[spec.wear] = was === item ? null : item;
      return { worn: p.worn, wearing: p.worn[spec.wear] === item };
    }
    if (!spec.use) throw new CityError(spec.tool ? `a ${spec.name.toLowerCase()} is kept for ${spec.tool === "build" ? "building" : spec.tool === "repair" ? "repairs" : spec.tool}: carry it` : `nothing to do with ${spec.name.toLowerCase()} but carry it`);
    take(p.inventory, item, 1);
    const effect = this.useEffect(p, spec);
    return { item, effect, vitals: p.vitals };
  }
  // (Putting something down: commerce.mjs cmd_drop, where its record goes with it.)
  //: Where a thing let go of came to rest (the page's physics, docs/148): on the ground, a table, a
  //: step -- its place, its height and how it lies. Told by whoever let go of it, near it, soon after.
  cmd_settle_item(pid, { id, pose = {} } = {}) {
    const p = this.player(pid), thing = this.items.get(id);
    if (!thing) throw new CityError("nothing there");
    const q = ["qx", "qy", "qz", "qw"].map((k) => +pose[k]), n = Math.hypot(...q);
    if (![pose.x, pose.y, pose.z].every(Number.isFinite) || !(n > 0.5 && n < 1.5)) throw new CityError("where did it come to rest?");
    if (thing.by !== pid || this.now - thing.at > SETTLE.ms) throw new CityError("it is not yours to move");
    if (Math.hypot(pose.x - thing.x, pose.z - thing.z) > SETTLE.reach_m) throw new CityError("it did not go that far");
    Object.assign(thing, { x: +pose.x, y: +pose.y, z: +pose.z, q: q.map((v) => Math.round((v / n) * 1e4) / 1e4) });
    return { id, x: thing.x, y: thing.y, z: thing.z };
  }
  //: Picking up what lies within reach: something dropped, or a thing found on the pavement
  //: (``found``: the district's own, seeded by its day; each is picked up once).
  //: Only so many things lie about: the oldest goes, but never what someone left in their own home.
  trimGround() {
    if (this.items.size <= 400) return;
    for (const [id, x] of this.items) if (!x.kept) { this.items.delete(id); return; }
  }
  cmd_pick_up(pid, { id, found = null }) {
    const p = this.player(pid);
    let thing = this.items.get(id);
    if (!thing && found) {
      if (this.found.has(found.id)) throw new CityError("someone has picked that up already");
      // Found on the pavement, or a part a crash left in the road.
      const debris = Object.values(this.R.found.debris || {});
      // A box or bag left out on a clear-out day (commerce.outcomes.found_containers) is found too.
      const boxes = found.box ? this.R.commerce?.outcomes?.found_containers?.kinds || [] : [];
      // Nothing is seeded on the pavement (rules found.per_district 0): only a crash's debris is found.
      // (But for a loose brick by a wall: docs/171 section 3.)
      const brick = found.item === "brick" && String(found.id).startsWith("brick:");
      if (!(this.R.found.per_district > 0) && !debris.includes(found.item) && !brick) throw new CityError("nothing like that lies here");
      if (!this.R.found.items.includes(found.item) && !debris.includes(found.item) && !boxes.includes(found.item)) throw new CityError("nothing like that lies here");
      thing = { id: found.id, item: found.item, qty: 1, x: found.x, z: found.z, found: true };
    }
    if (!thing) throw new CityError("nothing there to pick up");
    if (Math.hypot((p.x ?? 1e9) - thing.x, (p.z ?? 1e9) - thing.z) > 4) throw new CityError("too far to reach");
    const c = this.carry(p);
    // One thing too heavy for you to lift at all, or more than you can carry with the rest.
    if (thing.contents) { const kg = Object.entries(thing.contents).reduce((s, [k, n]) => s + (this.R.items[k]?.kg || 0) * n, 0); if (c.kg + kg > c.capacity) throw new CityError(`the bag is ${Math.round(kg * 10) / 10} kg: too heavy for you with what you carry`); }
    const lift = canLift(this.R, thing.item, p.vitals.strength, c.kg, c.capacity, thing.contents ? 1 : thing.qty);
    if (!lift.ok) throw new CityError(lift.reason);
    if (thing.contents) {
      // A bag put down with things in it: up again as it was.
      const load = carried(this.R, p.inventory);
      if (load.length) throw new CityError(`your hands are full: put down ${carriedText(this.R, load, p.bag)} first`);
      for (const [k, n] of Object.entries(thing.contents)) p.inventory[k] = (p.inventory[k] || 0) + n;
      p.bag = true;
    } else {
      // Into the inventory if it is a thing of use, else into your hands.
      this.takeUp(p, thing.item, thing.qty);
      p.inventory[thing.item] = (p.inventory[thing.item] || 0) + thing.qty;
    }
    if (thing.found) { this.found.add(thing.id); if (this.found.size > 2000) this.found.delete(this.found.values().next().value); }
    else this.items.delete(thing.id);
    return { item: thing.item, qty: thing.qty, ...(thing.contents ? { contents: thing.contents } : {}), carry: this.carry(p), class: lift.class };
  }
  //: Taking from the ground under your hand what a hand can take from it: a few blades of grass, a
  //: handful of dirt or sand, a pebble, a twig, fallen leaves (rules items marked ``from_ground``;
  //: which of them a ground gives is the object catalogue's, mechanics.ground -- bodies.mjs
  //: ``ground``). ``x``, ``z``: where (within arm's reach); ``item``: what; ``surface``: the
  //: ground's name, kept with the record.
  cmd_take_ground(pid, { x, z, item, surface = null } = {}) {
    const p = this.player(pid), spec = this.R.items[item];
    if (!spec || !spec.from_ground) throw new CityError("nothing like that can be taken from the ground");
    if (!Number.isFinite(x) || !Number.isFinite(z) || Math.hypot((p.x ?? 1e9) - x, (p.z ?? 1e9) - z) > 3) throw new CityError("too far to reach");
    const c = this.carry(p);
    const lift = canLift(this.R, item, p.vitals.strength, c.kg, c.capacity, 1);
    if (!lift.ok) throw new CityError(lift.reason);
    this.takeUp(p, item);
    p.inventory[item] = (p.inventory[item] || 0) + 1;
    return { item, qty: 1, kg: spec.kg, surface: surface ? String(surface).slice(0, 60) : null, carry: this.carry(p) };
  }
  //: Handing something to another player.
  cmd_give_item(pid, { to, item, qty = 1 }) {
    const p = this.player(pid), q = this.player(to);
    const spec = this.R.items[item];
    qty = Math.max(1, qty | 0);
    if (!spec || !(p.inventory[item] >= qty) || spec.parcel) throw new CityError("you are not carrying that to give");
    const c = this.carry(q);
    if (c.kg + (spec.kg || 0) * qty > c.capacity) throw new CityError(`${q.name} cannot carry any more`);
    const room = canTake(this.R, q, item, qty);
    if (!room.ok) throw new CityError(`${q.name} has their hands full`);
    q.bag = room.bag || null;
    take(p.inventory, item, qty);
    q.inventory[item] = (q.inventory[item] || 0) + qty;
    return { to: q.name, item, qty };
  }

  // ---- the body ---------------------------------------------------------------------------------
  //: What you have done since the last report: metres walked and seconds sprinted (at most what
  //: the time allows); walking on gets you up from a rest.
  cmd_exert(pid, { walked_m = 0, sprint_s = 0, swim_s = 0, swim_sprint_s = 0, tread_s = 0, seconds = 5 }) {
    const p = this.player(pid);
    const span = Math.max(0, Math.min(60, Number(seconds) || 0));
    const walked = Math.max(0, Math.min(Number(walked_m) || 0, span * 3));
    const within = (x) => Math.max(0, Math.min(Number(x) || 0, span));
    p.vitals = vitalsStep(this.R, p.vitals, this.now, this.vitalsContext(p));
    p.vitals = applyExertion(this.R, p.vitals, { walked_m: walked, sprint_s: within(sprint_s), swim_s: within(swim_s), swim_sprint_s: within(swim_sprint_s), tread_s: within(tread_s), day: this.time.day });
    if (walked > 3 && p.resting) p.resting = false;
    return { vitals: p.vitals };
  }
  //: Hurt: a crash, a fall. At most so much at once.
  cmd_hurt(pid, { amount = 0, cause = "accident" }) {
    const p = this.player(pid);
    const loss = Math.max(0, Math.min(40, Number(amount) || 0));
    p.vitals = { ...p.vitals, health: Math.max(0, p.vitals.health - loss) };
    // Kept as an injury (injury.mjs): how bad by how much it took.
    // (How bad by the health it took, as the injury bands have it: under 6 minor .. 55 and over critical.)
    if (loss >= 3) (p.injuries ||= []).push({ type: String(cause || "injury"), severity: loss < 6 ? 1 : loss < 14 ? 2 : loss < 30 ? 3 : loss < 55 ? 4 : 5, at: this.now, cause: String(cause || "an accident") });
    this.log("hurt", { player: pid, loss, cause });
    if (p.vitals.health <= 0) this.faint(p, cause);
    return { vitals: p.vitals, fainted: p.fainted, died: p.died || null };
  }
  //: Resting where you are, or in bed at home: stamina comes back faster until you move on.
  cmd_rest(pid, { on = true, bed = null } = {}) {
    const p = this.player(pid);
    // Lying down takes a bed (the viewer finds one within reach); getting up does not.
    if (on && !bed) throw new CityError("you need a bed to rest: go in (Enter at a door) and stand by a bed");
    p.vitals = vitalsStep(this.R, p.vitals, this.now, this.vitalsContext(p));
    p.resting = Boolean(on);
    return { resting: p.resting, home: this.atHome(p) };
  }
  atHome(p) { return Boolean(p.home && p.x !== undefined && Math.hypot(p.x - p.home.x, p.z - p.home.z) <= this.R.vitals.home_reach_m); }
  vitalsContext(p) {
    const away = this.now - (p.seen ?? this.now) > 90_000;
    // (Only the injuries that matter kept: those mending, and the last few.)
    if ((p.injuries || []).length > 12) p.injuries = p.injuries.filter((j, i, all) => i >= all.length - 6 || mendingInjuries([j], this.now).length);
    return { home: this.atHome(p), resting: Boolean(p.resting) && !away, working: Boolean(p.clocked), away, injury_cap: injuryCap(p.injuries, this.now) };
  }
  //: Health at nothing: dead, and revived at the hospital (injury.mjs W.die). (Named as it was
  //: when health at nothing was a faint, for the many places that call it.)
  faint(p, cause) { return this.die(p, cause); }

  // ---- getting about ----------------------------------------------------------------------------
  //: Boarding a bus (the fare paid at the door) or getting into a taxi (the meter starts).
  cmd_board(pid, { kind, vehicle = null }) {
    const p = this.player(pid);
    if (p.driving) throw new CityError("park your car first");
    if (p.ride) throw new CityError("you are riding already");
    if (!["bus", "taxi"].includes(kind)) throw new CityError("only buses and taxis take fares");
    const T = this.R.transit;
    if (kind === "bus") this.payFor(p, [[T.payee.bus, T.bus_fare]], { kind: "fare", memo: "Bus fare" });
    p.resting = false;
    p.ride = { kind, vehicle, since: this.now, x: p.x, z: p.z, fare: kind === "bus" ? T.bus_fare : 0 };
    return { ride: p.ride };
  }
  //: Getting off: a taxi's fare by the kilometres the ride came to (no more than the time allows).
  cmd_alight(pid, { km = 0 } = {}) {
    const p = this.player(pid);
    if (!p.ride) throw new CityError("not riding");
    const T = this.R.transit, ride = p.ride;
    p.ride = null;
    if (ride.kind !== "taxi") return { fare: ride.fare, kind: ride.kind };
    const hours = (this.now - ride.since) / 3_600_000;
    const dist = Math.max(0, Math.min(Number(km) || 0, hours * 90 + 0.5));
    const fare = T.taxi_flag + Math.round(T.taxi_per_km * dist);
    try { this.payFor(p, [[T.payee.taxi, fare]], { kind: "fare", memo: `Taxi, ${dist.toFixed(1)} km` }); }
    catch { this.billing.issue({ payer: p.account, payee: T.payee.taxi, kind: "fare", amount: fare, memo: `Taxi fare, ${dist.toFixed(1)} km`, at: this.now, due_days: 7, penalties: [Math.round(fare * 0.5)] }); }
    return { fare, kind: "taxi", km: dist };
  }
  //: A delivery gig: a parcel from the shop beside you to a home, paid on handing it over.
  cmd_take_delivery(pid, { place, to }) {
    const p = this.player(pid);
    const D = this.R.delivery;
    if (p.delivery) throw new CityError("finish the delivery you have first");
    if (!place || !D.from.some((k) => (place.keys || []).includes(k))) throw new CityError("no deliveries go out from here");
    if (Math.hypot((p.x ?? 1e9) - place.x, (p.z ?? 1e9) - place.z) > this.R.stores.reach_m * 2) throw new CityError("walk up to the shop first");
    if (!to?.id || to.x === undefined) throw new CityError("no address to deliver to");
    const metres = Math.hypot(to.x - place.x, to.z - place.z);
    if (metres < D.distance_m[0] * 0.5 || metres > D.distance_m[1] * 1.6) throw new CityError("that address is out of the delivery area");
    const c = this.carry(p);
    if (c.kg + this.R.items.parcel.kg > c.capacity) throw new CityError("you cannot carry the parcel: put something down");
    this.takeUp(p, "parcel");
    const km = metres / 1000;
    p.delivery = { id: this.id("delivery"), from: { id: place.id, name: place.name || null, x: place.x, z: place.z }, to: { id: to.id, name: to.name || null, x: to.x, z: to.z },
      km, pay: D.base_pay + Math.round(D.pay_per_km * km), taken: this.now, due: this.afterReal((D.minutes + D.minutes_per_km * km) * 60_000) };
    p.inventory.parcel = (p.inventory.parcel || 0) + 1;
    return { delivery: p.delivery };
  }
  cmd_deliver(pid) {
    const p = this.player(pid);
    const d = p.delivery;
    if (!d) throw new CityError("no delivery to make");
    if (d.stage === "pickup") throw new CityError(`pick the order up at ${d.from.name || "the shop"} first`);
    if (Math.hypot((p.x ?? 1e9) - d.to.x, (p.z ?? 1e9) - d.to.z) > this.R.delivery.reach_m) throw new CityError("this is not the address");
    const late = this.now > d.due;
    const pay = late ? Math.round(d.pay / 2) : d.pay;
    const shop = this.ledger.open(`business:${d.from.id}`, "business");
    this.ledger.mint(shop, pay, "npc_income", { at: this.now, memo: "delivery fee" });
    this.ledger.transfer(shop, p.account, pay, { kind: "gig", memo: `Delivery to ${d.to.name || "an address"}${late ? " (late)" : ""}`, at: this.now });
    take(p.inventory, "parcel", 1);
    p.delivery = null;
    if (d.task && p.task?.id === d.task) p.task = null;
    this.log("delivered", { player: pid, pay, late });
    return { pay, late, balance: this.ledger.balance(p.account) };
  }
  cmd_cancel_delivery(pid) {
    const p = this.player(pid);
    if (!p.delivery) throw new CityError("no delivery to cancel");
    if (p.delivery.stage !== "pickup") take(p.inventory, "parcel", 1);
    if (p.task?.id === p.delivery.task) p.task = null;
    p.delivery = null;
    return {};
  }
  cmd_give_money(pid, { to, amount }) {
    const p = this.player(pid), q = this.player(to);
    // (Hand to hand in cash if you have it, else from one Kerbcard to the other.)
    const n = Math.round(amount);
    if (n > 0 && this.purse(p).cash >= n) this.earnCash(this.cashOf(p), q, n, { kind: "gift" });
    else this.ledger.transfer(p.account, q.account, n, { kind: "gift", at: this.now });
    return { balance: this.ledger.balance(p.account) };
  }

  // ---- vehicles -------------------------------------------------------------------------------
  //: ``model``: a kind (its first car), or one car of the table by its own name ("sedan.civic": cars.mjs).
  cmd_buy_vehicle(pid, { model: which, used_years = 0, paint = null }) {
    const id = this.R.vehicles.models[which]?.car ?? which, spec = this.R.vehicles.cars[id], model = String(id).split(".")[0];
    if (!spec || spec.sold === false) throw new CityError("the dealership does not sell that");
    const p = this.player(pid);
    const here = this.where(p);
    let share = 1;
    for (const [age, s] of this.R.vehicles.used_share_by_age) if (used_years >= age) share = s;
    const price = Math.round(spec.price * share);
    const tax = salesTax(this.R, here.chain, price, "taxable", this.laws);
    const fees = vehicleFees(this.R, price);
    const vid = this.id(`vehicle:${model}`);
    this.registry.register(vid, "vehicle", "business:dealership", { model, value: price, year: this.time.year - used_years,
      plate: plate(vid), shade: shadeFor(id, Number.isFinite(paint) ? paint : rng(vid, "paint")()), odometer_km: used_years * 14000, fuel_l: 30, registered_until: this.now + 365 * DAY, x: p.x, z: p.z }, this.now);
    let paid;
    try {
      paid = this.planPay(p, price + tax + fees.total);
      this.registry.sell(vid, "business:dealership", p.account, price, { at: this.now, payer: paid.account,
        taxes: [[this.treasury(here.city || here.county), tax], ["authority:dmv", fees.total], ["business:bank", paid.fee]] });
    } catch (error) { this.registry.assets.delete(vid); throw error; }
    // A new car is built outside the city: the dealership pays the factory.
    if (!used_years) this.ledger.burn("business:dealership", Math.round(price * 0.88), "vehicle_manufacture", { at: this.now });
    this.log("vehicle", { player: pid, vehicle: vid, price });
    return { vehicle: vid, price, tax, fees, paid: { from: paid.from, fee: paid.fee, total: paid.total } };
  }
  cmd_offer(pid, { asset, to, price = 0, kind = "sale", hours = 2 }) {
    const p = this.player(pid), q = this.player(to);
    const a = this.registry.get(asset);
    if (a.owner !== p.account || a.custody !== "owner") throw new CityError("only an owner holding it can offer it");
    const offer = { id: this.id("offer"), asset, from: pid, to, price: Math.round(price), kind, hours, at: this.now };
    this.offers.set(offer.id, offer);
    return { offer: offer.id, to: q.name };
  }
  cmd_accept(pid, { offer: id }) {
    const o = this.offers.get(id);
    if (!o || o.to !== pid) throw new CityError("no such offer to you");
    const p = this.player(o.from), q = this.player(pid);
    const a = this.registry.get(o.asset);
    if (a.attrs.serviceBay) throw new CityError("Release the vehicle from the repair bay first.");
    const here = this.where(q);
    if (o.kind === "sale") {
      const taxes = a.kind === "vehicle" ? [[this.treasury(here.city || here.county), salesTax(this.R, here.chain, o.price, "taxable", this.laws)]]
        : a.kind === "building" ? this.transferTaxLines(here, o.price) : [];
      this.registry.sell(o.asset, p.account, q.account, o.price, { at: this.now, taxes, key: id });
      if (a.kind === "vehicle") a.attrs.value = Math.max(a.attrs.value, o.price);
    } else if (o.kind === "gift") this.registry.gift(o.asset, p.account, q.account, this.now);
    else if (o.kind === "loan") this.registry.lend(o.asset, p.account, q.account, this.now + o.hours * 3_600_000, this.now);
    else if (o.kind === "lease") this.registry.lease(o.asset, p.account, q.account, this.now + o.hours * 3_600_000, o.price, this.now);
    this.offers.delete(id);
    this.log("transfer", { asset: o.asset, kind: o.kind, from: o.from, to: pid, price: o.price });
    return { asset: slim(a) };
  }
  cmd_decline(pid, { offer: id }) { const o = this.offers.get(id); if (!o || (o.to !== pid && o.from !== pid)) throw new CityError("no such offer"); this.offers.delete(id); return {}; }
  cmd_return(pid, { asset }) { const p = this.player(pid); this.registry.giveBack(asset, p.account, this.now); return {}; }
  cmd_take(pid, { asset, witnesses = 0 }) {
    const p = this.player(pid);
    const a = this.registry.get(asset);
    if (a.attrs.serviceBay) throw new CityError("The vehicle is in the repair bay.");
    const t = this.registry.take(asset, p.account, this.now);
    const evidence = [...(a.kind === "vehicle" ? ["the car's alarm"] : []), ...Array.from({ length: witnesses }, (_, i) => `witness ${i + 1}`)];
    // Not charged for taking it, but for being caught (law.mjs): the alarm draws those near to
    // call, and the owner, finding it gone, reports it. Found and given back after a while.
    const off = this.offence(p, a.kind === "vehicle" ? "car_theft" : "theft", { memo: a.kind === "vehicle" ? `taking a car${a.attrs?.plate ? ` (${a.attrs.plate})` : ""}` : `taking ${asset}`,
      vehicle: a.kind === "vehicle" ? { id: a.id, plate: a.attrs?.plate, owner: t.owner } : null, alarm: a.kind === "vehicle" });
    if (evidence.length) a.recover_at = this.now + 20 * 60_000;
    this.log("theft", { asset, by: pid, seen: evidence.length });
    return { owner: t.owner, evidence, bill: null, offence: { id: off.id, crime: off.crime, severity: off.severity, alarm: off.alarm } };
  }
  //: Getting into a car: yours, one lent or leased to you -- or another's, which is theft.
  cmd_drive(pid, { vehicle }) {
    const p = this.player(pid);
    const a = this.registry.get(vehicle);
    if (a.kind !== "vehicle") throw new CityError("not a vehicle");
    if (a.custody === "impounded") throw new CityError("it is impounded: pay the tow and storage to release it");
    if (a.holder !== p.account) throw new CityError("not yours to drive");
    if (a.attrs.registered_until && a.attrs.registered_until < this.now) throw new CityError("its registration has run out");
    if (a.attrs.serviceBay) throw new CityError("The vehicle is checked into a repair bay.");
    if (["ground","relay"].includes(a.attrs.serviceFault)) throw new CityError("The low-voltage power circuit needs repair.");
    if (a.attrs.in_shop_until > this.now) throw new CityError(`it is in the body shop until ${new Date(a.attrs.in_shop_until).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`);
    // A car at a meter pays for the time it stayed as it leaves (docs/127: "charge based on time
    // entered, auto charge and notify when you leave"), less any time already paid for.
    const meter = this.meterOnLeaving(p, vehicle);
    p.driving = { vehicle, since: this.now, km: 0 };
    delete p.parked[vehicle];
    return { driving: p.driving, model: a.attrs.model, plate: a.attrs.plate, ...(meter ? { meter } : {}) };
  }
  //: How long a car may stand at a meter (rules: enforcement.parking.meter_limit_hours).
  meterLimitMs() { return (this.R.enforcement.parking.meter_limit_hours ?? 4) * 3_600_000; }
  //: The meter's rate an hour (the city's law where it has set one).
  meterRate() {
    return this.laws.meter_rate_per_hour !== undefined ? this.R.money(this.laws.meter_rate_per_hour) : this.R.enforcement.parking.meter_rate_per_hour;
  }
  //: What a car leaving a meter owes for its time, charged to its driver (or billed, where they
  //: have not the money): {minutes, amount} / {minutes, billed}, or null off a meter or under a minute.
  meterOnLeaving(p, vehicle) {
    const spot = p.parked?.[vehicle];
    if (!spot?.metered || !spot.auto) return null;
    const from = Math.max(spot.since, spot.paid_until || spot.since), limit = spot.since + this.meterLimitMs();
    const minutes = Math.floor((Math.min(this.now, limit) - from) / 60_000);
    if (minutes < 1) return null;
    const amount = Math.round(this.meterRate() * minutes / 60);
    if (amount <= 0) return null;
    const here = this.where(p);
    const tax = spot.offstreet ? Math.round(amount * (this.R.taxes.local.parking_tax[here.city] || 0)) : 0;
    try {
      this.payFor(p, [["authority:sfmta", amount], [this.treasury(here.city || here.county), tax]], { kind: "parking", memo: `Meter, ${minutes} min` });
      return { minutes, amount: amount + tax };
    } catch {
      this.billing.issue({ payer: p.account, payee: "authority:sfmta", kind: "parking", amount: amount + tax, memo: `Meter, ${minutes} min`, at: this.now,
        due_days: this.R.enforcement.notice_due_days, penalties: [this.R.enforcement.parking.expired_meter] });
      return { minutes, billed: amount + tax };
    }
  }
  //: Getting out: the car is parked where it stands; on a metered street the meter runs until
  //: you pay it (pay_meter) or drive off, and a meter run out gets a ticket.
  cmd_park(pid, { metered = false, offstreet = false, x, z, km = 0, litres = 0 }) {
    const p = this.player(pid);
    if (!p.driving) throw new CityError("not driving");
    const a = this.registry.get(p.driving.vehicle);
    a.attrs.odometer_km = (a.attrs.odometer_km || 0) + km;
    a.attrs.fuel_l = Math.max(0, (a.attrs.fuel_l ?? 30) - litres);
    a.attrs.x = x; a.attrs.z = z;
    // (``auto``: the meter is paid by the time stayed as the car leaves -- meterOnLeaving -- so it
    // never runs out and is never ticketed.)
    p.parked[a.id] = { since: this.now, metered, auto: Boolean(metered), offstreet, paid_until: this.now, tickets: 0, x, z };
    p.driving = null;
    return { parked: a.id, metered, ...(metered ? { rate: this.meterRate() } : {}) };
  }
  cmd_pay_meter(pid, { vehicle, hours }) {
    const p = this.player(pid);
    const spot = p.parked[vehicle];
    if (!spot?.metered) throw new CityError("not at a meter");
    const here = this.where(p);
    const rate = this.meterRate();
    const amount = Math.round(rate * hours);
    const tax = spot.offstreet ? Math.round(amount * (this.R.taxes.local.parking_tax[here.city] || 0)) : 0;
    this.payFor(p, [["authority:sfmta", amount], [this.treasury(here.city || here.county), tax]], { kind: "parking" });
    spot.paid_until = Math.max(spot.paid_until, this.now) + hours * 3_600_000;
    return { paid_until: spot.paid_until, amount, tax };
  }
  cmd_refuel(pid, { vehicle, litres }) {
    const p = this.player(pid);
    const a = this.registry.get(vehicle);
    if (a.holder !== p.account) throw new CityError("not yours");
    const spec = this.R.vehicles.models[a.attrs.model];
    const here = this.where(p);
    const price = fuelPrice(this.R, here.chain, this.laws);
    const space = Math.max(0, 50 - (a.attrs.fuel_l ?? 0));
    const l = Math.min(space, litres);
    if (spec.fuel === "electric") {
      const cost = Math.round(l * 1.6 * price.electric_per_kwh);
      this.payFor(p, [["business:fuel", cost]], { kind: "charge" });
      a.attrs.fuel_l = (a.attrs.fuel_l || 0) + l;
      return { litres: l, cost };
    }
    const excise = l * price.excise_per_litre, sales = l * price.sales_per_litre, cost = l * price.per_litre;
    this.payFor(p, [["business:fuel", cost - excise - sales], [`treasury:${this.R.jurisdictions.state}`, excise], [this.treasury(here.city || here.county), sales]].map(([a2, v]) => [a2, Math.round(v)]), { kind: "fuel", at: this.now });
    a.attrs.fuel_l = (a.attrs.fuel_l || 0) + l;
    return { litres: l, cost: Math.round(cost), tax: Math.round(excise + sales) };
  }

  // ---- the road's charges -------------------------------------------------------------------
  cmd_get_fastrak(pid) {
    const p = this.player(pid);
    if (p.fastrak) throw new CityError("you have a tag already");
    const deposit = this.R.tolls.fastrak.deposit;
    this.ledger.transfer(p.account, "authority:bata", deposit, { kind: "fastrak", memo: "prepaid tolls", at: this.now });
    p.fastrak = { tag: plate(`tag:${pid}`), balance: deposit, flex: 1 };
    return { fastrak: p.fastrak };
  }
  cmd_set_flex(pid, { occupants }) { const p = this.player(pid); if (!p.fastrak) throw new CityError("no tag"); p.fastrak.flex = Math.max(1, Math.min(3, occupants | 0)); return { fastrak: p.fastrak }; }
  //: A FasTrak account pays from its prepaid balance, topped up from your own when it runs low.
  chargeTag(p, amount, authority, memo) {
    const tag = p.fastrak;
    if (tag.balance < amount + this.R.tolls.fastrak.low_balance) {
      const top = Math.max(this.R.tolls.fastrak.top_up, amount);
      this.ledger.transfer(p.account, "authority:bata", top, { kind: "fastrak", memo: "automatic top-up", at: this.now });
      tag.balance += top;
    }
    tag.balance -= amount;
    if (authority !== "authority:bata") this.ledger.transfer("authority:bata", authority, amount, { kind: "toll", memo, at: this.now });
    return { amount, paid_by: "fastrak" };
  }
  //: A car drove through a bridge's toll gantry the way it pays: FasTrak charges the tag, and
  //: without one an invoice is mailed to the owner of the plate.
  cmd_toll(pid, { gantry, name, occupants = 1, key }) {
    const p = this.player(pid);
    const plaza = this.R.tolls.plazas.find((x) => new RegExp(x.match, "i").test(name || ""));
    if (!plaza) throw new CityError(`no toll is charged at ${name}`);
    const vehicle = p.driving?.vehicle ? this.registry.get(p.driving.vehicle) : null;
    if (!vehicle) throw new CityError("not driving");
    const flex = p.fastrak ? Math.min(occupants, p.fastrak.flex || occupants) : occupants;
    const charge = tollAmount(this.R, plaza, { fastrak: Boolean(p.fastrak), occupants: flex, time: this.time, laws: this.laws });
    const ownerAccount = vehicle.owner;
    let result;
    if (p.fastrak) result = this.chargeTag(p, charge.amount, charge.authority, plaza.name);
    else {
      const bill = this.billing.issue({ payer: ownerAccount, payee: charge.authority, kind: "toll_invoice", amount: charge.amount,
        memo: `${plaza.name} toll, plate ${vehicle.attrs.plate}`, at: this.now, due_days: this.R.tolls.invoice_due_days,
        penalties: this.R.tolls.violation_penalties, evidence: ["plate photograph"], key });
      result = { amount: charge.amount, paid_by: "invoice", bill: bill.id };
    }
    this.log("toll", { player: pid, plaza: plaza.name, ...result, carpool: charge.carpool });
    return { ...result, carpool: charge.carpool, plaza: plaza.name };
  }
  //: A stretch driven in a managed lane: in a carpool lane short of its occupancy, a violation;
  //: in an express lane, the price for the stretch (on the tag, or a toll evasion notice).
  //: A carpool lane short of its riders is a moving violation: charged only where it was seen
  //: (``witness``: a camera with the car in its field of view, or a patrol car near -- see
  //: enforcement.mjs), never by the lane alone.
  cmd_lane(pid, { segment, kind, minimum = 2, occupants = 1, km = 0, active = true, key, witness = null }) {
    const p = this.player(pid);
    if (!active) return { charged: 0 };
    const vehicle = p.driving?.vehicle ? this.registry.get(p.driving.vehicle) : null;
    if (!vehicle) throw new CityError("not driving");
    const declared = p.fastrak ? Math.min(occupants, p.fastrak.flex || 1) : occupants;
    if (kind === "hov") {
      if (occupants >= minimum) return { charged: 0, ok_lane: true };
      if (!seenBy(witness)) return { charged: 0, unseen: true };
      const bill = this.fine(p, "hov_violation", `Carpool lane with ${occupants} aboard (${minimum}+ required), ${segment}`, [evidenceOf(witness)], key, vehicle.owner);
      return { charged: bill.amount, bill: bill.id };
    }
    const price = expressPrice(this.R, this.time, km, declared, minimum);
    if (!price) return { charged: 0, ok_lane: true };
    if (p.fastrak) return { charged: price, ...this.chargeTag(p, price, "authority:express", `Express lane ${segment}`) };
    const bill = this.billing.issue({ payer: vehicle.owner, payee: "authority:express", kind: "toll_evasion", amount: price + this.R.managed_lanes.express_no_tag_penalty,
      memo: `Express lane without FasTrak, ${segment}`, at: this.now, due_days: this.R.tolls.invoice_due_days, penalties: this.R.tolls.violation_penalties,
      evidence: ["plate photograph"], key });
    return { charged: bill.amount, bill: bill.id };
  }
  //: Speeding, ``over_mph`` over the limit, seen: by a speed camera with the car in its field of
  //: view (charged where the city runs them), or by a patrol car near (anywhere). Unseen, nothing.
  cmd_speed_camera(pid, { over_mph, mph, camera, key, witness = null }) {
    const p = this.player(pid);
    const S = this.R.enforcement.speed_camera;
    const here = this.where(p);
    const seen = witness || (camera ? { kind: "camera", id: camera } : null);
    // Past people on the pavement: an offence for one of them to call in, if they (almost never) do.
    if (seen?.kind === "bystander") {
      const vehicle = p.driving?.vehicle ? this.registry.get(p.driving.vehicle) : null;
      const o = this.offence(p, "speeding", { memo: `${Math.round(mph)} mph, ${Math.round(over_mph)} over`, vehicle: vehicle ? { id: vehicle.id, plate: vehicle.attrs?.plate, owner: vehicle.owner } : null });
      return { charged: 0, offence: { id: o.id, crime: o.crime, severity: o.severity } };
    }
    if (!seenBy(seen)) return { charged: 0, unseen: true };
    const police = seen.kind === "police";
    // Seen by a patrol car: it comes after you (law.mjs) -- pull over and you are cited, drive off
    // and the plate is read. Only a camera sends its notice by post.
    if (police) {
      const vehicle = p.driving?.vehicle ? this.registry.get(p.driving.vehicle) : null;
      const known = (p.offences || []).find((o) => o.crime === "speeding" && !o.closed && this.now - o.at < 120_000);
      const o = known || this.offence(p, "speeding", { memo: `${Math.round(mph)} mph, ${Math.round(over_mph)} over`, vehicle: vehicle ? { id: vehicle.id, plate: vehicle.attrs?.plate, owner: vehicle.owner } : null });
      if (!o.reported) o.reported = { by: "police", name: null, at: this.now, plate: false };
      return { charged: 0, pursuit: true, offence: { id: o.id, crime: o.crime, severity: o.severity } };
    }
    if (!police && !S.jurisdictions.some((j) => here.chain.includes(j))) return { charged: 0 };
    let fine = 0;
    for (const [over, amount] of S.tiers) if (over_mph >= over) fine = amount;
    if (mph >= 100) fine = S.at_100_mph;
    if (!fine) return { charged: 0 };
    const vehicle = p.driving?.vehicle ? this.registry.get(p.driving.vehicle) : null;
    const bill = this.billing.issue({ payer: vehicle?.owner || p.account, payee: police ? "authority:court" : "authority:sfmta", kind: police ? "speeding" : "speed_camera", amount: fine,
      memo: `${Math.round(mph)} mph, ${Math.round(over_mph)} over, ${police ? `stopped by patrol ${seen.id}` : `camera ${seen.id}`}`, at: this.now, due_days: this.R.enforcement.notice_due_days,
      penalties: [Math.round(fine * this.R.enforcement.late_penalty_share)], evidence: [evidenceOf(seen)], key });
    this.log("speeding", { player: pid, over_mph, fine });
    return { charged: fine, bill: bill.id };
  }
  fine(p, kind, memo, evidence, key = null, payer = null) {
    const amount = this.R.fines[kind];
    const bill = this.billing.issue({ payer: payer || p.account, payee: "authority:court", kind, amount, memo, at: this.now,
      due_days: this.R.enforcement.notice_due_days, penalties: [Math.round(amount * this.R.enforcement.late_penalty_share)], evidence, key });
    this.openCase(p, bill);   // a case: pay it, contest it, or take it to a lawyer (enterprise.mjs)
    return bill;
  }
  cmd_pay_bill(pid, { bill }) {
    const p = this.player(pid);
    const b = this.billing.bills.get(bill);
    if (!b || b.payer !== p.account) throw new CityError("not your bill");
    const paid = this.billing.pay(bill, p.account, this.now);
    if (b.repairBonus) this.payRepairBonus(b);
    // A car impounded for tickets is released once they are paid.
    for (const v of this.registry.owned(p.account, "vehicle")) {
      if (v.custody === "impounded" && !this.billing.open(p.account).some((x) => x.kind === "parking" || x.kind === "tow")) this.registry.release(v.id, "authority:sfmta", this.now);
    }
    return { bill: paid, balance: this.ledger.balance(p.account) };
  }
  //: Contesting a notice: a hearing in two weeks; without enough evidence it is dismissed.
  cmd_contest(pid, { bill }) {
    const p = this.player(pid);
    const b = this.billing.bills.get(bill);
    if (!b || b.payer !== p.account || b.status !== "open") throw new CityError("not an open bill of yours");
    // (Going to court already, or one no hearing by post will settle: a day in court, law.mjs.)
    if (b.case && this.cases.get(b.case)?.court) throw new CityError("it is going to court already");
    if (!this.contestedByPost(b)) { const c = this.askForCourt(p, b); if (!c) throw new CityError("that is not a citation"); return { court: c.court, case: c.id }; }
    b.hearing = this.now + this.R.enforcement.contest.hearing_days * DAY;
    b.due = Math.max(b.due, b.hearing + DAY);
    return { hearing: b.hearing };
  }

  //: Whether contesting ``b`` is a hearing by post (once), rather than a day in court.
  //: (One charge of several goes to court with the rest.)
  contestedByPost(b) { return Boolean(b && CITATIONS.includes(b.kind) && !b.hearing_held && !(b.case && chargesOf(this.cases.get(b.case)).length > 1)); }

  // ---- real estate ----------------------------------------------------------------------------
  //: What a building is worth: its floor area at the area's price, and whose it is.
  appraise(building) {
    const RE = this.R.real_estate;
    const here = jurisdictionAt(this.R, building.lon, building.lat, building.county);
    const per = (RE.per_m2[building.use] ?? RE.per_m2.residential) * (RE.county_scale[here.county] ?? 1);
    const floor = Math.max(40, (building.area || 80) * Math.max(1, building.floors || 1));
    return { value: this.R.money(Math.round(per * floor / 1000) * 1000), here, floor_m2: Math.round(floor) };
  }
  ensureBuilding(building) {
    const id = `building:${building.id}`;
    if (!this.registry.assets.has(id)) {
      const { value } = this.appraise(building);
      this.registry.register(id, "building", "business:landlords", { name: building.name || null, use: building.use, assessed: value,
        lon: building.lon, lat: building.lat, county: building.county || null, area: building.area, floors: building.floors, bought: null }, 0);
    }
    return this.registry.get(id);
  }
  transferTaxLines(here, price) {
    const t = transferTax(this.R, here.chain, price);
    return [[this.treasury(here.county), t.county], [this.treasury(here.city || here.county), t.city]];
  }
  //: Buying a building from its NPC landlord at the appraised price: the seller pays the transfer
  //: taxes out of the price; the assessed value becomes the price (Proposition 13).
  cmd_buy_building(pid, { building }) {
    const p = this.player(pid);
    const a = this.ensureBuilding(building);
    if (a.owner !== "business:landlords") throw new CityError("its owner is not selling");
    const { value, here } = this.appraise(building);
    const t = transferTax(this.R, here.chain, value);
    this.registry.sell(a.id, "business:landlords", p.account, value, { at: this.now });
    this.ledger.pay("business:landlords", [[this.treasury(here.county), t.county], [this.treasury(here.city || here.county), t.city]], { kind: "transfer_tax", memo: a.id, at: this.now });
    a.attrs.assessed = value; a.attrs.bought = this.now; a.attrs.rent_paid_to = this.now;
    this.log("property", { player: pid, building: a.id, price: value });
    return { building: slim(a), price: value, transfer_tax: t };
  }
  cmd_sell_building(pid, { building }) {
    const p = this.player(pid);
    const a = this.registry.get(`building:${building.id}`);
    if (a.owner !== p.account) throw new CityError("not yours");
    const { value, here } = this.appraise(building);
    const t = transferTax(this.R, here.chain, value);
    this.ledger.mint("business:landlords", value, "external_trade", { at: this.now, memo: "buyer's mortgage" });
    this.registry.sell(a.id, p.account, "business:landlords", value, { at: this.now });
    this.ledger.pay(p.account, [[this.treasury(here.county), t.county], [this.treasury(here.city || here.county), t.city]], { kind: "transfer_tax", memo: a.id, at: this.now });
    return { price: value, transfer_tax: t };
  }

  // ---- in your hands -----------------------------------------------------------------------------
  //: Taking something out of the inventory into your hands (what you strike with, or hand over) --
  //: or, of a bag you carry, the thing out of it.
  cmd_hold(pid, { item }) {
    const p = this.player(pid);
    if (!(p.inventory[item] > 0)) throw new CityError("you are not carrying that");
    const load = carried(this.R, p.inventory);
    if (load.length && !(eightOn(this.R) && isReal(this.R, item)) && !load.some((l) => l.item === item)) throw new CityError(`your hands are full: put down ${carriedText(this.R, load, p.bag)} first`);
    p.hands = item;
    return { hands: p.hands };
  }
  cmd_stow(pid) { const p = this.player(pid); p.hands = null; return { hands: null }; }

  // ---- striking things ----------------------------------------------------------------------------
  //: A blow at a thing within reach (``target``: its key, archetype and place), with what is in
  //: your hands -- or, at the wheel, the car's impact (``energy``, no more than the car moving at
  //: its top speed could carry). The thing breaks once the energy it has taken reaches its break
  //: energy. Breaking what is not yours, seen, is vandalism: a fine and the repair.
  //: ``mode`` (affordances.mjs, docs/63): "swing" (X, the default); "thrust" (Shift + X) -- the point or
  //: the head driven straight in, less of a blow than a swing but no backswing; "work" (R, held) --
  //: one stroke of a saw, a pry or a cut: a little each stroke, and less tiring than a blow.
  cmd_strike(pid, { target, energy = null, witnesses = 0, mode = "swing" }) {
    const p = this.player(pid);
    let spec = this.R.objects?.[target?.archetype] || target?.spec;
    if (!target?.key || !spec?.break_j) throw new CityError("nothing there that breaks");
    if (p.x !== undefined && Math.hypot(p.x - target.x, p.z - target.z) > (energy ? 9 : this.R.tools.reach_m * 2)) throw new CityError("out of reach");
    const prior = this.damage.get(target.key);
    if (prior?.broken) throw new CityError("it is broken already");
    // The Presidio's dead trees, felled for the forestry task: a dry pole, and no vandalism.
    const F = this.R.tasks?.forestry, box = F?.area.bbox;
    const forestry = p.task?.kind === "forestry" && String(target.archetype).startsWith("vegetation.tree") && box
      && p.lat >= box[0] && p.lat <= box[2] && p.lon >= box[1] && p.lon <= box[3];
    if (forestry) { spec = { ...spec, break_j: F.dead_tree_break_j, name: "Dead tree" }; target = { ...target, own: true }; }
    let tool = "fists", joules;
    if (energy) {
      const v = p.driving ? this.registry.get(p.driving.vehicle) : null;
      if (!v) throw new CityError("not driving");
      const model = this.R.vehicles.models[v.attrs.model];
      const cap = 0.5 * (model.kg || VEHICLE_KG[model.kind] || 1500) * (model.top_kmh / 3.6) ** 2;
      tool = "vehicle"; joules = Math.min(Number(energy) || 0, cap);
    } else {
      const blow = this.blowWith(p);
      tool = blow.kind;
      const tired = p.vitals.stamina < this.R.vitals.stamina.low ? 0.6 : 1;
      const M = STRIKE_MODES[mode] || STRIKE_MODES.swing;
      if (mode === "work" && !WORK_TOOLS.has(tool)) throw new CityError("that is not a tool to work with");
      joules = strikeEnergy(this.R, tool, p.vitals.strength, spec.material, blow.joules) * tired * M.energy;
      p.vitals = { ...p.vitals, stamina: Math.max(0, p.vitals.stamina - (0.25 + (blow.joules ?? this.R.tools.kinds[tool].energy_j) / 400) * M.stamina) };
      if (blow.breaks) this.shatter(p, p.hands);
    }
    const wear = strikeWear(this.R, joules, spec.break_j);
    const d = prior || { key: target.key, archetype: target.archetype, name: spec.name, material: spec.material, x: target.x, z: target.z, wear: 0, break_j: spec.break_j };
    d.wear = Math.min(spec.break_j, d.wear + wear);
    d.last = this.now;
    this.damage.set(target.key, d);
    // Bare hands on glass or steel hurt.
    const hurt = tool === "fists" ? this.R.tools.kinds.fists.hurts?.[spec.material] || 0 : 0;
    if (hurt) { p.vitals = { ...p.vitals, health: Math.max(0, p.vitals.health - hurt) }; (p.injuries ||= []).push({ type: spec.material === "glass" ? "cut hand" : "bruised knuckles", severity: 1, at: this.now, cause: `punching ${spec.name.toLowerCase()}` }); }
    const out = { tool, joules: Math.round(joules), wear: Math.round(d.wear), break_j: spec.break_j, share: d.wear / spec.break_j, broken: false, hurt };
    if (d.wear >= spec.break_j) {
      d.broken = this.now; d.by = pid;
      out.broken = true;
      // What it breaks into (commerce.outcomes, lab plan 5): only what you may take -- your own
      // thing, or a dead tree felled for the forestry task -- yields material (lumber cut with a saw
      // or an axe). What is not yours yields litter at most (glass on the pavement), never goods.
      if (target.own) {
        const yields = this.R.tools.kinds[tool]?.yields?.[spec.material];
        const salvage = yields || this.R.damage.salvage[spec.material];
        if (salvage && this.R.items[salvage]) {
          const id = this.id("item");
          this.items.set(id, { id, item: salvage, qty: 1 + (target.archetype.startsWith("vegetation.tree") ? 3 : 0), x: target.x + 0.6, z: target.z + 0.4, by: "debris", at: this.now });
          out.salvage = salvage;
        }
      } else if (spec.material === "glass") {
        const id = this.id("item");
        this.items.set(id, { id, item: "glass_shards", qty: 1, x: target.x + 0.4, z: target.z + 0.3, by: "litter", at: this.now });
        out.litter = "glass_shards";
      }
      const seen = Math.max(0, Math.min(5, witnesses | 0));
      if (seen && !target.own) {
        const fine = this.fine(p, "vandalism", `Vandalism: ${spec.name}`, Array.from({ length: seen }, (_, i) => `witness ${i + 1}`), `vandal:${target.key}`, p.account);
        const cost = this.R.damage.repair_cost[target.archetype] ?? this.R.damage.repair_cost.default;
        this.billing.issue({ payer: p.account, payee: "authority:court", kind: "restitution", amount: cost, memo: `Repair of ${spec.name.toLowerCase()}`, at: this.now,
          due_days: this.R.enforcement.notice_due_days, penalties: [Math.round(cost * 0.1)], key: `restitution:${target.key}` });
        out.fine = fine.amount; out.restitution = cost;
      }
      this.log("broken", { player: pid, key: target.key, archetype: target.archetype, tool });
      if (forestry && !p.task.felled.includes(target.key)) {
        p.task.felled.push(target.key); p.task.progress = p.task.felled.length;
        out.task = { felled: p.task.felled.length, need: p.task.need };
        if (p.task.felled.length >= p.task.need) out.task = { ...out.task, ...this.payTask(p) };
      }
    }
    if (p.vitals.health <= 0) this.faint(p, "injury");
    return out;
  }


  // ---- hurt and broken ------------------------------------------------------------------------------
  //: The record of a resident or a car of the city's that has come to harm (made on first harm).
  harmed(id, kind, name = null) {
    let h = this.harm.get(id);
    if (!h) {
      h = kind === "vehicle" ? { id, kind, name, condition: 100, state: "fine", history: [] } : { id, kind, name, health: this.R.harm.npc_health, injuries: [], history: [] };
      this.harm.set(id, h);
      if (this.harm.size > 4000) {
        // The longest mended go first.
        const old = [...this.harm.values()].filter((x) => !x.serviceBay && !x.serviceWork && !(x.servicedAt > this.now - 7 * DAY) && (x.out_until || 0) < this.now - DAY && x !== h).sort((a, b) => (a.last || 0) - (b.last || 0))[0];
        if (old) this.harm.delete(old.id);
      }
    }
    h.last = this.now;
    return h;
  }
  note(h, text) { h.history.push({ t: this.now, text }); if (h.history.length > 30) h.history.shift(); }
  //: Someone hurt: so much health gone, the injury recorded, down where they fell for a minute or
  //: so, then in hospital, then home until mended -- by how bad it is.
  hurtPerson(h, injury, at, cause) {
    const H = this.R.harm;
    h.health = Math.max(0, h.health - injury.health); const dead = h.health <= 0;
    h.injuries.push({ type: injury.type, severity: injury.severity, at: this.now, cause });
    if (h.injuries.length > 12) h.injuries.shift();
    const serious = injury.hospital_h > 0 || h.health <= 0;
    if (serious || injury.severity >= 2) {
      // Down where they fell until the ambulance has them (clearCrash: the page's scene says
      // when), or -- nobody there to see it come -- for ``down_s``; a few real minutes at most.
      h.down_until = serious ? this.afterReal(CRASH.down_s * 1000) : this.now + H.down_s * 1000; h.at = { x: at.x, z: at.z, yaw: at.yaw || 0 };
      h.carried = serious;
      const hospital = (h.health <= 0 ? Math.max(48, injury.hospital_h) : injury.hospital_h) * 3_600_000;
      h.out_until = h.down_until + hospital + injury.recover_h * 3_600_000;
      h.hospital_until = h.down_until + hospital;
      h.state = hospital ? "hospital" : "recovering";
    }
    if (h.health <= 0) h.health = 30;
    this.note(h, `${cause}: ${injury.type}${injury.hospital_h ? `, taken to hospital` : ""}`);
    return { serious, dead };
  }
  //: A car of the city's damaged: its condition down by the impact, and its body marked where
  //: it was struck (``where``: crash.mjs impactZone -- scraped, dented, or that end pushed in).
  //: Broken or wrecked, it stands where it stopped until it is towed (clearCrash: the page's
  //: scene, when the truck has it or nobody is there to watch; ``tow_at`` at the latest).
  damageVehicle(h, speed, at, cause, where = null, worn = speed) {
    const d = vehicleDamage(this.R, h.condition, worn);
    h.condition = d.condition; h.state = d.state;
    h.damage = damaged(h.damage, where, { model: h.model, shade: h.shade, speed });
    delete h.shop;
    if (d.state === "broken" || d.state === "wrecked") this.standWrecked(h, at);
    this.note(h, `${cause}: ${d.loss}% damage, ${d.state} (${damageLevel(h.damage)})`);
    return { ...d, damage: h.damage };
  }
  standWrecked(h, at) {
    h.at = { x: at.x, z: at.z, yaw: at.yaw || 0 };
    h.tow_at = this.afterReal(CRASH.stale_s * 1000);
    h.out_until = h.tow_at;
  }
  //: A crash cleared from the street: each of the city's cars in it as new again and stood at
  //: the mechanic's (``shop``: where -- the nearest one's kerb -- until its owner next drives, a
  //: day at most), each of the hurt off the road and in hospital. From the page's scene: when the
  //: tow truck and the ambulance have done, or at once when nobody is near to see them come.
  clearCrash({ vehicles = [], people = [], shop = null } = {}) {
    const out = { vehicles: 0, people: 0 };
    for (const id of vehicles) {
      const h = this.harm.get(id);
      if (!h || h.kind !== "vehicle" || h.serviceBay) continue;
      h.condition = 100; h.state = "fine"; h.damage = null; h.tow_at = null; h.out_until = null; delete h.collision;
      if (shop && Number.isFinite(shop.x) && Number.isFinite(shop.z)) h.shop = { x: shop.x, z: shop.z, yaw: shop.yaw || 0, name: shop.name || null, until: this.now + this.R.harm.vehicle.repair_hours * 3_600_000 };
      else { delete h.shop; h.at = null; }
      this.note(h, `towed${shop?.name ? ` to ${shop.name}` : ""}: as new`);
      out.vehicles += 1;
    }
    for (const id of people) {
      const h = this.harm.get(id);
      if (!h || h.kind !== "person" || !(h.down_until > this.now)) continue;
      const left = Math.max(0, (h.out_until || 0) - h.down_until);
      h.down_until = this.now; h.hospital_until = this.now + Math.max(0, (h.hospital_until || 0) - (h.out_until - left)); h.out_until = this.now + left; h.carried = false;
      this.note(h, "taken to hospital by ambulance");
      out.people += 1;
    }
    return out;
  }
  //: What a meeting left in the world (world-changes.mjs; the page's physics decided it): kept in
  //: the books with the city's broken things, merged with what was there (never made less), and
  //: put right on its own clock. ``changes``: up to CHANGE.marks at once, each near where you are.
  cmd_world_change(pid, { changes = [] } = {}) {
    const p = this.player(pid), out = [];
    for (const raw of (Array.isArray(changes) ? changes : [changes]).slice(0, CHANGE.marks)) {
      const c = cleanChange(raw);
      if (!c) continue;
      if (Number.isFinite(p.x) && Math.hypot(p.x - c.x, p.z - c.z) > CHANGE.reach_m) continue;
      const prior = this.damage.get(c.key);
      if (prior && !prior.change) continue;   // (a thing broken outright stays broken)
      const d = mergeChange(prior, c, pid, this.now);
      d.change = true; d.last = this.now;
      this.damage.set(c.key, d);
      out.push({ key: d.key, state: d.state, mend_at: d.mend_at });
    }
    return { kept: out };
  }
  //: The city's hurt people treated where nobody saw (the page sends it once each has been out of
  //: view, and more than a couple of seconds from coming into it, for ``NPC_TREATED.unseen_ms``):
  //: mended and back on their day, and billed for it -- the hospital's bill to their own account
  //: (``npc:<id>``, as their id is), the stay's bill if they were kept in, a visit's if not.
  treatPerson(h) {
    const T = NPC_TREATED, V = this.R.vitals.health;
    const kept = (h.hospital_until || 0) > this.now || (h.down_until || 0) > this.now && h.carried;
    const amount = Math.round(V.hospital_bill * (kept ? 1 : T.visit_share));
    const account = this.ledger.open(String(h.id).startsWith("npc:") ? h.id : `npc:${h.id}`, "person");
    const bill = this.billing.issue({ payer: account, payee: "business:hospital", kind: "medical", amount,
      memo: `${kept ? "Hospital stay" : "Treated and sent home"}${h.injuries?.at(-1)?.type ? ` (${h.injuries.at(-1).type})` : ""}`, at: this.now, due_days: 30, penalties: [Math.round(amount * 0.1)] });
    h.health = this.R.harm.npc_health; h.down_until = this.now; h.out_until = this.now; h.hospital_until = this.now; h.carried = false; h.state = "fine";
    h.bills = [...(h.bills || []).slice(-4), bill.id];
    this.note(h, `treated and back on their way: billed $${amount}`);
    return { id: h.id, bill: bill.id, amount };
  }
  cmd_npc_treated(pid, { ids = [] } = {}) {
    this.player(pid);
    const out = [];
    for (const id of (Array.isArray(ids) ? ids : []).filter((x) => typeof x === "string").slice(0, NPC_TREATED.most)) {
      const h = this.harm.get(id);
      if (!h || h.kind !== "person") continue;
      if (!((h.down_until || 0) > this.now || (h.out_until || 0) > this.now)) continue;
      out.push(this.treatPerson(h));
    }
    return { treated: out };
  }
  cmd_crash_cleared(pid, args = {}) {
    this.player(pid);
    const ids = (list) => (Array.isArray(list) ? list.filter((x) => typeof x === "string").slice(0, 12) : []);
    return this.clearCrash({ vehicles: ids(args.vehicles), people: ids(args.people), shop: args.shop && typeof args.shop === "object" ? { x: +args.shop.x, z: +args.shop.z, yaw: +args.shop.yaw || 0, name: typeof args.shop.name === "string" ? args.shop.name.slice(0, 80) : null } : null });
  }
  //: A blow to someone: hurt by the energy of it; they hit back, run, or (a police officer)
  //: arrest you; seen, or reported by them, it is a battery.
  //: A stroke of work by hand (``kind``: dig, carve, hammer, push), paid in stamina. Starting a
  //: nail takes one from the box (a box holds NAILS_PER_BOX; a new box is opened when the last is
  //: used).
  cmd_labour(pid, { kind, start_nail = false } = {}) {
    const p = this.player(pid), L = LABOUR[kind];
    if (!L) throw new CityError("no such work");
    if (L.tool && !(p.hands === L.tool && p.inventory[L.tool] > 0)) throw new CityError(`that needs a ${this.R.items[L.tool]?.name.toLowerCase() || L.tool} in your hand`);
    p.loose ||= {};
    if (kind === "set_nail") start_nail = true;
    // A single nail picked up off the ground is used before a box is opened.
    if (start_nail && p.inventory.nail > 0) { take(p.inventory, "nail", 1); handsCheck(p); start_nail = false; }
    if (start_nail) {
      if (!(p.loose.nails > 0)) {
        if (!(p.inventory.nails > 0)) throw new CityError("no nails: a box of nails is sold at the hardware store");
        take(p.inventory, "nails", 1);
        p.loose.nails = NAILS_PER_BOX;
      }
      p.loose.nails -= 1;
    }
    const tired = p.vitals.stamina < this.R.vitals.stamina.low;
    p.vitals = { ...p.vitals, stamina: Math.max(0, p.vitals.stamina - L.stamina) };
    return { kind, tired, nails: (p.loose.nails ?? 0) + (p.inventory.nail || 0), vitals: p.vitals };
  }
  //: A nail set on the wood and let go of before it was hammered: it drops where it was (``at``),
  //: one nail lying on the ground (``spot``), picked up again like anything else.
  cmd_drop_nail(pid, { spot: to = null } = {}) {
    const p = this.player(pid);
    const spot = this.placeSpot(p, to);
    const id = this.id("item");
    this.items.set(id, { id, item: "nail", qty: 1, x: spot.x, z: spot.z, by: pid, at: this.now });
    this.trimGround();
    return { dropped: id, spot };
  }
  //: Where a thing set down goes: ``at`` if it is within reach of you, else at your feet.
  placeSpot(p, at) {
    if (at && Number.isFinite(at.x) && Number.isFinite(at.z) && (p.x === undefined || Math.hypot(at.x - p.x, at.z - p.z) <= PLACE_REACH_M)) return { x: +at.x, z: +at.z, ...(Number.isFinite(at.y) ? { y: +at.y } : {}) };
    return { x: p.x ?? 0, z: p.z ?? 0, ...(at && Number.isFinite(at.y) ? { y: +at.y } : {}) };
  }
  //: Something lying on the ground pushed along (a click on it, then the arrows): it is where
  //: you pushed it, no further than a stride a step from where it was.
  cmd_move_item(pid, { id, to } = {}) {
    const p = this.player(pid), thing = this.items.get(id);
    if (!thing) throw new CityError("nothing there to push");
    if (!to || !Number.isFinite(to.x) || !Number.isFinite(to.z)) throw new CityError("push it where?");
    if (p.x !== undefined && Math.hypot(thing.x - p.x, thing.z - p.z) > 4) throw new CityError("too far to reach");
    const d = Math.hypot(to.x - thing.x, to.z - thing.z), k = d > 1.5 ? 1.5 / d : 1;
    thing.x += (to.x - thing.x) * k; thing.z += (to.z - thing.z) * k;
    // (Off what it lay on, it is on the ground under it again, however the ground goes.)
    delete thing.y; delete thing.q;
    return { id, x: thing.x, z: thing.z };
  }
  //: An open-handed shove (mechanics-work.mjs shove decides whether they stay up). Only one that
  //: knocks someone down hurts them, and is battery when seen, reported, or done to an officer.
  cmd_shove(pid, { npc, falls = false, witnesses = 0 } = {}) {
    const p = this.player(pid);
    if (!npc?.id) throw new CityError("nobody there");
    if (p.x !== undefined && npc.x !== undefined && Math.hypot(p.x - npc.x, p.z - npc.z) > this.R.tools.reach_m * 2) throw new CityError("out of reach");
    p.vitals = { ...p.vitals, stamina: Math.max(0, p.vitals.stamina - LABOUR.push.stamina) };
    if (!falls) { this.log("shoved", { player: pid, npc: npc.id }); return { falls: false, fine: 0, vitals: p.vitals }; }
    const h = this.harmed(npc.id, "person", npc.name || null);
    if (h.down_until > this.now) throw new CityError("they are down already");
    const injury = injuryFor(this.R, { joules: 20, seed: `${npc.id}:${this.now}:shove` });
    this.hurtPerson(h, injury, npc, `knocked down by ${p.name}`);
    // Battery, charged when caught (law.mjs): done to an officer, it is caught there and then.
    const off = this.offence(p, "battery", { npc, memo: `battery on ${npc.name || "a resident"}: a shove that knocked them down`, care_bill: injury.bill || 0 });
    this.log("shoved", { player: pid, npc: npc.id, falls: true, injury: injury.type });
    return { falls: true, injury, fine: 0, down: h.down_until > this.now, vitals: p.vitals, offence: { id: off.id, crime: off.crime, severity: off.severity }, arrest: npc.role === "police" };
  }
  //: ``reaction``: what the blow did to their body (hit-reaction.mjs blowOn, worked out where it
  //: was seen: {kind: "flinch" | "stumble" | "fall", zone, steps, fracture}); ``near``: what is
  //: round them ({police: an officer or patrol in sight}). Their instinct then decides what they do.
  cmd_strike_person(pid, { npc, witnesses = 0, thrown = null, reaction = null, near = null }) {
    const p = this.player(pid);
    if (!npc?.id) throw new CityError("nobody there");
    if (!thrown && p.x !== undefined && npc.x !== undefined && Math.hypot(p.x - npc.x, p.z - npc.z) > this.R.tools.reach_m * 2) throw new CityError("out of reach");
    // A thrown thing (cmd_throw), or a blow with what is in your hand.
    const blow = thrown ? { kind: "thrown", joules: thrown.joules } : this.blowWith(p);
    const tool = blow.kind;
    const spec = this.R.tools.kinds[tool] || this.R.tools.kinds.fists;
    const [lo, hi] = this.R.tools.strength_scale;
    const joules = blow.joules ?? spec.energy_j * (lo + (hi - lo) * Math.max(0, Math.min(100, p.vitals.strength)) / 100);
    if (!thrown) p.vitals = { ...p.vitals, stamina: Math.max(0, p.vitals.stamina - (0.4 + joules / 400)) };
    const weapon = thrown ? `a thrown ${this.R.items[thrown.item]?.name.toLowerCase() || "thing"}` : tool === "fists" ? null : `a ${this.R.items[p.hands]?.name.toLowerCase() || tool}`;
    if (blow.breaks) this.shatter(p, p.hands);
    const h = this.harmed(npc.id, "person", npc.name || null);
    if (h.down_until > this.now) throw new CityError("they are down already");
    const re = REACTION_KINDS.has(reaction?.kind) ? { kind: reaction.kind, zone: ZONES.has(reaction.zone) ? reaction.zone : null, steps: Math.max(0, Math.min(3, reaction.steps | 0)), fracture: Boolean(reaction.fracture) } : null;
    // A bone broken where it landed is at least the band that breaks bones.
    let injury = injuryFor(this.R, { joules: re?.fracture ? Math.max(joules, 150) : joules, seed: `${npc.id}:${this.now}` });
    if (re?.zone) {
      const band = [...this.R.harm.blow].reverse().find((b) => b.severity === injury.severity);
      injury = injuryAt(injury, re.zone, band?.types || [], `${npc.id}:${this.now}`);
    }
    this.hurtPerson(h, injury, npc, `struck by ${p.name}${weapon ? ` with ${weapon}` : ""}`);
    // Knocked off their feet (or stunned) by the blow itself: down, whatever the injury.
    if (re?.kind === "fall") h.down_until = Math.max(h.down_until || 0, this.now + this.R.harm.down_s * 1000);
    const down = h.down_until > this.now;
    // Their instinct (hit-reaction.mjs): who they are, how they are hurt, you against them, who
    // is watching and whether the police are near.
    const t = temperamentOf({ id: npc.id, age: npc.age, base: { role: npc.role } });
    const act = instinct(t, { reaction: down ? { kind: "fall" } : re || { kind: "flinch" }, strength: npc.strength ?? 50, forward: Number(npc.forward) || 0, attacker: p.vitals.strength,
      severity: injury.severity, witnesses, police_near: Boolean(near?.police), phone: npc.phone !== false, role: npc.role, seed: `${npc.id}:${this.now}` }).act;
    const r = rng(npc.id, this.now, "response");
    let response = RESPONSE[act] || "flee", hurt = 0;
    if (response === "hit back") {
      const [a, b] = this.R.harm.retaliate_health;
      hurt = Math.round(a + r() * (b - a));
      const mine = injuryFor(this.R, { joules: 30 + hurt * 4, seed: `${pid}:${this.now}` });
      // Their blow back is thrown when they reach you and lands when its fist does (the page's
      // ``counter``: cmd_hit_back); until then it is owed. It took your health the moment your own
      // punch landed, before they had moved. Not reported, it lands when it falls due (step).
      p.counter = { npc: npc.id, name: npc.name || null, hurt, injury: { type: mine.type, severity: mine.severity },
        x: Number.isFinite(npc.x) ? npc.x : null, z: Number.isFinite(npc.z) ? npc.z : null, due: this.now + COUNTER_DUE_MS };
    }
    // Not charged for the blow but for being caught (law.mjs): an officer struck arrests you there
    // and then; otherwise it waits on a camera, an officer, or a call that gets through -- the
    // one you hit calls once you have gone, those who saw it as their nature has it. Battery; with
    // a weapon, assault; left for dead, attempted murder. Their care is billed with the charge.
    const crime = h.health <= 0 ? "attempted_murder" : weapon ? "assault" : "battery";
    const off = this.offence(p, crime, { npc, memo: `${crime === "battery" ? "battery" : crime === "assault" ? "assault" : "attempted murder"} on ${npc.name || "a resident"}${weapon ? ` with ${weapon}` : ""}`, care_bill: injury.bill || 0 });
    const fine = 0, restitution = 0;
    this.log("struck_person", { player: pid, npc: npc.id, injury: injury.type, zone: injury.zone || null, reaction: re?.kind || null, response });
    return { tool, joules: Math.round(joules), injury, health: h.health, down, response, hurt, fine, restitution, reaction: re, vitals: p.vitals,
      offence: { id: off.id, crime: off.crime, severity: off.severity }, arrest: npc.role === "police" || response === "arrest" };
  }
  //: Their blow back reaching you, or not (the page: its fist got there, or you were away). A miss
  //: is taken only once you are COUNTER_DODGE_M from where they stood when you struck them.
  cmd_hit_back(pid, { npc, missed = false } = {}) {
    const p = this.player(pid), c = p.counter;
    if (!c || c.npc !== npc) throw new CityError("no blow is coming");
    const away = c.x !== null && p.x !== undefined && Math.hypot(p.x - c.x, p.z - c.z) >= COUNTER_DODGE_M;
    const landed = !(missed && away);
    this.counterLands(p, landed);
    return { landed, hurt: landed ? c.hurt : 0, vitals: p.vitals };
  }
  //: A blow back owed (cmd_strike_person) settled: the health and the injury it costs, landed.
  counterLands(p, landed = true) {
    const c = p.counter;
    if (!c) return;
    p.counter = null;
    if (landed) {
      p.vitals = { ...p.vitals, health: Math.max(0, p.vitals.health - c.hurt) };
      p.injuries.push({ type: c.injury.type, severity: c.injury.severity, at: this.now, cause: `hit back by ${c.name || "them"}` });
      if (p.vitals.health <= 0) this.faint(p, "a fight");
    }
    this.log("hit_back", { player: p.id, npc: c.npc, landed, hurt: landed ? c.hurt : 0 });
  }
  //: A blow on a car from someone on foot (car-strike.mjs: the page meets the fist with the car's
  //: surface and the material engine says what the blow did -- as it says where a punch lands on a
  //: person, cmd_strike_person ``reaction``). A side window broken is kept on the car until it is
  //: mended (its harm record's damage, as a crash's glass); breaking it is vandalism when it is
  //: caught, a parked car's alarm drawing those near. Bare hands on glass are cut by it.
  cmd_strike_vehicle(pid, { vehicle, part = {}, broke = false }) {
    const p = this.player(pid);
    if (!vehicle?.id) throw new CityError("no car there");
    // (Its middle can be half a car's length off a fist at its side.)
    if (p.x !== undefined && Number.isFinite(vehicle.x) && Math.hypot(p.x - vehicle.x, p.z - vehicle.z) > this.R.tools.reach_m * 2 + 3) throw new CityError("out of reach");
    const blow = this.blowWith(p), tool = blow.kind;
    const spec = this.R.tools.kinds[tool] || this.R.tools.kinds.fists;
    p.vitals = { ...p.vitals, stamina: Math.max(0, p.vitals.stamina - (0.25 + (blow.joules ?? spec.energy_j) / 400)) };
    if (blow.breaks) this.shatter(p, p.hands);
    const zone = ["front", "rear", "left", "right"].includes(part.zone) ? part.zone : "left";
    const pane = part.part === "glass" && PANES.includes(part.pane) && part.pane === zone ? part.pane : null;
    const h = this.harmed(vehicle.id, "vehicle", vehicle.plate || null);
    const already = pane ? (h.damage?.glass?.[PANES.indexOf(pane)] || 0) > 0 : false;
    if (already) throw new CityError("that window is broken already");
    const out = { tool, broke: false, hurt: 0, alarm: false };
    if (pane && broke) {
      h.damage = impactOn(h.damage, { zone, bias: Math.max(-1, Math.min(1, +part.bias || 0)), at: Math.max(-1, Math.min(1, +part.at || 0)), level: 0, glass: [pane], scratched: false });
      this.note(h, `its ${pane} window broken by ${p.name}`);
      out.broke = true; out.damage = h.damage;
      out.alarm = Boolean(vehicle.parked);
    }
    // Bare hands: glass cuts the hand that goes through it, and a car's steel or a pane that held bruises it.
    if (tool === "fists") {
      const hurts = this.R.tools.kinds.fists.hurts || {};
      out.hurt = pane ? (out.broke ? (hurts.glass || 0) : Math.round((hurts.glass || 0) / 2)) : hurts.steel || 0;
      if (out.hurt) { p.vitals = { ...p.vitals, health: Math.max(0, p.vitals.health - out.hurt) }; (p.injuries ||= []).push({ type: pane ? "cut hand" : "bruised knuckles", severity: 1, at: this.now, cause: "punching a car" }); }
    }
    if (out.broke) {
      const owner = vehicle.owner || null;
      const off = this.offence(p, "vandalism", { memo: `breaking a window of ${vehicle.plate || "a car"}`, npc: owner ? { id: owner, name: vehicle.ownerName || null } : null,
        vehicle: { id: vehicle.id, plate: vehicle.plate || null, owner }, alarm: out.alarm, x: vehicle.x, z: vehicle.z });
      out.offence = { id: off.id, crime: off.crime, severity: off.severity, alarm: out.alarm };
    }
    this.log("struck_vehicle", { player: pid, vehicle: vehicle.id, pane, broke: out.broke, tool });
    if (p.vitals.health <= 0) this.faint(p, "injury");
    return out;
  }
  //: The city's own collisions use the same harm, court and billing records as a player's.
  //: ``id`` identifies a single impact, so sustained contact/replayed reports cannot bill twice.
  npcCollision({ id, vehicle, target, speed, context = {} }) {
    if (!id || !vehicle?.id || !vehicle.driver || !target?.id || !Number.isFinite(speed) || speed <= 0) throw new CityError("invalid NPC collision");
    const vh = this.harmed(vehicle.id, "vehicle", vehicle.plate || null);
    if (vh.collision?.id === id) return vh.collision;
    if ([...this.billing.bills.values()].some((b) => b.key === `collision:${id}:fine`)) return { id, duplicate: true };
    speed = Math.min(45, speed);
    const driver = this.harmed(vehicle.driver, "person", vehicle.driverName || null);
    driver.account = vehicle.driver; // roster IDs are already stable npc: accounts
    this.ledger.open(driver.account, "resident");
    const evidence = [`Collision report ${id}, ${vehicle.x}, ${vehicle.z}`, "the victim's report"];
    const fine = this.fine(driver, "unsafe_driving", `Unsafe driving: ${vehicle.plate || vehicle.id} hit ${target.name || target.plate || target.id}`, evidence, `collision:${id}:fine`);
    (driver.record ||= []).push({ charge: fine.kind, class: "traffic", outcome: "cited", at: this.now, case: fine.case });
    const bills = [fine.id], damage = [];
    const repair = (car, impact, liable) => {
      const h = this.harmed(car.id, "vehicle", car.plate || null), before = h.condition;
      const d = this.damageVehicle(h, impact, car, `collision ${id}`, car.where || null);
      // A crashed car stays at the impact until towed, even if the bodywork is only dented.
      this.standWrecked(h, car);
      damage.push({ id: car.id, ...d });
      const cost = Math.round((before - d.condition) * this.R.harm.vehicle.repair_per_point);
      if (cost) bills.push(this.billing.issue({ payer: driver.account, payee: "business:dealership", kind: liable ? "liability" : "repair", amount: cost,
        memo: `Collision repair: ${car.plate || car.id}`, at: this.now, due_days: 30, penalties: [Math.round(cost * 0.1)], evidence, key: `collision:${id}:${car.id}:repair` }).id);
    };
    const hurt = (person, impact) => {
      const h = this.harmed(person.id, "person", person.name || null), injury = injuryFor(this.R, { speed: impact, seed: `${id}:${person.id}` });
      this.hurtPerson(h, injury, person, `collision ${id}`);
      if (injury.bill) bills.push(this.billing.issue({ payer: driver.account, payee: "business:hospital", kind: "liability", amount: injury.bill,
        memo: `Collision care: ${person.name || person.id}, ${injury.type}`, at: this.now, due_days: 30, penalties: [], evidence, key: `collision:${id}:${person.id}:care` }).id);
    };
    repair(vehicle, target.kind === "person" ? speed * 0.35 : speed, false);
    if (target.kind === "person") hurt(target, speed);
    else { repair(target, speed, true); if (target.driver) hurt({ ...target, id: target.driver, name: target.driverName }, speed * 0.5); }
    hurt({ ...vehicle, id: vehicle.driver, name: vehicle.driverName }, speed * 0.5);
    const incident = { id, at: { x: vehicle.x, z: vehicle.z, yaw: vehicle.yaw || 0 }, vehicle: { ...vehicle }, target: { ...target }, speed, context: structuredClone(context),
      driver: vehicle.driver, charge: fine.kind, case: fine.case, bills, damage, debt: bills.reduce((sum, id) => sum + this.billing.bills.get(id).amount, 0) };
    // Stored with the vehicle's harm so the full diagnostic survives saving/loading the world.
    vh.collision = this.log("npc_collision", incident);
    return vh.collision;
  }
  //: A collision on the street. ``kind``: "hit_by_car" (a car of the city's hit you), "hit_person"
  //: (your car hit someone), "hit_vehicle" (your car and one of the city's). ``speed``: the
  //: impact in m/s; ``own`` and ``other``: the speeds of your car and the other, for who was at fault
  //: (two cars meeting head on close at both speeds: by the impact alone it was always you).
  cmd_collision(pid, { kind, speed = 0, own = null, npc = null, vehicle = null, other = 0, at = {}, where = null, drove = null, wear = null, second = null, again = false }) {
    const p = this.player(pid);
    speed = Math.max(0, Math.min(45, Number(speed) || 0));
    const place = { x: npc?.x ?? vehicle?.x ?? p.x, z: npc?.z ?? vehicle?.z ?? p.z, yaw: vehicle?.yaw ?? npc?.yaw ?? 0 };
    const out = { kind, speed };
    const mine = p.driving ? this.registry.get(p.driving.vehicle) : null;
    // Your own car keeps what a crash does to it -- its condition, and its body marked where it
    // was struck (``where.mine``) -- until you take it to a mechanic (workshop.mjs: a body repair
    // makes it whole). It is never taken off to a body shop for you.
    // (``level``, ``glass``, ``wide``: what the two bodies' meeting worked out for it -- bodies.mjs
    // meet, crash-effects.mjs carMeets -- kept within what a car's end can be.)
    const zoneOf = (w) => (w && ["front", "rear", "left", "right"].includes(w.zone) ? { zone: w.zone, bias: Math.max(-1, Math.min(1, +w.bias || 0)), at: Math.max(-1, Math.min(1, +w.at || 0)),
      ...(Array.isArray(w.marks) ? { marks: w.marks } : {}), ...(Number.isFinite(+w.level) && w.level !== null && w.level !== undefined ? { level: Math.max(0, Math.min(1, +w.level)), scratched: Boolean(w.scratched), wide: Math.max(0.08, Math.min(1, +w.wide || 1)),
        glass: (Array.isArray(w.glass) ? w.glass : []).filter((g) => ["windscreen", "rear", "left", "right"].includes(g)).slice(0, 4) } : {}) } : null);
    // (One that is not yours keeps it too, with the city's: whoever it belongs to gets it back so.)
    const taken = !mine && drove?.id ? this.harmed(String(drove.id), "vehicle", drove.plate || null) : null;
    if (taken) { taken.model = drove.model || taken.model; taken.shade = drove.shade ?? taken.shade; }
    const damageMine = (v) => {
      const a = mine ? mine.attrs : taken;
      if (!a) return null;
      // (``wear``: each car's own change of speed in it, where that was worked out: a bus hardly feels what ends a hatchback.)
      const d = vehicleDamage(this.R, a.condition ?? 100, Number.isFinite(wear?.mine) ? wear.mine * WEAR : v);
      a.condition = d.condition; a.state = d.state;
      a.damage = damaged(a.damage, zoneOf(where?.mine), { model: a.model, shade: a.shade, speed: v });
      return { ...d, damage: a.damage };
    };
    // (What you ran into is a car of yours as well: it keeps what that did to it, as the one you drive does.)
    const both = second?.id && second.id !== mine?.id ? this.registry.get(String(second.id)) : null;
    if (both?.kind === "vehicle" && both.holder === p.account) {
      const a = both.attrs, d = vehicleDamage(this.R, a.condition ?? 100, Number.isFinite(wear?.other) ? wear.other * WEAR : speed);
      a.condition = d.condition; a.state = d.state; a.damage = damaged(a.damage, zoneOf(where?.other), { model: a.model, shade: a.shade, speed }); out.second = { state: a.state, condition: a.condition };
    }
    const known = (h) => { if (vehicle?.model) { h.model = vehicle.model; h.shade = vehicle.shade ?? h.shade; } return h; };
    if (kind === "hit_by_car") {
      const injury = injuryFor(this.R, { speed, seed: `${pid}:${this.now}` });
      // Killed outright by the seeded draw against the pedestrian fatality curve (injury.mjs:
      // tougher than the average pedestrian); short of that, the band's health.
      injury.risk = pedestrianFatalChance(speed);
      injury.fatal = rng("pedestrian-fatal", pid, this.now)() < injury.risk;
      const lost = injury.fatal ? p.vitals.health : Math.min(p.vitals.health, injury.health);
      p.vitals = { ...p.vitals, health: Math.max(0, p.vitals.health - lost) };
      injury.health = Math.round(lost);
      p.injuries.push({ type: injury.type, severity: injury.severity, at: this.now, cause: `hit by a car at ${Math.round(speed * 2.237)} mph` });
      if (vehicle?.id) { const h = known(this.harmed(vehicle.id, "vehicle", vehicle.plate || null)); out.vehicle = this.damageVehicle(h, speed * 0.35, place, `hit ${p.name}`, { zone: "front" }); }
      out.injury = injury; out.paid_by = "the driver's insurer";
      // You keep going, hurt (injury.mjs: the injury holds your health down while it mends); at
      // nothing it is death, and the hospital revives you.
      if (p.vitals.health <= 0) out.died = this.die(p, `${injury.fatal ? `${injury.type}: ` : ""}hit by a car at ${Math.round(speed * 2.237)} mph`);
    } else if (kind === "hit_person") {
      if (!npc?.id) throw new CityError("nobody hit");
      const h = this.harmed(npc.id, "person", npc.name || null);
      const injury = injuryFor(this.R, { speed, seed: `${npc.id}:${this.now}` });
      const { dead } = this.hurtPerson(h, injury, place, `hit by ${p.name}'s car at ${Math.round(speed * 2.237)} mph`);
      out.injury = injury; out.mine = damageMine(speed * 0.3);
      if (injury.bill) out.bill = this.billing.issue({ payer: p.account, payee: "business:hospital", kind: "liability", amount: injury.bill,
        memo: `${npc.name || "A pedestrian"}'s care: ${injury.type}`, at: this.now, due_days: 30, penalties: [Math.round(injury.bill * 0.1)] }).amount;
      // A crime when it is caught, how grave by what came of it (law.mjs hitPerson); hardly a bump is none.
      if (speed >= 4) out.offence = this.hitPerson(p, npc, { speed, injury, dead, vehicle: mine ? { id: mine.id, plate: mine.attrs?.plate, owner: mine.owner } : null });
    } else if (kind === "hit_vehicle") {
      if (!vehicle?.id) throw new CityError("no car hit");
      const h = known(this.harmed(vehicle.id, "vehicle", vehicle.plate || null));
      out.vehicle = this.damageVehicle(h, speed, place, `hit by ${p.name}'s car`, zoneOf(where?.other), Number.isFinite(wear?.other) ? wear.other * WEAR : speed);
      // (Struck: it stands where it is until it is cleared, whatever its condition.)
      if (speed >= CRASH.dent_ms && !vehicle.parked) this.standWrecked(h, place);
      out.mine = damageMine(speed);
      const H = this.R.harm;
      // Each car's change of speed by the other's share of the two masses (a bus hardly slows,
      // the car it meets takes nearly all of it); you hurt by yours (injury.mjs occupantInjury).
      const mineKg = vehicleKg(this.R, mine?.attrs?.model || mine?.model), otherKg = vehicleKg(this.R, vehicle.model);
      const dvMine = deltaVWith(speed, mineKg, otherKg), dvOther = deltaVWith(speed, otherKg, mineKg);
      const harm = this.occupantHurt(p, dvMine, `a crash into ${vehicle.plate || "a car"} at ${Math.round(speed * 2.237)} mph`);
      if (harm.hurt) { out.hurt = harm.hurt; out.injury = harm.injury; }
      if (harm.died) out.died = harm.died;
      if (vehicle.driver && dvOther >= 2.5) {
        const dh = this.harmed(vehicle.driver, "person", vehicle.driverName || null);
        const di = injuryFor(this.R, { speed: dvOther, seed: `${vehicle.driver}:${this.now}` });
        dh.injuries.push({ type: di.type, severity: di.severity, at: this.now, cause: "a car crash" }); this.note(dh, `in a crash: ${di.type}`);
        out.driverInjury = di;
      }
      // At fault: the faster of the two (a parked or stopped car never is).
      if (speed > 0.5 && Number(other) < (own !== null && Number.isFinite(Number(own)) ? Math.abs(Number(own)) : speed)) {
        const cost = Math.round(out.vehicle.loss * H.vehicle.repair_per_point);
        if (cost) out.bill = this.billing.issue({ payer: p.account, payee: "business:dealership", kind: "liability", amount: cost,
          memo: `Repair of ${vehicle.plate || "a car"} (${out.vehicle.state})`, at: this.now, due_days: 30, penalties: [Math.round(cost * 0.1)] }).amount;
        // At fault in a crash is a citation when it is caught (law.mjs): the other driver, or
        // someone who saw it, reports the plate; driving off makes it a hit and run.
        if (speed >= 3 && !again) { const o = this.offence(p, "hit_vehicle", { memo: `a crash into ${vehicle.plate || "a car"}`, npc: vehicle.driver ? { id: vehicle.driver, name: vehicle.driverName } : null, vehicle: mine ? { id: mine.id, plate: mine.attrs?.plate, owner: mine.owner } : null }); out.offence = { id: o.id, crime: o.crime, severity: o.severity }; }
      }
      if (p.vitals.health <= 0) this.faint(p, "a car crash");
    } else if (kind === "hit_object") {
      // Into a wall, a pole, a thing on the street: your own car's to bear.
      out.mine = damageMine(speed);
      // (Told by Unreal, with what you went through; the page tells of that by itself: occupant_hurt.)
      if (wear) { const harm = this.occupantHurt(p, Math.max(0, Math.min(45, +wear.mine || 0)), `a crash at ${Math.round(speed * 2.237)} mph`); if (harm.hurt) { out.hurt = harm.hurt; out.injury = harm.injury; } if (harm.died) out.died = harm.died; }
    } else throw new CityError("no such collision");
    this.log("collision", { player: pid, kind, speed });
    return { ...out, vitals: p.vitals, injuries: p.injuries.slice(-3) };
  }
  //: Shot at: the hole in it, its glass where that is what was hit, and a little the worse for it.
  cmd_shot_car(pid, { vehicle = null, mark = null, pane = null }) {
    this.player(pid); if (!vehicle?.id || !Array.isArray(mark)) throw new CityError("no car hit");
    const own = this.registry.assets.get(vehicle.id), h = own ? null : this.harmed(vehicle.id, "vehicle", vehicle.plate || null), a = own ? own.attrs : h;
    if (h && vehicle.model) { h.model = vehicle.model; h.shade = vehicle.shade ?? h.shade; }
    a.damage = shotAt(a.damage, mark, pane, { model: a.model, shade: a.shade }); a.condition = Math.max(1, (a.condition ?? 100) - this.R.vehicles.repair.shot); a.state = vehicleState(this.R, a.condition);
    if (h) this.note(h, "shot at");
    return { condition: a.condition };
  }
  //: What a repair shop asks to make a car of yours brand new, and having it done: body, paint, glass and how it goes, there and then.
  repairFor(p, place, vehicle) {
    const a = this.registry.assets.get(vehicle); if (!a || a.kind !== "vehicle" || a.holder !== p.account) throw new CityError("not your car");
    if (a.attrs.serviceBay || this.workOrders?.get(vehicle)?.active) throw new CityError("it is in the repair bay already");
    return { a, quote: repairOf(this.R, { model: a.attrs.model, shade: a.attrs.shade, damage: a.attrs.damage, condition: a.attrs.condition ?? 100, fault: a.attrs.serviceFault || null }) };
  }
  cmd_repair_car(pid, { place, vehicle }) {
    const p = this.player(pid), b = this.bizAt(place?.id); if (!place?.id || !isWorkshop(this.R, place, b)) throw new CityError("no repair shop here");
    const { a, quote } = this.repairFor(p, place, vehicle); if (!quote) throw new CityError("nothing is wrong with it");
    this.payFor(p, [[this.tillOf(place), quote.total]], { kind: "repair", memo: `Repair of ${a.attrs.plate || "your car"}: ${quote.lines.map(([w]) => w.toLowerCase()).join(", ")}` });
    Object.assign(a.attrs, { damage: null, condition: 100, state: "fine", servicedCondition: 100, servicedAt: this.now }); delete a.attrs.serviceFault; delete a.attrs.serviceWork;
    return { total: quote.total, lines: quote.lines };
  }
  //: The online store: anything a shop in the city sells, brought to you wherever you are, at
  //: twice the shop price (rules.json online_store).
  cmd_buy_online(pid, { item, qty = 1 }) {
    const S = this.R.online_store, spec = this.R.items[item];
    if (!spec || spec.parcel || spec.service || S.exclude_needs.includes(spec.needs)) throw new CityError(`${spec?.name || item} is not sold online`);
    if (!Object.values(this.R.stores.kinds).some((k) => k.items?.includes(item))) throw new CityError(`no shop in the city sells ${spec.name.toLowerCase()}`);
    const p = this.player(pid);
    qty = Math.max(1, Math.min(20, qty | 0));
    // (With none of the eight places free it is brought to your vault: eight.mjs.)
    const home = this.bringsHome(p, item, qty), c = this.carry(p);
    if (!home && c.kg + (spec.kg || 0) * qty > c.capacity) throw new CityError(`too heavy to carry: ${c.kg} of ${c.capacity} kg already`);
    if (!home) this.takeUp(p, item, qty, { till: true });
    const here = this.where(p);
    const price = Math.round(spec.price * S.markup * qty * 100) / 100;
    const tax = itemTax(this.R, here.chain, spec, price, this.laws);
    const shop = this.ledger.open(S.payee, "business");
    const paid = this.payFor(p, [[shop, price], [this.treasury(here.city || here.county), tax]], { kind: "purchase", memo: `Online: ${qty > 1 ? qty + " x " : ""}${spec.name}` });
    const into = home ? (p.stored ||= {}) : p.inventory;
    into[item] = (into[item] || 0) + qty;
    this.log("purchase", { player: pid, item, qty, price, store: "online" });
    return { item, qty, price, tax, paid, store: "Online store", carry: this.carry(p), ...(home ? { home } : {}) };
  }
  //: A service booked in the online store (rules.json online_store.services): paid at its own
  //: price, not marked up, to the place that gives it, and had when you get there (cmd_use_booking).
  cmd_book_service(pid, { item, place }) {
    const spec = this.R.items[item];
    if (!spec?.service) throw new CityError(`${spec?.name || item} is not a service`);
    if (!place?.id || !storesAt(this.R, place.keys || []).some((st) => st.items.includes(item))) throw new CityError(`${spec.name.toLowerCase()} is not given there`);
    const p = this.player(pid);
    p.bookings ||= [];
    if (p.bookings.length >= (this.R.online_store.max_bookings || 6)) throw new CityError("you have as many bookings as you can keep: use one first");
    if (spec.needs && this.permits(p, spec.needs) < 1) throw new CityError(this.needsText(spec));
    const [lon, lat] = [place.lon, place.lat];
    const here = lon !== undefined ? jurisdictionAt(this.R, lon, lat, place.county || p.county) : this.where(p);
    const tax = itemTax(this.R, here.chain, spec, spec.price, this.laws);
    const shop = this.ledger.open(`business:${place.id}`, "business");
    const paid = this.payFor(p, [[shop, spec.price], [this.treasury(here.city || here.county), tax]], { kind: "purchase", memo: `Booked: ${spec.name}` });
    const booking = { id: `b${this.now.toString(36)}${p.bookings.length}`, item, place: { id: place.id, x: place.x, z: place.z, name: place.name || null }, at: this.now };
    p.bookings.push(booking);
    this.log("booked", { player: pid, item, place: place.id });
    return { booking, price: spec.price, tax, paid };
  }
  //: Having a booked service, at the place it was booked at.
  cmd_use_booking(pid, { booking }) {
    const p = this.player(pid);
    const i = (p.bookings || []).findIndex((b) => b.id === booking);
    if (i < 0) throw new CityError("no such booking");
    const b = p.bookings[i], spec = this.R.items[b.item];
    if (Math.hypot((p.x ?? 1e9) - b.place.x, (p.z ?? 1e9) - b.place.z) > this.R.stores.reach_m) throw new CityError(`go to ${b.place.name || "the place"} for your ${spec.name.toLowerCase()}`);
    if (spec.workout && p.vitals.stamina < Math.abs(spec.use?.stamina || 0)) throw new CityError("too tired to work out: eat something or rest first");
    p.bookings.splice(i, 1);
    const effect = this.useEffect(p, spec);
    if (spec.grants) this.permit(p, spec.grants, 2);
    if (spec.needs) this.permit(p, spec.needs, -1);
    this.log("service", { player: pid, item: b.item, place: b.place.id });
    return { item: b.item, effect, vitals: p.vitals };
  }
  // ---- the task board -------------------------------------------------------------------------------
  //: Taking a task off the board (one at a time). The board's offers are made in the viewer from
  //: the district (a courier's pickup and drop-off, the Presidio's dead trees, the Marina walk);
  //: the pay is held to the rules'.
  cmd_take_task(pid, { task }) {
    const p = this.player(pid), T = this.R.tasks;
    if (p.task) throw new CityError("finish or drop the task you have first");
    const round = T.rounds?.kinds?.[task?.kind];
    if (!task?.kind || (!T[task.kind] && !round)) throw new CityError("no such task");
    const t = { id: this.id("task"), kind: task.kind, title: String(task.title || (T[task.kind] || round).name || task.kind).slice(0, 120), taken: this.now, progress: 0 };
    if (task.kind === "courier") {
      if (p.delivery) throw new CityError("finish the delivery you have first");
      const C = T.courier, from = task.from, to = task.to;
      if (!from?.id || !to?.id || from.x === undefined || to.x === undefined) throw new CityError("no pickup or address");
      const km = (Math.hypot(from.x - (p.x ?? from.x), from.z - (p.z ?? from.z)) + Math.hypot(to.x - from.x, to.z - from.z)) / 1000;
      t.pay = C.pay_base + Math.round(C.pay_per_km * Math.min(4, km));
      p.delivery = { id: this.id("delivery"), stage: "pickup", task: t.id, from: { id: from.id, name: from.name || null, x: from.x, z: from.z },
        to: { id: to.id, name: to.name || null, x: to.x, z: to.z }, km, pay: t.pay, taken: this.now, due: this.afterReal((C.minutes + C.minutes_per_km * km) * 60_000) };
      t.steps = [`Pick up the order at ${from.name || "the shop"}`, `Deliver it to ${to.name || "the address"}`];
    } else if (task.kind === "forestry") {
      t.pay = T.forestry.pay; t.need = T.forestry.trees; t.felled = []; t.steps = [`Get an axe or a saw (a hardware store, or the online store)`, `Go to ${T.forestry.area.name}`, `Fell ${T.forestry.trees} dead trees there`];
    } else if (task.kind === "sightseeing") {
      t.pay = T.sightseeing.pay; t.visited = []; t.steps = T.sightseeing.stops.map((s) => `Visit ${s.name}`);
    } else if (round) {
      // A round: its stops come with the offer (places round you); the pay is the rules' own.
      const RD = T.rounds, stops = Array.isArray(task.stops) ? task.stops : [];
      if (stops.length < 2 || stops.length > RD.max_stops) throw new CityError("a round has 2 to " + RD.max_stops + " stops");
      const clean = stops.map((s) => ({ name: String(s?.name || "a stop").slice(0, 80), at: [Number(s?.at?.[0]), Number(s?.at?.[1])] }));
      if (clean.some((s) => !Number.isFinite(s.at[0]) || !Number.isFinite(s.at[1]))) throw new CityError("a stop with no place");
      const metres = (a, b) => Math.hypot((a[1] - b[1]) * 88_000, (a[0] - b[0]) * 111_000);
      let km = 0;
      for (let i = 1; i < clean.length; i += 1) km += metres(clean[i - 1].at, clean[i].at) / 1000;
      if (km > 8) throw new CityError("those stops are too far apart for one round");
      t.pay = this.R.money(round.pay_base + round.pay_per_stop * clean.length + RD.pay_per_km * Math.min(4, km));
      t.stops = clean; t.ordered = Boolean(round.ordered); t.visited = []; t.km = km;
      t.steps = clean.map((s) => `${round.verb ? `${round.verb} ` : ""}${s.name}`);
    } else throw new CityError("no such task");
    p.task = t;
    return { task: t, delivery: p.delivery };
  }
  cmd_cancel_task(pid) {
    const p = this.player(pid);
    if (!p.task) throw new CityError("no task");
    if (p.task.kind === "courier" && p.delivery?.task === p.task.id) { if (p.delivery.stage === "carry") take(p.inventory, "parcel", 1); p.delivery = null; }
    p.task = null;
    return {};
  }
  //: The courier's pickup: the order handed over at the shop.
  cmd_collect_delivery(pid) {
    const p = this.player(pid), d = p.delivery;
    if (!d || d.stage !== "pickup") throw new CityError("nothing to pick up");
    if (Math.hypot((p.x ?? 1e9) - d.from.x, (p.z ?? 1e9) - d.from.z) > this.R.tasks.courier.reach_m) throw new CityError("this is not the shop");
    const c = this.carry(p);
    if (c.kg + this.R.items.parcel.kg > c.capacity) throw new CityError("you cannot carry the order: put something down");
    this.takeUp(p, "parcel");
    d.stage = "carry";
    p.inventory.parcel = (p.inventory.parcel || 0) + 1;
    if (p.task?.id === d.task) p.task.progress = 1;
    return { delivery: d };
  }
  //: A stop on the Marina walk reached.
  //: A stop reached: on the Marina walk, or on a round (in turn, where its stops are ordered).
  cmd_task_visit(pid, { stop }) {
    const p = this.player(pid), t = p.task, T = this.R.tasks;
    const round = T.rounds?.kinds?.[t?.kind];
    if (t?.kind !== "sightseeing" && !round) throw new CityError("not on a walk or a round");
    const stops = round ? t.stops : T.sightseeing.stops, reach = round ? T.rounds.reach_m : T.sightseeing.reach_m;
    const i = stop | 0, s = stops[i];
    if (!s) throw new CityError("no such stop");
    if (round && t.ordered && i !== t.visited.length) throw new CityError(`first: ${t.steps[t.visited.length]}`);
    const m = Math.hypot(((p.lon ?? 0) - s.at[1]) * 88_000, ((p.lat ?? 0) - s.at[0]) * 111_000);
    if (m > reach * 1.5) throw new CityError(`${s.name} is ${Math.round(m)} m away`);
    if (!t.visited.includes(i)) t.visited.push(i);
    t.progress = t.visited.length;
    if (t.visited.length >= stops.length) return { ...this.payTask(p), visited: t.visited };
    return { visited: t.visited, task: t };
  }
  payTask(p) {
    const t = p.task, payer = this.ledger.open(`business:task:${t.kind}`, "business");
    this.ledger.mint(payer, t.pay, "npc_income", { at: this.now, memo: t.title });
    this.ledger.transfer(payer, p.account, t.pay, { kind: "gig", memo: t.title, at: this.now });
    this.log("task_done", { player: p.id, kind: t.kind, pay: t.pay });
    p.task = null;
    return { done: true, pay: t.pay, title: t.title, balance: this.ledger.balance(p.account) };
  }
  // ---- a shift's work ------------------------------------------------------------------------------
  //: The task in front of you started (you are at its spot) and finished (after its time there).
  cmd_task(pid, { done = false }) {
    const p = this.player(pid);
    const task = p.clocked?.task;
    if (!task) throw new CityError("no task right now");
    const reach = this.R.work_tasks.task_reach_m * 2;
    if (task.x !== undefined && Math.hypot((p.x ?? 1e9) - task.x, (p.z ?? 1e9) - task.z) > reach) throw new CityError(`${task.label.toLowerCase()}: go to the spot first`);
    if (!done) { task.started = this.now; return { task }; }
    if (!task.started || this.now - task.started < task.seconds * 800) throw new CityError("not finished yet: keep at it");
    const [lo, hi] = task.tip;
    const tip = this.R.money(Math.round(lo + (hi - lo) * ((hash(task.id) % 1000) / 1000)));
    if (tip > 0) {
      const shop = this.ledger.open(p.job.employer, "business");
      this.ledger.mint(shop, tip, "npc_income", { at: this.now, memo: "tips" });
      this.earnCash(shop, p, tip, { kind: "tip", memo: task.label });
    }
    return { tip, ...this.taskDone(p) };
  }
  //: The task in front of you done: it counts for the wages and what you know, and the next is on its way.
  taskDone(p) {
    const c = p.clocked;
    c.done = (c.done || 0) + 1;
    c.tasks_total = (c.tasks_total || 0) + 1;
    (p.experience ||= {})[p.job.role] = (p.experience[p.job.role] || 0) + 1;
    c.last_act = c.task?.act || null;
    c.task = null;
    c.next_task = this.now + this.taskGap(p);
    return { done: c.tasks_total };
  }
  taskGap(p) {
    const [a, b] = this.R.work_tasks.every_s;
    return (a + (b - a) * ((hash(`${p.id}:${p.clocked?.tasks_total || 0}`) % 1000) / 1000)) * 1000;
  }
  nextTask(p) {
    const c = p.clocked;
    if (!c || c.task || this.now < (c.next_task || 0)) return;
    if (c.portal) return;   // (in the kitchen or the bay, the game is the work: careers.mjs)
    const n = (c.tasks_total || 0) + (c.skipped || 0);
    const t = taskFor(p.job.role, (hash(`${p.id}:${c.since}:${n}`) % 1000) / 1000, c.can || null, c.last_act || null);
    if (!t) return;
    const spot = c.spots?.[t.act] || c.spots?.[t.where] || c.spots?.counter || null;
    c.task = { id: `${p.id}:${c.since}:${n}`, ...t, x: spot?.x, z: spot?.z, since: this.now };
  }

  // ---- errands -------------------------------------------------------------------------------------
  //: A neighbour's errand: what they want from the shops, and where to bring it.
  cmd_take_errand(pid, { to, items }) {
    const p = this.player(pid);
    const E = this.R.errands;
    if (p.errand) throw new CityError("finish the errand you have first");
    if (!Array.isArray(items) || !items.length || items.length > 3 || !items.every((i) => E.items.includes(i))) throw new CityError("that is not an errand anyone asks for");
    if (!to?.id || to.x === undefined) throw new CityError("no address");
    const metres = p.x === undefined ? 600 : Math.hypot(to.x - p.x, to.z - p.z);
    const km = Math.min(E.distance_m[1] * 1.6, Math.max(E.distance_m[0] * 0.5, metres)) / 1000;
    p.errand = { id: this.id("errand"), to: { id: to.id, name: to.name || null, x: to.x, z: to.z, who: to.who || null }, items: [...items], km,
      fee: E.fee_base + Math.round(E.fee_per_km * km), taken: this.now };
    return { errand: p.errand };
  }
  cmd_deliver_errand(pid) {
    const p = this.player(pid);
    const e = p.errand;
    if (!e) throw new CityError("no errand to finish");
    if (Math.hypot((p.x ?? 1e9) - e.to.x, (p.z ?? 1e9) - e.to.z) > this.R.errands.reach_m) throw new CityError("this is not the address");
    const need = {};
    for (const i of e.items) need[i] = (need[i] || 0) + 1;
    const missing = Object.entries(need).filter(([i, n]) => !((p.inventory[i] || 0) >= n)).map(([i]) => this.R.items[i].name.toLowerCase());
    if (missing.length) throw new CityError(`still to buy: ${missing.join(", ")}`);
    let spent = 0;
    for (const [i, n] of Object.entries(need)) { take(p.inventory, i, n); spent += this.R.items[i].price * n; if (p.hands === i && !p.inventory[i]) p.hands = null; }
    const here = this.where(p);
    const back = spent + salesTax(this.R, here.chain, spent, "taxable", this.laws);
    const pay = back + e.fee;
    this.ledger.mint("business:residents", pay, "npc_income", { at: this.now, memo: "an errand paid for" });
    this.ledger.transfer("business:residents", p.account, pay, { kind: "gig", memo: `Errand for ${e.to.who || e.to.name || "a neighbour"}`, at: this.now });
    p.errand = null;
    return { pay, reimbursed: back, fee: e.fee };
  }
  cmd_cancel_errand(pid) { const p = this.player(pid); if (!p.errand) throw new CityError("no errand"); p.errand = null; return {}; }

  // ---- homes: buying and renting -------------------------------------------------------------------
  //: A listing checked against the market: that it is listed this week, and its price.
  checkListing(listing) {
    if (!listing?.home || !listing.type || !(listing.sqft > 0)) throw new CityError("no such listing");
    if (this.market.taken.has(listing.home)) throw new CityError("that home is taken");
    const week = Math.floor(this.time.day / 7);
    const rate = this.R.housing.listing_rate[listing.type];
    const roll = rngOnce(listing.home, "listed", week);
    const kind = roll < rate.sale ? "sale" : roll < rate.sale + rate.rent ? "rent" : null;
    if (kind !== listing.kind) throw new CityError("that home is no longer listed");
    const hood = neighbourhoodAt(this.R, listing.lon, listing.lat, listing.county);
    const prices = homePrices(this.R, { id: listing.home, sqft: listing.sqft, type: listing.type }, hood);
    return { price: this.R.money(kind === "sale" ? prices.sale : prices.rent), hood };
  }
  homeAsset(listing, price) {
    const id = `home:${listing.home}`;
    if (!this.registry.assets.has(id)) {
      this.registry.register(id, "home", "business:landlords", { building: listing.building, label: listing.label, address: listing.address, type: listing.type,
        beds: listing.beds, sqft: listing.sqft, x: listing.x, z: listing.z, lon: listing.lon, lat: listing.lat, county: listing.county || null, assessed: price }, this.now);
    }
    return this.registry.get(id);
  }
  //: Buying a home on the market: outright, or with a mortgage (20% down and the closing costs
  //: now; a payment every 30 days). The seller pays the transfer taxes; the assessed value
  //: becomes the price (Proposition 13). You move in.
  cmd_buy_home(pid, { listing, mortgage = true }) {
    const p = this.player(pid);
    if (listing?.kind !== "sale") throw new CityError("that home is for rent");
    const { price } = this.checkListing(listing);
    const here = jurisdictionAt(this.R, listing.lon, listing.lat, listing.county);
    const a = this.homeAsset(listing, price);
    if (a.owner !== "business:landlords") throw new CityError("its owner is not selling");
    // The mortgage is this buyer's: a banker's pre-approved rate, or the online lender's (credit.mjs).
    let terms = mortgageTerms(this.R, price);
    if (mortgage && this.ledger.balance(p.account) >= terms.upfront) terms = this.mortgageFor(p, price);
    const upfront = mortgage ? terms.upfront : price + terms.closing;
    if (this.ledger.balance(p.account) < upfront) throw new CityError(`you need ${this.R.fmt(upfront)} ${mortgage ? "for the down payment and closing" : "to buy it outright"}`);
    if (mortgage) this.ledger.mint(p.account, terms.loan, "external_trade", { at: this.now, memo: `mortgage on ${a.attrs.address || a.id}` });
    this.ledger.transfer(p.account, "business:bank", terms.closing, { kind: "closing", memo: a.id, at: this.now });
    this.registry.sell(a.id, "business:landlords", p.account, price, { at: this.now });
    const t = transferTax(this.R, here.chain, price);
    this.ledger.pay("business:landlords", [[this.treasury(here.county), t.county], [this.treasury(here.city || here.county), t.city]], { kind: "transfer_tax", memo: a.id, at: this.now });
    a.attrs.assessed = price; a.attrs.bought = this.now; a.attrs.price = price;
    if (mortgage) p.mortgages = [...(p.mortgages || []), { home: a.id, loan: terms.loan, owed: terms.loan, monthly: terms.monthly, rate: terms.rate, next: this.now + 30 * DAY, missed: 0 }];
    this.market.taken.add(listing.home);
    // Everything you keep at home comes with you (homes.mjs); the place you rented is given up.
    const moved = this.moveIn(p, a);
    if (p.lease) this.endLease(p, "moved");
    this.log("home", { player: pid, home: a.id, price, mortgage });
    return { home: slim(a), price, moved, terms: mortgage ? terms : null, transfer_tax: t };
  }
  //: Renting a home on the market: a month ahead and a month's deposit; rent every 30 days.
  cmd_rent_home(pid, { listing }) {
    const p = this.player(pid);
    if (listing?.kind !== "rent") throw new CityError("that home is for sale");
    const { price: rent } = this.checkListing(listing);
    const L = this.R.housing.lease;
    const a = this.homeAsset(listing, 0);
    if (a.owner !== "business:landlords" || a.custody !== "owner") throw new CityError("it is let already");
    const deposit = rent * L.deposit_months;
    if (this.ledger.balance(p.account) < rent + deposit) throw new CityError(`you need ${this.R.fmt(rent + deposit)}: the first month and a deposit`);
    if (p.lease) this.endLease(p, "moved");
    this.ledger.transfer(p.account, "business:landlords", deposit, { kind: "deposit", memo: a.id, at: this.now });
    const moved = this.lease(p, a, { rent, deposit, paid: rent });
    this.market.taken.add(listing.home);
    return { home: slim(a), rent, deposit, moved };
  }
  //: Selling a home you own back into the market at its value now; the mortgage is paid off from
  //: the price, and you pay the transfer taxes.
  //: (Sold from under you with no other home of yours to go to, only when told so: ``leave``.)
  cmd_sell_home(pid, { home, leave = false }) {
    const p = this.player(pid);
    const a = this.registry.get(home);
    if (a.owner !== p.account || a.kind !== "home") throw new CityError("not your home");
    const other = this.registry.owned(p.account, "home").find((x) => x.id !== a.id && x.custody === "owner");
    const living = p.home?.room === a.id;
    if (living && !other && !leave && !eightOn(this.R) && Object.keys(p.stored || {}).length + this.putUp(p).length) throw new CityError("you live there and have no other home: only what fits your inventory would come with you");
    const hood = neighbourhoodAt(this.R, a.attrs.lon, a.attrs.lat, a.attrs.county);
    const price = this.R.money(homePrices(this.R, { id: a.id.slice(5), sqft: a.attrs.sqft, type: a.attrs.type }, hood).sale);
    const here = jurisdictionAt(this.R, a.attrs.lon, a.attrs.lat, a.attrs.county);
    const t = transferTax(this.R, here.chain, price);
    this.ledger.mint("business:landlords", price, "external_trade", { at: this.now, memo: "buyer's funds" });
    this.registry.sell(a.id, p.account, "business:landlords", price, { at: this.now });
    this.ledger.pay(p.account, [[this.treasury(here.county), t.county], [this.treasury(here.city || here.county), t.city]], { kind: "transfer_tax", memo: a.id, at: this.now });
    const m = (p.mortgages || []).find((x) => x.home === a.id);
    if (m) { this.ledger.burn(p.account, Math.min(m.owed, this.ledger.balance(p.account)), "system_fee", { at: this.now, memo: "mortgage paid off" }); p.mortgages = p.mortgages.filter((x) => x !== m); }
    this.market.taken.delete(a.id.slice(5));
    if (!living) return { price, transfer_tax: t };
    if (other) return { price, transfer_tax: t, moved: this.moveIn(p, other) };
    p.home = null;
    return { price, transfer_tax: t, ...this.clearHome(p) };
  }
  //: Each 30 days: the mortgage payment billed; missed ones counted, and at the limit, foreclosure.
  //: And the rent (homes.mjs rentStep).
  housingMonth(p) {
    const gone = this.awayStep(p);
    for (const m of p.mortgages || []) {
      // (Away from the game, no payment falls overdue: homes.mjs awayStep.)
      m.next += gone.skip;
      if (gone.away) for (const b of this.billing.open(p.account)) if (b.kind === "mortgage" && b.memo.endsWith(m.home)) b.due += gone.since;
      while (this.now >= m.next) {
        const interest = Math.round(m.owed * (m.rate ?? this.R.housing.mortgage.rate) / 12);
        m.owed = Math.max(0, m.owed + interest - m.monthly);
        this.billing.issue({ payer: p.account, payee: "business:bank", kind: "mortgage", amount: m.monthly, memo: `Mortgage payment, ${m.home}`, at: m.next, due_days: 15, penalties: [Math.round(m.monthly * 0.05)], key: `mortgage:${m.home}:${m.next}` });
        m.next += 30 * DAY;
      }
      m.missed = this.billing.open(p.account).filter((b) => b.kind === "mortgage" && b.memo.endsWith(m.home) && this.now > b.due).length;
      if (m.missed >= this.R.housing.mortgage.missed_to_foreclose) {
        const a = this.registry.get(m.home);
        if (a.owner === p.account) this.registry.gift(a.id, p.account, "business:bank", this.now);
        for (const b of this.billing.open(p.account)) if (b.kind === "mortgage" && b.memo.endsWith(m.home)) this.billing.dismiss(b.id, this.now, "foreclosed");
        p.mortgages = p.mortgages.filter((x) => x !== m);
        if (p.home?.room === m.home) this.evict(p, "foreclosed");
        this.log("foreclosure", { player: p.id, home: m.home });
      }
    }
    this.rentStep(p, gone);
  }

  // ---- the party's own measures ---------------------------------------------------------------
  cmd_propose(pid, { key, value }) {
    const spec = this.R.initiatives.adjustable[key];
    if (!spec) throw new CityError("that is not something a measure can change");
    if (!(value >= spec.min && value <= spec.max)) throw new CityError(`${spec.label} must be between ${spec.min} and ${spec.max}`);
    this.player(pid);
    const m = { id: this.id("measure"), key, value, label: spec.label, by: pid, at: this.now, closes: this.now + this.R.initiatives.vote_minutes * 60_000, votes: { [pid]: true }, status: "open" };
    this.measures.set(m.id, m);
    return { measure: m };
  }
  cmd_vote(pid, { measure, yes }) {
    const m = this.measures.get(measure);
    if (!m || m.status !== "open") throw new CityError("no open measure");
    this.player(pid);
    m.votes[pid] = Boolean(yes);
    return { measure: m };
  }
  tally(m) {
    const voters = Object.keys(m.votes).length, yes = Object.values(m.votes).filter(Boolean).length;
    const quorum = voters >= Math.max(1, Math.ceil(this.players.size * this.R.initiatives.quorum_share));
    m.status = quorum && yes / voters > this.R.initiatives.pass_share ? "passed" : "failed";
    if (m.status === "passed") this.laws[m.key] = m.value;
    this.log("measure", { measure: m.id, status: m.status, key: m.key, value: m.value });
    return m;
  }

  // ---- time -----------------------------------------------------------------------------------
  //: The world brought up to ``now``: pay for work, rent, notices for bills gone unpaid, property
  //: tax at its installments, rent from tenants, cars the police found, parking run out, votes.
  step(now) {
    const before = this.time;
    this.now = Math.max(this.now, now);
    const t = this.time;
    for (const p of this.players.values()) {
      this.payWork(p);
      if (!p.vitals) { p.vitals = newVitals(this.R, this.now); p.inventory = p.inventory || {}; p.worn = p.worn || {}; }
      p.vitals = vitalsStep(this.R, p.vitals, this.now, this.vitalsContext(p));
      if (p.vitals.health <= 0) this.faint(p, p.vitals.stamina <= 0 ? "exhaustion" : "illness");
      if (p.counter && this.now >= p.counter.due) this.counterLands(p, true);
      if (p.clocked) this.nextTask(p);
      this.housingMonth(p);
      // Parking: a meter run out is a ticket an hour; three unpaid and the car is towed.
      for (const [vid, spot] of Object.entries(p.parked)) {
        // (One charged as it leaves is paid to the meter's limit: ticketed past that.)
        const until = spot.auto ? spot.since + this.meterLimitMs() : spot.paid_until;
        if (!spot.metered || this.now < until + 3_600_000 * (spot.tickets + 1)) continue;
        spot.tickets += 1;
        const owner = this.registry.get(vid).owner;
        this.billing.issue({ payer: owner, payee: "authority:sfmta", kind: "parking", amount: this.R.enforcement.parking.expired_meter,
          memo: `Expired meter, plate ${this.registry.get(vid).attrs.plate}`, at: this.now, due_days: this.R.enforcement.notice_due_days,
          penalties: [this.R.enforcement.parking.expired_meter], evidence: ["parking control officer"] });
        if (spot.tickets >= this.R.enforcement.parking.tow_after_unpaid && this.registry.get(vid).custody === "owner") {
          this.registry.impound(vid, "authority:sfmta", "unpaid parking", this.now);
          this.billing.issue({ payer: owner, payee: "authority:sfmta", kind: "tow", amount: this.R.enforcement.parking.tow_fee + this.R.enforcement.parking.storage_per_day,
            memo: "Tow and a day's storage", at: this.now, due_days: 7, penalties: [this.R.enforcement.parking.storage_per_day * 7] });
          delete p.parked[vid];
        }
      }
    }
    for (const a of this.registry.assets.values()) {
      if (a.recover_at && this.now >= a.recover_at && a.custody === "stolen") { this.registry.recover(a.id, "police", this.now); delete a.recover_at; this.log("recovered", { asset: a.id }); }
      if (["loan", "lease"].includes(a.custody) && a.until && this.now > a.until && a.kind !== "room" && a.kind !== "home") this.registry.giveBack(a.id, a.holder, this.now);
      if ((a.kind === "building" || a.kind === "home") && a.owner.startsWith("player:")) this.buildingYear(a, before, t);
    }
    // Public works mend what was broken, after a while.
    for (const [key, d] of this.damage) {
      if (d.change) { if (this.now >= (d.mend_at || 0)) this.damage.delete(key); continue; }
      const hours = this.R.damage.repair_hours[d.archetype] ?? this.R.damage.repair_hours.default;
      if (d.broken ? this.now - d.broken > hours * 3_600_000 : this.now - d.last > DAY) this.damage.delete(key);
    }
    for (const b of this.billing.bills.values()) {
      if (b.hearing && this.now >= b.hearing && b.status === "open") {
        if (b.evidence.length < this.R.enforcement.contest.dismissed_without) this.billing.dismiss(b.id, this.now, "not enough evidence at the hearing");
        else b.hearing_held = true;
        delete b.hearing; this.contestHeard?.(b);
      }
    }
    this.billing.sweep(this.now);
    this.enterpriseStep();   // businesses' hours, court dates, summonses, offers (enterprise.mjs)
    for (const m of this.measures.values()) if (m.status === "open" && this.now >= m.closes) this.tally(m);
    this.lastStep = this.now;
  }
  //: A player's building: its tenants' rent each day, and the property tax bills when they fall due.
  buildingYear(a, before, t) {
    const days = Math.floor((this.now - (a.attrs.rent_paid_to || this.now)) / DAY);
    if (days >= 1 && a.kind === "building") {
      const rent = Math.round(a.attrs.assessed * this.R.real_estate.rent_yield / 365 * days);
      this.ledger.mint(a.owner, rent, "npc_income", { at: this.now, memo: `rent, ${a.attrs.name || a.id}` });
      a.attrs.rent_paid_to += days * DAY;
    }
    for (const inst of this.R.taxes.property.installments) {
      const crossed = before.month !== t.month && t.month === inst.due_month || (before.day < t.day && t.month === inst.due_month && t.date === inst.due_day);
      const key = `property:${a.id}:${t.year}:${inst.due_month}`;
      if (!crossed) continue;
      const here = jurisdictionAt(this.R, a.attrs.lon, a.attrs.lat, a.attrs.county);
      const tax = propertyTax(this.R, here.chain, a.attrs.assessed);
      this.billing.issue({ payer: a.owner, payee: this.treasury(here.county), kind: "property_tax", amount: Math.round(tax.total * inst.share),
        memo: `Property tax installment, ${a.attrs.name || a.id}`, at: this.now, due_days: 40, penalties: [Math.round(tax.total * inst.share * this.R.taxes.property.late_penalty)], key });
    }
  }
  //: A year's taxes on a wage, for the panel: what is withheld and what it comes to.
  taxSummary(pid) {
    const p = this.player(pid);
    const it = incomeTax(this.R, p.ytd.wages), pt = payrollTax(this.R, p.ytd.wages);
    return { year: p.ytd.year, wages: p.ytd.wages, withheld: p.ytd.withheld, income: it, payroll: pt };
  }
  metrics() {
    return { players: this.players.size, supply: this.ledger.supply(), bills: [...this.billing.bills.values()].filter((b) => b.status === "open").length,
      assets: this.registry.assets.size, laws: { ...this.laws }, measures: [...this.measures.values()].filter((m) => m.status === "open").length };
  }

  // ---- what a party sees, and saving ----------------------------------------------------------
  toJSON() {
    return { v: 1, seed: this.seed, now: this.now, seq: this.seq, ledger: this.ledger.toJSON(), billing: this.billing.toJSON(),
      registry: this.registry.toJSON(), players: [...this.players.values()], offers: [...this.offers.values()],
      measures: [...this.measures.values()], laws: this.laws, items: [...this.items.values()], found: [...this.found],
      damage: [...this.damage.values()], market: { taken: [...this.market.taken] }, businessInteriors: [...this.businessInteriors], homeInteriors: [...this.homeInteriors], harm: [...this.harm.values()], workOrders: [...this.workOrders], workshopStock: [...this.workshopStock], enterprise: this.enterpriseJSON(), kitchens: this.kitchenJSON() };
  }
  static fromJSON(R, o) {
    const w = new CityWorld(R, { now: o.now, seed: o.seed });
    w.seq = o.seq || 0;
    w.ledger = Ledger.fromJSON(o.ledger);
    w.billing = Billing.fromJSON(o.billing, w.ledger);
    w.registry = Registry.fromJSON(o.registry, w.ledger);
    w.players = new Map((o.players || []).map((p) => [p.id, p]));
    w.offers = new Map((o.offers || []).map((x) => [x.id, x]));
    w.measures = new Map((o.measures || []).map((x) => [x.id, x]));
    w.laws = o.laws || {};
    w.items = new Map((o.items || []).map((x) => [x.id, x]));
    w.found = new Set(o.found || []);
    // (Books from before docs/148 may hold a room's furniture pushed about: it stands where its room has it.)
    w.damage = new Map((o.damage || []).filter((d) => d.kind !== "furniture").map((d) => [d.key, d]));
    w.market = { taken: new Set(o.market?.taken || []) };
    w.harm = new Map((o.harm || []).map((h) => [h.id, h]));
    w.homeInteriors = new Map(o.homeInteriors || []);
    w.businessInteriors = new Map(o.businessInteriors || []);
    w.enterpriseLoad(o.enterprise);
    w.kitchenLoad(o.kitchens);
    w.workOrders = new Map(o.workOrders || []);
    w.workshopStock = new Map(o.workshopStock || []);
    for (const p of w.players.values()) {
      // Saved before bodies and bags: what was bought is carried.
      if (!p.vitals) p.vitals = newVitals(R, o.now);
      if (!p.inventory) { p.inventory = {}; for (const [k, n] of Object.entries(p.goods || {})) if (R.items[k]) p.inventory[k] = n; delete p.goods; }
      p.worn = p.worn || {};
      p.injuries = p.injuries || [];
    }
    w.homesLoad();
    for (const p of w.players.values()) w.settlePlaces(p);
    return w;
  }
}

const COMMANDS = new Set(["join", "status", "take_job", "quit_job", "clock_in", "clock_out", "buy", "give_money",
  "buy_vehicle", "offer", "accept", "decline", "return", "take", "drive", "park", "pay_meter", "refuel", "get_fastrak", "set_flex",
  "toll", "lane", "speed_camera", "pay_bill", "contest", "buy_building", "sell_building", "propose", "vote",
  "use", "drop", "settle_item", "pick_up", "give_item", "exert", "hurt", "rest", "board", "alight", "take_delivery", "deliver", "cancel_delivery",
  "hold", "stow", "strike", "task", "take_errand", "deliver_errand", "cancel_errand", "buy_home", "rent_home", "end_lease", "sell_home",
  "strike_person", "strike_vehicle", "hit_back", "shove", "labour", "drop_nail", "move_item", "collision", "shot_car", "repair_car", "crash_cleared", "npc_treated", "world_change", "buy_online", "take_task", "cancel_task", "collect_delivery", "task_visit", "throw", "checkout", "take_ground", "book_service", "use_booking",
  ...HIRING_COMMANDS, ...RACING_COMMANDS, ...WALLET_COMMANDS, ...ENTERPRISE_COMMANDS, ...MESSAGE_COMMANDS, ...COMMERCE_COMMANDS, ...HOME_INTERIOR_COMMANDS, ...CREDIT_COMMANDS, ...SOCIAL_COMMANDS, ...KITCHEN_COMMANDS, ...REFUSE_COMMANDS, ...WORKSHOP_COMMANDS, ...SHOPPING_COMMANDS, ...BREAK_IN_COMMANDS, ...GLASS_COMMANDS, ...ARMS_COMMANDS, ...ROBBERY_COMMANDS, ...CONTACT_COMMANDS, ...CLOTHES_COMMANDS, ...BAG_COMMANDS, ...FAVOUR_COMMANDS, ...CONFRONT_COMMANDS, ...HOME_COMMANDS, ...EIGHT_COMMANDS, ...ANIMAL_COMMANDS, ...LAW_COMMANDS, ...HOSPITAL_COMMANDS, ...INJURY_COMMANDS, ...PHONE_COMMANDS, ...CAREER_COMMANDS, ...WORK_COMMANDS]);
export const PLAYER_COMMANDS = [...COMMANDS];
//: The Kerbcard and the cash on you: what you buy is paid by, what tips and sales pay into (wallet.mjs).
installWallet(CityWorld, CityError);
installEnterprise(CityWorld, CityError);
//: Crime and getting caught: offences kept until a camera, an officer or a witness's call brings them in (law.mjs).
installLaw(CityWorld, CityError);
installCommerce(CityWorld, CityError);
installHomeInteriors(CityWorld, CityError);
//: Borrowing: the credit score, the bankers and the loans (credit.mjs).
installCredit(CityWorld, CityError);
//: Who you know, and your own account of yourself (social.mjs).
installSocial(CityWorld, CityError);
//: Pets: taking one in, feeding it, where it is to be, hurt and healed (animals.mjs).
installAnimals(CityWorld, CityError, { storesAt });
//: Restaurants' kitchens: the line, the pantry, the lab (kitchen.mjs).
installKitchen(CityWorld, CityError);
installWorkshop(CityWorld, CityError);
//: Shopping in person: baskets, shelves and the tills (shopping.mjs).
installShopping(CityWorld, CityError);
//: Your own stay in hospital when you are carried there (hospital.mjs).
installHospital(CityWorld, CityError);
//: Hurt and healing, dying and revived, treated at a clinic, held in custody (injury.mjs).
installInjury(CityWorld, CityError);
//: The carts, the litter cans and what is in them, emptied on the streets' runs (refuse.mjs).
installRefuse(CityWorld, CityError, { things: (w) => (w._things ||= new Things(w.R, { seed: w.seed })) });
//: Your home: found for how you want to play, its rent, what you keep there, losing it (homes.mjs).
installHomes(CityWorld, CityError);
//: The eight places about you and the vault at home, in Unreal (eight.mjs).
installEight(CityWorld, CityError);
//: Favours asked of the city's people: weighed, done, and what they cost them (npc-favours.mjs).
installFavours(CityWorld, CityError);
installConfront(CityWorld, CityError);
//: Working lives: hours, ladders, milestones, in at the door as an employee (careers.mjs).
installCareers(CityWorld, CityError);

function take(inv, item, n) { inv[item] = (inv[item] || 0) - n; if (inv[item] <= 0) delete inv[item]; }
//: The hands let go of what is no longer carried.
function handsCheck(p) { if (p.hands && !(p.inventory[p.hands] > 0)) p.hands = null; }
//: The notices that can be contested.
export const CITATIONS = ["speed_camera", "speeding", "hov_violation", "theft", "parking", "toll_evasion"];
//: Messages last: they wrap the world's and the enterprise's methods that speak (messages.mjs).
installMessages(CityWorld, CityError, { citations: CITATIONS });
installHiring(CityWorld, CityError);
//: Trials by jury, held in the messages (trial.mjs): the verdict is the jurors', the sentence the judge's.
installTrials(CityWorld, CityError, { chargeClass, applyOutcome: (w, p, c, outcome, absent) => w.decide(p, c, absent, outcome) });
//: A moving violation's witness: a camera that had the car in view, or a patrol car near.
function seenBy(w) { return Boolean(w && (w.kind === "camera" || w.kind === "police") && w.id); }
function evidenceOf(w) { return w.kind === "police" ? "patrol officer" : "camera"; }
function pick(o, keys) { const out = {}; for (const k of keys) if (o && o[k] !== undefined && o[k] !== null) out[k] = o[k]; return out; }
function slim(a) { return { id: a.id, kind: a.kind, owner: a.owner, holder: a.holder, custody: a.custody, attrs: a.attrs }; }
function plate(id) {
  let h = 0; for (const c of id) h = (h * 33 + c.charCodeAt(0)) >>> 0;
  const L = "ABCDEFGHJKLMNPRSTUVWXYZ";
  return `${1 + (h % 9)}${L[(h >>> 4) % L.length]}${L[(h >>> 9) % L.length]}${L[(h >>> 14) % L.length]}${String((h >>> 3) % 1000).padStart(3, "0")}`;
}
//: The phone's asks (phone-world.mjs): a taxi called from Maps, another player's listing bought, money by day. Last: it writes to messages.
installPhone(CityWorld, CityError);
//: Crime said to the rest of the city (crime.mjs): what a command emitted comes back with its answer.
//: Breaking in, once the bar has been won or lost (break-in.mjs).
installBreakIn(CityWorld, CityError);
//: Broken panes: the hole, the cuts, boarded and whole again (glass.mjs).
installGlass(CityWorld, CityError);
installArms(CityWorld, CityError);
installRobbery(CityWorld, CityError);
//: The known faces: what they offer, and their messages (contacts.mjs).
installContacts(CityWorld, CityError);
//: The work button: what your hands do, and what a shift hands out (work-acts.mjs).
installWork(CityWorld, CityError);
installCrime(CityWorld);
installRacing(CityWorld, CityError);
//: What you have on, and the bag you shop with (clothes.mjs, bags.mjs): last, they read what every command left.
installClothes(CityWorld, CityError);
installBags(CityWorld, CityError);
//: Attributes, skills and what they change (abilities.mjs): last, they read what every command came to.
installAbilities(CityWorld);
