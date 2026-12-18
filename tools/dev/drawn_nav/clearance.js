// Room between a car in the kerb lane and the cars parked beside it (docs/137a): every drive edge
// under a drawn street with parking on its side (the drawn parking band, or the map's parking
// flag), the kerb lane as the paint lays it and as the sim drives it, against where a parked car
// stands (the drawn kerb less half its width less the kerb gap, as fleet.mjs kerbSpot puts it).
// Clear: the two bodies a hand (0.25 m) apart -- what the cars' own "blocked" test asks.
//   node tools/dev/kb_page.mjs --mode city --timeout 900 --settle 3 --wait 30 --js tools/dev/drawn_nav/clearance.js
const c = window.kerbsideCity(), S = c.district.streets, info = c.drawnNav?.();
if (!S || !info) return { error: "no streets or drawn map" };
const P = await import(new URL("city/people.mjs", document.baseURI).href);
const nav = info.nav, PARKED_W = 1.85, CAR_W = 1.9, VAN_W = 2.1, KERB_GAP = 0.15, ROOM = 0.25;
const out = { sides: 0, metres: 0, paint: { tight_car: 0, tight_van: 0 }, sim_on: { tight_car: 0, tight_van: 0 }, sim_off: { tight_car: 0, tight_van: 0 }, short_m: [], at: [] };
const routeOf = (a, e) => { const A = S.nodes[a], B = S.nodes[e.to], ow = !(S.edges[e.to] || []).some((r) => r.to === a && r.drive);
  return { pts: [[A.x, A.z], [B.x, B.z]], s: [0, e.length], length: e.length, halves: [e.half, e.half], classes: [e.cls, e.cls], parks: [e.park ?? null, e.park ?? null], lanes: [e.lanes || 2, e.lanes || 2], oneways: [ow, ow], bikes: [null, null], twins: [null, null], ids: [a, e.to], mode: "drive" }; };
for (let a = 0; a < S.nodes.length; a += 1) for (const e of S.edges[a] || []) {
  if (!e.drive || !(e.length >= 20) || e.cls === "service") continue;
  const r = routeOf(a, e);
  globalThis.__kerbsideDrawnNav1218 = undefined;
  const seg = P.drawnSeg(r, 0);
  if (!seg || seg.src === "carriageway") continue;
  const parked = seg.park !== null || e.park === true || (e.park == null && e.cls === "residential");
  if (!parked) continue;
  out.sides += 1; out.metres += e.length;
  const standsAt = seg.kerb - PARKED_W / 2 - KERB_GAP;
  const need = (w) => (PARKED_W + w) / 2 + ROOM;
  const onLane = P.laneOffset(e.half, e.cls, e.park ?? null, 0, r, 0);
  globalThis.__kerbsideDrawnNav1218 = false;
  const offLane = P.laneOffset(e.half, e.cls, e.park ?? null, 0, r, 0);
  globalThis.__kerbsideDrawnNav1218 = undefined;
  for (const [k, lane] of [["paint", seg.lanes[0]], ["sim_on", onLane], ["sim_off", offLane]]) {
    if (standsAt - lane < need(CAR_W)) out[k].tight_car += 1;
    if (standsAt - lane < need(VAN_W)) out[k].tight_van += 1;
  }
  if (standsAt - seg.lanes[0] < need(CAR_W) && out.at.length < 20) out.at.push({ at: [Math.round((S.nodes[a].x + S.nodes[e.to].x) / 2), Math.round((S.nodes[a].z + S.nodes[e.to].z) / 2)], cls: e.cls, kerb: +seg.kerb.toFixed(2), park: seg.park === null ? null : +seg.park.toFixed(2), lanes: seg.lanes.map((q) => +q.toFixed(2)), div: +seg.div.toFixed(2), on: +onLane.toFixed(2), off: +offLane.toFixed(2) });
}
out.metres = Math.round(out.metres);
return out;
