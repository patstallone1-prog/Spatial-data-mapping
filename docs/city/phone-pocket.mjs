// The phone's place on the play screen while it is in your pocket (phone.mjs is the phone, loaded
// the first time it is taken out): a button with the phone's picture, its key and how many things
// are new on it, and beside it your body's three bars (health, stamina, strength) -- what the top
// bar's profile card used to show, smaller. Drawn only when what it shows changes.

const POCKET_CSS = `#kb-pocket[hidden]{display:none!important}
/* the pocket on the play screen: the phone's button with its unread count, and your body's three bars */
#kb-pocket{position:fixed;right:16px;bottom:16px;z-index:36;display:flex;align-items:flex-end;gap:10px;font:600 12px/1.2 system-ui,sans-serif;color:#fff;pointer-events:none}
#kb-pocket .vit{display:flex;flex-direction:column;gap:4px;padding:8px 10px;border-radius:12px;background:rgba(17,24,39,.72);min-width:96px;pointer-events:auto}
#kb-pocket .vit div{display:grid;grid-template-columns:14px 1fr;gap:6px;align-items:center}
#kb-pocket .vit i{display:block;height:6px;border-radius:3px;background:linear-gradient(90deg,var(--c) var(--v),rgba(255,255,255,.16) var(--v))}
#kb-pocket .vit span{font-size:11px;opacity:.85;text-align:center}
#kb-pocket button{pointer-events:auto;position:relative;width:52px;height:78px;border-radius:13px;border:2px solid #3a3d44;background:linear-gradient(160deg,#25324a,#0c0f16);cursor:pointer;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;color:#fff;box-shadow:0 4px 14px rgba(0,0,0,.35);padding:0}
#kb-pocket button svg{width:26px;height:26px}
#kb-pocket button kbd{font:600 10px/1 ui-monospace,monospace;border:1px solid rgba(255,255,255,.45);border-radius:4px;padding:2px 4px;opacity:.85}
#kb-pocket button em{position:absolute;top:-8px;right:-8px;min-width:22px;height:22px;border-radius:11px;background:#ff3b30;font:700 12px/22px system-ui,sans-serif;font-style:normal;text-align:center;padding:0 5px;box-sizing:border-box}
#kb-pocket button em:empty{display:none}
@media (max-width:560px){#kb-pocket .vit{min-width:72px}}
`;
const h = (tag, props = {}, ...kids) => {
  const e = globalThis.document.createElement(tag);
  for (const [k, v] of Object.entries(props)) { if (k.startsWith("aria-")) e.setAttribute(k, v); else e[k] = v; }
  e.append(...kids.filter(Boolean));
  return e;
};

//: The phone's button on the play screen: its picture, the key, and how many things are new.
export function pocketButton(onclick) {
  const doc = globalThis.document;
  if (!doc.getElementById("kb-pocket-css")) doc.head.append(Object.assign(doc.createElement("style"), { id: "kb-pocket-css", textContent: POCKET_CSS }));
  const vit = h("div", { className: "vit", "aria-label": "Health, stamina and strength" });
  const btn = h("button", { type: "button", title: "Your phone (T)", "aria-label": "Your phone", onclick },
    h("span", { innerHTML: '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2"><rect x="6" y="2.5" width="12" height="19" rx="3"/><path d="M10.5 18.5h3"/></svg>' }), h("kbd", {}, "T"), h("em"));
  const box = h("div", { id: "kb-pocket" }, vit, btn);
  doc.body.append(box);
  let key = "";
  return {
    el: box,
    //: ``n`` new things; ``v``: {health, stamina, strength, low} (0-100) or null.
    set(n, v) {
      const k = `${n}|${v ? [Math.round(v.health), Math.round(v.stamina), Math.round(v.strength), v.low].join() : ""}`;
      if (k === key) return;
      key = k;
      btn.querySelector("em").textContent = n ? String(Math.min(99, n)) : "";
      btn.setAttribute("aria-label", n ? `Your phone: ${n} new` : "Your phone");
      vit.hidden = !v;
      if (v) vit.innerHTML = [["♥", v.health, v.health < 25 ? "#ff6b5e" : "#e2483d", "Health"], ["⚡", v.stamina, v.low ? "#ffb84d" : "#e8a33b", "Stamina"], ["✊", v.strength, "#3c8fd6", "Strength"]]
        .map(([icon, val, c, name]) => `<div title="${name} ${Math.round(val)}"><span>${icon}</span><i style="--v:${Math.max(0, Math.min(100, val)).toFixed(0)}%;--c:${c}"></i></div>`).join("");
    },
    show(on) { box.hidden = !on; },
  };
}
