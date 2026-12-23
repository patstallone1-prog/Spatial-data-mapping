// Nothing waits for a shader (docs/157-even-frames.md).
//
// The first time a thing is drawn, the graphics driver has to finish making its shader there and
// then, and the page stands still while it does: 0.1 to 0.4 s each, four seconds of the first ten
// after the page opened (2026-12-23). What goes in under a group marked for it is made ready first
// (module 27's compile gate); this is the last door, which everything drawn goes through: a thing
// whose shader is not known to be ready is left out of the picture, its shader is asked for in the
// background, and it is drawn a few frames later, when that is made. Late, never waited for.
//
// Only while ``begin()`` .. ``end()`` (the view and the light's stand-in), and only once armed: a
// page still loading draws as it always has, and what it draws then is known to be ready.

//: The ways one material is drawn that are each a shader of their own, as one bit of 32: into a
//: picture or the screen, many at once or one, with a colour each, with bones, taking shadows.
export function drawKind(object, picture) {
  return 1 << ((picture ? 1 : 0) | (object.isInstancedMesh || object.isBatchedMesh ? 2 : 0) | (object.instanceColor ? 4 : 0)
    | (object.isSkinnedMesh ? 8 : 0) | (object.receiveShadow ? 16 : 0));
}

//: ``lights()``: the scene's lights, so it is not looked through for them each time. ``budgetMs``: what
//: asking for shaders may take of a frame (their text is put together here; the making is the driver's
//: own). ``longestMs``: past it a thing is drawn whatever its shader says.
export function createFirstDraw({ renderer, scene, camera, target, lights, budgetMs = 5, longestMs = 8000, clock = () => performance.now() }) {
  const props = renderer.properties, direct = renderer.renderBufferDirect, asked = [], making = [];
  const stats = { armed: false, late: 0, skipped: 0, forced: 0 };
  let guarded = false;

  renderer.renderBufferDirect = function kbFirstDraw(cam, of, geometry, material, object, group) {
    if (of === scene) {
      const picture = renderer.getRenderTarget() !== null, kind = drawKind(object, picture), known = material.kbDrawn | 0;
      if (!(known & kind)) {
        if (guarded && stats.armed) {
          stats.skipped += 1;
          if (!(material.kbAsked & kind)) { material.kbAsked |= kind; asked.push({ material, object, kind, picture, at: 0, program: null }); }
          return;
        }
        material.kbDrawn = known | kind;
      }
    }
    direct.call(renderer, cam, of, geometry, material, object, group);
  };
  //: Shaders asked for: as many as the frame's allowance has room for, the rest next frame.
  function make(now) {
    const until = clock() + budgetMs, was = renderer.getRenderTarget();
    scene.traverseVisible = (each) => { for (const l of lights()) { let o = l; while (o && o.visible) o = o.parent; if (!o) each(l); } };
    try {
      for (const picture of [asked[0].picture, !asked[0].picture]) {
        if (clock() > until || !asked.some((i) => i.picture === picture)) continue;
        renderer.setRenderTarget(picture ? target() : null);
        // (All in one call: each call looks at the lights again.)
        renderer.compile({ traverseVisible() {}, traverse(each) {
          for (let i = 0; i < asked.length; i += 1) {
            const item = asked[i];
            if (item.picture !== picture) continue;
            // (Asked for as this material alone, whatever else the thing is made of.)
            each({ __proto__: item.object, material: item.material });
            item.at = now; item.program = props.get(item.material).currentProgram; making.push(item);
            asked.splice(i, 1); i -= 1;
            if (clock() > until) break;
          }
        } }, camera, scene);
      }
    } finally { renderer.setRenderTarget(was); delete scene.traverseVisible; }
  }
  //: Once a frame, before it is drawn.
  function step(now) {
    const until = clock() + budgetMs;
    for (let i = 0; i < making.length; i += 1) {
      if (clock() > until) return;
      const item = making[i], over = now - item.at > longestMs;
      if (!over && item.program && !item.program.isReady()) continue;
      if (over) stats.forced += 1;
      // (Its names and places asked of the driver here, a few a frame: some 10 ms each, and asked as
      // they were drawn, forty made together were half a second of one frame.)
      else { item.program?.getUniforms?.(); item.program?.getAttributes?.(); }
      item.material.kbDrawn |= item.kind; item.material.kbAsked &= ~item.kind;
      making.splice(i, 1); i -= 1; stats.late += 1;
    }
    if (asked.length) make(now);
  }
  //: From now on nothing is waited for. What the page's own preparing has made ready is known.
  function arm() {
    if (stats.armed) return;
    scene.traverse((o) => {
      if (!o.material) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (m && props.get(m).currentProgram?.isReady()) m.kbDrawn |= drawKind(o, false);
    });
    stats.armed = true;
  }
  return { step, arm, stats, begin() { guarded = true; }, end() { guarded = false; }, get waiting() { return asked.length + making.length; } };
}
