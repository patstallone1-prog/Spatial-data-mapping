// Your own cars in Unreal's streets: one bought on the phone is brought to the kerb near you and stands there
// (docs/city/world.mjs buy_vehicle, drive, park), is got into without a bar, and stands where you left it the
// next time the city is opened. LivePlay (play.mjs) makes one; what ``street`` gives is drawn with the parked cars.
const FREE_M = 6.2, OUT_M = 1.15, ALONG = [0, 6, -6, 12, -12, 18, -18, 24, -24, 32, -32, 40, -40];

export class OwnCars {
  constructor(play) { this.play = play; this.yaws = new Map(); this.list = []; this.at = -Infinity; }
  //: The books' record of what is yours and stands somewhere, read again every second.
  read() {
    const P = this.play, now = P.now(), p = P.self(), W = P.world(); if (now - this.at < 1000) return this.list;
    this.at = now;
    this.list = p && W?.registry?.held ? W.registry.held(p.account).filter((a) => a.kind === "vehicle" && a.custody !== "impounded" && Number.isFinite(a.attrs?.x)).map((a) => ({ id: a.id, model: a.attrs.model, plate: a.attrs.plate, x: a.attrs.x, z: a.attrs.z, yaw: this.yawAt(a), shade: a.attrs.shade ?? 0.35, parked: true, moving: false, speed: 0, vehicle: { owner: p.account } })) : [];
    return this.list;
  }
  yawAt(a) { const key = `${a.id}:${Math.round(a.attrs.x * 2)}:${Math.round(a.attrs.z * 2)}`; if (!this.yaws.has(key)) this.yaws.set(key, this.alongKerb(a.attrs.x, a.attrs.z)?.yaw ?? 0); return this.yaws.get(key); }
  has(id) { return this.read().some((v) => v.id === id); }
  //: Drawn with the street: not the one you are in, nor one Unreal has kept where you left it.
  street() { const P = this.play; return this.read().filter((v) => !P.taken?.has(v.id)); }

  //: A kerb found by looking sixteen ways round (play.mjs kerbNear) runs one of those ways, up to eleven degrees off and, at a step
  //: of the painted edge, far more: a car stood by it was askew and half on the sidewalk (1 January 2027). Here it runs from where
  //: the edge is some meters back to where it is some meters on.
  straight(k) {
    const K = this.play.live?.city?.kerbside?.onRoad; if (!k || !K) return k;
    let { x, z, nx, nz } = k;
    // (The edge nearest (px, pz), across it: off the road behind, on it ahead.)
    const edge = (px, pz) => { let best = null; for (let s = -3; s < 3; s += 0.1) if ((best === null || Math.abs(s) < Math.abs(best)) && !K(px + nx * s, pz + nz * s) && K(px + nx * (s + 0.1), pz + nz * (s + 0.1))) best = s + 0.05; return best === null ? null : { x: px + nx * best, z: pz + nz * best }; };
    for (const far of [1.5, 3, 4.5]) {
      const a = edge(x - nz * far, z + nx * far), b = edge(x + nz * far, z - nx * far), L = a && b && Math.hypot(a.x - b.x, a.z - b.z); if (!L) continue;
      const ux = (a.x - b.x) / L, uz = (a.z - b.z) / L; if (uz * nx - ux * nz < 0.5) continue;
      [nx, nz] = [uz, -ux]; const c = edge(x, z); if (c) ({ x, z } = c);
    }
    return { x, z, nx, nz, ux: -nz, uz: nx };
  }

  //: How a car stands by the kerb nearest (x, z): the kerb at its right hand. {x, z, yaw}, or null.
  alongKerb(x, z, r = 30) {
    const k = this.straight(this.play.kerbNear(x, z, r)); if (!k) return null;
    // (``n`` is out into the road. The right hand of a heading (dx, dz) is (-dz, dx).)
    let dx = k.ux, dz = k.uz; if (-dz * -k.nx + dx * -k.nz < 0) { dx = -dx; dz = -dz; }
    return { x: k.x + k.nx * OUT_M, z: k.z + k.nz * OUT_M, dx, dz, yaw: Math.atan2(-dx, -dz) };
  }
  //: A free place at the kerb near you.
  spot() {
    const P = this.play, at = P.focus(), first = this.alongKerb(at.x, at.z); if (!first) return { x: at.x + 2.2, z: at.z, yaw: 0 };
    const taken = [...P.live.vehicles, ...this.read()].filter((v) => !v.hidden && Math.abs(v.x - at.x) < 80 && Math.abs(v.z - at.z) < 80);
    for (const by of ALONG) {
      const q = by ? this.alongKerb(first.x + first.dx * by, first.z + first.dz * by, 6) : first;
      if (q && Math.hypot(q.x - at.x, q.z - at.z) > 1.8 && !taken.some((v) => Math.hypot(v.x - q.x, v.z - q.z) < FREE_M) && !P.live.city?.footprintAt?.(q.x, q.z)) return q;
    }
    return first;
  }
  //: Bought: paid for, and stood at the kerb (the rules put it on the spot you stand on).
  async buy(model, years) {
    const P = this.play; if (P.car.active || P.riding) return { ok: false, error: "Get out first." };
    const r = await P.send("buy_vehicle", { model, used_years: years }); if (!r.ok) return r;
    const q = this.spot(), d = await P.send("drive", { vehicle: r.vehicle }); if (d.ok) await P.send("park", { x: q.x, z: q.z });
    this.at = -Infinity;
    return { ok: true, vehicle: r.vehicle, said: `Your ${P.R.vehicles.cars[P.R.vehicles.models[model]?.car ?? model].name} is at the kerb near you. Press Enter at it to drive.` };
  }
  //: Got into, and left where it now stands.
  drive(id) { this.at = -Infinity; return this.play.send("drive", { vehicle: id }); }
  async leave(id) { const at = this.play.at; this.at = -Infinity; if (this.has(id)) await this.play.send("park", { x: at.x, z: at.z }); }
}
