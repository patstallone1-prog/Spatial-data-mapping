// The city's one fresh start (the owner, 2026-12-22; docs/155): when money became a Kerbcard and
// cash, everyone already here began again with the money they had. Done once, the first time the
// server reads the stored world after that, and marked in the server's own record; a world begun
// since has nothing to do.
//
// Each player keeps their balance (it is their Kerbcard's), their job and hours, their pets, and
// what has a title: cars, homes, buildings, businesses -- and their debts and record with them. Gone
// are their things: what is on them and worn, kept at home, put up there, up for sale or on
// consignment. A rented home's next month is free, and they are asked again how they want to play,
// which finds them a home as it does a newcomer (homes.mjs cmd_choose_start).
//
// The record as it was is kept beside the world's, under backupId, before anything is changed.
// Tested in tests/city_reset.test.mjs.

export const RESET_ID = "2026-12-22-kerbcard";
export const backupId = (worldId) => `${worldId}:before-${RESET_ID}`;
const DAY = 86_400_000;

//: Whether ``srv``'s world is still to be reset.
export const resetDue = (srv, version) => version > 0 && !srv.resets?.includes(RESET_ID);
export const markReset = (srv) => { srv.resets = [...(srv.resets || []), RESET_ID]; return srv; };

export function resetPlayers(world) {
  const book = world.thingBook?.(), out = { players: 0, things: 0 };
  const count = (o) => Object.values(o || {}).reduce((s, n) => s + (Number(n) || 0), 0);
  const quietly = (f) => { try { f(); } catch { /* nothing of the kind to call off */ } };
  for (const p of world.players.values()) {
    const money = world.ledger.balance(p.account);
    if (p.delivery) quietly(() => world.cmd_cancel_delivery(p.id));
    if (p.trolley) quietly(() => world.cmd_trolley_leave(p.id, {}));
    // Up for sale, or at a shop to sell: a buyer who has paid has their money back.
    for (const l of world.listingsOf?.(p.id) || []) if (["listed", "buyer"].includes(l.status)) quietly(() => world.cmd_unlist(p.id, { listing: l.id }));
    for (const c of world.consignedOf?.(p.id) || []) if (c.status !== "sold") { c.status = "done"; out.things += 1; }
    world.gatherHome(p);
    out.things += count(p.inventory) + count(p.stored);
    for (const th of [...(book?.all.values() || [])]) {
      if (th.owner !== p.account && th.at.holder !== p.account) continue;
      if (["held", "stored", "placed", "consigned"].includes(th.at.kind)) quietly(() => book.end(th, "a fresh start", world.now));
    }
    Object.assign(p, { inventory: {}, worn: {}, stored: {}, hands: null, bag: null, trolley: null });
    // The home: asked again how to play; the room rented meanwhile costs nothing for a month.
    p.goal = null; p.style = null; p.evicted = null;
    if (p.lease && !world.registry.owned(p.account, "home").some((a) => a.id === p.home?.room)) {
      if (p.lease.bill) world.billing.dismiss(p.lease.bill, world.now, "a fresh start");
      Object.assign(p.lease, { bill: null, deadline: null, warned: null, evict_at: null, missed: 0, starter: true, next: world.now + world.R.housing.lease.month_days * DAY });
    }
    // (Nothing above is paid for by them: what a deposit or a sale gives back is theirs.)
    if (world.ledger.balance(p.account) < money) throw new Error(`the reset took money from ${p.id}`);
    out.players += 1;
  }
  world.log("fresh_start", { players: out.players });
  return out;
}
