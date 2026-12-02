// Who lives where: each census tract's own people (docs/city/neighbourhoods.json, built by
// scripts/build_neighbourhood_profiles.py from the American Community Survey), so a block of
// young flat-sharers north of Chestnut and a street of family houses up the hill are not dealt
// from one citywide pack.
//
// A home is in the tract its middle is in. Its households (households.mjs) are drawn by the city's
// rules moved by how far the tract is from the city on each count -- the share living alone, the
// homes lived in, owned, with a car or two, the cyclists -- so the city-calibrated rules stay the
// base and only the local difference is added; its people's ages, heritage and work follow the
// tract's own shares. A home outside every profiled tract keeps the city's rules exactly as before.
// Pure (tests/city_neighbourhoods.test.mjs).

//: The record put where the rules are, read once (view.mjs and the server's loadCity).
export function attachNeighbourhoods(R, json) {
  const tracts = (json?.tracts || []).filter((t) => t.profile && t.rings?.length).map((t) => Object.freeze({
    id: t.id, tract: t.tract, name: t.neighbourhood || null, profile: t.profile, rings: t.rings,
    box: t.rings.flat().reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [Infinity, Infinity, -Infinity, -Infinity]),
  }));
  const value = json?.city && tracts.length ? Object.freeze({ city: json.city, tracts }) : null;
  Object.defineProperty(R, "neighbourhoods", { value, enumerable: false, configurable: true });
  return value;
}
function inside(ring, x, y) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
}
//: The profiled tract at a longitude and latitude, or null.
export function tractAt(R, lon, lat) {
  const N = R?.neighbourhoods;
  if (!N || !Number.isFinite(lon) || !Number.isFinite(lat)) return null;
  for (const t of N.tracts) {
    const [x0, y0, x1, y1] = t.box;
    if (lon < x0 || lon > x1 || lat < y0 || lat > y1) continue;
    if (t.rings.some((r) => inside(r, lon, lat))) return t;
  }
  return null;
}
const ratio = (a, b, lo = 0.25, hi = 4) => (b > 0 && Number.isFinite(a) ? Math.max(lo, Math.min(hi, a / b)) : 1);
const RULES = new WeakMap();
//: The household rules (households.mjs HOUSEHOLD_RULES, ``H``) for homes in ``tract``: the city's
//: moved by the tract's difference from the city on each count. Cached per tract.
export function householdRulesFor(R, H, tract) {
  const N = R?.neighbourhoods;
  if (!tract || !N) return H;
  let byH = RULES.get(H);
  if (!byH) RULES.set(H, (byH = new Map()));
  if (byH.has(tract.id)) return byH.get(tract.id);
  const P = tract.profile, C = N.city;
  const size_share = { ...H.size_share };
  for (const s of Object.keys(size_share)) if (s !== "basis") size_share[s] = H.size_share[s] * ratio(P.size_share[s], C.size_share[s]);
  const K = H.kind_by_size, flat = (k, key) => ({ ...K[k], flatmates: (K[k].flatmates || 0) * ratio(P.flatmates_share[key], C.flatmates_share[key]) });
  const cars = ratio(P.car_share, C.car_share, 0.5, 1.6);
  const out = {
    ...H,
    size_share,
    kind_by_size: { ...K, 2: flat(2, "2"), 3: flat(3, "3"), big: flat("big", "big") },
    occupancy: { ...H.occupancy, share: Math.min(0.99, H.occupancy.share * ratio(P.occupancy, C.occupancy, 0.7, 1.2)) },
    own_share: { ...H.own_share, single_family: Math.min(0.97, H.own_share.single_family * ratio(P.own_share, C.own_share)), apartment: Math.min(0.95, H.own_share.apartment * ratio(P.own_share, C.own_share)) },
    garage: { ...H.garage, single_family: Math.min(0.98, H.garage.single_family * cars), tall: Math.min(0.98, H.garage.tall * cars), apartment: Math.min(0.98, H.garage.apartment * cars) },
    kerb_share: { ...H.kerb_share, side_street: Math.min(0.98, H.kerb_share.side_street * cars), share: Math.min(0.98, H.kerb_share.share * cars) },
    bike_share: { ...H.bike_share, share: Math.min(0.6, H.bike_share.share * ratio(P.commute.bike, C.commute.bike)) },
    second_car: { ...H.second_car, share: Math.min(0.9, H.second_car.share * ratio(P.second_car_share, C.second_car_share)) },
    tract,
  };
  byH.set(tract.id, out);
  return out;
}
//: Pick from {key: weight} with a draw ``r()``.
export function weightedPick(r, table) {
  const keys = Object.keys(table).filter((k) => table[k] > 0);
  let x = r() * keys.reduce((s, k) => s + table[k], 0);
  for (const k of keys) { x -= table[k]; if (x <= 0) return k; }
  return keys[keys.length - 1];
}
//: An adult's age (head of a household living alone or a couple) by the tract's adults: a band by
//: its share of the adults, then an age in it (heads 22 and up).
export function adultAgeFor(tract, r) {
  const A = tract.profile.ages, band = weightedPick(r, { young: A["18-34"], middle: A["35-64"], old: A["65+"] });
  const [lo, hi] = band === "young" ? [22, 34] : band === "middle" ? [35, 64] : [65, 88];
  return lo + Math.floor(r() * (hi - lo + 1));
}
//: The role weights for a working adult in the tract: the city's (rules.json jobs.roles shares),
//: with working from home and being out of work as common as the tract has them against the city.
export function roleWeightsFor(R, tract) {
  const N = R?.neighbourhoods, roles = Object.entries(R.jobs.roles).filter(([id]) => id !== "student" && id !== "retiree");
  if (!tract || !N) return roles;
  const P = tract.profile, C = N.city;
  return roles.map(([id, spec]) => [id, id === "remote_worker" ? { ...spec, share: spec.share * ratio(P.commute.home, C.commute.home, 0.5, 3) }
    : id === "unemployed" ? { ...spec, share: spec.share * ratio(P.unemployment, C.unemployment, 0.3, 3) } : spec]);
}
//: The tract's heritage shares (wardrobe.mjs's keys), for its residents' looks.
export const heritageOf = (tract) => tract?.profile?.heritage || null;
