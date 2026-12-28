// The street trees as they stand in the game (tools/dev/kb_page.mjs --mode city --js): what each is
// drawn as, what they cost to draw, and pictures of them near and far. The pictures come back as
// data URLs under ``shots``. window.__treeSpots ([[name, x, z, yaw, pitch, distance]...]) looks elsewhere.
const K = window.kerbside, S = K.state, held = typeof K.activeGuest === "function" ? K.activeGuest() : K.activeGuest, W = held?.window || window;
const sx = held?.sx ?? 1, ox = held?.ox ?? 0, oz = held?.oz ?? 0, out = { shots: {}, at: {}, spots: [], errors: [] }, T0 = performance.now(), left = () => 420 - (performance.now() - T0) / 1000;
const labels = (W.kerbsideTreeLabels?.() || window.kerbsideTreeLabels?.() || []).map((t) => ({ ...t, x: ox + t.x * sx, z: oz + t.z }));
const tally = (f) => Object.fromEntries([...labels.reduce((m, t) => m.set(f(t), (m.get(f(t)) || 0) + 1), new Map())].sort((a, b) => b[1] - a[1]));
out.trees = labels.length; out.by_quixel = tally((t) => t.quixel); out.by_form = tally((t) => `${t.quixel} ${t.form}`); out.slim = labels.filter((t) => /-slim$/.test(t.form)).length;
const cost = () => { const r = { near: [0, 0], far: [0, 0] }; K.scene.traverseVisible((o) => { const s = String(o.userData?.surface || ""), k = s === "tree_near" ? "near" : s.startsWith("tree:") ? "far" : null; if (!k || !o.isMesh) return; const g = o.geometry; r[k][0] += 1; r[k][1] += (g.index ? g.index.count : g.attributes.position.count) / 3 * (o.isInstancedMesh ? o.count : 1); }); return r; };
const aim = (x, z, yaw, pitch, dist, up) => { S.yaw = yaw; S.pitch = pitch; S.dist = dist; S.target.set(x, (K.walkerGroundAt?.(x, z) ?? 3) + up, z); K.placeCamera(); };
const shot = async (name, x, z, yaw, pitch, dist, up = 2.4) => {
  out.spots.push([name, +x.toFixed(1), +z.toFixed(1), +yaw.toFixed(2), pitch, dist, up]);
  if (left() < 25) { out.errors.push(`${name}: no time left`); return; }
  try {
    // (A tree changes to its full drawing only out of sight: look the other way first.)
    for (let i = 0; i < 5; i += 1) { aim(x, z, yaw + Math.PI, pitch, dist, up); await kb.sleep(700); }
    for (let i = 0; i < 3; i += 1) { aim(x, z, yaw, pitch, dist, up); await kb.sleep(500); }
    aim(x, z, yaw, pitch, dist, up); K.renderer.render(K.scene, K.camera);
    out.shots[name] = K.renderer.domElement.toDataURL("image/jpeg", 0.86);
    out.at[name] = { near: labels.filter((t) => Math.hypot(t.x - x, t.z - z) < 25).slice(0, 14).map((t) => `${t.common || t.species} = ${t.quixel} ${t.form} ${t.height_m} m`), cost: cost(), info: [K.renderer.info.render.calls, K.renderer.info.render.triangles] };
  } catch (e) { out.errors.push(`${name}: ${String(e).slice(0, 200)}`); }
};
const go = async (x, z) => { K.goTo({ x, z }, { travel: true }); await kb.sleep(5000); try { window.kerbsideCity?.()?.time?.hold?.(14); } catch {} };
if (window.__treeSpots) for (const [name, x, z, yaw, pitch, dist, up] of window.__treeSpots) { await go(x, z); await shot(name, x, z, yaw, pitch, dist, up); }
else {
  // Where most of each species stand together, near the walker.
  const A = K.avatar.position, near = labels.filter((t) => Math.hypot(t.x - A.x, t.z - A.z) < 420);
  for (const [name, test] of [["fig", /Ficus/], ["plane", /Platanus/], ["olive", /Olea/], ["magnolia", /Magnolia/], ["pittosporum", /Pittosporum/], ["palm", /Washingtonia|Phoenix|Cordyline|Trachycarpus/], ["juniper", /Juniperus|Cupressus|Pinus/], ["cherry", /Prunus/]]) {
    const mine = near.filter((t) => test.test(t.species));
    const best = mine.map((t) => [mine.filter((u) => Math.hypot(u.x - t.x, u.z - t.z) < 40).length, t]).sort((a, b) => b[0] - a[0])[0]?.[1];
    if (!best) { out.errors.push(`no ${name} near`); continue; }
    if (left() < 40) break;
    await go(best.x + 2, best.z + 2);
    // From over the kerb: the road side is open, the other is a wall.
    const kerb = K.nearestKerbAt?.(best.x, best.z, 12), yaw = kerb ? Math.atan2(kerb.x - best.x, kerb.z - best.z) + 0.6 : 0.8;
    await shot(`${name} street`, best.x, best.z, yaw, 0.1, 13);
    if (["fig", "plane", "olive"].includes(name)) await shot(`${name} close`, best.x, best.z, yaw, 0.05, 5, 2.4);
  }
  if (left() > 40) await shot("from above", A.x, A.z, 0.6, 0.5, 170);
}
out.seconds = Math.round((performance.now() - T0) / 1000);
out.ring = W.kerbsideTreeNear || window.kerbsideTreeNear;
return out;
