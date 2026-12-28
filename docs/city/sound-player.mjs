// The page's ears: plays what soundscape.mjs lists, at the loudness sound-levels.mjs gives it
// (docs/164-sound.md). Recordings only (docs/city/sounds/, CC0); nothing is synthesised.
//
// * Nothing is made until the first key or click (a page may not sound before one), and then at a
//   quiet moment: making the audio context once held a frame 150 ms (police.mjs, 2026-12-01).
// * A steady sound comes in over FADE_IN_S and goes out over FADE_OUT_S, and glides between.
// * The files are fetched when first wanted and kept decoded up to KEEP_BYTES, the least lately
//   heard let go first: the page's own memory governor counts them like anything else.
// * Volumes are in the browser's own storage: {volume, street, people, you}, each 0 to 10.
import { CUT_S, FADE_IN_S, FADE_OUT_S, GLIDE_S, NOTCHES, choose } from "./sound-levels.mjs";
import { Soundscape } from "./soundscape.mjs";

const RATE = 32000, KEEP_BYTES = 36e6, STORE = "kerbside.sound", EVERY_S = 0.1, LATE_S = 1.2;
//: The sound is made ready in an idle moment after the first key or click, and at the latest after so long: a page that
//: draws a whole city may have no idle moment at all.
const SOON_MS = 1000;
export const VOLUMES = Object.freeze({ volume: 7, street: 10, people: 10, you: 10 });

export function readVolumes(storage = globalThis.localStorage) {
  const out = { ...VOLUMES };
  try { const was = JSON.parse(storage?.getItem(STORE) || "{}"); for (const k of Object.keys(out)) if (Number.isFinite(was[k])) out[k] = Math.max(0, Math.min(NOTCHES, Math.round(was[k]))); } catch { /* as they come */ }
  return out;
}

export function createSound({ base = new URL("./", import.meta.url), storage = globalThis.localStorage, AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext } = {}) {
  const scape = new Soundscape(), volumes = readVolumes(storage);
  const buffers = new Map(), voices = new Map(), stat = { played: 0, steady: 0, late: 0, failed: 0, bytes: 0, frame_ms: 0 };
  let ac = null, out = null, list = null, listing = null, last = 0, n = 0, silent = false;

  function ready() {
    if (ac || !AudioCtx || silent) return Boolean(ac);
    try {
      ac = new AudioCtx({ sampleRate: RATE, latencyHint: "interactive" });
      // (Many at once never clip: a gentle ceiling over them all.)
      const top = ac.createDynamicsCompressor();
      top.threshold.value = -9; top.knee.value = 9; top.ratio.value = 8; top.attack.value = 0.004; top.release.value = 0.2;
      out = ac.createGain(); out.connect(top); top.connect(ac.destination);
    } catch { silent = true; return false; }
    listing ||= fetch(new URL("sounds.json", base)).then((r) => (r.ok ? r.json() : null)).then((d) => { list = d?.sounds || {}; }).catch(() => { list = {}; });
    return true;
  }
  if (globalThis.addEventListener && AudioCtx) {
    const early = () => { for (const e of ["keydown", "pointerdown"]) globalThis.removeEventListener(e, early, true); globalThis.requestIdleCallback ? globalThis.requestIdleCallback(ready, { timeout: SOON_MS }) : setTimeout(ready, 200); };
    for (const e of ["keydown", "pointerdown"]) globalThis.addEventListener(e, early, true);
    globalThis.document?.addEventListener?.("visibilitychange", () => { if (!ac) return; (document.hidden ? ac.suspend() : ac.resume()).catch?.(() => {}); });
  }
  //: One of a sound's recordings: always the same one for a steady sound's key, any for a once.
  function clipOf(s) {
    const clips = list?.[s.sound]?.clips;
    if (!clips?.length) return null;
    let h = 0;
    if (s.pick === undefined) for (const c of s.key) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return clips[s.pick === undefined ? h % clips.length : Math.min(clips.length - 1, Math.floor(s.pick * clips.length))].file;
  }
  function bufferOf(url) {
    let b = buffers.get(url);
    if (b) { b.at = ac.currentTime; return b; }
    b = { buffer: null, at: ac.currentTime, bytes: 0 };
    buffers.set(url, b);
    b.ready = fetch(new URL(url, base)).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.arrayBuffer(); }).then((d) => ac.decodeAudioData(d))
      .then((d) => { b.buffer = d; b.bytes = d.length * d.numberOfChannels * 4; stat.bytes += b.bytes; trim(); return b; })
      .catch(() => { stat.failed += 1; b.bad = true; return b; });
    return b;
  }
  function trim() {
    if (stat.bytes <= KEEP_BYTES) return;
    const used = new Set([...voices.values()].map((v) => v.url));
    for (const [url, b] of [...buffers].filter(([u, b]) => b.buffer && !used.has(u)).sort((a, b) => a[1].at - b[1].at)) {
      buffers.delete(url); stat.bytes -= b.bytes;
      if (stat.bytes <= KEEP_BYTES * 0.8) break;
    }
  }
  function start(s, m, url, loop, { offset = 0, length = undefined } = {}) {
    const b = bufferOf(url), asked = ac.currentTime;
    const v = { key: s.key, url, loop, s, node: null, gain: ac.createGain(), pan: ac.createStereoPanner?.() || null, low: null, going: false, until: Infinity, m };
    voices.set(s.key, v);
    v.gain.gain.value = 0;
    if (m.hz < 15000) { v.low = ac.createBiquadFilter(); v.low.type = "lowpass"; v.low.frequency.value = m.hz; }
    // (How clear a voice is: the part of it that carries, up or down a little.)
    if (s.presence) { v.shelf = ac.createBiquadFilter(); v.shelf.type = "highshelf"; v.shelf.frequency.value = 2400; v.shelf.gain.value = s.presence; }
    const chain = [v.gain, v.shelf, v.low, v.pan, out].filter(Boolean);
    for (let i = 0; i + 1 < chain.length; i += 1) chain[i].connect(chain[i + 1]);
    if (v.pan) v.pan.pan.value = m.pan;
    const go = () => {
      if (!b.buffer || v.going || voices.get(s.key) !== v) return b.buffer ? null : voices.delete(s.key);
      // (A short sound whose file came too late says nothing: a door heard two seconds after it shut.)
      if (!loop && ac.currentTime - asked > LATE_S && !v.speech) { stat.late += 1; voices.delete(s.key); return null; }
      // (Nor is a line said once its words are gone.)
      if (v.speech && v.wanted && !v.wanted()) { stat.late += 1; voices.delete(s.key); return null; }
      const node = v.node = ac.createBufferSource(), now = ac.currentTime;
      node.buffer = b.buffer; node.loop = loop; node.playbackRate.value = s.rate || 1;
      node.connect(v.gain);
      v.gain.gain.setValueAtTime(0, now);
      v.gain.gain.linearRampToValueAtTime(v.m.gain, now + (loop ? FADE_IN_S : 0.006));
      node.start(now, loop ? (b.buffer.duration * ((s.key.length * 0.37) % 1)) : offset, loop ? undefined : length);
      v.began = now; stat.played += 1;
      if (!loop) { v.until = now + (length ?? b.buffer.duration - offset) / (s.rate || 1); node.onended = () => drop(v); v.onstart?.(now); }
      return null;
    };
    v.s = s;
    if (b.buffer) go(); else if (!b.bad) b.ready.then(go); else voices.delete(s.key);
    return v;
  }
  function drop(v) {
    if (voices.get(v.key) === v) voices.delete(v.key);
    try { v.node?.stop(); } catch { /* it had stopped */ }
    for (const x of [v.node, v.gain, v.shelf, v.low, v.pan]) try { x?.disconnect(); } catch { /* it was not joined */ }
  }
  function glide(v, m) {
    const now = ac.currentTime;
    v.m = m;
    if (v.node && now > (v.began || 0) + (v.loop ? FADE_IN_S : 0.05)) v.gain.gain.setTargetAtTime(m.gain, now, GLIDE_S);
    v.pan?.pan.setTargetAtTime(m.pan, now, GLIDE_S);
    if (v.low) v.low.frequency.setTargetAtTime(m.hz, now, 0.2);
    if (v.node && v.loop && v.s.rate) v.node.playbackRate.setTargetAtTime(v.s.rate, now, 0.25);
  }
  //: (Speech is cut within CUT_S: what comes next does not wait for it.)
  function fade(v, secs = v.speech ? CUT_S : FADE_OUT_S) {
    if (v.going) return;
    v.going = true; voices.delete(v.key);
    if (!v.node) { drop(v); return; }
    const now = ac.currentTime;
    v.gain.gain.cancelScheduledValues(now); v.gain.gain.setTargetAtTime(0, now, secs / 3.5);
    setTimeout(() => drop(v), secs * 1000 + (v.speech ? 10 : 80));
  }
  const once = new Map();       // the ones played through that are still going: key -> their source, moved with what they follow

  return {
    volumes, stat, scape,
    get on() { return Boolean(ac) && volumes.volume > 0; },
    get level() { return ac?.state || "none"; },
    set(k, v) { if (!(k in volumes)) return; volumes[k] = Math.max(0, Math.min(NOTCHES, Math.round(v))); try { storage?.setItem(STORE, JSON.stringify(volumes)); } catch { /* not kept */ } },
    hear: (kind, at, o) => (ac && volumes.volume > 0 ? scape.hear(kind, at, o) : false),
    //: Fetched before it is wanted (what somebody may cry out: talk-bar.mjs).
    warm(url) { if (ac && volumes.volume > 0) { const b = bufferOf(url); b.at = ac.currentTime; } },
    //: Someone speaking: a stretch of a recorded pack (docs/163), at them, followed as they move.
    //: ``onstart(t)`` as it begins; returns {time()} -- seconds into it, null once done.
    say({ key, url, offset, length, at, db = 66, rate = 1, presence = 0, onstart = null, wanted = null, onfail = null }) {
      if (!ac || volumes.volume <= 0) return null;
      const s = { key: `say:${key}`, group: "voice", mix: "people", db, x: at.x, z: at.z, rate, presence };
      const m = choose([s], { you: this.you || { x: at.x, z: at.z, yaw: 0 }, volume: volumes.volume, mixes: volumes }).get(s.key);
      if (!m) return null;
      const old = voices.get(s.key); if (old) fade(old);
      const v = start(s, m, url, false, { offset, length });
      if (onfail) bufferOf(url).ready.then((b) => { if (b.bad && (!wanted || wanted())) onfail(); });          // (its file cannot be had: talk-bar.mjs shows the words)
      v.speech = true; v.onstart = onstart; v.wanted = wanted; once.set(s.key, s);
      return { move: (x, z) => { s.x = x; s.z = z; }, stop: () => fade(v), time: () => (v.began === undefined ? 0 : voices.get(s.key) === v ? ac.currentTime - v.began : null) };
    },
    //: Every frame; the work is done ten times a second. ``state``: a function giving soundscape's state.
    frame(state) {
      if (!ac || !list || document.hidden) return;
      const t = performance.now() / 1000;
      if (t - last < EVERY_S) return;
      last = t; n += 1;
      const t0 = performance.now();
      if (ac.state === "suspended") ac.resume().catch(() => {});
      if (volumes.volume <= 0) { for (const v of [...voices.values()]) fade(v); once.clear(); scape.queue.length = 0; return; }
      const s = state(), heard = scape.step({ ...s, t }), you = this.you = s.you;
      for (const [k, src] of once) {
        if (!voices.has(k)) { once.delete(k); continue; }
        if (src.follow) { const v = s.vehicles?.find((q) => q.id === src.follow); if (v) { src.x = v.x; src.z = v.z; } }
      }
      for (const src of heard.once) once.set(src.key, src);
      const all = [...heard.steady, ...once.values()];
      const chosen = choose(all, { you, volume: volumes.volume, mixes: volumes, playing: voices });
      for (const src of all) {
        const m = chosen.get(src.key), v = voices.get(src.key), loop = !once.has(src.key);
        if (v) { if (m) { v.s = src; glide(v, m); } else fade(v); continue; }
        if (!m) { once.delete(src.key); continue; }
        const file = clipOf(src);
        if (file) start(src, m, `sounds/${file}`, loop);
      }
      const live = new Set(all.map((q) => q.key));
      for (const v of [...voices.values()]) if (!live.has(v.key)) fade(v);
      stat.steady = heard.steady.length; stat.frame_ms += (performance.now() - t0 - stat.frame_ms) * 0.05;
    },
    playing: () => [...voices.values()].map((v) => ({ key: v.key, url: v.url, notches: +v.m.notches.toFixed(1), pan: +v.m.pan.toFixed(2) })),
  };
}
