// What a court sounds like: the ball on the ground, the ring, the board, the net, hands and shoes. Made here
// (nothing recorded, nothing to fetch), as loud as it is near. Web Audio.

export function courtSounds() {
  let C = null, noise = null, last = new Map();
  const wake = () => { try { C ||= new (globalThis.AudioContext || globalThis.webkitAudioContext)(); if (C.state === "suspended") C.resume?.(); if (!noise) { noise = C.createBuffer(1, C.sampleRate, C.sampleRate); const d = noise.getChannelData(0); let s = 1; for (let i = 0; i < d.length; i += 1) { s = (s * 16807) % 2147483647; d[i] = (s / 2147483647) * 2 - 1; } } } catch { C = null; } };
  if (globalThis.addEventListener) for (const e of ["pointerdown", "keydown"]) addEventListener(e, wake, { once: true, capture: true });
  const out = (v, secs) => { const g = C.createGain(); g.gain.setValueAtTime(v, C.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, C.currentTime + secs); g.connect(C.destination); return g; };
  const tone = (f0, f1, secs, v, type = "sine") => { const o = C.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, C.currentTime); o.frequency.exponentialRampToValueAtTime(f1, C.currentTime + secs); o.connect(out(v, secs)); o.start(); o.stop(C.currentTime + secs); };
  const hiss = (f, q, secs, v, type = "bandpass") => { const s = C.createBufferSource(), b = C.createBiquadFilter(); s.buffer = noise; b.type = type; b.frequency.value = f; b.Q.value = q; s.connect(b); b.connect(out(v, secs)); s.start(0, Math.random() * 0.5); s.stop(C.currentTime + secs); };
  const PLAY = {
    ground: (v) => { tone(150, 62, 0.13, v * 0.9); hiss(900, 0.8, 0.03, v * 0.35); }, board: (v) => { tone(210, 120, 0.16, v * 0.8, "triangle"); hiss(420, 1.2, 0.08, v * 0.5); },
    rim: (v) => { tone(392, 380, 0.42, v * 0.3, "triangle"); tone(913, 900, 0.3, v * 0.18); tone(1480, 1460, 0.2, v * 0.1); hiss(1800, 1, 0.03, v * 0.3); }, net: (v) => hiss(3300, 0.7, 0.26, v * 0.55),
    pole: (v) => tone(250, 210, 0.3, v * 0.4, "triangle"), fence: (v) => hiss(2400, 1.5, 0.3, v * 0.35), catch: (v) => hiss(1300, 0.9, 0.05, v * 0.5), steal: (v) => hiss(1500, 0.8, 0.06, v * 0.7), block: (v) => { hiss(1000, 0.8, 0.07, v * 0.9); tone(180, 90, 0.1, v * 0.5); }, body: (v) => tone(120, 70, 0.1, v * 0.3),
  };
  return { wake, play(kind, speed, far) { if (!C || C.state !== "running" || !PLAY[kind] || far > 60) return; const t = C.currentTime; if (t - (last.get(kind) ?? -1) < 0.045) return; last.set(kind, t); const v = Math.min(1, 0.25 + (speed || 1) / 9) * Math.min(1, 1 / (1 + (far / 7) ** 2)) * 0.6; if (v > 0.004) PLAY[kind](v); } };
}
