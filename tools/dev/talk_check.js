// Someone in the street, gone up to: do they speak, are the words offered one each, does picking one
// answer, does the talk end; what the sound is playing (tools/dev/kb_page.mjs --js).
const K = window.kerbside, c = window.kerbsideCity(), P = K.avatar.position, out = { talks: [] };
const T = c.talk(), E = c.sound();
document.querySelector("#city-side button")?.click();
await T.state.loading;
out.ready = T.ready; out.sound = { on: E?.on, playing: E?.playing?.() };
const words = () => [...document.querySelectorAll("#city-say .hints button")].map((b) => b.textContent);
const lines = () => [...document.querySelectorAll("#city-say .line")].map((b) => b.textContent);
const used = new Set();
for (let n = 0; n < 5; n += 1) {
  let e = null; for (let i = 0; i < 40 && !e; i += 1) { e = c.people().filter((q) => q.person && !q.indoors && !q.ride && !q.down && !used.has(q.id)).sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z))[0]; if (!e) await kb.sleep(500); }
  if (!e) { out.talks.push("nobody near"); break; }
  used.add(e.id);
  const row = { who: e.person.name, sex: e.person.sex, was: e.activity || null, seen: [] };
  let shown = false;
  for (let i = 0; i < 30 && !shown; i += 1) {
    const q = c.people().find((x) => x.id === e.id); if (!q) break;
    P.x = q.x + 1.2; P.z = q.z; K.state.yaw = Math.PI / 2; K.avatar.rotation.y = -Math.PI / 2;
    await kb.sleep(250); shown = words().length > 0;
  }
  row.spoke = shown;
  for (let i = 0; i < 8 && words().length; i += 1) {
    row.seen.push({ line: lines(), words: words(), mouth: T.mouthOf(e.id) ?? null });
    const real = [...document.querySelectorAll("#city-say .hints button")].filter((b) => !/help/i.test(b.textContent));
    real[i % real.length].click(); await kb.sleep(2600);
  }
  row.over = !words().length; out.talks.push(row);
}
out.playing = E?.playing?.(); out.mix = E?.scape ? undefined : null;
return out;
