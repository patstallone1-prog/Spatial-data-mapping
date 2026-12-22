// Jolt Physics (docs/vendor/jolt-physics-1.1.2, MIT: github.com/jrouwe/JoltPhysics, its JavaScript
// build JoltPhysics.js) as the solver under the moving-body ring (physics-ring.mjs; docs/148).
//
// Only what the ring asks of a solver is here: boxes and hulls that never move, bodies of one or
// several boxes that do, blows, contacts, sleep. One Jolt system is made the first time and kept;
// a ring's bodies are put in it and taken out again. Jolt's own objects are made by hand and must
// be let go by hand (``J.destroy``), so the few vectors a call needs are made once and reused.

let jolt = null, loading = null;
//: Jolt, loaded once. ``url`` the module's; ``wasm`` its WebAssembly's (beside it).
export async function loadJolt(url, options = {}) {
  if (jolt) return jolt;
  loading ||= import(url).then((m) => (m.default || m)(options)).then((J) => { jolt = joltSolver(J); return jolt; }, (e) => { loading = null; throw e; });
  return loading;
}

export const JOLT = {
  max_bodies: 2600, max_pairs: 8192, max_contacts: 4096,
  // A solid's edges are rounded by this much inside its outline, at most (m); two collision
  // steps to each of the ring's. Half the least a thing's side is taken for (a letter, a leaf).
  round_m: 0.01, thin_m: 0.012, substeps: 3, velocity_steps: 20, position_steps: 4,
};
const STILL = 0, MOVING = 1;

//: The solver over an initialised Jolt module.
export function joltSolver(J) {
  const settings = new J.JoltSettings();
  settings.mMaxBodies = JOLT.max_bodies; settings.mMaxBodyPairs = JOLT.max_pairs; settings.mMaxContactConstraints = JOLT.max_contacts; settings.mMaxWorkerThreads = 0;
  const pairs = new J.ObjectLayerPairFilterTable(2);
  pairs.EnableCollision(STILL, MOVING); pairs.EnableCollision(MOVING, MOVING);
  const still = new J.BroadPhaseLayer(0), moving = new J.BroadPhaseLayer(1), layers = new J.BroadPhaseLayerInterfaceTable(2, 2);
  layers.MapObjectToBroadPhaseLayer(STILL, still); layers.MapObjectToBroadPhaseLayer(MOVING, moving);
  settings.mObjectLayerPairFilter = pairs; settings.mBroadPhaseLayerInterface = layers;
  settings.mObjectVsBroadPhaseLayerFilter = new J.ObjectVsBroadPhaseLayerFilterTable(layers, 2, pairs, 2);
  const system = new J.JoltInterface(settings); J.destroy(settings);
  const physics = system.GetPhysicsSystem(), I = physics.GetBodyInterface();
  const tuned = physics.GetPhysicsSettings(); tuned.mNumVelocitySteps = JOLT.velocity_steps; tuned.mNumPositionSteps = JOLT.position_steps; physics.SetPhysicsSettings(tuned);
  const A = new J.Vec3(0, 0, 0), B = new J.Vec3(0, 0, 0), R = new J.RVec3(0, 0, 0), Q = new J.Quat(0, 0, 0, 1);

  function boxShape(hx, hy, hz) {
    A.Set(hx, hy, hz);
    return new J.BoxShape(A, Math.min(JOLT.round_m, hx * 0.3, hy * 0.3, hz * 0.3));
  }
  function add(shape, x, y, z, q, mu, e, make) {
    R.Set(x, y, z); if (q) Q.Set(q.x, q.y, q.z, q.w); else Q.Set(0, 0, 0, 1);
    const c = new J.BodyCreationSettings(shape, R, Q, make ? J.EMotionType_Dynamic : J.EMotionType_Static, make ? MOVING : STILL);
    c.mFriction = mu; c.mRestitution = e;
    if (make) make(c);
    const b = I.CreateBody(c); J.destroy(c);
    I.AddBody(b.GetID(), make?.awake ? J.EActivation_Activate : J.EActivation_DontActivate);
    return b;
  }

  let opened = null;
  return {
    name: "jolt", J,
    //: A world to put things in (one at a time: another still open is emptied): ``gravity``
    //: m/s2, up positive.
    open(gravity) {
      opened?.close();
      A.Set(0, gravity, 0); physics.SetGravity(A);
      const fixed = [], bodies = new Set();
      const W = {
        //: A box that never moves: its middle, half sides and heading (a turn about up).
        fixedBox(x, y, z, hx, hy, hz, q, mu) { fixed.push({ b: add(boxShape(hx, hy, hz), x, y, z, q, mu, 0, null), x, z, r: Math.hypot(hx, hz) }); return true; },
        //: The solid shape round ``pts`` ([x, y, z, ...], in the world), never moving.
        fixedHull(pts, mu) {
          const s = new J.ConvexHullShapeSettings(); s.mMaxConvexRadius = JOLT.round_m;
          let x = 0, y = 0, z = 0, r = 0; const n = pts.length / 3;
          for (let i = 0; i < pts.length; i += 3) { x += pts[i] / n; y += pts[i + 1] / n; z += pts[i + 2] / n; }
          for (let i = 0; i < pts.length; i += 3) { A.Set(pts[i] - x, pts[i + 1] - y, pts[i + 2] - z); s.mPoints.push_back(A); r = Math.max(r, Math.hypot(pts[i] - x, pts[i + 2] - z)); }
          const made = s.Create(), ok = made.IsValid();
          if (ok) fixed.push({ b: add(made.Get(), x, y, z, null, mu, 0, null), x, z, r });
          made.Clear(); J.destroy(s);
          return ok;
        },
        //: Ground as it lies: ``verts`` ([x, y, z, ...]) and ``tris`` (three to each, seen from above).
        fixedMesh(verts, tris, mu) {
          const list = new J.TriangleList(), C = new J.Vec3(0, 0, 0);
          for (let i = 0; i < tris.length; i += 3) {
            const a = tris[i] * 3, b = tris[i + 1] * 3, c = tris[i + 2] * 3;
            A.Set(verts[a], verts[a + 1], verts[a + 2]); B.Set(verts[b], verts[b + 1], verts[b + 2]); C.Set(verts[c], verts[c + 1], verts[c + 2]);
            const t = new J.Triangle(A, B, C); list.push_back(t); J.destroy(t);
          }
          const s = new J.MeshShapeSettings(list), made = s.Create(), ok = made.IsValid();
          if (ok) fixed.push({ b: add(made.Get(), 0, 0, 0, null, mu, 0, null), x: 0, z: 0, r: Infinity });
          made.Clear(); J.destroy(s); J.destroy(list); J.destroy(C);
          return ok;
        },
        //: A body of ``boxes`` ([x0, y0, z0, x1, y1, z1] in its own frame), ``kg`` in all, shared by
        //: their volume; its own origin at (x, y, z), turned ``q``. ``upright``: it never turns.
        moving({ x, y, z, q = null, boxes, kg, mu, e = 0, awake = false, upright = false, v = null }) {
          let shape;
          const parts = boxes.map((p) => ({ h: [Math.max(JOLT.thin_m, (p[3] - p[0]) / 2), Math.max(JOLT.thin_m, (p[4] - p[1]) / 2), Math.max(JOLT.thin_m, (p[5] - p[2]) / 2)], c: [(p[0] + p[3]) / 2, (p[1] + p[4]) / 2, (p[2] + p[5]) / 2] }));
          if (parts.length === 1 && Math.hypot(...parts[0].c) < 1e-6) shape = boxShape(...parts[0].h);
          else {
            const s = new J.StaticCompoundShapeSettings(); Q.Set(0, 0, 0, 1);
            for (const p of parts) { const b = boxShape(...p.h); A.Set(...p.c); s.AddShapeShape(A, Q, b, 0); }
            const made = s.Create(); shape = made.Get(); shape.AddRef(); made.Clear(); J.destroy(s);
          }
          const make = (c) => {
            c.mOverrideMassProperties = J.EOverrideMassProperties_CalculateInertia; c.mMassPropertiesOverride.mMass = kg;
            c.mMotionQuality = upright ? J.EMotionQuality_Discrete : J.EMotionQuality_LinearCast; c.mLinearDamping = 0; c.mAngularDamping = 0.05;
            if (upright) c.mAllowedDOFs = J.EAllowedDOFs_TranslationX | J.EAllowedDOFs_TranslationY | J.EAllowedDOFs_TranslationZ;
            if (v) { B.Set(v[0], v[1], v[2]); c.mLinearVelocity = B; }
          };
          make.awake = awake;
          const b = add(shape, x, y, z, q, mu, e, make);
          if (parts.length > 1 || Math.hypot(...parts[0].c) >= 1e-6) shape.Release();
          const H = { b, id: b.GetID(), kg, t: { x, y, z }, q: q ? { x: q.x, y: q.y, z: q.z, w: q.w } : { x: 0, y: 0, z: 0, w: 1 }, v: { x: 0, y: 0, z: 0 }, w: { x: 0, y: 0, z: 0 }, owner: null };
          bodies.add(H);
          return H;
        },
        //: Where a body is and how it is going, read into it: H.t, H.q, H.v, H.w.
        read(H) {
          const t = H.b.GetPosition(); H.t.x = t.GetX(); H.t.y = t.GetY(); H.t.z = t.GetZ();
          const q = H.b.GetRotation(); H.q.x = q.GetX(); H.q.y = q.GetY(); H.q.z = q.GetZ(); H.q.w = q.GetW();
          const v = H.b.GetLinearVelocity(); H.v.x = v.GetX(); H.v.y = v.GetY(); H.v.z = v.GetZ();
          const w = H.b.GetAngularVelocity(); H.w.x = w.GetX(); H.w.y = w.GetY(); H.w.z = w.GetZ();
          return H;
        },
        asleep: (H) => !H.b.IsActive(),
        wake(H) { I.ActivateBody(H.id); I.ResetSleepTimer(H.id); },
        //: A blow (N s) at the world point given, or on its middle.
        impulse(H, ix, iy, iz, px, py, pz) { A.Set(ix, iy, iz); if (px === undefined) I.AddImpulse(H.id, A); else { R.Set(px, py, pz); I.AddImpulse(H.id, A, R); } },
        speed(H, x, y, z) { A.Set(x, y, z); I.SetLinearVelocity(H.id, A); },
        turn(H, x, y, z) { A.Set(x, y, z); I.SetAngularVelocity(H.id, A); },
        grip(H, mu) { I.SetFriction(H.id, mu); },
        //: What a body touches: another body (the first found), "fixed", or null. (Jolt keeps contacts
        //: only for what is awake: asleep, it is on what it was on when it went to sleep.)
        touching(H) { return H.b.IsActive() ? (H.on = W.touches(H)) : H.on ?? null; },
        touches(H) {
          for (const o of bodies) if (o !== H && physics.WereBodiesInContact(H.id, o.id)) return o;
          const t = H.b.GetPosition(), x = t.GetX(), z = t.GetZ();
          for (const f of fixed) if (Math.hypot(f.x - x, f.z - z) < f.r + 1 && physics.WereBodiesInContact(H.id, f.b.GetID())) return "fixed";
          return null;
        },
        remove(H) { if (!bodies.delete(H)) return; I.RemoveBody(H.id); I.DestroyBody(H.id); H.b = null; },
        ready() { physics.OptimizeBroadPhase(); },
        step(dt) { system.Step(dt, JOLT.substeps); },
        close() {
          for (const H of [...bodies]) W.remove(H);
          for (const f of fixed) { const id = f.b.GetID(); I.RemoveBody(id); I.DestroyBody(id); }
          fixed.length = 0;
          if (opened === W) opened = null;
        },
      };
      opened = W;
      return W;
    },
  };
}
