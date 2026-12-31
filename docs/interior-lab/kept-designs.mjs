// Designs kept as files on this machine, where tools/dev/room_editor.mjs serves the studio. Anywhere else (the web page) nothing
// answers at /room-designs and the studio keeps its drafts in the browser alone, as before.
const HERE = new URL('/room-designs', globalThis.location?.href || 'http://localhost/');
let there = false;
export const keepsFiles = () => there;
export const plainId = id => /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,120}$/.test(id);
// The designs already kept: id -> {savedAt, changes, valid}; empty where there is no such server.
export async function keptDesigns(fetcher = fetch) {
  try {
    const answer = await fetcher(HERE), list = answer.ok ? (await answer.json()).designs : null;
    there = Array.isArray(list);
    return new Map((list || []).map(d => [d.id, d]));
  } catch { there = false; return new Map(); }
}
export async function keptDesign(id, fetcher = fetch) {
  if (!there || !plainId(id)) return null;
  const answer = await fetcher(`${HERE}/${id}`);
  if (!answer.ok) return null;
  const design = await answer.json();
  return design?.schema === 'kerbside.room_design/1' && design.house?.id === id ? design : null;
}
export async function keepDesign(house, { valid, changes }, fetcher = fetch) {
  if (!there || !plainId(house.id)) return false;
  const answer = await fetcher(`${HERE}/${house.id}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ schema: 'kerbside.room_design/1', house, valid, changes }) });
  if (!answer.ok) throw new Error('This change could not be saved on this Mac. Is the room editor still running?');
  return true;
}
