// What is said across a counter (tools/dev/kb_page.mjs --js): walked up to (greet), a bottle asked for (ID), stood there
// 40 seconds without a word (hurry), and in a kitchen that has run out (sold out). Every line, with the moment it is of.
const K = window.kerbside, c = window.kerbsideCity(), P = K.avatar.position, T = c.talk(), out = { shops: [], errors: [] };
document.querySelector("#city-side button")?.click();
await T.state.loading;
const S = await (await fetch("city/npc-script.json")).json(), of = new Map();
for (const [kind, moments] of Object.entries(S.clerk)) for (const [moment, lines] of Object.entries(moments)) for (const l of lines) of.set(l.t.replace(/\{\w+\}/g, "").slice(0, 14), `${kind}.${moment}`);
const said = () => document.querySelector("#city-clerk p")?.textContent || null, what = (t) => (t ? [of.get(t.slice(0, 14)) || "?", t] : null);
const all = c.physics.shops(420), kinds = ["liquor", "bar", "corner", "grocery", "restaurant", "cafe"];
out.about = [...new Set(all.map((q) => q.kind))];
const pick = [];
for (const k of [...kinds, ...out.about]) { const q = all.find((x) => x.kind === k && !pick.includes(x)); if (q && pick.length < 5 && !pick.some((x) => x.kind === k)) pick.push(q); }
for (const [n, q] of pick.entries()) {
  const row = { name: q.name, kind: q.kind, heard: [] }; out.shops.push(row);
  try {
    P.x = q.x; P.z = q.z; await kb.sleep(2500);
    row.in = c.physics.enterRoom(q.id); await kb.sleep(3500);
    const at = c.counterAt(); row.counter = Boolean(at); if (!at) continue;
    P.x = at.x; P.z = at.z; await kb.sleep(2500);
    row.heard.push(["walked up", what(said())]);
    const r = await c.orderHere([{ item: "six_pack", qty: 1 }]); await kb.sleep(900);
    row.heard.push([`a six-pack: ${r?.ok ? "sold" : r?.error}`, what(said())]);
    if (c.kitchensHere().length) {
      // (Its own kitchen, with nothing left in the pantry: what is asked for is off its menu.)
      const ks = c.kitchensHere();
      for (const x of ks) { x.pantry = {}; x.incoming = []; }
      const dish = { american: "burger_fries", pizza: "pizza_slice", mexican: "burrito", diner: "pancakes", italian: "pasta_dish", cafe: "sandwich" }[q.kind] || "salad";
      const r2 = dish ? await c.orderHere([{ item: dish, qty: 1 }]) : null; await kb.sleep(900);
      row.heard.push([`${dish} from ${ks.length ? "an empty" : "no"} kitchen: ${r2?.ok ? "sold" : r2?.error}`, what(said())]);
    }
    if (n < 2) { await kb.sleep(42000); row.heard.push(["40 seconds on", what(said())]); }
  } catch (e) { out.errors.push(`${q.name}: ${e.message}`); }
  c.leaveShop?.(); await kb.sleep(1500);
}
return out;
