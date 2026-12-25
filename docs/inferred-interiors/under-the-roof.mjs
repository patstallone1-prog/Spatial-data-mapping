// A stored house's rooms were laid out from the ground to the top of its walls. Where its door is up a flight of
// stairs its rooms start at the door, and stood out through the roof by as much (119 Marina homes, 25 Dec 2026).
// Its storeys are made lower until they end where the walls do; one there is no height left for is left out.
export const LOW_ROOM_M = 2.4;

//: ``room_m``: from the rooms' own floor to the top of the walls. A house that fits is handed back as it is.
export function underTheRoof(house, room_m) {
  const storeys = house?.storeys || [], ends = (f) => (f.elevation_m || 0) + (f.height_m || 0);
  if (!storeys.length || !(room_m > 0) || Math.max(...storeys.map(ends)) <= room_m + 0.05) return house;
  const kept = storeys.slice().sort((a, b) => a.elevation_m - b.elevation_m);
  const least = (list) => room_m / ends(list.at(-1)) * Math.min(...list.map((f) => f.height_m));
  while (kept.length > 1 && least(kept) < LOW_ROOM_M) kept.pop();
  const k = Math.min(1, Math.max(room_m, LOW_ROOM_M) / ends(kept.at(-1))), top = kept.at(-1).level;
  const lower = (f) => {
    const was = f.elevation_m, now = was * k, high = f.height_m * k, less = f.height_m - high;
    // A thing stands on its floor, or hangs from its ceiling, as it did.
    const moved = (y, size = 0) => now + (y - was + size > f.height_m - 0.7 && y - was > 1 ? Math.max(0, y - was - less) : y - was);
    const own = (p) => (Number.isFinite(p.elevation_m) ? { elevation_m: now + p.elevation_m - was } : {});
    return { ...f, elevation_m: now, height_m: high,
      walls: (f.walls || []).map((w) => ({ ...w, height_m: Math.max(1, w.height_m - less), ...own(w) })),
      rooms: (f.rooms || []).map((r) => ({ ...r, ...own(r) })),
      objects: (f.objects || []).map((o) => ({ ...o,
        position_m: [o.position_m[0], moved(o.position_m[1], o.size_m?.[1]), o.position_m[2]],
        support: Number.isFinite(o.support?.surface_y_m) ? { ...o.support, surface_y_m: moved(o.support.surface_y_m) } : o.support })),
      level_changes: f.level_changes?.map((c) => ({ ...c, steps: c.steps.map((s) => ({ ...s, top_m: now + s.top_m - was })) })) };
  };
  return { ...house, total_height_m: ends(kept.at(-1)) * k, storeys: kept.map(lower),
    stairs: (house.stairs || []).filter((s) => s.to_level <= top && s.from_level <= top).map((s) => ({ ...s,
      ...(Number.isFinite(s.rise_m) ? { rise_m: s.rise_m * k } : {}), ...(Number.isFinite(s.headroom_m) ? { headroom_m: s.headroom_m * k } : {}),
      steps: s.steps.map((p) => ({ ...p, top_m: p.top_m * k })) })) };
}
