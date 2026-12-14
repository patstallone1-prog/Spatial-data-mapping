// Trying clothes on in a clothing or a shoe shop, then buying them.
//
// What is worn is a thing the shop sells like any other (rules.json items with ``figure``: the
// avatar creator's own outfits, shoes and hat, docs/avatar-builder.mjs), shown in the shop on
// plain grey mannequins by the window, on its rails, and on stands. Standing by one you put it on:
// it is taken off the shelf into your hands as anything else is (shopping.mjs ``shelf_take``) and
// your figure changes into it there and then. Nothing here takes money. What you are trying on
// is yours once the till has been paid (it is in your inventory: you go on wearing it, and the
// look kept on this device is changed), and comes off again if it is no longer in your hands
// unpaid (put back, or the shop walked out of). A garment you own is put on and taken off as
// anything worn is (the world's ``use``: ``p.worn``), and your figure follows that.
//
// The first half is pure (tests/city_try_on.test.mjs); createTryOn is the page's side.

import { storesAt } from "./core.mjs";

//: The body slot a worn thing takes in the world (rules ``wear``) for each slot of the figure.
export const BODY_SLOT = { outfit: "outfit", shoes: "feet", hat: "head" };
export const FIGURE_SLOTS = Object.keys(BODY_SLOT);
//: At most this many figures built in a room (each is a body of its own), this many of them
//: whole mannequins; how near one you stand to try what it shows.
export const TRY = { most: 4, mannequins: 2, reach_m: 1.6, tick_ms: 500, lag_ms: 1500, key: "kerbside:wardrobe" };
//: What a figure wears when nothing else is said (avatar-builder.mjs defaultAvatar).
export const PLAIN = { male: { outfit: "outfit/male_casualsuit01" }, female: { outfit: "outfit/female_casualsuit01" }, shoes: "shoes/shoes01", hat: "" };
//: The walker's figure is CREATOR_DEFAULT_HEIGHT_M tall drawn AVATAR_HEIGHT tall (page module 22).
const SCALE = 1.75 / 1.7;
const RAIL_BAR_M = 1.55, STAND_M = 0.45;

//: A thing worn on the figure: {id, name, price, slot, bodySlot, part: {male, female}}, or null.
export function wearSpec(R, id) {
  const it = id ? R.items[id] : null, f = it?.figure;
  if (!f || !BODY_SLOT[f.slot] || !f.part) return null;
  return { id, name: it.name, price: it.price, slot: f.slot, bodySlot: it.wear || BODY_SLOT[f.slot], part: f.part };
}
//: The body of the figure a look is drawn as: "male" | "female", or null for the Soldier (who
//: wears nothing of the creator's) and for no look at all.
export function bodyOf(look) {
  if (!look || look.avatar?.model === "soldier") return null;
  return look.avatar?.body === "female" ? "female" : "male";
}
//: Whether a place with these keys sells anything worn on the figure.
export function sellsWear(R, keys) {
  return storesAt(R, [...(keys || [])]).some((st) => st.items.some((id) => R.items[id]?.figure));
}
//: What a place with these keys offers a ``body`` to wear: item ids, in the shop's own order.
export function offered(R, keys, body) {
  const out = [];
  for (const st of storesAt(R, [...(keys || [])])) for (const id of st.items) {
    const w = wearSpec(R, id);
    if (w && w.part[body] && !out.includes(id)) out.push(id);
  }
  return out;
}
//: A look with some of its figure's slots changed (``parts``: {slot: catalogue id}); the look
//: given is left as it was.
export function lookWith(look, parts) {
  return { ...look, avatar: { ...(look?.avatar || {}), ...parts } };
}
//: What slot ``slot`` of a look's figure shows now.
export function partOf(look, slot) {
  const a = look?.avatar || {}, body = bodyOf(look) || "male";
  return slot in a ? a[slot] : PLAIN[body][slot] ?? PLAIN[slot] ?? "";
}

function seeded(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  let a = h >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const shuffled = (list, r) => { const a = [...list]; for (let i = a.length - 1; i > 0; i -= 1) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

//: Where a shop shows what it sells to wear, for a ``body``: the same every visit. Each display
//: is {id, kind, x, z, yaw, items: {outfit: [], shoes: [], hat: []}} in the room's own frame (x
//: across, z in from the front, yaw the way it faces):
//:   - "mannequin": a whole grey figure where the plan has one by the window, wearing an outfit,
//:     shoes and perhaps the hat;
//:   - "hanger": an outfit hung facing out from a wall rail, the rest of the rail's behind it
//:     (looked through one at a time);
//:   - "stand": a pair of shoes on a stand, at a rail's place in a shop that sells no outfits.
//: Everything offered is on some display where there is one that can show it.
export function displayPlan(R, place, plan, body, { most = TRY.most } = {}) {
  const ids = offered(R, place?.keys, body), fixtures = plan?.fixtures || [];
  if (!ids.length || !fixtures.length) return [];
  const r = seeded(`${place.id}|try-on`);
  const by = (slot) => shuffled(ids.filter((id) => wearSpec(R, id).slot === slot), r);
  const outfits = by("outfit"), shoes = by("shoes"), hats = by("hat");
  const men = fixtures.filter((f) => f.role === "mannequin").slice(0, Math.min(TRY.mannequins, most));
  const rails = fixtures.filter((f) => f.role === "rail").sort((a, b) => a.z - b.z || a.side - b.side);
  // The rails used: spread down the shop, from the front.
  const want = Math.min(rails.length, Math.max(0, most - men.length)), picked = [];
  for (let i = 0; i < want; i += 1) picked.push(rails[want === 1 ? 0 : Math.round(i * (rails.length - 1) / (want - 1))]);
  const one = (kind, f, i) => ({ id: `${kind}:${i}`, kind, x: f.x, z: f.z, yaw: kind === "mannequin" ? 0 : Math.atan2(-(f.side || 1), 0), w: f.w, d: f.d, items: { outfit: [], shoes: [], hat: [] } });
  const figures = men.map((f, i) => one("mannequin", f, i));
  let railKind = [...new Set(picked)].map((f, i) => one(outfits.length ? "hanger" : "stand", f, i));
  // With no mannequin to wear them, the shoes of a shop that also sells outfits have the last rail.
  if (!figures.length && outfits.length && shoes.length && railKind.length > 1) { const last = railKind[railKind.length - 1]; last.kind = "stand"; last.id = "stand:0"; }
  const hangers = railKind.filter((d) => d.kind === "hanger"), stands = railKind.filter((d) => d.kind === "stand");
  const deal = (list, to, slot, from = 0) => { if (to.length) list.forEach((id, i) => to[(from + i) % to.length].items[slot].push(id)); };
  // Outfits: one on each mannequin, the rest on the rails (or, with no rail, on the mannequins too).
  const first = outfits.slice(0, figures.length), rest = outfits.slice(figures.length);
  deal(first, figures, "outfit");
  deal(rest, hangers.length ? hangers : figures, "outfit");
  // Shoes: on the mannequins' feet and on the stands.
  deal(shoes, [...figures, ...stands], "shoes");
  if (figures.length) deal(hats, [figures[0]], "hat");
  return [...figures, ...railKind].filter((d) => d.items.outfit.length || d.items.shoes.length || d.items.hat.length);
}
//: The slots of a display you can try (what it shows of its kind).
export function slotsOf(display) {
  const can = display.kind === "mannequin" ? FIGURE_SLOTS : display.kind === "hanger" ? ["outfit"] : ["shoes"];
  return can.filter((s) => display.items[s].length);
}
//: The display within reach of (x, z) in the room's frame, the nearest: or null.
export function displayNear(displays, x, z, reach = TRY.reach_m) {
  let best = null, bd = reach;
  for (const d of displays || []) { const k = Math.hypot(d.x - x, d.z - z); if (k <= bd) { bd = k; best = d; } }
  return best;
}

//: What has become of what is being tried on (``tried``: {slot: {item, had, at}}; ``had`` is how
//: many of it you owned when you put it on), by what the world says you hold: [{slot, item,
//: what}], ``what`` "bought" (there is one more of it in your inventory: paid for) or "gone" (no
//: longer in your hands unpaid: put back, or the shop left). Nothing is said of one taken less
//: than ``lag_ms`` ago: the world may not have answered yet.
export function triedFate(tried, p, now, lag = TRY.lag_ms) {
  const out = [], lines = p?.trolley?.lines || {}, inv = p?.inventory || {};
  for (const [slot, t] of Object.entries(tried || {})) {
    if ((inv[t.item] || 0) > (t.had || 0)) out.push({ slot, item: t.item, what: "bought" });
    else if (!(lines[t.item] > 0) && now - (t.at || 0) >= lag) out.push({ slot, item: t.item, what: "gone" });
  }
  return out;
}
//: What of yours the figure should change into or out of, by what the world says you wear
//: (``p.worn``: {body slot: item}; ``applied``: {body slot: item} already on the figure): [{slot,
//: bodySlot, item (null: taken off), part}]. A thing with no part for this body is not worn.
export function wornChanges(R, applied, p, body) {
  const out = [], worn = p?.worn || {}, inv = p?.inventory || {};
  for (const slot of FIGURE_SLOTS) {
    const bodySlot = BODY_SLOT[slot], w = wearSpec(R, worn[bodySlot]);
    const item = w && w.slot === slot && inv[w.id] > 0 && body && w.part[body] ? w.id : null;
    if (item !== (applied?.[bodySlot] || null)) out.push({ slot, bodySlot, item, part: item ? w.part[body] : null });
  }
  return out;
}

//: The page's side. ``wardrobe`` is the page's (module 30): {avatars() -> the avatar builder,
//: look() -> the look kept on this device, show(look) (drawn, not kept), keep(look) (drawn and
//: kept)}; without it nothing is offered.
export function createTryOn({ THREE, R, send, notify, self, wardrobe, placeArg, refresh = () => {}, storage = globalThis.localStorage }) {
  const tried = {};   // {slot: {item, place, had, at}}
  let mine = { applied: {}, base: {} };
  try { const kept = JSON.parse(storage?.getItem(TRY.key) || "null"); if (kept?.applied && kept?.base) mine = { applied: kept.applied, base: kept.base }; } catch { /* nothing kept */ }
  const keepMine = () => { try { storage?.setItem(TRY.key, JSON.stringify(mine)); } catch { /* private mode */ } };
  let here = null, turn = 0, last = 0, busy = false, grey = null;
  const V = THREE ? new THREE.Vector3() : null;
  const nameOf = (id) => (R.items[id]?.name || id).toLowerCase();
  const sells = (place) => Boolean(wardrobe && place && sellsWear(R, place.keys));

  //: The walker drawn as the kept look with what is being tried on over it.
  function show() {
    const look = wardrobe?.look?.(), body = bodyOf(look);
    if (!body) return;
    const parts = {};
    for (const [slot, t] of Object.entries(tried)) { const part = wearSpec(R, t.item)?.part[body]; if (part) parts[slot] = part; }
    wardrobe.show(Object.keys(parts).length ? lookWith(look, parts) : look);
  }

  // ---- the displays ----------------------------------------------------------------------------
  const greyMap = () => {
    if (!grey) {
      grey = new THREE.DataTexture(new Uint8Array([188, 185, 180, 255]), 1, 1);
      grey.colorSpace = THREE.SRGBColorSpace; grey.needsUpdate = true;
    }
    return grey;
  };
  const partsOf = (d, body) => {
    const cur = (slot) => { const id = d.items[slot][d.at[slot]]; return id ? wearSpec(R, id).part[body] : ""; };
    return { body, hair: "", facial_hair: "", outfit: (d.kind !== "stand" && cur("outfit")) || PLAIN[body].outfit, shoes: d.kind === "hanger" ? "" : cur("shoes"), hat: d.kind === "mannequin" ? cur("hat") : "" };
  };
  //: A built figure made the display it is: a grey mannequin in the clothes, a garment alone on
  //: its rail, a pair of shoes alone on a stand. (Again after every change of its parts: the
  //: builder puts the skin back.)
  function style(d, figure) {
    figure.root.traverse((n) => {
      if (!n.isSkinnedMesh) return;
      const slot = n.userData.slot;
      n.castShadow = false; n.userData.shared = true;
      const moulded = () => { n.material.map = greyMap(); n.material.color.set(0xffffff); n.material.needsUpdate = true; };
      if (slot === "body") { n.visible = d.kind === "mannequin"; if (n.visible) moulded(); }
      else if (slot === "outfit") { n.visible = d.kind !== "stand"; if (n.visible && !d.items.outfit.length) moulded(); }   // (a shoe shop's mannequin: its clothes part of the figure)
      else if (slot === "shoes") n.visible = d.kind !== "hanger";
      else if (slot === "hat") n.visible = d.kind === "mannequin";
      else n.visible = false;   // no face: eyes, lashes, brows
    });
  }
  // The box of what is drawn of a figure, in ``frame``'s own space (frame at rest, not yet placed).
  function boundsOf(frame) {
    const box = new THREE.Box3(), part = new THREE.Box3();
    frame.updateMatrixWorld(true);
    frame.traverse((n) => {
      if (!n.isSkinnedMesh || !n.visible) return;
      n.skeleton.update();
      n.computeBoundingBox();
      box.union(part.copy(n.boundingBox).applyMatrix4(n.matrixWorld));
    });
    return box;
  }
  async function mount(room, d, body, builder) {
    const figure = await builder.build(partsOf(d, body));
    if (room.turn !== turn) { figure.dispose(); return; }
    style(d, figure);
    // Standing as the walker stands at rest, not with its arms out as it was modelled.
    const idle = figure.animations.find((c) => /^idle$/i.test(c.name)) || figure.animations.find((c) => /idle|stand/i.test(c.name));
    if (idle) { const mixer = new THREE.AnimationMixer(figure.root); mixer.clipAction(idle).play(); mixer.update(0); }
    const fit = new THREE.Group(); fit.scale.setScalar(SCALE); fit.add(figure.root);
    const holder = new THREE.Group(); holder.name = `try-on-${d.id}`; holder.userData.shared = true; holder.add(fit);
    // Its feet on the floor, its collar under the rail, its soles on the stand: by what is drawn of it.
    let low = 0, top = 1.5 * SCALE;
    try { const b = boundsOf(holder); if (Number.isFinite(b.min.y) && Number.isFinite(b.max.y)) { low = b.min.y; top = b.max.y; } } catch (error) { console.warn("kerbside: a shop display could not be measured", error); }
    const own = [];
    const solid = (w, h, dp, y, colour) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, dp), new THREE.MeshBasicMaterial({ color: colour })); m.position.y = y; holder.add(m); own.push(m); return m; };
    if (d.kind === "mannequin") { fit.position.y = -low; solid(0.36, 0.02, 0.36, 0.008, 0x8d8a85); fit.position.y += 0.018; }
    else if (d.kind === "hanger") {
      // Hung from the rail by its collar: a hook from the bar, a hanger's bar across the shoulders.
      const collar = RAIL_BAR_M - 0.09;
      fit.position.y = collar - top;
      solid(0.012, 0.11, 0.012, RAIL_BAR_M - 0.045, 0x8c8f93);
      solid(0.36, 0.014, 0.02, collar - 0.012, 0x8c8f93);
    } else { solid(0.42, STAND_M, 0.36, STAND_M / 2, 0xd9d4ca); fit.position.y = STAND_M - low; }
    holder.position.set(d.x, 0, d.z); holder.rotation.y = d.yaw;
    room.group.add(holder);
    room.figures.set(d.id, { figure, holder, own });
  }
  function dropFigure(f) {
    f.holder.removeFromParent();
    f.figure.root.traverse((n) => { if (n.isSkinnedMesh) n.material?.dispose?.(); });   // (its own copies; the files' pictures stay the builder's)
    f.figure.dispose();
    for (const m of f.own) { m.geometry.dispose(); m.material.dispose(); }
  }
  //: The room you have walked into, dressed: the displays of ``place`` built into ``room`` (the
  //: page's group for it, at the shop's front) from its plan. One at a time: each is a download.
  function dress(place, plan, room) {
    leave();
    if (!sells(place) || !plan || !room) return;
    const body = bodyOf(wardrobe.look?.()) || "male";   // (the Soldier is shown the men's)
    const displays = displayPlan(R, place, plan, body).map((d) => ({ ...d, at: { outfit: 0, shoes: 0, hat: 0 } }));
    if (!displays.length) return;
    const group = new THREE.Group(); group.name = "try-on-displays"; group.userData.shared = true; room.add(group);
    const mineNow = here = { place, plan, room, group, displays, body, figures: new Map(), turn: ++turn, ready: false };
    (async () => {
      const builder = await wardrobe.avatars();
      for (const d of displays) { if (mineNow.turn !== turn) return; await mount(mineNow, d, body, builder); }
      mineNow.ready = true;
    })().catch((error) => console.warn("kerbside: the shop's displays could not be built", error));
  }
  //: The room left: its displays gone. (What is being tried on is the world's to say: frame().)
  function leave() {
    turn += 1;
    if (!here) return;
    for (const f of here.figures.values()) dropFigure(f);
    here.group.removeFromParent();
    here = null;
  }
  async function next(d, slot) {
    d.at[slot] = (d.at[slot] + 1) % d.items[slot].length;
    const f = here?.figures.get(d.id);
    if (f) { await f.figure.set(partsOf(d, here.body)); style(d, f.figure); }
    refresh();
  }

  // ---- trying on -------------------------------------------------------------------------------
  async function tryOn(place, item) {
    const w = wearSpec(R, item), p = self(), body = bodyOf(wardrobe?.look?.());
    if (!w || !p || busy) return;
    if (!body || !w.part[body]) { notify(body ? `The ${nameOf(item)} is not made for your figure.` : "Clothes go on a figure made in Customize avatar: the Soldier keeps the uniform."); return; }
    busy = true;
    try {
      const was = tried[w.slot];
      if (was && was.item === item) return;
      if (was) { await send("shelf_return", { place: placeArg(place), item: was.item, qty: 1 }); delete tried[w.slot]; }
      const r = await send("shelf_take", { place: placeArg(place), item, qty: 1 });
      if (!r?.ok) { notify(r?.error || "It could not be taken down."); show(); return; }
      tried[w.slot] = { item, place: String(place.id), had: p.inventory?.[item] || 0, at: Date.now() };
      show();
      notify(`You have the ${nameOf(item)} on (${R.fmt(w.price)}): pay at the till to keep it, or put it back.`);
    } finally { busy = false; refresh(); }
  }
  async function putBack(slot) {
    const t = tried[slot];
    if (!t || busy) return;
    busy = true;
    try {
      const place = here && String(here.place.id) === t.place ? placeArg(here.place) : { id: t.place };
      await send("shelf_return", { place, item: t.item, qty: 1 });
      delete tried[slot];
      show();
      notify(`The ${nameOf(t.item)} is back where it was: you are in your own again.`);
    } finally { busy = false; refresh(); }
  }
  //: What you can do about clothes where you stand (``at``: the world's x, z), for the page's
  //: list: try on what the display by you shows, look at the next thing on it, put back what you
  //: have on.
  function actions(at) {
    const out = [];
    const backs = new Set();
    const back = (slot) => { if (tried[slot] && !backs.has(slot)) { backs.add(slot); out.push({ id: `tryon-back-${slot}`, label: `Put it back: ${R.items[tried[slot].item]?.name || tried[slot].item}`, key: "", run: () => putBack(slot) }); } };
    if (here && at) {
      here.room.updateMatrixWorld();
      const l = here.room.worldToLocal(V.set(at.x, here.room.position.y, at.z));
      const d = displayNear(here.displays, l.x, l.z);
      if (d) for (const slot of slotsOf(d)) {
        const list = d.items[slot], item = list[d.at[slot]], w = wearSpec(R, item);
        if (tried[slot]?.item === item) back(slot);
        else out.push({ id: `tryon-${slot}`, label: `Try on: ${w.name} ${R.fmt(w.price)}`, key: "", run: () => tryOn(here.place, item) });
        if (list.length > 1) out.push({ id: `tryon-next-${slot}`, label: `See another ${slot === "shoes" ? "pair" : slot} here (${d.at[slot] + 1} of ${list.length})`, key: "", run: () => next(d, slot) });
      }
    }
    // Anywhere in the shop: out of what you have on.
    for (const slot of Object.keys(tried)) back(slot);
    return out;
  }

  // ---- what the world says ---------------------------------------------------------------------
  //: About twice a second: what was tried on and is paid for is kept on, what is no longer held
  //: comes off; and the figure wears what the world says you wear of your own.
  function frame(now = Date.now()) {
    if (!wardrobe || now - last < TRY.tick_ms) return;
    last = now;
    const p = self(), look = wardrobe.look?.(), body = bodyOf(look);
    if (!p || !look) return;
    let changed = false;
    if (!busy) for (const f of triedFate(tried, p, Date.now())) {
      const t = tried[f.slot], w = wearSpec(R, f.item);
      if (f.what === "bought") {
        // Yours: kept on. (The world is told you wear it; the figure and the kept look follow below.)
        // (Kept on the figure meanwhile: a few seconds for the world to say so.)
        if (p.worn?.[w.bodySlot] !== f.item) {
          if (!t.wearing) { t.wearing = true; t.paid = Date.now(); Promise.resolve(send("use", { item: f.item })).catch(() => {}); }
          if (Date.now() - t.paid < 6000) continue;
        }
        notify(`You bought the ${nameOf(f.item)} and are wearing it.`);
      } else notify(`The ${nameOf(f.item)} is off: it is not in your hands any more, and was not paid for. You are in your own again.`);
      delete tried[f.slot]; changed = true;
    }
    if (body) for (const c of wornChanges(R, mine.applied, p, body)) {
      const kept = wardrobe.look(), showing = partOf(kept, c.slot);
      if (c.item) {
        if (!mine.applied[c.bodySlot]) mine.base[c.slot] = showing;
        mine.applied[c.bodySlot] = c.item;
        wardrobe.keep(lookWith(kept, { [c.slot]: c.part }));
      } else {
        // Taken off (or no longer yours): back into what the figure wore before, unless the
        // creator has changed it since.
        const was = wearSpec(R, mine.applied[c.bodySlot])?.part[body];
        if (showing === was && c.slot in mine.base) wardrobe.keep(lookWith(kept, { [c.slot]: mine.base[c.slot] }));
        delete mine.applied[c.bodySlot]; delete mine.base[c.slot];
      }
      keepMine(); changed = true;
    }
    if (changed) { show(); refresh(); }
  }

  return { sells, dress, leave, actions, frame, tryOn, putBack, state: () => ({ tried: { ...tried }, ...mine, room: here ? { place: here.place.id, ready: here.ready, displays: here.displays.map((d) => ({ id: d.id, kind: d.kind, x: d.x, z: d.z, items: d.items, at: d.at, built: here.figures.has(d.id) })) } : null }) };
}
