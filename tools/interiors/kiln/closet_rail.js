// A closet rail with clothes: a steel bar between two brackets and garments on hangers, a shelf
// above. Wall at -z.
const meta = { name: 'Closet rail with clothes' };
async function build() {
  const root = createRoot('ClosetRail');
  const steel = gameMaterial('#b9bec1', { metalness: 0.85, roughness: 0.3, name: 'Rail' });
  const shelf = gameMaterial('#efe9dc', { roughness: 0.6, name: 'Shelf' });
  const W = 0.8;
  createPart('Shelf', await roundedBoxGeo(W, 0.02, 0.34, 0.004), shelf, { position: [0, 1.66, 0], parent: root });
  createPart('Bar', cylinderGeo(0.013, 0.013, W - 0.02, 16), steel, { position: [0, 1.55, 0.02], rotation: [0, 0, 90], parent: root });
  for (const x of [-W / 2 + 0.01, W / 2 - 0.01]) createPart('Bracket', boxGeo(0.02, 0.14, 0.3), shelf, { position: [x, 1.58, 0], parent: root });
  const colours = ['#2f4a6b', '#d9d2c3', '#7b2f2f', '#3a3a3a', '#8a9a6b', '#c7a76a', '#556070', '#e8e4dc'];
  for (let i = 0; i < 8; i += 1) {
    const x = -W / 2 + 0.07 + i * (W - 0.14) / 7, long = i % 3 === 0, h = long ? 1.0 : 0.72;
    createPart('Hanger', torusGeo(0.05, 0.004, 6, 16), steel, { position: [x, 1.5, 0.02], rotation: [0, 90, 0], parent: root });
    createPart('Garment', await roundedBoxGeo(0.045, h, 0.36, 0.02), gameMaterial(colours[i], { roughness: 0.95, flatShading: false, name: `Cloth${i}` }), { position: [x, 1.47 - h / 2, 0.02], parent: root });
  }
  return root;
}
