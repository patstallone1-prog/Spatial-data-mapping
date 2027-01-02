// For the picture tour of the first race (docs/222-racing.md, KerbsideRaceLook.cpp) and nothing else: the helper answers to it only when it
// was started with KERBSIDE_TRY=1, and serve.mjs loads this file only then. A save made for the tour gets a car, and the founder of the
// club comes at once instead of three minutes after.
export async function raceTry(sidecar) {
  const { economy: E, city } = sidecar, P = city.play; if (!E || !sidecar.joined) return { ok: false, error: "not yet" };
  await P.fresh?.(); if (!P.cars.read().length) {
    const L = await E.authority.liveWorld(), me = L.world.players.get(E.pid); if (!me) return { ok: false, error: "not yet" };
    L.world.ledger.mint(me.account, 10_000_000, "external_trade", { kind: "test", memo: "for a tour", at: L.world.now, key: "tour:car" }); me.sent_race = { x: city.player.x, z: city.player.z, t: L.world.now };
    await E.authority.commit(L.version, L.world, L.srv, null); const r = await P.cars.buy("sedan.sonata", 0); if (!r.ok) return r; await P.fresh?.(); P.cars.at = -Infinity; if (!P.cars.read().length) return { ok: false, error: "no car yet" };
  }
  P.race.soon = true; return { ok: true, thread: `club:race:${E.pid}`, car: P.cars.read()[0].id };
}
