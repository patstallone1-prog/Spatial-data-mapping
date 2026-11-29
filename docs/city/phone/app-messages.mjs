// Messages: the city's message board as a phone's conversations (messages-panel.mjs drawn in the
// phone's screen, in the phone's own look). Players, the city's people (interviewers, lawyers, your
// boss, cab drivers, buyers) and the city's notices; jury summonses and court dates arrive here.
export function createApp(phone) {
  const { api } = phone;
  let panel = null;
  return {
    show(el, opts = {}) {
      panel = api.messages();
      el.style.display = "flex";
      panel.mountIn(el, { tab: opts.tab || null, thread: opts.thread ?? null });
    },
    hide() { panel?.unmount(); },
    draw() { /* the panel keeps itself up to date (its own second's timer) */ },
    back() { return panel?.back?.() || false; },
  };
}
