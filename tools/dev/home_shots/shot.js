// One home-screen still (docs/home-shots/<name>.jpg): window.__shot = {name, lon, lat, yaw, pitch?, dist?, hour?}.
// Run by tools/dev/home_shots/capture.mjs inside tools/dev/kb_page.mjs (explore mode, 1920x1080).
const s = window.__shot, K = window.kerbside;
const [x, y] = K.xy(s.lon, s.lat), z = -y;
const aim = () => { K.state.yaw = s.yaw; K.state.pitch = s.pitch ?? 0.42; K.state.dist = s.dist ?? 560; K.state.target.set(x, K.walkerGroundAt ? K.walkerGroundAt(x, z) : K.state.target.y, z); K.placeCamera(); };
K.goTo({ x, z }, { travel: true });
aim();
try { K.setSkyTime?.(s.hour ?? 15.75); } catch {}
const t0 = performance.now(); let r = null;
await kb.sleep(4000);
while (performance.now() - t0 < 200000) {
  r = window.kerbsideActiveRegion?.();
  aim();
  // (The region the place is in, attached and built: another region's far blocks are not a still.)
  if (s.region && r?.name !== s.region && window.kerbsideAttachRegion && performance.now() - (s.askedAt || 0) > 20000) { s.askedAt = performance.now(); try { window.kerbsideAttachRegion(s.region); } catch {} }
  if (r && (r.ready || r.host) && (!s.region || r.name === s.region)) break;
  await kb.sleep(2500);
}
// Let the window fill in round the view (trees, facades, the far tiles).
for (let i = 0; i < 10; i += 1) { aim(); await kb.sleep(2500); }
aim();
K.renderer.render(K.scene, K.camera);
// Under the lobby test's 600 KB: the quality is stepped down until it fits.
let q = 0.86, url = K.renderer.domElement.toDataURL("image/jpeg", q);
while (url.length * 0.75 > 585000 && q > 0.5) { q -= 0.04; url = K.renderer.domElement.toDataURL("image/jpeg", q); }
return { name: s.name, region: r?.name || null, ready: r?.ready || false, waited: Math.round((performance.now() - t0) / 1000), w: K.renderer.domElement.width, h: K.renderer.domElement.height, quality: +q.toFixed(2), jpg: url };
