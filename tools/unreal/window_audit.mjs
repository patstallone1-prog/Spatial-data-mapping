// No window is only painted on a wall (docs/152): what the export checks of itself, and the count
// of where every building's windows come from.

//: Whether a picture has windows drawn in it: marked by what draws them (module 07 facadeFor), or a
//: wall's picture made with a window style and not a bare one (an older page's).
export function paintedWindowPicture(map) {
  if (!map) return false;
  if (map.paintedWindows) return true;
  const said = map.userData || {};
  return Number.isFinite(said.style) && !said.bare && !said.flat && !["glass", "metal"].includes(said.material?.name);
}

//: Notes every material cut into the tiles; ``failures()`` is one line a surface that wears a painted window.
export function windowAudit() {
  const painted = new Map(), count = { glass: 0, frames: 0 };
  return {
    note(surface, material, triangles, opaqueGlass = false) {
      const name = String(surface).split(/[|_]{2}|\|/)[0];
      if (name === "window") { count.glass += triangles; if (opaqueGlass) painted.set("window (opaque)", (painted.get("window (opaque)") || 0) + triangles); }
      if (name === "window_frame") count.frames += triangles;
      if (paintedWindowPicture(material?.map)) painted.set(surface, (painted.get(surface) || 0) + triangles);
    },
    count,
    failures: () => [...painted].map(([surface, n]) => `${surface}: ${n} triangles wear a picture of windows`),
  };
}

//: The rows of the page's kerbsideWallWindows.sources() over some tiles, added up (docs/152's table).
export function windowSources(rows) {
  const total = (list, key) => list.reduce((n, r) => n + (r[key] || 0), 0), homes = rows.filter((r) => r.home), others = rows.filter((r) => !r.home);
  const sum = (list) => ({ buildings: list.length, with_accepted_fit: list.filter((r) => r.fit).length, with_accepted_fit_windows: list.filter((r) => r.fit_windows > 0).length,
    with_read_openings: list.filter((r) => r.read).length, with_measured_windows_built: list.filter((r) => r.measured || r.read_windows).length,
    wall_material_read: list.filter((r) => r.wall_reading === "opus_wall_reading").length, with_shop_front_plan: list.filter((r) => r.plan).length,
    windows_measured: total(list, "measured"), windows_read: total(list, "read_windows"), windows_laid_out: total(list, "laid") });
  return { homes: sum(homes), others: { ...sum(others), were_painted: others.filter((r) => r.was_painted).length,
    were_painted_with_any_measured: others.filter((r) => r.was_painted && (r.fit_windows > 0 || r.read)).length, skins: others.filter((r) => r.skin).length,
    one_storey_shops: others.filter((r) => r.one_storey_shop).length, shop_glazing: others.filter((r) => r.shop_glazing).length } };
}
