// For the picture tour of the first race (docs/222-racing.md, KerbsideRaceLook.cpp) and nothing else: the helper answers to it only when it
// was started with KERBSIDE_TRY=1, and serve.mjs loads this file only then. A save made for the tour gets a car, and the founder of the
// club comes at once instead of three minutes after.
//: ``skip``: the meeting is left out (it went wrong): joined, and straight to the line.
export async function raceTry(sidecar, { skip = false } = {}) {
  const { economy: E, city } = sidecar, P = city.play; if (!E || !sidecar.joined) return { ok: false, error: "not yet" };
  await P.fresh?.(); if (!P.cars.read().length) {
    const L = await E.authority.liveWorld(), me = L.world.players.get(E.pid); if (!me) return { ok: false, error: "not yet" };
    L.world.ledger.mint(me.account, 10_000_000, "external_trade", { kind: "test", memo: "for a tour", at: L.world.now, key: "tour:car" }); me.sent_race = { x: city.player.x, z: city.player.z, t: L.world.now };
    await E.authority.commit(L.version, L.world, L.srv, null); const r = await P.cars.buy("sedan.sonata", 0); if (!r.ok) return r; await P.fresh?.(); P.cars.at = -Infinity; if (!P.cars.read().length) return { ok: false, error: "no car yet" };
  }
  const L = P.race; if (skip) {
    const q = P.people.find((o) => o.person) || { id: "npc:tour", person: { name: "Hush" } }; L.stop(); L.soon = false; P.bar.end?.(); await P.send("race_join", { npc: { id: q.id, name: q.person.name }, yes: true }); await P.fresh?.();
    L.founder = { id: q.id, name: q.person.name }; L.answer = true; L.ride = P.cars.read().at(-1).id; L.lineUp("marina-green", { first: true, then: () => L.meet() });
  } else L.soon = true;
  return { ok: true, thread: `club:race:${E.pid}`, car: P.cars.read()[0].id };
}
