// Feet on what is drawn. The walker and the city's people stand where the page's ground rule puts
// them (walkerGroundAt: terrain, the pavement's and the road's tops, floors, stairs, decks), and
// that rule is worked out, not looked at: where the drawn pavement, kerb, road or lawn is a few
// centimetres off it, feet hover over the ground or stand a little in it.
//
// This keeps a small picture of the DRAWN ground round the walker, from above: the height of the
// highest ground-like surface (road, pavement, kerb, lawn, plaza, terrain -- never a roof, a tree,
// a car, a person, or paint lifted off the road) at every quarter metre of a square. Anyone
// standing on street ground has their height taken from it, but only within ``window_m`` of where
// the rule already put them: a minor adjustment to perfect the placing, and nothing more. So a
// fall, a jump, a climb and a stair are the rule's as before (a stair's steps and a floor are not
// street ground, and are never snapped), and a bridge overhead or a stale picture cannot move
// anyone (it is out of the window, and the rule's height stands).
//
// The picture is drawn again when the walker has gone ``recentre_m`` from its middle, or it is
// ``stale_ms`` old: one small pass of the ground's meshes and one read back, a few times a
// minute while walking and never while standing. Reading it is a lookup.
//
// The pure parts (the packing, the lookup, the choosing) are tested in tests/ground_snap.test.mjs.

export const SNAP = Object.freeze({
  size: 384,          // texels a side
  span_m: 96,         // metres a side: the city's close ring (82 m) is inside it
  range_m: 32,        // heights are kept this far above and below the middle's ground
  window_m: 0.3,      // a height is taken only this near where the ground rule put the feet
  recentre_m: 14,     // drawn again when the walker is this far from the picture's middle
  stale_ms: 12000,    // or when it is this old (the world builds and changes round you)
  foot_m: 0.12,       // the walker stands on the highest support under a foot this far out
  slew_m_s: 1.5,      // the walker's adjustment changes no faster than this
  layer: 27,          // the layer the ground's meshes are drawn on for the picture
});

//: Surfaces a foot stands on in the street. Not paint (drawn lifted off the road so it does not
//: flicker: standing on it would lift the feet at every line), not underlays, not steps or floors
//: (the ground rule's own), not anything that stands up.
const GROUND = /^(road|walk|walk_narrow|kerb|parking_lot|parking_bays|yard|park|court|plaza|front_walk|median|median_soil|neutral_ground|service_yard|tree_pit(\|.*)?|beach|terrain|nature_terrain|nature_trail|bridge|pier|divider_block|inferred:(grass|asphalt|paving|service)|park:(play_surface|playground:fill|playground:mapped|dog_area|garden))$/;
export const isGroundSurface = (surface) => typeof surface === "string" && GROUND.test(surface);

//: The kinds of ground (walkerGroundInfo's ``kind``) whose height may be perfected from the picture.
export const SNAP_KINDS = new Set(["pavement", "road", "terrain"]);

//: A height packed into three bytes, as the picture's shader packs it (0..1 of the range, 24 bits).
export function packHeight(y, base, range = SNAP.range_m) {
  const h = Math.min(1, Math.max(0, (y - base + range) / (2 * range))) * 0.999999;
  const r = Math.floor(h * 255), g = Math.floor((h * 255 - r) * 255), b = Math.floor(((h * 255 - r) * 255 - g) * 255);
  return [r, g, b];
}
//: And read back (metres).
export function unpackHeight(r, g, b, base, range = SNAP.range_m) {
  return (r / 255 + g / 65025 + b / 16581375) * 2 * range - range + base;
}

//: The texel of (x, z) in a picture centred on (cx, cz): [column, row from the bottom] or null
//: outside it. The camera looks down with north (-z) up, so the bottom row is the greatest z.
export function texelOf(x, z, cx, cz, size = SNAP.size, span = SNAP.span_m) {
  const u = (x - cx) / span + 0.5, v = 0.5 - (z - cz) / span;
  if (!(u >= 0 && u < 1 && v >= 0 && v < 1)) return null;
  return [Math.min(size - 1, Math.floor(u * size)), Math.min(size - 1, Math.floor(v * size))];
}

//: The height to stand at: the highest of ``samples`` (drawn heights, null where nothing is drawn)
//: within ``window`` of ``y``, the ground rule's height; ``y`` itself where none is.
export function chooseHeight(y, samples, window = SNAP.window_m) {
  let best = null;
  for (const s of samples) if (s !== null && Math.abs(s - y) <= window && (best === null || s > best)) best = s;
  return best === null ? y : best;
}

//: Whether the picture must be drawn again for a walker at (x, z) at ``now``.
export function needsRedraw(state, x, z, now, S = SNAP) {
  if (!state || !Number.isFinite(state.cx)) return true;
  if (Math.hypot(x - state.cx, z - state.cz) > S.recentre_m) return true;
  return now - state.at > S.stale_ms && Math.hypot(x - state.sx, z - state.sz) > 0.5;
}

/**
 * The page's part. ``renderer``, ``scene``: the page's own; ``THREE``.
 * Returns { update(x, z, groundY, now), heightAt(x, z), snap(x, z, y), walker(x, z, y, yaw, dt), report() }.
 */
export function createGroundSnap({ THREE, renderer, scene, S = SNAP }) {
  const target = new THREE.WebGLRenderTarget(S.size, S.size, { depthBuffer: true, stencilBuffer: false, magFilter: THREE.NearestFilter, minFilter: THREE.NearestFilter });
  const pixels = new Uint8Array(S.size * S.size * 4);
  const camera = new THREE.OrthographicCamera(-S.span_m / 2, S.span_m / 2, S.span_m / 2, -S.span_m / 2, 0.5, 2 * S.range_m + 1);
  camera.up.set(0, 0, -1);
  camera.layers.set(S.layer);
  const material = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { uBase: { value: 0 }, uRange: { value: S.range_m } },
    vertexShader: `varying float vY;
void main() { vec4 p = vec4(position, 1.0);
#ifdef USE_INSTANCING
p = instanceMatrix * p;
#endif
vec4 w = modelMatrix * p; vY = w.y; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `varying float vY; uniform float uBase; uniform float uRange;
void main() { float h = clamp((vY - uBase + uRange) / (2.0 * uRange), 0.0, 1.0) * 0.999999;
  float r = floor(h * 255.0); float g = floor((h * 255.0 - r) * 255.0); float b = floor(((h * 255.0 - r) * 255.0 - g) * 255.0);
  gl_FragColor = vec4(r / 255.0, g / 255.0, b / 255.0, 1.0); }`,
  });
  const state = { cx: NaN, cz: NaN, base: 0, at: -Infinity, sx: NaN, sz: NaN, ready: false };
  const stats = { redraws: 0, ms: 0, meshes: 0, snapped: 0, kept: 0, offset: 0 };
  const clear = new THREE.Color(0, 0, 0);
  const was = new THREE.Color();
  let walkerOffset = 0;

  //: The ground's meshes put on the picture's layer (new ones as the world builds).
  function mark() {
    let n = 0;
    scene.traverse((o) => {
      if (!o.isMesh) return;
      if (isGroundSurface(o.userData?.surface)) { o.layers.enable(S.layer); n += 1; }
    });
    stats.meshes = n;
  }
  function redraw(x, z, groundY, now) {
    const t0 = performance.now();
    mark();
    // The middle on a texel's corner, so a walk does not shift the picture under the feet.
    const step = S.span_m / S.size;
    state.cx = Math.round(x / step) * step; state.cz = Math.round(z / step) * step; state.base = groundY;
    camera.position.set(state.cx, groundY + S.range_m + 0.5, state.cz);
    camera.lookAt(state.cx, groundY, state.cz);
    camera.updateMatrixWorld(true);
    material.uniforms.uBase.value = groundY;
    const heldTarget = renderer.getRenderTarget(), heldOverride = scene.overrideMaterial, heldBackground = scene.background, heldFog = scene.fog;
    const heldAlpha = renderer.getClearAlpha(); renderer.getClearColor(was);
    const heldAuto = renderer.autoClear;
    scene.overrideMaterial = material; scene.background = null; scene.fog = null;
    renderer.autoClear = true;
    renderer.setRenderTarget(target); renderer.setClearColor(clear, 0); renderer.clear();
    renderer.render(scene, camera);
    renderer.readRenderTargetPixels(target, 0, 0, S.size, S.size, pixels);
    renderer.setRenderTarget(heldTarget); renderer.setClearColor(was, heldAlpha); renderer.autoClear = heldAuto;
    scene.overrideMaterial = heldOverride; scene.background = heldBackground; scene.fog = heldFog;
    state.at = now; state.sx = x; state.sz = z; state.ready = true;
    stats.redraws += 1; stats.ms = +(performance.now() - t0).toFixed(1);
  }
  //: The drawn ground's height at (x, z), or null where the picture has none.
  function heightAt(x, z) {
    if (!state.ready) return null;
    const t = texelOf(x, z, state.cx, state.cz, S.size, S.span_m);
    if (!t) return null;
    const i = (t[1] * S.size + t[0]) * 4;
    if (pixels[i + 3] === 0) return null;
    return unpackHeight(pixels[i], pixels[i + 1], pixels[i + 2], state.base, S.range_m);
  }
  //: One height perfected: ``y`` where the picture has nothing within the window of it.
  function snap(x, z, y) {
    const h = heightAt(x, z);
    if (h === null || Math.abs(h - y) > S.window_m) { stats.kept += 1; return y; }
    stats.snapped += 1;
    return h;
  }
  //: The walker's: the highest support under the feet (the middle and a little out each way),
  //: the adjustment eased so a texel's edge is not a jolt.
  function walker(x, z, y, dt) {
    const f = S.foot_m;
    const want = chooseHeight(y, [heightAt(x, z), heightAt(x + f, z), heightAt(x - f, z), heightAt(x, z + f), heightAt(x, z - f)], S.window_m) - y;
    const most = S.slew_m_s * Math.max(0, Math.min(0.1, dt || 0.016));
    walkerOffset += Math.max(-most, Math.min(most, want - walkerOffset));
    stats.offset = +walkerOffset.toFixed(3);
    return y + walkerOffset;
  }
  return {
    //: Each frame: the picture kept round the walker. ``groundY``: the ground rule's height there.
    update(x, z, groundY, now) { if (needsRedraw(state, x, z, now, S)) redraw(x, z, groundY, now); },
    heightAt, snap, walker,
    stale() { state.at = -Infinity; state.sx = NaN; },
    report: () => ({ ...stats, centre: [state.cx, state.cz], base: state.base, ready: state.ready }),
    dispose() { target.dispose(); material.dispose(); },
  };
}
