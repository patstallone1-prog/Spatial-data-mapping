// The four City-mode neighbourhoods measured on the page, one after another (docs/124 section 6):
// the walker is put down in each, the window built round them is waited for, and then -- the same
// in each -- the frame times, what is drawn, the heap, and the street gap test (docs/111: bare
// ground where the region calls the ground road, walk or kerb strip) at a few squares.
//
//   node tools/dev/kb_page.mjs --mode city --console --js tools/dev/neighbourhood_probe.js
//
// Each neighbourhood's result is logged as it lands ("NEIGHBOURHOOD {...}").
const K = window.kerbside, A = K.avatar;
// (Each one's three squares within 150 m of its first: a window away from the Marina is 450 m, and
// a square outside it is ground not yet built, not a gap. The Marina is measured again last, from
// a window moved back to it, and not while another is building -- the first run measured it then.)
const PLACES = {
  "Marina": [[-122.4363, 37.8008], [-122.4378, 37.8003], [-122.4350, 37.8018]],
  "Cow Hollow": [[-122.4355, 37.7975], [-122.4340, 37.7972], [-122.4368, 37.7968]],
  "Pacific Heights": [[-122.4345, 37.7915], [-122.4330, 37.7908], [-122.4358, 37.7922]],
  "Russian Hill": [[-122.4187, 37.7990], [-122.4200, 37.8000], [-122.4172, 37.7982]],
  "Marina (again)": [[-122.4363, 37.8008], [-122.4378, 37.8003], [-122.4350, 37.8018]],
};
const heapMB = () => Math.round((performance.memory?.usedJSHeapSize || 0) / 1048576);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const put = (lon, lat) => { const [x, y] = K.xy(lon, lat); A.position.set(x, A.position.y, -y); K.state.target.copy(A.position); };
const frames = async (ms) => {
  const f = []; let last = performance.now();
  await new Promise((done) => { const t0 = last; const loop = (t) => { f.push(t - last); last = t; if (t - t0 < ms) requestAnimationFrame(loop); else done(); }; requestAnimationFrame(loop); });
  f.sort((a, b) => a - b);
  return { fps: +(1000 / (f.reduce((a, b) => a + b, 0) / f.length)).toFixed(1), p95ms: Math.round(f[Math.floor(f.length * 0.95)]), worstMs: Math.round(f[f.length - 1]) };
};
const inWindow = (lon, lat) => { const w = window.kerbsideCityWindow?.(); const b = w?.box; return b && lon >= b[0] && lon <= b[2] && lat >= b[1] && lat <= b[3] && !w.attaching; };
const out = {};
for (const [name, points] of Object.entries(PLACES)) {
  const [lon, lat] = points[0];
  put(lon, lat);
  await sleep(3000);
  const t0 = performance.now();
  // The window round the place: asked for at once (a jump), built, swapped in.
  while (!inWindow(lon, lat) && performance.now() - t0 < 600000) { await sleep(2000); put(lon, lat); }
  const waitedS = Math.round((performance.now() - t0) / 1000);
  await sleep(8000);
  // Not while the next window is building beside this one (that is the build's cost, not the
  // neighbourhood's).
  for (const t1 = performance.now(); window.kerbsideCityWindow?.()?.attaching && performance.now() - t1 < 400000;) await sleep(2000);
  const w = window.kerbsideCityWindow?.() || {};
  const G = K.activeGuest, GW = G?.window;
  const info = K.renderer.info.render;
  const frame = await frames(6000);
  await new Promise((r) => requestAnimationFrame(r));
  const drawn = { triangles: info.triangles, calls: info.calls };
  const gaps = [];
  for (const [plon, plat] of points) {
    const [x, y] = K.xy(plon, plat), gx = (x - G.ox) / G.sx, gz = -y - G.oz;
    put(plon, plat); await sleep(2500);
    const a = await Promise.race([GW?.kerbsideGapAudit?.(gx, gz, 80, 800, { renderer: K.renderer, scene: K.scene }) ?? null, sleep(60000).then(() => null)]);
    if (a) gaps.push({ at: [plon, plat], inWindow: inWindow(plon, plat), gap_m2: a.gaps_m2, bare_pct: a.bare_pct });
  }
  out[name] = { waitedS, built: w.built, side: w.side, neighbourhoodSaid: w.neighbourhood, windows: w.windows, heapMB: heapMB(), ...frame, ...drawn, gaps };
  console.log("NEIGHBOURHOOD " + JSON.stringify({ name, ...out[name] }));
}
return out;
