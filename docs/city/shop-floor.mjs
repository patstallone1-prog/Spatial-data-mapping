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

import { carried } from "./inventory.mjs";
import { lanePoints } from "./grocery-room.mjs";
import { Queue, STEER, runTask, steer, storeNav, task } from "./npc-steer.mjs";
import { canShopStore } from "./store-room.mjs";
import { canWalkFitted, shelvesOf, takeQuad, tillPlaces } from "./fitted-floor.mjs";
import { CARRIERS, carrierStacks, stackStand } from "./shop-carriers.mjs";
import { carrierSpec, trolleyLoad } from "./shopping.mjs";
import { hash32, rng } from "./people.mjs";

export const REACH_M = 1.35, TILL_M = 1.4, DOOR_M = 2.6;
//: How near a till you are asked whether to buy what you carry (m): a step short of the counter,
//: so the question is there as you walk up, not only once you stand at the till's own spot.
export const ASK_M = 2.3;
//: The question at the till for what is in a trolley (``lines``: {sku: n}; ``names``, ``price``
//: by sku; ``fmt`` money): one thing by its name, a few by their count -- always the sum.
export function buyQuestion(lines, { name, price, fmt, self = false }) {
  const ids = Object.keys(lines).filter((id) => lines[id] > 0), n = ids.reduce((a, id) => a + lines[id], 0);
  if (!n) return null;
  const sub = ids.reduce((a, id) => a + price(id) * lines[id], 0);
  const what = n === 1 ? `the ${name(ids[0]).toLowerCase()}` : ids.length === 1 ? `${n} × ${name(ids[0]).toLowerCase()}` : `these ${n} things`;
  return { n, sub, text: `${self ? "Scan and buy" : "Buy"} ${what} for ${fmt(sub)} + tax?`, key: ids.map((id) => `${id}*${lines[id]}`).sort().join(",") };
}
//: A shopper's cart, the middle of it ahead of them (m); a basket, held ahead in both hands; the
//: most things drawn in each (the rest are under them).
export const CART_AHEAD_M = 0.8, BASKET_AHEAD_M = 0.34, BASKET_UP_M = 0.6, GOODS_DRAWN = { cart: 16, basket: 9 };
const HIDE = { x: 0, y: -50, z: 0 };

export function shopFloor({ THREE, R, send, notify, getView, self, kit = null, sync = () => {}, bought = () => {} }) {
  const S = { place: null, F: null, plan: null, floorY: 0, parent: null, items: [], tills: [], carrier: null, agents: new Map(), grid: null, queues: [], seen: 0, stacks: [], you: null, hand: null, dropped: [] };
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
    S.grid = storeNav(plan, canShopStore, 0.3);
    placeStacks(carrierStacks({ doorX: plan.doorX ?? 0, width: plan.width ?? F.W ?? 8, free: (x, z) => S.grid.freeAt(x, z), carts: Boolean(plan.grocery) }));
    // The tills: each staffed lane (its shopper's place, its cashier's), each self-checkout, a
    // small shop's counter.
    for (const f of plan.fixtures || []) {
      if (f.role === "checkout") {
        const pts = lanePoints(f);
        S.tills.push({ kind: "staffed", lane: f.lane, local: pts.shopper, cashier: pts.cashier, at: F.at(pts.shopper.z, pts.shopper.x), cashierAt: F.at(pts.cashier.z, pts.cashier.x) });
      } else if (f.role === "self_checkout") {
        const s = S.grid.nearestFree(f.x - Math.sin(f.yaw) * (f.deep / 2 + 0.4), f.z - Math.cos(f.yaw) * (f.deep / 2 + 0.4)) || { x: f.x, z: f.z };
        S.tills.push({ kind: "self", local: s, at: F.at(s.z, s.x), kiosk: f.kiosk });
      } else if (f.role === "till" || f.role === "counter" || f.role === "bar") {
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
      if (!b.isEmpty()) { b.getCenter(c); t.box = { x0: b.min.x, x1: b.max.x, z0: b.min.z, z1: b.max.z }; } else c.setFromMatrixPosition(t.obj.matrixWorld);
      t.at = { x: c.x, z: c.z }; t.built = true;
    }
    return t.at;
  }
  //: How far ``here`` is from a till: from the edge of a fitted one's counter as built (a long
  //: checkout counter's middle was more than ASK_M from its customer end), else from its spot.
  function tillDist(t, here) {
    const at = tillAt(t);
    if (t.box) return Math.hypot(Math.max(t.box.x0 - here.x, 0, here.x - t.box.x1), Math.max(t.box.z0 - here.z, 0, here.z - t.box.z1));
    return Math.hypot(at.x - here.x, at.z - here.z);
  }
  //: A fitted interior made walkable (fitted-floor.mjs): its frame ``F``, its ``plan`` (the grid
  //: of what stands on its floor) and ``parent``, whose parent the carts are drawn in. The other
  //: shoppers are walked in it from then on as in a shop room.
  function navigate({ F, plan, parent }) {
    if (!S.place || (S.plan && !S.plan.fitted)) return false;
    Object.assign(S, { F, plan, floorY: F.y, parent, agents: new Map(), shelvesN: -1 });
    // The baskets (a supermarket's carts too) by the door, taken off the floor before it is walked.
    const stacks = carrierStacks({ doorX: plan.doorX ?? 0, width: plan.width, free: (x, z) => canWalkFitted(plan, x, z), carts: Boolean(plan.grocery) });
    for (const st of stacks) { const [h, o] = st.half; takeQuad(plan.occ, [st.x - h, st.z - o, st.x + h, st.z - o, st.x + h, st.z + o, st.x - h, st.z + o], 0.18); }
    S.grid = storeNav(plan, canWalkFitted, 0.3);
    placeStacks(stacks);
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
  //: The one to lift where ``it`` is in a stack: the top of its column (the same product at the
  //: same place on the board, higher), so nothing is left standing on air.
  function topOf(it) {
    let top = it;
    for (const o of S.items) if (!o.gone && o.sku === it.sku && o.obj === it.obj && o.local.y > top.local.y + 0.004 && Math.abs(o.local.x - it.local.x) < 0.004 && Math.abs(o.local.z - it.local.z) < 0.004) top = o;
    return top;
  }
  async function take(it0) {
    const it = topOf(it0);
    const r = await send("shelf_take", { place: S.place, item: it.sku });
    if (!r.ok) { notify(r.error); return r; }
    hide(it);
    const t = r.trolley, load = trolleyLoad(R, t.lines), sub = Object.entries(t.lines).reduce((a, [id, n]) => a + priceOf(id) * n, 0);
    // With a basket or a cart: in your hand first (a click on the basket or cart puts it in);
    // one already in your hand goes into it now.
    if (S.you) { if (S.hand) toCarrier(); S.hand = it.sku; }
    notify(`${name(it.sku)} — ${R.fmt(priceOf(it.sku))}. ${t.carrier === "hands" ? "In your hands" : `In your hand: click your ${t.carrier} to put it in`}. ${load.units} ${load.units === 1 ? "thing" : "things"}, ${R.fmt(sub)} before tax.`);
    carry(t.carrier);
    return r;
  }
  //: Put one ``sku`` back on the shelf: into ``spot`` (one of its own places now empty, where a
  //: click put it: back where it came from or along the shelf), else the last place taken from.
  async function putBack(sku, spot = null) {
    const r = await send("shelf_return", { place: S.place, item: sku });
    if (!r.ok) { notify(r.error); return r; }
    const it = spot && spot.gone && spot.sku === sku ? spot : [...S.items].reverse().find((x) => x.sku === sku && x.gone);
    // (Into the lowest empty place of its stack: never onto air.)
    if (it) { let low = it; for (const o of S.items) if (o.gone && o.sku === sku && o.obj === it.obj && o.local.y < low.local.y - 0.004 && Math.abs(o.local.x - it.local.x) < 0.004 && Math.abs(o.local.z - it.local.z) < 0.004) low = o; show(low); }
    if (S.hand === sku) S.hand = null;
    else if (S.you) { const i = S.you.got.lastIndexOf(sku); if (i >= 0) { S.you.got.splice(i, 1); regoods(S.you); } }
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
    // (A lane closed at this hour: the cashier from the open lane serves you where you stand --
    // nobody who walks up to a counter is turned away from paying. The owner, 2026-12-14.)
    if (t.kind === "staffed" && !laneOpen(t, hour)) notify(`Lane ${t.lane} is closed: the cashier from lane 1 comes over.`);
    const r = await send("pay_lane", { place: S.place, lane: t.kind });
    if (!r.ok) { notify(r.error); return r; }
    const n = r.lines.reduce((a, l) => a + l.qty, 0);
    notify(`${t.kind === "self" ? "Scanned and paid" : "Paid"} ${R.fmt(r.total)}${r.tax ? ` (${R.fmt(r.tax)} of it tax)` : ""} for ${n} ${n === 1 ? "thing" : "things"}: yours, ${carried(R, self()?.inventory).length ? "in your hands (things of use in your inventory, I)" : "in your inventory (I)"}.${r.bags?.length ? ` ${r.bags.reduce((a, b) => a + b.qty, 0)} that would not go in the bag, or more than you can carry, are by the door: click them to pick them up, or stow them in your car.` : ""}`);
    // (What you were holding as you paid -- else the last thing rung up -- is in your hand now.)
    bought(S.hand && r.lines.some((l) => l.item === S.hand) ? S.hand : r.lines.at(-1)?.item, r.lines);
    sync(true);
    S.hand = null;
    if (S.you) { S.you.got = []; regoods(S.you); }
    return r;
  }
  async function carrier(kind) {
    const r = await send("shop_carrier", { place: S.place, carrier: kind });
    if (!r.ok) { notify(r.error); return r; }
    carry(kind);
    notify(kind === "hands" ? "Put the basket back." : `Took a ${kind}. Click anything on the shelves to take it into your hand, then click the ${kind} to put it in.`);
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
    const g = grabHere(here);
    if (g && !it) out.push({ id: g.id, label: g.label, key: "G", run: g.run });
    // (A shop with no room by its door for a stack: a basket from the counter, as before.)
    if (!S.stacks.length && (!t || t.carrier === "hands") && (atDoor || !S.F)) out.push({ id: "basket", label: "Take a basket", key: "", run: () => carrier("basket") });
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
  //: The question as you come up to a till carrying something unpaid: {id, text, yes, no, run} or
  //: null. Its id changes with what you carry, so it is asked again when you come back with more.
  //: Always, at any till (2026-12-14, the owner: "when you walk up to the counter ... the prompt
  //: always pops up allowing you to pay, leave and gain the items"): with something to pay for,
  //: Buy (it is yours, in your hands or your inventory), Buy and leave, or Not yet; with nothing, leave the shop
  //: or go on shopping. The nearest till, an open lane's or not (a closed lane's shopper is served
  //: by the open lane's cashier: pay). ``leave``: the page's way out of the shop.
  function offer(here, hour = 12, { leave = null } = {}) {
    if (!S.place) return null;
    const tl = S.tills.map((q) => ({ q, d: tillDist(q, here) })).filter((x) => x.d < ASK_M).sort((a, b) => a.d - b.d)[0]?.q;
    if (!tl) return null;
    const t = trolley(), q = t ? buyQuestion(t.lines, { name, price: priceOf, fmt: R.fmt, self: tl.kind === "self" }) : null;
    if (q) {
      const extra = leave ? [{ label: "Buy and leave", run: async () => { const r = await pay(tl, hour); if (r?.ok) leave(); } }] : [];
      return { id: `buy:${S.place.id}:${q.key}`, label: "Buy", text: q.text, yes: "Buy", no: "Not yet", extra, run: () => pay(tl, hour) };
    }
    return { id: `till:${S.place.id}:empty`, label: "Till", text: "Nothing to pay for yet: take things off the shelves, or leave the shop.",
      yes: leave ? "Leave the shop" : "OK", no: "Keep shopping", run: () => leave?.() };
  }
  //: Walking out: what is unpaid goes back (the page calls this at the door).
  async function close(quiet = false) {
    const p = self(), had = p?.trolley && S.place && String(p.trolley.place) === String(S.place.id) && Object.keys(p.trolley.lines).length;
    if (S.place && p?.trolley) {
      const r = await send("trolley_leave", { place: S.place });
      if (!quiet && had && r?.ok) notify(`You leave the ${p.trolley?.carrier === "hands" ? "things" : p.trolley?.carrier || "basket"} by the door: what you had not paid for goes back on the shelves.`);
    }
    dropYou();
    for (const d of S.dropped) d.g?.removeFromParent();
    S.dropped = []; S.hand = null;
    for (const st of S.stacks) st.group?.removeFromParent();
    S.stacks = [];
    for (const a of S.agents.values()) dropCarrier(a);
    for (const it of S.items) if (it.fine) unfine(it);
    dropFine();
    S.place = null; S.F = null; S.plan = null; S.items = []; S.tills = []; S.agents = new Map(); S.grid = null;
  }

  // ---- the basket or cart you have ------------------------------------------------------------------
  //: Yours is drawn as the other shoppers' are (holderOf, addGood): the model and what you have put
  //: in it. ``S.you.held``: in your hands (a basket) or pushed (a cart); else left where you let go.
  function carry(kind) {
    if (kind === "hands" || !kind) { dropYou(); return; }
    if (S.you?.carrier === kind) return;
    dropYou();
    const lines = trolley()?.lines || {}, got = [];
    for (const [id, n] of Object.entries(lines)) for (let k = 0; k < n; k += 1) got.push(id);
    if (S.hand) { const i = got.lastIndexOf(S.hand); if (i >= 0) got.splice(i, 1); }
    S.you = { id: "you", carrier: kind, carrierOn: true, out: false, got: [], goods: [], holder: null, held: true, from: S.you?.from };
    holderOf(S.you);
    S.you.pending = got;
  }
  function dropYou() {
    if (!S.you) return;
    dropCarrier(S.you); S.you = null;
  }
  //: Its goods laid in again from ``got`` (after one is taken out from among them).
  function regoods(a) {
    for (const g of a.goods) g?.removeFromParent();
    a.goods = [];
    for (const sku of a.got.slice(0, GOODS_DRAWN[a.carrier])) addGood(a, sku);
  }
  //: Where your basket or cart is now (world), or null.
  function yoursAt() {
    const h = S.you?.holder;
    return h ? { x: h.position.x, y: h.position.y, z: h.position.z, kind: S.you.carrier, held: S.you.held } : null;
  }
  //: Each frame: the basket held a little in front and to the right; the cart pushed ahead (and
  //: left where you let go of it).
  function frame(you) {
    const a = S.you;
    if (!a || !S.place) return;
    if (!a.holder) { holderOf(a); return; }
    if (a.pending) { a.got.push(...a.pending); a.pending = null; regoods(a); }
    if (!a.held) return;
    const fx = -Math.sin(you.yaw), fz = -Math.cos(you.yaw), rx = -fz, rz = fx;
    const cart = a.carrier === "cart", ahead = cart ? 0.85 : 0.32, side = cart ? 0 : 0.26;
    a.holder.position.set(you.x + fx * ahead + rx * side, S.floorY + (cart ? 0 : 0.42), you.z + fz * ahead + rz * side);
    a.holder.rotation.y = you.yaw;
  }
  //: The product in your hand (taken off a shelf, out of your basket, up off the floor): into the
  //: basket or cart with a click on it; back onto the shelf, or down where you click.
  function toCarrier() {
    const a = S.you, sku = S.hand;
    if (!a || !sku) return false;
    a.got.push(sku); addGood(a, sku); S.hand = null;
    notify(`The ${name(sku).toLowerCase()} is in your ${a.carrier}.`);
    return true;
  }
  function fromCarrier() {
    const a = S.you;
    if (!a || S.hand || !a.got.length) return null;
    const sku = a.got.pop();
    regoods(a); S.hand = sku;
    return sku;
  }
  //: Set the product in your hand down on the floor at ``at`` ({x, y, z}): it is not yours any
  //: more (back on the shop's books) and lies there till someone picks it up.
  async function putDown(sku, at) {
    const r = await send("shelf_return", { place: S.place, item: sku });
    if (!r.ok) { notify(r.error); return r; }
    if (S.hand === sku) S.hand = null;
    const d = { sku, x: at.x, y: at.y ?? S.floorY, z: at.z, g: null };
    S.dropped.push(d);
    kit?.build(sku, { tier: "near", upright: true }).then((g) => {
      if (!g || !S.place || !S.dropped.includes(d)) return;
      g.traverse((o) => { if (o.isMesh) o.userData.sharedModel = true; });
      g.userData.shared = true; g.position.set(d.x, d.y, d.z); g.rotation.y = (hash32(sku, Math.round(d.x * 10)) % 628) / 100;
      d.g = g; S.parent?.parent?.add(g);
    }).catch(() => {});
    notify(`You set the ${name(sku).toLowerCase()} down.`);
    return r;
  }
  async function takeDropped(d) {
    const r = await send("shelf_take", { place: S.place, item: d.sku });
    if (!r.ok) { notify(r.error); return r; }
    d.g?.removeFromParent(); S.dropped = S.dropped.filter((x) => x !== d);
    if (S.you) { if (S.hand) toCarrier(); S.hand = d.sku; } else carry(r.trolley?.carrier);
    return r;
  }
  // ---- the stacks by the door ------------------------------------------------------------------------
  //: Each stack in the world, with its models (drawn as kit models are: one built, the rest copies).
  function placeStacks(list) {
    for (const st of S.stacks) st.group?.removeFromParent();
    S.stacks = list.map((st) => {
      const w = S.F.at(st.z, st.x), w2 = S.F.at(st.z, st.x + st.along[0]), stand = stackStand(st, S.plan?.doorX ?? 0);
      return { ...st, world: { x: w.x, z: w.z }, yaw: Math.atan2(w2.x - w.x, w2.z - w.z), stand, standW: S.F.at(stand.z, stand.x), n: CARRIERS[st.kind].n, shown: -1, group: null, models: [] };
    });
    if (!kit || !S.parent) return;
    for (const st of S.stacks) {
      const sku = st.kind === "cart" ? "shopping_cart" : "shopping_basket";
      kit.build(sku, { tier: "near" }).then((g) => {
        if (!g || !S.stacks.includes(st)) return;
        g.traverse((o) => { if (o.isMesh) o.userData.sharedModel = true; });
        const grp = new THREE.Group(); grp.name = `shop-${st.kind}s`; grp.userData.shared = true;
        grp.position.set(st.world.x, S.floorY, st.world.z); grp.rotation.y = st.yaw;
        g.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(g), size = box.getSize(new THREE.Vector3());
        // (Along the wall each model's long side: turned a quarter if it is across.)
        const turn = size.x > size.z ? Math.PI / 2 : 0, C = CARRIERS[st.kind];
        for (let i = 0; i < st.n; i += 1) {
          const m = i ? g.clone() : g;
          m.rotation.y = turn;
          if (st.kind === "cart") m.position.set(0, 0, -st.half[0] + C.l / 2 + i * C.step);
          else m.position.set(0, i * C.rise, 0);
          grp.add(m); st.models.push(m);
        }
        st.group = grp; st.shown = -1;
        S.parent?.parent?.add(grp);
      }).catch(() => {});
    }
  }
  //: How many are left in each stack: less those out on the floor (the other shoppers', yours).
  function stacksNow() {
    for (const st of S.stacks) {
      if (!st.models.length) continue;
      let out = 0;
      for (const a of S.agents.values()) if (a.carrierOn && !a.out && a.carrier === st.kind) out += 1;
      if (S.you?.carrier === st.kind && S.you.from === st) out += 1;
      const n = Math.max(1, st.n - out);
      if (n === st.shown) continue;
      st.shown = n;
      // Carts off the end nearer the door; baskets off the top.
      st.models.forEach((m, i) => { m.visible = st.kind === "cart" ? i >= st.n - n : i < n; });
    }
  }
  //: What G does here, if anything: take a basket or a cart off its stack, take hold of yours
  //: where you left it, or let go of it. {id, label, run} or null.
  function grabHere(here) {
    if (!S.place) return null;
    const a = S.you;
    if (a?.held) return { id: "letgo", label: `Let go of the ${a.carrier}`, run: () => { a.held = false; notify(`You leave the ${a.carrier} here. G beside it to take it again; click it to take something out.`); } };
    const at = yoursAt();
    if (a && at && Math.hypot(at.x - here.x, at.z - here.z) < 1.6) return { id: "hold", label: `Take hold of your ${a.carrier}`, run: () => { a.held = true; } };
    if (a) return null;
    const st = S.stacks.map((q) => ({ q, d: Math.hypot(q.world.x - here.x, q.world.z - here.z) })).filter((q) => q.d < q.q.half[0] + 1.3).sort((x, y) => x.d - y.d)[0]?.q;
    if (!st) return null;
    return { id: st.kind, label: st.kind === "cart" ? "Take a cart" : "Grab a basket", run: () => carrier(st.kind).then((r) => { if (r?.ok !== false && S.you) S.you.from = st; return r; }) };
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
    // Your basket or cart in the way too: pushed ahead of you, or left standing where you let go.
    const yours = yoursAt(), extra = [body];
    if (yours) { const l = S.F.local(yours.x, yours.z); extra.push({ id: "you:carrier", of: "you", x: l.v, z: l.u, moving: Boolean(yours.held && you.moving), vx: 0, vz: 0, yaw: 0 }); }
    steer([...list, ...extra], dt, S.grid);
    stacksNow();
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
    // (Off its stack by the door, where there is one.)
    const stack = S.stacks.find((q) => q.kind === a.carrier), atStack = stack && S.grid.nearestFree(stack.stand.x, stack.stand.z);
    if (a.carrier !== "hands" && !a.carrierOn) steps.push({ x: (atStack || door).x, z: (atStack || door).z, dwell: 1.4, label: `taking a ${a.carrier}`, act: "carrier" });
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
    if (a.carrier === "basket") steps.push({ x: (atStack || door).x, z: (atStack || door).z, dwell: 1.1, label: "putting the basket back", act: "drop" });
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
        best = topOf(best);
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

  return { room, fitted, pay, navigate, offer, navigable: () => Boolean(S.plan?.fitted && S.grid), hand: () => S.hand, yoursAt, youGot: () => S.you?.got.slice() || [], toCarrier, fromCarrier, putDown, takeDropped, dropped: () => S.dropped, grabHere,
    stacks: () => S.stacks.map((q) => ({ kind: q.kind, x: q.world.x, z: q.world.z, shown: q.shown, n: q.n, drawn: Boolean(q.group) })), placeId: () => S.place?.id ?? null, stocked, till, near, pickAt, itemsNear, spacesFor, putBack, priceOf, detail, fineCount: () => S.items.filter((x) => x.fine).length, REACH_M, actions, take, close, frame, walk, step, active: () => Boolean(S.place), counterItems: () => S.items.length, has: (sku) => S.items.some((x) => x.sku === sku), state: () => ({ place: S.place?.id || null, fitted: Boolean(S.plan?.fitted), carts: Boolean(S.plan?.grocery), stacks: S.stacks.map((q) => `${q.kind}:${q.shown}`), you: S.you ? { carrier: S.you.carrier, held: S.you.held, got: S.you.got.length, drawn: S.you.goods.filter(Boolean).length } : null, hand: S.hand, dropped: S.dropped.length, shelves: S.plan?.shelves?.length || 0, items: S.items.length, gone: S.items.filter((x) => x.gone).length, byNpc: S.items.filter((x) => x.gone && x.byNpc).length, tills: S.tills.map((t) => ({ kind: t.kind, lane: t.lane, line: t.queue?.ids.slice() || [], at: { x: +t.at.x.toFixed(2), z: +t.at.z.toFixed(2) }, up: Boolean(t.queue), shopper: t.fitted && t.local ? S.F.at(t.local.z, t.local.x) : undefined })), agents: [...S.agents.values()].map((a) => ({ id: a.id, x: a.x, z: a.z, staff: a.staff, step: a.t?.i, label: a.t?.steps[a.t.i]?.label, why: a.t?.log.at(-1)?.why || null, list: a.list ? a.list.length : 0, got: a.got?.length || 0, carrier: a.carrier || null, carrierOn: Boolean(a.carrierOn), drawn: a.goods?.filter(Boolean).length || 0, holder: Boolean(a.holder), paid: Boolean(a.paid), out: Boolean(a.out), cart: a.ghost ? { x: a.ghost.x, z: a.ghost.z } : null })) }) };
}
