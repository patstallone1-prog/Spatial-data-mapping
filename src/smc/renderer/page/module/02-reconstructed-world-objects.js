// ---- reconstructed world objects (smc.world) ----
//
// Everything else on this page is drawn from a *kind*: a kerb from a road's width, a bench from
// four boxes, a corner from a corner rule. What follows is drawn from measured shape. The page
// is told the geometry -- a path and the section swept along it, or triangles per level of
// detail -- and chooses no model. Where one of these stands, the page's own model of the same
// thing is not drawn (worldClaims), so the two never sit one on top of the other; everywhere
// else the old drawing carries on as the fallback it now is.
const WORLD_OBJECT_MATERIALS = {
  concrete: { color: 0xb4b3ad, roughness: 0.9 },
  granite: { color: 0xbdb8b0, roughness: 0.7 },
  stone: { color: 0xc9c1b2, roughness: 0.82 },
  wood: { color: 0x8a6a4a, roughness: 0.78 },
  metal: { color: 0x5d6166, roughness: 0.5, metalness: 0.45 },
  glass: { color: 0x9fb4c2, roughness: 0.12, metalness: 0.25 },
  wall: { color: 0xcfc6b8, roughness: 0.86 },
  trim: { color: 0xe6e1d8, roughness: 0.8 },
  roof: { color: 0x7a7470, roughness: 0.9 },
  door: { color: 0x5b4636, roughness: 0.7 },
  rail: { color: 0x3c3f43, roughness: 0.55, metalness: 0.4 },
};
const WORLD_MATERIAL_CACHE = new Map();
function worldObjectMaterial(name) {
  let material = WORLD_MATERIAL_CACHE.get(name);
  if (!material) {
    material = new THREE.MeshStandardMaterial(WORLD_OBJECT_MATERIALS[name] || WORLD_OBJECT_MATERIALS.concrete);
    WORLD_MATERIAL_CACHE.set(name, material);
  }
  return material;
}

//: Metres per degree at a latitude -- the same formulae smc.world.compile writes with, so a
//: vertex lands where the canonical object put it.
function worldMetresPerDegree(lat) {
  const r = lat * Math.PI / 180;
  return [111412.84 * Math.cos(r), 111132.954 - 559.822 * Math.cos(2 * r)];
}
function worldLocalToPage(anchor, east, north) {
  const [perLon, perLat] = worldMetresPerDegree(anchor[1]);
  const [x, y] = xy(anchor[0] + east / perLon, anchor[1] + north / perLat);
  return [x, -y];
}

//: A section swept along a path, exactly as smc.geometry.extrusion.SplineExtrusion sweeps it:
//: mitred at every vertex, bevel-limited, inner offsets that would fold pulled together, one
//: strip per section edge (so a kerb's face and top keep their own normals) and a hard seam at
//: every break (so a sharp corner stays sharp). Local metres in, local metres out.
const WORLD_MITER_LIMIT = 4.0;
function sweepGeometryLocal(path, breaks, closedPath, profile, closedProfile, caps) {
  const n = path.length, count = profile.length;
  const d = [];
  for (let k = 0; k < n - 1; k += 1) {
    const dx = path[k + 1][0] - path[k][0], dy = path[k + 1][1] - path[k][1];
    const len = Math.hypot(dx, dy);
    d.push(len > 0 ? [dx / len, dy / len] : (k ? d[k - 1] : [1, 0]));
  }
  const left = d.map(([dx, dy]) => [-dy, dx]);
  const miter = new Array(n), scale = new Array(n).fill(1);
  miter[0] = left[0];
  miter[n - 1] = left[n - 2];
  for (let i = 1; i < n - 1; i += 1) {
    let mx = left[i - 1][0] + left[i][0], my = left[i - 1][1] + left[i][1];
    const norm = Math.hypot(mx, my);
    if (norm < 1e-9) { miter[i] = left[i]; continue; }
    mx /= norm; my /= norm;
    miter[i] = [mx, my];
    scale[i] = Math.min(1 / Math.max(mx * left[i][0] + my * left[i][1], 1e-6), WORLD_MITER_LIMIT);
  }
  const closed = closedPath && n > 2 && path[0][0] === path[n - 1][0] && path[0][1] === path[n - 1][1];
  if (closed) {
    let mx = left[n - 2][0] + left[0][0], my = left[n - 2][1] + left[0][1];
    const norm = Math.max(Math.hypot(mx, my), 1e-9);
    mx /= norm; my /= norm;
    miter[0] = miter[n - 1] = [mx, my];
    scale[0] = scale[n - 1] = Math.min(1 / Math.max(mx * left[0][0] + my * left[0][1], 1e-6), WORLD_MITER_LIMIT);
  }
  // rings[i][k] = [east, north, up]
  const rings = [];
  for (let i = 0; i < n; i += 1) {
    const ring = [];
    for (let k = 0; k < count; k += 1) {
      const lateral = profile[k][0] * scale[i];
      ring.push([path[i][0] + lateral * miter[i][0], path[i][1] + lateral * miter[i][1], (path[i][2] || 0) + profile[k][1]]);
    }
    rings.push(ring);
  }
  for (let k = 0; k < count; k += 1) {        // unfold, as smc.geometry.extrusion._unfold
    for (let round = 0; round < 8; round += 1) {
      let moved = false;
      for (let i = 0; i < n - 1; i += 1) {
        const ox = rings[i + 1][k][0] - rings[i][k][0], oy = rings[i + 1][k][1] - rings[i][k][1];
        const px = path[i + 1][0] - path[i][0], py = path[i + 1][1] - path[i][1];
        if (ox * px + oy * py < 0) {
          const mx = (rings[i][k][0] + rings[i + 1][k][0]) / 2, my = (rings[i][k][1] + rings[i + 1][k][1]) / 2;
          rings[i][k][0] = rings[i + 1][k][0] = mx;
          rings[i][k][1] = rings[i + 1][k][1] = my;
          moved = true;
        }
      }
      if (!moved) break;
    }
  }
  const edges = [];
  for (let k = 0; k < count - 1; k += 1) edges.push([k, k + 1]);
  if (closedProfile) edges.push([count - 1, 0]);
  const cuts = [0, ...breaks.filter((b) => b > 0 && b < n - 1), n - 1];
  // Metres along the path and round the section, for a surface laid by them (uv, in metres).
  const along = [0], round = [0];
  for (let i = 1; i < n; i += 1) along.push(along[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
  for (let k = 1; k < count; k += 1) round.push(round[k - 1] + Math.hypot(profile[k][0] - profile[k - 1][0], profile[k][1] - profile[k - 1][1]));
  const vertices = [], index = [], uv = [];
  for (let c = 0; c < cuts.length - 1; c += 1) {
    const a = cuts[c], b = cuts[c + 1], m = b - a + 1;
    for (const [k0, k1] of edges) {
      const base = vertices.length / 3;
      for (let i = a; i <= b; i += 1) { vertices.push(...rings[i][k0]); uv.push(along[i], round[k0]); }
      for (let i = a; i <= b; i += 1) { vertices.push(...rings[i][k1]); uv.push(along[i], k1 ? round[k1] : round[count - 1] + Math.hypot(profile[0][0] - profile[count - 1][0], profile[0][1] - profile[count - 1][1])); }
      for (let i = 0; i < m - 1; i += 1) {
        const A = base + i, B = base + m + i, C = base + m + i + 1, D = base + i + 1;
        index.push(A, B, C, A, C, D);
      }
    }
  }
  if (caps && closedProfile) {
    const tris = earClip(profile);
    for (const [ring, flip] of [[rings[0], true], [rings[n - 1], false]]) {
      const base = vertices.length / 3;
      for (const p of ring) { vertices.push(...p); uv.push(p[0], p[2]); }
      for (const [i0, i1, i2] of tris) index.push(...(flip ? [base + i2, base + i1, base + i0] : [base + i0, base + i1, base + i2]));
    }
  }
  return { vertices, index, uv };
}

//: A surveyed curb's section as San Francisco's standard curb is drawn (KERB_PROFILE, module
//: 05): from the toe at the gutter, the face battered back one in four, the nose rounded, the
//: top out to the measured back. Its height, its back and which way it faces are the survey's;
//: its section was a toe, a 15 mm lean and a square corner. Same order (toe first or last) as
//: the section given, so its faces keep facing out.
function sfCurbSection(profile) {
  if (!profile || profile.length < 3) return profile;
  const toeFirst = Math.abs(profile[0][1]) < Math.abs(profile[profile.length - 1][1]);
  const ordered = toeFirst ? profile : [...profile].reverse();
  const toe = ordered[0], back = ordered[ordered.length - 1], height = back[1] - toe[1];
  if (!(height > 0.03)) return profile;
  const s = Math.sign(back[0] - toe[0]) || -1;
  const r = Math.min(KERB_PROFILE.nose * 1.2, height * 0.4), b = KERB_PROFILE.batter;
  // The corner where the battered face would meet the top, and the nose rounded into it.
  const corner = [toe[0] + s * b * height, back[1]];
  const fl = Math.hypot(b, 1), f = [s * b / fl, 1 / fl];
  const p1 = [corner[0] - f[0] * r, corner[1] - f[1] * r], p2 = [corner[0] + s * r, corner[1]];
  const out = [[toe[0], toe[1]], p1];
  for (let k = 1; k < KERB_PROFILE.noseSteps; k += 1) {
    const t = k / KERB_PROFILE.noseSteps, u = 1 - t;
    out.push([u * u * p1[0] + 2 * u * t * corner[0] + t * t * p2[0], u * u * p1[1] + 2 * u * t * corner[1] + t * t * p2[1]]);
  }
  out.push(p2);
  if (Math.abs(back[0] - toe[0]) > Math.abs(p2[0] - toe[0]) + 0.01) out.push([back[0], back[1]]);
  return toeFirst ? out : out.reverse();
}

function earClip(polygon) {
  // Ear clipping for a simple polygon, as smc.geometry.extrusion.triangulate_polygon.
  const pts = polygon;
  let area = 0;
  for (let i = 0; i < pts.length; i += 1) {
    const j = (i + 1) % pts.length;
    area += pts[i][0] * pts[j][1] - pts[j][0] * pts[i][1];
  }
  const idx = pts.map((_, i) => i);
  if (area < 0) idx.reverse();
  const tris = [];
  const inside = (p, a, b, c) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) >= 0
    && (c[0] - b[0]) * (p[1] - b[1]) - (c[1] - b[1]) * (p[0] - b[0]) >= 0
    && (a[0] - c[0]) * (p[1] - c[1]) - (a[1] - c[1]) * (p[0] - c[0]) >= 0;
  let guard = 0;
  while (idx.length > 3 && guard < 10000) {
    guard += 1;
    let clipped = false;
    for (let k = 0; k < idx.length; k += 1) {
      const i0 = idx[(k - 1 + idx.length) % idx.length], i1 = idx[k], i2 = idx[(k + 1) % idx.length];
      const a = pts[i0], b = pts[i1], c = pts[i2];
      if ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) <= 1e-12) continue;
      if (idx.some((j) => j !== i0 && j !== i1 && j !== i2 && inside(pts[j], a, b, c))) continue;
      tris.push(area >= 0 ? [i0, i1, i2] : [i2, i1, i0]);
      idx.splice(k, 1);
      clipped = true;
      break;
    }
    if (!clipped) break;
  }
  if (idx.length === 3) tris.push(area >= 0 ? [idx[0], idx[1], idx[2]] : [idx[2], idx[1], idx[0]]);
  return tris;
}

//: The swept level the page draws. Level 1 is the path to a centimetre: the finest level's
//: detail below that is invisible at street distance, and merged street geometry is culled by
//: distance as a whole rather than switched per object.
function worldSweepLevel(lods) {
  return lods.find((l) => l.level === 1) || lods.reduce((a, b) => (b.level > a.level ? b : a));
}
function worldSweepLocal(record) {
  const level = worldSweepLevel(record.sweep.lods);
  const path = [];
  for (let i = 0; i < level.path.length; i += 2) path.push([level.path[i] / 1000, level.path[i + 1] / 1000, 0]);
  const profile = [];
  for (let i = 0; i < record.sweep.profile.length; i += 2) profile.push([record.sweep.profile[i] / 1000, record.sweep.profile[i + 1] / 1000]);
  // A kerb's height follows the page's kerb rule: when every kerb is drawn at one height
  // (KERB_RENDER_UNIFORM), a reconstructed kerb is too. Its measured height is kept in the
  // canonical object either way; this is a drawing decision, not a measurement.
  const height = record.sweep.params && record.sweep.params.height;
  if (record.type === "curb" && height && height.value > 0 && typeof KERB_RENDER_UNIFORM !== "undefined" && KERB_RENDER_UNIFORM) {
    const k = renderedKerbHeight(null) / height.value;
    for (const p of profile) p[1] *= k;
  }
  const swept = sweepGeometryLocal(path, level.breaks || [], !!level.closed, profile, !!record.sweep.closed_profile, !!record.sweep.caps);
  swept.profile = profile;
  return swept;
}

//: What each reconstructed object stands in for. A kerb claims the stretch of kerb line within
//: reach of it and running its way; a bench or a post claims a disc. The page's own drawing
//: of the same thing is left out there.
//:
//: Only what is drawn claims anything. The swept kerbs are not drawn (module 18 says why), and
//: while their claims stood the page's own kerb was taken out wherever the linework ran -- 57%
//: of the Marina's walk edges (2026-12-04) had no kerb face at all, the walk's top ending in
//: the air over the road.
const WORLD_KERB_DRAWN = false;
const WORLD_CLAIM_CELL_M = 10;
const WORLD_CLAIM_ALIGN_COS = Math.cos(35 * Math.PI / 180);
let WORLD_CLAIMS = null;
function worldClaims() {
  if (WORLD_CLAIMS) return WORLD_CLAIMS;
  const lines = new Map(), points = [];
  for (const record of (WORLD_OBJECTS.objects || [])) {
    const claim = record.claim;
    if (!claim) continue;
    if (record.type === "curb" && !WORLD_KERB_DRAWN) continue;
    if (claim.along === "sweep" && record.sweep) {
      // The claimed line is the swept path itself, in the object's local metres.
      const path = worldSweepLevel(record.sweep.lods).path;
      const pts = [];
      for (let i = 0; i < path.length; i += 2) pts.push(worldLocalToPage(record.anchor, path[i] / 1000, path[i + 1] / 1000));
      for (let i = 0; i < pts.length - 1; i += 1) {
        const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
        const seg = { ax, az, bx, bz, reach: claim.reach_m, kind: claim.kind };
        const x0 = Math.floor((Math.min(ax, bx) - claim.reach_m) / WORLD_CLAIM_CELL_M);
        const x1 = Math.floor((Math.max(ax, bx) + claim.reach_m) / WORLD_CLAIM_CELL_M);
        const z0 = Math.floor((Math.min(az, bz) - claim.reach_m) / WORLD_CLAIM_CELL_M);
        const z1 = Math.floor((Math.max(az, bz) + claim.reach_m) / WORLD_CLAIM_CELL_M);
        for (let cx = x0; cx <= x1; cx += 1) for (let cz = z0; cz <= z1; cz += 1) {
          const key = `${cx}:${cz}`;
          if (!lines.has(key)) lines.set(key, []);
          lines.get(key).push(seg);
        }
      }
    } else if (claim.point) {
      const [x, y] = xy(claim.point[0], claim.point[1]);
      points.push({ x, z: -y, reach: claim.reach_m, kind: claim.kind });
    }
  }
  return (WORLD_CLAIMS = { lines, points });
}
function kerbClaimedAt(x, z, dx, dz) {
  const segs = worldClaims().lines.get(`${Math.floor(x / WORLD_CLAIM_CELL_M)}:${Math.floor(z / WORLD_CLAIM_CELL_M)}`);
  if (!segs) return false;
  for (const s of segs) {
    const sx = s.bx - s.ax, sz = s.bz - s.az, len2 = sx * sx + sz * sz;
    if (!(len2 > 0)) continue;
    const t = Math.max(0, Math.min(1, ((x - s.ax) * sx + (z - s.az) * sz) / len2));
    const ex = s.ax + t * sx - x, ez = s.az + t * sz - z;
    if (ex * ex + ez * ez > s.reach * s.reach) continue;
    const len = Math.sqrt(len2);
    if (Math.abs((sx * dx + sz * dz) / len) >= WORLD_CLAIM_ALIGN_COS) return true;
  }
  return false;
}
//: A kerb line with the stretches a reconstructed kerb has claimed taken out of it. With no
//: reconstructed objects on the page it is the line it was given, untouched.
function unclaimedKerbRuns(points) {
  if (!worldClaims().lines.size || points.length < 2) return [points];
  const dense = [points[0]];
  for (let i = 1; i < points.length; i += 1) {
    const [ax, ay] = xy(points[i - 1][0], points[i - 1][1]), [bx, by] = xy(points[i][0], points[i][1]);
    const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 1.0));
    for (let s = 1; s <= steps; s += 1) dense.push(lerpLonLat(points[i - 1], points[i], s / steps));
  }
  const page = dense.map(([lon, lat]) => { const [x, y] = xy(lon, lat); return [x, -y]; });
  const claimed = page.map(([x, z], i) => {
    const j = Math.min(i, page.length - 2);
    const dx = page[j + 1][0] - page[j][0], dz = page[j + 1][1] - page[j][1];
    const len = Math.hypot(dx, dz) || 1;
    return kerbClaimedAt(x, z, dx / len, dz / len);
  });
  const runs = [];
  let run = [];
  for (let i = 0; i < dense.length; i += 1) {
    if (claimed[i]) { if (run.length >= 2) runs.push(run); run = []; continue; }
    run.push(dense[i]);
  }
  if (run.length >= 2) runs.push(run);
  return runs;
}
function furnitureClaimedAt(x, z, kind) {
  for (const p of worldClaims().points) {
    if (p.kind === kind && Math.hypot(p.x - x, p.z - z) <= p.reach) return true;
  }
  return false;
}

// A procedural sky, generated once into an environment map. Without one, a metallic material
// reflects nothing and renders black -- which is why "make it look like glass" is really "give
// it something to be a mirror of".
//: Where the sun stands. One place, so that the disc painted in the sky and the light that
//: casts the shadows are the same sun -- a scene where they disagree reads as wrong long before
//: anybody can say why.
const SUN_AZIMUTH_DEG = 305;
const SUN_ELEVATION_DEG = 52;

function sunDirection() {
  const az = (SUN_AZIMUTH_DEG * Math.PI) / 180;
  const el = (SUN_ELEVATION_DEG * Math.PI) / 180;
  return new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
}

function skyTexture() {
  // An equirectangular sky: blue overhead falling to a pale band at the horizon, the sun where
  // the light says it is, and cirrus drawn in bands that thin out towards the top.
  //
  // This was a 128 pixel vertical gradient from near-black to grey, used only as an environment
  // map, with a flat colour behind it for the background. It reflected as sludge and the sky
  // read as an overcast ceiling at any hour.
  const w = 2048;
  const h = 1024;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");

  // The dome. Rayleigh scattering makes the zenith deep and the horizon pale and warm, and the
  // gradient below is that, flattened into a vertical ramp.
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0.00, "#1d4e86");
  sky.addColorStop(0.22, "#2f6ba4");
  sky.addColorStop(0.40, "#5b93c2");
  sky.addColorStop(0.49, "#a8c8dc");
  sky.addColorStop(0.52, "#c8d8e0");
  // Below the horizon is haze over water and hills rather than more sky.
  sky.addColorStop(0.60, "#8fa4ac");
  sky.addColorStop(1.00, "#5d6d72");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  const sunU = ((SUN_AZIMUTH_DEG / 360) + 0.5) % 1;
  const sunX = sunU * w;
  const sunY = (0.5 - SUN_ELEVATION_DEG / 180) * h;

  // The glow first, wide and faint, then the disc. A sun with no glow is a hole punched in the
  // sky; the glow is most of what makes it read as light rather than as a decal.
  const glow = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, w * 0.30);
  glow.addColorStop(0.00, "rgba(255,247,224,0.95)");
  glow.addColorStop(0.04, "rgba(255,240,206,0.55)");
  glow.addColorStop(0.14, "rgba(255,236,200,0.18)");
  glow.addColorStop(0.40, "rgba(255,240,214,0.05)");
  glow.addColorStop(1.00, "rgba(255,240,214,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  // Cirrus. Drawn as long soft streaks stretched along the horizon's direction and thinned with
  // height, because that is how a high cloud deck looks from underneath: dense near the horizon
  // where you see through more of it, sparse overhead where you see through less.
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (let band = 0; band < 130; band += 1) {
    // Bias towards the upper half: below 0.5 is sky, and the very top thins out again.
    const t = Math.pow(random(band * 5.1), 0.7);
    const y = t * h * 0.46;
    const thin = 1 - Math.abs(y / (h * 0.46) - 0.55) * 1.1;
    if (thin <= 0.05) continue;
    const x = random(band * 7.3) * w;
    const long = (180 + random(band * 11.7) * 620) * (0.5 + thin);
    const tall = 5 + random(band * 3.3) * 22;
    const strength = 0.05 + random(band * 13.9) * 0.16 * thin;
    const streak = ctx.createRadialGradient(x, y, 0, x, y, long / 2);
    streak.addColorStop(0.0, `rgba(255,255,255,${strength.toFixed(3)})`);
    streak.addColorStop(0.55, `rgba(255,255,255,${(strength * 0.4).toFixed(3)})`);
    streak.addColorStop(1.0, "rgba(255,255,255,0)");
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1, Math.max(0.04, tall / long));
    ctx.translate(-x, -y);
    ctx.fillStyle = streak;
    ctx.beginPath();
    ctx.arc(x, y, long / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    // Wisps: a few finer strands trailing off each band, which is what makes cirrus cirrus
    // rather than a smudge.
    for (let wisp = 0; wisp < 3; wisp += 1) {
      const wy = y + (random(band * 17 + wisp) - 0.5) * tall * 2.2;
      const wl = long * (0.3 + random(band * 19 + wisp) * 0.5);
      const wx = x + (random(band * 23 + wisp) - 0.5) * long * 0.5;
      ctx.strokeStyle = `rgba(255,255,255,${(strength * 0.5).toFixed(3)})`;
      ctx.lineWidth = 1 + random(band * 29 + wisp) * 2.5;
      ctx.beginPath();
      ctx.moveTo(wx - wl / 2, wy);
      ctx.bezierCurveTo(wx - wl / 6, wy - tall * 0.4, wx + wl / 6, wy + tall * 0.4,
                        wx + wl / 2, wy);
      ctx.stroke();
    }
  }
  ctx.restore();

  const texture = new THREE.CanvasTexture(canvas);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function skyEnvironment(renderer, texture) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const environment = pmrem.fromEquirectangular(texture).texture;
  pmrem.dispose();
  return environment;
}

const SKY = ATTACH ? null : skyTexture();
scene.environment = ATTACH ? null : skyEnvironment(renderer, SKY);
scene.background = SKY;
// Turned down with the tone mapper in place: the old pair were set to be bright enough to read
// through the clipping, and left as they were they simply saturate a wider part of the scene.
// The sky's fill is daylight, not cyan: a wall out of the sun is lit by it alone, and a cyan
// fill turned every shaded front green -- 1535 Francisco's beige came out grey-green and
// 1553's pale cream teal.
const amb = new THREE.HemisphereLight(0xe4ecf4, 0x071013, 1.15);
scene.add(amb);
const sun = new THREE.DirectionalLight(0xfff4e2, 2.0);
sun.position.copy(sunDirection()).multiplyScalar(900);
scene.add(sun);
let environmentController=null;
// ---- night: what the dark looks like when it is playable --------------------------------------
//
// The game's night is 24 real minutes (docs/city/clock.mjs) and is meant to be played: cool blue,
// not black (environment-runtime.mjs sets the moon, the ambient and the fog). Two things here are
// shared with the materials that need them, set by the environment each second: the houses'
// windows, a share of them lit warm through the evening and fewer after midnight. (There was a
// blue rim of light round people too -- the walker, the others, the jointed figures -- "so a
// figure never goes into the background"; the owner, 12-03: "get rid of that blueish glow ... so
// looks normal". Gone: people at night are lit by the night as everything else is.)
// (One for the page and every region attached to it: an attached region runs this same code again
// in this page -- module 00 ATTACH -- and its windows must light with the page's night, which only
// the page's own sky sets.)
const NIGHT = globalThis.__kerbsideNight ||= {
  night: { value: 0 },                                  // 0 by day, 1 at full night
  lit: { value: 0.5 },                                  // the share of windows lit, by the hour
  warm: { value: new THREE.Color(1.0, 0.46, 0.16) },    // tungsten through a curtain (deep: the tone mapper pales it)
};
//: Chains a patch onto ``material``'s shader once (by ``key``). Kept in a WeakMap, not on the
//: material: a clone copies userData but not the shader hook, and must be patched again.
const PATCHED = globalThis.__kerbsidePatched ||= new WeakMap();
const isPatched = (material, key) => Boolean(PATCHED.get(material)?.has(key));
function patchMaterial(material, key, patch) {
  if (!material || isPatched(material, key)) return material;
  if (!PATCHED.has(material)) PATCHED.set(material, new Set());
  PATCHED.get(material).add(key);
  material.userData = material.userData || {};
  material.userData[key] = true;
  const prev = material.onBeforeCompile, prevKey = material.customProgramCacheKey;
  material.onBeforeCompile = function (shader, renderer) { if (prev) prev.call(this, shader, renderer); patch(shader); };
  material.customProgramCacheKey = function () { return `${prevKey ? prevKey.call(this) : ""}|${key}`; };
  material.needsUpdate = true;
  // Patched after it was first drawn: what draws it is held back while its new shader compiles
  // (module 27's compile gate), not frozen on in the frame it is next drawn.
  if (typeof compileGateMaterial === "function") compileGateMaterial(material);
  return material;
}
//: Windows that light at night: a share of them (by a hash of where each is) glow warm through
//: the glass -- the dark panes, not the frame -- and turn nearly opaque. A window is lit or dark
//: whole: the hash is of its middle, found from its picture's own coordinates (each window, or
//: each repeat of a window picture, is one unit square of them), not of the point being drawn.
//: Hashed by the point, a window across the edge of a hash cell was lit on one side and dark on
//: the other -- "part of it blocked" (2026-11-22).
function nightWindows(material) {
  return patchMaterial(material, "kbNightWindows", (sh) => {
    sh.uniforms.kbNight = NIGHT.night; sh.uniforms.kbLit = NIGHT.lit; sh.uniforms.kbWarm = NIGHT.warm;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 kbWP;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvec4 kbP = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\nkbP = instanceMatrix * kbP;\n#endif\nkbWP = (modelMatrix * kbP).xyz;");
    // (Patched after the glass, kbNight is declared already: once only, or the window is not drawn.)
    const night = /uniform\s+float\s+kbNight\s*;/.test(sh.fragmentShader) ? "" : "uniform float kbNight; ";
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec3 kbWP;\n${night}uniform float kbLit; uniform vec3 kbWarm;`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
{ vec3 kbMidW = kbWP;
#ifdef USE_MAP
  { vec2 kbU = vMapUv, kbDx = dFdx(kbU), kbDy = dFdy(kbU);
    vec3 kbPx = dFdx(kbWP), kbPy = dFdy(kbWP);
    float kbDet = kbDx.x * kbDy.y - kbDx.y * kbDy.x;
    if (abs(kbDet) > 1e-14) {
      // The face's change in the world per unit of u and of v, and from there the window's middle.
      vec3 kbPu = (kbPx * kbDy.y - kbPy * kbDx.y) / kbDet, kbPv = (kbPy * kbDx.x - kbPx * kbDy.x) / kbDet;
      vec2 kbMid = floor(kbU) + 0.5;
      kbMidW = kbWP + kbPu * (kbMid.x - kbU.x) + kbPv * (kbMid.y - kbU.y);
    } }
#endif
  vec3 kbCell = floor(kbMidW / vec3(1.1, 1.4, 1.1));
  float kbH = fract(sin(dot(kbCell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
  float kbOn = kbNight * step(kbH, kbLit);
  float kbGlass = 1.0 - smoothstep(0.32, 0.6, dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114)));
  totalEmissiveRadiance += kbWarm * kbOn * kbGlass * (0.38 + 0.42 * fract(kbH * 13.0));
  diffuseColor.a = mix(diffuseColor.a, 0.94, kbOn * kbGlass); }`);
  });
}
//: An advertising face lit from behind (a shelter's or a kiosk's light box) or by its floodlights
//: (a billboard's): at night its own picture glows, ``strength`` of it, as a lit poster does.
function nightLitFace(material, strength = 0.6) {
  return patchMaterial(material, "kbNightLitFace", (sh) => {
    sh.uniforms.kbNight = NIGHT.night; sh.uniforms.kbFace = { value: strength };
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nuniform float kbNight; uniform float kbFace;")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * kbNight * kbFace;");
  });
}
//: A lamp's lens or globe: its glow at night is ``strength`` times its own emissive colour, on top
//: of the little it shows by day -- a street lamp is on after dark, not the same grey glint all day.
function nightLamp(material, strength = 3.0) {
  return patchMaterial(material, "kbNightLamp", (sh) => {
    sh.uniforms.kbNight = NIGHT.night; sh.uniforms.kbLampGlow = { value: strength };
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nuniform float kbNight; uniform float kbLampGlow;")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += emissive * kbNight * kbLampGlow;");
  });
}
//: The glow round each lamp at night, seen from down the street: a soft disc ``size`` metres
//: across at every point of ``positions`` ([x, y, z, ...]), added to what is behind it, gone by day.
function nightLampGlow(positions, size = 2.6, colour = 0xffd9a0) {
  if (!positions.length) return null;
  const canvas = document.createElement("canvas"); canvas.width = canvas.height = 64;
  const ctx = canvas.getContext("2d"), g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(0.18, "rgba(255,255,255,0.55)"); g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({ map: new THREE.CanvasTexture(canvas), color: colour, size, sizeAttenuation: true,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
  patchMaterial(material, "kbNightLampGlow", (sh) => {
    sh.uniforms.kbNight = NIGHT.night;
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nuniform float kbNight;")
      .replace("#include <opaque_fragment>", "diffuseColor.a *= kbNight;\n#include <opaque_fragment>");
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  return points;
}
// ---- glass ---------------------------------------------------------------------------------------
//: Glass as it is seen in the street, at the cost of one pane: nearly clear looking straight
//: through it and a mirror at a slant (Fresnel: Schlick's power, raised a little so the slant
//: comes on late), the sun's glint sharp on it (smooth, and its highlight several times a plain
//: surface's), and the sky and the street in it from one picture of them made once (a cube map:
//: glassCube) -- never the scene drawn a second time, as three.js's transmission and real-time
//: reflections do. The picture is dimmed by night. A pane is never quite flat (float glass waves
//: over a metre or so: the reflection ripples), its edges hold the grime a cloth misses, and it
//: casts no shadow and bends no light.
//: (2026-11-25: a pane is seen as a pane -- a grey of its own and a little sheen, between the
//: near-invisible 0.05 of 11-24 and the 0.42 blue-green of before it.)
const GLASS = Object.freeze({
  face_opacity: 0.27,      // looking straight through: there, but seen through (0.2 until 2026-11-25:
                           // a touch more, with the greyer body below, so windows read as glass)
  edge_opacity: 0.68,      // at a grazing slant
  fresnel_power: 4.5,      // Schlick's 5, a little softer
  face_reflection: 0.16,   // what the pane mirrors looking straight at it: glass's own 0.04, more for
                           // the room behind a pane being unlit here (a real one is lit, and dimmer than the street),
                           // and a little more for the sheen of a pane in the street
  grey: "#7a8084",         // the body of the glass: float glass's grey, edge on and through it (a
                           // little darker, 2026-11-25: a subtle grey tint that shows the pane)
  grey_share: 0.72,        // how far a pane's own colour is taken toward it
  roughness: 0.05,
  specular: 4.0,           // the sun's highlight, as a multiple of a plain dielectric's (F0 0.04 -> ~0.16)
  reflection: 0.9,         // the cube map's share at full slant, by day
  night_reflection: 0.12,  // ... and by night
  ripple: 0.012,           // how far the pane's normal wanders (radians, about)
  ripple_m: 1.1,           // over how far
  grime: 0.28,             // the grime's opacity at the very edge of a pane
  grime_edge: 0.08,        // how far in from the edge it goes (share of the pane)
  tint_reflection: 1.4,    // how much more a dark-tinted pane mirrors face on (2026-11-26)
});
//: The pane's opacity seen at ``cosView`` (the cosine between the view and the pane's normal).
function glassOpacity(cosView, face = GLASS.face_opacity, edge = GLASS.edge_opacity) {
  const f = Math.pow(1 - Math.min(1, Math.abs(cosView)), GLASS.fresnel_power);
  return face + (edge - face) * f;
}
//: How much grime a point ``edge`` (its nearest distance to the pane's edge, as a share of the pane)
//: carries: all of GLASS.grime at the edge, none past GLASS.grime_edge.
function glassGrime(edge) {
  const t = Math.min(1, Math.max(0, edge / GLASS.grime_edge));
  return GLASS.grime * (1 - t * t * (3 - 2 * t));
}
//: The sky and the street as a pane sees them, drawn once: a blue sky paling to a hazy horizon, a
//: band of building fronts with rows of windows, and the dark street. 64 pixels a face.
let glassCubeMap = null;
function glassCube() {
  if (glassCubeMap) return glassCubeMap;
  const S = 64, faces = [];
  // Faces in three's order: +x, -x, +y (up), -y (down), +z, -z.
  for (let f = 0; f < 6; f += 1) {
    const canvas = document.createElement("canvas"); canvas.width = canvas.height = S;
    const ctx = canvas.getContext("2d");
    if (f === 2) { ctx.fillStyle = "#5f8fc8"; ctx.fillRect(0, 0, S, S); }
    else if (f === 3) { ctx.fillStyle = "#2a2b2d"; ctx.fillRect(0, 0, S, S); }
    else {
      const sky = ctx.createLinearGradient(0, 0, 0, S / 2);
      sky.addColorStop(0, "#5f8fc8"); sky.addColorStop(1, "#c9d6e2");
      ctx.fillStyle = sky; ctx.fillRect(0, 0, S, S / 2);
      ctx.fillStyle = "#2a2b2d"; ctx.fillRect(0, S / 2, S, S / 2);
      // The fronts across the street: blocks of a few storeys, their windows darker.
      for (let x = 0; x < S;) {
        const w = 6 + Math.floor(random(f * 97 + x * 7 + 1) * 12), h = 6 + Math.floor(random(f * 97 + x * 7 + 2) * 16);
        const tone = 120 + Math.floor(random(f * 97 + x * 7 + 3) * 90);
        ctx.fillStyle = `rgb(${tone},${tone - 6},${tone - 14})`; ctx.fillRect(x, S / 2 - h, w, h + 3);
        ctx.fillStyle = "rgba(40,48,58,0.75)";
        for (let y = S / 2 - h + 2; y < S / 2 - 1; y += 4) for (let wx = x + 1; wx < x + w - 1; wx += 3) ctx.fillRect(wx, y, 1.5, 2);
        x += w;
      }
    }
    faces.push(canvas);
  }
  glassCubeMap = new THREE.CubeTexture(faces);
  glassCubeMap.colorSpace = THREE.SRGBColorSpace;
  glassCubeMap.needsUpdate = true;
  return glassCubeMap;
}
//: Makes ``material`` (a MeshStandardMaterial) glass. ``paneUv``: its geometry's uv runs 0 to 1
//: across each pane (a PlaneGeometry's does), so the grime can find the pane's edge. ``face``: the
//: opacity looking straight through (GLASS.face_opacity). A lit window at night (nightWindows)
//: stays as opaque as that patch makes it.
function realGlass(material, { paneUv = false, face = GLASS.face_opacity } = {}) {
  if (!material || !material.isMeshStandardMaterial) return material;
  // Never less there than GLASS.face_opacity: a caller's clearer pane is the grey glass too.
  face = Math.max(face, GLASS.face_opacity);
  if (!material.userData.realGlass) material.color.lerp(new THREE.Color(GLASS.grey), GLASS.grey_share);
  material.transparent = true; material.depthWrite = false; material.opacity = face;
  material.roughness = GLASS.roughness; material.metalness = 0; material.envMapIntensity = 0;   // its reflection is the cube map's
  material.userData.realGlass = true;
  const key = paneUv ? "kbGlassPane" : "kbGlass";
  return patchMaterial(material, key, (sh) => {
    sh.uniforms.kbNight = NIGHT.night; sh.uniforms.kbGlassCube = { value: glassCube() };
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 kbGW; varying vec2 kbGUv;")
      .replace("#include <project_vertex>", "#include <project_vertex>\n{ vec4 kbP = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\nkbP = instanceMatrix * kbP;\n#endif\nkbGW = (modelMatrix * kbP).xyz; kbGUv = uv; }");
    const f = (v) => Number(v).toFixed(6);
    // (A lit window's patch, nightWindows, declares kbNight too: once only, or the pane is not drawn.)
    const night = /uniform\s+float\s+kbNight\s*;/.test(sh.fragmentShader) ? "" : "uniform float kbNight; ";
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec3 kbGW; varying vec2 kbGUv;\n${night}uniform samplerCube kbGlassCube;`)
      .replace("#include <opaque_fragment>", `{
  vec3 kbV = normalize(vViewPosition);
  // The pane's slow waves: a little of the normal turned, over about a metre.
  vec3 kbQ = kbGW / ${f(GLASS.ripple_m)};
  vec3 kbW = vec3(sin(kbQ.x * 1.7 + kbQ.y * 0.9) + sin(kbQ.z * 1.3 - kbQ.y * 1.1), sin(kbQ.y * 1.5 + kbQ.z * 0.7) + sin(kbQ.x * 0.8 - kbQ.z * 1.9), sin(kbQ.z * 1.1 + kbQ.x * 0.6));
  vec3 kbN = normalize(normal + mat3(viewMatrix) * kbW * ${f(GLASS.ripple)});
  float kbF = pow(1.0 - clamp(abs(dot(kbN, kbV)), 0.0, 1.0), ${f(GLASS.fresnel_power)});
  vec3 kbRw = inverseTransformDirection(reflect(-kbV, kbN), viewMatrix);
  float kbDay = mix(${f(GLASS.reflection)}, ${f(GLASS.night_reflection)}, kbNight);
  // Mirrored by Schlick's curve from its face-on share: a window looked straight at still shows the sky.
  // A darker tint shows more of it face on: less comes through from behind to wash the reflection
  // out (tinted office glass is a mirror by day; clear shop glass shows the shop).
  float kbTintDark = 1.0 - clamp(dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114)) * 1.6, 0.0, 1.0);
  float kbFace = ${f(GLASS.face_reflection)} * (1.0 + ${f(GLASS.tint_reflection)} * kbTintDark);
  float kbFr = kbFace + (1.0 - kbFace) * kbF;
  vec3 kbEnv = textureCube(kbGlassCube, vec3(-kbRw.x, kbRw.yz)).rgb * kbFr * kbDay;
  vec3 kbSpec = reflectedLight.directSpecular * ${f(GLASS.specular)};
  vec3 kbBody = outgoingLight - reflectedLight.directSpecular - reflectedLight.indirectSpecular;
  vec3 kbR = kbEnv + kbSpec;
  float kbA = mix(diffuseColor.a, max(diffuseColor.a, ${f(GLASS.edge_opacity)}), kbF);
  ${paneUv ? `// Grime where a cloth misses: the pane's edges, patchy.
  float kbE = min(min(kbGUv.x, 1.0 - kbGUv.x), min(kbGUv.y, 1.0 - kbGUv.y));
  float kbT = clamp(kbE / ${f(GLASS.grime_edge)}, 0.0, 1.0);
  float kbPatch = 0.6 + 0.4 * fract(sin(dot(floor(kbGW * 9.0), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
  float kbG = ${f(GLASS.grime)} * (1.0 - kbT * kbT * (3.0 - 2.0 * kbT)) * kbPatch;
  vec3 kbIrr = (reflectedLight.directDiffuse + reflectedLight.indirectDiffuse) / max(diffuseColor.rgb, vec3(0.02));
  kbBody = mix(kbBody, kbIrr * vec3(0.30, 0.28, 0.25), kbG / max(kbA + kbG * (1.0 - kbA), 1e-3));
  kbA = kbA + kbG * (1.0 - kbA);` : ""}
  float kbOut = clamp(kbA + dot(kbR, vec3(0.299, 0.587, 0.114)) * (1.0 - kbA), 0.0, 1.0);
  outgoingLight = (kbBody * kbA + kbR) / max(kbOut, 1e-3);
  diffuseColor.a = kbOut;
}
#include <opaque_fragment>`);
  });
}
globalThis.__kerbsideRealGlass = realGlass;
// ---- glass and metal painted on a wall ----------------------------------------------------------
//: The windows painted into a wall's picture (module 07 pane()) and a glass curtain wall are
//: marked in the picture's alpha (FACADE_GLASS.coded: half, a lit window three quarters; the wall
//: itself 1), which costs nothing -- the wall is opaque and its alpha was unused. Where it is
//: marked, the wall is glass: darker than the wall's tint (``body``: a curtain wall's office glass
//: darker still), Schlick's curve taking it from a little of the street face on (more, the darker
//: the glass) to a mirror at a slant, the street from the one small picture of it all glass shares
//: (glassCube). A metal wall mirrors the street too, in its own colour (a metal's reflection is
//: tinted by it), whitening at a slant, with the faint vertical grain of rolled or brushed panels.
//: Nothing is drawn twice and no picture is made per building (2026-11-26).
const FACADE_GLASS = Object.freeze({
  coded: 0.5,            // the alpha a pane is marked with (module 07)
  lit_coded: 0.75,       // ... a lit one (half glass: it glows more than it mirrors)
  window_body: 0.78,     // a painted window's glass, as a share of what it was
  curtain_body: 0.78,    // a glass curtain wall's: treated office glass, tinted but light
  // A curtain wall's panes are not the building's tint (its picture is grey, coloured by the
  // building's paint): office glass is its own colour -- a light blue, each pane a shade off its
  // neighbours and the whole turning toward teal, green or violet with the angle, as coated glass
  // does -- and face on it shows the floor behind it (curtain_room). Dark blue-green at 0.42 read
  // as black and not see-through even straight on (2026-11-26).
  curtain_rgb: [0.2, 0.3, 0.4], curtain_dark: 0.35,
  curtain_shift: [[0.16, 0.34, 0.38], [0.2, 0.36, 0.3], [0.26, 0.24, 0.42]],   // teal, green, violet
  curtain_pane_m: [1.5, 3.6],   // a pane's width and a storey's height, for the shade per pane
  // The room seen through it face on (interior mapping: the floor behind each pane found from the
  // ray, no geometry): bay width, storey height, depth to the back wall; how much of it shows face
  // on; its surfaces' tones; and the share of rooms with their blinds down.
  curtain_room: { bay_m: 4.5, storey_m: 3.6, depth_m: 7.0, show: 0.62, ceiling: 0.72, floor: 0.2, back: 0.42, side: 0.36, lights: 0.55, blinds: 0.3 },
  curtain_frame: 0.55,   // its mullions: anodised, darker than the paint, less of the sky's mirror
  body_tint: [0.82, 0.96, 1.0],   // float and office glass lean blue-green
  face: 0.1,             // what it mirrors face on, at the palest
  tint_face: 1.6,        // ... more for a darker one
  power: 4.0,            // Schlick's 5, a little softer: the slant comes on sooner on a wall
  day: 0.85, night: 0.1, // the street picture's share by day and by night
  metal_reflection: 0.55, metal_grain_m: 0.9, metal_grain: 0.12,
});
function facadeGlass(material, kind = null) {
  if (!material || !material.isMeshStandardMaterial || !material.map) return material;
  const curtain = kind?.name === "glass", metal = kind?.name === "metal";
  const body = curtain ? FACADE_GLASS.curtain_body : FACADE_GLASS.window_body;
  const coded = !material.transparent || material.userData?.glassCoded !== false;
  const key = `kbFacadeGlass${curtain ? "C" : metal ? "M" : ""}${coded ? "" : "T"}`;
  const f = (v) => Number(v).toFixed(6);
  patchMaterial(material, key, (sh) => {
    sh.uniforms.kbNight = NIGHT.night; sh.uniforms.kbGlassCube = { value: glassCube() };
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 kbFW;")
      .replace("#include <project_vertex>", "#include <project_vertex>\n{ vec4 kbP = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\nkbP = instanceMatrix * kbP;\n#endif\nkbFW = (modelMatrix * kbP).xyz; }");
    const night = /uniform\s+float\s+kbNight\s*;/.test(sh.fragmentShader) ? "" : "uniform float kbNight; ";
    const cube = /uniform\s+samplerCube\s+kbGlassCube\s*;/.test(sh.fragmentShader) ? "" : "uniform samplerCube kbGlassCube; ";
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec3 kbFW;\n${night}${cube}`)
      .replace("#include <opaque_fragment>", `{
  float kbTa = 1.0;
#ifdef USE_MAP
  kbTa = texture2D(map, vMapUv).a;
#endif
  // Marked glass: 0.5 (a pane) is all glass, 0.75 (a lit one) about a third, 1 (the wall) none.
  float kbM = smoothstep(0.08, 0.2, kbTa) * (1.0 - smoothstep(0.55, 0.9, kbTa));
  vec3 kbV = normalize(vViewPosition);
  vec3 kbN = normalize(normal);
  float kbCos = clamp(abs(dot(kbN, kbV)), 0.0, 1.0);
  vec3 kbRw = inverseTransformDirection(reflect(-kbV, kbN), viewMatrix);
  vec3 kbEnv = textureCube(kbGlassCube, vec3(-kbRw.x, kbRw.yz)).rgb;
  float kbDay = mix(${f(FACADE_GLASS.day)}, ${f(FACADE_GLASS.night)}, kbNight);
  ${metal ? `// Metal: the street in the panel's own colour, whitening at a slant; a faint vertical grain.
  float kbGrain = 1.0 - ${f(FACADE_GLASS.metal_grain)} * (0.5 + 0.5 * sin((kbFW.x + kbFW.z) * ${f(6.2831853 / FACADE_GLASS.metal_grain_m)} + sin(kbFW.y * 0.7) * 2.0));
  vec3 kbF0 = clamp(diffuseColor.rgb, 0.0, 1.0);
  vec3 kbMr = kbF0 + (vec3(1.0) - kbF0) * pow(1.0 - kbCos, 5.0);
  float kbMs = ${f(FACADE_GLASS.metal_reflection)} * kbDay * kbGrain * (1.0 - kbM);
  outgoingLight = outgoingLight * (1.0 - 0.35 * kbMs) + kbEnv * kbMr * kbMs;` : ""}
  float kbF = pow(1.0 - kbCos, ${f(FACADE_GLASS.power)});
  float kbDark = ${curtain ? f(FACADE_GLASS.curtain_dark) : "1.0 - clamp(dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114)) * 1.5, 0.0, 1.0)"};
  float kbFace = ${f(FACADE_GLASS.face)} * (1.0 + ${f(FACADE_GLASS.tint_face)} * kbDark);
  float kbFr = (kbFace + (1.0 - kbFace) * kbF) * kbDay * kbM;
  // The glass's body: the wall's light without the sky's mirror the material laid on it (the
  // street picture is its mirror), darker, and toward float glass's blue-green.
  vec3 kbBody = outgoingLight - reflectedLight.indirectSpecular * kbM;
  kbBody *= mix(vec3(1.0), ${f(body)} * vec3(${FACADE_GLASS.body_tint.map(f).join(", ")}), kbM);
  ${curtain ? `// Office glass: its own colour, not the paint's; dimmer at night (its lit rooms are nightWindows').
  // Each pane a shade off its neighbours, the whole leaning teal, green or violet with the angle.
  vec3 kbNw = normalize(inverseTransformDirection(normal, viewMatrix));
  vec3 kbTw = normalize(cross(vec3(0.0, 1.0, 0.0), kbNw) + vec3(1e-4, 0.0, 0.0));
  vec2 kbPane = floor(vec2(dot(kbFW, kbTw) / ${f(FACADE_GLASS.curtain_pane_m[0])}, kbFW.y / ${f(FACADE_GLASS.curtain_pane_m[1])}));
  float kbH = fract(sin(dot(kbPane, vec2(12.9898, 78.233))) * 43758.5453);
  vec3 kbTint = vec3(${FACADE_GLASS.curtain_rgb.map(f).join(", ")}) * (0.86 + 0.28 * kbH);
  float kbAng = 1.0 - kbCos;
  vec3 kbShift = mix(vec3(${FACADE_GLASS.curtain_shift[0].map(f).join(", ")}), vec3(${FACADE_GLASS.curtain_shift[1].map(f).join(", ")}), smoothstep(0.2, 0.6, kbAng));
  kbShift = mix(kbShift, vec3(${FACADE_GLASS.curtain_shift[2].map(f).join(", ")}), smoothstep(0.55, 0.95, kbAng) * (0.5 + 0.5 * kbH));
  kbTint = mix(kbTint, kbShift, 0.55 * smoothstep(0.1, 0.8, kbAng));
  // The floor behind the pane, by the ray (interior mapping): ceiling, floor, back and side walls.
  vec3 kbD = normalize(kbFW - cameraPosition);
  float kbDu = dot(kbD, kbTw), kbDv = kbD.y, kbDw = max(dot(kbD, -kbNw), 0.05);
  vec2 kbCell = vec2(dot(kbFW, kbTw) / ${f(FACADE_GLASS.curtain_room.bay_m)}, kbFW.y / ${f(FACADE_GLASS.curtain_room.storey_m)});
  vec2 kbIn = fract(kbCell);
  float kbTu = ((kbDu > 0.0 ? 1.0 : 0.0) - kbIn.x) * ${f(FACADE_GLASS.curtain_room.bay_m)} / (abs(kbDu) > 1e-4 ? kbDu : 1e-4);
  float kbTv = ((kbDv > 0.0 ? 1.0 : 0.0) - kbIn.y) * ${f(FACADE_GLASS.curtain_room.storey_m)} / (abs(kbDv) > 1e-4 ? kbDv : 1e-4);
  float kbTd = ${f(FACADE_GLASS.curtain_room.depth_m)} / kbDw;
  float kbT = min(min(abs(kbTu), abs(kbTv)), kbTd);
  float kbRoomH = fract(sin(dot(floor(kbCell), vec2(39.3468, 11.1353))) * 24634.6345);
  vec3 kbRoom;
  if (kbT == kbTd) kbRoom = vec3(${f(FACADE_GLASS.curtain_room.back)}) * (0.85 + 0.3 * kbRoomH);
  else if (kbT == abs(kbTv)) {
    vec2 kbAt = (kbFW + kbD * kbT).xz;
    // The ceiling's lights in rows, the floor's carpet.
    float kbLamp = step(0.82, fract(dot(kbAt, kbTw.xz) / 1.5)) * step(0.7, fract(dot(kbAt, kbNw.xz) / 2.4));
    kbRoom = kbDv > 0.0 ? vec3(${f(FACADE_GLASS.curtain_room.ceiling)}) + vec3(${f(FACADE_GLASS.curtain_room.lights)}) * kbLamp : vec3(${f(FACADE_GLASS.curtain_room.floor)}) * vec3(0.95, 0.97, 1.0);
  } else kbRoom = vec3(${f(FACADE_GLASS.curtain_room.side)}) * (0.9 + 0.2 * kbRoomH);
  kbRoom *= 1.0 - 0.55 * smoothstep(0.0, 1.0, kbT / (${f(FACADE_GLASS.curtain_room.depth_m)} * 1.6));
  // Blinds down in some: a pale slatted face just behind the glass.
  float kbBlind = step(1.0 - ${f(FACADE_GLASS.curtain_room.blinds)}, kbRoomH);
  kbRoom = mix(kbRoom, vec3(0.62, 0.62, 0.58) * (0.8 + 0.2 * step(0.5, fract(kbFW.y * 12.0))), kbBlind);
  kbRoom *= mix(1.0, 0.18, kbNight);
  // Face on the room shows through the tint; at a slant the glass is its own colour.
  float kbSee = ${f(FACADE_GLASS.curtain_room.show)} * kbCos * kbCos;
  kbBody = mix(kbBody, mix(kbTint, kbRoom * (kbTint * 1.9 + 0.12), kbSee) * mix(1.0, 0.3, kbNight), kbM);
  kbBody -= reflectedLight.indirectSpecular * 0.6 * (1.0 - kbM);
  kbBody = max(kbBody, vec3(0.0)) * mix(${f(FACADE_GLASS.curtain_frame)}, 1.0, kbM);` : ""}
  outgoingLight = kbBody * (1.0 - kbFr) + kbEnv * kbFr;
  ${coded ? "diffuseColor.a = mix(diffuseColor.a, opacity, kbM);   // (marked glass is still the wall: as opaque as it)" : "diffuseColor.a = mix(diffuseColor.a, clamp(diffuseColor.a + kbFr, 0.0, 1.0), kbM);"}
}
#include <opaque_fragment>`);
  });
  // A wall's painted panes show the rooms behind them (windowRoom, below), and the wall its dust.
  if (coded && !curtain && !metal) windowRoom(material, { frame: "wall" });
  if (!curtain && !metal) wallDust(material);
  return material;
}
globalThis.__kerbsideFacadeGlass = facadeGlass;
// ---- the room behind a window -------------------------------------------------------------
//: What a window shows from the street, drawn into its glass with no geometry (interior mapping):
//: a room behind each pane -- its walls in one of a dozen paints, mostly tans and not-quite
//: whites, a wooden floor in planks, an off-white ceiling with its lamp, a picture on the back
//: wall, something against the back wall (a sofa, a bed, a sideboard) and a tall shelf against a
//: side wall -- lit as a room is by day (what comes in through the window, falling off toward
//: the back and into the corners) and, at night, by its own lamp where the window is one of the
//: lit ones (nightWindows' own pick). Over the room, just behind the glass, what hangs in about
//: two windows in three: venetian blinds lowered some way (a third of them tilted open, the room
//: in slits between the slats), a roller or a roman shade, curtains drawn back to the sides or
//: across (some of them sheer), or a cafe curtain over the lower half. The glass is set back in
//: its frame: a reveal's shadow under its head and down one side, a sash bead's groove round it,
//: and a meeting rail across a tall sash's middle. The owner, 2026-12-20: "baked rooms behind
//: windows way too many are currently just dark ... way more realistic blinds and curtains ...
//: some slitted ones".
//: ``frame``: "pane" (the window's own plane, its picture spanning the pane, u and v 0..1: the
//: houses' window decals) or "wall" (glass marked in a wall's picture, module 07: a room for every
//: few metres of wall, the dressing measured from the pane's edges in the picture itself).
const WINDOW_ROOM = Object.freeze({
  // Paints of a room's walls: linen, tan, off-white, sand, pale sage, blush, pale blue, cream,
  // putty, mushroom, a warm grey, a deep green (sRGB).
  walls: ["#e9e0cf", "#ddcdb2", "#efe9dc", "#d6c6a8", "#ccd5c8", "#dcc5b6", "#c8d2dc", "#e9dcbd", "#cfc3ad", "#c2b4a1", "#bdb8ae", "#7d8f7a"],
  // Its ceiling and trim: chalk, ivory, bone, parchment.
  trims: ["#f2eee6", "#efe7d6", "#e8e1d2", "#ece3cc"],
  floors: ["#8a6142", "#a57b52", "#6e4b33", "#b89468"],
  fabric: ["#7b8794", "#6f7a5b", "#9a5b44", "#c9bba3", "#4d5a6e", "#8c7a68", "#a89a86", "#5c4f5e"],
  curtains: ["#e8e0d0", "#cfc4b0", "#8a3b3b", "#3d4f6b", "#6b7a5a", "#d8cfc2", "#5a4a6b", "#b8a27a"],
  blinds: ["#f1ede4", "#e4dccb", "#c7a77f", "#d9d7d0"],
  //: Shares of what hangs in a window, in order: nothing, venetian, roller, roman, curtains, cafe.
  dress: [0.3, 0.24, 0.1, 0.07, 0.24, 0.05],
  //: Where a building's pick (dressWindows) ends blinds and begins curtains, and where it ends them.
  near: [0.42, 0.82],
  slat_m: 0.034, open_share: 0.35, sheer_share: 0.3,
  //: The light in a room by day (steady: the front's own light is dithered, by its shadows, and a
  //: room lit from it sparkled), how much of it is left at night, and the lamp's.
  indoor: { day: [0.53, 0.51, 0.47], night: 0.06, lamp: 1.7 },
  //: The pane set back in its frame: the reveal's shadow (m, and how dark), the bead's groove.
  reveal_m: 0.075, reveal: 0.5, bead_m: 0.028,
  // A wall's rooms (frame "wall"): a room's width and a storey.
  cell_m: [3.2, 3.0],
});
function windowRoomGlsl() {
  const W = WINDOW_ROOM, c = (hex) => { const k = new THREE.Color(hex); return `vec3(${[k.r, k.g, k.b].map((v) => v.toFixed(4)).join(", ")})`; };
  const list = (name, arr) => `const vec3 ${name}[${arr.length}] = vec3[${arr.length}](${arr.map(c).join(", ")});`;
  const cum = []; W.dress.reduce((s, v) => (cum.push(s + v), s + v), 0);
  return `#ifndef KB_WINDOW_ROOM
#define KB_WINDOW_ROOM
${list("KB_RM_WALLS", W.walls)}
${list("KB_RM_TRIMS", W.trims)}
${list("KB_RM_FLOORS", W.floors)}
${list("KB_RM_FABRIC", W.fabric)}
${list("KB_RM_CURTAINS", W.curtains)}
${list("KB_RM_BLINDS", W.blinds)}
float kbRmH(float x) { return fract(sin(x * 127.1 + 311.7) * 43758.5453); }
// A ray against a box: the distance in, or a long way when it misses; the face it enters by.
float kbRmBox(vec3 o, vec3 d, vec3 lo, vec3 hi, out vec3 n) {
  vec3 inv = 1.0 / d, t0 = (lo - o) * inv, t1 = (hi - o) * inv, a = min(t0, t1), b = max(t0, t1);
  float tn = max(max(a.x, a.y), a.z), tf = min(min(b.x, b.y), b.z);
  n = tn == a.x ? vec3(-sign(d.x), 0.0, 0.0) : tn == a.y ? vec3(0.0, -sign(d.y), 0.0) : vec3(0.0, 0.0, -sign(d.z));
  return (tn > tf || tf < 0.0 || tn < 0.0) ? 1e9 : tn;
}
// The room behind a pane w by h (m), the eye's ray d from o on the glass (x along, y up, z out of
// the room). hs: four of the window's hashes. light: the day's light in the room; lamp: its own.
vec3 kbRmRoom(vec3 o, vec3 d, float w, float h, vec4 hs, vec3 light, vec3 lamp) {
  float W = max(w + 1.3, 2.5) * (0.9 + 0.35 * hs.w);
  float ox = (hs.y - 0.5) * 0.5 * (W - w);
  float fy = -h * 0.5 - (0.72 + 0.22 * hs.z);
  float cy = max(fy + 2.6 + 0.35 * hs.x, h * 0.5 + 0.2);
  float D = 3.0 + 2.8 * hs.w;
  vec3 lo = vec3(ox - W * 0.5, fy, -D), hi = vec3(ox + W * 0.5, cy, 0.0);
  vec3 sd = vec3(abs(d.x) > 1e-4 ? d.x : 1e-4, abs(d.y) > 1e-4 ? d.y : 1e-4, min(d.z, -1e-4));
  vec3 tb = (mix(lo, hi, step(0.0, sd)) - o) / sd;
  float t = min(min(tb.x, tb.y), tb.z);
  vec3 p = o + sd * t;
  int ip = int(hs.y * 11.99), it = int(hs.z * 3.99), iw = int(hs.w * 3.99), ifb = int(fract(hs.x * 7.3) * 7.99);
  vec3 paint = KB_RM_WALLS[ip], trim = KB_RM_TRIMS[it], wood = KB_RM_FLOORS[iw];
  vec3 col; float face;
  if (t == tb.z) {
    // The back wall: its skirting, and a picture.
    col = p.y < fy + 0.11 ? trim : paint; face = 0.9;
    vec2 pc = vec2(ox + (hs.z - 0.5) * 0.8, fy + 1.55);
    vec2 ph = vec2(0.28 + 0.2 * hs.x, 0.2 + 0.12 * hs.w);
    vec2 q = abs(p.xy - pc);
    if (q.x < ph.x && q.y < ph.y) col = (q.x > ph.x - 0.035 || q.y > ph.y - 0.035) ? mix(vec3(0.12, 0.09, 0.06), vec3(0.62, 0.5, 0.3), step(0.6, hs.z))
      : mix(KB_RM_CURTAINS[int(fract(hs.w * 5.1) * 7.99)], KB_RM_FABRIC[int(fract(hs.y * 3.7) * 7.99)], smoothstep(-0.1, 0.1, (p.x - pc.x) + (p.y - pc.y) * 0.7));
  } else if (t == tb.x) {
    col = p.y < fy + 0.11 ? trim : paint; face = 0.74;
  } else if (sd.y < 0.0) {
    // The floor: planks along the room, each a shade of its own, the seams darker.
    float k = floor(p.x / 0.13), s = fract(p.x / 0.13);
    col = wood * (0.84 + 0.28 * kbRmH(k + hs.w * 17.0)) * (s < 0.06 ? 0.7 : 1.0); face = 1.0;
  } else {
    // The ceiling, and the lamp in its middle.
    col = trim * 0.92; face = 0.7;
    if (length(p.xz - vec2(ox, -D * 0.5)) < 0.17) { col = vec3(0.95, 0.92, 0.85); face = 0.9 + 5.0 * dot(lamp, vec3(0.33)); }
  }
  // Against the back wall: a sofa, a bed end on, a sideboard or a desk; against a side wall, a
  // tall shelf of books or a wardrobe.
  vec3 n;
  float kind = fract(hs.x * 3.3);
  float bw = 1.3 + 0.9 * hs.z, bh = kind < 0.35 ? 0.82 : kind < 0.6 ? 0.58 : kind < 0.85 ? 0.86 : 0.76;
  float bd = kind < 0.35 ? 0.88 : kind < 0.6 ? 2.0 : 0.46;
  float bx = ox + (fract(hs.w * 9.1) - 0.5) * (W - bw) * 0.6;
  float tf = kbRmBox(o, sd, vec3(bx - bw * 0.5, fy, -D), vec3(bx + bw * 0.5, fy + bh, -D + bd), n);
  if (tf < t) {
    t = tf; p = o + sd * t;
    col = kind < 0.6 ? KB_RM_FABRIC[ifb] : wood * 0.95;
    if (kind < 0.35 && p.y > fy + 0.45 && p.z < -D + bd * 0.62) col *= 0.82;   // the sofa's back above its seat
    if (kind >= 0.35 && kind < 0.6 && p.y > fy + bh - 0.06) col = trim * 1.02;   // the bed's sheet
    face = n.y > 0.5 ? 1.0 : n.z > 0.5 ? 0.86 : 0.7;
  }
  float side = hs.y < 0.5 ? -1.0 : 1.0, sw = 0.8 + 0.3 * hs.x;
  vec3 slo = vec3(side < 0.0 ? lo.x : hi.x - 0.38, fy, -D * 0.5 - sw * 0.5), shi = vec3(side < 0.0 ? lo.x + 0.38 : hi.x, fy + 1.75 + 0.3 * hs.z, -D * 0.5 + sw * 0.5);
  float ts = fract(hs.z * 5.7) < 0.7 ? kbRmBox(o, sd, slo, shi, n) : 1e9;
  if (ts < t) {
    t = ts; p = o + sd * t;
    bool books = fract(hs.w * 2.9) < 0.6;
    col = books ? mix(wood, trim, step(0.5, hs.x)) : wood * 1.1;
    if (books && abs(n.x) > 0.5) {
      float shelf = fract((p.y - fy) / 0.34), bk = floor(p.z / 0.045);
      col = shelf < 0.08 ? col : KB_RM_FABRIC[int(kbRmH(bk + floor((p.y - fy) / 0.34) * 13.0) * 7.99)] * (0.7 + 0.5 * kbRmH(bk * 3.1));
      if (shelf > 0.08 && shelf < 0.2 + 0.4 * kbRmH(bk * 7.7)) col = vec3(0.05);   // over the books' tops
    }
    face = abs(n.x) > 0.5 ? 0.86 : n.y > 0.5 ? 0.95 : 0.78;
  }
  // The day's light falls off away from the window and into the corners; the lamp's from the
  // ceiling's middle.
  float fall = mix(1.0, 0.5, clamp(-p.z / D, 0.0, 1.0));
  float e = min(min(p.x - lo.x, hi.x - p.x), min(p.y - lo.y, hi.y - p.y));
  e = min(e, p.z + D + (t == tb.z ? 9.0 : 0.0));
  float ao = 0.68 + 0.32 * smoothstep(0.0, 0.4, e);
  float near = 1.0 / (1.0 + 0.35 * dot(p - vec3(ox, cy, -D * 0.5), p - vec3(ox, cy, -D * 0.5)));
  return col * face * ao * (light * fall + lamp * (0.25 + 1.1 * near));
}
// What hangs behind the glass: its colour and how much of the room it hides. x from the pane's
// left and y down from its top (m); w, h the pane's size; k the window's dressing hash, hs its others.
vec4 kbRmDress(float x, float y, float w, float h, float k, vec4 hs) {
  float lower = 0.18 + 0.72 * hs.w;                       // how far down a blind or a shade is
  if (k < ${cum[0].toFixed(4)}) return vec4(0.0);
  if (k < ${cum[1].toFixed(4)}) {
    // Venetian blinds: slats, each lit along its curve; tilted open, the room in the gaps.
    if (y > h * lower) return vec4(0.0);
    vec3 c = KB_RM_BLINDS[int(fract(hs.x * 4.7) * 3.99)];
    float s = fract(y / ${W.slat_m.toFixed(4)});
    bool open = fract(hs.z * 6.1) < ${W.open_share.toFixed(3)};
    float gap = open ? 0.42 : 0.07;
    float rail = step(h * lower - 0.03, y);
    if (s > 1.0 - gap && rail < 0.5) return vec4(c * 0.35, open ? 0.0 : 0.85);
    return vec4(c * mix(0.72, 1.06, smoothstep(0.0, 0.7, s)) * (rail > 0.5 ? 0.8 : 1.0), 1.0);
  }
  if (k < ${cum[3].toFixed(4)}) {
    // A roller shade, or a roman one folded every 16 cm; its hem a little darker.
    if (y > h * lower) return vec4(0.0);
    vec3 c = KB_RM_BLINDS[int(fract(hs.y * 4.3) * 3.99)] * (fract(hs.x * 3.1) < 0.3 ? vec3(0.93, 0.95, 1.0) : vec3(1.0));
    float roman = k > ${cum[2].toFixed(4)} ? 1.0 : 0.0;
    float f = fract((h * lower - y) / 0.16);
    float shade = mix(1.0, 0.82 + 0.22 * smoothstep(0.0, 0.85, f), roman) * (y > h * lower - 0.03 ? 0.82 : 1.0);
    return vec4(c * shade, 0.97);
  }
  if (k < ${cum[4].toFixed(4)}) {
    // Curtains: a panel each side, gathered in folds; drawn back some way, or across with a slit.
    vec3 c = KB_RM_CURTAINS[int(fract(hs.x * 7.7) * 7.99)];
    bool across = fract(hs.z * 4.9) < 0.14;
    float cw = across ? w * 0.5 - 0.015 : w * (0.1 + 0.26 * hs.w);
    float fromEdge = min(x, w - x);
    float sheer = fract(hs.y * 8.3) < ${W.sheer_share.toFixed(3)} ? 1.0 : 0.0;
    float fold = 0.72 + 0.28 * cos(6.2831853 * (x / 0.085 + 0.3 * sin(y * 3.0)));
    if (fromEdge < cw) return vec4(c * fold, 1.0);
    if (sheer > 0.5) return vec4(vec3(0.94, 0.93, 0.9) * (0.88 + 0.12 * fold), 0.5);
    return vec4(0.0);
  }
  // A cafe curtain over the lower half, on a rod.
  if (y < h * 0.5) return vec4(0.0);
  float fold = 0.78 + 0.22 * cos(6.2831853 * x / 0.06);
  return vec4(KB_RM_CURTAINS[int(fract(hs.w * 3.3) * 7.99)] * fold * (y < h * 0.5 + 0.025 ? 0.5 : 1.0), 0.95);
}
#endif`;
}
//: Draws the room behind a window's glass into ``material`` (patched after nightWindows and
//: facadeGlass, whose uniforms it shares). ``frame``: "pane" or "wall", as above.
function windowRoom(material, { frame = "pane" } = {}) {
  if (!material || !material.isMeshStandardMaterial || !material.map) return material;
  const f = (v) => Number(v).toFixed(5);
  return patchMaterial(material, frame === "pane" ? "kbWindowRoomPane" : "kbWindowRoomWall", (sh) => {
    const W = WINDOW_ROOM;
    sh.uniforms.kbNight = NIGHT.night; sh.uniforms.kbLit = NIGHT.lit; sh.uniforms.kbWarm = NIGHT.warm;
    sh.uniforms.kbGlassCube ||= { value: glassCube() };
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 kbRmW; varying vec3 kbRmC; varying vec3 kbRmX; varying vec3 kbRmY; varying float kbRmInst; varying float kbRmPick;")
      .replace("#include <project_vertex>", `#include <project_vertex>
{ mat4 kbIM = modelMatrix; kbRmInst = 0.0; kbRmPick = 0.0;
#ifdef USE_INSTANCING
  kbIM = modelMatrix * instanceMatrix; kbRmInst = 1.0; kbRmPick = length(instanceMatrix[2].xyz) * 2.0 - 1.0;
#endif
  kbRmW = (kbIM * vec4(transformed, 1.0)).xyz; kbRmC = kbIM[3].xyz; kbRmX = kbIM[0].xyz; kbRmY = kbIM[1].xyz; }`);
    const decl = (re, text) => (re.test(sh.fragmentShader) ? "" : text);
    const uniforms = decl(/uniform\s+float\s+kbNight\s*;/, "uniform float kbNight; ") + decl(/uniform\s+float\s+kbLit\s*;/, "uniform float kbLit; ")
      + decl(/uniform\s+vec3\s+kbWarm\s*;/, "uniform vec3 kbWarm; ") + decl(/uniform\s+samplerCube\s+kbGlassCube\s*;/, "uniform samplerCube kbGlassCube; ");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec3 kbRmW; varying vec3 kbRmC; varying vec3 kbRmX; varying vec3 kbRmY; varying float kbRmInst; varying float kbRmPick;\n${uniforms}\n${windowRoomGlsl()}`)
      // (The glass is drawn opaque: its picture's alpha, a third, was tested and hashed away
      // before the room was drawn into it, and the pane sparkled with the wall behind.)
      .replace("#include <alphatest_fragment>", `#ifdef USE_MAP
{ float kbRa0 = texture2D(map, vMapUv).a;
  diffuseColor.a = mix(diffuseColor.a, 1.0, ${frame === "pane" ? "smoothstep(0.08, 0.16, kbRa0) * (1.0 - smoothstep(0.7, 0.85, kbRa0))" : "0.0"}); }
#endif
#include <alphatest_fragment>`)
      .replace("#include <opaque_fragment>", `#ifdef USE_MAP
{
  float kbRa = texture2D(map, vMapUv).a;
  // The glass: in a pane's picture its grey layer (a third opaque), in a wall's its marked alpha.
  float kbRg = ${frame === "pane" ? "smoothstep(0.08, 0.16, kbRa) * (1.0 - smoothstep(0.7, 0.85, kbRa))" : "smoothstep(0.08, 0.2, kbRa) * (1.0 - smoothstep(0.55, 0.62, kbRa))"};
  if (kbRg > 0.01) {
    vec2 kbU = vMapUv;
#ifndef FLAT_SHADED
    vec3 kbGn = normalize(inverseTransformDirection(vNormal, viewMatrix));
#else
    vec3 kbGn = normalize(inverseTransformDirection(cross(dFdx(vViewPosition), dFdy(vViewPosition)), viewMatrix));
#endif
    vec3 kbT, kbUp, kbC; float kbW, kbHh; vec2 kbP;
    ${frame === "pane" ? `
    // The pane's own frame: its plane's axes, which span it (an instance's matrix), or found from
    // the picture's change across the screen. (USE_INSTANCING is the vertex shader's only: the
    // fragment is told by kbRmInst.)
    kbT = kbRmX; kbUp = kbRmY; kbC = kbRmC;
    if (kbRmInst < 0.5) { vec2 kbDx = dFdx(kbU), kbDy = dFdy(kbU); vec3 kbPx = dFdx(kbRmW), kbPy = dFdy(kbRmW);
      float kbDet = kbDx.x * kbDy.y - kbDx.y * kbDy.x;
      if (abs(kbDet) > 1e-14) { kbT = (kbPx * kbDy.y - kbPy * kbDx.y) / kbDet; kbUp = (kbPy * kbDx.x - kbPx * kbDy.x) / kbDet;
        kbC = kbRmW + kbT * (0.5 - kbU.x) + kbUp * (0.5 - kbU.y); } }
    kbW = length(kbT); kbHh = length(kbUp);
    kbP = (kbU - 0.5) * vec2(kbW, kbHh);` : `
    // A wall's rooms, a cell of it each.
    { vec2 kbDx = dFdx(kbU), kbDy = dFdy(kbU); vec3 kbPx = dFdx(kbRmW), kbPy = dFdy(kbRmW);
      float kbDet = kbDx.x * kbDy.y - kbDx.y * kbDy.x;
      kbT = abs(kbDet) > 1e-14 ? (kbPx * kbDy.y - kbPy * kbDx.y) / kbDet : vec3(1.0, 0.0, 0.0);
      kbUp = abs(kbDet) > 1e-14 ? (kbPy * kbDx.x - kbPx * kbDy.x) / kbDet : vec3(0.0, 1.0, 0.0); }
    // (Its axes from the face's own normal, exact: the screen's change in a position thousands of
    // metres out is a few per cent off, and the room it framed was scattered pixel by pixel.)
    vec3 kbTn = normalize(cross(vec3(0.0, 1.0, 0.0), kbGn));
    if (dot(kbTn, kbT) < 0.0) kbTn = -kbTn;
    vec2 kbCellM = vec2(${f(W.cell_m[0])}, ${f(W.cell_m[1])});
    vec2 kbQ = vec2(dot(kbRmW, kbTn), kbRmW.y) / kbCellM;
    kbW = 1.2; kbHh = 1.5;
    kbP = (fract(kbQ) - 0.5) * kbCellM * vec2(0.6, 0.75);
    kbC = kbRmW + kbTn * (0.5 - fract(kbQ.x)) * kbCellM.x + vec3(0.0, (0.5 - fract(kbQ.y)) * kbCellM.y, 0.0);`}
    vec3 kbTx, kbUy, kbNz;
    if (${frame === "pane" ? "kbRmInst > 0.5" : "false"}) { kbTx = normalize(kbT); kbUy = normalize(kbUp - kbTx * dot(kbUp, kbTx)); kbNz = normalize(cross(kbTx, kbUy)); }
    else { kbNz = kbGn; kbTx = normalize(cross(vec3(0.0, 1.0, 0.0), kbGn)); if (dot(kbTx, kbT) < 0.0) kbTx = -kbTx; kbUy = normalize(cross(kbNz, kbTx)); if (kbUy.y < 0.0) kbUy = -kbUy; }
    if (dot(kbNz, cameraPosition - kbC) < 0.0) { kbNz = -kbNz; kbTx = -kbTx; kbP.x = -kbP.x; }
    vec3 kbD = normalize(kbRmW - cameraPosition);
    vec3 kbDl = vec3(dot(kbD, kbTx), dot(kbD, kbUy), dot(kbD, kbNz));
    // The window's own hashes: the first is nightWindows' (its lit ones lit here too).
    float kbH0 = fract(sin(dot(floor(kbC / vec3(1.1, 1.4, 1.1)), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
    vec4 kbHs = vec4(fract(kbH0 * 91.37 + 0.13), fract(kbH0 * 517.3 + 0.71), fract(kbH0 * 33.7 + 0.29), fract(kbH0 * 7.13 + 0.57));
    // What hangs in it: one design for each shape of window a building has (module 07 dressWindows;
    // a house's far windows carry it in their matrices). Glass marked in a wall's picture knows no
    // building: one design for nine metres of wall, up all its floors.
    float kbHg = floor((kbRmInst > 0.5 ? kbRmPick : fract(sin(floor((kbC.x + kbC.z) / 9.0) * 41.3) * 43758.5453)) * 1024.0 + 0.5) / 1024.0;
    // (Blinds, curtains or nothing by the same shares as the house built near you: house-detail.mjs
    // windowDressing.)
    float kbK = kbHg < ${f(WINDOW_ROOM.near[0])} ? mix(${f(W.dress[0])}, ${f(W.dress[0] + W.dress[1] + W.dress[2] + W.dress[3])}, kbHg / ${f(WINDOW_ROOM.near[0])} * 0.999)
      : kbHg < ${f(WINDOW_ROOM.near[1])} ? mix(${f(W.dress[0] + W.dress[1] + W.dress[2] + W.dress[3])}, ${f(1 - W.dress[5])}, (kbHg - ${f(WINDOW_ROOM.near[0])}) / ${f(WINDOW_ROOM.near[1] - WINDOW_ROOM.near[0])} * 0.999) : 0.0;
    vec4 kbDs = vec4(fract(kbHg * 91.37 + 0.13), fract(kbHg * 517.3 + 0.71), fract(kbHg * 33.7 + 0.29), fract(kbHg * 7.13 + 0.57));
    float kbOn = kbNight * step(kbH0, kbLit);
    vec3 kbDay = vec3(${W.indoor.day.map(f).join(", ")}) * mix(1.0, ${f(W.indoor.night)}, kbNight);
    vec3 kbSky = kbDay * 1.15, kbSun = kbDay * 0.5;
    vec3 kbLamp = kbWarm * kbOn * ${f(W.indoor.lamp)} * (0.6 + 0.6 * fract(kbH0 * 13.0));
    vec3 kbRoom = kbRmRoom(vec3(kbP, 0.0), kbDl, kbW, kbHh, kbHs, kbDay, kbLamp);
    // What hangs behind the glass (lit through it by day, glowing with the lamp at night).
    ${frame === "pane" ? `
    float kbG0 = 4.0 / 128.0, kbG1 = 124.0 / 128.0;
    float kbGx = clamp((kbU.x - kbG0) / (kbG1 - kbG0), 0.0, 1.0) * kbW, kbGy = clamp((kbG1 - kbU.y) / (kbG1 - kbG0), 0.0, 1.0) * kbHh;` : `
    // (In a wall's picture the pane's edges are found in it: whether the picture is still glass a
    // blind's drop above, or a curtain's width to either side.)
    vec2 kbUv = vec2(1.0 / max(length(kbT), 1e-3), 1.0 / max(length(kbUp), 1e-3));   // the picture's u and v a metre
    float kbDrop = 0.25 + 0.8 * kbDs.w, kbCw = 0.1 + 0.22 * kbDs.w;
    float kbUpA = texture2D(map, kbU + vec2(0.0, kbDrop * kbUv.y)).a;
    float kbSideA = max(texture2D(map, kbU - vec2(kbCw * kbUv.x, 0.0)).a, texture2D(map, kbU + vec2(kbCw * kbUv.x, 0.0)).a);
    // (As the pane's: a blind from the head down, curtains in from the sides; given as the
    // pane's own measures, a pane the dressing just reaches.)
    float kbBlind = step(0.9, kbUpA), kbCurt = step(0.9, kbSideA);
    float kbGy = kbBlind > 0.5 ? mod(kbRmW.y, 0.5) : 9.0, kbGx = kbCurt > 0.5 ? 0.0 : 9.0;
    kbW = 18.0; kbHh = kbBlind > 0.5 ? 1.0 / (0.18 + 0.72 * kbDs.w) : 0.0;
    kbGx = kbCurt > 0.5 ? mod(dot(kbRmW, kbTn), 0.5) : 9.0;
    kbW = kbCurt > 0.5 ? 1.0 / (0.1 + 0.26 * kbDs.w) + 1.0 : 18.0;
    kbK = min(kbK, ${(W.dress.slice(0,5).reduce((a,b)=>a+b,0) - 0.001).toFixed(4)});   // (no cafe curtain: its half is not found here)`}
    vec4 kbDr = kbRmDress(kbGx, kbGy, kbW, max(kbHh, 0.01), kbK, kbDs);
    vec3 kbDrLit = kbDr.rgb * (kbSky * 0.62 + kbSun * 0.32) + kbDr.rgb * kbLamp * 0.55;
    vec3 kbSee = mix(kbRoom, kbDrLit, kbDr.a);
    ${frame === "pane" ? `
    // The glass set back in its frame: the head's shadow and one jamb's, the bead's groove round
    // it, and a tall sash's meeting rail (in the frame's own colour, read off the picture's edge).
    float kbTop = kbGy, kbBot = kbHh - kbGy, kbSide = mix(kbGx, kbW - kbGx, step(0.5, kbHs.y));
    float kbRev = max(1.0 - smoothstep(0.0, ${f(W.reveal_m)}, kbTop), 0.6 * (1.0 - smoothstep(0.0, ${f(W.reveal_m * 0.6)}, kbSide)));
    kbSee *= 1.0 - ${f(W.reveal)} * kbRev;
    float kbEdge = min(min(kbGx, kbW - kbGx), min(kbTop, kbBot));
    kbSee *= 1.0 - 0.45 * (1.0 - smoothstep(0.0, 0.006, abs(kbEdge - ${f(W.bead_m)})));
    vec3 kbFrame = texture2D(map, vec2(1.5 / 128.0, 0.5)).rgb;
#if defined( USE_COLOR ) && !defined( USE_COLOR_ALPHA )
    kbFrame *= vColor;
#endif
    kbFrame *= kbSky * 0.9 + kbSun * 0.6;
    if (kbHh > 1.1 && kbHs.y > 0.42 && abs(kbGy - kbHh * 0.5) < 0.024) kbSee = kbFrame * (kbGy < kbHh * 0.5 ? 1.0 : 0.72);
    if (kbBot < 0.03) kbSee = kbFrame * 1.08;   // the bottom rail catches the sky` : ""}
    // The glass mirrors the street at a slant, little face on.
    vec3 kbVv = normalize(vViewPosition);
    float kbCos = clamp(abs(dot(normalize(normal), kbVv)), 0.0, 1.0);
    vec3 kbRw = inverseTransformDirection(reflect(-kbVv, normalize(normal)), viewMatrix);
    vec3 kbEnv = textureCube(kbGlassCube, vec3(-kbRw.x, kbRw.yz)).rgb;
    float kbFr = (0.06 + 0.94 * pow(1.0 - kbCos, 4.0)) * mix(0.8, 0.12, kbNight);
    outgoingLight = mix(outgoingLight, mix(kbSee, kbEnv, kbFr), kbRg);
    diffuseColor.a = mix(diffuseColor.a, 1.0, kbRg);
  }
}
#endif
#include <opaque_fragment>`);
  });
}
globalThis.__kerbsideWindowRoom = windowRoom;
//: A wall's weather and its surface (the owner, 2026-12-20: "add some dust onto walls as well as
//: more 3d texture"): the render's small relief in the light, near to (bumps a few centimetres
//: across, gone by ``relief_to_m``); dust washed down it in streaks and gathered in patches, a
//: warm grey over the paint; and under a painted window the run of dirt off its sill.
const WALL_DUST = Object.freeze({ relief: 0.34, relief_m: [0.045, 0.16], relief_to_m: 26, streak: 0.1, patch: 0.08, sill: 0.13, sill_m: 0.4,
  tone: [0.86, 0.83, 0.77] });
function wallDust(material) {
  if (!material || !material.isMeshStandardMaterial) return material;
  const D = WALL_DUST, f = (v) => Number(v).toFixed(5);
  return patchMaterial(material, "kbWallDust", (sh) => {
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 kbWdW;")
      .replace("#include <project_vertex>", `#include <project_vertex>
{ vec4 kbP = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  kbP = instanceMatrix * kbP;
#endif
  kbWdW = (modelMatrix * kbP).xyz; }`);
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>
varying vec3 kbWdW;
float kbWdHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float kbWdN(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(kbWdHash(i), kbWdHash(i + vec3(1, 0, 0)), f.x), mix(kbWdHash(i + vec3(0, 1, 0)), kbWdHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(kbWdHash(i + vec3(0, 0, 1)), kbWdHash(i + vec3(1, 0, 1)), f.x), mix(kbWdHash(i + vec3(0, 1, 1)), kbWdHash(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
float kbWdRelief(vec3 p) { return kbWdN(p / ${f(D.relief_m[0])}) * 0.6 + kbWdN(p / ${f(D.relief_m[1])} + 7.0) * 0.4; }`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
{ // The render's relief, in the light only, on a wall (not a roof) and only near to.
  vec3 kbNw = inverseTransformDirection(normal, viewMatrix);
  float kbNear = 1.0 - smoothstep(${f(D.relief_to_m * 0.4)}, ${f(D.relief_to_m)}, length(vViewPosition));
  if (abs(kbNw.y) < 0.6 && kbNear > 0.0) {
    vec3 kbTa = normalize(cross(vec3(0.0, 1.0, 0.0), kbNw)), kbBa = cross(kbNw, kbTa);
    float kbE = 0.012, kbH0 = kbWdRelief(kbWdW);
    float kbGu = (kbWdRelief(kbWdW + kbTa * kbE) - kbH0) / kbE, kbGv = (kbWdRelief(kbWdW + kbBa * kbE) - kbH0) / kbE;
    vec3 kbBent = normalize(kbNw - (kbTa * kbGu + kbBa * kbGv) * ${f(D.relief)} * 0.01 * kbNear);
    normal = normalize((viewMatrix * vec4(kbBent, 0.0)).xyz);
  } }`)
      .replace("#include <opaque_fragment>", `{
  vec3 kbNw = inverseTransformDirection(normal, viewMatrix);
  float kbWall = 1.0;
#ifdef USE_MAP
  float kbA = texture2D(map, vMapUv).a;
  kbWall = step(0.9, kbA);
#endif
  if (abs(kbNw.y) < 0.6 && kbWall > 0.5) {
    vec3 kbTa = normalize(cross(vec3(0.0, 1.0, 0.0), kbNw));
    float kbAlong = dot(kbWdW, kbTa);
    // Streaks washed down the wall (long upright noise), patches where dust settles.
    float kbSt = smoothstep(0.55, 0.88, kbWdN(vec3(kbAlong * 4.0, kbWdW.y * 0.22, 3.1)));
    float kbPa = smoothstep(0.42, 0.85, kbWdN(kbWdW * 0.33 + 11.0));
    float kbDirt = ${f(D.streak)} * kbSt + ${f(D.patch)} * kbPa;
#ifdef USE_MAP
    // Under a painted window: the sill's run of dirt, fading down the wall.
    { vec2 kbDy = dFdy(vMapUv), kbDx = dFdx(vMapUv); vec3 kbPy = dFdy(kbWdW), kbPx = dFdx(kbWdW);
      float kbDet = kbDx.x * kbDy.y - kbDx.y * kbDy.x;
      if (abs(kbDet) > 1e-14) {
        vec3 kbPv = (kbPy * kbDx.x - kbPx * kbDy.x) / kbDet;
        float kbVm = 1.0 / max(length(kbPv), 1e-3) * sign(kbPv.y + 1e-6);   // the picture's v a metre up
        for (int k = 1; k <= 2; k++) {
          float kbAb = texture2D(map, vMapUv + vec2(0.0, kbVm * ${f(D.sill_m)} * float(k) * 0.5)).a;
          float kbGl = step(0.15, kbAb) * (1.0 - step(0.9, kbAb));
          kbDirt += kbGl * ${f(D.sill)} * (k == 1 ? 1.0 : 0.55) * (0.5 + 0.5 * kbWdN(vec3(kbAlong * 9.0, kbWdW.y * 1.5, 5.0)));
        }
      } }
#endif
    outgoingLight = mix(outgoingLight, outgoingLight * vec3(${D.tone.map(f).join(", ")}), clamp(kbDirt, 0.0, 0.35));
  }
}
#include <opaque_fragment>`);
  });
}
globalThis.__kerbsideWallDust = wallDust;
// ---- the sun's shadows and the light off the street: a low-detail stand-in for the world -------
//
// Nothing here casts a shadow the usual way (a shadow map draws every building, tree and kerb
// again from the sun, every frame). Instead the world near you is kept as a stand-in a metre or
// so coarse -- how high the top of it is at each point, and what colour (docs/proxy-light.mjs
// draws it from above, now and then) -- and the sun is traced through that, once each time it
// has moved: where its light is cut off, how much of the sky a street can see, and how much
// sunlight the ground and the fronts across the way throw back. Every lit material then looks
// those three things up in two small pictures: a pair of texture reads a pixel.
// (After Unreal's Lumen, cut down: it traces a simplified copy of the scene and keeps the light
// on a low-detail cache of its surfaces; this keeps one height and one colour a point.)
// One for the page and every region attached to it, as the night is.
const PROXY_LIGHT = globalThis.__kerbsideProxyLight ||= {
  map: { value: null },                                   // r: shadow's top, g: sky seen, b: the surface's height, a: the edge's softness
  bounce: { value: null },                                // the share of sunlight thrown back, by colour
  box: { value: new THREE.Vector4(0, 0, 0, 0) },          // centre x, centre z, 1 / extent, the height the map counts from
  k: { value: new THREE.Vector4(0, 0, 1, 0) },            // shadow strength, the map's texel (m), sky strength, whether the map is there at all
  lampMap: { value: null },                               // the street lamps' pools of light, from above
  lamp: { value: new THREE.Vector4(0, 0, 0, 0) },         // the lamps' colour, and (w) how much dappled light comes through a tree
  lamps: [],                                              // every lamp head, [x, y, z, ...]: module 21 puts them here
  captureHooks: new Set(),                                // {before(), after()}: what moves shows only what stands still (view.mjs)
  sun: { value: new THREE.Vector3(0, 0, 0) },             // the sun's light, as bounced
  dynamic: new Set(),                                     // what moves: left out of the stand-in
  missed: 0,
};
// Fine shadows near you (docs/fine-shadows.mjs): the square about you as the sun sees it, what
// stands still and what moves, and the matrix that takes a point of the world into them.
PROXY_LIGHT.fineMap ||= { value: null };
PROXY_LIGHT.fineMoving ||= { value: null };
PROXY_LIGHT.fineMat ||= { value: new THREE.Matrix4() };
PROXY_LIGHT.fineK ||= { value: new THREE.Vector4(0, 1 / 2048, 0.07, 0.0001) };   // strength, a texel, the look-up's step off the surface (m), the depth it is brought forward
PROXY_LIGHT.fineDir ||= { value: new THREE.Vector3(0, 1, 0) };                    // towards the sun
PROXY_LIGHT.fineMatM ||= { value: new THREE.Matrix4() };                           // the moving map's (drawn from the sun as it is now)
PROXY_LIGHT.fineWarp ||= { value: new THREE.Vector4(0, 0, 1 / 699, 0) };          // the still map read as the sun is now: uv a metre toward it, depth a metre toward it, on
// How each material meets the sun (docs/reflectance.mjs): x its roughness (under 0: the drawn
// material's own), y the share it mirrors head on. One uniform to a material, so the catalogue's
// figures arrive without a program being compiled again.
PROXY_LIGHT.optics ||= new WeakMap();
PROXY_LIGHT.opticsPlain ||= { value: new THREE.Vector2(-1, 0.04) };
PROXY_LIGHT.opticsOf ||= function opticsOf(material) {
  if (!material) return PROXY_LIGHT.opticsPlain;
  let u = PROXY_LIGHT.optics.get(material);
  if (!u) PROXY_LIGHT.optics.set(material, u = { value: new THREE.Vector2(-1, 0.04) });
  return u;
};
//: A room's share of the sky's light (KB_INDOOR): what comes in through its windows, spread over
//: the room, against the open street's 1. (Daylight factors in a lit room run 2-5% of the open
//: sky's illuminance; the eye's adaptation, which the exposure stands for, brings that most of
//: the way back -- 0.55 reads as a room by day, not a cave.)
PROXY_LIGHT.indoorSky ??= 0.55;
//: How much of that light has been round the room before it lands: off the floor and the walls, it
//: comes from every side alike. (The open street's has a sky above and next to nothing below: in a
//: room that left every ceiling black, and the walls and the woodwork on them near it.)
PROXY_LIGHT.indoorRound ??= 0.65;
//: Mark everything under ``object`` as a room's (KB_INDOOR): its materials are lit as a room is.
//: A material already drawn is given its new shader (and the compile gate holds what draws it).
PROXY_LIGHT.indoorLight ||= function indoorLight(object) {
  if (!object?.traverse) return object;
  object.traverse((o) => {
    const list = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of list) {
      if (!m || m.userData.kbIndoor || m.isShaderMaterial || m.isMeshBasicMaterial || m.isSpriteMaterial || m.isLineBasicMaterial) continue;
      m.userData.kbIndoor = true;
      if (typeof renderer !== "undefined" && renderer.properties.get(m).currentProgram) { m.needsUpdate = true; if (typeof compileGateMaterial === "function") compileGateMaterial(m); }
    }
  });
  return object;
};
globalThis.__kerbsideIndoorLight = PROXY_LIGHT.indoorLight;
//: The fog as three.js draws it, but for its colour towards the sun (or the moon, faintly).
PROXY_LIGHT.haze ??= `#ifdef USE_FOG
{
  vec3 kbHaze = fogColor;
  #if NUM_DIR_LIGHTS > 0
  vec3 kbHC = directionalLights[0].color; float kbHI = max(kbHC.r, max(kbHC.g, kbHC.b));
  float kbHS = max(0.0, dot(normalize(-vViewPosition), directionalLights[0].direction));
  kbHaze = mix(kbHaze, kbHC / max(kbHI, 0.001), 0.5 * kbHS * kbHS * kbHS * kbHS * min(1.0, kbHI * 0.12));
  #endif
  #ifdef FOG_EXP2
  float fogFactor = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
  #else
  float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
  #endif
  gl_FragColor.rgb = mix(gl_FragColor.rgb, kbHaze, fogFactor);
}
#endif`;
//: The lookup, put into a lit material's shader (``shader`` as onBeforeCompile is given it). A
//: material with no lighting of its own (a sign, a lamp, the sky) is left as it is.
PROXY_LIGHT.patch ||= function proxyLightPatch(shader, material) {
  const P = globalThis.__kerbsideProxyLight;
  if (!shader || shader.uniforms.kbPLMap || !shader.fragmentShader.includes("#include <lights_fragment_begin>") || !shader.vertexShader.includes("#include <project_vertex>")) return;
  const begin = THREE.ShaderChunk.lights_fragment_begin, call = "getDirectionalLightInfo( directionalLight, directLight );";
  if (!begin.includes(call)) { if (!P.missed++) console.warn("kerbside: this three.js lights differently; no shadows"); return; }
  shader.uniforms.kbPLMap = P.map; shader.uniforms.kbPLBounce = P.bounce; shader.uniforms.kbPLBox = P.box; shader.uniforms.kbPLK = P.k; shader.uniforms.kbPLSun = P.sun; shader.uniforms.kbPLLampMap = P.lampMap; shader.uniforms.kbPLLamp = P.lamp;
  shader.uniforms.kbFSMap = P.fineMap; shader.uniforms.kbFSMoving = P.fineMoving; shader.uniforms.kbFSMat = P.fineMat; shader.uniforms.kbFSK = P.fineK; shader.uniforms.kbFSDir = P.fineDir; shader.uniforms.kbFSMatM = P.fineMatM; shader.uniforms.kbFSW = P.fineWarp; shader.uniforms.kbSOpt = P.opticsOf(material);
  // A room's own materials (indoorLight): lit as a room is, never by the street's stand-in.
  if (material?.userData?.kbIndoor) shader.fragmentShader = `#define KB_INDOOR\n#define KB_INDOOR_SKY ${PROXY_LIGHT.indoorSky.toFixed(3)}\n#define KB_INDOOR_ROUND ${PROXY_LIGHT.indoorRound.toFixed(3)}\n` + shader.fragmentShader;
  shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 kbPLw;")
    .replace("#include <project_vertex>", "#include <project_vertex>\n{ vec4 kbPLp = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\nkbPLp = instanceMatrix * kbPLp;\n#endif\nkbPLw = (modelMatrix * kbPLp).xyz; }");
  // (KB_PROXY_LIGHT: the stand-in's maps are in this program -- the concrete's weather reads them
  // for where a tree's crown is overhead and where a wall shuts off the sky.)
  shader.fragmentShader = ("#define KB_PROXY_LIGHT\n" + shader.fragmentShader)
    .replace("#include <common>", "#include <common>\nvarying vec3 kbPLw;\nuniform sampler2D kbPLMap; uniform sampler2D kbPLBounce; uniform vec4 kbPLBox; uniform vec4 kbPLK; uniform vec3 kbPLSun; uniform sampler2D kbPLLampMap; uniform vec4 kbPLLamp;\nuniform sampler2D kbFSMap; uniform sampler2D kbFSMoving; uniform mat4 kbFSMat; uniform vec4 kbFSK; uniform vec3 kbFSDir; uniform mat4 kbFSMatM; uniform vec4 kbFSW; uniform vec2 kbSOpt;\nfloat kbFSLit(sampler2D kbFSm, vec2 kbFSuv, float kbFSz) { return step(kbFSz, texture2D(kbFSm, kbFSuv).r); }\nfloat kbFSPcf(sampler2D kbFSm, vec2 kbFSuv, float kbFSz, float kbFSt) { vec2 kbFt = kbFSuv / kbFSt - 0.5, kbFf = fract(kbFt), kbFb = (floor(kbFt) + 0.5) * kbFSt; return mix(mix(kbFSLit(kbFSm, kbFb, kbFSz), kbFSLit(kbFSm, kbFb + vec2(kbFSt, 0.0), kbFSz), kbFf.x), mix(kbFSLit(kbFSm, kbFb + vec2(0.0, kbFSt), kbFSz), kbFSLit(kbFSm, kbFb + vec2(kbFSt), kbFSz), kbFf.x), kbFf.y); }\n\n// The fine shadow at this point: 1 lit, 0 in shadow; kbFe how much the fine map has to say here\n// (0 outside its square, with it off, or on a surface turned from the sun).\nfloat kbFine(vec3 kbN, out float kbFe) {\n  kbFe = 0.0;\n  if (kbFSK.x <= 0.0) return 1.0;\n  // How square the surface is to the sun. Lit at a slant, the depth across one texel of the map\n  // changes by the texel times the slope's tangent: a fixed bias let each texel shade itself, a\n  // checker of 5.5 cm squares that crawled as the sun moved (docs/100 4.2). The bias grows with the\n  // tangent, and a surface nearly edge-on to the sun -- which the sun hardly lights anyway -- is\n  // left to the stand-in's own shadow.\n  float kbNL = dot(kbN, kbFSDir), kbNLc = clamp(kbNL, 0.0, 1.0);\n  float kbTan = min(10.0, sqrt(max(0.0, 1.0 - kbNLc * kbNLc)) / max(kbNLc, 0.05));\n  vec4 kbFw = vec4(kbPLw + kbN * (kbFSK.z * (1.0 - 0.7 * kbNLc)), 1.0);\n  vec4 kbFp = kbFSMat * kbFw, kbFm = kbFSMatM * kbFw;\n  vec2 kbFi = min(kbFp.xy, 1.0 - kbFp.xy);\n  kbFe = smoothstep(0.0, 1.0, clamp(min(kbFi.x, kbFi.y) * 8.0, 0.0, 1.0)) * kbFSK.x * step(kbFp.z, 1.0) * step(0.0, kbFp.z) * smoothstep(0.03, 0.12, kbNL);\n  if (kbFe <= 0.0) return 1.0;\n  float kbFz = kbFp.z - kbFSK.w * (1.0 + kbTan);\n  // The still map was drawn with the sun a little back along its path: the point's line to the sun\n  // now is followed across it (fine-shadows.mjs warp). First the thing that shaded it then, so far\n  // along; else a few steps out toward the sun. The first that stands in the line is what shades\n  // it now, and the map is read there.\n  vec2 kbFuv = kbFp.xy; float kbFzs = kbFz;\n  if (kbFSW.w > 0.0) {\n    float kbFk = 1.0 / 699.0, kbFhit = -1.0;\n    float kbFt0 = max(0.0, (kbFz - texture2D(kbFSMap, kbFp.xy).r) / kbFk);\n    if (kbFt0 > 0.05 && texture2D(kbFSMap, kbFp.xy + kbFSW.xy * kbFt0).r < kbFz - kbFt0 * kbFSW.z - 0.0004) kbFhit = kbFt0;\n    for (int kbFj = 0; kbFj < 4; kbFj++) {\n      if (kbFhit >= 0.0) break;\n      float kbFtj = kbFj == 0 ? 1.5 : kbFj == 1 ? 5.0 : kbFj == 2 ? 12.0 : 26.0;\n      if (texture2D(kbFSMap, kbFp.xy + kbFSW.xy * kbFtj).r < kbFz - kbFtj * kbFSW.z - 0.0004) kbFhit = kbFtj;\n    }\n    float kbFtu = kbFhit >= 0.0 ? kbFhit : kbFt0;\n    kbFuv = kbFp.xy + kbFSW.xy * kbFtu; kbFzs = kbFz - kbFtu * kbFSW.z;\n  }\n  return min(kbFSPcf(kbFSMap, kbFuv, kbFzs, kbFSK.y), kbFSPcf(kbFSMoving, kbFm.xy, kbFm.z - kbFSK.w * (1.0 + kbTan), kbFSK.y));\n}")
    .replace("#include <lights_fragment_begin>", `float kbLit = 1.0, kbSky = 1.0; vec3 kbBnc = vec3(0.0);
#ifdef KB_INDOOR
// A room (its walls, floors, ceilings, what is in it): under its own roof, lit as a room is. The
// sun only where it comes in through an opening -- the fine map, the sun's own view, says where --
// and none where that map is not to hand; the sky's light through the windows, even across the
// room. Never the street's stand-in, whose texels are metres: read on a room's wall it painted soft
// squares that changed as the square was drawn again (docs/100 4.2).
{
  vec3 kbN = inverseTransformDirection(nonPerturbedNormal, viewMatrix);
  float kbFe = 0.0, kbFl = kbFine(kbN, kbFe);
  kbLit = kbFe * kbFl;
  kbSky = KB_INDOOR_SKY;
}
#else
if (kbPLK.w > 0.0) {
  // (The surface's own normal, not its normal map's: where the maps are read, and how square it
  // stands to the sun, are the face's -- read by the relief's every board edge, leaf and brick,
  // the shadow speckled and its edge stepped across a fence: docs/108.)
  vec3 kbN = inverseTransformDirection(nonPerturbedNormal, viewMatrix);
  // Looked up a texel and a half out from the surface: a wall reads the street it faces, not the roof behind it.
  vec2 kbAt = kbPLw.xz + kbN.xz * kbPLK.y * 1.6 - kbPLBox.xy;
  vec2 kbUv = vec2(kbAt.x, -kbAt.y) * kbPLBox.z + 0.5;
  vec2 kbIn = min(kbUv, 1.0 - kbUv);
  // The shadows fade out over the square's last eighth (from about 400 m on foot), not at a line.
  float kbEdge = smoothstep(0.0, 1.0, clamp(min(kbIn.x, kbIn.y) * 8.0, 0.0, 1.0));
  if (kbEdge > 0.0) {
    vec4 kbL = texture2D(kbPLMap, kbUv);
    float kbY = kbPLw.y - kbPLBox.w;
    kbLit = mix(1.0, smoothstep(-kbL.a, kbL.a, kbY - kbL.r + 0.3), kbEdge * kbPLK.x);
    float kbOpen = clamp((kbY - kbL.b) / 22.0, 0.0, 1.0);
    kbSky = mix(1.0, mix(kbL.g, 1.0, kbOpen), kbEdge * kbPLK.z);
    // Close shade. Under something -- a balcony, an awning, a deck, a crown: the stand-in's top
    // stands well over this point -- the sky's light comes in from the side only; and a wall's
    // foot, where it meets the pavement, sees half the sky the wall above it does.
    float kbUnder = smoothstep(1.4, 3.6, kbL.b - kbY) * (1.0 - smoothstep(9.0, 16.0, kbL.b - kbY));
    float kbFoot = (1.0 - smoothstep(0.0, 1.1, kbY - kbL.b)) * (1.0 - smoothstep(0.2, 0.6, abs(kbN.y)));
    kbSky *= 1.0 - (0.34 * kbUnder + 0.2 * kbFoot * (1.0 - kbUnder)) * kbEdge;
    // Near you the shadow is the fine one: is anything between this point and the sun, as the
    // sun sees it? Four texels about the point, weighed by where it lies among them.
    float kbFe = 0.0, kbFl = kbFine(kbN, kbFe);
    if (kbFe > 0.0) kbLit = mix(kbLit, mix(1.0, kbFl, min(1.0, kbPLK.x)), kbFe);
    vec4 kbB = texture2D(kbPLBounce, kbUv);
    kbBnc = kbB.rgb * kbPLSun * (kbEdge * (1.0 - kbOpen) * mix(1.0, 0.35, clamp(kbN.y, 0.0, 1.0)));
    // Under a tree the shadow is not whole: light comes through the leaves in patches.
    float kbLeaf = sin(kbPLw.x * 2.1 + sin(kbPLw.z * 1.3) * 1.7) * sin(kbPLw.z * 2.3 + sin(kbPLw.x * 1.7) * 1.7) * 0.5 + 0.5;
    kbLit = mix(kbLit, max(kbLit, smoothstep(0.38, 0.72, kbLeaf)), kbB.a * kbPLLamp.w * kbEdge);
    // The street lamps: a pool under each, on the street and the foot of the fronts, at night.
    kbBnc += kbPLLamp.rgb * (texture2D(kbPLLampMap, kbUv).r * kbEdge * (1.0 - smoothstep(4.0, 10.0, kbY - kbL.b)));
  }
}
#endif
${begin.replace(call, `${call}\n directLight.color *= kbLit;\n#ifdef KB_CONCRETE\n directLight.color *= ${PROXY_LIGHT.concrete("sun")};\n#endif`)}
#if defined( RE_IndirectDiffuse )
#if defined( KB_INDOOR ) && NUM_HEMI_LIGHTS > 0
irradiance = mix(irradiance, hemisphereLights[0].skyColor * vec3(1.0, 0.96, 0.9), KB_INDOOR_ROUND);
#endif
irradiance = irradiance * kbSky + kbBnc;
#ifdef KB_CONCRETE
// (Concrete in the open takes the sky a little cooler than the sun; in shadow, cooler and darker.)
irradiance *= mix(${PROXY_LIGHT.concrete("shade")}, ${PROXY_LIGHT.concrete("open")}, kbLit);
#endif
#endif`)
    // The sun's glint off a surface that is lit plainly (PLAIN_LIGHT: a matt wall, a road) or is
    // gloss paint on a simple material (a car: KB_GLOSS, its roughness). One microfacet lobe for
    // the one sun, at the surface's own roughness, with the 4% a non-metal mirrors head on and
    // Fresnel's rise to all of it at a glancing angle: tarmac glares towards a low sun and a wall
    // seen square on does not. In shadow there is none.
    .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>
#if ( defined( KB_PLAIN ) || defined( KB_GLOSS ) ) && NUM_DIR_LIGHTS > 0
{
  #ifdef KB_GLOSS
  float kbSR = KB_GLOSS, kbSF0 = 0.05;
  #else
  float kbSR = clamp(kbSOpt.x > 0.0 ? kbSOpt.x : roughnessFactor, 0.08, 1.0), kbSF0 = kbSOpt.y;
  #ifdef KB_SW_ROUGH
  // (A sidewalk square's own roughness, NEAR_SURFACE.scoredColor: each square a little its own.)
  kbSR = clamp(roughnessFactor, 0.08, 1.0);
  #endif
  #endif
  vec3 kbSV = normalize(vViewPosition), kbSL = directionalLights[0].direction, kbSH = normalize(kbSL + kbSV);
  float kbSNL = max(dot(normal, kbSL), 0.0), kbSNV = max(dot(normal, kbSV), 0.001), kbSNH = max(dot(normal, kbSH), 0.0), kbSVH = max(dot(kbSV, kbSH), 0.0);
  float kbSA = kbSR * kbSR, kbSA2 = kbSA * kbSA, kbSDn = kbSNH * kbSNH * (kbSA2 - 1.0) + 1.0;
  float kbSD = kbSA2 / (3.14159265 * kbSDn * kbSDn);
  float kbSFr = kbSF0 + (1.0 - kbSF0) * pow(1.0 - kbSVH, 5.0);
  float kbSK = kbSA * 0.5, kbSVis = 0.25 / ((kbSNL * (1.0 - kbSK) + kbSK) * (kbSNV * (1.0 - kbSK) + kbSK));
  #ifdef KB_GLOSS
  // (A clear coat's glint is the sun's, softened to the panel's own curve: held to a few times the
  // paint's own light, not the white-hot patch a whole low-poly panel lit at once had made of it.)
  vec3 kbSpec = directionalLights[0].color * (kbLit * kbSNL * min(kbSD * kbSFr * kbSVis, 2.5));
  #else
  vec3 kbSpec = directionalLights[0].color * (kbLit * kbSNL * min(kbSD * kbSFr * kbSVis, 8.0));
  #endif
  #ifdef KB_PLAIN
  // A rough surface is not evenly matt: its grain throws light back towards where it came from,
  // so asphalt and stucco are brighter seen from the sun's side and duller against it, and do
  // not darken to nothing at a glancing sun (Oren and Nayar's rough diffuse, in Fujii's form).
  // By the surface's own roughness: paint and glass stay evenly matt.
  {
    float kbOS = clamp((kbSR - 0.5) * 2.0, 0.0, 1.0);
    float kbOs = dot(kbSL, kbSV) - kbSNL * kbSNV, kbOt = kbOs > 0.0 ? max(kbSNL, kbSNV) : 1.0;
    float kbOA = 1.0 / (1.0 + 0.2878 * kbOS);
    reflectedLight.directDiffuse *= mix(1.0, kbOA + kbOS * kbOA * kbOs / max(kbOt, 0.05), step(0.02, dot(directionalLights[0].color, vec3(0.333))));
  }
  reflectedLight.directSpecular += kbSpec;
  #else
  reflectedLight.directDiffuse += kbSpec;
  #endif
  // Gloss paint mirrors the sky as well as the sun: little seen square on, more of it along a
  // bonnet or a roof at a glancing angle, the open sky above and the dark street below. (Paint
  // on the full material has the sky from its own reflection.) The sky's radiance is its light
  // over pi -- at its light itself every panel seen edge-on was a mirror of the whole sky, and a
  // white van looked bare metal (2026-12-01) -- and a coat this rough never mirrors all of it.
  #if defined( KB_GLOSS ) && !defined( STANDARD ) && NUM_HEMI_LIGHTS > 0
  {
    vec3 kbSRw = inverseTransformDirection(reflect(-kbSV, normal), viewMatrix);
    float kbSFv = kbSF0 + (max(1.0 - kbSR, kbSF0) - kbSF0) * pow(1.0 - kbSNV, 5.0);
    vec3 kbSSky = mix(hemisphereLights[0].groundColor, hemisphereLights[0].skyColor, smoothstep(-0.1, 0.3, kbSRw.y));
    reflectedLight.directDiffuse += kbSSky * (RECIPROCAL_PI * kbSFv * kbSky);
  }
  #endif
}
#endif`)
    .replace("#include <lights_fragment_maps>", `#include <lights_fragment_maps>
#if defined( RE_IndirectDiffuse ) && defined( USE_ENVMAP ) && defined( STANDARD ) && defined( ENVMAP_TYPE_CUBE_UV )
iblIrradiance *= kbSky;
#endif
#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
radiance *= mix(1.0, kbSky * (0.4 + 0.6 * kbLit), min(1.0, kbPLK.x) * kbPLK.w);
#endif`)
    // The haze takes the sun's colour looking towards it, and is the sky's own looking away
    // (docs/156): the far end of a street is gold into a low sun and blue with it behind you.
    .replace("#include <fog_fragment>", PROXY_LIGHT.haze);
};
//: Photographed surfaces near you (docs/51-near-ring-people-and-surfaces.md). Four materials --
//: asphalt, concrete, wood and painted wood -- each have one photograph (docs/textures/near/,
//: ambientCG, CC0) and its relief. Every surface of that kind takes it, laid in metres of the
//: world rather than the surface's own UVs, so the same reference is at the same scale on every
//: road, kerb, deck and wall. Only near you: full within ``near.x`` of the camera, gone by
//: ``near.y``; past that the surface is drawn as it always was (its own canvas texture), and far
//: off the tiles are the core shapes they were. The photograph adds its detail to the colour the
//: surface already has (its light and dark about its own average), so a measured shade -- a
//: road's, a house's paint -- is kept and there is no ring where the colour changes.
//: A material says what it is by its map (``mark(texture, kind)``) or by ``userData.nearSurface``.
//: How concrete takes the light (docs/112, the plan's "sunlight, illumination and shadows"): the
//: city's one sun and sky are not changed -- only what the concrete family makes of them. In the
//: sun it is a little brighter and warmer (pale concrete throws the sun back); the sky's light
//: on it in the open is a touch cooler; in shadow, cooler again and darker, so a tree's or a
//: building's shade on a walk reads as shade and not as a greyer sunlit walk. (Each is a colour
//: the light is multiplied by. ``enabled`` false: all ones.)
PROXY_LIGHT.concreteLight ||= { enabled: true, sun: [1.1, 1.04, 0.94], open: [0.96, 0.98, 1.02], shade: [0.78, 0.83, 0.92] };
PROXY_LIGHT.concrete ||= function (which) {
  const c = this.concreteLight.enabled ? this.concreteLight[which] : [1, 1, 1];
  return `vec3(${c.map((v) => Number(v).toFixed(3)).join(", ")})`;
};
const NEAR_SURFACE = globalThis.__kerbsideNearSurface ||= {
  near: { value: new THREE.Vector3(32, 58, 1) },     // full within x, faded by y (m); z: on (1) or off (0)
  kinds: {
    // tile_m: the metres one photograph spans; mean: its average colour (linear-ish, from sRGB);
    // relief: how strongly its normal map bends the light.
    // (grain: what is drawn finer than the photograph, close to: NEAR_SURFACE.grainColor.)
    asphalt: { tile_m: 3.2, mean: [0.471, 0.471, 0.471], relief: 0.9, grain: "asphalt" },
    // Paint on a road -- lane lines, crossings, stop lines, words, stall marks: thermoplastic over
    // the asphalt, taking a little of its texture, chipped where it has flaked and worn thin where
    // wheels run. A third of the photograph's light and dark, none of its relief.
    "road-paint": { tile_m: 3.2, mean: [0.471, 0.471, 0.471], relief: 0, photo: "asphalt", detail: 0.3, grain: "paint" },
    // Small paint -- a parking space's marks, a word, a box's border: worn less, so that it is still read (the owner, 2026-12-28).
    "road-paint-fine": { tile_m: 3.2, mean: [0.471, 0.471, 0.471], relief: 0, photo: "asphalt", detail: 0.3, grain: "paint-fine" },
    concrete: { tile_m: 2.4, mean: [0.566, 0.532, 0.451], relief: 0.6 },
    // A public sidewalk as San Francisco pours it: the same photograph, and over it, in the
    // slabs' own UVs, what the finisher's tools leave -- a tooled joint round every square (three
    // feet along, rows across stretched to fit, counted from the property line: module 09 SLAB_M,
    // walkRowM), a groove in the same concrete that only its shadow darkens, and the broom's fine
    // striations across the walk.
    sidewalk: { tile_m: 2.45, mean: [0.566, 0.532, 0.451], relief: 0.65, detail: 1.15, photo: "concrete", scored: "walk", slabs: 4, slab_m: 0.9144 },
    // A narrow walk (module 09 NARROW_SIDEWALK, a footway or a walk under 1.8 m) is poured and
    // finished the same way; its map repeats once a 2.75 m slab, so the squares are read at that.
    "narrow-walk": { tile_m: 2.45, mean: [0.566, 0.532, 0.451], relief: 0.65, detail: 1.15, photo: "concrete", scored: "walk", slabs: 2.75 / 0.9144, slab_m: 0.9144 },
    // The curb (Standard Plan 87,185: six inches across the top, a rounded nose, the street face
    // battered one in four) is the lip the walk's last squares stop at: the walk's own concrete
    // and colour and the same broom finish ("lip": the walk's marks without its joints), one long
    // strip. ("apron": the same plain pour, for a dropped walk drawn apart from the walk; a
    // driveway's, module 19, keeps the walk's own squares.)
    curb: { tile_m: 2.4, mean: [0.566, 0.532, 0.451], relief: 0.6, photo: "concrete", scored: "lip", slabs: 4, slab_m: 0.9144, edge: true },
    apron: { tile_m: 2.4, mean: [0.566, 0.532, 0.451], relief: 0.6, photo: "concrete", scored: "lip", slabs: 4, slab_m: 0.9144 },
    // The strip in the street along the kerb (waterworks, docs/190): the walk's concrete in a coarser
    // mix, one pour, darkened by its material (module 21 gutterLook).
    gutter: { tile_m: 2.4, mean: [0.566, 0.532, 0.451], relief: 0.9, photo: "concrete", scored: "gutter", slabs: 4, slab_m: 0.9144 },
    // A kerb island's top (module 16): one pour down its length, jointed across it every six
    // feet and nowhere along it, so its sides are each one edge; its slabs a shade apart at most
    // (its UVs are metres along and across the island).
    median: { tile_m: 2.4, mean: [0.566, 0.532, 0.451], relief: 0.6, photo: "concrete", scored: "median", slabs: 4, slab_m: 1.8288 },
    wood: { tile_m: 2.0, mean: [0.313, 0.243, 0.18], relief: 0.8 },
    "painted-wood": { tile_m: 2.6, mean: [0.7, 0.652, 0.588], relief: 0.9 },
    // From Poly Haven (CC0), tuned in Blender for the street's light (tools/materials, docs/86):
    // ambient occlusion in, the shine damped, highlights rolled off, the colour taken to grey but
    // for brick and stone. ``detail``: the share of the picture's light and dark laid on.
    // A stuccoed wall (the city's commonest): a sand-float finish, its fine pits and ridges.
    stucco: { tile_m: 1.8, mean: [0.606, 0.606, 0.605], relief: 0.7, detail: 0.8, source: "polyhaven:white_stucco_02" },
    // A lawn, a yard or park grass: the blades and the thatch between them (the kind of grass and its green are the city's: grassTexture).
    lawn: { tile_m: 2.0, mean: [0.419, 0.413, 0.400], relief: 0.5, detail: 0.55, source: "polyhaven:leafy_grass" },
    // Bare soil: a tree pit, a bed, a park's dirt; crumbs, clods and grit.
    soil: { tile_m: 2.0, mean: [0.308, 0.302, 0.295], relief: 0.8, detail: 0.9, source: "polyhaven:dirt" },
    // A beach, Ocean Beach's dark granitic sand (the picture spans 15 m; read at 6, the grains a walk's size).
    sand: { tile_m: 6.0, mean: [0.444, 0.438, 0.430], relief: 0.6, detail: 0.8, source: "polyhaven:coast_sand_01" },
    // A flat roof's tar and gravel (most of the city's row-house roofs), seen from above.
    "roof-gravel": { tile_m: 2.2, mean: [0.215, 0.214, 0.212], relief: 0.6, detail: 0.8, source: "polyhaven:tarred_gravel" },
    // Poured rubber under a playground and on a court.
    court: { tile_m: 2.0, mean: [0.281, 0.261, 0.258], relief: 0.4, detail: 0.7, source: "polyhaven:rubberized_track" },
    // Rubble stone: the walls of the public stairways and the Presidio's retaining walls. The photograph is the wall.
    stone: { tile_m: 2.0, mean: [0.538, 0.499, 0.443], relief: 1.0, detail: 1.0, source: "polyhaven:stone_wall" },
    // A brick garden or retaining wall: the photograph is the wall.
    brick: { tile_m: 1.4, mean: [0.525, 0.378, 0.295], relief: 0.8, detail: 1.0, source: "polyhaven:red_brick" },
    // A park trail's decomposed granite and loose gravel (nature-runtime.mjs).
    trail: { tile_m: 3.0, mean: [0.461, 0.456, 0.447], relief: 0.7, detail: 0.85, source: "polyhaven:gravel_ground_01" },
    // A pole's painted or galvanised steel (module 21 poleMetal): scuffs, seams and the paint's own unevenness, laid by the world's three planes.
    metal: { tile_m: 1.2, mean: [0.23, 0.23, 0.23], relief: 0.5, detail: 0.6, source: "polyhaven:blue_metal_plate" },
  },
  byMap: new WeakMap(),
  uniforms: new Map(),
  missed: 0,
};
//: How far the photographs reach: out to all the ground the view sees. Looking down, that is
//: the furthest ground in view (from eye height under fifteen metres); with the horizon in view
//: (a ray flatter than ``flat_deg``), it is ``most_m``, the City's far plane, so the fade lies
//: past the haze and there is no edge to see. (It had been 32 m full and gone by 58 m whatever
//: the camera did; then all the ground but what was seen flatter than ten degrees, which from
//: the City's camera pulled out put the fade a couple of hundred metres off -- a circle round
//: you on the ground, seen from above, 2026-11-21.) The photographs are sampled on every lit
//: surface of their kinds whatever the ring (their mip levels), so a wider ring costs no more to
//: draw; the joints and the broom thin to what a pixel can show (scoredColor).
NEAR_SURFACE.reach ||= { full_min_m: 32, flat_deg: 2, fade: 1.3, fade_add_m: 12, most_m: 1600 };
//: The ring for a camera ``height`` m over the ground whose shallowest ray in view goes
//: ``depression`` radians below the horizon (negative: above it): [full within, gone by].
NEAR_SURFACE.reachFor ||= function (height, depression) {
  const r = NEAR_SURFACE.reach, flat = r.flat_deg * Math.PI / 180;
  const full = depression < flat ? r.most_m
    : Math.min(r.most_m, Math.max(r.full_min_m, Math.max(0.3, height) / Math.sin(depression) * 1.04));
  return [full, full * r.fade + r.fade_add_m];
};
//: Each frame: the ring set for ``camera`` over ground at ``groundY``. (Its own scratch vectors:
//: nothing made a frame.)
NEAR_SURFACE.follow ||= function (camera, groundY) {
  const t = NEAR_SURFACE.scratch ||= { v: new THREE.Vector3(), corners: [[-1, 1], [1, 1], [0, 1], [-1, -1], [1, -1]] };
  let low = Infinity;
  for (const [x, y] of t.corners) {
    t.v.set(x, y, 0.5).unproject(camera).sub(camera.position);
    const len = t.v.length();
    if (len > 0) low = Math.min(low, Math.asin(Math.max(-1, Math.min(1, -t.v.y / len))));
  }
  const [full, gone] = NEAR_SURFACE.reachFor(camera.position.y - (Number.isFinite(groundY) ? groundY : 0), low);
  NEAR_SURFACE.near.value.x = full; NEAR_SURFACE.near.value.y = gone;
  // The road's ranges by the quality chosen: no fine grain at Low; the photograph further at Max.
  const q = typeof QUALITY === "function" ? QUALITY() : null;
  if (q) NEAR_SURFACE.grain.value.set(q.fineGrain === false ? 0 : 1, 90 * (q.lodScale || 1), 190 * (q.lodScale || 1));
  // The walls' relief keeps the same frame's ranges and sun (WALL_RELIEF.follow).
  globalThis.__kerbsideWallRelief?.follow?.(typeof SETTINGS !== "undefined" && SETTINGS.quality || "high", typeof sun !== "undefined" ? sun : null);
  return full;
};
//: The road in three ranges (the owner's ask, 2026-11-28). Close to, a road is drawn finer than
//: any photograph of it can be: the photograph is 3 mm a texel, and under the walker's feet that
//: was a blur of soft squares. So where a pixel covers less than a centimetre or so the asphalt
//: is worked out at the pixel (grainColor): stones of the aggregate a centimetre across in their
//: several colours with the binder dark between them, bright specks, hairline cracks in patches,
//: and paint with its flakes gone. In the middle range it is the photograph, as it was. Far off
//: (``y`` to ``z`` metres from the eye) the photograph fades out and a road is its one colour.
//: ``x``: the fine grain on (1) or off (0, the Low quality preset).
NEAR_SURFACE.grain ||= { value: new THREE.Vector3(1, 90, 190) };
//: The functions the grain needs, once a program.
NEAR_SURFACE.grainPars ||= function (kind) {
  if (!NEAR_SURFACE.kinds[kind]?.grain) return "";
  return `uniform vec3 kbNsGrain;
float kbRdH(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float kbRdN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(kbRdH(i), kbRdH(i + vec2(1.0, 0.0)), f.x), mix(kbRdH(i + vec2(0.0, 1.0)), kbRdH(i + vec2(1.0, 1.0)), f.x), f.y); }
// The stones of the aggregate: (how far into the nearest stone, the gap to the next, which stone).
vec3 kbRdStones(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  float d1 = 9.0, d2 = 9.0, id = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y));
    float h = kbRdH(i + g);
    float d = length(g + vec2(h, fract(h * 57.31)) - f);
    if (d < d1) { d2 = d1; d1 = d; id = h; } else if (d < d2) d2 = d;
  }
  return vec3(d1, d2 - d1, id);
}`;
};
//: The grain itself, after the photograph is laid (``kbNsF`` its share, ``kbRdPx`` the metres a
//: pixel covers, ``kbRdFine`` how far in the fine range). Everything thins to its average as a
//: pixel grows to cover it, so nothing flickers in and out between pixels and no ring shows.
NEAR_SURFACE.grainColor ||= function (kind) {
  const grain = NEAR_SURFACE.kinds[kind]?.grain;
  if (grain === "asphalt") return `
if (kbRdFine > 0.0 || kbRdMid > 0.0) {
  vec2 kbRdP = mod(kbNsW.xz, 64.0);
  vec3 kbRdC = diffuseColor.rgb;
  if (kbRdFine > 0.0) {
    // Stones about 12 mm: dark basalt, grey, pale, the red-brown chert of the city's own hills,
    // and here and there a bright one. The binder between them is the darkest thing on the road.
    vec3 kbRdS = kbRdStones(kbRdP * 85.0);
    vec3 kbRdT = kbRdS.z < 0.46 ? vec3(0.62) : kbRdS.z < 0.78 ? vec3(1.0) : kbRdS.z < 0.91 ? vec3(1.42, 1.38, 1.28)
      : kbRdS.z < 0.965 ? vec3(1.28, 0.98, 0.80) : vec3(2.1);
    // A stone's own face is not one shade either.
    kbRdT *= 0.9 + 0.2 * kbRdH(floor(kbRdP * 340.0));
    vec3 kbRdG = mix(vec3(0.46), kbRdT, smoothstep(0.03, 0.13, kbRdS.y)) / 0.8;
    // The sand and fines in the binder between the stones: grains a millimetre or two, pale and
    // dark, thinning to their mean as a pixel grows; and the smaller chips, 4-6 mm, among the big.
    float kbRdSand = (kbRdH(floor(kbRdP * 720.0)) - 0.5) * (1.0 - smoothstep(0.0006, 0.0022, kbRdPx));
    vec3 kbRdChip = kbRdStones(kbRdP * 210.0 + 17.0);
    float kbRdChipL = (kbRdChip.z > 0.72 ? 0.22 : kbRdChip.z < 0.25 ? -0.18 : 0.0) * smoothstep(0.04, 0.16, kbRdChip.y)
      * (1.0 - smoothstep(0.001, 0.004, kbRdPx)) * (1.0 - smoothstep(0.03, 0.13, kbRdS.y) * 0.6);
    kbRdG *= 1.0 + 0.14 * kbRdSand + kbRdChipL;
    kbRdC = mix(kbRdC, kbRdC * kbRdG, kbRdFine);
  }
  if (kbRdMid > 0.0) {
    // Seen from a little further: patches where the surface is richer or leaner in binder, and
    // the bright specks, which carry further than the stones do.
    float kbRdCell = kbRdH(floor(kbRdP * 30.0));
    float kbRdSpeck = step(0.962, kbRdCell) * (1.0 - smoothstep(0.012, 0.04, kbRdPx));
    float kbRdLean = (kbRdN(kbRdP * 7.0) - 0.5) * 0.2 + (kbRdN(kbRdP * 1.3 + 9.1) - 0.5) * 0.15 + (kbRdN(kbRdP * 0.31 + 4.7) - 0.5) * 0.1;
    kbRdC *= 1.0 + kbRdMid * (kbRdSpeck * 0.85 + kbRdLean);
    // Hairline cracks, in the patches that have cracked: a line three or four millimetres wide
    // wandering across, darker than the binder. Drawn as the share of a pixel it darkens.
    float kbRdGate = smoothstep(0.56, 0.72, kbRdN(kbRdP * 0.11 + 3.1));
    if (kbRdGate > 0.0) {
      float kbRdV = kbRdN(kbRdP * 0.9) + 0.5 * kbRdN(kbRdP * 2.3 + 11.7) + 0.07 * kbRdN(kbRdP * 15.0);
      float kbRdSlope = length(vec2(dFdx(kbRdV), dFdy(kbRdV))) / kbRdPx;
      // (Which height of the noise the line follows changes along a street, so its routes do.)
      float kbRdOff = abs(kbRdV - 0.62 - 0.32 * kbRdN(kbRdP * 0.07 + 21.0)) / max(kbRdSlope, 0.05);
      float kbRdCrack = (1.0 - smoothstep(0.0015, 0.003 + kbRdPx, kbRdOff)) * min(1.0, 0.006 / (kbRdPx + 0.002));
      // The worst of a patch is broken into plates a hand to a foot across (alligator cracking).
      float kbRdNet = kbRdGate * smoothstep(0.6, 0.76, kbRdN(kbRdP * 0.23 + 40.3));
      if (kbRdNet > 0.0) {
        float kbRdPlate = kbRdStones(kbRdP * 5.2 + 0.5 * vec2(kbRdN(kbRdP * 9.0), kbRdN(kbRdP * 9.0 + 6.1))).y / 10.4;
        kbRdCrack = max(kbRdCrack, kbRdNet * (1.0 - smoothstep(0.0012, 0.003 + kbRdPx, kbRdPlate)) * min(1.0, 0.006 / (kbRdPx + 0.002)));
      }
      kbRdC *= 1.0 - 0.62 * kbRdCrack * kbRdGate * kbRdMid;
    }
  }
  diffuseColor.rgb = kbRdC;
}`;
  if (grain === "paint" || grain === "paint-fine") return `
if (kbNsF > 0.0 && kbNsGrain.x > 0.0 && abs(KB_NS_N.y) > 0.6) {
  vec2 kbRdP = mod(kbNsW.xz, 64.0);
  float kbRdNear = (1.0 - smoothstep(0.006, 0.02, kbRdPx)) * kbNsGrain.x * kbNsF;
  // How worn the paint is here (the owner's ask, 2026-12-20: contrast, not an even spread): a
  // slow noise over metres, so a stretch of line is almost whole, the next has a few flecks
  // gone, and somewhere a crossing bar is half peeled away where the wheels run.
  float kbRdZone = kbRdN(kbRdP * 0.31 + 2.3) * 0.55 + kbRdN(kbRdP * 0.93 + 8.1) * 0.3 + kbRdN(kbRdP * 2.7 + 1.7) * 0.15;
  float kbRdWorn = smoothstep(0.38, 0.86, kbRdZone)${grain === "paint-fine" ? " * 0.45" : ""};
  // The paint crazes into flakes along a net of cracks (cells a couple of centimetres to a
  // hand across, their edges bent by a warp), and a flake lifts and goes whole: so a peeled
  // edge runs in short straight zigzags and odd angular shapes, never a round blot.
  vec2 kbRdQ = kbRdP * 38.0 + vec2(kbRdN(kbRdP * 11.0), kbRdN(kbRdP * 11.0 + 5.3)) * 1.6;
  vec3 kbRdFlake = kbRdStones(kbRdQ);
  vec3 kbRdBig = kbRdStones(kbRdQ * 0.32 + 31.0);
  // A flake goes where the wear is: its own hash against how worn the zone is; the bigger
  // flakes only where it is heavily worn, and their edges ragged with the small net's.
  float kbRdGo = mix(0.985, 0.32, kbRdWorn);
  float kbRdGone = max(step(kbRdGo, kbRdFlake.z), step(mix(1.2, 0.55, kbRdWorn), kbRdBig.z) * step(0.25, kbRdFlake.z));
  // The cracks themselves, thin dark zigzag lines where the paint has crazed but not yet gone.
  float kbRdCraze = (1.0 - smoothstep(0.015, 0.05, kbRdFlake.y)) * smoothstep(0.15, 0.6, kbRdWorn) * step(0.5, kbRdH(floor(kbRdQ) + 3.0));
  // Flecks left behind inside a peeled patch: small odd bits still stuck to the road.
  vec3 kbRdBit = kbRdStones(kbRdQ * 3.4 + 13.0);
  float kbRdLeft = step(0.8, kbRdBit.z) * step(0.18, kbRdBit.y);
  if (kbRdGone * (1.0 - kbRdLeft) * kbRdNear > 0.5) discard;
  // Further off, what is gone is the share of a pixel it takes: worn paint greyer and darker.
  diffuseColor.rgb *= 1.0 - (0.02 + 0.22 * kbRdWorn * kbRdWorn) * (1.0 - kbRdNear) * kbNsF;
  // Close to: the crazing dark, worn paint dirtier, and never one flat white.
  diffuseColor.rgb *= (1.0 - 0.45 * kbRdCraze * kbRdNear) * (1.0 - 0.12 * kbRdWorn * kbRdNear) * (1.0 - 0.05 * kbRdNear * kbRdN(kbRdP * 6.0));
}`;
  return "";
};
NEAR_SURFACE.mark ||= function (texture, kind) { if (texture && NEAR_SURFACE.kinds[kind]) NEAR_SURFACE.byMap.set(texture, kind); return texture; };
NEAR_SURFACE.kindOf ||= function (material) {
  if (!material || !material.isMeshStandardMaterial && !material.isMeshPhongMaterial && !material.isMeshLambertMaterial) return null;
  const own = material.userData?.nearSurface;
  if (own !== undefined) return NEAR_SURFACE.kinds[own] ? own : null;
  return (material.map && NEAR_SURFACE.byMap.get(material.map)) || null;
};
//: One set of uniforms a kind, its two pictures loaded the first time a material of it compiles.
NEAR_SURFACE.uniformsFor ||= function (kind) {
  let u = NEAR_SURFACE.uniforms.get(kind);
  if (u) return u;
  const k = NEAR_SURFACE.kinds[kind];
  // One pair of pictures a photograph, whichever kinds lay it. The walk, the narrow walk, the
  // kerb and a driveway's apron are all the concrete photograph, and each kind had loaded its
  // own copy of it: five of the one picture and its relief held on the card.
  const photo = k.photo || kind, shots = NEAR_SURFACE.photos ||= new Map();
  let shot = shots.get(photo);
  if (!shot) {
    shots.set(photo, shot = { map: { value: null }, relief: { value: null }, tiles: [], ready: false });
    const loader = new THREE.TextureLoader(), held = shot;
    const load = (file, srgb, slot, ready) => loader.load(sharedAsset(`textures/near/${photo}-${file}.jpg`), (t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      held[slot].value = t;
      if (ready) { held.ready = true; for (const tile of held.tiles) tile.value.z = 1; }
    }, undefined, () => { if (!NEAR_SURFACE.missed++) console.warn("kerbside: a near-surface photograph did not load"); });
    load("color", true, "map", true);
    load("normal", false, "relief", false);
  }
  u = { map: shot.map, relief: shot.relief, tile: { value: new THREE.Vector4(1 / k.tile_m, k.relief, shot.ready ? 1 : 0, 0) },
    mean: { value: new THREE.Vector3(...k.mean.map((c) => Math.pow(c, 2.2))) } };
  shot.tiles.push(u.tile);
  NEAR_SURFACE.uniforms.set(kind, u);
  return u;
};
//: The finisher's marks, for a scored kind, and the squares' own colours. Every sidewalk is cut
//: into squares once: the joints are one grid in the world's own metres -- three-foot squares
//: (``slabM``), turned to the walk's way (its UVs' u on the ground, a quarter turn the same grid,
//: snapped to a whole degree) and laid from the world's origin -- so two walks that overlap (a
//: walk over its property-line underlay, a corner where two streets' walks meet, a front walk
//: beside the public one) cut the same lines, and a walk that ends where the next begins runs its
//: joints on into it. (They were each mesh's own UVs: a corner had two grids crossing, cuts
//: stopping half way across a square, rows a few inches off the next piece's, 2026-11-29.)
//: "walk": the squares jointed, each its own shade (walkSquareColor); "lip" (the curb's top, a
//: driveway's apron): one pour, no joints, the walk's middle grey.
//: Its marks bend the light (kbSwBx, kbSwBz along the grid) for scoredNormal; kbSwRough is the
//: square's roughness, for the sun's glint (PROXY_LIGHT) and the full light alike.
NEAR_SURFACE.walkCanvas ||= { value: new THREE.Vector3(0.12, 0.12, 0.12) };
//: The squares' colours (sRGB at neutral light, the city's sun and shade laid on later). The
//: owner's samples (2026-11-29: greys #8E9090..#ADAEA9, a buff from #C2B79C) brought to the
//: independent review the owner passed on (2026-12-03): warm, low-saturation greys #989894 to
//: #B8B7B2, the buff an accent #C4B9A5..#D1C7B5. ``grey``: the share of squares that are grey;
//: each group's lightness is the mean of three draws, so the middle tones are the common ones.
//: ``kin``: how much a square's draw is its neighbourhood's (a slow noise over the squares), so
//: a square is near the shade of those it touches. ``warm``: each square's own warmth, a few per
//: cent either way. Roughness 0.65-0.90, middle-weighted too, a square's middle worn smoother
//: than its edges (``worn``); the joints rougher (``joint_rough``).
NEAR_SURFACE.walkSquares ||= {
  grey: { share: 0.73, lo: 0.6, hi: 0.73, tint: [1.035, 1.0, 0.94] },
  buff: { lo: 0.72, hi: 0.82, tint: [1.07, 1.0, 0.86] },
  // The kerb's top and face, and the gutter strip below them (waterworks, #b0a48f): one warm
  // concrete a shade tanner than the squares, so the edge reads apart (the owner, 2026-12-20).
  edge: { level: 0.665, tint: [1.075, 0.995, 0.85] },
  kin: 0.55, kin_squares: 3.2, level: 1, joint: 0.48, soft_m: 0, rough: [0.65, 0.9], median_kin: 0.85, warm: 0.03, worn: 0.07, joint_rough: 0.95,
  // The weather over the walk: damp and wear in patches metres across (a value noise at two
  // scales), darkening by up to ``damp``; moss a faint green in the joints where it is damp.
  damp: 0.07, damp_m: [7, 23], moss: [0.93, 1.0, 0.9],
  // The curb's six-inch top (Standard Plan 87,185; module 08 KERB_LIP_M): no squares on it.
  lip_m: 0.1524,
};
//: The sidewalk's own numbers, over walkSquares' and concreteWeather's (which the kerbs, islands,
//: aprons and the gutter strip keep): set by eye by the owner with the sidewalk editor
//: (tools/dev/sidewalk_tuner, 2026-12-28). Older, greyer and a shade darker, few buff squares and
//: those no lighter than the rest. Unreal's are the same numbers (tools/unreal/ground_setup.py
//: SQUARES_HLSL; tests/sidewalk_look.test.mjs holds the two together).
//: ``level``: the squares' light, times; ``joint``: how dark a joint is; ``soft_m``: its edge.
NEAR_SURFACE.walkLook ||= {
  squares: {
    grey: { share: 0.81, lo: 0.57725, hi: 0.75275, tint: [1.05746, 1.0049, 0.89723] },
    buff: { lo: 0.6025, hi: 0.7375, tint: [1.09143, 1.0049, 0.82469] },
    kin: 0.54, warm: 0.01, level: 0.92, joint: 0.43, soft_m: 0.001, rough: [0.64, 0.89],
  },
  weather: {
    tone: [1.1675, 0.7325], age: 0.34, grey_old: 0.33, blotch: 0.14, blotch_per_m: [2.762, 0.8857], spill: 0.13, spill_tint: [0.9458, 0.8917, 0.805],
    joint_dirt: 0.23, square: 0.04, grime: [0.6, 0.22], dirt_most: 0.6565, sand_grain: 0.05, colour: 0.86,
    spot: { cell_m: 0.42, r_m: [0.012, 0.034], share: [0.084, 0.4725], dark: 0.6 }, speck: { cell_m: 0.17, r_m: [0.004, 0.01], share: [0.105, 0.525], dark: 0.32 },
  },
};
//: The way the squares run over the ground, and where they are counted from (docs/walk-turns.mjs, docs/190).
//: Every walk ribbon (module 05 ``ribbon``) hands in its spine, its two edges and which edge is the kerb. Each
//: straight run of it has one frame: a street grid's (within a few degrees: OSM's spines wander a degree from block
//: to block), from the world's origin, so every walk along the grid cuts the same lines; or its own, square to its
//: road, from the turn it starts at. Each 6 m cell holds the frame of the run nearest it within 30 m (``map``: RGBA
//: float: way, origin x, z, how far its squares are drawn out), and that walk's kerb line (``kerb``: a point on it,
//: the way into the walk (rad; -100 for none), and the turns whose reach comes here, turnCells). Where two runs meet
//: at an angle a triangle is laid between them; the turns follow the cells in ``map``, four texels each (packTurns).
//: (One frame for a whole bending walk, as it was from 2026-12-03, ran its squares askew to the road past the bend.)
NEAR_SURFACE.walkGrid ||= (() => {
  const blankOf = () => { const t = new THREE.DataTexture(new Float32Array([-100, 0, -100, 0]), 1, 1, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true; return t; };
  const blank = blankOf(), blankKerb = blankOf();
  const g = { segs: [], lines: [], map: { value: blank }, kerb: { value: blankKerb }, box: { value: new THREE.Vector4(0, 0, 1, 0) }, timer: 0, cell: 6, reach: 30 };
  //: ``points``: the walk's spine (m); ``edges``: {left, right, street, paved} -- its edges as the
  //: ribbon laid them, which is the kerb (1 the left, -1 the right, 0 not known), and whether its
  //: page has pavement at (x, z) (asked once all are laid: the guest region's page, not the host's).
  //: ``edges.realm``: the page the walk was laid by ({ id, ox, oz, sx }): an attached region lays
  //: its walks in its own frame, and they are placed where its root stands in this page's world
  //: (the squares are read at world positions). A walk is kept once, however often its window is
  //: built again; a released region's walks go with it (g.forget).
  g.keys = new Set();
  // (What works out the runs and the turns, fetched with the first walk; the squares are built once it is here.)
  // (With the streets shaped, docs/199, each walk's squares lie along its own kerb, on no city lattice.)
  g.fetch = () => { g.asked ||= import(sharedAsset("walk-turns.mjs")).then((lib) => { g.lib = lib; g.soon(); }).catch((error) => console.warn("kerbside: the walks' squares were left as they lie", error)); };
  g.add = (points, edges = null) => {
    if (!points || points.length < 2) return;
    const realm = edges?.realm || null, last = points[points.length - 1];
    const key = `${realm?.id ?? 0}|${edges?.under ? 1 : 0}|${points.length}|${points[0][0].toFixed(2)},${points[0][1].toFixed(2)}|${last[0].toFixed(2)},${last[1].toFixed(2)}`;
    if (g.keys.has(key)) return;
    g.keys.add(key); g.fetch();
    g.lines.push({ key, realm, c: points, left: edges?.left || null, right: edges?.right || null, street: edges?.street || 0, paved: edges?.paved || null, under: Boolean(edges?.under) });
    g.soon();
  };
  // (Each build reads every walk there is. While a city's walks were still being laid it was built
  // again every 0.4 s, a third of the whole load: it waits now for as long as REST builds take, so
  // it is never more than a small part of the time, however many walks come and however slow the machine.)
  const REST = 12;
  g.soon = () => {
    if (g.timer) return;
    g.timer = setTimeout(() => {
      const from = performance.now();
      g.timer = 0; g.build(); g.build_ms = performance.now() - from;
    }, Math.min(8000, Math.max(400, (g.build_ms || 0) * REST)));
  };
  g.forget = (realm) => {
    const before = g.lines.length;
    g.lines = g.lines.filter((l) => l.realm !== realm);
    if (g.lines.length !== before) { g.keys = new Set(g.lines.map((l) => l.key)); g.soon(); }
  };
  //: A line as it stands in this page's world: its realm's offset applied.
  const placed = (l) => {
    const R = l.realm;
    if (!R || (!R.ox && !R.oz && (R.sx ?? 1) === 1)) return l;
    const sx = R.sx ?? 1, at = (p) => (p ? [R.ox + p[0] * sx, R.oz + p[1]] : p), all = (list) => (list ? list.map(at) : list);
    return { ...l, c: all(l.c), left: all(l.left), right: all(l.right), paved: l.paved ? (x, z) => l.paved((x - R.ox) / sx, z - R.oz) : null };
  };
  // The city's street grids: the length of walk at each quarter degree, the heaviest ways in turn.
  g.grids = () => {
    const bins = new Float64Array(360), S = g.segs;
    for (let i = 0; i < S.length; i += 6) bins[Math.floor(S[i + 4] * 4) % 360] += S[i + 5];
    const total = bins.reduce((a, b) => a + b, 0), peaks = [];
    const near = (a, b) => { const d = Math.abs(a - b) % 90; return Math.min(d, 90 - d); };
    const smooth = Array.from(bins, (_, i) => { let w = 0; for (let k = -4; k <= 4; k += 1) w += bins[(i + k + 360) % 360]; return w; });
    while (peaks.length < 8) {
      let best = -1;
      for (let i = 0; i < 360; i += 1) if (!peaks.some((p) => near(p, i / 4) < 5) && (best < 0 || smooth[i] > smooth[best])) best = i;
      if (best < 0 || smooth[best] < total * 0.03) break;
      // Its way: the walks' length-weighted mean within 2.5 degrees of the peak.
      let sw = 0, sa = 0;
      for (let i = 0; i < S.length; i += 6) {
        let d = S[i + 4] - best / 4; d -= 90 * Math.round(d / 90);
        if (Math.abs(d) <= 2.5) { sw += S[i + 5]; sa += S[i + 5] * d; }
      }
      peaks.push(((best / 4 + (sw ? sa / sw : 0)) % 90 + 90) % 90);
    }
    return peaks;
  };
  //: Each segment of each walk with the frame its cells take: [ax, az, bx, bz, frame, kx, kz, into, half, under] --
  //: ``into``: the way from its kerb into the walk (rad; -100 where the kerb is not known); ``half``: how far from
  //: the spine the walk reaches (its kerb line is kept only for cells about that near).
  // (The property-line underlay a walk is laid over gives its frame only where no walk is near:
  // two frames of one pavement taking turns cell by cell were seams across it every few metres.)
  const UNDER_PENALTY_M = 12;
  g.segments = (runs, lines) => {
    const out = [];
    for (const { line: k, i0, i1, F } of runs) {
      const line = lines[k], c = line.c;
      for (let i = i0; i < i1; i += 1) {
        const [cx, cz] = c[i], dx = c[i + 1][0] - cx, dz = c[i + 1][1] - cz, L = Math.hypot(dx, dz);
        if (!(L > 1e-6)) continue;
        // The kerb edge (or, not known, the left one) and the way across into the walk.
        const E = line.street < 0 ? line.right?.[i] : line.left?.[i], other = line.street < 0 ? line.left?.[i] : line.right?.[i];
        let nx = -dz / L, nz = dx / L;
        if (E && (cx - E[0]) * nx + (cz - E[1]) * nz < 0) { nx = -nx; nz = -nz; }
        // The kerb's face: the walk's own edge, or -- a curb laid as its own strip outside the walk
        // (module 09) -- its six inches further out, so the lip is that strip and not the walk too.
        let K = [0, 0, -100];
        if (line.street && E) {
          const lip = NEAR_SURFACE.walkSquares.lip_m, strip = typeof line.paved === "function" && line.paved(E[0] - nx * lip * 0.5, E[1] - nz * lip * 0.5);
          K = strip ? [E[0] - nx * lip, E[1] - nz * lip, Math.atan2(nz, nx)] : [E[0], E[1], Math.atan2(nz, nx)];
        }
        out.push([cx, cz, c[i + 1][0], c[i + 1][1], F, ...K, E && other ? Math.hypot(other[0] - E[0], other[1] - E[1]) / 2 : 2, line.under ? UNDER_PENALTY_M : 0]);
      }
    }
    return out;
  };
  g.build = () => {
    if (!g.lib) return;
    const lines = g.lines.map(placed);
    // The segments' ways and lengths, for the street grids (g.grids).
    const S = [];
    for (const { c } of lines) for (let i = 1; i < c.length; i += 1) {
      const [ax, az] = c[i - 1], [bx, bz] = c[i], len = Math.hypot(bx - ax, bz - az);
      if (len > 0.05 && Number.isFinite(len)) S.push(ax, az, bx, bz, ((Math.atan2(bz - az, bx - ax) * 180 / Math.PI) % 90 + 90) % 90, len);
    }
    g.segs = S;
    if (!S.length) return;
    const own = typeof STREET_GRADES !== "undefined" && STREET_GRADES && g.lib.OWN_TURN ? { ...g.lib.OWN_TURN, height: terrainHeightAt } : undefined;
    const grids = g.grids(), { runs, turns } = g.lib.layWalks(lines, grids, own), F = g.segments(runs, lines);
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < S.length; i += 6) {
      x0 = Math.min(x0, S[i], S[i + 2]); x1 = Math.max(x1, S[i], S[i + 2]);
      z0 = Math.min(z0, S[i + 1], S[i + 3]); z1 = Math.max(z1, S[i + 1], S[i + 3]);
    }
    x0 -= g.reach; z0 -= g.reach; x1 += g.reach; z1 += g.reach;
    const cell = Math.max(g.cell, Math.max(x1 - x0, z1 - z0) / 2048), n = Math.ceil(Math.max(x1 - x0, z1 - z0) / cell);
    const dist = new Float32Array(n * n).fill(Infinity);
    // (The turns lie in rows of their own below the cells.)
    const rows = Math.ceil(turns.length * 4 / n), frame = new Float32Array(n * (n + rows) * 4), kerb = new Float32Array(n * n * 4);
    for (let k = 0; k < n * n; k += 1) frame[k * 4] = kerb[k * 4 + 2] = -100;
    frame.set(g.lib.packTurns(turns), n * n * 4);
    const R = g.reach, r = Math.ceil(R / cell);
    for (const f of F) {
      const [ax, az, bx, bz] = f;
      const dx = bx - ax, dz = bz - az, ll = dx * dx + dz * dz || 1e-9;
      const ci0 = Math.max(0, Math.floor((Math.min(ax, bx) - x0) / cell) - r), ci1 = Math.min(n - 1, Math.floor((Math.max(ax, bx) - x0) / cell) + r);
      const cj0 = Math.max(0, Math.floor((Math.min(az, bz) - z0) / cell) - r), cj1 = Math.min(n - 1, Math.floor((Math.max(az, bz) - z0) / cell) + r);
      const RR = R * R, half = f[8], under = f[9], A = f[4];
      for (let cj = cj0; cj <= cj1; cj += 1) for (let ci = ci0; ci <= ci1; ci += 1) {
        const px = x0 + (ci + 0.5) * cell, pz = z0 + (cj + 0.5) * cell;
        let t = ((px - ax) * dx + (pz - az) * dz) / ll;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = px - ax - dx * t, ez = pz - az - dz * t, dd = ex * ex + ez * ez;
        if (!(dd <= RR)) continue;
        // (Owned by the walk whose ribbon is nearest -- inside it, nothing -- not whose spine is: the
        // strip by the houses lay nearer another walk's spine and took its squares.)
        const d0 = Math.sqrt(dd), d = (d0 > half ? d0 - half : 0) + under, k = cj * n + ci;
        if (d >= dist[k]) continue;
        dist[k] = d;
        frame[k * 4] = A.way; frame[k * 4 + 1] = A.ox; frame[k * 4 + 2] = A.oz; frame[k * 4 + 3] = A.a;
        // (A kerb line only near its walk: carried on into a plaza or a corner beyond, it was a lip
        // drawn across the middle of it.)
        const near = d0 <= half + cell * 0.75;
        kerb[k * 4] = near ? f[5] : 0; kerb[k * 4 + 1] = near ? f[6] : 0; kerb[k * 4 + 2] = near ? f[7] : -100;
      }
    }
    g.lib.turnCells(turns, { x0, z0, cell, n }).forEach((v, k) => { kerb[k * 4 + 3] = v; });
    const tex = (data) => { const t = new THREE.DataTexture(data, n, data.length / n / 4, THREE.RGBAFormat, THREE.FloatType); t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true; return t; };
    const oldMap = g.map.value, oldKerb = g.kerb.value;
    g.map.value = tex(frame); g.kerb.value = tex(kerb); g.box.value.set(x0, z0, 1 / cell, n);
    if (oldMap && oldMap !== blank) oldMap.dispose();
    if (oldKerb && oldKerb !== blankKerb) oldKerb.dispose();
    g.grid_ways = grids;
    g.turn = own;   // (the rule they were laid by, for whoever lays them again: tools/unreal/pavement_squares.mjs)
    g.frames_n = F.length;
    g.turns = turns;
    g.stats = { lines: g.lines.length, kerbed: g.lines.filter((l) => l.street).length, under: g.lines.filter((l) => l.under).length, runs: runs.length, turns: turns.length,
      own: runs.filter((r) => !r.F.grid).length, realms: new Set(g.lines.map((l) => l.realm?.id ?? 0)).size, kerb_frames: F.filter((f) => f[7] > -50).length };
  };
  return g;
})();
//: Concrete's weather (docs/110): one set of layers for every surface of the concrete family --
//: walk, curb, apron, ramp, island -- laid in the world's own metres from fixed seeds, so it is
//: the same from any camera, in any tile, on any visit. Each layer is its own measure and they
//: act on one another (an old pour stains more and cracks more; a damp patch is darker and less
//: rough), none of it a picture:
//:   age      a pour of several squares is new, established or old: lighter and cleaner, or
//:            darker, greyer and marked (``pour``: squares along and across one pour)
//:   dirt     blotches a hand to a stride across, more on old concrete
//:   staining spots: gum and grime a thumb to a palm across, irregular, in two sizes; a few
//:            large spills metres across, a little brown
//:   moisture the gutter side of the walk and the curb's top darker, pale mineral marks
//:   wear     (the squares' own: walkSquares.worn) and the joints' dirt either side of them
//:   cracking lines a hair to a few millimetres wide, each its own route (concreteCracks)
//:   aggregate the sand and stone showing, close to
NEAR_SURFACE.concreteWeather ||= {
  // (``age``: how old concrete is to begin with; ``dirt_most``: as dirty as it gets.)
  pour: [6, 4], tone: [1.1, 0.8], age: -0.15, grey_old: 0.3, dirt_most: 0.62,
  blotch: 0.17, blotch_per_m: [2.9, 0.93], spill: 0.12, spill_tint: [0.95, 0.9, 0.82], pale: 0.05,
  spot: { cell_m: 0.42, r_m: [0.012, 0.034], share: [0.08, 0.45], dark: 0.6 },
  speck: { cell_m: 0.17, r_m: [0.004, 0.01], share: [0.1, 0.5], dark: 0.32 },
  gutter: 0.2, gutter_m: 0.5, joint_dirt: 0.2, joint_dirt_m: 0.06,
  // Cracks (concreteCracks): how likely a crack crosses one side of a square, sound and worn
  // concrete; the share of worn squares shattered; half a crack's width; how far it bends; how dark it is, and the
  // dirt either side of it.
  crack: { share: [0.012, 0.165], shattered: 0.032, half_m: [0.00084, 0.00315], bend_m: [0.169, 0.039, 0.0117], dark: 0.8, stain: 0.32, stain_m: 0.024 },
  aggregate: 0.1,
  // Square to square (the owner's ask, 2026-12-20): each square a shade of its own either way
  // (``square``), some squares grimier than their neighbours (share above ``grime[0]`` of a hash,
  // by up to ``grime[1]``); concrete a touch warmer than a neutral grey (``warm``).
  square: 0.095, grime: [0.6, 0.19], warm: [1.025, 1.0, 0.955],
  // Moss along the joints in patches (not only under trees): where a slow noise is over
  // ``moss_joint.zone``, a green-brown up to ``width_m`` either side of the cut, uneven.
  moss_joint: { zone: 0.56, width_m: 0.032, colour: [0.7, 0.84, 0.5] },
  // The stones of the mix showing at the top, close to: pale and dark, a few millimetres across,
  // and the sand between them.
  pebble: { cell_m: 0.017, r_m: [0.0022, 0.006], share: [0.32, 0.58], light: 0.17, dark: 0.22 }, sand: 0.09,
  // The gutter strip's mix: its stones and sand so many times as marked as the walk's, and a grain of its own a
  // centimetre across (``grain``), with dark grit in it (``grit``), which still shows from standing height.
  coarse: { stones: 2.3, sand: 2.7, grain: 0.42, grit: 0.5 },
  // (A curb or an apron: one pour, a shade darker than the walk; its faces streaked.)
  lip_tone: 0.93, face_streak: 0.2,
  // By place: under a tree's crown, by a wall, along the walk's middle where feet go (less
  // dirt there, a touch paler and smoother).
  tree: 0.14, wall: 0.09, moss: [0.9, 1.0, 0.86], feet: 0.45, feet_pale: 0.025, feet_smooth: 0.05,
};
//: The noise the weather is made of (a hash, a value noise, two octaves of it).
NEAR_SURFACE.weatherPars ||= `
float kbWxH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float kbWxN(vec2 p) { vec2 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f);
  return mix(mix(kbWxH(i), kbWxH(i + vec2(1.0, 0.0)), f.x), mix(kbWxH(i + vec2(0.0, 1.0)), kbWxH(i + vec2(1.0, 1.0)), f.x), f.y); }
float kbWxF(vec2 p) { return kbWxN(p) * 0.62 + kbWxN(p * 2.37 + 7.1) * 0.38; }
// A mark in a cell of a grid: its middle and size the cell's own, its outline not a circle.
float kbWxSpot(vec2 p, float cell, float r0, float r1, float share, float px) {
  vec2 g = p / cell, i = floor(g), v = (g - i - 0.2 - 0.6 * vec2(kbWxH(i + 3.1), kbWxH(i + 9.7))) * cell;
  // (Turned by a number of its own: by its share, which every mark drawn has near the top, they were
  // all one three-cornered shape facing one way.)
  float h = kbWxH(i + 21.3), r = mix(r0, r1, kbWxH(i + 5.9)), a = atan(v.y, v.x + 1e-6), t = kbWxH(i + 13.7) * 6.283;
  float d = length(v) * (1.0 + 0.14 * sin(a * 2.0 + t) + 0.1 * sin(a * 3.0 + t * 5.0) + 0.07 * sin(a * 5.0 + t * 9.0));
  return step(1.0 - share, h) * (1.0 - smoothstep(r * 0.55, r + px, d)) * (1.0 - smoothstep(r * 0.6, r * 2.5, px));
}`;
//: Cracks in the squares (the owner's ask, 2026-12-23: different spots and routes, not one
//: pattern). Each SIDE of a square has a number of its own, which the square beyond it reads the
//: same, saying whether a crack crosses there and where; so a crack runs on from square to square,
//: stops at a joint, cuts a corner, goes right across, forks, or dies out inside, by which sides it
//: has. A few worn squares are shattered: every side, and a ring round the middle. The lines bend
//: by a noise laid in the world's metres. A sound square costs five hashes, and is left there.
//: Unreal draws the same from its own copy (tools/unreal/ground_setup.py CRACK_HLSL, held to
//: this one by tests/concrete_cracks.test.mjs), so: no constructor of one number, no matrices.
//: ``id``: the square, 0 to 1023 each way; ``at``: metres in it; ``ground``: the world's metres;
//: ``px``: the metres a pixel covers along the square's two ways; ``hurt``: how worn, 0 to 1.
//: Returns (the crack's share of the pixel, the dirt beside it).
NEAR_SURFACE.concreteCracks ||= (() => {
  const C = NEAR_SURFACE.concreteWeather.crack, f = (x) => Number(x).toFixed(4);
  return `
float kbCkH(vec2 p) { vec3 q = fract(p.xyx * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float kbCkN(vec2 p) { vec2 i = floor(p), t = p - i; t = t * t * (3.0 - 2.0 * t);
  return mix(mix(kbCkH(i), kbCkH(i + vec2(1.0, 0.0)), t.x), mix(kbCkH(i + vec2(0.0, 1.0)), kbCkH(i + vec2(1.0, 1.0)), t.x), t.y); }
vec2 kbCracks(vec2 id, vec2 at, vec2 ground, vec2 px, float slab, float hurt) {
  vec2 next = mod(id + 1.0, 1024.0);
  // Its four sides: (x = 0, x = slab, y = 0, y = slab), each side's number the same from both squares.
  vec2 s0 = id + vec2(0.0, 1031.0), s1 = vec2(next.x, id.y + 1031.0), s2 = id + vec2(1031.0, 0.0), s3 = vec2(id.x + 1031.0, next.y);
  vec4 h = vec4(kbCkH(s0), kbCkH(s1), kbCkH(s2), kbCkH(s3));
  vec4 on = step(1.0 - mix(${f(C.share[0])}, ${f(C.share[1])}, hurt), h);
  float n = dot(on, vec4(1.0, 1.0, 1.0, 1.0)), odd = kbCkH(id + 411.0);
  float broken = step(1.0 - ${f(C.shattered)} * hurt, odd);
  if (n + broken < 0.5) return vec2(0.0, 0.0);
  float way = kbCkH(id + 97.0), dies = 0.0;
  vec4 rest = h * (1.0 - on);
  float most = max(max(rest.x, rest.y), max(rest.z, rest.w));
  if (n < 1.5) {
    // One side alone: a third die out in the square, the rest go on to another side and end there.
    if (way < 0.34) dies = 1.0; else on += step(most, rest);
  } else if (way > 0.6 && most > 0.0) on += 0.5 * step(most, rest);   // a fork, thinning to nothing
  if (broken > 0.5) { on = vec4(1.0, 1.0, 1.0, 1.0); dies = 0.0; }
  // Where it crosses each side, and the point inside the lines meet at.
  vec4 w = (0.1 + 0.8 * vec4(kbCkH(s0 + 71.0), kbCkH(s1 + 71.0), kbCkH(s2 + 71.0), kbCkH(s3 + 71.0))) * slab;
  vec2 e0 = vec2(0.0, w.x), e1 = vec2(slab, w.y), e2 = vec2(w.z, 0.0), e3 = vec2(w.w, slab);
  vec2 off = vec2(kbCkH(id + 151.0), kbCkH(id + 233.0)) - 0.5;
  vec4 full = step(0.75, on);
  vec2 meet = (e0 * full.x + e1 * full.y + e2 * full.z + e3 * full.w) / max(dot(full, vec4(1.0, 1.0, 1.0, 1.0)), 1.0) + off * 0.3 * slab;
  if (dies > 0.5) meet = (0.5 + 0.7 * off) * slab;
  // Bent: a hand's breadth, a finger's, a grain's. (The widest bend eases off by a joint, so both
  // squares' lines come to it at the same place.)
  float inside = min(min(at.x, slab - at.x), min(at.y, slab - at.y));
  vec2 q = at + ${C.bend_m[0]} * smoothstep(0.0, 0.16, inside) * (vec2(kbCkN(ground * 4.7), kbCkN(ground * 4.7 + 19.7)) - 0.5)
    + ${C.bend_m[1]} * (vec2(kbCkN(ground * 19.0 + 3.3), kbCkN(ground * 19.0 + 41.9)) - 0.5)
    + ${C.bend_m[2]} * (vec2(kbCkN(ground * 83.0 + 7.1), kbCkN(ground * 83.0 + 57.3)) - 0.5);
  float half_ = mix(${C.half_m[0].toFixed(5)}, ${C.half_m[1].toFixed(5)}, max(kbCkH(id + 307.0), broken)) * (0.45 + 1.1 * kbCkN(ground * 7.0 + 11.0));
  float mark = 0.0, near = 9.0;
  for (int k = 0; k < 4; k++) {
    float have = k == 0 ? on.x : k == 1 ? on.y : k == 2 ? on.z : on.w;
    if (have < 0.25) continue;
    vec2 e = k == 0 ? e0 : k == 1 ? e1 : k == 2 ? e2 : e3;
    // (Carried a little past the side: a bent mark would else stop short of the joint.)
    vec2 d = meet - e, a = e - 0.12 * d;
    d *= 1.12;
    float t = clamp(dot(q - a, d) / max(dot(d, d), 1e-6), 0.0, 1.0), r = length(q - a - d * t);
    float wide = dies > 0.5 ? 1.0 - smoothstep(0.35, 1.0, t) : have < 0.75 ? smoothstep(0.35, 0.9, t) : 1.0;
    float across = max((abs(d.y) * px.x + abs(d.x) * px.y) / max(length(d), 1e-4), 1e-5), hw = half_ * wide;
    // The share of the pixel it takes: never thinner than a pixel, paler instead.
    mark = max(mark, clamp((max(hw, 0.55 * across) - r) / across + 0.5, 0.0, 1.0) * min(1.0, sqrt((2.0 * hw + 0.0004) / across)) * step(0.02, wide));
    near = min(near, r + 0.03 * (1.0 - wide));
  }
  if (broken > 0.5) {
    vec2 c = abs(q - meet);
    float ring = abs(max(max(c.x, c.y), 0.62 * (c.x + c.y)) - slab * (0.12 + 0.34 * kbCkN(ground * 2.9 + 5.0))), across = max(max(px.x, px.y), 1e-5);
    mark = max(mark, clamp((max(half_, 0.55 * across) - ring) / across + 0.5, 0.0, 1.0) * min(1.0, sqrt(2.0 * half_ / across)) * step(0.45, kbCkN(ground * 5.0 + 23.0)));
    near = min(near, ring);
  }
  float seen = 1.0 - smoothstep(slab / 14.0, slab / 5.0, max(px.x, px.y));
  return vec2(mark, (1.0 - smoothstep(0.0, ${f(C.stain_m)}, near)) * (0.35 + 0.65 * kbCkN(ground * 13.0 + 29.0))) * seen;
}`;
})();
//: A place in its walk's squares (along, across), and the way they run there (``dir``): in the frame ``F`` of
//: walkGrid's cell, or, by a turn (``turns``: one or two, turnCells), in the frame of the run on this side of it or in
//: the triangle laid between the two -- its long sides the nearer one's distance, its own cuts across it. The same as
//: sideOf and inFrame in docs/walk-turns.mjs.
NEAR_SURFACE.turnPars ||= `
vec4 kbSwRow(int i) { int n = int(kbSwGridBox.w); return texelFetch(kbSwGrid, ivec2(i % n, n + i / n), 0); }
vec2 kbSwAlongIn(vec2 p, vec4 F, float m, out vec2 dir) { dir = vec2(cos(F.x), sin(F.x)); vec2 d = p - F.yz;
  return vec2(dot(d, dir) / (1.0 + F.w), dot(d, vec2(-dir.y, dir.x))) / m; }
float kbSwOff(vec2 d, vec4 T, float w) { vec2 b = normalize(vec2(cos(T.z) + cos(T.w), sin(T.z) + sin(T.w))); return length(d - b * clamp(dot(d, b), 0.0, w)); }
vec2 kbSwFrame(vec2 p, vec4 F, float turns, float m, out vec2 dir) {
  if (turns > 0.5) {
    int k = int(mod(turns, 4096.0)) - 1, k2 = int(floor(turns / 4096.0)) - 1;
    vec4 T = kbSwRow(k * 4), U = kbSwRow(k * 4 + 1);
    float off = kbSwOff(p - T.xy, T, U.y);
    if (k2 >= 0) { vec4 T2 = kbSwRow(k2 * 4), U2 = kbSwRow(k2 * 4 + 1); float off2 = kbSwOff(p - T2.xy, T2, U2.y); if (off2 < off) { k = k2; T = T2; U = U2; off = off2; } }
    if (off <= KB_SW_REACH) {
      vec2 d = p - T.xy, la = vec2(cos(T.z), sin(T.z)), lb = vec2(cos(T.w), sin(T.w)), b = normalize(la + lb);
      float a = U.z * (la.x * d.y - la.y * d.x), c = -U.z * (lb.x * d.y - lb.y * d.x);
      if (a > 0.0 && c > 0.0) { dir = vec2(b.y, -b.x); return vec2(float(3001 + k * 7) + min(min(a, c) / m, 0.5), U.x + dot(d, b) / (dot(b, lb) * m)); }
      bool first = a <= 0.0 && c <= 0.0 ? U.z * (b.x * d.y - b.y * d.x) <= 0.0 : a <= 0.0;
      F = kbSwRow(k * 4 + (first ? 2 : 3));
    }
  }
  return kbSwAlongIn(p, F, m, dir);
}`;
//: The weather's layers for a scored kind, inside scoredColor's block (its squares, its joints
//: and its kerb line are there to read).
NEAR_SURFACE.weatherColor ||= function (mode, slabM = 0.9144) {
  const B = NEAR_SURFACE.concreteWeather, X = mode === "walk" ? { ...B, ...NEAR_SURFACE.walkLook.weather } : B, M = Number(slabM).toFixed(5), f = (x) => Number(x).toFixed(4), v3 = (a) => `vec3(${a.map(f).join(", ")})`;
  const walk = mode === "walk" || mode === "median", median = mode === "median", coarse = mode === "gutter" ? X.coarse : null;
  // (A number of the walk's own: its squares', and on its kerb's lip and face the kerb's.)
  const own = (of) => of(X) === of(B) ? f(of(X)) : `mix(${f(of(X))}, ${f(of(B))}, kbSwPlain)`;
  return `{
  // (The marks are placed by the world's metres, taken round every 256 m so the hash keeps its digits.)
  vec2 kbWxP = mod(kbNsW.xz, 256.0);
  // Age: the pour this square is one of. New, established, old.
  float kbWxAge = ${walk ? `clamp(mix(kbWxH(floor(kbSwId / ${median ? "vec2(3.0, 1.0)" : `vec2(${f(X.pour[0])}, ${f(X.pour[1])})`}) + 17.0), kbSwKin, 0.3) * 1.3 + ${own((q) => q.age)}, 0.0, 1.0)` : "0.55"};
  float kbWxOld = smoothstep(0.45, 0.95, kbWxAge);
  // Dirt in blotches, a few large spills, pale mineral marks.
  float kbWxB = kbWxF(kbWxP * ${f(X.blotch_per_m[0])}) * 0.55 + kbWxN(kbWxP * ${f(X.blotch_per_m[1])} + 31.7) * 0.45;
  float kbWxBlotch = smoothstep(0.5, 0.78, kbWxB) * (0.35 + 0.65 * kbWxAge);
  float kbWxSpill = smoothstep(0.66, 0.86, kbWxF(kbNsW.xz * 0.27 + 5.2)) * kbSwUp;
  float kbWxPale = smoothstep(0.7, 0.9, kbWxN(kbWxP * 0.71 + 91.3)) * (1.0 - 0.6 * kbWxAge);
  // The gutter side: the curb's top and the first of the walk behind it, darker and uneven.
  float kbWxGutter = ${walk && !median ? `step(-0.4, kbSwLipD) * (1.0 - smoothstep(0.0, ${f(X.gutter_m)}, kbSwLipD)) * (0.35 + 0.65 * kbWxN(kbWxP * 2.3 + 11.0))`
    : walk ? "0.0" : `(0.45 + 0.55 * kbWxN(kbWxP * 2.3 + 11.0))`};
  // Dirt gathered either side of a joint.
  float kbWxJoint = ${walk ? `kbSwJ > 8.0 ? 0.0 : (1.0 - smoothstep(0.004, ${f(X.joint_dirt_m)}, kbSwJ)) * (0.25 + 0.75 * kbWxB) * (0.4 + 0.6 * kbWxAge)` : "0.0"};
  // Spots: gum and grime, in two sizes, more of them on old concrete; none on a face.
  float kbWxSpots = kbSwUp * (${f(X.spot.dark)} * kbWxSpot(kbWxP, ${f(X.spot.cell_m)}, ${f(X.spot.r_m[0])}, ${f(X.spot.r_m[1])}, mix(${f(X.spot.share[0])}, ${f(X.spot.share[1])}, kbWxAge), kbSwPx)
    + ${f(X.speck.dark)} * kbWxSpot(kbWxP + 13.7, ${f(X.speck.cell_m)}, ${f(X.speck.r_m[0])}, ${f(X.speck.r_m[1])}, mix(${f(X.speck.share[0])}, ${f(X.speck.share[1])}, kbWxAge), kbSwPx));
  // Where it is (docs/112): under a tree's crown, by a wall that shuts off the sky (both read
  // from the stand-in light's own maps, metres to a texel: zones, not edges), and along the
  // middle of the walk where feet go.
  float kbWxTree = 0.0, kbWxWall = 0.0;
  #ifdef KB_PROXY_LIGHT
  if (kbPLK.w > 0.0) {
    vec2 kbWxAt = kbPLw.xz - kbPLBox.xy, kbWxUv = vec2(kbWxAt.x, -kbWxAt.y) * kbPLBox.z + 0.5;
    if (kbWxUv.x > 0.0 && kbWxUv.y > 0.0 && kbWxUv.x < 1.0 && kbWxUv.y < 1.0) {
      kbWxTree = texture2D(kbPLBounce, kbWxUv).a * kbSwUp;
      kbWxWall = clamp(1.0 - texture2D(kbPLMap, kbWxUv).g, 0.0, 1.0) * kbSwUp;
    }
  }
  #endif
  float kbWxFeet = ${walk && !median ? `smoothstep(0.7, 1.2, kbSwLipD) * (1.0 - smoothstep(2.6, 3.4, kbSwLipD)) * step(kbSwLipD, 8.0)` : "0.0"};
  // Its cracks (concreteCracks): more where the pour is old, and in stretches some squares long.
  vec2 kbWxCrack = vec2(0.0);
  ${walk && !median ? `if (kbSwUp > 0.5 && kbSwLip < 0.5) {
    float kbWxHurt = clamp(0.7 * kbWxOld + smoothstep(0.52, 0.82, kbCkN(mod(kbSwId, 1024.0) / 9.0 + 3.0)) * 0.75, 0.0, 1.0);
    kbWxCrack = kbCracks(mod(kbSwId, 1024.0), kbSwFr * ${M}, kbWxP, kbSwPxG, ${M}, kbWxHurt);
  }` : ""}
  // The sand and stone in it, close to: the stones of the mix (pale ones and dark ones) and the
  // sand between them; each thins to its share of a pixel as a pixel grows.
  float kbWxAgg = (kbWxH(floor(kbWxP * 230.0)) - 0.5) * (1.0 - smoothstep(0.0015, 0.006, kbSwPx));
  float kbWxSand = (kbWxH(floor(kbWxP * 640.0) + 5.0) - 0.5) * (1.0 - smoothstep(0.0005, 0.0018, kbSwPx));
  float kbWxPebL = kbSwUp * kbWxSpot(kbWxP + 3.3, ${f(X.pebble.cell_m)}, ${f(X.pebble.r_m[0])}, ${f(X.pebble.r_m[1])}, mix(${f(X.pebble.share[0])}, ${f(X.pebble.share[1])}, kbWxAge), kbSwPx);
  float kbWxPebD = kbSwUp * kbWxSpot(kbWxP + 7.9, ${f(X.pebble.cell_m * 1.35)}, ${f(X.pebble.r_m[0])}, ${f(X.pebble.r_m[1] * 0.85)}, mix(${f(X.pebble.share[0])}, ${f(X.pebble.share[1])}, kbWxAge) * 0.7, kbSwPx);
  ${coarse ? `kbWxAgg *= ${f(coarse.sand)}; kbWxSand *= ${f(coarse.sand)}; kbWxPebL *= ${f(coarse.stones)}; kbWxPebD *= ${f(coarse.stones)};
  float kbWxCoarse = ((kbWxN(kbWxP * 88.0) + kbWxN(kbWxP * 41.0 + 9.0)) - 1.0) * (1.0 - smoothstep(0.006, 0.03, kbSwPx));
  float kbWxGrit = kbWxSpot(kbWxP + 21.1, 0.034, 0.003, 0.0085, 0.75, kbSwPx);` : ""}
  // Each square a shade of its own, and some grimier than the ones round them.
  float kbWxSq = ${walk ? "kbWxH(kbSwId + 63.1)" : "0.5"};
  float kbWxGrime = ${walk ? `smoothstep(${f(X.grime[0])}, 1.0, kbWxH(kbSwId + 71.3)) * (0.45 + 0.55 * kbWxB) * kbSwUp` : "0.0"};
  // Moss along the joints, in patches: green-brown in the cut and a little either side of it.
  float kbWxMoss = 0.0;
  ${walk ? `if (kbSwJ < 8.0) {
    float kbWxMz = smoothstep(${f(X.moss_joint.zone)}, ${f(X.moss_joint.zone + 0.24)}, kbWxN(kbWxP * 0.45 + 19.0) * 0.7 + kbWxN(kbWxP * 3.1 + 2.0) * 0.3);
    float kbWxMw = 1.0 - smoothstep(0.003, 0.006 + ${f(X.moss_joint.width_m)} * kbWxN(kbWxP * 14.0 + 4.0), kbSwJ);
    kbWxMoss = max(kbSwGroove, kbWxMw) * kbWxMz * (0.5 + 0.5 * kbWxN(kbWxP * 45.0)) * (1.0 - kbSwLip) * kbSwUp;
  }` : ""}
  // A face (the curb's): streaks down it, dirt from the road.
  float kbWxFace = (1.0 - kbSwUp) * (0.4 + 0.6 * kbWxN(vec2(dot(kbWxP, vec2(7.3, 5.1)), 0.5)));
  // (Under a tree: sap, leaf stain and damp, in the blotches' own shapes. By a wall: dust and
  // grime where the rain does not wash. Where feet go: cleaner.)
  float kbWxPlaced = ${f(X.tree)} * kbWxTree * (0.35 + 0.65 * kbWxB) + ${f(X.wall)} * kbWxWall * (0.3 + 0.7 * kbWxN(kbWxP * 1.7 + 53.0));
  float kbWxDirt = clamp((${own((q) => q.blotch)} * kbWxBlotch + ${own((q) => q.spill)} * kbWxSpill + ${f(X.joint_dirt)} * kbWxJoint + ${f(X.grime[1])} * kbWxGrime) * (1.0 - ${f(X.feet)} * kbWxFeet) + kbWxPlaced + ${f(X.gutter)} * kbWxGutter + ${f(X.face_streak)} * kbWxFace, 0.0, ${own((q) => q.dirt_most)});
  vec3 kbWxC = diffuseColor.rgb * ${walk ? `mix(${own((q) => q.tone[0])}, ${own((q) => q.tone[1])}, smoothstep(0.12, 0.95, kbWxAge))` : f(X.lip_tone)};
  kbWxC = mix(kbWxC, vec3(dot(kbWxC, vec3(0.2126, 0.7152, 0.0722))), ${own((q) => q.grey_old)} * kbWxOld);
  kbWxC *= (1.0 - kbWxDirt) * mix(vec3(1.0), ${v3(X.spill_tint)}, kbWxSpill) * (1.0 + ${f(X.pale)} * kbWxPale);
  kbWxC *= (1.0 - min(kbWxSpots, 0.75)) * (1.0 - ${f(X.crack.dark)} * kbWxCrack.x) * (1.0 - ${f(X.crack.stain)} * kbWxCrack.y) * (1.0 + ${f(X.aggregate)} * kbWxAgg);
  kbWxC *= (1.0 + ${f(X.square)} * (kbWxSq - 0.5) * 2.0) * (1.0 + ${f(X.pebble.light)} * kbWxPebL - ${f(X.pebble.dark)} * kbWxPebD + ${f(X.sand)} * kbWxSand) * ${v3(X.warm)};
  ${coarse ? `kbWxC *= (1.0 + ${f(coarse.grain)} * kbWxCoarse) * (1.0 - ${f(coarse.grit)} * kbWxGrit);` : ""}
  kbWxC *= mix(vec3(1.0), ${v3(X.moss_joint.colour)}, min(kbWxMoss, 0.85));
  // Moss in the joints under a tree, a faint green; the walk's worn middle a touch paler.
  kbWxC *= mix(vec3(1.0), ${v3(X.moss)}, ${walk ? "kbSwGroove" : "0.0"} * kbWxTree) * (1.0 + ${f(X.feet_pale)} * kbWxFeet);
  ${X.colour ? `// (The squares' sand, close to; and their colour a little held back.)
  kbWxC *= 1.0 + ${f(X.sand_grain)} * (kbWxH(floor(kbWxP * 260.0)) - 0.5) * (1.0 - smoothstep(0.003, 0.014, kbSwPx)) * (1.0 - kbSwPlain);
  kbWxC = mix(vec3(dot(kbWxC, vec3(0.2126, 0.7152, 0.0722))), kbWxC, mix(${f(X.colour)}, 1.0, kbSwPlain));` : ""}
  diffuseColor.rgb = kbWxC;
  // Dirt is rougher; gum is smoother; a crack is a shadow.
  kbSwRough = clamp(kbSwRough + 0.1 * kbWxDirt + 0.04 * kbWxOld - 0.1 * min(kbWxSpots, 1.0) - ${f(X.feet_smooth)} * kbWxFeet + 0.05 * kbWxMoss - 0.06 * kbWxPebL + 0.1 * kbWxCrack.x, 0.6, 0.97);
}`;
};
NEAR_SURFACE.scoredColor ||= function (mode, slabs = 4, slabM = 0.9144, edge = false) {
  if (!mode) return "";
  const M = Number(slabM).toFixed(5);   // metres a square
  const walk = mode === "walk" || mode === "median" ? 1 : 0, median = mode === "median";
  const Q = mode === "walk" ? { ...NEAR_SURFACE.walkSquares, ...NEAR_SURFACE.walkLook.squares } : NEAR_SURFACE.walkSquares, f = (x) => Number(x).toFixed(4), v3 = (a) => `vec3(${a.map(f).join(", ")})`;
  // A value noise over the ground, period ``m`` metres (the weather's patches).
  const noise = (name, m) => `float ${name};
  { vec2 kbSwQp = kbNsW.xz / ${f(m)}, kbSwQi = floor(kbSwQp), kbSwQf = kbSwQp - kbSwQi; kbSwQf = kbSwQf * kbSwQf * (3.0 - 2.0 * kbSwQf);
    float kbSwQa = fract(sin(dot(kbSwQi, vec2(12.99, 78.23))) * 43758.5453), kbSwQb = fract(sin(dot(kbSwQi + vec2(1.0, 0.0), vec2(12.99, 78.23))) * 43758.5453);
    float kbSwQc = fract(sin(dot(kbSwQi + vec2(0.0, 1.0), vec2(12.99, 78.23))) * 43758.5453), kbSwQd = fract(sin(dot(kbSwQi + vec2(1.0, 1.0), vec2(12.99, 78.23))) * 43758.5453);
    ${name} = mix(mix(kbSwQa, kbSwQb, kbSwQf.x), mix(kbSwQc, kbSwQd, kbSwQf.x), kbSwQf.y); }`;
  return `float kbSwBx = 0.0, kbSwBz = 0.0, kbSwRough = 0.9;
vec2 kbSwDir = vec2(1.0, 0.0);
#ifdef USE_MAP
{
  // The squares' frame here (walkGrid: the nearest walk's run; by a turn, the run's this side of it
  // or the triangle's own: kbSwFrame), and how far in from the kerb. Where no walk is near, this
  // mesh's own u, from how its place and UVs change across the pixel.
  vec2 kbSwG = vec2(0.0);
  float kbSwLipD = 9.0;
  bool kbSwHave = false;
  vec2 kbSwGc = (kbNsW.xz - kbSwGridBox.xy) * kbSwGridBox.z;
  if (kbSwGc.x >= 0.0 && kbSwGc.y >= 0.0 && kbSwGc.x < kbSwGridBox.w && kbSwGc.y < kbSwGridBox.w) {
    vec4 kbSwF0 = texelFetch(kbSwGrid, ivec2(kbSwGc), 0);
    if (kbSwF0.r > -50.0) {
      kbSwHave = true;
      vec4 kbSwK = texelFetch(kbSwKerb, ivec2(kbSwGc), 0);
      kbSwG = kbSwFrame(kbNsW.xz, kbSwF0, kbSwK.a, ${M}, kbSwDir);
      if (kbSwK.b > -50.0) kbSwLipD = dot(kbNsW.xz - kbSwK.rg, vec2(cos(kbSwK.b), sin(kbSwK.b)));
    }
  }
  if (!kbSwHave) {
    vec3 kbSwQ1 = dFdx(kbNsW), kbSwQ2 = dFdy(kbNsW);
    vec2 kbSwT1 = dFdx(vMapUv), kbSwT2 = dFdy(vMapUv);
    float kbSwJd = kbSwT1.x * kbSwT2.y - kbSwT2.x * kbSwT1.y;
    vec3 kbSwTu = abs(kbSwJd) > 1e-14 ? (kbSwQ1 * kbSwT2.y - kbSwQ2 * kbSwT1.y) / kbSwJd : vec3(1.0, 0.0, 0.0);
    float kbSwDeg = mod(floor(degrees(atan(kbSwTu.z, kbSwTu.x)) + 0.5), 90.0);
    kbSwDir = vec2(cos(radians(kbSwDeg)), sin(radians(kbSwDeg)));
    kbSwG = vec2(dot(kbNsW.xz, kbSwDir), dot(kbNsW.xz, vec2(-kbSwDir.y, kbSwDir.x))) / ${M};
  }${median ? `
  // An island: its own frame (UVs in metres along it and across), slabs only along it.
  {
    vec3 kbSwQ1 = dFdx(kbNsW), kbSwQ2 = dFdy(kbNsW);
    vec2 kbSwT1 = dFdx(vMapUv), kbSwT2 = dFdy(vMapUv);
    float kbSwJd = kbSwT1.x * kbSwT2.y - kbSwT2.x * kbSwT1.y;
    vec3 kbSwTu = abs(kbSwJd) > 1e-14 ? (kbSwQ1 * kbSwT2.y - kbSwQ2 * kbSwT1.y) / kbSwJd : vec3(1.0, 0.0, 0.0);
    kbSwDir = normalize(kbSwTu.xz + vec2(1e-6, 0.0));
    kbSwG = vec2(vMapUv.x / ${M}, 0.5);
    kbSwLipD = 9.0;
  }` : ""}
  vec2 kbSwId = floor(kbSwG), kbSwFr = kbSwG - kbSwId;
  // Each joint a hand-tooled line, not a ruled one: a few millimetres of wander along it (the same
  // either side of it, from the joint's own number), and each a little more or less worn.
  vec2 kbSwJn = floor(kbSwG + 0.5);
  float kbSwJhx = fract(sin(kbSwJn.x * 78.233) * 43758.5453), kbSwJhy = fract(sin(kbSwJn.y * 39.425) * 43758.5453);
  vec2 kbSwWob = vec2(0.0025 * sin(kbSwG.y * ${M} * 5.1 + kbSwJhx * 6.283) + 0.0012 * sin(kbSwG.y * ${M} * 23.0 + kbSwJhx * 17.0),
                      0.0025 * sin(kbSwG.x * ${M} * 4.7 + kbSwJhy * 6.283) + 0.0012 * sin(kbSwG.x * ${M} * 19.0 + kbSwJhy * 13.0));
  vec2 kbSwD = max(min(kbSwFr, 1.0 - kbSwFr) * ${M} + kbSwWob, vec2(0.0));
  // The ground a pixel covers (m): a joint narrower is the share of the pixel it darkens.
  float kbSwPx = max(length(fwidth(kbNsW.xz)), 1e-5);
  float kbSwUp = step(0.6, abs(KB_NS_N.y));
  // The curb's six-inch top along the street edge, and the faces: the curb's plain pour, no squares.
  float kbSwLip = ${walk && !median ? `step(-0.4, kbSwLipD) * (1.0 - step(${f(Q.lip_m)}, kbSwLipD))` : "0.0"};
  float kbSwPlain = ${walk && !median ? "max(kbSwLip, 1.0 - kbSwUp)" : "0.0"};
  // The square's own shade: grey or buff, its lightness the mean of three draws (middle tones
  // common), each draw part the square's and part its neighbourhood's; its warmth its own.
  float kbSwH1 = fract(sin(dot(kbSwId, vec2(127.1, 311.7))) * 43758.5453);
  float kbSwH2 = fract(sin(dot(kbSwId, vec2(269.5, 183.3))) * 43758.5453);
  float kbSwH3 = fract(sin(dot(kbSwId, vec2(419.2, 371.9))) * 43758.5453);
  float kbSwH4 = fract(sin(dot(kbSwId, vec2(91.7, 57.3))) * 43758.5453);
  float kbSwH5 = fract(sin(dot(kbSwId, vec2(331.3, 23.9))) * 43758.5453);
  vec2 kbSwK = kbSwId / ${f(Q.kin_squares)};
  vec2 kbSwKi = floor(kbSwK), kbSwKf = kbSwK - kbSwKi; kbSwKf = kbSwKf * kbSwKf * (3.0 - 2.0 * kbSwKf);
  float kbSwN00 = fract(sin(dot(kbSwKi, vec2(12.99, 78.23))) * 43758.5453), kbSwN10 = fract(sin(dot(kbSwKi + vec2(1.0, 0.0), vec2(12.99, 78.23))) * 43758.5453);
  float kbSwN01 = fract(sin(dot(kbSwKi + vec2(0.0, 1.0), vec2(12.99, 78.23))) * 43758.5453), kbSwN11 = fract(sin(dot(kbSwKi + vec2(1.0, 1.0), vec2(12.99, 78.23))) * 43758.5453);
  float kbSwKin = mix(mix(kbSwN00, kbSwN10, kbSwKf.x), mix(kbSwN01, kbSwN11, kbSwKf.x), kbSwKf.y);
  // (An island's slabs are one pour's: mostly their run's shade, and grey or buff along it whole.)
  float kbSwT = mix((kbSwH1 + kbSwH2 + kbSwH3) / 3.0, kbSwKin, ${f(median ? Q.median_kin : Q.kin)});
  float kbSwBuff = step(${f(Q.grey.share)}, mix(kbSwH4, kbSwKin, ${f(median ? 1 : Q.kin * 0.6)}));
  float kbSwL = ${walk}.0 > 0.5 ? mix(mix(${f(Q.grey.lo)}, ${f(Q.grey.hi)}, kbSwT), mix(${f(Q.buff.lo)}, ${f(Q.buff.hi)}, kbSwT), kbSwBuff)
    : ${f((Q.grey.lo + Q.grey.hi) / 2)};
  vec3 kbSwTint = ${walk}.0 > 0.5 ? mix(${v3(Q.grey.tint)}, ${v3(Q.buff.tint)}, kbSwBuff) : ${v3(Q.grey.tint)};
  float kbSwWarm = ${walk}.0 > 0.5 ? (kbSwH5 - 0.5) * ${f(2 * Q.warm)} : 0.0;
  kbSwTint *= vec3(1.0 + kbSwWarm, 1.0, 1.0 - kbSwWarm);
  // (The kerb's lip and face, on the walk's own mesh or the curb's: the edge's warm concrete.)
  kbSwL = mix(kbSwL, ${f(Q.edge.level)}, ${edge ? "1.0" : "kbSwPlain"});
  kbSwTint = mix(kbSwTint, ${v3(Q.edge.tint)}, ${edge ? "1.0" : "kbSwPlain"});
  vec3 kbSwSq = pow(clamp(kbSwL * kbSwTint, 0.0, 1.0), vec3(2.2))${Q.level === 1 ? "" : ` * mix(${f(Q.level)}, 1.0, kbSwPlain)`};
  // The painted map is the grit and the stain (about its own mean, kbNsWalkCanvas); the square
  // is the colour, the material's own tint over it (a service yard's darker concrete).
  diffuseColor.rgb = diffuseColor.rgb / max(kbNsWalkCanvas, vec3(1e-3)) * kbSwSq;
  kbSwRough = ${walk}.0 > 0.5 ? mix(${f(Q.rough[0])}, ${f(Q.rough[1])}, mix((kbSwH2 + kbSwH4) / 2.0, kbSwKin, 0.4)) : ${f((Q.rough[0] + Q.rough[1]) / 2)};
  // The joints: every square's, on the walk's top; none in the curb's lip or on a face -- only the
  // one between the lip and the squares behind it.
  float kbSwJ = ${walk}.0 > 0.5 && kbSwUp > 0.5 && kbSwLip < 0.5 ? ${median ? "kbSwD.x" : "min(kbSwD.x, kbSwD.y)"} : 9.0;
  // A tooled joint, some 3/8 inch across, its shadow darker. Each way of joint is measured by the
  // ground a pixel covers ACROSS that joint, not by the
  // pixel's longest side: at a low angle that was the depth-wise footprint, and a joint running
  // away from you grew into a wedge. So the same width in the world near to (an edge over a few
  // pixels, never thinner than one) and at least a pixel and a half further off, fading only where
  // the squares themselves shrink under a few pixels.
  // (From the ground itself and the squares' way here: the grid's own numbers jump where one run's
  // squares end and a triangle begins, and the joint between them went missing.)
  vec2 kbSwPx1 = dFdx(kbNsW.xz), kbSwPx2 = dFdy(kbNsW.xz), kbSwAc = vec2(-kbSwDir.y, kbSwDir.x);
  vec2 kbSwPxG = max(vec2(abs(dot(kbSwPx1, kbSwDir)) + abs(dot(kbSwPx2, kbSwDir)), abs(dot(kbSwPx1, kbSwAc)) + abs(dot(kbSwPx2, kbSwAc))), vec2(1e-5));
  vec2 kbSwHalfG = max(vec2(0.0055), kbSwPxG * 0.75);
  vec2 kbSwGrG = clamp((kbSwHalfG - kbSwD) / ${Q.soft_m ? `(kbSwPxG + ${f(Q.soft_m)})` : "kbSwPxG"} + 0.5, 0.0, 1.0) * (1.0 - smoothstep(${M} / 10.0, ${M} / 4.0, kbSwPxG));
  float kbSwGroove = kbSwJ > 8.0 ? 0.0 : ${median ? "kbSwGrG.x" : "max(kbSwGrG.x, kbSwGrG.y)"};
  ${walk && !median ? `// The joint along the back of the curb's top, where the squares begin.
  float kbSwLipPx = max(fwidth(kbSwLipD), 1e-5), kbSwLipJ = abs(kbSwLipD - ${f(Q.lip_m)});
  if (kbSwLipD < ${f(Q.lip_m + 0.5)} && kbSwUp > 0.5) { kbSwGroove = max(kbSwGroove, clamp((max(0.0055, kbSwLipPx * 0.75) - kbSwLipJ) / kbSwLipPx + 0.5, 0.0, 1.0)); kbSwJ = min(kbSwJ, kbSwLipJ); }` : ""}
  float kbSwJointWear = ${f(Q.joint)} + 0.14 * (kbSwD.x <= kbSwD.y ? kbSwJhx : kbSwJhy);
  // The broom, pulled across the walk: fine streaks along it, each a shade off the next.
  float kbSwAlong = kbSwG.x * ${M} + 0.004 * sin(kbSwG.y * ${M} * 9.8);
  float kbSwStreak = fract(sin(floor(kbSwAlong * 260.0) * 91.7) * 43758.5);
  float kbSwBroom = (kbSwStreak - 0.5) * kbSwUp * (1.0 - smoothstep(0.002, 0.01, kbSwPx)) * kbNsF;
  // The shoulders fall toward the joint: the light bends that way just either side of it, and
  // their rounded top edge catches it, a hair lighter.
  float kbSwSh = smoothstep(0.002, 0.005, kbSwJ) * (1.0 - smoothstep(0.005, 0.013, kbSwJ)) * (1.0 - smoothstep(0.004, 0.02, kbSwPx));
  // The weather: damp and wear in patches metres across, a little darker (and less rough, wet);
  // a faint green of moss in the joints where it is damp.
  ${noise("kbSwDamp1", Q.damp_m[0])}
  ${noise("kbSwDamp2", Q.damp_m[1])}
  float kbSwDamp = ${walk}.0 > 0.5 ? smoothstep(0.5, 0.92, kbSwDamp1 * 0.6 + kbSwDamp2 * 0.4) : 0.0;
  diffuseColor.rgb *= (1.0 + 0.11 * kbSwBroom) * (1.0 - kbSwJointWear * kbSwGroove) * (1.0 + 0.05 * kbSwSh) * (1.0 - ${f(Q.damp)} * kbSwDamp);
  diffuseColor.rgb *= mix(vec3(1.0), ${v3(Q.moss)}, kbSwGroove * kbSwDamp);
  // A square's middle worn smoother than its edges; the joints the roughest of all.
  kbSwRough -= ${walk}.0 > 0.5 ? ${f(Q.worn)} * smoothstep(0.03, ${M} * 0.35, min(kbSwD.x, kbSwD.y)) * (1.0 - kbSwPlain) : 0.0;
  kbSwRough = mix(kbSwRough - 0.12 * kbSwDamp, ${f(Q.joint_rough)}, kbSwGroove);
  ${NEAR_SURFACE.weatherColor(mode, slabM)}
  kbSwBx = (kbSwD.x <= kbSwD.y ? sign(kbSwFr.x - 0.5) : 0.0) * kbSwSh * (1.0 - kbSwLip) + kbSwBroom * 0.3;
  kbSwBz = (kbSwD.y < kbSwD.x ? sign(kbSwFr.y - 0.5) : 0.0) * kbSwSh * (1.0 - kbSwLip);
}
#endif`;
};
NEAR_SURFACE.scoredNormal ||= function (mode) {
  if (!mode) return "";
  return `#ifdef USE_MAP
if (kbNsF > 0.0 && (kbSwBx != 0.0 || kbSwBz != 0.0)) {
  // The grid's two ways on the ground (scoredColor's kbSwDir), held to the surface.
  vec3 kbSwN = KB_NS_N;
  vec3 kbSwTu = vec3(kbSwDir.x, 0.0, kbSwDir.y), kbSwTv = vec3(-kbSwDir.y, 0.0, kbSwDir.x);
  kbSwTu = normalize(kbSwTu - kbSwN * dot(kbSwN, kbSwTu) + vec3(1e-6));
  kbSwTv = normalize(kbSwTv - kbSwN * dot(kbSwN, kbSwTv) + vec3(1e-6));
  vec3 kbSwBent = normalize(kbSwN + (kbSwTu * kbSwBx + kbSwTv * kbSwBz) * 0.9);
  normal = normalize(mix(normal, normalize((viewMatrix * vec4(kbSwBent, 0.0)).xyz), kbNsF));
}
#endif`;
};
//: Into a material's shader (``shader`` as onBeforeCompile is given it) for a kind.
NEAR_SURFACE.patch ||= function (shader, kind) {
  if (!shader || shader.uniforms.kbNsMap) return;
  const fs = shader.fragmentShader, vs = shader.vertexShader;
  if (!fs.includes("#include <color_fragment>") || !fs.includes("#include <normal_fragment_maps>") || !vs.includes("#include <beginnormal_vertex>") || !vs.includes("#include <project_vertex>")) return;
  const u = NEAR_SURFACE.uniformsFor(kind);
  shader.uniforms.kbNsMap = u.map; shader.uniforms.kbNsRelief = u.relief; shader.uniforms.kbNsTile = u.tile; shader.uniforms.kbNsMean = u.mean; shader.uniforms.kbNsNear = NEAR_SURFACE.near;
  const grain = NEAR_SURFACE.kinds[kind].grain || "", detail = Number(NEAR_SURFACE.kinds[kind].detail ?? 1).toFixed(3);
  if (grain) shader.uniforms.kbNsGrain = NEAR_SURFACE.grain;
  const scored = NEAR_SURFACE.kinds[kind].scored;
  if (scored) { shader.uniforms.kbSwGrid = NEAR_SURFACE.walkGrid.map; shader.uniforms.kbSwKerb = NEAR_SURFACE.walkGrid.kerb; shader.uniforms.kbSwGridBox = NEAR_SURFACE.walkGrid.box; shader.uniforms.kbNsWalkCanvas = NEAR_SURFACE.walkCanvas; }
  shader.vertexShader = vs.replace("#include <common>", "#include <common>\nvarying vec3 kbNsW; varying vec3 kbNsN;")
    .replace("#include <project_vertex>", `#include <project_vertex>
{ vec4 kbNsP = vec4(transformed, 1.0); vec3 kbNsO = objectNormal;
#ifdef USE_INSTANCING
kbNsP = instanceMatrix * kbNsP; kbNsO = mat3(instanceMatrix) * kbNsO;
#endif
kbNsW = (modelMatrix * kbNsP).xyz; kbNsN = normalize(mat3(modelMatrix) * kbNsO); }`);
  shader.fragmentShader = fs.replace("#include <common>", `#include <common>
varying vec3 kbNsW; varying vec3 kbNsN;
// The surface's normal on the side being seen. Most street ribbons are wound face-down and drawn
// double-sided: three.js turns its own normal round for the back face, and this has to as well --
// taken as stored, every road and pavement inside the photographs' ring was lit as if it faced
// the ground, near-black at the walker's feet (Chestnut Street, 2026-11-22).
#define KB_NS_N (normalize(kbNsN) * (gl_FrontFacing ? 1.0 : -1.0))
uniform sampler2D kbNsMap; uniform sampler2D kbNsRelief; uniform vec4 kbNsTile; uniform vec3 kbNsMean; uniform vec3 kbNsNear;
${scored ? "uniform highp sampler2D kbSwGrid; uniform highp sampler2D kbSwKerb; uniform vec4 kbSwGridBox; uniform vec3 kbNsWalkCanvas;" : ""}
${scored ? `#define KB_SW_REACH 7.0${NEAR_SURFACE.turnPars}` : ""}
${scored ? NEAR_SURFACE.weatherPars : ""}
${scored === "walk" ? NEAR_SURFACE.concreteCracks : ""}
${NEAR_SURFACE.grainPars(kind)}
// The photograph's place on a surface: the ground by its x and z, a wall by its run and height.
vec2 kbNsUv(vec3 w, vec3 n, out vec3 t, out vec3 b) {
  vec3 a = abs(n);
  if (a.y > 0.6) { t = vec3(1.0, 0.0, 0.0); b = vec3(0.0, 0.0, -1.0); return vec2(w.x, -w.z); }
  if (a.x > a.z) { t = vec3(0.0, 0.0, -sign(n.x)); b = vec3(0.0, 1.0, 0.0); return vec2(-w.z * sign(n.x), w.y); }
  t = vec3(sign(n.z), 0.0, 0.0); b = vec3(0.0, 1.0, 0.0); return vec2(w.x * sign(n.z), w.y);
}`)
    .replace("#include <color_fragment>", `#include <color_fragment>
float kbNsF = kbNsNear.z * kbNsTile.z * (1.0 - smoothstep(kbNsNear.x, kbNsNear.y, distance(kbNsW, cameraPosition)));
${grain ? `// The metres of ground a pixel covers, and how far into the fine and middle ranges that is.
float kbRdPx = max(length(fwidth(kbNsW.xz)), 1e-5);
float kbRdFine = 0.0, kbRdMid = 0.0;` : ""}
${grain === "asphalt" ? `// Far off a road is its one colour: the photograph is gone by there.
kbNsF *= 1.0 - smoothstep(kbNsGrain.y, kbNsGrain.z, distance(kbNsW, cameraPosition));
if (abs(KB_NS_N.y) > 0.6) {
  kbRdFine = (1.0 - smoothstep(0.004, 0.014, kbRdPx)) * kbNsGrain.x * kbNsF;
  kbRdMid = (1.0 - smoothstep(0.02, 0.07, kbRdPx)) * kbNsGrain.x * kbNsF;
}` : ""}
vec3 kbNsT, kbNsB; vec2 kbNsAt = vec2(0.0);
// (Sampled wherever the pictures are in, not only inside the ring: a branch that differs from one
// pixel to the next would leave the texture's mip level undefined along the ring's edge.)
if (kbNsNear.z * kbNsTile.z > 0.0) {
  kbNsAt = kbNsUv(kbNsW, KB_NS_N, kbNsT, kbNsB) * kbNsTile.x;
  // The one photograph, and a second look at it turned and larger, so its repeat does not show.
  // (Where the grain is drawn finer than the photograph, the photograph is read coarser: its
  // stains and patches, not its texels.)
  vec3 kbNsC = texture2D(kbNsMap, kbNsAt${grain === "asphalt" ? ", 2.5 * kbRdFine" : ""}).rgb;
  vec3 kbNsC2 = texture2D(kbNsMap, mat2(0.8, -0.6, 0.6, 0.8) * kbNsAt * 0.37 + 0.31).rgb;
  vec3 kbNsD = mix(kbNsC, kbNsC * (kbNsC2 / kbNsMean), 0.35) / kbNsMean;
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * mix(vec3(1.0), clamp(kbNsD, 0.0, 2.5), ${detail}), kbNsF);
}
${NEAR_SURFACE.grainColor(kind)}
${NEAR_SURFACE.scoredColor(NEAR_SURFACE.kinds[kind].scored, NEAR_SURFACE.kinds[kind].slabs, NEAR_SURFACE.kinds[kind].slab_m, !!NEAR_SURFACE.kinds[kind].edge)}`)
    .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
if (kbNsNear.z * kbNsTile.z > 0.0 && kbNsTile.y > 0.0) {
  vec3 kbNsR = texture2D(kbNsRelief, kbNsAt).xyz * 2.0 - 1.0;
  vec3 kbNsWN = KB_NS_N;
  vec3 kbNsBent = normalize(kbNsT * kbNsR.x * kbNsTile.y + kbNsB * kbNsR.y * kbNsTile.y + kbNsWN * max(kbNsR.z, 0.2));
  normal = normalize(mix(normal, normalize((viewMatrix * vec4(kbNsBent, 0.0)).xyz), kbNsF));
}
${NEAR_SURFACE.scoredNormal(NEAR_SURFACE.kinds[kind].scored)}`);
  // (Every scored kind is concrete: how it takes the sun and the shade, PROXY_LIGHT.concreteLight.)
  if (scored) shader.fragmentShader = "#define KB_CONCRETE\n" + shader.fragmentShader;
  // A square's roughness (scoredColor's kbSwRough) is the material's from here on, the sun's glint too.
  if ((scored === "walk" || scored === "median") && shader.fragmentShader.includes("#include <roughnessmap_fragment>")) {
    shader.fragmentShader = "#define KB_SW_ROUGH\n" + shader.fragmentShader.replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = kbSwRough;");
  }
};
//: Wall relief (docs/105): a building's wall drawn with the depth its material is built in. The
//: wall stays the flat sheet of triangles it was. At every pixel of it the eye's ray is walked
//: into a small picture of the material's heights (docs/wall-relief.mjs: a few patterns a
//: material -- brick in two bonds, clapboard narrow and wide, shingles, board and batten, three
//: stuccos, two concretes, two stones, tile) until it meets the surface, so a brick hides the
//: joint behind it as the view slants (parallax occlusion); the surface's own facing there
//: lights it (a normal a pixel); and from the point found a second, shorter walk goes toward the
//: sun, so a board's edge and a brick's throw their shadow into the joint below.
//: The picture is laid from the world, never from the wall's own UVs: along the wall's run and
//: up it, in metres, on whichever plane the face lies in (the three axes of a triplanar lay, the
//: two level ones taken together as the wall's own run so nothing is stretched on a wall that
//: is not square to the grid). Any wall of any building takes it with no work per building; a
//: wall against the next house is never drawn at a pixel and costs nothing.
//: Three ranges, by distance and by how much of the depth a pixel can show: the walk close to
//: (``on.y`` to ``on.z`` metres), the facing and shade further (to ``on.w``), then the wall as it
//: was. Quality Low and the headset: none of it. Medium: facing and shade, no walk.
// wall-relief-shader-begin
const WALL_RELIEF_SHADER = (() => {
  //: The metres one repeat of the weather's picture spans (tools/materials/wall_weather.py TILE_M).
  const WEATHER_TILE_M = 2.2;
  //: Which pattern a cladding is built in, of the few its material has (``variant``: the wall
  //: picture's own, 0..4), and how it is laid on: shade (how far a piece's own colour differs),
  //: normal (how hard its facing bends the light), ao (how dark its hollows are), mortar (how
  //: grey its joints are against the wall's colour).
  //: Scanned walls (Poly Haven, CC0; tools/materials/polyhaven_relief.py writes the pictures and
  //: these numbers, docs/textures/relief/sources.json): the metres a repeat spans, how deep it
  //: stands, its colour picture's mean (sRGB) and its mean height, and how it is laid on.
  const PHOTOS = {
    "ph-brick-red": { tile_m: [1.0, 1.0], depth_m: 0.012, mean: [0.416, 0.326, 0.293], mean_height: 0.553, shade: 1.0, ao: 0.5, source: "polyhaven:red_brick_03" },
    "ph-brick-orange": { tile_m: [3.0, 3.0], depth_m: 0.012, mean: [0.675, 0.455, 0.325], mean_height: 0.675, shade: 1.0, ao: 0.5, source: "polyhaven:brick_wall_006" },
    "ph-stone-ashlar": { tile_m: [3.0, 3.0], depth_m: 0.03, mean: [0.674, 0.609, 0.531], mean_height: 0.523, shade: 1.0, ao: 0.55, source: "polyhaven:sandstone_blocks_05" },
    "ph-stone-rough": { tile_m: [2.5, 2.5], depth_m: 0.04, mean: [0.296, 0.257, 0.198], mean_height: 0.463, shade: 1.0, ao: 0.6, source: "polyhaven:stone_brick_wall_001" },
    "ph-stucco-float": { tile_m: [2.0, 2.0], depth_m: 0.004, mean: [0.665, 0.665, 0.665], mean_height: 0.651, shade: 0.7, ao: 0.3, source: "polyhaven:plastered_wall" },
    "ph-stucco-fine": { tile_m: [1.998, 1.998], depth_m: 0.003, mean: [0.824, 0.824, 0.824], mean_height: 0.37, shade: 0.7, ao: 0.3, source: "polyhaven:white_stucco" },
    "ph-stucco-dash": { tile_m: [2.0, 2.0], depth_m: 0.006, mean: [0.283, 0.283, 0.283], mean_height: 0.509, shade: 0.7, ao: 0.35, source: "polyhaven:plastered_wall_05" },
    "ph-concrete-panel": { tile_m: [2.0, 2.0], depth_m: 0.008, mean: [0.448, 0.448, 0.448], mean_height: 0.786, shade: 0.8, ao: 0.4, source: "polyhaven:concrete_wall_004" },
    "ph-concrete-cast": { tile_m: [2.16, 2.16], depth_m: 0.005, mean: [0.511, 0.511, 0.511], mean_height: 0.628, shade: 0.8, ao: 0.4, source: "polyhaven:concrete_wall_007" },
    // The landmarks' roofs (module 25d).
    "ph-roof-clay": { tile_m: [2.5, 2.5], depth_m: 0.04, mean: [0.566, 0.31, 0.166], mean_height: 0.663, shade: 0.8, ao: 0.6, source: "polyhaven:clay_roof_tiles_02" },
    "ph-roof-slate": { tile_m: [3.0, 3.0], depth_m: 0.012, mean: [0.526, 0.526, 0.526], mean_height: 0.512, shade: 0.8, ao: 0.5, source: "polyhaven:roof_slates_02" },
  };
  //: (finish: how the surface takes the light and the weather, docs/183. rough: 1 matt .. 0 a mirror;
  //: vary: how uneven its gloss is; wear: the share of its paint gone from a house in ordinary repair
  //: (the shader spreads it: most of a wall has lost none, the weather side and its worst patches
  //: several times as much); grime: how much dirt shows; bare: what is under the paint, linear;
  //: field: whose shapes it goes in, 0 wood's flakes, 1 render's chips; bump: how much a roller's or a
  //: sprayer's little bumps show in the paint, near: a plain smooth wall has nothing else on it.)
  const FINISH = {
    brick: { rough: 0.88, vary: 0.1, wear: 0, grime: 0.16, bare: [0.3, 0.2, 0.15], field: 1 },
    painted_brick: { rough: 0.58, vary: 0.16, wear: 0.03, grime: 0.12, bump: 0.45, bare: [0.27, 0.105, 0.065], field: 1 },
    stone: { rough: 0.8, vary: 0.16, wear: 0, grime: 0.18, bare: [0.3, 0.28, 0.25], field: 1 },
    ceramic_tile: { rough: 0.13, vary: 0.05, wear: 0, grime: 0.05, bare: [0.4, 0.38, 0.35], field: 1 },
    stucco_render: { rough: 0.88, vary: 0.1, wear: 0.014, grime: 0.19, bump: 0.7, bare: [0.33, 0.29, 0.24], field: 1 },
    wood_siding: { rough: 0.46, vary: 0.2, wear: 0.026, grime: 0.1, bump: 0.12, bare: [0.23, 0.165, 0.11], field: 0 },
    vinyl_siding: { rough: 0.5, vary: 0.08, wear: 0, grime: 0.11, bare: [0.5, 0.5, 0.48], field: 0 },
    wood_shingle: { rough: 0.86, vary: 0.12, wear: 0, grime: 0.17, bare: [0.27, 0.235, 0.2], field: 0 },
    board_and_batten: { rough: 0.52, vary: 0.18, wear: 0.026, grime: 0.12, bump: 0.12, bare: [0.23, 0.165, 0.11], field: 0 },
    concrete: { rough: 0.8, vary: 0.16, wear: 0.014, grime: 0.25, bump: 0.9, bare: [0.3, 0.29, 0.27], field: 1 },
    metal_panel: { rough: 0.38, vary: 0.12, wear: 0, grime: 0.1, bump: 0.16, bare: [0.3, 0.2, 0.13], field: 1 },
    roof_shingle: { rough: 0.95, vary: 0.05, wear: 0, grime: 0.18, bare: [0.2, 0.2, 0.2], field: 1 },
    roof_shake: { rough: 0.9, vary: 0.1, wear: 0, grime: 0.24, bare: [0.27, 0.235, 0.2], field: 0 },
    roof_tile: { rough: 0.72, vary: 0.16, wear: 0, grime: 0.22, bare: [0.3, 0.2, 0.15], field: 1 },
    roof_metal: { rough: 0.4, vary: 0.14, wear: 0.012, grime: 0.12, bare: [0.3, 0.2, 0.13], field: 1 },
  };
  const BY_CLASS = {
    brick: [["ph-brick-red", "ph-brick-orange", "brick-common"], { shade: 1, normal: 1, ao: 0.55, mortar: 0.8 }],
    // (Painted: the paint's one colour over the courses; a quarter of the bricks' own light and dark.)
    painted_brick: [["ph-brick-red", "brick-running"], { shade: 0.18, normal: 1, ao: 0.5, mortar: 0, photoShade: 0.25 }],
    stone: [["ph-stone-ashlar", "ph-stone-rough", "stone-ashlar"], { shade: 1, normal: 1, ao: 0.6, mortar: 0.6 }],
    ceramic_tile: [["tile"], { shade: 1, normal: 0.8, ao: 0.4, mortar: 0.7 }],
    stucco_render: [["ph-stucco-float", "ph-stucco-fine", "ph-stucco-dash", "ph-stucco-float", "stucco-smooth"], { shade: 1, normal: 1, ao: 0.35, mortar: 0 }],
    // (Planks: the city's own rustic first, planed-edge boards, close square ones, lapped clapboard.
    // The paint goes down into every channel: mortar 0, so a channel is the wall's colour in shade.)
    // (grain: how much of the wood's grain shows -- bare and stained wood 1, paint fills most of
    // it; up: the boards stand, the grain runs up the wall. docs/122 section 2.1.)
    wood_siding: [["plank-cove", "plank-bevel", "lap-narrow", "plank-square", "plank-cove"], { shade: 0.6, normal: 1, ao: 0.6, mortar: 0, grain: 0.35 }],
    vinyl_siding: [["lap-wide"], { shade: 0.3, normal: 1, ao: 0.4, mortar: 0 }],
    wood_shingle: [["shingle"], { shade: 1, normal: 1, ao: 0.5, mortar: 0, grain: 1, up: 1 }],
    board_and_batten: [["board-batten"], { shade: 0.6, normal: 1, ao: 0.45, mortar: 0, grain: 0.6, up: 1 }],
    concrete: [["ph-concrete-panel", "ph-concrete-cast", "concrete-board"], { shade: 1, normal: 1, ao: 0.45, mortar: 0 }],
    metal_panel: [["metal-panel"], { shade: 1, normal: 1, ao: 0.5, mortar: 0 }],
  };
  //: A roof's, by what it is made of (module 12 ROOF_SURFACES); a flat roof's tar, membrane, gravel
  //: and slab keep their own pictures.
  const BY_ROOF = {
    shingle: ["roof_shingle", ["roof-asphalt", "roof-asphalt", "shake"], { shade: 1, normal: 1, ao: 0.4, mortar: 0 }],
    tile: ["roof_tile", ["ph-roof-clay"], { shade: 1, normal: 1, ao: 0.6, mortar: 0 }],
    metal: ["roof_metal", ["roof-seam"], { shade: 1, normal: 1, ao: 0.4, mortar: 0 }],
  };
  const BY_NAME = { metal: "metal_panel", stucco: "stucco_render", painted: "wood_siding", wood: "wood_siding", concrete: "concrete", brick: "brick", stone: "stone" };
  const COURSED = new Set(["brick-running", "brick-common", "stone-ashlar", "stone-rubble", "tile", "shingle", "ph-brick-red", "ph-brick-orange", "ph-stone-ashlar", "ph-stone-rough", "roof-asphalt", "shake", "roof-seam", "ph-roof-clay"]);
  //: The finish of a surface that names only its pattern (a landmark's walls and roofs, a mapped wall):
  //: its material's, bare: nobody painted it, so nothing is lost, but it is weathered and never smooth.
  const finishFor = (id) => {
    const label = { "ph-roof-clay": "roof_tile", "ph-roof-slate": "roof_shingle" }[id] || Object.keys(BY_CLASS).find((k) => k !== "painted_brick" && BY_CLASS[k][0].includes(id));
    return label ? { ...FINISH[label], wear: 0 } : null;
  };
  function roofFor(surface, variant = 0) {
    const row = BY_ROOF[surface];
    if (!row) return null;
    const id = row[1][Math.abs(Math.floor(Number(variant) || 0)) % row[1].length], photo = PHOTOS[id], on = row[2];
    const finish = FINISH[id === "shake" ? "roof_shake" : row[0]];
    return { pattern: id, photo: photo ? true : undefined, shade: photo ? photo.shade : on.shade, normal: on.normal, ao: photo ? photo.ao : on.ao, mortar: 0,
      grain: id === "shake" ? 0.8 : 0, up: id === "shake" ? 1 : 0, breakup: 1, roof: 1, finish };
  }
  function patternFor(material, variant = 0) {
    if (!material || material.name === "glass") return null;
    const row = BY_CLASS[material.photoLabel] || BY_CLASS[BY_NAME[material.name]];
    if (!row) return null;
    // (A wooden wall nobody photographed: one in five is shingled.)
    const list = !BY_CLASS[material.photoLabel] && material.name === "wood" ? ["plank-cove", "lap-narrow", "plank-bevel", "shingle", "plank-square"] : row[0];
    const label = BY_CLASS[material.photoLabel] ? material.photoLabel : BY_NAME[material.name];
    const v = Math.abs(Math.floor(Number(variant) || 0)), id = list[v % list.length], photo = PHOTOS[id];
    // A scanned wall is laid with its own colour picture (its light and dark about its mean), and
    // has its joints in that picture; a worked-out one with its shade and a grey for its joints.
    // (breakup: the slow unevenness of a painted or rendered wall about its measured colour;
    // less where the pieces already differ, brick and stone. A scan has its own fine grain.)
    const breakup = row[1].mortar > 0 ? 0.5 : 1;
    const finish = FINISH[id === "shingle" ? "wood_shingle" : label];
    if (photo) return { pattern: id, photo: true, finish, shade: photo.shade * (row[1].photoShade ?? 1), normal: row[1].normal, ao: photo.ao, mortar: 0, grain: (row[1].grain || 0) * 0.5, up: 0, breakup };
    return { pattern: id, finish, shade: row[1].shade, normal: row[1].normal, ao: row[1].ao, mortar: row[1].mortar, grain: row[1].grain || 0, up: id === "shingle" || id === "board-batten" ? 1 : 0, breakup };
  }
  const PARS = `
uniform sampler2D kbWrMap; uniform sampler2D kbWrCol; uniform vec3 kbWrCm; uniform vec4 kbWrK; uniform vec4 kbWrS; uniform vec4 kbWrG; uniform vec2 kbWrM; uniform vec4 kbWrOn; uniform vec3 kbWrSunDir;
uniform sampler2D kbWrWx; uniform vec4 kbWrFin; uniform vec4 kbWrBare; uniform float kbWrBump;
// Value noise that repeats every per cells, so the wall's metres can be wrapped before they are
// scaled (a float holds a wall's place in the city to a tenth of a millimetre, no finer).
float kbWrHash(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.y); }
float kbWrVn(vec2 p, vec2 per) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  vec2 a = mod(i, per), b = mod(i + 1.0, per);
  return mix(mix(kbWrHash(a), kbWrHash(vec2(b.x, a.y)), f.x), mix(kbWrHash(vec2(a.x, b.y)), kbWrHash(b), f.x), f.y);
}
// What the walk finds, for what is drawn after it: how far the surface seen lies from the wall's
// plane along the wall (metres, in the world), its facing, how much of the sun reaches it.
vec3 kbWrShift = vec3(0.0); vec3 kbWrBent = vec3(0.0, 1.0, 0.0); float kbWrSun = 1.0; float kbWrF = 0.0; float kbWrRo = 0.9;`;
  const COLOR = `
{
  vec3 kbWrN = normalize(kbWrNv) * (gl_FrontFacing ? 1.0 : -1.0);
  // The wall's own run (level) and rise (in its plane): the two directions the picture is laid in.
  float kbWrHl = length(kbWrN.xz);
  vec2 kbWrH = kbWrHl > 1e-4 ? kbWrN.xz / kbWrHl : vec2(0.0, 1.0);
  vec3 kbWrT = vec3(kbWrH.y, 0.0, -kbWrH.x), kbWrB = cross(kbWrN, kbWrT);
  vec2 kbWrU0 = vec2(dot(kbWrW, kbWrT), dot(kbWrW, kbWrB)) * kbWrK.xy;
  vec2 kbWrGx = dFdx(kbWrU0), kbWrGy = dFdy(kbWrU0);
  float kbWrDist = distance(kbWrW, cameraPosition);
  kbWrBent = kbWrN;
  kbWrF = kbWrOn.x * kbWrK.w * (1.0 - smoothstep(kbWrOn.w * 0.55, kbWrOn.w, kbWrDist)) * (kbWrG.w > 0.5 ? 1.0 : 1.0 - smoothstep(0.88, 0.97, abs(kbWrN.y)));
#ifdef USE_MAP
  // A window painted in the wall's picture (its glass marked in the alpha) is not the wall.
  kbWrF *= step(0.9, sampledDiffuseColor.a);
#endif
  if (kbWrF > 0.0) {
#ifdef USE_MAP
    // A roof's own picture has its courses painted in it, for far off: near, only its mean is
    // kept, and the courses are the relief's (the two would not line up).
    if (kbWrG.w > 0.5) diffuseColor.rgb *= mix(vec3(1.0), clamp(textureLod(map, vMapUv, 7.0).rgb / max(sampledDiffuseColor.rgb, vec3(0.02)), 0.0, 4.0), kbWrF);
#endif
    vec2 kbWrUv = kbWrU0;
    vec3 kbWrV = normalize(cameraPosition - kbWrW);
    float kbWrVz = max(dot(kbWrV, kbWrN), 0.0);
    // The metres of wall a pixel covers: once that is several times the depth, the walk would
    // move the picture by less than the pixel, and is not made.
    float kbWrPx = max(length(kbWrGx / kbWrK.xy), length(kbWrGy / kbWrK.xy));
    float kbWrP = kbWrOn.z > 0.0 ? (1.0 - smoothstep(kbWrOn.y, kbWrOn.z, kbWrDist)) * (1.0 - smoothstep(kbWrK.z * 1.5, kbWrK.z * 4.0, kbWrPx)) : 0.0;
    if (kbWrP > 0.01) {
      // The ray into the wall, a slice of the depth at a time (more slices the more it slants),
      // until it is under the surface; then the crossing itself, between the last two slices.
      float kbWrDepth = kbWrK.z * kbWrP;
      vec2 kbWrDir = -vec2(dot(kbWrV, kbWrT), dot(kbWrV, kbWrB)) / max(kbWrVz, 0.12) * kbWrDepth;
      float kbWrSteps = floor(mix(16.0, 6.0, kbWrVz));
      float kbWrLayer = 1.0 / kbWrSteps;
      vec2 kbWrStep = kbWrDir * kbWrK.xy * kbWrLayer;
      float kbWrD = 0.0, kbWrFloor = 1.0 - textureGrad(kbWrMap, kbWrUv, kbWrGx, kbWrGy).b, kbWrDp = 0.0, kbWrFp = kbWrFloor;
      for (int kbWrI = 0; kbWrI < 16; kbWrI++) {
        if (float(kbWrI) >= kbWrSteps || kbWrD >= kbWrFloor) break;
        kbWrDp = kbWrD; kbWrFp = kbWrFloor;
        kbWrD += kbWrLayer; kbWrUv += kbWrStep;
        kbWrFloor = 1.0 - textureGrad(kbWrMap, kbWrUv, kbWrGx, kbWrGy).b;
      }
      float kbWrA = kbWrFloor - kbWrD, kbWrBf = kbWrFp - kbWrDp;
      float kbWrHit = kbWrBf - kbWrA > 1e-5 ? kbWrDp + (kbWrD - kbWrDp) * clamp(kbWrBf / (kbWrBf - kbWrA), 0.0, 1.0) : kbWrD;
      vec2 kbWrMoved = kbWrDir * kbWrHit;
      kbWrUv = kbWrU0 + kbWrMoved * kbWrK.xy;
      kbWrShift = kbWrT * kbWrMoved.x + kbWrB * kbWrMoved.y;
      // From the point found, toward the sun: whatever of the pattern stands in the way shades it.
      vec3 kbWrL = vec3(dot(kbWrSunDir, kbWrT), dot(kbWrSunDir, kbWrB), dot(kbWrSunDir, kbWrN));
      if (kbWrL.z > 0.03 && kbWrHit > 0.02) {
        vec2 kbWrLs = kbWrL.xy / max(kbWrL.z, 0.15) * kbWrDepth * kbWrK.xy;
        float kbWrOcc = 0.0;
        for (int kbWrJ = 1; kbWrJ <= 5; kbWrJ++) {
          float kbWrFr = float(kbWrJ) / 5.0;
          float kbWrAt = 1.0 - textureGrad(kbWrMap, kbWrUv + kbWrLs * (kbWrHit * kbWrFr), kbWrGx, kbWrGy).b;
          kbWrOcc = max(kbWrOcc, kbWrHit * (1.0 - kbWrFr) - kbWrAt);
        }
        kbWrSun = 1.0 - clamp(kbWrOcc * 6.0, 0.0, 1.0) * kbWrP;
      }
    }
    vec4 kbWrTex = textureGrad(kbWrMap, kbWrUv, kbWrGx, kbWrGy);
    // The piece's own colour: its shade of the wall's; a joint greyer than the pieces; the
    // hollows a little darker than the faces (held to the pattern's average, so a wall is the
    // same brightness where the relief fades out).
    // (The picture: red and green the facing, blue the height. A scanned wall's colour is its
    // own picture, as light and dark about its mean; a worked-out one's shade is in the alpha.)
    vec3 kbWrShade = kbWrM.y > 0.5 ? clamp(textureGrad(kbWrCol, kbWrUv, kbWrGx, kbWrGy).rgb / kbWrCm, 0.0, 2.5) : vec3(kbWrTex.a * 2.0);
    vec3 kbWrC = diffuseColor.rgb * mix(vec3(1.0), kbWrShade, kbWrS.x);
    float kbWrJoint = (1.0 - smoothstep(0.2, 0.36, kbWrTex.b)) * kbWrS.w;
    kbWrC = mix(kbWrC, vec3(dot(kbWrC, vec3(0.299, 0.587, 0.114))) * 1.12 + 0.02, kbWrJoint);
    kbWrC *= mix(1.0, (0.62 + 0.38 * kbWrTex.b) / (0.62 + 0.38 * kbWrM.x), kbWrS.z);
    // The wall's own metres, along and up, wrapped every 48 m (docs/122 section 2.2, 2.1).
    vec2 kbWrMt = mod(kbWrUv / kbWrK.xy, 48.0);
    // A painted wall is never one value: a slow unevenness of a few per cent about the measured
    // colour (cells of 3 m and of 0.8 m), its mean over a wall the colour itself.
    kbWrC *= 1.0 + (kbWrVn(kbWrMt / 3.0, vec2(16.0)) * 0.62 + kbWrVn(kbWrMt / 0.8, vec2(60.0)) * 0.38 - 0.5) * 0.06 * kbWrG.z;
    // Wood's grain, near: long along the board, fine across it; gone where a pixel is wider
    // than the grain or the wall is past the walk's reach.
    float kbWrGr = 0.0;
    float kbWrGf = kbWrG.x * (1.0 - smoothstep(9.0, 20.0, kbWrDist)) * (1.0 - smoothstep(0.003, 0.011, kbWrPx));
    if (kbWrGf > 0.01) {
      vec2 kbWrGm = kbWrG.y > 0.5 ? kbWrMt.yx : kbWrMt;
      kbWrGr = kbWrVn(kbWrGm * vec2(2.0, 240.0), vec2(96.0, 11520.0)) * 0.6 + kbWrVn(kbWrGm * vec2(5.0, 85.0), vec2(240.0, 4080.0)) * 0.4 - 0.5;
      kbWrC *= 1.0 + kbWrGr * 0.14 * kbWrGf;
      kbWrGr *= kbWrGf;
    }
    vec2 kbWrLean = (kbWrTex.rg * 2.0 - 1.0) * kbWrS.y;
    // The paint's own surface: a roller's nap and a sprayer's orange peel, bumps of 4 and 11 mm, no two
    // alike and no picture of them; gone where a pixel is as wide as they are.
    float kbWrBf2 = kbWrBump * (1.0 - smoothstep(8.0, 17.0, kbWrDist)) * (1.0 - smoothstep(0.0015, 0.005, kbWrPx));
    if (kbWrBf2 > 0.01) {
      vec2 kbWrBp = kbWrMt * 240.0, kbWrBq = kbWrMt * 90.0;
      float kbWrB0 = kbWrVn(kbWrBp, vec2(11520.0)) * 0.55 + kbWrVn(kbWrBq, vec2(4320.0)) * 0.45;
      vec2 kbWrBs = vec2(kbWrVn(kbWrBp + vec2(0.5, 0.0), vec2(11520.0)) * 0.55 + kbWrVn(kbWrBq + vec2(0.4, 0.0), vec2(4320.0)) * 0.45,
        kbWrVn(kbWrBp + vec2(0.0, 0.5), vec2(11520.0)) * 0.55 + kbWrVn(kbWrBq + vec2(0.0, 0.4), vec2(4320.0)) * 0.45) - kbWrB0;
      kbWrLean -= kbWrBs * 0.55 * kbWrBf2;
      kbWrC *= 1.0 + (kbWrB0 - 0.5) * 0.1 * kbWrBf2;
    }
    // The weather (docs/183), from one picture every wall shares: the order its paint goes in (red
    // wood's, green render's: the share still painted when that point goes) and where dirt lies.
    kbWrRo = kbWrFin.x;
    {
      vec2 kbWrWu = kbWrMt / ${WEATHER_TILE_M.toFixed(2)}, kbWrWgx = kbWrGx / kbWrK.xy / ${WEATHER_TILE_M.toFixed(2)}, kbWrWgy = kbWrGy / kbWrK.xy / ${WEATHER_TILE_M.toFixed(2)};
      if (kbWrG.y > 0.5) { kbWrWu = kbWrWu.yx; kbWrWgx = kbWrWgx.yx; kbWrWgy = kbWrWgy.yx; }
      vec4 kbWrA4 = textureGrad(kbWrWx, kbWrWu, kbWrWgx, kbWrWgy);
      // (Laid again at another size: the dirt's own patches, and rain's runs down the wall.)
      float kbWrDirt = texture2D(kbWrWx, kbWrMt * vec2(0.17, 0.11) + 0.37).b;
      float kbWrRun = texture2D(kbWrWx, kbWrMt * vec2(0.83, 0.045) + 0.71).b;
      // Which places are worst: metres across, most of a wall none at all; the south and west
      // sides, where the sun and the sea wind come from, more than the north.
      float kbWrZone = smoothstep(0.45, 0.95, kbWrVn(kbWrMt / 4.0 + 5.0, vec2(12.0)) * 0.7 + kbWrVn(kbWrMt / 1.5, vec2(32.0)) * 0.3);
      float kbWrSide = 0.7 + 0.6 * clamp(dot(kbWrN.xz, vec2(-0.6, 0.8)), 0.0, 1.0);
      // (A channel keeps its paint: it is the faces and their edges that go.)
      float kbWrLost = kbWrFin.z * kbWrSide * (0.12 + 3.4 * kbWrZone * kbWrZone) * smoothstep(0.35, 0.7, kbWrTex.b);
      float kbWrOrder = kbWrBare.w > 0.5 ? kbWrA4.g : kbWrA4.r;
      float kbWrSoft = 0.012 + min(0.2, kbWrPx * 4.0);
      float kbWrGone = kbWrFin.z > 0.0 ? smoothstep(1.0 - kbWrLost - kbWrSoft, 1.0 - kbWrLost + kbWrSoft, kbWrOrder) * step(0.0005, kbWrLost) : 0.0;
      // Round a bare place the paint that is left is cracked and stained darker.
      float kbWrRim = kbWrFin.z > 0.0 ? smoothstep(1.0 - kbWrLost * 2.6 - 0.02, 1.0 - kbWrLost, kbWrOrder) * (1.0 - kbWrGone) * smoothstep(0.0, 0.01, kbWrLost) : 0.0;
      kbWrC *= 1.0 - 0.3 * kbWrRim;
      kbWrC = mix(kbWrC, kbWrBare.rgb * (0.72 + 0.56 * kbWrA4.b) * (1.0 + kbWrGr), kbWrGone);
      // Its edge stands up off the bare place, and catches the light.
      if (kbWrGone + kbWrRim > 0.01 && kbWrPx < 0.006) {
        float kbWrE = 0.0022;
        vec2 kbWrEu = kbWrG.y > 0.5 ? vec2(0.0, kbWrE) : vec2(kbWrE, 0.0), kbWrEv = kbWrEu.yx;
        vec4 kbWrAu = textureGrad(kbWrWx, kbWrWu + kbWrEu, kbWrWgx, kbWrWgy), kbWrAv = textureGrad(kbWrWx, kbWrWu + kbWrEv, kbWrWgx, kbWrWgy);
        vec2 kbWrSl = (kbWrBare.w > 0.5 ? vec2(kbWrAu.g, kbWrAv.g) : vec2(kbWrAu.r, kbWrAv.r)) - kbWrOrder;
        kbWrLean += clamp(kbWrSl * 5.0, -0.35, 0.35) * (kbWrGone * (1.0 - kbWrGone) * 3.0 + 0.6 * kbWrRim);
      }
      // Dirt: in the hollows, in broad patches, and in runs where rain comes down the wall.
      float kbWrGrime = kbWrFin.w * (0.75 * smoothstep(0.35, 1.0, kbWrDirt) + 0.6 * smoothstep(0.62, 1.0, kbWrRun) + 0.7 * (1.0 - smoothstep(0.1, 0.55, kbWrTex.b)));
      kbWrC *= mix(vec3(1.0), vec3(0.62, 0.58, 0.51), clamp(kbWrGrime, 0.0, 0.5));
      kbWrRo = clamp(kbWrRo + kbWrFin.y * (kbWrA4.b - 0.5) + 0.5 * kbWrGrime + 0.42 * kbWrGone + 0.12 * kbWrRim, 0.06, 1.0);
    }
    diffuseColor.rgb = mix(diffuseColor.rgb, kbWrC, kbWrF);
    // (The grain's ridges catch the light across the board.)
    kbWrLean += (kbWrG.y > 0.5 ? vec2(kbWrGr, 0.0) : vec2(0.0, kbWrGr)) * 0.22;
    kbWrBent = normalize(kbWrT * kbWrLean.x + kbWrB * kbWrLean.y + kbWrN * sqrt(max(1.0 - dot(kbWrLean, kbWrLean), 0.04)));
  }
}`;
  const NORMAL = `
if (kbWrF > 0.0) normal = normalize(mix(normal, normalize((viewMatrix * vec4(kbWrBent, 0.0)).xyz), kbWrF));`;
  //: Gloss (docs/183): enamel, glaze and sheet metal mirror a little of the sky, most of it seen along
  //: the wall; lime and rough brick none. (The sun's own glint is PROXY_LIGHT's one lobe, which is
  //: given this roughness.) The standard material's mirrored sky is already its own.
  const GLOSS = `#if defined( KB_PLAIN ) && NUM_HEMI_LIGHTS > 0
if (kbWrF > 0.0 && kbWrRo < 0.8) {
  vec3 kbWrVv = normalize(vViewPosition), kbWrRf = inverseTransformDirection(reflect(-kbWrVv, normal), viewMatrix);
  float kbWrGl = 1.0 - kbWrRo, kbWrFr = 0.04 + (max(kbWrGl, 0.04) - 0.04) * pow(1.0 - max(dot(normal, kbWrVv), 0.0), 5.0);
  reflectedLight.indirectSpecular += mix(hemisphereLights[0].groundColor, hemisphereLights[0].skyColor, smoothstep(-0.15, 0.35, kbWrRf.y)) * (RECIPROCAL_PI * kbWrFr * smoothstep(0.2, 0.7, kbWrGl) * kbWrF * kbSky);
}
#endif
`;
  //: Into a material's shader (as onBeforeCompile is given it). After the stand-in's light and
  //: the near photographs are in: what it finds moves the photograph with the surface and takes
  //: the sun off what the pattern shades. True if it went in.
  function patch(shader) {
    const fs = shader.fragmentShader, vs = shader.vertexShader;
    if (shader.uniforms.kbWrMap || !fs.includes("#include <color_fragment>") || !fs.includes("#include <normal_fragment_maps>") || !vs.includes("#include <project_vertex>")) return false;
    const near = /varying\s+vec3\s+kbNsW\s*;/.test(fs);
    // (The near photographs carry the point of the world and the surface's normal already.)
    const varying = near ? "#define kbWrW kbNsW\n#define kbWrNv kbNsN" : "varying vec3 kbWrW; varying vec3 kbWrNv;";
    if (!near) {
      shader.vertexShader = vs.replace("#include <common>", "#include <common>\nvarying vec3 kbWrW; varying vec3 kbWrNv;")
        .replace("#include <project_vertex>", `#include <project_vertex>
{ vec4 kbWrP = vec4(transformed, 1.0); vec3 kbWrO = objectNormal;
#ifdef USE_INSTANCING
kbWrP = instanceMatrix * kbWrP; kbWrO = mat3(instanceMatrix) * kbWrO;
#endif
kbWrW = (modelMatrix * kbWrP).xyz; kbWrNv = normalize(mat3(modelMatrix) * kbWrO); }`);
    }
    let out = fs.replace("#include <common>", `#include <common>\n${varying}${PARS}`)
      .replace("#include <color_fragment>", `#include <color_fragment>${COLOR}`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>${NORMAL}`)
      // The stand-in's shadow on the sun (PROXY_LIGHT): the pattern's own with it.
      .replace("directLight.color *= kbLit;", "directLight.color *= kbLit * kbWrSun;")
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, kbWrRo, kbWrF);")
      .replace("  #ifdef KB_SW_ROUGH", "  kbSR = mix(kbSR, clamp(kbWrRo, 0.08, 1.0), kbWrF);\n  #ifdef KB_SW_ROUGH")
      .replace("#include <aomap_fragment>", `${GLOSS}#include <aomap_fragment>`);
    if (near) out = out.replace("kbNsUv(kbNsW, KB_NS_N, kbNsT, kbNsB)", "kbNsUv(kbNsW + kbWrShift, KB_NS_N, kbNsT, kbNsB)")
      .replace("vec3 kbNsWN = KB_NS_N;", "vec3 kbNsWN = kbWrF > 0.0 ? kbWrBent : KB_NS_N;");
    shader.fragmentShader = out;
    return true;
  }
  return { patternFor, roofFor, finishFor, patch, finishes: FINISH, coursed: (id) => COURSED.has(id), classes: BY_CLASS, photos: PHOTOS };
})();
// wall-relief-shader-end
const WALL_RELIEF = globalThis.__kerbsideWallRelief ||= {
  // x: on; y, z: the walk full within, gone by (m; z 0: no walk); w: the facing and shade gone by.
  on: { value: new THREE.Vector4(0, 12, 22, 140) },
  sun: { value: new THREE.Vector3(0.3, 0.8, 0.5) },
  //: Not on the headset (its materials are made plain as they are added), nor without WebGL 2
  //: (the walk reads the picture at a stated size: textureGrad).
  enabled: typeof HEADSET === "undefined" || !HEADSET,
  // The ranges by the quality chosen: [the walk full within, gone by, facing and shade gone by].
  ranges: { low: null, medium: [0, 0, 90], high: [12, 22, 140], max: [18, 34, 220] },
  byMap: new WeakMap(), uniforms: new Map(), wanted: [], lib: null, baked: 0,
};
WALL_RELIEF.patternFor ||= (material, variant) => (WALL_RELIEF.enabled ? WALL_RELIEF_SHADER.patternFor(material, variant) : null);
WALL_RELIEF.roofFor ||= (surface, variant) => (WALL_RELIEF.enabled ? WALL_RELIEF_SHADER.roofFor(surface, variant) : null);
WALL_RELIEF.coursed ||= WALL_RELIEF_SHADER.coursed;
//: The one picture of weather every wall wears (docs/textures/walls): asked for with the first wall,
//: and until it is in, nothing is worn.
WALL_RELIEF.weather ||= { value: null };
WALL_RELIEF.weatherOn ||= function () {
  if (this.weather.value) return this.weather;
  const none = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType); none.needsUpdate = true;
  this.weather.value = none;
  new THREE.TextureLoader().load(sharedAsset("textures/walls/weather.jpg"), (t) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; this.weather.value = t; none.dispose(); },
    undefined, () => console.warn("kerbside: the walls' weather did not load"));
  return this.weather;
};
//: How a cladding takes light and weather (WALL_RELIEF_SHADER.finishes), one pair of uniforms a finish.
WALL_RELIEF.finishOn ||= function (spec) {
  const f = spec.finish || WALL_RELIEF_SHADER.finishes.concrete, held = WALL_RELIEF.finished ||= new Map();
  if (!held.has(f)) held.set(f, { fin: { value: new THREE.Vector4(f.rough, f.vary, f.wear, f.grime) }, bare: { value: new THREE.Vector4(...f.bare, f.field) }, bump: { value: f.bump || 0 } });
  return held.get(f);
};
//: A wall's picture says which pattern its wall is built in (as NEAR_SURFACE.mark says its kind).
WALL_RELIEF.mark ||= function (texture, spec) { if (texture && spec) WALL_RELIEF.byMap.set(texture, spec); return texture; };
WALL_RELIEF.of ||= function (material) {
  if (!WALL_RELIEF.enabled || !material || !material.isMeshStandardMaterial) return null;
  const own = material.userData?.wallRelief;
  if (own && !own.finish) return (material.userData.wallRelief = { ...own, finish: WALL_RELIEF_SHADER.finishFor(own.pattern) || undefined });
  if (own !== undefined) return own || null;
  return (material.map && WALL_RELIEF.byMap.get(material.map)) || null;
};
//: One picture a pattern, made the first time a wall of it compiles: worked out a pattern at a
//: time between frames (30-70 ms each, docs/wall-relief.mjs), the wall drawn plain until then.
WALL_RELIEF.uniformsFor ||= function (id) {
  let u = WALL_RELIEF.uniforms.get(id);
  if (u) return u;
  WALL_RELIEF.white ||= (() => { const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType); t.needsUpdate = true; return t; })();
  // k: 1 / the repeat along and up, the depth (m), ready; m: the mean height, a scanned wall (1) or not.
  u = { map: { value: null }, col: { value: WALL_RELIEF.white }, cm: { value: new THREE.Vector3(1, 1, 1) }, k: { value: new THREE.Vector4(1, 1, 0.01, 0) }, m: { value: new THREE.Vector2(0.6, 0) } };
  WALL_RELIEF.uniforms.set(id, u);
  const photo = WALL_RELIEF_SHADER.photos[id];
  if (!photo) { WALL_RELIEF.wanted.push(id); WALL_RELIEF.pump(); return u; }
  // A scanned wall: its two pictures, loaded the first time a wall of it compiles; plain until both are in.
  const loader = new THREE.TextureLoader();
  let got = 0;
  const done = () => { if ((got += 1) === 2) { u.k.value.set(1 / photo.tile_m[0], 1 / photo.tile_m[1], photo.depth_m, 1); WALL_RELIEF.baked += 1; } };
  const load = (file, srgb, slot) => loader.load(sharedAsset(`textures/relief/${id}-${file}.jpg`), (t) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    u[slot].value = t; done();
  }, undefined, () => { if (!WALL_RELIEF.missed) { WALL_RELIEF.missed = true; console.warn("kerbside: a wall relief picture did not load"); } });
  u.m.value.set(photo.mean_height, 1);
  u.cm.value.set(...photo.mean.map((c) => Math.pow(c, 2.2)));
  load("nh", false, "map"); load("color", true, "col");
  return u;
};
WALL_RELIEF.pump ||= function () {
  if (WALL_RELIEF.pumping) return;
  if (!WALL_RELIEF.lib) {
    WALL_RELIEF.loading ||= import(sharedAsset("wall-relief.mjs")).then((lib) => { WALL_RELIEF.lib = lib; WALL_RELIEF.pump(); })
      .catch((error) => console.warn("kerbside: no wall relief", error));
    return;
  }
  const id = WALL_RELIEF.wanted.shift();
  if (id === undefined) return;
  WALL_RELIEF.pumping = true;
  setTimeout(() => {
    WALL_RELIEF.pumping = false;
    const baked = WALL_RELIEF.lib.bake(id), u = WALL_RELIEF.uniforms.get(id);
    if (baked && u) {
      const t = new THREE.DataTexture(baked.data, baked.size, baked.size, THREE.RGBAFormat, THREE.UnsignedByteType);
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
      t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
      // (On the card, the bytes are let go -- a megabyte a pattern, twice over. A lost context works them out again.)
      t.onUpdate = () => { t.onUpdate = null; t.image = { data: null, width: baked.size, height: baked.size }; WALL_RELIEF.lib.forget?.(id); };
      WALL_RELIEF.made ||= new Set(); WALL_RELIEF.made.add(id);
      u.map.value?.dispose?.(); u.map.value = t;
      u.k.value.set(1 / baked.tile_m[0], 1 / baked.tile_m[1], baked.depth_m, 1);
      u.m.value.set(baked.mean, 0);
      WALL_RELIEF.baked += 1;
    }
    WALL_RELIEF.pump();
  }, 0);
};
//: A lost context took the pictures with it, and their bytes had been let go: they are worked out again.
WALL_RELIEF.restore ||= function () {
  for (const id of WALL_RELIEF.made || []) { WALL_RELIEF.uniforms.get(id)?.k.value.setW(0); if (!WALL_RELIEF.wanted.includes(id)) WALL_RELIEF.wanted.push(id); }
  WALL_RELIEF.pump();
};
WALL_RELIEF.patch ||= function (shader, material) {
  const spec = WALL_RELIEF.of(material);
  if (!spec || shader.uniforms.kbWrMap) return;
  if (typeof renderer !== "undefined" && renderer.capabilities && renderer.capabilities.isWebGL2 === false) return;
  if (!WALL_RELIEF_SHADER.patch(shader)) return;
  const u = WALL_RELIEF.uniformsFor(spec.pattern);
  shader.uniforms.kbWrMap = u.map; shader.uniforms.kbWrCol = u.col; shader.uniforms.kbWrCm = u.cm; shader.uniforms.kbWrK = u.k; shader.uniforms.kbWrM = u.m;
  shader.uniforms.kbWrS = WALL_RELIEF.laidOn(spec);
  shader.uniforms.kbWrG = WALL_RELIEF.grainOn(spec);
  shader.uniforms.kbWrWx = WALL_RELIEF.weatherOn(); const finish = WALL_RELIEF.finishOn(spec); shader.uniforms.kbWrFin = finish.fin; shader.uniforms.kbWrBare = finish.bare; shader.uniforms.kbWrBump = finish.bump;
  shader.uniforms.kbWrOn = WALL_RELIEF.on; shader.uniforms.kbWrSunDir = WALL_RELIEF.sun;
};
//: How a pattern is laid on (its shade, facing, hollows and joints), one uniform a setting.
WALL_RELIEF.laidOn ||= function (spec) {
  const key = `${spec.shade}|${spec.normal}|${spec.ao}|${spec.mortar}`, held = WALL_RELIEF.laid ||= new Map();
  if (!held.has(key)) held.set(key, { value: new THREE.Vector4(spec.shade, spec.normal, spec.ao, spec.mortar) });
  return held.get(key);
};
//: The grain and the slow breakup a pattern is laid with (x: grain, y: the boards stand, z: the
//: breakup): one uniform a setting, never a program (docs/122 section 2.1, 2.2).
WALL_RELIEF.grainOn ||= function (spec) {
  const g = WALL_RELIEF.surface === false ? 0 : spec.grain || 0, b = WALL_RELIEF.surface === false ? 0 : spec.breakup ?? 1;
  const key = `${g}|${spec.up || 0}|${b}|${spec.roof || 0}`, held = WALL_RELIEF.grained ||= new Map();
  if (!held.has(key)) held.set(key, { value: new THREE.Vector4(g, spec.up || 0, b, spec.roof || 0) });
  return held.get(key);
};
//: Each frame (NEAR_SURFACE.follow): the ranges for the quality chosen, and where the sun is.
WALL_RELIEF.follow ||= function (quality, sunLight) {
  const r = WALL_RELIEF.enabled && WALL_RELIEF.off !== true ? WALL_RELIEF.ranges[quality] : null;
  if (r) WALL_RELIEF.on.value.set(1, r[0], r[1], r[2]); else WALL_RELIEF.on.value.x = 0;
  if (sunLight) WALL_RELIEF.sun.value.copy(sunLight.position).sub(sunLight.target.position).normalize();
};
if (typeof window !== "undefined") window.kerbsideWallRelief = () => ({ enabled: WALL_RELIEF.enabled, on: WALL_RELIEF.on.value.toArray(), patterns: [...WALL_RELIEF.uniforms.keys()], baked: WALL_RELIEF.baked, waiting: WALL_RELIEF.wanted.length });
// Every lit material, without each being told: a material with no hook of its own uses this one,
// and those that chain a hook (patchMaterial, the box clips) call it first. A material that sets
// its own hook outright calls PROXY_LIGHT.patch itself. The same hook lays the near photographs
// on a surface that is one of their kinds, and its program is kept apart from the plain one's.
//: Plain light: a street's surfaces lit as matt ones (three.js's Lambert terms) inside the
//: standard material's own program. The standard material works out a microfacet highlight for
//: the sun, the sky and the indoor light at every pixel -- roughness, Fresnel, a visibility term
//: -- and on asphalt, stucco and brick at street distances none of it shows; it was most of what
//: a frame cost while the view turned (measured in Kerbside.app, 2026-11-22). Colour, maps, the
//: stand-in's shadows and bounced light, emissive glow and every clip are as they were. Glass and
//: metal (metalness over 0.3, or roughness under 0.35) keep their highlights.
const PLAIN_LIGHT = globalThis.__kerbsidePlainLight ||= {
  enabled: true,
  on(material) { return this.enabled && material.isMeshStandardMaterial === true && !material.isMeshPhysicalMaterial && !(material.metalness > 0.3) && !(material.roughness < 0.35) && !material.envMap && material.userData?.keepHighlights !== true; },
  patch(shader, material) {
    if (!this.on(material) || !shader.fragmentShader.includes("#include <lights_physical_fragment>")) return;
    // (KB_PLAIN: the sun's glint is put back for these, one lobe: PROXY_LIGHT.patch.)
    shader.fragmentShader = ("#define KB_PLAIN\n" + shader.fragmentShader)
      // (Lambert's terms declare the view position again; the standard program already has: a
      // second declaration is a compile error on some drivers, and what used it was not drawn.)
      .replace("#include <lights_physical_pars_fragment>", /varying\s+vec3\s+vViewPosition\s*;/.test(shader.fragmentShader)
        ? THREE.ShaderChunk.lights_lambert_pars_fragment.replace(/varying\s+vec3\s+vViewPosition\s*;/, "") : "#include <lights_lambert_pars_fragment>")
      .replace("#include <lights_physical_fragment>", "float specularStrength = 1.0;\n#include <lights_lambert_fragment>")
      // An occlusion map darkens the mirrored sky by the surface's roughness (three.js's
      // aomap_fragment, with the scene's environment): a matt surface has no mirrored sky and its
      // material no roughness, and the program was refused -- a furnished room's sofa or rug with
      // an AO map, compiled as its room came in (module 27's compile gate), turned the plain light
      // off for the whole city, and every frame cost a quarter more (2026-12-01).
      .replace("#include <aomap_fragment>", THREE.ShaderChunk.aomap_fragment.replace(/#if defined\( USE_ENVMAP \) && defined\( STANDARD \)[\s\S]*?#endif\s*/, ""));
  },
};
if (!ATTACH && !THREE.Material.prototype.onBeforeCompile.kbProxyLight) {
  const hook = function (shader) {
    globalThis.__kerbsidePlainLight?.patch(shader, this);
    globalThis.__kerbsideProxyLight.patch(shader, this);
    // (A scanned wall has its own colour picture, laid with its relief: no near photograph over it.)
    const N = globalThis.__kerbsideNearSurface, kind = globalThis.__kerbsideWallRelief?.of(this)?.photo ? null : N?.kindOf(this);
    if (kind) N.patch(shader, kind);
    globalThis.__kerbsideWallRelief?.patch(shader, this);
  };
  hook.kbProxyLight = true;
  THREE.Material.prototype.onBeforeCompile = hook;
  const key = THREE.Material.prototype.customProgramCacheKey;
  THREE.Material.prototype.customProgramCacheKey = function () {
    const scanned = Boolean(globalThis.__kerbsideWallRelief?.of(this)?.photo);
    const kind = scanned ? null : globalThis.__kerbsideNearSurface?.kindOf(this), plain = globalThis.__kerbsidePlainLight?.on(this) ? "|plain-light" : "";
    const indoor = this.userData?.kbIndoor ? "|indoor" : "";
    // (A wall with relief: one program for every pattern, the pattern a picture it is handed.)
    const relief = globalThis.__kerbsideWallRelief?.of(this) ? "|relief" : "";
    return kind ? `${key.call(this)}|near:${kind}${plain}${indoor}${relief}` : `${key.call(this)}${plain}${indoor}${relief}`;
  };
}
let proxyLightController = null, fineShadowController = null;
// A shader the driver refuses is a surface that is not drawn, and nothing says so: in November
// 2026 every plain-lit wall went that way and a house was its windows and a doorway in the air.
// The page looks for itself (docs/shader-check.mjs), a little at a time and only at programs
// already drawn with; if the plain light is what was refused, the walls go back to the full one.
if (!ATTACH) import(sharedAsset("shader-check.mjs")).then(({ failedPrograms }) => {
  const seen = new WeakSet(), met = new WeakSet(), failed = [];
  const look = (now = false) => {
    const bad = failedPrograms(renderer, seen, now ? null : met);
    if (!bad.length) return;
    failed.push(...bad);
    console.error("kerbside: shaders the driver refused; what uses them is not drawn", bad);
    if (PLAIN_LIGHT.enabled && bad.some((b) => b.key.includes("|plain-light"))) {
      PLAIN_LIGHT.enabled = false;
      scene.traverse((o) => { for (const m of [].concat(o.material || [])) if (m && m.isMeshStandardMaterial) m.needsUpdate = true; });
    }
  };
  window.kerbsideShaderCheck = () => { look(true); return { programs: renderer.info.programs.length, failed: failed.slice(), plainLight: PLAIN_LIGHT.enabled }; };
  setInterval(() => (window.requestIdleCallback || setTimeout)(() => look()), 15000);
}).catch((error) => console.warn("kerbside: no shader check", error));
if(!ATTACH) {
  // Do not add a top-level suspension here: regional labels initialize later.
  if(!META)import(sharedAsset("proxy-light.mjs")).then(({createProxyLight})=>{
    proxyLightController=createProxyLight({THREE,renderer,scene,sun,ambient:amb,uniforms:PROXY_LIGHT,night:NIGHT});
    window.kerbsideProxyLight=()=>proxyLightController;
  }).catch((error)=>console.warn("kerbside: no shadows",error));
  if(!META)import(sharedAsset("fine-shadows.mjs")).then(({createFineShadows})=>{
    fineShadowController=createFineShadows({THREE,renderer,scene,sun,uniforms:PROXY_LIGHT});
    window.kerbsideFineShadows=()=>fineShadowController;
  }).catch((error)=>console.warn("kerbside: no fine shadows",error));
  // Each material's own roughness and mirrored share, from the object catalogue
  // (docs/reflectance.mjs): given as streets arrive, a little at a time and only to what is new.
  if(!META)Promise.all([import(sharedAsset("reflectance.mjs")),objectCatalogueReady]).then(([{createReflectance},ready])=>{
    if(!ready)return;
    // What a drawn colour scatters back: the material's colour times its picture's average, as
    // light (not screen values). Not told where each point or instance has a colour of its own,
    // or the surface is see-through or lit by nothing.
    const pictureMeans=new Map(),lin=(c)=>c<=0.04045?c/12.92:((c+0.055)/1.055)**2.4;
    let meanCanvas=null;
    const pictureMean=(map)=>{
      if(pictureMeans.has(map.uuid))return pictureMeans.get(map.uuid);
      const image=map.image;
      if(!image||!(image.width>0))return undefined;
      let y=null;
      try{
        let px=null;
        if(image.data&&image.data.length>=4&&(image.data instanceof Uint8Array||image.data instanceof Uint8ClampedArray))px=image.data;
        else if(!image.data){
          meanCanvas||=Object.assign(document.createElement("canvas"),{width:8,height:8});
          const g=meanCanvas.getContext("2d",{willReadFrequently:true});
          g.clearRect(0,0,8,8);g.drawImage(image,0,0,8,8);px=g.getImageData(0,0,8,8).data;
        }
        if(px){
          const srgb=map.colorSpace===THREE.SRGBColorSpace,step=Math.max(4,Math.floor(px.length/4/256)*4);
          let sum=0,n=0;
          for(let i=0;i+3<px.length;i+=step){const r=px[i]/255,gg=px[i+1]/255,b=px[i+2]/255;sum+=srgb?0.2126*lin(r)+0.7152*lin(gg)+0.0722*lin(b):0.2126*r+0.7152*gg+0.0722*b;n+=1;}
          y=n?sum/n:null;
        }
      }catch(error){y=null;}
      pictureMeans.set(map.uuid,y);
      return y;
    };
    const drawnAlbedo=(m,o)=>{
      if(!(m.isMeshStandardMaterial||m.isMeshLambertMaterial||m.isMeshPhongMaterial)||!m.color)return null;
      if(m.vertexColors||o.instanceColor||(m.transparent&&m.opacity<0.9)||m.userData?.keepColour)return null;
      const c=0.2126*m.color.r+0.7152*m.color.g+0.0722*m.color.b;
      if(!m.map)return c;
      const p=pictureMean(m.map);
      return p===undefined?undefined:p===null?null:c*p;
    };
    const reflectance=createReflectance({catalogue:ready.catalogue,set:(m,roughness,specular)=>PROXY_LIGHT.opticsOf(m).value.set(roughness,specular),
      drawn:drawnAlbedo,tint:(m,k)=>{m.color.multiplyScalar(k);}});
    window.kerbsideReflectance=()=>({...reflectance.stats(),apply:()=>reflectance.apply(scene)});
    reflectance.apply(scene);
    setInterval(()=>(window.requestIdleCallback||setTimeout)(()=>reflectance.apply(scene)),6000);
  }).catch((error)=>console.warn("kerbside: no per-material reflectance",error));
  import(sharedAsset("environment-runtime.mjs")).then(({createEnvironment})=>{
  environmentController=createEnvironment({THREE,scene,renderer,camera,sun,ambient:amb,lat:midLat,lon:midLon,night:NIGHT,asset:sharedAsset});
  // Made after the mode was first set, as often as not: the city's sky is on the game's clock.
  environmentController.setClock?.(typeof appMode!=="undefined" && appMode==="city" ? "game" : "live");
  if(META){
    // Always the same light: noon, clear, whatever the hour or the weather outside.
    environmentController.setWeather("sunny");environmentController.setTime(metaLibrary.META_NOON);
    for(const name of ["setWeather","setTime","setPhase","setConditions"])environmentController[name]=()=>{};
  }
  window.kerbsideEnvironment={snapshot:()=>environmentController.snapshot(),
    setWeather:value=>environmentController.setWeather(value),setTime:value=>environmentController.setTime(value)};
  const section=document.createElement("section");section.className="group";
  const label=document.createElement("label");label.textContent="Weather preview (not live weather) ";
  const select=document.createElement("select");select.setAttribute("aria-label","Weather preview");
  for(const [value,title] of [["sunny","Sunny"],["partly_cloudy","Partly cloudy"],["cloudy","Cloudy"],["rain","Rain"]]){
    const option=document.createElement("option");option.value=value;option.textContent=title;select.append(option);}
  select.addEventListener("change",()=>environmentController.setWeather(select.value));label.append(select);
  // (No time to choose: the game keeps its own -- a day in 72 real minutes, docs/city/clock.mjs.)
  const clock=document.createElement("p");clock.id="world-clock";clock.style.fontSize="12px";
  section.append(label,clock);document.getElementById("settings-display")?.append(section);
  }).catch(error=>console.warn("kerbside: dynamic sky unavailable; static fallback retained",error));
}

const [westX, northY] = xy(bbox.west, bbox.north);
const [eastX, southY] = xy(bbox.east, bbox.south);
const width = eastX - westX;
const depth = northY - southY;
//: The stack at the bottom of the world, in metres. The bay is under the land, the land is
//: under everything, and both are under the roadway at 0.06. Water and the beaches used to sit
//: at -0.10 and -0.075, which is beneath the land plane at zero: the bay was drawn, every frame,
//: and then covered over by the very plane it was there to replace. It is the same mistake the
//: parks were buried by, and it is why the north edge of the corridor read as an expanse of
//: black rather than as water.
//
// The gaps between them are centimetres rather than millimetres, and deliberately so. At four
// millimetres apart the bay disc and the land plane above it z-fought across the whole city --
// a disc fifty kilometres wide has a very coarse depth gradient across a screen, and the water
// came up through the streets in patches. Depth precision is the constraint here, not headroom:
// there is a clear twenty-five centimetres before the roadway at 0.06.
//: The plate and the base plane stay under the sea; the bay and the map's water polygons
//: are drawn at the sea's own surface (SEA_Y), so that they meet the backdrop's water.
//: The land plate stands above the water, as land does: the apron eases the grid's edge down
//: to it, and at -0.14 m -- under the measured surface -- the whole apron was drawn as sea.
const PENINSULA_Y = WATERLINE_M + 0.3;
const LAND_Y = -0.12;
const BAY_Y = SEA_Y - 0.05;
const WATER_Y = SEA_Y + 0.01;
const BEACH_Y = SEA_Y + 0.03;
//: A pier's deck: under the yards in the ground stack (checked at load with the rest), over the
//: sea it stands beside.
const PIER_DECK_Y = 0.012;

const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(width, depth, 1, 1),
  // Not near-black any more. This plane is what shows wherever nothing has been mapped, and at
  // 0x0c171b that was indistinguishable from a hole in the world -- a wedge of it beside Aquatic
  // Park read as a void rather than as ground nobody has surveyed. Unmapped ground should look
  // like ground.
  // Neutral, not green. Near-black read as a hole and a green read as lawn -- both are wrong
  // for a strip of street nobody has surveyed, and the second is worse because it looks like an
  // answer. A dry grey-brown is what unmapped ground should look like: present, and not claiming
  // to be anything.
  new THREE.MeshStandardMaterial({ color: 0x4a4a45, roughness: 0.99, metalness: 0.0 })
);
ground.rotation.x = -Math.PI / 2;
ground.position.y = LAND_Y;
root.add(ground);

// ---- the terrain ---------------------------------------------------------------------------
//
// The lidar's ground surface as a mesh, drawn in the unmapped-ground colour a little under
// the street surfaces so that wherever nothing has been mapped the hill still shows, and the
// camera has something to land on. It is coarser than the height grid the surfaces are
// lifted by -- one vertex every TERRAIN_MESH_STRIDE cells -- because it is the backdrop, not
// the measurement; the measurement is in every lifted vertex.
//: Every other cell: a four-metre grid. At eight metres the backdrop's own chords rose through
//: the pavement at every sharp grade break -- at the foot of Grenard Terrace by half a metre.
const TERRAIN_MESH_STRIDE = 2;
const TERRAIN_MESH_UNDER_M = 0.35;
//: The ground the terrain mesh covers, as x0, z0, x1, z1 in the page's metres; null with no
//: terrain. A window drawn in full cuts the landscape away only where its own ground is: past
//: the terrain's edge (the estuary off Jack London Square) the cut showed the bare base plane.
function terrainPageRect() {
  if (!TERRAIN_FRAME) return null;
  const f=TERRAIN_FRAME,stride=TERRAIN_MESH_STRIDE;
  const a=terrainToPage(f.x0+.5*f.step_m,f.y0+.5*f.step_m,f);
  const b=terrainToPage(f.x0+(Math.floor((f.cols-1)/stride)*stride+.5)*f.step_m,
    f.y0+(Math.floor((f.rows-1)/stride)*stride+.5)*f.step_m,f);
  return [Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.max(a[0],b[0]),Math.max(a[1],b[1])];
}
function clipToTerrain(box) {
  const r=terrainPageRect();
  return r ? [Math.max(box[0],r[0]),Math.max(box[1],r[1]),Math.min(box[2],r[2]),Math.min(box[3],r[3])] : box;
}
//: The backdrop is cut into tiles of this many mesh vertices a side, each culled on its own.
//: As one mesh it was 1.8 million triangles that could never be culled, drawn under every
//: view including a first-person one looking at a single block.
const TERRAIN_TILE_VERTICES = 128;
//: Beyond the grid the backdrop carries on: an apron this wide, at APRON_STEP_M, whose height
//: eases from the grid's edge to the land plate's. Without it the box ended in a cliff, with
//: the edge streets and buildings standing over a plate three to twenty metres below them.
const TERRAIN_APRON_M = 2400.0;
const TERRAIN_APRON_STEP_M = 32.0;
const TERRAIN_APRON_DECAY_M = 700.0;
const TERRAIN_LAND = new THREE.Color(0x62645b);
const TERRAIN_SEA = new THREE.Color(0x2c6187);
//: The ground under a pond, which shows at its edge through the shallows.
const TERRAIN_BED = new THREE.Color(0x4a4a3c);
//: Sand: the map's beaches in the atlas, and the low ground beside a beach in the grid.
const TERRAIN_SAND = new THREE.Color(0xc9b98a);
const TERRAIN_CONCRETE = new THREE.Color(0x85867e);
//: The country beyond the survey: grass, plainly, so the edge of what was measured is legible.
const TERRAIN_PLATE = new THREE.Color(0x4a6f3c);
function terrainNoise(x, z, scale) {
  const u = x / scale, v = z / scale, ix = Math.floor(u), iz = Math.floor(v);
  const hash = (a, b) => { const h = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return h - Math.floor(h); };
  const sx = (u - ix) ** 2 * (3 - 2 * (u - ix));
  const sz = (v - iz) ** 2 * (3 - 2 * (v - iz));
  const a = hash(ix, iz) * (1 - sx) + hash(ix + 1, iz) * sx;
  const b = hash(ix, iz + 1) * (1 - sx) + hash(ix + 1, iz + 1) * sx;
  return a * (1 - sz) + b * sz;
}
//: The city's ground: within this reach of a mapped street, pavement, crossing, car park, pier
//: or building. Past it -- the end of the city, where no street goes -- the ground is the
//: country's plain grass at once, with no grey fading into the green.
const CITY_REACH_M = 30.0;
const CITY_CELL_M = 10.0;
const CITY_KINDS = new Set(["street", "sidewalk", "crossing", "parking_aisle", "parking_lot", "pier", "building"]);
const cityCells = (() => {
  const cells = new Set();
  const reach = Math.ceil(CITY_REACH_M / CITY_CELL_M);
  const mark = (x, z) => {
    const cx = Math.floor(x / CITY_CELL_M), cz = Math.floor(z / CITY_CELL_M);
    if (cells.has(`${cx}:${cz}`)) return;
    for (let dx = -reach; dx <= reach; dx += 1) {
      for (let dz = -reach; dz <= reach; dz += 1) {
        if (dx * dx + dz * dz <= (reach + 0.5) ** 2) cells.add(`${cx + dx}:${cz + dz}`);
      }
    }
  };
  for (const way of DATA.ways || []) {
    if (!CITY_KINDS.has(way.kind) || !way.points) continue;
    for (let i = 0; i < way.points.length; i += 1) {
      const [bx, by] = xy(way.points[i][0], way.points[i][1]);
      if (i === 0) { mark(bx, -by); continue; }
      const [ax, ay] = xy(way.points[i - 1][0], way.points[i - 1][1]);
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / (CITY_CELL_M / 2)));
      for (let k = 1; k <= n; k += 1) mark(ax + (bx - ax) * k / n, -(ay + (by - ay) * k / n));
    }
  }
  return cells;
})();
function inCity(x, z) {
  return cityCells.has(`${Math.floor(x / CITY_CELL_M)}:${Math.floor(z / CITY_CELL_M)}`);
}
function terrainLandColourAt(x, z) {
  if (!inCity(x, z)) {
    const local=NATURE?.local(midLon+x/metersPerLon,midLat-z/metersPerLat);
    const s = local&&NATURE.sample(...local,false);
    const colour = s && (NATURE.floorColourAt?.(...local)||natureLibrary.COVER_COLOURS[s.cover]);
    return colour ? new THREE.Color().setRGB(...natureLibrary.linearColour(colour)) : TERRAIN_PLATE;
  }
  // A hard class edge made each OSM parcel a huge, squared-off grey slab. Feather just
  // its *colour* across a few metres; mapped water and measured heights stay exact.
  const built = (2 * Number(mappedBuiltAt(x, z))
    + Number(mappedBuiltAt(x - 4, z)) + Number(mappedBuiltAt(x + 4, z))
    + Number(mappedBuiltAt(x, z - 4)) + Number(mappedBuiltAt(x, z + 4))) / 6;
  const blotch = terrainNoise(x, z, 37) - 0.5;
  const grit = terrainNoise(x, z, 9) - 0.5;
  const base = TERRAIN_LAND.clone().lerp(TERRAIN_CONCRETE, built);
  return base.multiplyScalar(0.96 + 0.14 * blotch + 0.08 * grit);
}
const terrainTiles = [];
//: The backdrop's height and colour at a point: land under the ground, or the sea where the
//: ground is at or under the waterline. ``apron`` is how far outside the grid the point lies.
//: Land or water beyond the grid, from the perimeter's map-derived cells; null where the
//: perimeter does not reach (or was not built), in which case the grid's edge cell decides.
//: The perimeter's frame is its own (centred on the atlas, not on this region), so a point
//: here goes through lon/lat to reach its cell.
function perimeterCell(x, z) {
  const f = PERIMETER.frame;
  const lon = midLon + x / metersPerLon, lat = midLat - z / metersPerLat;
  return [Math.floor(((lat - f.mid_lat) * f.metres_per_lat - f.y0) / f.step_m),
          Math.floor(((lon - f.mid_lon) * f.metres_per_lon - f.x0) / f.step_m)];
}
function perimeterClassAt(x, z) {
  if (!PERIMETER) return null;
  const f = PERIMETER.frame;
  const [r, c] = perimeterCell(x, z);
  if (r < 0 || c < 0 || r >= f.rows || c >= f.cols) return null;
  return PERIMETER.cells[r * f.cols + c];
}
function perimeterWaterAt(x, z) {
  const cls = perimeterClassAt(x, z);
  return cls === null ? null : cls === 1;
}
//: The sea's edge in the grid: the ground beside a mapped beach that stands low over the
//: water is sand -- the wet sand between the beach polygon's edge and the waterline, which
//: was drawn as the grid's grey. Boxes round the map's beach polygons, grown a little.
const BEACH_NEAR_M = 80.0;
const BEACH_RISE_M = 3.0;
const BEACH_BOXES = (DATA.ways || []).filter((w) => w.kind === "beach" && w.points && w.points.length >= 3).map((w) => {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [lon, lat] of w.points) {
    const [x, y] = xy(lon, lat);
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, -y); z1 = Math.max(z1, -y);
  }
  return [x0 - BEACH_NEAR_M, x1 + BEACH_NEAR_M, z0 - BEACH_NEAR_M, z1 + BEACH_NEAR_M];
});
function nearBeach(x, z) {
  for (const [x0, x1, z0, z1] of BEACH_BOXES) if (x >= x0 && x <= x1 && z >= z0 && z <= z1) return true;
  return false;
}
function backdropAt(x, z, apron = 0) {
  // Outside the grid the lookup clamps to the grid's edge cell, so the apron carries that
  // cell's land or water outward: water past a wet edge, land past a dry one -- unless the
  // perimeter, which has the map's coastline, says otherwise.
  const edge = trenchGroundAt(x, z);
  const wet = apron > 0 ? perimeterWaterAt(x, z) : null;
  const inland = apron > 0 ? 0 : inlandWaterAt(x, z);
  // A pond's or a lake's bed, under its own water (INLAND_WATER); its overspill is shore.
  if (inland === 1) return { y: edge - TERRAIN_MESH_UNDER_M - earthDrop(x, z), colour: TERRAIN_BED };
  const mappedWet = apron > 0 || inland === 2 ? null : mappedWaterAt(x, z);
  if (mappedWet === true || (mappedWet === null && inland !== 2 && (wet === true || (wet === null && edge < WATERLINE_M)))) {
    return { y: SEA_Y - 0.02 - earthDrop(x, z), colour: TERRAIN_SEA };
  }
  let h = edge;
  // Sand: the atlas's beaches, and the low ground beside a mapped beach.
  const cls = apron > 0 ? perimeterClassAt(x, z) : null;
  const sandy = cls === 2 || (edge < SEA_SURFACE_M + BEACH_RISE_M && nearBeach(x, z));
  if (apron > 0) {
    // The height eases out to the plate's, so the apron is not a cliff; the colour does not:
    // past the last street the ground is plain grass at once, a sharp edge with no grey fade.
    const s = Math.exp(-apron / TERRAIN_APRON_DECAY_M);
    h = PENINSULA_Y + (h - PENINSULA_Y) * s;
    const colour = sandy ? TERRAIN_SAND : TERRAIN_PLATE;
    return { y: h - TERRAIN_MESH_UNDER_M - earthDrop(x, z), colour };
  }
  return { y: h - TERRAIN_MESH_UNDER_M - earthDrop(x, z), colour: sandy ? TERRAIN_SAND : terrainLandColourAt(x, z) };
}
// A terrain triangle across an immersed-tube portal fills its entrance like a wall.  Remove
// only the small opening at each mapped mouth; the estuary surface above the submerged middle
// remains intact.  The headwall and the road close the opening at street level.
const TUBE_PORTAL_CUTS = (DATA.ways || []).flatMap((way) => {
  if (!way.tunnel_design || way.tunnel_design.kind !== "immersed_tube" || !way.points || way.points.length < 2) return [];
  const local = way.points.map((p) => { const [x, y] = xy(p[0], p[1]); return [x, -y]; });
  return [[local[0], local[1]], [local[local.length - 1], local[local.length - 2]]]
    .map(([mouth, inside]) => {
      const dx = inside[0] - mouth[0], dz = inside[1] - mouth[1];
      const length = Math.hypot(dx, dz) || 1;
      return { x: mouth[0], z: mouth[1], ux: dx / length, uz: dz / length,
               half: (way.road_m || 8.9) / 2 + 1.0 };
    });
});
//: How far into the hill the ground is opened behind a land tunnel's headwall, and how far out
//: in front of it. The terrain is a 2 m grid and cannot step: across the mouth it ran as one
//: slope from the cut's road up to the hill, and that slope stood in both arches as a grey
//: fill. Opened, the arches show the bore; the headwall's crown cap closes the gap from above.
const PORTAL_OPEN_IN_M = 4.0;
const PORTAL_OPEN_OUT_M = 1.0;
function inTubePortalOpening(x, z) {
  for (const cut of APPROACH_CUTS) {
    const dx = x - cut.mx, dz = z - cut.mz;
    const along = dx * cut.ux + dz * cut.uz;
    if (along < -PORTAL_OPEN_IN_M || along > PORTAL_OPEN_OUT_M) continue;
    if (Math.abs(dx * cut.uz - dz * cut.ux) <= cut.half) return true;
  }
  return TUBE_PORTAL_CUTS.some((cut) => {
    const dx = x - cut.x, dz = z - cut.z;
    const along = dx * cut.ux + dz * cut.uz;
    const across = Math.abs(dx * cut.uz - dz * cut.ux);
    return along >= -5 && along <= 8 && across <= cut.half;
  });
}
function addBackdropTile(xs, zs, apronOf) {
  if(BUILD_WINDOW) {
    const x0=Math.min(...xs),x1=Math.max(...xs),z0=Math.min(...zs),z1=Math.max(...zs);
    if(!BUILD_WINDOW.boxes.map(localWindowBox).some(b=>x1>=b.x && x0<=b.z && z1>=b.y && z0<=b.w))return;
  }
  const w = xs.length, h = zs.length;
  const position = new Float32Array(w * h * 3);
  const colour = new Float32Array(w * h * 3);
  const uv = new Float32Array(w * h * 2);
  for (let r = 0; r < h; r += 1) {
    for (let c = 0; c < w; c += 1) {
      const i = (r * w + c) * 3;
      const at = backdropAt(xs[c], zs[r], apronOf ? apronOf(xs[c], zs[r]) : 0);
      // The apron's inner edge stands on the grid's edge at the grid's height, but in the
      // country's colour: coloured as the city, it blended grey into green over its first cell.
      const shade = apronOf && at.colour !== TERRAIN_SEA && at.colour !== TERRAIN_SAND ? TERRAIN_PLATE : at.colour;
      position[i] = xs[c]; position[i + 1] = at.y; position[i + 2] = zs[r];
      colour[i] = shade.r; colour[i + 1] = shade.g; colour[i + 2] = shade.b;
      const j = (r * w + c) * 2;
      uv[j] = xs[c] / 64; uv[j + 1] = zs[r] / 64;
    }
  }
  const index = new Uint32Array((w - 1) * (h - 1) * 6);
  let k = 0;
  // Wound to face up whichever way the rows run: the rows here run toward -z, and wound the
  // other way the whole backdrop faced down -- invisible from above, so that everywhere no
  // surface covered the ground the bay disc showed through from underneath as water.
  const up = (zs[Math.min(1, h - 1)] - zs[0]) < 0;
  for (let r = 0; r + 1 < h; r += 1) {
    for (let c = 0; c + 1 < w; c += 1) {
      const a = r * w + c, b = a + 1, d = a + w, e = d + 1;
      // Exact bore-volume clipping is applied after tunnel stations exist. Removing
      // whole grid cells by their centre made diagonal holes and left blocking shards.
      if (up) { index[k++] = a; index[k++] = b; index[k++] = d; index[k++] = b; index[k++] = e; index[k++] = d; }
      else { index[k++] = a; index[k++] = d; index[k++] = b; index[k++] = b; index[k++] = d; index[k++] = e; }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colour, 3));
  geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  geometry.setIndex(new THREE.BufferAttribute(index.subarray(0, k), 1));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  const tile = new THREE.Mesh(geometry, TERRAIN_MATERIAL);
  tile.userData.surface = "terrain";
  // Backdrop first; inferred ground-cover polygons mask it before streets/buildings draw.
  tile.renderOrder = -2;
  terrainTiles.push(tile);
  if(BUILD_WINDOW)applyBoxClip(tile,detailClipBox);
  root.add(tile);
}
const TERRAIN_GRAIN = LANDWATER ? noiseTexture("#ffffff", "#777771", 512, 0.09) : null;
if (TERRAIN_GRAIN) TERRAIN_GRAIN.colorSpace = THREE.SRGBColorSpace;
const TERRAIN_MATERIAL = new THREE.MeshStandardMaterial({ map: TERRAIN_GRAIN, color: 0xffffff,
  vertexColors: true, roughness: 0.99, metalness: 0.0, envMapIntensity: 0.5, side: THREE.DoubleSide });
//: A house whose rooms were brought down to its street door (ROOMS_LOWERED_MAX_M) has a floor
//: below the hill it stands on. While the walker is in or at such a house, the terrain inside
//: its footprint and above its floor is not drawn: one footprint, as a ring of up to
//: INDOOR_CUT_MAX points, tested per fragment. Inactive (count 0) everywhere else.
const INDOOR_CUT_MAX = 32;
const indoorCut = {
  ring: { value: Array.from({ length: INDOOR_CUT_MAX }, () => new THREE.Vector2()) },
  count: { value: 0 },
  floor: { value: 0 },
  //: Where another region is drawn in full in this page: the country under it is not drawn
  //: (x0, z0, x1, z1 in this page's metres; empty when x1 < x0).
  guestBox: { value: boxSet([]) },
};
TERRAIN_MATERIAL.onBeforeCompile = (shader) => {
  // (Plain light, as every ground beside it: with the sky's dome on it as well the bare hill stood mint, docs/183.)
  globalThis.__kerbsidePlainLight?.patch?.(shader, TERRAIN_MATERIAL);
  globalThis.__kerbsideProxyLight?.patch?.(shader, TERRAIN_MATERIAL);
  shader.uniforms.uCutRing = indoorCut.ring;
  shader.uniforms.uCutCount = indoorCut.count;
  shader.uniforms.uCutFloor = indoorCut.floor;
  shader.uniforms.uGuestBox = indoorCut.guestBox;
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nvarying vec3 vCutWorld;")
    .replace("#include <project_vertex>",
      "#include <project_vertex>\nvCutWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;");
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", `#include <common>
varying vec3 vCutWorld;
uniform vec2 uCutRing[${INDOOR_CUT_MAX}];
uniform int uCutCount;
uniform float uCutFloor;
uniform vec4 uGuestBox[${BOX_SET_MAX}];`)
    .replace("void main() {", `void main() {
  for (int i = 0; i < ${BOX_SET_MAX}; i++) { vec4 g = uGuestBox[i];
    if (vCutWorld.x > g.x && vCutWorld.x < g.z && vCutWorld.z > g.y && vCutWorld.z < g.w) discard; }
  if (uCutCount > 2 && vCutWorld.y > uCutFloor - 0.02) {
    bool inside = false;
    for (int i = 0; i < ${INDOOR_CUT_MAX}; i++) {
      if (i >= uCutCount) break;
      vec2 a = uCutRing[i];
      vec2 b = uCutRing[i == 0 ? uCutCount - 1 : i - 1];
      if (((a.y > vCutWorld.z) != (b.y > vCutWorld.z))
          && (vCutWorld.x < (b.x - a.x) * (vCutWorld.z - a.y) / (b.y - a.y) + a.x)) inside = !inside;
    }
    if (inside) discard;
  }`)
    // Water used to inherit the city's concrete grain and .99 roughness while
    // the adjoining nature ocean used untextured .62/.04 water. This made the
    // rectangular terrain footprint visible offshore even with identical colours.
    // Classify the untouched vertex colour, not the already-grained diffuse value.
    .replace("#include <color_fragment>", `#include <color_fragment>
  float terrainWet = 1.0 - step(0.0001, distance(vColor.rgb, vec3(${TERRAIN_SEA.r}, ${TERRAIN_SEA.g}, ${TERRAIN_SEA.b})));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(${TERRAIN_SEA.r}, ${TERRAIN_SEA.g}, ${TERRAIN_SEA.b}), terrainWet);`)
    .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .62, terrainWet);")
    .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, .04, terrainWet);")
    .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\nnormal = normalize(mix(normal, normalize(mat3(viewMatrix) * vec3(0., 1., 0.)), terrainWet));");
};
TERRAIN_MATERIAL.customProgramCacheKey = () => `terrain-indoor-cut-unified-ocean-v3${globalThis.__kerbsidePlainLight?.on?.(TERRAIN_MATERIAL) ? "|plain-light" : ""}`;
//: What else is laid on the hill and can stand up through a lowered house's floor: the pavement
//: underlay, which reaches to the property line and under the front of a house; the yards and
//: lawns, whose rings overlap the footprints they were traced beside; a front path or a lot. The
//: terrain alone was cut, so walking up through such a house the walker stayed on the level
//: floor while the underlay and the yards went on up the hill round him -- a sloping floor he
//: sank into, with the house's real floor showing under it.
//: (And the pavement itself, its kerb, ramps and pads, the paving inferred from photographs and the
//: islands: on a street that climbs, the sidewalk beside a shop stands above the shop's level floor
//: by the uphill end, and where its strip overlapped the footprint it lay across the floor.)
const INDOOR_CUT_SURFACES = /^(walk|walk_narrow|walk_underlay|kerb|curb_ramp|tactile_warning|median|inferred:|neutral_ground|yard|lawn|backyard|front_walk|service_yard|parking_lot|footprint|park|plaza|court|garden|tree_pit|planting|grass)/;
function installIndoorGroundCut(object) {
  let installed = 0;
  object.traverse((o) => {
    if (!o.isMesh || !INDOOR_CUT_SURFACES.test(String(o.userData.surface || ""))) return;
    for (const material of Array.isArray(o.material) ? o.material : [o.material]) {
      if (!material || material.userData.indoorCut) continue;
      material.userData.indoorCut = true;
      const before = material.onBeforeCompile;
      const cacheKey = material.customProgramCacheKey();
      material.onBeforeCompile = function (shader, renderer) {
        before.call(this, shader, renderer);
        shader.uniforms.uCutRing = indoorCut.ring;
        shader.uniforms.uCutCount = indoorCut.count;
        shader.uniforms.uCutFloor = indoorCut.floor;
        if (!shader.vertexShader.includes("varying vec3 vCutWorld;")) {
          shader.vertexShader = shader.vertexShader
            .replace("#include <common>", "#include <common>\nvarying vec3 vCutWorld;")
            .replace("#include <project_vertex>", `#include <project_vertex>
  { vec4 cutPosition = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
  cutPosition = instanceMatrix * cutPosition;
  #endif
  vCutWorld = (modelMatrix * cutPosition).xyz; }`);
        }
        shader.fragmentShader = shader.fragmentShader
          .replace("#include <common>", `#include <common>
varying vec3 vCutWorld;
uniform vec2 uCutRing[${INDOOR_CUT_MAX}];
uniform int uCutCount;
uniform float uCutFloor;`)
          .replace("void main() {", `void main() {
  if (uCutCount > 2 && vCutWorld.y > uCutFloor - 0.02) {
    bool cutInside = false;
    for (int i = 0; i < ${INDOOR_CUT_MAX}; i++) {
      if (i >= uCutCount) break;
      vec2 a = uCutRing[i];
      vec2 b = uCutRing[i == 0 ? uCutCount - 1 : i - 1];
      if (((a.y > vCutWorld.z) != (b.y > vCutWorld.z))
          && (vCutWorld.x < (b.x - a.x) * (vCutWorld.z - a.y) / (b.y - a.y) + a.x)) cutInside = !cutInside;
    }
    if (cutInside) discard;
  }`);
      };
      material.customProgramCacheKey = () => `${cacheKey}:indoor-cut-v1`;
      material.needsUpdate = true;
      installed += 1;
    }
  });
  return installed;
}
if (TERRAIN_FRAME) {
  const f = TERRAIN_FRAME;
  const cols = Math.floor((f.cols - 1) / TERRAIN_MESH_STRIDE) + 1;
  const rows = Math.floor((f.rows - 1) / TERRAIN_MESH_STRIDE) + 1;
  const xOf = (c) => terrainToPage(f.x0 + (c * TERRAIN_MESH_STRIDE + 0.5) * f.step_m, f.y0, f)[0];
  const zOf = (r) => terrainToPage(f.x0, f.y0 + (r * TERRAIN_MESH_STRIDE + 0.5) * f.step_m, f)[1];
  // Tiles share their edge row and column, so there is no seam between them.
  for (let r0 = 0; r0 + 1 < rows; r0 += TERRAIN_TILE_VERTICES - 1) {
    for (let c0 = 0; c0 + 1 < cols; c0 += TERRAIN_TILE_VERTICES - 1) {
      const r1 = Math.min(rows - 1, r0 + TERRAIN_TILE_VERTICES - 1);
      const c1 = Math.min(cols - 1, c0 + TERRAIN_TILE_VERTICES - 1);
      const xs = [], zs = [];
      for (let c = c0; c <= c1; c += 1) xs.push(xOf(c));
      for (let r = r0; r <= r1; r += 1) zs.push(zOf(r));
      addBackdropTile(xs, zs, null);
    }
  }
  // The apron: a ring of coarse tiles round the grid. Its inner row and column are the grid's
  // own edge vertices, so it meets the grid without a seam.
  const west = xOf(0), east = xOf(cols - 1), north = zOf(rows - 1), south = zOf(0);
  const steps = NATURE || ATTACH?.natureBacked ? 0 : Math.ceil(TERRAIN_APRON_M / TERRAIN_APRON_STEP_M);
  const outward = (from, sign) => { const out = [from]; for (let i = 1; i <= steps; i += 1) out.push(from + sign * i * TERRAIN_APRON_STEP_M); return out; };
  const along = (from, to) => { const out = []; const n = Math.max(1, Math.ceil((to - from) / TERRAIN_APRON_STEP_M)); for (let i = 0; i <= n; i += 1) out.push(from + (to - from) * i / n); return out; };
  const apronOf = (x, z) => Math.max(0, west - x, x - east, north - z, z - south);
  const xsIn = along(west, east), zsIn = along(north, south);
  const xsW = outward(west, -1).reverse(), xsE = outward(east, 1);
  const zsN = outward(north, -1).reverse(), zsS = outward(south, 1);
  addBackdropTile(xsIn, zsN, apronOf); addBackdropTile(xsIn, zsS, apronOf);
  addBackdropTile(xsW, zsIn, apronOf); addBackdropTile(xsE, zsIn, apronOf);
  addBackdropTile(xsW, zsN, apronOf); addBackdropTile(xsE, zsN, apronOf);
  addBackdropTile(xsW, zsS, apronOf); addBackdropTile(xsE, zsS, apronOf);
}
//: The water the Unreal export hands to Unreal's water system (tools/unreal/water_outlines.mjs):
//: where the sea is (not a pond: a pond is a body of its own), the sea's surface, and each inland
//: body's rings and level. The page draws its water itself; the export leaves it out for Unreal.
globalThis.kerbsideWaterSample = {
  seaY: SEA_Y,
  isSea: (x, z) => overWaterAt(x, z) && inlandWaterAt(x, z) !== 1,
  // Ground at the sea's level: where the shore really is (the map's water beyond the survey is
  // the coarse atlas's); the exporter keeps only what joins the sea.
  isLow: (x, z) => inlandWaterAt(x, z) !== 1 && terrainHeightAt(x, z) <= SEA_Y + 0.25,
  inland: () => INLAND_WATER.map((w) => ({ level: w.level, rings: w.rings || [], name: w.name || null })),
  // The shore's own ground (the exporter's shore pass: a stone wall where the land stands over
  // the water, sand where the page lays sand at the sea's edge).
  groundY: (x, z) => terrainHeightAt(x, z),
  sandAt: (x, z) => nearBeach(x, z) && terrainHeightAt(x, z) <= SEA_Y + BEACH_RISE_M,
};
// Inland water at its own shape and level, one mesh for the region (INLAND_WATER).
if (INLAND_WATER.length) {
  const position = [], rim = [];
  const tri = (a, b, c, level) => {
    const up = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) < 0;
    for (const [x, z] of up ? [a, b, c] : [a, c, b]) position.push(x, level - earthDrop(x, z), z);
  };
  for (const water of INLAND_WATER) {
    for (const ring of water.rings || []) {
      const flat = ring.slice();
      const [p, q] = [flat[0], flat[flat.length - 1]];
      if (Math.abs(p[0] - q[0]) < 1e-6 && Math.abs(p[1] - q[1]) < 1e-6) flat.pop();
      if (flat.length < 3) continue;
      for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(flat.map(([x, z]) => new THREE.Vector2(x, z)), []))
        tri(flat[i], flat[j], flat[k], water.level);
    }
    const t = water.triangles || [];
    for (let k = 0; k + 2 < t.length; k += 3) tri(t[k], t[k + 1], t[k + 2], water.level);
    if (water.basin) {
      const { x, z, a, b, angle } = water.basin, ca = Math.cos(angle), sa = Math.sin(angle), n = INLAND_BASIN_RIM.segments;
      const at = (k, grow = 0) => {
        const t2 = (k / n) * 2 * Math.PI, u = (a + grow) * Math.cos(t2), v = (b + grow) * Math.sin(t2);
        return [x + u * ca - v * sa, z + u * sa + v * ca];
      };
      for (let k = 0; k < n; k += 1) tri([x, z], at(k), at(k + 1), water.level);
      // The rim: a low stone kerb round the basin, its top and both its faces.
      const w = INLAND_BASIN_RIM.width, y0 = water.level - 0.1, y1 = water.level + INLAND_BASIN_RIM.rise;
      for (let k = 0; k < n; k += 1) {
        const [p, q, P, Q] = [at(k), at(k + 1), at(k, w), at(k + 1, w)];
        rim.push(...p, y1, ...P, y1, ...Q, y1, ...p, y1, ...Q, y1, ...q, y1);
        rim.push(...p, y0, ...q, y0, ...q, y1, ...p, y0, ...q, y1, ...p, y1);
        rim.push(...Q, y0, ...P, y0, ...P, y1, ...Q, y0, ...P, y1, ...Q, y1);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  const water = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
    color: TERRAIN_SEA, roughness: 0.62, metalness: 0.04, envMapIntensity: 0.5, side: THREE.DoubleSide }));
  water.name = "inland-water";
  water.userData.surface = "water";
  water.userData.inlandWater = INLAND_WATER.length;
  water.renderOrder = -1;
  if (BUILD_WINDOW) applyBoxClip(water, detailClipBox);
  root.add(water);
  if (rim.length) {
    // Pushed as (x, z, y) triples: put into x, y, z.
    const xyz = new Float32Array(rim.length);
    for (let i = 0; i < rim.length; i += 3) { xyz[i] = rim[i]; xyz[i + 1] = rim[i + 2] - earthDrop(rim[i], rim[i + 1]); xyz[i + 2] = rim[i + 1]; }
    const kerb = new THREE.BufferGeometry();
    kerb.setAttribute("position", new THREE.BufferAttribute(xyz, 3));
    kerb.computeVertexNormals();
    const stone = new THREE.Mesh(kerb, new THREE.MeshStandardMaterial({ color: 0xb9b4a8, roughness: 0.85, side: THREE.DoubleSide }));
    stone.name = "inland-water-rims";
    stone.userData.surface = "fountain_rim";
    if (BUILD_WINDOW) applyBoxClip(stone, detailClipBox);
    root.add(stone);
  }
  console.info(`kerbside: ${INLAND_WATER.length} ponds, fountains and lakes at their own level`);
}
//: The backdrop as one object for the ray that finds the ground under a click.
const terrainMesh = terrainTiles.length ? new THREE.Group() : null;
if (terrainMesh) { terrainMesh.userData.surface = "terrain"; }

//: A surface lifted vertex by vertex only follows the ground where it has vertices. A yard
//: drawn as one polygon across a block, a footprint, a fence panel between two posts, the
//: underlay behind a whole block's pavement: lifted at their corners they cut straight through
//: the hill between them, and the hill showed through as dark patches and the surfaces stood
//: off it as slabs. Before lifting, every triangle with an edge longer than this is bisected
//: along that edge, again and again, until none is -- a long thin strip splits along its
//: length only. Neighbours sharing an edge share the midpoint, so a split edge does not open.
//: Twelve metres, not eight: on a straight grade the chord of a twelve-metre edge lies on the
//: ground exactly, and where the ground curves the bend rule below splits it further. At eight
//: metres everywhere the streets alone were fifteen million triangles.
const TERRAIN_REFINE_M = 12.0;
//: And shorter than that wherever the ground curves: an edge whose midpoint the ground stands
//: this far above or below its chord is split too, down to TERRAIN_REFINE_MIN_M. A flat block
//: stays coarse; the brow of a hill and the foot of a retaining wall get the vertices.
//: A quarter of a metre, down to edges of four. The tolerance has to sit above the grid's own
//: noise -- the lidar ground is good to about a decimetre -- or the bend rule fires on noise
//: everywhere and refines the whole city to its smallest edge: at 0.12 m and 2.5 m the scene
//: was 238 million triangles. What put yards a metre off the hill was not this tolerance but
//: the refinement budget running out (see refineForTerrain).
const TERRAIN_CHORD_M = HEADSET ? 0.6 : 0.25;
const TERRAIN_REFINE_MIN_M = HEADSET ? 8.0 : 4.0;
//: By surface, [longest edge, chord]. What lies under something else -- the underlay behind a
//: pavement, the footprint under a building -- is refined coarsely for length, but still for
//: curvature: a chord that sags below the ground is unseen, a chord that stands above it pokes
//: up through the pavement laid over it as a bare patch, which is what "missing tiles in the
//: middle of the sidewalk" was. A parking lot or a front path is refined for length only: the
//: grid under a multi-storey garage or a flight of steps is a staircase, and chasing every step
//: of it ran a hundred and fifty lots to over a million triangles. A yard or a park, both.
//: The underlay's top is 23 cm under the pavement's; its chords may leave the ground by less
//: than that, or they stand up through it.
const TERRAIN_UNDER_CHORD_M = 0.2;
//: A fifth field turns the adaptive lattice on for a surface: the spacing then follows the
//: ground under it (latticeAt) instead of being one number for the whole city.
//:
//: It is on for the wide flat covers laid over the hill -- a yard, a park, a plaza, the
//: pavement underlay -- because those are what the hill comes up through, and off for the
//: street ribbons. Streets are already cut every five metres along their length by densifyWay
//: and are a couple of lanes wide; turning it on for them took the corridor from 15.53 M
//: triangles to 26.19 M and its build from 56 s to 161 s, and fixed nothing, because the sag
//: was never there.
//: The surfaces laid at street level, which have to follow the hill together (see below).
//: A tree pit is one of them: it is a square of soil laid four millimetres over the pavement,
//: and given twelve-metre edges it was never cut at all -- a flat 1.2-1.9 m quad between its
//: own four corners, over a pavement bent on the two-metre grid beneath it, so wherever the
//: ground broke its grade under a pit the pavement came up through the soil as white shards
//: (Chestnut's tree pits from Scott to Avila). Cut on the same grid, the two stay parallel.
const STREET_GRID_SURFACES = ["road", "walk", "walk_narrow", "kerb", "median", "bike", "busway",
  "marking", "crossing", "crossing_edges", "tactile_warning", "tree_pit"];
const TERRAIN_REFINE_BY_SURFACE = {
  // Not the underlay: it is a backstop laid five centimetres under everything else so that
  // grass and frontages win over it, so its own sag is never what anybody sees -- and it is
  // the widest surface in the model, 7.35 M triangles of the corridor's 25.5 M when it was
  // given the adaptive lattice. It keeps one spacing.
  walk_underlay: [TERRAIN_REFINE_M, TERRAIN_UNDER_CHORD_M],
  footprint: [TERRAIN_REFINE_M, TERRAIN_UNDER_CHORD_M], garage: [TERRAIN_REFINE_M, TERRAIN_UNDER_CHORD_M],
  parking_lot: [12.0, 0], front_walk: [12.0, 0],
  pier: [12.0, 0],
  // Visible plaza paving must follow the 2 m terrain grid. A 12 m chord fell 40 cm below
  // that grid around 600 Montgomery, exposing dark terrain as angular holes in the paving.
  plaza: [2.0, 0, 2.0, true],
  // A 16 m grass chord can bridge over a steep footway or a court even though its vertices
  // are below both surfaces. Grass has no reason to be planar across a retaining wall.
  yard: [12.0, 0.15, 3.0], park: [4.0, 0.05, 2.0, true],
  service_yard: [12.0, 0.15, 3.0], court: [8.0, 0.05, 2.0], court_line: [8.0, 0.05, 2.0],
  // A playground's safety surface lies on the grass of a park on a hill: as fine as the grass,
  // or the grass shows through it in patches where the ground bulges between its corners.
  "park:play_surface": [2.0, 0, 2.0, true], "park:skatepark_surface": [2.0, 0, 2.0, true],
  // The street, its pavements, its kerbs and its paint, cut on the terrain grid itself, so that
  // every one of them runs from one measured ground point to the next in the same straight line.
  // Refined each on its own to a quarter-metre chord, the road and the pavement beside it sagged
  // differently between their vertices, and where a hill breaks its grade at a crossing -- every
  // corner of Russian Hill -- the road stood up through the pavement's 13 cm: ragged chunks of
  // asphalt along the kerb, specks of it inside the footway, and a step wherever one surface
  // met another. Cut together they cannot cross. A fifth more street triangles in a window; not
  // the headset, which is held to its frame budget.
  ...(HEADSET ? {} : Object.fromEntries(STREET_GRID_SURFACES.map((s) => [s, [2.0, 0, 2.0, true]]))),
};
//: The bend rule may not multiply a mesh past this: the grid is stepped wherever a wall or a
//: stair stands, and chasing every step to the grid's own cell size ran a yard to millions.
const TERRAIN_REFINE_GROWTH = 4;
//: And a mesh may not pass this many vertices however much area it covers. The cut index is
//: packed as a * 2^24 + b, so two vertices past 16,777,216 would share a key and the
//: refinement would read back somebody else's cut; V8 stops a Map at about the same place,
//: which is where the ground build died. Twelve million is clear of both.
//:
//: Not lower. Four million looked like a safe round number and was not: the corridor's plaza
//: paving is one merged mesh that had been refining past it happily, and capping it there put
//: Huntington Park six and a half metres under the hill -- the same holes this work is here to
//: close, dug deeper, in the one surface that had been right all along.
const REFINE_VERTEX_CAP = 12_000_000;
