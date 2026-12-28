// The home screen: what the app opens on. Most visits are for the world, not to contribute, so
// this is a game's front end -- your avatar in the middle on its platform, friends' slots either
// side with a + to invite them into your world, and the big way in: Explore world. Beside it,
// Multiplayer, Customize avatar and Set spawn point. Everything else the app does (capturing
// photographs, the map's survey layers, coverage, the region's numbers) is behind Contributor
// tools, off unless you turn it on.
//
// The page hands over what it knows (``ctx``): three.js and its glTF loader, the walker's model,
// the account, multiplayer, the avatar's look and the spawn point, and what to do to enter the
// world. This module keeps the screen.
//
// Behind it is a still of the world (one of HOME_SHOTS, the next each time the app opens), never
// the world itself loading: Enter world goes straight in when the world is ready, or to a loading
// screen that goes in by itself once it is. Entered with less than INTRO.below of the world
// loaded, the intro film (docs/intro/, 20 s, silent; docs/187) plays first; when it ends (or is skipped) you
// go straight in if the world is ready by then, else to that same loading screen.
//
// The avatar is made in Customize avatar: a MakeHuman figure from docs/avatar-builder.mjs (body,
// height and build, face shape, skin, eyes, hair and its colour, facial hair, outfit, shoes, hat),
// which the page hands over as ctx.avatars; or the original Soldier. It is kept with the look.

export const LOOK_KEY = "kerbside:avatar-look";
export const LOOKS = {
  outfit: [["Standard", "#ffffff"], ["Desert", "#e7c58f"], ["Arctic", "#dfe8f0"], ["Forest", "#8fb07a"],
           ["Crimson", "#e07a72"], ["Navy", "#7f98c8"], ["Night", "#6b6f78"], ["Gold", "#f2cf63"]],
  team: [["Blaze", "#ff7a1a"], ["Volt", "#ffd21a"], ["Toxic", "#5dff6a"], ["Ice", "#3fd5ff"],
         ["Plasma", "#b46bff"], ["Rose", "#ff4f9a"], ["Steel", "#c9d3dc"]],
};
export const DEFAULT_LOOK = { outfit: "#ffffff", team: "#ff7a1a" };
//: The stills behind the home screen (docs/home-shots/, captured from the world itself), shown in
//: turn: each opening of the app shows the next.
export const HOME_SHOTS = [
  ["marina", "The Marina, San Francisco"], ["financial-district", "The Financial District, San Francisco"],
  ["north-beach", "North Beach, San Francisco"], ["mission-dolores", "Mission Dolores, San Francisco"],
  ["castro", "The Castro, San Francisco"], ["sunset", "The Sunset, San Francisco"],
  ["oakland", "Downtown Oakland"], ["berkeley", "Downtown Berkeley"],
  ["palo-alto", "Downtown Palo Alto"], ["san-jose", "Downtown San José"],
];
const SHOT_KEY = "kerbside:home-shot";
//: This opening's still: the one after the last shown (kept on this device), the first if none.
export function nextShot(storage = globalThis.localStorage) {
  let last = -1;
  try { last = Number.parseInt(storage.getItem(SHOT_KEY) ?? "-1", 10); } catch { /* private mode */ }
  const index = Number.isFinite(last) ? (last + 1 + HOME_SHOTS.length) % HOME_SHOTS.length : 0;
  try { storage.setItem(SHOT_KEY, String(index)); } catch { /* private mode */ }
  return index;
}
let shotThisOpening = null;

//: The intro film, smallest first: the browser takes the first it can play. No sound in either.
export const INTRO = {
  below: 0.8,           // of the world's load: any further along and the loading screen is quicker
  startWithin: 3000,    // ms to begin, and ms it may stand still, before it is given up on
  files: [["intro/kerbside-intro.av1.mp4", 'video/mp4; codecs="av01.0.09M.10"'],
          ["intro/kerbside-intro.mp4", 'video/mp4; codecs="avc1.640029"']],
};
//: Whether Enter world plays the film: not once most of the world is there, nor for someone who
//: has asked their device for less motion (the film turns right over once).
export const introWanted = (fraction, lessMotion = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false) =>
  !lessMotion && !(fraction >= INTRO.below);

export function loadLook(storage = globalThis.localStorage) {
  try {
    const look = JSON.parse(storage.getItem(LOOK_KEY) || "null");
    const ok = (v, list) => list.some(([, hex]) => hex === v);
    if (look && ok(look.outfit, LOOKS.outfit) && ok(look.team, LOOKS.team)) {
      const obj = (v) => (v && typeof v === "object" ? v : null);
      return { outfit: look.outfit, team: look.team, avatar: obj(look.avatar), lastCreator: obj(look.lastCreator) };
    }
  } catch { /* private mode, or nothing kept */ }
  return { ...DEFAULT_LOOK };
}
export function saveLook(look, storage = globalThis.localStorage) {
  try { storage.setItem(LOOK_KEY, JSON.stringify(look)); return true; } catch { return false; }
}

const FONT = "https://fonts.googleapis.com/css2?family=Rajdhani:wght@600;700&display=swap";
const CSS = `
#home{position:fixed;inset:0;z-index:80;display:grid;grid-template-rows:auto 1fr auto;color:#eef3f8;
  font-family:Rajdhani,"Avenir Next Condensed","Arial Narrow",system-ui,sans-serif;letter-spacing:.02em;
  background:radial-gradient(120% 90% at 50% 62%,rgba(255,122,26,.14) 0%,rgba(10,14,22,.30) 45%,rgba(5,7,12,.80) 100%),
             linear-gradient(180deg,rgba(6,9,15,.70),rgba(6,9,15,.10) 35%,rgba(6,9,15,.10) 60%,rgba(6,9,15,.85)),
             var(--shot,none) center/cover no-repeat,#070a10;user-select:none}
#home .shotname{position:absolute;left:28px;bottom:6px;font-size:11px;letter-spacing:.24em;text-transform:uppercase;color:rgba(220,230,240,.55);pointer-events:none}
#home .loadscreen{position:absolute;inset:0;z-index:5;display:grid;place-items:center;align-content:center;gap:18px;padding:24px;
  background:linear-gradient(180deg,rgba(5,7,12,.55),rgba(5,7,12,.82)),var(--shot,none) center/cover no-repeat,#070a10}
#home .loadscreen h2{margin:0;font-size:clamp(34px,6vw,64px);font-weight:700;font-style:italic;letter-spacing:.14em;text-transform:uppercase;
  background:linear-gradient(180deg,#fff 0%,#ffd7a8 55%,#ff7a1a 100%);-webkit-background-clip:text;background-clip:text;color:transparent;
  filter:drop-shadow(0 3px 0 rgba(0,0,0,.6));text-align:center}
#home .loadscreen .where{font-size:15px;letter-spacing:.3em;text-transform:uppercase;color:#c9d6e2;text-align:center}
#home .loadscreen .bar{width:min(560px,82vw);height:12px;background:rgba(255,255,255,.12);border:1px solid rgba(255,255,255,.22);overflow:hidden;
  clip-path:polygon(6px 0,100% 0,100% calc(100% - 6px),calc(100% - 6px) 100%,0 100%,0 6px)}
#home .loadscreen .bar i{display:block;height:100%;width:100%;transform-origin:left;transform:scaleX(0);background:linear-gradient(90deg,#ffb13b,#ff7a1a);box-shadow:0 0 16px #ff7a1a}
#home .loadscreen .pct{font-size:44px;font-weight:700;letter-spacing:.06em;text-align:center;font-variant-numeric:tabular-nums;color:#fff;text-shadow:0 0 18px rgba(255,122,26,.6)}
#home .loadscreen .line{min-height:1.3em;font-size:14px;letter-spacing:.16em;text-transform:uppercase;color:#9fb0c2;text-align:center}
#home .loadscreen button{justify-self:center}
#home .intro{position:absolute;inset:0;z-index:6;background:#000;transition:opacity .35s}
#home .intro.over{opacity:0;pointer-events:none}
#home .intro video{display:block;width:100%;height:100%;object-fit:contain;background:#000}
#home .intro button.hb{position:absolute;right:max(20px,env(safe-area-inset-right));bottom:max(20px,env(safe-area-inset-bottom));opacity:.6}
#home .intro button.hb:hover,#home .intro button.hb:focus-visible{opacity:1}
#home::before{content:"";position:absolute;inset:0;pointer-events:none;opacity:.22;
  background:repeating-linear-gradient(0deg,rgba(255,255,255,.05) 0 1px,transparent 1px 4px),
             linear-gradient(90deg,rgba(255,255,255,.06) 1px,transparent 1px) 0 0/80px 80px,
             linear-gradient(0deg,rgba(255,255,255,.06) 1px,transparent 1px) 0 0/80px 80px}
#home .top{display:flex;align-items:center;gap:16px;padding:18px 28px;position:relative}
#home .logo{font-size:34px;font-weight:700;font-style:italic;letter-spacing:.12em;text-transform:uppercase;
  background:linear-gradient(180deg,#fff 0%,#ffd7a8 55%,#ff7a1a 100%);-webkit-background-clip:text;background-clip:text;color:transparent;
  filter:drop-shadow(0 2px 0 rgba(0,0,0,.6))}
#home .logo small{display:block;font-size:12px;letter-spacing:.42em;color:#9fb0c2;-webkit-text-fill-color:#9fb0c2;font-style:normal}
#home .grow{flex:1}
#home .player{display:flex;align-items:center;gap:12px;padding:8px 16px 8px 8px;background:linear-gradient(90deg,rgba(20,28,40,.9),rgba(20,28,40,.55));
  border:1px solid rgba(255,255,255,.14);clip-path:polygon(14px 0,100% 0,100% calc(100% - 14px),calc(100% - 14px) 100%,0 100%,0 14px)}
#home .player .chip{width:42px;height:42px;display:grid;place-items:center;font-weight:700;font-size:20px;color:#10151d;
  background:var(--team);clip-path:polygon(50% 0,100% 25%,100% 75%,50% 100%,0 75%,0 25%)}
#home .player b{display:block;font-size:19px;line-height:1}
#home .player span{font-size:12px;letter-spacing:.18em;text-transform:uppercase;color:#9fb0c2}
#home .player .ver{color:#5dff6a}
#home .stage{position:relative;display:grid;grid-template-columns:1fr minmax(260px,420px) 1fr;align-items:center;min-height:0;padding:0 28px}
#home .avatar{position:relative;height:100%;min-height:300px}
#home .avatar canvas{position:absolute;inset:0;width:100%;height:100%;cursor:grab}
#home .avatar.close canvas{-webkit-mask-image:radial-gradient(ellipse 58% 52% at 50% 46%,#000 62%,transparent 100%);mask-image:radial-gradient(ellipse 58% 52% at 50% 46%,#000 62%,transparent 100%)}
#home .avatar .tag{position:absolute;left:50%;bottom:6%;transform:translateX(-50%);padding:4px 18px;font-size:18px;font-weight:700;
  text-transform:uppercase;letter-spacing:.14em;background:rgba(8,12,18,.75);border-bottom:3px solid var(--team);white-space:nowrap}
#home .party{display:flex;flex-direction:column;gap:18px;align-items:center}
#home .slot{width:min(150px,22vw);aspect-ratio:3/4;display:grid;place-items:center;align-content:center;gap:6px;cursor:pointer;position:relative;
  background:linear-gradient(160deg,rgba(255,255,255,.08),rgba(255,255,255,.02));border:2px dashed rgba(255,255,255,.28);color:#c9d6e2;
  clip-path:polygon(18px 0,100% 0,100% calc(100% - 18px),calc(100% - 18px) 100%,0 100%,0 18px);transition:transform .15s,background .15s,border-color .15s}
#home .slot:hover,#home .slot:focus-visible{transform:translateY(-3px) scale(1.03);border-color:var(--team);background:linear-gradient(160deg,rgba(255,122,26,.22),rgba(255,255,255,.03));outline:none}
#home .slot .plus{font-size:54px;line-height:1;font-weight:700;color:var(--team);text-shadow:0 0 18px var(--team)}
#home .slot small{font-size:13px;letter-spacing:.2em;text-transform:uppercase}
#home .slot.taken{border-style:solid;border-color:rgba(255,255,255,.45);cursor:default}
#home .slot.taken .plus{font-size:30px;width:56px;height:56px;display:grid;place-items:center;color:#10151d;text-shadow:none;
  clip-path:polygon(50% 0,100% 25%,100% 75%,50% 100%,0 75%,0 25%)}
#home .bottom{display:flex;align-items:flex-end;gap:18px;padding:18px 28px 26px;position:relative;flex-wrap:wrap}
#home .menu{display:flex;flex-direction:column;gap:10px;align-items:stretch;min-width:min(360px,100%)}
#home .menu .row{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
#home button.hb{position:relative;border:0;cursor:pointer;color:#eef3f8;font:700 17px/1 inherit;letter-spacing:.14em;text-transform:uppercase;
  padding:14px 16px;background:linear-gradient(180deg,#2a3646,#16202c);box-shadow:inset 0 1px 0 rgba(255,255,255,.18),inset 0 -3px 0 rgba(0,0,0,.35);
  clip-path:polygon(12px 0,100% 0,100% calc(100% - 12px),calc(100% - 12px) 100%,0 100%,0 12px);transition:transform .12s,filter .12s}
#home button.hb::after{content:"";position:absolute;left:0;right:0;bottom:0;height:3px;background:var(--team);opacity:.85}
#home button.hb:hover,#home button.hb:focus-visible{filter:brightness(1.25);transform:translateY(-2px);outline:none}
#home button.hb:active{transform:translateY(1px)}
#home button.hb[aria-pressed=true]{background:linear-gradient(180deg,#3a4b60,#1e2a38)}
@keyframes hglow{50%{box-shadow:inset 0 2px 0 rgba(255,255,255,.7),inset 0 -5px 0 rgba(120,40,0,.45),0 0 60px rgba(255,122,26,.9)}}
#home button.go{font-size:46px;letter-spacing:.16em;padding:26px 44px;color:#1a1004;animation:hglow 2.4s ease-in-out infinite;
  background:linear-gradient(180deg,#ffe08a 0%,#ffb13b 45%,#ff7a1a 100%);
  box-shadow:inset 0 2px 0 rgba(255,255,255,.7),inset 0 -5px 0 rgba(120,40,0,.45),0 0 34px rgba(255,122,26,.55);
  clip-path:polygon(22px 0,100% 0,100% calc(100% - 22px),calc(100% - 22px) 100%,0 100%,0 22px)}
#home button.go::after{display:none}
#home button.go small{display:block;font-size:13px;letter-spacing:.3em;margin-top:4px;color:#5a2a00}
#home .side{display:flex;flex-direction:column;gap:8px;font-size:14px;color:#9fb0c2;max-width:360px}
#home .side button{align-self:flex-start}
#home .status{font-size:13px;letter-spacing:.14em;text-transform:uppercase;color:#9fb0c2}
#home .status i{display:inline-block;width:8px;height:8px;border-radius:50%;background:#5dff6a;margin-right:6px;box-shadow:0 0 8px #5dff6a}
#home.world-loading .needs-world{opacity:.45;cursor:wait;filter:grayscale(.6)}
#home .status.loading i{background:#ffd21a;box-shadow:0 0 8px #ffd21a;animation:hblink 1s infinite}
@keyframes hblink{50%{opacity:.3}}
#home .sheet{position:absolute;right:28px;bottom:110px;width:min(420px,calc(100vw - 32px));max-height:min(70vh,640px);overflow:auto;padding:18px 18px 16px;
  background:linear-gradient(180deg,rgba(18,25,36,.97),rgba(10,14,22,.97));border:1px solid rgba(255,255,255,.14);border-top:3px solid var(--team);
  clip-path:polygon(16px 0,100% 0,100% calc(100% - 16px),calc(100% - 16px) 100%,0 100%,0 16px);z-index:2}
#home .sheet h3{margin:0 0 10px;font-size:22px;letter-spacing:.14em;text-transform:uppercase;display:flex;align-items:center}
#home .sheet h3 span{flex:1}
#home .sheet p{margin:6px 0 10px;font-size:15px;color:#b8c6d3;letter-spacing:.01em;line-height:1.35}
#home .sheet p.said{color:#ffd98a;border-left:3px solid #ffd98a;padding-left:10px}
#home .sheet label{display:block;font-size:12px;letter-spacing:.2em;text-transform:uppercase;color:#9fb0c2;margin:12px 0 6px}
#home .sheet input{width:100%;box-sizing:border-box;padding:10px 12px;font:600 17px inherit;color:#fff;background:rgba(255,255,255,.06);
  border:1px solid rgba(255,255,255,.2);outline:none}
#home .sheet input:focus{border-color:var(--team)}
#home .sheet .acts{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}
#home .sheet form.login{margin-top:16px;padding-top:4px;border-top:1px solid rgba(255,255,255,.12)}
#home .sheet form.login input+input{margin-top:8px}
#home .sheet p.note{color:#e8eef5;min-height:0}
#home .sheet p.note:empty{display:none}
#home .sheet .x{border:0;background:none;color:#9fb0c2;font-size:24px;cursor:pointer}
#home .hsw{display:flex;flex-wrap:wrap;gap:8px}
#home .hsw button{width:40px;height:40px;border:2px solid rgba(255,255,255,.2);cursor:pointer;
  clip-path:polygon(8px 0,100% 0,100% calc(100% - 8px),calc(100% - 8px) 100%,0 100%,0 8px)}
#home .hsw button[aria-pressed=true]{border-color:#fff;box-shadow:inset 0 0 0 3px rgba(0,0,0,.35)}
#home .sheet.creator{width:min(460px,calc(100vw - 32px));max-height:min(78vh,760px)}
#home .htabs{display:flex;gap:4px;margin:0 0 6px;flex-wrap:wrap}
#home .htabs button{flex:1;border:0;cursor:pointer;padding:9px 6px;font:700 14px/1 inherit;letter-spacing:.14em;text-transform:uppercase;
  color:#9fb0c2;background:rgba(255,255,255,.05);border-bottom:3px solid transparent}
#home .htabs button[aria-pressed=true]{color:#fff;background:rgba(255,255,255,.1);border-bottom-color:var(--team)}
#home .hchips{display:flex;flex-wrap:wrap;gap:6px}
#home .hchips button{border:1px solid rgba(255,255,255,.2);cursor:pointer;padding:8px 11px;font:600 14px/1 inherit;letter-spacing:.06em;
  color:#dce6ef;background:rgba(255,255,255,.05)}
#home .hchips button[aria-pressed=true]{border-color:var(--team);color:#fff;background:rgba(255,255,255,.14);box-shadow:inset 0 -3px 0 var(--team)}
#home .hchips button.sw{width:34px;height:34px;padding:0}
#home .hrange{display:grid;grid-template-columns:110px 1fr;align-items:center;gap:10px;margin:4px 0}
#home .hrange span{font-size:14px;color:#c9d6e2;letter-spacing:.04em}
#home .hrange input{width:100%;padding:0;accent-color:var(--team);background:none;border:0}
#home .sheet small.credit{display:block;margin-top:14px;font-size:11px;color:#7f8fa0;letter-spacing:.02em;line-height:1.3}
#home .code{font-size:30px;font-weight:700;letter-spacing:.3em;color:var(--team)}
#home .tools{display:grid;gap:8px}
#home .tools button{text-align:left}
#home-return{position:fixed;left:16px;bottom:64px;z-index:30;border:0;cursor:pointer;color:#1a1004;font:700 14px/1 Rajdhani,system-ui,sans-serif;
  letter-spacing:.16em;text-transform:uppercase;padding:10px 16px;background:linear-gradient(180deg,#ffe08a,#ff9a2a);
  clip-path:polygon(10px 0,100% 0,100% calc(100% - 10px),calc(100% - 10px) 100%,0 100%,0 10px);box-shadow:0 0 18px rgba(255,122,26,.45)}
#spawn-bar{position:fixed;left:50%;top:16px;transform:translateX(-50%);z-index:31;display:flex;gap:10px;align-items:center;padding:10px 12px 10px 18px;
  color:#eef3f8;font:600 16px Rajdhani,system-ui,sans-serif;letter-spacing:.06em;background:rgba(10,14,22,.9);border-bottom:3px solid #ff7a1a;
  clip-path:polygon(12px 0,100% 0,100% calc(100% - 12px),calc(100% - 12px) 100%,0 100%,0 12px)}
#spawn-bar button{border:0;cursor:pointer;font:700 14px Rajdhani,system-ui,sans-serif;letter-spacing:.14em;text-transform:uppercase;padding:9px 14px;
  background:#ff9a2a;color:#1a1004}
#spawn-bar button.ghost{background:#2a3646;color:#eef3f8}
@media (max-width:820px){#home .stage{grid-template-columns:1fr;grid-template-rows:auto 1fr auto}#home .party{flex-direction:row}
  #home .slot{width:min(110px,26vw)} #home .bottom{flex-direction:column;align-items:stretch} #home .menu .row{grid-template-columns:1fr}
  #home button.go{font-size:32px}}
`;

const el = (tag, attrs = {}, ...kids) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "on") for (const [ev, fn] of Object.entries(v)) node.addEventListener(ev, fn);
    else if (k === "class") node.className = v;
    else if (k === "style") node.style.cssText = v;
    else if (v !== undefined && v !== null && v !== false) node.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) node.append(c.nodeType ? c : String(c));
  return node;
};

let open = null;

//: Half the width that has to fit across the stage: the platform (1.15 m) with a margin.
const PLATFORM_HALF_M = 1.45;
//: Half the width round the face when close on it, and how far the camera stands off it.
const FACE_HALF_M = 0.2;
const FACE_VIEW_M = 1.1;
//: How far up the head bone toward its tip the face's middle is (between the eyes and the nose).
const FACE_ALONG_HEAD = 0.45;
//: How far the face can be turned and left, either way from the front: past the profile, not round.
const HEAD_TURN_MAX = 1.75;

//: The avatar on its platform: its own small renderer, the walker's model, turned by dragging.
function avatarStage(ctx, host, look) {
  const { THREE } = ctx;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  host.append(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
  camera.position.set(0, 1.25, 5.4);
  camera.lookAt(0, 0.95, 0);
  scene.add(new THREE.HemisphereLight(0xcfe3ff, 0x20140a, 1.3));
  const key = new THREE.DirectionalLight(0xffffff, 2.4);
  key.position.set(2.5, 4, 3);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xffa04a, 2.2);
  rim.position.set(-3, 2.5, -3);
  scene.add(rim);
  // The platform: a dark disc, a glowing ring in the team's colour, and light coming up.
  const platform = new THREE.Group();
  platform.add(new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.15, 0.12, 64),
    new THREE.MeshStandardMaterial({ color: 0x141b25, roughness: 0.4, metalness: 0.6 })));
  const ringMaterial = new THREE.MeshBasicMaterial({ color: look.team, transparent: true, opacity: 0.95 });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.08, 0.03, 12, 96), ringMaterial);
  ring.rotation.x = Math.PI / 2; ring.position.y = 0.065;
  platform.add(ring);
  // Light coming up off the ring, fading out as it rises: at one opacity all the way up, its
  // top stood level with the camera and drew as one straight edge, a box set on the platform.
  const fade = document.createElement("canvas");
  fade.width = 4; fade.height = 64;
  const fadeDraw = fade.getContext("2d"), fadeRamp = fadeDraw.createLinearGradient(0, 0, 0, 64);
  fadeRamp.addColorStop(0, "#000"); fadeRamp.addColorStop(0.55, "#777"); fadeRamp.addColorStop(1, "#fff");
  fadeDraw.fillStyle = fadeRamp; fadeDraw.fillRect(0, 0, 4, 64);
  const glowMaterial = new THREE.MeshBasicMaterial({ color: look.team, transparent: true, opacity: 0.26, side: THREE.DoubleSide,
    depthWrite: false, alphaMap: new THREE.CanvasTexture(fade) });
  const glow = new THREE.Mesh(new THREE.CylinderGeometry(1.08, 1.08, 1.6, 64, 1, true), glowMaterial);
  glow.position.y = 0.86;
  platform.add(glow);
  platform.position.y = -0.06;
  scene.add(platform);
  const turn = new THREE.Group();
  scene.add(turn);
  let model = null, mixer = null, soldier = null, figure = null, current = look, shown = 0;
  const tint = (outfit) => {
    if (model !== soldier) return;
    model?.traverse((node) => {
      if (!node.isMesh) return;
      node.material = node.material.clone();
      node.material.color.set(outfit);
    });
  };
  const outfitTint = (l) => (l.outfit && l.outfit.toLowerCase() !== "#ffffff" ? l.outfit : null);
  const creator = (l) => Boolean(ctx.avatars) && l.avatar?.model !== "soldier";
  const play = (object, clips) => {
    turn.clear();
    turn.add(object);
    model = object;
    mixer = new THREE.AnimationMixer(object);
    const idle = clips.find((a) => a.name === "Idle") || clips[0];
    if (idle) mixer.clipAction(idle).play();
  };
  // A skinned figure's own bounds are its unposed vertices in bone space (a box a fifth of its
  // height): measured from each skinned mesh's posed bounding box instead, as the page does.
  const bounds = (object) => {
    object.updateMatrixWorld(true);
    const box = new THREE.Box3();
    object.traverse((node) => {
      if (!node.isMesh) return;
      if (node.isSkinnedMesh) { node.computeBoundingBox(); box.union(node.boundingBox.clone().applyMatrix4(node.matrixWorld)); }
      else box.expandByObject(node);
    });
    return box;
  };
  const showSoldier = () => {
    if (soldier) { play(soldier, soldier.userData.clips); tint(current.outfit); return; }
    new ctx.GLTFLoader().load(ctx.modelUrl, (gltf) => {
      soldier = gltf.scene;
      soldier.userData.clips = gltf.animations;
      const box = bounds(soldier);
      const height = Math.max(0.1, box.max.y - box.min.y);
      soldier.scale.setScalar(1.8 / height);
      soldier.position.y = -bounds(soldier).min.y;
      soldier.rotation.y = Math.PI;
      if (!creator(current)) { play(soldier, gltf.animations); tint(current.outfit); }
    }, undefined, () => { host.dataset.failed = "1"; });
  };
  // A creator figure faces +z and stands on its feet at its own size; the platform is sized
  // for a 1.8 m figure, so every body is drawn at that scale (a shorter body stands shorter).
  const show = async (l) => {
    const mine = ++shown;
    if (!creator(l)) { showSoldier(); return; }
    try {
      const builder = await ctx.avatars();
      if (!figure) {
        figure = await builder.build(l.avatar || {}, { outfitTint: outfitTint(l) });
        figure.holder = new THREE.Group();
        figure.holder.scale.setScalar(1.8 / 1.7);
        figure.holder.add(figure.root);
      } else {
        await figure.set(l.avatar || {}, { outfitTint: outfitTint(l) });
      }
      if (mine !== shown) return;
      if (model !== figure.holder || mixer?.getRoot() !== figure.holder || figure.clips !== figure.animations) {
        figure.clips = figure.animations;
        play(figure.holder, figure.animations);
      }
    } catch (error) {
      console.warn("Avatar creator unavailable; showing the Soldier.", error);
      if (mine === shown) showSoldier();
    }
  };
  show(look);
  let yaw = -0.35, spin = 0.0025, dragging = null, framing = "body", headYaw = null;
  const view = { x: 0, y: 1.25, z: 5.4, at: 0.95, fov: 32 };
  // Where the face is: the middle of the head, read off the figure's own head bone each frame,
  // so a short body, a tall one and the Soldier are all framed on the face itself. A fixed
  // height (1.8 m times the body's height, less 15 cm) put a short figure's face low in the
  // frame and a tall one's chin out of it.
  let headBone = null, headOf = null;
  const headProbe = new THREE.Vector3(), headTop = new THREE.Vector3();
  const faceAt = () => {
    if (model && headOf !== model) {
      headOf = model; headBone = null;
      model.traverse((node) => { if (!headBone && node.isBone && /(^|[:_]|rig)head$/i.test(node.name)) headBone = node; });
    }
    if (!headBone) { const tall = 1.8 * (current.avatar?.height || 1); return { x: 0, y: tall - 0.15, z: 0 }; }
    headBone.getWorldPosition(headProbe);
    // From the bone (the top of the neck) a little way up toward the crown: the eyes and nose.
    const tip = headBone.children.find((c) => c.isBone);
    if (tip) { tip.getWorldPosition(headTop); headProbe.lerp(headTop, FACE_ALONG_HEAD); }
    else headProbe.y += 0.09;
    return { x: headProbe.x, y: headProbe.y, z: headProbe.z };
  };
  renderer.domElement.addEventListener("pointerdown", (e) => { dragging = e.clientX; renderer.domElement.setPointerCapture(e.pointerId); spin = 0; });
  renderer.domElement.addEventListener("pointermove", (e) => { if (dragging === null) return; yaw += (e.clientX - dragging) * 0.012; dragging = e.clientX; });
  renderer.domElement.addEventListener("pointerup", () => { dragging = null; spin = 0.0025; });
  const clock = new THREE.Clock();
  let raf = 0;
  const frame = () => {
    raf = requestAnimationFrame(frame);
    const w = host.clientWidth, h = host.clientHeight;
    if (w && h && (renderer.domElement.width !== Math.round(w * renderer.getPixelRatio()) || renderer.domElement.height !== Math.round(h * renderer.getPixelRatio()))) {
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
    const dt = Math.min(0.05, clock.getDelta());
    // The view eases to the whole figure or to its face (focus): close on the face while the
    // face, the features or the hair are being changed, so a small change shows.
    const head = framing === "head";
    const face = head ? faceAt() : null;
    // Close on the face the canvas's edges fade out round it: the shoulders ran into its sides and
    // its foot as a hard-edged box.
    host.classList.toggle("close", head);
    const want = head
      ? { y: face.y + 0.01, z: face.z + FACE_VIEW_M, at: face.y, fov: 26, half: FACE_HALF_M }
      : { y: 1.25, z: 5.4, at: 0.95, fov: 32, half: PLATFORM_HALF_M };
    // The field of view is vertical, and the stage's column is never wider than 420 px: in a
    // window filling a tall screen the canvas is half as wide as it is high, and at 32 degrees
    // the 2.3 m platform and the light over it were cut off square by the canvas's sides. Widen
    // the view until what has to be seen fits across as well as up.
    const aspect = Math.max(0.2, camera.aspect || 1);
    want.fov = Math.max(want.fov, THREE.MathUtils.radToDeg(2 * Math.atan(want.half / (want.z - (head ? face.z : 0)) / aspect)));
    const k = 1 - Math.exp(-dt * 6);
    view.y += (want.y - view.y) * k; view.z += (want.z - view.z) * k; view.at += (want.at - view.at) * k; view.fov += (want.fov - view.fov) * k;
    view.x += ((head ? face.x : 0) - view.x) * k;
    camera.position.set(view.x, view.y, view.z); camera.lookAt(view.x, view.at, head ? face.z : 0);
    if (Math.abs(camera.fov - view.fov) > 0.01) { camera.fov = view.fov; camera.updateProjectionMatrix(); }
    // Close on the face it is turned to face the camera once, and then stays wherever it is
    // dragged to (within a half turn either way): it used to spring back to the front as soon
    // as it was let go, so the side of the face could not be looked at.
    if (head && headYaw === null) headYaw = 0;
    if (!head) headYaw = null;
    if (head && dragging === null) {
      let d = (headYaw - yaw) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2;
      yaw += d * k;
    } else if (head) {
      headYaw = Math.max(-HEAD_TURN_MAX, Math.min(HEAD_TURN_MAX, Math.atan2(Math.sin(yaw), Math.cos(yaw))));
    } else yaw += spin;
    turn.rotation.y = yaw;
    ring.material.opacity = 0.75 + 0.2 * Math.sin(performance.now() / 400);
    mixer?.update(dt);
    renderer.render(scene, camera);
  };
  frame();
  return {
    //: "head" (close on the face) or "body" (the whole figure).
    focus(kind) { framing = kind === "head" ? "head" : "body"; },
    setLook(next) {
      current = next;
      ringMaterial.color.set(next.team); glowMaterial.color.set(next.team);
      if (creator(next) || model !== soldier) show(next); else tint(next.outfit);
    },
    // Its WebGL context is handed back at once, not when collected: two contexts at once
    // (this and the world's) are what the browser takes back first under memory pressure.
    dispose() { shown++; cancelAnimationFrame(raf); figure?.dispose(); renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove(); },
  };
}

export function isOpen() { return Boolean(open); }
export function close() { open?.close(); }

export function openHome(ctx) {
  if (open) return open;
  if (!document.getElementById("home-font")) document.head.append(el("link", { id: "home-font", rel: "stylesheet", href: FONT }));
  if (!document.getElementById("home-css")) document.head.append(el("style", { id: "home-css" }, CSS));
  document.getElementById("home-return")?.remove();
  let look = loadLook();
  const who = () => ctx.account?.account() || { name: null, verified: false };
  const root = el("div", { id: "home", role: "dialog", "aria-modal": "true", "aria-label": "Kerbside home", style: `--team:${look.team}` });
  const status = el("div", { class: "status loading" }, el("i"), "Loading the world…");
  const chip = el("div", { class: "chip" });
  const playerName = el("b");
  const playerSub = el("span");
  const player = el("div", { class: "player", title: "Your name and account" }, chip, el("div", {}, playerName, playerSub));
  const drawPlayer = () => {
    const a = who(), name = a.editor || a.name || "Explorer";
    chip.textContent = name.slice(0, 1).toUpperCase();
    playerName.textContent = name;
    playerSub.replaceChildren(a.verified ? el("span", { class: "ver" }, "✔ Verified editor") : a.username ? `Logged in · ${a.username}` : "Explorer · Log in");
    tag.textContent = name;
  };
  const tag = el("div", { class: "tag" });
  const avatarBox = el("div", { class: "avatar", "aria-label": "Your avatar (drag to turn)" }, tag);
  // Party slots: four, two each side. A friend in the room takes one.
  const slots = [0, 1, 2, 3].map((i) => el("button", { class: "slot", type: "button", "aria-label": "Invite a friend into your world",
    on: { click: () => inviteSheet() } }, el("div", { class: "plus" }, "+"), el("small", {}, "Invite")));
  const drawParty = () => {
    const session = ctx.multiplayer.session();
    const others = session ? session.players() : [];
    slots.forEach((slot, i) => {
      const p = others[i];
      slot.classList.toggle("taken", Boolean(p));
      if (p) {
        slot.replaceChildren(el("div", { class: "plus", style: `background:${p.colour}` }, (p.name || "?").slice(0, 1).toUpperCase()), el("small", {}, p.name || "Friend"));
        slot.setAttribute("aria-label", `${p.name} is in your world`);
      } else {
        slot.replaceChildren(el("div", { class: "plus" }, "+"), el("small", {}, session ? "Invite" : "Add friend"));
        slot.setAttribute("aria-label", "Invite a friend into your world");
      }
    });
    mpButton.setAttribute("aria-pressed", String(Boolean(session)));
    mpButton.textContent = session ? `Party · ${session.room}` : "Multiplayer";
  };
  const stage = el("div", { class: "stage" },
    el("div", { class: "party" }, slots[0], slots[1]), avatarBox, el("div", { class: "party" }, slots[2], slots[3]));

  const sheetHost = el("div");
  // The stage is made further down; a sheet opened before it is there has nothing to frame.
  const stageFocus = (kind) => { try { stageAvatar?.focus(kind); } catch { /* not made yet */ } };
  const sheet = (title, ...body) => {
    // Any sheet but the creator's own shows the whole figure again.
    if (title !== "Customize avatar") stageFocus("body");
    const s = el("section", { class: "sheet", role: "dialog", "aria-label": title },
      el("h3", {}, el("span", {}, title), el("button", { class: "x", type: "button", title: "Close", "aria-label": "Close", on: { click: () => { sheetHost.replaceChildren(); stageFocus("body"); } } }, "×")),
      ...body);
    sheetHost.replaceChildren(s);
    return s;
  };

  const inviteSheet = async () => {
    const session = ctx.multiplayer.session();
    if (!session) return multiplayerSheet(true);
    const link = session.link();
    const copy = el("button", { class: "hb", type: "button", on: { click: async () => {
      try { await navigator.clipboard.writeText(link); copy.textContent = "Link copied"; }
      catch { prompt("Invite link", link); }
    } } }, "Copy invite link");
    const share = navigator.share ? el("button", { class: "hb", type: "button", on: { click: () => navigator.share({ title: "Join me in Kerbside", url: link }).catch(() => {}) } }, "Share…") : null;
    sheet("Invite friends", el("p", {}, "Send this link. When your friend opens it they join your party and appear in a slot here, and you see each other in the world."),
      el("div", { class: "code" }, session.room), el("div", { class: "acts" }, copy, share));
  };

  const multiplayerSheet = (thenInvite = false) => {
    const session = ctx.multiplayer.session();
    if (session) {
      const players = session.players();
      return sheet("Multiplayer", el("p", {}, `You are in party ${session.room} as ${session.me.name}. ${players.length ? `${players.length} with you.` : "Nobody else yet."}`),
        el("div", { class: "acts" },
          el("button", { class: "hb", type: "button", on: { click: () => inviteSheet() } }, "Invite"),
          el("button", { class: "hb", type: "button", on: { click: () => { ctx.multiplayer.leave(); sheetHost.replaceChildren(); drawParty(); } } }, "Leave party")));
    }
    const name = el("input", { value: who().editor || who().name || "", maxlength: 24, placeholder: "Your name", "aria-label": "Your name" });
    const code = el("input", { value: "", maxlength: 12, placeholder: "Code (empty: start a new party)", "aria-label": "Party code" });
    const go = el("button", { class: "hb", type: "button", on: { click: async () => {
      go.disabled = true; go.textContent = "Connecting…";
      ctx.account?.setName(name.value);
      try {
        await ctx.multiplayer.join(code.value, name.value);
        drawPlayer(); drawParty();
        if (thenInvite) inviteSheet(); else multiplayerSheet();
      } catch (error) {
        go.disabled = false; go.textContent = "Try again";
        sheet("Multiplayer", el("p", {}, `Could not connect: ${error.message || error}`));
      }
    } } }, "Start or join party");
    sheet("Multiplayer", el("p", {}, "Play in the same world with friends. Start a party and invite them, or type the code a friend sent you. Positions go directly between your browsers; nothing is stored."),
      el("label", {}, "Name"), name, el("label", {}, "Party code"), code, el("div", { class: "acts" }, go));
  };

  //: Customize avatar: the creator, a tab at a time. Every change shows on the platform at once
  //: and is kept; the walker takes it when the change settles.
  let creatorTab = "Body";
  const customizeSheet = async () => {
    if (!ctx.avatars) return colourSheet();
    const wait = sheet("Customize avatar", el("p", {}, "Loading the parts…"));
    let builder, cat;
    try { builder = await ctx.avatars(); cat = await builder.catalogue(); } catch { return colourSheet("The avatar parts did not load; here are the colours."); }
    if (sheetHost.firstChild !== wait) return;
    const lib = builder;
    const current = () => lib.sanitizeAvatar(look.avatar?.model === "soldier" ? { ...(look.lastCreator || {}) } : look.avatar || {}, cat);
    let settle = 0;
    const commit = (avatar, { now = false } = {}) => {
      look = { ...look, avatar };
      if (avatar.model !== "soldier") look.lastCreator = avatar;
      saveLook(look);
      stageAvatar?.setLook(look);
      clearTimeout(settle);
      settle = setTimeout(() => ctx.look?.set(look), now ? 0 : 400);
    };
    const change = (patch, opts) => { commit({ ...current(), ...patch, model: "creator" }, opts); draw(); };
    const chips = (options, value, pick, { swatch = false } = {}) => el("div", { class: "hchips" },
      options.map(([v, label, colour]) => el("button", { type: "button", "aria-pressed": String(v === value), title: label,
        class: swatch ? "sw" : "", style: swatch ? `background:${colour || v || "#555"}` : "",
        on: { click: () => pick(v) } }, swatch ? "" : label)));
    const range = (label, value, min, max, step, onInput) => {
      const input = el("input", { type: "range", min, max, step, value, "aria-label": label,
        on: { input: () => onInput(+input.value, false), change: () => onInput(+input.value, true) } });
      return el("div", { class: "hrange" }, el("span", {}, label), input);
    };
    const shape = (id) => (v, done) => {
      const a = current();
      commit({ ...a, model: "creator", sliders: { ...a.sliders, [id]: v } }, { now: done });
    };
    const items = (slot, a) => cat.items.filter((i) => i.slot === slot && i.files[a.body]).map((i) => [i.id, i.label]);
    const skinLabel = (n) => n.replace(/_(male|female)$/, "").replace("middleage", "middle-aged").replace(/_/g, " ").replace("2", " II");
    const tabs = {
      Body: (a) => [
        el("label", {}, "Body"), chips([["male", "Male"], ["female", "Female"]], a.body, (body) => {
          commit({ ...lib.defaultAvatar(body), sliders: a.sliders, height: a.height, head: a.head, head_amount: a.head_amount, eyes: a.eyes, hair_colour: a.hair_colour });
          draw();
        }),
        el("label", {}, "Build"),
        range("Height", a.height, lib.HEIGHT_RANGE[0], lib.HEIGHT_RANGE[1], 0.01, (v, done) => commit({ ...current(), model: "creator", height: v }, { now: done })),
        ...lib.SLIDERS.Body.map(([id, label, two]) => range(label, a.sliders[id] || 0, two ? -1 : 0, 1, 0.05, shape(id))),
        el("label", {}, "Skin"), chips(cat.skins[a.body].map((n) => [n, skinLabel(n)]), a.skin, (skin) => change({ skin })),
        el("label", {}, "Look"), el("div", { class: "acts" },
          el("button", { class: "hb", type: "button", on: { click: () => change(randomAvatar(a.body)) } }, "Randomise"),
          el("button", { class: "hb", type: "button", on: { click: () => change(lib.defaultAvatar(a.body)) } }, "Reset"),
          el("button", { class: "hb", type: "button", "aria-pressed": "false", on: { click: () => {
            commit({ model: "soldier" }, { now: true }); draw();
          } } }, "Use the Soldier")),
      ],
      Face: (a) => [
        el("label", {}, "Head shape"), chips(lib.HEAD_SHAPES, a.head, (head) => change({ head })),
        a.head ? range("Strength", a.head_amount, 0, 1, 0.05, (v, done) => commit({ ...current(), model: "creator", head_amount: v }, { now: done })) : null,
        el("label", {}, "Face"), ...lib.SLIDERS.Face.map(([id, label, two]) => range(label, a.sliders[id] || 0, two ? -1 : 0, 1, 0.05, shape(id))),
        el("label", {}, "Features"), ...lib.SLIDERS.Features.map(([id, label, two]) => range(label, a.sliders[id] || 0, two ? -1 : 0, 1, 0.05, shape(id))),
        el("label", {}, "Eye colour"), chips(Object.keys(cat.eye_files).map((c) => [c, c.replace("light", " light").replace("bluegreen", "blue-green")]), a.eyes, (eyes) => change({ eyes })),
      ],
      Hair: (a) => [
        el("label", {}, "Hair"), chips([["", "None"], ...items("hair", a)], a.hair, (hair) => change({ hair })),
        el("label", {}, "Hair colour"), chips(lib.HAIR_COLOURS.map(([hex, label]) => [hex, label, hex || "linear-gradient(135deg,#3b2618,#a8763f)"]), a.hair_colour, (hair_colour) => change({ hair_colour }), { swatch: true }),
        el("label", {}, "Facial hair"), chips([["", "None"], ...items("facial_hair", a)], a.facial_hair, (facial_hair) => change({ facial_hair })),
        el("label", {}, "Eyebrows"), chips(items("eyebrows", a), a.eyebrows, (eyebrows) => change({ eyebrows })),
      ],
      Outfit: (a) => [
        el("label", {}, "Outfit"), chips(items("outfit", a), a.outfit, (outfit) => change({ outfit })),
        el("label", {}, "Outfit colour"), swatches("outfit"),
        el("label", {}, "Shoes"), chips([["", "Barefoot"], ...items("shoes", a)], a.shoes, (shoes) => change({ shoes })),
        el("label", {}, "Hat"), chips([["", "None"], ...items("hat", a)], a.hat, (hat) => change({ hat })),
      ],
      Name: () => [
        el("label", {}, "Name"), nameInput(), el("label", {}, "Team colour"), swatches("team"),
        el("p", {}, "Your friends see your name over your walker."),
      ],
    };
    const randomAvatar = (body) => {
      const pick = (list) => list[Math.floor(Math.random() * list.length)];
      const a = lib.defaultAvatar(body);
      const opt = (slot, chance) => (Math.random() < chance ? pick(items(slot, a))?.[0] || "" : "");
      const sliders = {};
      for (const [id, , two] of Object.values(lib.SLIDERS).flat()) sliders[id] = +((two ? Math.random() * 2 - 1 : Math.random()) * 0.7).toFixed(2);
      return { ...a, sliders, skin: pick(cat.skins[body]), eyes: pick(Object.keys(cat.eye_files)),
        height: +(lib.HEIGHT_RANGE[0] + Math.random() * (lib.HEIGHT_RANGE[1] - lib.HEIGHT_RANGE[0])).toFixed(2),
        head: pick(lib.HEAD_SHAPES)[0], head_amount: +(0.3 + Math.random() * 0.6).toFixed(2),
        hair: opt("hair", 0.92), hair_colour: pick(lib.HAIR_COLOURS)[0], facial_hair: body === "male" ? opt("facial_hair", 0.45) : "",
        eyebrows: pick(items("eyebrows", a))[0], outfit: pick(items("outfit", a))[0], shoes: pick(items("shoes", a))[0], hat: opt("hat", 0.15) };
    };
    const draw = () => {
      const soldierOn = look.avatar?.model === "soldier";
      stageFocus(!soldierOn && (creatorTab === "Face" || creatorTab === "Hair") ? "head" : "body");
      const a = current();
      const body = soldierOn && creatorTab !== "Name"
        ? [el("p", {}, "You are the Soldier. Make your own figure instead:"),
           el("div", { class: "acts" }, el("button", { class: "hb", type: "button", on: { click: () => change({}) } }, "Use my figure"))]
        : tabs[creatorTab](a);
      const s = sheet("Customize avatar",
        el("div", { class: "htabs", role: "tablist" }, Object.keys(tabs).map((t) => el("button", { type: "button", role: "tab",
          "aria-pressed": String(t === creatorTab), on: { click: () => { creatorTab = t; draw(); } } }, t))),
        ...body, el("small", { class: "credit" }, `Figures: ${cat.credit}`));
      s.classList.add("creator");
    };
    draw();
  };

  const nameInput = () => {
    const name = el("input", { value: who().editor || who().name || "", maxlength: 24, placeholder: "Your name", "aria-label": "Your name",
      on: { change: () => { ctx.account?.setName(name.value); drawPlayer(); } } });
    return name;
  };
  // Your name, from the corner: it was picked for you (kerbside-account autoName) and is yours to
  // change. Under it, logging in (kerbside-account logIn): a username and password make you the
  // same account, with the same name and verification, on every device you log in on.
  const nameSheet = (note = "", focusName = !note) => {
    const input = nameInput();
    const a = who();
    const message = el("p", { class: "note", role: "status", "aria-live": "polite" }, note);
    const busy = (form, on) => { for (const b of form.querySelectorAll("button, input")) b.disabled = on; };
    let login;
    if (!ctx.account?.logIn) {
      login = [];
    } else if (a.username) {
      const out = el("button", { class: "hb", type: "button", on: { click: async () => {
        out.disabled = true;
        const r = await ctx.account.logOut();
        drawPlayer();
        nameSheet(r.ok ? "Logged out. This device is its own account again." : `Could not log out: ${r.why}`, false);
      } } }, "Log out");
      login = [el("label", {}, "Account"), el("p", {}, `Logged in as `, el("b", {}, a.username), ". Log in with the same username and password on another device to be the same player there."),
        el("div", { class: "acts" }, out)];
    } else {
      const user = el("input", { name: "username", autocomplete: "username", maxlength: 24, placeholder: "Username", "aria-label": "Username",
        autocapitalize: "none", spellcheck: "false" });
      const pass = el("input", { name: "password", type: "password", autocomplete: "current-password", maxlength: 128, placeholder: "Password", "aria-label": "Password" });
      const attempt = async (form, kind) => {
        busy(form, true);
        message.textContent = kind === "new" ? "Making your account…" : "Logging in…";
        if (kind === "new") pass.autocomplete = "new-password";
        const r = await (kind === "new" ? ctx.account.signUp : ctx.account.logIn)(user.value, pass.value);
        pass.value = "";
        drawPlayer();
        if (r.ok) return nameSheet(kind === "new" ? `Account made: you are logged in as ${r.account.username}.` : "", false);
        busy(form, false);
        message.textContent = r.why;
      };
      const form = el("form", { class: "login", on: { submit: (e) => { e.preventDefault(); attempt(form, "in"); } } },
        el("label", {}, "Log in"), user, pass,
        el("div", { class: "acts" },
          el("button", { class: "hb", type: "submit" }, "Log in"),
          el("button", { class: "hb", type: "button", on: { click: () => attempt(form, "new") } }, "Create account")));
      login = [form, el("small", { class: "credit" }, "Optional. Without logging in, this device keeps its own account. There is no email: a forgotten password is reset by the owner.")];
    }
    sheet("Your name", el("p", {}, "Everyone sees it over your walker and in a party. One was picked for you; change it to anything."),
      el("label", {}, "Name"), input,
      el("button", { class: "hb", type: "button", on: { click: () => { ctx.account?.setName(""); input.value = who().editor || who().name || ""; drawPlayer(); } } }, "Pick another name"),
      ...login, message);
    if (focusName) input.focus();
  };
  player.setAttribute("role", "button");
  player.tabIndex = 0;
  player.title = "Your name and log-in";
  player.style.cursor = "pointer";
  player.addEventListener("click", () => nameSheet());
  player.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); nameSheet(); } });
  const swatches = (kind) => el("div", { class: "hsw", role: "group", "aria-label": kind },
    LOOKS[kind].map(([label, hex]) => el("button", { type: "button", title: label, "aria-label": label, "aria-pressed": String(look[kind] === hex),
      style: `background:${hex}`, on: { click: (e) => {
        look = { ...look, [kind]: hex };
        saveLook(look);
        stageAvatar?.setLook(look);
        ctx.look?.set(look);
        root.style.setProperty("--team", look.team);
        for (const b of e.currentTarget.parentNode.children) b.setAttribute("aria-pressed", String(b === e.currentTarget));
      } } })));

  //: Without the creator (the page gave no avatars, or its parts did not load): name and colours.
  const colourSheet = (note) => {
    sheet("Customize avatar", el("p", {}, note || "Your name and colours, here and in the world. Your friends see your name over your walker."),
      el("label", {}, "Name"), nameInput(), el("label", {}, "Outfit"), swatches("outfit"), el("label", {}, "Team colour"), swatches("team"));
  };

  //: ``said``: what the last choice came to (set, or why it could not be), shown in the sheet.
  const spawnSheet = (said = null) => {
    const current = ctx.spawn.get(), home = ctx.spawn.home?.() || null;
    const name = (sp) => sp.label || `${sp.lat.toFixed(5)}, ${sp.lon.toFixed(5)}`;
    const label = current ? name(current) : home ? `Your home${home.label ? `, ${home.label}` : ""} (default)` : "The middle of the area (default)";
    const note = said ? el("p", { class: "said", role: "status" }, said) : "";
    const busy = (button, text) => { button.disabled = true; button.textContent = text; };
    sheet("Set spawn point", el("p", {}, "Where you start. Always on a pavement, never in the road. ", el("b", {}, `Now: ${label}`)), note,
      el("div", { class: "tools" },
        el("button", { class: "hb needs-world", type: "button", on: { click: () => { if (closeHome()) ctx.spawn.pickInWorld(); } } }, "Choose in the world…"),
        el("button", { class: "hb", type: "button", on: { click: () => {
          const spawn = ctx.spawn.useWalker();
          spawnSheet(spawn ? `Set to where your walker stands${spawn.label ? `: ${spawn.label}` : ""}.` : "The world is still loading: try again when it says “World ready”.");
        } } }, "Where my walker stands now"),
        el("button", { class: "hb", type: "button", on: { click: (e) => {
          busy(e.currentTarget, "Finding you…");
          ctx.spawn.useLocation().then((r) => spawnSheet(r.ok ? `Set to your location${r.spawn.label ? `: ${r.spawn.label}` : ""}.` : r.error));
        } } }, "My real location"),
        el("button", { class: "hb", type: "button", disabled: !current, on: { click: () => { ctx.spawn.clear(); spawnSheet(home ? "Back to your home." : "Back to the default."); } } }, home ? "Back to my home" : "Back to the default")));
  };

  const toolsSheet = () => {
    const on = ctx.contributor.get();
    const toggle = el("button", { class: "hb", type: "button", "aria-pressed": String(on), on: { click: () => {
      ctx.contributor.set(!ctx.contributor.get());
      toolsSheet();
    } } }, on ? "Contributor tools: on" : "Contributor tools: off");
    sheet("Contributor tools", el("p", {}, "For people helping to build the map: the survey layers (coverage, photographs, sequences, measured kerbs), the region's numbers, and the capture app. Most visits don't need them."),
      el("div", { class: "tools" }, toggle,
        el("button", { class: "hb needs-world", type: "button", on: { click: () => { if (closeHome()) ctx.openMap(); } } }, "Map, search and directions"),
        el("button", { class: "hb needs-world", type: "button", on: { click: () => { if (closeHome()) ctx.openSettings(); } } }, "Settings and layers"),
        el("button", { class: "hb", type: "button", on: { click: () => ctx.openCapture() } }, "Capture photographs (opens the capture app)")));
  };

  const mpButton = el("button", { class: "hb", type: "button", on: { click: () => multiplayerSheet() } }, "Multiplayer");
  const go = el("button", { class: "hb go", type: "button", on: { click: () => enter() } }, "Enter world", el("small", {}, ctx.regionTitle || "The Bay Area"));
  const bottom = el("div", { class: "bottom" },
    el("div", { class: "side" }, status,
      el("button", { class: "hb", type: "button", on: { click: () => toolsSheet() } }, "Contributor tools")),
    el("div", { class: "grow" }),
    el("div", { class: "menu" }, go,
      el("div", { class: "row" }, mpButton,
        el("button", { class: "hb", type: "button", on: { click: () => customizeSheet() } }, "Customize avatar"),
        el("button", { class: "hb", type: "button", on: { click: () => spawnSheet() } }, "Set spawn point"))));
  shotThisOpening ??= nextShot();
  const [shotFile, shotName] = HOME_SHOTS[shotThisOpening];
  root.style.setProperty("--shot", `url("${new URL(`home-shots/${shotFile}.jpg`, import.meta.url).href}")`);
  root.append(el("div", { class: "top" }, el("div", { class: "logo" }, "Kerbside", el("small", {}, "The Bay Area, down to the kerb")), el("div", { class: "grow" }), player),
    stage, bottom, sheetHost, el("div", { class: "shotname" }, shotName));
  document.body.append(root);
  const stageAvatar = avatarStage(ctx, avatarBox, look);
  drawPlayer();
  const unsubscribe = ctx.account?.onAccountChange(drawPlayer);
  const offParty = ctx.multiplayer.onChange(drawParty);
  drawParty();
  const keys = (e) => {
    if (e.target instanceof HTMLInputElement) return;
    if (film) { if (e.key === "Escape") { e.preventDefault(); film.end(); } return; }
    if (e.key === "Enter" && !sheetHost.firstChild) { e.preventDefault(); enter(); }
    else if (e.key === "Escape") { if (sheetHost.firstChild) sheetHost.replaceChildren(); }
  };
  addEventListener("keydown", keys, true);
  // Nothing leaves the lobby for the world until the world is loaded through -- every square
  // round the spawn fetched and built, the walker and what stops it in -- not merely drawn.
  const ready = ctx.whenReady?.() || Promise.resolve();
  let loaded = false;
  root.classList.add("world-loading");
  // Until it is ready, the world's own progress line: it loads behind the lobby from the start.
  const progress = setInterval(() => {
    // The stage, without its own figure: the big percentage is the whole load's.
    const line = ctx.progress?.()?.replace(/[:\s\u2014-]*\d+\s*%/g, "").trim();
    if (line && status.classList.contains("loading")) status.replaceChildren(el("i"), line.slice(0, 64));
    if (loading) loading.line.textContent = line ? line.slice(0, 80) : "Almost there";
  }, 400);
  // The bar is drawn every frame, eased toward the world's own fraction (which creeps on through
  // a stage that gives no figure): read four times a second and set as it was, it stood still and
  // then jumped.
  let drawn = 0;
  const drawBar = () => {
    if (!loading) return;
    const target = loaded ? 1 : Math.max(0.02, Math.min(1, ctx.fraction?.() ?? 0));
    drawn += (target - drawn) * (loaded ? 0.25 : 0.08);
    if (target - drawn < 0.001) drawn = target;
    loading.bar.style.transform = `scaleX(${drawn.toFixed(4)})`;
    loading.pct.textContent = `${Math.floor(drawn * 100)}%`;
    loading.frame = requestAnimationFrame(drawBar);
  };
  ready.then(() => {
    loaded = true;
    root.classList.remove("world-loading");
    clearInterval(progress); status.className = "status"; status.replaceChildren(el("i"), "World ready");
    if (loading) setTimeout(() => closeHome(true), 450);
  });
  go.focus();

  // The film is fetched while the lobby is up, so that it starts on the press.
  let film = null, reel = introWanted(ctx.fraction?.() ?? 0) && !navigator.connection?.saveData ? introReel() : null;
  function introReel() {
    const video = el("video", { preload: "auto", tabindex: "-1", "aria-label": "Kerbside: building the world brick by brick" },
      INTRO.files.map(([file, type]) => el("source", { src: new URL(file, import.meta.url).href, type })));
    video.muted = video.defaultMuted = video.playsInline = true;
    video.setAttribute("playsinline", ""); video.disableRemotePlayback = true;
    return video;
  }
  //: Plays the film over the home screen, then goes on in: enter(true). It never holds anyone up:
  //: skipped, refused, missing or stuck, it is over.
  function playFilm() {
    const video = reel || introReel();
    reel = null;
    const skip = el("button", { class: "hb", type: "button", on: { click: () => film?.end() } }, "Skip");
    const node = el("section", { class: "intro", "aria-label": "Intro film" }, video, skip);
    let at = -1, moved = performance.now();
    const watch = setInterval(() => {
      if (video.currentTime !== at) { at = video.currentTime; moved = performance.now(); }
      else if (!document.hidden && performance.now() - moved > INTRO.startWithin) film?.end();
      else if (document.hidden) moved = performance.now();
    }, 250);
    const stop = () => { clearInterval(watch); video.pause(); video.replaceChildren(); video.removeAttribute("src"); video.load(); };
    film = { stop, end: () => {
      if (!film) return;
      film = null;
      enter(true);
      node.classList.add("over");
      setTimeout(() => { stop(); node.remove(); }, 380);
    } };
    video.addEventListener("ended", () => film?.end());
    video.lastElementChild.addEventListener("error", () => film?.end());
    video.addEventListener("error", () => film?.end());
    root.append(node);
    if (video.networkState === HTMLMediaElement.NETWORK_NO_SOURCE) { film.end(); return; }
    video.play().catch(() => film?.end());
    skip.focus({ preventScroll: true });
  }

  //: Enter world: in at once when the world is ready; otherwise the film if much is still to load,
  //: then the loading screen, which goes in by itself when it is ready (Back returns to the home
  //: screen and leaves the world loading). ``watched``: the film is over.
  let loading = null;
  function enter(watched = false) {
    if (loaded) { closeHome(true); return; }
    if (loading || film) return;
    sheetHost.replaceChildren();
    if (!watched && introWanted(ctx.fraction?.() ?? 0)) { playFilm(); return; }
    const bar = el("i"), line = el("div", { class: "line" }, ctx.progress?.() || "Loading the world");
    const pct = el("div", { class: "pct", "aria-hidden": "true" }, "0%");
    const back = el("button", { class: "hb", type: "button", on: { click: () => { cancelAnimationFrame(loading.frame); loading.node.remove(); loading = null; go.focus(); } } }, "Back");
    const node = el("section", { class: "loadscreen", role: "status", "aria-live": "polite" },
      el("h2", {}, "Entering the world"), el("div", { class: "where" }, ctx.regionTitle || "The Bay Area"), pct,
      el("div", { class: "bar", role: "progressbar", "aria-label": "Loading the world" }, bar), line, back);
    loading = { node, bar, line, pct, frame: 0 };
    root.append(node);
    drawn = Math.max(0.02, Math.min(1, ctx.fraction?.() ?? 0));
    drawBar();
    back.focus();
  }

  //: Returns whether the lobby closed: not while the world is still loading.
  function closeHome(enter = false) {
    if (!open || !loaded) return false;
    open = null;
    if (loading) cancelAnimationFrame(loading.frame);
    loading = null;
    film?.stop(); film = null;
    removeEventListener("keydown", keys, true);
    clearInterval(progress);
    unsubscribe?.(); offParty?.();
    stageAvatar.dispose();
    root.remove();
    const back = el("button", { id: "home-return", type: "button", title: "Back to the home screen", on: { click: () => openHome(ctx) } }, "⌂ Home");
    document.body.append(back);
    ctx.onClose?.({ enter });
    return true;
  }
  open = { close: () => closeHome(false), root };
  ctx.onOpen?.();
  return open;
}

//: The bar shown while choosing a spawn point in the world.
export function spawnBar({ onSet, onCancel }) {
  document.getElementById("spawn-bar")?.remove();
  if (!document.getElementById("home-css")) document.head.append(el("style", { id: "home-css" }, CSS));
  const bar = el("div", { id: "spawn-bar", role: "status" }, "Walk or click to where you want to start, then",
    el("button", { type: "button", on: { click: () => { bar.remove(); onSet(); } } }, "Set spawn here"),
    el("button", { class: "ghost", type: "button", on: { click: () => { bar.remove(); onCancel?.(); } } }, "Cancel"));
  document.body.append(bar);
  return bar;
}
