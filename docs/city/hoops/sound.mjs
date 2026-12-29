// What a court sounds like: the ball on the ground, the ring, the board, the net, hands and shoes, as loud as it is
// near. Web Audio. The board, the ring and the net are short clips worked out beforehand (docs/180 section 8;
// tools/unreal/hoops_sounds.py, which gives Unreal the same ones), fetched when a court is first heard; the rest are
// made here. Nothing is recorded.

//: From what speed (m/s) a knock is a hard one, or a shot through the net a fast clean one: takes 4 to 6, not 1 to 3.
export const HARD = { board: 3, rim: 3.5, net: 4 };
//: Which take to play: one of that strength's three, never the one just played.
export function takeOf(kind, speed, was = 0, random = Math.random) {
  const first = (speed || 1) >= HARD[kind] ? 4 : 1, takes = [first, first + 1, first + 2].filter((n) => n !== was);
  return takes[Math.min(takes.length - 1, Math.floor(random() * takes.length))];
}

export function courtSounds({ base = new URL("./sounds/", import.meta.url) } = {}) {
  let C = null, noise = null, last = new Map(), clips = null; const took = {};
  const wake = () => { try { C ||= new (globalThis.AudioContext || globalThis.webkitAudioContext)(); if (C.state === "suspended") C.resume?.(); if (!noise) { noise = C.createBuffer(1, C.sampleRate, C.sampleRate); const d = noise.getChannelData(0); let s = 1; for (let i = 0; i < d.length; i += 1) { s = (s * 16807) % 2147483647; d[i] = (s / 2147483647) * 2 - 1; } } } catch { C = null; } };
  if (globalThis.addEventListener) for (const e of ["pointerdown", "keydown"]) addEventListener(e, wake, { once: true, capture: true });
  const out = (v, secs) => { const g = C.createGain(); g.gain.setValueAtTime(v, C.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, C.currentTime + secs); g.connect(C.destination); return g; };
  const tone = (f0, f1, secs, v, type = "sine") => { const o = C.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, C.currentTime); o.frequency.exponentialRampToValueAtTime(f1, C.currentTime + secs); o.connect(out(v, secs)); o.start(); o.stop(C.currentTime + secs); };
  const hiss = (f, q, secs, v, type = "bandpass") => { const s = C.createBufferSource(), b = C.createBiquadFilter(); s.buffer = noise; b.type = type; b.frequency.value = f; b.Q.value = q; s.connect(b); b.connect(out(v, secs)); s.start(0, Math.random() * 0.5); s.stop(C.currentTime + secs); };
  //: The clips, asked for once. One that does not come, or that this browser cannot read, is done without.
  const load = () => { clips = new Map(); for (const kind of Object.keys(HARD)) for (let n = 1; n <= 6; n += 1) fetch(new URL(`${kind}_${n}.ogg`, base)).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.arrayBuffer(); }).then((d) => C.decodeAudioData(d)).then((b) => clips.set(`${kind}_${n}`, b)).catch(() => {}); };
  //: A take of ``kind``, duller the softer it was struck; ``instead`` until the clips are here.
  const clip = (kind, v, speed, instead) => {
    const n = takeOf(kind, speed, took[kind]), b = clips?.get(`${kind}_${n}`); if (!b) { instead(v); return; } took[kind] = n;
    const s = C.createBufferSource(), f = C.createBiquadFilter(), g = C.createGain(); s.buffer = b; s.playbackRate.value = 0.97 + Math.random() * 0.06; f.type = "lowpass"; f.Q.value = 0.5; f.frequency.value = Math.min(18000, 3500 + (speed || 1) * 3000); g.gain.value = v; s.connect(f); f.connect(g); g.connect(C.destination); s.start();
  };
  const PLAY = {
    ground: (v) => { tone(150, 62, 0.13, v * 0.9); hiss(900, 0.8, 0.03, v * 0.35); },
    board: (v, speed) => clip("board", v, speed, (u) => { hiss(260, 1, 0.08, u * 0.9); hiss(1300, 0.8, 0.04, u * 0.6); }),
    rim: (v, speed) => clip("rim", v, speed, (u) => { hiss(850, 8, 0.25, u); hiss(1390, 9, 0.2, u); hiss(2050, 9, 0.14, u * 0.8); }),
    net: (v, speed) => clip("net", v, speed, (u) => hiss(3800, 0.6, 0.2, u * 0.3)),
    pole: (v) => tone(250, 210, 0.3, v * 0.4, "triangle"), fence: (v) => hiss(2400, 1.5, 0.3, v * 0.35), catch: (v) => hiss(1300, 0.9, 0.05, v * 0.5), steal: (v) => hiss(1500, 0.8, 0.06, v * 0.7), block: (v) => { hiss(1000, 0.8, 0.07, v * 0.9); tone(180, 90, 0.1, v * 0.5); }, body: (v) => tone(120, 70, 0.1, v * 0.3),
  };
  return { wake, play(kind, speed, far) { if (!C || C.state !== "running" || !PLAY[kind] || far > 60) return; if (!clips) load(); const t = C.currentTime; if (t - (last.get(kind) ?? -1) < 0.045) return; last.set(kind, t); const v = Math.min(1, 0.25 + (speed || 1) / 9) * Math.min(1, 1 / (1 + (far / 7) ** 2)) * 0.6; if (v > 0.004) PLAY[kind](v, speed); } };
}
