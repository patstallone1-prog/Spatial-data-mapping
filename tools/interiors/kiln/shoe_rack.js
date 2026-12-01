// A two-tier slatted shoe rack with three pairs of shoes on it. Front +z.
const meta = { name: 'Shoe rack' };
async function build() {
  const root = createRoot('ShoeRack');
  const wood = gameMaterial('#b08a5e', { roughness: 0.7, name: 'Bamboo' });
  const W = 0.8, D = 0.3;
  for (const x of [-W / 2 + 0.015, W / 2 - 0.015]) createPart('Side', await roundedBoxGeo(0.03, 0.48, D, 0.006), wood, { position: [x, 0.24, 0], parent: root });
  for (const y of [0.08, 0.3]) for (let k = 0; k < 4; k += 1) createPart('Slat', boxGeo(W - 0.03, 0.016, 0.055), wood, { position: [0, y, -D / 2 + 0.04 + k * 0.075], parent: root });
  createPart('Top', await roundedBoxGeo(W, 0.02, D, 0.006), wood, { position: [0, 0.48, 0], parent: root });
  const colours = ['#2b2b2b', '#7a4a2a', '#d9d4ca', '#4a5f7a', '#a33b2f', '#3d3d3d'];
  for (let i = 0; i < 6; i += 1) {
    const tier = i < 3 ? 0.09 : 0.31, x = -0.26 + (i % 3) * 0.26, mat = gameMaterial(colours[i], { roughness: 0.6, flatShading: false, name: `Shoe${i}` });
    for (const s of [-0.045, 0.045]) {
      createPart('Sole', await roundedBoxGeo(0.08, 0.025, 0.26, 0.01), gameMaterial('#1d1d1d', { roughness: 0.9, name: 'Rubber' }), { position: [x + s, tier + 0.0125, 0.01], parent: root });
      createPart('Upper', await roundedBoxGeo(0.075, 0.07, 0.2, 0.03), mat, { position: [x + s, tier + 0.06, 0.03], parent: root });
    }
  }
  return root;
}
