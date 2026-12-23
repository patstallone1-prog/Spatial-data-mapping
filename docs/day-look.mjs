// How the daylight looks, hour by hour (docs/156-daylight.md).
//
// The clock (city/clock.mjs) says where the sun is, and nothing here moves it: this says what its
// light is like there. A day's daylight -- sunrise to sunset, two thirds of the game's day -- has
// four parts, each with a character of its own and a share of it: the morning (a fifth), the late
// morning (a fifth), the afternoon (a quarter) and the evening (a bit over a third). One runs into
// the next: the look is a curve through the keys below, never a step.
//
// A look is a handful of numbers for lights the page has anyway: the sun's strength and colour,
// the sky's fill (cooler than the sun, as skylight is) and its strength, the haze's colour, the
// exposure. The difference between the sun and the fill is the picture's contrast; there is no
// grade laid over the picture afterwards, so a wall keeps its own texture and shine.
//
// Pure (tests/day_look.test.mjs). Unreal's sky has the same keys (KerbsideDaylight.cpp), held to
// these by tests/test_unreal_even_frames.py.

//: The parts of the daylight, each its share of it (they add to 1).
export const PARTS = Object.freeze([
  { name: "morning", share: 0.2 }, { name: "late morning", share: 0.2 },
  { name: "afternoon", share: 0.25 }, { name: "evening", share: 0.35 },
]);

//: The look at points through the daylight (``u``: 0 sunrise, 1 sunset). ``sun``: the light's
//: strength over the open street; ``kelvin``: its colour; ``fill``: the sky's strength;
//: ``sky``: the sky's colour in the shade (linear RGB); ``haze``: the far city's; ``exposure``.
//: A low sun leaves most of a street in shade, lit by the sky alone: the fill and the exposure
//: rise there, as an eye opens, so the shade is deep but never black.
export const KEYS = Object.freeze([
  // Sunrise: low, gold, long soft shadows in blue shade.
  { u: 0.00, sun: 1.55, kelvin: 3300, fill: 0.80, sky: [0.60, 0.70, 0.96], haze: [0.78, 0.66, 0.58], exposure: 1.28 },
  { u: 0.10, sun: 2.05, kelvin: 4300, fill: 0.86, sky: [0.64, 0.75, 0.97], haze: [0.70, 0.69, 0.70], exposure: 1.12 },
  // Late morning: clear and crisp.
  { u: 0.20, sun: 2.35, kelvin: 5200, fill: 0.85, sky: [0.69, 0.80, 0.98], haze: [0.62, 0.69, 0.77], exposure: 1.00 },
  { u: 0.40, sun: 2.55, kelvin: 5800, fill: 0.80, sky: [0.73, 0.83, 0.98], haze: [0.60, 0.69, 0.79], exposure: 0.95 },
  // Afternoon: the strongest, a little warmer as it goes.
  { u: 0.52, sun: 2.55, kelvin: 5700, fill: 0.79, sky: [0.72, 0.82, 0.98], haze: [0.61, 0.69, 0.78], exposure: 0.95 },
  { u: 0.65, sun: 2.45, kelvin: 5100, fill: 0.79, sky: [0.69, 0.79, 0.98], haze: [0.65, 0.69, 0.75], exposure: 0.97 },
  // Evening: warm from early on, golden, then the last red light.
  { u: 0.78, sun: 2.30, kelvin: 4300, fill: 0.82, sky: [0.65, 0.74, 0.97], haze: [0.71, 0.68, 0.68], exposure: 1.00 },
  { u: 0.90, sun: 2.05, kelvin: 3500, fill: 0.86, sky: [0.61, 0.69, 0.96], haze: [0.78, 0.65, 0.57], exposure: 1.18 },
  { u: 1.00, sun: 1.55, kelvin: 2700, fill: 0.80, sky: [0.56, 0.62, 0.94], haze: [0.80, 0.56, 0.47], exposure: 1.36 },
]);

//: By night. The moon's light and the sky's are cool and low, so what is lit -- a window, a street
//: lamp, a shop -- stands out of it; an unlit yard is dark but can be made out.
export const NIGHT_KEYS = Object.freeze({
  moon: 0.62, moonKelvinColour: [0.35, 0.43, 0.74],   // strength at full depth; linear RGB
  fill: 0.86, twilight: 0.92,
  exposure: 1.0,
});

const clamp01 = (v) => Math.max(0, Math.min(1, v));
export const smooth = (x, a, b) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

//: Which part of the daylight ``u`` is in, and how far through it.
export function partAt(u) {
  let from = 0;
  for (let i = 0; i < PARTS.length; i += 1) {
    const to = from + PARTS[i].share;
    if (u < to || i === PARTS.length - 1) return { name: PARTS[i].name, at: clamp01((u - from) / PARTS[i].share) };
    from = to;
  }
  return null;
}

//: The colour of light at ``kelvin`` (linear RGB, the brightest channel 1): a black body's, after
//: Tanner Helland's fit, taken out of sRGB.
export function kelvinColour(kelvin, out = [0, 0, 0]) {
  const t = Math.max(10, Math.min(400, kelvin / 100));
  const r = t <= 66 ? 255 : 329.698727446 * (t - 60) ** -0.1332047592;
  const g = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * (t - 60) ** -0.0755148492;
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  const lin = (v) => { const c = clamp01(v / 255); return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  out[0] = lin(r); out[1] = lin(g); out[2] = lin(b);
  return out;
}

const mix = (a, b, t) => a + (b - a) * t;

//: The look at ``u`` through the daylight with the sun at ``altitude`` (radians). ``into`` is
//: filled and returned (none is made a frame). The colours are linear RGB. The sun's own height
//: has the last word on its strength: it dims into the horizon's air and is gone below it.
export function dayLook(u, altitude, into = { sunColour: [0, 0, 0], sky: [0, 0, 0], haze: [0, 0, 0] }) {
  const at = clamp01(u);
  let i = 0;
  while (i < KEYS.length - 2 && at >= KEYS[i + 1].u) i += 1;
  const a = KEYS[i], b = KEYS[i + 1], t = smooth(at, a.u, b.u);
  const up = smooth(altitude, -0.03, 0.17);
  into.sun = mix(a.sun, b.sun, t) * up;
  into.kelvin = mix(a.kelvin, b.kelvin, t);
  kelvinColour(into.kelvin, into.sunColour);
  into.fill = mix(a.fill, b.fill, t);
  into.exposure = mix(a.exposure, b.exposure, t);
  for (let c = 0; c < 3; c += 1) { into.sky[c] = mix(a.sky[c], b.sky[c], t); into.haze[c] = mix(a.haze[c], b.haze[c], t); }
  into.up = up;
  return into;
}

//: How far through its daylight a moment is: 0 at sunrise, 1 at sunset, held at either end by
//: night (the nearer one: before noon 0, after it 1). ``sunTimes`` is the clock's own.
export function daylightAt(ms, sun) {
  return clamp01((ms - sun.rise) / Math.max(1, sun.set - sun.rise));
}
