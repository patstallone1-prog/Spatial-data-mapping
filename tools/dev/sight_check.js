// Whether leaving out what the buildings hide (docs/sight.mjs) changes the picture, and what it
// saves. For tools/dev/kb_page.mjs --js: from places up and down the streets round the walker, eight
// ways round, the city is drawn twice into the same small picture -- everything, and without what
// is hidden -- and the two are compared pixel by pixel. Then the frame's jobs and stops so far.
const k = window.kerbside, R = k.renderer, S = window.kerbsideSight;
if (!S) return { off: true };
const eye = k.camera.clone(), size = [640, 388];
const seed = { v: 11 }, rnd = () => (seed.v = (seed.v * 16807) % 2147483647) / 2147483647;
const at = k.avatar.position, out = { ready: S.ready, views: 0, wrong_views: [], pixels: 0, wrong: 0, draws: [0, 0], triangles: [0, 0], ms: [0, 0] };
const RT = k.renderer.getRenderTarget()?.constructor || (await import(new URL("./vendor/three-0.160.0/three.module.min.js", location.href))).WebGLRenderTarget;
const target = new RT(...size, { depthBuffer: true, samples: 0 });
const a = new Uint8Array(size[0] * size[1] * 4), b = new Uint8Array(a.length), gl = R.getContext();
const draw = (into, thin) => {
  const was = R.getRenderTarget(), t = performance.now();
  R.setRenderTarget(target);
  if (thin) S.begin();
  R.render(k.scene, eye);
  S.end();
  const i = thin ? 1 : 0; out.draws[i] += R.info.render.calls; out.triangles[i] += R.info.render.triangles;
  R.readRenderTargetPixels(target, 0, 0, size[0], size[1], into);
  out.ms[i] += performance.now() - t;
  R.setRenderTarget(was);
};
S.on = true;
eye.aspect = size[0] / size[1]; eye.updateProjectionMatrix();
for (let p = 0; p < 24; p += 1) {
  // A place in the street near a random spot: the nearest kerb's, two metres into the road.
  const x0 = at.x + (rnd() - 0.5) * 420, z0 = at.z + (rnd() - 0.5) * 420, kerb = p ? k.nearestKerbAt?.(x0, z0, 60) : null;
  const x = kerb?.x ?? (p ? x0 : at.x), z = kerb?.z ?? (p ? z0 : at.z), y = (k.walkerGroundAt(x, z) ?? at.y) + 1.7 + rnd() * 2;
  S.step(x, y, z);
  for (let w = 0; w < 8; w += 2) {
    const yaw = (w / 8) * Math.PI * 2 + rnd() * 0.7;
    eye.position.set(x + (rnd() - 0.5) * 1.8, y, z + (rnd() - 0.5) * 1.8); eye.rotation.set(0, yaw, 0, "YXZ"); eye.updateMatrixWorld(true);
    draw(a, false); draw(a, false); draw(b, true);
    let bad = 0;
    for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 24) bad += 1;
    out.views += 1; out.pixels += a.length / 4; out.wrong += bad;
    if (bad > 40) out.wrong_views.push({ x: +eye.position.x.toFixed(1), y: +eye.position.y.toFixed(1), z: +eye.position.z.toFixed(1), yaw: +yaw.toFixed(2), bad });
  }
  await kb.sleep(30);
}
out.draws[0] = out.draws[0] / 2; out.triangles[0] /= 2; out.ms[0] /= 2;
for (const n of ["draws", "triangles", "ms"]) out[n] = out[n].map((v) => Math.round(v / out.views));
out.wrong_share = out.wrong / out.pixels;
out.wrong_views = out.wrong_views.sort((p, q) => q.bad - p.bad).slice(0, 12);
target.dispose();
const s = window.kerbsideStops?.();
out.stops = s && { frames: s.frames, stops: s.stops, by: s.by, jobs: s.jobs.slice(0, 14), last: s.last.slice(-12) };
return out;
