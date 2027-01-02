// How full a sidewalk may be (docs/226). On a Sunday noon the days of the Marina put 28 people on 50 m of one side of
// Chestnut Street and left the other side bare. A walk that would begin in, or run straight into, a piece of sidewalk
// that is full is not shown, as those along narrow sidewalks are not (fleet.mjs seg.thin): decided once, before anybody
// has seen them. Nobody in sight goes away for it.
//
//   count(people, ms)      who is where now ([{pos}]), once a second
//   full(pave, d, dir)     whether the piece ``d`` metres along a way, or one in the next AHEAD_M, is full; if not, they are counted in
export const CROWD = Object.freeze({ piece_m: 50, most: 12, ahead_m: 100, step_m: 20, near_m: 6, every_ms: 1000 });

export class SidewalkCrowd {
  //: ``walks``: block-walks.mjs BlockWalks (the lines along the sidewalks).
  constructor(walks) { this.walks = walks; this.on = new Map(); this.at = -Infinity; this.turned = 0; }
  piece(x, z) { const q = this.walks.on([x, z], CROWD.near_m); return q && `${q.ring}:${Math.floor(q.s / CROWD.piece_m)}`; }
  count(people, ms) {
    if (Math.abs(ms - this.at) < CROWD.every_ms) return;
    this.at = ms; this.on.clear();
    for (const { pos } of people) {
      if (pos.indoors || pos.down) continue;
      const k = this.piece(pos.x, pos.z);
      if (k) this.on.set(k, (this.on.get(k) || 0) + 1);
    }
  }
  full(pave, d = 0, dir = 1) {
    const P = pave?.pts, S = pave?.s;
    if (!P || P.length < 2) return false;
    let first = null;
    for (let m = 0; m <= CROWD.ahead_m; m += CROWD.step_m) {
      const u = d + dir * m;
      if (u < 0 || u > pave.length) break;
      let i = 0; while (i + 2 < P.length && S[i + 1] < u) i += 1;
      const f = Math.max(0, Math.min(1, (u - S[i]) / (S[i + 1] - S[i] || 1))), k = this.piece(P[i][0] + (P[i + 1][0] - P[i][0]) * f, P[i][1] + (P[i + 1][1] - P[i][1]) * f);
      if (k && (this.on.get(k) || 0) >= CROWD.most) { this.turned += 1; return true; }
      first ??= k;
    }
    if (first) this.on.set(first, (this.on.get(first) || 0) + 1);
    return false;
  }
}
