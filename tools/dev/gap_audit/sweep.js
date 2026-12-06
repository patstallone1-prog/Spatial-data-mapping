// The street gap test (docs/111): bare ground -- the hill, nothing laid on it -- where the City
// region calls the ground road, walk, island or the strip beside a kerb. Must be zero everywhere.
//   node tools/dev/kb_page.mjs --mode city --console --js tools/dev/gap_audit/sweep.js \
//     --eval "await window.__sweep([[-1476,-538],[-1095,-821]], 80, 1000, 3000)"
// Points are the region's page metres (x east, z south); each square ``size`` m at ``px`` pixels.
// Each square's result is logged as it lands ("SWEEP {...}"): a long sweep in a busy headless
// Chrome can stall, and the lines already logged survive it. ``?underroad=off`` (--query) builds
// the region without the fill, for the "before".
const K = window.kerbside, G = typeof K.activeGuest === "function" ? K.activeGuest() : K.activeGuest;
const GW = G?.window || window;   // the attached region's stand-in window holds its hooks
window.__G = GW;
window.__H = (x, z) => (G ? [x * G.sx + G.ox, z + G.oz] : [x, z]);
window.__sweep = async (pts, size = 80, px = 1000, wait = 3000, pngAt = []) => {
  const out = [];
  for (let i = 0; i < pts.length; i += 1) {
    // The walker stood on the road nearest the square's middle, never in a house (whose floor
    // cuts the ground round it: module 02's indoor cut).
    let [sx, sz] = pts[i];
    found: for (let r = 0; r <= 40; r += 2) for (let a = 0; a < 16; a += 1) {
      const qx = pts[i][0] + Math.cos(a * Math.PI / 8) * r, qz = pts[i][1] + Math.sin(a * Math.PI / 8) * r;
      const g = GW.kerbsideGroundAt?.(qx, qz);
      if (g && g.carriageway && !g.building) { sx = qx; sz = qz; break found; }
    }
    const [x, z] = window.__H(sx, sz);
    K.avatar.position.set(x, K.avatar.position.y, z);
    await new Promise((r) => setTimeout(r, wait));
    const a = await Promise.race([GW.kerbsideGapAudit(pts[i][0], pts[i][1], size, px, { png: pngAt.includes(i), renderer: K.renderer, scene: K.scene }),
      new Promise((r) => setTimeout(() => r({ timeout: true, gaps_m2: {}, worst: [] }), 60000))]);
    a.page = pts[i]; out.push(a);
    console.log("SWEEP " + JSON.stringify({ i, page: a.page, gaps_m2: a.gaps_m2, gap_px: a.gap_px, bare: a.bare_pct, worst: (a.worst || []).slice(0, 6) }));
  }
  window.__sweepOut = out;
  return out.map((a) => ({ page: a.page, gaps_m2: a.gaps_m2, gap_px: a.gap_px, worst: (a.worst || []).slice(0, 8) }));
};
console.log("UNDER " + JSON.stringify(GW.kerbsideUnderRoad?.()));
return { guest: Boolean(G?.window) };
