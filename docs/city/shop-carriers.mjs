// The baskets and carts of a shop, where they are kept: just inside, along the front wall beside
// the door and clear of it. A supermarket has carts as well as baskets (it has the room, and a
// lot to bring them back from); a corner store, a deli, a pharmacy has a stack of baskets and no
// carts (shop-floor.mjs: a household's "cart" there is a basket).
//
// Pure (tests/city_shop_carriers.test.mjs): in a shop's frame (x across from the front's middle,
// z in from the front), ``free(x, z)`` whether a body's middle can be there.

//: ``basket``: a stack of ``n``, each ``rise`` m above the one under it, its footprint ``w`` x ``d``;
//: ``cart``: a nest of ``n`` along the wall, each ``step`` m into the one before, ``w`` wide and
//: ``l`` long; ``clear_m`` kept free each side of the door's middle; ``wall_m`` off the front wall;
//: ``front_m`` of open floor kept in front of it.
export const CARRIERS = {
  basket: { n: 8, rise: 0.085, w: 0.46, d: 0.34 },
  cart: { n: 6, step: 0.26, w: 0.58, l: 0.98 },
  clear_m: 1.05,
  front_m: 1.1,
  wall_m: 0.12,
};

//: The footprint of a stack along the wall: [half along, half out from it].
export function stackSize(kind) {
  if (kind === "cart") { const c = CARRIERS.cart; return [(c.l + (c.n - 1) * c.step) / 2, c.w / 2]; }
  return [CARRIERS.basket.w / 2, CARRIERS.basket.d / 2];
}

//: Where each stack goes: [{kind, x, z, along: [ax, az], half: [along, out]}] -- carts first (they
//: need the longer stretch of wall), then the baskets on the other side of the door if there is
//: room there, else beyond the carts. ``doorX``: the door's middle across the front.
export function carrierStacks({ doorX = 0, width = 10, free, carts = false }) {
  const out = [], kinds = carts ? ["cart", "basket"] : ["basket"];
  const clash = (x, z, h) => out.some((s) => Math.abs(s.x - x) < s.half[0] + h[0] + 0.15 && Math.abs(s.z - z) < s.half[1] + h[1] + 0.15);
  // (The whole footprint on open floor: its corners and its middle -- not against a counter.)
  // And a way past it kept open: the floor a body's width and more in front of it free its whole
  // length (it does not stand in front of a till or narrow the way in).
  const fits = (x, z, h) => [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0], [-1, 0], [1, 0]].every(([a, b]) => free(x + a * h[0], z + b * h[1]))
    && [-1, -0.5, 0, 0.5, 1].every((a) => free(x + a * h[0], z + h[1] + CARRIERS.front_m) && free(x + a * h[0], z + h[1] + CARRIERS.front_m * 0.5));
  // The side of the door with more of the front to it first.
  const sides = doorX <= 0 ? [1, -1] : [-1, 1];
  for (const kind of kinds) {
    const h = stackSize(kind), z = CARRIERS.wall_m + h[1] + 0.25;
    let put = null;
    for (const side of kind === "basket" && out.length ? [...sides].reverse() : sides) {
      for (let off = CARRIERS.clear_m + h[0]; off <= width / 2 + Math.abs(doorX) && !put; off += 0.15) {
        const x = doorX + side * off;
        if (Math.abs(x) + h[0] > width / 2) break;
        if (!clash(x, z, h) && fits(x, z, h)) put = { kind, x, z, along: [side, 0], half: h };
      }
      if (put) break;
    }
    if (put) out.push(put);
  }
  return out;
}

//: Where one takes from a stack or puts back into it: in front of it, a step out from the wall,
//: at its end nearer the door.
export function stackStand(s, doorX = 0) {
  const toDoor = Math.sign(doorX - s.x) || 1;
  return { x: s.x + toDoor * s.half[0] * 0.5, z: s.z + s.half[1] + 0.45 };
}
