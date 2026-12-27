// The sliders of a voice (docs/185): speed, clarity, pitch, energy, roughness, breath. Each invented voice has its
// own, always the same; a moment (calm, annoyed, robbed, nearly run over ...) adds to them, and the sum is held within
// limits so that it stays a person. voice-sliders.json is the table, npc-voices.json carries it to the page and the
// sidecar. The recorder (tools/npc-voices/sliders.py) does the same sums: it tells the model in words and lays the
// rest on the recording. What is left for here is how a recording is *played*: its level, always, and a small change
// of rate and brightness when it is said in another moment than it was recorded for, so one recording serves several.
//
// Pure: no page, no sound.
export const KEYS = ["speed", "clarity", "pitch", "energy", "rough", "breath"];
const held = (x, [lo, hi]) => Math.min(hi, Math.max(lo, x)), round = (x) => Math.round(x * 1000) / 1000;

//: The voice's own and the moment's, added and clamped.
export function settings(table, voice, moment = "calm") {
  const own = table.voices[voice], more = table.moments[moment] || {};
  return own ? Object.fromEntries(KEYS.map((k) => [k, round(held((own[k] ?? 0) + (more[k] || 0), table.limits[k]))])) : null;
}

//: What a recording is turned down by (dB) so that speech sits among the other sounds: they are mixed for speech of
//: ``live.lufs``, and the files are fuller than that (``after.lufs``).
export const sits = (table) => (table.live.lufs ?? 0) - (table.after.lufs ?? table.live.lufs ?? 0);

//: How to play a line of ``voice`` recorded as ``made`` when it is said as ``now``: {rate, db, presence}. The rate turns
//: speed and pitch at once, so it goes only a little way; the level is all in the playing (recordings are of one loudness).
export function played(table, voice, made = "calm", now = made) {
  const a = settings(table, voice, made), b = settings(table, voice, now);
  if (!a || !b) return { rate: 1, db: sits(table), presence: 0 };
  const L = table.live, rate = made === now ? 1 : 2 ** ((b.pitch - a.pitch) * 0.35 / 12) * (1 + (b.speed - a.speed) * 0.4);
  return { rate: round(held(rate, L.rate)), db: round(sits(table) + held((b.energy - 0.5) * table.after.level_db, L.db)), presence: round(held((b.clarity - a.clarity + (b.energy - a.energy) * 0.5) * table.after.presence_db, L.presence_db)) };
}

//: The moment a line is recorded in, by where it stands in the script ("react.bump", "clerk.bar.bye") and, for what is
//: said in answer to a choice, how hard the choice was (``tone`` 1 to 5).
export function momentOf(table, group, tone = null) {
  if (tone && table.tones[tone]) return table.tones[tone];
  const parts = group.split(".");
  const fits = (rule) => { const r = rule.split("."); return rule.includes("*") ? r.every((x, i) => x === "*" || (parts[i] ?? "").startsWith(x)) : group.startsWith(rule); };
  return table.lines.find(([rule]) => fits(rule))?.[1] || "calm";
}

//: What an ordinary line becomes where it is said: {afraid, sore, cross, far} of whoever says it. A line that has a
//: feeling of its own keeps it.
const PLAIN = new Set(["calm", "friendly", "joking", "counter"]);
export function nowOf(made, { afraid = false, sore = false, cross = false, far = false, weary = false } = {}) {
  if (!PLAIN.has(made)) return made;
  return afraid ? "scared" : sore ? "annoyed" : far ? "street" : weary ? "tired" : cross ? "annoyed" : made;
}
