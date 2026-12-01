// A flat-woven area rug, 2.0 x 1.4 m (scaled to the room's), a border and a field of lozenges.
const meta = { name: 'Area rug' };
const P = defineParams({ field: { type: 'color', default: '#9b5a45' }, border: { type: 'color', default: '#e3d6bd' } });
async function build() {
  const root = createRoot('Rug');
  const W = 2.0, D = 1.4, t = 0.008;
  createPart('Border', boxGeo(W, t, D), gameMaterial(P.border, { roughness: 1, name: 'Border' }), { position: [0, t / 2, 0], parent: root });
  createPart('Field', boxGeo(W - 0.24, t + 0.001, D - 0.24), gameMaterial(P.field, { roughness: 1, name: 'Field' }), { position: [0, t / 2 + 0.0005, 0], parent: root });
  const motif = gameMaterial('#2f3a4a', { roughness: 1, name: 'Motif' });
  for (let i = 0; i < 5; i += 1) for (let j = 0; j < 3; j += 1) createPart('Lozenge', boxGeo(0.16, t + 0.002, 0.16), motif, { position: [-0.64 + i * 0.32, t / 2 + 0.001, -0.32 + j * 0.32], rotation: [0, 45, 0], parent: root });
  for (const z of [-D / 2 - 0.02, D / 2 + 0.02]) for (let k = 0; k < 24; k += 1) createPart('Fringe', boxGeo(0.012, 0.003, 0.05), gameMaterial('#efe6d2', { roughness: 1, name: 'Fringe' }), { position: [-W / 2 + 0.04 + k * (W - 0.08) / 23, 0.0015, z], parent: root });
  return root;
}
