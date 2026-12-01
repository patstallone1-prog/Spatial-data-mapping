// A bath towel folded over a wall rail: chrome brackets and bar, the towel hanging in two layers.
// Base at y = 0 (the bottom of the drop), centred, the wall behind at -z, front +z.
const meta = { name: 'Towel on rail' };
const P = defineParams({ cloth: { type: 'color', default: '#e9e2d4' } });
async function build() {
  const root = createRoot('TowelRail');
  const chrome = gameMaterial('#c9ced2', { metalness: 0.9, roughness: 0.25, name: 'Chrome' });
  const cloth = gameMaterial(P.cloth, { roughness: 0.95, flatShading: false, name: 'Terry' });
  const W = 0.5, top = 0.62;
  for (const x of [-W / 2 - 0.03, W / 2 + 0.03]) {
    createPart('Bracket', cylinderGeo(0.012, 0.012, 0.07, 12), chrome, { position: [x, top, -0.005], rotation: [90, 0, 0], parent: root });
    createPart('Rose', cylinderGeo(0.025, 0.025, 0.01, 16), chrome, { position: [x, top, -0.04], rotation: [90, 0, 0], parent: root });
  }
  createPart('Bar', cylinderGeo(0.011, 0.011, W + 0.1, 16), chrome, { position: [0, top, 0.03], rotation: [0, 0, 90], parent: root });
  createPart('Front', await roundedBoxGeo(W, 0.58, 0.018, 0.006), cloth, { position: [0, top - 0.29, 0.045], parent: root });
  createPart('Back', await roundedBoxGeo(W, 0.42, 0.018, 0.006), cloth, { position: [0, top - 0.21, 0.017], parent: root });
  createPart('Fold', cylinderGeo(0.022, 0.022, W, 16), cloth, { position: [0, top + 0.012, 0.031], rotation: [0, 0, 90], parent: root });
  createPart('Hem', await roundedBoxGeo(W, 0.03, 0.022, 0.006), gameMaterial('#d8cfbd', { roughness: 0.9, name: 'Hem' }), { position: [0, 0.05, 0.047], parent: root });
  return root;
}
