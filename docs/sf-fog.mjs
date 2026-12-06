// San Francisco's fog and its sea breeze, on the game's date (docs/111). Pure: no three.js.
//
// Two fogs, as the city has them (NWS Bay Area climate; Golden Gate visibility records):
//  - The marine layer (advection fog), June to September: in through the Gate in the evening,
//    over the Marina through the night, burnt off late in the morning; most days in July and
//    August, thick (a few hundred metres).
//  - Radiation (tule) fog, November to February: on still clear nights, at its thickest at
//    dawn, gone by mid-morning; a few days a month, patchy.
// Whether a day is foggy is drawn from the date itself, so every player has the same fog on the
// same day, and the whole day is consistent (no fog that comes and goes minute to minute).
//
// The sea breeze: the afternoon west-north-westerly off the ocean, strongest in summer, which is
// what drives the fog in; the plants (foliage-motion.mjs) and the rain go with it.

//: Each month's chance of a fog day, and which fog (index 0 = January).
export const FOG_MONTHS = [
  { p: 0.18, kind: "radiation" }, { p: 0.12, kind: "radiation" }, { p: 0.08, kind: "radiation" },
  { p: 0.15, kind: "advection" }, { p: 0.32, kind: "advection" }, { p: 0.5, kind: "advection" },
  { p: 0.62, kind: "advection" }, { p: 0.62, kind: "advection" }, { p: 0.42, kind: "advection" },
  { p: 0.22, kind: "advection" }, { p: 0.12, kind: "radiation" }, { p: 0.2, kind: "radiation" },
];
//: How thick (0-1) each fog is through the local day, by hour: [hour, density] pairs, eased between.
export const FOG_HOURS = {
  advection: [[0, 0.9], [6, 1], [9, 0.75], [11, 0.25], [13, 0.05], [16, 0.1], [18, 0.45], [20, 0.75], [24, 0.9]],
  radiation: [[0, 0.35], [4, 0.75], [7, 1], [9, 0.55], [10.5, 0.1], [12, 0], [21, 0], [24, 0.35]],
};
//: How far one sees at full density, and in the lightest fog worth drawing (m).
export const FOG_VISIBILITY = { thick_m: 140, light_m: 1600 };
//: The sea breeze's afternoon gain (m/s over the weather's own wind) by month, its peak hour and
//: the direction it comes from.
export const SEA_BREEZE = { gain: [1, 1.5, 2.5, 3.5, 4.5, 5, 5, 4.5, 3.5, 2, 1, 0.8], peak_hour: 16, width_h: 4.5, from_deg: 290 };

function hash01(n) {
  let h = (n | 0) ^ 0x9e3779b9;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
//: The local (America/Los_Angeles) year, month (0-11), day of the month and hour (fractional).
export function localParts(date) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", year: "numeric", month: "numeric",
    day: "numeric", hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(date).map((p) => [p.type, p.value]));
  return { year: +parts.year, month: +parts.month - 1, day: +parts.day, hour: +parts.hour + +parts.minute / 60 };
}
function along(points, hour) {
  for (let i = 1; i < points.length; i += 1) {
    const [h0, d0] = points[i - 1], [h1, d1] = points[i];
    if (hour <= h1) { const t = (hour - h0) / (h1 - h0 || 1), s = t * t * (3 - 2 * t); return d0 + (d1 - d0) * s; }
  }
  return points[points.length - 1][1];
}

//: The fog at ``date``: { density (0-1), visibility_m (Infinity when clear), kind, foggyDay }.
//: Rain clears it (a front, not a marine layer); a day's strength is its own (0.55-1).
export function fogAt(date, { rain = false } = {}) {
  const { year, month, day, hour } = localParts(date);
  const spec = FOG_MONTHS[month], seed = year * 400 + month * 32 + day;
  const foggyDay = hash01(seed) < spec.p;
  if (!foggyDay || rain) return { density: 0, visibility_m: Infinity, kind: spec.kind, foggyDay };
  const strength = 0.55 + 0.45 * hash01(seed * 7 + 3);
  const density = Math.max(0, Math.min(1, along(FOG_HOURS[spec.kind], hour) * strength));
  if (density < 0.03) return { density: 0, visibility_m: Infinity, kind: spec.kind, foggyDay };
  // Visibility falls off geometrically between the lightest fog and the thickest.
  const visibility_m = FOG_VISIBILITY.light_m * Math.pow(FOG_VISIBILITY.thick_m / FOG_VISIBILITY.light_m, density);
  return { density, visibility_m, kind: spec.kind, foggyDay };
}

//: The wind at ``date`` from a weather's own (``base``: { wind m/s, windFrom deg }): the sea
//: breeze added in the afternoon, turning the wind toward the west-north-west as it builds.
export function seaBreeze(date, base) {
  const { month, hour } = localParts(date);
  const k = Math.exp(-(((hour - SEA_BREEZE.peak_hour) / SEA_BREEZE.width_h) ** 2));
  const gain = SEA_BREEZE.gain[month] * k;
  const wind = (base?.wind ?? 4) + gain;
  // The direction: the base's, swung toward the breeze's by its share of the wind.
  const share = wind > 0 ? gain / wind : 0, a = ((base?.windFrom ?? SEA_BREEZE.from_deg) * Math.PI) / 180, b = (SEA_BREEZE.from_deg * Math.PI) / 180;
  const x = Math.cos(a) * (1 - share) + Math.cos(b) * share, y = Math.sin(a) * (1 - share) + Math.sin(b) * share;
  return { wind: Math.round(wind * 10) / 10, windFrom: Math.round(((Math.atan2(y, x) * 180) / Math.PI + 360) % 360) };
}
