// The shop floor you walk (the page's half of shopping.mjs): the products drawn on the shelves are
// the shop's stock -- walk up to one, G takes it into your basket (and it is gone from the shelf
// for everyone); a basket or a cart from by the door; pay at a staffed lane while its cashier is
// on, or at a self-checkout; walk out with unpaid things and the basket stays at the door. And
// the other shoppers in the room are walked the same way (npc-steer.mjs): a few shelves each,
// then in line at a till, round one another and round you. One out on their household's shopping
// (pantry.mjs: the list, and a cart, a basket or their hands) takes a cart or a basket by the door,
// goes along the shelves for what is on it -- each thing taken off the shelf, into the cart -- and
// pays at the lane with the shortest line, puts the basket back and goes out; the staff stocking
// the shelves put back what they took.
//
// The page makes one (view.mjs) and tells it what the room is (``room``: a fitted shop room's
// plan and frame; ``fitted``: a fitted interior, its stock and tills registered by the hooks).
// Coordinates: the page's (x, z); a room's plan is x across from its middle, z in from its front
// (``F.at(z, x)`` to the page, ``F.local(x, z)`` back).

import { lanePoints } from "./grocery-room.mjs";
import { Queue, STEER, runTask, steer, storeNav, task } from "./npc-steer.mjs";
import { canWalkStore } from "./store-room.mjs";
import { canWalkFitted, shelvesOf, tillPlaces } from "./fitted-floor.mjs";
import { carrierSpec, trolleyLoad } from "./shopping.mjs";
import { hash32, rng } from "./people.mjs";

export const REACH_M = 1.35, TILL_M = 1.4, DOOR_M = 2.6;
//: A shopper's cart, the middle of it ahead of them (m); a basket, held ahead in both hands; the
//: most things drawn in each (the rest are under them).
export const CART_AHEAD_M = 0.8, BASKET_AHEAD_M = 0.34, BASKET_UP_M = 0.6, GOODS_DRAWN = { cart: 16, basket: 9 };
const HIDE = { x: 0, y: -50, z: 0 };

export function shopFloor({ THREE, R, send, notify, getView, self, kit = null, sync = () => {} }) {
  const S = { place: null, F: null, plan: null, floorY: 0, parent: null, items: [], tills: [], carrier: null, mesh: null, meshKind: null, agents: new Map(), grid: null, queues: [], seen: 0 };
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), V = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1), ZERO = new THREE.Vector3(0, 0, 0);
  const trolley = () => { const p = self(); return p?.trolley && S.place && String(p.trolley.place) === String(S.place.id) ? p.trolley : null; };
  const name = (sku) => R.items[sku]?.name || sku;
  const priceOf = (sku) => { const w = getView(); return w?.priceAt ? w.priceAt(S.place, sku) : R.items[sku]?.price || 0; };

  // ---- the room -----------------------------------------------------------------------------------
  //: A shop room (view.mjs buildRoom): ``F`` its frame, ``plan`` its store plan, ``parent`` the
  //: group the page draws in (the carried basket goes in it).
  function room(place, F, plan, parent) {
    close(true);
    Object.assign(S, { place, F, plan, floorY: F.y, parent, items: [], tills: [], agents: new Map(), queues: [], hideLeft: {} });
    S.grid = storeNav(plan, canWalkStore, 0.3);
    // The tills: each staffed lane (its shopper's place, its cashier's), each self-checkout, a
    // small shop's counter.
    for (const f of plan.fixtures || []) {
      if (f.role === "checkout") {
        const pts = lanePoints(f);
        S.tills.push({ kind: "staffed", lane: f.lane, local: pts.shopper, cashier: pts.cashier, at: F.at(pts.shopper.z, pts.shopper.x), cashierAt: F.at(pts.cashier.z, pts.cashier.x) });
      } else if (f.role === "self_checkout") {
        const s = S.grid.nearestFree(f.x - Math.sin(f.yaw) * (f.deep / 2 + 0.4), f.z - Math.cos(f.yaw) * (f.deep / 2 + 0.4)) || { x: f.x, z: f.z };
        S.tills.push({ kind: "self", local: s, at: F.at(s.z, s.x), kiosk: f.kiosk });
      } else if (f.role === "till" || f.role === "counter") {
        const s = S.grid.nearestFree(f.side ? f.x - f.side * (f.w / 2 + 0.45) : f.x, f.side ? f.z : f.z - f.d / 2 - 0.45) || { x: f.x, z: f.z - 0.8 };
        S.tills.push({ kind: "staffed", lane: 1, local: s, cashier: { x: f.x + (f.side || 0) * 0.75, z: f.side ? f.z : f.z + 0.7 }, at: F.at(s.z, s.x) });
      }
    }
    // A line at each till, back from where the shopper stands, toward the floor.
    for (const t of S.tills) {
      const back = t.kind === "staffed" && t.lane ? { x: 0, z: 1 } : { x: 0, z: 1 };
      t.queue = new Queue(t.local, back, { free: (x, z) => S.grid.freeAt(x, z), most: 6 });
    }
  }
  //: A fitted interior's shop (Codex's engine): its stock and its tills come by the hooks.
  function fitted(place) {
    if (S.place?.id === place.id && !S.F) return;
    close(true);
    Object.assign(S, { place, F: null, plan: null, parent: null, items: [], tills: [], agents: new Map(), queues: [], grid: null, hideLeft: {} });
  }
  //: Products drawn on a shelf: ``stock`` (objects.mjs instanced), ``list`` their placements in
  //: ``obj``'s frame ({x, y, z, yaw}), ``have`` of them drawn. Some may be off the shelf already
  //: (the world's shelfState): those are not drawn.
  function stocked(sku, stock, list, have, obj) {
    if (!S.place) return;
    obj.updateWorldMatrix(true, false);
    S.hideLeft ||= {};
    if (S.hideLeft[sku] === undefined) S.hideLeft[sku] = getView()?.shelfState?.(S.place)?.taken?.[sku] || 0;
    const made = [];
    for (let k = 0; k < have; k += 1) {
      const q = list[k], w = V.set(q.x, q.y, q.z).applyMatrix4(obj.matrixWorld).clone();
      made.push({ sku, stock, k, local: q, x: w.x, y: w.y, z: w.z, gone: false, n: have, obj });
    }
    S.items.push(...made);
    // Off the shelf already (bought, or in someone's basket): from the end of the run, so the front stays faced.
    for (let k = made.length - 1; k >= 0 && S.hideLeft[sku] > 0; k -= 1) { hide(made[k]); S.hideLeft[sku] -= 1; }
  }
  const hide = (item) => { if (item.fine) unfine(item); item.gone = true; M.compose(V.set(HIDE.x, HIDE.y, HIDE.z), Q.identity(), ZERO); item.stock.set(item.k, M); item.stock.count(item.n); };
  const show = (item) => { item.gone = false; if (item.fine) return; E.set(0, item.local.yaw, 0); Q.setFromEuler(E); M.compose(V.set(item.local.x, item.local.y, item.local.z), Q, ONE); item.stock.set(item.k, M); item.stock.count(item.n); };
  // ---- in full up close ---------------------------------------------------------------------------
  //: The shelves are stocked at the models' lowest tier (thousands of products). Inside the shop,
  //: those within FINE_M of you are drawn at their full tier instead (objects.mjs "near"): a label,
  //: a cap, a box's print -- what a thing is, seen as you would see it at arm's length. At most
  //: FINE_MOST at once; each product's full copies share one instanced mesh per shelf stretch.
  const FINE_M = 2.6, FINE_MOST = 48, FINE_EACH = 24;
  const fineSets = new Map();   // obj uuid + sku -> { stock (instanced near tier) | null while loading, used: [item | null] }
  let fineAt = 0;
  function fineSet(item) {
    const key = `${item.obj.uuid}|${item.sku}`;
    if (fineSets.has(key)) return fineSets.get(key);
    const set = { stock: null, used: new Array(FINE_EACH).fill(null), obj: item.obj };
    fineSets.set(key, set);
    kit?.instanced(item.sku, FINE_EACH, "near").then((stock) => {
      if (!stock || fineSets.get(key) !== set || !set.obj.parent) return;
      stock.group.userData.shared = true;
      stock.group.traverse((o) => { if (o.isMesh) o.userData.sharedInteriorAsset = true; });
      for (let i = 0; i < FINE_EACH; i += 1) { M.compose(V.set(HIDE.x, HIDE.y, HIDE.z), Q.identity(), ZERO); stock.set(i, M); }
      stock.count(FINE_EACH);
      set.stock = stock; set.obj.add(stock.group);
    }).catch(() => {});
    return set;
  }
  function fine(item) {
    const set = fineSet(item);
    if (!set.stock) return false;
    const i = set.used.indexOf(null);
    if (i < 0) return false;
    set.used[i] = item; item.fine = { set, i };
    E.set(0, item.local.yaw, 0); Q.setFromEuler(E); M.compose(V.set(item.local.x, item.local.y, item.local.z), Q, ONE); set.stock.set(i, M); set.stock.count(FINE_EACH);
    M.compose(V.set(HIDE.x, HIDE.y, HIDE.z), Q.identity(), ZERO); item.stock.set(item.k, M); item.stock.count(item.n);
    return true;
  }
  function unfine(item) {
    const f = item.fine;
    if (!f) return;
    item.fine = null; f.set.used[f.i] = null;
    M.compose(V.set(HIDE.x, HIDE.y, HIDE.z), Q.identity(), ZERO); f.set.stock?.set(f.i, M); f.set.stock?.count(FINE_EACH);
    if (!item.gone) show(item);
  }
  //: A few times a second inside: the products round you in full, the rest at their low tier.
  function detail(here, now = 0) {
    if (!S.place || !kit || now - fineAt < 400) return;
    fineAt = now;
    let n = 0;
    for (const it of S.items) {
      if (it.gone || !it.obj) continue;
      const near = Math.abs(it.x - here.x) < FINE_M && Math.abs(it.z - here.z) < FINE_M && Math.hypot(it.x - here.x, it.z - here.z) < FINE_M;
      if (near && n < FINE_MOST) { n += 1; if (!it.fine) fine(it); }
      else if (it.fine) unfine(it);
    }
  }
  function dropFine() {
    for (const set of fineSets.values()) { set.stock?.group.removeFromParent(); set.stock?.group.traverse((o) => { if (o.isInstancedMesh) o.dispose(); }); }
    fineSets.clear();
  }

  //: A fitted interior's till (retail-fixtures.mjs): ``obj`` the fixture, its role.
  function till(obj, { role }) {
    if (!S.place || (S.F && !S.plan?.fitted)) return;
    obj.updateWorldMatrix(true, false);
    const w = new THREE.Vector3(0, 0, 0).applyMatrix4(obj.matrixWorld);
    const t = { kind: role === "self_checkout" ? "self" : "staffed", lane: S.tills.length + 1, at: { x: w.x, z: w.z }, fitted: true, obj };
    S.tills.push(t);
    if (S.grid) placeTill(t);
  }
  //: Where a fitted till stands: its lane's middle as built. (The hook comes while its fixture is
  //: being made -- before its counter is and before it is put in its place in the room -- so it
  //: is read once the fixture is in the room and drawn.)
  function tillAt(t) {
    if (t.obj && !t.built && t.obj.parent) {
      t.obj.updateWorldMatrix(true, true);
      const b = new THREE.Box3().setFromObject(t.obj), c = new THREE.Vector3();
      if (!b.isEmpty()) b.getCenter(c); else c.setFromMatrixPosition(t.obj.matrixWorld);
      t.at = { x: c.x, z: c.z }; t.built = true;
    }
    return t.at;
  }
  //: A fitted interior made walkable (fitted-floor.mjs): its frame ``F``, its ``plan`` (the grid
  //: of what stands on its floor) and ``parent``, whose parent the carts are drawn in. The other
  //: shoppers are walked in it from then on as in a shop room.
  function navigate({ F, plan, parent }) {
    if (!S.place || (S.plan && !S.plan.fitted)) return false;
    Object.assign(S, { F, plan, floorY: F.y, parent, agents: new Map(), shelvesN: -1 });
    S.grid = storeNav(plan, canWalkFitted, 0.3);
    for (const t of S.tills) placeTill(t);
    return true;
  }
  //: A fitted till's places: its customer's on the side toward the door, its cashier's behind it,
  //: its line back from the customer's (none: a till walled in, left alone).
  function placeTill(t) {
    if (t.obj && !t.obj.parent) return;
    t.placed = true;
    const at = tillAt(t), l = S.F.local(at.x, at.z), p = tillPlaces(l.v, l.u, (x, z) => S.grid.freeAt(x, z), 0);
    if (!p) return;
    t.local = p.shopper; t.cashier = p.cashier;
    t.queue = new Queue(t.local, p.back, { free: (x, z) => S.grid.freeAt(x, z), most: 6 });
  }
  //: The tills the other shoppers can use (a fitted one walled in has no place to stand).
  const tillsUp = () => {
    if (S.grid) for (const t of S.tills) if (!t.placed && t.obj?.parent) placeTill(t);
    return S.tills.filter((t) => t.local && t.queue);
  };
  //: The shelves to walk up to: a shop room's plan's; a fitted interior's from where its stock is
  //: drawn (worked out again as more of it comes).
  function shelves() {
    if (S.plan?.fitted && S.shelvesN !== S.items.length) {
      S.shelvesN = S.items.length;
      S.plan.shelves = shelvesOf(S.items.map((it) => { const l = S.F.local(it.x, it.z); return { key: `${it.obj?.uuid}|${it.sku}`, x: l.v, z: l.u }; }), (x, z) => S.grid.freeAt(x, z));
    }
    return S.plan?.shelves || [];
  }

  // ---- you ----------------------------------------------------------------------------------------
  //: The product within reach in front of you: {item, d} or null.
  function near(here, yaw) {
    if (!S.place) return null;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    let best = null, bd = REACH_M;
    for (const it of S.items) {
      if (it.gone) continue;
      const dx = it.x - here.x, dz = it.z - here.z, d = Math.hypot(dx, dz);
      if (d > bd || (d > 0.35 && (dx * fx + dz * fz) / d < 0.25)) continue;
      best = it; bd = d;
    }
    return best ? { item: best, d: bd } : null;
  }
  //: The product under the pointer (``ray``, a THREE.Raycaster): {item, d} (d: from ``here``), nearest
  //: along the ray within a hand's width of it, or null.
  function pickAt(ray, here) {
    if (!S.place || !ray) return null;
    let best = null, bd = Infinity;
    for (const it of S.items) {
      if (it.gone) continue;
      V.set(it.x, it.y + 0.06, it.z);
      const along = V.clone().sub(ray.ray.origin).dot(ray.ray.direction);
      if (along < 0 || along > 30 || along >= bd || ray.ray.distanceSqToPoint(V) > 0.16 * 0.16) continue;
      best = it; bd = along;
    }
    return best ? { item: best, d: Math.hypot(best.x - here.x, best.z - here.z) } : null;
  }
  //: The products still on the shelves within ``r`` m of ``here`` (for a click near them: pick.mjs).
  function itemsNear(here, r = 6) {
    const out = [];
    if (!S.place) return out;
    for (const it of S.items) if (!it.gone && Math.abs(it.x - here.x) < r && Math.abs(it.z - here.z) < r) out.push(it);
    return out;
  }
  const tillNear = (here) => S.tills.find((t) => { const at = tillAt(t); return Math.hypot(at.x - here.x, at.z - here.z) < TILL_M; }) || null;
  //: Whether a staffed lane has its cashier now: the first lane always, the others through the
  //: busy hours (a supermarket opens lanes as the day fills).
  const laneOpen = (t, hour) => t.kind === "self" || t.lane <= 1 || (hour >= 10 && hour < 20 && t.lane <= 1 + Math.floor((Math.min(hour, 23 - hour) - 6) / 2));
  async function take(it) {
    const r = await send("shelf_take", { place: S.place, item: it.sku });
    if (!r.ok) { notify(r.error); return r; }
    hide(it);
    const t = r.trolley, load = trolleyLoad(R, t.lines), sub = Object.entries(t.lines).reduce((a, [id, n]) => a + priceOf(id) * n, 0);
    notify(`${name(it.sku)} — ${R.fmt(priceOf(it.sku))}. ${t.carrier === "hands" ? "In your hands" : `In your ${t.carrier}`}: ${load.units} ${load.units === 1 ? "thing" : "things"}, ${R.fmt(sub)} before tax.`);
    carry(t.carrier);
    return r;
  }
  //: Put one ``sku`` back on the shelf: into ``spot`` (one of its own places now empty, where a
  //: click put it: back where it came from or along the shelf), else the last place taken from.
  async function putBack(sku, spot = null) {
    const r = await send("shelf_return", { place: S.place, item: sku });
    if (!r.ok) { notify(r.error); return r; }
    const it = spot && spot.gone && spot.sku === sku ? spot : [...S.items].reverse().find((x) => x.sku === sku && x.gone);
    if (it) show(it);
    notify(`Put the ${name(sku).toLowerCase()} back on the shelf.`);
    return r;
  }
  //: The empty places on the shelves within ``r`` m where a ``sku`` taken off them can go back.
  function spacesFor(sku, here, r = 7) {
    const out = [];
    if (!S.place) return out;
    for (const it of S.items) if (it.gone && it.sku === sku && Math.abs(it.x - here.x) < r && Math.abs(it.z - here.z) < r) out.push(it);
    return out;
  }
  async function pay(t, hour) {
    if (t.kind === "staffed" && !laneOpen(t, hour)) { notify(`Lane ${t.lane} is closed: try an open lane or the self-checkouts.`); return null; }
    const r = await send("pay_lane", { place: S.place, lane: t.kind });
    if (!r.ok) { notify(r.error); return r; }
    const n = r.lines.reduce((a, l) => a + l.qty, 0);
    notify(`${t.kind === "self" ? "Scanned and paid" : "Paid"} ${R.fmt(r.total)}${r.tax ? ` (${R.fmt(r.tax)} of it tax)` : ""} for ${n} ${n === 1 ? "thing" : "things"}: yours, in your inventory (I).${r.bags?.length ? ` ${r.bags.reduce((a, b) => a + b.qty, 0)} more than you can carry are bagged by the door: click them to pick them up, or stow them in your car.` : ""}`);
    sync(true);
    return r;
  }
  async function carrier(kind) {
    const r = await send("shop_carrier", { place: S.place, carrier: kind });
    if (!r.ok) { notify(r.error); return r; }
    carry(kind);
    notify(kind === "hands" ? "Put the basket back." : `Took a ${kind}. Walk up to anything on the shelves and G takes it.`);
    return r;
  }
  //: What you can do here, for the page's prompt: taking, putting back, a basket, paying.
  function actions(here, yaw, hour = 12) {
    // (A fitted interior with nothing of its own on a shelf and no till: bought from the counter, as before.)
    if (!S.place || (!S.items.length && !S.tills.length && !trolley())) return [];
    const out = [], t = trolley(), lines = t?.lines || {}, n = Object.values(lines).reduce((a, b) => a + b, 0);
    const it = near(here, yaw);
    if (it) {
      const spec = R.items[it.item.sku];
      out.push({ id: "shelf", label: `Take: ${spec?.name || it.item.sku} ${R.fmt(priceOf(it.item.sku))}`, key: "Click", run: () => take(it.item) });
    }
    const atDoor = S.F ? S.F.local(here.x, here.z).u < DOOR_M : false;
    if ((!t || t.carrier === "hands") && (atDoor || !S.F)) {
      out.push({ id: "basket", label: "Take a basket", key: "", run: () => carrier("basket") });
      if (S.plan?.grocery || !S.F) out.push({ id: "cart", label: "Take a cart", key: "", run: () => carrier("cart") });
    }
    const tl = tillNear(here);
    if (tl && n) {
      const sub = Object.entries(lines).reduce((a, [id, k]) => a + priceOf(id) * k, 0);
      out.push({ id: "pay", label: tl.kind === "self" ? `Self-checkout: scan ${n} for ${R.fmt(sub)} + tax` : laneOpen(tl, hour) ? `Pay at ${S.plan?.grocery || tl.fitted ? `lane ${tl.lane}` : "the till"}: ${n} for ${R.fmt(sub)} + tax` : `Lane ${tl.lane} is closed`, key: "Enter", run: () => pay(tl, hour) });
    }
    if (n) {
      const last = Object.keys(lines).at(-1);
      const load = trolleyLoad(R, lines), spec = carrierSpec(R, t.carrier);
      out.push({ id: "trolley", label: `${t.carrier === "hands" ? "In your hands" : `Your ${t.carrier}`}: ${n} · ${load.kg} of ${spec.max_kg} kg — put back the ${name(last).toLowerCase()}`, key: "", run: () => putBack(last) });
    }
    return out;
  }
  //: Walking out: what is unpaid goes back (the page calls this at the door).
  async function close(quiet = false) {
    const p = self(), had = p?.trolley && S.place && String(p.trolley.place) === String(S.place.id) && Object.keys(p.trolley.lines).length;
    if (S.place && p?.trolley) {
      const r = await send("trolley_leave", { place: S.place });
      if (!quiet && had && r?.ok) notify(`You leave the ${p.trolley?.carrier === "hands" ? "things" : p.trolley?.carrier || "basket"} by the door: what you had not paid for goes back on the shelves.`);
    }
    S.mesh?.removeFromParent(); S.mesh = null; S.meshKind = null;
    for (const a of S.agents.values()) dropCarrier(a);
    for (const it of S.items) if (it.fine) unfine(it);
    dropFine();
    S.place = null; S.F = null; S.plan = null; S.items = []; S.tills = []; S.agents = new Map(); S.grid = null;
  }

  // ---- the basket or cart in front of you ---------------------------------------------------------
  function carry(kind) {
    if (S.meshKind === kind) return;
    S.mesh?.removeFromParent(); S.mesh = null; S.meshKind = kind;
    if (!kit || kind === "hands" || !S.parent) return;
    const sku = kind === "cart" ? "shopping_cart" : "shopping_basket";
    kit.build(sku, { tier: "near" }).then((g) => {
      if (!g || S.meshKind !== kind || !S.place) return;
      g.traverse((o) => { if (o.isMesh) o.userData.sharedModel = true; });
      g.userData.shared = true;
      S.mesh = g; S.parent.parent?.add(g);
    }).catch(() => {});
  }
  //: Each frame: the basket held a little in front and to the right; the cart pushed ahead.
  function frame(you) {
    if (!S.mesh || !S.place) return;
    const fx = -Math.sin(you.yaw), fz = -Math.cos(you.yaw), rx = -fz, rz = fx;
    const cart = S.meshKind === "cart", ahead = cart ? 0.85 : 0.32, side = cart ? 0 : 0.26;
    S.mesh.position.set(you.x + fx * ahead + rx * side, S.floorY + (cart ? 0 : 0.42), you.z + fz * ahead + rz * side);
    S.mesh.rotation.y = you.yaw + (cart ? Math.PI : 0);
  }

  // ---- the other shoppers -------------------------------------------------------------------------
  //: Someone the page draws in this room (``entry``, its x/z as their day has them): walked here
  //: instead -- staff at the tills or stocking shelves, shoppers round the shelves to a till and
  //: back. ``you``: the player (in the way like anyone). Returns true when it placed them.
  function walk(entry, you, dt, hour) {
    if (!S.F || !S.grid || !entry.indoors || String(entry.indoors) !== String(S.place.id)) return false;
    const F = S.F;
    let a = S.agents.get(entry.id);
    if (!a) {
      const staff = String(entry.person?.work) === String(S.place.id);
      const at = F.local(entry.x, entry.z), spot = S.grid.nearestFree(at.v, at.u) || S.grid.nearestFree(S.plan.doorX, 0.7) || { x: 0, z: 1 };
      a = { id: entry.id, x: spot.x, z: spot.z, yaw: 0, staff, pace: 0.85 + (hash32(entry.id) % 30) / 100, n: S.agents.size, hour };
      if (!staff && entry.list?.length) shopperList(a, entry);
      a.t = staff ? staffTask(a) : shopperTask(a);
      S.agents.set(entry.id, a);
    }
    a.touched = S.seen; a.hour = hour;
    // (What the step they were on was for -- a thing off the shelf, paying -- done as they do it.)
    const was = a.t && !a.t.done ? a.t.steps[a.t.i] : null, wasI = a.t?.i, logN = a.t?.log.length || 0;
    const st = a.t && runTask(a, a.t, dt, S.grid);
    if (was && !was.fired && (was.take || was.act)) {
      const failed = (a.t.log.length > logN && a.t.log.at(-1).i === wasI);
      const still = a.t.steps[a.t.i] === was && !a.t.done;
      if (!failed && (still ? a.t.dwell > 0 && a.t.dwell >= (was.dwell || 0) * 0.45 : a.t.i > wasI || a.t.done)) fire(a, was);
    }
    // Out of a line once past its step; in one while on it.
    if (a.q && a.q !== st?.queue) { a.q.queue.leave(a.id); a.q = null; }
    if (st?.queue) { a.q = st.queue; lineUp(a, st); }
    if (a.t?.done) a.t = a.staff ? staffTask(a) : shopperTask(a);
    const pos = F.at(a.z, a.x), ahead = F.at(a.z - Math.cos(a.yaw) * 0.5, a.x - Math.sin(a.yaw) * 0.5);
    entry.x = pos.x; entry.z = pos.z;
    entry.yaw = Math.atan2(-(ahead.x - pos.x), -(ahead.z - pos.z));
    entry.moving = a.moving; entry.gesture = st?.reach && !a.moving ? { kind: "reach", f: 0.5 } : null;
    entry.activity = st?.label || (a.staff ? "at work" : "shopping");
    if (a.list) carrierFrame(a, entry, st, dt);
    // Gone out of the door (their visit goes on outside the shop: not drawn in it).
    if (a.out) entry.outOfShop = true;
    return true;
  }
  //: Once a frame, after every one drawn in the room is placed: the steps.
  function step(you, dt) {
    if (!S.grid) return;
    S.seen += 1;
    const list = [];
    for (const [id, a] of S.agents) { if (a.touched < S.seen - 2) { S.agents.delete(id); dropCarrier(a); for (const t of tillsUp()) t.queue.leave(id); continue; } if (!a.out) list.push(a); if (a.ghost && !a.out) list.push(a.ghost); }
    // You are in the way like anyone (and, at a till, in its line).
    const me = S.F.local(you.x, you.z), body = { id: "you", x: me.v, z: me.u, moving: Boolean(you.moving), vx: 0, vz: 0 };
    for (const t of tillsUp()) { const d = Math.hypot(t.local.x - body.x, t.local.z - body.z); if (d < 0.9) t.queue.join("you"); else if (t.queue.place("you") >= 0 && d > 2) t.queue.leave("you"); }
    steer([...list, body], dt, S.grid);
  }
  function shopperTask(a) {
    if (a.list) return listTask(a);
    const r = rng(a.id, S.place.id, S.seen), shelfs = shelves().filter((s) => s.section !== "checkout");
    const front = (sh) => S.grid.nearestFree(sh.x - Math.sin(sh.yaw) * (sh.deep / 2 + 0.45), sh.z - Math.cos(sh.yaw) * (sh.deep / 2 + 0.45));
    const steps = [];
    for (let k = 0, n = 2 + Math.floor(r() * 3); k < n && shelfs.length; k += 1) {
      const sh = shelfs[Math.floor(r() * shelfs.length)], s = front(sh);
      if (s) steps.push({ x: s.x, z: s.z, dwell: 2.5 + r() * 4, face: sh.yaw + Math.PI, reach: true, label: "looking along the shelves" });
    }
    const tills = tillsUp().filter((t) => t.kind === "self" || t.lane <= 2);
    const tl = tills.length ? tills[Math.floor(r() * tills.length)] : null;
    if (tl) steps.push({ x: tl.local.x, z: tl.local.z + S.queues.length * 0, dwell: 4 + r() * 3, queue: tl, label: tl.kind === "self" ? "scanning their shopping" : "paying" });
    const out = S.grid.nearestFree(S.plan.doorX, 0.8);
    if (out) steps.push({ x: out.x, z: out.z, dwell: 0.5, label: "heading out", leave: true });
    // Another shelf of the same section when one cannot be reached; another till when its line is too long.
    return task(steps, (st) => {
      if (st.queue) { const other = tillsUp().find((t) => t !== st.queue && !t.queue.full()); return other ? { ...st, x: other.local.x, z: other.local.z, queue: other } : null; }
      const sh = shelfs[Math.floor(r() * shelfs.length)], s = sh && front(sh);
      return s ? { ...st, x: s.x, z: s.z, face: sh.yaw + Math.PI } : null;
    });
  }
  function staffTask(a) {
    // The first staff at the lanes, a cashier to each; the rest filling the shelves from the back.
    const staffed = tillsUp().filter((t) => t.kind === "staffed" && t.cashier), k = [...S.agents.values()].filter((x) => x.staff && x !== a).length;
    if (k < staffed.length) { const c = S.grid.nearestFree(staffed[k].cashier.x, staffed[k].cashier.z, 3) || staffed[k].cashier; return task([{ x: c.x, z: c.z, dwell: 1e9, label: "on the till", staffPost: true }]); }
    const r = rng(a.id, S.seen), part = (S.plan.fixtures || []).find((f) => f.role === "partition");
    const back = S.grid.nearestFree(part ? part.door : 0, part ? part.z - 0.6 : S.plan.depth - 1) || { x: 0, z: S.plan.depth - 1 };
    const all = shelves(), sh = all[Math.floor(r() * all.length)];
    const s = sh && S.grid.nearestFree(sh.x - Math.sin(sh.yaw) * (sh.deep / 2 + 0.45), sh.z - Math.cos(sh.yaw) * (sh.deep / 2 + 0.45));
    return task([{ x: back.x, z: back.z, dwell: 3, label: "fetching stock from the back" }, ...(s ? [{ x: s.x, z: s.z, dwell: 8, face: sh.yaw + Math.PI, reach: true, label: "stocking the shelves", act: "restock" }] : [])]);
  }
  // ---- a household's shopping (pantry.mjs) -----------------------------------------------------------
  //: Their list and carrier from the day (``entry``: list, basket, visit {f, left_s}); part of
  //: the list in the cart already when they are some way through the visit.
  function shopperList(a, entry) {
    a.list = entry.list.map((l) => ({ item: l.item, qty: l.qty }));
    a.carrier = entry.basket === "cart" ? (S.plan?.grocery ? "cart" : "basket") : entry.basket === "basket" ? "basket" : "hands";
    a.got = []; a.goods = [];
    const f = entry.visit?.f ?? 0, units = a.list.flatMap((l) => Array(l.qty).fill(l.item));
    a.leftS = entry.visit?.left_s ?? 600;
    if (f < 0.04) {
      // Just in at the door.
      const d = S.grid.nearestFree(S.plan.doorX, 0.8);
      if (d) { a.x = d.x; a.z = d.z; }
    } else {
      a.carrierOn = a.carrier !== "hands";
      a.got = units.slice(0, Math.floor(units.length * Math.min(1, f / 0.8)));
      if (f > 0.85) a.paid = a.got.length >= units.length;
    }
  }
  //: The shelf item of ``sku`` still on the shelves nearest (x, z) (the room's plan): where to
  //: stand for it, facing it, or null.
  function shelfStop(sku, x, z) {
    let best = null, bd = Infinity;
    for (const it of S.items) {
      if (it.gone || it.sku !== sku) continue;
      const l = S.F.local(it.x, it.z), d = Math.hypot(l.v - x, l.u - z);
      if (d < bd) { bd = d; best = l; }
    }
    if (!best) return null;
    const stand = S.grid.nearestFree(best.v, best.u, 5);
    return stand ? { stand, face: Math.atan2(-(best.v - stand.x), -(best.u - stand.z)) } : null;
  }
  //: The list as steps: the carrier by the door; each thing on it, nearest next from where they
  //: are (an aisle at a time) -- a look along another shelf now and then, as their time allows;
  //: the lane with the shortest line (the self-checkout for a basket's worth); the basket back;
  //: out.
  function listTask(a) {
    const r = rng(a.id, S.place.id, "list", (a.round = (a.round || 0) + 1));
    const steps = [], door = S.grid.nearestFree(S.plan.doorX, 0.9) || { x: a.x, z: a.z };
    if (a.paid) return task([{ x: door.x, z: door.z, dwell: 0.6, label: "heading out", act: "out" }]);
    if (a.carrier !== "hands" && !a.carrierOn) steps.push({ x: door.x, z: door.z, dwell: 1.4, label: `taking a ${a.carrier}`, act: "carrier" });
    const want = new Map();
    for (const l of a.list) want.set(l.item, (want.get(l.item) || 0) + l.qty);
    for (const sku of a.got) if (want.has(sku)) { const n = want.get(sku) - 1; if (n > 0) want.set(sku, n); else want.delete(sku); }
    let cx = steps.length ? door.x : a.x, cz = steps.length ? door.z : a.z;
    const left = [...want.keys()], stops = [];
    while (left.length) {
      let bi = -1, bs = null, bd = Infinity;
      for (let i = 0; i < left.length; i += 1) { const s = shelfStop(left[i], cx, cz); if (s) { const d = Math.hypot(s.stand.x - cx, s.stand.z - cz); if (d < bd) { bd = d; bi = i; bs = s; } } }
      if (bi < 0) break;   // (the rest are not on these shelves: gone without)
      const sku = left.splice(bi, 1)[0];
      stops.push({ sku, qty: want.get(sku), ...bs });
      cx = bs.stand.x; cz = bs.stand.z;
    }
    const units = a.list.reduce((n, l) => n + l.qty, 0), pay = 4 + Math.min(45, units * 1.3);
    let walkS = 0, px = a.x, pz = a.z;
    for (const s of stops) { walkS += (1.5 * Math.hypot(s.stand.x - px, s.stand.z - pz)) / (STEER.speed * a.pace); px = s.stand.x; pz = s.stand.z; }
    const takeS = stops.reduce((n, s) => n + 3 + s.qty * 0.8, 0);
    // (Time in hand: a few looks along the shelves on the way, about two thirds of it.)
    let spare = Math.max(0, (a.leftS - walkS - takeS - pay - 30) * 0.65);
    const shelfs = shelves().filter((sh) => sh.section !== "checkout");
    const front = (sh) => S.grid.nearestFree(sh.x - Math.sin(sh.yaw) * (sh.deep / 2 + 0.45), sh.z - Math.cos(sh.yaw) * (sh.deep / 2 + 0.45));
    for (const s of stops) {
      if (spare > 8 && shelfs.length && r() < 0.4) {
        const sh = shelfs[Math.floor(r() * shelfs.length)], f = front(sh), d = Math.min(spare, 5 + r() * 9);
        if (f) { steps.push({ x: f.x, z: f.z, dwell: d, face: sh.yaw + Math.PI, reach: true, label: "looking along the shelves" }); spare -= d; }
      }
      steps.push({ x: s.stand.x, z: s.stand.z, dwell: 2 + s.qty * 0.8 + r() * 2, face: s.face, reach: true, take: s.sku, qty: s.qty, label: `taking ${name(s.sku).toLowerCase()}` });
    }
    const open = tillsUp().filter((t) => laneOpen(t, a.hour ?? 12) && (t.kind !== "self" || units <= 15));
    const tl = (open.length ? open : tillsUp()).slice().sort((x, y) => (x.queue?.ids.length || 0) - (y.queue?.ids.length || 0) || (x.kind === "self") - (y.kind === "self"))[0];
    if (tl) steps.push({ x: tl.local.x, z: tl.local.z, dwell: pay, queue: tl, label: tl.kind === "self" ? "scanning their shopping" : "paying", act: "pay" });
    else steps.push({ x: door.x, z: door.z, dwell: 0.5, label: "heading out", act: "pay" });
    if (a.carrier === "basket") steps.push({ x: door.x, z: door.z, dwell: 1.1, label: "putting the basket back", act: "drop" });
    steps.push({ x: door.x, z: door.z, dwell: 0.6, label: "heading out", act: "out" });
    return task(steps, (st) => {
      if (st.queue) { const other = tillsUp().find((t) => t !== st.queue && !t.queue.full()); return other ? { ...st, x: other.local.x, z: other.local.z, queue: other } : null; }
      if (st.take) { const s2 = shelfStop(st.take, a.x + (r() - 0.5) * 3, a.z + (r() - 0.5) * 3); return s2 ? { ...st, x: s2.stand.x, z: s2.stand.z, face: s2.face } : null; }
      return null;
    });
  }
  //: What a step was for, done: a thing off the shelf into the cart (the nearest of it still on
  //: the shelf, gone from it for you to see); the carrier taken or put back; paid; out.
  function fire(a, st) {
    st.fired = true;
    if (st.take) {
      const me = S.F.at(a.z, a.x);
      for (let k = 0; k < (st.qty || 1); k += 1) {
        let best = null, bd = 2.4;
        for (const it of S.items) { if (it.gone || it.sku !== st.take) continue; const d = Math.hypot(it.x - me.x, it.z - me.z); if (d < bd) { bd = d; best = it; } }
        if (!best) break;
        hide(best); best.byNpc = a.id;
        a.got.push(st.take); addGood(a, st.take);
      }
    } else if (st.act === "carrier") { a.carrierOn = true; }
    else if (st.act === "pay") { a.paid = true; }
    else if (st.act === "drop") { a.carrierOn = false; dropCarrier(a); }
    else if (st.act === "out") { a.out = true; dropCarrier(a); }
    else if (st.act === "restock") {
      // The staff put back what shoppers took from the shelves near them.
      const me = S.F.at(a.z, a.x);
      let n = 0;
      for (const it of S.items) if (it.gone && it.byNpc && !it.fine && Math.hypot(it.x - me.x, it.z - me.z) < 4 && n < 6) { it.byNpc = null; show(it); n += 1; }
    }
  }
  //: The cart or basket and what is in it, drawn: a group at the carrier (the model, the things
  //: laid in it row by row and layer by layer).
  function holderOf(a) {
    if (a.holder || a.holderP || !kit || !S.parent || a.carrier === "hands") return a.holder || null;
    const sku = a.carrier === "cart" ? "shopping_cart" : "shopping_basket";
    a.holderP = kit.build(sku, { tier: "near" }).then((g) => {
      a.holderP = null;
      if (!g || !a.carrierOn || a.out || !S.place) return;
      g.traverse((o) => { if (o.isMesh) o.userData.sharedModel = true; });
      const h = new THREE.Group();
      h.name = `shopper-${a.carrier}`; h.userData.shared = true;
      if (a.carrier === "cart") g.rotation.y = Math.PI;
      h.add(g);
      g.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(g), size = box.getSize(new THREE.Vector3());
      const long = size.z >= size.x ? "z" : "x";
      // The bed: a cart's basket floor under its top; a basket's own bottom.
      a.bed = { y: a.carrier === "cart" ? Math.max(0.25, box.max.y - 0.5) : box.min.y + 0.03, w: Math.min(size.x, size.z) * 0.72, l: Math.max(size.x, size.z) * 0.72, long, cx: (box.min.x + box.max.x) / 2, cz: (box.min.z + box.max.z) / 2 };
      a.holder = h; a.goods = [];
      S.parent.parent?.add(h);
      for (const sku of a.got.slice(0, GOODS_DRAWN[a.carrier])) addGood(a, sku);
    }).catch(() => { a.holderP = null; });
    return null;
  }
  function addGood(a, sku) {
    if (!a.holder || !kit || a.goods.length >= (GOODS_DRAWN[a.carrier] || 0)) return;
    const slot = a.goods.length;
    a.goods.push(null);
    kit.build(sku, { tier: "low", upright: true }).then((g) => {
      if (!g || !a.holder) return;
      g.traverse((o) => { if (o.isMesh) o.userData.sharedModel = true; });
      // Row by row across the bed, a layer on top when it is full (about a hand's width each).
      const B = a.bed, cell = 0.13, across = Math.max(1, Math.floor(B.w / cell)), along = Math.max(1, Math.floor(B.l / cell));
      const layer = Math.floor(slot / (across * along)), k = slot % (across * along), i = k % across, j = Math.floor(k / across);
      const u = (i + 0.5) * cell - (across * cell) / 2, w = (j + 0.5) * cell - (along * cell) / 2;
      g.position.set(B.cx + (B.long === "z" ? u : w), B.y + layer * 0.1, B.cz + (B.long === "z" ? w : u));
      g.rotation.y = (hash32(a.id, slot) % 628) / 100;
      a.holder.add(g); a.goods[slot] = g;
    }).catch(() => {});
  }
  function dropCarrier(a) {
    a.holder?.removeFromParent(); a.holder = null; a.goods = []; a.ghost = null;
  }
  //: Each frame: the cart pushed ahead (left in the aisle while they turn to a shelf, and kept off
  //: the shelves); the basket held ahead in both hands; the move for it.
  function carrierFrame(a, entry, st, dt) {
    entry.carrying = a.carrierOn && a.carrier !== "hands" ? a.carrier : null;
    if (!a.carrierOn || a.out || a.carrier === "hands") { entry.move = st?.reach && !a.moving ? "Browse" : st?.act === "pay" && !a.moving && !st.wait ? "Interact" : null; entry.moveKey = `${a.id}:${a.t?.i}`; entry.moveWalks = false; return; }
    const h = holderOf(a), cart = a.carrier === "cart";
    const reaching = Boolean(st?.reach && !a.moving);
    // Where the carrier wants to be: ahead of them as they go (the cart nearer where a shelf is in the way).
    if (!reaching || !a.cartAt) {
      let k = cart ? CART_AHEAD_M : BASKET_AHEAD_M;
      if (cart) while (k > 0.45 && !S.grid.freeAt(a.x - Math.sin(a.yaw) * k, a.z - Math.cos(a.yaw) * k)) k -= 0.08;
      const tx = a.x - Math.sin(a.yaw) * k, tz = a.z - Math.cos(a.yaw) * k;
      if (!a.cartAt) a.cartAt = { x: tx, z: tz, yaw: a.yaw };
      const f = Math.min(1, dt * (a.moving ? 10 : 5));
      a.cartAt.x += (tx - a.cartAt.x) * f; a.cartAt.z += (tz - a.cartAt.z) * f;
      let dy = a.yaw - a.cartAt.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      a.cartAt.yaw += dy * f;
    }
    if (cart) a.ghost = { id: `${a.id}:cart`, of: a.id, x: a.cartAt.x, z: a.cartAt.z, moving: a.moving, vx: a.vx || 0, vz: a.vz || 0, yaw: a.cartAt.yaw };
    if (h) {
      const w = S.F.at(a.cartAt.z, a.cartAt.x), ahead = S.F.at(a.cartAt.z - Math.cos(a.cartAt.yaw), a.cartAt.x - Math.sin(a.cartAt.yaw));
      h.position.set(w.x, S.floorY + (cart ? 0 : BASKET_UP_M), w.z);
      h.rotation.y = Math.atan2(-(ahead.x - w.x), -(ahead.z - w.z));
    }
    // Hands on the cart's handle (or round the basket) as they go and stand; a reach to the shelf.
    if (reaching) { entry.move = "Browse"; entry.moveKey = `${a.id}:${a.t?.i}`; entry.moveWalks = false; }
    else { entry.move = "StretcherCarry"; entry.moveKey = `${a.id}:push`; entry.moveWalks = true; }
  }

  // In line at a till: where their place in it is; served only at the front.
  function lineUp(a, st) {
    const q = st.queue.queue, k = q.join(a.id);
    const spot = q.spot(k);
    // (A new place in the line, a new way to it; the same one, kept.)
    if (st.x !== spot.x || st.z !== spot.z) { st.x = spot.x; st.z = spot.z; a.goal = null; }
    if (k > 0) { a.t.dwell = 0; st.label = "waiting in line"; }
    else st.label = st.queue.kind === "self" ? "scanning their shopping" : "paying";
  }

  return { room, fitted, navigate, navigable: () => Boolean(S.plan?.fitted && S.grid), placeId: () => S.place?.id ?? null, stocked, till, near, pickAt, itemsNear, spacesFor, putBack, priceOf, detail, fineCount: () => S.items.filter((x) => x.fine).length, REACH_M, actions, take, close, frame, walk, step, active: () => Boolean(S.place), counterItems: () => S.items.length, has: (sku) => S.items.some((x) => x.sku === sku), state: () => ({ place: S.place?.id || null, fitted: Boolean(S.plan?.fitted), shelves: S.plan?.shelves?.length || 0, items: S.items.length, gone: S.items.filter((x) => x.gone).length, byNpc: S.items.filter((x) => x.gone && x.byNpc).length, tills: S.tills.map((t) => ({ kind: t.kind, lane: t.lane, line: t.queue?.ids.slice() || [], at: { x: +t.at.x.toFixed(2), z: +t.at.z.toFixed(2) }, up: Boolean(t.queue), shopper: t.fitted && t.local ? S.F.at(t.local.z, t.local.x) : undefined })), agents: [...S.agents.values()].map((a) => ({ id: a.id, x: a.x, z: a.z, staff: a.staff, step: a.t?.i, label: a.t?.steps[a.t.i]?.label, why: a.t?.log.at(-1)?.why || null, list: a.list ? a.list.length : 0, got: a.got?.length || 0, carrier: a.carrier || null, carrierOn: Boolean(a.carrierOn), drawn: a.goods?.filter(Boolean).length || 0, holder: Boolean(a.holder), paid: Boolean(a.paid), out: Boolean(a.out), cart: a.ghost ? { x: a.ghost.x, z: a.ghost.z } : null })) }) };
}
