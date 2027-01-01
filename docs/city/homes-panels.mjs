// Your home on the screen (homes.mjs has the rules): the question asked as you arrive, the card for
// an eviction, what you keep at home, and your homes in the marketplace.
import { yourHomes } from "./homes.mjs";
import { carried, pocketable } from "./inventory.mjs";

export const HOMES_CSS = `
#city-story .card.start{width:min(620px,calc(100vw - 32px))}#city-story .card.start .kick{color:#8fd0ff}#city-story .card.evicted .kick{color:#ffc27a}
#city-story .goals{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:0 0 16px}
#city-story .goals button{display:block;align-self:stretch;align-content:start;min-width:0;width:100%;padding:12px 14px;text-align:left;background:rgba(255,255,255,.07);color:#fff;border:2px solid transparent;white-space:normal}
#city-story .goals button[aria-checked=true]{border-color:#8fd0ff;background:rgba(143,208,255,.16)}
#city-story .goals b{display:block;font:700 14px/1.25 system-ui,sans-serif}#city-story .goals span{display:block;margin-top:4px;font:400 12px/1.4 system-ui,sans-serif;color:rgba(255,255,255,.68)}
#city-story .want{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:0 0 8px;font-size:13px;text-align:left}
#city-story .wants{margin-bottom:18px}#city-story .want div{display:flex;gap:4px}#city-story .want button{min-width:0;padding:7px 11px;font-size:12px;background:rgba(255,255,255,.08);color:#fff}
#city-story .want button[aria-checked=true]{background:#8fd0ff;color:#0c1118}
@media (max-width:560px){#city-story .goals{grid-template-columns:1fr}#city-story .want{flex-direction:column;align-items:flex-start}}`;

//: How far out from a door you are stood (m): clear of its leaf and its step.
export const OUTSIDE_M = 1.7;
//: The spot right outside ``door`` ({x, z, nx, nz}: n is the way in), facing the street.
export function outsideDoor(door, home = null) {
  if (!door || ![door.x, door.z, door.nx, door.nz].every(Number.isFinite)) return null;
  return { x: door.x - door.nx * OUTSIDE_M, z: door.z - door.nz * OUTSIDE_M, yaw: Math.atan2(-door.nx, -door.nz), home };
}

const WANTS = [["economy", "Working and trading"], ["money", "Making money"], ["trouble", "Crime and chaos"]];
const HOW = ["Not much", "Some", "A lot"];

export function homesPanels(api) {
  const { R, h, el, notify, send, self, me, now, getView, placeArg, places, isShop, address, storyCard, openSide, drawSide, startNav, standAtHome, insideId } = api;
  const st = { asking: false, asked: false, evictedAt: 0 };
  const nameOf = (id) => R.items[id]?.name || id;

  //: Homes near you that could be yours to start in, as the city wants them: a spread of what is
  //: here, or (``work``) those nearest the shops.
  function startPlaces(work) {
    const at = me(), d = (a, b) => Math.hypot(a.x - b.x, a.z - b.z), G = R.start.goals;
    const near = places().filter((x) => x.use === "residential" && d(x, at) < G.within_m).sort((a, b) => d(a, at) - d(b, at));
    let pick = near;
    if (work) {
      const shops = places().filter((x) => isShop(x) && d(x, at) < G.within_m * 1.2);
      const far = (x) => { let m = Infinity; for (const s of shops) m = Math.min(m, d(x, s)); return m; };
      pick = near.map((x) => [far(x), x]).sort((a, b) => a[0] - b[0]).slice(0, G.places * 3).map((x) => x[1]);
    }
    const step = Math.max(1, pick.length / G.places);
    return Array.from({ length: Math.min(G.places, pick.length) }, (_, k) => pick[Math.floor(k * step)]).map((x) => ({ ...placeArg(x), use: x.use, area: x.area, floors: x.floors, tag: x.tag ?? null }));
  }

  //: Asked once, as you arrive: what you want from the city; then the home it found you.
  async function ask() {
    const G = R.start.goals, choice = { goal: G.default, style: { ...G.kinds[G.default].style } };
    const goals = el("div", "goals"), wants = el("div", "wants");
    goals.setAttribute("role", "radiogroup");
    const draw = () => {
      goals.replaceChildren(...Object.entries(G.kinds).map(([id, g]) => {
        const b = el("button"); b.type = "button"; b.setAttribute("role", "radio"); b.setAttribute("aria-checked", String(choice.goal === id));
        b.append(el("b", "", g.label), el("span", "", g.text));
        b.onclick = () => { choice.goal = id; choice.style = { ...g.style }; draw(); };
        return b;
      }));
      wants.replaceChildren(...WANTS.map(([k, label]) => {
        const row = el("div", "want"), opts = el("div");
        HOW.forEach((word, v) => { const b = el("button", "", word); b.type = "button"; b.setAttribute("role", "radio"); b.setAttribute("aria-checked", String(choice.style[k] === v)); b.onclick = () => { choice.style[k] = v; draw(); }; opts.append(b); });
        opts.setAttribute("role", "radiogroup"); opts.setAttribute("aria-label", label);
        row.append(el("span", "", label), opts);
        return row;
      }));
    };
    draw();
    const settled = Boolean(self()?.home && !self()?.lease?.starter);
    await storyCard("start", [el("div", "kick", "Welcome to the city"), el("h2", "", "How do you want to play?"),
      el("p", "sub", settled ? "This shapes what the city suggests to you. You keep the home you have." : "This picks your first home. The first two months' rent is free."), goals, wants], [{ label: settled ? "Done" : "Find my home" }]);
    const r = await send("choose_start", { ...choice, places: settled ? [] : startPlaces(Boolean(G.kinds[choice.goal].near_work)) });
    if (!r.ok) { notify(r.error); return; }
    if (!r.placed) return;
    const p = self(), a = p?.home || r.home, line = (k, v) => { const row = el("div", "row"); row.append(el("span", "", k), el("b", "", v)); return row; };
    const asset = getView()?.registry.assets.get(a.room), money = el("div", "money");
    money.append(line("Neighbourhood", r.neighbourhood || "—"), line("Size", asset?.attrs.sqft ? `${asset.attrs.beds ? `${asset.attrs.beds} bed` : "Studio"}, ${asset.attrs.sqft.toLocaleString("en-US")} sq ft` : "A room"),
      line("Condition", r.traits?.words.join(", ") || "—"), line("Rent", `${R.fmt(r.rent)} a month`), line("First month", "Free"));
    // (Stood outside it already, behind the card.)
    const there = standAtHome?.();
    const go = await storyCard("start", [el("div", "kick", "Your first home"), el("h2", "", `${address(a.address) || "A home near you"}${a.label ? ` ${a.label}` : ""}`),
      el("p", "sub", "You start right outside it. Things you leave at home are safe, even if you die or are arrested. Miss the rent and your landlord warns you. A week later you are evicted."), money],
      there ? [{ label: "Start here", value: false }] : [{ label: "Later", ghost: true, value: false }, { label: "Show me the way", value: true }]);
    if (go === true) startNav(a.x, a.z, "Home");
  }
  const list = (goods) => Object.entries(goods || {}).map(([id, n]) => `${nameOf(id)}${n > 1 ? ` ×${n}` : ""}`).join(", ");
  async function evicted(e) {
    const other = Boolean(e.moved);
    const see = await storyCard("evicted", [el("div", "kick", e.reason === "foreclosed" ? "Foreclosed" : "Evicted"), el("h2", "", `You have lost ${address(e.home) || "your home"}`),
      el("p", "sub", other ? "Your things were moved to your other home." : `${Object.keys(e.kept).length ? `You kept: ${list(e.kept)}.` : "Nothing there fitted your inventory."}${Object.keys(e.lost).length ? ` You lost: ${list(e.lost)}.` : ""} Your cars are still yours.`),
      other ? null : el("p", "sub", "While you have no home, there is nowhere to keep things: what is on you is lost if you die or are arrested.")],
      other ? [{ label: "Continue" }] : [{ label: "Continue", ghost: true, value: false }, { label: "Find a home", value: true }]);
    send("acknowledge_eviction");
    if (see === true && !other) api.openHomes();
  }
  //: Twice a second: is there something to ask or tell? (``quiet``: a moment is on, or the page is a test's.)
  function tick(quiet) {
    const p = self();
    if (!p || quiet || st.asking) return;
    if (p.evicted && p.evicted.at !== st.evictedAt) { st.evictedAt = p.evicted.at; st.asking = true; evicted(p.evicted).finally(() => { st.asking = false; }); return; }
    if (p.goal || st.asked || api.unasked || !places().some((x) => x.use === "residential")) return;
    st.asked = st.asking = true;
    ask().catch((e) => console.warn("[city] arriving", e)).finally(() => { st.asking = false; });
  }

  // ---- your homes, in the marketplace --------------------------------------------------------------
  const sure = (text) => storyCard("evicted", [el("div", "kick", "Are you sure?"), el("p", "sub", text)], [{ label: "Cancel", ghost: true, value: false }, { label: "Yes", value: true }]);
  async function run(a) {
    if (a.confirm && (await sure(a.confirm)) !== true) return { ok: false, quiet: true };
    const r = await send(a.cmd, a.args);
    notify(r.ok ? a.done : r.error);
    return r;
  }
  function yours() {
    const w = getView(), p = self(), rows = w && p ? yourHomes(R, w, p, now()) : [];
    if (!rows.length) return [h("h4", { textContent: "Your home" }), h("p", { className: "note", textContent: "You have no home, so nowhere to keep things safe: what is on you is lost if you die or are arrested." })];
    return [h("h4", { textContent: rows.length > 1 ? "Your homes" : "Your home" }), ...rows.map((x) => h("div", { className: "home-row" }, h("b", { textContent: x.title }),
      h("p", { className: "note", style: x.warn ? "color:#c62828;font-weight:600" : "", textContent: x.sub }),
      h("div", {}, ...x.acts.map((a) => h("button", { className: a.primary ? "primary" : "", textContent: a.label, onclick: () => run(a).then(drawSide) })))))];
  }

  // ---- what you keep there ---------------------------------------------------------------------------
  //: At home: indoors there, or at its door.
  const atHome = () => { const p = self(), at = me(); return Boolean(p?.home && (String(insideId() ?? "") === String(p.home.building) || Math.hypot(at.x - p.home.x, at.z - p.home.z) < 15)); };
  function draw(side, { close, w, p }) {
    if (side.kind !== "home") return false;
    const room = w.homeRoom(p), stored = Object.entries(p.stored || {}).sort((a, b) => nameOf(a[0]).localeCompare(nameOf(b[0])));
    const say = (promise, text) => promise.then((r) => { notify(r.ok ? text : r.error); api.synced(); drawSide(); });
    const row = (id, n, ...acts) => h("tr", {}, h("td", {}, h("b", { textContent: `${nameOf(id)}${n > 1 ? ` ×${n}` : ""}` })), h("td", {}, ...acts));
    const hands = carried(R, p.inventory).filter((l) => !R.items[l.item].parcel), kept = Object.entries(p.inventory || {}).filter(([id, n]) => n > 0 && pocketable(R, id));
    side.el.classList.add("wide");
    side.el.replaceChildren(h("h3", {}, h("span", { textContent: "Your things at home" }), close),
      h("p", { className: "note", textContent: `Holding ${room.kg} of ${room.capacity} kg. What you keep here is safe if you die or are arrested, and it moves with you.` }),
      ...(atHome() ? [
        h("h4", { textContent: "Kept here" }),
        stored.length ? h("table", { className: "wares" }, ...stored.map(([id, n]) => row(id, n, h("button", { textContent: "Take", onclick: () => say(send("home_take", { item: id }), `Took the ${nameOf(id).toLowerCase()}.`) }),
          n > 1 && pocketable(R, id) ? h("button", { textContent: "Take all", onclick: () => say(send("home_take", { item: id, qty: n }), `Took all ${n}.`) }) : "")))
          : h("p", { className: "note", textContent: "Nothing yet." }),
        h("h4", { textContent: "On you" }),
        hands.length ? h("div", {}, h("button", { className: "primary", textContent: `Put away what is in your hands (${hands.map((l) => nameOf(l.item).toLowerCase()).join(", ")})`, onclick: () => say(send("home_store", { all: true }), "Put away.") })) : "",
        kept.length ? h("table", { className: "wares" }, ...kept.map(([id, n]) => row(id, n, h("button", { textContent: "Put away", onclick: () => say(send("home_store", { item: id }), `Put away the ${nameOf(id).toLowerCase()}.`) }),
          n > 1 ? h("button", { textContent: "Put all away", onclick: () => say(send("home_store", { item: id, qty: n }), `Put away all ${n}.`) }) : ""))) : hands.length ? "" : h("p", { className: "note", textContent: "Nothing to put away." }),
      ] : [h("p", { className: "note", textContent: "Go home to put things away or take them." }), h("button", { className: "primary", textContent: "Show me the way", onclick: () => startNav(p.home.x, p.home.z, "Home") })]),
      ...yours());
    return true;
  }
  //: Where you stand: your things, at home.
  const actions = () => (self()?.home && atHome() ? [{ id: "home_things", label: "Your things at home", key: "", run: () => openSide("home") }] : []);
  //: The to-do list: rent that is due, or late.
  function todo(p) {
    const w = getView(), l = p.lease, bill = l?.bill && w?.billing.bills.get(l.bill);
    if (bill?.status !== "open") return p.goal && !p.home ? [{ label: "Find a home", sub: "Homes to rent or buy, in the Shop", run: () => api.openHomes() }] : [];
    const n = Math.max(0, Math.ceil(((l.warned ? l.evict_at : l.deadline) - now()) / 86_400_000)), left = `${n} day${n === 1 ? "" : "s"}`;
    return [{ label: l.warned ? `Pay your late rent: evicted in ${left}` : `Pay your rent: ${left} left`, sub: `${R.fmt(bill.owed)} to your landlord`, run: () => api.openHomes() }];
  }
  return { tick, ask, draw, yours, run, sure, actions, todo, list: () => (getView() && self() ? yourHomes(R, getView(), self(), now()) : []) };
}
