// The shot bar, the score and the keys, as plain page elements over the picture (docs/180 sections 5, 6).

import { TIPS } from "./game.mjs";

const CSS = `
.hoops-hud{position:absolute;inset:0;pointer-events:none;font:600 13px/1.3 system-ui,sans-serif;color:#fff;z-index:30}
.hoops-bar{position:absolute;left:50%;top:50%;width:16px;height:190px;margin:-120px 0 0 112px;border-radius:9px;background:#111c;box-shadow:0 0 0 2px #0009,0 2px 10px #0007;overflow:hidden;opacity:0;transition:opacity .12s}
.hoops-bar.on{opacity:1}
.hoops-bar i{position:absolute;left:0;right:0;bottom:0;height:100%}
.hoops-bar b{position:absolute;left:-1px;right:-1px;height:4px;margin-bottom:-2px;background:#fff;box-shadow:0 0 5px #000}
.hoops-bar u{position:absolute;left:0;right:0;top:0;background:#0b0e1466}
.hoops-say{position:absolute;left:50%;top:50%;margin:-150px 0 0 140px;padding:3px 9px;border-radius:8px;background:#0b0e14c0;opacity:0;transition:opacity .25s;white-space:nowrap}
.hoops-say.on{opacity:1}
.hoops-score{position:absolute;left:50%;top:14px;transform:translateX(-50%);padding:6px 16px;border-radius:10px;background:#0b0e14b0;font-size:16px;letter-spacing:.02em;font-variant-numeric:tabular-nums}
.hoops-tip{position:absolute;left:50%;bottom:140px;transform:translateX(-50%);padding:7px 16px;border-radius:10px;background:#0b0e14c8;font-size:18px;white-space:nowrap}
.hoops-tip kbd{display:inline-block;padding:2px 11px;margin-right:9px;border-radius:6px;background:#f6c83a;color:#14161c;font:700 18px system-ui}
.hoops-keys{position:absolute;left:50%;bottom:96px;transform:translateX(-50%);padding:6px 12px;border-radius:9px;background:#0b0e14a0;font-weight:500;font-size:12px;white-space:nowrap}
.hoops-keys kbd{display:inline-block;min-width:15px;text-align:center;padding:1px 5px;margin:0 4px 0 11px;border-radius:4px;background:#fff2;font:600 11px system-ui}
.hoops-keys kbd:first-child{margin-left:0}`;
const KEYS = { ball: [["Q", "shoot"], ["E", "pass"], ["X", "change hands"], ["F", "pump fake"], ["Shift", "sprint"], ["Esc", "leave"]], none: [["Space", "jump, block, rebound"], ["X", "steal"], ["E", "ask for the ball"], ["Shift", "sprint"], ["Esc", "leave"]] };
const hex = (a, b, t) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(",")})`, RED = [226, 58, 46], YEL = [246, 200, 58], GRN = [62, 201, 92];

export function hoopsHud(parent) {
  if (!document.getElementById("hoops-css")) { const s = document.createElement("style"); s.id = "hoops-css"; s.textContent = CSS; document.head.append(s); }
  const el = document.createElement("div"); el.className = "hoops-hud"; el.innerHTML = `<div class="hoops-bar"><i></i><u></u><b></b></div><div class="hoops-say"></div><div class="hoops-score"></div><div class="hoops-keys"></div><div class="hoops-tip"></div>`; parent.append(el);
  const [bar, say, score, keys, tip] = el.children, [fill, cover, tick] = bar.children; let was = "", had = "", hold = 0, told = -1;
  const paint = (B) => { const p = (v) => `${(v * 100).toFixed(1)}%`, m = B.mid, g = B.green, y = B.yellow; fill.style.background = `linear-gradient(to top, ${hex(RED, RED, 0)} 0, ${hex(RED, RED, 0)} ${p(m - g - y)}, ${hex(YEL, YEL, 0)} ${p(m - g - y * 0.45)}, ${hex(GRN, GRN, 0)} ${p(m - g)}, ${hex(GRN, GRN, 0)} ${p(m + g)}, ${hex(YEL, YEL, 0)} ${p(Math.min(0.985, m + g + y * 0.45))}, ${hex(RED, RED, 0)} 100%)`; };
  return {
    el,
    update(g, dt) {
      const M = g.meter, me = g.me; hold = M?.bar ? 0.7 : Math.max(0, hold - dt); bar.classList.toggle("on", Boolean(M) || hold > 0);
      if (M?.bar) { const id = `${M.bar.mid}|${M.bar.green}`; if (id !== was) { was = id; paint(M.bar); } const a = Math.min(1, M.at); tick.style.bottom = `${a * 100}%`; cover.style.height = `${(1 - a) * 100}%`; } else if (M) { tick.style.bottom = "0"; cover.style.height = "100%"; }
      const N = g.note; if (N && g.t - N.t < 1.3) { const c = N.contest > 0.35 ? ", contested" : ""; say.textContent = N.zone === "green" ? `Perfect${c}` : `${N.early ? "Early" : "Late"}${N.zone === "yellow" ? ", close" : ""}${c}`; say.style.color = N.zone === "green" ? "#7fe39a" : N.zone === "yellow" ? "#f7d774" : "#f2938a"; say.classList.add("on"); } else say.classList.remove("on");
      const s = me ? (g.alone ? `${g.score[me.team]}` : `You ${g.score[me.team]}  –  ${g.score[1 - me.team]} Them`) + (g.over ? (g.score[me.team] > g.score[1 - me.team] ? "  ·  You win" : "  ·  They win") : "") : `${g.score[0]} – ${g.score[1]}`; if (score.textContent !== s) score.textContent = s;
      const k = me?.has(g) ? "ball" : "none"; if (k !== had) { had = k; keys.innerHTML = `<kbd>WASD</kbd>move` + KEYS[k].map(([a, b]) => `<kbd>${a}</kbd>${b}`).join(""); } keys.style.display = me ? "" : "none";
      const T = g.tip(); if (T !== told) { told = T; tip.style.display = TIPS[T] ? "" : "none"; if (TIPS[T]) tip.innerHTML = `${TIPS[T][0] ? `<kbd>${TIPS[T][0]}</kbd>` : ""}${T === 6 && !g.court.lined ? `take it back ${Math.ceil(g.court.arc)} m from the basket, then shoot` : TIPS[T][1]}`; }
    },
    remove() { el.remove(); },
  };
}
