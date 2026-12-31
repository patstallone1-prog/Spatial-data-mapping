// The view on you in a game, never with the court's fence between it and the game (docs/180 section 6): behind your
// shoulder, five metres back. With less room than that to the fence behind you it is drawn in, never past the wire:
// closer, a little higher, further to the side and wider. Drawn in at once, let out again slowly. The same sums as
// Unreal's (AKerbsideHoops::ViewIn), in metres. Pure.

export const BACK = 5, KEEP = 0.3, KEEP_SIDE = 0.4;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mix = (a, b, k) => a + (b - a) * k;
//: How the view stands ``back`` metres off: how far to the side and up, and how much wider than it was (1: not).
export function shape(back) { const u = clamp((back - 0.8) / 2.4, 0, 1), k = u * u * (3 - 2 * u); return { back, side: mix(0.62, 0.45, k), up: mix(0.28, 0, k), wide: mix(1.3, 1, k) }; }
//: From (x, z) along (dx, dz): how far to within ``keep`` of the box's edge.
function room(x, z, dx, dz, hx, hz, keep) { const tx = Math.abs(dx) < 1e-4 ? 1e4 : (Math.sign(dx) * (hx - keep) - x) / dx, tz = Math.abs(dz) < 1e-4 ? 1e4 : (Math.sign(dz) * (hz - keep) - z) / dz; return Math.max(0, Math.min(tx, tz)); }
//: ``x, z`` where the view turns about, in the court's frame, ``hx, hz`` the fence, ``yaw`` the way it looks there, ``pitch``
//: how far down, ``was`` how far back it stood a moment ago.
export function viewIn(x, z, hx, hz, yaw, pitch, was, dt) {
  const s = Math.sin(yaw), c = Math.cos(yaw), p = Math.max(0.3, Math.cos(pitch)); let v = shape(was + (BACK - was) * clamp(dt * 4, 0, 1));
  v.side = Math.min(v.side, room(x, z, -c, s, hx, hz, KEEP_SIDE)); const most = Math.min(BACK, room(x - c * v.side, z + s * v.side, -s, -c, hx, hz, KEEP) / p);
  if (v.back > most) { const side = v.side; v = shape(most); v.side = Math.min(side, v.side); }
  return v;
}
