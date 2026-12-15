// Everything is a body. One law for any two of them meeting.
//
// A body is what the catalogue says a thing is (docs/object-catalogue.json mechanics.bodies, forms,
// walls, vehicles, person; rules.json items): what it is made of, what it weighs, its size, and
// how it is held to the world -- lying loose, on wheels, on a shelf, fastened, bolted down,
// planted in the ground, rooted, or part of a structure. Nothing is fixed by decree: each hold
// has a force that overcomes it, worked out from its own figures where the thing is struck
// (the far bolts' tension at their lever arm, the soil's passive resistance on a planted post,
// a root plate's turning moment, a wall's fan of yield lines), and each body has the strength of
// its own section besides (mechanics-collide.mjs). A meeting is then one question asked of both
// bodies in turn: as the force between them rises, what gives first, and what is the energy
// left to do after that?
//
//   meet(P, Q)      P moving into Q: a car into a pole, a fence, a wall, a tree, another car;
//                   a trolley into a shelf; a thrown bin into a window.
//   walkInto(Q)     someone on foot into Q: trodden on, stepped over, kicked aside, brushed
//                   through, shoved along, pushed with effort, or stopped (and what Q does).
//   drop(item, on)  a thing let go of or thrown, landing.
//
// No rule here names a pair. Each outcome differs because the figures differ. The sources are in
// the catalogue's mechanics.sources; docs/80-physics.md walks through the laws.
// Pure: no three.js, no clock, no randomness (tests/city_bodies.test.mjs).

import { normalise } from "../object-catalogue.mjs";
import { WORK } from "./mechanics-work.mjs";

const G = 9.81;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const DEG = Math.PI / 180;

//: The law's own numbers that are not a property of any one thing.
export const BODIES = Object.freeze({
  //: How much wider than the thing struck the crush in a car is, and how it widens with depth (narrow_object).
  spread_m: 0.3, spread_per_m: 0.5,
  //: The deepest a car's end crushes, as a share of its length (the passenger cell does not): crash.mjs CRASH.crush_share draws the same.
  crush_share: 0.2,
  //: A wall's span between floors (m), and how tall a patch of it a car's front bears on (m).
  storey_m: 2.6, patch_m: 0.9,
  //: What comes back from a blow that breaks or crushes something (restitution of a plastic impact).
  plastic_e: 0.1,
  //: Friction of loose goods on a shelf (cardboard, plastic and glass on painted steel: about 0.3-0.4).
  shelf_mu: 0.35,
  //: How near the shelf's edge the foremost goods stand (m), over what depth they stand behind
  //: that (m), and the share of a shelf's load that is near enough the edge to go at all.
  shelf_margin_m: 0.02, shelf_depth_m: 0.25, shelf_edge_share: 0.3,
  //: A crush this deep in a door or a wing has folded the frame on its pane (m): the tempered glass goes.
  pane_m: 0.08,
  //: The reach of a hand-high contact on a tall thing: where a walker's hip and hands meet it (share of height).
  hip_share: 0.55,
});

export function createBodies(M, C, catalogue, R = null, W = null) {
  const MX = catalogue.mechanics, A = catalogue.archetypes || {}, BX = MX.bodies || {}, HX = MX.holds || {}, K = HX.constants || {};
  const VX = MX.vehicles || { classes: {}, by_model: {} }, PX = MX.person || {}, GX = MX.ground || {};
  const exact = catalogue.surfaces?.exact || {}, prefixes = Object.keys(catalogue.surfaces?.prefix || {}).sort((a, b) => b.length - a.length);

  //: The archetype a surface name is (the page's own rule: object-catalogue.mjs createCatalogue).
  function archetypeOf(surface) {
    const name = normalise(surface);
    if (A[name]) return name;
    let id = exact[name] ?? null;
    if (!id && name.endsWith("_post")) id = exact[name.slice(0, -5)] ?? null;
    if (!id) { const p = prefixes.find((q) => name.startsWith(q)); id = p ? catalogue.surfaces.prefix[p] : null; }
    return id;
  }

  // ---- what a thing is ------------------------------------------------------------------------------

  const sizeOf = (s, fallback = [0.5, 0.5, 0.5]) => { const [w, h, d] = s || fallback; return { w, h, d }; };
  //: A thing's height from its size, where it has one (a pad is no thicker than the thing).
  const size_h = (s, fallback) => (Array.isArray(s) && s[1] > 0 ? s[1] : fallback);
  const frictionOn = (sub, ground, wet = false) => { try { return M.friction(sub, ground, { wet }); } catch { return { static: 0.5, dynamic: 0.43 }; } };

  //: A vehicle's class: the one named for its model, else the first whose size it fits.
  function vehicleClass(model, dims) {
    const named = VX.by_model?.[model];
    if (named && VX.classes[named]) return { id: named, ...VX.classes[named] };
    const [, h = 1.5, l = 4.6] = dims || [];
    for (const [id, c] of Object.entries(VX.classes)) if (id !== "bicycle" && l <= c.max_length_m && h <= c.max_height_m) return { id, ...c };
    const last = Object.entries(VX.classes).filter(([id]) => id !== "bicycle").at(-1);
    return last ? { id: last[0], ...last[1] } : null;
  }

  //: One body. ``ref``: an archetype id, a surface name, "furnishing:<role>", "item:<id>",
  //: "vehicle:<model>", "person", "wall:<cladding class>", or a spec { kg, size_m, hold, substance |
  //: material, coat, form }. ``opt`` (all optional): { kg, size_m, d_m (a trunk's or pole's
  //: diameter), height_m, cladding, hold, braked, moving, dims (a vehicle's [w, h, l]), ground }.
  function body(ref, opt = {}) {
    if (ref && typeof ref === "object" && ref.__body) return ref;
    let key = typeof ref === "string" ? ref : ref?.id ?? null, entry = null, arch = null, formOf = null, spec = typeof ref === "object" && ref ? ref : {};
    const out = { __body: true, ref: key, id: key, name: spec.name ?? null, kg: null, size: null, hold: null, soft: false, flat: false, fluid: false, ground: false,
      contents_kg: 0, wall: null, vehicle: null, person: null, stats: null, not_physical: null, releases: null, drag: 0, post: null };

    if (key === "person") {
      const kg = opt.kg ?? PX.kg ?? 75, height = opt.height_m ?? PX.height_m ?? 1.75;
      Object.assign(out, { name: opt.name ?? "person", kg, size: { w: PX.width_m ?? 0.45, h: height, d: PX.depth_m ?? 0.28 }, hold: { kind: "loose", standing: true }, person: { ...PX, kg, height_m: height } });
      out.stats = C.stats({ name: out.name, substance: "muscle", form: { shape: "box", section: { b_m: 0.4, h_m: 0.1 }, span_m: 0.5, edge_r_m: 0.06, face_m2: 0.12 } }, { mass_kg: kg, fixed: false });
      return out;
    }
    if (key && key.startsWith("vehicle:")) {
      const model = key.slice(8), cls = vehicleClass(model, opt.dims);
      const own = BX[key] || {};
      const dims = opt.dims || own.size_m || BX["vehicle.car"]?.size_m || [1.84, 1.45, 4.9];
      const kg = opt.kg ?? own.kg ?? R?.harm?.vehicle?.kg?.[opt.kind] ?? cls?.kg ?? 1500;
      const hold = { ...(BX["vehicle.car"]?.hold || { kind: "wheeled", wheels: "car" }), ...(own.hold || {}), ...(opt.hold || {}) };
      if (opt.braked !== undefined) hold.braked = opt.braked;
      if (opt.moving) hold.braked = false;
      Object.assign(out, { id: key, name: opt.name ?? own.name ?? (model === "bike" ? "bicycle" : "car"), kg, size: sizeOf(dims), hold, vehicle: { model, ...cls, ...(own.crush || {}) } });
      out.stats = C.stats("vehicle.car", { mass_kg: kg, fixed: false });
      return out;
    }
    if (key && key.startsWith("item:")) {
      const id = key.slice(5), it = R?.items?.[id] || R?.fixtures?.[id];
      if (!it || typeof it !== "object") throw new Error(`unknown item ${id}`);
      return itemBody(id, it, opt);
    }
    if (key && key.startsWith("wall:") && MX.walls?.[key.slice(5)]) { opt = { ...opt, cladding: key.slice(5) }; key = "building.exterior"; }
    if (key) {
      entry = BX[key] ?? null;
      const archId = A[key] ? key : entry ? null : archetypeOf(key);
      if (archId) { arch = A[archId]; entry = BX[archId] ?? entry; out.id = archId; }
      if (!entry && key.startsWith("furnishing:")) { entry = unknownFurnishing(opt); arch = A["interior.furniture"]; }
      if (!entry && !arch) throw new Error(`no body for ${key}`);
      entry = entry || {};
      if (entry.part_of) return body(entry.part_of, opt);
      if (entry.form_of) { formOf = entry.form_of; arch = arch && arch !== A["interior.furniture"] ? arch : A[formOf] || arch; }
    } else entry = spec;
    const family = arch?.family;
    const dflt = (family && BX.defaults?.[`family:${family}`]) || (arch?.collision?.source === "ground" ? BX.defaults?.["family:ground"] : null) || {};
    const e = { ...dflt, ...entry, ...(spec === entry ? {} : spec) };
    if (e.not_physical) { out.not_physical = e.not_physical; out.name = arch?.name ?? key; return out; }
    out.name = opt.name ?? spec.name ?? e.name ?? (key && key.startsWith("furnishing:") ? key.slice(11).replace(/_/g, " ") : null) ?? arch?.name ?? key;
    out.soft = Boolean(e.soft); out.flat = Boolean(e.flat); out.fluid = Boolean(e.fluid); out.ground = Boolean(e.ground);
    out.drag = e.drag_n_s_m ?? 0; out.releases = e.releases ?? null; out.crush_pa = e.crush_kpa != null ? e.crush_kpa * 1e3 : null; out.speed = arch?.speed ?? 1;
    out.contents_kg = opt.contents_kg ?? e.contents_kg ?? 0;
    // A padded top (a seat's foam, a mattress, a pillow's fill): what gives under a weight stood on
    // it, by its stuff's stiffness (stand-on.mjs softSink) -- { substance, thick_m, modulus_pa, nu }.
    if (e.pad) { const ps = M.substance(e.pad.substance); out.pad = { substance: e.pad.substance, thick_m: Math.min(e.pad.thick_m, size_h(opt.size_m ?? e.size_m, e.pad.thick_m)), modulus_pa: ps.E, nu: ps.nu ?? 0.3 }; }
    out.hold = { ...(e.hold || (out.ground ? { kind: "built_in" } : { kind: "loose" })), ...(opt.hold || {}) };
    // Size: the instance's own where the page knows it; a trunk or pole by its diameter.
    const size = sizeOf(opt.size_m ?? e.size_m, [1, 1, 1]);
    if (opt.d_m) { size.w = size.d = opt.d_m; }
    if (opt.height_m) size.h = opt.height_m;
    out.size = size;
    // Its form: the catalogue's for the archetype (or the one it borrows), with what the entry adds.
    const formKey = formOf ?? out.id;
    const form = { ...(e.form || {}) };
    if (opt.d_m && (MX.forms?.[formKey]?.section?.d_m || form.section?.d_m)) form.section = { ...(MX.forms?.[formKey]?.section || {}), ...(form.section || {}), d_m: opt.d_m };
    const sopt = { form, fixed: false };
    if (e.substance) sopt.substance = e.substance; else if (form.substance) sopt.substance = form.substance;
    if (e.coat !== undefined) sopt.coat = e.coat;
    // A wall is its assembly; what a blow marks on it is its face and that face's coat.
    if (e.wall) {
      const cls = (e.wall_by === "cladding" && opt.cladding && MX.walls[opt.cladding] ? opt.cladding : null) ?? (MX.walls[opt.wall] ? opt.wall : null) ?? e.wall;
      out.wall = { id: cls, ...MX.walls[cls] };
      sopt.substance = out.wall.face; sopt.form = { shape: "wall", edge_r_m: 0.005, face_m2: 10, ...form };
      if (catalogue.claddings?.classes?.[cls] && MX.cladding_coats?.[cls] !== undefined) sopt.coat = MX.cladding_coats[cls];
      else if (cls === "interior_partition") sopt.coat = "exterior_latex";
    }
    // Mass: its own, or by its run, its area or its volume.
    let kg = opt.kg ?? e.kg ?? null;
    if (kg == null && e.kg_per_m) kg = e.kg_per_m * size.w;
    if (kg == null && e.kg_per_m2) kg = e.kg_per_m2 * size.w * size.d;
    if (kg == null && e.kg_per_m3) kg = e.kg_per_m3 * (e.sized_by === "trunk" ? Math.PI * size.w * size.w / 4 * size.h * 0.55 : size.w * size.h * size.d);
    if (kg == null && !out.wall && !out.ground && !out.fluid && !out.soft) kg = MX.forms?.[formKey]?.mass_kg ?? null;
    out.kg = kg;
    if (kg != null) sopt.mass_kg = kg;
    const statKey = formOf ?? (A[out.id] ? out.id : null);
    try {
      out.stats = statKey ? C.stats(statKey, sopt) : C.stats({ name: out.name, material: e.material, substance: sopt.substance, coat: sopt.coat, form }, sopt);
    } catch {
      // A thing with no form of its own (ground cover, water): what it is made of, as ground.
      const sub = sopt.substance ?? (arch ? M.ofMaterial(arch.material) : null);
      out.stats = sub ? C.stats({ name: out.name, substance: sub, form: { shape: "ground", edge_r_m: 0.005, face_m2: 1 } }, {}) : null;
    }
    if (out.stats) { out.stats.name = out.name; out.stats.fixed = out.hold.kind === "built_in"; }
    if (e.post) out.post = { ...e.post, stats: C.stats({ name: `${out.name} post`, substance: e.post.substance, form: { shape: "post", section: e.post.section, span_m: 1, edge_r_m: 0.004, face_m2: 0.1 } }, { fixed: false }) };
    out.durability = arch?.durability ?? null;
    return out;
  }

  //: A furnishing whose role the catalogue does not list: a thing of furniture's stuff, its mass by
  //: its drawn size (BX.defaults.unknown_furnishing_kg_m3: a furnished cabinet is about a tenth solid).
  function unknownFurnishing(opt) {
    const s = sizeOf(opt.size_m, [0.8, 0.8, 0.5]);
    return { kg: Math.max(2, (BX.defaults?.unknown_furnishing_kg_m3 ?? 110) * s.w * s.h * s.d), size_m: [s.w, s.h, s.d], hold: { kind: "loose" }, form_of: "interior.furniture", uncatalogued: true };
  }

  //: A city item (rules.json items) as a body: its material's substance, its weight, its size (its
  //: own ``size_m``, or from its length and weight), and, where it is a shell (``wall_m``: a plate,
  //: a bowl, a bottle), a plate of that thickness.
  function itemBody(id, it, opt = {}) {
    const material = it.material_of || "plastic", sub = M.ofMaterial(material) || "polypropylene";
    const L = Math.max(0.03, it.length_m ?? 0.2), kg = opt.kg ?? it.kg ?? 0.2;
    let size = it.size_m;
    if (!size) { const rho = M.substance(sub).rho || 900, side = Math.sqrt(Math.max(1e-6, kg / Math.max(200, Math.min(rho, 2500)) / L)); size = [L, clamp(side, 0.004, L), clamp(side, 0.004, L)]; }
    const s = sizeOf(size), big = Math.max(s.w, s.d, s.h), small = Math.min(s.w, s.h, s.d);
    const wall = it.wall_m ?? R?.handling?.materials?.[material]?.wall_m ?? null;
    const form = wall ? { shape: "panel", section: { b_m: big, h_m: wall }, span_m: big, edge_r_m: Math.max(0.001, wall / 2), face_m2: big * big * 0.6, height_m: s.h }
      : { shape: "box", section: { b_m: big, h_m: small }, span_m: big, edge_r_m: Math.max(0.002, small * 0.1), face_m2: Math.max(1e-4, s.w * s.d), height_m: s.h };
    const stats = C.stats({ name: it.name || id, substance: sub, form }, { mass_kg: kg, fixed: false });
    stats.name = it.name || id;
    const hold = it.hold === "push" ? { kind: "wheeled", wheels: "cart" } : { kind: "loose" };
    return { __body: true, ref: `item:${id}`, id: `item:${id}`, name: it.name || id, kg, size: s, hold: { ...hold, ...(opt.hold || {}) }, soft: Boolean(R?.handling?.materials?.[material]?.soft), flat: s.h <= 0.03 && Boolean(R?.handling?.materials?.[material]?.soft),
      fluid: false, ground: false, contents_kg: 0, wall: null, vehicle: null, person: null, stats, not_physical: null, releases: null, drag: 0, post: null, item: id, material, shell_m: wall, speed: 1 };
  }

  // ---- what lets go, and at what force ---------------------------------------------------------------

  const moments = (S, span) => ({ bend: S.bend_force_n * span, brk: S.break_force_n * span });

  //: The ways ``Q`` can give when pressed at ``h`` metres above its foot over ``wEng`` metres of
  //: its width, weakest first: { mode, force_n, work_j (to finish it), then: "free" | "down" |
  //: "stays", free_kg }. ``o.ground``: what it stands on.
  function gives(Q, h, wEng = 0.5, o = {}) {
    const out = [], ground = o.ground ?? "concrete";
    if (!Q || Q.not_physical || Q.ground || Q.fluid) return out;
    const H = Q.size?.h ?? 1, lever = clamp(h, 0.05, Math.max(0.05, H));
    const S = Q.stats, kind = Q.hold?.kind ?? "loose";
    const kg = (Q.kg ?? 0) + (Q.contents_kg || 0);
    // A wall: a fan of yield lines round the patch struck (yield_line), wider patches taking more.
    if (Q.wall) {
      const m = Q.wall.moment_knm_m * 1e3, rc = Math.sqrt(Math.max(0.01, wEng * BODIES.patch_m) / Math.PI), Rr = BODIES.storey_m / 2;
      const P = (4 * Math.PI * m) / (1 - clamp((2 / 3) * (rc / Rr), 0, 0.66));
      const area = Math.max(0.2, wEng) * Math.min(BODIES.storey_m, 1.6);
      out.push({ mode: "breach", force_n: P, crack_n: Q.wall.crack_share * P, work_j: Q.wall.breach_j_m2 * area, then: "free", free_kg: Q.wall.kg_m2 * area, area_m2: area, ductile: Q.wall.frame === "wood_stud" || Q.wall.frame === "steel_stud" });
      return out;
    }
    // Its own section: posts (and the posts of a fence or a rail) bend or snap at the foot; a
    // beam, a box or a pane breaks where it is struck.
    const posts = Q.post ? Math.max(1, Math.round(wEng / Q.post.every_m + 0.5)) : 1;
    const PS = Q.post ? Q.post.stats : S;
    if (PS && (PS.shape === "post" || Q.post)) {
      const span = PS.span_m ?? 1, mo = moments(PS, span);
      if (PS.ductile && Number.isFinite(mo.bend)) out.push({ mode: "bend", force_n: posts * mo.bend / lever, work_j: posts * mo.bend * (K.hinge_fold_rad ?? 1.2), then: "down", plateau: true, moment_nm: posts * mo.bend });
      else if (Number.isFinite(mo.brk)) {
        const F = posts * mo.brk / lever, k = Number.isFinite(PS.stiffness_n_m) ? PS.stiffness_n_m * (span / lever) ** 3 * posts : Infinity;
        out.push({ mode: "snap", force_n: F, work_j: Number.isFinite(k) ? (F * F) / (2 * k) : 0, then: "free", free_kg: kg });
      }
    } else if (S && Number.isFinite(S.break_force_n) && (S.shape === "panel" || S.shape === "beam" || S.shape === "round" || S.shape === "box")) {
      const brittle = !S.ductile, frac = brittle ? fractureWork(Q) : (Q.durability?.break_energy_j ?? 0);
      out.push({ mode: brittle ? (S.layers.at(-1).brittle ? "shatter" : "break") : "break", force_n: S.break_force_n, work_j: frac, then: kind === "built_in" || kind === "fastened" ? "open" : "stays", fragments: brittle });
    } else if (S && S.ductile && Number.isFinite(S.bend_force_n) && (S.shape === "panel" || S.shape === "box")) {
      // (A ductile sheet dishes in: it takes work and does not let go.)
      out.push({ mode: "dent", force_n: S.bend_force_n, work_j: Infinity, then: "stays", local: true });
    }
    // Its hold.
    if (kind === "loose" || kind === "wheeled" || kind === "hung") {
      const base = S?.layers?.at(-1)?.substance ?? "mild_steel";
      let mu;
      if (kind === "wheeled" && !Q.hold.braked) mu = WORK.rolling[Q.hold.wheels] ?? 0.03;
      else if (kind === "hung") mu = BODIES.shelf_mu;
      else mu = frictionOn(kind === "wheeled" ? "rubber_tread" : base, ground, o.wet).static;
      const slide = mu * kg * G, b = Math.max(0.02, Math.min(Q.size?.w ?? 0.5, Q.size?.d ?? 0.5));
      const tip = kg * G * (b / 2) / lever;
      // (Tall for its base and gripping the floor: it goes over before it slides.)
      const tips = tip < slide && !(kind === "wheeled" && !Q.hold.braked) && !Q.flat;
      out.push({ mode: tips ? "tip" : kind === "wheeled" && !Q.hold.braked ? "roll" : "slide", force_n: tips ? tip : slide, work_j: 0, then: "free", free_kg: kg, mu, slide_n: slide, tip_n: tip, base_m: b });
    } else if (kind === "fastened") {
      out.push({ mode: "tear_off", force_n: Q.hold.pull_n ?? 1000, work_j: 0, then: "free", free_kg: kg });
    } else if (kind === "bolted") {
      const d = (Q.hold.bolt_mm ?? 12) / 1000, T = Math.PI / 4 * (0.88 * d) ** 2 * (K.bolt_fu_mpa ?? 400) * 1e6, n = Q.hold.bolts ?? 4;
      const circle = Q.hold.circle_m ?? 0.3, Ma = (n / 2) * T * (K.bolt_lever_share ?? 0.7) * circle + (Q.kg ?? 0) * G * circle / 2, V = n * 0.6 * T;
      const F = Math.min(Ma / lever, V) * (Q.hold.breakaway ?? 1);
      out.push({ mode: "shear", force_n: F, work_j: (n / 2) * T * 0.15 * d, then: "free", free_kg: kg });
    } else if (kind === "embedded") {
      if (Q.hold.in !== "concrete" && Q.hold.in !== "paving") {
        const soil = M.substance(Q.hold.in || "soil_loam"), sd = soil.raw?.soil || { cohesion_kpa: 10, friction_deg: 30 };
        const d = Q.post ? (Q.post.section.d_m ?? Q.post.section.b_m) : Math.min(Q.size.w, Q.size.d), L = Q.hold.depth_m ?? 0.6;
        const c = sd.cohesion_kpa * 1e3, Kp = Math.tan(Math.PI / 4 + sd.friction_deg * DEG / 2) ** 2, gamma = (soil.rho || 1600) * G;
        const Lc = Math.max(0, L - 1.5 * d);
        const Hc = (9 * c * d * Lc * Lc / 4) / (lever + 1.5 * d + Lc / 2), Hf = (0.5 * gamma * d * L ** 3 * Kp) / (lever + L);
        const F = posts * (Hc + Hf);
        out.push({ mode: "pull_out", force_n: F, work_j: F * (K.plough_share ?? 0.3) * L, then: "down", plateau: true });
      }
    } else if (kind === "rooted") {
      if (Q.hold.pull_n != null) out.push({ mode: "uproot", force_n: Q.hold.pull_n, work_j: Q.hold.pull_n * 0.05, then: "free", free_kg: kg });
      else {
        const d = Math.min(Q.size.w, Q.size.d), Mr = (K.root_knm_per_m3 ?? 120) * 1e3 * d * d * (Q.hold.height_m ?? H);
        out.push({ mode: "uproot", force_n: Mr / lever, work_j: Mr * (K.root_turn_rad ?? 0.35), then: "down", plateau: true, moment_nm: Mr });
      }
    }
    return out.sort((a, b) => a.force_n - b.force_n);
  }

  //: The work of breaking a brittle thing into pieces: new crack faces at its fracture energy (a
  //: pane a hand across cracks into some eight radial pieces; each face counted twice).
  function fractureWork(Q) {
    const l = Q.stats.layers.at(-1), t = Number.isFinite(l.thickness_m) ? l.thickness_m : Math.min(Q.size.w, Q.size.h, Q.size.d);
    const span = Math.max(Q.size.w, Q.size.h, Q.size.d);
    return 2 * (l.fracture_energy_j_m2 || 10) * t * span * 8;
  }

  // ---- how each side gives under the force between them ----------------------------------------------

  //: How ``B`` takes a force on its ``zone`` over ``wObj`` metres: { energy(F), crush(F), cap }.
  //: A vehicle crushes by its class's stiffness (crash_stiffness), over the width engaged (the
  //: thing's own, and what the sheet metal beside it drags in: narrow_object); a person gives like
  //: a spring (bump); anything else by its shape's own stiffness.
  function yielding(B, zone, wObj) {
    if (B.vehicle) {
      const v = B.vehicle, [a, b] = (v[zone === "left" || zone === "right" ? "side" : zone === "rear" ? "rear" : "front"] || [50, 300]).map((x) => x * 1e3);
      const end = zone === "left" || zone === "right" ? B.size.w : B.size.d, across = zone === "left" || zone === "right" ? B.size.d : B.size.w;
      const most = BODIES.crush_share * end, N = 160, Cs = new Float64Array(N + 1), Fs = new Float64Array(N + 1), Es = new Float64Array(N + 1);
      const width = (c) => Math.min(across, wObj + BODIES.spread_m + BODIES.spread_per_m * c);
      const g0 = (a * a) / (2 * b) * width(0);   // taken up before any crush stays (the bumper's spring)
      for (let i = 0; i <= N; i += 1) {
        const c = (most * i) / N; Cs[i] = c; Fs[i] = (a + b * c) * width(c);
        Es[i] = i ? Es[i - 1] + 0.5 * (Fs[i] + Fs[i - 1]) * (c - Cs[i - 1]) : g0;
      }
      const at = (F) => { if (F <= Fs[0]) return -1; let lo = 0, hi = N; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (Fs[mid] <= F) lo = mid; else hi = mid; } return lo + (F - Fs[lo]) / Math.max(1e-9, Fs[hi] - Fs[lo]); };
      // Past the end of its crush the passenger cell takes it: ten times as stiff, and it gives little.
      const cell = 10 * b * across;
      return {
        cap: Infinity,
        energy: (F) => { const x = at(F); if (x < 0) return g0 * (F / Fs[0]) ** 2; if (F >= Fs[N]) return Es[N] + (F * F - Fs[N] * Fs[N]) / (2 * cell); const i = Math.floor(x), t = x - i; return Es[i] + t * (Es[Math.min(N, i + 1)] - Es[i]); },
        crush: (F) => { const x = at(F); if (x < 0) return 0; if (F >= Fs[N]) return most + (F - Fs[N]) / cell; const i = Math.floor(x), t = x - i; return Cs[i] + t * (Cs[Math.min(N, i + 1)] - Cs[i]); },
        width,
      };
    }
    if (B.person) {
      const k = B.person.bump?.give_n_m ?? 20000;
      return { cap: Infinity, energy: (F) => (F * F) / (2 * k), crush: (F) => F / k };
    }
    const k = B.stats && Number.isFinite(B.stats.stiffness_n_m) ? B.stats.stiffness_n_m : Infinity;
    return { cap: Infinity, energy: (F) => (Number.isFinite(k) ? (F * F) / (2 * k) : 0), crush: () => 0 };
  }

  const restitutionOf = (P, Q) => Math.max(P.stats?.restitution ?? 0.3, Q.stats?.restitution ?? 0.3);

  //: What a crush of ``c`` metres under ``F`` newtons leaves on a vehicle's ``zone``, and which of
  //: its panes go (glazing): the windscreen cracks once the crush reaches it or the thing struck
  //: stands taller than the bonnet and the crush has gone most of the bonnet's length; the
  //: tempered panes of an end or a side break when the frame folds on them.
  function vehicleMarks(B, zone, c, other) {
    const v = B.vehicle, CM = VX.crush_marks || { scratch_n: 400, dent_m: 0.012, crumple_m: 0.12 };
    const whole = c >= CM.crumple_m ? "crumpled" : c >= CM.dent_m ? "dented" : "holds";
    const glass = [];
    if (v.glass !== false) {
      if (zone === "front") {
        const tall = other && (other.size?.h ?? 0) > (v.bonnet_edge_m ?? 0.75) + 0.3 && !other.vehicle;
        if (c >= (v.glass_from_m ?? 1) || (tall && c >= 0.7 * (v.bonnet_m ?? 1.1))) glass.push({ pane: "windscreen", how: "cracked" });
      } else if (zone === "rear") { if (c >= 0.45) glass.push({ pane: "rear", how: "shattered" }); }
      else if (c >= BODIES.pane_m) glass.push({ pane: zone, how: "shattered" });
    }
    const end = zone === "left" || zone === "right" ? B.size.w : B.size.d;
    return { whole, crush_m: c, level: clamp(c / (BODIES.crush_share * end), 0, 1), glass };
  }

  // ---- two bodies meet -------------------------------------------------------------------------------

  //: ``P`` moving at ``speed_mps`` into ``Q``. ``o``: { height_m (where on Q, above its foot: P's
  //: bumper or the walker's hip by default), zone (which end of a vehicle P leads with: "front"),
  //: struck_zone (where a vehicle Q is hit: "side"), ground, wet, kind (the contact: "corner" |
  //: "edge" | "face") }. Returns { lead, struck, force_n, energy, gives, text }.
  function meet(P0, Q0, o = {}) {
    const P = body(P0), Q = body(Q0);
    const v = Math.max(0, o.speed_mps ?? 0), mP = P.kg ?? 10;
    const res = { kind: "meet", speed_mps: v, force_n: 0, lead: { name: P.name, whole: "holds", crush_m: 0, speed_after_mps: v, glass: [] },
      struck: { name: Q.name, whole: "holds", speed_after_mps: 0, moved_m: 0, tip_deg: 0, bend_deg: 0, sheds_kg: 0, fragments: null, glass: [] }, gives: [], energy: { in_j: 0.5 * mP * v * v } };
    if (Q.not_physical) { res.struck.whole = "nothing"; res.text = ""; return res; }
    // Leaves, a shrub, long grass, water: passed through against a drag, nothing struck.
    if (Q.soft || Q.fluid) {
      const depth = Math.max(0.3, Math.min(Q.size?.d ?? 1, 3)), lost = Math.min(res.energy.in_j, (Q.drag || 10) * v * depth * (P.vehicle ? 2 : 1));
      res.lead.speed_after_mps = Math.sqrt(Math.max(0, 2 * (res.energy.in_j - lost) / mP));
      res.struck.whole = "brushed"; res.energy.drag_j = lost;
      // Woody stems are run down by anything heavy enough to break them where it meets them.
      const g = gives(Q, 0.3, P.size?.w ?? 0.5, o); res.gives = g;
      if (g[0] && P.vehicle && res.energy.in_j > g[0].work_j + g[0].force_n * 0.2) res.struck.whole = "flattened";
      res.text = describe(P, Q, res);
      return res;
    }
    const zone = o.zone ?? "front", h = o.height_m ?? contactHeight(P, Q);
    // How wide a front of each is on the other: all of a wall or a run of fence, a vehicle's end or its side, else the thing's own width.
    const facing = Q.wall || Q.ground ? Infinity : Q.post ? (P.size?.w ?? 1) : Q.vehicle ? (o.struck_zone === "front" || o.struck_zone === "rear" ? Q.size.w : Q.size.d) : Math.max(0.02, Q.size?.w ?? 0.5);
    const lead = P.vehicle ? P.size.w : Math.min(P.size?.w ?? 0.5, P.size?.d ?? 0.5);
    const wEng = Math.min(lead, facing);
    const yP = yielding(P, zone, Number.isFinite(facing) ? facing : lead), yQ = yielding(Q, o.struck_zone ?? "left", lead);
    const absorb = (F) => yP.energy(F) + yQ.energy(F);
    const cap = 1e9;
    const solve = (E) => { if (absorb(cap) <= E) return cap; let lo = 0, hi = 1; while (absorb(hi) < E && hi < cap) hi *= 2; hi = Math.min(hi, cap); for (let k = 0; k < 50; k += 1) { const mid = (lo + hi) / 2; if (absorb(mid) >= E) hi = mid; else lo = mid; } return hi; };
    const G0 = gives(Q, h, wEng, o); res.gives = G0;
    // The force between them rises until the blow's energy is spent. On the way each thing Q can
    // do, weakest first, is met in turn: what only soaks work up and stays (a skin dishing in, a
    // slat breaking on a bench still bolted down) is paid for and passed; what lets Q go (it
    // slides, shears, snaps, is breached) ends it, and what is left of the motion is shared.
    const KE = res.energy.in_j;
    let F = 0, sunk = 0, freed = null, part = 0, g = null, stopped = false;
    const done = [];
    for (const x of G0) {
      if (x.force_n > cap || absorb(x.force_n) + sunk >= KE) break;
      const avail = KE - sunk - absorb(x.force_n);
      F = x.force_n;
      if (x.local) { done.push(x); continue; }   // (its work is in the contact's own dent)
      if (x.work_j > 0 && avail <= x.work_j) { g = x; part = avail / x.work_j; sunk += avail; stopped = true; break; }
      sunk += Number.isFinite(x.work_j) ? x.work_j : 0;
      done.push(x);
      if (x.then !== "stays") { g = x; part = 1; freed = x; break; }
    }
    const left = freed ? Math.max(0, KE - sunk - absorb(F)) : 0;
    if (!freed && !stopped) F = solve(Math.max(0, KE - sunk));
    // Once it has let go: what is left of P's motion is shared with what came free of Q.
    let vP = 0, vQ = 0;
    if (freed) {
      const v1 = Math.sqrt(Math.max(0, 2 * left / mP)), mq = freed.then === "free" ? Math.max(0.01, freed.free_kg ?? Q.kg ?? 1) : 0;
      if (mq > 0) {
        const e = P.vehicle ? BODIES.plastic_e : Math.min(restitutionOf(P, Q), 0.5);
        const red = (mP * mq) / (mP + mq), Edef = 0.5 * red * v1 * v1 * (1 - e * e);
        const F2 = solve(absorb(F) + Edef); F = Math.max(F, F2);
        vP = (v1 * (mP - e * mq)) / (mP + mq); vQ = (v1 * mP * (1 + e)) / (mP + mq);
      } else vP = v1;
    } else if (!stopped) {
      // Held: what the two stored as springs comes back, at most the materials' restitution.
      const stored = (Number.isFinite(Q.stats?.stiffness_n_m) ? (F * F) / (2 * Q.stats.stiffness_n_m) : 0) + (P.person ? 0.3 * yP.energy(F) : 0);
      vP = -Math.min(restitutionOf(P, Q), Math.sqrt(clamp(stored / Math.max(KE, 1e-9), 0, 1))) * v * (P.vehicle ? 0.5 : 1);
    }
    res.force_n = F; res.decel_g = F / (mP * G);
    res.lead.speed_after_mps = vP;
    const marked = (side) => Boolean(res.contact?.[side]?.layers?.some((l) => ["scratch", "cut_through", "gouge", "chip", "flaked", "crushed", "worn_through", "dent"].includes(l.kind)));
    // -- what it leaves on P
    if (P.vehicle) { Object.assign(res.lead, vehicleMarks(P, zone, yP.crush(F), Q)); if (res.lead.whole === "holds" && marked("lead")) res.lead.whole = "scratched"; }
    else if (P.person) { res.lead.whole = F >= (P.person.bump?.hurt_n ?? 3000) ? "hurt" : "holds"; res.lead.crush_m = 0; }
    // -- what it leaves on Q
    const st = res.struck;
    if (Q.vehicle) { const m = vehicleMarks(Q, o.struck_zone ?? "left", yQ.crush(F), P); st.whole = m.whole === "holds" && marked("struck") ? "scratched" : m.whole; st.crush_m = m.crush_m; st.level = m.level; st.glass = m.glass; }
    const stayed = done.filter((x) => x.then === "stays" && !x.local).at(-1);
    if (stayed) { st.whole = stayed.mode === "shatter" ? "shattered" : "broken"; st.gave = stayed.mode; if (stayed.fragments) st.fragments = { of: Q.stats?.layers?.at(-1)?.substance ?? null, kg: Q.kg ?? null }; }
    if (g && part > 0) {
      st.gave = g.mode; st.part = part;
      if (g.mode === "breach") st.whole = part >= 1 ? "breached" : g.ductile ? "bowed" : "cracked";
      else if (g.mode === "bend") { st.whole = part >= 1 ? "folded" : "bent"; st.bend_deg = part * (K.hinge_fold_rad ?? 1.2) / DEG; }
      else if (g.mode === "pull_out" || (g.mode === "uproot" && g.plateau)) { st.whole = part >= 1 ? (g.mode === "uproot" ? "uprooted" : "torn_out") : "leaning"; st.bend_deg = part * (g.mode === "uproot" ? (K.root_turn_rad ?? 0.35) / DEG : 60); }
      else if (g.mode === "snap") st.whole = "snapped";
      else if (g.mode === "shear" || g.mode === "tear_off" || g.mode === "uproot") st.whole = g.mode === "shear" ? "sheared" : g.mode === "uproot" ? "uprooted" : "torn_off";
      else if (g.mode === "shatter") st.whole = part >= 1 ? "shattered" : "cracked";
      else if (g.mode === "break") st.whole = part >= 1 ? "broken" : "cracked";
      else if (g.mode === "slide" || g.mode === "roll") st.whole = vQ > 0.05 ? (g.mode === "roll" ? "rolled" : "slid") : "nudged";
      else if (g.mode === "tip") st.whole = "rocked";
      if (g.area_m2 && part >= 1) st.hole_m2 = g.area_m2;
      if (g.fragments || g.mode === "breach") st.fragments = { of: Q.stats?.layers?.at(-1)?.substance ?? null, kg: g.mode === "breach" ? (part >= 1 ? g.free_kg : 0) : Q.kg ?? null };
    } else if (!Q.vehicle && !stayed) {
      const wall = G0.find((x) => x.mode === "breach"), dent = G0.find((x) => x.mode === "dent");
      // Held and whole: a brittle face cracks short of breaking; a ductile skin dished in is dented.
      if (wall && F >= wall.crack_n) st.whole = "cracked";
      else if (dent && F >= dent.force_n) st.whole = "dented";
      else if (marked("struck")) st.whole = "marked";
    }
    // What came free moves off: sliding to rest on its friction, or going over if it is tall.
    if (freed && freed.then === "free" && vQ > 0) {
      st.speed_after_mps = vQ;
      const kgQ = freed.free_kg ?? Q.kg ?? 1;
      const lying = G0.find((x) => x.mode === "slide" || x.mode === "tip" || x.mode === "roll");
      const mu = lying?.mu ?? frictionOn(Q.stats?.layers?.at(-1)?.substance ?? "mild_steel", o.ground ?? "concrete").dynamic;
      if (freed.mode === "breach") { st.speed_after_mps = vQ; }
      else if (freed.mode === "tip" || lying?.mode === "tip") {
        // Struck at ``h`` it turns about its far edge: over if the turning energy passes the rise
        // of its centre of mass over that edge (tipping), else it rocks up and comes back.
        const b = lying?.base_m ?? Math.min(Q.size.w, Q.size.d), hc = (Q.size.h || 1) / 2, rise = Math.hypot(b / 2, hc) - hc;
        const Erot = 0.5 * kgQ * vQ * vQ * clamp(h / Math.max(hc, 0.05), 0.2, 1.5);
        if (Erot >= kgQ * G * rise) { st.whole = "tipped"; st.tip_deg = 90; st.moved_m = (Q.size.h || 1) * 0.5; }
        else { st.whole = "rocked"; st.tip_deg = clamp(Erot / Math.max(1e-6, kgQ * G * b / 2), 0, 1) / DEG; st.speed_after_mps = 0; }
      } else {
        st.moved_m = (vQ * vQ) / (2 * Math.max(0.005, mu * 0.85) * G);
        if (st.whole === "holds") st.whole = st.moved_m > 0.02 ? "slid" : "nudged";
      }
    }
    // Loose things on it: the blow jerks it out from under them. They slide on it as far as
    // their friction lets the jerk take them, dv^2 / (2 mu g); the ones that far from the edge or
    // nearer go over it. All of them if it goes over itself.
    if (Q.contents_kg > 0) {
      const all = ["tipped", "sheared", "torn_off", "folded", "torn_out", "snapped"].includes(st.whole);
      const dv = (mP * Math.abs(v - Math.max(0, vP))) / Math.max(1, (Q.kg ?? 1) + Q.contents_kg);
      const slip = (dv * dv) / (2 * BODIES.shelf_mu * G);
      const share = all ? 1 : BODIES.shelf_edge_share * clamp((slip - BODIES.shelf_margin_m) / BODIES.shelf_depth_m, 0, 1);
      if (share > 0) st.sheds_kg = share * Q.contents_kg;
    }
    if (Q.releases && ["sheared", "snapped", "torn_off", "folded"].includes(st.whole)) st.releases = Q.releases;
    res.energy.left_j = 0.5 * mP * vP * vP + 0.5 * (freed?.free_kg ?? 0) * vQ * vQ;
    res.energy.crush_j = yP.energy(F) + yQ.energy(F);
    res.text = describe(P, Q, res);
    return res;
  }

  //: Where on ``Q`` the leading part of ``P`` meets it (m above Q's foot).
  function contactHeight(P, Q) {
    const top = Q.size?.h ?? 1;
    const lead = P.vehicle ? (P.vehicle.bumper_m ?? 0.5) : P.person ? BODIES.hip_share * P.size.h : (P.size?.h ?? 0.5) / 2;
    return clamp(Math.min(lead, top), 0.05, Math.max(0.05, top));
  }

  // ---- on foot ---------------------------------------------------------------------------------------

  //: Someone walking (or running) at ``speed_mps`` into ``Q``. ``o``: { strength (0-100), kg,
  //: height_m, pushing (they lean on it and keep pushing), ground, wet, shoe }. Returns
  //: { pass, slow (the share of their pace they keep), struck, push_n, need_n, text }.
  //:   trodden: underfoot and flat (leaves, a rug) -- crushed or not;
  //:   stepped_over: low enough to step over (a kerb-high thing);  kicked: small and loose, sent on;
  //:   brushed: soft, pushed through;  wade: water;
  //:   shoved: knocked along or over without breaking stride;  pushed: moved, with effort;
  //:   blocked: it stops them (and may rock, shed something, or be marked).
  function walkInto(Q0, o = {}) {
    const Q = body(Q0), person = body("person", { kg: o.kg, height_m: o.height_m });
    const v = Math.max(0, o.speed_mps ?? 1.4), PD = person.person;
    const out = { pass: "free", slow: 1, struck: { name: Q.name, whole: "holds" }, push_n: 0, need_n: 0, text: "" };
    if (Q.not_physical) return out;
    if (Q.fluid) { out.pass = "wade"; out.slow = 0.5; out.text = "into the water"; return out; }
    if (Q.ground) { out.pass = "trodden"; return out; }
    const step = o.step_m ?? PD.step_m ?? 0.2, weight = person.kg * G;
    const shoe = o.shoe ?? "shoe_rubber", ground = o.ground ?? "concrete";
    const capN = W ? W.pushCapacity({ pusher_kg: person.kg, strength: o.strength ?? 50, shoe, ground, wet: o.wet }).n : Math.min(300 + 2 * (o.strength ?? 50), frictionOn(shoe, ground, o.wet).static * weight);
    out.push_n = capN;
    // Underfoot: flat, or no higher than a step.
    if (Q.flat || (Q.size?.h ?? 1) <= step) {
      const kg = Q.kg ?? 0.1, sub = Q.stats?.layers?.at(-1);
      const small = kg <= (PD.kick_kg ?? 4) * 2 && (Q.hold.kind === "loose" || Q.hold.kind === "wheeled") && !Q.flat && (Q.size.h >= 0.015);
      if (small) {
        // A foot meets it: the leg's mass at a walking foot's speed, shared with the thing's.
        const mk = PD.kick_kg ?? 4, vk = (PD.kick_speed ?? 1.6) * (v / 1.4), e = Math.min(0.5, Q.stats?.restitution ?? 0.3);
        const vq = (vk * mk * (1 + e)) / (mk + kg), mu = frictionOn(sub?.substance ?? "polypropylene", ground, o.wet).dynamic;
        const round = Q.stats?.shape === "round";
        out.pass = "kicked"; out.slow = clamp(1 - kg / (mk * 6), 0.7, 1);
        out.struck = { name: Q.name, whole: "slid", speed_after_mps: vq, moved_m: (vq * vq) / (2 * Math.max(0.02, round ? 0.08 : mu) * G) };
        // Trodden on rather than met square: a stick snaps if the body's weight is past what its section carries.
        if (round && Q.stats.break_force_n < weight) { out.pass = "trodden"; out.struck = { name: Q.name, whole: "snapped" }; out.slow = 1; }
        out.text = describeWalk(Q, out);
        return out;
      }
      // Trodden on: crushed where the sole's pressure passes what the stuff carries.
      const p = weight / (PD.sole_m2 ?? 0.012), strong = Q.crush_pa != null ? Q.crush_pa : sub ? Math.min(sub.hardness_pa ?? Infinity, Number.isFinite(sub.yield_pa) ? sub.yield_pa * 3 : Infinity, sub.strength_pa ? sub.strength_pa * 3 : Infinity) : Infinity;
      out.pass = Q.flat ? "trodden" : "stepped_over";
      if (Q.flat && Number.isFinite(strong) && p >= strong) out.struck = { name: Q.name, whole: "crushed" };
      else if (!Q.flat && Q.stats && Number.isFinite(Q.stats.break_force_n) && Q.stats.break_force_n < weight && Q.stats.shape === "round") { out.pass = "trodden"; out.struck = { name: Q.name, whole: "snapped" }; }
      out.text = describeWalk(Q, out);
      return out;
    }
    if (Q.soft) {
      // Pushed through against its drag: the pace kept is what the push left over covers.
      const drag = (Q.drag || 10) * v;
      out.pass = "brushed"; out.slow = clamp(Math.min(Q.speed ?? 1, 1 - drag / Math.max(1, capN)), 0.25, 1);
      out.struck = { name: Q.name, whole: "brushed" };
      out.text = describeWalk(Q, out);
      return out;
    }
    // At body height: a bump, with part of the body's mass behind it (bump).
    const bump = { ...person, kg: person.kg * (PD.bump?.mass_share ?? 0.4) };
    const h = Math.min(BODIES.hip_share * person.size.h, 0.6 * (Q.size?.h ?? 1));
    const r = meet(bump, Q, { speed_mps: v, height_m: h, ground, wet: o.wet, kind: "face", no_marks: true });
    const g = r.gives.find((x) => x.then === "free" && ["slide", "roll", "tip", "tear_off", "uproot"].includes(x.mode)) ?? null;
    // (A bump marks nothing a hand would not: what shows on it is what gave, not the touch.)
    if (r.struck.whole === "marked") r.struck.whole = "holds";
    const first = r.gives[0] ?? null;
    out.struck = r.struck; out.force_n = r.force_n; out.need_n = g?.force_n ?? first?.force_n ?? Infinity; out.hurt = r.lead.whole === "hurt";
    const easy = (PD.bump?.easy_share ?? 0.25) * capN;
    const moved = ["slid", "rolled", "tipped", "nudged", "torn_off", "uprooted", "rocked"].includes(r.struck.whole) && (r.struck.moved_m > 0.01 || r.struck.whole === "tipped" || r.struck.whole === "torn_off");
    if (g && g.force_n <= easy && moved) { out.pass = "shoved"; out.slow = clamp(1 - g.force_n / capN, 0.5, 1); }
    else if (g && g.force_n <= 0.6 * capN) {
      // It can be kept moving, leaning on it: slowly, by what the push has left over its resistance.
      out.pass = "pushed"; out.slow = clamp(0.5 * (1 - g.force_n / capN), 0.08, 0.5);
    } else if (g && g.force_n <= capN) {
      // Only a full shove shifts it, a little at a time.
      out.pass = o.pushing ? "pushed" : "blocked"; out.slow = o.pushing ? 0.05 : 0; out.can_push = true;
    } else {
      out.pass = "blocked"; out.slow = 0;
      // On springs or tyres it rocks under a push even where it will not move.
      if (Q.hold?.sway_n_m) out.struck = { ...out.struck, sway_m: capN / Q.hold.sway_n_m, whole: ["holds", "marked", "nudged"].includes(out.struck.whole) ? "rocked" : out.struck.whole };
    }
    out.text = describeWalk(Q, out);
    return out;
  }

  // ---- let go of, or thrown ---------------------------------------------------------------------------

  //: ``item`` (a body) landing on ``onto`` after falling ``height_m`` (or at ``speed_mps``): what
  //: becomes of each. Brittle shells shatter when what is left after the breaking force is past
  //: their fracture work; tough things dent or bounce. { whole, onto, speed_mps, bounce_mps, text }.
  function drop(item0, onto0, o = {}) {
    const P = body(item0), Q = body(onto0);
    let v = o.speed_mps ?? Math.sqrt(2 * G * Math.max(0, o.height_m ?? 1));
    // A soft thing under it (carpet, rubber, turf) beds its whole face in and gives like a spring,
    // k = 2 E* a, as far as its thickness lets it: what that takes up never reaches the item.
    const top = Q.stats.layers[0], Esoft = top.modulus_pa / (1 - (top.nu ?? 0.3) ** 2);
    let cushion_j = 0;
    if (Esoft < 1e8 && Number.isFinite(P.stats.break_force_n)) {
      const a = clamp(Math.sqrt(P.stats.face_m2 / Math.PI), 0.005, 0.15), k = 2 * Esoft * a, Fb = P.stats.break_force_n;
      const deep = Q.flat ? 0.7 * (Q.size?.h ?? 0.01) : Infinity, d = Math.min(Fb / k, deep);
      cushion_j = 0.5 * k * d * d;
      const KE = 0.5 * (P.kg ?? 0.2) * v * v;
      if (KE <= cushion_j) return { whole: "holds", onto: "holds", speed_mps: v, energy_j: KE, force_n: Math.sqrt(2 * KE * k), bounce_mps: 0.3 * v, cushion_j: KE, breaks_to: null, text: `The ${String(P.name).toLowerCase()} lands on the ${String(Q.name).toLowerCase()}.` };
      v = Math.sqrt(2 * (KE - cushion_j) / (P.kg ?? 0.2));
    }
    // (A shell lands on its rim or its edge, a lump on a corner: where the stress is.)
    const r = C.impact(P.stats, { ...Q.stats, fixed: true }, { speed_mps: v, kind: o.kind ?? "corner", mass_kg: P.kg });
    const brittle = P.stats.layers.at(-1).brittle;
    let whole = r.lead_whole === "holds" ? "holds" : r.lead_whole;
    if (brittle && (whole === "cracked" || whole === "broken" || whole === "wrecked")) {
      const springs = Number.isFinite(P.stats.stiffness_n_m) ? (r.force_n * r.force_n) / (2 * P.stats.stiffness_n_m) : 0;
      whole = r.energy_j - springs >= fractureWork(P) ? "shattered" : "cracked";
    }
    const chipped = whole === "holds" && r.contact.lead.layers.some((l) => l.kind === "chip");
    if (chipped) whole = "chipped";
    const out = { whole, onto: r.struck_whole, speed_mps: v, energy_j: r.energy_j, force_n: r.force_n, bounce_mps: whole === "shattered" ? 0 : Math.abs(r.speed_after_mps), marks: r.contact,
      breaks_to: whole === "shattered" || whole === "cracked" ? (R?.handling?.materials?.[P.material]?.breaks_to ?? null) : null };
    const n = String(P.name).toLowerCase(), on = String(Q.name).toLowerCase();
    out.text = whole === "shattered" ? `The ${n} shatters on the ${on}.` : whole === "cracked" ? `The ${n} cracks on the ${on}.` : whole === "chipped" ? `The ${n} chips on the ${on}.` : whole === "dented" || whole === "bent" ? `The ${n} is dented.` : `The ${n} lands on the ${on}${out.bounce_mps > 0.6 ? " and bounces" : ""}.`;
    return out;
  }

  // ---- the ground --------------------------------------------------------------------------------------

  //: What the ground is under a surface name, and what a hand can take from it: { surface,
  //: archetype, material, substance, name, loose_depth_m, takes: [{ item, kg, verb, needs, leaves }] }.
  //: Null for a surface that is not ground or ground cover.
  function ground(surface) {
    const name = normalise(surface);
    let kind = GX.by_surface?.[name] ?? null;
    if (!kind) { const p = Object.keys(GX.by_surface || {}).filter((q) => q.endsWith(":") && name.startsWith(q)).sort((a, b) => b.length - a.length)[0]; if (p) kind = GX.by_surface[p]; }
    const archId = archetypeOf(name), arch = archId ? A[archId] : null;
    if (!kind && arch) kind = GX[arch.material] ? arch.material : null;
    if (!kind || !GX[kind]) return null;
    const g = GX[kind];
    return { surface: name, archetype: archId, material: arch?.material ?? kind, kind, substance: g.substance, name: arch?.name ?? kind, loose_depth_m: g.loose_depth_m ?? 0,
      takes: (g.takes || []).map((t) => ({ ...t })) };
  }

  // ---- words -------------------------------------------------------------------------------------------

  const WHOLE = { scratched: "is scratched", dented: "is dented", crumpled: "is crumpled", bent: "is bent over", folded: "is folded flat", leaning: "is left leaning", torn_out: "is torn out of the ground", uprooted: "is uprooted",
    snapped: "snaps", sheared: "shears off at its base", torn_off: "is torn off", breached: "is broken through", bowed: "is bowed in", cracked: "is cracked", shattered: "shatters", broken: "breaks", slid: "is knocked along",
    rolled: "rolls away", nudged: "is nudged", tipped: "goes over", rocked: "rocks", flattened: "is flattened", brushed: "gives way" };
  function describe(P, Q, r) {
    const p = String(P.name).toLowerCase(), q = String(Q.name).toLowerCase(), bits = [];
    const st = r.struck, ld = r.lead;
    if (WHOLE[st.whole]) bits.push(`The ${q} ${WHOLE[st.whole]}${st.bend_deg ? ` (${Math.round(st.bend_deg)}°)` : ""}${st.moved_m > 0.05 ? `, ${st.moved_m < 1 ? `${Math.round(st.moved_m * 100)} cm` : `${st.moved_m.toFixed(1)} m`}` : ""}.`);
    else bits.push(`The ${q} holds.`);
    if (st.sheds_kg > 0) bits.push("Things fall off it.");
    if (st.releases) bits.push(st.releases === "water" ? "Water bursts from the main." : `It lets out ${st.releases}.`);
    if (WHOLE[ld.whole]) bits.push(`The ${p} ${WHOLE[ld.whole]}${ld.crush_m >= 0.02 ? `, pushed in ${Math.round(ld.crush_m * 100)} cm` : ""}.`);
    for (const gl of [...(ld.glass || [])]) bits.push(gl.how === "cracked" ? "Its windscreen cracks." : `Its ${gl.pane} glass breaks.`);
    if (Math.abs(ld.speed_after_mps) < 0.05 * r.speed_mps) bits.push(`The ${p} stops.`);
    else if (ld.speed_after_mps > 0) bits.push(`The ${p} goes on at ${Math.round(ld.speed_after_mps * 2.237)} mph.`);
    return bits.join(" ");
  }
  function describeWalk(Q, r) {
    const q = String(Q.name).toLowerCase(), s = r.struck || {};
    switch (r.pass) {
      case "trodden": return s.whole === "crushed" ? `The ${q} crunches underfoot.` : s.whole === "snapped" ? `The ${q} snaps underfoot.` : "";
      case "stepped_over": return "";
      case "kicked": return `You kick the ${q} ${s.moved_m >= 1 ? `${s.moved_m.toFixed(1)} m` : "aside"}.`;
      case "brushed": return r.slow < 0.8 ? `You push through the ${q}.` : "";
      case "shoved": return s.whole === "tipped" ? `You knock the ${q} over.` : `You knock the ${q} ${s.moved_m >= 0.1 ? `${Math.round(s.moved_m * 100)} cm ` : ""}aside.`;
      case "pushed": return `The ${q} shifts as you push.`;
      default: {
        const more = s.sheds_kg > 0 ? " Something falls off it." : s.whole === "rocked" ? ` It rocks${s.sway_m ? ` ${Math.max(1, Math.round(s.sway_m * 1000))} mm on its springs` : ""}.` : "";
        return `${r.can_push ? `The ${q} is heavy: lean into it to shift it.` : `The ${q} stops you.`}${more}`;
      }
    }
  }

  return { body, gives, meet, walkInto, drop, ground, archetypeOf, vehicleClass, yielding, laws: BODIES };
}
