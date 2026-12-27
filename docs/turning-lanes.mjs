// How wide a turning lane is (docs/184). A lane that leaves a boulevard to turn -- one lane, one way, no name -- comes
// with the boulevard's whole width in the data, 10 to 28 m of it. Drawn so, its road covered the walk beside it, and a
// car with no painted lane to keep drove up to twelve metres from its middle. Its kerb is where the footway mapped beside
// it leaves room for a walk: inferred, from the map alone. Read once, before anything takes a street's width: by the page
// for what it draws and for the City's cars (module 08), and by the live server for its own (server/live/district.mjs).
export const TURNING_LANE = { from_half_m: 3.3, one_lane_m: 4.75, least_half_m: 2.5, look_m: 3, walk_m: 3, cell_m: 8 };
const isTurning = (way) => way.kind === "street" && !way.name && !way.service && Number(way.lanes) === 1 && way.osm_oneway === "yes";

//: How far it is from (x, z) to the nearest mapped footway; ``most`` where none is nearer.
export function footwayGrid(ways, at, cell = TURNING_LANE.cell_m) {
  const cells = new Map(), of = (v) => Math.floor(v / cell);
  for (const way of ways) if (/^(sidewalk|path)$/.test(way.kind) && way.points) {
    const pts = at(way);
    for (let i = 1; i < pts.length; i += 1) {
      const a = pts[i - 1], b = pts[i];
      for (let u = of(Math.min(a[0], b[0])); u <= of(Math.max(a[0], b[0])); u += 1) for (let v = of(Math.min(a[1], b[1])); v <= of(Math.max(a[1], b[1])); v += 1) {
        const k = u * 1048576 + v;
        if (cells.has(k)) cells.get(k).push([a, b]); else cells.set(k, [[a, b]]);
      }
    }
  }
  return (x, z, most) => {
    let best = most;
    for (let u = of(x - most); u <= of(x + most); u += 1) for (let v = of(z - most); v <= of(z + most); v += 1) for (const [a, b] of cells.get(u * 1048576 + v) || []) {
      const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
      best = Math.min(best, Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t));
    }
    return best;
  };
}
//: Half the width a street of the map is drawn at, for who has only the map (the City's list of the whole area, the live
//: server): one lane whose width is not measured is drawn one lane wide (module 08 nominalRoadWidth), others as given.
export const mapHalf = (way, T = TURNING_LANE) => (isTurning(way) && way.road_source === "row_minus_footways" ? Math.min(way.road_m || 8, T.one_lane_m) : way.road_m || 8) / 2;
/**
 * The turning lanes' widths put right. ``at(way)`` -> its points [x, z] in metres; ``half(way)`` its half width as it
 * is drawn; ``set(way, width)`` takes the width it is to have everywhere, drawn and driven. Returns the ways changed, each { way, given, width }.
 */
export function narrowTurningLanes(ways, { at, half, set }, T = TURNING_LANE) {
  const lanes = ways.filter((way) => isTurning(way) && way.points?.length > 1), changed = [];
  if (!lanes.length) return changed;
  const footway = footwayGrid(ways, at);
  for (const way of lanes) {
    const whole = half(way), gaps = at(way).map(([x, z]) => footway(x, z, whole + T.look_m)).sort((a, b) => a - b), gap = gaps[gaps.length >> 1];
    const wide = whole > T.from_half_m && gap < whole + T.look_m, width = +(2 * (wide ? Math.min(whole, Math.max(T.least_half_m, gap - (way.walk_m || T.walk_m) / 2)) : whole)).toFixed(3);
    if (width >= (way.road_m || 8) - 0.01) continue;
    changed.push({ way, given: way.road_m, width });
    set(way, width);
  }
  return changed;
}
