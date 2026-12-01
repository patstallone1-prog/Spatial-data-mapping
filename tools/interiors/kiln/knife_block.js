// A slanted wooden knife block with five handles. Front +z.
const meta = { name: 'Knife block' };
async function build() {
  const root = createRoot('KnifeBlock');
  const wood = gameMaterial('#8a5d3b', { roughness: 0.6, flatShading: false, name: 'Acacia' });
  const handle = gameMaterial('#1f1f1f', { roughness: 0.4, name: 'Handle' });
  const steel = gameMaterial('#d0d4d6', { metalness: 0.9, roughness: 0.3, name: 'Rivet' });
  createPart('Block', await roundedBoxGeo(0.11, 0.2, 0.15, 0.01), wood, { position: [0, 0.1, 0], rotation: [-18, 0, 0], parent: root });
  for (let i = 0; i < 5; i += 1) {
    const x = -0.036 + i * 0.018, h = 0.1 + (i % 2) * 0.012;
    createPart('Handle', await roundedBoxGeo(0.014, h, 0.026, 0.005), handle, { position: [x, 0.22 + h / 2 - 0.03, -0.03 - i * 0.004], rotation: [-18, 0, 0], parent: root });
    createPart('Rivet', cylinderGeo(0.003, 0.003, 0.016, 8), steel, { position: [x, 0.25, -0.035], rotation: [0, 0, 90], parent: root });
  }
  return root;
}
