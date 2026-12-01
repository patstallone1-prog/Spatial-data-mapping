// A shop's chrome garment rail on castors, a run of shirts and jackets on it. Front +z.
const meta = { name: 'Garment rail' };
async function build() {
  const root = createRoot('GarmentRail');
  const chrome = gameMaterial('#d3d7da', { metalness: 0.9, roughness: 0.2, name: 'Chrome' });
  const W = 1.4;
  for (const x of [-W / 2, W / 2]) {
    createPart('Upright', cylinderGeo(0.014, 0.014, 1.55, 16), chrome, { position: [x, 0.85, 0], parent: root });
    createPart('Foot', cylinderGeo(0.012, 0.012, 0.5, 12), chrome, { position: [x, 0.07, 0], rotation: [90, 0, 0], parent: root });
    for (const z of [-0.24, 0.24]) createPart('Castor', sphereGeo(0.03, 12, 8), gameMaterial('#222', { roughness: 0.7, name: 'Castor' }), { position: [x, 0.03, z], parent: root });
  }
  createPart('Rail', cylinderGeo(0.014, 0.014, W, 16), chrome, { position: [0, 1.6, 0], rotation: [0, 0, 90], parent: root });
  const colours = ['#20324d', '#c9c2b2', '#7a2630', '#2d2d2d', '#5c7360', '#b9895a', '#9aa7b8', '#f0ece4', '#41566e', '#8b3a3a', '#d8c9a8', '#333b45'];
  for (let i = 0; i < 12; i += 1) {
    const x = -W / 2 + 0.08 + i * (W - 0.16) / 11, h = 0.65 + (i % 4) * 0.08;
    createPart('Garment', await roundedBoxGeo(0.05, h, 0.42, 0.02), gameMaterial(colours[i], { roughness: 0.95, flatShading: false, name: `Cloth${i}` }), { position: [x, 1.56 - h / 2, 0], parent: root });
  }
  return root;
}
