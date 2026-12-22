// The question at the door of a place with work of its own (docs/150): "Enter as a customer or an
// employee?". Asked where a kitchen or a repair bay is played (careers.mjs workOffer says what you
// would be there); a customer goes in as always, an employee straight into the game and on the
// clock. Every other door opens with no question.
//
// A small card over the street, by click or by key: 1 and 2 (3), the arrows and Enter, Esc to stay
// outside; walking off puts it away. The keys are taken only while it is up, so nothing is bound
// for the rest of the game.
// Tests: tests/city_portal_door.test.mjs (the words).

import { hoursText } from "./careers.mjs";

const GAME = {
  kitchen: { door: "the kitchen", owner: "Your kitchen", goes: "Straight to the kitchen, on the clock" },
  workshop: { door: "the repair bay", owner: "Your repair bay", goes: "Straight to the repair bay, on the clock" },
  room: { door: "the floor", owner: "Your business", goes: "On the clock; your tasks come on the floor" },
};
const NTH = ["1", "2", "3"];

const STYLE = `
#city-portal{position:fixed;left:50%;bottom:calc(var(--city-under,72px) + 64px);transform:translateX(-50%);z-index:40;width:min(460px,calc(100vw - 32px));background:rgba(17,24,39,.94);color:#f3f4f6;
  border:1px solid rgba(255,255,255,.14);border-radius:14px;padding:14px;font:14px/1.4 system-ui,-apple-system,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.35)}
body:has(> #city-portal) :is(#city-top,#city-hints){visibility:hidden}
#city-portal .where{font-size:12px;color:#a9b6c4;padding-right:32px}
#city-portal h3{margin:2px 0 10px;font-size:16px;font-weight:650;padding-right:32px}
#city-portal .way{display:flex;gap:10px;align-items:center;width:100%;text-align:left;font:inherit;color:inherit;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.12);border-radius:10px;padding:9px 12px;margin-top:8px;cursor:pointer}
#city-portal .way.on{border-color:#2f6fe4;background:rgba(47,111,228,.28)}
#city-portal .way[disabled]{cursor:default;opacity:.7}
#city-portal .way kbd{flex:none;width:22px;height:22px;display:grid;place-items:center;border-radius:6px;background:rgba(255,255,255,.12);font:600 12px/1 system-ui,sans-serif}
#city-portal .way b{display:block;font-weight:650}#city-portal .way small{display:block;font-size:12.5px;color:#c3ccd6}
#city-portal .way .pay{margin-left:auto;flex:none;font-variant-numeric:tabular-nums;font-weight:650}
#city-portal .next{margin:10px 2px 0;font-size:12.5px;color:#c3ccd6}
#city-portal .bar{height:4px;border-radius:2px;background:rgba(255,255,255,.14);margin-top:5px;overflow:hidden}#city-portal .bar i{display:block;height:100%;background:#2f6fe4}
#city-portal .keys{margin:9px 2px 0;font-size:12px;color:#8f9baa}
#city-portal .shut{position:absolute;top:10px;right:10px;width:26px;height:26px;display:grid;place-items:center;padding:0;border-radius:13px;border:0;background:rgba(255,255,255,.1);color:inherit;font:16px/1 system-ui,sans-serif;cursor:pointer}
`;

//: What the card says of an offer: the ways in, each {id, title, sub, pay, off}, and the rung above
//: with how far you are to it. ``also``: the game's own job, where you hold another one there.
export function portalWays(R, offer, also = null) {
  const g = GAME[offer.kind] || GAME.room, ways = [{ id: "customer", title: "Customer", sub: "Go in to look round and buy" }];
  const employee = (o, id) => {
    const kind = GAME[o.kind] || GAME.room;
    if (o.owner) return { id, title: "Employee", sub: `${kind.owner}: you own it, so no wage`, pay: null, off: false };
    // (Shut, or a record or hours that keep you out: the way is shown, with why it is closed.)
    if (o.shut) return { id, title: "Employee", sub: `No shift just now: ${/^(closed|shut)/i.test(o.shut) ? o.shut : `closed, ${o.shut}`}`, pay: null, off: true };
    if (o.barred) return { id, title: "Employee", sub: o.barred, pay: null, off: true };
    const how = o.step ? `A step up: you have the hours. ${kind.goes}` : o.held ? kind.goes : `${kind.goes}. No interview`;
    return { id, title: `Employee: ${o.title}`, sub: o.leaves ? `${how}. You leave your job as ${o.leaves.title.toLowerCase()}${o.leaves.place ? ` at ${o.leaves.place.split(",")[0]}` : ""}` : how, pay: `${R.fmt(o.pay)}/h`, off: false };
  };
  ways.push(employee(offer, "employee"));
  if (also) ways.push(employee({ ...also, leaves: { title: offer.title } }, "game"));
  const up = (also || offer).next;
  return { ways, door: g.door, next: up && !offer.owner ? { text: `Next: ${up.title}, ${R.fmt(up.pay)}/h. Needs ${up.need} hours of ${up.what}; you have ${hoursText(up.have)}.`, share: Math.max(0, Math.min(1, up.have / up.need)) } : null };
}

export function portalDoor({ R, h, doc = document, me }) {
  let el = null, ways = [], on = 0, answers = null, from = null, timer = 0;
  function close() {
    if (!el) return;
    el.remove(); el = null; answers = null;
    clearInterval(timer);
    removeEventListener("keydown", key, true);
  }
  function choose(id) {
    const way = ways.find((w) => w.id === id), run = answers?.[id];
    if (!way || way.off) return;
    close();
    run?.();
  }
  function mark() { for (const b of el.querySelectorAll(".way")) { const yes = b.dataset.way === ways[on].id; b.classList.toggle("on", yes); b.setAttribute("aria-pressed", String(yes)); } }
  function step(by) { for (let i = 0; i < ways.length; i += 1) { on = (on + by + ways.length) % ways.length; if (!ways[on].off) break; } mark(); }
  function key(e) {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.metaKey || e.ctrlKey || e.altKey) return;
    const n = NTH.indexOf(e.key);
    if (n >= ways.length || (n < 0 && !["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Enter", "Escape"].includes(e.key))) return;
    e.preventDefault(); e.stopImmediatePropagation();
    // (The Enter that asked, still held down, is not the answer.)
    if (e.repeat) return;
    if (e.key === "Escape") close();
    else if (e.key === "Enter") choose(ways[on].id);
    else if (n >= 0) choose(ways[n].id);
    else step(e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 1);
  }
  //: Ask at ``name``'s door: ``run`` {customer, employee, game} does what is answered.
  function ask(name, offer, also, run) {
    close();
    if (!doc.getElementById("city-portal-style")) doc.head.append(h("style", { id: "city-portal-style", textContent: STYLE }));
    const said = portalWays(R, offer, also), at = me();
    ways = said.ways; answers = run; from = { x: at.x, z: at.z };
    // (Your own work is what you most likely came for; anywhere else, a customer.)
    on = (offer.held || offer.owner) && !ways[1].off ? 1 : 0;
    el = h("section", { id: "city-portal", role: "dialog", "aria-label": "Enter as a customer or an employee?" },
      h("div", { className: "where", textContent: name }), h("h3", { textContent: "Enter as a customer or an employee?" }),
      h("button", { className: "shut", type: "button", title: "Stay outside (Esc)", "aria-label": "Stay outside", textContent: "×", onclick: close }),
      ...ways.map((w, i) => {
        const b = h("button", { className: "way", type: "button", disabled: Boolean(w.off), onclick: () => choose(w.id) }, h("kbd", { textContent: NTH[i] }), h("span", {}, h("b", { textContent: w.title }), h("small", { textContent: w.sub })), w.pay ? h("span", { className: "pay", textContent: w.pay }) : "");
        b.dataset.way = w.id;
        return b;
      }),
      said.next ? h("div", { className: "next" }, h("span", { textContent: said.next.text }), h("div", { className: "bar" }, h("i", { style: `width:${Math.round(said.next.share * 100)}%` }))) : "",
      h("div", { className: "keys", textContent: `${NTH.slice(0, ways.length).join(" or ")}, or the arrows and Enter. Esc to stay outside.` }));
    doc.body.append(el);
    mark();
    addEventListener("keydown", key, true);
    timer = setInterval(() => { const p = me(); if (!p || Math.hypot(p.x - from.x, p.z - from.z) > 4) close(); }, 400);
  }
  return { ask, close, isOpen: () => Boolean(el) };
}
