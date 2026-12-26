// What is said to you and around you: things done to the ones near you, one after another, and what comes back; then a
// while among them, listening (tools/dev/kb_page.mjs --js). Every line shown, with who said it and what they were doing.
const K = window.kerbside, c = window.kerbsideCity(), P = K.avatar.position, T = c.talk(), out = { done: [], heard: [] };
document.querySelector("#city-side button")?.click();
await T.state.loading;
out.ready = T.ready;
let last = "";
const seen = [], watch = setInterval(() => {
  const l = [...document.querySelectorAll("#city-say .line")].map((b) => b.textContent).join(" / ");
  if (l && l !== last) seen.push(l);
  last = l;
}, 100);
const near = () => c.people().filter((q) => q.person && !q.indoors && !q.ride && !q.down && (q.person.age ?? 30) >= 18).sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z));
const by = (q, m = 1.6) => { P.x = q.x + m; P.z = q.z; K.state.yaw = Math.PI / 2; K.avatar.rotation.y = -Math.PI / 2; };
const used = new Set();
for (const kind of ["shove", "punch", "shot", "honk", "drop", "crash", "glass", "fall", "swing"]) {
  let q = null; for (let i = 0; i < 30 && !q; i += 1) { q = near().find((e) => !used.has(e.id)); if (!q) await kb.sleep(400); }
  if (!q) { out.done.push([kind, "nobody near"]); continue; }
  used.add(q.id); by(q); await kb.sleep(500); seen.length = 0;
  T.did(kind, { id: q.id, x: q.x, z: q.z }); await kb.sleep(4200);
  out.done.push([kind, q.person.name, q.activity || "", [...seen]]);
  P.x += 14; await kb.sleep(600);
}
// What has just happened to somebody, told on the telephone by half of them: all of those near, for one thing each.
["near_miss", "splash", "shove", "punched", "shot"].forEach((kind, i) => near().slice(i * 4, i * 4 + 4).forEach((q) => T.wronged(kind, q.id)));
await kb.sleep(11000);
// Those with a telephone at their ear, listened to for a while from five meters.
for (let n = 0; n < 8; n += 1) {
  const q = near().find((e) => (e.gesture?.kind === "phone" || /phone/.test(e.activity || "")) && !used.has(`p${e.id}`)); if (!q) { await kb.sleep(3000); continue; }
  used.add(`p${q.id}`); seen.length = 0; const at = Date.now(); let shaken = String(q.gesture?.key || "").endsWith(":shaken");
  while (Date.now() - at < 26000) { const e = c.people().find((x) => x.id === q.id); if (!e) break; by(e, 5); await kb.sleep(300); }
  out.heard.push([q.person.name, q.activity || "", shaken ? "something has just happened to them" : "", [...seen]]);
}
clearInterval(watch);
return out;
