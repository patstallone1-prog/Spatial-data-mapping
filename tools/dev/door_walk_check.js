const K = window.kerbside, c = window.kerbsideCity(), g = K.activeGuest, G = g?.window?.kerbside || K;
const hx = (x) => g ? g.ox + x * g.sx : x, hz = (z) => g ? g.oz + z : z, gx = (x) => g ? (x - g.ox) / g.sx : x, gz = (z) => g ? z - g.oz : z;
const V = (o) => [o.x, o.y, o.z].map((n) => +n.toFixed(2)), P = K.avatar.position;
const D = (d) => ({ x: hx(d.cx), z: hz(d.cz), nx: d.nx * (g ? Math.sign(g.sx) : 1), nz: d.nz, d });
const inw = (q) => +((P.x - q.x) * q.nx + (P.z - q.z) * q.nz).toFixed(2), acr = (q) => +((P.x - q.x) * -q.nz + (P.z - q.z) * q.nx).toFixed(2);
const hold = async (key, ms) => { const e = (t) => window.dispatchEvent(new KeyboardEvent(t, { key, code: key, bubbles: true, cancelable: true })); e("keydown"); await kb.sleep(ms); e("keyup"); };
const face = (q, way = 1) => { K.state.yaw = Math.atan2(-q.nx * way, -q.nz * way); K.avatar.rotation.y = Math.atan2(q.nx * way, q.nz * way); };
const near = (r = 60) => G.doorsNear(gx(P.x), gz(P.z), r).map(D);
document.querySelector("#city-side button")?.click();
// one door: frames of the sequence, as small pictures from a camera set beside it, and its numbers
const T0 = performance.now(), out = {};
const W = () => window.kerbsideCity().doorWalk;
const key = (t, k) => window.dispatchEvent(new KeyboardEvent(t, { key: k, code: k, bubbles: true, cancelable: true }));
const enter = () => key("keydown", "Enter");
const sheets = [];
const snapCam = (q, dir, side, own) => { // third eye: beside the door at 2.6 m, both sides
  const px = q.x + q.nx * (dir > 0 ? 2.3 : -2.3) + -q.nz * side * 1.0, pz = q.z + q.nz * (dir > 0 ? 2.3 : -2.3) + q.nx * side * 1.0;
  return [px, P.y + 0.9, pz, q.x, P.y + 0.2, q.z]; };
// The page's own picture, or one from an eye of ours, drawn into a cell.
const PIC = (...a) => c.physics.picture(...a);
const MAIN = () => { const e = K.camera, d = e.getWorldDirection(P.clone()); return PIC(e.position.x, e.position.y, e.position.z, e.position.x + d.x, e.position.y + d.y, e.position.z + d.z, e.fov); };
const cellW = 380, cellH = 230;
const cell = async (url) => { const i = new Image(); i.src = url; await i.decode().catch(() => {}); return i; };
const watch = async (label, q, ms, every, eyes) => {
  const log = [], pics = []; const t0 = performance.now(); let last = "", stopAt = Infinity;
  while (performance.now() - t0 < ms && performance.now() < stopAt) {
    const r = W().report(), t = +((performance.now() - t0) / 1000).toFixed(2);
    const row = [t, r?.phase ?? "-", inw(q), acr(q), +(K.avatar.rotation.y).toFixed(2), r ? +(r.angle).toFixed(2) : null, r ? +r.hold.toFixed(2) : null, r?.hand ?? null, r ? +r.joints.short.toFixed(3) : null, K.state.indoors, +P.y.toFixed(2)];
    if (JSON.stringify(row.slice(1)) !== last) { log.push(row); last = JSON.stringify(row.slice(1)); }
    if (!r && log.length > 2 && stopAt === Infinity) stopAt = performance.now() + 900;
    const eye = eyes(); pics.push([`${label} ${t}s ${r?.phase ?? ""}`, await cell(PIC(...eye, 62)), await cell(MAIN())]);
    await kb.sleep(every);
  }
  return { log, pics };
};
const sheet = (pics, name) => { const pick = pics; const n = pick.length, cols = 5, rows = Math.ceil(n / cols), cv = document.createElement("canvas"); cv.width = cols * cellW; cv.height = rows * cellH * 2;
  const g2 = cv.getContext("2d"); g2.font = "14px sans-serif"; pick.forEach(([t, a, b], k) => { const x = (k % cols) * cellW, y = Math.floor(k / cols) * cellH * 2; try { g2.drawImage(a, x, y, cellW - 2, cellH - 2); g2.drawImage(b, x, y + cellH, cellW - 2, cellH - 2); } catch {} g2.fillStyle = "#ff0"; g2.fillText(t, x + 4, y + 14); });
  return cv.toDataURL("image/jpeg", 0.75); };

const customer = () => { const b = [...document.querySelectorAll('button')].find((b) => b.offsetParent && /customer/i.test(b.textContent)); if (b) { b.click(); (out.asked ||= []).push(b.textContent.trim().slice(0, 40)); } };
const until = async (f, s) => { const t0 = performance.now(); while (!f() && performance.now() - t0 < s * 1000) await kb.sleep(250); return Boolean(f()); };
const thin = (pics, most = 25) => { const n = Math.ceil(pics.length / most); return pics.filter((_, k) => k % n === 0); };
const run = async (q, name, off, far) => {
  const r = {}; out[name] = r; r.id = q.d.entry.way.osm_id; r.name = q.d.entry.way.name; r.designed = q.d.entry.way._hasDesignedFront;
  const dep = q.d.stoopPlan?.depth || 0, S = Math.sign(q.x * 0 + 1);
  const L = { x: q.x + q.nx * dep, z: q.z + q.nz * dep, nx: q.nx, nz: q.nz }; r.depth = dep; r.width = q.d.width;
  const go = async (i, a) => { K.goTo({ x: q.x + q.nx * i - q.nz * a, z: q.z + q.nz * i + q.nx * a }, { travel: true }); await kb.sleep(1500); };
  await go(-far, off); await until(() => q.d.mesh && q.d.leaf?.parent, 20);
  r.front = c.district.placeById?.get?.(Number(r.id))?.front ?? c.district.places.find((p) => String(p.id) === String(r.id))?.front;
  r.leaf = q.d.frontLeaf ? [q.d.frontLeaf.middle, q.d.frontLeaf.leaf.w] : null;
  K.avatar.rotation.y = Math.atan2(q.nx, q.nz) + 1.4; await kb.sleep(500);
  r.start = [inw(L), acr(L)]; const y0 = P.y;
  const outEye = [L.x - q.nx * 2.6 - q.nz * 1.7, y0 + 0.8, L.z - q.nz * 2.6 + q.nx * 1.7, L.x, y0 + 0.1, L.z], inEye = [L.x + q.nx * 2.7 - q.nz * 0.7, y0 + 0.9, L.z + q.nz * 2.7 + q.nx * 0.7, L.x, y0, L.z];
  const eye = () => (inw(L) < 0.15 ? outEye : inEye);
  enter(); await kb.sleep(400); customer(); await kb.sleep(60);
  let a = await watch("in", L, 60000, 200, eye);
  r.in = a.log; sheets.push([name + "-in", sheet(thin(a.pics))]); r.inEnd = [inw(L), acr(L), K.state.indoors, q.d.open, +q.d.angle.toFixed(2), c.doorWalk.on, c.physics.room?.()?.store ?? null];
  r.hint = document.getElementById("door-hint")?.textContent; r.toast = [...document.querySelectorAll("[class*=toast],[class*=notice]")].map((e) => e.textContent.slice(0, 120)).slice(-2);
  await kb.sleep(500); K.avatar.rotation.y += 1; enter(); await kb.sleep(60);
  a = await watch("out", L, 60000, 200, eye);
  r.out = a.log; sheets.push([name + "-out", sheet(thin(a.pics))]); r.outEnd = [inw(L), acr(L), K.state.indoors, q.d.open, +q.d.angle.toFixed(2), Number.isFinite(K.state.floorY)];
  // Stopped part way by an arrow, once the hand is on the leaf: then by hand through the open door, and out.
  await go(-dep - 1.3, 0); face(L, 1); enter(); await kb.sleep(400); customer(); await until(() => c.doorWalk.report()?.phase === "push" && c.doorWalk.report().angle > 0.5, 15); r.cancelAt = c.doorWalk.report()?.phase;
  await hold("ArrowDown", 700); r.cancelled = [c.doorWalk.on, inw(L), acr(L), q.d.open, q.d.drive]; await kb.sleep(1500);
  q.d.open = true; await until(() => q.d.angle > 1.4, 5); await go(-dep - 1.2, 0); q.d.open = true; face(L, 1); await hold("ArrowUp", 3200); r.handIn = [inw(L), acr(L), K.state.indoors, Number.isFinite(K.state.floorY), +q.d.angle.toFixed(2)];
  // (Back to the door's line: the room's own furniture may have turned them.)
  const back = Math.atan2(L.x - P.x, L.z - P.z); K.state.yaw = back + Math.PI; K.avatar.rotation.y = back; await hold("ArrowUp", Math.min(2600, 250 + inw(L) * 500)); r.handMid = [inw(L), acr(L)];
  face(L, -1); await hold("ArrowUp", 3200); r.handOut = [inw(L), acr(L), K.state.indoors, Number.isFinite(K.state.floorY)];
  q.d.open = false; await kb.sleep(1500); r.shutAfter = +q.d.angle.toFixed(2);
};
const safe = async (label, f) => { try { await f(); } catch (e) { out["err_" + label] = String(e.stack || e).slice(0, 400); } };
const pl = c.district.places.find((p) => /^2031 Chestnut/.test(p.name || "")), f = pl.front || pl.door;
K.goTo({ x: f.x - f.nx * 1.6, z: f.z - f.nz * 1.6 }, { travel: true }); await kb.sleep(6000);
await safe("fronts", async () => { let top = K.avatar; while (top.parent) top = top.parent; const V = P.clone(), leaves = []; top.traverse((o) => { for (const l of o.userData?.doorLeaves || []) { V.set(l.hinge[0] + l.along[0] * l.w / 2, l.hinge[1], l.hinge[2] + l.along[1] * l.w / 2).applyMatrix4(o.matrixWorld); leaves.push([V.x, V.z, l.w]); } });
  const seen = near(120).filter((q) => q.d.entry.way._hasDesignedFront), miss = []; let on = 0; for (const q of seen) { let b = null; for (const l of leaves) { const n = (l[0] - q.x) * q.nx + (l[1] - q.z) * q.nz, a = (l[0] - q.x) * -q.nz + (l[1] - q.z) * q.nx; if (Math.abs(n) < 1 && Math.abs(a) < 12 && (b === null || Math.abs(a) < Math.abs(b))) b = a; } if (b !== null && Math.abs(b) < 0.1) on += 1; else miss.push([q.d.entry.way.osm_id, b === null ? null : +b.toFixed(2), +q.d.width.toFixed(2)]); } out.fronts = { n: seen.length, on, none: miss.filter((m) => m[1] === null).length, miss: miss.filter((m) => m[1] !== null) };
  out.hang = near(120).filter((q) => q.d.mesh).map((q) => +(q.d.mesh.position.y - K.walkerGroundAt(q.x - q.nx * 0.6, q.z - q.nz * 0.6)).toFixed(2)).sort((a, b) => a - b); });
await safe("shop", () => run(near(8).find((q) => String(q.d.entry.way.osm_id) === String(pl.id)), "shop", -0.8, 1.7));
await safe("house", async () => { const hs = near(140).filter((q) => q.d.mesh && !q.d.atGrade && q.d.entry.way !== undefined && String(q.d.entry.way.osm_id) !== String(pl.id) && !q.d.entry.way._hasDesignedFront && !q.d.entry.way.shops?.length && G.HOME_RENDER.has(String(q.d.entry.way.osm_id))); out.nh = hs.length; await run(hs.find((q) => q.d.stoopPlan) || hs[0], "house", 0.9, 2.6); });
await safe("room", async () => { const r = c.district.places.filter((p) => p.front && p.shops?.length && String(p.id) !== String(pl.id)); for (const p of r.sort((a, b) => Math.hypot(a.x - f.x, a.z - f.z) - Math.hypot(b.x - f.x, b.z - f.z))) { const q = near(200).find((q) => String(q.d.entry.way.osm_id) === String(p.id) && q.d.entry.way._hasDesignedFront && !q.d.stoopPlan && !q.d.atGrade); if (q) { await run(q, "room", 0.6, 1.9); break; } } });
out.wayIn = g?.window?.kerbsideWayIn?.() ?? window.kerbsideWayIn?.(); return { out, sheets };
